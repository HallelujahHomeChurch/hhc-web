import {within} from '@testing-library/react';
import type {ReactNode} from 'react';
import userEvent from '@testing-library/user-event';
import {annualForm, first, flight, office} from './annual';
import {annualRequest} from './annualTransport';
const surname = getMessages('zh-Hant').registrations.passportFamilyName;
const givenNames = getMessages('zh-Hant').registrations.passportGivenName;
const scanFixture = vi.hoisted(() => ({real: false, scan: vi.fn()}));
vi.mock('./ocr/prepare-passport-photo', () => ({preparePassportPhoto: async (f: File) => f}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: scanFixture.scan}));
vi.mock('./PassportScan', async (original) => {
  const actual = await original<typeof import('./PassportScan')>();
  return {
  get PassportScan() { return scanFixture.real ? actual.PassportScan : MockScan; },
  };
});
function MockScan({
    onPhoto,
    onSelected,
    onFields,
    memberUpload,
  }: {
    onFields?: (fields: Record<string, string>) => void;
    onSelected: () => boolean;
    onPhoto: (image?: string, fields?: Record<string, string>) => void;
    memberUpload?: {actions: ReactNode; required: boolean; selected?: string};
  }) {
  return onFields ? (
      <button type="button" onClick={() => onFields({passportFamilyName: 'TEST', passportNumber: 'SYNTH'})}>
        local scan
      </button>
    ) : (
      <div data-registration-invalid={memberUpload?.required && !memberUpload.selected ? true : undefined}>
        <button
          type="button"
          onClick={() =>
            onSelected() &&
            onPhoto('SyntheticImage', {
              passportFamilyName: 'DEMO',
              passportGivenName: 'TEST',
              passportNumber: 'DOC9999',
              passportExpiry: '2033-03-02',
              nationality: 'TW',
              issuingCountry: 'TW',
            })
          }
        >
          scan
        </button>
        <button type="button" onClick={() => onSelected() && onPhoto('SyntheticImage')}>photo without OCR</button>
        <button type="button" onClick={() => onPhoto()}>
          remove
        </button>
        {memberUpload?.actions}
      </div>
    );
}
vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {RegistrationDirectory} from './RegistrationDirectory';
import {ReceiptBasic} from './ReceiptFields';

const api = vi.hoisted(() => ({
  owner: 'a',
  query: vi.fn(),
  list: vi.fn(),
  auth: {},
  client: vi.fn(),
  login: vi.fn(),
  cancel: vi.fn(),
  group: vi.fn(),
  history: vi.fn(),
  pass: vi.fn(),
  preferences: vi.fn(),
}));
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountAuth: () => ({
    status: api.owner === 'offline' ? 'unavailable' : api.owner ? 'authenticated' : 'anonymous',
  }),
  useAccountIdentity: () => api.owner,
  useAccountSignIn: () => api.login,
  useAccountAuthorization: () => api.auth,
}));
vi.mock('@hallelujahhomechurch/operations-client', async (original) => ({
  ...(await original<typeof import('@hallelujahhomechurch/operations-client')>()),
  createRegistrationWindowsClient: api.client,
}));
vi.mock('./memberClient', async (original) => ({
  ...(await original<typeof import('./memberClient')>()),
  memberClient: () => ({
    queryMyRegistrations: api.history,
    issueMyRegistrationPass: api.pass,
    myRegistrationPreferences: api.preferences,
    myRegistrationCompanions: api.group,
    requestMyRegistrationCancellation: api.cancel,
  }),
}));
vi.mock('./client', () => ({publicClient: () => api}));
const directory = () => (
  <RegistrationDirectory locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />
);
const row = {
  title: '年會',
  layout: [],
  eventId: crypto.randomUUID(),
  opensAt: '2098-01-01',
  closesAt: '2099-01-01',
  mode: 'live',
  phase: 'open',
};

beforeEach(() => {
  scanFixture.real = false;
  HTMLDialogElement.prototype.showModal=function(){this.open=true};
  HTMLDialogElement.prototype.close=function(){this.open=false};
  history.replaceState(null, '', location.pathname);
  vi.clearAllMocks();
  api.owner = 'a';
  api.history.mockResolvedValue({total:0, rows:[], intakeEnabled:false});
  api.client.mockReturnValue({me: {query: api.query}});
  api.query.mockResolvedValue({rows: [row]});
});

it('limits guests to the public projection and sign-in', async () => {
  api.owner = '';
  api.list.mockResolvedValue({
    rows: [{visibleUntil: '2099-01-01', endsAt: '2099-01-02', layout: [{kind: 'heading', text: '公開聚會'}]}],
  });
  render(directory());
  expect(await screen.findByText('公開聚會')).toBeVisible();
  expect(api.query).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('我的報名'));
  expect(api.login).toHaveBeenCalledOnce();
  expect(location.hash).toBe('#mine');
});

it('uses the same sign-up action for early admission, filters receipts and clears rows when switching accounts', async () => {
  const {rerender} = render(directory());
  expect(await screen.findByText('報名')).toBeVisible();
  expect(screen.queryByText(/尚未開放|試報|不列入正式名單/)).toBeNull();
  fireEvent.click(screen.getByText('我的報名'));
  expect(screen.queryByText('年會')).toBeNull();
  fireEvent.click(screen.getByText('活動列表'));
  api.owner = 'b';
  api.query.mockResolvedValue({rows: []});
  rerender(directory());
  expect(screen.queryByText('年會')).toBeNull();
  expect(await screen.findByText('目前沒有活動。')).toBeVisible();
});

it('keeps confirmed receipts accessible during a pause', async () => {
  api.query.mockResolvedValue({
    rows: [
      {
        ...row,
        mode: 'none',
        phase: 'paused',
        receipt: {
          state: 'confirmed',
          mode: 'live',
          entryId: 'abcd1234-40cf-4aaf-96e7-5cd7b911230e',
          submittedAt: '2098-01-01T06:00:00Z',
        },
      },
    ],
  });
  render(directory());
  fireEvent.click(screen.getByText('我的報名'));
  expect(await screen.findByText('管理')).toBeVisible();
  expect(screen.queryByText('查看回執')).toBeNull();
  expect(screen.queryByText('報名')).toBeNull();
  fireEvent.click(screen.getByText('管理'));
  expect(await screen.findByText('報名編號 · ABCD1234')).toBeVisible();
});

it('keeps sign-in visible when public listings are disabled', async () => {
  api.owner = '';
  api.list.mockRejectedValue({status: 404});
  render(directory());
  fireEvent.click(await screen.findByText('登入查看報名資格'));
  expect(api.login).toHaveBeenCalledOnce();
  expect(screen.queryByText('目前沒有活動。')).toBeNull();
  expect(await screen.findByText(getMessages('zh-Hant').registrations.publicEmpty)).toBeVisible();
});

it('offers recovery when the session cannot be resolved', () => {
  api.owner = 'offline';
  render(directory());
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByText('重新整理')).toBeVisible();
  expect(api.query).not.toHaveBeenCalled();
});

it('keeps registration POSTs same-origin without suppressing WebKit Origin or disclosing a page path', async () => {
  render(directory());
  await screen.findByText('報名');
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
  try {
    await api.client.mock.calls[0][0].fetcher('/api/operations/me/registrations/windows/query', {
      method: 'POST',
    });
    const options = request.mock.calls.at(-1)?.[1];
    expect(options).toMatchObject({
      mode: 'same-origin',
      referrerPolicy: 'strict-origin',
      redirect: 'error',
      cache: 'no-store',
    });
    expect(options).not.toHaveProperty('referrer');
  } finally {
    request.mockRestore();
  }
});

it('keeps personal records on the website', async () => {
  const before = location.href;
  try {
    history.replaceState(null, '', '#mine');
    render(directory());
    expect(await screen.findByText('目前沒有報名紀錄。')).toBeVisible();
    expect(screen.getByText('我的報名')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByText('活動列表'));
    expect(location.hash).toBe('');
    expect(await screen.findByText('報名')).toBeVisible();
  } finally {
    history.replaceState(null, '', before);
  }
});

it('shows the last accepted second in Taipei for an exclusive midnight cutoff', async () => {
  api.query.mockResolvedValue({
    rows: [{...row, opensAt: '2026-12-20T04:00:00Z', closesAt: '2026-12-31T16:00:00Z'}],
  });
  render(directory());
  expect(await screen.findByText(/23:59:59/)).toHaveTextContent(/2026.*12.*31.*23:59:59/);
});

it('shows only the last accepted Taiwan date for an annual window', async () => {
  api.query.mockResolvedValue({
    rows: [{...event, closesAt: '2026-12-30T16:00:00Z'}],
  });
  render(directory());
  expect(await screen.findByText('截止 2026/12/30')).toBeVisible();
  expect(screen.queryByText(/23:59:59/)).toBeNull();
});

it.each(['報名','管理'])('uses the configured Taiwan dates in the list and %s, ignoring stale schedule text', async action => {
  const receipt = action==='管理' ? {entryId:crypto.randomUUID(), mode:'live', state:'confirmed'} : undefined;
  api.query.mockResolvedValue({rows:[{...event,receipt,startsAt:'2027-04-02T16:00:00Z',endsAt:'2027-04-08T16:00:00Z',
    layout:[{Kind:'schedule',Text:'舊日期 17:00'}]}]});
  api.group.mockResolvedValue({joined:false});
  render(directory());
  const range='2027/04/03 – 2027/04/08';
  expect(await screen.findByText(range)).toBeVisible();
  fireEvent.click(screen.getByText(action));
  expect(await screen.findByRole('heading',{level:1,name:event.title})).toBeVisible();
  expect(screen.getByText(range)).toBeVisible();
  expect(screen.queryByText(/舊日期/)).toBeNull();
});

it('shows schedule and location directly above the participant cards', async () => {
  const layout = [
    {Kind: 'schedule', Text: '4/3–4/8'},
    {Kind: 'location', Text: '吉隆坡及機場集合說明'},
    {Kind: 'location', Text: '第二集合點'},
  ];
  const receipt = {entryId: crypto.randomUUID(), mode: 'live', state: 'confirmed'};
  api.query.mockResolvedValue({rows: [{...event, layout, receipt}]});
  api.group.mockResolvedValue({joined: false});
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  expect(screen.queryByText('我的報名')).toBeNull();
  expect(screen.queryByText('活動詳情')).toBeNull();
  for (const block of layout) expect(screen.getByText(block.Text)).toBeVisible();
  expect(screen.getByRole('heading', {name: '已報名'})).toBeVisible();
  expect(screen.queryByText('已核准')).toBeNull();
});

it('waits for current names before showing stay and cancellation on entry, return and resume', async () => {
  const {stay} = participantFixture(['active'], {waiting: true});
  let names = Promise.withResolvers<void>();
  vi.mocked(annualRequest).mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, guestEnabled: true, dependents: []};
    if (body.action !== 'annual_people') throw Error();
    await names.promise;
    return {people: [{subjectId: id, kind: 'self', name: '合成會員'}]};
  });
  const check = async (round: number) => {
    await waitFor(() => expect(stay).toHaveBeenCalledTimes(round));
    expect(screen.getByText('申請取消報名')).not.toBeVisible();
    expect(screen.getByText('申請取消報名')).toBeDisabled();
    expect(await screen.findByText(/住宿安排/)).not.toBeVisible();
    expect(screen.getByRole('status', {name: '報名成員'})).toBeVisible();
    await act(async () => names.resolve());
    await stayTab();
    expect(screen.getByText(/住宿安排/)).toBeVisible();
    registrationTab();
    expect(screen.getByText('申請取消報名')).toBeEnabled();
    names = Promise.withResolvers<void>();
  };
  fireEvent.click(await screen.findByText('管理'));
  await check(1);
  fireEvent.click(screen.getByText('＋ 新增家人'));
  fireEvent.click(await screen.findByText('返回 · 管理我的報名'));
  await check(2);
  const hidden = vi.spyOn(document, 'hidden', 'get');
  try {
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await check(3);
  } finally {
    hidden.mockRestore();
  }
  expect(api.cancel).not.toHaveBeenCalled();
});

it('renders compact rows, leaving paragraphs for the event page', async () => {
  const layout = [
    {Kind: 'schedule', Text: '4/3–4/8'},
    {Kind: 'location', Text: '吉隆坡'},
    {Kind: 'paragraph', Text: '詳細行程與注意事項'},
  ];
  api.query.mockResolvedValue({
    rows: [
      {...row, layout, mode: 'live', phase: 'open'},
      {...row, eventId: crypto.randomUUID(), title: '第二場', mode: 'none', phase: 'scheduled'},
    ],
  });
  render(directory());
  expect(await screen.findAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('4/3–4/8')).toBeVisible();
  expect(screen.getByText('吉隆坡')).toBeVisible();
  expect(screen.queryByText('詳細行程與注意事項')).toBeNull();
  expect(screen.getByRole('button', {name: '報名'})).toBeVisible();
  expect(screen.getByText(/開放/)).toBeVisible();
});

const yes = crypto.randomUUID();
const id = crypto.randomUUID();
const event = {
  ...row,
  eventVersion: crypto.randomUUID(),
  programRevision: crypto.randomUUID(),
  surfaceRevision: crypto.randomUUID(),
  layout: [{Kind: 'paragraph', Text: '活動細節'}],
  form: {
    ID: annualForm,
    Pages: [
      {
        Questions: [
          {ID: crypto.randomUUID(), Kind: 'member', Field: 'phone', Label: '手機'},
          {
            ID: first,
            Kind: 'single',
            Individual: true,
            Required: true,
            Label: '是否首次參加',
            Options: [
              {Label: '是', ID: yes},
              {Label: '否', ID: crypto.randomUUID()},
            ],
          },
          {
            ID: flight,
            Kind: 'single',
            Individual: true,
            Required: true,
            Label: '機票',
            Options: [
              {Label: '代訂', ID: office},
              {Label: '海外', ID: 'e6ff075c-7b52-45d3-a4fd-1459ff25c19b'},
              {Label: '特殊', ID: 'b7cefa47-c9fd-4d30-85ca-60f2d6cc0c37'},
            ],
          },
        ],
      },
    ],
  },
};
const overseasId = 'e6ff075c-7b52-45d3-a4fd-1459ff25c19b';
const specialId = 'b7cefa47-c9fd-4d30-85ca-60f2d6cc0c37';
const overseasLabel = '海外';
const specialLabel = '特殊狀況';
const extendedForm = structuredClone(event.form);
extendedForm.Pages[0].Questions.find((q) => q.ID === flight)!.Options!.push(
  {Label: 'old', ID: '6559dfe3-5a43-4388-8f73-c40530c110af'},
);
const newExpiry = () => Math.floor(Date.now() / 1000) + 120;
const source = {
  values: {name: '測試會員', phone: '+886900000000'},
  registrationName: '測試會員',
  editable: {
    mobile: '+886900000000',
    gender: 'female',
    birthDate: '1990-03-11',
    email: 'demo@example.invalid',
  },
  get expiresAt() { return newExpiry(); },
  basicVersion: crypto.randomUUID(),
  additionalVersion: crypto.randomUUID(),
};
function fillEmergency() {
  screen.queryAllByLabelText('聯絡人姓名').forEach((input, i) =>
    fireEvent.change(input, {target: {value: '合成聯絡人' + i}}));
  screen.queryAllByLabelText('聯絡人電話').forEach((input, i) =>
    fireEvent.change(input, {target: {value: '+886 912 345 67' + i}}));
}
function deferPassports() {
  for (const radio of screen.getAllByLabelText('稍後補件')) fireEvent.click(radio);
}
function acknowledge() {
  fillEmergency();
  const consent = screen.getByRole('checkbox', {name: /我已閱讀並同意/});
  expect(consent).toBeRequired();
  expect(consent).not.toBeChecked();
  fireEvent.click(consent);
}
function start(travelVersion?: string, stay?: ReturnType<typeof vi.fn>, opensAt = row.opensAt, form = event.form, guestPolicy?:object, late=false) {
  const review = vi.fn(async (body) => ({state: 'pending', mode: body.mode, operationId: body.operationId}));
  const submit = vi.fn(async (body) => ({state: 'pending', mode: body.mode, entryId: crypto.randomUUID()}));
  api.client.mockReturnValue({me: {query: api.query, review, submit, stay}});
  api.query.mockResolvedValue({
    rows: [{...event, form, opensAt, annualConsent: true,
      ...(late && {closesAt:'2000-01-01T00:00:00Z',endsAt:'2099-04-09T00:00:00Z',basicUntil:'2099-02-01T00:00:00Z',
        activityUntil:'2099-03-01T00:00:00Z',lateRegistration:{revision:crypto.randomUUID(),until:'2099-01-05T16:00:00Z'}}), stayEnabled: !!stay, ...(guestPolicy ? {guestPolicy} : {})}],
  });
  vi.mocked(annualRequest).mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, travelVersion,
      ...(travelVersion && {passport: examplePassport, passportSync:{version:travelVersion}})};
    if (body.action === 'annual_authorize' || body.action === 'annual_authorize_photo')
      return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    throw Error();
  });
  render(directory());
  return {review, submit};
}

it.each(['代訂', overseasLabel, specialLabel])('defers both passport and photo for %s without staging a blank attachment', async flightLabel => {
  const {submit} = start();
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  request.mockImplementation((body, auth, signal) => body.action === 'annual_review'
    ? Promise.resolve({...source, eventPhotoEnabled:true, eventPhotoRequired:true})
    : fallback(body, auth, signal));
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  if (flightLabel !== '代訂') fireEvent.click(screen.getByLabelText(flightLabel));
  fireEvent.click(screen.getByLabelText('稍後補填'));
  acknowledge();
  const send = screen.getByRole('button', {name:'確認報名'});
  expect(send).toBeEnabled();
  expect(screen.getByText('護照資料與照片都可以後補。')).toBeVisible();
  fireEvent.click(send);
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(request.mock.calls.some(([b]) => b.action === 'annual_photo_stage')).toBe(false);
  const [person] = request.mock.calls.find(([b]) => b.action === 'annual_authorize')![0].participants as Record<string,unknown>[];
  expect(person.choice).toBe(flightLabel === '代訂' ? 'pending' : 'independent');
  for (const key of ['attachmentVersion','passport','travelVersion']) expect(person).not.toHaveProperty(key);
});

it.each([false,true])('keeps both local photos out of the submission when parent and child defer (personal intake %s)', async late => {
  const {submit} = start(undefined,undefined,late?'1999-01-01':row.opensAt,event.form,undefined,late);
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  const attachmentVersion = crypto.randomUUID();
  request.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_review') return {...source, guestEnabled:true,eventPhotoEnabled:true,eventPhotoRequired:true};
    if (body.action === 'annual_guests') return {subjects:[crypto.randomUUID()]};
    if (body.action === 'annual_photo_stage') return {attachmentVersion};
    return fallback(body, auth, signal);
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByRole('button',{name:/新增家屬/}));
  fireEvent.change(screen.getAllByLabelText('姓名').at(-1)!,{target:{value:'合成孩子'}});
  await enterDate('生日','2020-01-01',1);
  fireEvent.click(screen.getAllByLabelText('男').at(-1)!);
  fireEvent.click(screen.getAllByLabelText('是').at(-1)!);
  vi.spyOn(window,'confirm').mockReturnValue(true);
  screen.getAllByText('photo without OCR').forEach(button=>fireEvent.click(button));
  screen.getAllByLabelText('稍後補填').forEach(x=>fireEvent.click(x));
  expect(screen.getAllByText(/這張照片不會隨報名送出/)).toHaveLength(2);
  expect(screen.queryByText('photo without OCR')).toBeNull();
  for (const index of [0,1]) {
    fireEvent.click(screen.getAllByLabelText('填寫')[index]);
    expect(screen.getByRole('button',{name:'預覽'})).toBeVisible();
    fireEvent.click(screen.getAllByLabelText('稍後補填')[index]);
  }
  acknowledge();
  fireEvent.click(screen.getByRole('button',{name:'確認報名'}));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(request.mock.calls.some(([q])=>q.action==='annual_photo_stage')).toBe(false);
  const people = request.mock.calls.find(([q])=>q.action==='annual_authorize')![0].participants as Record<string,unknown>[];
  expect(people).toMatchObject([{kind:'self',choice:'pending'},{kind:'child',choice:'pending'}]);
  for (const person of people) expect(person).not.toHaveProperty('attachmentVersion');
},15000);

it('confirms a category change before clearing a guest passport and never stages the old photo', async () => {
  const {submit} = start();
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  request.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_review') return {...source, guestEnabled:true, eventPhotoEnabled:true, eventPhotoRequired:true};
    if (body.action === 'annual_guests') return {subjects:[crypto.randomUUID()]};
    return fallback(body, auth, signal);
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByRole('button',{name:/新增家屬/}));
  fireEvent.change(screen.getAllByLabelText('姓名')[1], {target:{value:'合成孩子'}});
  await enterDate('生日','2020-01-01',1);
  fireEvent.click(screen.getAllByLabelText('男')[1]);
  fireEvent.click(screen.getAllByLabelText('是')[1]);
  const scanner = screen.getAllByText('scan')[1];
  fireEvent.click(scanner);
  const confirm = vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  try {
    fireEvent.click(screen.getByLabelText('長輩'));
    expect(confirm).toHaveBeenCalledWith(getMessages('zh-Hant').registrations.discardPassport);
    expect(screen.getByLabelText('孩子')).toBeChecked();
    expect(scanner).toBeInTheDocument();
    expect(screen.getAllByLabelText('護照號碼')[1]).toHaveValue('DOC9999');
    expect(screen.getByRole('button',{name:'預覽'})).toBeVisible();
    fireEvent.click(screen.getByLabelText('長輩'));
    expect(screen.getByLabelText('長輩')).toBeChecked();
    expect(scanner).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('護照號碼')[1]).toHaveValue('');
    expect(screen.queryByRole('button',{name:'預覽'})).toBeNull();
    fireEvent.click(screen.getAllByLabelText('稍後補填')[0]);
    fireEvent.change(screen.getAllByLabelText('姓名')[1], {target:{value:'合成長輩'}});
    await enterDate('生日','1950-02-01',1);
    expect(confirm).toHaveBeenCalledTimes(2);
    for (const [label,value] of Object.entries({[surname]:'SMITH',[givenNames]:'TEST',護照號碼:'NEW12345'}))
      fireEvent.change(screen.getByLabelText(label), {target:{value}});
    await enterDate('護照效期','2032-01-01');
    await chooseCountry('國籍','Japan','日本');
    await chooseCountry('核發國','美國','美國');
    acknowledge();
    const send = screen.getByRole('button',{name:'確認報名'});
    expect(send).toBeDisabled();
    fireEvent.click(screen.getAllByLabelText('稍後補填')[1]);
    fireEvent.click(send);
    await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
    expect(request.mock.calls.some(([q])=>q.action==='annual_photo_stage')).toBe(false);
    const participants = request.mock.calls.find(([q])=>q.action==='annual_authorize')![0].participants as Record<string,unknown>[];
    expect(participants[1]).toMatchObject({kind:'elder',registrationName:'合成長輩',guest:{birthDate:'1950-02-01'}});
    expect(participants[1]).not.toHaveProperty('attachmentVersion');
  } finally {
    confirm.mockRestore();
  }
}, 15000);

it('keeps the guest passport when filling blank identity fields after scanning', async () => {
  start();
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true,eventPhotoEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  fireEvent.click(screen.getAllByText('scan')[1]);
  const confirm = vi.spyOn(window,'confirm').mockReturnValue(false);
  try {
    const name = screen.getAllByLabelText('姓名')[1];
    await userEvent.type(name,'合成孩子');
    await enterDate('生日','2020-01-01',1);
    fireEvent.click(screen.getAllByLabelText('男')[1]);
    expect(confirm).not.toHaveBeenCalled();
    expect(name).toHaveValue('合成孩子');
    fireEvent.change(name,{target:{value:'合成乙'}});
    expect(confirm).toHaveBeenCalledOnce();
    expect(name).toHaveValue('合成孩子');
    expect(screen.getByRole('button',{name:'預覽'})).toBeVisible();
    expect(screen.getAllByLabelText('護照號碼')[1]).toHaveValue('DOC9999');
  } finally {
    confirm.mockRestore();
  }
});

it('clears a held guest photo once when replacing a person in the same category', async () => {
  start();
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true,eventPhotoEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  const name = screen.getAllByLabelText('姓名')[1];
  fireEvent.change(name,{target:{value:'合成甲'}});
  await enterDate('生日','2020-01-01',1);
  fireEvent.click(screen.getAllByText('photo without OCR')[1]);
  fireEvent.click(screen.getAllByLabelText('稍後補填')[1]);
  expect(screen.getByText(/這張照片不會隨報名送出/)).toBeVisible();
  const confirm = vi.spyOn(window,'confirm').mockReturnValue(true);
  try {
    await userEvent.clear(name);
    await userEvent.type(name, '乙乙');
    expect(confirm).toHaveBeenCalledOnce();
    fireEvent.click(screen.getAllByLabelText('填寫')[1]);
    expect(screen.queryByRole('button',{name:'預覽'})).toBeNull();
    fireEvent.click(screen.getAllByText('scan')[1]);
    await enterDate('生日','2019-01-01',1);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button',{name:'預覽'})).toBeNull();
    expect(screen.getAllByLabelText('護照號碼')[1]).toHaveValue('');
  } finally {
    confirm.mockRestore();
  }
}, 15000);

it.each(['child','elder'])('appends a %s without a passport or photo before the deadline', async kind => {
  const {lookup, submit, subjectId} = addFamilyFixture('empty');
  const fallback = lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_guests') return {subjects:[subjectId]};
    if (body.action === 'annual_review') return {...source, guestEnabled:true, dependents:[], eventPhotoEnabled:true, eventPhotoRequired:true};
    return fallback(body, auth, signal);
  });
  const panel = await openFamilyPanel();
  fireEvent.click(await panel.findByText('＋ 手動新增'));
  await screen.findByLabelText('姓名');
  if (kind === 'elder') fireEvent.click(screen.getByLabelText('長輩'));
  fireEvent.change(screen.getByLabelText('姓名'), {target: {value:'合成家人'}});
  await enterDate('生日',kind === 'child' ? '2020-01-01' : '1950-01-01');
  fireEvent.click(screen.getByLabelText('男'));
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByLabelText('稍後補填'));
  expect(screen.queryByText('photo without OCR')).toBeNull();
  expect(screen.getByText(/家屬的護照資料和照片請一起後補/)).toBeVisible();
  acknowledge();
  fireEvent.click(screen.getByRole('button',{name:'新增家人'}));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(lookup.mock.calls.some(([q])=>q.action==='annual_photo_stage')).toBe(false);
  expect(lookup.mock.calls.find(([q])=>q.action==='annual_authorize')![0].participants).toMatchObject([
    {useCurrentProfile:true},{kind,choice:'pending'},
  ]);
});

it('allows an expired saved passport with its required photo and no ticket confirmation', async () => {
  const travelVersion = crypto.randomUUID();
  const photoVersion = crypto.randomUUID();
  const attachmentVersion = crypto.randomUUID();
  const {submit} = start(travelVersion);
  const expired = {...examplePassport, passportExpiry: '2000-01-01'};
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, travelVersion, passport: expired,
      passportSync: {version: travelVersion, photoVersion}, eventPhotoEnabled: true, eventPhotoRequired: true};
    if (body.action === 'annual_photo_source_preview') return {version: photoVersion, imageBase64: '_9j_2Q'};
    if (body.action === 'annual_photo_stage') return {attachmentVersion};
    if (body.action === 'annual_authorize') return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    throw Error('unexpected command');
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  acknowledge();
  expect(screen.getByText(new RegExp(getMessages('zh-Hant').registrations.passportRenewalHint))).toBeVisible();
  const confirm = screen.getByRole('button', {name: '確認報名'});
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name: '預覽會員照片'}));
  fireEvent.load(await screen.findByRole('img', {name: '預覽護照照片'}));
  fireEvent.click(await screen.findByRole('button', {name: '確認沿用'}));
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  const calls = vi.mocked(annualRequest).mock.calls;
  expect(calls.find(([body]) => body.action === 'annual_photo_stage')?.[0]).toMatchObject({sourcePhotoVersion: photoVersion, travelVersion});
  const [participant] = calls.find(([body]) => body.action === 'annual_authorize')![0].participants as Record<string, unknown>[];
  expect(participant).toMatchObject({travelVersion, attachmentVersion, choice: 'office'});
  expect(participant).not.toHaveProperty('passportConfirmed');
  expect(participant).not.toHaveProperty('updatePassport');
});

it('adds an event alias to the same saved passport and reuses its confirmed photo', async () => {
  const travelVersion = crypto.randomUUID();
  const photoVersion = crypto.randomUUID();
  const attachmentVersion = crypto.randomUUID();
  const {submit} = start(travelVersion);
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, travelVersion, passport: examplePassport,
      passportSync: {version: travelVersion, photoVersion}, eventPhotoEnabled: true, eventPhotoRequired: true};
    if (body.action === 'annual_photo_source_preview') return {version: photoVersion, imageBase64: '_9j_2Q'};
    if (body.action === 'annual_photo_stage') return {attachmentVersion};
    if (body.action === 'annual_authorize') return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    throw Error('unexpected command');
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  acknowledge();
  fireEvent.click(screen.getByRole('button', {name: '預覽會員照片'}));
  fireEvent.load(await screen.findByRole('img', {name: '預覽護照照片'}));
  fireEvent.click(await screen.findByRole('button', {name: '確認沿用'}));
  await waitFor(() => expect(screen.getByRole('button', {name: '預覽'})).toHaveFocus());
  fireEvent.change(screen.getByLabelText('護照外文別名（選填）'), {target:{value:'EVENT ALIAS'}});
  const confirm = screen.getByRole('button', {name: '確認報名'});
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  const staged = vi.mocked(annualRequest).mock.calls.find(([body]) => body.action === 'annual_photo_stage')?.[0];
  expect(staged).toMatchObject({sourcePhotoVersion:photoVersion, passport:{passportAlias:'EVENT ALIAS'}});
  expect(staged).not.toHaveProperty('travelVersion');
});

it('confirms member photo reuse and keeps a new required photo when deferring or resuming passport text', async () => {
  const travelVersion = crypto.randomUUID();
  const photoVersion = crypto.randomUUID();
  const attachmentVersion = crypto.randomUUID();
  const {submit} = start(travelVersion);
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, travelVersion, passport: examplePassport,
      passportSync: {version: travelVersion, photoVersion}, eventPhotoEnabled: true, eventPhotoRequired: true};
    if (body.action === 'annual_photo_source_preview') return {version: photoVersion, imageBase64: '_9j_2Q'};
    if (body.action === 'annual_photo_stage') return {attachmentVersion};
    if (body.action === 'annual_authorize') return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    throw Error('unexpected command');
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  acknowledge();
  const confirm = screen.getByRole('button', {name: '確認報名'});
  const scan = screen.getByRole('button', {name: 'scan'});
  expect(scan.compareDocumentPosition(screen.getByLabelText('護照號碼')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByRole('button', {name: /請先填寫.*護照照片/}));
  expect(scan).toHaveFocus();
  fireEvent.click(screen.getByRole('button', {name: '預覽會員照片'}));
  expect(confirm).toBeDisabled();
  const image = await screen.findByRole('img', {name: '預覽護照照片'});
  expect(screen.queryByRole('button', {name: '確認沿用'})).toBeNull();
  fireEvent.load(image);
  fireEvent.click(await screen.findByRole('button', {name: '確認沿用'}));
  await waitFor(() => expect(screen.getByRole('button', {name: '預覽'})).toHaveFocus());
  expect(confirm).toBeEnabled();
  fireEvent.click(screen.getByRole('radio', {name: '稍後補填'}));
  expect(screen.queryByLabelText('護照號碼')).toBeNull();
  expect(screen.getByText('護照資料與照片都可以後補。')).toBeVisible();
  expect(confirm).toBeEnabled();
  expect(screen.queryByRole('button', {name:'scan'})).toBeNull();
  fireEvent.click(screen.getByRole('radio', {name: '填寫'}));
  fireEvent.click(screen.getByText('photo without OCR'));
  expect(screen.getByLabelText('護照號碼')).toHaveValue(examplePassport.passportNumber);
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/我確認.*同一本護照/));
  expect(confirm).toBeEnabled();
  fireEvent.click(screen.getByText('photo without OCR'));
  expect(screen.getByLabelText(/我確認.*同一本護照/)).not.toBeChecked();
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText('護照號碼'), {target:{value:'NEW9988'}});
  expect(screen.queryByLabelText(/我確認.*同一本護照/)).toBeNull();
  fireEvent.change(screen.getByLabelText('護照號碼'), {target:{value:examplePassport.passportNumber}});
  expect(confirm).toBeDisabled();
  const discard = vi.spyOn(window,'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('radio', {name: '稍後補填'}));
  discard.mockRestore();
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  expect(vi.mocked(annualRequest).mock.calls.some(([body])=>body.action==='annual_photo_stage')).toBe(false);
});

it.each([[overseasLabel, overseasId], [specialLabel, specialId]])(
  'records %s separately with an event passport but without booking or profile changes', async (label, option) => {
    const version = crypto.randomUUID();
    const {review, submit} = start(version, undefined, undefined, extendedForm);
    const prime = () => vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId: id})
      .mockResolvedValueOnce({
        ...source, needsEnabled: true, travelVersion: version, passport: examplePassport,
        passportSync: {version, photoUpload: true, photoVersion: crypto.randomUUID()},
      });
    prime();
    fireEvent.click(await screen.findByText('報名'));
    const group = within(await screen.findByRole('group', {name: '機票如何安排'}));
    const assisted = group.getByRole('radio', {name: '教會協助'});
    expect(group.getAllByRole('radio')).toEqual([
      assisted, group.getByRole('radio', {name: overseasLabel}), group.getByRole('radio', {name: specialLabel}),
    ]);
    expect(assisted).toBeChecked();
    expect(screen.queryByLabelText('自行購票或有特殊情況')).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(9);
    fireEvent.click(screen.getByLabelText('是'));
    fireEvent.click(screen.getByLabelText(overseasLabel));
    fireEvent.click(assisted);
    fireEvent.click(screen.getByText('scan'));
    expect(screen.getByLabelText('護照號碼')).toHaveValue('DOC9999');
    fireEvent.click(screen.getByLabelText(label));
    expect(screen.getByLabelText('護照號碼')).toHaveValue('DOC9999');
    const needs = '餐食需求\n行動協助';
    fireEvent.change(screen.getByLabelText(/測試會員 特殊需求/), {target: {value: needs}});
    acknowledge();
    prime();
    fireEvent.click(screen.getByText('確認報名'));
    expect(await screen.findByText('報名已送出')).toBeVisible();
    const request = vi.mocked(annualRequest).mock.calls.at(-1)![0];
    expect(request).toMatchObject({
      action: 'annual_authorize',
      participants: [{choice: 'independent', delegateToOffice: false, needs,
        emergencyContact: {name: '合成聯絡人0', phone: '+886912345670'}}],
    });
    expect(request.participants).toMatchObject([{passport:{passportNumber:'DOC9999'}}]);
    expect(JSON.stringify(request)).not.toMatch(/passportConfirmed|updatePassport|travelVersion|photoVersion|imageBase64/i);
    for (const call of [review, submit]) {
      expect(call).toHaveBeenCalledOnce();
      expect(JSON.stringify(call.mock.calls[0][0])).not.toMatch(/emergency|合成聯絡人|912345670/);
      expect(call.mock.calls[0][0].application.people).toEqual([[
        {question: first, values: [yes]}, {question: flight, values: [option]},
      ]]);
    }
  },
);

it.each([
  ['zh-Hant', '海外', '特殊狀況'], ['zh-Hans', '海外', '特殊状况'], ['en', 'Overseas', 'Special circumstances'],
  ['ja', '海外', '特別な事情'], ['ko', '해외', '특수 상황'],
] as const)('uses short flight labels without the contact suffix in %s', (locale, overseas, specialCircumstances) => {
  const t = getMessages(locale).registrations;
  expect(t).toMatchObject({overseas, specialCircumstances});
  expect(new Set([t.assisted, t.overseas, t.specialCircumstances]).size).toBe(3);
});

it.each([overseasId, specialId, office])('refuses a partial flight list missing %s', async missing => {
  const partial = structuredClone(extendedForm);
  const travel = partial.Pages[0].Questions.find(q => q.ID === flight)!;
  travel.Options = travel.Options!.filter(o => o.ID !== missing);
  const {review, submit} = start(undefined, undefined, undefined, partial);
  fireEvent.click(await screen.findByRole('button', {name: '報名'}));
  expect(await screen.findByText(getMessages('zh-Hant').registrations.failed)).toBeVisible();
  expect(screen.queryByLabelText('自行購票或有特殊情況')).toBeNull();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it('requires only the three active choices on early admission', async () => {
  const {review, submit} = start();
  fireEvent.click(await screen.findByRole('button', {name: '報名'}));
  fireEvent.click(await screen.findByText('活動詳情'));
  expect(screen.getByText('活動細節')).toBeVisible();
  expect(await screen.findByLabelText('教會協助')).toBeChecked();
  expect(screen.getAllByRole('radio')).toHaveLength(9);
  fireEvent.click(screen.getByLabelText(overseasLabel));
  fireEvent.click(screen.getByLabelText('是'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByRole('button', {name: '確認報名'}));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(vi.mocked(annualRequest).mock.calls.at(-1)![0]).toMatchObject({
    action: 'annual_authorize', dataUseConsent: true,
  });
  expect(review.mock.calls[0][0]).toMatchObject({
    mode: 'live',
    subjects: [id],
    application: {
      people: [
        [
          {question: first, values: [yes]},
          {question: flight, values: [overseasId]},
        ],
      ],
    },
  });
  expect(submit).toHaveBeenCalledWith(review.mock.calls[0][0], expect.any(AbortSignal));
});
it.each(['pending', 'office', 'independent'])(
  'loads profile on entry and submits %s without another sync',
  async (choice) => {
    const travelVersion = choice === 'pending' ? undefined : crypto.randomUUID();
    const {submit} = start(travelVersion);
    fireEvent.click(await screen.findByRole('button', {name: '報名'}));
    expect(await screen.findByDisplayValue('測試會員')).toBeVisible();
    if (travelVersion) expect(screen.queryByText('沿用會員護照')).toBeNull();
    if (choice === 'independent') fireEvent.click(screen.getByLabelText(overseasLabel));
    fireEvent.click(screen.getByLabelText('是'));
    if(choice==='pending') deferPassports();
    acknowledge();
    fireEvent.click(screen.getByRole('button', {name: '確認報名'}));
    expect(await screen.findByText('報名已送出')).toBeVisible();
    const body = vi.mocked(annualRequest).mock.calls.at(-1)![0];
    expect(body).toMatchObject({
      action: 'annual_authorize',
      dataUseConsent: true,
      participants: [{subjectId: id, choice, delegateToOffice: choice !== 'independent'}],
    });
    if (choice === 'pending') expect(JSON.stringify(body)).not.toContain('travelVersion');
    else expect(body.participants).toMatchObject([{travelVersion}]);
    expect(vi.mocked(annualRequest).mock.calls.some(([r]) => r.action === 'annual_profile_update')).toBe(
      false,
    );
    expect(submit).toHaveBeenCalledWith(body.submission, expect.any(AbortSignal));
    expect(JSON.stringify(body.submission)).not.toContain('0900000000');
  },
);
it('amends the same receipt and never creates a second submission', async () => {
  const entryId = crypto.randomUUID(),
    revision = crypto.randomUUID(),
    travelVersion = crypto.randomUUID();
  api.query.mockResolvedValue({
    rows: [
      {
        ...event,
        mode: 'none',
        phase: 'closed',
        ticketFollowUp: true,
        receipt: {entryId, mode: 'live', state: 'pending', submittedAt: new Date().toISOString()},
      },
    ],
  });
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({entryId, revision, travelVersion, state: 'missing'})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'review'});
  render(directory());
  fireEvent.click(await screen.findByRole('button', {name: getMessages('zh-Hant').registrations.manageShort}));
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByRole('button', {name: '使用會員護照 · 教會協助'}));
  await waitFor(() => expect(screen.getByText('已更新原報名')).toBeVisible());
  expect(vi.mocked(annualRequest).mock.calls[2][0]).toEqual({
    action: 'annual_ticket_amend',
    eventId: event.eventId,
    entryId,
    revision,
    subjectId: id,
    travelVersion,
    delegateToOffice: true,
  });
});

it('limits leaving the family group and requesting cancellation to the selected confirmed entry', async () => {
  const entryId = crypto.randomUUID(),
    entryVersion = crypto.randomUUID(),
    revision = crypto.randomUUID();
  api.query.mockResolvedValue({
    rows: [
      {
        ...event,
        mode: 'live',
        phase: 'open',
        receipt: {
          entryId,
          entryVersion,
          mode: 'live',
          state: 'confirmed',
          submittedAt: new Date().toISOString(),
        },
      },
    ],
  });
  vi.mocked(annualRequest).mockResolvedValue({subjectId: id});
  api.group
    .mockResolvedValueOnce({joined: true, automatic: true, revision, rows: [{label: '家人'}]})
    .mockResolvedValueOnce({joined: false});
  api.cancel.mockResolvedValue({entryId, state: 'cancel_pending'});
  render(directory());
  fireEvent.click(await screen.findByRole('button', {name: getMessages('zh-Hant').registrations.manageShort}));
  fireEvent.click(await screen.findByText('退出本場同行'));
  fireEvent.click(screen.getByText('確定退出'));
  expect(await screen.findByText('已退出本場同行')).toBeVisible();
  expect(api.group.mock.calls[1][1]).toMatchObject({entryId, subjectId: id, action: 'leave', revision});
  fireEvent.click(screen.getByText('申請取消報名'));
  expect(api.cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('確認申請取消整筆報名'));
  expect(api.cancel).toHaveBeenCalledWith(
    event.eventId,
    entryId,
    expect.objectContaining({entryVersion, eventVersion: event.eventVersion}),
    expect.any(AbortSignal),
  );
});

it('does not treat another tab’s existing receipt as proof that this submission arrived', async () => {
  const {submit} = start();
  const receipt = {mode: 'live', entryId: crypto.randomUUID(), state: 'pending'};
  submit.mockImplementationOnce(async () => {
    api.query.mockResolvedValueOnce({rows: [{...event, receipt, annualOperationId: crypto.randomUUID(),
      participants: [{subjectId: id, position: 1, state: 'active'}, {subjectId: crypto.randomUUID(), state: 'active'}],
    }]});
    throw Error('lost response');
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('否'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  const labels = getMessages('zh-Hant').registrations;
  expect(await screen.findByRole('alert')).toHaveTextContent(labels.checkParty);
  expect(screen.queryByText(labels.registered)).toBeNull();
  expect(submit).toHaveBeenCalledOnce();
});

it('recovers the same authorization when its response was lost without resending travel data', async () => {
  const travelVersion = crypto.randomUUID();
  const {submit} = start(travelVersion);
  fireEvent.click(await screen.findByRole('button', {name: '報名'}));
  fireEvent.click(await screen.findByLabelText('否'));
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, travelVersion, passport: examplePassport})
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementationOnce(async (body) => ({
      operationId: (body.submission as {operationId: string}).operationId,
      expiresAt: newExpiry(),
    }));
  acknowledge();
  fireEvent.click(screen.getByRole('button', {name: '確認報名'}));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  const [write, read] = vi
    .mocked(annualRequest)
    .mock.calls.slice(-2)
    .map((args) => args[0]);
  expect(write.action).toBe('annual_authorize');
  expect(read).toEqual({
    action: 'annual_resume',
    submission: write.submission,
    participants: [{subjectId: id, kind: 'self', choice: 'office'}],
  });
  expect(submit).toHaveBeenCalledOnce();
});

function dateSegments(label: string, index = 0) {
  return within(screen.getAllByRole('group', {name: label})[index]).getAllByRole('spinbutton');
}

function expectDate(label: string, iso: string) {
  const segments = dateSegments(label);
  const [year, month, day] = iso.split('-').map(Number);
  for (const [unit, value] of Object.entries({year, month, day})) {
    expect(segments.find((s) => s.dataset.type === unit)).toHaveAttribute('aria-valuenow', String(value));
  }
}

async function enterDate(label: string, iso: string, index = 0) {
  const segments = dateSegments(label, index);
  const [year, month, day] = iso.split('-');
  for (const [unit, value] of Object.entries({year, month, day})) {
    // Target this segment so a timed-out test cannot keep typing into the next form.
    const segment = segments.find(s => s.dataset.type === unit)!;
    fireEvent(segment, new InputEvent('beforeinput', {inputType:'insertText', data:value, bubbles:true, cancelable:true}));
    await waitFor(() => expect(segment).toHaveAttribute('aria-valuenow', String(Number(value))));
  }
}

it('keeps contact fields inline and removes the passport explainer and footer', async () => {
  start();
  fireEvent.click(await screen.findByRole('button', {name: '報名'}));
  expect(await screen.findByLabelText('姓名')).toHaveValue('測試會員');
  expect(screen.queryByLabelText('姓氏')).toBeNull();
  expect(screen.queryByLabelText('我的姓名不分姓氏與名字')).toBeNull();
  expectDate('生日', '1990-03-11');
  expect(within(screen.getByRole('group', {name: '性別'})).getByRole('radio', {name: '女'})).toBeChecked();
  expect(screen.getByLabelText('手機')).toHaveValue('900000000');
  expect(screen.getByDisplayValue('demo@example.invalid')).toBeVisible();
  expect(screen.queryByText(/沒有護照也可以先報名|送出即同意|選擇代訂即委託/)).toBeNull();
  expect(screen.queryByText(/委託辦公室使用訂票資料|照護照填寫，保留/)).toBeNull();
  expect(screen.getByRole('checkbox', {name: /我已閱讀並同意/})).toHaveAccessibleDescription(/選擇「教會協助」即委託辦公室訂票/);
  expect(screen.queryByText('填寫護照')).toBeNull();
  expect(screen.getByLabelText('護照號碼')).toBeVisible();
  expect(screen.getByLabelText('護照號碼')).toBeRequired();
  fireEvent.click(screen.getByLabelText(overseasLabel));
  expect(screen.getByLabelText('護照號碼')).toBeRequired();
  fireEvent.change(screen.getByLabelText('姓名'), {target: {value: '新名字'}});
  expect(annualRequest).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', {name: '確認報名'})).toBeVisible();
});

it('creates incomplete sections in one submit and registers with verified new versions', async () => {
  const {review, submit} = start();
  const versions = {
    subjectId: id,
    basicVersion: source.basicVersion,
    additionalVersion: source.additionalVersion,
  };
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({
      expiresAt: newExpiry(),
      values: {},
      missingFields: ['name', 'birthday', 'gender', 'phone'],
      editable: {
        familyName: '', givenName: '',
        birthDate: '',
        gender: '',
        mobile: '',
        email: source.editable.email,
      },
    })
    .mockResolvedValueOnce(versions);
  fireEvent.click(await screen.findByText('報名'));
  await screen.findByLabelText('姓名');
  for (const [label, value] of Object.entries({
    姓名: '測試會員',
    手機: '+886 900 000 000',
  }))
    fireEvent.change(screen.getByLabelText(label), {target: {value}});
  await enterDate('生日', '1990-03-11');
  const choices = within(screen.getByRole('group', {name: '性別'}));
  expect(choices.getAllByRole('radio')).toHaveLength(2);
  expect(choices.queryByRole('radio', {name: '未提供'})).toBeNull();
  expect(choices.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
  await userEvent.click(choices.getByRole('radio', {name: '女'}));
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByLabelText(overseasLabel));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('更新會員資料並報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  const calls = vi.mocked(annualRequest).mock.calls.map(([body]) => body);
  expect(calls.filter((c) => c.action === 'annual_profile_update')).toEqual([
    expect.objectContaining({
      subjectId: id,
      updateProfile: true,
      basicVersion: null,
      additionalVersion: null,
      editable: {
        gender: 'female',
        birthDate: '1990-03-11',
        mobile: '+886900000000',
      },
    }),
  ]);
  expect(calls.at(-1)).toMatchObject({action: 'annual_authorize', participants: [versions]});
  expect(submit).toHaveBeenCalledOnce();
  expect(JSON.stringify([review.mock.calls, submit.mock.calls])).not.toMatch(
    /測試|900000000|demo@|1990-03-11/,
  );
});
it.each([true, false])(
  'stops registration if applicant changes conflict or cannot be reread (saved=%s)',
  async (saved) => {
    const {review, submit} = start();
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.change(await screen.findByLabelText('手機'), {target: {value: '0923456789'}});
    fireEvent.click(screen.getByLabelText('否'));
    if (saved)
      vi.mocked(annualRequest).mockResolvedValueOnce({
        subjectId: id,
        basicVersion: source.basicVersion,
        additionalVersion: source.additionalVersion,
      });
    vi.mocked(annualRequest).mockRejectedValueOnce({status: 412});
    deferPassports();
    acknowledge();
    fireEvent.click(screen.getByText('更新會員資料並報名'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      saved ? '會員資料已更新，報名尚未完成。' : '會員資料已變更，請重新核對。',
    );
    expect(review).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  },
);
it('never badges an unverified email or writes before verification', async () => {
  start();
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, missingFields: ['email']});
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByText('請先驗證電子信箱')).toBeVisible();
  expect(screen.queryByText(source.editable.email)).toBeNull();
  fireEvent.click(screen.getByLabelText('是'));
  acknowledge();
  expect(screen.getByText('確認報名')).toBeDisabled();
  expect(annualRequest).toHaveBeenCalledTimes(2);
});

async function chooseCountry(field: string, query: string, country: string) {
  await userEvent.click(screen.getByRole('button', {name: new RegExp(field), expanded: false}));
  const input = await screen.findByRole('searchbox', {name: field});
  fireEvent.change(input, {target: {value: query}});
  await userEvent.click(await screen.findByRole('option', {name: country}));
}

it.each([true, false])(
  'syncs manual passport only when the profile permits it (eligible=%s)',
  async (eligible) => {
    start();
    vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId: id})
      .mockResolvedValueOnce({...source, ...(eligible ? {passportSync: {version: null}} : {})});
    fireEvent.click(await screen.findByText('報名'));
    await screen.findByLabelText('護照號碼');
    for (const [label, value] of Object.entries({
      [surname]: 'DE LA CRUZ',
      [givenNames]: 'YI-EN',
      '護照外文別名（選填）': 'SAMPLE ALIAS',
      護照號碼: 'TEST12345',
    }))
      fireEvent.change(screen.getByLabelText(label), {target: {value}});
    await enterDate('護照效期', '2032-01-01');
    await chooseCountry('國籍', 'Japan', '日本');
    await chooseCountry('核發國', '美國', '美國');
    fireEvent.click(screen.getByLabelText('是'));
    vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId: id})
      .mockResolvedValueOnce({...source, ...(eligible ? {passportSync: {version: null}} : {})});
    acknowledge();
    fireEvent.click(screen.getByText(eligible ? '更新會員資料並報名' : '確認報名'));
    expect(await screen.findByText('報名已送出')).toBeVisible();
    const write = vi.mocked(annualRequest).mock.calls.at(-1)![0];
    expect(write).toMatchObject({
      action: 'annual_authorize',
      dataUseConsent: true,
      participants: [{kind: 'self', choice: 'office', passportConfirmed: true, passport: {passportFamilyName: 'DE LA CRUZ', passportGivenName: 'YI-EN', passportAlias: 'SAMPLE ALIAS', passportNumber: 'TEST12345', passportExpiry: '2032-01-01', nationality: 'JP', issuingCountry: 'US'}}],
    });
    if (eligible)
      expect(write.participants).toMatchObject([{updatePassport: true, passportProfileVersion: null}]);
    else expect(JSON.stringify(write.participants)).not.toMatch(/updatePassport|passportProfileVersion/);
    expect(JSON.stringify(write.submission)).not.toContain('TEST12345');
  },
);

it.each(['unchanged', 'new', 'replace', 'remove', 'independent', 'later'])(
  'sends a photo only on deliberate new selection (%s)',
  async (mode) => {
    const {review, submit} = start();
    const version = crypto.randomUUID();
    const photoVersion = mode === 'new' ? undefined : crypto.randomUUID();
    const travelVersion = photoVersion ? version : undefined;
    vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId: id})
      .mockResolvedValueOnce({
         ...source,
         travelVersion,
         ...(travelVersion && {passport: examplePassport}),
         passportSync: {version: travelVersion ?? null, photoUpload: true, photoVersion},
      });
    fireEvent.click(await screen.findByText('報名'));
    if (travelVersion) {
      expect(await screen.findByDisplayValue(examplePassport.passportNumber)).toBeVisible();
    } else await screen.findByLabelText('護照號碼');
    if (mode !== 'unchanged') {
      fireEvent.click(screen.getByText('scan'));
      expect(screen.getByLabelText('護照號碼')).toHaveValue('DOC9999');
      expect(screen.getByLabelText(surname)).toHaveValue(travelVersion ? examplePassport.passportFamilyName : 'DEMO');
      expect(screen.getByLabelText(givenNames)).toHaveValue(travelVersion ? examplePassport.passportGivenName : 'TEST');
      expect(annualRequest).toHaveBeenCalledTimes(2);
    }
    if (mode === 'remove') {
      fireEvent.click(screen.getByText('remove'));
      expect(screen.queryByText('沿用會員護照')).toBeNull();
      expect(screen.getByLabelText('護照號碼')).toHaveValue(examplePassport.passportNumber);
    }
    if (mode === 'later') {
      const confirm = vi.spyOn(window,'confirm').mockReturnValue(true);
      fireEvent.click(screen.getByLabelText('稍後補件'));
      expect(confirm).toHaveBeenCalledOnce();
      confirm.mockRestore();
    }
    if (mode === 'independent') fireEvent.click(screen.getByLabelText(overseasLabel));
    const send = ['replace', 'new'].includes(mode);
    fireEvent.click(screen.getByLabelText('否'));
    vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId: id})
      .mockResolvedValueOnce({
         ...source,
         travelVersion,
         ...(travelVersion && {passport: examplePassport}),
         passportSync: {version: travelVersion ?? null, photoUpload: true, photoVersion},
      });
    acknowledge();
    fireEvent.click(screen.getByText(send ? '更新會員資料並報名' : '確認報名'));
    expect(await screen.findByText('報名已送出')).toBeVisible();
    const write = vi.mocked(annualRequest).mock.calls.at(-1)![0];
    if (send)
      expect(write).toMatchObject({
        action: 'annual_authorize_photo',
        dataUseConsent: true,
        imageBase64: 'SyntheticImage',
        photoVersion: photoVersion ?? null,
        participants: [
          {
            updatePassport: true,
            passportProfileVersion: travelVersion ?? null,
            passport: {passportNumber: 'DOC9999'},
          },
        ],
      });
    else {
      expect(write.action).toBe('annual_authorize');
      expect(JSON.stringify(write)).not.toMatch(
        /imageBase64|photoVersion|SyntheticImage|updatePassport/,
      );
    }
    if (mode === 'independent') expect(write.participants).toMatchObject([{passport:{passportNumber:'DOC9999'}}]);
    else if (!send) expect(JSON.stringify(write)).not.toContain('DOC9999');
    if (send || mode === 'unchanged' || mode === 'remove')
      expect(write.participants).toMatchObject([{passportConfirmed: true}]);
    else expect(JSON.stringify(write)).not.toContain('passportConfirmed');
    expect(JSON.stringify([review.mock.calls, submit.mock.calls])).not.toMatch(/SyntheticImage|DOC9999/);
  },
);
it('blocks partially filled passport but permits clearing and submitting for later', async () => {
  start();
  fireEvent.click(await screen.findByText('報名'));
  const field = await screen.findByLabelText('護照號碼');
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.change(field, {target: {value: 'ABC'}});
  acknowledge();
  expect(screen.getByText('確認報名')).toBeDisabled();
  fireEvent.change(field, {target: {value: ''}});
  expect(screen.getByText('確認報名')).toBeDisabled();
  const confirm = vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  deferPassports();
  expect(screen.getByLabelText('填寫')).toBeChecked();
  deferPassports();
  confirm.mockRestore();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(vi.mocked(annualRequest).mock.calls.at(-1)![0].participants).toMatchObject([{choice: 'pending'}]);
});

it('keeps manual edits without a prompt when rescanning or validation fails', async () => {
  const {submit} = start();
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, passportSync: {version: null, photoUpload: true}});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByText('scan'));
  const number = screen.getByLabelText('護照號碼');
  fireEvent.change(number, {target: {value: 'FIX12345'}});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    fireEvent.click(screen.getByText('scan'));
    expect(confirm).not.toHaveBeenCalled();
    expect(number).toHaveValue('FIX12345');
    fireEvent.click(screen.getByLabelText('否'));
    vi.mocked(annualRequest).mockRejectedValueOnce({status: 400});
    acknowledge();
    fireEvent.click(screen.getByText('更新會員資料並報名'));
    expect(await screen.findByRole('alert')).toHaveTextContent('請檢查會員資料');
    expect(number).toHaveValue('FIX12345');
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('remove'));
    expect(number).toHaveValue('FIX12345');
    expect(screen.getByLabelText(surname)).toHaveValue('');
    expect(screen.getByLabelText(givenNames)).toHaveValue('');
  } finally {
    confirm.mockRestore();
  }
});

it('keeps saved document expiry unconfirmed and omits all stale versions for independent travel', async () => {
  const version = crypto.randomUUID();
  const {review} = start(version);
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('否'));
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(review.mock.calls[0][0].application.people[0][2].values).toEqual([
    '7c12965c-8e8d-4e35-aabc-e32f050ed27e',
  ]);
});

it('allows a household lookup outage to fall back to a single applicant with a retry', async () => {
  start();
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId: id}).mockRejectedValueOnce({status: 503});
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByText(/暫時無法取得家屬資料/)).toBeVisible();
  expect(vi.mocked(annualRequest).mock.calls[2][0]).not.toHaveProperty('includeDependents');
  expect(screen.queryByText(/新增家屬/)).toBeNull();
  fireEvent.click(screen.getByLabelText('是'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
});

it('suspends a mixed party on a self-only fallback and restores the same guests on retry', async () => {
  const {submit} = start();
  const guest = {subjectId: crypto.randomUUID(), kind: 'child', registrationName: '原有孩子',
    basicVersion: crypto.randomUUID(), additionalVersion: crypto.randomUUID()};
  let unavailable = false;
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action !== 'annual_review') throw Error();
    if (unavailable && body.includeDependents) throw {status: 503};
    return {...source, guestEnabled: true, dependents: body.includeDependents ? [guest] : []};
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByText(/新增家屬/, {selector: 'summary'}));
  fireEvent.click(screen.getByRole('button', {name: '原有孩子'}));
  fireEvent.click(screen.getByRole('button', {name: /新增家屬/}));
  const names = screen.getAllByLabelText('姓名');
  fireEvent.change(names[2], {target: {value: '手填家人'}});
  fireEvent.click(screen.getByLabelText('長輩'));
  await enterDate('生日', '2020-01-01', 1);
  fireEvent.blur(dateSegments('生日', 1)[2]);
  expect(screen.getByText('這個類型限年滿 18 歲。')).toBeVisible();
  fireEvent.click(screen.getByLabelText('孩子'));
  expect(screen.queryByText('這個類型限年滿 18 歲。')).toBeNull();
  const hidden = vi.spyOn(document, 'hidden', 'get');
  try {
    unavailable = true;
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    const alert = await screen.findByText(/暫時無法讀取家庭名單/);
    expect(screen.queryByRole('button', {name: '確認報名'})).toBeNull();
    expect(names[1]).not.toBeVisible();
    unavailable = false;
    fireEvent.click(within(alert).getByRole('button'));
    await waitFor(() => expect(screen.getByDisplayValue('手填家人')).toBeVisible());
    expect(screen.getByDisplayValue('原有孩子')).toBeVisible();
    expect(submit).not.toHaveBeenCalled();
  } finally {
    hidden.mockRestore();
  }
}, 10000);

it('masks a draft in the background and removes only a family member whose authority was revoked', async () => {
  start();
  const guest = {
    subjectId: crypto.randomUUID(),
    kind: 'child',
    registrationName: '原有孩子',
    basicVersion: crypto.randomUUID(),
    additionalVersion: crypto.randomUUID(),
  };
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, dependents: [guest]});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.change(await screen.findByLabelText('姓名'), {target: {value: '保留'}});
  fireEvent.click(screen.getByText(/新增家屬/));
  fireEvent.click(screen.getByRole('button', {name: '原有孩子'}));
  acknowledge();
  fireEvent.click(screen.getAllByLabelText('是')[0]);
  const hidden = vi.spyOn(document, 'hidden', 'get');
  try {
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByDisplayValue('保留')).not.toBeVisible();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(()=>expect(vi.mocked(annualRequest).mock.calls.filter(([body])=>body.action==='annual_review')).toHaveLength(2),{timeout:10000});
    expect(await screen.findByText('同行名單有變動，請重新確認。',{}, {timeout:10000})).toBeVisible();
    expect(screen.getByDisplayValue('保留')).toBeVisible();
    expect(screen.getByLabelText('是')).toBeChecked();
    expect(screen.queryByText('原有孩子')).toBeNull();
    expect(screen.getByRole('checkbox', {name: /我已閱讀並同意/})).not.toBeChecked();
  } finally {
    hidden.mockRestore();
  }
});

it.each([
  [{choice: 'contact'}, '有特殊情況，希望另行聯絡'],
  [{choice: 'independent'}, '機票安排待確認'],
  [{choice: 'independent', ticketChange: 'independent'}, '自行購票'],
  [{choice: 'independent', flightOptionId: overseasId}, overseasLabel],
  [{choice: 'independent', flightOptionId: specialId}, specialLabel],
] as const)('shows the delegated answer %j without requesting ticket data', async (answer, label) => {
  const subjectId = crypto.randomUUID();
  api.query.mockResolvedValue({rows: [{
    ...event,
    delegations: [{
      subjectId, entryId: crypto.randomUUID(), agentVersion: crypto.randomUUID(),
      revision: crypto.randomUUID(), state: 'active', firstTime: true, ...answer,
    }],
  }]});
  vi.mocked(annualRequest).mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') return {people: [{subjectId, kind: 'child', name: '合成孩子'}]};
    throw Error();
  });
  render(directory());
  fireEvent.click(await screen.findByText('我的報名'));
  fireEvent.click(await screen.findByText('管理'));
  const person = await screen.findByRole('button', {name: '合成孩子', expanded: false});
  fireEvent.click(person);
  expect(person).toHaveAttribute('aria-expanded', 'true');
  expect(await screen.findByText(new RegExp(label + '$'))).toBeVisible();
  expect(screen.queryByText(/申請改為自行購票/)).toBeNull();
  expect(vi.mocked(annualRequest).mock.calls.some(([b]) => b.action === 'annual_ticket_status')).toBe(false);
});

it('accepts returned documents from the delegated original entry while contact is pending, without giving whole-entry authority', async () => {
  const entryId = crypto.randomUUID(),
    agentVersion = crypto.randomUUID(),
    returnId = crypto.randomUUID(),
    revision = crypto.randomUUID(),
    subjectId = crypto.randomUUID();
  api.query.mockResolvedValue({
    rows: [
      {
        ...row,
        mode: 'none',
        phase: 'closed',
        delegations: [
          {
            entryId,
            subjectId,
            revision,
            agentVersion,
            returnId,
            contactPending: true,
            state: 'active',
            firstTime: false,
            choice: 'pending',
          },
        ],
      },
    ],
  });
  vi.mocked(annualRequest).mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') return {people: [{subjectId, kind: 'child', name: '合成孩子'}]};
    if (body.action === 'annual_ticket_status')
      return {entryId, agentVersion, revision, returnId, state: 'returned', until: '2099-01-01'};
    if (body.action === 'annual_ticket_manual')
      return {entryId, agentVersion, revision: crypto.randomUUID(), state: 'review'};
    throw Error();
  });
  render(directory());
  fireEvent.click(await screen.findByText('我的報名'));
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByText('護照退回待補正')).toBeVisible();
  fireEvent.click(screen.getByText('補件'));
  expect(screen.getByText(/^待確認聯絡方式/)).toBeVisible();
  expect(screen.queryByText('申請取消報名')).toBeNull();
  fireEvent.click(screen.getByText('local scan'));
  expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTH');
  expect(screen.getByLabelText(surname)).toHaveValue('TEST');
  fireEvent.change(screen.getByLabelText(givenNames), {target: {value: 'MINOR'}});
  await enterDate('護照效期', '2033-09-22');
  await chooseCountry('國籍', 'Japan', '日本');
  await chooseCountry('核發國', '美國', '美國');
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(() => expect(screen.getByText('已更新原報名')).toBeVisible());
  expect(vi.mocked(annualRequest).mock.calls.find(([b])=>b.action==='annual_ticket_manual')![0]).toMatchObject({
    subjectId,
    entryId,
    revision,
    agentVersion,
    returnId,
    action: 'annual_ticket_manual',
    passport: {passportNumber: 'SYNTH', passportFamilyName: 'TEST', passportGivenName: 'MINOR', passportExpiry: '2033-09-22', nationality: 'JP', issuingCountry: 'US'},
  });
  expect(vi.mocked(annualRequest).mock.calls.find(([b])=>b.action==='annual_ticket_manual')![0]).not.toHaveProperty('photo');
});

it.each([
  [false, 'match'], [true, 'match'], [false, 'delayed'], [false, 'other'], [false, 'missing'],
] as const)('checks the exact append after a lost response (split=%s, proof=%s)', async (split, proof) => {
  const entryId = crypto.randomUUID(),
    guest = crypto.randomUUID(),
    revision = crypto.randomUUID();
  const receipt = {
    entryId,
    entryVersion: revision,
    submittedAt: new Date().toISOString(),
    state: 'pending',
    mode: 'live',
  };
  const applicant = {
    subjectId: id,
    position: 1,
    revision,
    state: 'active',
    choice: 'independent',
    ...(split ? {flightOptionId: overseasId} : {}),
    firstTime: true,
  };
  const child = {
    subjectId: guest,
    position: 2,
    revision: crypto.randomUUID(),
    state: 'append_pending',
    choice: split ? 'independent' : 'pending',
    ...(split ? {flightOptionId: specialId} : {}),
    firstTime: false,
  };
  const guestVersion = crypto.randomUUID();
  const record = {...event, form: split ? extendedForm : event.form, mode: 'live', phase: 'open', annualConsent: true, receipt};
  const review = vi.fn(async (body) => ({operationId: body.operationId, state: 'pending', mode: 'live'}));
  const refreshed = Promise.withResolvers<void>();
  const submit = vi.fn(async (body: {operationId: string}) => {
    const appendOperationId = proof === 'match' || proof === 'delayed' ? body.operationId : proof === 'other' ? crypto.randomUUID() : undefined;
    const next = {rows: [{...record, annualOperationId: crypto.randomUUID(), participants: [applicant, {...child, appendOperationId}]}]};
    if (proof === 'delayed') {
      const original = {rows: [{...next.rows[0], participants: [applicant]}]};
      api.query.mockResolvedValueOnce(original).mockResolvedValueOnce(original).mockResolvedValueOnce(original);
    }
    api.query.mockResolvedValueOnce(next).mockImplementation(async () => {
      await refreshed.promise;
      return next;
    });
    throw Error('lost response');
  });
  api.client.mockReturnValue({me: {query: api.query, review, submit}});
  api.query.mockResolvedValue({rows: [{...record, participants: [applicant]}]});
  vi.mocked(annualRequest).mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people')
      return {
        people: (body.subjects as string[]).map((subjectId) => ({
          subjectId,
          kind: subjectId === id ? 'self' : 'child',
          name: subjectId === id ? '合成本人' : '合成追加',
        })),
      };
    if (body.action === 'annual_review')
      return {
        ...source,
        guestEnabled: true,
        dependents: [
          {
            subjectId: guest,
            kind: 'child',
            registrationName: '孩子',
            basicVersion: guestVersion,
            additionalVersion: source.additionalVersion,
            missingFields: ['birthday'],
          },
        ],
      };
    if (body.action === 'annual_authorize')
      return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    throw Error();
  });
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('＋ 新增家人'));
  fireEvent.click(await screen.findByText('孩子'));
  await enterDate('生日', '2015-01-12');
  fireEvent.click(screen.getByLabelText('使用家屬本人的聯絡資料'));
  fireEvent.change(screen.getByLabelText('手機'), {target: {value: '+886900000001'}});
  fireEvent.change(screen.getByLabelText('電子信箱'), {target: {value: 'child@example.invalid'}});
  fireEvent.click(screen.getByLabelText('否'));
  if (split) fireEvent.click(screen.getByLabelText(specialLabel));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByRole('button', {name: '新增家人'}));
  if (proof === 'delayed') {
    const lookup = await screen.findByRole('button',{name:'查詢這次報名'});
    for (let i = 0; i < 2; i++) {
      fireEvent.click(lookup);
      expect(await screen.findByText('原報名仍在，尚未確認這次新增。')).toBeVisible();
    }
    fireEvent.click(lookup);
  } else if (proof !== 'match') {
    expect(await screen.findByText(getMessages('zh-Hant').registrations.checkParty)).toBeVisible();
    expect(submit).toHaveBeenCalledOnce();
    return;
  }
  await screen.findByRole('button', {name: '重新整理'});
  expect(screen.queryByText(/合成本人/)).toBeNull();
  expect(screen.queryByText('＋ 新增家人')).toBeNull();
  await act(async () => refreshed.resolve());
  expect(await screen.findByRole('button', {name:'合成追加'})).toBeVisible();
  for (const name of ['合成追加']) fireEvent.click(screen.getByRole('button',{name}));
  expect(submit).toHaveBeenCalledOnce();
  expect(review.mock.calls[0][0]).toMatchObject({entryId, subjects: [id, guest]});
  const auth = vi.mocked(annualRequest).mock.calls.find(([body]) => body.action === 'annual_authorize')![0];
  expect(review.mock.calls[0][0].application.people[0]).toEqual([]);
  expect(auth.submission).toMatchObject({application: {people: [[], expect.any(Array)]}});
  expect(submit).toHaveBeenCalledWith(review.mock.calls[0][0], expect.any(AbortSignal));
  if (split) {
    expect(auth.participants).toMatchObject([{}, {choice: 'independent', delegateToOffice: false}]);
    expect(review.mock.calls[0][0].application.people[1]).toMatchObject([{}, {question: flight, values: [specialId]}]);
    expect(screen.getByText(new RegExp(overseasLabel))).toBeVisible();
    expect(screen.getByText(new RegExp(specialLabel))).toBeVisible();
  } else {
    expect(screen.getByText(/機票安排待確認$/)).toBeVisible();
  }
  expect(auth.dataUseConsent).toBe(true);
  expect((auth.participants as object[])[0]).not.toHaveProperty('emergencyContact');
  expect(auth.participants).toMatchObject([
    {useCurrentProfile: true, choice: 'independent'},
    {
      subjectId: guest,
      emergencyContact: {name: '合成聯絡人0', phone: '+886912345670'},
      useApplicantContact: false,
      guest: {birthDate: '2015-01-12', mobile: '+886900000001', email: 'child@example.invalid'},
    },
  ]);
  expect(JSON.stringify(auth.submission)).not.toMatch(/2015-01-12|child@example.invalid|900000001/);
});

it('returns to the invited event after sign-in and requires an explicit preview on an existing receipt', async () => {
  const code = 'ABCDEFGHIJKLMNO2';
  const prefix = '#event-' + event.eventId;
  history.replaceState(null, '', prefix + '/' + code);
  api.owner = '';
  api.list.mockResolvedValue({rows: []});
  const {rerender} = render(directory());
  fireEvent.click(await screen.findByText('登入查看報名資格'));
  expect(api.login).toHaveBeenCalledOnce();
  expect(location.hash).toBe(prefix + '/' + code);
  api.owner = 'a';
  const stay = vi.fn(async ({stay}) =>
    stay.action === 'family'
      ? {members: [], suggestFamily: true, familyLocked: false}
      : {revision: crypto.randomUUID(), choice: 'office', locked: false},
  );
  api.client.mockReturnValue({me: {query: api.query, stay}});
  api.query.mockResolvedValue({
    rows: [
      {
        ...event,
        mode: 'live',
        phase: 'open',
        stayEnabled: true,
        receipt: {
          entryId: crypto.randomUUID(),
          mode: 'live',
          state: 'pending',
          submittedAt: new Date().toISOString(),
        },
        participants: [{subjectId: id, state: 'active', choice: 'independent', firstTime: false}],
      },
    ],
  });
  vi.mocked(annualRequest).mockImplementation(async (body) =>
    body.action === 'annual_self'
      ? {subjectId: id}
      : {people: [{subjectId: id, name: '合成會員', kind: 'self'}]},
  );
  rerender(directory());
  expect(await screen.findByLabelText('同房邀請碼')).toHaveValue(code);
  expect(location.hash).toBe(prefix + '/stay');
  // The family lookup runs in an effect after the invitation input mounts.
  await waitFor(() => expect(stay).toHaveBeenCalledTimes(2));
  expect(stay).toHaveBeenCalledWith(
    expect.objectContaining({stay: {action: 'status'}}),
    expect.any(AbortSignal),
  );
  expect(screen.getByText('送出住宿申請')).toBeDisabled();
  const names = vi.mocked(annualRequest).mock.calls.filter(([body]) => body.action === 'annual_people');
  expect(names).toHaveLength(1);
  expect(names[0][0]).toMatchObject({namesOnly: true, subjects: [id]});
  expect(api.query.mock.calls.some(([body]) => body.annualSettlement)).toBe(false);
});

it('switches an open receipt to a same-tab invitation only after releasing an edited passport', async () => {
  const entryId = crypto.randomUUID(), revision = crypto.randomUUID();
  const prefix = '#event-' + event.eventId, code = 'ABCDEFGHIJKLMNO2';
  const stay = vi.fn(async ({stay}) => stay.action === 'family'
    ? {members: [], suggestFamily: false, familyLocked: false}
    : {revision: crypto.randomUUID(), choice: 'office', locked: false});
  api.client.mockReturnValue({me: {query: api.query, stay}});
  api.query.mockResolvedValue({rows: [{
    ...event, ticketFollowUp: true, stayEnabled: true,
    receipt: {entryId, mode: 'live', state: 'pending'},
    participants: [{subjectId: id, position: 1, state: 'active', choice: 'office', revision, firstTime: true}],
  }]});
  const calls = vi.mocked(annualRequest).mockImplementation(async (b) => {
    if (b.action === 'annual_self') return {subjectId: id};
    if (b.action === 'annual_people') return {people: [
      b.namesOnly ? {subjectId: id, name: '測試'} : {subjectId: id, name: '測試', kind: 'self'},
    ]};
    if (b.action === 'annual_ticket_status') return {entryId, revision, state: 'ready',
      ...(b.viewPassport === true && {eventId: event.eventId, subjectId: id, passport: examplePassport})};
    throw Error();
  });
  const invite = () => {
    history.replaceState(null, '', prefix + '/' + code);
    fireEvent(window, new HashChangeEvent('hashchange'));
  };
  const {unmount} = render(directory());
  fireEvent.click(await screen.findByText('管理'));
  const edit = await screen.findByRole('button', {name: '更改 · 測試 · 護照'});
  expect(await screen.findByText(examplePassport.passportNumber)).toBeVisible();
  expect(calls.mock.calls.filter(([q]) => q.viewPassport)).toHaveLength(1);
  fireEvent.click(edit);
  await screen.findByDisplayValue(examplePassport.passportNumber);
  fireEvent.change(screen.getByLabelText('護照號碼'), {target: {value: 'DRAFT'}});
  const discard = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    invite();
    expect(discard).toHaveBeenCalledOnce();
    expect(location.hash).toBe(prefix);
    expect(screen.getByLabelText('護照號碼')).toHaveValue('DRAFT');
    invite();
    expect(discard).toHaveBeenCalledTimes(2);
    expect(await screen.findByLabelText('同房邀請碼')).toHaveValue(code);
    expect(location.hash).toBe(prefix + '/stay');
    expect(screen.queryByLabelText('護照號碼')).toBeNull();
    expect(screen.queryByText(examplePassport.passportNumber)).toBeNull();
    expect(calls.mock.calls.filter(([q]) => q.viewPassport)).toHaveLength(1);
    expect(calls.mock.calls.some(([q]) => q.action === 'annual_ticket_manual')).toBe(false);
    expect(stay.mock.calls.every(([q]) => ['status', 'family'].includes(q.stay.action))).toBe(true);
    // A reload preserves the privacy boundary, but not the invitation secret.
    unmount();
    render(directory());
    expect(await screen.findByLabelText('同房邀請碼')).toHaveValue('');
    expect(screen.queryByText(examplePassport.passportNumber)).toBeNull();
    expect(calls.mock.calls.filter(([q]) => q.viewPassport)).toHaveLength(1);
    fireEvent.click(screen.getByText('查看完整報名資料'));
    expect(await screen.findByText(examplePassport.passportNumber)).toBeVisible();
    expect(location.hash).toBe(prefix);
    expect(calls.mock.calls.filter(([q]) => q.viewPassport)).toHaveLength(2);
    const names = calls.mock.calls.filter(([q]) => q.action === 'annual_people');
    expect(names.some(([q]) => q.namesOnly)).toBe(true);
    expect(names.at(-1)?.[0]).not.toHaveProperty('namesOnly');
  } finally {
    discard.mockRestore();
  }
});

it.each(['ABCDEFGHIJKLMNO2', 'stay'])('loads the applicant profile only after explicitly opening an invitation (%s)', async code => {
  const prefix = '#event-' + event.eventId;
  history.replaceState({other: true}, '', prefix + '/' + code);
  const stay = vi.fn().mockResolvedValue({members: [], suggestFamily: false, familyLocked: false});
  start(undefined, stay);
  const begin = await screen.findByText('開始報名');
  expect(location.hash).toBe(prefix + '/stay');
  expect(history.state).toEqual({other: true});
  expect(annualRequest).not.toHaveBeenCalled();
  expect(stay).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('護照號碼')).toBeNull();
  fireEvent.click(begin);
  expect(await screen.findByLabelText('同房邀請碼')).toHaveValue(code === 'stay' ? '' : code);
  expect(location.hash).toBe(prefix);
  expect(vi.mocked(annualRequest).mock.calls.some(([q]) => q.action === 'annual_review' && q.includePassport)).toBe(true);
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'family')).toBe(true);
});

it('keeps an unfinished annual application when declining a same-tab invitation', async () => {
  start();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.change(await screen.findByLabelText('護照號碼'), {target: {value: 'DRAFT'}});
  const discard = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
  try {
    const prefix = '#event-' + event.eventId;
    history.replaceState(null, '', prefix + '/ABCDEFGHIJKLMNO2');
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(discard).toHaveBeenCalledOnce();
    expect(location.hash).toBe(prefix);
    expect(screen.getByLabelText('護照號碼')).toHaveValue('DRAFT');
  } finally {
    discard.mockRestore();
  }
});

it.each(['assigned', 'issued'])(
  'locks flight changes in the %s state while still allowing cancellation',
  async (bookingState) => {
    const entryId = crypto.randomUUID(),
      revision = crypto.randomUUID(),
      agentVersion = crypto.randomUUID();
    const record = {
      ...event,
      mode: 'live',
      phase: 'open',
      receipt: {entryId, mode: 'live', state: 'confirmed', submittedAt: new Date().toISOString()},
    };
    const participant = {
      subjectId: id,
      firstTime: true,
      state: 'active',
      choice: 'office',
      revision,
      bookingState,
      canChangeFlight: true,
      agentVersion,
    };
    api.query.mockResolvedValue({rows: [{...record, participants: [participant]}]});
    const person = vi.fn(async () => {
      api.query.mockResolvedValue({
        rows: [{...record, ticketFollowUp: true, participants: [{...participant, ticketChange: 'pending'}]}],
      });
      return record.receipt;
    });
    api.group.mockResolvedValue({people: []});
    api.client.mockReturnValue({me: {query: api.query, person}});
    vi.mocked(annualRequest).mockImplementation(async (body) =>
      body.action === 'annual_self'
        ? {subjectId: id}
        : {people: [{subjectId: id, name: '合成會員', kind: 'self'}]},
    );
    render(directory());
    fireEvent.click(await screen.findByText('管理'));
    expect(await screen.findByText(bookingState === 'issued' ? '已出票' : '已交辦訂票')).toBeVisible();
    expect(screen.queryByRole('button',{name:'更改 · 合成會員 · 機票如何安排'})).toBeNull();
    expect(person).not.toHaveBeenCalled();
    expect(vi.mocked(annualRequest).mock.calls.some(([b]) => b.action === 'annual_ticket_status')).toBe(
      false,
    );
    fireEvent.click(screen.getByText('申請取消此人報名'));
    expect(screen.getByText(/不會自動退票/)).toBeVisible();
    fireEvent.click(within(screen.getByRole('dialog')).getByText('保留報名'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(person).not.toHaveBeenCalled();
  },
);

function participantFixture(
  states: string[],
  options: {care?: boolean; canceled?: boolean; partial?: boolean; waiting?: boolean; direct?: boolean; ticketProgress?: 'pending' | 'booking' | 'purchased'; closedSurveyFixture?: {basicUntil:string; activityUntil:string}} = {},
) {
  const entryId = crypto.randomUUID();
  const entryVersion = crypto.randomUUID();
  const participants = states.map((state, i) => ({
    subjectId: i ? crypto.randomUUID() : id,
    revision: crypto.randomUUID(),
    position: i + 1,
    firstTime: true,
    choice: 'independent',
    state,
    directCancellation: options.direct,
    requiresCare: options.care && i === 1,
    bookingState: i === 2 || options.ticketProgress === 'purchased' ? 'issued' : undefined,
    ticketProgress: options.ticketProgress,
  }));
  const receipt = {
    entryId,
    entryVersion,
    state: options.canceled ? 'canceled' : 'confirmed',
    mode: 'live',
    submittedAt: new Date().toISOString(),
  };
  api.query.mockResolvedValue({
    rows: [{...event, mode: 'live', phase: 'open', receipt, participants, directPartyCancellation: options.direct, stayEnabled: options.waiting, ...(options.closedSurveyFixture && {phase:'closed',stayLocked:true,...options.closedSurveyFixture})}],
  });
  const person = vi.fn().mockResolvedValue(receipt);
  const stay = vi.fn().mockResolvedValue({
    choice: 'friends',
    groupId: crypto.randomUUID(),
    people: 0,
    awaitingHost: true,
    locked: false,
    revision: crypto.randomUUID(),
  });
  api.group.mockResolvedValue({joined: false});
  api.client.mockReturnValue({me: {query: api.query, person, stay}});
  api.cancel.mockResolvedValue({entryId, state: 'cancel_pending'});
  vi.mocked(annualRequest).mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action !== 'annual_people') throw Error();
    const subjects = body.subjects as string[];
    if (options.partial && subjects.length > 1) throw Error();
    return {
      people: subjects.map((subjectId) => {
        const i = participants.findIndex((p) => p.subjectId === subjectId);
        return {subjectId, kind: i === 0 ? 'self' : i === 1 ? 'child' : 'elder', name: '合成' + i};
      }),
    };
  });
  render(directory());
  return {entryId, entryVersion, participants, person, stay};
}

it('blocks cancellation when the fallback list lacks a pending person', async () => {
  const options = {partial: true};
  participantFixture(['active', 'append_pending'], options);
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByText('合成0', {selector: '[data-person-toggle] span, h3'});
  expect(screen.getByText('申請取消整筆報名')).toBeDisabled();
  fireEvent.click(screen.getByText('申請取消整筆報名'));
  expect(screen.queryByText('確認申請取消整筆報名')).toBeNull();
  expect(api.cancel).not.toHaveBeenCalled();
  options.partial = false;
  const warning = await screen.findByText(/參加者名單不完整/);
  fireEvent.click(within(warning).getByRole('button'));
  await waitFor(() => expect(screen.getByText('申請取消整筆報名')).toBeEnabled());
  expect(api.cancel).not.toHaveBeenCalled();
});
it('names every affected person, including pending changes, before cancelling an entry', async () => {
  const {entryId, entryVersion} = participantFixture([
    'active',
    'append_pending',
    'cancel_pending',
    'reapply_pending',
    'canceled',
    'rejected',
  ]);
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByText('合成0', {selector: '[data-person-toggle] span, h3'});
  fireEvent.click(screen.getByText('申請取消整筆報名'));
  const list = screen.getByRole('list');
  expect(list).toHaveTextContent(/合成0.*合成1.*合成2.*已出票.*合成3/);
  expect(list).not.toHaveTextContent(/合成4|合成5/);
  fireEvent.click(screen.getByText('確認申請取消整筆報名'));
  expect(api.cancel).toHaveBeenCalledWith(
    event.eventId,
    entryId,
    expect.objectContaining({entryVersion}),
    expect.any(AbortSignal),
  );
});
it('allows reapplication on a canceled entry for the caregiver and elder, withholding the child action', async () => {
  const {person, participants, entryId} = participantFixture(['canceled', 'canceled', 'canceled'], {
    canceled: true,
  });
  fireEvent.click(await screen.findByText('查看紀錄'));
  for (const name of ['合成1','合成2']) fireEvent.click(await screen.findByRole('button',{name}));
  expect(await screen.findByText(/請先由照顧者重新申請/)).toBeVisible();
  expect(screen.getAllByText('重新申請')).toHaveLength(2);
  expect(screen.queryByText('＋ 新增家人')).toBeNull();
  fireEvent.click(screen.getAllByText('重新申請')[0]);
  fireEvent.click(screen.getByText('合成0 · 重新申請'));
  await waitFor(() => expect(screen.queryByText('合成0 · 重新申請')).toBeNull());
  expect(person).toHaveBeenCalledWith(
    {
      eventId: event.eventId,
      entryId,
      person: {action: 'reapply', subjectId: id, revision: participants[0].revision},
    },
    expect.any(AbortSignal),
  );
});
it('shows pending host approval without invite or revoke actions', async () => {
  const {stay} = participantFixture(['active'], {waiting: true});
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  expect(await screen.findByText('待同房發起人報名核准')).toBeVisible();
  expect(screen.queryByText('產生新邀請碼')).toBeNull();
  expect(screen.queryByText('撤回我的邀請碼')).toBeNull();
  expect(stay).toHaveBeenCalledOnce();
});

it.each(['2020-01-01', '2098-01-01'])(
  'prevents all writes before explicit consent, even on programmatic submit (public opens %s)',
  async (opensAt) => {
    const {review, submit} = start(undefined, undefined, opensAt);
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByLabelText('是'));
    const button = screen.getByRole('button', {name: '確認報名'});
    expect(button).toBeDisabled();
    const before = vi.mocked(annualRequest).mock.calls.length;
    fireEvent.submit(button.closest('form')!);
    expect(vi.mocked(annualRequest).mock.calls).toHaveLength(before);
    expect(review).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    deferPassports();
    acknowledge();
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(await screen.findByText('報名已送出')).toBeVisible();
    expect(submit.mock.calls[0][0]).not.toHaveProperty('dataUseConsent');
    expect(vi.mocked(annualRequest).mock.calls.at(-1)![0].dataUseConsent).toBe(true);
  },
);
const previewRevision = crypto.randomUUID();
const peerA = {subjectId: crypto.randomUUID(), name: '合成家人一', available: true, selected: false};
const peerB = {subjectId: crypto.randomUUID(), name: '合成家人二', available: true, selected: false};
const familyData = {suggestFamily: false, familyLocked: false, members: [peerA, peerB]};
it('checks all available family members by default, keeps a manual exclusion and does not send names', async () => {
  const stay = vi.fn().mockResolvedValue(familyData);
  const {submit} = start(undefined, stay);
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('與家人同住'));
  expect(await screen.findByLabelText(peerA.name)).toBeChecked();
  expect(screen.getByLabelText(peerB.name)).toBeChecked();
  fireEvent.click(screen.getByLabelText(peerB.name));
  fireEvent.click(screen.getByLabelText('由辦公室安排'));
  fireEvent.click(screen.getByLabelText('與家人同住'));
  expect(screen.getByLabelText(peerB.name)).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('否'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(submit.mock.calls[0][0].stay).toEqual({choice: 'family', familySubjects: [peerA.subjectId]});
  expect(JSON.stringify(submit.mock.calls)).not.toMatch(/合成家人/);
  expect(JSON.stringify(vi.mocked(annualRequest).mock.calls)).not.toContain(peerA.subjectId);
});
it('locks an invited family member, ignores a conflicting room code, and sends no new family selection', async () => {
  history.replaceState(null, '', '#event-' + event.eventId + '/ABCDEFGH234567AB');
  const stay = vi.fn().mockResolvedValue({
    ...familyData,
    suggestFamily: true,
    familyLocked: true,
    familyHostName: '合成發起人',
  });
  const {submit} = start(undefined, stay);
  fireEvent.click(await screen.findByText('開始報名'));
  expect(await screen.findByText(/由合成發起人選擇全家同住/)).toBeVisible();
  expect(screen.getByLabelText('與家人同住')).toBeChecked();
  expect(screen.getByLabelText('由辦公室安排')).toBeDisabled();
  expect(screen.getByLabelText('自行找同住人')).toBeDisabled();
  expect(screen.queryByLabelText('同房邀請碼')).toBeNull();
  fireEvent.click(screen.getByLabelText('否'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(submit.mock.calls[0][0].stay).toEqual({choice: 'family'});
  expect(stay).toHaveBeenCalledOnce();
});

function stayEntry(mode: 'owner' | 'inherited' | 'locked' | 'personal', pendingAdult = false, canLeaveFamily?: boolean, stayEnabled = true, myTicketAdvanceTwd?: number) {
  const entryId = crypto.randomUUID(),
    revision = crypto.randomUUID();
  const familyLocked = mode === 'inherited' || mode === 'locked',
    locked = mode === 'locked';
  const participants = [id, crypto.randomUUID(), crypto.randomUUID()].map((subjectId, i) => ({
    subjectId,
    position: i + 1,
    revision: crypto.randomUUID(),
    choice: 'independent',
    state: 'active',
    firstTime: false,
    requiresCare: i === 1,
    familyLocked,
    stay: {choice: mode === 'personal' ? 'friends' : 'family'},
    ...(pendingAdult && i === 2 && {pendingStay: {choice: 'office', affectedPositions: [3]}}),
  }));
  const record = {
    ...event, myTicketAdvanceTwd,
    mode: 'live',
    phase: 'open',
    stayEnabled,
    stayLocked: locked,
    participants,
    receipt: {
      entryId,
      entryVersion: crypto.randomUUID(),
      mode: 'live',
      state: 'confirmed',
      submittedAt: new Date().toISOString(),
    },
  };
  const current = {
    choice: mode === 'personal' ? 'friends' : 'family',
    revision,
    locked,
    familyLocked,
    canLeaveFamily,
    familyHostName: familyLocked ? '合成發起人' : undefined,
    ...(pendingAdult && {code: 'ABCDEFGHIJKLMN23', groupId: crypto.randomUUID(), people: 3}),
    familySubjects: [participants[1].subjectId, peerA.subjectId],
  };
  const stay = vi.fn(async ({stay}) => {
    if (stay.action === 'family') return familyData;
    if (stay.action === 'change')
      return {
        ...current,
        revision: crypto.randomUUID(),
        pending: {choice: 'family', familySubjects: stay.familySubjects},
      };
    return current;
  });
  const person = vi.fn(async () => {
    api.query.mockResolvedValue({
      rows: [
        {
          ...record,
          participants: participants.map((p, i) =>
            i ? p : {...p, pendingStay: {choice: 'office', affectedPositions: [1, 2]}},
          ),
        },
      ],
    });
    return record.receipt;
  });
  api.group.mockResolvedValue({joined: false});
  api.client.mockReturnValue({me: {query: api.query, stay, person}});
  api.query.mockResolvedValue({rows: [record]});
  vi.mocked(annualRequest).mockImplementation(async (b) =>
    b.action === 'annual_self'
      ? {subjectId: id}
      : {
          people: participants.map(({subjectId}, i) => ({
            subjectId,
            name: '合成' + i,
            kind: i === 0 ? 'self' : i === 1 ? 'child' : 'elder',
          })),
        },
  );
  render(directory());
  return {entryId, revision, participants, stay, person};
}
it.each(['inherited', 'locked'] as const)(
  'never exposes individual or group changes for inherited family stays (%s)',
  async (mode) => {
    const {stay} = stayEntry(mode);
    fireEvent.click(await screen.findByText('管理'));
    await stayTab();
    expect(
      await screen.findByText(mode === 'locked' ? /由合成發起人.*已鎖定/ : /由合成發起人.*請聯絡合成發起人/),
    ).toBeVisible();
    await screen.findByText('合成0', {selector: '[data-person-toggle] span, h3'});
    for(const input of screen.getAllByLabelText('與家人同住')) expect(input).toBeDisabled();

    expect(screen.queryByRole('button',{name:/修改.*住宿安排/})).toBeNull();
    expect(stay).toHaveBeenCalledOnce();
  },
);
it('allows the family organizer to revise existing selections without excluding a dependent child', async () => {
  const {stay, entryId, revision, participants} = stayEntry('owner');
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成0 · 住宿安排'}));
  expect(await screen.findByLabelText(peerA.name)).toBeChecked();
  expect(screen.getByLabelText(peerB.name)).not.toBeChecked();
  expect(screen.getByRole('checkbox', {name: '合成1'})).toBeDisabled();
  expect(screen.getByRole('checkbox', {name: '合成2'})).not.toBeChecked();
  expect(screen.getByText('送出申請')).toBeDisabled();
  fireEvent.click(screen.getByLabelText(peerB.name));
  fireEvent.click(screen.getByLabelText(peerA.name));
  fireEvent.click(screen.getByText('送出申請'));
  await waitFor(() => expect(screen.getByText('申請已送出')).toBeVisible());
  expect(screen.queryByText('已更新原報名')).toBeNull();
  expect(stay).toHaveBeenLastCalledWith(
    {
      eventId: event.eventId,
      entryId,
      stay: {
        revision,
        action: 'change',
        choice: 'family',
        familySubjects: [participants[1].subjectId, peerB.subjectId],
      },
    },
    expect.any(AbortSignal),
  );
});
it('changes one caregiver and displays pending status only for that caregiver and the accompanying child', async () => {
  const {person, entryId, participants} = stayEntry('personal');
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成0 · 住宿安排'}));
  expect(screen.queryByRole('button', {name: '修改 · 合成1 · 住宿安排'})).toBeNull();
  expect(screen.getByText('送出申請')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('由辦公室安排'));
  fireEvent.click(screen.getByText('送出申請'));
  expect(await screen.findAllByText(/住宿變更待審/)).toHaveLength(2);

  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成2 · 住宿安排'}));
  expect(screen.getByText('送出申請')).toBeVisible();
  expect(screen.queryByRole('button', {name: '修改 · 合成0 · 住宿安排'})).toBeNull();
  expect(person).toHaveBeenCalledWith(
    {
      eventId: event.eventId,
      entryId,
      person: {action: 'stay', subjectId: id, revision: participants[0].revision, choice: 'office'},
    },
    expect.any(AbortSignal),
  );
});

const historyEntry = {
  eventId: crypto.randomUUID(),
  eventVersion: crypto.randomUUID(),
  entryId: 'bdcdef01-4bb4-48e8-9502-d3dbe367d665',
  entryVersion: crypto.randomUUID(),
  state: 'confirmed',
  endsAt: '2099-01-01T00:00:00Z',
  labels: ['報名 12340001', '報名 12340002'],
  subjects: [crypto.randomUUID(), crypto.randomUUID()],
};
const historyPage = {intakeEnabled: false, total: 1, rows: [historyEntry]};

function mine() {
  history.replaceState(null, '', '#mine');
  return render(directory());
}

it('shows a pass for just the chosen participant, clears it on sign-out and keeps legacy settings gated', async () => {
  api.history.mockResolvedValue(historyPage);
  const code = crypto.randomUUID();
  api.pass.mockResolvedValueOnce({code});
  const {rerender} = mine();
  fireEvent.click(await screen.findByText('報到碼 · 報名 12340002'));
  expect(await screen.findByText(code)).toBeVisible();
  expect(screen.getByLabelText('報到碼 · 報名 12340002').tagName).toBe('svg');
  await vi.waitFor(() => expect(screen.getByLabelText('報到碼 · 報名 12340002')).toHaveFocus());
  expect(api.pass).toHaveBeenCalledWith(
    historyEntry.eventId,
    {
      entryId: historyEntry.entryId,
      eventVersion: historyEntry.eventVersion,
      subjectId: historyEntry.subjects[1],
    },
    expect.any(AbortSignal),
  );
  expect(screen.queryByText(/機票與提醒|同行與室友/)).toBeNull();
  api.owner = 'offline';
  rerender(directory());
  expect(screen.queryByText(code)).toBeNull();
});

it('pages through ordinary entries, excludes annual windows and allows scheduled family query and leave only', async () => {
  const general = {...historyEntry, windowKind: 'general'};
  api.history
    .mockResolvedValueOnce({
      ...historyPage,
      preferencesEnabled: true,
      total: 6,
      rows: [{...historyEntry, windowKind: 'annual'}],
    })
    .mockResolvedValueOnce({...historyPage, preferencesEnabled: true, total: 6, rows: [general]});
  const revision = crypto.randomUUID();
  api.group.mockResolvedValueOnce({enabled: false, joined: true, automatic: true, rows: [], revision});
  api.group.mockResolvedValueOnce({enabled: false, joined: false, rows: [], revision: crypto.randomUUID()});
  mine();
  const next = await screen.findByText('下一頁');
  expect(screen.getByText('本頁沒有可顯示的一般活動紀錄。')).toBeVisible();
  expect(screen.queryByText(/BDCDEF01/)).toBeNull();
  fireEvent.click(next);
  fireEvent.click(await screen.findByText('同行與室友 · 報名 12340001'));
  expect(api.history).toHaveBeenLastCalledWith({page: 2, pageSize: 5}, expect.any(AbortSignal));
  expect(screen.queryByText(/機票與提醒/)).toBeNull();
  fireEvent.click(await screen.findByText('退出同行群組'));
  fireEvent.click(screen.getByText('確認退出'));
  expect(await screen.findByText('還沒有其他同行者加入。')).toBeVisible();
  expect(api.group).toHaveBeenLastCalledWith(
    historyEntry.eventId,
    expect.objectContaining({
      subjectId: historyEntry.subjects[0],
      action: 'leave',
      revision,
    }),
    expect.any(AbortSignal),
  );
  expect(screen.queryByText('建立邀請')).toBeNull();
});

it('uses preference revisions for old entries and erases the active participant on permission failure', async () => {
  const revision = crypto.randomUUID();
  api.history.mockResolvedValue({...historyPage, preferencesEnabled: true});
  api.preferences
    .mockResolvedValueOnce({travel: false, reminders: false, revision})
    .mockRejectedValueOnce({status: 403});
  mine();
  fireEvent.click(await screen.findByText('機票與提醒 · 報名 12340001'));
  fireEvent.click(await screen.findByText('同意接收繳費提醒'));
  expect(await screen.findByText('目前沒有權限，請確認登入帳號。')).toBeVisible();
  expect(api.preferences).toHaveBeenLastCalledWith(
    historyEntry.eventId,
    expect.objectContaining({
      subjectId: historyEntry.subjects[0],
      action: 'reminders',
      allow: true,
      revision,
    }),
    expect.any(AbortSignal),
  );
  expect(screen.queryByText(/12340001|BDCDEF01/)).toBeNull();
});

it('shows every participant before requesting cancellation and then reloads the registration state', async () => {
  api.history.mockResolvedValueOnce(historyPage).mockResolvedValueOnce({
    ...historyPage,
    rows: [{...historyEntry, state: 'cancel_pending'}],
  });
  api.cancel.mockResolvedValueOnce({
    entryId: historyEntry.entryId,
    entryVersion: crypto.randomUUID(),
    state: 'cancel_pending',
    full: false,
    late: false,
  });
  mine();
  fireEvent.click(await screen.findByText('申請取消'));
  expect(screen.getByText('報名 12340002')).toBeVisible();
  expect(api.cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('送出申請'));
  expect(await screen.findByText('取消申請待審核，原安排仍有效。')).toBeVisible();
  expect(api.cancel).toHaveBeenCalledWith(
    historyEntry.eventId,
    historyEntry.entryId,
    expect.objectContaining({
      entryVersion: historyEntry.entryVersion,
      eventVersion: historyEntry.eventVersion,
      operationId: expect.any(String),
    }),
    expect.any(AbortSignal),
  );
});

it('refuses mismatched labels without exposing raw participant ids', async () => {
  api.history.mockResolvedValue({...historyPage, rows: [{...historyEntry, labels: ['報名 12340001']}]});
  mine();
  expect(await screen.findByText(/無法核對參加者資料/)).toBeVisible();
  expect(screen.queryByText(historyEntry.subjects[0])).toBeNull();
  expect(screen.queryByText('申請取消')).toBeNull();
});

it('does not offer general actions on a known annual window when an older history response omitted the kind', async () => {
  api.query.mockResolvedValueOnce({
    rows: [
      {
        ...row,
        eventId: historyEntry.eventId,
        form: {ID: annualForm},
        receipt: {
          state: 'confirmed',
          mode: 'live',
          entryId: historyEntry.entryId,
          submittedAt: '2098-01-01T00:00:00Z',
        },
      },
    ],
  });
  api.history.mockResolvedValueOnce({...historyPage, preferencesEnabled: true});
  mine();
  expect(await screen.findByText('管理')).toBeVisible();
  await vi.waitFor(() => expect(api.history).toHaveBeenCalledOnce());
  expect(screen.queryByText(/報到碼 ·|機票與提醒|申請取消/)).toBeNull();
});

it('aborts a pending pass request on pagehide and never renders a late response', async () => {
  api.history.mockResolvedValue(historyPage);
  const code = crypto.randomUUID();
  const response = Promise.withResolvers<{code: string}>();
  api.pass.mockReturnValueOnce(response.promise);
  mine();
  fireEvent.click(await screen.findByText('報到碼 · 報名 12340001'));
  const signal = api.pass.mock.calls[0][2] as AbortSignal;
  fireEvent(window, new Event('pagehide'));
  expect(signal.aborted).toBe(true);
  response.resolve({code});
  fireEvent(window, new Event('pageshow'));
  expect(await screen.findByText('報到碼 · 報名 12340001')).toBeVisible();
  expect(screen.queryByText(code)).toBeNull();
});

it('ignores unrequested invitation secrets from companion reads', async () => {
  api.history.mockResolvedValue({...historyPage, preferencesEnabled: true});
  api.group.mockResolvedValueOnce({
    enabled: true,
    joined: true,
    rows: [],
    revision: crypto.randomUUID(),
    code: 'ABCDEF234567ABCD',
  });
  mine();
  fireEvent.click(await screen.findByText('同行與室友 · 報名 12340001'));
  expect(await screen.findByText('無法讀取報名，請檢查連線。')).toBeVisible();
  expect(screen.queryByText('ABCDEF234567ABCD')).toBeNull();
});

it('hides ordinary history actions for a paused window even when the history response is older', async () => {
  api.query.mockResolvedValueOnce({rows: [{...row, eventId: historyEntry.eventId, phase: 'paused', mode: 'none'}]});
  api.history.mockResolvedValueOnce({...historyPage, rows: [{...historyEntry, windowKind: 'general'}]});
  mine();
  expect(await screen.findByText(getMessages('zh-Hant').registrations.noReceipts)).toBeVisible();
  expect(screen.queryByText(/報到碼 ·|申請取消|BDCDEF01/)).toBeNull();
});


it.each([
  {mode: 'trial', phase: 'scheduled'},
  {mode: 'none', phase: 'scheduled'},
  {mode: 'live', phase: 'scheduled'},
  {mode: 'trial', phase: 'open'},
  {mode: 'live', phase: 'open', receipt: {entryId: crypto.randomUUID(), mode: 'trial', state:'confirmed'}},
])('never opens a retired or ineligible window by link or as a live receipt %#', async (patch) => {
  history.replaceState(null, '', '#event-' + event.eventId);
  api.query.mockResolvedValue({rows:[{...event, annualConsent:true, ...patch}]});
  render(directory());
  await screen.findByText(patch.mode === 'trial' || 'receipt' in patch ? '目前沒有活動。' : '年會');
  expect(screen.queryByText('報名')).toBeNull();
  expect(screen.queryByText('查看回執')).toBeNull();
  expect(screen.queryByText('確認報名')).toBeNull();
  expect(screen.queryByText(/試報/)).toBeNull();
  expect(annualRequest).not.toHaveBeenCalled();
});

it('shows the early applicant, special needs, dependent options and linked family stay choices', async () => {
  const stay = vi.fn().mockResolvedValue(familyData);
  start(undefined, stay);
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId:id})
    .mockResolvedValueOnce({...source, needsEnabled:true, guestEnabled:true, dependents: [
      {kind:'child', registrationName:'合成孩子', subjectId:crypto.randomUUID(), basicVersion:crypto.randomUUID(), additionalVersion:crypto.randomUUID()},
      {kind:'elder', registrationName:'合成長輩', subjectId:crypto.randomUUID(), basicVersion:crypto.randomUUID(), additionalVersion:crypto.randomUUID()},
    ]});
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByDisplayValue('測試會員')).toBeVisible();
  expect(screen.getByLabelText(/測試會員 特殊需求/)).toBeVisible();
  fireEvent.click(screen.getByLabelText('與家人同住'));
  expect(await screen.findByLabelText(peerA.name)).toBeChecked();
  expect(screen.getByLabelText(peerB.name)).toBeChecked();
  fireEvent.click(screen.getByText(/新增家屬/, {selector:'summary'}));
  expect(screen.getByRole('button',{name:'合成孩子'})).toBeVisible();
  expect(screen.getByRole('button',{name:'合成長輩'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:/新增家屬/}));
  expect(screen.getByRole('heading', {name: '家人 1'})).toBeVisible();
  const kind = within(screen.getByRole('group', {name: '新增家屬'}));
  expect(kind.getByRole('radio', {name: '孩子'})).toBeChecked();
  await userEvent.click(kind.getByRole('radio', {name: '長輩'}));
  expect(kind.getByRole('radio', {name: '長輩'})).toBeChecked();
  const gender = within(screen.getAllByRole('group', {name: '性別'})[1]);
  expect(gender.getAllByRole('radio')).toHaveLength(2);
  await userEvent.click(gender.getByRole('radio', {name: '男'}));
  expect(gender.getByRole('radio', {name: '男'})).toBeChecked();
});


it.each(['review', 'receipt'])('rejects a retired annual %s even with a matching operation or event', async (stage) => {
  const {review, submit} = start();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  deferPassports();
  acknowledge();
  const receipt = {mode:'trial', state:'pending', entryId:crypto.randomUUID()};
  if (stage === 'review') {
    review.mockImplementationOnce(async (body) => ({...receipt, operationId:body.operationId}));
  } else {
    submit.mockResolvedValueOnce(receipt);
    api.query.mockResolvedValueOnce({rows:[{...event, receipt}]});
  }
  fireEvent.click(screen.getByText('確認報名'));
  const labels = getMessages('zh-Hant').registrations;
  expect(await screen.findByRole('alert')).toHaveTextContent(stage === 'review' ? labels.checkProfile : labels.submissionUnknown);
  expect(submit).toHaveBeenCalledTimes(stage === 'review' ? 0 : 1);
  expect(screen.queryByText('報名已送出')).toBeNull();
});

it('does not display a pass for a non-live history record', async () => {
  api.history.mockResolvedValue({...historyPage, rows: [{...historyEntry, mode:'trial'}]});
  mine();
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText(/報到碼 ·|申請取消/)).toBeNull();
  expect(api.pass).not.toHaveBeenCalled();
});

const examplePassport = {
  passportFamilyName: 'EXAMPLE', passportGivenName: 'SAMPLE', passportNumber: 'DEMO321',
  passportExpiry: '2035-03-11', nationality: 'TW', issuingCountry: 'TW',
};
it('warns when the visible member document is not submitted and permits later completion', async () => {
  const {submit} = start();
  const expired = {...examplePassport, passportExpiry: '2000-01-01'};
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, passport: expired, passportSync:{version: crypto.randomUUID()}});
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByText(getMessages('zh-Hant').registrations.passportNotUsed)).toBeVisible();
  expect(screen.getByLabelText('護照號碼')).toHaveValue(expired.passportNumber);
  fireEvent.click(screen.getByLabelText('是'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(submit).toHaveBeenCalledOnce();
  const write = vi.mocked(annualRequest).mock.calls.find(([body]) => body.action === 'annual_authorize')![0];
  expect(write.participants).toMatchObject([{choice:'pending'}]);
  expect(JSON.stringify(write)).not.toContain(expired.passportNumber);
});

it('shows both saved passport name fields and restores the saved version on revert', async () => {
  const travelVersion = crypto.randomUUID();
  start(travelVersion);
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, travelVersion, passport: examplePassport, passportSync: {version: travelVersion}});
  fireEvent.click(await screen.findByText('報名'));
  const name = await screen.findByLabelText(surname);
  expect(name).toHaveValue('EXAMPLE');
  expect(screen.getByLabelText(givenNames)).toHaveValue('SAMPLE');
  fireEvent.click(screen.getByLabelText('是'));
  acknowledge();
  fireEvent.change(name,{target:{value:''}});
  const blank = screen.getByRole('checkbox', {name: `我確認已照護照原文填寫，「${surname}」留空。`});
  expect(blank).not.toBeChecked();
  expect(screen.getByRole('button', {name:'確認報名'})).toBeDisabled();
  fireEvent.click(blank);
  expect(screen.getByRole('button', {name:'確認報名'})).toBeEnabled();
  fireEvent.change(name,{target:{value:'EXAMPLE'}});
  expect(screen.getByRole('button', {name: '確認報名'})).toBeEnabled();
});

it('writes only the selected country codes with the reviewed self passport and photo versions', async () => {
  const travelVersion = crypto.randomUUID(), photoVersion = crypto.randomUUID();
  const {review, submit} = start(travelVersion);
  const original = {...examplePassport, nationality: 'TWN'};
  const data = {...source, travelVersion, passport: original, passportSync: {version: travelVersion, photoVersion}};
  const prime = () => vi.mocked(annualRequest).mockResolvedValueOnce({subjectId: id}).mockResolvedValueOnce(data);
  prime();
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByRole('button', {name: /國籍.*中華民國/})).toBeVisible();
  expect(screen.queryByText(/已帶入會員護照|姓名只用於本屆報名/)).toBeNull();
  await chooseCountry('核發國', 'US', '美國');
  expect(screen.getByRole('button', {name: /國籍.*中華民國/})).toBeVisible();
  await chooseCountry('國籍', '日本', '日本');
  expect(screen.queryByText(/^(同步至會員資料|僅用於本場)$/)).toBeNull();
  fireEvent.click(screen.getByLabelText('是'));
  acknowledge();
  prime();
  fireEvent.click(screen.getByRole('button', {name: '更新會員資料並報名'}));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(vi.mocked(annualRequest).mock.calls.at(-1)![0]).toMatchObject({
    action: 'annual_authorize', photoVersion,
    participants: [{passport: {...original, nationality: 'JP', issuingCountry: 'US'},
      updatePassport: true, passportProfileVersion: travelVersion}],
  });
  expect(JSON.stringify([review.mock.calls, submit.mock.calls])).not.toMatch(/nationality|issuingCountry|DEMO321/);
});

it('dismisses an open country search while the registration draft is masked', async () => {
  start();
  fireEvent.click(await screen.findByText('報名'));
  await userEvent.click(await screen.findByRole('button', {name: /國籍/}));
  fireEvent.change(await screen.findByRole('searchbox', {name: '國籍'}), {target: {value: 'TWN'}});
  expect(await screen.findByRole('option', {name: '中華民國'})).toBeVisible();
  fireEvent(window, new Event('pagehide'));
  expect(screen.queryByDisplayValue('TWN')).toBeNull();
});

it('requires new name fields for an application with a combined name on file', async () => {
  const travelVersion = crypto.randomUUID();
  start(travelVersion);
  const name = {passportName:'LEE, YI-EN', passportFamilyName:'', passportGivenName:''};
  const directory = {...source, travelVersion, passport:{...examplePassport, ...name},
    passportSync:{version:travelVersion,photoUpload:true,photoVersion:crypto.randomUUID()}};
  const prime = () => vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce(directory);
  prime();
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByLabelText(surname)).toBeVisible();
  expect(screen.queryByText(name.passportName)).toBeNull();
  expect(screen.getByLabelText(surname)).toHaveValue('');
  expect(screen.getByLabelText(givenNames)).toHaveValue('');
  fireEvent.click(screen.getByLabelText('是'));
  acknowledge();
  expect(screen.getByRole('button',{name:'確認報名'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText(surname),{target:{value:'LEE'}});
  fireEvent.change(screen.getByLabelText(givenNames),{target:{value:'YI-EN'}});
  prime();
  fireEvent.click(screen.getByRole('button',{name:'確認報名'}));
  await screen.findByText('報名已送出');
  const authorization = vi.mocked(annualRequest).mock.calls.at(-1)![0];
  expect(authorization).toMatchObject({
    action:'annual_authorize',participants:[{passport:{passportFamilyName:'LEE',passportGivenName:'YI-EN',passportNumber:'DEMO321'}}],
  });
  expect(authorization).not.toHaveProperty('participants.0.travelVersion');
  expect(authorization).not.toHaveProperty('participants.0.updatePassport');
  expect(authorization).not.toHaveProperty('participants.0.passport.passportName');
});

it.each(['correct', 'revert', 'independent', 'photo-remove'])(
  'shows the self passport values and keeps the original document when appropriate (%s)', async (mode) => {
    const travelVersion = crypto.randomUUID();
    const {review, submit} = start(travelVersion);
    const photoVersion = crypto.randomUUID();
    const directory = {
      ...source, travelVersion, passport: examplePassport, needsEnabled: true,
      passportSync: {version: travelVersion, photoVersion, ...(mode === 'photo-remove' ? {photoUpload: true} : {})},
    };
    const prime = () => vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId: id})
      .mockResolvedValueOnce(directory);
    prime();
    fireEvent.click(await screen.findByText('報名'));
    await screen.findByDisplayValue('DEMO321');
    expect(vi.mocked(annualRequest).mock.calls[1][0]).toMatchObject({includePassport: true});
    expectDate('護照效期', '2035-03-11');
    for (const v of ['EXAMPLE', 'SAMPLE', 'DEMO321']) expect(screen.getByDisplayValue(v)).toBeVisible();
    expect(screen.getByRole('button', {name: /國籍.*中華民國/})).toBeVisible();
    expect(screen.getByRole('button', {name: /核發國.*中華民國/})).toBeVisible();
    const needs = screen.getByLabelText(/測試會員 特殊需求/);
    expect(needs.tagName).toBe('TEXTAREA');
    expect(needs).toHaveAttribute('rows', '4');
    const text = '餐食需求\n行動協助';
    fireEvent.change(needs, {target:{value:text}});
    const number = screen.getByLabelText('護照號碼');
    if (mode === 'photo-remove') {
      fireEvent.click(screen.getByText('scan'));
      expect(number).toHaveValue('DOC9999');
      expect(screen.getByLabelText(surname)).toHaveValue('EXAMPLE');
      expect(screen.getByLabelText(givenNames)).toHaveValue('SAMPLE');
      fireEvent.click(screen.getByText('remove'));
      expect(number).toHaveValue('DEMO321');
    } else {
      fireEvent.change(number, {target:{value:'FIX123'}});
      if (mode === 'revert') fireEvent.change(number, {target:{value:'DEMO321'}});
      if (mode === 'independent') fireEvent.click(screen.getByLabelText(overseasLabel));
    }
    fireEvent.click(screen.getByLabelText('是'));
    acknowledge();
    prime();
    const label = mode === 'correct' ? '更新會員資料並報名' :
      mode === 'independent' ? '確認報名' : '確認報名';
    fireEvent.click(screen.getByRole('button', {name: label}));
    expect(needs).toBeDisabled();
    expect(await screen.findByText('報名已送出')).toBeVisible();
    const request = vi.mocked(annualRequest).mock.calls.at(-1)![0];
    expect(request.action).toBe('annual_authorize');
    expect(request.participants).toMatchObject([{needs:text}]);
    if (mode === 'independent') expect(JSON.stringify(request)).not.toContain('passportConfirmed');
    else expect(request.participants).toMatchObject([{passportConfirmed:true}]);
    expect(JSON.stringify([review.mock.calls, submit.mock.calls])).not.toContain('passportConfirmed');
    if (mode === 'correct') {
      expect(request).toMatchObject({
        photoVersion,
        participants: [{passport: {...examplePassport, passportNumber:'FIX123'}, updatePassport:true, passportProfileVersion:travelVersion}],
      });
    } else {
      expect(request.participants).toMatchObject([mode === 'independent' ? {choice:'independent'} : {travelVersion}]);
      expect(JSON.stringify(request)).not.toMatch(/photoVersion|updatePassport/);
      if(mode==='independent')expect(request.participants).toMatchObject([{passport:{passportNumber:'FIX123'}}]);
    }
    expect(JSON.stringify([review.mock.calls,submit.mock.calls])).not.toMatch(/FIX123|DEMO321|餐食需求|行動協助/);
  },
);

it('keeps special requests and family choices separate when a guest is added or removed', async () => {
  const stay = vi.fn().mockResolvedValue(familyData);
  start(undefined, stay);
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, needsEnabled: true, guestEnabled: true});
  fireEvent.click(await screen.findByText('報名'));
  const selfNeeds = await screen.findByLabelText(/測試會員 特殊需求/);
  const long = '🌱'.repeat(500);
  fireEvent.change(selfNeeds, {target: {value: long + 'x'}});
  expect(selfNeeds).toHaveValue(long);
  fireEvent.click(screen.getByLabelText('是'));
  fireEvent.click(screen.getByLabelText('與家人同住'));
  fireEvent.click(await screen.findByLabelText(peerB.name));
  fireEvent.click(screen.getByRole('button', {name: /新增家屬/}));
  expect(screen.getAllByLabelText('姓名')[1]).toHaveFocus();
  fireEvent.change(screen.getAllByLabelText('姓名')[1], {target: {value:'合成 同行'}});
  expect(screen.getByRole('checkbox', {name:'合成 同行'})).toBeChecked();
  expect(screen.getByLabelText(peerB.name)).not.toBeChecked();
  const guest = screen.getByLabelText(/合成 同行 特殊需求/);
  for (const [index, field] of [selfNeeds, guest].entries()) {
    const card = field.closest('[data-annual-person]');
    expect(card).toHaveAttribute('data-annual-person', String(index));
    const survey = field.closest('[data-survey-person]');
    expect(card?.querySelector('[data-participant-form]')?.lastElementChild).toBe(survey);
    expect(survey?.querySelector('input[type=radio]')).toBeTruthy();
  }
  expect(guest).toHaveValue('');
  fireEvent.change(guest, {target: {value:'個人\n第二行'}});
  expect(selfNeeds).toHaveValue(long);
  fireEvent.click(screen.getByRole('button', {name:/合成 同行\s*·\s*尚未填寫 · 生日/}));
  expect(dateSegments('生日', 1)[0]).toHaveFocus();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    const remove = screen.getByRole('button', {name:'移除'});
    fireEvent.click(remove);
    expect(guest).toHaveValue('個人\n第二行');
    fireEvent.click(remove);
    expect(confirm).toHaveBeenCalledTimes(2);
  } finally { confirm.mockRestore(); }
  expect(screen.queryByDisplayValue('個人\n第二行')).toBeNull();
  expect(screen.getByLabelText(peerB.name)).not.toBeChecked();
  expect(selfNeeds).toHaveValue(long);
});

it('does not downgrade a member passport edit to this event if the version changed', async () => {
  const version = crypto.randomUUID();
  const {review, submit} = start(version);
  const directory = {...source, travelVersion:version, passport:examplePassport};
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId:id})
    .mockResolvedValueOnce({...directory, passportSync:{version, photoVersion:crypto.randomUUID()}})
    .mockResolvedValueOnce({subjectId:id})
    .mockResolvedValueOnce({...directory, passportSync:{version, photoVersion:crypto.randomUUID()}});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.change(await screen.findByDisplayValue('DEMO321'), {target:{value:'EDITED21'}});
  fireEvent.click(screen.getByLabelText('否'));
  acknowledge();
  fireEvent.click(screen.getByText('更新會員資料並報名'));
  expect(await screen.findByRole('alert')).toHaveTextContent('會員資料已變更');
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

async function advanceDirectory(callback: () => void) {
  const clock = vi.spyOn(Date,'now').mockReturnValue(Date.now()+60200);
  try { await act(async () => callback()); }
  finally { clock.mockRestore(); }
}

async function interruptDirectory(status = 503, split = false) {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  try {
    const {submit} = start(undefined, undefined, undefined, split ? extendedForm : event.form);
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.change(await screen.findByLabelText('姓名'), {target: {value: '原稿'}});
    fireEvent.click(screen.getByLabelText(split ? specialLabel : overseasLabel));
    fireEvent.click(screen.getByLabelText('是'));
    api.query.mockRejectedValueOnce({status});
    const refresh = timers.mock.calls.find(([, ms]) => Number(ms) >= 60000 && Number(ms) <= 60100)?.[0];
    if (typeof refresh !== 'function') throw Error('missing registration refresh');
    await advanceDirectory(refresh);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByRole('textbox', {name: '姓名'})).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  } finally {
    timers.mockRestore();
  }
}

it.each([299,301])('respects draft lifetime when returning after %i seconds', async (seconds) => {
  start();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.change(await screen.findByLabelText('姓名'), {target:{value:'草稿'}});
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const hidden = vi.spyOn(document,'hidden','get').mockReturnValue(true);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByDisplayValue('草稿')).not.toBeVisible();
    expect(screen.getByRole('status')).toBeVisible();
    hidden.mockReturnValue(false);
    clock.mockReturnValue(now + seconds * 1000);
    // Revalidation issues a fresh grant, independent of the pre-hide one.
    vi.mocked(annualRequest)
      .mockResolvedValueOnce({subjectId:id})
      .mockResolvedValueOnce({...source, expiresAt: Math.floor(Date.now() / 1000) + 120});
    await act(async () => { fireEvent(document, new Event('visibilitychange')); });
    clock.mockRestore();
    expect(await screen.findByRole('textbox', {name:'姓名'})).toHaveValue(seconds < 300 ? '草稿' : '測試會員');
  } finally {
    hidden.mockRestore();
    clock.mockRestore();
  }
});

it.each([true, false])('keeps the selected ticket on a same-version refresh (split=%s)', async (split) => {
  await interruptDirectory(503, split);
  expect(screen.getByText('重新整理')).toHaveFocus();
  api.query.mockResolvedValue({rows: [{...event, form: extendedForm, annualConsent: true}]});
  await act(async () => { fireEvent.click(screen.getByText('重新整理')); });
  expect(await screen.findByRole('textbox', {name:'姓名'})).toHaveValue('原稿');
  expect(screen.getByLabelText('是')).toBeChecked();
  expect(screen.getByLabelText(split ? specialLabel : overseasLabel)).toBeChecked();
  expect(screen.getByLabelText(split ? overseasLabel : specialLabel)).not.toBeChecked();
  expect(screen.getByLabelText('填寫')).toBeChecked();
});

it.each(['revoked', 'version', 'removed'])('discards the draft on %s during a directory retry', async (reason) => {
  await interruptDirectory(reason === 'revoked' ? 403 : 503);
  if (reason === 'version') api.query.mockResolvedValue({
    rows: [{...event, annualConsent: true, surfaceRevision: crypto.randomUUID()}],
  });
  if (reason === 'removed') {
    expect(screen.getByDisplayValue('原稿')).not.toBeVisible();
    api.query.mockResolvedValue({rows: []});
  }
  await act(async () => { fireEvent.click(screen.getByText('重新整理')); });
  if (reason === 'removed') await screen.findByText('目前沒有活動。');
  else expect(await screen.findByRole('textbox', {name:'姓名'})).toHaveValue('測試會員');
  expect(screen.queryByDisplayValue('原稿')).toBeNull();
});

it('keeps ordinary answers after a foreground refresh failure but never restores a different version', async () => {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  try {
    const ordinary = {...event, form: {ID: crypto.randomUUID(), Pages: [{ID: crypto.randomUUID(), Questions: [
      {ID: crypto.randomUUID(), Kind: 'member', Individual: true, Field: 'phone', Label: '電話'},
      {ID: crypto.randomUUID(), Kind: 'single', Label: '餐點', Options: [{ID: crypto.randomUUID(), Label: '素食'}]},
    ]}]}};
    api.query.mockResolvedValue({rows:[ordinary]});
    render(directory());
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByLabelText('素食'));
    for (const change of [false,true]) {
      api.query.mockRejectedValueOnce({status:503});
      const refresh = timers.mock.calls.findLast(([, ms]) => Number(ms) >= 60000 && Number(ms) <= 60100)?.[0];
      if (typeof refresh !== 'function') throw Error('missing registration refresh');
      await advanceDirectory(refresh);
      if (change) api.query.mockResolvedValue({rows:[{...ordinary,eventVersion:crypto.randomUUID()}]});
      await act(async () => { fireEvent.click(screen.getByText('重新整理')); });
      const choice = await screen.findByRole('radio', {name:'素食'});
      expect(choice).toHaveProperty('checked', !change);
    }
  } finally {
    timers.mockRestore();
  }
});

it('does not advance a late preview after the directory was interrupted and recovered', async () => {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  try {
    const {review, submit} = start();
    const pending = Promise.withResolvers<{mode:string; operationId:string; state:string}>();
    review.mockImplementationOnce(() => pending.promise);
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByLabelText('是'));
    deferPassports();
    acknowledge();
    await act(async () => { fireEvent.click(screen.getByText('確認報名')); });
    expect(review).toHaveBeenCalledOnce();
    api.query.mockRejectedValueOnce({status:503});
    const refresh = timers.mock.calls.find(([, ms]) => Number(ms) >= 60000 && Number(ms) <= 60100)?.[0];
    if (typeof refresh !== 'function') throw Error('missing registration refresh');
    await advanceDirectory(refresh);
    await act(async () => { fireEvent.click(screen.getByText('重新整理')); });
    await screen.findByRole('textbox', {name:'姓名'});
    await act(async () => pending.resolve({state:'pending',mode:'live',operationId:review.mock.calls[0][0].operationId}));
    expect(submit).not.toHaveBeenCalled();
    expect(vi.mocked(annualRequest).mock.calls.some(([body]) => body.action === 'annual_authorize')).toBe(false);
  } finally {
    timers.mockRestore();
  }
});

it('restores the originating tab and link and separates cancellation from confirmation', async () => {
  const receipt = {entryId:crypto.randomUUID(),entryVersion:crypto.randomUUID(),mode:'live',state:'confirmed',submittedAt:row.opensAt};
  api.query.mockResolvedValue({rows:[{...event,receipt}]});
  render(directory());
  fireEvent.click(screen.getByText('我的報名'));
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByRole('heading',{level:1,name:'年會'})).toHaveFocus();
  const request = screen.getByText('申請取消報名');
  fireEvent.click(request);
  fireEvent.click(request);
  expect(api.cancel).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('button', {name:'保留報名'})).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, {key:'Escape'});
  expect(screen.getByText('申請取消報名')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', {name:'返回 · 我的報名'}));
  expect(await screen.findByText('管理')).toHaveFocus();
  expect(screen.getByText('我的報名')).toHaveAttribute('aria-pressed', 'true');
});

it('focuses missing birthday and gender before the guest and clears both hints after selection', async () => {
  start();
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, guestEnabled: true, editable: {...source.editable, birthDate: '', gender: ''}});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByRole('button', {name: /新增家屬/}));
  deferPassports();
  fillEmergency();
  const progress = () => screen.getByRole('navigation', {name: '報名人資料'}).querySelector('button');
  expect(progress()).toHaveTextContent('尚未填寫 · 生日');
  fireEvent.click(progress()!);
  expect(dateSegments('生日')[0]).toHaveFocus();
  fireEvent.click(screen.getByRole('button', {name: /請先填寫.*生日/}));
  expect(dateSegments('生日')[0]).toHaveFocus();
  await enterDate('生日', '1990-03-11');
  expect(progress()).toHaveTextContent('尚未填寫');
  fireEvent.click(screen.getByRole('button', {name: /請先填寫.*性別/}));
  const gender = within(screen.getAllByRole('group', {name: '性別'})[0]);
  expect(gender.queryByRole('radio', {name: '未提供'})).toBeNull();
  expect(gender.getByRole('radio', {name: '男'})).toHaveFocus();
  await userEvent.click(gender.getByRole('radio', {name: '女'}));
  expect(progress()).toHaveTextContent('報名後待補護照');
});

it.each(['生日', '護照效期'])('allows year and month navigation for %s', async (label) => {
  start();
  fireEvent.click(await screen.findByText('報名'));
  await userEvent.click(await screen.findByRole('button', {name: new RegExp(label)}));
  const calendar = within(await screen.findByRole('dialog'));
  expect(calendar.getAllByRole('combobox')).toHaveLength(2);
});

it('reports the first incomplete applicant field and focuses it even with a guest', async () => {
  start();
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId: id})
    .mockResolvedValueOnce({...source, guestEnabled: true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByRole('button', {name: /新增家屬/}));
  deferPassports();
  fillEmergency();
  const progress = () => screen.getByRole('navigation', {name: '報名人資料'}).querySelector('button');
  expect(progress()).toHaveTextContent('報名後待補護照');
  for (const [label, missing] of [
    ['姓名', ' '], ['姓名', ''], ['手機', ''], ['手機', '1234'],
  ]) {
    const field = screen.getAllByLabelText(label)[0] as HTMLInputElement;
    const before = field.value;
    fireEvent.change(field, {target:{value:missing}});
    expect(progress()).toHaveTextContent('尚未填寫');
    const hint = screen.getByRole('button', {name:/請先填寫/});
    expect(hint).toHaveTextContent(label);
    fireEvent.click(hint);
    expect(field).toHaveFocus();
    fireEvent.change(field, {target:{value:before}});
    expect(progress()).toHaveTextContent('報名後待補護照');
  }
});

it.each(['later', 'create', 'join'])('registers only the chosen roommate intent (%s)', async (intent) => {
  const groupId = crypto.randomUUID();
  const stay = vi.fn(async ({stay}) =>
    stay.action === 'family' ? {...familyData, suggestFamily: false} : {groupId, people: 0, previewRevision},
  );
  const {submit} = start(undefined, stay);
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('自行找同住人'));
  expect(screen.getByLabelText('稍後決定')).toBeChecked();
  expect(screen.queryByLabelText('同房邀請碼')).toBeNull();
  fireEvent.click(screen.getByLabelText('否'));
  deferPassports();
  acknowledge();
  const confirm = screen.getByRole('button', {name: '確認報名'});
  if (intent === 'create') fireEvent.click(screen.getByLabelText('我來邀請'));
  if (intent === 'join') {
    fireEvent.click(screen.getByLabelText('我有邀請碼'));
    expect(confirm).toBeDisabled();
    const input = screen.getByLabelText('同房邀請碼');
    fireEvent.change(input, {target: {value: 'abcdefghijklmn23'}});
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByText('確認邀請碼'));
    expect(await screen.findByText(/同房組目前有 0 人/)).toBeVisible();
    expect(screen.queryByText(new RegExp(groupId.slice(0, 8)))).toBeNull();
    expect(submit).not.toHaveBeenCalled();
    fireEvent.change(input, {target: {value: 'abcdefghijklmn24'}});
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByText('確認邀請碼'));
    await screen.findByText(/同房組目前有 0 人/);
  }
  fireEvent.click(confirm);
  expect(await screen.findByText('報名已送出')).toBeVisible();
  const detail = intent === 'create' ? {create: true} : intent === 'join' ? {code: 'ABCDEFGHIJKLMN24',previewRevision} : {};
  expect(submit.mock.calls[0][0].stay).toEqual({choice: 'friends', ...detail});
  expect(stay.mock.calls.some(([q]) => q.stay.action === 'invite')).toBe(false);
});

it('explains which roommates keep a separate arrangement without claiming to move them', async () => {
  stayEntry('personal');
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成0 · 住宿安排'}));
  fireEvent.click(await screen.findByLabelText('共同住宿安排'));
  expect(await screen.findByText(/已另行安排住宿的成員/)).toBeVisible();
  expect(screen.queryByText(/^一併調整/)).toBeNull();
});

it('keeps the owner’s code available for sharing while another adult has a pending personal stay change', async () => {
  const {stay} = stayEntry('personal', true);
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  expect(await screen.findByText('ABCDEFGHIJKLMN23')).toBeVisible();
  expect(screen.getByText('複製邀請碼')).toBeEnabled();
  expect(screen.getByText('複製邀請連結')).toBeEnabled();
  expect(screen.queryByRole('button', {name: '修改 · 合成0 · 住宿安排'})).toBeNull();
  expect(screen.queryByText('產生新邀請碼')).toBeNull();
  expect(screen.queryByText('撤回我的邀請碼')).toBeNull();
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'status')).toBe(true);
});

it('accepts immediate cancellation and reloads the annual receipt', async () => {
  const {entryId} = participantFixture(['active']);
  api.cancel.mockResolvedValue({entryId, state: 'canceled'});
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByText('合成0', {selector: '[data-person-toggle] span, h3'});
  fireEvent.click(screen.getByText('申請取消報名'));
  const before = api.query.mock.calls.length;
  fireEvent.click(screen.getByText('確認申請取消整筆報名'));
  await waitFor(() => expect(api.query.mock.calls.length).toBeGreaterThan(before));
  expect(api.cancel).toHaveBeenCalledTimes(1);
});

it.each(['ready', 'review', 'missing', 'returned', 'closed', 'error'])(
  'shows only actionable deadlines for %s and keeps a single cancellation path',
  async (state) => {
    const entryId = crypto.randomUUID();
    const receipt = {entryId, mode: 'live', entryVersion: crypto.randomUUID(), state: 'confirmed'};
    const participant = {subjectId: id, revision: crypto.randomUUID(), position: 1, state: 'active', choice: 'office'};
    api.query.mockResolvedValue({rows: [{...event, mode: 'live', phase: 'open', receipt, ticketFollowUp: true, participants: [participant]}]});
    api.client.mockReturnValue({me: {query: api.query}});
    api.group.mockResolvedValue({joined: false});
    const ticket = Promise.withResolvers<void>();
    vi.mocked(annualRequest).mockImplementation(async (body) => {
      if (body.action === 'annual_self') return {subjectId: id};
      if (body.action === 'annual_people') return {people: [{subjectId: id, kind: 'self', name: '合成會員'}]};
      await ticket.promise;
      if (state === 'error') throw Error();
      return {entryId, revision: crypto.randomUUID(), state: state === 'closed' ? 'missing' : state,
        ...(state === 'returned' ? {returnId: crypto.randomUUID()} : {}),
        until: state === 'closed' ? '2000-01-01' : '2099-01-01'};
    });
    render(directory());
    fireEvent.click(await screen.findByText('管理'));
    const name = await screen.findByText('合成會員', {selector: 'h3'});
    expect(name).toBeVisible();
    expect(screen.getByText('申請取消報名')).toBeEnabled();
    expect(screen.queryByRole('status', {name: '報名成員'})).toBeNull();
    await act(async () => ticket.resolve());
    if (state === 'missing' || state === 'returned') {
      expect(await screen.findByText(/^補件期限/)).toBeVisible();
      fireEvent.click(screen.getByText('補件'));
      expect(screen.getByText(/^補件期限/)).toBeVisible();
      expect(screen.getByText('儲存')).toBeDisabled();
    } else {
      const status = state === 'ready' || state === 'review' ? '護照已提供'
        : state === 'error' ? '護照狀態暫時無法載入' : '護照補件已逾期';
      expect(await screen.findByText(new RegExp(status))).toBeVisible();
      expect(screen.queryByText(/^補件期限/)).toBeNull();
      expect(screen.queryByText(/待補護照/)).toBeNull();
    }
    expect(screen.queryByText('取消此人報名')).toBeNull();
    expect(screen.getByText('申請取消報名')).toBeEnabled();
  },
);

it.each([overseasId, specialId])('requires a fresh delegation when switching %s to office', async (flightOptionId) => {
  const entryId = crypto.randomUUID(), revision = crypto.randomUUID();
  const receipt = {entryId, mode: 'live', state: 'confirmed', entryVersion: crypto.randomUUID()};
  const participant = {subjectId: id, revision, position: 1, state: 'active', choice: 'independent',
    ticketChange: 'independent', flightOptionId, canChangeFlight: true, canDelegateFlight: true};
  const person = vi.fn().mockResolvedValue(receipt);
  api.query.mockResolvedValue({rows: [{...event, mode: 'live', phase: 'open', receipt, participants: [participant]}]});
  api.client.mockReturnValue({me: {query: api.query, person}});
  api.group.mockResolvedValue({joined: false});
  vi.mocked(annualRequest).mockImplementation(async (body) =>
    body.action === 'annual_self' ? {subjectId: id} : {people: [{subjectId: id, kind: 'self', name: '合成會員'}]});
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button',{name:'更改 · 合成會員 · 機票如何安排'}));
  expect(screen.getByLabelText(flightOptionId === overseasId ? overseasLabel : specialLabel)).toBeChecked();
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  fireEvent.click(screen.getByLabelText('教會協助'));
  expect(screen.getByText('送出申請')).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/我同意委託辦公室/));
  fireEvent.click(screen.getByText('送出申請'));
  await waitFor(() => expect(screen.queryByText('送出申請')).toBeNull());
  expect(person).toHaveBeenCalledWith({eventId: event.eventId, entryId,
    person: {action: 'flight', subjectId: id, revision, flightOptionId: office, delegate: true}}, expect.any(AbortSignal));
});

it('opens a family summary and returns focus without a write', async () => {
  const {person} = participantFixture(['active','active','active']);
  fireEvent.click(await screen.findByText('管理'));
  const toggle = await screen.findByRole('button', {name:'合成1'});
  expect(toggle).toHaveAttribute('aria-expanded','false');
  expect(screen.queryByRole('region',{name:'合成1 · 活動資料'})).toBeNull();
  fireEvent.click(toggle);
  fireEvent.click(await screen.findByRole('button',{name:'更正 · 合成1 · 活動資料'}));
  expect(within(screen.getByRole('region',{name:'合成1 · 活動資料'})).getByLabelText('是')).toBeEnabled();
  expect(screen.queryByRole('button',{name:'編輯 · 合成1'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'取消'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'更正 · 合成1 · 活動資料'})).toHaveFocus());
  fireEvent.click(toggle);
  expect(person).not.toHaveBeenCalled();
  expect(api.cancel).not.toHaveBeenCalled();
});

it('loads three passport statuses once and routes both deadlines to the right person without writing',async()=>{
  const entryId=crypto.randomUUID();
  const participants=[id,crypto.randomUUID(),crypto.randomUUID()].map((subjectId,i)=>({
    subjectId, position:i+1, state:'active', choice:'office', revision:crypto.randomUUID(),
  }));
  const receipt={entryId,mode:'live',state:'confirmed',entryVersion:crypto.randomUUID()};
  api.query.mockResolvedValue({rows:[{...event,mode:'live',phase:'open',receipt,participants,ticketFollowUp:true,
    dependentTicketSubjects:participants.slice(1).map(p=>p.subjectId)}]});
  const person=vi.fn();
  api.client.mockReturnValue({me:{query:api.query,person}});
  api.group.mockResolvedValue({joined:false});
  const reads=vi.mocked(annualRequest).mockImplementation(async body=>{
    if(body.action==='annual_self') return {subjectId:id};
    if(body.action==='annual_people') return {people:participants.map(({subjectId},i)=>({subjectId,name:'合成'+i,kind:i?'child':'self'}))};
    if(body.action!=='annual_ticket_status') throw Error();
    const index=participants.findIndex(p=>p.subjectId===body.subjectId);
    if (body.viewPassport) return {eventId:event.eventId, entryId, subjectId:id, revision:participants[0].revision,
      state:'ready', passport:examplePassport};
    return {entryId,revision:participants[index].revision,state:['ready','missing','returned'][index],
      ...(index?{agentVersion:crypto.randomUUID()}:{}),...(index===2?{returnId:crypto.randomUUID()}:{}),
      until:'2099-01-0'+(index+1)};
  });
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  const fill = await screen.findByRole('button',{name:'補件 · 合成1 · 護照'});
  const fix = await screen.findByRole('button',{name:'補件 · 合成2 · 護照'});
  expect(screen.getByText(/2 人待補護照/)).toBeVisible();
  expect(screen.queryByLabelText('護照號碼')).toBeNull();
  expect(screen.getAllByText(/^補件期限/).map(p=>p.textContent)).toEqual([
    '補件期限 2099/01/02', '補件期限 2099/01/03']);
  fireEvent.click(fill);
  expect(screen.getByText('合成1 · 補填護照資料')).toBeVisible();
  fireEvent.click(screen.getByText('local scan'));
  const discard=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(fix);
  expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTH');
  fireEvent.click(fix);
  discard.mockRestore();
  expect(screen.getByText('合成2 · 護照退回待補正', {selector:'strong'})).toBeVisible();
  expect(screen.getByLabelText('護照號碼')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', {name: '取消'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'補件 · 合成2 · 護照'})).toHaveFocus());
  expect(screen.queryByRole('button', {name: /查看資料|收合資料/})).toBeNull();
  expect(await screen.findByText(examplePassport.passportNumber)).toBeVisible();
  const queries=reads.mock.calls.map(([q])=>q).filter(q=>q.action==='annual_ticket_status');
  expect(queries).toHaveLength(4);
  expect(queries.filter(q=>q.viewPassport)).toEqual([
    {action:'annual_ticket_status',subjectId:id,entryId,eventId:event.eventId,viewPassport:true},
  ]);
  for(const {subjectId} of participants) expect(queries).toContainEqual({action:'annual_ticket_status',subjectId,entryId,eventId:event.eventId});
  expect(reads.mock.calls.every(([q])=>['annual_ticket_status','annual_self','annual_people'].includes(String(q.action)))).toBe(true);
  expect(person).not.toHaveBeenCalled();
  expect(api.cancel).not.toHaveBeenCalled();
});

it.each(['active','cancel_pending'])('keeps caregiver with a child in %s and dismisses stale whole confirmation',async state=>{
  const {person}=participantFixture(['active',state],{care:true});
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByRole('button',{name:'合成0'});
  expect(screen.queryByRole('button',{name:/取消此人報名.*合成0/})).toBeNull();
  expect(screen.getByText(/照顧者無法單獨取消.*頁尾/)).toBeVisible();
  fireEvent.click(screen.getByText('申請取消整筆報名'));
  expect(screen.getAllByText(/照顧者無法單獨取消/)).toHaveLength(2);
  fireEvent.click(screen.getByText('保留報名'));
  fireEvent.click(await screen.findByRole('button',{name:'更正 · 合成0 · 活動資料'}));
  expect(screen.queryByText('確認申請取消整筆報名')).toBeNull();
  expect(person).not.toHaveBeenCalled();
  expect(api.cancel).not.toHaveBeenCalled();
});

it('applies only the enabled event types and a per-person reminder without sending a registration', async () => {
  const guestPolicy={revision:crypto.randomUUID(),types:[
    {typeId:crypto.randomUUID(),rule:'adultOnly',labels:{'zh-Hant':'同行成人'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership:true},
  ]};
  const {submit}=start(undefined,undefined,undefined,event.form,guestPolicy);
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  expect(screen.getByRole('radio',{name:'同行成人'})).toBeChecked();
  expect(screen.getByRole('link',{name:'前往會員中心關聯家人'})).toHaveAttribute('rel','noopener noreferrer');
  expect(screen.getByRole('checkbox',{name:/我確認這位家屬/})).not.toBeChecked();
  expect(screen.queryByRole('button',{name:/^＋ 新增家屬$/})).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('does not restore disabled guests or saved children from the legacy picker',async()=>{
  start(undefined,undefined,undefined,event.form,{revision:crypto.randomUUID(),types:[]});
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true,dependents:[
    {kind:'child',registrationName:'合成孩子',subjectId:crypto.randomUUID(),basicVersion:crypto.randomUUID(),additionalVersion:crypto.randomUUID()},
  ]});
  fireEvent.click(await screen.findByText('報名'));
  await screen.findByDisplayValue('測試會員');
  expect(screen.queryByText(/新增家屬|合成孩子/)).toBeNull();
});

it('requires a valid emergency contact before each participant’s first attendance question', async () => {
  start();
  fireEvent.click(await screen.findByText('報名'));
  const name = await screen.findByLabelText('聯絡人姓名');
  expect(name).toBeRequired();
  expect(screen.queryByText(/兩欄皆必填|選擇國碼後輸入/)).toBeNull();
  const phone = screen.getByLabelText('聯絡人電話');
  expect(phone).toBeRequired();
  expect(phone.compareDocumentPosition(screen.getByLabelText('是')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(name, {target: {value: '   '}});
  fireEvent.change(phone, {target: {value: '123'}});
  fireEvent.click(screen.getByRole('button', {name: /請先填寫.*緊急聯絡人/}));
  expect(name).toHaveFocus();
  fireEvent.change(name, {target: {value: '合成'}});
  fireEvent.click(screen.getByRole('button', {name: /請先填寫.*緊急聯絡人/}));
  expect(phone).toHaveFocus();
  for (const value of ['+60', '+886', '+123456', '+1234567890123456']) {
    fireEvent.change(phone, {target: {value}});
    fireEvent.blur(phone);
    expect(phone).toBeInvalid();
  }
  fireEvent.change(phone, {target: {value: '+819012345678'}});
  expect(phone).toBeValid();
  fireEvent.change(phone, {target: {value: '+60 12 345 6789'}});
  deferPassports();
  expect(screen.getByRole('button', {name: /請先填寫.*是否首次/})).toBeVisible();
});

it('counts each missing person once, fills a collapsed row and shows the authorized contact on expansion', async () => {
  const entryId = crypto.randomUUID();
  const guest = crypto.randomUUID();
  const participants = [id, guest].map((subjectId, i) => ({
    subjectId, position: i + 1, state: 'active', choice: i ? 'office' : 'independent', revision: crypto.randomUUID(),
  }));
  const receipt = {entryId, mode: 'live', state: 'confirmed', entryVersion: crypto.randomUUID()};
  api.query.mockResolvedValue({rows: [{...event, mode: 'live', phase: 'open', receipt, participants,
    dependentTicketSubjects: [guest]}]});
  api.client.mockReturnValue({me: {query: api.query}});
  api.group.mockResolvedValue({joined: false});
  const version = crypto.randomUUID();
  const updates: Record<string, unknown>[] = [];
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') return {people: [
      {subjectId: id, name: '本人', kind: 'self', canEditEmergency: true},
      {subjectId: guest, name: '小安', kind: 'child', canEditEmergency: true,
        ...(updates.length && {emergencyContact: updates.at(-1)?.emergencyContact, emergencyVersion: version})},
    ]};
    if (body.action === 'annual_ticket_status') return {entryId, revision: participants[1].revision,
      state: 'missing', agentVersion: crypto.randomUUID(), until: '2099-01-01'};
    if (body.action !== 'annual_emergency_update') throw Error();
    updates.push(body);
    return {saved: true};
  });
  render(directory());
  fireEvent.click(await screen.findByRole('button', {name: getMessages('zh-Hant').registrations.manageShort}));
  fireEvent.click(await screen.findByRole('button', {name: '小安 · 補填 · 緊急聯絡人'}));
  expect(screen.getByText(/2 人待補資料/)).toBeVisible();
  const card=within(screen.getByRole('button',{name:'小安'}).closest('fieldset')!);
  fireEvent.change(card.getByLabelText('聯絡人姓名'),{target:{value:'合成聯絡人0'}});
  fireEvent.change(card.getByLabelText('聯絡人電話'),{target:{value:'+886912345670'}});
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(() => expect(card.queryByLabelText('聯絡人姓名')).toBeNull());
  expect(updates).toMatchObject([{subjectId: id, participantId: guest, entryId,
    emergencyContact: {name: '合成聯絡人0', phone: '+886912345670'}}]);
  expect(updates[0].emergencyVersion).toBeUndefined();
  expect(await screen.findByText('+886912345670', {selector: 'dd'})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name: '更正 · 小安 · 緊急聯絡人'}));
  expect(screen.queryByText(/兩欄皆必填|選擇國碼後輸入/)).toBeNull();
  const phone = screen.getByLabelText('聯絡人電話');
  expect(phone).toHaveValue('912345670');
  fireEvent.change(phone, {target: {value: '02-2345-6789'}});
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(() => expect(updates[1]).toMatchObject({emergencyVersion: version,
    emergencyContact: {phone: '+886223456789'}}));
});
it.each([true,false])('requires a separate spouse mandate regardless of reminder %s', async (remindMembership)=>{
  const guestPolicy={revision:crypto.randomUUID(),types:[
    {typeId:'spouse',rule:'adultOnly',labels:{'zh-Hant':'配偶'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership},
  ]};
  const {review,submit}=start(undefined,undefined,undefined,event.form,guestPolicy);
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  const prompt='配偶已有會員帳號嗎？';
  if(remindMembership){
    expect(screen.getByText(prompt)).toBeVisible();
    expect(screen.queryByRole('checkbox',{name:/我確認配偶/})).toBeNull();
    expect(screen.getByRole('link',{name:/關聯家人/}).getAttribute('href')).toMatch(/\/profile\/member-details#family$/);
    fireEvent.click(screen.getByText('查看辦會員方式'));
    expect(screen.getByRole('link',{name:/註冊連結/}).getAttribute('href')).toMatch(/\/register$/);
    fireEvent.click(screen.getByText('尚無帳號，繼續代報'));
  } else expect(screen.queryByText(prompt)).toBeNull();
  const mandate=screen.getByRole('checkbox',{name:/我確認配偶/});
  expect(mandate).not.toBeChecked();
  expect(mandate).toBeRequired();
  fireEvent.click(mandate);
  expect(mandate).toBeChecked();
  if(remindMembership){
    const discard=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const link=screen.getByRole('link',{name:/關聯家人/});
    fireEvent.click(link);
    expect(mandate).toBeChecked();
    fireEvent.click(link);
    expect(screen.queryByText(prompt)).toBeNull();
    discard.mockRestore();
  }
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(vi.mocked(annualRequest).mock.calls.some(([q])=>q.action==='annual_guests')).toBe(false);
});

it('orders guest contact and mandate prompts by field and focuses the missing input', async () => {
  const types = [{typeId:crypto.randomUUID(),rule:'adultOnly',labels:{'zh-Hant':'家人'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership:false}];
  start(undefined,undefined,undefined,event.form,{revision:crypto.randomUUID(),types});
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  fireEvent.change(screen.getAllByLabelText('姓名')[1],{target:{value:'合成家人'}});
  fireEvent.click(screen.getAllByLabelText('是')[0]);
  deferPassports();
  fillEmergency();
  await enterDate('生日','1988-05-01',1);
  fireEvent.click(screen.getAllByLabelText('男')[1]);
  fireEvent.click(screen.getByLabelText('使用家屬本人的聯絡資料'));
  const mobile = screen.getAllByLabelText('手機')[1];
  const email = screen.getByLabelText('電子信箱');
  function focus(label:string, input:HTMLElement) {
    fireEvent.click(screen.getByRole('button',{name:new RegExp('請先填寫.*'+label)}));
    expect(input).toHaveFocus();
  }
  focus('手機', mobile);
  fireEvent.change(email,{target:{value:'guest@example.invalid'}});
  focus('手機', mobile);
  fireEvent.change(mobile,{target:{value:'+886900000001'}});
  fireEvent.change(email,{target:{value:''}});
  focus('電子信箱', email);
  fireEvent.change(email,{target:{value:'guest@example.invalid'}});
  focus('代報同意',screen.getByRole('checkbox',{name:/我確認這位家屬/}));
});

it('resets the guest mandate on birthday and gender changes but keeps it for contact edits', async () => {
  const types = [{typeId:crypto.randomUUID(),rule:'adultOnly',labels:{'zh-Hant':'家人'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership:false}];
  start(undefined,undefined,undefined,event.form,{revision:crypto.randomUUID(),types});
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  await enterDate('生日','1988-05-01',1);
  fireEvent.click(screen.getAllByLabelText('男')[1]);
  const mandate = screen.getByRole('checkbox',{name:/我確認這位家屬/});
  fireEvent.click(mandate);
  fireEvent.click(screen.getByLabelText(getMessages('zh-Hant').registrations.party.own));
  expect(mandate).toBeChecked();
  await enterDate('生日','1987-05-01',1);
  expect(mandate).not.toBeChecked();
  fireEvent.click(mandate);
  fireEvent.click(screen.getAllByLabelText('女')[1]);
  expect(mandate).not.toBeChecked();
}, 15000);

it.each([true, false])('rechecks annual consent (%s) before registering an adult spouse and keeps the mandate out of Operations', async (annualConsent) => {
  const spouse=crypto.randomUUID();
  const types=[{typeId:'spouse',rule:'adultOnly',labels:{'zh-Hant':'配偶'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership:true}];
  const {review,submit}=start(undefined,undefined,undefined,event.form,{revision:crypto.randomUUID(),types});
  const revision=crypto.randomUUID();
  vi.mocked(annualRequest).mockImplementation(async body=>{
    if(body.action==='annual_self')return {subjectId:id};
    if(body.action==='annual_review')return {...source,guestEnabled:true};
    if(body.action==='annual_guests')return {subjects:[spouse]};
    if(body.action==='annual_authorize')return {operationId:(body.submission as {operationId:string}).operationId,expiresAt:newExpiry()};
    throw Error();
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByRole('button',{name:/新增家屬/}));
  fireEvent.click(screen.getByText('尚無帳號，繼續代報'));
  fireEvent.change(screen.getAllByLabelText('姓名')[1],{target:{value:'測試 配偶甲'}});
  await enterDate('生日','1988-05-01',1);
  await userEvent.click(within(screen.getAllByRole('group',{name:'性別'})[1]).getByRole('radio',{name:'男'}));
  fireEvent.click(screen.getAllByLabelText('否')[1]);
  deferPassports();
  acknowledge();
  expect(screen.queryByRole('button',{name:'確認報名'})).toBeDisabled();
  const mandate = screen.getByRole('checkbox',{name:/我確認配偶/});
  fireEvent.click(mandate);
  fireEvent.change(screen.getAllByLabelText('姓名')[1],{target:{value:'測試 配偶乙'}});
  expect(mandate).not.toBeChecked();
  expect(screen.getByRole('button',{name:'確認報名'})).toBeDisabled();
  fireEvent.click(mandate);
  api.query.mockResolvedValue({rows:[{...event,annualConsent,guestPolicy:{revision,types}}]});
  fireEvent.click(screen.getByRole('button',{name:'確認報名'}));
  if (!annualConsent) {
    expect(await screen.findByText('同行名單有變動，請重新確認。')).toBeVisible();
    expect(vi.mocked(annualRequest).mock.calls.some(([b]) => b.action === 'annual_guests')).toBe(false);
    expect(review).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    return;
  }
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce(),{timeout:10000});
  const requests=vi.mocked(annualRequest).mock.calls.map(([b])=>b);
  expect(requests.find(b=>b.action==='annual_guests')).toMatchObject({policyRevision:revision,typeIds:['spouse']});
  expect(requests.find(b=>b.action==='annual_authorize')?.participants).toMatchObject([
    {kind:'self'}, {kind:'eventGuest',subjectId:spouse,registrationName:'測試 配偶乙',proxyConfirmed:true,useApplicantContact:true},
  ]);
  for(const op of [review,submit]){
    expect(op.mock.calls[0][0].subjects).toEqual([id,spouse]);
    expect(JSON.stringify(op.mock.calls[0][0])).not.toMatch(/proxyConfirmed|配偶[甲乙]|1988-05-01/);
  }
},60000);

it.each(['identity', 'write', 'reload'])('keeps a slow correction safe during %s', async (phase) => {
  participantFixture(['active']);
  const t = getMessages('zh-Hant').registrations;
  const pending = Promise.withResolvers<void>();
  const basic = {registrationName:'合成會員', mobile:'+886912345678', gender:'male', birthDate:'1990-01-01', needs:''};
  let saving = false;
  let writes = 0;
  let blocked: AbortSignal | undefined;
  vi.mocked(annualRequest).mockImplementation(async (body, _auth, signal) => {
    if (body.action === 'annual_basic_update') writes++;
    const step = body.action === 'annual_self' ? 'identity' : body.action === 'annual_people' ? 'reload' : 'write';
    if (saving && step === phase && !blocked) {
      blocked = signal;
      await pending.promise;
    }
    if (body.action === 'annual_self') return {subjectId:id};
    if (body.action === 'annual_basic_update') {
      basic.mobile = '+886923456789';
      return {saved:true};
    }
    if (body.action !== 'annual_people') throw Error();
    return {people:[{subjectId:id, kind:'self', name:basic.registrationName, basic:{...basic}, basicVersion:crypto.randomUUID(), basicUntil:'2099-01-01T00:00:00Z'}]};
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button', {name:'修改 · 合成會員 · 基本資料'}));
  fireEvent.change(screen.getByLabelText('手機'), {target:{value:'0923456789'}});
  const save = screen.getByRole('button', {name:'儲存'});
  saving = true;
  vi.useFakeTimers({toFake:['setTimeout', 'clearTimeout']});
  try {
    await act(async () => { fireEvent.click(save); fireEvent.click(save); });
    if (phase !== 'reload') expect(screen.getByRole('button', {name:t.savingChanges})).toBeDisabled();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText(phase === 'reload' ? t.savedRefreshing : t.saveWaiting)).toBeVisible();
    act(() => vi.advanceTimersByTime(25000));
    expect(blocked?.aborted).toBe(true);
    await act(async () => pending.resolve());
    expect(writes).toBe(phase === 'identity' ? 0 : 1);
    if (phase === 'reload') {
      const alert = screen.getByText(t.basicSavedReload);
      await act(async () => { fireEvent.click(within(alert).getByText(t.retry)); });
      expect(screen.getByText('+886923456789')).toBeVisible();
      expect(screen.getByText(t.originalEntry)).toBeVisible();
      fireEvent.click(screen.getByRole('button', {name:'修改 · 合成會員 · 基本資料'}));
      expect(screen.queryByText(t.originalEntry)).toBeNull();
      expect(writes).toBe(1);
    } else {
      expect(screen.getByLabelText('手機')).toHaveValue('0923456789');
      expect(screen.getByText(phase === 'identity' ? t.saveNotSent : t.saveChecking)).toBeVisible();
      if (phase === 'write') expect(save).toBeDisabled();
      else expect(save).toBeEnabled();
    }
  } finally {
    vi.useRealTimers();
  }
});

it('keeps failed corrections local and saves only the selected registration with its version', async () => {
  const {participants,entryId}=participantFixture(['active']);
  const subjectId=participants[0].subjectId;
  const basicVersion=crypto.randomUUID();
  const basic={registrationName: '合成會員',mobile:'+886912345678',gender:'male',birthDate:'1990-01-01',needs:''};
  let attempts=0;
  vi.mocked(annualRequest).mockImplementation(async body=>{
    if(body.action==='annual_self')return {subjectId:id};
    if(body.action==='annual_basic_update'){
      if(++attempts===1)throw {status:400};
      expect(body).toEqual({action:'annual_basic_update',entryId,eventId:event.eventId,subjectId:id,participantId:subjectId,basicVersion,contactOnly:true,basic:{mobile:'+886923456789'}});
      basic.mobile='+886923456789';
      return {saved:true};
    }
    return {people:[{subjectId,kind:'self',name:'合成會員',basic:{...basic},basicVersion,basicUntil:'2030-01-01T00:00:00Z'}]};
  });
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByText('+886912345678')).toBeVisible();
  expect(screen.queryByLabelText('手機')).toBeNull();
  const basicArea = screen.getByRole('region', {name:'合成會員 · 基本資料'});
  expect(basicArea.querySelector('time')).toHaveTextContent('可修改至 2030/01/01');
  expect(basicArea.querySelector('time')?.compareDocumentPosition(basicArea.querySelector('dl')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fireEvent.click(screen.getByRole('button',{name:'修改 · 合成會員 · 基本資料'}));
  expect(basicArea.querySelector('time')).toBeVisible();
  fireEvent.change(screen.getByLabelText('手機'),{target:{value:'0923456789'}});
  fireEvent.click(screen.getByText('儲存'));
  expect(await screen.findByText(/請檢查基本資料/)).toBeVisible();
  expect(screen.getByLabelText('手機')).toHaveValue('0923456789');
  fireEvent.click(screen.getByText('儲存'));
  expect(await screen.findByText('+886923456789', {selector: 'dd'})).toBeVisible();
  expect(attempts).toBe(2);
});

it('counts missing passports for purchased and independent travelers without requesting passport fields',async()=>{
  const entryId=crypto.randomUUID();
  const participants=[{subjectId:id,position:1,state:'active',choice:'office',bookingState:'issued'},
    {subjectId:crypto.randomUUID(),position:2,state:'active',choice:'independent'}];
  api.query.mockResolvedValue({rows:[{...event,passportUntil:'2099-01-01T00:00:00Z',mode:'live',phase:'open',participants,
    receipt:{entryId,state:'confirmed',mode:'live'}}]});
  const reads=vi.mocked(annualRequest).mockImplementation(async q=>q.action==='annual_self'?{subjectId:id}:
    {people:participants.map((p,i)=>({subjectId:p.subjectId,passportStatus:i?'missing':'overdue'}))});
  render(directory());
  expect(await screen.findByText('護照或聯絡方式待確認 · 2 人',{},{timeout:3000})).toBeVisible();
  expect(reads.mock.calls.at(-1)?.[0]).toEqual({action:'annual_people',subjectId:id,entryId,eventId:event.eventId,
    subjects:participants.map(p=>p.subjectId),passportStatusOnly:true});
});

it('counts missing passport and contact once per active person without requesting a document',async()=>{
  const entryId=crypto.randomUUID(),subjectId=crypto.randomUUID();
  const participants=[{subjectId,position:1,state:'active',contactPending:true},
    {subjectId:id,position:2,state:'active'},{subjectId:crypto.randomUUID(),state:'canceled',returned:true}];
  api.query.mockResolvedValue({rows:[{...event,mode:'live',phase:'open',participants,ticketFollowUp:true,
    dependentTicketSubjects:[id],receipt:{entryId,state:'confirmed',mode:'live'}}]});
  const reads=vi.mocked(annualRequest).mockResolvedValue({entryId,revision:crypto.randomUUID(),state:'missing'});
  render(directory());
  expect(await screen.findByText('護照或聯絡方式待確認 · 2 人',{},{timeout:3000})).toBeVisible();
  expect(reads).toHaveBeenCalledTimes(2);
  for(const [payload] of reads.mock.calls)expect(payload).toEqual({action:'annual_ticket_status',entryId,eventId:event.eventId,subjectId:expect.any(String)});
});

it('does not rebase a dirty registration draft onto a newer version after refresh', async () => {
  const {AnnualPeople} = await import('./AnnualPeople');
  const basic = {
    registrationName: '合成會員',
    mobile: '+886912345678',
    gender: 'male',
    birthDate: '1990-01-01',
    needs: '',
  };
  const props = {
    auth: {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()},
    locale: 'zh-Hant' as const,
    labels: getMessages('zh-Hant').registrations,
    row: event as unknown as React.ComponentProps<typeof AnnualPeople>['row'],
    entryId: crypto.randomUUID(),
    api: {} as React.ComponentProps<typeof AnnualPeople>['api'],
    refresh: vi.fn(),
    members: [{subjectId: id, state: 'active' as const, choice: 'independent' as const, firstTime: true}],
  };
  vi.mocked(annualRequest).mockImplementation(async (b) =>
    b.action === 'annual_self'
      ? {subjectId: id}
      : {people: [{subjectId: id, name: '合成會員', basicVersion: crypto.randomUUID(), basic}]},
  );
  const {rerender} = render(<AnnualPeople {...props} resume={0} />);
  fireEvent.click(await screen.findByRole('button', {name: '修改 · 合成會員 · 基本資料'}));
  fireEvent.change(screen.getByLabelText('手機'), {target: {value: '0923456789'}});
  rerender(<AnnualPeople {...props} resume={1} />);
  await screen.findByRole('alert');
  expect(screen.getByLabelText('手機')).toHaveValue('0923456789');
  expect(screen.getByRole('alert')).toHaveTextContent('資料已變更');
  expect(screen.getByText('儲存')).toBeDisabled();
  fireEvent.click(screen.getByText('儲存'));
  expect(vi.mocked(annualRequest).mock.calls.some(([b]) => b.action === 'annual_basic_update')).toBe(false);
  const discard = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    const retry = screen.getByRole('button', {name: props.labels.discardEdit});
    fireEvent.click(retry);
    expect(discard).toHaveBeenCalledWith(props.labels.party.discard);
    expect(screen.getByLabelText('手機')).toHaveValue('0923456789');
    expect(props.refresh).not.toHaveBeenCalled();
    discard.mockReturnValue(true);
    fireEvent.click(retry);
    expect(screen.queryByLabelText('手機')).toBeNull();
    expect(props.refresh).toHaveBeenCalledOnce();
  } finally {
    discard.mockRestore();
  }
});
it('warns the lead about room assignment and sends only the confirmed participant cancellation', async () => {
  const {person, participants} = participantFixture(['active', 'active'], {waiting: true});
  fireEvent.click(await screen.findByText('管理'));
  const button = await screen.findByRole('button', {name: '申請取消此人報名 · 合成0'});
  fireEvent.click(button);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(/原同住邀請失效/)).toBeVisible();
  expect(dialog.getByText('保留報名')).toHaveFocus();
  expect(person).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', {name: '合成0 · 申請取消此人報名'}));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(person).toHaveBeenCalledTimes(1);
  expect(person.mock.calls[0][0].person).toEqual({
    action: 'cancel',
    subjectId: participants[0].subjectId,
    revision: participants[0].revision,
  });
  expect(api.cancel).not.toHaveBeenCalled();
});

it.each([false, true])(
  'submits only changed activity fields and handles a second service failure (%s)',
  async (fail) => {
    const {participants, entryId, person} = participantFixture(['active']);
    const participantId = participants[0].subjectId;
    const basicVersion = crypto.randomUUID(),
      emergencyVersion = crypto.randomUUID();
    const basic = {
      registrationName: '王小文',
      mobile: '+886912345678',
      gender: 'female',
      birthDate: '1990-01-01',
      needs: '素食',
    };
    const email = 'demo@example.invalid';
    const requests: Record<string, unknown>[] = [];
    vi.mocked(annualRequest).mockImplementation(async (b) => {
      if (b.action === 'annual_self') return {subjectId: id};
      if (b.action === 'annual_people')
        return {
          people: [
            {
              subjectId: participantId,
              kind: 'self',
              name: '小文',
              basicVersion,
              basic,
              registrationEmail: email,
              emergencyVersion,
              canEditEmergency: true,
              emergencyContact: {name: '範例', phone: '+886911111111'},
            },
          ],
        };
      requests.push(b);
      if (fail) person.mockRejectedValueOnce(Error('unknown result'));
      return {saved: true};
    });
    fireEvent.click(await screen.findByText('管理'));
    const edit = await screen.findByRole('button', {name: '更正 · 小文 · 活動資料'});
    expect(screen.queryByRole('button', {name: '編輯 · 小文'})).toBeNull();
    expect(screen.getByText(email)).toBeVisible();
    fireEvent.click(edit);
    for (const name of ['姓名', '手機', '聯絡人姓名', '聯絡人電話'])
      expect(screen.queryByLabelText(name)).toBeNull();
    fireEvent.change(screen.getByLabelText(/小文 特殊需求/), {target: {value: '無麩質'}});
    fireEvent.click(screen.getByLabelText('否'));
    const save = screen.getByRole('button', {name: '儲存'});
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({
      entryId, participantId, basicVersion, contactOnly: true, action: 'annual_basic_update',
    });
    expect(requests[0].basic).toEqual({needs: '無麩質'});
    expect(JSON.stringify(requests)).not.toContain(email);
    if (fail) {
      const progress = (await screen.findByText(getMessages('zh-Hant').registrations.saveChecking)).closest('[role=alert]')!;
      expect(save).toBeDisabled();
      expect(screen.getByLabelText(/小文 特殊需求/)).toBeDisabled();
      expect(progress).toHaveTextContent('已儲存');
      expect(progress).toHaveTextContent('結果待確認');
      expect(person).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('已更新原報名')).toBeNull();
    } else {
      await screen.findByText('已更新原報名');
      expect(person).toHaveBeenCalledTimes(1);
      expect(person.mock.calls[0][0].person).toEqual({
        action: 'correct',
        revision: participants[0].revision,
        subjectId: participantId,
        firstTime: false,
      });
    }
  },
);

it.each(['approved', 'pending', 'otherEntry'])(
  'checks the next participant revision between attendance, flight and lodging (%s)',
  async (state) => {
    const {entryId, participants, person} = stayEntry('personal');
    const member = participants[0];
    Object.assign(member, {canChangeFlight: true, choice: 'office', firstTime: true});
    const next = [member.revision, crypto.randomUUID(), crypto.randomUUID()];
    const receipt = {entryId, mode: 'live', state: 'confirmed', entryVersion: crypto.randomUUID()};
    const project = (step: number) =>
      api.query.mockResolvedValue({
        rows: [
          {
            ...event,
            mode: 'live',
            phase: 'open',
            stayEnabled: true,
            receipt: {...receipt, entryId: step && state === 'otherEntry' ? crypto.randomUUID() : entryId},
            participants: [
              {
                ...member,
                revision: next[step],
                firstTime: step === 0,
                ...(step === 2 &&
                  (state === 'pending'
                    ? {ticketChange: 'pending'}
                    : {choice: 'independent', flightOptionId: overseasId})),
              },
              ...participants.slice(1),
            ],
          },
        ],
      });
    project(0);
    let step = 0;
    person.mockImplementation(async () => {
      if (++step <= 2) project(step);
      return {...receipt, submittedAt: row.opensAt};
    });
    fireEvent.click(await screen.findByText('管理'));
    fireEvent.click(await screen.findByRole('button', {name: '更正 · 合成0 · 活動資料'}));
    fireEvent.click(screen.getByLabelText('否'));
    expect(screen.queryByLabelText(overseasLabel)).toBeNull();
    fireEvent.click(screen.getByText('儲存'));
    if (state !== 'otherEntry') {
      await waitFor(()=>expect(within(screen.getByRole('region',{name:'合成0 · 活動資料'})).getByText('否', {selector:'dd'})).toBeVisible());
      fireEvent.click(await screen.findByRole('button', {name: '更改 · 合成0 · 機票如何安排'}));
      fireEvent.click(screen.getByLabelText(overseasLabel));
      fireEvent.click(screen.getByText('送出申請'));
      if (state === 'approved') {
        await screen.findByText(overseasLabel, {selector:'p'});
        await stayTab();
        fireEvent.click(await screen.findByRole('button', {name: '修改 · 合成0 · 住宿安排'}));
        fireEvent.click(screen.getByLabelText('由辦公室安排'));
        fireEvent.click(screen.getByText('送出申請'));
      } else {
        await screen.findByText(/機票變更待審/);
        await stayTab();
        expect(screen.queryByRole('button',{name:'修改 · 合成0 · 住宿安排'})).toBeNull();
      }
    }
    const count = state === 'approved' ? 3 : state === 'pending' ? 2 : 1;
    await waitFor(() => expect(person).toHaveBeenCalledTimes(count));
    for (let i = 0; i < count; i++)
      expect(person).toHaveBeenNthCalledWith(
        i + 1,
        expect.objectContaining({
          entryId,
          person: expect.objectContaining({
            revision: next[i],
            subjectId: id,
            action: ['correct', 'flight', 'stay'][i],
          }),
        }),
        expect.any(AbortSignal),
      );
  },
);

it.each(['review', 'ready'])('shows the %s self passport automatically and saves the changed revision once', async initialState => {
  const entryId = crypto.randomUUID(),
    participants = [
      {subjectId: id, revision: crypto.randomUUID(), state: 'active', position: 1, firstTime: false},
    ];
  api.client.mockReturnValue({me: {query: api.query}});
  api.group.mockResolvedValue({joined: false});
  const receipt = {entryId, mode: 'live', state: 'confirmed', entryVersion: crypto.randomUUID()};
  api.query.mockResolvedValue({
    rows: [
      {
        ...event,
        mode: 'live',
        phase: 'open',
        receipt,
        ticketFollowUp: true,
        participants: [{...participants[0], choice: 'office'}],
      },
    ],
  });
  const revision = crypto.randomUUID();
  let state = initialState;
  const changedRevision = crypto.randomUUID();
  let changed = false;
  const slowDocument = Promise.withResolvers<void>();
  const calls = vi.mocked(annualRequest).mockImplementation(async (b) => {
    if (b.viewPassport && !changed) await slowDocument.promise;
    if (b.action === 'annual_self') return {subjectId: id};
    if (b.action === 'annual_people') return {people: [{name: '小文', subjectId: id, kind: 'self'}]};
    if (b.action === 'annual_ticket_status')
      return {
        entryId,
        revision: changed ? changedRevision : revision,
        state,
        canConfirmPassport: true,
        ...(b.viewPassport === true && {eventId: event.eventId, subjectId: id, passport: changed ? {...examplePassport, passportNumber: 'CHANGED'} : examplePassport}),
      };
    if (b.action === 'annual_ticket_manual') {
      changed = true;
      state = 'ready';
      return {entryId, revision: changedRevision, state};
    }
    throw Error();
  });
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  await waitFor(() => expect(calls.mock.calls.filter(([q]) => q.viewPassport)).toHaveLength(1));
  expect(screen.queryByText(examplePassport.passportNumber)).toBeNull();
  expect(within(screen.getByRole('region', {name: '小文 · 護照'})).getByText(getMessages('zh-Hant').registrations.passportDetailsLoading)).toBeVisible();
  expect(screen.getByText('申請取消報名')).toBeEnabled();
  await act(async () => slowDocument.resolve());
  const edit = await screen.findByRole('button', {name: '更改 · 小文 · 護照'});
  expect(await screen.findByText(examplePassport.passportNumber)).toBeVisible();
  const flightHeading = screen.getByRole('heading', {name: '機票如何安排'});
  expect(flightHeading.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (const value of ['EXAMPLE', 'SAMPLE', '2035-03-11']) expect(screen.getByText(value)).toBeVisible();
  expect(screen.getAllByText('中華民國')).toHaveLength(2);
  expect(calls.mock.calls.filter(([b]) => b.viewPassport)).toHaveLength(1);
  expect(calls.mock.calls.some(([b]) => b.includePassport)).toBe(false);
  expect(screen.queryByRole('button', {name: /查看資料|收合資料/})).toBeNull();
  fireEvent.click(edit);
  expect(screen.queryByRole('button', {name: /查看資料|收合資料/})).toBeNull();
  expect(calls.mock.calls.filter(([q]) => q.viewPassport)).toHaveLength(1);
  const save = screen.getByRole('button', {name: '儲存'});
  expect(save).toBeDisabled();
  expect(screen.queryByText('核對')).toBeNull();
  expect(await screen.findByDisplayValue(examplePassport.passportNumber)).toBeEnabled();
  expect(screen.getByLabelText(surname)).toHaveValue('EXAMPLE');
  expect(screen.getByLabelText(givenNames)).toHaveValue('SAMPLE');
  expectDate('護照效期', examplePassport.passportExpiry);
  expect(screen.getByRole('button', {name: /國籍.*中華民國/})).toBeVisible();
  expect(screen.getByRole('button', {name: /核發國.*中華民國/})).toBeVisible();
  const number = screen.getByLabelText('護照號碼');
  fireEvent.change(number, {target: {value: 'CHANGED'}});
  expect(screen.queryByLabelText('護照資料正確，確認訂票資料')).toBeNull();
  expect(save).toBeEnabled();
  fireEvent.change(number, {target: {value: examplePassport.passportNumber}});
  expect(save).toBeDisabled();
  expect(calls.mock.calls.some(([b]) => b.action === 'annual_ticket_manual')).toBe(false);
  fireEvent.change(number, {target: {value: 'CHANGED'}});
  fireEvent.click(save);
  fireEvent.click(save);
  await screen.findByText('已更新原報名');
  expect(calls.mock.calls.filter(([b]) => b.action === 'annual_ticket_manual').map(([b]) => b)).toEqual([{
    action: 'annual_ticket_manual',
    eventId: event.eventId,
    entryId,
    subjectId: id,
    revision,
     passport: {...examplePassport, passportNumber: 'CHANGED'},
    passportConfirmed: true,
    delegateToOffice: true,
  }]);
  expect(calls.mock.calls.some(([b]) => b.action === 'annual_ticket_confirm')).toBe(false);
  expect(screen.queryByDisplayValue(examplePassport.passportNumber)).toBeNull();
});

it.each([
  ['other', '其他'],
  ['prefer_not_to_say', '不願透露'],
])('retains a saved %s choice through a mobile-only edit', async (gender, label) => {
  const {participants} = participantFixture(['active']);
  const basic = {
    registrationName: '合成甲',
    gender,
    mobile: '+886912345678',
    birthDate: '1991-01-02',
    needs: '',
  };
  const row = {
    subjectId: participants[0].subjectId,
    kind: 'self',
    name: '合成甲',
    basicVersion: crypto.randomUUID(),
    basic,
  };
  const sent = vi.fn();
  vi.mocked(annualRequest).mockImplementation(async (b) => {
    if (b.action === 'annual_self') return {subjectId: id};
    if (b.action === 'annual_people') return {people: [row]};
    sent(b);
    return {saved: true};
  });
  fireEvent.click(await screen.findByText('管理'));
  const edit = await screen.findByRole('button', {name: '修改 · 合成甲 · 基本資料'});
  expect(screen.getByText(label)).toBeVisible();
  fireEvent.click(edit);
  const field = within(screen.getByRole('group', {name: '性別'}));
  expect(field.getAllByRole('radio')).toHaveLength(3);
  await userEvent.click(field.getByRole('radio', {name: '女'}));
  await userEvent.click(field.getByRole('radio', {name: label}));
  expect(screen.getByText('儲存')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('手機'), {target: {value: '0923456789'}});
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(() => expect(sent).toHaveBeenCalledOnce());
  expect(sent.mock.calls[0][0]).toMatchObject({
    action: 'annual_basic_update',
    contactOnly: true,
    basic: {mobile: '+886923456789'},
  });
});

it.each([true, false])(
  'does not split an old single name or send basic changes during emergency updates (locked=%s)',
  async (identityLocked) => {
    const {participants} = participantFixture(['active']);
    const basic = {
      registrationName: '合成姓名',
      gender: 'other',
      mobile: '+886912345678',
      birthDate: '1991-01-02',
      needs: '',
    };
    const row = {
      subjectId: participants[0].subjectId,
      kind: 'self',
      name: '合成姓名',
      basicVersion: crypto.randomUUID(),
      basic,
      identityLocked,
      emergencyVersion: crypto.randomUUID(),
      canEditEmergency: true,
      emergencyContact: {name: '範例', phone: '+886911111111'},
    };
    const sent = vi.fn();
    vi.mocked(annualRequest).mockImplementation(async (b) => {
      if (b.action === 'annual_self') return {subjectId: id};
      if (b.action === 'annual_people') return {people: [row]};
      sent(b);
      return {saved: true};
    });
    fireEvent.click(await screen.findByText('管理'));
    await screen.findByRole('region', {name: '合成姓名 · 基本資料'});
    const edit = screen.queryByRole('button', {name: '修改 · 合成姓名 · 基本資料'});
    const hint = '只改手機時，姓和名可留空。';
    expect(screen.queryByText(/原報名未分列姓和名/)).toBeNull();
    expect(screen.queryByText(hint)).toBeNull();
    expect(screen.queryByLabelText('姓氏')).toBeNull();
    if (identityLocked) {
      expect(edit).toBeNull();
      expect(screen.queryByText(hint)).toBeNull();
      expect(screen.queryByLabelText(/合成姓名 特殊需求/)).toBeNull();
      expect(screen.getByText('其他')).toBeVisible();
      expect(screen.queryByLabelText('手機')).toBeNull();
      expect(screen.queryByLabelText('名字')).toBeNull();
    } else {
      expect(edit).toBeEnabled();
      fireEvent.click(edit!);
      expect(screen.queryByText(hint)).toBeNull();
      expect(screen.getByLabelText('姓名')).toHaveValue('合成姓名');
    }
    fireEvent.click(screen.getByRole('button',{name:'更正 · 合成姓名 · 緊急聯絡人'}));
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.change(screen.getByLabelText('聯絡人電話'), {target: {value: '0923456789'}});
    fireEvent.click(screen.getByText('儲存'));
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    expect(sent.mock.calls[0][0].action).toBe('annual_emergency_update');
  },
);

it.each(['downloaded', 'booked'])('keeps the original single name while editing only needs (%s)', async (reason) => {
  const {participants} = participantFixture(['active']);
  const subjectId = participants[0].subjectId;
  const basicVersion = crypto.randomUUID();
  const basic = {registrationName: '舊名', gender: 'other', mobile: '', birthDate: '', needs: '舊需求'};
  const sent = vi.fn();
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') return {people: [{
      subjectId, kind: 'self', name: '舊名', basic, basicVersion, identityLocked: true, identityLockReason: reason,
    }]};
    sent(body);
    return {saved: true};
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button',{name:'更正 · 舊名 · 活動資料'}));
  expect(screen.queryByLabelText('姓氏')).toBeNull();
  expect(screen.queryByLabelText('手機')).toBeNull();
  expect(screen.queryByRole('button', {name: /性別/})).toBeNull();
  fireEvent.change(screen.getByLabelText(/舊名 特殊需求/), {target: {value: ''}});
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(() => expect(sent).toHaveBeenCalledOnce());
  const request = sent.mock.calls[0][0];
  expect(request).toMatchObject({action: 'annual_basic_update', participantId: subjectId, basicVersion, contactOnly: true});
  expect(request.basic).toEqual({needs: ''});
});

it.each([true, false])('uses only the applicant and original entry to correct a receipt without participants (locked=%s)', async (identityLocked) => {
  const entryId = crypto.randomUUID();
  const basicVersion = crypto.randomUUID();
  api.query.mockResolvedValue({rows: [{...event, mode: 'live', phase: 'open',
    receipt: {entryId, mode: 'live', state: 'confirmed'}}]});
  const sent = vi.fn();
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') {
      expect(body.subjects).toEqual([id]);
      return {people: [{subjectId: id, kind: 'self', name: '原始姓名', basicVersion, identityLocked,
        basic: {registrationName: '原始姓名', gender: 'other', birthDate: '', mobile: '+886912345678', needs: ''}}]};
    }
    sent(body);
    return {saved: true};
  });
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('更正基本資料'));
  const phone = await screen.findByLabelText('手機');
  const hint = '只改手機時，姓和名可留空。';
  expect(screen.queryByText(/原報名未分列姓和名/)).toBeNull();
  expect(screen.queryByText(hint)).toBeNull();
  expect(screen.queryByLabelText('姓氏')).toBeNull();
  expect(screen.queryByLabelText('我的姓名不分姓氏與名字')).toBeNull();
  expect(screen.getByLabelText('姓名')).toHaveValue('原始姓名');
  if (identityLocked) expect(screen.getByLabelText('姓名')).toBeDisabled();
  else expect(screen.getByLabelText('姓名')).toBeRequired();
  fireEvent.change(phone, {target: {value: '0923456789'}});
  fireEvent.click(screen.getByText('儲存變更'));
  expect(await screen.findByText('已更新原報名')).toBeVisible();
  expect(screen.queryByText(hint)).toBeNull();
  await waitFor(() => expect(sent).toHaveBeenCalledOnce());
  expect(sent.mock.calls[0][0]).toEqual({action: 'annual_basic_update', eventId: event.eventId,
    subjectId: id, participantId: id, entryId, basicVersion, contactOnly: true, basic: {mobile: '+886923456789'}});
});


it('does not query or display settlement notices when the window ends',async()=>{
  const t = getMessages('zh-Hant').registrations;
  api.query.mockResolvedValue({rows: []});
  render(directory());
  fireEvent.click(await screen.findByText(t.mine));
  expect(await screen.findByText(t.noReceipts)).toBeVisible();
  expect(api.query.mock.calls.some(([body]) => body.annualSettlement)).toBe(false);
  expect(screen.queryByText(/查看本人明細|本人結算明細/)).toBeNull();
});

it.each([true, false])('never falls back to reading full records from an invitation (lodging=%s)', async stayEnabled => {
  history.replaceState(null, '', '#event-' + event.eventId + '/stay');
  const stay = vi.fn(async ({stay}) => stay.action === 'family'
    ? {members: [], suggestFamily: false, familyLocked: false}
    : {revision: crypto.randomUUID(), choice: 'office', locked: false});
  api.client.mockReturnValue({me: {query: api.query, stay}});
  api.query.mockResolvedValue({rows: [{...event, stayEnabled,
    receipt: {entryId: crypto.randomUUID(), mode: 'live', state: 'confirmed'},
    participants: [{subjectId: id, state: 'active', choice: 'independent', firstTime: false}],
  }]});
  const requests = vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.namesOnly) throw {status: 400}; // predecessor Account does not know the flag
    return {people: [{subjectId: id, name: '合成會員', kind: 'self'}]};
  });
  render(directory());
  expect(await screen.findByText('查看完整報名資料')).toBeVisible();
  if (stayEnabled) expect(await screen.findByRole('alert')).toBeVisible();
  else expect(requests).not.toHaveBeenCalled();
  expect(requests.mock.calls.some(([b]) => b.action === 'annual_people' && !b.namesOnly)).toBe(false);
  expect(api.query.mock.calls.some(([b]) => b.annualSettlement)).toBe(false);
  fireEvent.click(screen.getByText('查看完整報名資料'));
  expect(await screen.findByText('合成會員',{selector:'h3, [data-person-toggle] span'})).toBeVisible();
});

it.each([false,true])('N01 N06 N07 N08 N09 sends only the event name to Account (also updating phone=%s)',async changePhone=>{
  const {review,submit}=start();
  const updated=crypto.randomUUID();
  const mobile='+886923456789';
  let synced=false;
  const requests=vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_review')return {...source,
      basicVersion:synced?updated:source.basicVersion,
      ...(changePhone?{registrationName:'John García López'}:{missingFields:['name'],registrationName:''}),
      editable:{...source.editable,mobile:synced?mobile:source.editable.mobile}};
    if(b.action==='annual_profile_update'){
      synced=true;
      return {subjectId:id,basicVersion:updated,additionalVersion:source.additionalVersion};
    }
    if(b.action==='annual_authorize')return {operationId:(b.submission as {operationId:string}).operationId,expiresAt:newExpiry()};
    throw Error();
  });
  fireEvent.click(await screen.findByText('報名'));
  const input=await screen.findByLabelText('姓名');
  expect(input).toHaveValue(changePhone?'John García López':'');
  expect(screen.queryByLabelText('我的姓名不分姓氏與名字')).toBeNull();
  expect(screen.queryByLabelText('姓氏')).toBeNull();
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByLabelText(overseasLabel));
  deferPassports();
  acknowledge();
  const confirm=screen.getByText('確認報名');
  for (const value of ['   ','王'.repeat(201),'王\u0001明','\ufeff王','王\u202e明','\t王明']){
    fireEvent.change(input,{target:{value}});
    expect(input).toHaveValue(value);
    fireEvent.blur(input);
    expect(input).toHaveAttribute('aria-invalid','true');
    expect(confirm).toBeDisabled();
  }
  fireEvent.change(input,{target:{value:'𠀀'.repeat(198)+'\u200c\u200d'}});
  expect(confirm).toBeEnabled();
  const name='王  José García-López';
  fireEvent.change(input,{target:{value:'  '+name+'  '}});
  expect(confirm).toBeEnabled();
  if(changePhone){
    fireEvent.change(screen.getByLabelText('手機'),{target:{value:'0923456789'}});
    expect(screen.getByText('將同步至會員資料 · 手機')).toBeVisible();
  }
  fireEvent.click(screen.getByText(changePhone?'更新會員資料並報名':'確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  const calls=requests.mock.calls.map(([body])=>body);
  const profileUpdates=calls.filter(b=>b.action==='annual_profile_update');
  expect(profileUpdates).toHaveLength(changePhone?1:0);
  if(changePhone)expect(profileUpdates[0].editable).toEqual({mobile,gender:'female',birthDate:'1990-03-11'});
  expect(calls.find(b=>b.action==='annual_authorize')?.participants).toEqual([
    expect.objectContaining({registrationName:name}),
  ]);
  expect(JSON.stringify([review.mock.calls,submit.mock.calls,profileUpdates])).not.toContain(name);
});

it.each([false,true])('submits confirmed phone details independently (broken prefill: %s)',async broken=>{
  const {review,submit}=start();
  const calls=vi.mocked(annualRequest).mockImplementation(async body=>{
    if(body.action==='annual_self')return {subjectId:id};
    if(body.action==='annual_review')return {...source, confirmedContactEnabled:true,
      ...(broken && {editable:{...source.editable,mobile:null},passport:{},dependents:[null]})};
    if(body.action==='annual_authorize')return {operationId:(body.submission as {operationId:string}).operationId,expiresAt:newExpiry()};
    if(body.action==='annual_profile_update')throw Object.assign(Error(),{status:503});
    throw Error();
  });
  fireEvent.click(await screen.findByText('報名'));
  await screen.findByLabelText('手機');
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByLabelText(overseasLabel));
  deferPassports();
  if (broken) expect(screen.getByLabelText('手機')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('手機'),{target:{value:broken ? '+886923456789' : '0923456789'}});
  acknowledge();
  fireEvent.click(screen.getByText('更新會員資料並報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(review).not.toHaveBeenCalled();
  expect(submit).toHaveBeenCalledOnce();
  expect(calls.mock.calls.some(([body])=>body.action==='annual_profile_update')).toBe(false);
  expect(calls.mock.calls.find(([body])=>body.action==='annual_authorize')?.[0].participants).toEqual([
    expect.objectContaining({syncProfile:true,confirmedContact:{mobile:'+886923456789',gender:'female',birthDate:'1990-03-11'}}),
  ]);
});

it.each([
  ['pending', '會員資料同步狀態待確認。'],
  ['timeout', '會員資料同步狀態待確認。'],
  ['rejected', '報名成功，會員資料尚未更新。'],
])('displays the %s profile result after recovering a lost annual submit response', async (status, notice) => {
  const {submit} = start();
  const entryId = crypto.randomUUID();
  const send = vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, confirmedContactEnabled: true};
    if (body.action === 'annual_authorize')
      return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    if (body.action === 'annual_result') {
      if (status === 'timeout' && send.mock.calls.filter(([q]) => q.action === 'annual_result').length === 1)
        throw new DOMException('Timed out', 'TimeoutError');
      return {profileSyncStatus: status === 'timeout' ? 'pending' : status};
    }
    throw Error();
  });
  submit.mockImplementationOnce(async (body) => {
    api.query.mockResolvedValue({
      rows: [{...event, annualConsent: true, annualOperationId: body.operationId,
        participants: [{subjectId: id, position: 1, state: 'active', choice: 'independent', revision: crypto.randomUUID()}],
        receipt: {entryId, mode: 'live', state: 'pending'}}],
    });
    throw Error('lost response');
  });
  fireEvent.click(await screen.findByText('報名'));
  await screen.findByLabelText('手機');
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByLabelText(overseasLabel));
  deferPassports();
  acknowledge();
  fireEvent.change(screen.getByLabelText('手機'), {target: {value: '0923456789'}});
  fireEvent.click(screen.getByText('更新會員資料並報名'));
  if (status === 'timeout') {
    expect(await screen.findByText(/已找到報名紀錄，請勿重複送出。 會員資料同步狀態待確認/)).toBeVisible();
    expect(screen.queryByText('報名已送出')).toBeNull();
    const key = ['annual-submission', event.eventId, event.eventVersion, id].join('/');
    api.query.mockResolvedValueOnce({rows:[{...event, annualConsent:true}]});
    fireEvent.click(screen.getByRole('button', {name:'查詢這次報名'}));
    expect(await screen.findByText('暫時無法查詢，請稍後再查。')).toBeVisible();
    expect(screen.queryByText('尚未查到這次報名，請保留此頁。')).toBeNull();
    expect(sessionStorage.getItem(key)).toContain(submit.mock.calls[0][0].operationId);
    fireEvent.click(screen.getByRole('button', {name:'查詢這次報名'}));
    expect(await screen.findByText('報名已送出')).toBeVisible();
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(send.mock.calls.filter(([q]) => q.action === 'annual_result')).toHaveLength(2);
    expect(send.mock.calls.filter(([q]) => q.action === 'annual_authorize')).toHaveLength(1);
  }
  expect(await screen.findByText(notice)).toBeVisible();
  expect(submit).toHaveBeenCalledOnce();
  expect(send.mock.calls.find(([body]) => body.action === 'annual_result')?.[0]).toMatchObject({
    entryId, subjectId: id, operationId: submit.mock.calls[0][0].operationId,
  });
});

it.each([false,true])('N02 N13 N17 keeps the same snapshot name in the editor and protects contact-only changes (phone=%s)',async phone=>{
  participantFixture(['active']);
  const basicVersion=crypto.randomUUID(),name='Mary-Jane O’Connor';
  const basic={registrationName:name,mobile:source.editable.mobile,gender:'female',birthDate:'1990-03-11',needs:''};
  const send=vi.fn();
  vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_people')return {people:[{subjectId:id,name,kind:'self',
      basic,basicVersion,identityLocked:phone}]};
    send(b);
    return {saved:true};
  });
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByRole('region',{name:name+' · 基本資料'});
  expect(screen.queryByText('只改手機時，姓和名可留空。')).toBeNull();
  expect(screen.queryByLabelText('我的姓名不分姓氏與名字')).toBeNull();
  if (phone) {
    expect(screen.queryByRole('button',{name:'修改 · '+name+' · 基本資料'})).toBeNull();
    expect(screen.queryByLabelText('手機')).toBeNull();
    expect(send).not.toHaveBeenCalled();
    return;
  }
  fireEvent.click(screen.getByRole('button',{name:'修改 · '+name+' · 基本資料'}));
  expect(screen.getByLabelText('姓名')).toHaveValue(name);
  expect(screen.getByText('儲存')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('姓名'),{target:{value:' 歐陽美玲 '}});
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(()=>expect(send).toHaveBeenCalledOnce());
  const body=send.mock.calls[0][0];
  expect(body).toMatchObject({action:'annual_basic_update',basicVersion});
  expect(body.basic).toEqual({registrationName:'歐陽美玲',mobile:basic.mobile,gender:'female',birthDate:basic.birthDate,needs:''});
});

it('N16 asks for verification when My Family already has a possible match',async()=>{
  const {participants}=participantFixture(['active','active']);
  const calls=vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_people')return {people:participants.map((p,i)=>({subjectId:p.subjectId,kind:i?'child':'self',name:'合成'+i,canSave:!!i}))};
    if(b.action==='annual_save_guest')return {saved:false,checkGuests:true};
    throw Error();
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button',{name:'合成1'}));
  fireEvent.click(await screen.findByRole('button',{name:'儲存到我的家庭'}));
  expect(await screen.findByText(getMessages('zh-Hant').registrations.familyAdd.checkFamily)).toBeVisible();
  expect(screen.queryByText('已儲存到家庭')).toBeNull();
  expect(calls.mock.calls.filter(([b])=>b.action==='annual_save_guest')).toHaveLength(1);
});

it('L13-9 asks for a name instead of inferring it from legacy fields', async () => {
  const {review, submit} = start();
  vi.mocked(annualRequest)
    .mockResolvedValueOnce({subjectId:id})
    .mockResolvedValueOnce({...source,registrationName:undefined,
      editable:{...source.editable,familyName:'測試',givenName:'會員'}});
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByLabelText('姓名')).toHaveValue('');
  expect(screen.queryByLabelText('姓氏')).toBeNull();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it.each([
  ['+9991234567', '', '+9991234567'],
  ['+8860912345678', '', '+8860912345678'],
  ['+886912345678', '+81 90 1234 5678', '+819012345678'],
  ['+819012345678', '+39 02 3661 8300', '+390236618300'],
])('saves emergency edits on a reopened entry without blur (%s to %s)', async (original, input, expected) => {
  const {participants, entryId} = participantFixture(['active']);
  const participantId = participants[0].subjectId;
  const emergencyVersion = crypto.randomUUID();
  const sent = vi.fn();
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') return {people: [{
      subjectId: participantId, kind: 'self', name: '小文', canEditEmergency: true,
      emergencyVersion, emergencyContact: sent.mock.calls.at(-1)?.[0].emergencyContact ?? {name: '原名', phone: original},
    }]};
    sent(body);
    return {saved: true};
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button', {name: '更正 · 小文 · 緊急聯絡人'}));
  fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target: {value: ' 新名 '}});
  if (input) {
    const phone = screen.getByLabelText('聯絡人電話');
    phone.focus();
    fireEvent.change(phone, {target: {value: input}});
    expect(phone).toHaveFocus();
  }
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(() => expect(sent).toHaveBeenCalledOnce());
  expect(sent.mock.calls[0][0]).toMatchObject({
    action: 'annual_emergency_update', entryId, participantId, emergencyVersion,
  });
  expect(sent.mock.calls[0][0].emergencyContact).toEqual({name: '新名', phone: expected});
  expect(await screen.findByText('新名')).toBeVisible();
  if (!input) expect(screen.getByText(original)).toBeVisible();
});

it('uses the final review decision even when the party was eligible for immediate cancellation', async () => {
  const {entryId, participants} = participantFixture(['active'], {direct:true});
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByText('合成0', {selector: '[data-person-toggle] span, h3'});
  const cancel = screen.getByText('取消報名');
  const activity = screen.getByRole('region',{name:'合成0 · 活動資料'});
  expect(activity.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(cancel);
  api.query.mockResolvedValue({rows:[{...event, mode:'live', phase:'open', participants, receipt:{
    entryId, entryVersion:crypto.randomUUID(), mode:'live', state:'cancel_pending', submittedAt:new Date().toISOString(),
  }}]});
  fireEvent.click(screen.getByText('確認取消整筆報名'));
  expect(await screen.findByText(/取消申請待審，審核期間仍保留名額/)).toBeVisible();
  expect(api.cancel).toHaveBeenCalledTimes(1);
});

it('keeps the party locked across a lost response and reloads the individual without retrying the write', async () => {
  const {entryId, participants, person} = participantFixture(['active','canceled'], {direct:true});
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button',{name:'取消此人報名 · 合成0'}));
  person.mockRejectedValueOnce(new TypeError());
  api.query.mockRejectedValueOnce(new TypeError());
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'合成0 · 取消此人報名'}));
  expect(await screen.findByText(/尚未確認送出結果/)).toBeVisible();
  expect(screen.getByText('取消整筆報名')).toBeDisabled();
  api.query.mockResolvedValue({rows:[{...event,mode:'live',phase:'open',receipt:{
    entryId,entryVersion:crypto.randomUUID(),mode:'live',state:'confirmed',submittedAt:new Date().toISOString(),
  },participants:participants.map(p=>({...p,state:'canceled'}))}]});
  fireEvent.click(screen.getByText(getMessages('zh-Hant').registrations.retry));
  expect(await screen.findByText('目前沒有有效的參加者')).toBeVisible();
  expect(await screen.findByText(/合成0 · 報名已取消/)).toBeVisible();
  expect(screen.queryByText('取消整筆報名')).toBeNull();
  expect(person).toHaveBeenCalledTimes(1);
  expect(api.cancel).not.toHaveBeenCalled();
});

it('routes missing attendance by each card’s effective deadline and skips the closed person', async () => {
  const {participants, person} = participantFixture(['active', 'active', 'active'], {
    closedSurveyFixture: {activityUntil: '2099-03-31T16:00:00Z', basicUntil: '2000-01-01'},
  });
  participants.forEach(p => Reflect.deleteProperty(p, 'firstTime'));
  vi.mocked(annualRequest).mockImplementation(async b => {
    if (b.action === 'annual_self') return {subjectId: id};
    if (b.action !== 'annual_people') throw Error();
    return {people: participants.map(({subjectId}, i) => ({
      subjectId, name: `合成${i}`, kind: i ? 'child' : 'self',
      activityUntil: ['2000-01-01', undefined, '2099-02-28T16:00:00Z'][i],
    }))};
  });
  fireEvent.click(await screen.findByText('管理'));
  const tasks = within(await screen.findByRole('navigation', {name: '前往處理'})).getAllByRole('button');
  expect(tasks).toHaveLength(2);
  expect(tasks[0]).toHaveAccessibleName('合成2 · 首次參加');
  expect(tasks[0]).toHaveAccessibleDescription('截止 2099/02/28');
  expect(tasks[1]).toHaveAccessibleName('合成1 · 首次參加');
  expect(tasks[1]).toHaveAccessibleDescription('截止 2099/03/31');
  fireEvent.click(tasks[0]);
  const selected = screen.getByRole('button', {name: '合成2'}).closest('fieldset')!;
  const attendance = within(selected).getByRole('radio', {name: '是'});
  await waitFor(() => expect(attendance).toHaveFocus());
  expect(attendance).not.toBeChecked();
  expect(person).not.toHaveBeenCalled();
});

it('keeps survey answers in the bottom section after ticket closing and room lock', async () => {
  const activityVersion = crypto.randomUUID();
  const activityUntil = new Date(Date.now()+86400000).toISOString();
  const basicUntil = new Date(Date.now()-3600000).toISOString();
  const {participants, person} = participantFixture(['active'],{closedSurveyFixture:{basicUntil,activityUntil}});
  const subjectId = participants[0].subjectId;
  const change = vi.fn();
  vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_people')return {people:[{subjectId,kind:'self',name:'測試甲',basicUntil,activityVersion,activityUntil,
      basic:{registrationName: '測試甲',mobile:'+886912345678',gender:'female',birthDate:'1990-01-01',needs:'素食'}}]};
    if(b.action==='annual_basic_update'){change(b);return {saved:true};}
    throw Error();
  });
  fireEvent.click(await screen.findByText('管理'));
  const edit=await screen.findByRole('button',{name:'更正 · 測試甲 · 活動資料'});
  const form = edit.closest('[data-participant-form]');
  expect(form).not.toBeNull();
  expect(form?.lastElementChild).toBe(edit.closest('[data-section="activity"]'));
  expect(form?.querySelector('[data-section="activity"] time')).toHaveTextContent('即將截止');
  expect(form?.querySelector('[data-section="basic"] time')).toBeNull();
  expect(screen.queryByRole('button',{name:'修改 · 測試甲 · 基本資料'})).toBeNull();
  fireEvent.click(edit);
  fireEvent.change(screen.getByLabelText(/測試甲 特殊需求/),{target:{value:'無麩質'}});
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByRole('button',{name:'儲存'}));
  await waitFor(()=>expect(change).toHaveBeenCalledOnce());
  expect(change.mock.calls[0][0]).toMatchObject({basicVersion:activityVersion,contactOnly:true,basic:{needs:'無麩質'}});
  expect(person.mock.calls[0][0].person).toMatchObject({action:'correct',firstTime:false,subjectId});
});

it('reports each emergency update and never resends after an ambiguous result',async()=>{
  participantFixture(['active','active','active','active']);
  const sent=vi.fn();
  vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_people')return {people:(b.subjects as string[]).map((subjectId,i)=>({
      subjectId,kind:i?'child':'self',name:'姓名'+i,canEditEmergency:true,
      ...(!i&&{emergencyContact:{name:'測試',phone:'+886912345678'}})
    }))};
    sent(b);
    if(sent.mock.calls.length===2)throw Error('unknown');
    return {saved:true};
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button',{name:/套用我的緊急聯絡人/}));
  for(const name of ['姓名1','姓名2','姓名3'])fireEvent.click(screen.getByRole('checkbox',{name:new RegExp(name)}));
  fireEvent.click(screen.getByRole('button',{name:'確認套用 · 3'}));
  expect(await screen.findByText('姓名1 · 已儲存')).toBeVisible();
  expect(screen.getByText('姓名2 · 結果待確認')).toBeVisible();
  expect(screen.getByText('姓名3 · 尚未送出')).toBeVisible();
  expect(sent).toHaveBeenCalledTimes(2);
});

const sharedDates={annualHousehold:true,passportUntil:'2099-02-15T16:00:00Z',basicUntil:'2099-01-31T16:00:00Z',activityUntil:'2099-03-31T16:00:00Z'};
function familyFixture(existing=false,match=false,unsupported=false,failure=0,state='pending',intakePaused=false){
  const scopeId=crypto.randomUUID();
  const member={scopeId,state,confirmationId:'version-1',direction:'received',relationship:'grandson',name:'測試家人',memberCount:2,linkResult:'pending',expiresAt:'2098-12-20T16:00:00Z'};
  const calls:Record<string,unknown>[]=[];
  const entryId=crypto.randomUUID();
  const people=[{subjectId:id,position:1,choice:'independent',firstTime:true,state:'active',revision:crypto.randomUUID()}];
  const review=vi.fn(async body=>({operationId:body.operationId,state:'pending',mode:'live'}));
  const submit=vi.fn(async ()=>({entryId,entryVersion:crypto.randomUUID(),mode:'live',state:'pending'}));
  api.client.mockReturnValue({me:{query:api.query,review,submit}});
  const view={...event,...sharedDates,annualConsent:true,form:extendedForm,
    ...(existing&&{mode:'none',phase:intakePaused?'paused':'closed',intakePaused,stayEnabled:intakePaused,form:undefined,participants:people,receipt:{entryId,entryVersion:crypto.randomUUID(),mode:'live',state:'confirmed'}})};
  api.query.mockResolvedValue({rows:[view]});
  let decided=false;
  vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_review')return {...source,guestEnabled:true,needsEnabled:true};
    if(b.action==='annual_people')return {people:[{subjectId:id,name:'已報會員',kind:'self'}]};
    if(b.action==='annual_authorize')return {operationId:(b.submission as {operationId:string}).operationId,expiresAt:newExpiry()};
    if(b.action!=='annual_household')throw Error('unexpected');
    const command=b.command as Record<string,unknown>;
    calls.push(command);
    if(command.task==='list')return {items:decided?(match?[{...member,state:'ready'}]:[]):[member],linked:[{linkId:crypto.randomUUID(),displayName:'已連結'}],open:!existing,registered:existing,supported:existing&&!unsupported};
    if(command.task==='search')return {matches:[{token:crypto.randomUUID(),nickname:'搜尋對象',maskedEmail:'s***@e***'}]};
    if(command.task==='accept'){if(failure)throw {status:failure};decided=true;if(match)return {state:'ready',checkGuests:true};}
    return {state:'ready'};
  });
  const page=render(directory());
  return {page,scopeId,calls,review,submit,entryId,member};
}

it('shows committed pending additions and profile sync progress on a new device without resubmitting', async () => {
  sessionStorage.clear();
  const child = crypto.randomUUID();
  const submit = vi.fn();
  api.client.mockReturnValue({me: {query: api.query, submit}});
  api.query.mockResolvedValue({rows: [{
    ...event, ...sharedDates, annualConsent: true, annualOperationId: crypto.randomUUID(),
    receipt: {entryId: crypto.randomUUID(), entryVersion: crypto.randomUUID(), mode: 'live', state: 'confirmed'},
    participants: [
      {subjectId: id, position: 1, state: 'active', choice: 'independent', revision: crypto.randomUUID()},
      {subjectId: child, position: 2, state: 'append_pending', choice: 'independent', revision: crypto.randomUUID(), appendOperationId: crypto.randomUUID()},
    ],
  }]});
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_household') return {items: [], linked: [], registered: true, supported: true};
    if (body.action === 'annual_people') return {people: [
      {subjectId: id, kind: 'self', name: '合成本人', profileSyncStatus: 'rejected',
        basic: {...source.editable, registrationName: '合成本人'}, basicVersion: crypto.randomUUID()},
      {subjectId: child, kind: 'child', name: '合成追加'},
    ]};
    throw Error();
  });
  render(directory());
  const t = getMessages('zh-Hant').registrations;
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByText('合成追加 · ' + t.familyAdd.appendPending)).toBeVisible();
  fireEvent.click(await screen.findByRole('button', {name: '合成本人'}));
  expect(await screen.findByText(t.profileSyncRejected)).toBeVisible();
  expect(screen.queryByText('合成追加 · ' + t.familyAdd.added)).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('jumps from the single signup summary to the first missing field without submitting', async () => {
  const {review, submit} = familyFixture();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button', {name: '尚未填寫 · 緊急聯絡人'}));
  expect(screen.getByLabelText('聯絡人姓名')).toHaveFocus();
  fillEmergency();
  expect(screen.queryByRole('button', {name: '尚未填寫 · 緊急聯絡人'})).toBeNull();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it.each([true,false])('keeps the confirmed annual label and management after intake removes the form (paused %s)', async intakePaused => {
  familyFixture(true,false,false,0,'pending',intakePaused);
  expect(await screen.findByText('已報名')).toBeVisible();
  fireEvent.click(screen.getByText('管理'));
  expect(await screen.findByRole('heading', {name: '已報名'})).toBeVisible();
  expect(screen.queryByText('已核准')).toBeNull();
});

it('loads the members and deadline cards together, and shows known dates after a member error', async () => {
  familyFixture(true);
  const annual = vi.mocked(annualRequest);
  const request = annual.getMockImplementation()!;
  let people = Promise.withResolvers<void>();
  annual.mockImplementation(async (body, ...rest) => {
    if (body.action === 'annual_people') await people.promise;
    return request(body, ...rest);
  });

  fireEvent.click(await screen.findByText('管理'));
  const dates = screen.getByRole('region', {name: '截止日期（台灣時間）'});
  function expectSkeletons() {
    const status = screen.getByRole('status', {name: '報名成員'});
    expect(status).toHaveClass('sr-only');
    expect(screen.getByRole('heading', {name: '報名成員'})).toBeVisible();
    expect(dates).toHaveAttribute('aria-busy', 'true');
    expect(dates.querySelectorAll('.hhc-skeleton')).toHaveLength(8);
    expect(dates.querySelector('time')).toBeNull();
  }
  expectSkeletons();

  await act(async () => people.reject(new Error()));
  const error = screen.getByText(getMessages('zh-Hant').registrations.failed);
  expect(error).toHaveAttribute('role', 'alert');
  expect(screen.queryByRole('status', {name: '報名成員'})).toBeNull();
  expect(dates).toHaveAttribute('aria-busy', 'false');
  expect(within(dates).getByText('2099/02/15')).toBeVisible();

  people = Promise.withResolvers<void>();
  fireEvent.click(within(error).getByRole('button'));
  expectSkeletons();
  await act(async () => people.resolve());
  expect(screen.getByText('已報會員', {selector: 'h3'})).toBeVisible();
  expect(screen.queryByRole('status', {name: '報名成員'})).toBeNull();
  expect(dates).toHaveAttribute('aria-busy', 'false');
  expect(Array.from(dates.querySelectorAll('time'), time => time.textContent)).toEqual([
    '2099/01/01', '2099/01/31', '2099/02/15', '2099/03/31',
  ]);
});

it('shows the signup deadlines on each person, including the compact and editable applicant', async () => {
  const {page} = familyFixture();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button', {name:'＋ 新增家人'}));
  fireEvent.click(screen.getByText('＋ 手動新增'));
  const cards = page.container.querySelectorAll<HTMLElement>('[data-annual-person]');
  expect(cards).toHaveLength(2);
  for (const card of cards) {
    const hints = within(card).getAllByText(/^報名後可修改至/);
    expect(hints).toHaveLength(4);
    for (const hint of hints.slice(0, 3)) expect(hint).toHaveTextContent('報名後可修改至 2099/01/31');
    expect(hints[3]).toHaveTextContent('報名後可修改至 2099/03/31');
    expect(hints[1].closest('fieldset')?.querySelector('legend')).toHaveTextContent('機票如何安排');
    expect(hints[2].closest('fieldset')?.querySelector('legend')).toHaveTextContent('護照');
    expect(hints[3].closest('[data-survey-person]')).not.toBeNull();
  }
  const navigation = within(screen.getByRole('navigation', {name: '報名人資料'}));
  expect(cards[0]).not.toBeVisible();
  fireEvent.click(navigation.getAllByRole('button')[0]);
  expect(cards[0]).toBeVisible();
  fireEvent.click(within(cards[0]).getByText('更正 · 基本資料'));
  const applicant = within(cards[0]).getByText('報名人資料').closest('fieldset')!;
  expect(within(applicant).getByText('報名後可修改至 2099/01/31')).toBeVisible();
  fireEvent.click(navigation.getAllByRole('button')[1]);
  expect(cards[1]).toBeVisible();
  fireEvent.click(within(cards[1]).getByLabelText(overseasLabel));
  expect(within(cards[1]).getByLabelText('填寫')).toBeChecked();
  expect(within(cards[1]).getByLabelText('護照號碼')).toBeVisible();
  expect(within(cards[1]).getByText('報名後可修改至 2099/02/15')).toBeVisible();
  expect(within(cards[1]).getByText('報名後可修改至 2099/03/31')).toBeVisible();
});

it.each(['editable', 'inherited', 'locked'])('keeps the activity deadline independent of %s lodging at signup', async mode => {
  const stay = vi.fn().mockResolvedValue({...familyData, familyLocked: mode === 'inherited'});
  api.query.mockResolvedValueOnce({rows:[{
    ...event, ...sharedDates, annualConsent:true, annualHousehold:false, stayEnabled:true, stayLocked:mode === 'locked',
    stayChangeUntil:'2099-02-28T16:00:00Z',
  }]});
  const {submit} = start(undefined, stay);
  fireEvent.click(await screen.findByText('報名'));
  const activity = (await screen.findByText('活動資料')).closest('fieldset')!;
  expect(within(activity).getByText('報名後可修改至 2099/03/31')).toBeVisible();
  if (mode === 'editable') {
    const hint = await screen.findByText('報名後可修改至 2099/02/28');
    expect(hint.closest('fieldset')?.querySelector('legend')).toHaveTextContent('住宿安排');
  } else {
    if (mode === 'inherited') await waitFor(() => expect(screen.getByLabelText('由辦公室安排')).toBeDisabled());
    else expect(screen.queryByText('住宿安排')).toBeNull();
    expect(screen.queryByText('報名後可修改至 2099/02/28')).toBeNull();
  }
  expect(submit).not.toHaveBeenCalled();
});

it('points to the incomplete passport before the last activity question', async () => {
  familyFixture();
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByLabelText('填寫')).toBeChecked();
  fillEmergency();
  fireEvent.click(screen.getByRole('button', {name:/請先填寫.*護照/}));
  expect(screen.getByLabelText(surname)).toHaveFocus();
  expect(screen.getByLabelText(surname)).toHaveAttribute('aria-invalid','true');
  expect(screen.getByLabelText('護照號碼')).not.toHaveAttribute('aria-invalid','true');
});

it('never accepts an invitation as a side effect of signup',async()=>{
  const {calls,submit}=familyFixture();
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByText('請先完成本屆報名，再核對協助範圍。')).toBeVisible();
  expect(screen.queryByText('回覆家人邀請')).toBeNull();
  expect(screen.getByText('對方稱你為 · 孫子')).toBeVisible();
  expect(submit).not.toHaveBeenCalled();
  expect(calls.filter(c=>c.task==='accept')).toHaveLength(0);
  fireEvent.click(await screen.findByLabelText('是'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(calls.some(c=>c.task==='accept')).toBe(false);
});
it('joins from an existing entry after intake without review, submit or profile sync',async()=>{
  const {calls,submit,review}=familyFixture(true);
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByRole('region', {name:'已報會員 · 活動資料'});
  expect(screen.queryByText(/我的報名 · 費用/)).toBeNull();
  fireEvent.click(await screen.findByText('回覆家人邀請'));
  fireEvent.click(await screen.findByText('接受一般協助'));
  await waitFor(()=>expect(calls.find(c=>c.task==='accept')).toMatchObject({confirmationId:'version-1',consent:true}));
  expect(calls.find(c=>c.task==='accept')).not.toHaveProperty('joint');
  expect(submit).not.toHaveBeenCalled();
  expect(review).not.toHaveBeenCalled();
  expect(vi.mocked(annualRequest).mock.calls.some(([q])=>q.action==='annual_profile_update')).toBe(false);
});
it('shows all three paths, omits permanent linking for existing links and uses a masked choice token for new invitations',async()=>{
  const {calls,submit}=familyFixture();
  fireEvent.click(await screen.findByText('報名'));
  const add=await screen.findByRole('button',{name:'＋ 新增家人'});
  await waitFor(()=>expect(add).toBeEnabled());
  fireEvent.click(add);
  fireEvent.click(screen.getByRole('button',{name:'有會員帳號'}));
  expect(screen.getByRole('region',{name:'有會員帳號'})).toBeVisible();
  expect(screen.queryByRole('region',{name:'無會員帳號'})).toBeNull();
  expect(screen.getByLabelText('搜尋暱稱或信箱')).toBeVisible();
  expect(await screen.findByText(/已連結/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('搜尋暱稱或信箱'),{target:{value:'搜尋'}});
  fireEvent.click(screen.getByRole('button',{name:'搜尋'}));
  fireEvent.click(await screen.findByText(/搜尋對象 · s\*\*\*/));
  fireEvent.change(screen.getByLabelText('對方是我的'),{target:{value:'spouse'}});
  expect(screen.queryByRole('checkbox',{name:'同時建立會員家庭關係'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'建立會員家庭關係'}));
  await waitFor(()=>expect(calls.find(c=>c.task==='linkFamily')).toMatchObject({consent:true,relationship:'spouse',token:expect.any(String)}));
  expect(calls.find(c=>c.task==='linkFamily')).not.toHaveProperty('permanent');
  expect(submit).not.toHaveBeenCalled();
});

function addFamilyFixture(scenario:'open'|'empty'|'unavailable'|'locked'|'blocked'|'stale'|'signup'='open', eventPhotoEnabled=false){
  const entryId=crypto.randomUUID(), subjectId=crypto.randomUUID(), second=crypto.randomUUID();
  const receipt={entryId,entryVersion:crypto.randomUUID(),mode:'live',state:'confirmed'};
  const owner={subjectId:id,position:1,choice:'independent',firstTime:true,state:'active',revision:crypto.randomUUID(),
    stay:{choice:'office'},...(scenario==='blocked'&&{pendingStay:{choice:'friends'}})};
  const view={...event,...sharedDates,mode:'live',phase:'open',annualConsent:true,form:extendedForm,stayEnabled:true,stayLocked:scenario==='locked',
    ...(scenario==='signup'?{}:{receipt,participants:[owner]})};
  const review=vi.fn(async body=>({operationId:body.operationId,state:'pending',mode:'live'}));
  const submit=vi.fn(async ()=>{
    api.query.mockResolvedValue({rows:[{...view,participants:[owner,{...owner,position:2,subjectId,requiresCare:true}]}]});
    return receipt;
  });
  const stay=vi.fn(async ({stay})=>stay.action==='family'?{members:[],familyLocked:false,suggestFamily:false}:
    {choice:'office',people:1,locked:scenario==='locked',revision:crypto.randomUUID()});
  api.client.mockReturnValue({me:{query:api.query,stay,review,submit}});
  api.group.mockResolvedValue({joined:false});
  api.query.mockResolvedValue({rows:[view]});
  const saved=(subjectId:string)=>({subjectId,kind:'child',name:'同姓名',registrationName:'同姓名',basicVersion:source.basicVersion,
    additionalVersion:source.additionalVersion});
  const lookup=vi.mocked(annualRequest).mockImplementation(async body=>{
    if(body.action==='annual_self')return {subjectId:id};
    if(body.action==='annual_people')return {people:(body.subjects as string[]).map(person=>({subjectId:person,kind:person===id?'self':'child',name:person===id?'已報會員':'同姓名'}))};
    if(body.action==='annual_review'){
      if(scenario==='unavailable')throw {status:503};
      return {...source,guestEnabled:true,needsEnabled:true,eventPhotoEnabled,registrationName:'已報會員',
        dependents:scenario==='empty'?[]:scenario==='stale'&&body.includePassport?[saved(second)]:[saved(subjectId),saved(second)]};
    }
    if(body.action==='annual_household'&&(body.command as {task:string}).task==='list')
      return {items:[],linked:[{linkId:crypto.randomUUID(),displayName:'原有會員'}],open:true,registered:scenario!=='signup',supported:true};
    if(body.action==='annual_authorize')return {operationId:(body.submission as {operationId:string}).operationId,expiresAt:newExpiry()};
    throw Error('unexpected command');
  });
  const page=render(directory());
  return {lookup,review,submit,page,subjectId,second};
}

async function openFamilyPanel(){
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByText('已報會員');
  const add=await screen.findByRole('button',{name:'＋ 新增家人'});
  await waitFor(()=>expect(add).toBeEnabled());
  fireEvent.click(add);
  return within(await screen.findByRole('dialog'));
}

it.each([false, true])('only confirms removal when an append has a photo (photo=%s)', async withPhoto => {
  const {submit, review} = addFamilyFixture('empty', true);
  const panel = await openFamilyPanel();
  fireEvent.click(await panel.findByText('＋ 手動新增'));
  const remove = await screen.findByRole('button', {name:'移除'});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    if (withPhoto) {
      fireEvent.click(screen.getByText('photo without OCR'));
      fireEvent.click(remove);
      expect(confirm).toHaveBeenCalledOnce();
      expect(screen.getByRole('button', {name:'預覽'})).toBeVisible();
      confirm.mockReturnValue(true);
    }
    fireEvent.click(remove);
    expect(confirm).toHaveBeenCalledTimes(withPhoto ? 2 : 0);
    expect(await screen.findByText('已報會員')).toBeVisible();
    expect(remove).not.toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();
  } finally { confirm.mockRestore(); }
});

it.each(['child', 'elder'])('keeps the manual append for %s after a rejected review', async kind => {
  const {lookup, review, submit, subjectId} = addFamilyFixture('empty');
  const fallback = lookup.getMockImplementation()!;
  const attachmentVersion = crypto.randomUUID();
  lookup.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_guests') return {subjects: [review.mock.calls.length ? subjectId : crypto.randomUUID()]};
    if (body.action === 'annual_photo_stage') return {attachmentVersion};
    if (body.action === 'annual_review') return {expiresAt: newExpiry(), guestEnabled: true, dependents: [], values: {},
      editable: {mobile: '', gender: '', birthDate: '', email: source.editable.email}, missingFields: ['name', 'phone', 'gender', 'birthday'],
      confirmedContactEnabled: true, eventPhotoEnabled: true, eventPhotoRequired: true};
    return fallback(body, auth, signal);
  });
  review.mockRejectedValueOnce({status: 422, code: 'required_answer'});
  const panel = await openFamilyPanel();
  fireEvent.click(await panel.findByText('＋ 手動新增'));
  await screen.findByLabelText('姓名');
  if (kind === 'elder') fireEvent.click(screen.getByLabelText('長輩'));
  fireEvent.change(screen.getByLabelText('姓名'), {target: {value: '合成家人'}});
  await enterDate('生日', kind === 'child' ? '2020-01-01' : '1950-01-01');
  fireEvent.click(screen.getByLabelText('男'));
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByText('photo without OCR'));
  for (const [label, value] of Object.entries({[surname]: 'DEMO', [givenNames]: 'TEST', 護照號碼: 'TEST12345'}))
    fireEvent.change(screen.getByLabelText(label), {target: {value}});
  await enterDate('護照效期', '2033-09-22');
  await chooseCountry('國籍', 'Japan', '日本');
  await chooseCountry('核發國', '美國', '美國');
  acknowledge();
  const add = screen.getByRole('button', {name: '新增家人'});
  expect(add).toBeEnabled();
  fireEvent.click(add);
  await waitFor(() => expect(review).toHaveBeenCalledOnce());
  expect(await screen.findByText('尚未新增家人。請核對家人資料後再試一次。')).toBeVisible();
  await waitFor(() => expect(add).toBeEnabled());
  expect(lookup.mock.calls.some(([q]) => ['annual_photo_stage', 'annual_authorize'].includes(String(q.action)))).toBe(false);
  expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST12345');
  fireEvent.click(add);
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  const staged = lookup.mock.calls.filter(([q]) => q.action === 'annual_photo_stage');
  expect(staged).toHaveLength(1);
  expect(staged[0][0]).toMatchObject({kind, imageBase64: 'SyntheticImage', subjectId: review.mock.calls[1][0].subjects[1]});
  expect(lookup.mock.calls.find(([q]) => q.action === 'annual_authorize')![0].participants).toMatchObject([
    {useCurrentProfile: true}, {kind, registrationName: '合成家人', attachmentVersion, passport: {passportNumber: 'TEST12345'}},
  ]);
  fireEvent.click(await screen.findByRole('button', {name: '查看成員卡'}));
  expect(document.activeElement?.id).toContain(subjectId);
}, 10_000);

it('previews an attached passport photo from the existing registration card', async () => {
  const {lookup, submit} = addFamilyFixture();
  const photoVersion = crypto.randomUUID();
  const fallback = lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_people') {
      return {people: [{subjectId: id, kind: 'self', name: '已報會員', photoVersion}]};
    }
    if (body.action === 'annual_photo_preview') {
      return {version: photoVersion, imageBase64: 'SyntheticImage'};
    }
    return fallback(body, auth, signal);
  });

  fireEvent.click(await screen.findByText('管理'));
  const preview = await screen.findByRole('button', {name: '預覽護照照片'});
  expect(lookup.mock.calls.some(([body]) => body.action === 'annual_photo_preview')).toBe(false);
  fireEvent.click(preview);

  expect(await screen.findByRole('img', {name: '預覽護照照片'})).toBeVisible();
  const peopleRequest = lookup.mock.calls.find(([body]) => body.action === 'annual_people')![0];
  expect(lookup.mock.calls.map(([body]) => body)).toContainEqual({
    action: 'annual_photo_preview', eventId: peopleRequest.eventId, entryId: peopleRequest.entryId,
    subjectId: id, version: photoVersion,
  });
  expect(submit).not.toHaveBeenCalled();
});

it('A01 A12 A13 N01 selects saved family directly, submits one person and reopens the approved card',async()=>{
  const {lookup,review,submit,subjectId}=addFamilyFixture();
  const panel=await openFamilyPanel();
  expect(panel.queryByRole('searchbox')).toBeNull();
  const saved=await panel.findAllByRole('button',{name:/同姓名.*帶入/});
  expect(saved).toHaveLength(2);
  expect(saved[0]).toHaveTextContent('來自我的家庭 · 1');
  expect(saved[1]).toHaveTextContent('來自我的家庭 · 2');
  expect(lookup.mock.calls.filter(([q])=>q.action==='annual_review')).toHaveLength(1);
  expect(lookup.mock.calls.find(([q])=>q.action==='annual_review')![0]).not.toHaveProperty('includePassport');
  fireEvent.click(saved[0]);
  expect(await screen.findByLabelText('姓名')).toHaveValue('同姓名');
  expect(screen.getByText(/核准後沿用住宿偏好/)).toBeVisible();
  expect(screen.queryByText(/^本次報名 · 1$/)).toBeNull();
  const details = screen.getByText('住宿與家人協助', {selector: 'summary'});
  expect(screen.getByText(/其他成人的獨立住宿不變/)).not.toBeVisible();
  await userEvent.click(details);
  expect(screen.getByText(/其他成人的獨立住宿不變/)).toBeVisible();
  fireEvent.click(screen.getByLabelText('否'));
  fireEvent.click(screen.getByLabelText(overseasLabel));
  deferPassports();
  acknowledge();
  const summary = within(screen.getByRole('region', {name: '送出前核對'}));
  const [added] = summary.getAllByRole('button');
  expect(summary.getAllByRole('button')).toHaveLength(1);
  expect(added).toHaveTextContent('1 · 同姓名');
  expect(added).toHaveTextContent(overseasLabel);
  fireEvent.click(added);
  expect(document.activeElement).toHaveAttribute('data-annual-person', '1');
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'新增家人'}));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(review.mock.calls[0][0]).not.toHaveProperty('stay');
  const auth=lookup.mock.calls.find(([q])=>q.action==='annual_authorize')![0];
  expect(auth.participants).toEqual([expect.objectContaining({useCurrentProfile:true}),
    expect.objectContaining({subjectId,registrationName:'同姓名'})]);
  expect(auth.participants).not.toContainEqual(expect.objectContaining({guest:expect.anything()}));
  fireEvent.click(await screen.findByRole('button',{name:'查看成員卡'}));
  expect(document.activeElement?.id).toContain(subjectId);
});

it.each(['empty','unavailable','blocked','stale','locked'] as const)('A12 A13 C05 distinguishes %s family choices before append',async scenario=>{
  const {lookup,submit}=addFamilyFixture(scenario);
  const t=getMessages('zh-Hant').registrations;
  if(scenario==='blocked'){
    fireEvent.click(await screen.findByText('管理'));
    expect(await screen.findByText(t.familyAdd.stayPending)).toBeVisible();
    const add = screen.getByRole('button',{name:'＋ 新增家人'});
    await waitFor(()=>expect(add).toBeEnabled());
    fireEvent.click(add);
    expect(await screen.findByRole('searchbox')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'無會員帳號'}));
    expect(screen.queryByText('＋ 手動新增')).toBeNull();
    expect(lookup.mock.calls.some(([q])=>q.action==='annual_review')).toBe(false);
    expect(submit).not.toHaveBeenCalled();
    return;
  }
  const panel=await openFamilyPanel();
  if(scenario==='empty'){
    fireEvent.click(await panel.findByText('＋ 手動新增'));
    expect(await screen.findByLabelText('姓名')).toHaveValue('');
  }else if(scenario==='unavailable'){
    expect(await panel.findByText(t.familyAdd.failed)).toBeVisible();
    expect(panel.queryByText('＋ 手動新增')).toBeNull();
    expect(panel.queryByRole('searchbox')).toBeNull();
  }else{
    fireEvent.click((await panel.findAllByRole('button',{name:/同姓名.*帶入/}))[0]);
    expect(await screen.findByText(scenario==='stale'?t.familyAdd.reselect:t.familyAdd.locked)).toBeVisible();
    if(scenario==='stale')expect(screen.queryByLabelText('姓名')).toBeNull();
  }
  expect(submit).not.toHaveBeenCalled();
});

it('takes a blocked signup to the invitation input and reviews only the current accommodation intent', async () => {
  const {review, submit} = addFamilyFixture('signup');
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('自行找同住人'));
  fireEvent.click(screen.getByLabelText('我有邀請碼'));
  fireEvent.click(screen.getByLabelText('是'));
  deferPassports();
  acknowledge();
  expect(screen.getByText('確認報名')).toBeDisabled();
  expect(screen.queryByRole('region', {name: '送出前核對'})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: /住宿安排 · 請先確認/}));
  await waitFor(()=>expect(screen.getByLabelText('同房邀請碼')).toHaveFocus());
  fireEvent.change(screen.getByLabelText('同房邀請碼'), {target: {value: 'ABCDEFGHIJKLMNOP'}});
  fireEvent.click(screen.getByLabelText('稍後決定'));
  const summary = screen.getByRole('region', {name: '送出前核對'});
  expect(summary).toHaveTextContent('同房意願 · 稍後決定');
  expect(screen.getByText(getMessages('zh-Hant').registrations.room.preference)).toBeVisible();
  expect(summary).toHaveTextContent('護照後補');
  expect(summary).not.toHaveTextContent(/ABCDEFGHIJKLMNOP|合成聯絡人|已報名/);
  fireEvent.click(within(summary).getByRole('button', {name: /同房意願/}));
  await waitFor(()=>expect(screen.getByLabelText('自行找同住人')).toHaveFocus());
  expect(screen.getByText('確認報名')).toBeEnabled();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it('reviews same-name participants separately and returns to the selected person without submitting', async () => {
  const {review, submit} = addFamilyFixture('signup');
  fireEvent.click(await screen.findByText('報名'));
  const open = await screen.findByRole('button', {name: '＋ 新增家人'});
  for (let i = 0; i < 2; i++) {
    fireEvent.click(open);
    fireEvent.click((await screen.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
  }
  const navigation = within(screen.getByRole('navigation', {name: '報名人資料'}));
  fireEvent.click(navigation.getAllByRole('button')[0]);
  deferPassports();
  fillEmergency();
  fireEvent.click(screen.getByRole('radio', {name: '是'}));
  fireEvent.click(screen.getByRole('button', {name: /下一位 · 2 · 同姓名/}));
  expect(document.activeElement?.closest('[data-annual-person]')).toHaveAttribute('data-annual-person', '1');
  fireEvent.click(screen.getByRole('radio', {name: '否'}));
  fireEvent.click(screen.getByRole('button', {name: /下一位 · 3 · 同姓名/}));
  fireEvent.click(screen.getByRole('radio', {name: '是'}));
  const summary = within(await screen.findByRole('region', {name: '送出前核對'}));
  expect(summary.getByRole('button', {name: /2 · 同姓名/})).toHaveTextContent('首次參加 · 否');
  const last = summary.getByRole('button', {name: /3 · 同姓名/});
  expect(last).toHaveTextContent('首次參加 · 是');
  fireEvent.click(last);
  expect(document.activeElement).toHaveAttribute('data-annual-person', '2');
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it('A01 B12 N01 allows both same-name guests, keeping first signup lodging separate from room assignment',async()=>{
  addFamilyFixture('signup');
  fireEvent.click(await screen.findByText('報名'));
  const open=await screen.findByRole('button',{name:'＋ 新增家人'});
  fireEvent.click(open);
  fireEvent.click((await screen.findAllByRole('button',{name:/同姓名.*帶入/}))[0]);
  expect((await screen.findAllByText(getMessages('zh-Hant').registrations.familyAdd.firstStay))[0]).toBeVisible();
  const child = screen.getByRole('navigation',{name:'報名人資料'}).querySelector('[aria-current="step"]');
  expect(child).toHaveTextContent('同姓名');
  expect(screen.queryByRole('tablist')).toBeNull();
  fireEvent.click(screen.getByLabelText('自行找同住人'));
  expect(child).toBeVisible();
  expect(child).toHaveAttribute('aria-current','step');
  fireEvent.click(open);
  expect(await screen.findAllByRole('button',{name:/同姓名.*帶入/})).toHaveLength(1);
  expect(screen.getByText('孩子 · 來自我的家庭')).toBeVisible();
});

function sharedFixture(ownSize=1,others=3,passport=false,stayPending=false,unavailable=false,withRooms=false,progress=false){
  const scopeId=crypto.randomUUID(),entryId=crypto.randomUUID(),own=crypto.randomUUID();
  const member={scopeId,state:'active',direction:'received',name:'合成家長',memberCount:2,entries:[entryId],linkResult:'created',expiresAt:'2098-12-20T16:00:00Z'};
  const calls:Record<string,unknown>[]=[];
  const receipt={entryId,entryVersion:crypto.randomUUID(),mode:'live',state:'confirmed'};
  const person=(i:number)=>({subjectId:crypto.randomUUID(),position:i+1,...(i?{joint:true}:{kind:'self'}),choice:'independent',firstTime:true,state:'active',revision:crypto.randomUUID(),ticketChange:'independent',flightOptionId:overseasId,canChangeFlight:true,canDelegateFlight:true});
  const participants=Array.from({length:others},(_,i)=>person(i));
  const child=participants.at(-1)!;
  const revision=crypto.randomUUID();
  if(passport)Object.assign(child,{choice:'office',ticketChange:'office',flightOptionId:office});
  const apiChange=vi.fn();
  const groupId=crypto.randomUUID();
  const room={choice:'friends',groupId,effective:true,people:ownSize+others};
  const stay=vi.fn(async ({stay})=>stay.action==='family'?familyData:{...room,revision,locked:false,familyLocked:false});
  api.client.mockReturnValue({me:{query:api.query,person:apiChange,...(withRooms&&{stay})}});
  api.group.mockResolvedValue({joined:false});
  const ours=Array.from({length:ownSize},(_,i)=>person(i));
  ours[0].subjectId=id;
  if(withRooms) for(const p of [...ours,...participants.filter(p=>'joint' in p && p.joint)]) Object.assign(p,{stay:room});
  api.query.mockResolvedValue({rows:[{...event,...sharedDates,annualConsent:true,form:extendedForm,stayEnabled:withRooms,
    mode:'live',phase:'open',participants:ours,receipt:{...receipt,entryId:own}}]});
  let active=true;
  vi.mocked(annualRequest).mockImplementation(async b=>{
    if(b.action==='annual_self')return {subjectId:id};
    if(b.action==='annual_people')return {people:ours.map((p,i)=>({subjectId:p.subjectId,name:withRooms?'同姓名':'本人組'+i,kind:i?'child':'self'}))};
    if(b.action!=='annual_household')throw Error();
    const cmd=b.command as Record<string,unknown>;
    calls.push(cmd);
    if(progress&&cmd.task==='progress')return {revision};
    if(cmd.task==='list')return {items:active?[member]:[],linked:[],open:true,registered:true,supported:true,...(progress&&{revision})};
    if(!active||cmd.entryId!==entryId||cmd.scopeId!==scopeId)throw Error();
    if(cmd.task==='read')return {receipt,participants,stayPending};
    if(cmd.task==='person'){
      const i=participants.findIndex(p=>p.subjectId===cmd.subjectId);
      return {person:{subjectId:cmd.subjectId,kind:i?'child':'self',name:withRooms?'同姓名':'另一組'+i},
        ...(passport&&cmd.subjectId===child.subjectId&&{ticket:{entryId,revision,state:'missing',until:sharedDates.basicUntil}})};
    }
    if(cmd.task==='change'&&unavailable)throw {status:503};
    if(cmd.task==='change'&&(cmd.person as {action:string}).action==='cancel'){
      active=false;
      return {receipt,participantState:'cancel_pending'};
    }
    if(cmd.task==='change')return {receipt};
    if(cmd.task==='passport')return {entryId,revision:crypto.randomUUID(),state:'review'};
    throw Error();
  });
  const page=render(directory());
  return {page,own,entryId,scopeId,child,apiChange,calls,revision,participants,stay,append:()=>participants.push(person(others)),stop:()=>{active=false;}};
}

it('navigates shared lodging by receipt and subject without starting an edit, and removes revoked room links',async()=>{
  const {entryId,child,apiChange,calls,stay,stop}=sharedFixture(1,2,false,false,false,true);
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  const open=await screen.findByText('查看可管理的住宿安排');

  const list=within(open.closest('details')!);
  const targets=list.getAllByRole('button');
  expect(targets).toHaveLength(2);
  const prefix=entryId.slice(0,8).toUpperCase();
  const target=list.getByRole('button',{name:new RegExp(`同姓名.*${prefix} / 2`)});
  fireEvent.click(target);
  const card=document.getElementById(`person-${entryId}-${child.subjectId}`)!;
  await waitFor(()=>expect(document.getElementById(`stay-${entryId}-${child.subjectId}`)).toHaveFocus());
  expect(card).not.toBeVisible();
  expect(screen.getByText(/另 1 人（姓名未顯示）/)).toBeVisible();
  expect(apiChange).not.toHaveBeenCalled();
  expect(stay.mock.calls.every(([q])=>['status','family'].includes(q.stay.action))).toBe(true);
  expect(calls.some(c=>c.task==='change')).toBe(false);
  registrationTab();
  stop();
  const assistance=within(screen.getByRole('region',{name:'查看家人與停止協助'}));
  fireEvent.click(assistance.getByText(getMessages('zh-Hant').registrations.co.active));
  fireEvent.click(assistance.getByText(getMessages('zh-Hant').registrations.retry));
  await waitFor(()=>expect(card).not.toBeInTheDocument());
  expect(target).not.toBeInTheDocument();
  expect(screen.queryByText('查看可管理的住宿安排')).toBeNull();
});

it.each([[1,3],[2,2],[3,1]])('handles %i + %i across two original receipts and refreshes after append and revocation',async(a,b)=>{
  const {append,stop,calls,entryId,own}=sharedFixture(a,b);
  fireEvent.click(await screen.findByText('管理'));
  const cards=()=>document.querySelectorAll('fieldset[id^="person-"]');
  await waitFor(()=>expect(cards()).toHaveLength(4));
  expect(await screen.findByText(/全家報名進度 · 4/)).toBeTruthy();
  for (const [order, prefix, count, role] of [[own, '本人組', a, '本人'], [entryId, '另一組', b, '家人']] as const) {
    for (let index = 0; index < count; index++) {
      const toggle = screen.getByRole('button', {name: prefix + index});
      const personRole = index ? (order===own?'孩子':'孩子 · 原代報人 另一組0') : role;
      expect(toggle).toHaveAccessibleDescription(`${personRole} ${order.slice(0, 8).toUpperCase()} · ${index + 1} 已報名`);
    }
  }
  append();
  const retry=getMessages('zh-Hant').registrations.retry;
  const assistance=within(screen.getByRole('region',{name:'查看家人與停止協助'}));
  fireEvent.click(assistance.getByText(getMessages('zh-Hant').registrations.co.active));
  fireEvent.click(assistance.getByText(retry));
  await waitFor(()=>expect(cards()).toHaveLength(5));
  expect(await screen.findByText(/全家報名進度 · 5/)).toBeTruthy();
  expect(calls.filter(q=>q.task==='read').every(q=>q.entryId===entryId)).toBe(true);
  stop();
  const hidden=vi.spyOn(document,'hidden','get');
  try{
    hidden.mockReturnValue(true);
    fireEvent(document,new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document,new Event('visibilitychange'));
    await waitFor(()=>expect(calls.filter(q=>q.task==='list').length).toBeGreaterThan(2));
    await waitFor(()=>expect(cards()).toHaveLength(a));
    expect(screen.queryByText(/全家報名進度/)).toBeNull();
    expect(screen.queryByText(/另一組/)).toBeNull();
  }finally{hidden.mockRestore();}
});

it('N15 edits a shared guest name with its own snapshot version through the grant only',async()=>{
  const {entryId,scopeId,child,apiChange}=sharedFixture(1,2);
  const basicVersion=crypto.randomUUID();
  const saved=vi.fn();
  const transport=vi.mocked(annualRequest);
  const prior=transport.getMockImplementation()!;
  transport.mockImplementation(async(b,...rest)=>{
    const cmd=b.command as Record<string,unknown>|undefined;
    if(cmd?.task==='basic'){saved(cmd);return {saved:true};}
    if(cmd?.task==='person'&&cmd.subjectId===child.subjectId){
      const basic={...source.editable,registrationName:'另一組1',needs:''};
      return {person:{subjectId:child.subjectId,kind:'child',name:'另一組1',basicVersion,basic}};
    }
    return prior(b,...rest);
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 另一組1 · 基本資料'}));
  fireEvent.change(screen.getByLabelText('姓名'),{target:{value:' 王 David '}});
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
  const cmd=saved.mock.calls[0][0];
  expect(cmd).toMatchObject({entryId,scopeId,subjectId:child.subjectId});
  expect(cmd.data).toEqual({previous:basicVersion,basic:{registrationName:'王 David',birthDate:source.editable.birthDate,
    gender:source.editable.gender,mobile:source.editable.mobile,needs:''}});
  expect(apiChange).not.toHaveBeenCalled();
  expect(transport.mock.calls.some(([q])=>q.action==='annual_profile_update'||q.action==='annual_basic_update')).toBe(false);
});

it('changes the third child flight through the grant without invoking self or agent writes',async()=>{
  const {calls,entryId,scopeId,child,apiChange}=sharedFixture(1,4);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組3',{selector:'[data-person-toggle] span'}));
  fireEvent.click(screen.getByRole('button',{name:'更改 · 另一組3 · 機票如何安排'}));
  fireEvent.click(screen.getByLabelText('教會協助'));
  fireEvent.click(screen.getByLabelText(/我同意委託辦公室/));
  fireEvent.click(screen.getByText('送出申請'));
  await waitFor(()=>expect(calls.find(c=>c.task==='change')).toMatchObject({scopeId,entryId,subjectId:child.subjectId,
    person:{action:'flight',flightOptionId:office,delegate:true,subjectId:child.subjectId,revision:child.revision}}));
  expect(apiChange).not.toHaveBeenCalled();
});

it('limits shared passport scan to a single event amendment without a profile or document read',async()=>{
  const {calls,entryId,scopeId,child,revision}=sharedFixture(1,2,true);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
  fireEvent.click(await screen.findByText('補件'));
  fireEvent.click(screen.getByText('local scan'));
  fireEvent.change(screen.getByLabelText(surname),{target:{value:''}});
  fireEvent.change(screen.getByLabelText(givenNames),{target:{value:'MINOR'}});
  fireEvent.click(screen.getByRole('checkbox',{name:`我確認已照護照原文填寫，「${surname}」留空。`}));
  await enterDate('護照效期','2033-09-22');
  await chooseCountry('國籍','Japan','日本');
  await chooseCountry('核發國','美國','美國');
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(()=>expect(calls.find(c=>c.task==='passport')).toMatchObject({scopeId,entryId,subjectId:child.subjectId,
    data:{revision,passport:{passportNumber:'SYNTH',passportNameBlank:'family',passportGivenName:'MINOR',passportFamilyName:'',issuingCountry:'US',nationality:'JP',passportExpiry:'2033-09-22'}}}));
  expect(vi.mocked(annualRequest).mock.calls.every(([q])=>['annual_self','annual_people','annual_household'].includes(String(q.action)))).toBe(true);
});

it('preserves local input across the photo picker while rechecking the same peer and receipt',async()=>{
  const {calls}=sharedFixture(1,2,true);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
  fireEvent.click(await screen.findByText('補件'));
  fireEvent.click(screen.getByText('local scan'));
  const scan=screen.getByText('local scan');
  const hidden=vi.spyOn(document,'hidden','get');
  try{
    hidden.mockReturnValue(true);
    fireEvent(document,new Event('visibilitychange'));
    expect(scan).not.toBeVisible();
    hidden.mockReturnValue(false);
    fireEvent(document,new Event('visibilitychange'));
    await waitFor(()=>expect(calls.filter(q=>q.task==='person')).toHaveLength(4));
    await waitFor(()=>expect(scan).toBeVisible());
    expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTH');
  }finally{hidden.mockRestore();}
});

it('limits a peer applicant to activity corrections even on an overbroad projection',async()=>{
  const {calls,participants,apiChange}=sharedFixture(1,1);
  Object.assign(participants[0],{stay:{choice:'office'}});
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組0',{selector:'[data-person-toggle] span'}));
  expect(screen.queryByRole('button',{name:/申請取消.*另一組0/})).toBeNull();
  expect(screen.queryByRole('button',{name:/另一組0 · (機票如何安排|住宿安排|基本資料)/})).toBeNull();
  fireEvent.click(await screen.findByRole('button',{name:/另一組0 · 活動資料/}));
  fireEvent.click(await screen.findByLabelText('否'));
  fireEvent.click(screen.getByText('儲存'));
  await waitFor(()=>expect(calls.find(c=>c.task==='change')).toMatchObject({person:{
    action:'correct',firstTime:false,subjectId:participants[0].subjectId,revision:participants[0].revision}}));
  expect(apiChange).not.toHaveBeenCalled();
});

it('keeps a dependent cancellation decision after losing access',async()=>{
  const {calls}=sharedFixture(1,2);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
  fireEvent.click(await screen.findByRole('button',{name:/申請取消.*另一組1/}));
  const dialog=within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button',{name:/另一組1 · 申請取消/}));
  await waitFor(()=>expect(calls.some(q=>q.task==='change')).toBe(true));
  await waitFor(()=>expect(screen.queryByText('另一組1')).toBeNull());
  expect(screen.getByText(/2 · 取消待審/)).toBeVisible();
});

it('blocks a shared change during an order-wide room review',async()=>{
  sharedFixture(1,2,false,true);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));

  expect(screen.queryByRole('button',{name:/申請取消.*另一組1/})).toBeNull();
  expect(screen.queryByRole('button',{name:/更改 · 另一組1 · 機票如何安排/})).toBeNull();
});

it('unlocks an unchanged peer draft only after an explicit fresh check and never replays a failed write',async()=>{
  const {calls}=sharedFixture(1,2,false,false,true);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
  fireEvent.click(await screen.findByRole('button',{name:'更改 · 另一組1 · 機票如何安排'}));
  fireEvent.click(screen.getByLabelText('教會協助'));
  fireEvent.click(screen.getByLabelText(/我同意委託辦公室/));
  // Flush the failed save and its online listener before simulating reconnect.
  await act(async () => { fireEvent.click(screen.getByText('送出申請')); });
  await screen.findByText(getMessages('zh-Hant').registrations.saveChecking);
  expect(screen.getByText('送出申請')).toBeDisabled();
  fireEvent(window,new Event('online'));
  await waitFor(()=>expect(screen.getByText('送出申請')).toBeEnabled());
  expect(screen.getByLabelText('教會協助')).toBeChecked();
  expect(calls.filter(q=>q.task==='change')).toHaveLength(1);
  expect(calls.filter(q=>q.task==='person')).toHaveLength(4);
});

it('keeps the affected invitation pending for human review without silently joining existing children',async()=>{
  const {submit}=familyFixture(true,true);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('回覆家人邀請'));
  fireEvent.click(await screen.findByText('接受一般協助'));
  const alert=await screen.findByText(/家人尚未能協助。/);
  expect(alert.closest('li')).toHaveTextContent(/測試家人/);
  expect(screen.queryByText('停止協助')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

function protectedStore(){
  const responses=new Map<string,Record<string,unknown>>();
  let error=0;
  let delay:Promise<void>|undefined;
  const transport=vi.mocked(annualRequest);
  const prior=transport.getMockImplementation()!;
  const requests:Record<string,unknown>[]=[];
  transport.mockImplementation(async(b,...rest)=>{
    const cmd=b.command as Record<string,unknown>|undefined;
    if(b.action!=='annual_household'||!cmd||!String(cmd.task).startsWith('draft'))return prior(b,...rest);
    requests.push(cmd);
    const op=String(cmd.operationId);
    const expiresAt=new Date(Date.now()+1200000).toISOString();
    if(cmd.task==='draftSave'){responses.set(op,cmd);return {expiresAt};}
    if(cmd.task==='draftDrop'){responses.delete(op);return {removed:true};}
    const saved=responses.get(op);
    await delay;
    if(error)throw {status:error};
    if(!saved||saved.stamp!==cmd.stamp)throw {status:412};
    return {expiresAt,values:saved.data};
  });
  return {requests,fail:(status:number)=>{error=status;},delay:(work:Promise<void>)=>{delay=work;}};
}

function expectNoDraftUI(){
  const d=getMessages('zh-Hant').registrations.drafts;
  for(const copy of Object.values(d))expect(screen.queryByText(copy)).toBeNull();
}

function expectRestoredDraftBar(){
  const d=getMessages('zh-Hant').registrations.drafts;
  expect(screen.getByText(d.restored)).toBeVisible();
  expect(screen.getByRole('button',{name:d.discard})).toBeVisible();
  for(const [key,copy] of Object.entries(d)){
    if(key!=='restored'&&key!=='discard')expect(screen.queryByText(copy)).toBeNull();
  }
}

it('restores a delayed append draft after touch, focus and keyboard navigation', async () => {
  sessionStorage.clear();
  const {page} = addFamilyFixture();
  const {requests, delay} = protectedStore();
  async function openGuest() {
    const panel = await openFamilyPanel();
    fireEvent.click((await panel.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
    return screen.findByLabelText('聯絡人姓名');
  }
  fireEvent.change(await openGuest(), {target: {value: '原聯絡人'}});
  await waitFor(() => expect(requests.some(q => q.task === 'draftSave')).toBe(true), {timeout: 4500});
  page.unmount();
  history.replaceState(null, '', location.pathname);
  const read = Promise.withResolvers<void>();
  delay(read.promise);
  render(directory());
  const contact = await openGuest();
  await waitFor(() => expect(requests.some(q => q.task === 'draftLoad')).toBe(true));
  fireEvent.pointerDown(contact, {pointerType: 'touch'});
  act(() => contact.focus());
  fireEvent.click(contact);
  fireEvent.keyDown(contact, {key: 'ArrowLeft'});
  await act(async () => read.resolve());
  expect(contact).toHaveFocus();
  expect(contact).toHaveValue('原聯絡人');
  expectRestoredDraftBar();
  expect(requests.some(q => q.task === 'draftDrop')).toBe(false);
  sessionStorage.clear();
}, 10000);

it('saves a family member added by button before any fields change', async () => {
  sessionStorage.clear();
  const {subjectId} = addFamilyFixture('signup');
  const {requests} = protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button', {name: '＋ 新增家人'}));
  fireEvent.click((await screen.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
  await waitFor(() => expect(requests.find(q => q.task === 'draftSave')?.data)
    .toMatchObject({inputs: [{subjectId: id}, {subjectId}]}), {timeout: 4500});
  sessionStorage.clear();
}, 10000);

it('keeps the applicant editor open after the first character of a missing name', async () => {
  familyFixture();
  const lookup = vi.mocked(annualRequest);
  const prior = lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body, ...rest) => body.action === 'annual_review'
    ? {...source, registrationName: '', missingFields: ['name'], guestEnabled: true}
    : prior(body, ...rest));
  fireEvent.click(await screen.findByText('報名'));
  const name = await screen.findByLabelText('姓名');
  await userEvent.type(name, '陳小明');
  expect(name).toHaveFocus();
  expect(name).toHaveValue('陳小明');
  expect(screen.queryByText('更新會員資料並報名')).toBeNull();
});

it('P06 N17 isolates same-name append drafts by chosen subject and keeps the name out of storage',async()=>{
  sessionStorage.clear();
  const {page,subjectId,second}=addFamilyFixture();
  const {requests}=protectedStore();
  const panel=await openFamilyPanel();
  fireEvent.click((await panel.findAllByRole('button',{name:/同姓名.*帶入/}))[0]);
  fireEvent.change(await screen.findByLabelText('姓名'),{target:{value:'第一位年會名'}});
  fireEvent.change(screen.getByLabelText('聯絡人姓名'),{target:{value:'原聯絡人'}});
  await waitFor(()=>expect(requests.filter(q=>q.task==='draftSave')).toHaveLength(1),{timeout:4500});
  expect(JSON.stringify(sessionStorage)).not.toContain(subjectId);
  expect(JSON.stringify(sessionStorage)).not.toContain('第一位年會名');
  page.unmount();
  history.replaceState(null,'',location.pathname);
  const next=render(directory());
  const secondPanel=await openFamilyPanel();
  fireEvent.click((await secondPanel.findAllByRole('button',{name:/同姓名.*帶入/}))[1]);
  expect(await screen.findByLabelText('姓名')).toHaveValue('同姓名');
  expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('姓名'),{target:{value:'第二位年會名'}});
  await waitFor(()=>expect(requests.filter(q=>q.task==='draftSave')).toHaveLength(2),{timeout:4500});
  expectNoDraftUI();
  expect(JSON.stringify(sessionStorage)).not.toContain(second);
  expect(Object.keys(sessionStorage).filter(k=>k.startsWith('annual.v1.'))).toHaveLength(2);
  expect(requests.filter(q=>q.task==='draftLoad')).toHaveLength(0);
  next.unmount();
  history.replaceState(null,'',location.pathname);
  render(directory());
  const originalPanel=await openFamilyPanel();
  fireEvent.click((await originalPanel.findAllByRole('button',{name:/同姓名.*帶入/}))[0]);
  await waitFor(()=>expect(screen.getByLabelText('姓名')).toHaveValue('第一位年會名'));
  expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('原聯絡人');
  sessionStorage.clear();
},14000);

it('N17 preserves an event name through protected signup recovery without importing profile consent',async()=>{
  sessionStorage.clear();
  const {page}=addFamilyFixture('signup');
  const {requests}=protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/編輯.*基本資料|修改.*基本資料|更正.*基本資料/}));
  fireEvent.change(await screen.findByLabelText('姓名'),{target:{value:'另填年會名'}});
  await waitFor(()=>expect(requests.some(q=>q.task==='draftSave')).toBe(true),{timeout:4500});
  expect(JSON.stringify(sessionStorage)).not.toContain('另填年會名');
  page.unmount();
  history.replaceState(null,'',location.pathname);
  const next=render(directory());
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByText('另填年會名')).toBeVisible();
  expectRestoredDraftBar();
  expect(screen.getByRole('checkbox',{name:/我已閱讀並同意/})).not.toBeChecked();
  next.unmount();
  sessionStorage.clear();
},10000);

it('N17 preserves a manually edited legacy draft name across a server upgrade',async()=>{
  sessionStorage.clear();
  const {page}=familyFixture();
  const {requests}=protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:'更正 · 基本資料'}));
  fireEvent.change(screen.getByLabelText('姓名'),{target:{value:'舊稿'}});
  await waitFor(()=>expect(requests.some(q=>q.task==='draftSave')).toBe(true),{timeout:4500});
  page.unmount();
  const stored = requests.find(r=>r.task==='draftSave')!.data as {fields:Record<string,unknown>};
  delete stored.fields.registrationName;
  Object.assign(stored.fields,{familyName:'測試',givenName:'舊稿'});
  history.replaceState(null,'',location.pathname);
  const next=render(directory());
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByText('測試 舊稿')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'更正 · 基本資料'}));
  expect(screen.getByLabelText('姓名')).toHaveValue('測試 舊稿');
  await waitFor(()=>expect(requests.filter(r=>r.task==='draftSave')).toHaveLength(2),{timeout:4500});
  const rewritten=requests.filter(r=>r.task==='draftSave').at(-1)!.data;
  expect(rewritten).toMatchObject({fields:{registrationName:'測試 舊稿'}});
  expect(JSON.stringify(rewritten)).not.toMatch(/familyName|givenName|singleName/);
  expect(screen.queryByLabelText('姓氏')).toBeNull();
  expect(screen.queryByText('更新會員資料並報名')).toBeNull();
  next.unmount();
  sessionStorage.clear();
},10000);

it('keeps only an opaque pointer, rechecks the signup draft and requires fresh consent after reload',async()=>{
  sessionStorage.clear();
  const {page,submit}=familyFixture();
  const {requests,delay}=protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  acknowledge();
  await waitFor(()=>expect(requests.some(q=>q.task==='draftSave')).toBe(true),{timeout:3200});
  const save=requests.find(c=>c.task==='draftSave')!;
  expect(JSON.stringify(save.data)).not.toMatch(/dataUseConsent|photo|imageBase64|proxyConfirmed/);
  expect(JSON.stringify(sessionStorage)).not.toMatch(/合成|測試|8869000|example.invalid/);
  expect(Object.entries(sessionStorage)).toEqual([[expect.stringMatching(/^annual\.v1\.[a-f0-9]{64}$/),save.operationId]]);
  page.unmount();
  history.replaceState(null,'',location.pathname);
  const read=Promise.withResolvers<void>();
  delay(read.promise);
  const next=render(directory());
  fireEvent.click(await screen.findByText('報名'));
  await waitFor(()=>expect(requests.some(q=>q.task==='draftLoad')).toBe(true));
  const contact=screen.getByLabelText('聯絡人姓名');
  contact.focus();
  expect(screen.getByLabelText('是')).not.toBeChecked();
  await act(async()=>read.resolve());
  await waitFor(()=>expect(screen.getByLabelText('是')).toBeChecked());
  expect(contact).toHaveFocus();
  expectRestoredDraftBar();
  expect(screen.getByRole('checkbox',{name:/我已閱讀並同意/})).not.toBeChecked();
  expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('合成聯絡人0');
  expect(submit).not.toHaveBeenCalled();
  expect(requests.filter(c=>c.task==='draftLoad').every(c=>c.operationId===save.operationId)).toBe(true);
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  next.unmount();
  sessionStorage.clear();
});

it('preserves other fields but requires a fresh flight choice after restoring a retired answer', async () => {
  sessionStorage.clear();
  const {page,submit}=familyFixture();
  const {requests}=protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  acknowledge();
  await waitFor(()=>expect(requests.some(q=>q.task==='draftSave')).toBe(true),{timeout:3200});
  const save=requests.find(c=>c.task==='draftSave')!;
  const data=save.data as {inputs:{ticket:string}[]};
  data.inputs[0].ticket='independent';
  page.unmount();
  history.replaceState(null,'',location.pathname);
  const next=render(directory());
  fireEvent.click(await screen.findByText('報名'));
  expectNoDraftUI();
  await waitFor(()=>expect(screen.getByLabelText('是')).toBeChecked());
  expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('合成聯絡人0');
  for(const label of ['教會協助',overseasLabel,specialLabel]) expect(screen.getByLabelText(label)).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox',{name:/我已閱讀並同意/}));
  expect(screen.getByRole('button',{name:'確認報名'})).toBeDisabled();
  fireEvent.click(screen.getByLabelText(specialLabel));
  deferPassports();
  expect(screen.getByRole('button',{name:'確認報名'})).toBeEnabled();
  expect(submit).not.toHaveBeenCalled();
  next.unmount();
  sessionStorage.clear();
});
it.each([0,503])('keeps new answers and normal unknown-submit recovery after a late draft read (%s)', async status=>{
  sessionStorage.clear();
  const {page,submit}=familyFixture();
  const {requests,delay,fail}=protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  await waitFor(()=>expect(requests.filter(q=>q.task==='draftSave')).toHaveLength(1),{timeout:3200});
  page.unmount();
  history.replaceState(null,'',location.pathname);
  const read=Promise.withResolvers<void>();
  delay(read.promise);
  fail(status);
  render(directory());
  fireEvent.click(await screen.findByText('報名'));
  await waitFor(()=>expect(requests.some(q=>q.task==='draftLoad')).toBe(true));
  const answer=screen.getByLabelText('否');
  fireEvent.click(answer);
  deferPassports();
  acknowledge();
  await act(async()=>read.resolve());
  expect(answer).toBeChecked();
  expect(screen.getByLabelText('稍後補件')).toBeChecked();
  expectNoDraftUI();
  await waitFor(()=>expect(requests.filter(q=>q.task==='draftSave')).toHaveLength(2),{timeout:3200});
  submit.mockImplementationOnce(async()=>{
    const receipt={entryId:crypto.randomUUID(),mode:'live',state:'pending'};
    api.query.mockResolvedValueOnce({rows:[{...event,receipt}]});
    throw Error('lost response');
  });
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText(getMessages('zh-Hant').registrations.checkParty)).toBeVisible();
  expect(submit).toHaveBeenCalledOnce();
  expect(sessionStorage.length).toBeGreaterThan(0);
  sessionStorage.clear();
},10000);

it('restores a peer passport draft only to the same subject and drops it on discard',async()=>{
  sessionStorage.clear();
  const {page,child,scopeId,entryId}=sharedFixture(1,2,true);
  const {requests}=protectedStore();
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
  fireEvent.click(await screen.findByText('補件'));
  fireEvent.click(screen.getByText('local scan'));
  await waitFor(()=>expect(requests.some(q=>q.task==='draftSave')).toBe(true),{timeout:3200});
  expect(requests.find(c=>c.task==='draftSave')).toMatchObject({scopeId,entryId,subjectId:child.subjectId});
  expect(JSON.stringify(sessionStorage)).not.toContain('SYNTH');
  page.unmount();
  history.replaceState(null,'',location.pathname);
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  const card=await screen.findByRole('button',{name:'另一組1'});
  expect(card).toHaveAttribute('aria-expanded','false');
  expect(requests.filter(q=>q.task==='draftLoad')).toHaveLength(0);
  fireEvent.click(card);
  expect(screen.queryByLabelText('護照號碼')).toBeNull();
  expect(requests.filter(q=>q.task==='draftLoad')).toHaveLength(0);
  fireEvent.click(await screen.findByText('補件'));
  await waitFor(()=>expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTH'));
  expectNoDraftUI();
  expect(screen.getByLabelText(surname)).toHaveValue('TEST');
  expect(screen.getByRole('checkbox', {name: `我確認已照護照原文填寫，「${givenNames}」留空。`})).not.toBeChecked();
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{
    fireEvent.click(screen.getByText(getMessages('zh-Hant').registrations.cancelSection));
    await waitFor(()=>expect(requests.some(c=>c.task==='draftDrop')).toBe(true));
    expect(sessionStorage.length).toBe(0);
  }finally{confirm.mockRestore();sessionStorage.clear();}
});


it('bypasses an agent-only task when jumping to the next household passport',async()=>{
  const {participants}=sharedFixture(2,2,true);
  Object.assign(participants[0],{contactPending:true});
  fireEvent.click(await screen.findByText('管理'));
  const overview=await screen.findByRole('region',{name:'全家報名進度'});
  expect(await within(overview).findByText(/2099\/01\/31/)).toBeVisible();
  fireEvent.click(await within(overview).findByRole('button',{name:'前往處理'}));
  expect(await screen.findByText('local scan')).toBeTruthy();
  await waitFor(()=>expect(document.activeElement?.closest('[data-section="passport"]')).toBeTruthy());
});


it('blocks both invitation paths when the original receipt has split authority',async()=>{
  const {calls}=familyFixture(true,false,true);
  fireEvent.click(await screen.findByText('管理'));
  await screen.findByText(getMessages('zh-Hant').registrations.co.incomplete);
  fireEvent.click(await screen.findByText('＋ 新增家人'));
  expect(screen.queryByLabelText('搜尋暱稱或信箱')).toBeNull();
  expect(screen.queryByText('＋ 手動新增')).toBeNull();
  expect(screen.queryByText('已連結')).toBeNull();
  expect(calls.every(q=>q.task==='list')).toBe(true);
});

it.each([[403,'access'],[410,'late'],[412,'conflict'],[503,'unknown']] as const)('reports %s and checks the invitation without silently repeating acceptance',async(status,issue)=>{
  const {calls}=familyFixture(true,false,false,status);
  const labels=getMessages('zh-Hant').registrations;
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByText('回覆家人邀請'));
  fireEvent.click(await screen.findByText('接受一般協助'));
  expect(await screen.findByText(issue==='unknown'?labels.unknownSections:labels.co[issue])).toBeVisible();
  await waitFor(()=>expect(calls.filter(q=>q.task==='list').length).toBeGreaterThan(1));
  expect(calls.filter(q=>q.task==='accept')).toHaveLength(1);
});

it('retains invitation scope and operation during a failed Send and checks delivery before another attempt',async()=>{
  const {calls}=familyFixture();
  const transport=vi.mocked(annualRequest);
  const prior=transport.getMockImplementation()!;
  transport.mockImplementation(async(b,...rest)=>{
    const cmd=b.command as Record<string,unknown>|undefined;
    if(cmd?.task==='linkFamily'&&!calls.some(c=>c.task==='linkFamily')){
      calls.push(cmd);
      throw {status:503};
    }
    return prior(b,...rest);
  });
  fireEvent.click(await screen.findByText('報名'));
  const add=await screen.findByText('＋ 新增家人');
  await waitFor(()=>expect(add).toBeEnabled());
  fireEvent.click(add);
  fireEvent.click(screen.getByRole('button',{name:'有會員帳號'}));
  fireEvent.change(screen.getByLabelText('搜尋暱稱或信箱'),{target:{value:'搜尋'}});
  fireEvent.click(screen.getByRole('button',{name:'搜尋'}));
  fireEvent.click(await screen.findByText(/搜尋對象 · s\*\*\*/));
  fireEvent.change(screen.getByLabelText('對方是我的'),{target:{value:'spouse'}});
  expect(screen.queryByRole('checkbox',{name:'同時建立會員家庭關係'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'建立會員家庭關係'}));
  await waitFor(()=>expect(calls.filter(c=>c.task==='list').length).toBeGreaterThan(1));
  await waitFor(()=>expect(screen.getByRole('button',{name:'建立會員家庭關係'})).toBeEnabled());
  expect(screen.getByLabelText('對方是我的')).toHaveValue('spouse');
  expect(screen.queryByRole('checkbox',{name:'同時建立會員家庭關係'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'建立會員家庭關係'}));
  await waitFor(()=>expect(calls.filter(c=>c.task==='linkFamily')).toHaveLength(2));
  const [first,second]=calls.filter(c=>c.task==='linkFamily');
  expect(second).toEqual(first);
  expect(second).toMatchObject({operationId:expect.any(String),consent:true,relationship:'spouse'});
});

it('prevents adding while unable to determine the membership of an existing receipt', async()=>{
  sharedFixture(1,3);
  const transport=vi.mocked(annualRequest);
  const prior=transport.getMockImplementation()!;
  transport.mockImplementation(async(b,...rest)=>{
    if((b.command as {task?:string}|undefined)?.task==='list')throw {status:503};
    return prior(b,...rest);
  });
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByRole('button',{name:'＋ 新增家人'})).toBeDisabled();
});

it.each(['ready','review'])('keeps decline but hides ineffective actions on a transferred %s receipt',async state=>{
  const {calls}=familyFixture(true,false,true,0,state);
  const c=getMessages('zh-Hant').registrations.co;
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByText(c.incomplete)).toBeVisible();
  expect(screen.queryByText(c.resume)).toBeNull();
  expect(screen.queryByText(c.respond)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:c.decline}));
  await waitFor(()=>expect(calls.some(q=>q.task==='decline')).toBe(true));
});

it.each(['first pair','stage failure','unchanged', 'changed before save', 'changed during save'])('saves a non-booking passport after the basic deadline only if unchanged (%s)', async (mode) => {
  const entryId = crypto.randomUUID();
  const until = new Date(Date.now()+86400000*10).toISOString();
  api.query.mockResolvedValue({rows: [{
    ...event, mode:'live', phase:'closed', basicUntil:new Date(Date.now()-1000).toISOString(),activityUntil:until,
    receipt:{entryId,mode:'live',state:'confirmed',submittedAt:new Date().toISOString()},
    participants:[{subjectId:id,firstTime:true,state:'active',choice:'independent',flightOptionId:overseasId,revision:crypto.randomUUID()}],
  }]});
  api.group.mockResolvedValue({people:[]});
  const paired = mode === 'first pair' || mode === 'stage failure';
  const attachmentVersion = crypto.randomUUID();
  let saved = false;
  const version = crypto.randomUUID();
  const transport=vi.mocked(annualRequest).mockImplementation(async body => {
    if(body.action==='annual_self') return {subjectId:id};
    if(body.action==='annual_people') return {people:[{subjectId:id,name:'合成會員',kind:'self',
      firstPhotoRequired:paired && !saved,passportMode:'event',passportUntil:until,canEditEventPassport:true,
      eventPassportVersion:saved?version:undefined}]};
    if(body.action==='annual_photo_supplement'){
      if(mode==='stage failure') throw Error();
      return {attachmentVersion};
    }
    if(body.action==='annual_event_passport'){
      saved=true;
      if (mode === 'changed during save') throw {status:409};
      return {saved};
    }
    throw Error();
  });
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  const region = within(await screen.findByRole('region', {name: '合成會員 · 護照'}));
  expect(region.queryByRole('definition')).toBeNull();
  expect(region.queryByRole('button', {name: '查看資料'})).toBeNull();
  fireEvent.click(await screen.findByRole('button',{name:'合成會員 · 護照 · 待補填'}));
  expect(screen.getByText(/此操作不會委託訂票/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('護照號碼'),{target:{value:'SYNTH'}});
  fireEvent.change(screen.getByLabelText(surname),{target:{value:'TEST'}});
  fireEvent.change(screen.getByLabelText(givenNames),{target:{value:'MINOR'}});
  await enterDate('護照效期','2033-09-22');
  await chooseCountry('國籍','Japan','日本');
  await chooseCountry('核發國','美國','美國');
  if (mode === 'changed before save') {
    const hidden=vi.spyOn(document,'hidden','get');
    try {
      hidden.mockReturnValue(true);
      fireEvent(document,new Event('visibilitychange'));
      saved=true;
      hidden.mockReturnValue(false);
      fireEvent(document,new Event('visibilitychange'));
      expect(await screen.findByText('資料已變更，請重新核對。')).toBeVisible();
      expect(screen.getByText('儲存')).toBeDisabled();
      expect(vi.mocked(annualRequest).mock.calls.some(([b])=>b.action==='annual_event_passport')).toBe(false);
    } finally {hidden.mockRestore();}
    return;
  }
  if(paired) {
    expect(screen.getByText('儲存')).toBeDisabled();
    fireEvent.click(screen.getByText('photo without OCR'));
    expect(screen.getByText('儲存')).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/我確認.*同一本護照/));
  }
  fireEvent.click(screen.getByText('儲存'));
  if(mode==='stage failure') {
    await waitFor(()=>expect(transport.mock.calls.some(([q])=>q.action==='annual_photo_supplement')).toBe(true));
    expect(transport.mock.calls.some(([q])=>q.action==='annual_event_passport')).toBe(false);
    expect(region.getByLabelText('護照號碼')).toHaveValue('SYNTH');
    return;
  }
  if (mode === 'changed during save') {
    const labels=getMessages('zh-Hant').registrations;
    await screen.findByText(labels.saveChecking);
    fireEvent(window,new Event('online'));
    await waitFor(()=>expect(region.getByText(labels.party.reconnect)).toBeVisible());
    expect(region.queryByText(labels.originalEntry)).toBeNull();
    expect(region.getByLabelText('護照號碼')).toHaveValue('SYNTH');
    expect(region.getByText('儲存')).toBeDisabled();
    expect(transport.mock.calls.filter(([body])=>body.action==='annual_event_passport')).toHaveLength(1);
    return;
  }
  expect(await screen.findByText('護照已提供')).toBeVisible();
  const calls=vi.mocked(annualRequest).mock.calls.map(([body])=>body);
  expect(calls.some(b=>String(b.action).startsWith('annual_ticket'))).toBe(false);
  expect(calls.find(b=>b.action==='annual_event_passport')).toMatchObject({entryId,participantId:id,dataUseConsent:true,passport:{passportNumber:'SYNTH',passportFamilyName:'TEST',passportGivenName:'MINOR'}});
  if(paired) {
    const stage = calls.find(b=>b.action==='annual_photo_supplement')!;
    expect(stage).toMatchObject({subjectId:id,imageBase64:'SyntheticImage',passport:{passportNumber:'SYNTH'}});
    expect(calls.find(b=>b.action==='annual_event_passport')).toMatchObject({firstPhoto:{attachmentVersion,operationId:stage.operationId}});
  }
});

it.each(['none', 'live'])('isolates an unavailable annual guest policy in %s mode', async mode => {
  api.client.mockReturnValue({me: {query: api.query}});
  api.query.mockResolvedValue({rows: [
    {...event, mode, guestPolicyUnavailable: true},
    {...event, eventId: crypto.randomUUID(), title: 'Ordinary event', form: {...event.form, ID: crypto.randomUUID()}},
  ]});
  render(directory());
  expect(await screen.findByText(getMessages('zh-Hant').registrations.guestPolicyUnavailable)).toBeVisible();
  expect(screen.getAllByRole('button', {name: '報名'})).toHaveLength(1);
});

it('does not reset a visible history on foreground focus alone', async () => {
  api.history.mockResolvedValue(historyPage);
  mine();
  const button=await screen.findByText('報到碼 · 報名 12340001');
  api.history.mockClear();
  fireEvent(window,new Event('focus'));
  expect(button).toBeVisible();
  expect(api.history).not.toHaveBeenCalled();
});

it('restores the verified draft and focus once after visibility and pageshow, without resubmitting', async () => {
  const {submit}=start();
  fireEvent.click(await screen.findByText('報名'));
  const input=await screen.findByLabelText('姓名');
  fireEvent.change(input,{target:{value:'未送出的名字'}});
  input.focus();
  (input as HTMLInputElement).setSelectionRange(1, 3);
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
  try {
    fireEvent(document,new Event('visibilitychange'));
    input.blur();
    (input as HTMLInputElement).setSelectionRange(0, 0);
    const page = input.closest('main')!;
    expect(page).toBeVisible();
    expect(page.closest('[inert]')).not.toBeNull();
    expect(page.querySelector('h1')).toBeNull();
    expect(input).not.toBeVisible();
    api.query.mockClear();
    hidden.mockReturnValue(false);
    fireEvent(document,new Event('visibilitychange'));
    fireEvent(window,new Event('pageshow'));
    await waitFor(()=>expect(input).toHaveFocus());
    expect(input).toHaveValue('未送出的名字');
    expect(input).toMatchObject({selectionStart: 1, selectionEnd: 3});
    expect(api.query).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  } finally { hidden.mockRestore(); }
});

it('loads once when the directory first opens in a background tab', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    start();
    fireEvent(window, new Event('pageshow'));
    expect(api.query).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('報名')).toBeVisible();
    expect(api.query).toHaveBeenCalledTimes(1);
  } finally { hidden.mockRestore(); }
});

it('keeps the history page after a background check, without retaining a pass', async () => {
  api.history.mockResolvedValue({...historyPage, total: 6});
  mine();
  fireEvent.click(await screen.findByText('下一頁'));
  await screen.findByText('上一頁');
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByText('上一頁')).toBeNull();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('上一頁')).toBeVisible();
    expect(api.history).toHaveBeenLastCalledWith({page: 2, pageSize: 5}, expect.any(AbortSignal));
  } finally { hidden.mockRestore(); }
});

it.each([true, false])('defers an expired passport with optional photos (confirmed contact=%s)', async confirmedContactEnabled => {
  const {submit} = start();
  const travelVersion = crypto.randomUUID();
  const expired = {...examplePassport, passportExpiry: '2000-01-01'};
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, confirmedContactEnabled, ...(!confirmedContactEnabled && {travelVersion}), passport: expired,
      passportSync: {version: travelVersion}, eventPhotoEnabled: true, eventPhotoRequired: false};
    if (body.action === 'annual_authorize' || body.action === 'annual_authorize_photo')
      return {operationId: (body.submission as {operationId: string}).operationId, expiresAt: newExpiry()};
    throw Error();
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByRole('radio', {name: '稍後補填'}));
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  const write = vi.mocked(annualRequest).mock.calls.find(([body]) => body.action === 'annual_authorize' || body.action === 'annual_authorize_photo')![0];
  expect(write.participants).toMatchObject([{choice:'pending'}]);
  const [person] = write.participants as Record<string, unknown>[];
  for (const field of ['passport', 'travelVersion', 'updatePassport', 'passportConfirmed']) expect(person[field]).toBeUndefined();
  if (confirmedContactEnabled) expect(person.confirmedContact).toMatchObject({mobile: source.editable.mobile});
  expect(JSON.stringify(write)).not.toContain(expired.passportNumber);
});

it('updates only the obsolete annual ticket guidance in event details', async () => {
  const legacy = '每位參加者都須提供護照資料。委託辦公室訂票者請在基本資料期限前補齊，海外及特殊狀況者請依護照補件期限完成。申辦或換發中可先報名，補齊並經同工核對後才能訂票。';
  const custom = '自訂活動說明';
  api.query.mockResolvedValueOnce({rows: [{...event, annualConsent: true, layout: [legacy, custom].map(Text => ({Kind: 'paragraph', Text}))}]});
  start();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByText('活動詳情'));
  expect(screen.queryByText(legacy)).toBeNull();
  expect(screen.getByText(/可先報名.*護照資料與照片都可以後補.*基本資料期限.*海外及特殊狀況.*護照補件期限/)).toBeVisible();
  expect(screen.getByText(custom)).toBeVisible();
});

it('refreshes the directory and history once even when pageshow arrives after both requests settle', async () => {
  api.history.mockResolvedValue(historyPage);
  mine();
  await screen.findByText('報到碼 · 報名 12340001');
  api.history.mockClear();
  api.query.mockClear();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('pagehide'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText('報到碼 · 報名 12340001');
    await act(async () => { fireEvent(window, new Event('pageshow')); });
    expect(api.history).toHaveBeenCalledTimes(1);
    expect(api.query.mock.calls.filter(([body]) => !body.annualSettlement)).toHaveLength(1);
  } finally { hidden.mockRestore(); }
});

it('offers a profile retry if the first review never returns', async () => {
  const {submit} = start();
  const open = await screen.findByText('報名');
  vi.mocked(annualRequest).mockReturnValueOnce(new Promise(() => {}));
  vi.useFakeTimers();
  try {
    fireEvent.click(open);
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    const labels = getMessages('zh-Hant').registrations;
    expect(screen.getByRole('alert')).toHaveTextContent(labels.profileFailed);
    fireEvent.click(screen.getByText(labels.retry));
  } finally { vi.useRealTimers(); }
  expect(await screen.findByLabelText('是')).toBeVisible();
  expect(submit).not.toHaveBeenCalled();
});

it('gives each family photo a separate wait budget before getting a single authorization', async () => {
  const {submit} = start();
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  const child = {subjectId:crypto.randomUUID(), kind:'child', registrationName:'合成孩子',
    basicVersion:crypto.randomUUID(), additionalVersion:crypto.randomUUID()};
  request.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_review') return {...source, guestEnabled:true, dependents:[child], eventPhotoEnabled:true};
    if (body.action === 'annual_photo_stage') {
      await new Promise(resolve => setTimeout(resolve, 20_000));
      return {attachmentVersion:crypto.randomUUID()};
    }
    return fallback(body, auth, signal);
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByText(/新增家屬/, {selector:'summary'}));
  fireEvent.click(screen.getByRole('button',{name:'合成孩子'}));
  fireEvent.click(screen.getAllByLabelText('否').at(-1)!);
  screen.getAllByText('scan').forEach(button => fireEvent.click(button));
  acknowledge();
  const send = screen.getByRole('button', {name:'確認報名'});
  expect(send).toBeEnabled();
  vi.useFakeTimers();
  try {
    fireEvent.click(send);
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(submit).not.toHaveBeenCalled();
    expect(request.mock.calls.filter(([q]) => q.action === 'annual_photo_stage')).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(request.mock.calls.filter(([q]) => q.action === 'annual_authorize')).toHaveLength(1);
    expect(submit).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

it('bounds both a stalled signup and its receipt check, retaining the lease and ignoring a late reply', async () => {
  sessionStorage.clear();
  const labels = getMessages('zh-Hant').registrations;
  const {submit} = start();
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  request.mockImplementation((body, auth, signal) => body.action === 'annual_review'
    ? Promise.resolve({...source, confirmedContactEnabled: true})
    : fallback(body, auth, signal));
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof submit>>>();
  submit.mockReturnValueOnce(pending.promise);
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  deferPassports();
  acknowledge();
  api.query.mockClear().mockReturnValue(new Promise(() => {}));
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByText('確認報名'));
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(submit).toHaveBeenCalledOnce();
    expect(api.query).toHaveBeenCalledOnce();
    expect(api.query.mock.calls[0][1].aborted).toBe(true);
    expect(screen.getByRole('alert')).toHaveTextContent(labels.submissionUnknown);
    const key = ['annual-submission', event.eventId, event.eventVersion, id].join('/');
    const lease = sessionStorage.getItem(key);
    expect(lease).toContain(submit.mock.calls[0][0].operationId);
    await act(async () => pending.resolve({entryId:crypto.randomUUID(), mode:'live', state:'pending'}));
    expect(sessionStorage.getItem(key)).toBe(lease);
    expect(screen.getByRole('alert')).toHaveTextContent(labels.submissionUnknown);
  } finally { vi.useRealTimers(); sessionStorage.clear(); }
});

it('shows a held family photo only while deferring the guest passport', async () => {
  addFamilyFixture('open', true);
  const panel = await openFamilyPanel();
  fireEvent.click((await panel.findAllByRole('button', {name:/同姓名.*帶入/}))[0]);
  fireEvent.click(await screen.findByLabelText('否'));
  fireEvent.click(screen.getByLabelText('稍後補填'));
  fillEmergency();
  const summary = () => screen.getByRole('region',{name:'送出前核對'});
  expect(summary()).toHaveTextContent('護照後補');
  fireEvent.click(screen.getByLabelText('填寫'));
  fireEvent.click(screen.getByText('photo without OCR'));
  fireEvent.click(screen.getByLabelText('稍後補填'));
  expect(summary()).toHaveTextContent('照片與資料一併後補');
  fireEvent.click(screen.getByLabelText('填寫'));
  expect(screen.getByRole('button',{name:'預覽'})).toBeVisible();
  expect(screen.queryByText(/照片與資料一併後補/)).toBeNull();
});

it('checks the original order once when an append stalls, without replaying it', async () => {
  const {submit} = addFamilyFixture();
  const panel = await openFamilyPanel();
  fireEvent.click((await panel.findAllByRole('button', {name:/同姓名.*帶入/}))[0]);
  await screen.findByLabelText('姓名');
  fireEvent.click(screen.getByLabelText('否'));
  deferPassports();
  acknowledge();
  submit.mockReturnValueOnce(new Promise(() => {}));
  api.query.mockClear();
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole('button', {name:'新增家人'}));
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(submit).toHaveBeenCalledOnce();
    expect(api.query).toHaveBeenCalledTimes(2); // preflight, then receipt lookup
    expect(screen.getByText(getMessages('zh-Hant').registrations.checkParty)).toBeVisible();
  } finally { vi.useRealTimers(); }
});

it('shows the retry time for a rejected authorized signup and retains the chosen photo until a safe retry', async () => {
  sessionStorage.clear();
  const {submit} = start();
  submit.mockRejectedValueOnce({status:409,code:'registration_conflict'});
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  request.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_review') return {...source,confirmedContactEnabled:true,eventPhotoEnabled:true,eventPhotoRequired:true};
    if (body.action === 'annual_photo_stage') return {attachmentVersion:crypto.randomUUID()};
    return fallback(body, auth, signal);
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByText('scan'));
  acknowledge();
  const button = screen.getByText('確認報名').closest('button')!;
  fireEvent.click(button);
  expect(await screen.findByText(/為避免重複報名/)).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox',{name:/我已閱讀並同意/}));
  expect(button).toBeDisabled();
  expect(submit).toHaveBeenCalledOnce();
  const now = vi.spyOn(Date,'now').mockReturnValue(Date.now()+181000);
  try {
    fireEvent(document,new Event('visibilitychange'));
    await waitFor(()=>expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(()=>expect(submit).toHaveBeenCalledTimes(2));
    expect(request.mock.calls.filter(([q])=>q.action==='annual_photo_stage')).toHaveLength(2);
  } finally { now.mockRestore(); sessionStorage.clear(); }
});

it('reports the affected person on a photo staging failure and allows deferring without the failed upload', async () => {
  const {submit} = start();
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  request.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_review') return {...source,eventPhotoEnabled:true,eventPhotoRequired:true};
    if (body.action === 'annual_photo_stage') throw {status:400};
    return fallback(body, auth, signal);
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByText('scan'));
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/測試會員.*護照照片上傳失敗/);
  expect(submit).not.toHaveBeenCalled();
  vi.spyOn(window,'confirm').mockReturnValueOnce(true);
  fireEvent.click(screen.getByLabelText('稍後補填'));
  fireEvent.click(screen.getByText('確認報名'));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(request.mock.calls.filter(([q])=>q.action==='annual_photo_stage')).toHaveLength(1);
});

it('rechecks inherited accommodation before staging photos, preserving the form until consent is renewed', async () => {
  sessionStorage.clear();
  const stay = vi.fn().mockResolvedValueOnce(familyData)
    .mockResolvedValue({members: [], familyLocked: true, suggestFamily: true, familyHostName: '合成發起人'});
  const {submit} = start(undefined, stay);
  const send = vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_review') return {...source, confirmedContactEnabled: true, eventPhotoEnabled:true, eventPhotoRequired:true};
    if (body.action === 'annual_photo_stage') return {attachmentVersion:crypto.randomUUID()};
    if (body.action === 'annual_authorize')
      return {operationId: (body.submission as {operationId:string}).operationId, expiresAt:newExpiry()};
    throw Error();
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByText('scan'));
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText(/由合成發起人選擇全家同住/)).toBeVisible();
  expect(screen.getByText(getMessages('zh-Hant').registrations.stayChanged)).toBeVisible();
  expect(send.mock.calls.some(([b])=>b.action==='annual_photo_stage')).toBe(false);
  expect(submit).not.toHaveBeenCalled();
  const consent = screen.getByRole('checkbox', {name:/我已閱讀並同意/});
  expect(consent).not.toBeChecked();
  fireEvent.click(consent);
  fireEvent.click(screen.getByText('確認報名'));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].stay).toEqual({choice:'family'});
  expect(send.mock.calls.filter(([b])=>b.action==='annual_photo_stage')).toHaveLength(1);
});

it.each([true,false])('distinguishes a rejected submission from an unknown outcome after a fresh lookup (%s)', async verified => {
  const {submit}=start();
  submit.mockImplementationOnce(async () => {
    if (!verified) api.query.mockRejectedValueOnce(Error('offline'));
    throw {status:409,code:'registration_conflict'};
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  const labels=getMessages('zh-Hant').registrations;
  expect(await screen.findByRole('alert')).toHaveTextContent(verified ? labels.submitConflict : labels.submissionUnknown);
  expect(submit).toHaveBeenCalledOnce();
});

it('uses history only when returning to a list opened in this tab', async () => {
  const pop=vi.spyOn(history,'back').mockImplementation(()=>{});
  try {
    start();
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByRole('button',{name:'返回 · 活動列表'}));
    expect(pop).toHaveBeenCalledOnce();
  } finally {
    pop.mockRestore();
  }
});

it('rechecks a changed entry before appending and retains the same guest', async () => {
  const {review, submit} = addFamilyFixture();
  const panel = await openFamilyPanel();
  fireEvent.click((await panel.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
  await screen.findByLabelText('姓名');
  fireEvent.click(screen.getByLabelText('否'));
  deferPassports();
  acknowledge();
  const add = screen.getByRole('button', {name: '新增家人'});
  const {rows: [old]} = await api.query({});
  api.query.mockResolvedValue({rows: [{...old, receipt: {...old.receipt, entryVersion: crypto.randomUUID()}}]});
  fireEvent.click(add);
  expect(await screen.findByText(getMessages('zh-Hant').registrations.groupChanged)).toBeVisible();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  const consent = screen.getByRole('checkbox', {name: /我已閱讀並同意/});
  expect(consent).not.toBeChecked();
  expect(screen.getByLabelText('姓名')).toHaveValue('同姓名');
  fireEvent.click(consent);
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  await waitFor(() => expect(submit).toHaveBeenCalledOnce());
}, 15000);

it.each([[true,true],[true,false],[false,true],[false,false],[undefined,false]])('offers scoped help only with explicit eligibility (%s, named %s)', async (eligible,direct) => {
  const {lookup, subjectId} = addFamilyFixture();
  const old = lookup.getMockImplementation()!;
  const joint = {state: 'active', direction: 'sent', linkResult: 'none', relationship: 'spouse',
    scopeId: crypto.randomUUID(), joint: true, jointName: '合成共管', jointScopeId: crypto.randomUUID(), name: '合成', confirmed: true};
  lookup.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_household') return {items:direct?[]:[joint], linked:direct?[{linkId:joint.scopeId,displayName:joint.jointName,canHelp:true}]:[], open:true, registered:true, supported:true};
    if (body.action === 'annual_review') return {...source, dependents:[{
      subjectId, kind:'child', registrationName:'合成子女', basicVersion:source.basicVersion,
      additionalVersion:source.additionalVersion, jointEligible:eligible,
    }]};
    return old(body, auth, signal);
  });
  const panel = await openFamilyPanel();
  fireEvent.click(await panel.findByRole('button', {name: /合成子女.*帶入/}));
  await screen.findByLabelText('姓名');
  expect(screen.queryByLabelText('生日')).toBeNull();
  const helper=screen.queryByRole('radio', {name:/合成共管/});
  expect(!!helper).toBe(eligible === true);
  if(eligible){
    const self=screen.getByRole('radio',{name:'只有我'});
    expect(self).toBeChecked();
    fireEvent.click(helper!);
    expect(helper).toBeChecked();
    fireEvent.click(self);
    expect(helper).not.toBeChecked();
  }
});

it.each(['getItem', 'setItem', 'removeItem'] as const)('keeps a single confirmed submission when storage %s throws', async method => {
  sessionStorage.clear();
  const {submit} = start();
  const lookup = vi.mocked(annualRequest);
  const old = lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body, auth, signal) => body.action === 'annual_review'
    ? {...source, confirmedContactEnabled:true} : old(body, auth, signal));
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  deferPassports();
  acknowledge();
  const blocked = vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new DOMException('blocked'); });
  try {
    fireEvent.click(screen.getByText('確認報名'));
    expect(await screen.findByText('報名已送出')).toBeVisible();
    expect(submit).toHaveBeenCalledOnce();
    expect(lookup.mock.calls.filter(([q]) => q.action === 'annual_authorize')).toHaveLength(1);
  } finally {
    blocked.mockRestore();
    sessionStorage.clear();
  }
});

it.each([{mode:'none'}, {programRevision:crypto.randomUUID()}, {surfaceRevision:crypto.randomUUID()}, {annualConsent:false}])(
  'rechecks the registration window after the old lease expires (%o)', async change => {
    const {submit, review} = start();
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByLabelText('是'));
    deferPassports();
    acknowledge();
    const key = ['annual-submission', event.eventId, event.eventVersion, id].join('/');
    sessionStorage.setItem(key, crypto.randomUUID() + '/1');
    try {
      api.query.mockResolvedValueOnce({rows: [{...event, annualConsent:true, ...change}]});
      fireEvent.click(screen.getByText('確認報名'));
      expect(await screen.findByRole('alert')).toHaveTextContent(getMessages('zh-Hant').registrations.submissionUnknown);
      expect(review).not.toHaveBeenCalled();
      expect(submit).not.toHaveBeenCalled();
      expect(vi.mocked(annualRequest).mock.calls.some(([q]) => q.action === 'annual_authorize')).toBe(false);
    } finally { sessionStorage.removeItem(key); }
  }
);

it.each([true, false])('does not write with unreadable storage and no verified open entry (receipt=%s)', async receipt => {
  const {submit} = start();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  deferPassports();
  acknowledge();
  if (receipt) api.query.mockResolvedValueOnce({rows: [{...event, receipt:{mode:'live', entryId:crypto.randomUUID()}}]});
  else api.query.mockRejectedValueOnce(Error('offline'));
  const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked'); });
  try {
    fireEvent.click(screen.getByText('確認報名'));
    const labels = getMessages('zh-Hant').registrations;
    expect(await screen.findByRole('alert')).toHaveTextContent(receipt ? labels.checkParty : labels.checkRecords);
    expect(submit).not.toHaveBeenCalled();
    expect(vi.mocked(annualRequest).mock.calls.some(([q]) => q.action === 'annual_authorize')).toBe(false);
  } finally { blocked.mockRestore(); }
});

it('rejects future birthdays for the applicant and guest before review', async () => {
  const {review, submit} = start();
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId: id}).mockResolvedValueOnce({...source, guestEnabled: true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  await enterDate('生日', '2098-01-01');
  fireEvent.blur(dateSegments('生日')[2]);
  fireEvent.click(screen.getByRole('button', {name:/新增家屬/}));
  fireEvent.change(screen.getAllByLabelText('姓名')[1], {target:{value:'合成孩子'}});
  await enterDate('生日', '2098-01-01', 1);
  fireEvent.blur(dateSegments('生日', 1)[2]);
  fireEvent.click(screen.getAllByLabelText('男')[1]);
  fireEvent.click(screen.getAllByLabelText('是')[1]);
  deferPassports();
  acknowledge();
  const send = screen.getByRole('button', {name:/確認報名|更新會員資料並報名/});
  const message = getMessages('zh-Hant').registrations.invalidBirthday;
  expect(screen.getAllByText(message)).toHaveLength(2);
  expect(send).toBeDisabled();
  await enterDate('生日', '1990-03-11');
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(send).toBeDisabled();
  await enterDate('生日', '2019-06-08', 1);
  expect(send).toBeEnabled();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
}, 15000);

it('reconciles a lost submission after reopening the form when storage was full', async () => {
  sessionStorage.clear();
  const subjectId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  const {submit} = start();
  const lookup = vi.mocked(annualRequest);
  const old = lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_review') return {...source, confirmedContactEnabled:true};
    if (body.action === 'annual_result') return {profileSyncStatus:'pending'};
    return old(body, auth, signal);
  });
  submit.mockRejectedValueOnce(Error('lost'));
  async function fill() {
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByLabelText('是'));
    deferPassports();
    acknowledge();
  }
  await fill();
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full'); });
  try {
    fireEvent.click(screen.getByText('確認報名'));
    expect(await screen.findByRole('alert')).toHaveTextContent(getMessages('zh-Hant').registrations.submissionUnknown);
  } finally { full.mockRestore(); }
  const leave = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    const mine = screen.getByRole('button', {name:'我的報名'});
    fireEvent.click(mine);
    await waitFor(() => expect(leave).toHaveBeenCalledWith(getMessages('zh-Hant').registrations.drafts.leaveUnsaved));
    await waitFor(() => expect(mine).toBeEnabled());
    fireEvent.click(mine);
    fireEvent.click(await screen.findByText('活動列表'));
  } finally { leave.mockRestore(); }
  await fill();
  api.query.mockResolvedValueOnce({rows:[{...event, annualConsent:true, annualOperationId:submit.mock.calls[0][0].operationId,
    participants:[{subjectId, position:1, state:'active'}], receipt:{mode:'live', state:'pending', entryId}}]});
  fireEvent.click(screen.getByText('確認報名'));
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(submit).toHaveBeenCalledOnce();
  expect(lookup.mock.calls.filter(([q]) => q.action === 'annual_authorize')).toHaveLength(1);
  expect(lookup.mock.calls.find(([q]) => q.action === 'annual_result')?.[0]).toMatchObject({subjectId, entryId});
}, 15000);

it('saves the latest contact before returning to management without waiting for autosave', async () => {
  sessionStorage.clear();
  addFamilyFixture();
  const {requests} = protectedStore();
  async function choose(panel: ReturnType<typeof within>) {
    fireEvent.click((await panel.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
    return screen.findByLabelText('聯絡人姓名');
  }
  fireEvent.change(await choose(await openFamilyPanel()), {target: {value: '暫存聯絡人'}});
  fireEvent.click(screen.getByRole('button', {name: /返回.*管理我的報名/}));
  fireEvent.click(await screen.findByRole('button', {name: '＋ 新增家人'}));
  const field = await choose(within(await screen.findByRole('dialog')));
  await waitFor(() => expect(field).toHaveValue('暫存聯絡人'));
  expect(requests.filter(q => q.task === 'draftSave')).toHaveLength(1);
  sessionStorage.clear();
});

it('keeps an unsaved append open unless the applicant agrees to leave', async () => {
  sessionStorage.clear();
  addFamilyFixture();
  const panel = await openFamilyPanel();
  fireEvent.click((await panel.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
  const request = vi.mocked(annualRequest);
  const fallback = request.getMockImplementation()!;
  request.mockImplementation(async (q,...args) => {
    if ((q.command as {task?: string})?.task === 'draftSave') throw {status: 400};
    return fallback(q,...args);
  });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    fireEvent.change(await screen.findByLabelText('聯絡人姓名'), {target: {value: '保留輸入'}});
    const back = screen.getByRole('button', {name: /返回.*管理我的報名/});
    fireEvent.click(back);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('保留輸入');
    fireEvent.click(back);
    expect(await screen.findByText('已報會員')).toBeVisible();
  } finally { confirm.mockRestore(); sessionStorage.clear(); }
});

it('unlocks management when the receipt arrives on refresh before the submit response', async () => {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  const {submit} = start();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof submit>>>();
  submit.mockImplementationOnce(() => pending.promise);
  try {
    fireEvent.click(await screen.findByText('報名'));
    fireEvent.click(await screen.findByLabelText('是'));
    deferPassports();
    acknowledge();
    fireEvent.click(screen.getByText('確認報名'));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    const refresh = timers.mock.calls.find(([, ms]) => Number(ms) >= 60000 && Number(ms) <= 60100)?.[0];
    if (typeof refresh !== 'function') throw Error('missing registration refresh');
    const receipt = {entryId:crypto.randomUUID(), entryVersion:crypto.randomUUID(), state:'confirmed', mode:'live', submittedAt:new Date().toISOString()};
    api.query.mockResolvedValue({rows:[{...event, annualConsent:true, stayEnabled:false, receipt,
      participants:[{subjectId:id, position:1, state:'active', revision:crypto.randomUUID(), choice:'pending', firstTime:true}]}]});
    await advanceDirectory(refresh);
    expect(screen.queryByText('確認報名')).toBeNull();
    const back = screen.getByRole('button', {name: '返回 · 活動列表'});
    expect(back).toBeEnabled();
    await act(async () => pending.resolve(receipt));
    expect(back).toBeEnabled();
    expect(submit).toHaveBeenCalledOnce();
  } finally { timers.mockRestore(); }
});

it('restores the latest signup contact even when returning immediately after a change', async () => {
  sessionStorage.clear();
  addFamilyFixture('signup');
  const {requests} = protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button', {name:'＋ 新增家人'}));
  fireEvent.click((await screen.findAllByRole('button', {name:/同姓名.*帶入/}))[0]);
  const contact = (await screen.findAllByLabelText('聯絡人姓名')).at(-1)!;
  fireEvent.change(contact, {target:{value:'原聯絡人'}});
  await waitFor(() => expect(requests.some(q => q.task === 'draftSave')).toBe(true), {timeout:4500});
  fireEvent.change(contact, {target:{value:'新聯絡人'}});
  fireEvent.click(screen.getByRole('button', {name:'返回 · 活動列表'}));
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByDisplayValue('新聯絡人')).toBeInTheDocument();
  expect(screen.queryByDisplayValue('原聯絡人')).toBeNull();
  expect(requests.filter(q => q.task === 'draftSave')).toHaveLength(2);
  sessionStorage.clear();
}, 10000);

it('warns before leaving a new signup with an applicant photo and keeps it on cancel', async () => {
  start();
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,eventPhotoEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByText('photo without OCR'));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    fireEvent.click(screen.getByRole('button', {name:'返回 · 活動列表'}));
    await waitFor(()=>expect(confirm).toHaveBeenCalledWith(getMessages('zh-Hant').registrations.drafts.leaveBoth));
    expect(await screen.findByRole('button', {name:'預覽'})).toBeVisible();
  } finally { confirm.mockRestore(); }
});

it.each([true,false])('asks only once when returning with a photo (draft saved: %s)', async saved => {
  sessionStorage.clear();
  const {lookup}=addFamilyFixture('signup');
  const fallback=lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body,auth,signal)=>{
    if(body.action==='annual_review')return {...source,guestEnabled:true,eventPhotoEnabled:true};
    return fallback(body,auth,signal);
  });
  if(saved)protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.change(await screen.findByLabelText('聯絡人姓名'), {target:{value:'合成聯絡人'}});
  fireEvent.click(await screen.findByText('photo without OCR'));
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  const d=getMessages('zh-Hant').registrations.drafts;
  try {
    fireEvent.click(screen.getByRole('button',{name:'返回 · 活動列表'}));
    await screen.findByText('報名');
    expect(confirm).toHaveBeenCalledExactlyOnceWith(saved?d.leavePhoto:d.leaveBoth);
  } finally {confirm.mockRestore();sessionStorage.clear();}
});

it('saves and restores only the family stay selection without another edit', async () => {
  sessionStorage.clear();
  addFamilyFixture('signup');
  const {requests} = protectedStore();
  vi.mocked(api.client().me.stay).mockResolvedValue(familyData);
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('與家人同住'));
  fireEvent.click(await screen.findByLabelText(peerB.name));
  await waitFor(() => expect(requests.find(q => q.task === 'draftSave')?.data)
    .toMatchObject({stay:{choice:'family',familySubjects:[peerA.subjectId]}}), {timeout:4500});
  fireEvent.click(screen.getByRole('button', {name:'返回 · 活動列表'}));
  fireEvent.click(await screen.findByText('報名'));
  expect(await screen.findByLabelText(peerA.name)).toBeChecked();
  expect(screen.getByLabelText(peerB.name)).not.toBeChecked();
  sessionStorage.clear();
}, 10000);

it.each(['姓名','聯絡人姓名'])('confirms before linking a spouse with only %s entered', async field => {
  const types = [{typeId:'spouse',rule:'adultOnly',labels:{'zh-Hant':'配偶'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership:true}];
  start(undefined,undefined,undefined,event.form,{revision:crypto.randomUUID(),types});
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId:id}).mockResolvedValueOnce({...source,guestEnabled:true});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家屬/}));
  fireEvent.click(screen.getByText('尚無帳號，繼續代報'));
  fireEvent.change(screen.getAllByLabelText(field)[1], {target:{value:'合成姓名'}});
  const confirm = vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    const link = screen.getByRole('link', {name:'前往會員中心關聯家人'});
    link.addEventListener('click', e => e.preventDefault());
    fireEvent.click(link);
    expect(confirm).toHaveBeenCalledWith(getMessages('zh-Hant').registrations.party.discardSpouse);
    expect(screen.getByDisplayValue('合成姓名')).toBeVisible();
    fireEvent.click(link);
    expect(screen.queryByDisplayValue('合成姓名')).toBeNull();
  } finally { confirm.mockRestore(); }
});

it('checks room status after an append conflict without losing the new person',async()=>{
  const {review,submit}=addFamilyFixture();
  const panel=await openFamilyPanel();
  fireEvent.click((await panel.findAllByRole('button',{name:/同姓名.*帶入/}))[0]);
  await screen.findByLabelText('姓名');
  fireEvent.click(screen.getByLabelText('否'));
  deferPassports();
  acknowledge();
  const stay=vi.mocked(api.client().me.stay);
  stay.mockClear().mockResolvedValue({choice:'office',locked:false,people:1,revision:crypto.randomUUID(),
    pending:{choice:'friends',groupId:crypto.randomUUID()}});
  review.mockRejectedValueOnce({status:409,code:'registration_conflict'});
  const add=screen.getByRole('button',{name:'新增家人'});
  fireEvent.click(add);
  expect(await screen.findByRole('alert')).toHaveTextContent(getMessages('zh-Hant').registrations.familyAdd.stayPending);
  expect(stay).toHaveBeenCalledOnce();
  expect(stay.mock.calls[0][0].stay.action).toBe('status');
  expect(screen.getByLabelText('姓名')).toHaveValue('同姓名');
  expect(submit).not.toHaveBeenCalled();
  stay.mockResolvedValue({choice:'office',locked:false,people:1,revision:crypto.randomUUID()});
  fireEvent.click(add);
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
});

it.each(['different','matching','unreadable','keep','delayed','edit-before-restore'])('checks a restored child document against a new photo (%s)',async mode=>{
  scanFixture.real=true;
  sessionStorage.clear();
  const {lookup, review, submit, page, subjectId} = addFamilyFixture('empty');
  const fallback = lookup.getMockImplementation()!;
  const attachmentVersion = crypto.randomUUID();
  lookup.mockImplementation(async (body, auth, signal) => {
    if (body.action === 'annual_guests') return {subjects: [review.mock.calls.length ? subjectId : crypto.randomUUID()]};
    if (body.action === 'annual_photo_stage') return {attachmentVersion};
    if (body.action === 'annual_review') return {expiresAt: newExpiry(), guestEnabled: true, dependents: [], values: {},
      editable: {mobile: '', gender: '', birthDate: '', email: source.editable.email}, missingFields: ['name', 'phone', 'gender', 'birthday'],
      confirmedContactEnabled: true, eventPhotoEnabled: true, eventPhotoRequired: true};
    return fallback(body, auth, signal);
  });
  const {requests,delay}=protectedStore();
  const panel = await openFamilyPanel();
  fireEvent.click(await panel.findByText('＋ 手動新增'));
  await screen.findByLabelText('姓名');
  fireEvent.change(screen.getByLabelText('姓名'), {target: {value: '合成家人'}});
  await enterDate('生日', '2020-01-01');
  fireEvent.click(screen.getByLabelText('男'));
  fireEvent.click(screen.getByLabelText('否'));

  const partial=Promise.withResolvers<{number:string;expiry:string}>();
  const choose=(n:number)=>{
   const input=document.querySelector('input[type=file]')!;
   const file=new File([Uint8Array.of(255,216,n,255,217)],'sample.jpg',{type:'image/jpeg'});
   scanFixture.scan.mockResolvedValueOnce(n===2&&mode==='delayed'?partial.promise:n===2&&mode==='unreadable'?undefined:{family:'SAMPLE',given:'TEST',expiry:'2033-03-02',nationality:'TW',issuer:'TW',number:n===1||mode==='matching'?'TEST1111':'TEST2222'});
   fireEvent.change(input,{target:{files:[file]}});
  };
  choose(1);
  fireEvent.click(await screen.findByText('傳送辨識'));
  await screen.findByDisplayValue('TEST1111');
  const saved = await waitFor(()=>{
    const draft = requests.find(q=>q.task==='draftSave'&&JSON.stringify(q.data).includes('TEST1111'));
    if (!draft) throw new Error('Waiting for child passport draft save');
    return draft;
  },{timeout:4000});
  page.unmount();
  history.replaceState(null,'',location.pathname);
  const read = Promise.withResolvers<void>();
  delay(read.promise);
  render(directory());
  const panel2=await openFamilyPanel();
  fireEvent.click(await panel2.findByText('＋ 手動新增'));
  // Wait for this saved draft's request, then release its response inside React's act.
  await waitFor(()=>expect(requests).toContainEqual(expect.objectContaining({
    task:'draftLoad',operationId:saved.operationId,stamp:saved.stamp,
  })),{timeout:4000});
  expect(screen.queryByDisplayValue('TEST1111')).toBeNull();
  if(mode==='edit-before-restore') {
    fireEvent.change(screen.getByLabelText('姓名'),{target:{value:'新輸入的姓名'}});
    await act(async()=>read.resolve());
    expect(screen.getByLabelText('姓名')).toHaveValue('新輸入的姓名');
    expect(screen.queryByDisplayValue('TEST1111')).toBeNull();
    expectNoDraftUI();
    sessionStorage.clear();
    return;
  }
  await act(async()=>read.resolve());
  expectRestoredDraftBar();
  expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST1111');
  choose(2);
  fireEvent.click(await screen.findByText('傳送辨識'));
  await waitFor(()=>expect(scanFixture.scan).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST1111');
  acknowledge();
  const add=screen.getByRole('button',{name:'新增家人'});
  const labels=getMessages('zh-Hant').registrations;
  if(mode==='different'||mode==='keep'){
    expect(add).toBeDisabled();
    expect(lookup.mock.calls.some(([q])=>q.action==='annual_photo_stage')).toBe(false);
    fireEvent.click(await screen.findByRole('button',{name:/請核對護照差異/}));
    await waitFor(()=>expect(screen.getByText(labels.applyScan).closest('button')).toHaveFocus());
    fireEvent.click(await screen.findByText(mode==='keep'?labels.confirmKeepScan:labels.applyScan));
    await screen.findByDisplayValue(mode==='keep'?'TEST1111':'TEST2222');
  }else if(mode==='unreadable'||mode==='delayed'){
    expect(add).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:/請確認是同一本護照/}));
    await waitFor(()=>expect(screen.getByLabelText(/我確認.*同一本護照/)).toHaveFocus());
    fireEvent.click(screen.getByLabelText(/我確認.*同一本護照/));
    if(mode==='delayed')await act(async()=>partial.resolve({number:'TEST1111',expiry:'2033-03-02'}));
  }
  await waitFor(()=>expect(add).toBeEnabled());
  fireEvent.click(add);
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(lookup.mock.calls.find(([q])=>q.action==='annual_photo_stage')![0]).toMatchObject({imageBase64:'_9gC_9k',passport:{passportNumber:mode==='different'?'TEST2222':'TEST1111'}});
  sessionStorage.clear();
},18000);

it.each(['only remaining adult', 'immediate', 'pending'])('keeps the invited adult’s result after a receipt refresh (%s)', async mode => {
  const entryId = crypto.randomUUID(), second = crypto.randomUUID(), revision = crypto.randomUUID();
  const groupId = crypto.randomUUID(), code = 'ABCDEFGH234567AB';
  const t = getMessages('zh-Hant').registrations;
  history.replaceState(null, '', '#event-' + event.eventId + '/' + code);
  const office = {choice: 'office', canInvite: true};
  const room = {choice: 'friends', groupId};
  const primary = {subjectId: id, position: 1, revision: crypto.randomUUID(), stay: office,
    state: mode === 'only remaining adult' ? 'canceled' : 'active'};
  const adult = {subjectId: second, position: 2, state: 'active', revision, stay: office};
  function load(updated = false) {
    const changed = mode === 'pending' ? {pendingStay: room} : {stay: {...room, effective: true, canInvite: true}};
    api.query.mockResolvedValue({rows: [{...event, stayEnabled: true,
      receipt: {entryId, state: 'confirmed', mode: 'live', entryVersion: crypto.randomUUID()},
      participants: [primary, updated ? {...adult, ...changed, revision: crypto.randomUUID()} : adult],
    }]});
  }
  load();
  const person = vi.fn(async () => {load(true); return {};});
  const stay = vi.fn(async ({stay}) => stay.action === 'preview' ? {groupId, people: 1,previewRevision}
    : stay.action === 'family' ? familyData : {revision: crypto.randomUUID(), choice: 'office', locked: false});
  api.client.mockReturnValue({me: {query: api.query, stay, person}});
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_people') return {people: (body.subjects as string[]).map(subjectId =>
      ({subjectId, name: subjectId === second ? '乙' : '甲'}))};
    throw Error();
  });
  render(directory());
  if (mode !== 'only remaining adult') fireEvent.click(await screen.findByRole('radio', {name: /2 · 乙/}));
  expect(await screen.findByLabelText(t.party.code)).toHaveValue(code);
  const button = (name: string) => screen.getByRole('button', {name});
  await waitFor(() => expect(button(t.party.join)).toBeEnabled());
  fireEvent.click(button(t.party.join));
  await waitFor(() => expect(button(t.party.requestStay)).toBeEnabled());
  expect(person).not.toHaveBeenCalled();
  fireEvent.click(button(t.party.requestStay));
  await waitFor(() => expect(person).toHaveBeenCalledWith({entryId, eventId: event.eventId, person: {
    action: 'stay', subjectId: second, revision, choice: 'friends', code, previewRevision,
  }}, expect.any(AbortSignal)));
  expect(await screen.findByText(mode === 'pending' ? t.party.stayPending : t.party.alreadyJoined)).toBeVisible();
  expect(screen.getByText(t.originalEntry)).toBeVisible();
  expect(screen.queryByLabelText(t.party.code)).toBeNull();
  expect(screen.queryByRole('button', {name: t.party.requestStay})).toBeNull();
  if(mode==='immediate'){
    fireEvent.click(button(t.reviewStayFor.replace('{position}','1')));
    expect(await screen.findByLabelText(t.party.code)).toHaveValue(code);
    expect(button(t.party.requestStay)).toBeDisabled();
  }else expect(screen.queryByRole('button',{name:t.room.choose})).toBeNull();
  expect(person).toHaveBeenCalledOnce();
  expect(stay.mock.calls.every(([q]) => ['status', 'preview'].includes(q.stay.action))).toBe(true);
});

it('renews an expired signup draft on return and restores the unchanged contact', async () => {
  sessionStorage.clear();
  addFamilyFixture('signup');
  const {requests} = protectedStore();
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button', {name:'＋ 新增家人'}));
  fireEvent.click((await screen.findAllByRole('button', {name:/同姓名.*帶入/}))[0]);
  fireEvent.change((await screen.findAllByLabelText('聯絡人姓名')).at(-1)!, {target:{value:'示範聯絡人'}});
  const saves = () => requests.filter(q => q.task === 'draftSave');
  await waitFor(() => expect(saves()).toHaveLength(1), {timeout:4500});
  const clock = vi.spyOn(Date,'now').mockReturnValue(Date.now() + 20 * 60_000 + 1);
  const confirm = vi.spyOn(window,'confirm').mockReturnValue(false);
  try {
    fireEvent.click(screen.getByRole('button', {name:'返回 · 活動列表'}));
    fireEvent.click(await screen.findByText('報名'));
    expect(saves()).toHaveLength(2);
    expect(saves()[1].operationId).not.toBe(saves()[0].operationId);
    expect(await screen.findByDisplayValue('示範聯絡人')).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  } finally { clock.mockRestore(); confirm.mockRestore(); sessionStorage.clear(); }
}, 10000);

it('preserves manual passport input when toggling reuse and submits only the chosen member version', async () => {
  sessionStorage.clear();
  const entryId = crypto.randomUUID(), travelVersion = crypto.randomUUID(), revision = crypto.randomUUID();
  const participants = [{subjectId:id,position:1,state:'active',choice:'office',revision}];
  const receipt = {entryId,mode:'live',state:'confirmed',entryVersion:crypto.randomUUID()};
  api.query.mockResolvedValue({rows:[{...event,...sharedDates,mode:'live',phase:'open',receipt,participants,ticketFollowUp:true}]});
  api.client.mockReturnValue({me:{query:api.query,person:vi.fn()}});
  api.group.mockResolvedValue({joined:false});
  const calls = vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId:id};
    if (body.action === 'annual_people') return {people:[{subjectId:id,name:'合成0',kind:'self'}]};
    if (body.action === 'annual_household') return {items:[],linked:[],open:true,registered:true,supported:true};
    if (body.action === 'annual_ticket_status') return {entryId,revision,state:'missing',travelVersion,until:'2099-02-15T16:00:00Z'};
    if (body.action === 'annual_ticket_amend') return {entryId,revision:crypto.randomUUID(),state:'review'};
    throw Error();
  });
  const {requests} = protectedStore();
  const labels = getMessages('zh-Hant').registrations;
  render(directory());
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button', {name:'補件 · 合成0 · 護照'}));
  fireEvent.change(await screen.findByLabelText('護照號碼'), {target:{value:'TEST1234'}});
  const use = screen.getByText(new RegExp(labels.usePassport));
  const confirm = vi.spyOn(window,'confirm').mockReturnValue(false);
  try {
    fireEvent.click(use);
    expect(screen.queryByLabelText('護照號碼')).toBeNull();
    await waitFor(() => expect(requests.some(q => q.task === 'draftSave')).toBe(true), {timeout:4000});
    const data = requests.find(q => q.task === 'draftSave')?.data;
    expect(data).toMatchObject({values:{ticket:{passport:{passportNumber:'TEST1234'}}}});
    expect(data).not.toHaveProperty('values.ticket.useSaved');
    fireEvent.click(use);
    expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST1234');
    const save = screen.getByRole('button', {name:labels.emergency.save});
    expect(save).toBeDisabled();
    fireEvent.click(use);
    expect(requests.some(q => q.task === 'draftDrop')).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(requests.some(q => q.task === 'draftDrop')).toBe(true));
    expect(calls.mock.calls.map(([q]) => q).filter(q => q.action === 'annual_ticket_amend' || q.action === 'annual_ticket_manual')).toEqual([
      {action:'annual_ticket_amend',eventId:event.eventId,entryId,revision,subjectId:id,travelVersion,delegateToOffice:true},
    ]);
  } finally { confirm.mockRestore(); sessionStorage.clear(); }
}, 10000);


it('saves and reads back a self birthday correction across the age boundary without a care task', async () => {
  const {participants, entryId} = participantFixture(['active']);
  const subjectId = participants[0].subjectId;
  const basicVersion = crypto.randomUUID();
  const basic = {registrationName:'合成會員', mobile:'+886912345678', gender:'male', birthDate:'1990-01-01', needs:''};
  const request = vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId: id};
    if (body.action === 'annual_basic_update') {
      basic.birthDate = '2020-01-01'; return {saved: true};
    }
    if (body.action === 'annual_people') return {people: [{subjectId, kind:'self', name:'合成會員', basic:{...basic}, basicVersion,
      basicUntil:'2099-01-01T00:00:00Z'}]};
    throw Error();
  });
  const t = getMessages('zh-Hant').registrations;
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('button', {name:'修改 · 合成會員 · 基本資料'}));
  await userEvent.type(dateSegments('生日').find(segment => segment.dataset.type === 'year')!, '2020');
  expect(screen.queryByText(t.careReview)).toBeNull();
  expect(screen.getByRole('button', {name:'儲存'})).toBeEnabled();
  fireEvent.click(screen.getByRole('button', {name:'儲存'}));
  await screen.findByText(t.originalEntry, {}, {timeout: 10_000});
  expect(screen.getByText('2020-01-01')).toBeVisible();
  expect(screen.queryByText(t.careReview)).toBeNull();
  expect(request.mock.calls.find(([body])=>body.action==='annual_basic_update')?.[0]).toMatchObject({
    entryId, subjectId, participantId:subjectId, basicVersion, basic:{birthDate:'2020-01-01'},
  });
}, 30_000);


it.each([['child','2020-01-01','1990-01-01'], ['elder','1990-01-01','2020-01-01']] as const)(
  'shows a care review preview when a registered %s changes age classification', (kind, birthDate, corrected) => {
    const t = getMessages('zh-Hant').registrations;
    const basic = {registrationName:'合成家屬', mobile:'+886912345678', gender:'male', birthDate, needs:''};
    const person = {subjectId:crypto.randomUUID(), kind, name:basic.registrationName, basic};
    const {rerender} = render(<ReceiptBasic labels={t} person={person} value={{...basic,email:''}} editing change={vi.fn()} />);
    expect(screen.queryByText(t.careReview)).toBeNull();
    rerender(<ReceiptBasic labels={t} person={person} value={{...basic,email:'',birthDate:corrected}} editing change={vi.fn()} />);
    expect(screen.getByText(t.careReview)).toBeVisible();
    rerender(<ReceiptBasic labels={t} person={{...person,careReview:true,basic:{...basic,birthDate:corrected}}}
      value={{...basic,email:'',birthDate:corrected}} editing={false} change={vi.fn()} />);
    expect(screen.getByText(t.careReview)).toBeVisible();
  },
);

it.each(['missing','match','other','offline','reconnected'])('checks a delayed receipt in place and never resends the photo (%s)', async mode => {
  sessionStorage.clear();
  const {submit}=start();
  submit.mockImplementationOnce(async () => {
    if(mode==='reconnected')api.query.mockRejectedValueOnce(Error('offline'));
    throw {status:409,code:'registration_conflict'};
  });
  const request=vi.mocked(annualRequest);
  const prior=request.getMockImplementation()!;
  request.mockImplementation(async(body,...rest)=>{
    if(body.action==='annual_review')return {...source,confirmedContactEnabled:true,eventPhotoEnabled:true,eventPhotoRequired:true};
    if(body.action==='annual_photo_stage')return {attachmentVersion:crypto.randomUUID()};
    if(body.action==='annual_result')return {profileSyncStatus:'pending'};
    return prior(body,...rest);
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('是'));
  fireEvent.click(screen.getByText('scan'));
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  const check=await screen.findByRole('button',{name:'查詢這次報名'});
  const lookup=Promise.withResolvers<{rows:unknown[]}>();
  api.query.mockClear().mockImplementationOnce(()=>lookup.promise);
  fireEvent.click(check);
  fireEvent.click(check);
  expect(api.query).toHaveBeenCalledOnce();
  const receipt={entryId:crypto.randomUUID(),mode:'live',state:'pending'};
  if(mode==='offline')lookup.reject(Error('offline'));
  else lookup.resolve({rows:[mode==='missing'||mode==='reconnected'?{...event,annualConsent:true}:{...event,receipt,
    annualOperationId:mode==='match'?submit.mock.calls[0][0].operationId:crypto.randomUUID(),
    participants:[{subjectId:id,position:1,state:'active'}]}]});
  if(mode==='match')expect(await screen.findByText('報名已送出')).toBeVisible();
  else if(mode==='other')expect(await screen.findByText(getMessages('zh-Hant').registrations.checkParty)).toBeVisible();
  else {
    expect(await screen.findByText(mode!=='offline'?'尚未查到這次報名，請保留此頁。':'暫時無法查詢，請稍後再查。')).toBeVisible();
    expect(screen.getByRole('button',{name:'預覽'})).toBeVisible();
    expect(screen.getByRole('button',{name:'確認報名'})).toBeDisabled();
    expect(screen.getByRole('button',{name:'查詢這次報名'})).toBeEnabled();
  }
  expect(request.mock.calls.filter(([q])=>q.action==='annual_result')).toHaveLength(mode==='match'?1:0);
  expect(request.mock.calls.filter(([q])=>q.action==='annual_photo_stage')).toHaveLength(1);
  expect(request.mock.calls.filter(([q])=>q.action==='annual_authorize')).toHaveLength(1);
  expect(submit).toHaveBeenCalledOnce();
  sessionStorage.clear();
});

it.each(['same subject', 'revoked', 'expired'])('resumes only a confirmed append draft for the selected same-name guest (%s)', async mode => {
  sessionStorage.clear();
  const {review, submit, second} = addFamilyFixture();
  const {requests, fail} = protectedStore();
  const t = getMessages('zh-Hant').registrations;
  try {
    const panel = await openFamilyPanel();
    fireEvent.click((await panel.findAllByRole('button', {name: /同姓名.*帶入/}))[1]);
    fireEvent.change(await screen.findByLabelText('聯絡人姓名'), {target: {value: '原聯絡人'}});
    fireEvent.click(screen.getByRole('button', {name: /返回.*管理我的報名/}));
    const resume = await screen.findByRole('button', {name: t.continueAppendFor.replace('{position}', '2')});
    expect(requests.find(q => q.task === 'draftSave')?.data).toMatchObject({inputs: [{}, {subjectId: second}]});
    expect(JSON.stringify(sessionStorage)).not.toMatch(/原聯絡人|同姓名/);
    if (mode === 'expired') {
      const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1200001);
      try {
        fireEvent(document, new Event('visibilitychange'));
        await waitFor(() => expect(resume).not.toBeInTheDocument());
        expect(requests.some(q => q.task === 'draftLoad')).toBe(false);
      } finally { now.mockRestore(); }
      return;
    }
    if (mode === 'revoked') fail(403);
    fireEvent.click(resume);
    await waitFor(() => expect(requests.some(q => q.task === 'draftLoad')).toBe(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    if (mode === 'revoked') {
      await waitFor(() => expect(requests.some(q => q.task === 'draftDrop')).toBe(true));
      expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('');
    } else {
      expect(await screen.findByDisplayValue('原聯絡人')).toBeVisible();
      expectRestoredDraftBar();
    }
    expect(review).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  } finally { sessionStorage.clear(); }
});
it('offers all family paths even when there are no saved choices', async () => {
  const {lookup, page, review, submit} = addFamilyFixture('signup');
  const fallback = lookup.getMockImplementation()!;
  lookup.mockImplementation(async (body, auth, signal) => body.action === 'annual_review'
    ? {...source, guestEnabled: true, dependents: []}
    : fallback(body, auth, signal));
  fireEvent.click(await screen.findByText('報名'));
  const add = await screen.findByRole('button', {name: '＋ 新增家人'});
  await waitFor(() => expect(add).toHaveAttribute('aria-haspopup','dialog'));
  const phone = screen.getByLabelText('聯絡人電話');
  expect(fireEvent.mouseDown(add)).toBe(true);
  act(() => phone.focus());
  fireEvent.change(phone, {target: {value: '+886912345678'}});
  expect(fireEvent.mouseDown(add)).toBe(false);
  fireEvent.click(add);
  fireEvent.click(await screen.findByText('＋ 手動新增'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(page.container.querySelectorAll('[data-annual-person]')).toHaveLength(2);
  expect(screen.queryByRole('region', {name: '送出前核對'})).toBeNull();
  expect(screen.getByRole('checkbox', {name: /我已閱讀並同意/})).not.toBeChecked();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it('keeps signup positions for same-name emergency targets and copies the latest contact only to a blank person', async () => {
  const {page, review, submit} = addFamilyFixture('signup');
  fireEvent.click(await screen.findByText('報名'));
  await screen.findByLabelText('聯絡人姓名');
  fillEmergency();
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByRole('button', {name: '＋ 新增家人'}));
    fireEvent.click((await screen.findAllByRole('button', {name: /同姓名.*帶入/}))[0]);
  }
  const cards = Array.from(page.container.querySelectorAll<HTMLElement>('[data-annual-person]'), card => within(card));
  const picker = screen.getByRole('button', {name: /套用我的緊急聯絡人/});
  fireEvent.click(picker);
  fireEvent.click(screen.getByRole('checkbox', {name: '3 · 同姓名'}));
  fireEvent.click(picker);
  fireEvent.click(picker);
  expect(screen.getByRole('checkbox', {name: '3 · 同姓名'})).not.toBeChecked();
  expect(screen.getByRole('checkbox', {name: '2 · 同姓名'})).not.toBeChecked();
  fireEvent.change(cards[1].getByLabelText('聯絡人姓名'), {target: {value: '保留原值'}});
  expect(picker).not.toBeInTheDocument();
  fireEvent.change(cards[0].getByLabelText('聯絡人電話'), {target: {value: '+886 912 345 678'}});
  const apply = cards[2].getByRole('button', {name: '套用主報名人的緊急聯絡人至 3 · 同姓名'});
  fireEvent.click(apply);
  expect(cards[2].getByLabelText('聯絡人姓名')).toHaveValue('合成聯絡人0');
  expect((cards[2].getByLabelText('聯絡人電話') as HTMLInputElement).value.replace(/\D/g, '')).toMatch(/912345678$/);
  expect(cards[1].getByLabelText('聯絡人姓名')).toHaveValue('保留原值');
  expect(cards[1].getByLabelText('聯絡人電話')).toHaveValue('');
  expect(screen.queryByRole('region', {name: '送出前核對'})).toBeNull();
  expect(review).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});


it.each([false, true])('uses Account passport completeness instead of legacy issuance on purchased registration (locked=%s)', async locked => {
  const {participants} = participantFixture(['active'], {ticketProgress:'purchased'});
  const person = {subjectId:participants[0].subjectId, kind:'self', name:'合成姓名', ticketProgress:'purchased', identityLocked:locked,
    canEditRegistrationPassport:!locked, passportMode:'event', canEditEventPassport:!locked,
    passportUntil:'2099-01-01T00:00:00Z', passportStatus:locked?'provided':'missing', basicVersion:crypto.randomUUID(),
    basic:{registrationName:'合成姓名', gender:'other', birthDate:'1991-01-02', mobile:'+886912345678', needs:''},
    canEditEmergency:true, emergencyVersion:crypto.randomUUID(), emergencyContact:{name:'範例', phone:'+886911111111'}};
  vi.mocked(annualRequest).mockImplementation(async b => b.action === 'annual_self' ? {subjectId:id} : {people:[person]});
  fireEvent.click(await screen.findByText('管理'));
  expect(await screen.findByText('機票已完成登記')).toBeVisible();
  await screen.findByRole('region', {name:'合成姓名 · 基本資料'});
  expect(!!screen.queryByRole('button', {name:'修改 · 合成姓名 · 基本資料'})).toBe(!locked);
  expect(screen.queryByText('已出票')).toBeNull();
  expect(screen.getByRole('button', {name:'更正 · 合成姓名 · 緊急聯絡人'})).toBeEnabled();
});


it('reloads Account permissions when the ticket registration progress changes while open', async () => {
  const {AnnualPeople} = await import('./AnnualPeople');
  const props = {
    auth: {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()},
    locale: 'zh-Hant' as const,
    labels: getMessages('zh-Hant').registrations,
    row: event as unknown as React.ComponentProps<typeof AnnualPeople>['row'],
    entryId: crypto.randomUUID(), api: {} as React.ComponentProps<typeof AnnualPeople>['api'], refresh: vi.fn(),
  };
  const member = {subjectId:id, state:'active' as const, choice:'independent' as const, firstTime:true};
  const basic = {registrationName:'合成會員', mobile:'+886912345678', gender:'male', birthDate:'1990-01-01', needs:''};
  let purchased = false;
  vi.mocked(annualRequest).mockImplementation(async b => b.action === 'annual_self' ? {subjectId:id} : {
    people:[{subjectId:id,name:'合成會員',basicVersion:crypto.randomUUID(),basic,
      ticketProgress:purchased?'purchased':'pending',identityLocked:purchased,canEditRegistrationPassport:!purchased,canEditEmergency:true}],
  });
  const {rerender} = render(<AnnualPeople {...props} members={[{...member,ticketProgress:'pending'}]} resume={0}/>);
  await screen.findByRole('button',{name:'修改 · 合成會員 · 基本資料'});
  purchased = true;
  rerender(<AnnualPeople {...props} members={[{...member,ticketProgress:'purchased'}]} resume={0}/>);
  await waitFor(()=>expect(vi.mocked(annualRequest).mock.calls.filter(([b])=>b.action==='annual_people')).toHaveLength(2));
  expect(await screen.findByText('機票已完成登記')).toBeVisible();
  expect(screen.queryByRole('button',{name:'修改 · 合成會員 · 基本資料'})).toBeNull();
  expect(screen.getByRole('button',{name:'補填 · 合成會員 · 緊急聯絡人'})).toBeEnabled();
});

async function stayTab(){
  const tab=await screen.findByRole('tab',{name:'住宿'});
  fireEvent.click(tab);
  return tab;
}
function registrationTab(){
  fireEvent.click(screen.getByRole('tab',{name:'報名'}));
}
it('keeps signup and lodging in one form without tabs or implicit submission from the invitation code', async()=>{
  const {submit}=start(undefined,vi.fn().mockResolvedValue(familyData));
  fireEvent.click(await screen.findByText('報名'));
  const passport=await screen.findByLabelText('護照號碼');
  expect(screen.queryByRole('tablist')).toBeNull();
  expect(screen.queryByRole('tabpanel')).toBeNull();
  fireEvent.change(passport,{target:{value:'DRAFT'}});
  fireEvent.click(await screen.findByLabelText('自行找同住人'));
  fireEvent.click(screen.getByLabelText('我有邀請碼'));
  const code=screen.getByLabelText('同房邀請碼');
  fireEvent.change(code,{target:{value:'TEST'}});
  expect(fireEvent.keyDown(code,{key:'Enter'})).toBe(false);
  expect(code.closest('form')).toBe(passport.closest('form'));
  expect(screen.getByRole('button',{name:'確認報名'})).toBeVisible();
  expect(screen.queryByRole('button',{name:'回到報名'})).toBeNull();
  expect(passport).toBeVisible();
  expect(passport).toHaveValue('DRAFT');
  expect(code).toBeVisible();
  expect(code).toHaveValue('TEST');
  expect(submit).not.toHaveBeenCalled();
});
it('retains a draft on the actual lodging panel when revisiting registration',async()=>{
  const {person}=stayEntry('personal');
  fireEvent.click(await screen.findByText('管理'));
  expect(screen.queryByRole('button',{name:'修改 · 合成0 · 住宿安排'})).toBeNull();
  await stayTab();
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成0 · 住宿安排'}));
  fireEvent.click(screen.getByLabelText('由辦公室安排'));
  registrationTab();
  expect(screen.queryByRole('button',{name:'送出申請'})).toBeNull();
  await stayTab();
  expect(screen.getByLabelText('由辦公室安排')).toBeChecked();
  expect(screen.getByRole('button',{name:'送出申請'})).toBeEnabled();
  expect(person).not.toHaveBeenCalled();
});

it('uses the same family picker to check for an account before adding a guest without losing an applicant draft',async()=>{
  const {submit}=addFamilyFixture('signup');
  fireEvent.click(await screen.findByText('報名'));
  const passport=await screen.findByLabelText('護照號碼');
  fireEvent.change(passport,{target:{value:'SYNTHETIC'}});
  fireEvent.click(await screen.findByRole('button',{name:'＋ 新增家人'}));
  fireEvent.click(await screen.findByRole('button',{name:'不確定是否有帳號'}));
  expect(await screen.findByRole('searchbox')).toBeVisible();
  expect(screen.getByText('查不到不代表對方沒有帳號。你可以先完成自己的報名。')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'無會員帳號'}));
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.getByText('＋ 手動新增')).toBeVisible();
  expect(passport).toHaveValue('SYNTHETIC');
  expect(submit).not.toHaveBeenCalled();
});
it('allows a first applicant to opt out of inherited lodging only when authorized',async()=>{
  const stay=vi.fn().mockResolvedValue({...familyData,familyLocked:true,canLeaveFamily:true,suggestFamily:true});
  const {submit}=start(undefined,stay);
  fireEvent.click(await screen.findByText('報名'));
  await waitFor(()=>expect(screen.getByLabelText('與家人同住')).toBeChecked());
  fireEvent.click(screen.getByLabelText('由辦公室安排'));
  expect(screen.getByText(/本屆不再自動加入家人的同房組/)).toBeVisible();
  fireEvent.click(screen.getByLabelText('是'));
  deferPassports();
  acknowledge();
  fireEvent.click(screen.getByText('確認報名'));
  await waitFor(()=>expect(submit).toHaveBeenCalledOnce());
  expect(submit.mock.calls[0][0].stay).toEqual({choice:'office',leaveFamily:true});
});
it('allows a qualified applicant to leave an inherited group in one request without changing another adult',async()=>{
  const {stay,person}=stayEntry('inherited');
  const revision=crypto.randomUUID();
  const current={revision,choice:'family',familyLocked:true,canLeaveFamily:true,locked:false,people:3,familyHostName:'合成發起人',familySubjects:[],groupId:crypto.randomUUID()};
  stay.mockImplementation(async({stay})=>stay.action==='family' ? {...familyData,familyLocked:true,canLeaveFamily:true} :
    stay.action==='change' ? {...current,revision:crypto.randomUUID(),pending:{choice:'office'}} : current);
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成0 · 住宿安排'}));
  await waitFor(()=>expect(screen.getByLabelText('由辦公室安排')).toBeEnabled());
  fireEvent.click(screen.getByLabelText('由辦公室安排'));
  expect(within(screen.getByRole('tabpanel')).getByText(/本屆不再自動加入家人的同房組/)).toBeVisible();
  expect(screen.queryByText(getMessages('zh-Hant').registrations.party.moveWarning)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'送出申請'}));
  await waitFor(()=>expect(stay.mock.calls.filter(([q])=>q.stay.action==='change').map(([q])=>q.stay))
    .toEqual([{action:'change',revision,choice:'office',leaveFamily:true}]));
  expect(person).not.toHaveBeenCalled();
});

it.each([true,false])('preserves the organizer’s family list and honors explicit exit permission (%s)',async enabled=>{
  const {stay}=stayEntry('owner',false,enabled);
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  fireEvent.click(await screen.findByRole('button',{name:'修改 · 合成0 · 住宿安排'}));
  expect(await screen.findByLabelText(peerA.name)).toBeChecked();
  const office=screen.getByLabelText('由辦公室安排');
  if (!enabled) {
    expect(office).toBeDisabled();
    expect(screen.getByLabelText('自行找同住人')).toBeDisabled();
    return;
  }
  fireEvent.click(office);
  expect(within(screen.getByRole('tabpanel')).getByText(/本屆不再自動加入家人的同房組/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'送出申請'}));
  await waitFor(()=>expect(stay.mock.calls.some(([q])=>q.stay.action==='change' && q.stay.leaveFamily)).toBe(true));
});
it('keeps a typed spouse while checking an uncertain account in the annual family picker', async()=>{
  const types=[{typeId:'spouse',rule:'adultOnly',labels:{'zh-Hant':'配偶'},enabled:true,sortOrder:0,maxPerEntry:1,remindMembership:true}];
  api.query.mockResolvedValueOnce({rows:[{...event,...sharedDates,annualConsent:true,guestPolicy:{revision:crypto.randomUUID(),types}}]});
  start();
  vi.mocked(annualRequest).mockImplementation(async b=>{
    if (b.action==='annual_self') return {subjectId:id};
    if (b.action==='annual_household')return {items:[],linked:[],open:true,registered:false,supported:true};
    return {...source,guestEnabled:true};
  });
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByRole('button',{name:/新增家人/}));
  fireEvent.click(await screen.findByText('＋ 手動新增'));
  fireEvent.click(screen.getByText('尚無帳號，繼續代報'));
  const field=screen.getAllByLabelText('姓名').at(-1)!;
  fireEvent.change(field,{target:{value:'測試 配偶甲'}});
  fireEvent.click(screen.getByRole('button',{name:/不確定是否有帳號/}));
  expect(await screen.findByRole('searchbox')).toBeVisible();
  expect(field).toHaveValue('測試 配偶甲');
  expect(screen.queryByRole('tab',{name:'住宿'})).toBeNull();
});
it.each(['', '2020-01-01'])('requires a known adult birthday before offering first-signup family exit (%s)', async birthDate=>{
  const stay=vi.fn().mockResolvedValue({...familyData,familyLocked:true,canLeaveFamily:true,suggestFamily:true});
  start(undefined,stay);
  const fallback=vi.mocked(annualRequest).getMockImplementation()!;
  vi.mocked(annualRequest).mockImplementation((b,auth,signal)=>b.action==='annual_review'
    ? Promise.resolve({...source,editable:{...source.editable,birthDate}}):fallback(b,auth,signal));
  fireEvent.click(await screen.findByText('報名'));
  await waitFor(()=>expect(screen.getByLabelText('與家人同住')).toBeChecked());
  expect(screen.getByLabelText('由辦公室安排')).toBeDisabled();
});
it('does not restart an in-flight passport scan, stage photos or renew withdrawn consent when changing lodging',async()=>{
  scanFixture.real=true;
  const {submit}=start(undefined,vi.fn().mockResolvedValue(familyData));
  const fallback=vi.mocked(annualRequest).getMockImplementation()!;
  const request=vi.mocked(annualRequest).mockImplementation(async(body,auth,signal)=>{
    if (body.action==='annual_review') return {...source,eventPhotoEnabled:true,eventPhotoRequired:true};
    return fallback(body,auth,signal);
  });
  const result=Promise.withResolvers<{number:string}>();
  scanFixture.scan.mockResolvedValueOnce(result.promise);
  fireEvent.click(await screen.findByText('報名'));
  await screen.findByLabelText('護照號碼');
  const consent=screen.getByRole('checkbox',{name:/我已閱讀並同意/});
  fireEvent.click(consent);
  fireEvent.click(consent);
  const input=document.querySelector('input[type=file]')!;
  const file=new File([Uint8Array.of(255,216,1,255,217)],'sample.jpg',{type:'image/jpeg'});
  fireEvent.change(input,{target:{files:[file]}});
  fireEvent.click(await screen.findByText('傳送辨識'));
  await waitFor(()=>expect(scanFixture.scan).toHaveBeenCalledOnce());
  expect(document.querySelector('[data-passport-fields] [aria-invalid=true]')).toBeNull();
  const next = new RegExp('請先填寫.*護照姓氏');
  expect(screen.queryByRole('button',{name:next})).toBeNull();
  fireEvent.click(screen.getByLabelText('自行找同住人'));
  await act(async()=>result.resolve({number:'TEST1111'}));
  expect(await screen.findByDisplayValue('TEST1111')).toBeVisible();
  expect(document.querySelector('[data-passport-fields] [aria-invalid=true]')).toBeNull();
  fireEvent.click(await screen.findByRole('button',{name:next}));
  expect(screen.getByLabelText(surname)).toHaveFocus();
  expect(screen.getByLabelText('護照號碼')).not.toHaveAttribute('aria-invalid','true');
  expect(scanFixture.scan).toHaveBeenCalledOnce();
  expect(consent).not.toBeChecked();
  expect(request.mock.calls.some(([q])=>q.action==='annual_photo_stage')).toBe(false);
  expect(submit).not.toHaveBeenCalled();
});
it('shows only the effective lodging count on registration, and opens the correct room without extra status reads',async()=>{
  const {stay}=sharedFixture(1,2,false,false,false,true);
  fireEvent.click(await screen.findByText('管理'));
  const view=await screen.findByRole('button',{name:/同住意願 3 人.*查看住宿/});
  const reads=()=>stay.mock.calls.filter(([q])=>q.stay.action==='status').length;
  expect(reads()).toBe(1);
  fireEvent.click(view);
  expect(screen.getByRole('tab',{name:'住宿',selected:true})).toBeVisible();
  expect(await screen.findByText(/另 1 人（姓名未顯示）/)).toBeVisible();
  expect(reads()).toBe(1);
});
it('keeps a first signup family invitation in memory only, including an explicit switch to friends',async()=>{
  const code='ABCDEFGHIJKLMNO2';
  const prefix='#event-'+event.eventId;
  history.replaceState(null,'',prefix+'/'+code);
  const stay=vi.fn().mockResolvedValue({...familyData,familyLocked:true,canLeaveFamily:true,suggestFamily:true});
  const {submit}=start(undefined,stay);
  fireEvent.click(await screen.findByText('開始報名'));
  const useInvite=await screen.findByRole('button',{name:'本人改用此邀請'});
  expect(location.hash).toBe(prefix);
  expect(screen.getByLabelText('與家人同住')).toBeChecked();
  expect(screen.queryByLabelText('同房邀請碼')).toBeNull();
  fireEvent.click(useInvite);
  expect(screen.getByLabelText('同房邀請碼')).toHaveValue(code);
  fireEvent.click(screen.getByLabelText('與家人同住'));
  fireEvent.click(screen.getByLabelText('自行找同住人'));
  expect(screen.getByLabelText('同房邀請碼')).toHaveValue(code);
  expect(stay.mock.calls.every(([q])=>q.stay.action==='family')).toBe(true);
  expect(submit).not.toHaveBeenCalled();
});

it('opens the deadline details on the visible lodging panel without moving to a hidden receipt',async()=>{
  addFamilyFixture();
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  const dates=screen.getByRole('button',{name:'截止日期（台灣時間）'});
  fireEvent.click(dates);
  expect(dates).toHaveAttribute('aria-expanded','true');
  expect(within(dates.closest('header')!).getByText('2099/01/31')).toBeVisible();
  expect(screen.getByRole('tab',{name:'住宿',selected:true})).toBeVisible();
});

it.each(['review','submit'] as const)('requires a fresh preview of the same code after a first signup conflict at %s', async phase => {
  const code = 'ABCDEFGHIJKLMN24';
  const groupId = crypto.randomUUID();
  const nextRevision = crypto.randomUUID();
  const preview = vi.fn().mockResolvedValueOnce({groupId,people:1,previewRevision})
    .mockResolvedValue({groupId,people:2,previewRevision:nextRevision});
  const stay = vi.fn(async ({stay}) => stay.action === 'family' ? familyData : preview(stay));
  const {review,submit} = start(undefined,stay);
  const rejected = phase === 'review' ? review : submit;
  rejected.mockRejectedValueOnce({status:409,code:'registration_conflict'});
  fireEvent.click(await screen.findByText('報名'));
  fireEvent.click(await screen.findByLabelText('否'));
  deferPassports();
  acknowledge();
  const confirm = screen.getByRole('button',{name:'確認報名'});
  fireEvent.click(await screen.findByLabelText('自行找同住人'));
  fireEvent.click(screen.getByLabelText('我有邀請碼'));
  fireEvent.change(screen.getByLabelText('同房邀請碼'),{target:{value:code}});
  fireEvent.click(screen.getByText('確認邀請碼'));
  await screen.findByText(/同房組目前有 1 人/);
  fireEvent.click(confirm);
  const messages = getMessages('zh-Hant').registrations;
  await screen.findByText(phase === 'review' ? messages.stayChanged : messages.submitConflict);
  fireEvent.click(screen.getByRole('checkbox',{name:/我已閱讀並同意/}));
  expect(confirm).toBeDisabled();
  expect(screen.getByLabelText('同房邀請碼')).toHaveValue(code);
  expect(screen.queryByText(/同房組目前有 1 人/)).toBeNull();
  fireEvent.click(screen.getByText('確認邀請碼'));
  await screen.findByText(/同房組目前有 2 人/);
  expect(preview).toHaveBeenLastCalledWith({action:'preview',code});
  expect(submit).toHaveBeenCalledTimes(phase === 'review' ? 0 : 1);
  fireEvent.click(confirm);
  expect(await screen.findByText('報名已送出')).toBeVisible();
  expect(rejected.mock.calls.map(([body])=>body.stay.previewRevision)).toEqual([previewRevision,nextRevision]);
});

it('hides the registration count when lodging status and roster disagree on the choice', async () => {
  const {stay}=sharedFixture(1,2,false,false,false,true);
  const read=stay.getMockImplementation()!;
  stay.mockImplementation(async request=>({...await read(request),choice:'family'}));
  fireEvent.click(await screen.findByText('管理'));
  await stayTab();
  expect(await screen.findByText(getMessages('zh-Hant').registrations.room.refresh)).toBeVisible();
  registrationTab();
  expect(screen.getByRole('button',{name:/查看住宿/})).not.toHaveTextContent('同住意願 3 人');
});

it('refreshes Account details on the open receipt even when Operations returns the same version', async () => {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  const receipt = {entryId:crypto.randomUUID(),mode:'live',entryVersion:crypto.randomUUID(),state:'confirmed'};
  const participant = {subjectId:id,revision:crypto.randomUUID(),position:1,state:'active',choice:'independent'};
  api.query.mockResolvedValue({rows:[{...event,mode:'live',phase:'open',receipt,participants:[participant]}]});
  api.client.mockReturnValue({me:{query:api.query}});
  api.group.mockResolvedValue({joined:false});
  let name = '合成原名';
  const read = vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId:id};
    if (body.action === 'annual_people') return {people:[{subjectId:id,kind:'self',name}]};
    throw Error();
  });
  try {
    render(directory());
    fireEvent.click(await screen.findByText('管理'));
    const heading = await screen.findByText(name,{selector:'h3'});
    const timer = timers.mock.calls.find(([,ms])=>Number(ms)>=60000 && Number(ms)<=60100)?.[0];
    if (typeof timer !== 'function') throw Error('missing foreground check');
    name = '合成更正';
    await advanceDirectory(timer);
    expect(heading).toHaveTextContent(name);
    expect(heading.isConnected).toBe(true);
    expect(read.mock.calls.filter(([b])=>b.action==='annual_people')).toHaveLength(2);
  } finally { timers.mockRestore(); }
});

it.each([['read',503],['read',409],['person',412]] as const)('keeps the peer editor mounted through unchanged checks and %s error %i', async (task, status) => {
  const timers=vi.spyOn(globalThis,'setTimeout');

  try {
    sharedFixture(1,2,true,false,false,false,true);
    fireEvent.click(await screen.findByText('管理'));
    fireEvent.click(await screen.findByText('另一組1',{selector:'[data-person-toggle] span'}));
    fireEvent.click(await screen.findByText('補件'));
    fireEvent.click(screen.getByText('local scan'));
    const field=screen.getByLabelText('護照號碼');
    await waitFor(()=>expect(field.closest('[data-section="passport"]')).toHaveFocus());
    field.focus();
    const read=vi.mocked(annualRequest);
    const original=read.getMockImplementation()!;
    const gate=Promise.withResolvers<void>();
    let failing=false;
    read.mockImplementation(async (...args)=>{
      const cmd=args[0].command as {task?:string}|undefined;
      if(cmd?.task===task && failing) throw {status};
      if(cmd?.task==='person')await gate.promise;
      return original(...args);
    });
    let now=Date.now();
    const tick=async()=>{
      const timer=timers.mock.calls.findLast(([,ms])=>Number(ms)>=9000 && Number(ms)<=10000)?.[0];
      if(typeof timer!=='function')throw Error('missing directory timer');
      now+=60300;
      const clock=vi.spyOn(Date,'now').mockReturnValue(now);
      try {await act(async ()=>timer());} finally {clock.mockRestore();}
    };
    await tick();
    expect(field).toBeVisible();
    expect(field).toHaveFocus();
    await act(async()=>gate.resolve());
    expect(field).toHaveValue('SYNTH');
    const scan=screen.getByText('local scan');
    failing=true;
    await tick();
    expect(scan.isConnected).toBe(true);
    expect(scan).not.toBeVisible();
    failing=false;
    await tick();
    expect(scan).toBeVisible();
    expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTH');
  } finally {timers.mockRestore();}
});

it.each([true,false])('shows a service pause without loading stale passport or family controls (intake %s)',async intakePaused=>{
  const paused={...row, phase:'paused', mode:'none', stayEnabled:true, intakePaused,
    receipt:{state:'confirmed',mode:'live',entryId:crypto.randomUUID()}};
  api.query.mockResolvedValue({rows:[paused]});
  if(intakePaused) history.replaceState(null,'','#event-'+row.eventId+'/TESTONLY');
  render(directory());
  if(!intakePaused) fireEvent.click(await screen.findByRole('button',{name:'活動暫停服務'}));
  expect(await screen.findByRole('heading',{name:'活動暫停服務'})).toHaveFocus();
  expect(location.hash).not.toContain('TESTONLY');
  expect(screen.queryByText(/暫時無法載入活動|暫時讀不到本次護照/)).toBeNull();
  expect(api.group).not.toHaveBeenCalled();
  api.query.mockResolvedValue({rows:[row]});
  fireEvent.click(screen.getByRole('button',{name:'重新整理'}));
  await waitFor(()=>expect(screen.queryByRole('heading',{name:'活動暫停服務'})).toBeNull());
  expect(screen.getByRole('heading',{name:'年會'})).toBeVisible();
});
it.each([true, false])('shows only registered flight details and ticket amounts with stay enabled %s', async enabled=>{
  const {participants}=stayEntry('owner',false,undefined,enabled);
  const leg={direction:'out',flight:'HH 955',route:'TPE → KUL',date:'2027-07-11',time:'07:10',zone:'Asia/Taipei',
    platform:'PRIVATE-PLATFORM',bookingCode:'PRIVATE-CODE',ticketNumber:'PRIVATE-NUMBER'};
  Object.assign(participants[0],{ticketInfo:{legs:[{...leg,direction:'back',flight:'HH 956'},leg],amountTwd:12700}});
  Object.assign(participants[1],{ticketInfo:{legs:[],amountTwd:0}});
  fireEvent.click(await screen.findByText('管理'));
  const travel=await screen.findByRole('tab',{name:'交通'});
  expect(screen.getAllByRole('tab')).toHaveLength(enabled?5:4);
  fireEvent.click(travel);
  const panel=()=>screen.getByRole('tabpanel');
  await within(panel()).findByText('HH 955');
  expect(panel()).toHaveTextContent(/去程.*HH 955.*回程.*HH 956/);
  expect(within(panel()).getAllByTitle('Asia/Taipei')).toHaveLength(2);
  expect(panel()).not.toHaveTextContent(/PRIVATE|12,700/);
  fireEvent.keyDown(travel,{key:'ArrowRight'});
  expect(panel()).toHaveTextContent('即將推出');
  fireEvent.keyDown(screen.getByRole('tab',{name:'行程'}),{key:'End'});
  expect(screen.getByRole('tab',{name:'費用'})).toHaveFocus();
  expect(panel()).toHaveTextContent('機票原價');
  expect(panel()).not.toHaveTextContent('本人已代墊');
  expect(panel()).toHaveTextContent('NT$ 12,700');
  expect(panel()).not.toHaveTextContent(/PRIVATE|結算|應補|應退|均攤|NT\$ 0|HH 955|合成1/);
  fireEvent.keyDown(screen.getByRole('tab',{name:'費用'}),{key:'ArrowRight'});
  expect(screen.getByRole('tab',{name:'報名',selected:true})).toHaveFocus();
});

it('keeps only the authorized dependent fare and drops it after a household revocation',async()=>{
  const {participants,stop,calls}=sharedFixture(1,2);
  Object.assign(participants[0],{ticketInfo:{legs:[],amountTwd:11000}});
  Object.assign(participants[1],{ticketInfo:{legs:[],amountTwd:7200}});
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('tab',{name:'費用'}));
  const panel=()=>screen.getByRole('tabpanel');
  await within(panel()).findByText('NT$ 7,200');
  expect(panel()).toHaveTextContent('另一組1');
  expect(panel()).not.toHaveTextContent(/11,000|另一組0/);
  registrationTab();
  stop();
  const assistance=within(screen.getByRole('region',{name:'查看家人與停止協助'}));
  fireEvent.click(assistance.getByText(getMessages('zh-Hant').registrations.co.active));
  fireEvent.click(assistance.getByText(getMessages('zh-Hant').registrations.retry));
  await waitFor(()=>expect(screen.queryByText('另一組1')).toBeNull());
  fireEvent.click(screen.getByRole('tab',{name:'費用'}));
  expect(panel()).not.toHaveTextContent(/NT\$|另一組/);
  expect(calls.some(c=>c.task==='change')).toBe(false);
});

it.each(['list','read'])('allows retrying a failed family %s inside the fare tab',async(task)=>{
  const {participants}=sharedFixture(1,2);
  Object.assign(participants[1],{ticketInfo:{legs:[],amountTwd:7200}});
  const request=vi.mocked(annualRequest);
  const prior=request.getMockImplementation()!;
  let failed=false;
  request.mockImplementation(async (...args)=>{
    const [body]=args;
    if(!failed && body.action==='annual_household' && (body.command as {task:string}).task===task){
      failed=true;
      throw {status:503};
    }
    return prior(...args);
  });
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('tab',{name:'費用'}));
  const panel=within(screen.getByRole('tabpanel'));
  fireEvent.click(await panel.findByRole('button',{name:getMessages('zh-Hant').registrations.retry}));
  expect(await panel.findByText('NT$ 7,200')).toBeVisible();
});

it.each([false,true])('shows delegated fares while signup is open with stay enabled %s',async(stayEnabled)=>{
  const subjectId=crypto.randomUUID();
  api.query.mockResolvedValue({rows:[{...event,stayEnabled,myTicketAdvanceTwd:22000,delegations:[{
    subjectId,entryId:crypto.randomUUID(),agentVersion:crypto.randomUUID(),revision:crypto.randomUUID(),
    state:'active',firstTime:true,choice:'independent',ticketInfo:{legs:[],amountTwd:8000},
  }]}]});
  vi.mocked(annualRequest).mockImplementation(async body=>{
    if(body.action==='annual_self') return {subjectId:id};
    if(body.action==='annual_people') return {people:[{subjectId,kind:'child',name:'合成孩子'}]};
    throw Error();
  });
  render(directory());
  fireEvent.click(await screen.findByText('我的報名'));
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('tab',{name:'費用'}));
  expect(await within(screen.getByRole('tabpanel')).findByText('NT$ 8,000')).toBeVisible();
  expect(screen.getByRole('tabpanel')).not.toHaveTextContent(/本人已代墊|22,000/);
  expect(screen.queryByRole('button',{name:'合成孩子'})).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  registrationTab();
  expect(await screen.findByRole('button',{name:'合成孩子'})).toBeVisible();
});

it.each([22000,0,-1,20.5,1e12])('shows the applicant advance %s separately from passenger fares',async amount=>{
  const {participants}=stayEntry('owner',false,undefined,true,amount);
  Object.assign(participants[0],{ticketInfo:{legs:[],amountTwd:8000,payer:'PRIVATE-PAYER'}});
  Object.assign(participants[1],{ticketInfo:{legs:[],amountTwd:6000,myTicketAdvanceTwd:9999}});
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('tab',{name:'費用'}));
  const panel=screen.getByRole('tabpanel');
  await within(panel).findByText('NT$ 6,000');
  expect(panel).toHaveTextContent(/合成0.*8,000.*合成1.*6,000/);
  expect(panel).not.toHaveTextContent(/PRIVATE|9,999|14,000|應退|應補|合成2/);
  if(amount===22000) {
    expect(within(panel).getByText('本人已代墊').nextElementSibling).toHaveTextContent('NT$ 22,000');
  } else expect(panel).not.toHaveTextContent('本人已代墊');
  fireEvent.click(screen.getByRole('tab',{name:'交通'}));
  expect(screen.getByRole('tabpanel')).not.toHaveTextContent(/代墊|NT\$/);
});

it('keeps a payer-only amount without inventing a fare, then masks it on suspension',async()=>{
  stayEntry('owner',false,undefined,false,14000);
  fireEvent.click(await screen.findByText('管理'));
  fireEvent.click(await screen.findByRole('tab',{name:'費用'}));
  const panel=screen.getByRole('tabpanel');
  expect(await within(panel).findByText('NT$ 14,000')).toBeVisible();
  expect(panel).not.toHaveTextContent(/合成|NT\$ 0/);
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
  try {
    fireEvent(document,new Event('visibilitychange'));
    expect(screen.queryByText('NT$ 14,000')).toBeNull();
  } finally { hidden.mockRestore(); }
});

it('shows a personal intake deadline without changing the general deadline',async()=>{
  api.query.mockResolvedValue({rows:[{...event,closesAt:'2000-01-01T00:00:00Z',endsAt:'2099-04-09T00:00:00Z',
    lateRegistration:{revision:crypto.randomUUID(),until:'2099-01-05T16:00:00Z'}}]});
  render(directory());
  expect(await screen.findByText(/您可報名至.*2099.*01.*05.*23:59/)).toBeVisible();
  expect(screen.getByRole('button',{name:'報名'})).toBeVisible();
});

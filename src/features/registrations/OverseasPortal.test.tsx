import userEvent from '@testing-library/user-event';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {it, vi, expect} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {OverseasPortal} from './OverseasPortal';
import {AnnualTransportError, overseasRequest} from './annualTransport';
import {minor, roomNumbers, partition, type Person} from './overseas';
vi.mock('./annualTransport', () => ({
  overseasRequest: vi.fn(),
  AnnualTransportError: class extends Error {
    status = 403;
  },
}));
const adult = crypto.randomUUID(),
  child = crypto.randomUUID(),
  single = crypto.randomUUID(),
  held = crypto.randomUUID(),
  room = crypto.randomUUID();
const people = [
  {Entry: adult, Room: room, Adult: true},
  {Entry: child, Guardian: adult, Room: room},
  {Entry: single, Adult: true},
  {Entry: held, Locked: true, Adult: true},
].map((p) => ({
  Adult: false,
  Room: '',
  Guardian: '',
  First: false,
  Provided: false,
  Locked: false,
  IdentityLocked: false,
  Emergency: {name: '', phone: ''},
  ...p,
  Basic: {registrationName: 'Test Person', mobile: '', birthDate: '', gender: '', needs: ''},
})) satisfies Person[];
it('partitions editable people only, keeps caregivers and returns singles to office', () => {
  const next = roomNumbers(people);
  next[single] = 2;
  next[child] = 0;
  expect(partition(people, next)).toEqual([[single], [adult, child]]);
  expect(minor('2010-01-01', Date.parse('2027-12-31T15:59Z'))).toBe(true);
  expect(minor('2010-01-01', Date.parse('2027-12-31T16:00Z'))).toBe(false);
});
it('retains save acknowledgement when the read fails and clears data on failed logout', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {
    Revision: crypto.randomUUID(),
    Label: 'Demo',
    People: people,
    Create: true,
    EditStay: true,
    Expires: until,
    BasicUntil: until,
    ActivityUntil: until,
  };
  const mock = vi
    .mocked(overseasRequest)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved: true})
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error());
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText('調整同住組'));
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByText('儲存變更'));
  expect(await screen.findByText('已儲存 · 重新載入')).toBeTruthy();
  expect(screen.queryByText(/新增報名人/)).toBeNull();
  fireEvent.click(screen.getByText('重新載入'));
  await screen.findByText(/新增報名人/);
  fireEvent.click(screen.getByText('登出'));
  expect(await screen.findByText(/未能確認登出/)).toBeTruthy();
  expect(screen.queryByText(/Demo/)).toBeNull();
  expect(mock.mock.calls.map(([q]) => (q as {Action: string}).Action)).toEqual([
    'login',
    'list',
    'rooms',
    'list',
    'list',
    'logout',
  ]);
});

it('submits only selected group members with their flight revisions', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: until, BasicUntil: until, ActivityUntil: until,
    People: people.map(p => ({...p, Journey: {Entry: p.Entry, Revision: crypto.randomUUID(), Legs: [], OneWay: false}})),
  };
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText('登記或編輯機票'));
  for (const box of screen.getAllByLabelText(/Test Person/).slice(0, 2)) fireEvent.click(box);
  fireEvent.click(screen.getByLabelText('回程'));
  for (const [field,value] of Object.entries({'航班號碼':'CI721','航線':'TPE-KUL','當地日期':'2027-05-01','起飛時間':'12:00','起飛地時區':'Asia/Taipei'})) {
    fireEvent.change(screen.getByLabelText(field), {target:{value}});
  }
  fireEvent.click(screen.getByText(/儲存變更 · 2/));
  await screen.findByText('已儲存');
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'journeys',Expected:page.Revision,
    Journeys:page.People.slice(0,2).map(p => ({...p.Journey,OneWay:true,Legs:[{direction:'out',flight:'CI721'}]}))});
});

it('clears the roster if authority expires between commit and refresh', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {
    Revision: crypto.randomUUID(),
    Label: 'Private',
    People: people,
    Create: true,
    EditStay: true,
    Expires: until,
    BasicUntil: until,
    ActivityUntil: until,
  };
  vi.mocked(overseasRequest)
    .mockReset()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved: true})
    .mockRejectedValueOnce(new AnnualTransportError(403));
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText('調整同住組'));
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByText('儲存變更'));
  expect(await screen.findByText(/已儲存.*失效/)).toBeTruthy();
  expect(screen.queryByText(/Private/)).toBeNull();
});
it('filters only the current group by name and missing passport, without sending names', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {
    Revision: crypto.randomUUID(),
    Label: 'Demo',
    People: people.map((p, i) => ({...p, Provided: i === 1, Basic: {...p.Basic, registrationName: 'Test Name' + i}})),
    Create: true,
    EditStay: true,
    Expires: until,
    BasicUntil: until,
    ActivityUntil: until,
  };
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.change(await screen.findByLabelText('搜尋姓名'), {target: {value: 'Name1'}});
  expect(screen.getByText('Test Name1')).toBeTruthy();
  expect(screen.queryByText('Test Name0')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.queryByText('Test Name1')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: '清除搜尋'}));
  expect(screen.getByRole('searchbox', {name: '搜尋姓名'})).toHaveFocus();
  expect(screen.getByRole('checkbox')).toBeChecked();
  expect(screen.getByText('Test Name0')).toBeTruthy();
  expect(screen.queryByText('Test Name1')).toBeNull();
  expect(mock).toHaveBeenCalledTimes(2);
});

it.each(['overdue', undefined])('reopens only the extended passport after group deadlines with status %s', async status => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 86400000).toISOString();
  const past = new Date(Date.now() - 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: later,
    EditBasic: false, EditActivity: false, EditPassport: false, EditStay: false,
    BasicUntil: past, ActivityUntil: past, PassportUntil: past,
    People: people.slice(0, 3).map((p, i) => ({
      ...p, PassportStatus: i === 2 ? status : undefined, Provided: i === 1, EditPassport: i === 0, PassportUntil: i === 0 ? later : past,
      First: true, Emergency: {name: "Demo", phone: "+886912345678"},
      Basic: {...p.Basic, registrationName: "Guest " + i, birthDate: "1990-01-01", mobile: "+886912345679", gender: "female"},
    })),
  };
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByText(/護照補件已逾期/);
  expect(screen.getByText(/護照已提供/)).toBeTruthy();
  expect(screen.getByText(/護照待補件/)).toBeTruthy();
  expect(screen.queryByText('調整同住組')).toBeNull();
  fireEvent.click(screen.getByText('編輯'));
  const toggle = screen.getByLabelText('填寫或更新護照');
  fireEvent.click(screen.getByLabelText(/我已取得/));
  expect(screen.getByText("儲存變更")).toBeDisabled();
  fireEvent.click(toggle);
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(later));
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText(/已超過護照修改期限/)).toBeVisible();
    expect(toggle).toBeChecked();
    expect(screen.getByText('儲存變更')).toBeDisabled();
    fireEvent.click(toggle);
    expect(screen.queryByText(/已超過護照修改期限/)).toBeNull();
  } finally {
    now.mockRestore();
  }
});

it('requires a passport at intake even if lodging is still open', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: later, Create: true, People: [],
    EditBasic: false, EditActivity: true, EditPassport: false, EditStay: true,
    BasicUntil: '2020-01-01T00:00:00Z', ActivityUntil: later, PassportUntil: '2020-02-01T00:00:00Z',
  };
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText(/新增報名人/));
  expect(screen.queryByLabelText('填寫或更新護照')).toBeNull();
  expect(screen.getByText(/已截止的資料須在新增時填完/)).toBeTruthy();
  expect(screen.getByText(/護照號碼/)).toBeTruthy();
});

it('closes an open room editor at the lodging cutoff without closing intake', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const at = Date.now() + 60000;
  const later = new Date(at + 3600000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', People: people, Create: true, EditStay: true,
    Expires: later, BasicUntil: later, ActivityUntil: new Date(at).toISOString(), PassportUntil: later,
  };
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  const labels = getMessages('zh-Hant').registrations;
  render(<OverseasPortal locale="zh-Hant" labels={labels} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText('調整同住組'));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText(labels.saveChanges)).toBeEnabled();
  const now = vi.spyOn(Date, 'now').mockReturnValue(at);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByText(labels.saveChanges)).toBeNull();
    fireEvent.click(screen.getByText(labels.cancelEdit));
    expect(screen.queryByText('調整同住組')).toBeNull();
    expect(screen.getByText(/新增報名人/)).toBeEnabled();
    expect(mock).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
  }
});

vi.mock('@hallelujahhomechurch/passport-scanner', () => ({preparePassportPhoto: async (file: File) => file}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: vi.fn(async () => ({number:'TEST1', expiry:'2032-10-24'}))}));

async function editWithPhoto(existing: boolean) {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: later, Create: !existing,
    EditBasic: true, EditActivity: true, EditPassport: true, PhotoEnabled: true, PhotoRequired: true,
    BasicUntil: later, ActivityUntil: later, PassportUntil: later,
    People: existing ? [{
      ...people[0], Revision: crypto.randomUUID(), PhotoProvided: true, EditPassport: true,
      Emergency: {name: 'Demo', phone: '+886912345678'},
      Basic: {...people[0].Basic, birthDate: '1990-01-01', gender: 'female', mobile: '+886912345679'},
    }] : [],
  };
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText(existing ? '編輯' : /新增報名人/));
  if (existing) fireEvent.click(screen.getByLabelText('填寫或更新護照'));
  const file = new File([Uint8Array.of(255,216,255,217)], 'test.jpg', {type:'image/jpeg'});
  fireEvent.change(screen.getByLabelText('選擇護照照片'), {target: {files: [file]}});
  await screen.findByDisplayValue('TEST1');
  return page;
}

it('previews only the selected local attachment without requesting the stored passport', async () => {
  await editWithPhoto(true);
  const name = '預覽剛選的照片';
  fireEvent.click(screen.getByRole('button', {name}));
  expect(await screen.findByRole('img', {name})).toHaveAttribute('src', 'data:image/jpeg;base64,/9j/2Q');
  expect(overseasRequest).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', {name:'關閉'}));
  fireEvent.click(screen.getByRole('button', {name:'移除照片'}));
  expect(screen.queryByRole('button', {name})).toBeNull();
});

it('discards the attachment when an existing participant cancels the passport update', async () => {
  await editWithPhoto(true);
  const checkbox = screen.getByLabelText('填寫或更新護照');
  fireEvent.click(checkbox);
  fireEvent.click(checkbox);
  expect(screen.getByText('請提供護照照片')).toBeVisible();
});

it('confirms deferring the whole document and restores the required photo check on return', async () => {
  await editWithPhoto(false);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByLabelText('稍後補件'));
    expect(confirm).toHaveBeenCalledWith(getMessages('zh-Hant').registrations.discardPassport);
    expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST1');
    expect(screen.getByText(/僅辨識出護照號碼/)).toBeVisible();
    fireEvent.click(screen.getByLabelText('稍後補件'));
    expect(screen.queryByText(/僅辨識出護照號碼/)).toBeNull();
    expect(screen.queryByRole('button', {name:'預覽剛選的照片'})).toBeNull();
    expect(screen.queryByLabelText('選擇護照照片')).toBeNull();
    fireEvent.click(screen.getByLabelText('填寫'));
    expect(screen.queryByText(/僅辨識出護照號碼/)).toBeNull();
    expect(screen.getByLabelText('護照號碼')).toHaveValue('');
    expect(screen.getByText('請提供護照照片')).toBeVisible();
    fireEvent.click(screen.getByLabelText('稍後補件'));
    expect(screen.queryByText('請提供護照照片')).toBeNull();
    expect(screen.getByText('護照資料與照片都可以後補。')).toBeVisible();
  } finally {
    confirm.mockRestore();
  }
});

async function addWithoutPassport() {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label:'Demo', Expires:later, Create:true, People:[],
    EditBasic:true, EditActivity:true, EditPassport:true, PhotoEnabled:true, PhotoRequired:true,
    BasicUntil:later, ActivityUntil:later, PassportUntil:later,
  };
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true)
    .mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText(/新增報名人/));
  for (const [label, value] of Object.entries({姓名:'合成團員',手機:'+886912345678',聯絡人姓名:'　合成 家人 ',聯絡人電話:'+886923456789'}))
    fireEvent.change(screen.getByLabelText(label),{target:{value}});
  const date = within(screen.getByRole('group',{name:'生日'})).getAllByRole('spinbutton');
  for (const [unit,value] of Object.entries({year:'1991',month:'03',day:'12'}))
    await userEvent.type(date.find(s=>s.dataset.type===unit)!, value);
  fireEvent.change(screen.getByLabelText(/性別/),{target:{value:'female'}});
  fireEvent.change(screen.getByLabelText(/首次參加宣教年會/),{target:{value:'false'}});
  fireEvent.click(screen.getByLabelText(/已取得本人或監護人/));
  const save = screen.getByText('儲存變更');
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText('稍後補件'));
  expect(save).toBeEnabled();
  return {save, mock, page};
}

it('creates an overseas registration with no attachment or document on a required-photo event', async () => {
  const {save, mock, page} = await addWithoutPassport();
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
  fireEvent.click(save);
  await screen.findByText('已儲存');
  expect(mock.mock.calls.map(([q])=>q)).toMatchObject([{Action:'login'},{Action:'list'},{Action:'add'},{Action:'list'}]);
  expect(mock.mock.calls[2][0]).toHaveProperty('Emergency', {name:'合成 家人',phone:'+886923456789'});
  expect(mock.mock.calls[2][0]).toHaveProperty('Passport', undefined);
  expect(mock.mock.calls[2][0]).not.toHaveProperty('AttachmentVersion');
},15000);

const labels = getMessages('zh-Hant').registrations;
const conflict = Object.assign(new AnnualTransportError(), {status: 409});

async function prepareEdit() {
  const {scanPassport} = await import('./ocr/passport-scan');
  vi.mocked(scanPassport).mockResolvedValueOnce({
    number:'TEST1', expiry:'2032-10-24', family:'TEST', given:'ALPHA', nationality:'TW', issuer:'TW',
  });
  const page = await editWithPhoto(true);
  fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target: {value: '新的聯絡人'}});
  fireEvent.click(screen.getByLabelText(/我已取得/));
  expect(screen.getByText(labels.saveChanges)).toBeEnabled();
  return {page, mock: vi.mocked(overseasRequest)};
}

it.each(['photo', 'edit'])('checks the same participant after a %s conflict before restaging on confirmation', async stage => {
  const {page, mock} = await prepareEdit();
  const next = {...page, Revision: crypto.randomUUID(), People: [people[2], ...page.People]};
  if (stage === 'edit') mock.mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()});
  mock.mockRejectedValueOnce(conflict).mockResolvedValueOnce(next);
  fireEvent.click(screen.getByText(labels.saveChanges));
  const confirm = await screen.findByLabelText(/我已核對/);
  expect(mock.mock.calls.at(-1)?.[0]).toMatchObject({Action: 'list'});
  expect(screen.getByText(labels.saveChanges)).toBeDisabled();
  expect(screen.getByDisplayValue('新的聯絡人')).toBeVisible();
  expect(screen.getByDisplayValue('TEST1')).toBeVisible();
  const attachmentVersion = crypto.randomUUID();
  mock.mockResolvedValueOnce({attachmentVersion}).mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(next);
  fireEvent.click(confirm);
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText('已儲存');
  const initial = mock.mock.calls[2][0] as {Operation: string; ImageBase64: string};
  expect(initial.ImageBase64).toBeTruthy();
  const retry = mock.mock.calls.at(-3)![0] as {Operation: string};
  expect(retry).toMatchObject({ImageBase64: initial.ImageBase64, Expected: next.Revision, Entry: adult});
  expect(retry.Operation).not.toBe(initial.Operation);
  expect(mock.mock.calls.at(-2)?.[0]).toMatchObject({Operation: retry.Operation, Expected: next.Revision, AttachmentVersion: attachmentVersion});
});

it.each([
  {Revision: crypto.randomUUID()}, {Revision: undefined}, {Entry: single}, {IdentityLocked: true},
  {EditPassport: false}, {First: true},
])('keeps the draft but blocks a conflicting edit after a participant change %j', async change => {
  const {page, mock} = await prepareEdit();
  mock.mockRejectedValueOnce(conflict).mockResolvedValueOnce({
    ...page, Revision: crypto.randomUUID(), People: [{...page.People[0], ...change}],
  });
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText(/無法安全重試/);
  expect(screen.getByDisplayValue('新的聯絡人')).toBeVisible();
  expect(screen.getByDisplayValue('TEST1')).toBeVisible();
  expect(screen.getByText(labels.saveChanges)).toBeDisabled();
  fireEvent.click(screen.getByText(labels.cancelEdit));
  expect(screen.getByLabelText('搜尋姓名')).toBeVisible();
  expect(mock).toHaveBeenCalledTimes(4);
});

it.each(['photo', 'edit'])('times out %s and the lookup separately, ignores late replies, then reuses the operation', async stage => {
  const {page, mock} = await prepareEdit();
  const write = Promise.withResolvers<unknown>();
  const read = Promise.withResolvers<unknown>();
  const attachmentVersion = crypto.randomUUID();
  if (stage === 'edit') mock.mockResolvedValueOnce({attachmentVersion});
  mock.mockReturnValueOnce(write.promise).mockReturnValueOnce(read.promise);
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByText(labels.saveChanges));
    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(mock.mock.calls.at(-2)?.[1].aborted).toBe(true);
    expect(mock.mock.calls.at(-1)?.[0]).toMatchObject({Action:'list'});
    expect(mock.mock.calls.at(-1)?.[1].aborted).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(mock.mock.calls.at(-1)?.[1].aborted).toBe(true);
    expect(screen.getByText(labels.cancelEdit)).toBeEnabled();
    expect(screen.getByText(labels.saveChanges)).toBeDisabled();
    await act(async () => {
      write.resolve(stage === 'photo' ? {attachmentVersion} : {saved: true});
      read.resolve({...page, Label: 'Late'});
    });
    expect(screen.queryByText(/Late/)).toBeNull();
    expect(screen.getByDisplayValue('TEST1')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
  mock.mockResolvedValueOnce(page);
  fireEvent.click(screen.getByText('重新載入'));
  fireEvent.click(await screen.findByLabelText(/我已核對/));
  if (stage === 'photo') mock.mockResolvedValueOnce({attachmentVersion});
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText('已儲存');
  expect(mock.mock.calls.at(-2)?.[0]).toMatchObject({
    Operation: (mock.mock.calls[2][0] as {Operation:string}).Operation, Expected: page.Revision, AttachmentVersion: attachmentVersion,
  });
  expect(mock.mock.calls.filter(([, , photo]) => photo)).toHaveLength(stage === 'photo' ? 2 : 1);
});

it('does not repeat an uncertain addition after the roster changes', async () => {
  const {save, mock, page} = await addWithoutPassport();
  mock.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce({...page, People: [people[2]], Revision: crypto.randomUUID()});
  vi.useFakeTimers();
  try {
    fireEvent.click(save);
    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(screen.getByText(/無法安全重試/)).toBeVisible();
    expect(screen.getByDisplayValue('合成團員')).toBeVisible();
    expect(screen.getByText(labels.saveChanges)).toBeDisabled();
    expect(screen.getByText('儲存並新增下一位')).toBeDisabled();
    expect(mock.mock.calls.map(([q]) => q)).toMatchObject([{Action:'login'}, {Action:'list'}, {Action:'add'}, {Action:'list'}]);
  } finally {
    vi.useRealTimers();
  }
});

it('clears the draft when authorization expires during conflict recovery', async () => {
  const {mock} = await prepareEdit();
  mock.mockRejectedValueOnce(conflict).mockRejectedValueOnce(new AnnualTransportError(403));
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByLabelText('負責人密碼');
  expect(screen.queryByDisplayValue('TEST1')).toBeNull();
  expect(screen.queryByText(/Demo/)).toBeNull();
  expect(mock).toHaveBeenCalledTimes(4);
});

it('keeps a confirmed edit when the following roster lookup times out, then only refreshes', async () => {
  const {page, mock} = await prepareEdit();
  const late = Promise.withResolvers<unknown>();
  mock.mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()}).mockResolvedValueOnce({saved:true})
    .mockReturnValueOnce(late.promise).mockResolvedValueOnce(page);
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByText(labels.saveChanges));
    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(screen.getByText('已儲存 · 重新載入')).toBeVisible();
    expect(screen.queryByText(labels.saveChanges)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByText('重新載入')); });
    await act(async () => late.resolve({...page, Label: 'Late'}));
    expect(screen.getByText(/Demo/)).toBeVisible();
    expect(screen.queryByText(/Late/)).toBeNull();
    expect(mock.mock.calls.slice(4).map(([q]) => q)).toEqual([
      {Action:'list', Group: location.hash.slice(1)}, {Action:'list', Group: location.hash.slice(1)},
    ]);
  } finally {
    vi.useRealTimers();
  }
});

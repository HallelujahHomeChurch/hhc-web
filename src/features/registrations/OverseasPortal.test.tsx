import userEvent from '@testing-library/user-event';
import {act, fireEvent, render, screen, within, waitFor} from '@testing-library/react';
import {it, vi, expect} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {OverseasPortal} from './OverseasPortal';
import {AnnualTransportError, overseasRequest} from './annualTransport';
import {overseasCopy} from './overseasCopy';
import {availableNewGuardian, minor, independentRoomMember, roomNumbers, partition, type Person} from './overseas';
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
  fireEvent.click(await screen.findByRole('tab',{name:'住宿'}));
  fireEvent.click(screen.getByRole('button',{name:'調整同住組'}));
  fireEvent.click(screen.getByRole('checkbox',{name:/#3 · Test Person/}));
  fireEvent.change(screen.getByLabelText('移至現有組'),{target:{value:'1'}});
  expect(screen.getByText(/同住組 · #1 · Test Person、#2 · Test Person、#3 · Test Person/)).toBeVisible();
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
  fireEvent.click(await screen.findByText('同班首次登記'));
  for (const box of screen.getAllByLabelText(/Test Person/).slice(0, 2)) fireEvent.click(box);
  fireEvent.click(screen.getByLabelText('回程'));
  fireEvent.click(screen.getByLabelText('確定只需要單程'));
  for (const [field,value] of Object.entries({'航班號碼':'CI721','出發地':'TPE-KUL','當地日期':'2027-05-01','起飛時間':'12:00','起飛地時區':'Asia/Taipei'})) {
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
  fireEvent.click(await screen.findByRole('tab',{name:'住宿'}));
  fireEvent.click(screen.getByRole('button',{name:'調整同住組'}));
  fireEvent.click(screen.getByRole('checkbox',{name:/#3 · Test Person/}));
  fireEvent.change(screen.getByLabelText('移至現有組'),{target:{value:'1'}});
  expect(screen.getByText(/同住組 · #1 · Test Person、#2 · Test Person、#3 · Test Person/)).toBeVisible();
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
  expect(screen.getByText('待補護照 · 3')).toBeVisible();
  expect(screen.getByText('顯示 1／4 人')).toBeVisible();
  expect(screen.getByRole('checkbox', {name: '只看待補護照'})).not.toBeChecked();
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

it.each(['logout', 'expiry'])('keeps filters after saving but clears them on %s', async end => {
  const {page, mock} = await prepareEdit({filtered: true});
  mock.mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()}).mockResolvedValueOnce({saved: true})
    .mockResolvedValueOnce({...page, People: [{...page.People[0], PassportStatus: 'provided'}]});
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText('已儲存');
  expect(screen.getByLabelText('搜尋姓名')).toHaveValue('Test');
  expect(screen.getByRole('checkbox')).toBeChecked();
  expect(screen.getByText('顯示 0／1 人')).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  fireEvent.click(screen.getByText('清除篩選'));
  expect(screen.getByLabelText('搜尋姓名')).toHaveValue('');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByRole('article')).toBeVisible();
  expect(mock).toHaveBeenCalledTimes(5);
  fireEvent.change(screen.getByLabelText('搜尋姓名'), {target: {value: 'Test'}});
  fireEvent.click(screen.getByRole('checkbox'));
  if (end === 'logout') {
    mock.mockResolvedValueOnce(true);
    await act(async () => { fireEvent.click(screen.getByText('登出')); });
  } else {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30 * 60000);
    try { fireEvent(document, new Event('visibilitychange')); } finally { clock.mockRestore(); }
  }
  mock.mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  expect(await screen.findByLabelText('搜尋姓名')).toHaveValue('');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
});

function discardExpiredPassport() {
  const discard = screen.getByRole('button', {name: '捨棄這次護照與照片變更'});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    fireEvent.click(discard);
    expect(confirm).toHaveBeenCalledWith(labels.discardPassport);
    expect(screen.queryByLabelText('護照號碼')).toBeNull();
    expect(screen.queryByLabelText('選擇護照照片')).toBeNull();
  } finally { confirm.mockRestore(); }
}

it.each(['overdue', undefined])('reopens only the extended passport after group deadlines with status %s', async status => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 60000).toISOString();
  const past = new Date(Date.now() - 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: new Date(Date.now() + 3600000).toISOString(),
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
    expect(screen.queryByLabelText('填寫或更新護照')).toBeNull();
    expect(screen.getByText('儲存變更')).toBeDisabled();
    discardExpiredPassport();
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
  fireEvent.click(await screen.findByRole('tab',{name:'住宿'}));
  fireEvent.click(screen.getByRole('button',{name:'調整同住組'}));
  fireEvent.click(screen.getByRole('checkbox',{name:/#3 · Test Person/}));
  fireEvent.change(screen.getByLabelText('移至現有組'),{target:{value:'1'}});
  expect(screen.getByText(/同住組 · #1 · Test Person、#2 · Test Person、#3 · Test Person/)).toBeVisible();
  expect(screen.getByText(labels.saveChanges)).toBeEnabled();
  const now = vi.spyOn(Date, 'now').mockReturnValue(at);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByText(labels.saveChanges)).toBeNull();
    fireEvent.click(screen.getByText(labels.cancelEdit));
    expect(screen.queryByText('調整同住組')).toBeNull();
    fireEvent.click(screen.getByRole('tab',{name:'報名'}));
    expect(screen.getByText(/新增報名人/)).toBeEnabled();
    expect(mock).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
  }
});

vi.mock('./ocr/prepare-passport-photo', () => ({preparePassportPhoto: async (file: File) => file}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: vi.fn(async () => ({number:'TEST1', expiry:'2032-10-24'}))}));

async function editWithPhoto(existing: boolean, options: {filtered?: boolean; cutoff?: string; minor?: boolean; pendingCare?: boolean; passportUntil?: string; groupPassportUntil?: string} = {}) {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: later, Create: !existing,
    EditBasic: true, EditActivity: true, EditPassport: true, PhotoEnabled: true, PhotoRequired: true,
    BasicUntil: options.cutoff ?? later, ActivityUntil: options.cutoff ?? later, PassportUntil: options.groupPassportUntil ?? later,
    People: existing ? [{
      ...people[options.minor ? 1 : 0], ...(options.pendingCare && {Guardian: '', CareRequired: true, CarePending: true}),
      Revision: crypto.randomUUID(), PhotoProvided: true,
      EditPassport: true, PassportUntil: options.passportUntil, PassportStatus: 'missing',
      Emergency: {name: 'Demo', phone: '+886912345678'},
      Basic: {...people[0].Basic, birthDate: options.pendingCare ? '2020-01-01' : '1990-01-01', gender: 'female', mobile: '+886912345679'},
    }] : [],
  };
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  if (options.filtered) {
    fireEvent.change(await screen.findByLabelText('搜尋姓名'), {target: {value: 'Test'}});
    fireEvent.click(screen.getByRole('checkbox', {name: '只看待補護照'}));
  }
  fireEvent.click(await screen.findByText(existing ? '編輯' : /新增報名人/));
  if (existing) fireEvent.click(screen.getByLabelText('填寫或更新護照'));
  else fireEvent.click(screen.getByLabelText('填寫'));
  const file = new File([Uint8Array.of(255,216,255,217)], 'test.jpg', {type:'image/jpeg'});
  fireEvent.change(screen.getByLabelText('選擇護照照片'), {target: {files: [file]}});
  fireEvent.click(await screen.findByText('傳送辨識'));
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

it('protects unsaved passport changes for existing members without prompting for an empty form', async () => {
  await editWithPhoto(true);
  const checkbox = screen.getByLabelText('填寫或更新護照');
  const prompt = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    fireEvent.click(checkbox);
    expect(prompt).toHaveBeenCalledWith(labels.discardPassport);
    expect(checkbox).toBeChecked();
    expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST1');
    expect(screen.getByRole('button', {name: '預覽剛選的照片'})).toBeVisible();
    prompt.mockReturnValueOnce(true);
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(screen.getByText('請提供護照照片')).toBeVisible();
    const number = screen.getByLabelText('護照號碼');
    expect(number).toHaveValue('');
    fireEvent.change(number, {target: {value: 'ABC123'}});
    fireEvent.click(checkbox);
    expect(number).toHaveValue('ABC123');
    fireEvent.change(number, {target: {value: ''}});
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(prompt).toHaveBeenCalledTimes(3);
    expect(overseasRequest).toHaveBeenCalledTimes(2);
  } finally {
    prompt.mockRestore();
  }
});

it('only asks before abandoning changed room membership', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {Revision: crypto.randomUUID(), Label: 'Demo', People: people, EditStay: true,
    Expires: until, BasicUntil: until, ActivityUntil: until};
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  const open = () => fireEvent.click(screen.getByText('調整同住組'));
  const cancel = () => fireEvent.click(screen.getByText(labels.cancelEdit));
  fireEvent.click(await screen.findByRole('tab',{name:'住宿'}));
  const prompt = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    open();
    cancel();
    expect(prompt).not.toHaveBeenCalled();
    open();
    const person = () => fireEvent.click(screen.getByRole('checkbox',{name:/#3 · Test Person/}));
    const join = () => fireEvent.change(screen.getByLabelText('移至現有組'),{target:{value:'1'}});
    person();
    join();
    cancel();
    expect(prompt).toHaveBeenCalledWith(labels.party.discard);
    expect(screen.getByRole('button',{name:labels.saveChanges})).toBeEnabled();
    person();
    fireEvent.click(screen.getByRole('button',{name:'辦公室安排'}));
    cancel();
    open();
    fireEvent.click(screen.getByRole('checkbox',{name:/#1 · Test Person/}));
    fireEvent.click(screen.getByRole('button',{name:'新建同住組'}));
    expect(screen.getByRole('button',{name:labels.saveChanges})).toBeDisabled();
    cancel();
    expect(prompt).toHaveBeenCalledTimes(1);
    open();
    person();
    join();
    prompt.mockReturnValueOnce(true);
    cancel();
    expect(screen.getByText('調整同住組')).toBeEnabled();
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(mock).toHaveBeenCalledTimes(2);
  } finally {
    prompt.mockRestore();
  }
});

it('moves focus to the selected participant on opening a long roster without stealing it on input', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {Revision: crypto.randomUUID(), Label: 'Demo', EditBasic: true,
    Expires: until, BasicUntil: until, ActivityUntil: until,
    People: Array.from({length: 20}, (_, i) => ({...people[2], Entry: crypto.randomUUID(),
      Basic: {...people[2].Basic, registrationName: 'Member ' + (i + 1)}}))};
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click((await screen.findAllByText('編輯'))[19]);
  expect(screen.getByRole('heading', {name: 'Member 20'})).toHaveFocus();
  const name = screen.getByLabelText('姓名');
  act(() => name.focus());
  fireEvent.change(name, {target: {value: 'New name'}});
  expect(name).toHaveFocus();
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

async function addWithoutPassport(roster: Person[] = [], EditStay = false) {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const later = new Date(Date.now() + 86400000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label:'Demo', Expires:later, Create:true, People:roster, EditStay,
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
  expect(save).toBeEnabled();
  fireEvent.click(screen.getByLabelText('填寫'));
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText('稍後補件'));
  expect(save).toBeEnabled();
  return {save, mock, page};
}

it('locates the first missing field and leaves saving disabled until corrected', async () => {
  const {save, mock} = await addWithoutPassport();
  const mobile = screen.getByLabelText('手機');
  const name = screen.getByLabelText('姓名');
  fireEvent.change(mobile, {target:{value:''}});
  fireEvent.change(name, {target:{value:''}});
  fireEvent.click(screen.getByText('請核對 · 姓名'));
  expect(name).toHaveFocus();
  fireEvent.change(name, {target:{value:'合成團員'}});
  fireEvent.click(screen.getByText('請核對 · 手機'));
  expect(mobile).toHaveFocus();
  fireEvent.change(mobile, {target:{value:'+886912345678'}});
  const emergency = screen.getByLabelText('聯絡人電話');
  fireEvent.change(emergency, {target:{value:'+886912345678'}});
  act(() => emergency.focus());
  expect(fireEvent.mouseDown(screen.getByLabelText('稍後補件'))).toBe(false);
  expect(fireEvent.mouseDown(name)).toBe(true);
  fireEvent.change(emergency, {target:{value:''}});
  fireEvent.click(screen.getByText('請核對 · ' + labels.emergency.title));
  expect(emergency).toHaveFocus();
  expect(save).toBeDisabled();
  expect(mock).toHaveBeenCalledTimes(2);
}, 15000);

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

async function prepareEdit(options?: Parameters<typeof editWithPhoto>[1]) {
  const {scanPassport} = await import('./ocr/passport-scan');
  vi.mocked(scanPassport).mockResolvedValueOnce({
    number:'TEST1', expiry:'2032-10-24', family:'TEST', given:'ALPHA', nationality:'TW', issuer:'TW',
  });
  const page = await editWithPhoto(true, options);
  fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target: {value: '新的聯絡人'}});
  fireEvent.click(screen.getByLabelText(/我已取得/));
  expect(screen.getByText(labels.saveChanges)).toBeEnabled();
  return {page, mock: vi.mocked(overseasRequest)};
}

it('keeps the first typed name with a scan but asks before replacing a new participant', async () => {
  await editWithPhoto(false);
  const name = screen.getByLabelText('姓名');
  const consent = screen.getByLabelText(/我已取得/);
  const prompt = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  try {
    await userEvent.type(name, 'Demo');
    fireEvent.change(screen.getByLabelText(/性別/), {target: {value: 'female'}});
    fireEvent.click(consent);
    expect(prompt).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/性別/), {target: {value: 'male'}});
    expect(prompt).toHaveBeenCalledWith(labels.discardPassport);
    expect(screen.getByLabelText(/性別/)).toHaveValue('female');
    expect(screen.getByLabelText('護照號碼')).toHaveValue('TEST1');
    expect(consent).toBeChecked();
    fireEvent.blur(name);
    fireEvent.change(name, {target: {value: '另一團員'}});
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('護照號碼')).toHaveValue('');
    expect(screen.queryByRole('button', {name: '預覽剛選的照片'})).toBeNull();
    expect(consent).not.toBeChecked();
  } finally {
    prompt.mockRestore();
  }
});

it('drops the previous photo and ignores late OCR when changing a new participant’s birthday', async () => {
  const {save, mock, page} = await addWithoutPassport();
  fireEvent.click(screen.getByLabelText('填寫'));
  const {scanPassport} = await import('./ocr/passport-scan');
  const scan = Promise.withResolvers<Awaited<ReturnType<typeof scanPassport>>>();
  const read = vi.fn(() => scan.promise);
  vi.mocked(scanPassport).mockImplementationOnce(read);
  const file = new File([Uint8Array.of(255,216,255,217)], 'test.jpg', {type:'image/jpeg'});
  fireEvent.change(screen.getByLabelText('選擇護照照片'), {target: {files: [file]}});
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  const prompt = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  try {
    const year = within(screen.getByRole('group', {name: '生日'})).getAllByRole('spinbutton').find(s => s.dataset.type === 'year')!;
    await userEvent.type(year, '{ArrowUp}');
    expect(year).toHaveAttribute('aria-valuenow', '1991');
    expect(screen.getByLabelText(/我已取得/)).toBeChecked();
    await userEvent.type(year, '1989');
    expect(prompt).toHaveBeenCalledTimes(2);
    await act(async () => scan.resolve({number: 'OLD', expiry: '2032-10-24'}));
    expect(screen.getByLabelText('護照號碼')).toHaveValue('');
    expect(screen.queryByRole('button', {name: '預覽剛選的照片'})).toBeNull();
    fireEvent.click(screen.getByLabelText('稍後補件'));
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/我已取得/));
    mock.mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
    fireEvent.click(save);
    await screen.findByText('已儲存');
    expect(mock.mock.calls[2][0]).toMatchObject({Action: 'add', Basic: {birthDate: '1989-03-12'}, Passport: undefined});
    expect(mock.mock.calls[2][0]).not.toHaveProperty('AttachmentVersion');
  } finally {
    prompt.mockRestore();
  }
}, 15000);

it('discards only closed changes while preserving a passport update and its photo', async () => {
  const cutoff = Date.now() + 60000;
  const {mock, page} = await prepareEdit({cutoff: new Date(cutoff).toISOString()});
  fireEvent.change(screen.getByLabelText('護照外文別名（選填）'), {target: {value: 'SYNTHETIC ALIAS'}});
  fireEvent.change(screen.getByLabelText(/首次參加宣教年會/), {target: {value: 'true'}});
  fireEvent.change(screen.getByLabelText(/特殊需求/), {target: {value: '新需求'}});
  const save = screen.getByText(labels.saveChanges);
  const now = vi.spyOn(Date, 'now').mockReturnValue(cutoff);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByText('捨棄基本資料變更'));
    expect(screen.getByLabelText('聯絡人姓名')).toHaveValue('Demo');
    expect(screen.getByLabelText(/特殊需求/)).toHaveValue('新需求');
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByText('捨棄活動資料變更'));
    expect(screen.getByLabelText(/特殊需求/)).toHaveValue('');
    expect(save).toBeEnabled();
    const attachmentVersion = crypto.randomUUID();
    mock.mockResolvedValueOnce({attachmentVersion}).mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
    fireEvent.click(save);
    await screen.findByText('已儲存');
    expect(mock.mock.calls[2][0]).toMatchObject({ImageBase64: expect.any(String)});
    expect(mock.mock.calls[3][0]).toMatchObject({First: false, Basic: page.People[0].Basic,
      Emergency: page.People[0].Emergency, Passport: {Number: 'TEST1', PassportAlias: 'SYNTHETIC ALIAS'}, AttachmentVersion: attachmentVersion});
  } finally {
    now.mockRestore();
  }
});

it.each([{registeredMinor: false}, {registeredMinor: true}, {registeredMinor: true, pendingCare: true}])(
  'allows a birthday correction while preserving registered caregiver status (%j)', async ({registeredMinor, pendingCare}) => {
  const {page, mock} = await prepareEdit({minor: registeredMinor, pendingCare});
  const prompt = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
  try {
    fireEvent.click(screen.getByLabelText('填寫或更新護照'));
    expect(prompt).toHaveBeenCalledWith(labels.discardPassport);
  } finally {
    prompt.mockRestore();
  }
  const year = within(screen.getByRole('group', {name: '生日'})).getAllByRole('spinbutton').find(s => s.dataset.type === 'year')!;
  await userEvent.type(year, registeredMinor ? '1992' : '2020');
  expect(screen.getByText(labels.careReview)).toBeVisible();
  const consent = screen.getByLabelText(/我已取得/);
  fireEvent.click(consent);
  expect(screen.getByRole('button', {name: '請核對 · ' + overseasCopy('zh-Hant').consent})).toBeVisible();
  fireEvent.click(consent);
  expect(screen.getByText(labels.saveChanges)).toBeEnabled();
  const original = page.People[0];
  mock.mockResolvedValueOnce({saved: true}).mockResolvedValueOnce({...page, People: [{...original, CareReview: true}]});
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText('已儲存');
  expect(screen.getByText(pendingCare ? overseasCopy('zh-Hant').carePending : labels.careReview)).toBeVisible();
  expect(mock.mock.calls[2][0]).toMatchObject({Action: 'edit', Entry: original.Entry,
    Guardian: original.Guardian || undefined, Basic: {birthDate: registeredMinor ? '1992-01-01' : '2020-01-01'}});
});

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
  discardEditor();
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

function discardEditor() {
  const prompt = vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    fireEvent.click(screen.getByText(labels.cancelEdit));
    expect(prompt).toHaveBeenCalledWith(labels.party.discard);
  } finally { prompt.mockRestore(); }
}

it('keeps contact and photo when cancel is declined and skips confirmation for a clean edit', async () => {
  const {mock} = await prepareEdit();
  const prompt = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    fireEvent.click(screen.getByText(labels.cancelEdit));
    expect(screen.getByDisplayValue('新的聯絡人')).toBeVisible();
    expect(screen.getByRole('button', {name: '預覽剛選的照片'})).toBeEnabled();
    fireEvent.click(screen.getByText(labels.cancelEdit));
    fireEvent.click(screen.getByText('編輯'));
    expect(screen.queryByDisplayValue('新的聯絡人')).toBeNull();
    fireEvent.click(screen.getByText(labels.cancelEdit));
    expect(screen.getByLabelText('搜尋姓名')).toBeVisible();
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(mock).toHaveBeenCalledTimes(2);
  } finally { prompt.mockRestore(); }
});

it.each([true,false])('opens and focuses the next blank form only after roster confirmation (%s)', async loaded => {
  const {mock,page} = await addWithoutPassport();
  mock.mockResolvedValueOnce({saved:true});
  if (loaded) mock.mockResolvedValueOnce({...page, Revision:crypto.randomUUID(), People:[people[2]]});
  else mock.mockRejectedValueOnce(Error('offline'));
  fireEvent.click(screen.getByText('儲存並新增下一位'));
  if (loaded) {
    const saved = await screen.findByText('已儲存');
    const heading = screen.getByRole('heading', {name:/新增報名人/});
    expect(heading).toHaveFocus();
    expect(heading.closest('section')).toContainElement(saved);
    expect(screen.getByLabelText('姓名')).toHaveValue('');
    expect(screen.getByLabelText(/已取得本人或監護人/)).not.toBeChecked();
  } else {
    expect(await screen.findByText('已儲存 · 重新載入')).toBeVisible();
    expect(screen.queryByLabelText('姓名')).toBeNull();
  }
  expect(mock.mock.calls.map(([q])=>q)).toMatchObject([{Action:'login'}, {Action:'list'}, {Action:'add'}, {Action:'list'}]);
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

// Advance the session clock independently of the active request's 30-second timer.
it('warns before expiry and renews an unchanged editor only after login and a roster check', async () => {
  const {page, mock} = await prepareEdit();
  const clock = vi.spyOn(Date,'now').mockReturnValue(Date.now() + 25 * 60000);
  try {
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText(/登入即將到期/)).toBeVisible();
    mock.mockResolvedValueOnce(true).mockResolvedValueOnce(page);
    fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
    await waitFor(() => expect(screen.queryByText(/登入即將到期/)).toBeNull());
    expect(mock.mock.calls.slice(2).map(([q]) => (q as {Action:string}).Action)).toEqual(['login','list']);
    expect(screen.getByDisplayValue('TEST1')).toBeVisible();
    expect(screen.getByDisplayValue('新的聯絡人')).toBeVisible();
    clock.mockReturnValue(Date.now() + 6 * 60000);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText(labels.saveChanges)).toBeEnabled();
  } finally { clock.mockRestore(); }
});

it.each([false,true])('clears sensitive inputs on expiry and preserves the write outcome (saved=%s)',async saved=>{
  const {mock,page}=await prepareEdit();
  const delayed=Promise.withResolvers<unknown>();
  mock.mockResolvedValueOnce({attachmentVersion:crypto.randomUUID()});
  if(saved) mock.mockResolvedValueOnce({saved:true});
  mock.mockReturnValueOnce(delayed.promise);
  fireEvent.click(screen.getByText(labels.saveChanges));
  await waitFor(()=>expect(mock.mock.calls).toHaveLength(saved?5:4));
  const pending=mock.mock.calls.at(-1)![1];
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+29*60000+1000);
  try {
    fireEvent(document,new Event('visibilitychange'));
    expect(pending.aborted).toBe(true);
    expect(screen.getByLabelText('負責人密碼')).toBeVisible();
    expect(screen.queryByDisplayValue('TEST1')).toBeNull();
    expect(screen.getByText(saved?/已儲存.*登入已到期/:/尚未確認.*核對名單/)).toBeVisible();
    await act(async()=>delayed.resolve({saved:true}));
    mock.mockResolvedValueOnce(true).mockResolvedValueOnce(page);
    fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
    await screen.findByText('編輯');
    if(!saved) expect(screen.getByText(/核對名單/)).toBeVisible();
    expect(mock.mock.calls.slice(-2).map(([q])=>(q as {Action:string}).Action)).toEqual(['login','list']);
  } finally { clock.mockRestore(); }
});

it('blocks short validity only for a late add and accepts the minimum expiry',async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const later=new Date(Date.now()+3600000).toISOString();
  const page={Revision:crypto.randomUUID(), Label:'Demo', Expires:later, Create:true, People:[],
    EditBasic:true,EditActivity:true,EditPassport:false,PhotoRequired:true,PhotoEnabled:true,
    BasicUntil:later,ActivityUntil:later,PassportUntil:new Date(Date.now()-1000).toISOString(), MinimumPassportExpiry:'2032-10-25'};
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText(/新增報名人/));
  const {scanPassport}=await import('./ocr/passport-scan');
  for(const expiry of ['2032-10-24','2032-10-25']){
    vi.mocked(scanPassport).mockResolvedValueOnce({number:'TEST1',expiry,family:'TEST',given:'ALPHA',nationality:'TW',issuer:'TW'});
    const file=new File([Uint8Array.of(255,216,255,217)],'test.jpg',{type:'image/jpeg'});
    fireEvent.change(screen.getByLabelText('選擇護照照片'),{target:{files:[file]}});
    fireEvent.click(await screen.findByText('傳送辨識'));
    if(expiry==='2032-10-24'){
      expect(await screen.findByText(/2032-10-25/)).toBeVisible();
      fireEvent.click(screen.getByRole('button',{name:'移除照片'}));
    }else{
      await screen.findByDisplayValue('TEST1');
      expect(screen.queryByText(/2032-10-25/)).toBeNull();
    }
  }
});

it('keeps a mistyped renewal only after checking the old session and never extends its deadline',async()=>{
  const {page,mock}=await prepareEdit();
  const start=Date.now();
  const clock=vi.spyOn(Date,'now').mockReturnValue(start+25*60000);
  try {
    fireEvent(document,new Event('visibilitychange'));
    mock.mockRejectedValueOnce(new AnnualTransportError(403)).mockResolvedValueOnce(page);
    fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
    await screen.findByText(/密碼有誤/);
    expect(screen.getByDisplayValue('TEST1')).toBeVisible();
    clock.mockReturnValue(start+29*60000);
    fireEvent(document,new Event('visibilitychange'));
    expect(screen.queryByDisplayValue('TEST1')).toBeNull();
    expect(screen.getByText(/登入已到期/)).toBeVisible();
  } finally {clock.mockRestore();}
});

it('never starts the final edit if photo staging crossed the session deadline',async()=>{
  const {mock}=await prepareEdit();
  const photo=Promise.withResolvers<unknown>();
  mock.mockReturnValueOnce(photo.promise);
  fireEvent.click(screen.getByText(labels.saveChanges));
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+29*60000);
  try {
    await act(async()=>photo.resolve({attachmentVersion:crypto.randomUUID()}));
    expect(mock).toHaveBeenCalledTimes(3);
    expect(screen.getByText(/登入已到期/)).toBeVisible();
    expect(screen.queryByDisplayValue('TEST1')).toBeNull();
  } finally {clock.mockRestore();}
});

it('explains a late add rejected after the passport deadline changed',async()=>{
  const {save,mock}=await addWithoutPassport();
  mock.mockRejectedValueOnce(Object.assign(new AnnualTransportError(),{status:422}));
  fireEvent.click(save);
  expect(await screen.findByText(/護照效期不足/)).toBeVisible();
  expect(screen.getByDisplayValue('合成團員')).toBeVisible();
},15000);

it.each([{roster: []}, {roster: [people[0], people[1], people[3]]}])(
  'warns before adding a minor without an eligible caregiver (case %#)', async ({roster}) => {
    const {save, mock} = await addWithoutPassport(roster);
    const year = within(screen.getByRole('group', {name: '生日'})).getAllByRole('spinbutton').find(s => s.dataset.type === 'year')!;
    await userEvent.type(year, '2020');
    fireEvent.click(screen.getByLabelText(/已取得本人或監護人/));
    expect(screen.getByText(/目前沒有可選的照顧人/)).toBeVisible();
    expect(screen.queryByRole('combobox', {name: /照顧人/})).toBeNull();
    expect(save).toBeDisabled();
    discardEditor();
    expect(screen.getByText(/新增未成年團員前/)).toBeVisible();
    expect(mock).toHaveBeenCalledTimes(2);
  }, 15000,
);

it('uses full roster numbers to distinguish namesakes and submits the selected caregiver', async () => {
  const adults = ['1990-03-01', '1985-08-02'].map(birthDate => ({
    ...people[2], Entry: crypto.randomUUID(), Basic: {...people[2].Basic, birthDate},
  }));
  adults[1].Room = room;
  const {save, mock, page} = await addWithoutPassport([people[3], ...adults, {...people[1],Guardian:adults[1].Entry}],true);
  const year = within(screen.getByRole('group', {name: '生日'})).getAllByRole('spinbutton').find(s => s.dataset.type === 'year')!;
  await userEvent.type(year, '2020');
  const select = screen.getByLabelText(/照顧人（孩子/);
  const options = within(select).getAllByRole('option');
  expect(options).toHaveLength(3);
  expect(options[1]).toHaveTextContent(/#2.*Test Person.*1990/);
  expect(options[2]).toHaveTextContent(/#3.*Test Person.*1985.*#4/);
  await userEvent.selectOptions(select, options[2]);
  expect(screen.getByText(/#3.*Test Person.*1985.*#4/, {selector: 'span'})).toBeVisible();
  fireEvent.click(screen.getByLabelText(/已取得本人或監護人/));
  mock.mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
  fireEvent.click(save);
  await screen.findByText('已儲存');
  expect(mock.mock.calls[2][0]).toMatchObject({Action: 'add', Guardian: adults[1].Entry});
  expect(screen.getByRole('heading', {name: '#3 · Test Person'})).toBeVisible();
}, 15000);

it.each(['basic', 'activity', 'passport'])('stops after staging when edited %s details close and retains open changes', async section => {
  const cutoff = Date.now() + 60000;
  const at = new Date(cutoff).toISOString();
  const {mock, page} = await prepareEdit(section === 'passport' ? {passportUntil: at} : {cutoff: at});
  if (section === 'activity') {
    fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target: {value: 'Demo'}});
    fireEvent.change(screen.getByLabelText(/特殊需求/), {target: {value: '新需求'}});
  }
  const photo = Promise.withResolvers<unknown>();
  mock.mockReturnValueOnce(photo.promise);
  const save = screen.getByText(labels.saveChanges);
  fireEvent.click(save);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(cutoff);
  try {
    await act(async () => photo.resolve({attachmentVersion: crypto.randomUUID()}));
    expect(mock).toHaveBeenCalledTimes(3);
    expect(save).toBeDisabled();
    expect(screen.getByDisplayValue('TEST1')).toBeVisible();
    if (section === 'passport') {
      expect(screen.getByText(labels.passportClosed)).toBeVisible();
      discardExpiredPassport();
    } else {
      fireEvent.click(screen.getByText(section === 'basic' ? '捨棄基本資料變更' : '捨棄活動資料變更'));
      mock.mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()});
    }
    expect(save).toBeEnabled();
    mock.mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
    fireEvent.click(save);
    await screen.findByText('已儲存');
    const edit = mock.mock.calls.at(-2)![0];
    expect(edit).toMatchObject({Action: 'edit', Expected: page.Revision, Basic: page.People[0].Basic,
      Emergency: {name: section === 'passport' ? '新的聯絡人' : 'Demo'},
      Passport: section === 'passport' ? undefined : {Number: 'TEST1'}});
    if (section === 'passport') expect(edit).not.toHaveProperty('AttachmentVersion');
    else expect(edit).toHaveProperty('AttachmentVersion', expect.any(String));
  } finally { clock.mockRestore(); }
});

it('renews a passport-only edit after other sections close without requiring conflict confirmation', async () => {
  const start = Date.now();
  const cutoff = new Date(start + 20 * 60000).toISOString();
  const {page, mock} = await prepareEdit({cutoff, groupPassportUntil: cutoff, passportUntil: new Date(start + 3600000).toISOString()});
  fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target: {value: 'Demo'}});
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start + 25 * 60000);
  try {
    fireEvent(document, new Event('visibilitychange'));
    mock.mockResolvedValueOnce(true).mockResolvedValueOnce({...page, EditBasic: false, EditActivity: false, EditPassport: false});
    fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
    await waitFor(() => expect(screen.queryByText(/登入即將到期/)).toBeNull());
    expect(screen.queryByText(/無法安全重試/)).toBeNull();
    expect(screen.queryByLabelText(/我已核對/)).toBeNull();
    expect(screen.getByLabelText('聯絡人姓名')).toBeDisabled();
    const attachmentVersion = crypto.randomUUID();
    mock.mockResolvedValueOnce({attachmentVersion}).mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
    fireEvent.click(screen.getByText(labels.saveChanges));
    await screen.findByText('已儲存');
    expect(mock.mock.calls[5][0]).toMatchObject({Action: 'edit', Expected: page.Revision,
      Entry: adult, Emergency: page.People[0].Emergency, Passport: {Number: 'TEST1'}, AttachmentVersion: attachmentVersion});
  } finally { clock.mockRestore(); }
});

it('lets a renewed editor drop only an expired passport while preserving the new contact', async () => {
  const {page, mock} = await prepareEdit({passportUntil: new Date(Date.now() + 20 * 60000).toISOString()});
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 60000);
  try {
    fireEvent(document, new Event('visibilitychange'));
    mock.mockResolvedValueOnce(true).mockResolvedValueOnce({...page, People: [{...page.People[0], EditPassport: false, PassportStatus: 'overdue'}]});
    fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
    await waitFor(() => expect(screen.queryByText(/登入即將到期/)).toBeNull());
    expect(screen.getByText(labels.saveChanges)).toBeDisabled();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try { fireEvent.click(screen.getByText('捨棄這次護照與照片變更')); } finally { confirm.mockRestore(); }
    expect(screen.getByDisplayValue('TEST1')).toBeVisible();
    expect(screen.getByText(labels.saveChanges)).toBeDisabled();
    discardExpiredPassport();
    expect(screen.getByDisplayValue('新的聯絡人')).toBeVisible();
    expect(screen.getByText(labels.saveChanges)).toBeEnabled();
    expect(mock).toHaveBeenCalledTimes(4);
  } finally { clock.mockRestore(); }
});

it('commits once when only unchanged sections close during upload', async () => {
  const cutoff = Date.now() + 60000;
  const {page, mock} = await prepareEdit({cutoff: new Date(cutoff).toISOString()});
  fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target: {value: 'Demo'}});
  const photo = Promise.withResolvers<unknown>();
  mock.mockReturnValueOnce(photo.promise).mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
  fireEvent.click(screen.getByText(labels.saveChanges));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(cutoff);
  try {
    const attachmentVersion = crypto.randomUUID();
    await act(async () => photo.resolve({attachmentVersion}));
    await screen.findByText('已儲存');
    expect(mock).toHaveBeenCalledTimes(5);
    expect(mock.mock.calls[3][0]).toMatchObject({Action: 'edit', AttachmentVersion: attachmentVersion,
      Emergency: page.People[0].Emergency, Passport: {Number: 'TEST1'}});
  } finally { clock.mockRestore(); }
});

it.each([{EditPassport: false}, {Revision: crypto.randomUUID()}, {IdentityLocked: true}])(
  'blocks renewal across a cutoff when the participant also changed %j', async change => {
    const {page, mock} = await prepareEdit({cutoff: new Date(Date.now() + 20 * 60000).toISOString()});
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 60000);
    try {
      fireEvent(document, new Event('visibilitychange'));
      mock.mockResolvedValueOnce(true).mockResolvedValueOnce({...page, EditBasic: false, EditActivity: false,
        People: [{...page.People[0], ...change}]});
      fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
      expect(await screen.findByText(/資料或權限已變更，本次尚未送出.*捨棄輸入.*最新名單/)).toBeVisible();
      expect(screen.queryByText(/儲存時發生衝突|無法安全重試/)).toBeNull();
      expect(screen.getByDisplayValue('TEST1')).toBeVisible();
      expect(mock.mock.calls.slice(2).map(([q]) => q)).toMatchObject([{Action: 'login'}, {Action: 'list'}]);
      expect(screen.getByText(labels.saveChanges)).toBeDisabled();
      expect(mock).toHaveBeenCalledTimes(4);
    } finally { clock.mockRestore(); }
  },
);

async function photoOnlyPortal(blocked?: string) {
  const Group = crypto.randomUUID();
  history.replaceState(null, '', '#' + Group);
  const until = new Date(Date.now() + 3600000).toISOString();
  const missing = {...people[0], Revision: crypto.randomUUID(), TicketProgress:'purchased' as const, IdentityLocked: true, Locked: true,
    Provided: true, PassportStatus: 'missing' as const, PassportMissing: ['passportPhoto'],
    CanSupplementPhoto: !blocked, SupplementPassportVersion: crypto.randomUUID(), PhotoSupplementBlockedReason: blocked};
  const page = {Revision: crypto.randomUUID(), Label: 'Demo', Expires: until, BasicUntil: until,
    ActivityUntil: until, PassportUntil: until, EditPassport: false, People: [missing]};
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  expect(await screen.findByText(labels.passportPhotoPending)).toHaveClass('reg-pill--info');
  if (!blocked) expect(screen.getByText(labels.bookedPhotoHint)).toBeVisible();
  expect(screen.queryByRole('button', {name: '編輯'})).toBeNull();
  if (!blocked) {
    fireEvent.click(screen.getByRole('button', {name: '補照片'}));
    const file = new File([Uint8Array.of(255,216,255,217)], 'test.jpg', {type:'image/jpeg'});
    fireEvent.change(screen.getByLabelText('選擇護照照片'), {target: {files: [file]}});
    await screen.findByText('照片已選好');
    fireEvent.click(screen.getByLabelText(/我確認是本次報名使用/));
    expect(screen.queryByLabelText('護照號碼')).toBeNull();
  }
  return {Group, page, missing, mock};
}

it('allows the issued passport photo to be supplied separately, using only exact group and document versions', async () => {
  const {Group, page, missing, mock} = await photoOnlyPortal();
  const AttachmentVersion = crypto.randomUUID();
  mock.mockResolvedValueOnce({attachmentVersion: AttachmentVersion}).mockResolvedValueOnce({saved: true}).mockResolvedValueOnce({
    ...page, Revision: crypto.randomUUID(), People: [{...missing, CanSupplementPhoto: false, PhotoProvided: true,
      PassportStatus: 'provided', PassportMissing: []}],
  });
  fireEvent.click(screen.getByRole('button', {name: labels.saveChanges}));
  await screen.findByText(labels.passportProvided);
  expect(screen.queryByRole('button', {name: '補照片'})).toBeNull();
  const stage = mock.mock.calls[2][0] as {Operation: string};
  const expected = {Action: 'photoSupplement', Group, Entry: missing.Entry, Expected: page.Revision,
    Operation: stage.Operation, PassportVersion: missing.SupplementPassportVersion, Consent: true};
  expect(mock.mock.calls[2][0]).toEqual({...expected, ImageBase64: '_9j_2Q'});
  expect(mock.mock.calls[3][0]).toEqual({...expected, AttachmentVersion});
  expect(mock.mock.calls[2][2]).toBe(true);
  expect(mock.mock.calls[4][0]).toEqual({Action:'list', Group});
});

it('retains the supplied photo and displays a rejected upload without hiding the error in the roster editor', async () => {
  const {mock} = await photoOnlyPortal();
  mock.mockRejectedValueOnce(Object.assign(new AnnualTransportError(), {status: 422}));
  fireEvent.click(screen.getByRole('button', {name: labels.saveChanges}));
  expect(await screen.findByText(overseasCopy('zh-Hant').error)).toBeVisible();
  expect(screen.getByRole('button', {name: '預覽剛選的照片'})).toBeVisible();
  expect(mock.mock.calls).toHaveLength(3);
});

it('explains why an issued document cannot be supplemented without a verified version', async () => {
  await photoOnlyPortal('issuedVersionUnverified');
  expect(screen.getByText(labels.photoVersionUnverified)).toBeVisible();
  expect(screen.queryByRole('button', {name:'補照片'})).toBeNull();
});

it.each([conflict, new DOMException('Timed out', 'TimeoutError')])('rechecks the document before any photo retry after a version conflict or timeout', async error => {
  const {page, missing, mock} = await photoOnlyPortal();
  mock.mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()}).mockRejectedValueOnce(error).mockResolvedValueOnce({
    ...page, Revision: crypto.randomUUID(), People: [{...missing, SupplementPassportVersion: crypto.randomUUID()}],
  });
  fireEvent.click(screen.getByRole('button', {name:labels.saveChanges}));
  expect(await screen.findByText(/無法安全重試/)).toBeVisible();
  expect(screen.getByRole('button', {name:labels.saveChanges})).toBeDisabled();
  expect(mock.mock.calls).toHaveLength(5);
});


it('returns to the roster with current photo status after an uncertain commit that is now provided', async () => {
  const {page, missing, mock} = await photoOnlyPortal();
  mock.mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()})
    .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError')).mockResolvedValueOnce({...page,
      Revision:crypto.randomUUID(),People:[{...missing, PhotoProvided:true, PassportStatus:'provided', PassportMissing:[],
        CanSupplementPhoto:false, SupplementPassportVersion:undefined}],
    });
  fireEvent.click(screen.getByRole('button', {name:labels.saveChanges}));
  expect(await screen.findByText(labels.currentPhotoProvided)).toBeVisible();
  expect(screen.getByText(labels.passportProvided)).toBeVisible();
  expect(screen.queryByRole('button', {name:'補照片'})).toBeNull();
  expect(screen.queryByText('已儲存')).toBeNull();
  expect(screen.queryByText(/無法安全重試/)).toBeNull();
  expect(mock.mock.calls).toHaveLength(5);
});


const careCopy = overseasCopy('zh-Hant');
async function carePortal(options: {release?: 'guardian' | 'pending'; noCandidates?:boolean; office?:boolean; closed?:boolean} = {}) {
  const Group = crypto.randomUUID();
  history.replaceState(null, '', '#' + Group);
  const until = new Date(Date.now() + 3600000).toISOString();
  const past = '2020-01-01T00:00:00Z';
  const target = {...people[0], Entry:crypto.randomUUID(), Revision:crypto.randomUUID(),
    Room:options.office ? '' : room, Guardian: options.release === 'guardian' ? adult : '', Adult: !options.release,
    CareRequired: !options.release, CarePending: options.release !== 'guardian', CareReview:true, CanConfirmCare:!options.noCandidates,
    CaregiverEntries:!options.noCandidates && !options.release ? [adult] : [], Locked:false,
    Basic:{...people[0].Basic,registrationName:'待確認團員',birthDate:options.release ? '1990-01-01' : '2020-01-01'}};
  const chosen = {...people[0], Entry:adult, Room:target.Room, Locked:!!options.closed, CareRequired:false,
    Basic:{...people[0].Basic,registrationName:'同名成人',birthDate:'1990-03-12'}};
  const other = {...chosen, Entry:single, Basic:{...chosen.Basic,birthDate:'1985-04-12'}};
  const page = {Revision:crypto.randomUUID(), Label:'Demo', Expires:until, BasicUntil:past, ActivityUntil:options.closed ? past : until,
    PassportUntil:until, EditStay:!options.closed, EditActivity:false, EditBasic:false, People:[target, chosen, other]};
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByText('待確認團員');
  return {Group, page, target, chosen, other, mock};
}

it('confirms an eligible same-room caregiver after the stay window closes and reads back the exact guardian', async () => {
  const {Group, page, target, chosen, mock} = await carePortal({closed:true});
  expect(screen.getByText(careCopy.carePending)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:careCopy.careAssign}));
  const box = screen.getByRole('combobox',{name:careCopy.careAssign});
  expect(within(box).getAllByRole('option')).toHaveLength(2);
  expect(within(box).getByRole('option',{name:'#2 · 同名成人 · 1990'})).toHaveValue(chosen.Entry);
  expect(screen.queryByRole('option',{name:/1985/})).toBeNull();
  fireEvent.change(box,{target:{value:chosen.Entry}});
  const save = screen.getByRole('button',{name:labels.saveChanges});
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText(careCopy.careConsent));
  mock.mockResolvedValueOnce({saved:true,revision:crypto.randomUUID()}).mockResolvedValueOnce({...page,Revision:crypto.randomUUID(),
    People:[{...target, Guardian:chosen.Entry, CarePending:false, CareReview:false, CanConfirmCare:false}, ...page.People.slice(1)]});
  fireEvent.click(save);
  await screen.findByText('已儲存',{}, {timeout:10000});
  expect(screen.getByText('照顧人 · #2 · 同名成人 · 1990')).toBeVisible();
  expect(screen.queryByText(careCopy.carePending)).toBeNull();
  expect(screen.queryByRole('button',{name:careCopy.careAssign})).toBeNull();
  const Operation = (mock.mock.calls[2][0] as {Operation:string}).Operation;
  expect(Operation).toMatch(/^[0-9a-f-]{36}$/);
  expect(mock.mock.calls[2][0]).toEqual({Action:'care',Group,Expected:page.Revision,Entry:target.Entry,
    Guardian:chosen.Entry,Consent:true,Operation});
  expect(mock.mock.calls[3][0]).toEqual({Action:'list',Group});
},30000);

it('explains incompatible care or room and prevents a pending assigned participant from changing room groups', async () => {
  await carePortal({noCandidates:true});
  expect(screen.getByText(careCopy.carePending)).toBeVisible();
  expect(screen.getByText(careCopy.careOffice)).toBeVisible();
  expect(screen.getByText(careCopy.careRoomsBlocked)).toBeVisible();
  expect(screen.queryByRole('button',{name:careCopy.careAssign})).toBeNull();
  expect(screen.queryByRole('button',{name:careCopy.rooms})).toBeNull();
});

it('leaves an unassigned pending minor with the office while allowing other eligible room members to group', async () => {
  const {page, target, chosen, other, mock} = await carePortal({office:true});
  fireEvent.click(screen.getByRole('tab',{name:'住宿'}));
  fireEvent.click(screen.getByRole('button',{name:careCopy.rooms}));
  const boxes = screen.getAllByRole('checkbox');
  expect(boxes).toHaveLength(2);
  for (const box of boxes) fireEvent.click(box);
  fireEvent.click(screen.getByRole('button',{name:'新建同住組'}));
  expect(screen.getByText(/辦公室安排 · 待確認團員 \(1\)/)).toBeVisible();
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
  fireEvent.click(screen.getByRole('button',{name:labels.saveChanges}));
  await screen.findByText('已儲存',{}, {timeout:10000});
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'rooms',Rooms:[[target.Entry],[chosen.Entry,other.Entry]]});
},30000);

it.each([375, 820, 1280])('keeps the full draft and freezes only the pending group at %i px', async width => {
  vi.stubGlobal('innerWidth', width);
  try {
    const until = new Date(Date.now() + 3600000).toISOString();
    const roster = [
      {...people[0],CarePending:true,CareRequired:true},
      {...people[1],Guardian:'',Adult:true},
      people[2],
      {...people[3],Locked:false},
    ].map((p,i)=>({...p,Basic:{...p.Basic,registrationName:['待確認','同組成人','甲','乙'][i]}}));
    const page = {Revision:crypto.randomUUID(),Label:'Demo',EditStay:true,Create:true,People:roster,
      Expires:until,ActivityUntil:until,BasicUntil:until};
    history.replaceState(null,'','#'+crypto.randomUUID());
    const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
    render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
    fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
    fireEvent.click(await screen.findByRole('tab',{name:'住宿'}));
    expect(screen.queryByRole('button',{name:/新增報名人/})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'調整同住組'}));
    expect(screen.getByRole('button',{name:labels.saveChanges})).toBeDisabled();
    expect(screen.queryByRole('checkbox',{name:/同組成人/})).toBeNull();
    fireEvent.click(screen.getByRole('checkbox',{name:/甲/}));
    fireEvent.change(within(screen.getByRole('tabpanel')).getByLabelText('搜尋姓名'),{target:{value:'乙'}});
    fireEvent.click(screen.getByRole('checkbox',{name:/乙/}));
    fireEvent.click(screen.getByRole('button',{name:'新建同住組'}));
    fireEvent.click(screen.getByRole('tab',{name:'報名'}));
    expect(screen.queryByRole('button',{name:labels.saveChanges})).toBeNull();
    expect(screen.getByRole('button',{name:/新增報名人/})).toBeDisabled();
    fireEvent.click(screen.getByRole('tab',{name:'住宿'}));
    expect(within(screen.getByRole('tabpanel')).getByText(/待確認、同組成人/)).toBeVisible();
    expect(within(screen.getByRole('tabpanel')).getByText(/同住組 · 甲、乙/)).toBeVisible();
    mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
    fireEvent.click(screen.getByRole('button',{name:labels.saveChanges}));
    await screen.findByText('已儲存');
    expect(mock.mock.calls[2][0]).toMatchObject({Action:'rooms',Expected:page.Revision,Rooms:[[],[single,held]]});
  } finally {vi.unstubAllGlobals();}
});

it('previews a singleton, preserves linked children and only reloads an uncertain room save',async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const page={Revision:crypto.randomUUID(),Label:'Demo',EditStay:true,Expires:until,BasicUntil:until,ActivityUntil:until,
    People:[people[0],people[1],{...people[2],Room:room},people[3]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error()).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('tab',{name:'住宿'}));
  fireEvent.click(screen.getByRole('button',{name:'調整同住組'}));
  fireEvent.click(screen.getByRole('checkbox',{name:/^#1 · Test Person、#2/}));
  fireEvent.click(screen.getByRole('button',{name:'新建同住組'}));
  expect(screen.getByText(/原組剩一人.*#3/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:labels.saveChanges}));
  await screen.findByText(/儲存結果尚未確認/);
  expect(screen.queryByRole('button',{name:labels.saveChanges})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  await screen.findByRole('tab',{name:'住宿'});
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'rooms',Rooms:[[single],[adult,child]]});
  expect(mock.mock.calls.map(([data])=>(data as {Action:string}).Action)).toEqual(['login','list','rooms','list']);
});

it.each(['guardian','pending'] as const)('ends an old or pending adult care arrangement only on explicit confirmation (%s)', async release => {
  const {Group, page, target, mock} = await carePortal({release,closed:true});
  fireEvent.click(screen.getByRole('button',{name: release === 'guardian' ? careCopy.careRelease : careCopy.careResolveAdult}));
  const save = screen.getByRole('button',{name:labels.saveChanges});
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText(release === 'guardian' ? careCopy.careConsent : careCopy.careResolveConsent));
  const cleared = {...target, Guardian:'', CarePending:false, CareReview:false, CanConfirmCare:false};
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce({...page, Revision:crypto.randomUUID(), People:[cleared,...page.People.slice(1)]});
  fireEvent.click(save);
  await screen.findByText('已儲存',{}, {timeout:10000});
  expect(screen.queryByRole('button',{name:careCopy.careRelease})).toBeNull();
  expect(screen.queryByRole('button',{name:careCopy.careResolveAdult})).toBeNull();
  expect(independentRoomMember(cleared)).toBe(true);
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'care',Group,Expected:page.Revision,Entry:target.Entry,
    Guardian:'00000000-0000-0000-0000-000000000000',Consent:true,Operation:expect.any(String)});
},30000);

it.each([403,409,0])('reads current care authority after relationship, room, version or uncertain write failure (%s)', async status => {
  const {Group, page, target, chosen, mock} = await carePortal({office:true});
  fireEvent.click(screen.getByRole('button',{name:careCopy.careAssign}));
  fireEvent.change(screen.getByRole('combobox',{name:careCopy.careAssign}),{target:{value:chosen.Entry}});
  fireEvent.click(screen.getByLabelText(careCopy.careConsent));
  const result = status===0 ? {...target,Guardian:chosen.Entry,CarePending:false,CanConfirmCare:false} :
    {...target,CarePending:true,CanConfirmCare:false,CaregiverEntries:[]};
  mock.mockRejectedValueOnce(status===0 ? new DOMException('Timed out','TimeoutError') : Object.assign(new AnnualTransportError(),{status}))
    .mockResolvedValueOnce({...page,Revision:crypto.randomUUID(),People:[result,...page.People.slice(1)]});
  fireEvent.click(screen.getByRole('button',{name:labels.saveChanges}));
  const notice = status===403 ? careCopy.careInvalid : status===409 ? careCopy.careRefresh : careCopy.careCurrent;
  expect(await screen.findByText(notice,{}, {timeout:10000})).toBeVisible();
  expect(screen.queryByRole('button',{name:careCopy.careAssign})).toBeNull();
  expect(screen.queryByText('已儲存')).toBeNull();
  expect(mock.mock.calls).toHaveLength(4);
  expect(mock.mock.calls[3][0]).toEqual({Action:'list',Group});
},30000);


it('offers a newly adult person as a caregiver only after explicit care confirmation', () => {
  const unresolved = {...people[2], Adult:false, CareRequired:false, CarePending:true, Guardian:'', Room:''};
  expect(availableNewGuardian(unresolved)).toBe(false);
  expect(availableNewGuardian({...unresolved, CarePending:false})).toBe(true);
});


it('explains how to correct locked identity details even without a room lock or missing passport', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const person = {...people[0], Locked:false, IdentityLocked:true, CarePending:false, CareReview:false,
    PassportStatus:'provided', PassportMissing:[], Basic:{...people[0].Basic,registrationName:'鎖定團員'}};
  vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce({
    Revision:crypto.randomUUID(), Label:'Demo', Expires:until, BasicUntil:until, ActivityUntil:until, PassportUntil:until,
    EditBasic:true, EditActivity:true, EditStay:true, People:[person],
  });
  render(<OverseasPortal locale="zh-Hant" labels={labels} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  expect(await screen.findByText(careCopy.identityLocked)).toBeVisible();
  expect(screen.getByText(labels.passportProvided)).toBeVisible();
  expect(screen.queryByRole('button',{name:'編輯'})).toBeNull();
  expect(screen.queryByText(careCopy.locked,{exact:true})).toBeNull();
});


it('lets an organizer correct only the emergency contact on a locked completed ticket', async () => {
  const Group = crypto.randomUUID();
  history.replaceState(null, '', '#' + Group);
  const until = new Date(Date.now()+3600000).toISOString();
  const person = {...people[0], IdentityLocked:true, TicketProgress:'purchased', CanEditEmergency:true,
    Emergency:{name:'原聯絡人', phone:'+886912345678'}};
  const page = {Revision:crypto.randomUUID(), Label:'Demo', Expires:until, BasicUntil:until, ActivityUntil:until,
    EditBasic:true, EditActivity:false, People:[person]};
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved:true}).mockResolvedValueOnce({...page, Revision:crypto.randomUUID(), People:[{...person, Emergency:{name:'新聯絡人', phone:person.Emergency.phone}}]});
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  expect(await screen.findByText('機票已完成登記')).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name:'更正 · Test Person · 緊急聯絡人'}));
  fireEvent.change(screen.getByLabelText('聯絡人姓名'), {target:{value:'新聯絡人'}});
  fireEvent.click(screen.getByLabelText(/我已取得本人或監護人的同意/));
  fireEvent.click(screen.getByText('儲存變更'));
  await screen.findByText('已儲存');
  expect(mock.mock.calls[2][0]).toEqual({Action:'edit', Group, Expected:page.Revision, Entry:person.Entry,
    Operation:expect.any(String), Consent:true, Emergency:{name:'新聯絡人', phone:person.Emergency.phone}});
});

it('saves only activity answers on a locked member whose historical basic data cannot be edited', async () => {
  const Group=crypto.randomUUID(); history.replaceState(null,'','#'+Group);
  const until=new Date(Date.now()+3600000).toISOString();
  const person={...people[0], IdentityLocked:true, TicketProgress:'purchased', CanEditActivity:true, CanEditEmergency:true,
    Emergency:{name:'舊資料',phone:''}, Basic:{...people[0].Basic, needs:''}};
  const page={Revision:crypto.randomUUID(), Label:'Demo', Expires:until, BasicUntil:until, ActivityUntil:until,
    EditBasic:true, EditActivity:true, People:[person]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved:true}).mockResolvedValueOnce({...page,Revision:crypto.randomUUID()});
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'編輯'}));
  fireEvent.change(screen.getByLabelText('特殊需求（選填）'),{target:{value:'活動座位'}});
  fireEvent.click(screen.getByLabelText(/我已取得本人或監護人的同意/));
  fireEvent.click(screen.getByText('儲存變更'));
  await screen.findByText('已儲存');
  expect(mock.mock.calls[2][0]).toEqual({Action:'edit',Group,Expected:page.Revision,Entry:person.Entry,
    Operation:expect.any(String),Consent:true,First:false,Needs:'活動座位'});
});

it('keeps the 51st traveler in a partial outbound batch', async () => {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const until = new Date(Date.now() + 3600000).toISOString();
  const page = {
    Revision: crypto.randomUUID(), Label: 'Demo', Expires: until, BasicUntil: until, ActivityUntil: until,
    People: Array.from({length:51}, (_,i) => {
     const Entry = crypto.randomUUID()
     return {...people[2],Entry,Basic:{...people[2].Basic,registrationName:'Test Person '+(i+1)}, Journey: {Entry, Revision: crypto.randomUUID(), Legs: [], OneWay: false}}
    }),
  };
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved: true}).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByText('同班首次登記'));
  const box=screen.getAllByLabelText(/Test Person/)[50]
  fireEvent.click(box)
  expect(box).toBeChecked()
  fireEvent.click(screen.getByText(/再選 49/))
  expect(await screen.findByText('尚未選取 1')).toBeVisible()
  await waitFor(()=>expect(box).toBeChecked())
  expect(screen.getAllByLabelText(/Test Person/).filter(x=>(x as HTMLInputElement).checked)).toHaveLength(50)
  fireEvent.click(screen.getByLabelText('回程'));
  for (const [field,value] of Object.entries({'航班號碼':'CI721','出發地':'TPE-KUL','當地日期':'2027-05-01','起飛時間':'12:00','起飛地時區':'Asia/Taipei'})) fireEvent.change(screen.getByLabelText(field),{target:{value}})
  fireEvent.click(screen.getByRole('button',{name:'收合團員名單'}))
  expect(box).not.toBeVisible()
  expect(screen.getByLabelText('航班號碼')).toHaveValue('CI721')
  fireEvent.click(screen.getByRole('button',{name:'展開團員名單'}))
  expect(box).toBeVisible()
  expect(box).toBeChecked()
  const discard = vi.spyOn(window,'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByLabelText('回程'));
  fireEvent.click(screen.getByLabelText('去程'));
  expect(discard).not.toHaveBeenCalled();
  expect(screen.getByText('已保留草稿，本段不會送出。')).toBeVisible();
  fireEvent.click(screen.getByLabelText('去程'));
  fireEvent.click(screen.getByLabelText('回程'));
  discard.mockRestore();
  expect(screen.getByLabelText('航班號碼')).toHaveValue('CI721');
  fireEvent.submit(screen.getByLabelText('去程').closest('form')!);
  await waitFor(()=>expect(mock.mock.calls.length).toBeGreaterThan(2))
  expect(mock.mock.calls[2][0]).toMatchObject({Journeys:[page.People[50],...page.People.slice(0,49)].map(p=>({Entry:p.Entry,OneWay:false}))})
})

async function syncedRoster(capable = true) {
  history.replaceState(null, '', '#' + crypto.randomUUID());
  const end = new Date(Date.now() + 3600000).toISOString();
  const page = {
    EditStay:true, Revision: crypto.randomUUID(), ReadRevision: capable ? 'read1' : undefined, Label:'Group',
    Expires:end, BasicUntil:end, ActivityUntil:end,
    People:people.map(p => ({...p, Journey:{Entry:p.Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false}})),
  };
  const next = {...page,ReadRevision:'read2',People:page.People.map((p,i)=>i?p:{...p,Journey:{
    ...p.Journey, Revision:crypto.randomUUID(), Legs:[{direction:'out',flight:'AB999',date:'2027-03-01'}],
  }})};
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  await act(async () => { fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!); });
  return {mock,next};
}

it('uses progress, retries lost list updates and applies an independent trip revision without replacing search', async () => {
  vi.useFakeTimers();
  try {
    const {mock,next} = await syncedRoster();
    const field = screen.getByLabelText(overseasCopy('zh-Hant').search);
    fireEvent.change(field,{target:{value:'Test'}});
    const change = {ReadRevision:next.ReadRevision};
    mock.mockResolvedValueOnce({ReadRevision:'read1'}).mockResolvedValueOnce(change)
      .mockRejectedValueOnce(Error()).mockResolvedValueOnce(change).mockResolvedValueOnce(next);
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(mock.mock.calls.map(([q])=>(q as {Action:string}).Action)).toEqual(['login','list','progress']);
    await act(() => vi.advanceTimersByTimeAsync(120000));
    expect(screen.getByText(/AB999/)).toBeVisible();
    expect(field).toHaveValue('Test');
    expect(field.isConnected).toBe(true);
    expect(mock.mock.calls.map(([q])=>(q as {Action:string}).Action).slice(-4)).toEqual(['progress','list','progress','list']);
  } finally { vi.useRealTimers(); }
});

it('keeps a lodging draft across panels but blocks saving after the roster changes', async () => {
  vi.useFakeTimers();
  try {
    const {mock,next} = await syncedRoster();
    const t=getMessages('zh-Hant').registrations;
    fireEvent.click(screen.getByRole('tab',{name:'住宿'}));
    fireEvent.click(screen.getByRole('button',{name:'調整同住組'}));
    fireEvent.click(screen.getByRole('checkbox',{name:/^#1 · Test Person、#2/}));
    fireEvent.click(screen.getByRole('button',{name:overseasCopy('zh-Hant').office}));
    const save=screen.getByRole('button',{name:t.saveChanges});
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole('tab',{name:'報名'}));
    mock.mockResolvedValueOnce({ReadRevision:next.ReadRevision})
      .mockResolvedValueOnce({...next,Revision:crypto.randomUUID()});
    await act(() => vi.advanceTimersByTimeAsync(60000));
    fireEvent.click(screen.getByRole('tab',{name:'住宿'}));
    expect(save).toBeVisible();
    expect(save).toBeDisabled();
    expect(screen.getByText(overseasCopy('zh-Hant').renewBlocked)).toBeVisible();
    expect(mock.mock.calls.map(([q])=>(q as {Action:string}).Action)).toEqual(['login','list','progress','list']);
  } finally {vi.useRealTimers();}
});

it('keeps the original selected journey and draft, blocks stale submit and clears on lost access', async () => {
  vi.useFakeTimers();
  try {
    const {mock,next} = await syncedRoster();
    fireEvent.click(screen.getByText('同班首次登記'));
    const choice = screen.getAllByLabelText(/Test Person/)[0];
    fireEvent.click(choice);
    const field = screen.getAllByLabelText('航班號碼')[0];
    fireEvent.change(field,{target:{value:'DRAFT'}});
    mock.mockResolvedValueOnce({ReadRevision:next.ReadRevision}).mockResolvedValueOnce(next)
      .mockRejectedValueOnce(new AnnualTransportError(403));
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(field).toHaveValue('DRAFT');
    expect(choice).toBeChecked();
    expect(screen.getByText(overseasCopy('zh-Hant').renewBlocked)).toBeVisible();
    expect(screen.getByText(/儲存變更 · 1/).closest('button')).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(field.isConnected).toBe(false);
    expect(screen.getByLabelText('負責人密碼')).toBeVisible();
  } finally { vi.useRealTimers(); }
});

it('does not probe an older server', async () => {
  vi.useFakeTimers();
  try {
    const {mock}=await syncedRoster(false);
    await act(() => vi.advanceTimersByTimeAsync(121000));
    expect(mock).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it('suspends overseas checks while hidden and ignores a late response after a manual read', async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document,'hidden','get').mockReturnValue(false);
  try {
    const {mock,next} = await syncedRoster();
    const delayed = Promise.withResolvers<unknown>();
    mock.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(next);
    hidden.mockReturnValue(true);
    fireEvent(document,new Event('visibilitychange'));
    await act(() => vi.advanceTimersByTimeAsync(121000));
    expect(mock).toHaveBeenCalledTimes(2);
    hidden.mockReturnValue(false);
    fireEvent(document,new Event('visibilitychange'));
    fireEvent(window,new Event('pageshow'));
    expect(mock).toHaveBeenCalledTimes(3);
    await act(async () => {fireEvent.click(screen.getByText(overseasCopy('zh-Hant').refresh));});
    expect(mock.mock.calls[2][1].aborted).toBe(true);
    await act(async () => delayed.resolve({ReadRevision:'stale'}));
    expect(mock).toHaveBeenCalledTimes(4);
    expect(screen.getByText(/AB999/)).toBeVisible();
  } finally { hidden.mockRestore(); vi.useRealTimers(); }
});

it('asks for the entire invitation before showing a password field when the group is missing', async()=>{
  history.replaceState(null, '', '#');
  const previous=vi.mocked(overseasRequest).mock.calls.length;
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations} />);
  expect(await screen.findByText(overseasCopy('zh-Hant').missingLink)).toBeVisible();
  expect(screen.queryByLabelText(overseasCopy('zh-Hant').password)).toBeNull();
  expect(vi.mocked(overseasRequest).mock.calls).toHaveLength(previous);
});

it('re-reads an uncertain individual trip and retries the same operation only after a matching revision', async () => {
  const Group = crypto.randomUUID(); history.replaceState(null, '', '#'+Group);
  const until = new Date(Date.now()+3600000).toISOString();
  const prior = {direction:'out' as const,flight:'AirAsia AK122',route:'KUL-TPE',date:'2027-05-01',time:'12:00',zone:'Asia/Kuala_Lumpur',bookingCode:'SYNTHETIC'};
  const person = {...people[0], Journey:{Entry:people[0].Entry,Revision:crypto.randomUUID(),Legs:[prior],OneWay:true}};
  const page = {Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:[person]};
  const updated = {...page,Revision:crypto.randomUUID(),People:[{...person,Journey:{...person.Journey,Revision:crypto.randomUUID(),Legs:[{...prior,time:'13:00'}]}}]};
  const mock = vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('synthetic timeout')).mockResolvedValueOnce(page).mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(updated);
  render(<OverseasPortal locale="zh-Hant" labels={getMessages('zh-Hant').registrations}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'個人航班'}));
  expect(screen.getByLabelText('航班號碼')).toHaveValue(prior.flight);
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  expect(screen.getByText('航班與已儲存資料相同，無須再次送出。')).toBeVisible();
  expect(mock).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByLabelText('起飛時間'),{target:{value:'13:00'}});
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  expect(await screen.findByText(overseasCopy('zh-Hant').checkRoster)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  expect(await screen.findByText(overseasCopy('zh-Hant').confirmRetry)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'儲存變更'}));
  expect(await screen.findByText('已儲存')).toBeVisible();
  expect(mock.mock.calls[4][0]).toEqual(mock.mock.calls[2][0]);
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'journeys',Group,Expected:page.Revision,Journeys:[{Entry:person.Entry,Legs:[{...prior,time:'13:00'}],OneWay:true}]});
});

it('keeps only actual individual flight drafts in the current group and clears them on sign-out', async () => {
  const Group=crypto.randomUUID(); history.replaceState(null,'','#'+Group);
  const until=new Date(Date.now()+3600000).toISOString();
  const members=people.slice(0,2).map((p,i)=>({...p,Basic:{...p.Basic,registrationName:'Synthetic '+i},Journey:{Entry:p.Entry,Revision:crypto.randomUUID(),OneWay:true,Legs:[{direction:'out' as const,flight:'JX72'+i,route:'TPE-KUL',date:'2027-05-01',time:'12:00',zone:'Asia/Taipei'}]}}));
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:members};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByText('Synthetic 0');
  const open=(n:number)=>fireEvent.click(within(screen.getByRole('heading',{name:'Synthetic '+n}).closest('article')!).getByRole('button',{name:'個人航班'}));
  const back=()=>fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  open(0); fireEvent.change(screen.getByLabelText('航班號碼'),{target:{value:'Draft AK122'}}); back();
  open(1); expect(screen.getByLabelText('航班號碼')).toHaveValue('JX721'); back();
  open(0); expect(screen.getByLabelText('航班號碼')).toHaveValue('Draft AK122');
  mock.mockResolvedValueOnce(true); fireEvent.click(screen.getByRole('button',{name:'登出'}));
  await screen.findByLabelText('負責人密碼');
  mock.mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByRole('heading',{name:'Synthetic 0'}); open(0);
  expect(screen.getByLabelText('航班號碼')).toHaveValue('JX720');
});

it('opens separate personal sections and saves a passport update with the existing basic and contact values', async () => {
  const Group=crypto.randomUUID(); history.replaceState(null,'','#'+Group);
  const until=new Date(Date.now()+3600000).toISOString();
  const person={...people[0],EditPassport:true,PassportStatus:'missing',First:true,
    Basic:{...people[0].Basic,registrationName:'Synthetic Member',birthDate:'1990-01-01',gender:'female',mobile:'+886900000000'},Emergency:{name:'Synthetic Contact',phone:'+886900000001'}};
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,PassportUntil:until,EditBasic:true,EditActivity:true,EditPassport:true,PhotoEnabled:true,People:[person]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'查看團員 · Synthetic Member'}));
  expect(screen.getByLabelText('姓名')).toHaveValue(person.Basic.registrationName);
  expect(screen.queryByLabelText('護照號碼')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'護照'}));
  expect(screen.queryByLabelText('姓名')).toBeNull();
  expect(screen.getByLabelText('護照號碼')).toHaveValue('');
  expect(mock).toHaveBeenCalledTimes(2);
  const {scanPassport}=await import('./ocr/passport-scan');
  vi.mocked(scanPassport).mockResolvedValueOnce({number:'SYNTHETIC',expiry:'2032-10-24',family:'TEST',given:'ALPHA',nationality:'TW',issuer:'TW'});
  fireEvent.change(screen.getByLabelText('選擇護照照片'),{target:{files:[new File([Uint8Array.of(255,216,255,217)],'synthetic.jpg',{type:'image/jpeg'})]}});
  fireEvent.click(await screen.findByText('傳送辨識'));
  await screen.findByDisplayValue('SYNTHETIC');
  fireEvent.click(screen.getByLabelText(/我已取得/));
  mock.mockResolvedValueOnce({attachmentVersion:crypto.randomUUID()}).mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText('已儲存');
  expect(mock.mock.calls[3][0]).toMatchObject({Action:'edit',Entry:person.Entry,Basic:person.Basic,Emergency:person.Emergency,First:person.First,Passport:{Number:'SYNTHETIC'}});
});

it('retains split basic and passport drafts by person and section without carrying consent', async () => {
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const members=people.slice(0,2).map((p,i)=>({...p,Revision:crypto.randomUUID(),EditPassport:true,First:true,Basic:{...p.Basic,registrationName:'Synthetic '+i,birthDate:'1990-01-01',gender:'female',mobile:'+886900000000'},Emergency:{name:'Test',phone:'+886900000001'}}));
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,PassportUntil:until,EditBasic:true,EditActivity:true,EditPassport:true,People:members};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  const open=async(n:number)=>fireEvent.click(await screen.findByRole('button',{name:'查看團員 · Synthetic '+n}));
  const back=()=>fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  await open(0);
  fireEvent.change(screen.getByLabelText('姓名'),{target:{value:'Draft Zero'}});
  fireEvent.click(screen.getByLabelText(/我已取得/));
  fireEvent.click(screen.getByRole('button',{name:'護照'}));
  fireEvent.change(screen.getByLabelText('護照號碼'),{target:{value:'SYNTHETIC-DRAFT'}});
  expect(screen.getByLabelText(/我已取得/)).not.toBeChecked();
  back(); await open(1);
  expect(screen.getByLabelText('姓名')).toHaveValue('Synthetic 1');
  expect(screen.getByLabelText(/我已取得/)).not.toBeChecked();
  back(); await open(0);
  expect(screen.getByLabelText('姓名')).toHaveValue('Draft Zero');
  expect(screen.getByLabelText(/我已取得/)).toBeChecked();
  fireEvent.click(screen.getByRole('button',{name:'護照'}));
  expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTHETIC-DRAFT');
  expect(screen.getByLabelText(/我已取得/)).not.toBeChecked();
  expect(mock).toHaveBeenCalledTimes(2);
});

it.each(['confirmed','journey-rotation','external-journey','external-passport','revoked','external','no-revision'])('rebases only a passport draft after its own confirmed basic save (%s)', async kind=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const member={...people[0],Revision:crypto.randomUUID(),Journey:{Entry:people[0].Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false},EditPassport:true,First:true,Basic:{...people[0].Basic,registrationName:'Synthetic Member',birthDate:'1990-01-01',gender:'female',mobile:'+886900000000'},Emergency:{name:'Synthetic Contact',phone:'+886900000001'}};
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,PassportUntil:until,EditBasic:true,EditActivity:true,EditPassport:true,People:[member]};
  const writeRevision=crypto.randomUUID();
  const next={...page,Revision:kind==='external'?crypto.randomUUID():writeRevision,People:[{...member,Revision:crypto.randomUUID(),
    Journey:{...member.Journey,Revision:kind==='confirmed'?member.Journey.Revision:crypto.randomUUID(),
      Legs:kind==='external-journey'?[{direction:'out',flight:'AK122',route:'TPE-KUL',date:'2027-07-10',time:'12:00',zone:'Asia/Taipei'}]:[]},
    ...(kind==='external-passport'&&{Provided:true}),...(kind==='revoked'&&{EditPassport:false}),Basic:{...member.Basic,registrationName:'Synthetic Edited'}}]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockResolvedValueOnce({saved:true,...(kind!=='no-revision'&&{revision:writeRevision})}).mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'查看團員 · Synthetic Member'}));
  fireEvent.click(screen.getByRole('button',{name:'護照'}));
  fireEvent.change(screen.getByLabelText('護照號碼'),{target:{value:'SYNTHETIC-DRAFT'}});
  fireEvent.click(screen.getByRole('button',{name:'基本資料'}));
  fireEvent.change(screen.getByLabelText('姓名'),{target:{value:'Synthetic Edited'}});
  fireEvent.click(screen.getByLabelText(/我已取得/));
  fireEvent.click(screen.getByText(labels.saveChanges));
  await screen.findByText('已儲存');
  fireEvent.click(screen.getByRole('button',{name:'查看團員 · Synthetic Edited'}));
  fireEvent.click(screen.getByRole('button',{name:'護照'}));
  if(kind==='revoked'){
    expect(screen.queryByLabelText('護照號碼')).toBeNull();
    expect(mock).toHaveBeenCalledTimes(4);
    return;
  }
  expect(screen.getByLabelText('護照號碼')).toHaveValue('SYNTHETIC-DRAFT');
  expect(screen.getByLabelText(/我已取得/)).not.toBeChecked();
  if(kind==='confirmed'||kind==='journey-rotation')expect(screen.queryByText(overseasCopy('zh-Hant').renewBlocked,{exact:true})).toBeNull();
  else expect(screen.getAllByText(overseasCopy('zh-Hant').renewBlocked,{exact:true}).length).toBeGreaterThan(0);
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'edit',Entry:member.Entry,Basic:{registrationName:'Synthetic Edited'},Passport:undefined});
});

it.each(['confirmed','matched-read'])('preserves only the deferred return after an acknowledged outbound write (%s)', async kind=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const leg={direction:'out' as const,flight:'JX725',date:'2027-07-10',time:'12:00',route:'TPE-KUL',zone:'Asia/Taipei',bookingCode:'PERSONAL'};
  const member={...people[0],Journey:{Entry:people[0].Entry,Revision:crypto.randomUUID(),Legs:[leg],OneWay:false}};
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:[member]};
  const next={...page,Revision:crypto.randomUUID(),People:[{...member,Journey:{...member.Journey,Revision:crypto.randomUUID(),Legs:[{...leg,time:'13:00'}]}}]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  if(kind==='confirmed')mock.mockResolvedValueOnce({saved:true,revision:next.Revision});else mock.mockRejectedValueOnce(Error('synthetic lost response'));
  mock.mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'個人航班'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  const returnField=()=>within(screen.getByRole('checkbox',{name:'回程'}).closest('fieldset')!).getByLabelText('航班號碼');
  fireEvent.change(returnField(),{target:{value:'AK122'}});
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));}finally{confirm.mockRestore();}
  fireEvent.change(screen.getByLabelText('起飛時間'),{target:{value:'13:00'}});
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  if(kind==='matched-read'){
    await screen.findByText(overseasCopy('zh-Hant').checkRoster);
    fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  }
  fireEvent.click(await screen.findByRole('button',{name:'個人航班'}));
  expect(screen.getByLabelText('起飛時間')).toHaveValue('13:00');
  expect(screen.getByLabelText('航班號碼')).toHaveValue('JX725');
  fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  expect(returnField()).toHaveValue('AK122');
  expect(mock.mock.calls[2][0]).toMatchObject({Action:'journeys',Journeys:[{Entry:member.Entry,Legs:[{...leg,time:'13:00'}],OneWay:false}]});
  expect(mock.mock.calls[2][0]).not.toMatchObject({Journeys:[{Legs:[expect.anything(),expect.anything()]}]});
});

it('names reverse-selected namesakes by full roster Entry across a cloned reread and exact retry', async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const members=people.slice(0,3).map((p,i)=>({...p,Basic:{...p.Basic,birthDate:`198${i}-01-01`},Journey:{Entry:p.Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false}}));
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:members};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('synthetic 503')).mockResolvedValueOnce(JSON.parse(JSON.stringify(page)))
    .mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'同班首次登記'}));
  for(const n of [3,2])fireEvent.click(screen.getByRole('checkbox',{name:new RegExp(`#${n} · Test Person`)}));
  fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  for(const [name,value] of Object.entries({'航班號碼':'JX725','出發地':'TPE-KUL','當地日期':'2027-07-10','起飛時間':'12:00','起飛地時區':'Asia/Taipei'}))fireEvent.change(screen.getByLabelText(name),{target:{value}});
  fireEvent.click(screen.getByText('儲存變更 · 2'));
  await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  expect(screen.getByText(overseasCopy('zh-Hant').checkRoster)).toHaveFocus();
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  await screen.findByText(overseasCopy('zh-Hant').confirmRetry);
  for(const n of [3,2])expect(screen.getByRole('checkbox',{name:new RegExp(`#${n} · Test Person`)})).toBeChecked();
  expect(screen.queryByText(/#0 · Test Person/)).toBeNull();
  const labelsInOrder=Array.from(document.querySelectorAll('form section.reg-callout section>strong')).map(e=>e.textContent);
  expect(labelsInOrder).toEqual(['#3 · Test Person','#2 · Test Person']);
  fireEvent.click(screen.getByRole('button',{name:'儲存變更'}));
  await screen.findByText('已儲存');
  expect(mock.mock.calls[2][0]).toMatchObject({Journeys:[{Entry:members[2].Entry},{Entry:members[1].Entry}]});
  expect(mock.mock.calls[4][0]).toEqual(mock.mock.calls[2][0]);
});

it('validates each departure zone and sends the two local legs without any fare or receipt data',async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const member={...people[0],Journey:{Entry:people[0].Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false}};
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:[member]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'個人航班'}));
  const segment=(name:string)=>within(screen.getByRole('checkbox',{name}).closest('fieldset')!);
  for(const [direction,fields] of [['去程',{'航班號碼':'JX725','出發地':'TPE','目的地':'KUL','當地日期':'2027-07-10','起飛時間':'23:15'}],['回程',{'航班號碼':'AK122','當地日期':'2027-07-12','起飛時間':'01:20'}]] as const)
    for(const [label,value] of Object.entries(fields))fireEvent.change(segment(direction).getByLabelText(label),{target:{value}});
  expect(segment('去程').getByLabelText('起飛地時區')).toHaveValue('Asia/Taipei');
  expect(segment('回程').getByLabelText('出發地')).toHaveValue('KUL');
  expect(segment('回程').getByLabelText('目的地')).toHaveValue('TPE');
  fireEvent.change(segment('去程').getByLabelText('訂位代號'),{target:{value:'ABC123'}});
  fireEvent.change(segment('去程').getByLabelText('機票號碼'),{target:{value:'00123'}});
  fireEvent.change(segment('回程').getByLabelText('機票號碼'),{target:{value:'00456'}});
  fireEvent.click(segment('回程').getByRole('button',{name:/沿用去程訂位資料/}));
  expect(segment('回程').getByLabelText('訂位代號')).toHaveValue('ABC123');
  expect(segment('回程').getByLabelText('機票號碼')).toHaveValue('00456');
  expect(segment('回程').getByLabelText('起飛地時區')).toHaveValue('Asia/Kuala_Lumpur');
  expect(segment('去程').getByText('星宇航空').querySelector('img')).toHaveAttribute('src','/assets/airlines/JX.png');
  expect(segment('回程').getByText('亞洲航空').querySelector('img')).toHaveAttribute('src','/assets/airlines/AK.png');
  fireEvent.change(segment('回程').getByLabelText('起飛地時區'),{target:{value:'Invalid/Zone'}});
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  expect(mock).toHaveBeenCalledTimes(2);
  fireEvent.change(segment('回程').getByLabelText('起飛地時區'),{target:{value:'Asia/Kuala_Lumpur'}});
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(page);
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  await screen.findByText('已儲存');
  const q=mock.mock.calls[2][0] as {Journeys:{Legs:object[];OneWay:boolean}[]};
  expect(q.Journeys[0]).toMatchObject({OneWay:false,Legs:[{direction:'out',flight:'JX725',date:'2027-07-10',time:'23:15',zone:'Asia/Taipei'},{direction:'back',flight:'AK122',date:'2027-07-12',time:'01:20',zone:'Asia/Kuala_Lumpur'}]});
  expect(q.Journeys[0].Legs.every(l=>!('amount' in l)&&!('payer' in l)&&!('receipt' in l))).toBe(true);
});

it('preserves another person’s actual draft through an uncertain write, reread and exact retry',async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const members=people.slice(0,2).map((p,i)=>({...p,Basic:{...p.Basic,registrationName:`Synthetic ${i}`},Journey:{Entry:p.Entry,Revision:crypto.randomUUID(),OneWay:true,Legs:[{direction:'out' as const,flight:`JX72${i}`,route:'TPE-KUL',date:'2027-07-10',time:'12:00',zone:'Asia/Taipei'}]}}));
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:members};
  const next={...page,Revision:crypto.randomUUID(),People:[members[0],{...members[1],Journey:{...members[1].Journey,Revision:crypto.randomUUID(),Legs:[{...members[1].Journey.Legs[0],time:'13:00'}]}}]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page).mockRejectedValueOnce(Error('synthetic 503')).mockResolvedValueOnce(page).mockResolvedValueOnce({saved:true,revision:next.Revision}).mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByRole('heading',{name:'Synthetic 0'});
  const open=(n:number)=>fireEvent.click(within(screen.getByRole('heading',{name:`Synthetic ${n}`}).closest('article')!).getByRole('button',{name:'個人航班'}));
  open(0);fireEvent.change(screen.getByLabelText('航班號碼'),{target:{value:'AK122'}});
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  open(1);fireEvent.change(screen.getByLabelText('起飛時間'),{target:{value:'13:00'}});fireEvent.click(screen.getByText('儲存變更 · 1'));
  await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  expect(screen.getByRole('button',{name:'返回團員名單'})).toBeEnabled();
  fireEvent.change(screen.getByLabelText('起飛時間'),{target:{value:'14:00'}});
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  open(0);expect(screen.getByLabelText('航班號碼')).toHaveValue('AK122');
  fireEvent.change(screen.getByLabelText('航班號碼'),{target:{value:'AK123'}});
  expect(screen.getByText('儲存變更 · 1')).toBeDisabled();
  expect(mock).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole('button',{name:'返回待核對航班'}));
  expect(screen.getByLabelText('起飛時間')).toHaveValue('14:00');
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  await screen.findByText(overseasCopy('zh-Hant').confirmRetry);
  fireEvent.change(screen.getByLabelText('起飛時間'),{target:{value:'15:00'}});
  fireEvent.click(screen.getByRole('button',{name:'儲存變更'}));await screen.findByText('已儲存');
  open(1);expect(screen.getByLabelText('起飛時間')).toHaveValue('15:00');expect(screen.getByText('儲存變更 · 1')).toBeEnabled();
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  open(0);expect(screen.getByLabelText('航班號碼')).toHaveValue('AK123');expect(screen.getByText('儲存變更 · 1')).toBeEnabled();
  expect(mock.mock.calls[4][0]).toEqual(mock.mock.calls[2][0]);
  expect(mock.mock.calls[2][0]).toMatchObject({Journeys:[{Entry:members[1].Entry,Legs:[{flight:'JX721',time:'13:00'}]}]});
  expect(mock).toHaveBeenCalledTimes(6);
});

it.each(['ack','matched','mixed','capacity','revise','race','race-read-fail','race-conflict','race-stale'])('retains batch inputs and uses only confirmed eligible entries (%s)',async kind=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const members=people.slice(0,2).map((p,i)=>({...p,Basic:{...p.Basic,registrationName:'Synthetic '+i},Journey:{Entry:p.Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false}}));
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:members};
  const out={direction:'out' as const,flight:'JX725',route:'TPE-KUL',date:'2027-07-10',time:'12:00',zone:'Asia/Taipei'};
  const next={...page,Revision:crypto.randomUUID(),People:members.map((p,i)=>kind==='mixed'&&i===1?p:{...p,Journey:{...p.Journey,Revision:crypto.randomUUID(),Legs:[kind.startsWith('race')&&i===0?{...out,flight:'OD699'}:out]}})};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByRole('heading',{name:'Synthetic 0'});
  const open=(i:number)=>fireEvent.click(within(screen.getByRole('heading',{name:'Synthetic '+i}).closest('article')!).getByRole('button',{name:'個人航班'}));
  const segment=(name:string)=>within(screen.getByRole('checkbox',{name}).closest('fieldset')!);
  // A personal return, including its private code, must survive a later common draft.
  if(['ack','race-conflict','race-stale'].includes(kind)){
    open(0);
    if(kind==='race-stale')fireEvent.change(segment('去程').getByLabelText('航班號碼'),{target:{value:'JX727'}});
    fireEvent.change(segment('回程').getByLabelText('航班號碼'),{target:{value:'BR015'}});
    fireEvent.change(segment('回程').getByLabelText('訂位代號'),{target:{value:'PERSONAL'}});
    fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  }
  fireEvent.click(screen.getByRole('button',{name:'同班首次登記'}));
  for(const i of [0,1])fireEvent.click(screen.getByRole('checkbox',{name:new RegExp('Synthetic '+i)}));
  for(const [direction,flight,date] of [['去程','JX725','2027-07-10'],['回程','AK122','2027-07-11']]){
    for(const [name,value] of Object.entries({'航班號碼':flight,'出發地':'TPE-KUL','當地日期':date,'起飛時間':'12:00','起飛地時區':'Asia/Taipei'}))
      fireEvent.change(segment(direction).getByLabelText(name),{target:{value}});
  }
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));}finally{confirm.mockRestore();}
  if(kind==='race-read-fail')mock.mockResolvedValueOnce({saved:true}).mockRejectedValueOnce(Error('synthetic list failure')).mockResolvedValueOnce(next);
  else if(kind==='ack'||kind.startsWith('race'))mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(next);
  else if(kind==='capacity')mock.mockRejectedValueOnce(Object.assign(new AnnualTransportError(),{status:413}));
  else mock.mockRejectedValueOnce(Error('synthetic lost response')).mockResolvedValueOnce(kind==='revise'?page:next);
  fireEvent.click(screen.getByText('儲存變更 · 2'));
  const sent=mock.mock.calls[2][0] as {Operation:string;Journeys:unknown[]};
  expect(sent.Journeys).toHaveLength(2);
  if(kind==='capacity'){
    expect(await screen.findByText(/超過 64 KiB/)).toHaveFocus();
    expect(segment('去程').getByLabelText('航班號碼')).toBeEnabled();
    expect(segment('去程').getByLabelText('航班號碼')).toHaveValue('JX725');
    expect(mock).toHaveBeenCalledTimes(3);
    return;
  }
  if(kind==='race-read-fail'){
    await screen.findByText('已儲存 · 重新載入');
    fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  }else if(kind!=='ack'&&!kind.startsWith('race')){
    await screen.findByText(overseasCopy('zh-Hant').checkRoster);
    fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  }
  if(kind==='mixed'||kind==='revise'){
    const button=kind==='mixed'?'核對完畢，只處理剩餘未登記者':'確認未套用，調整後重新提交';
    fireEvent.click(await screen.findByRole('button',{name:button}));
    expect(mock).toHaveBeenCalledTimes(4);
    fireEvent.change(segment('去程').getByLabelText('航班號碼'),{target:{value:'JX726'}});
    mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(next);
    fireEvent.click(screen.getByText('儲存變更 · '+(kind==='mixed'?1:2)));
    await screen.findByText('已儲存');
    const fresh=mock.mock.calls[4][0] as {Operation:string;Journeys:{Entry:string;Legs:{flight:string}[]}[]};
    expect(fresh.Operation).not.toBe(sent.Operation);
    expect(fresh.Journeys.map(j=>j.Entry)).toEqual(kind==='mixed'?[members[1].Entry]:members.map(p=>p.Entry));
    expect(fresh.Journeys[0].Legs[0].flight).toBe('JX726');
    if(kind==='mixed'){
      open(0);fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
      expect(segment('回程').getByLabelText('航班號碼')).toHaveValue('AK122');
    }
    return;
  }
  await screen.findByRole('heading',{name:'Synthetic 0'});
  open(0);
  if(kind==='race-stale'){
    expect(segment('去程').getByLabelText('航班號碼')).toHaveValue('JX727');
    expect(screen.getByText('儲存變更 · 1')).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:'核對完畢，以目前版本續編個人草稿'}));
    expect(segment('去程').getByLabelText('航班號碼')).toHaveValue('JX727');
  }
  if(kind.startsWith('race')&&kind!=='race-stale')expect(segment('去程').getByLabelText('航班號碼')).toHaveValue('OD699');
  if(['ack','race-conflict','race-stale'].includes(kind)){
    expect(segment('回程').getByLabelText('航班號碼')).toHaveValue('BR015');
    fireEvent.click(screen.getByRole('button',{name:'採用共用航段資料'}));
    expect(segment('回程').getByLabelText('訂位代號')).toHaveValue('PERSONAL');
  }else {
    if(kind.startsWith('race'))fireEvent.click(screen.getByRole('button',{name:'採用共用航段資料'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  }
  expect(segment('回程').getByLabelText('航班號碼')).toHaveValue('AK122');
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  open(1);fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  expect(segment('回程').getByLabelText('航班號碼')).toHaveValue('AK122');
  expect(segment('回程').getByLabelText('訂位代號')).toHaveValue('');
});

it('focuses invalid date and flight field feedback, and explicitly discards deferred data when confirming one way',async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const member={...people[0],Journey:{Entry:people[0].Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false}};
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:[member]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'個人航班'}));
  const segment=(name:string)=>within(screen.getByRole('checkbox',{name}).closest('fieldset')!);
  for(const [direction,flight,date] of [['去程',' JX725','2027-07-11'],['回程','AK122','2027-07-10']]){
    for(const [name,value] of Object.entries({'航班號碼':flight,'出發地':'TPE-KUL','當地日期':date,'起飛時間':'12:00','起飛地時區':'Asia/Taipei'}))
      fireEvent.change(segment(direction).getByLabelText(name),{target:{value}});
  }
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  expect(segment('去程').getByLabelText('航班號碼')).toHaveAttribute('aria-invalid','true');
  expect(document.activeElement?.textContent).toContain('首尾空白');
  expect(mock).toHaveBeenCalledTimes(2);
  fireEvent.change(segment('去程').getByLabelText('航班號碼'),{target:{value:'JX725'}});
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  expect(document.activeElement?.textContent).toContain('回程須晚於去程');
  expect(segment('回程').getByLabelText('當地日期')).toHaveAttribute('aria-invalid','true');
  screen.getByText('儲存變更 · 1').focus();
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  expect(document.activeElement?.textContent).toContain('回程須晚於去程');
  expect(mock).toHaveBeenCalledTimes(2);
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try{
    fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'確定只需要單程'}));
    expect(screen.getByRole('checkbox',{name:'確定只需要單程'})).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox',{name:'確定只需要單程'}));
    expect(confirm.mock.calls[1][0]).toContain('捨棄');
    fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
    expect(segment('回程').getByLabelText('航班號碼')).toHaveValue('');
  }finally{confirm.mockRestore();}
});

it('keeps a 409 operation locked for new submissions while allowing explicit rereads and later revision',async()=>{
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const member={...people[0],Journey:{Entry:people[0].Entry,Revision:crypto.randomUUID(),Legs:[{direction:'out' as const,flight:'JX725',route:'TPE-KUL',date:'2027-07-10',time:'12:00',zone:'Asia/Taipei'}],OneWay:true}};
  const page={Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:[member]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Object.assign(new AnnualTransportError(),{status:409})).mockResolvedValueOnce(page).mockResolvedValueOnce(page);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  fireEvent.click(await screen.findByRole('button',{name:'個人航班'}));
  fireEvent.change(screen.getByLabelText('航班號碼'),{target:{value:'JX726'}});
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  const revise=await screen.findByRole('button',{name:'確認未套用，調整後重新提交'});
  expect(revise).toBeDisabled();
  expect(screen.getByText(/20 秒/)).toBeVisible();
  expect(screen.getByText('儲存變更 · 1')).toBeDisabled();
  const afterCooldown=Date.now()+20000;
  const date=vi.spyOn(Date,'now').mockReturnValue(afterCooldown);
  try{
    fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
    await waitFor(()=>expect(revise).toBeEnabled());
    fireEvent.click(revise);
    expect(screen.getByLabelText('航班號碼')).toHaveValue('JX726');
    expect(screen.getByText('儲存變更 · 1')).toBeEnabled();
    expect(mock.mock.calls.filter(([q])=>(q as {Action:string}).Action==='journeys')).toHaveLength(1);
  }finally{date.mockRestore();}
});

function pendingFlightFixture(count=2){
  history.replaceState(null,'','#'+crypto.randomUUID());
  const until=new Date(Date.now()+3600000).toISOString();
  const members=people.slice(0,count).map((p,i)=>({...p,Basic:{...p.Basic,registrationName:'Synthetic '+i},Journey:{Entry:p.Entry,Revision:crypto.randomUUID(),Legs:[],OneWay:false}}));
  return {members,page:{Revision:crypto.randomUUID(),Label:'Synthetic',Expires:until,BasicUntil:until,ActivityUntil:until,People:members}};
}
const openPendingPerson=(i:number)=>fireEvent.click(within(screen.getByRole('heading',{name:'Synthetic '+i}).closest('article')!).getByRole('button',{name:'個人航班'}));
const pendingLeg=(name:string)=>within(screen.getByRole('checkbox',{name}).closest('fieldset')!);
function fillPendingLeg(direction:string,flight:string,date:string){
  for(const [name,value] of Object.entries({'航班號碼':flight,'出發地':'TPE-KUL','當地日期':date,'起飛時間':'12:00','起飛地時區':'Asia/Taipei'}))
    fireEvent.change(pendingLeg(direction).getByLabelText(name),{target:{value}});
}
const pendingOut={direction:'out' as const,flight:'JX725',route:'TPE-KUL',date:'2027-07-10',time:'12:00',zone:'Asia/Taipei'};
const pendingBack={...pendingOut,direction:'back' as const,flight:'AK122',date:'2027-07-11'};
function startPendingBatch(count=2,defer=false){
  fireEvent.click(screen.getByRole('button',{name:'同班首次登記'}));
  for(let i=0;i<count;i++)fireEvent.click(screen.getByRole('checkbox',{name:new RegExp('Synthetic '+i)}));
  fillPendingLeg('去程','JX725','2027-07-10');fillPendingLeg('回程','AK122','2027-07-11');
  if(defer){
    const dialog=vi.spyOn(window,'confirm').mockReturnValue(true);
    try{fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));}finally{dialog.mockRestore();}
  }
  fireEvent.click(screen.getByText('儲存變更 · '+count));
}
const pendingWrites=()=>vi.mocked(overseasRequest).mock.calls.filter(([q])=>(q as {Action:string}).Action==='journeys').map(([q])=>q as {Operation:string;Journeys:{Entry:string;Revision:string;Legs:{flight:string;bookingCode?:string;ticketNumber?:string}[]}[]});

it.each(['office','removed','restored','denied','read-fail'])('resolves restricted individual reviews without retaining revoked values or deleting other drafts (%s)',async kind=>{
  const {members,page}=pendingFlightFixture();
  const lost={...page,Revision:crypto.randomUUID(),People:kind==='removed'?[members[1]]:[{...members[0],Journey:undefined},members[1]]};
  const restored={...page,Revision:crypto.randomUUID(),People:[{...members[0],Journey:{...members[0].Journey,Revision:crypto.randomUUID(),Legs:[pendingOut]}},members[1]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('synthetic lost ACK')).mockResolvedValueOnce(lost);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByRole('heading',{name:'Synthetic 0'});
  openPendingPerson(1);fillPendingLeg('去程','BR015','2027-07-10');fillPendingLeg('回程','AK122','2027-07-11');
  fireEvent.change(pendingLeg('去程').getByLabelText('訂位代號'),{target:{value:'OTHERPRIVATE'}});
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(0);fillPendingLeg('去程','JX725','2027-07-10');fillPendingLeg('回程','AK122','2027-07-11');
  fireEvent.change(pendingLeg('去程').getByLabelText('訂位代號'),{target:{value:'REVOKEDPRIVATE'}});
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  const finish=await screen.findByRole('button',{name:'結束核對（結果未確認）'});
  const region=within(screen.getByRole('region',{name:'原航班待核對'}));
  expect(region.getByText(kind==='removed'?'最新名單已無該團員。':/航班不可編輯/)).toBeVisible();
  expect(screen.queryByText(/REVOKEDPRIVATE/)).toBeNull();
  expect(screen.queryByDisplayValue('REVOKEDPRIVATE')).toBeNull();
  expect(pendingWrites()).toHaveLength(1);
  if(kind==='restored'){
    mock.mockResolvedValueOnce(restored);
    fireEvent.click(region.getByRole('button',{name:'重新載入'}));
    await screen.findByText(/恢復航班編輯權限/);
  }else if(kind==='denied'){
    mock.mockRejectedValueOnce(Object.assign(new AnnualTransportError(),{status:403}));
    fireEvent.click(region.getByRole('button',{name:'重新載入'}));
    await screen.findByLabelText('負責人密碼');
    expect(screen.queryByRole('button',{name:'結束核對（結果未確認）'})).toBeNull();
    return;
  }else if(kind==='read-fail'){
    mock.mockRejectedValueOnce(Error('list failure')).mockResolvedValueOnce(lost);
    fireEvent.click(region.getByRole('button',{name:'重新載入'}));
    await waitFor(()=>expect(finish).toBeDisabled());
    fireEvent.click(region.getByRole('button',{name:'重新載入'}));
    await waitFor(()=>expect(finish).toBeEnabled());
  }
  fireEvent.click(finish);
  await screen.findByText(/已結束核對/);
  expect(pendingWrites()).toHaveLength(1);
  openPendingPerson(1);
  expect(pendingLeg('去程').getByLabelText('訂位代號')).toHaveValue('OTHERPRIVATE');
  expect(screen.getByText('儲存變更 · 1')).toBeEnabled();
  if(kind==='restored'){
    fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
    openPendingPerson(0);
    expect(pendingLeg('去程').getByLabelText('訂位代號')).toHaveValue('');
  }
});

it('requires explicit per-person version review for a full batch confirmed after individual edits',async()=>{
  const {members,page}=pendingFlightFixture();
  const next={...page,Revision:crypto.randomUUID(),People:members.map(p=>({...p,Journey:{...p.Journey,Revision:crypto.randomUUID(),Legs:[pendingOut,pendingBack]}}))};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('synthetic lost ACK')).mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);
  await screen.findByRole('heading',{name:'Synthetic 0'});
  startPendingBatch();
  await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(0);fillPendingLeg('去程','BR015','2027-07-10');fillPendingLeg('回程','AK122','2027-07-11');
  fireEvent.change(pendingLeg('去程').getByLabelText('訂位代號'),{target:{value:'PERSONAL'}});
  fireEvent.change(pendingLeg('去程').getByLabelText('機票號碼'),{target:{value:'0012'}});
  expect(screen.getByText('儲存變更 · 1')).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'返回待核對航班'}));
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  await screen.findByRole('heading',{name:'Synthetic 0'});
  openPendingPerson(0);
  expect(screen.getByText('儲存變更 · 1')).toBeDisabled();
  expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('BR015');
  fireEvent.click(screen.getByRole('button',{name:'核對完畢，以目前版本續編個人草稿'}));
  expect(screen.getByText('儲存變更 · 1')).toBeEnabled();
  expect(pendingLeg('去程').getByLabelText('訂位代號')).toHaveValue('PERSONAL');
  expect(pendingWrites()).toHaveLength(1);
  const committed={...next,Revision:crypto.randomUUID(),People:[{...next.People[0],Journey:{...next.People[0].Journey,Revision:crypto.randomUUID(),Legs:[{...pendingOut,flight:'BR015',bookingCode:'PERSONAL',ticketNumber:'0012'},pendingBack]}},next.People[1]]};
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(committed);
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  await screen.findByText('已儲存');
  const [first,second]=pendingWrites();
  expect(second.Operation).not.toBe(first.Operation);
  expect(second.Journeys).toEqual([expect.objectContaining({Entry:members[0].Entry,Revision:next.People[0].Journey.Revision,Legs:[expect.objectContaining({flight:'BR015',bookingCode:'PERSONAL',ticketNumber:'0012'}),expect.objectContaining({flight:'AK122'})]})]);
  openPendingPerson(1);expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('JX725');
  expect(pendingLeg('去程').getByLabelText('訂位代號')).toHaveValue('');
});

it('holds a mixed 409 until twenty seconds and a later reread before offering a fresh subset',async()=>{
  const {members,page}=pendingFlightFixture();
  const next={...page,Revision:crypto.randomUUID(),People:[{...members[0],Journey:{...members[0].Journey,Revision:crypto.randomUUID(),Legs:[pendingOut]}},members[1]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Object.assign(new AnnualTransportError(),{status:409})).mockResolvedValueOnce(next).mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);await screen.findByRole('heading',{name:'Synthetic 0'});
  startPendingBatch(2,true);await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  const remaining=await screen.findByRole('button',{name:'核對完畢，只處理剩餘未登記者'});
  expect(remaining).toBeDisabled();expect(screen.getByRole('button',{name:'保留未送航段並退出核對'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'取消編輯'})).toBeDisabled();
  const afterCooldown=Date.now()+20000;
  const date=vi.spyOn(Date,'now').mockReturnValue(afterCooldown);
  try{
    expect(remaining).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
    await waitFor(()=>expect(remaining).toBeEnabled());fireEvent.click(remaining);expect(pendingWrites()).toHaveLength(1);
    mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce({...next,Revision:crypto.randomUUID(),People:[next.People[0],{...members[1],Journey:{...members[1].Journey,Revision:crypto.randomUUID(),Legs:[pendingOut]}}]});
    fireEvent.click(screen.getByText('儲存變更 · 1'));await screen.findByText('已儲存');
    const [old,fresh]=pendingWrites();
    expect(fresh.Operation).not.toBe(old.Operation);expect(fresh.Journeys.map(j=>j.Entry)).toEqual([members[1].Entry]);
  }finally{date.mockRestore();}
});

it.each(['retain','mixed-loss','read-fail','discard'])('offers only current authorized unsubmitted candidates after unresolved batch conflict (%s)',async kind=>{
  const {members,page}=pendingFlightFixture(3);
  const next={...page,Revision:crypto.randomUUID(),People:[{...members[0],Journey:{...members[0].Journey,Revision:crypto.randomUUID(),Legs:[{...pendingOut,flight:'OD699'}]}},
    {...members[1],Journey:kind==='mixed-loss'?undefined:{...members[1].Journey,Revision:crypto.randomUUID(),Legs:[pendingOut]}},members[2]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page).mockRejectedValueOnce(Error('synthetic lost ACK'));
  if(kind==='read-fail')mock.mockRejectedValueOnce(Error('synthetic list failure'));
  mock.mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);await screen.findByRole('heading',{name:'Synthetic 0'});
  startPendingBatch(2,true);await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(0);fillPendingLeg('回程','BR015','2027-07-11');
  fireEvent.change(pendingLeg('回程').getByLabelText('訂位代號'),{target:{value:'PERSONAL'}});
  fireEvent.click(screen.getByRole('button',{name:'返回待核對航班'}));
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  if(kind==='read-fail'){
    await screen.findByText(overseasCopy('zh-Hant').error);
    expect(screen.queryByRole('button',{name:'保留未送航段並退出核對'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  }
  const retain=await screen.findByRole('button',{name:'保留未送航段並退出核對'});
  if(kind==='discard'){
    const dialog=vi.spyOn(window,'confirm').mockReturnValue(true);
    try{fireEvent.click(screen.getByRole('button',{name:'取消編輯'}));}finally{dialog.mockRestore();}
    expect(await screen.findByText('已捨棄未保存的輸入，前次送出結果仍未確認。')).toHaveFocus();
    await screen.findByRole('heading',{name:'Synthetic 1'});openPendingPerson(1);
    expect(screen.getByText('已捨棄未保存的輸入，前次送出結果仍未確認。')).toBeVisible();
    expect(screen.queryByText('未確認操作的未送航段')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('');
    expect(pendingWrites()).toHaveLength(1);return;
  }
  fireEvent.click(retain);expect(await screen.findByText(/送出結果仍未確認，未送航段已保留/)).toHaveFocus();
  expect(pendingWrites()).toHaveLength(1);
  openPendingPerson(0);expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('BR015');
  expect(screen.getByRole('button',{name:'核對後採用此航段'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'核對完畢，以目前版本續編個人草稿'}));
  expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('OD699');
  expect(screen.getByRole('button',{name:'核對後採用此航段'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('確認 · 訂位代號'),{target:{value:'keep'}});
  expect(screen.getByRole('button',{name:'核對後採用此航段'})).toBeDisabled();
  fireEvent.change(screen.getByLabelText('確認 · 機票號碼'),{target:{value:'keep'}});
  fireEvent.click(screen.getByRole('button',{name:'核對後採用此航段'}));
  expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('AK122');
  expect(pendingLeg('回程').getByLabelText('訂位代號')).toHaveValue('PERSONAL');
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  if(kind==='mixed-loss')expect(within(screen.getByRole('heading',{name:'Synthetic 1'}).closest('article')!).queryByRole('button',{name:'個人航班'})).toBeNull();
  else{
    openPendingPerson(1);fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
    expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('');
    fireEvent.click(screen.getByRole('button',{name:'核對後採用此航段'}));
    expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('AK122');
    expect(pendingLeg('回程').getByLabelText('訂位代號')).toHaveValue('');
    fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  }
  openPendingPerson(2);expect(screen.queryByText('未確認操作的未送航段')).toBeNull();
  expect(screen.getByText('儲存變更 · 1')).toBeEnabled();
  expect(pendingWrites()).toHaveLength(1);
});

it.each(['candidate-only','hand-edit','keep-latest'])('rebases only manual field changes and separately confirms private values on candidate replacement (%s)',async kind=>{
  const {members,page}=pendingFlightFixture(2);
  const initial={...page,Revision:crypto.randomUUID(),People:[{...members[0],Journey:{...members[0].Journey,Revision:crypto.randomUUID(),Legs:[{...pendingOut,flight:'OD699'}]}},{...members[1],Journey:{...members[1].Journey,Revision:crypto.randomUUID(),Legs:[pendingOut]}}]};
  const newest={...initial,Revision:crypto.randomUUID(),People:[{...initial.People[0],Journey:{...initial.People[0].Journey,Revision:crypto.randomUUID(),Legs:[
    {...pendingOut,flight:'CI999',route:'NEW-ROUTE'},{...pendingBack,flight:'EX789',bookingCode:'EXTERNAL',ticketNumber:'0012'}]}},initial.People[1]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('lost ACK')).mockResolvedValueOnce(initial).mockResolvedValueOnce(newest);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);await screen.findByRole('heading',{name:'Synthetic 0'});
  startPendingBatch(2,true);await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  fireEvent.click(await screen.findByRole('button',{name:'保留未送航段並退出核對'}));
  expect(await screen.findByText(/送出結果仍未確認，未送航段已保留/)).toHaveFocus();
  if(kind==='hand-edit'){
    openPendingPerson(0);
    fireEvent.change(pendingLeg('去程').getByLabelText('起飛時間'),{target:{value:'13:45'}});
    fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  }
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));await screen.findByText(/CI999/);
  openPendingPerson(0);
  expect(screen.getByText('儲存變更 · 1')).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'核對完畢，以目前版本續編個人草稿'}));
  expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('CI999');
  expect(pendingLeg('去程').getByLabelText('航線')).toHaveValue('NEW-ROUTE');
  expect(pendingLeg('去程').getByLabelText('起飛時間')).toHaveValue(kind==='hand-edit'?'13:45':'12:00');
  expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('EX789');
  expect(pendingLeg('回程').getByLabelText('訂位代號')).toHaveValue('EXTERNAL');
  const replace=screen.getByRole('button',{name:'核對後替換已存航段'});
  expect(replace).toBeDisabled();expect(pendingWrites()).toHaveLength(1);
  if(kind==='keep-latest'){
    fireEvent.click(screen.getByRole('button',{name:'捨棄此候選'}));
    fireEvent.click(screen.getByText('儲存變更 · 1'));
    expect(await screen.findByText('航班與已儲存資料相同，無須再次送出。')).toBeVisible();
    expect(pendingWrites()).toHaveLength(1);return;
  }
  fireEvent.change(screen.getByLabelText('確認 · 訂位代號'),{target:{value:kind==='candidate-only'?'keep':'clear'}});
  expect(replace).toBeDisabled();
  fireEvent.change(screen.getByLabelText('確認 · 機票號碼'),{target:{value:kind==='candidate-only'?'clear':'keep'}});
  expect(replace).toBeEnabled();
  fireEvent.click(replace);
  expect(screen.queryByRole('button',{name:'核對後替換已存航段'})).toBeNull();
  expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('CI999');
  expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('AK122');
  expect(pendingLeg('回程').getByLabelText('訂位代號')).toHaveValue(kind==='candidate-only'?'EXTERNAL':'');
  expect(pendingLeg('回程').getByLabelText('機票號碼')).toHaveValue(kind==='candidate-only'?'':'0012');
  expect(pendingWrites()).toHaveLength(1);
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(newest);
  fireEvent.click(screen.getByText('儲存變更 · 1'));await screen.findByText('已儲存');
  const [previous,fresh]=pendingWrites();
  expect(fresh.Operation).not.toBe(previous.Operation);expect(fresh.Journeys).toHaveLength(1);
  expect(fresh.Journeys[0]).toMatchObject({Entry:members[0].Entry,Revision:newest.People[0].Journey.Revision,Legs:[
    {flight:'CI999',route:'NEW-ROUTE',time:kind==='hand-edit'?'13:45':'12:00'},
    {flight:'AK122',bookingCode:kind==='candidate-only'?'EXTERNAL':'',ticketNumber:kind==='candidate-only'?'':'0012'}]});
});

it.each(['retained','discarded','failed-read','restored-empty'])('never reissues a revoked batch member candidate after permission returns before exit (%s)',async kind=>{
  const {members,page}=pendingFlightFixture(3);
  const first={...page,Revision:crypto.randomUUID(),People:[{...members[0],Journey:{...members[0].Journey,Revision:crypto.randomUUID(),Legs:[{...pendingOut,flight:'OD699'}]}},
    {...members[1],Journey:undefined},members[2]]};
  const restored={...first,Revision:crypto.randomUUID(),People:[first.People[0],kind==='restored-empty'?members[1]:{...members[1],Journey:{...members[1].Journey,Revision:crypto.randomUUID(),Legs:[pendingOut]}},members[2]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('lost ACK')).mockResolvedValueOnce(first);
  if(kind==='failed-read')mock.mockRejectedValueOnce(Error('read failed'));
  mock.mockResolvedValueOnce(restored);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);await screen.findByRole('heading',{name:'Synthetic 0'});
  startPendingBatch(2,true);await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(1);fillPendingLeg('回程','BR015','2027-07-11');
  fireEvent.change(pendingLeg('回程').getByLabelText('訂位代號'),{target:{value:'REVOKEDPERSONAL'}});
  fireEvent.click(screen.getByRole('button',{name:'返回待核對航班'}));
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  await screen.findByRole('button',{name:'保留未送航段並退出核對'});
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  if(kind==='failed-read'){
    await screen.findByText(overseasCopy('zh-Hant').error);
    expect(screen.queryByRole('button',{name:'保留未送航段並退出核對'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  }
  const retain=await screen.findByRole('button',{name:'保留未送航段並退出核對'});
  expect(screen.queryByRole('button',{name:'核對完畢，只處理剩餘未登記者'})).toBeNull();
  if(kind==='discarded'){
    const dialog=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try{
      fireEvent.click(screen.getByRole('button',{name:'取消編輯'}));expect(retain).toBeVisible();
      fireEvent.click(screen.getByRole('button',{name:'取消編輯'}));
    }finally{dialog.mockRestore();}
    expect(await screen.findByText('已捨棄未保存的輸入，前次送出結果仍未確認。')).toHaveFocus();
  }else{
    fireEvent.click(retain);expect(await screen.findByText(/送出結果仍未確認，未送航段已保留/)).toHaveFocus();
  }
  openPendingPerson(1);expect(screen.queryByText('未確認操作的未送航段')).toBeNull();
  if(kind==='restored-empty')expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('');
  else fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('');
  expect(pendingLeg('回程').getByLabelText('訂位代號')).toHaveValue('');
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(0);
  if(kind==='discarded')expect(screen.queryByText('未確認操作的未送航段')).toBeNull();
  else expect(screen.getByRole('button',{name:'核對後採用此航段'})).toBeEnabled();
  expect(pendingWrites()).toHaveLength(1);
});

it.each(['JX725','OD699'])('discards a mixed batch without transferring its return or blocking another traveler (%s)',async flight=>{
  const {members,page}=pendingFlightFixture(3);
  const next={...page,Revision:crypto.randomUUID(),People:[{...members[0],Journey:{...members[0].Journey,Revision:crypto.randomUUID(),Legs:[{...pendingOut,flight}]}},members[1],members[2]]};
  const mock=vi.mocked(overseasRequest).mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Error('lost ACK')).mockResolvedValueOnce(next);
  render(<OverseasPortal locale="zh-Hant" labels={labels}/>);
  fireEvent.submit(screen.getByLabelText('負責人密碼').closest('form')!);await screen.findByRole('heading',{name:'Synthetic 0'});
  startPendingBatch(2,true);await screen.findByText(overseasCopy('zh-Hant').checkRoster);
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(2);fillPendingLeg('去程','BR015','2027-07-10');fillPendingLeg('回程','BR016','2027-07-11');
  fireEvent.click(screen.getByRole('button',{name:'返回待核對航班'}));
  fireEvent.click(screen.getByRole('button',{name:'重新載入'}));
  const remaining=await screen.findByRole('button',{name:'核對完畢，只處理剩餘未登記者'});
  const dialog=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try{
    fireEvent.click(screen.getByRole('button',{name:'取消編輯'}));expect(remaining).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'取消編輯'}));
  }finally{dialog.mockRestore();}
  expect(screen.queryByRole('button',{name:'返回待核對航班'})).toBeNull();
  expect(await screen.findByText('已捨棄未保存的輸入，前次送出結果仍未確認。')).toHaveFocus();
  openPendingPerson(0);
  fireEvent.click(screen.getByRole('checkbox',{name:'回程'}));
  expect(pendingLeg('回程').getByLabelText('航班號碼')).toHaveValue('');
  fireEvent.click(screen.getByRole('button',{name:'返回團員名單'}));
  openPendingPerson(2);
  expect(pendingLeg('去程').getByLabelText('航班號碼')).toHaveValue('BR015');
  expect(pendingWrites()).toHaveLength(1);
  mock.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce(next);
  fireEvent.click(screen.getByText('儲存變更 · 1'));
  await waitFor(()=>expect(pendingWrites()).toHaveLength(2));
  const [old,fresh]=pendingWrites();
  expect(fresh.Operation).not.toBe(old.Operation);
  expect(fresh.Journeys.map(j=>j.Entry)).toEqual([members[2].Entry]);
});

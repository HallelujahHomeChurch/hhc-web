import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, expect, it, vi} from 'vitest';
import {preparePassportPhoto} from '@hallelujahhomechurch/passport-scanner';
import {getMessages} from '@/i18n/messages';
import {AnnualPeople, type AnnualPeopleProps} from './AnnualPeople';
import {CancellationDialog} from './CancellationDialog';
import {PassportFollowUp} from './PassportFields';
import {annualRequest} from './annualTransport';
import {flightOptions} from './participantChanges';

vi.mock('@hallelujahhomechurch/passport-scanner', () => ({preparePassportPhoto: vi.fn()}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: vi.fn()}));
vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));

const t = getMessages('zh-Hant').registrations;
const request = vi.mocked(annualRequest);
const subjectId = crypto.randomUUID();
const siblingId = crypto.randomUUID();
const entryId = crypto.randomUUID();
const eventId = crypto.randomUUID();
const revision = crypto.randomUUID();
const siblingRevision = crypto.randomUUID();
const auth = {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()};

const passport = {
  passportFamilyName: 'LIN',
  passportGivenName: 'MEI',
  passportExpiry: '2034-06-15',
  passportNumber: 'ORIG12345',
  nationality: 'TW',
  issuingCountry: 'TW',
};

function baseRow(): AnnualPeopleProps['row'] {
  return {
    eventId,
    eventVersion: crypto.randomUUID(),
    programRevision: crypto.randomUUID(),
    surfaceRevision: crypto.randomUUID(),
    mode: 'live',
    phase: 'open',
    opensAt: '2020-01-01T00:00:00Z',
    closesAt: '2099-01-01T00:00:00Z',
    endsAt: '2099-01-02T00:00:00Z',
    basicUntil: '2099-01-01T00:00:00Z',
    activityUntil: '2099-01-01T00:00:00Z',
    title: '年度特會',
    layout: [],
    ticketFollowUp: true,
    receipt: {
      entryId,
      entryVersion: crypto.randomUUID(),
      mode: 'live',
      state: 'confirmed',
      submittedAt: '2026-12-01T00:00:00Z',
    },
  } as AnnualPeopleProps['row'];
}

beforeEach(() => {
  vi.resetAllMocks();
});

it.each(['reconnect','automatic','failed read'])('keeps emergency edits during the %s check without replaying a write', async mode => {
  let reads = 0;
  const emergencyVersion = crypto.randomUUID();
  const selfPerson = {
    subjectId,
    kind: 'self',
    name: '王小明',
    canEditEmergency: true,
    emergencyVersion,
    emergencyContact: {name: '王爸爸', phone: '+886912345678'},
  };
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') {
      if (++reads === 2 && mode === 'failed read') throw new TypeError('offline');
      return {people: [selfPerson]};
    }
    if (body.action === 'annual_emergency_update') throw new TypeError('network lost');
    throw Error(`Unexpected action: ${String(body.action)}`);
  });

  const confirmSpy = vi.spyOn(window, 'confirm');
  try {
    render(
      <AnnualPeople
        auth={auth}
        locale="zh-Hant"
        labels={t}
        entryId={entryId}
        row={{...baseRow(), ticketFollowUp: false}}
        api={{} as AnnualPeopleProps['api']}
        refresh={vi.fn()}
        members={[{subjectId, revision, state: 'active', choice: 'independent', firstTime: true}]}
        resume={0}
      />,
    );

    const editBtn = await screen.findByRole('button', {name: /王小明 · 緊急聯絡人/});
    fireEvent.click(editBtn);
    const nameInput = screen.getByLabelText(t.emergency.name);
    fireEvent.change(nameInput, {target: {value: '王媽媽'}});
    fireEvent.click(screen.getByRole('button', {name: t.emergency.save}));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t.saveChecking);
    expect(screen.getByRole('button', {name: t.emergency.save})).toBeDisabled();

    expect(within(alert).queryByRole('button')).toBeNull();
    expect(screen.getByRole('button', {name: t.discardEdit})).toBeEnabled();
    if (mode !== 'automatic') fireEvent(window, new Event('online'));
    if (mode === 'failed read') {
      const failed = await screen.findByText(t.failed, {exact:false});
      fireEvent.click(within(failed).getByRole('button', {name: t.retry}));
    }
    await screen.findByText(t.saveNotSent, {}, {timeout:3500});
    expect(request.mock.calls.filter(([b]) => b.action === 'annual_emergency_update')).toHaveLength(1);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByLabelText(t.emergency.name)).toHaveValue('王媽媽');
    expect(screen.getByRole('button', {name: t.emergency.save})).toBeEnabled();
  } finally {
    confirmSpy.mockRestore();
  }
});

it('auto-reconciles on reconnect when an uncertain write actually committed and renders an in-place badge without flashing skeletons', async () => {
  let currentEmergencyVersion = crypto.randomUUID();
  let currentContact = {name: '王爸爸', phone: '+886912345678'};
  let holdReload: PromiseWithResolvers<{people: object[]}> | undefined;

  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') {
      if (holdReload) return holdReload.promise;
      return {
        people: [
          {
            subjectId,
            kind: 'self',
            name: '王小明',
            canEditEmergency: true,
            emergencyVersion: currentEmergencyVersion,
            emergencyContact: currentContact,
          },
          {
            subjectId: siblingId,
            kind: 'child',
            name: '王小華',
            canEditEmergency: false,
          },
        ],
      };
    }
    if (body.action === 'annual_emergency_update') {
      // Simulate server committing before connection drops.
      currentEmergencyVersion = crypto.randomUUID();
      currentContact = {name: '林阿姨', phone: '+886912345678'};
      throw new TypeError('connection dropped after commit');
    }
    throw Error(`Unexpected action: ${String(body.action)}`);
  });

  const confirmSpy = vi.spyOn(window, 'confirm');
  try {
    render(
      <AnnualPeople
        auth={auth}
        locale="zh-Hant"
        labels={t}
        entryId={entryId}
        row={{...baseRow(), ticketFollowUp: false}}
        api={{} as AnnualPeopleProps['api']}
        refresh={vi.fn()}
        members={[
          {subjectId, revision, state: 'active', choice: 'independent', firstTime: true},
          {subjectId: siblingId, revision: siblingRevision, state: 'active', choice: 'independent', firstTime: true},
        ]}
        resume={0}
      />,
    );

    const editBtn = await screen.findByRole('button', {name: /王小明 · 緊急聯絡人/});
    fireEvent.click(editBtn);
    fireEvent.change(screen.getByLabelText(t.emergency.name), {target: {value: '林阿姨'}});
    fireEvent.click(screen.getByRole('button', {name: t.emergency.save}));

    expect(await screen.findByRole('alert')).toHaveTextContent(t.saveChecking);

    holdReload = Promise.withResolvers();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    // Existing participant cards stay mounted during reload instead of disappearing into skeletons.
    expect(screen.getByText('王小明')).toBeVisible();
    expect(screen.getByText('王小華')).toBeVisible();

    await act(async () => {
      holdReload?.resolve({
        people: [
          {
            subjectId,
            kind: 'self',
            name: '王小明',
            canEditEmergency: true,
            emergencyVersion: currentEmergencyVersion,
            emergencyContact: currentContact,
          },
          {
            subjectId: siblingId,
            kind: 'child',
            name: '王小華',
            canEditEmergency: false,
          },
        ],
      });
      holdReload = undefined;
    });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', {name: t.emergency.save})).toBeNull();
    const emergencySection = screen.getByRole('region', {name: '王小明 · ' + t.emergency.title});
    expect(within(emergencySection).getByText(t.originalEntry)).toBeVisible();
    expect(within(emergencySection).getByText('林阿姨')).toBeVisible();
  } finally {
    confirmSpy.mockRestore();
  }
});

it('renders a single error alert when card-embedded passport save fails and preserves typed fields on recheck', async () => {
  const status = {entryId, revision, state: 'review', canConfirmPassport: true, until: '2099-01-01'};
  const documentView = {eventId, entryId, subjectId, state: 'review', revision, passport};
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [{subjectId, kind: 'self', name: '王小明'}]};
    if (body.action === 'annual_ticket_status') return body.viewPassport ? documentView : status;
    if (body.action === 'annual_ticket_manual') throw new TypeError('failed to fetch');
    throw Error(`Unexpected action: ${String(body.action)}`);
  });

  render(
    <AnnualPeople
      auth={auth}
      locale="zh-Hant"
      labels={t}
      entryId={entryId}
      row={baseRow()}
      api={{} as AnnualPeopleProps['api']}
      refresh={vi.fn()}
      members={[{subjectId, revision, state: 'active', choice: 'office', firstTime: true}]}
      resume={0}
    />,
  );

  await screen.findByText(passport.passportNumber);
  fireEvent.click(screen.getByRole('button', {name: /王小明 · 護照/}));
  const numberInput = screen.getByLabelText(t.passportNumber);
  fireEvent.change(numberInput, {target: {value: 'NEWPASS99'}});
  fireEvent.click(screen.getByRole('button', {name: t.emergency.save}));

  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
  expect(screen.getByRole('alert')).toHaveTextContent(t.saveChecking);
  expect(screen.queryByText(t.party.reconnect)).toBeNull();

  fireEvent(window, new Event('online'));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t.saveNotSent));
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByLabelText(t.passportNumber)).toHaveValue('NEWPASS99');
  expect(screen.getByRole('button', {name: t.emergency.save})).toBeEnabled();
});

it('preserves typed manual fields on standalone PassportFollowUp when a transient save fails without a revision change', async () => {
  const status = {entryId, revision, state: 'review', canConfirmPassport: true, until: '2099-01-01'};
  const documentView = {eventId, entryId, subjectId, state: 'review', revision, passport};
  const nextStatus = Promise.withResolvers<typeof status>();
  const nextView = Promise.withResolvers<typeof documentView>();
  let attempted = false;
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_ticket_status') {
      if (attempted) return body.viewPassport ? nextView.promise : nextStatus.promise;
      return body.viewPassport ? documentView : status;
    }
    if (body.action === 'annual_ticket_manual') {
      attempted = true;
      throw new TypeError('temporary failure');
    }
    throw Error(`Unexpected action: ${String(body.action)}`);
  });

  render(<PassportFollowUp eventId={eventId} entryId={entryId} labels={t} locale="zh-Hant" auth={auth} />);
  await screen.findByText(passport.passportNumber);
  fireEvent.click(screen.getByText(t.party.edit));
  fireEvent.change(screen.getByLabelText(t.passportNumber), {target: {value: 'KEEPME123'}});
  const save = screen.getByRole('button', {name: t.emergency.save});
  fireEvent.click(save);

  await waitFor(() => expect(request.mock.calls.filter(([b]) => b.action === 'annual_self')).toHaveLength(2));
  expect(save).toBeDisabled();
  await act(async () => nextStatus.resolve(status));
  expect(await screen.findByText(t.passportDetailsLoading)).toBeVisible();
  expect(screen.queryByText(t.saveNotSent)).toBeNull();
  expect(screen.queryByLabelText(t.passportNumber)).toBeNull();
  await act(async () => nextView.resolve(documentView));
  expect(await screen.findByRole('alert')).toHaveTextContent(t.saveNotSent);
  expect(screen.getByRole('button', {name: t.emergency.save})).toBeEnabled();
  expect(request.mock.calls.filter(([b]) => b.action === 'annual_ticket_manual')).toHaveLength(1);
  expect(screen.getByLabelText(t.passportNumber)).toHaveValue('KEEPME123');
});

it('shows an in-place badge on the passport section after supplementing a passport photo', async () => {
  const file = new File([Uint8Array.of(255, 216, 255, 217)], 'passport.jpg', {type: 'image/jpeg'});
  vi.mocked(preparePassportPhoto).mockResolvedValue(file);
  let supplemented = false;
  const supplementVersion = crypto.randomUUID();
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') {
      return {
        people: [
          supplemented
            ? {subjectId, kind: 'self', name: '王小明', passportStatus: 'provided'}
            : {
                subjectId,
                kind: 'self',
                name: '王小明',
                passportStatus: 'missing',
                passportMissing: ['passportPhoto'],
                canSupplementPhoto: true,
                supplementPassportVersion: supplementVersion,
              },
        ],
      };
    }
    if (body.action === 'annual_ticket_status') {
      return {entryId, revision, state: supplemented ? 'ready' : 'missing'};
    }
    if (body.action === 'annual_photo_supplement') {
      supplemented = true;
      return {attachmentVersion: crypto.randomUUID()};
    }
    throw Error(`Unexpected action: ${String(body.action)}`);
  });

  render(
    <AnnualPeople
      auth={auth}
      locale="zh-Hant"
      labels={t}
      entryId={entryId}
      row={baseRow()}
      api={{} as AnnualPeopleProps['api']}
      refresh={vi.fn()}
      members={[{subjectId, revision, state: 'active', choice: 'office', firstTime: true}]}
      resume={0}
    />,
  );

  await screen.findByRole('button', {name: '補照片'});
  await waitFor(() => expect(screen.queryByText(t.loading)).toBeNull());
  await userEvent.click(screen.getByRole('button', {name: '補照片'}));
  fireEvent.change(screen.getByLabelText('選擇護照照片'), {target: {files: [file]}});
  await screen.findByText('照片已選好');
  fireEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', {name: t.saveChanges}));

  const passportSection = await screen.findByRole('region', {name: '王小明 · ' + t.passportTitle});
  await waitFor(() => expect(within(passportSection).getByText(t.originalEntry)).toBeVisible());
});

it('displays submitting feedback instead of generic event-loading text in CancellationDialog', () => {
  render(
    <CancellationDialog
      labels={t}
      title={t.confirmCancel}
      busy
      dismiss={vi.fn()}
      confirm={vi.fn()}
    >
      <p>確認取消</p>
    </CancellationDialog>,
  );

  expect(screen.getByRole('button', {name: t.submittingRequest})).toBeDisabled();
  expect(screen.queryByText(t.loading)).toBeNull();
});

it.each(['saved', 'unchanged', 'pending flight', 'shared stay', 'failed stay', 'different family stay', 'same family stay',
  'create stay', 'join stay', 'different join stay', 'unverified create stay'])('waits for the authoritative read before resolving an uncertain write (%s)', async mode => {
  const shared = mode.endsWith('stay');
  const family = mode.endsWith('family stay');
  const create = mode.endsWith('create stay');
  const join = mode.endsWith('join stay');
  const groupId = crypto.randomUUID();
  const flight = mode === 'pending flight';
  request.mockImplementation(async body => body.action === 'annual_self'
    ? {subjectId} : {people: [{subjectId, kind: 'self', name: '測試'}]});
  const change = vi.fn().mockRejectedValue(new TypeError('response lost'));
  const props: AnnualPeopleProps = {
    auth, locale: 'zh-Hant', labels: t, entryId, resume: 0,
    row: {...baseRow(), ticketFollowUp: false, stayEnabled: shared},
    members: [{subjectId, revision, state: 'active', position: 1, choice: 'independent', firstTime: true,
      canChangeFlight: flight,
      ...(shared && {stay: {choice: 'office' as const}})}],
    api: {
      person: change,
      stay: ({stay}: {stay: {action: string}}) => stay.action === 'preview'
        ? Promise.resolve({groupId, people: 1}) : stay.action === 'family'
        ? Promise.resolve({familyLocked: false, suggestFamily: false, members: family
          ? [{name: '家人', subjectId: siblingId, available: true, selected: true}] : []}) : change(),
    } as unknown as AnnualPeopleProps['api'],
    refresh: vi.fn(),
    ...(shared && {stayStatus: {choice:'office' as const, revision, people: 1, locked: false}}),
  };
  const {rerender} = render(<AnnualPeople {...props}/>);
  const section = shared ? /測試 · 住宿安排/ : flight ? /測試 · 機票如何安排/ : /測試 · 活動資料/;
  fireEvent.click(await screen.findByRole('button', {name: section}));
  if (create || join) {
    fireEvent.click(await screen.findByLabelText(t.party.friends));
    fireEvent.click(screen.getByLabelText(create ? t.party.create : t.party.haveCode));
    if (join) {
      fireEvent.change(screen.getByLabelText(t.party.code), {target: {value: 'ABCDEFGHIJKLMN24'}});
      fireEvent.click(screen.getByText(t.party.join));
    }
  } else fireEvent.click(await screen.findByLabelText(shared ? '與家人同住' : flight ? t.overseas : '否'));
  const submit = screen.getByRole('button', {name: shared || flight ? t.sendRequest : t.emergency.save});
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(t.saveChecking);
  await act(async () => { window.dispatchEvent(new Event('online')); });
  await waitFor(() => expect(request.mock.calls.filter(([body]) => body.action === 'annual_people')).toHaveLength(2));
  expect(props.refresh).toHaveBeenCalledTimes(1);
  expect(submit).toBeDisabled();
  expect(screen.queryByText(t.saveNotSent)).toBeNull();

  const receipt = {...props.row.receipt!};
  const fresh = {...props, row: {...props.row, receipt},
    members: [{...props.members[0],
      ...(flight && {revision: crypto.randomUUID(), ticketChange: 'pending' as const, pendingFlightOptionId: flightOptions.overseas}),
      ...(mode === 'saved' && {revision: crypto.randomUUID(), firstTime: false})}]};
  rerender(<AnnualPeople {...fresh}/>);
  if (shared) {
    expect(submit).toBeDisabled();
    expect(screen.queryByText(t.saveNotSent)).toBeNull();
    const friends = {choice: 'friends' as const, groupId: mode === 'different join stay' ? crypto.randomUUID() : groupId};
    const status = {...props.stayStatus!, ...(family && {
      revision: crypto.randomUUID(),
      pending: {choice: 'family' as const, familySubjects: mode === 'same family stay' ? [siblingId] : []},
    }), ...((create || join) && {
      revision: crypto.randomUUID(),
      ...(mode === 'create stay' ? {pending: {...friends, create: true}} : friends),
    })};
    rerender(<AnnualPeople {...fresh} stayReceipt={receipt}
      stayStatus={mode === 'failed stay' ? undefined : status}/>);
  }
  if (mode === 'unverified create stay' || mode === 'different join stay') {
    expect(screen.getByRole('alert')).toHaveTextContent(t.saveConflict);
    expect(screen.queryByText(t.requestSubmitted)).toBeNull();
    expect(submit).toBeDisabled();
  } else if (mode === 'failed stay' || mode === 'different family stay') {
    expect(screen.getByRole('alert')).toBeVisible();
    if (mode === 'failed stay') {
      expect(screen.getByRole('button', {name: t.checkSaveAgain})).toBeEnabled();
      fireEvent.click(screen.getByRole('button', {name: t.checkSaveAgain}));
      expect(screen.getByRole('alert')).toHaveTextContent(t.saveChecking);
      expect(props.refresh).toHaveBeenCalledTimes(2);
    } else {
      expect(screen.queryByRole('button', {name: t.checkSaveAgain})).toBeNull();
      expect(screen.getByRole('button', {name: t.discardEdit})).toBeEnabled();
    }
    expect(submit).toBeDisabled();
    expect(screen.queryByText(t.saveNotSent)).toBeNull();
  } else if (flight || mode === 'same family stay' || mode === 'join stay' || mode === 'create stay') {
    expect(screen.getByText(t.requestSubmitted)).toBeVisible();
    expect(screen.queryByRole('button', {name: t.sendRequest})).toBeNull();
  } else if (mode === 'saved') {
    expect(screen.queryByRole('button', {name: t.emergency.save})).toBeNull();
    expect(screen.getByText(t.originalEntry)).toBeVisible();
  } else {
    expect(screen.getByRole('alert')).toHaveTextContent(t.saveNotSent);
    expect(submit).toBeEnabled();
  }
  expect(change).toHaveBeenCalledTimes(1);
});

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {annualRequest} from './annualTransport';
import {RegistrationMasked} from './RegistrationControls';
import {PassportFields, PassportFollowUp} from './PassportFields';

vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));
vi.mock('./PassportScan', () => ({
  PassportScan: ({onFields}: {onFields: (fields: typeof passport) => void}) =>
    <button type="button" onClick={() => onFields(passport)}>scan</button>,
}));

const passport = {
  passportFamilyName: 'TEST', passportGivenName: 'SAMPLE', passportExpiry: '2099-03-05',
  passportNumber: 'SYNTHETIC', nationality: 'JP', issuingCountry: 'TW',
};
const labels = getMessages('zh-Hant').registrations;
const eventId = crypto.randomUUID(), entryId = crypto.randomUUID(), subjectId = crypto.randomUUID();
const revision = crypto.randomUUID(), travelVersion = crypto.randomUUID();
const status = {entryId, revision, state: 'review', canConfirmPassport: true, until: '2099-01-01'};
const scope = {eventId, entryId, subjectId};
const documentView = {...scope, state: status.state, revision, passport};
const props = {
  eventId, entryId, labels, locale: 'zh-Hant' as const,
  auth: {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()},
};
const request = vi.mocked(annualRequest);
const confirm = '護照資料正確，確認訂票資料';
const reveal = async () => fireEvent.click(await screen.findByRole('button', {name: labels.revealPassport}));
const documentReads = () => request.mock.calls.filter(([body]) => body.viewPassport === true);

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_ticket_status') return body.viewPassport ? documentView : status;
    throw Error();
  });
});

it('shows the six current fields and opens correction directly without a confirmation task or write', async () => {
  const onTicket = vi.fn();
  render(<PassportFollowUp {...props} onTicket={onTicket} />);
  await waitFor(() => expect(documentReads()).toHaveLength(1));
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  await reveal();
  await screen.findByText(passport.passportNumber);
  expect(request.mock.calls[2][0]).toEqual({action: 'annual_ticket_status', ...scope, viewPassport: true});
  for (const value of ['TEST', 'SAMPLE', 'SYNTHETIC', '2099-03-05', '日本', '中華民國']) expect(document.body).toHaveTextContent(value);
  expect(onTicket).toHaveBeenLastCalledWith(subjectId, 'review', status.until);
  expect(screen.queryByText('核對')).toBeNull();
  fireEvent.click(screen.getByText(labels.party.edit));
  expect(screen.getByLabelText(labels.passportNumber)).toHaveValue(passport.passportNumber);
  expect(screen.queryByText(confirm)).toBeNull();
  expect(screen.getByText(labels.emergency.save)).toBeDisabled();
  fireEvent.click(screen.getByText(labels.party.back));
  expect(request).toHaveBeenCalledTimes(3);
});

it('rejects an unchanged revision after a correction and discards hidden data until the next valid status', async () => {
  const other = {...documentView, revision: crypto.randomUUID(), passport: {...passport, passportNumber: 'FRESH'}};
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce(documentView)
    .mockResolvedValueOnce({entryId, revision, state: 'ready'})
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({...status, revision: other.revision}).mockResolvedValueOnce(other);
  const view = (masked: boolean, resume: number) => (
    <RegistrationMasked value={masked}><PassportFollowUp {...props} resume={resume}/></RegistrationMasked>
  );
  const {rerender} = render(view(false, 0));
  await reveal();
  await screen.findByText(passport.passportNumber);
  fireEvent.click(await screen.findByText(labels.party.edit));
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'CHANGED'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
  await screen.findByText(labels.party.reconnect);
  await reveal();
  expect(await screen.findByText('FRESH')).toBeVisible();
  expect(screen.queryByText(labels.originalEntry)).toBeNull();
  rerender(view(true, 0));
  expect(document.body).not.toHaveTextContent('FRESH');
  rerender(view(false, 1));
  expect(document.body).not.toHaveTextContent('FRESH');
  await reveal();
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
});

it.each(['passportName','passportUnsplitName'])('requires new name fields when the original contains %s', async (key) => {
  const legacy = {...passport, [key]: 'TEST SAMPLE', passportFamilyName: '', passportGivenName: ''};
  const next = {...status, state: 'ready', revision: travelVersion};
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({...documentView, passport: legacy})
    .mockResolvedValueOnce(next)
    .mockResolvedValueOnce({...documentView, ...next});
  render(<PassportFollowUp {...props}/>);
  await reveal();
  await screen.findByText(legacy.passportNumber);
  expect(screen.queryByText('TEST SAMPLE')).toBeNull();
  fireEvent.click(screen.getByText(labels.party.edit));
  expect(screen.queryByText('TEST SAMPLE')).toBeNull();
  expect(screen.getByLabelText(labels.passportFamilyName)).toHaveValue('');
  expect(screen.getByLabelText(labels.passportGivenName)).toHaveValue('');
  const submit = screen.getByText(labels.emergency.save);
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText(labels.passportFamilyName), {target: {value: 'TEST'}});
  expect(screen.getByText(labels.passportBlankConfirm.replace('{field}',labels.passportGivenName))).toBeVisible();
  fireEvent.change(screen.getByLabelText(labels.passportGivenName), {target: {value: 'SAMPLE'}});
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({
    action: 'annual_ticket_manual', ...scope, revision, passport,
  }), expect.anything(), expect.any(AbortSignal)));
});

it.each([
  {passport: {...passport, issuingCountry: ''}},
  {passport: {...passport, passportExpiry: '2020-01-01'}},
  {passport: {...passport, passportNumber: 100}},
  {passport: {...passport, passportFamilyName: undefined}},
  {eventId: crypto.randomUUID()},
  {subjectId: crypto.randomUUID()},
  {entryId: crypto.randomUUID()},
  {revision: crypto.randomUUID()},
  {state: 'ready'},
])('blocks mismatched or malformed document views (%#)', async (change) => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({...documentView, ...change});
  render(<PassportFollowUp {...props} />);
  await reveal();
  await screen.findByText(labels.passportUnavailable);
  expect(screen.getByText(labels.passportProvided)).toBeVisible();
  expect(screen.getByText(labels.party.edit)).toBeDisabled();
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  expect(screen.queryByLabelText(labels.passportNumber)).toBeNull();
});

it.each([{agentVersion: crypto.randomUUID()}, {participant: '家人'}, {returnId: crypto.randomUUID()}])(
  'does not request a document for an inconsistent status (%#)', async (change) => {
    request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({...status, ...change});
    render(<PassportFollowUp {...props} />);
    await screen.findByText(labels.retry);
    expect(request).toHaveBeenCalledTimes(2);
  },
);

it.each([400, 403, 503])('keeps the status and retries a failed view only on request (%s)', async (code) => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockRejectedValueOnce({status: code});
  render(<PassportFollowUp {...props} />);
  const warning = code === 403 ? labels.passportRestricted : labels.passportUnavailable;
  await waitFor(() => expect(documentReads()).toHaveLength(1));
  expect(screen.queryByText(warning)).toBeNull();
  await reveal();
  await screen.findByText(warning);
  expect(screen.getByText(labels.passportProvided)).toBeVisible();
  expect(screen.queryByLabelText(labels.passportNumber)).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByText(labels.retry));
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
  expect(request.mock.calls.map(([body]) => body.action)).toEqual([
    'annual_self', 'annual_ticket_status', 'annual_ticket_status',
    'annual_self', 'annual_ticket_status', 'annual_ticket_status',
  ]);
});

it('does not retry a denied status query with a different shape', async () => {
  request.mockResolvedValueOnce({subjectId}).mockRejectedValueOnce({status: 403});
  render(<PassportFollowUp {...props} />);
  await screen.findByText(labels.retry);
  expect(request).toHaveBeenCalledTimes(2);
});

it('confirms the reviewed manual document with the same submit and accepts only a new revision', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({entryId, revision, state: 'missing', canConfirmPassport: true})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'ready'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText('scan'));
  expect(screen.getByLabelText(labels.passportNumber)).toHaveValue(passport.passportNumber);
  fireEvent.click(screen.getByText(labels.emergency.save));
  expect(await screen.findByText(labels.passportProvided)).toBeVisible();
  expect(request.mock.calls[2][0]).toEqual({
    ...scope, action: 'annual_ticket_manual', revision, delegateToOffice: true, passport, passportConfirmed: true,
  });
});

it('keeps an undivided name in the given-name field without a mode switch', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({entryId, revision, state: 'missing', canConfirmPassport: true})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'review'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText('scan'));
  fireEvent.change(screen.getByLabelText(labels.passportFamilyName), {target: {value: ''}});
  fireEvent.change(screen.getByLabelText(labels.passportGivenName), {target: {value: 'SINGLE NAME'}});
  const blank = labels.passportBlankConfirm.replace('{field}',labels.passportFamilyName);
  expect(screen.getByText(labels.emergency.save)).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', {name: blank}));
  fireEvent.click(screen.getByText(labels.emergency.save));
  await screen.findByText(labels.originalEntry);
  expect(request.mock.calls[2][0]).toEqual({
    ...scope, action: 'annual_ticket_manual', revision, delegateToOffice: true,
    passport: {...passport, passportNameBlank: 'family', passportFamilyName: '', passportGivenName: 'SINGLE NAME'},
  });
});

it.each([
  ['family','passportFamilyName','passportGivenName'],
  ['given','passportGivenName','passportFamilyName'],
] as const)('asks about a blank %s before sealing it for staff review', async (blank,field,other) => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({entryId, revision, state:'missing', canConfirmPassport:true})
    .mockResolvedValueOnce({entryId, revision:crypto.randomUUID(), state:'review'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText('scan'));
  fireEvent.change(screen.getByLabelText(labels[field]), {target:{value:''}});
  const confirm = screen.getByRole('checkbox', {name: labels.passportBlankConfirm.replace('{field}',labels[field])});
  const submit = screen.getByText(labels.emergency.save);
  expect(submit).toBeDisabled();
  fireEvent.click(confirm);
  expect(submit).toBeEnabled();
  fireEvent.change(screen.getByLabelText(labels[other]), {target:{value:'CHANGED'}});
  fireEvent.change(screen.getByLabelText(labels[other]), {target:{value:passport[other]}});
  expect(confirm).not.toBeChecked();
  expect(submit).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(confirm);
  fireEvent.click(submit);
  await screen.findByText(labels.originalEntry);
  expect(request.mock.calls[2][0]).toEqual({
    ...scope, action:'annual_ticket_manual', revision, delegateToOffice:true,
    passport:{...passport,[field]:'',[other]:passport[other],passportNameBlank:blank},
  });
});

it('does not confirm a saved version that was not displayed', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({entryId, revision, state: 'missing', travelVersion, canConfirmPassport: true})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'review'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText(new RegExp(labels.usePassport)));
  await waitFor(() => expect(request.mock.calls.some(([body]) => body.action === 'annual_ticket_amend')).toBe(true));
  expect(request.mock.calls[2][0]).toEqual({
    ...scope, action: 'annual_ticket_amend', revision, travelVersion, delegateToOffice: true,
  });
});

it('keeps dependent and returned document handling separate from self confirmation', async () => {
  const returnId = crypto.randomUUID(), agentVersion = crypto.randomUUID();
  request.mockResolvedValueOnce({...status, state: 'returned', returnId, agentVersion})
    .mockResolvedValueOnce({...status, revision: crypto.randomUUID()});
  render(<PassportFollowUp {...props} dependent={subjectId} />);
  fireEvent.click(await screen.findByText('補正'));
  fireEvent.click(await screen.findByText('scan'));
  expect(request.mock.calls[0][0]).toEqual({action: 'annual_ticket_status', ...scope});
  fireEvent.click(screen.getByText(labels.emergency.save));
  await screen.findByText(labels.originalEntry);
  expect(request.mock.calls[1][0]).toEqual({
    ...scope, action: 'annual_ticket_manual', revision, passport, delegateToOffice: true, returnId, agentVersion,
  });
  fireEvent.click(screen.getByText('更正'));
  fireEvent.click(screen.getByText('scan'));
  expect(screen.queryByText(confirm)).toBeNull();
});

it('keeps the camera input mounted while a tab switch triggers a new status check', async () => {
  request.mockImplementation(async ({action}) => action === 'annual_self' ? {subjectId}
    : {entryId, revision, state: 'missing', canConfirmPassport: true});
  const view = (masked: boolean, resume: number) => (
    <RegistrationMasked value={masked}><PassportFollowUp {...props} resume={resume}/></RegistrationMasked>
  );
  const {rerender} = render(view(false, 0));
  fireEvent.click(await screen.findByText('補填'));
  const scan = await screen.findByText('scan');
  rerender(view(true, 0));
  expect(scan).toBeInTheDocument();
  expect(scan).not.toBeVisible();
  rerender(view(false, 1));
  await waitFor(() => expect(scan).toBeVisible());
  expect(request).toHaveBeenCalledTimes(4);
});

it('ignores a correction response after leaving and rechecks the latest document', async () => {
  let finish!: (result: unknown) => void;
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce(documentView)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({subjectId})
    .mockResolvedValueOnce({...status, revision: travelVersion})
    .mockResolvedValueOnce({...documentView, revision: travelVersion, passport: {...passport, passportNumber: 'SAMPLE2'}});
  const view = (masked: boolean, resume: number) => (
    <RegistrationMasked value={masked}><PassportFollowUp {...props} resume={resume}/></RegistrationMasked>
  );
  const {rerender} = render(view(false, 0));
  await reveal();
  await screen.findByText(passport.passportNumber);
  fireEvent.click(await screen.findByText(labels.party.edit));
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'CHANGED'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
  rerender(view(true, 0));
  expect(request.mock.calls[3][2].aborted).toBe(true);
  rerender(view(false, 1));
  await reveal();
  await screen.findByText('SAMPLE2');
  await act(async () => finish({entryId, revision, state: 'ready'}));
  expect(screen.queryByText(labels.originalEntry)).toBeNull();
  expect(screen.queryByText(confirm)).toBeNull();
  expect(screen.getByText('SAMPLE2')).toBeVisible();
});

it('does not load a document on a collapsed card, releases it when closed, and reads again on expand', async () => {
  const {rerender} = render(<PassportFollowUp {...props} summary name="測試" />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button')).toBeNull();
  expect(request.mock.calls[1][0]).toEqual({action:'annual_ticket_status', ...scope});
  expect(request).toHaveBeenCalledTimes(2);
  rerender(<PassportFollowUp {...props} />);
  await reveal();
  await screen.findByText(passport.passportNumber);
  rerender(<PassportFollowUp {...props} summary />);
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  rerender(<PassportFollowUp {...props} />);
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  await reveal();
  await screen.findByText(passport.passportNumber);
  expect(request).toHaveBeenCalledTimes(4);
});

it.each(['ready','review'])('prefills the original document for a legacy %s correction without granting confirmation', async state => {
  const corrected = {...passport, passportNumber: 'CHANGED'};
  request.mockResolvedValueOnce({subjectId})
    .mockResolvedValueOnce({...status, state, canConfirmPassport: false})
    .mockResolvedValueOnce({...documentView, state})
    .mockResolvedValueOnce({entryId, state: 'review', revision: travelVersion})
    .mockResolvedValueOnce({...documentView, revision: travelVersion, passport: corrected});
  render(<PassportFollowUp {...props} />);
  await reveal();
  await screen.findByText(passport.passportNumber);
  fireEvent.click(screen.getByText(labels.party.edit));
  expect(screen.getByLabelText(labels.passportFamilyName)).toHaveValue('TEST');
  expect(screen.getByLabelText(labels.passportGivenName)).toHaveValue('SAMPLE');
  const number = screen.getByLabelText(labels.passportNumber);
  expect(number).toHaveValue(passport.passportNumber);
  const submit = screen.getByText(labels.emergency.save);
  expect(submit).toBeDisabled();
  fireEvent.change(number, {target: {value: 'CHANGED'}});
  expect(submit).toBeEnabled();
  fireEvent.change(number, {target: {value: passport.passportNumber}});
  expect(submit).toBeDisabled();
  fireEvent.change(number, {target: {value: 'CHANGED'}});
  fireEvent.click(submit);
  await reveal();
  expect(await screen.findByText('CHANGED')).toBeVisible();
  expect(request.mock.calls[3][0]).toEqual({...scope, action:'annual_ticket_manual',
    revision, delegateToOffice:true, passport: corrected});
  expect(request.mock.calls[4][0]).toEqual({...scope, action:'annual_ticket_status', viewPassport:true});
});

it('shows the original when a correction deadline expired, without any write action', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({...status, until:'2000-01-01'});
  render(<PassportFollowUp {...props} />);
  await reveal();
  await screen.findByText(passport.passportNumber);
  expect(screen.getByText(labels.passportClosed)).toBeVisible();
  expect(screen.queryByRole('button', {name: labels.party.edit})).toBeNull();
});

it('keeps a successful update when reading the new document fails, and retries reads only', async () => {
  const ready = {...status, state: 'ready', revision: travelVersion};
  const next = {...documentView, state: 'ready', revision: travelVersion,
    passport: {...passport, passportNumber: 'UPDATED'}};
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockResolvedValueOnce(documentView)
    .mockResolvedValueOnce(ready).mockRejectedValueOnce({status: 503})
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(ready).mockResolvedValueOnce(next);
  render(<PassportFollowUp {...props} />);
  await reveal();
  await screen.findByText(passport.passportNumber);
  fireEvent.click(screen.getByText(labels.party.edit));
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'UPDATED'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
  await reveal();
  expect(await screen.findByText(labels.passportUnavailable)).toBeVisible();
  expect(screen.getByText(labels.originalEntry)).toBeVisible();
  expect(screen.getByText(labels.passportProvided)).toBeVisible();
  expect(screen.getByText(labels.party.edit)).toBeDisabled();
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  expect(screen.queryByLabelText(labels.passportNumber)).toBeNull();
  fireEvent.click(screen.getByText(labels.retry));
  expect(await screen.findByText('UPDATED')).toBeVisible();
  expect(request.mock.calls.filter(([body]) => body.action === 'annual_ticket_manual')).toHaveLength(1);
});

it('cancels stale reads when moving to another registration', async () => {
  const changedId = crypto.randomUUID();
  const read = Promise.withResolvers<unknown>();
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockImplementationOnce(() => read.promise)
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({...status, entryId: changedId})
    .mockResolvedValueOnce({...documentView, entryId: changedId, passport: {...passport, passportNumber:'NEXT'}});
  const {rerender} = render(<PassportFollowUp {...props} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  rerender(<PassportFollowUp {...props} entryId={changedId} />);
  expect(request.mock.calls[2][2].aborted).toBe(true);
  await reveal();
  await screen.findByText('NEXT');
  await act(async () => read.resolve(documentView));
  expect(screen.getByText('NEXT')).toBeVisible();
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
});

it('never opens an empty editor when a direct receipt edit cannot read the current passport', async () => {
  const card = {editing:true, open:vi.fn(), draft:{}, change:vi.fn(), saveRef:null, busy:false, onBusy:vi.fn()};
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({...documentView, revision:crypto.randomUUID()});
  const {rerender} = render(<PassportFollowUp {...props} card={card} />);
  await screen.findByText(labels.passportUnavailable);
  expect(screen.queryByLabelText(labels.passportNumber)).toBeNull();
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  fireEvent.click(screen.getByRole('button', {name:labels.retry}));
  expect(await screen.findByLabelText(labels.passportNumber)).toHaveValue(passport.passportNumber);
  rerender(<PassportFollowUp {...props} card={{...card,editing:false}} />);
  expect(screen.queryByLabelText(labels.passportNumber)).toBeNull();
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  expect(documentReads()).toHaveLength(2);
});

it('keeps locked cards status-only until reveal and drops details on conceal or collapse', async () => {
  const card = {editing:false, open:vi.fn(), draft:{}, change:vi.fn(), saveRef:null, busy:false, onBusy:vi.fn()};
  const panel = <PassportFollowUp {...props} card={card} readOnly />;
  const {rerender} = render(panel);
  await screen.findByText(labels.passportProvided);
  expect(documentReads()).toHaveLength(0);
  expect(screen.getByText(labels.passportLocked)).toBeVisible();
  expect(screen.queryByText(/可修改至/)).toBeNull();
  expect(screen.queryByRole('button', {name:/更改/})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: labels.viewPassportDetails}));
  await screen.findByText(passport.passportNumber);
  fireEvent.click(screen.getByRole('button', {name: labels.hidePassportDetails}));
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  fireEvent.click(screen.getByRole('button', {name: labels.viewPassportDetails}));
  await screen.findByText(passport.passportNumber);
  rerender(<PassportFollowUp {...props} card={card} readOnly summary />);
  rerender(panel);
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  expect(documentReads()).toHaveLength(2);
});

it('joins the same slow prefetch, cancels a pending reveal on conceal and reloads only on demand', async () => {
  const slow = Promise.withResolvers<unknown>();
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockImplementationOnce(() => slow.promise);
  render(<PassportFollowUp {...props} />);
  await waitFor(() => expect(documentReads()).toHaveLength(1));
  expect(screen.queryByText(labels.passportDetailsLoading)).toBeNull();
  await reveal();
  expect(screen.getByText(labels.passportDetailsLoading)).toBeVisible();
  expect(documentReads()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', {name: labels.concealPassport}));
  expect(documentReads()[0][2].aborted).toBe(true);
  await act(async () => slow.resolve(documentView));
  expect(screen.queryByText(passport.passportNumber)).toBeNull();
  expect(documentReads()).toHaveLength(1);
  await reveal();
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
  expect(documentReads()).toHaveLength(2);
});

it.each(['background', 'version', 'account', 'subject'] as const)('drops a late read after changing %s', async change => {
  const slow = Promise.withResolvers<unknown>();
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockImplementationOnce(() => slow.promise);
  const {rerender} = render(<PassportFollowUp {...props} />);
  await reveal();
  const hidden = vi.spyOn(document, 'hidden', 'get');
  try {
    if (change === 'background') {
      hidden.mockReturnValue(true);
      fireEvent(document, new Event('visibilitychange'));
    } else {
      rerender(<PassportFollowUp {...props} scopeVersion={change === 'version' ? 'new' : undefined}
        personId={change === 'subject' ? crypto.randomUUID() : undefined}
        auth={change === 'account' ? {...props.auth} : props.auth} />);
    }
    await waitFor(() => expect(documentReads()[0][2].aborted).toBe(true));
    await act(async () => slow.resolve(documentView));
    expect(document.body).not.toHaveTextContent(passport.passportNumber);
    if (change === 'background' || change === 'subject') expect(documentReads()).toHaveLength(1);
    if (change === 'background') {
      hidden.mockReturnValue(false);
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => expect(documentReads()).toHaveLength(2));
      expect(document.body).not.toHaveTextContent(passport.passportNumber);
    }
  } finally {hidden.mockRestore();}
});

it.each(['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'] as const)('labels both passport name inputs in %s', locale => {
  const t = getMessages(locale).registrations;
  render(<PassportFields locale={locale} labels={t} value={passport} change={vi.fn()} />);
  expect(screen.getByLabelText(t.passportFamilyName)).toBeVisible();
  expect(screen.getByLabelText(t.passportGivenName)).toBeVisible();
  expect(screen.queryByRole('checkbox', {name: t.passportBlankConfirm.replace('{field}', t.passportFamilyName)})).toBeNull();
});

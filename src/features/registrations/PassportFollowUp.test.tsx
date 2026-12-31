import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {annualRequest} from './annualTransport';
import {minimumPassportExpiry} from './deadlineDate';
import {RegistrationMasked} from './RegistrationControls';
import {PassportFields} from './PassportFields';
import {PassportFollowUp} from './PassportFollowUp';

vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));
vi.mock('./PassportScan', () => ({
  PassportScan: ({onFields,onPhoto}: {onFields?: (fields: typeof passport) => void; onPhoto: (image: string, fields?: typeof passport) => void}) =>
    <><button type="button" onClick={() => onFields ? onFields(passport) : onPhoto('SyntheticImage',passport)}>scan</button>{!onFields && <button type="button" onClick={()=>onPhoto('SyntheticImage')}>pick</button>}</>,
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
  expect(screen.queryByRole('button', {name:/查看護照明細|收合護照明細/})).toBeNull();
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

it('shows an expired receipt for renewal without requesting ticket confirmation', async () => {
  const expired = {...passport, passportExpiry: '2000-01-01'};
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({...documentView, passport: expired})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'review'});
  render(<PassportFollowUp {...props} />);
  await screen.findByText('2000-01-01');
  fireEvent.click(screen.getByText(labels.party.edit));
  expect(screen.getByLabelText(labels.passportNumber)).toHaveValue(expired.passportNumber);
  expect(screen.getByText(new RegExp(labels.passportRenewalHint))).toBeVisible();
  expect(document.querySelector('[data-passport-fields] [aria-invalid=true]')).toBeNull();
  expect(screen.queryByText(labels.validation.expiry)).toBeNull();
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'OLD-2'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
  await waitFor(() => expect(request.mock.calls.some(([body]) => body.action === 'annual_ticket_manual')).toBe(true));
  const write = request.mock.calls.find(([body]) => body.action === 'annual_ticket_manual')![0];
  expect(write).toMatchObject({passport: {...expired, passportNumber: 'OLD-2'}, revision, ...scope});
  expect(write).not.toHaveProperty('passportConfirmed');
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
  await screen.findByText(passport.passportNumber);
  fireEvent.click(await screen.findByText(labels.party.edit));
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'CHANGED'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
  await screen.findByText(labels.party.reconnect);
  expect(await screen.findByText('FRESH')).toBeVisible();
  expect(screen.queryByText(labels.originalEntry)).toBeNull();
  rerender(view(true, 0));
  expect(document.body).not.toHaveTextContent('FRESH');
  rerender(view(false, 1));
  expect(document.body).not.toHaveTextContent('FRESH');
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
  {passport: {...passport, passportExpiry: '2020-02-31'}},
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
  await screen.findByText(passport.passportNumber);
  fireEvent.click(await screen.findByText(labels.party.edit));
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'CHANGED'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
  rerender(view(true, 0));
  expect(request.mock.calls[3][2].aborted).toBe(true);
  rerender(view(false, 1));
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
  await screen.findByText(passport.passportNumber);
  rerender(<PassportFollowUp {...props} summary />);
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  rerender(<PassportFollowUp {...props} />);
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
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
  expect(await screen.findByText('CHANGED')).toBeVisible();
  expect(request.mock.calls[3][0]).toEqual({...scope, action:'annual_ticket_manual',
    revision, delegateToOffice:true, passport: corrected});
  expect(request.mock.calls[4][0]).toEqual({...scope, action:'annual_ticket_status', viewPassport:true});
});

it('shows the original when a correction deadline expired, without any write action', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({...status, until:'2000-01-01'});
  render(<PassportFollowUp {...props} />);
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
  await screen.findByText(passport.passportNumber);
  fireEvent.click(screen.getByText(labels.party.edit));
  fireEvent.change(screen.getByLabelText(labels.passportNumber), {target: {value: 'UPDATED'}});
  fireEvent.click(screen.getByText(labels.emergency.save));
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
  expect(screen.getByText(passport.passportNumber)).toBeVisible();
  expect(documentReads()).toHaveLength(2);
});

it('shows a locked self card immediately and clears the document when returning to summary', async () => {
  const card = {editing:false, open:vi.fn(), draft:{}, change:vi.fn(), saveRef:null, busy:false, onBusy:vi.fn()};
  const panel = <PassportFollowUp {...props} card={card} readOnly />;
  const {rerender} = render(panel);
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
  expect(documentReads()).toHaveLength(1);
  expect(screen.getByText(labels.passportLocked)).toBeVisible();
  expect(screen.queryByText(/可修改至/)).toBeNull();
  expect(screen.queryByRole('button', {name:/更改|查看資料|收合資料/})).toBeNull();
  rerender(<PassportFollowUp {...props} card={card} readOnly summary />);
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  rerender(panel);
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
  expect(documentReads()).toHaveLength(2);
});

it('shows loading immediately and cancels the pending read on return to summary', async () => {
  const slow = Promise.withResolvers<unknown>();
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockImplementationOnce(() => slow.promise);
  const {rerender} = render(<PassportFollowUp {...props} />);
  expect(await screen.findByText(labels.passportDetailsLoading)).toBeVisible();
  expect(documentReads()).toHaveLength(1);
  rerender(<PassportFollowUp {...props} summary />);
  expect(documentReads()[0][2].aborted).toBe(true);
  await act(async () => slow.resolve(documentView));
  expect(screen.queryByText(passport.passportNumber)).toBeNull();
  expect(documentReads()).toHaveLength(1);
  rerender(<PassportFollowUp {...props} />);
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
  expect(documentReads()).toHaveLength(2);
});

it.each(['background', 'version', 'account', 'subject'] as const)('drops a late read after changing %s', async change => {
  const slow = Promise.withResolvers<unknown>();
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockImplementationOnce(() => slow.promise);
  const {rerender} = render(<PassportFollowUp {...props} />);
  await screen.findByText(labels.passportDetailsLoading);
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
    await act(async () => slow.resolve({...documentView, passport: {...passport, passportNumber:'STALE123'}}));
    expect(document.body).not.toHaveTextContent('STALE123');
    if (change === 'background' || change === 'subject') expect(documentReads()).toHaveLength(1);
    if (change === 'background') {
      hidden.mockReturnValue(false);
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => expect(documentReads()).toHaveLength(2));
      expect(await screen.findByText(passport.passportNumber)).toBeVisible();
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


it('exposes a restored alias but only validates it on blur in compact signup', () => {
  const form = (alias: string) => <PassportFields compact locale="zh-Hant" labels={labels}
    change={vi.fn()} value={{...passport, passportAlias:alias}} />;
  const {rerender} = render(form(''));
  expect(screen.queryByLabelText(labels.passportAlias)).toBeNull();
  expect(screen.getByLabelText(labels.passportNumber)).toBeVisible();
  rerender(form('SAMPLE'));
  expect(screen.getByLabelText(labels.passportAlias)).toHaveValue('SAMPLE');
  rerender(form('A'.repeat(129)));
  const alias = screen.getByLabelText(labels.passportAlias);
  expect(alias).not.toHaveAttribute('aria-invalid','true');
  fireEvent.focus(alias);
  fireEvent.blur(alias);
  expect(alias).toHaveAttribute('aria-invalid','true');
});

it('warns for short validity using the event date in Taipei, without preventing a later supplement', () => {
  const minimumExpiry = minimumPassportExpiry({startsAt: '2027-08-30T16:00:00Z'});
  expect(minimumExpiry).toBe('2028-02-29');
  expect(minimumPassportExpiry({startsAt: '2027-04-02T16:00:00Z'})).toBe('2027-10-03');
  expect(minimumPassportExpiry({})).toBeUndefined();
  const form = (expiry: string) => <PassportFields locale="zh-Hant" labels={labels} change={vi.fn()}
    minimumExpiry={minimumExpiry} value={{...passport, passportExpiry:expiry}} />;
  const {rerender} = render(form('2028-02-28'));
  expect(screen.getByText(/護照效期須至少.*2028-02-29/)).toBeVisible();
  rerender(form('2028-02-29'));
  expect(screen.queryByText(/護照效期須至少/)).toBeNull();
});

it.each([false,true])('stages the first photo before the booking write (saved=%s)', async saved => {
  const attachmentVersion = crypto.randomUUID();
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({
    entryId, revision, state:'missing', firstPhotoRequired:true, canConfirmPassport:true,
    ...(saved ? {travelVersion} : {}),
  }).mockResolvedValueOnce({attachmentVersion})
    .mockResolvedValueOnce({entryId, revision:crypto.randomUUID(), state:saved?'review':'ready'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText(saved?'pick':'scan'));
  const submit = screen.getByRole('button',{name:saved ? new RegExp(labels.usePassport) : labels.emergency.save});
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/我確認.*同一本護照/));
  fireEvent.click(submit);
  await waitFor(()=>expect(request.mock.calls.length).toBeGreaterThanOrEqual(4));
  const stage = request.mock.calls[2][0];
  expect(stage).toMatchObject({...scope,action:'annual_photo_supplement',imageBase64:'SyntheticImage',...(saved ? {travelVersion} : {passport})});
  expect(request.mock.calls[3][0]).toMatchObject({...scope,action:saved?'annual_ticket_amend':'annual_ticket_manual',
    firstPhoto:{operationId:stage.operationId,attachmentVersion}});
});

it('keeps untouched passport fields neutral and reports a format error only after blur', () => {
  const form = (passportNumber = '') => <PassportFields locale="zh-Hant" labels={labels} change={vi.fn()} value={{passportNumber}} />;
  const {container, rerender} = render(form());
  expect(container.querySelector('[aria-invalid=true]')).toBeNull();
  const number = screen.getByLabelText(labels.passportNumber);
  fireEvent.focus(number);
  rerender(form(' TEST'));
  expect(number).not.toHaveAttribute('aria-invalid','true');
  fireEvent.blur(number);
  expect(number).toHaveAttribute('aria-invalid','true');
  expect(screen.getByText(labels.validation.spaces)).toBeVisible();
  rerender(form('A'.repeat(65)));
  expect(screen.getByText(labels.validation.number)).toBeVisible();
  expect(screen.getByLabelText(labels.passportFamilyName)).not.toHaveAttribute('aria-invalid','true');
  rerender(form('TEST'));
  expect(number).not.toHaveAttribute('aria-invalid','true');
});

import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {annualRequest} from './annualTransport';
import {RegistrationMasked} from './RegistrationControls';
import {PassportFollowUp} from './PassportFields';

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
const status = {entryId, revision, state: 'review', passport, canConfirmPassport: true, until: '2099-01-01'};
const scope = {eventId, entryId, subjectId};
const props = {
  eventId, entryId, labels, locale: 'zh-Hant' as const,
  auth: {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()},
};
const request = vi.mocked(annualRequest);
const confirm = '護照資料正確，確認訂票資料';

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (body) => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_ticket_status') return status;
    throw Error();
  });
});

it('displays the current document and confirms the same revision once without resending any fields', async () => {
  let finish!: (result: unknown) => void;
  request.mockImplementationOnce(async () => ({subjectId})).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }));
  const onTicket = vi.fn();
  render(<PassportFollowUp {...props} onTicket={onTicket} />);
  fireEvent.click(await screen.findByText('核對'));
  const button = await screen.findByRole('button', {name: confirm});
  expect(request.mock.calls[3][0]).toEqual({action: 'annual_ticket_status', ...scope, includePassport: true});
  for (const value of Object.values(passport)) expect(document.body).toHaveTextContent(value);
  expect(screen.getByText(/不會直接購票/)).toBeVisible();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(request).toHaveBeenCalledTimes(5);
  expect(request.mock.calls[4][0]).toEqual({
    action: 'annual_ticket_confirm', ...scope, revision, delegateToOffice: true, passportConfirmed: true,
  });
  expect(screen.queryByText(labels.readyPassport)).toBeNull();
  await act(async () => finish({entryId, revision, state: 'ready'}));
  expect(screen.getByText(labels.readyPassport)).toBeVisible();
  expect(onTicket).toHaveBeenLastCalledWith(subjectId, 'ready');
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
});

it('never displays another revision as confirmed and discards hidden data until the next valid status', async () => {
  const other = {...status, revision: crypto.randomUUID(), passport: {...passport, passportNumber: 'FRESH'}};
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({entryId, revision: other.revision, state: 'ready'})
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(other).mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(other);
  const view = (masked: boolean, resume: number) => (
    <RegistrationMasked value={masked}><PassportFollowUp {...props} resume={resume}/></RegistrationMasked>
  );
  const {rerender} = render(view(false, 0));
  fireEvent.click(await screen.findByText('核對'));
  fireEvent.click(await screen.findByText(confirm));
  await screen.findByText(labels.party.reconnect);
  fireEvent.click(await screen.findByText('核對'));
  expect(await screen.findByText('FRESH')).toBeVisible();
  expect(screen.queryByText(labels.readyPassport)).toBeNull();
  rerender(view(true, 0));
  expect(document.body).not.toHaveTextContent('FRESH');
  rerender(view(false, 1));
  expect(document.body).not.toHaveTextContent('FRESH');
  expect(await screen.findByText(passport.passportNumber)).toBeVisible();
});

it.each([
  {passport: {...passport, issuingCountry: ''}},
  {passport: {...passport, passportExpiry: '2020-01-01'}},
  {passport: {...passport, passportNumber: 100}},
  {passport: {...passport, unknown: 'extra'}},
  {agentVersion: crypto.randomUUID()},
  {canConfirmPassport: false},
  {returnId: crypto.randomUUID()},
  {participant: '家人'},
  {until: '2000-01-01'},
  {state: 'ready'},
])('does not offer confirmation with malformed, expired or ineligible data (%#)', async (change) => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({...status, ...change});
  render(<PassportFollowUp {...props} />);
  await waitFor(() => expect(screen.queryByText(labels.loading)).toBeNull());
  expect(screen.queryByText(confirm)).toBeNull();
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  expect(screen.queryByText(labels.failed)).toBeNull();
});

it('only falls back for unsupported read parameters and keeps the original manual action on old servers', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({subjectId}).mockRejectedValueOnce({status: 400})
    .mockResolvedValueOnce({entryId, revision, state: 'missing'})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'review'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('核對'));
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText('scan'));
  expect(request.mock.calls[4][0]).toEqual({action: 'annual_ticket_status', ...scope});
  fireEvent.click(screen.getByText(labels.verifyPassport));
  expect(await screen.findByText(labels.originalEntry)).toBeVisible();
  expect(request.mock.calls.at(-1)![0]).toEqual({
    ...scope, action: 'annual_ticket_manual', revision, delegateToOffice: true, passport,
  });
});

it('does not retry a denied status query with a different shape', async () => {
  request.mockResolvedValueOnce({subjectId}).mockRejectedValueOnce({status: 403});
  render(<PassportFollowUp {...props} />);
  await screen.findByText(labels.retry);
  expect(request).toHaveBeenCalledTimes(2);
});

it('confirms all six visible manual fields with the same submit and accepts only a new revision', async () => {
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce({entryId, revision, state: 'missing', canConfirmPassport: true})
    .mockResolvedValueOnce({entryId, revision: crypto.randomUUID(), state: 'ready'});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('補填'));
  fireEvent.click(await screen.findByText('scan'));
  expect(screen.getByLabelText(labels.passportNumber)).toHaveValue(passport.passportNumber);
  fireEvent.click(screen.getByText(confirm));
  expect(await screen.findByText(labels.readyPassport)).toBeVisible();
  expect(request.mock.calls.at(-1)![0]).toEqual({
    ...scope, action: 'annual_ticket_manual', revision, delegateToOffice: true, passport, passportConfirmed: true,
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
  fireEvent.click(screen.getByText(labels.verifyPassport));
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

it('ignores a confirmation response after leaving and rechecks the latest document', async () => {
  let finish!: (result: unknown) => void;
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({subjectId})
    .mockResolvedValueOnce({...status, revision: crypto.randomUUID(), passport: {...passport, passportNumber: 'SAMPLE2'}});
  const view = (masked: boolean, resume: number) => (
    <RegistrationMasked value={masked}><PassportFollowUp {...props} resume={resume}/></RegistrationMasked>
  );
  const {rerender} = render(view(false, 0));
  fireEvent.click(await screen.findByText('核對'));
  fireEvent.click(await screen.findByText(confirm));
  rerender(view(true, 0));
  expect(request.mock.calls[4][2].aborted).toBe(true);
  rerender(view(false, 1));
  await screen.findByText('SAMPLE2');
  await act(async () => finish({entryId, revision, state: 'ready'}));
  expect(screen.queryByText(labels.readyPassport)).toBeNull();
  expect(screen.getByText(confirm)).toBeEnabled();
  expect(screen.getByText('SAMPLE2')).toBeVisible();
});

it('reads only status until self review is requested', async () => {
  render(<PassportFollowUp {...props} name="測試" />);
  const review = await screen.findByRole('button',{name:'核對 · 測試 · 護照'});
  expect(request.mock.calls[1][0]).toEqual({action:'annual_ticket_status', ...scope});
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  fireEvent.click(review);
  await screen.findByText(confirm);
  expect(request.mock.calls[3][0]).toEqual({action:'annual_ticket_status', ...scope, includePassport:true});
  fireEvent.click(screen.getByText(labels.party.back));
  expect(document.body).not.toHaveTextContent(passport.passportNumber);
  expect(request).toHaveBeenCalledTimes(4);
});

it.each(['malformed','unsupported'])('offers manual correction after a %s review preview', async mode=>{
  request.mockResolvedValueOnce({subjectId}).mockResolvedValueOnce(status).mockResolvedValueOnce({subjectId});
  if (mode==='unsupported') request.mockRejectedValueOnce({status:400}).mockResolvedValueOnce(status);
  else request.mockResolvedValueOnce({...status,passport:{...passport,issuingCountry:''}});
  render(<PassportFollowUp {...props} />);
  fireEvent.click(await screen.findByText('核對'));
  fireEvent.click(await screen.findByText('更正'));
  expect(screen.getByLabelText(labels.passportNumber)).toHaveValue('');
  expect(screen.queryByText(confirm)).toBeNull();
  expect(request.mock.calls.every(([q])=>q.action==='annual_self'||q.action==='annual_ticket_status')).toBe(true);
});

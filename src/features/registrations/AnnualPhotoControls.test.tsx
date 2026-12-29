import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, expect, it, vi} from 'vitest';
import {preparePassportPhoto} from './ocr/prepare-passport-photo';
import {getMessages} from '@/i18n/messages';
import {AnnualPeople, type AnnualPeopleProps} from './AnnualPeople';
import {PhotoPreview} from './AnnualPhotoControls';
import {LegacyPhotoSupplement} from './LegacyPhotoSupplement';
import {RegistrationMasked} from './RegistrationControls';
import {annualRequest} from './annualTransport';
import {scanPassport} from './ocr/passport-scan';

vi.mock('./ocr/prepare-passport-photo', () => ({preparePassportPhoto: vi.fn()}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: vi.fn()}));
vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));

const file = new File([Uint8Array.of(255, 216, 255, 217)], 'test.jpg', {type: 'image/jpeg'});
const labels = getMessages('en').registrations;
const subjectId = crypto.randomUUID();
const entryId = crypto.randomUUID();
const revision = crypto.randomUUID();
const person = {
  subjectId, kind: 'self', name: 'Sample', passportStatus: 'missing', passportMissing: ['passportPhoto'],
  canSupplementPhoto: true, supplementPassportVersion: crypto.randomUUID(), sourcePhotoVersion: crypto.randomUUID(), pendingPhotoVersion: crypto.randomUUID(),
};
const props = {
  auth: {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()},
  locale: 'en' as const, labels, entryId,
  row: {eventId: crypto.randomUUID(), eventVersion: crypto.randomUUID(), ticketFollowUp: true} as AnnualPeopleProps['row'],
  api: {} as AnnualPeopleProps['api'], refresh: vi.fn(),
  members: [{subjectId, revision, state: 'active' as const, choice: 'office' as const, firstTime: true}],
};
const save = () => screen.getByRole('button', {name: labels.saveChanges});
const consent = () => screen.getByRole('checkbox', {name: /same passport/});
const choose = () => screen.getByLabelText('Choose passport photo');
const upload = (input = choose()) => fireEvent.change(input, {target: {files: [file]}});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(preparePassportPhoto).mockResolvedValue(file);
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [person]};
    if (body.action === 'annual_ticket_status') return {entryId, revision, state: 'missing'};
    throw Error();
  });
});

async function open() {
  const view = render(<AnnualPeople {...props} resume={0} />);
  await screen.findByRole('button', {name: 'Add photo'});
  await waitFor(() => expect(screen.queryByText(labels.loading)).toBeNull());
  await userEvent.click(screen.getByRole('button', {name: 'Add photo'}));
  return view;
}

it('routes a missing photo to the photo action without showing empty passport fields', async () => {
  render(<AnnualPeople {...props} resume={0} />);
  await screen.findByRole('button', {name: 'Add photo'});
  await waitFor(() => expect(screen.queryByText(labels.loading)).toBeNull());
  expect(screen.getByText(labels.passportPhotoPending)).toBeVisible();
  expect(screen.getByRole('button', {name:'Add photo'})).toBeEnabled();
  expect(screen.getByRole('button', {name:'Sample · '+labels.passportPhotoPending})).toBeVisible();
  expect(screen.queryByText(labels.passportPhotoRequired)).toBeNull();
  expect(screen.queryByText(labels.passportNumber)).toBeNull();
  expect(screen.queryByRole('button', {name:/View details|Hide details/})).toBeNull();
  expect(vi.mocked(annualRequest).mock.calls.some(([q])=>q.viewPassport || q.includePassport)).toBe(false);
});

it('keeps the camera input during revalidation and sends a photo once after consent, without OCR', async () => {
  const {rerender} = await open();
  const input = choose();
  fireEvent.click(input);
  rerender(<AnnualPeople {...props} masked resume={1} />);
  expect(input).toBeInTheDocument();
  expect(input).not.toBeVisible();
  upload(input);
  expect(preparePassportPhoto).not.toHaveBeenCalled();
  rerender(<AnnualPeople {...props} resume={1} />);
  await screen.findByText('Photo selected');
  expect(choose()).toBe(input);
  expect(save()).toBeDisabled();
  fireEvent.click(consent());
  const pending = Promise.withResolvers<{attachmentVersion: string}>();
  vi.mocked(annualRequest).mockReturnValueOnce(pending.promise);
  await userEvent.dblClick(save());
  expect(choose()).toBeDisabled();
  expect(consent()).toBeDisabled();
  expect(screen.getByRole('button', {name: labels.savingChanges})).toBeDisabled();
  const writes = vi.mocked(annualRequest).mock.calls.filter(([q]) => q.action === 'annual_photo_supplement');
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toMatchObject({passportVersion: person.supplementPassportVersion, imageBase64: '_9j_2Q', subjectId, entryId, samePassport: true, dataUseConsent: true});
  expect(scanPassport).not.toHaveBeenCalled();
  await act(async () => pending.resolve({attachmentVersion: crypto.randomUUID()}));
  expect(props.refresh).toHaveBeenCalledTimes(1);
});

it('rechecks a stalled upload without replaying it or accepting a late response', async () => {
  await open();
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  const pending = Promise.withResolvers<{attachmentVersion: string}>();
  const request = vi.mocked(annualRequest).mockReturnValueOnce(pending.promise);
  vi.useFakeTimers();
  try {
    fireEvent.click(save());
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    const writes = request.mock.calls.filter(([q]) => q.action === 'annual_photo_supplement');
    expect(writes).toHaveLength(1);
    expect(writes[0][2].aborted).toBe(true);
    expect(props.refresh).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert')).toHaveTextContent(labels.saveUnconfirmed);
    expect(choose()).toBeEnabled();
    expect(consent()).not.toBeChecked();
    expect(save()).toBeDisabled();
    await act(async () => pending.resolve({attachmentVersion:crypto.randomUUID()}));
    expect(props.refresh).toHaveBeenCalledOnce();
    expect(screen.getByText('Photo selected')).toBeVisible();
    fireEvent.click(consent());
    request.mockResolvedValueOnce({attachmentVersion:crypto.randomUUID()});
    await act(async () => { fireEvent.click(save()); });
    expect(request.mock.calls.filter(([q]) => q.action === 'annual_photo_supplement').map(([q]) => q.operationId))
      .toEqual([writes[0][0].operationId, writes[0][0].operationId]);
  } finally { vi.useRealTimers(); }
});

it('requires fresh consent for a retained photo and drops a stale preview during replacement', async () => {
  await open();
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  expect(save()).toBeEnabled();
  const preview = Promise.withResolvers<{version: string; imageBase64: string}>();
  vi.mocked(annualRequest).mockReturnValueOnce(preview.promise);
  const input = choose();
  await userEvent.click(screen.getByRole('button', {name: 'Preview member passport photo'}));
  const signal = vi.mocked(annualRequest).mock.calls.at(-1)![2];
  const replacement = Promise.withResolvers<File>();
  vi.mocked(preparePassportPhoto).mockReturnValueOnce(replacement.promise);
  upload(input);
  expect(signal.aborted).toBe(true);
  expect(consent()).toBeDisabled();
  expect(input).toBeDisabled();
  await act(async () => preview.resolve({version: person.sourcePhotoVersion, imageBase64: '_9j_2Q'}));
  await act(async () => replacement.reject(Error()));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(consent()).not.toBeChecked();
  expect(save()).toBeDisabled();
  fireEvent.click(consent());
  expect(save()).toBeEnabled();
});

it('closes a local preview after 60 seconds', () => {
  vi.useFakeTimers();
  try {
    render(<PhotoPreview locale="en" origin="local" imageBase64="_9j_2Q" />);
    fireEvent.click(screen.getByRole('button', {name: 'Preview selected photo'}));
    act(() => {vi.advanceTimersByTime(59999);});
    expect(screen.getByRole('img')).toBeVisible();
    act(() => {vi.advanceTimersByTime(1);});
    expect(screen.queryByRole('dialog')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('previews the selected file locally and discards the dialog on masking', async () => {
  const {rerender} = await open();
  upload();
  const button = await screen.findByRole('button', {name: 'Preview selected photo'});
  const count = vi.mocked(annualRequest).mock.calls.length;
  await userEvent.click(button);
  const photo = await screen.findByRole('img', {name: 'Preview selected photo'});
  expect(photo).toHaveAttribute('src', 'data:image/jpeg;base64,/9j/2Q');
  expect(annualRequest).toHaveBeenCalledTimes(count);
  rerender(<AnnualPeople {...props} masked resume={0} />);
  expect(photo).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
  ['sourcePhotoVersion', 'pendingPhotoVersion', 'annual_photo_supplement_source_preview',
    'Preview member passport photo', 'Use this photo'],
  ['pendingPhotoVersion', 'sourcePhotoVersion', 'annual_photo_preview',
    'Preview photo uploaded for this registration', 'Use this photo'],
] as const)('sends only the previewed %s when it replaces a file', async (key, other, action, title, confirm) => {
  await open();
  upload();
  await screen.findByText('Photo selected');
  vi.mocked(annualRequest).mockResolvedValueOnce({version: person[key], imageBase64: '_9j_2Q'});
  const button = screen.getByRole('button', {name: title});
  expect(button).toHaveTextContent('Preview');
  expect(button.parentElement).toHaveTextContent(key === 'sourcePhotoVersion' ? 'Member profile' : 'This registration');
  button.focus();
  await userEvent.keyboard('{Enter}');
  expect(vi.mocked(annualRequest).mock.calls.at(-1)![0]).toMatchObject({action, version: person[key]});
  expect(await screen.findByRole('dialog', {name: title})).toBeVisible();
  expect(screen.queryByRole('button', {name: confirm})).toBeNull();
  fireEvent.load(await screen.findByRole('img', {name: title}));
  (await screen.findByRole('button', {name: confirm})).focus();
  await userEvent.keyboard('{Enter}');
  expect(screen.queryByText('Photo selected')).toBeNull();
  expect(screen.getByText(key === 'sourcePhotoVersion' ? 'Member passport photo selected' : 'Registration photo selected')).toBeVisible();
  expect(screen.queryByRole('button', {name: 'Preview selected photo'})).toBeNull();
  expect(consent()).not.toBeChecked();
  expect(save()).toBeDisabled();
  fireEvent.click(consent());
  vi.mocked(annualRequest).mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()});
  await userEvent.click(save());
  const request = vi.mocked(annualRequest).mock.calls.find(([q]) => q.action === 'annual_photo_supplement')![0];
  expect(request).toMatchObject({action: 'annual_photo_supplement', passportVersion: person.supplementPassportVersion, [key]: person[key]});
  expect(request).not.toHaveProperty(other);
  expect(request).not.toHaveProperty('imageBase64');
  await userEvent.click(screen.getByRole('button', {name: 'Add photo'}));
  expect(consent()).not.toBeChecked();
  expect(save()).toBeDisabled();
});

it('discards a deferred camera result if the ticket revision changes during revalidation', async () => {
  const {rerender} = await open();
  const input = choose();
  fireEvent.click(input);
  const ticket = Promise.withResolvers<{entryId: string; revision: string; state: string}>();
  vi.mocked(annualRequest).mockClear().mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [person]};
    if (body.action === 'annual_ticket_status') return ticket.promise;
    throw Error();
  });
  rerender(<AnnualPeople {...props} resume={1} />);
  await waitFor(() => expect(vi.mocked(annualRequest).mock.calls.at(-1)?.[0].action).toBe('annual_ticket_status'));
  expect(input).toBeInTheDocument();
  expect(input).not.toBeVisible();
  upload(input);
  await act(async () => ticket.resolve({entryId, revision: crypto.randomUUID(), state: 'missing'}));
  expect(input).not.toBeInTheDocument();
  expect(preparePassportPhoto).not.toHaveBeenCalled();
});

it('requires a fresh choice after a stale passport response and never retries the old image', async () => {
  await open();
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  const next = crypto.randomUUID();
  vi.mocked(annualRequest).mockRejectedValueOnce({status: 412})
    .mockResolvedValueOnce({subjectId})
    .mockResolvedValueOnce({people: [{...person, supplementPassportVersion: next}]});
  await userEvent.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent(labels.party.reconnect);
  expect(screen.queryByText('Photo selected')).toBeNull();
  expect(props.refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', {name:labels.saveChanges})).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', {name:'Add photo'})).toHaveFocus());
  await userEvent.click(screen.getByRole('button', {name:'Add photo'}));
  expect(consent()).not.toBeChecked();
  expect(save()).toBeDisabled();
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  vi.mocked(annualRequest).mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()});
  await userEvent.click(save());
  const writes = vi.mocked(annualRequest).mock.calls.filter(([q]) => q.action === 'annual_photo_supplement');
  expect(writes.map(([q]) => q.passportVersion)).toEqual([person.supplementPassportVersion, next]);
  expect(writes[1][0].operationId).not.toBe(writes[0][0].operationId);
});

it('closes a stale photo form when household access is revoked during revalidation', async () => {
  const scopeId = crypto.randomUUID();
  const child = {...props.members[0], position:2, joint:true};
  const peerOrder = {
    stayPending:false,
    receipt:{entryId, entryVersion:crypto.randomUUID(), mode:'live' as const, state:'confirmed' as const, submittedAt:new Date().toISOString()},
    participants:[{...props.members[0], position:1, subjectId:crypto.randomUUID(), kind:'self' as const}, child],
  };
  const people = vi.fn().mockResolvedValueOnce([{...person, kind:'child', sourcePhotoVersion:undefined, pendingPhotoVersion:undefined}])
    .mockRejectedValueOnce({status:403});
  const peer = {scopeId, eventVersion:props.row.eventVersion, people, read:vi.fn(), change:vi.fn(), update:vi.fn(), passport:vi.fn()};
  render(<AnnualPeople {...props} members={[child]} peer={peer} peerOrder={peerOrder} resume={0} />);
  await userEvent.click(await screen.findByRole('button', {name:'Add photo'}));
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  vi.mocked(annualRequest).mockRejectedValueOnce({status:412});
  await userEvent.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent(labels.failed);
  expect(people).toHaveBeenCalledTimes(2);
  expect(people.mock.calls[0][0]).toEqual([child]);
  expect(annualRequest).toHaveBeenCalledOnce();
  expect(vi.mocked(annualRequest).mock.calls[0][0]).toMatchObject({
    action:'annual_photo_supplement', scopeId, eventVersion:props.row.eventVersion,
    entryId, subjectId, passportVersion:person.supplementPassportVersion,
  });
  expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull();
  expect(screen.queryByLabelText('Choose passport photo')).toBeNull();
});

it.each(['supplementPassportVersion', 'sourcePhotoVersion', 'pendingPhotoVersion'])('drops prior consent and selections on %s change', async key => {
  const {rerender} = await open();
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  const input = choose();
  vi.mocked(annualRequest).mockResolvedValueOnce({subjectId})
    .mockResolvedValueOnce({people: [{...person, [key]: crypto.randomUUID()}]});
  rerender(<AnnualPeople {...props} resume={0} namesAttempt={1} />);
  await waitFor(() => expect(input).not.toBeInTheDocument());
  await userEvent.click(screen.getByRole('button', {name: 'Add photo'}));
  expect(consent()).not.toBeChecked();
  expect(save()).toBeDisabled();
});

it('revokes consent when the picker rejects a multi-file replacement before preparation', async () => {
  await open();
  upload();
  await screen.findByText('Photo selected');
  fireEvent.click(consent());
  expect(save()).toBeEnabled();
  fireEvent.drop(screen.getByTestId('file-upload-dropzone'), {dataTransfer: {files: [file, file]}});
  expect(screen.getByText('Choose one photo per person.')).toBeVisible();
  expect(preparePassportPhoto).toHaveBeenCalledTimes(1);
  expect(consent()).not.toBeChecked();
  expect(save()).toBeDisabled();
});


it('shows an independent photo action when the ticket is already issued', async () => {
  render(<AnnualPeople {...props} members={[{...props.members[0], bookingState: 'issued'}]} resume={0} />);
  expect(await screen.findByRole('button', {name:'Add photo'})).toBeEnabled();
  expect(screen.queryByRole('button', {name: /Change passport|Complete passport/})).toBeNull();
  expect(screen.getByText(labels.passportPhotoPending)).toBeVisible();
});

it('keeps a completed registration photo-only even on a stale editable response', async () => {
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [{...person, ticketProgress:'purchased', passportMode:'booking',
      eventPassportProvided:true, canEditEventPassport:true, canEditRegistrationPassport:true}]};
    throw Error();
  });
  render(<AnnualPeople {...props} members={[{...props.members[0], ticketProgress:'purchased'}]} resume={0} />);
  expect(await screen.findByText(labels.bookedPhotoHint)).toBeVisible();
  expect(screen.getByRole('button', {name:'Add photo'})).toBeEnabled();
  expect(screen.queryByRole('button', {name:/Change.*Passport/i})).toBeNull();
});

it('retains the missing photo reason after the deadline and blocks a stale upload grant', async () => {
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [{...person, passportStatus:'overdue', ticketProgress:'purchased',
      passportMode:'booking', eventPassportProvided:true}]};
    throw Error();
  });
  render(<AnnualPeople {...props} members={[{...props.members[0], ticketProgress:'purchased'}]} resume={0} />);
  expect(await screen.findByText(labels.passportOverdue)).toBeVisible();
  expect(screen.getByText(labels.passportPhotoRequired)).toBeVisible();
  expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull();
});

it('explains missing photo without an authorized version', async () => {
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [{...person, canSupplementPhoto: false, supplementPassportVersion: undefined,
      photoSupplementBlockedReason: 'issuedVersionUnverified'}]};
    if (body.action === 'annual_ticket_status') return {entryId, revision, state: 'ready'};
    throw Error();
  });
  render(<AnnualPeople {...props} members={[{...props.members[0], bookingState: 'issued'}]} resume={0} />);
  await waitFor(() => expect(screen.getAllByText(new RegExp(labels.photoVersionUnverified.split('.')[0])).length).toBeGreaterThan(0));
  expect(screen.queryByRole('button', {name: 'Add photo'})).toBeNull();
});

it('uses the authorized dependent version for a legacy photo and re-reads the exact receipt after saving', async () => {
  const dependent = crypto.randomUUID();
  const version = crypto.randomUUID();
  let saved = false;
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return {people: [{...person, canSupplementPhoto:false, passportMissing: []},
      {...person, subjectId: dependent, name: 'Dependent', kind: 'child', supplementPassportVersion: version,
        canSupplementPhoto: !saved, passportMissing: saved ? [] : ['passportPhoto']}]};
    if (body.action === 'annual_photo_supplement') {saved = true; return {attachmentVersion: crypto.randomUUID()};}
    throw Error();
  });
  render(<LegacyPhotoSupplement locale="en" labels={labels} auth={props.auth} eventId={props.row.eventId} entryId={entryId} dependents={[dependent]} />);
  await userEvent.click(await screen.findByRole('button', {name:'Add photo'}));
  upload(); await screen.findByText('Photo selected');
  fireEvent.click(consent());
  await userEvent.click(save());
  await waitFor(() => expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull());
  expect(vi.mocked(annualRequest).mock.calls.filter(([b])=>b.action==='annual_people').map(([b])=>b)).toEqual([
    {action:'annual_people', subjectId, eventId:props.row.eventId, entryId, subjects:[subjectId,dependent]},
    {action:'annual_people', subjectId, eventId:props.row.eventId, entryId, subjects:[subjectId,dependent]},
  ]);
  expect(vi.mocked(annualRequest).mock.calls.find(([b])=>b.action==='annual_photo_supplement')?.[0]).toMatchObject({subjectId:dependent, entryId,
    eventId:props.row.eventId, passportVersion:version, samePassport:true, dataUseConsent:true, imageBase64:'_9j_2Q'});
});


it('masks legacy details and cannot reuse a prior authorization across changed receipt scope', async () => {
  const nextAuth = {...props.auth};
  const nextSubject = crypto.randomUUID();
  const pending = Promise.withResolvers<{people: typeof person[]}>();
  vi.mocked(annualRequest).mockImplementation(async (body, auth) => {
    if (body.action === 'annual_self') return {subjectId: auth === props.auth ? subjectId : nextSubject};
    if (body.action === 'annual_people') return auth === props.auth ? {people:[person]} : pending.promise;
    throw Error();
  });
  const view = (auth = props.auth, masked = false) => <RegistrationMasked.Provider value={masked}>
    <LegacyPhotoSupplement locale="en" labels={labels} auth={auth} eventId={props.row.eventId} entryId={entryId} dependents={[]} />
  </RegistrationMasked.Provider>;
  const {rerender} = render(view());
  const originalName = await screen.findByText(`Sample · ${labels.passportPhotoPending}`);
  expect(screen.getByRole('button', {name:'Add photo'})).toBeVisible();
  rerender(view(props.auth, true));
  expect(originalName).not.toBeVisible();
  expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull();
  rerender(view(nextAuth));
  expect(originalName).not.toBeInTheDocument();
  expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull();
  await act(async () => pending.resolve({people:[{...person, subjectId:nextSubject, name:'New authorized person'}]}));
  expect(await screen.findByText(`New authorized person · ${labels.passportPhotoPending}`)).toBeVisible();
  expect(screen.getByRole('button', {name:'Add photo'})).toBeVisible();
});


it('rechecks a masked legacy receipt even when the original authorization scope is unchanged', async () => {
  const pending = Promise.withResolvers<{people: typeof person[]}>();
  let rechecking = false;
  vi.mocked(annualRequest).mockImplementation(async body => {
    if (body.action === 'annual_self') return {subjectId};
    if (body.action === 'annual_people') return rechecking ? pending.promise : {people:[person]};
    throw Error();
  });
  const view = (masked = false) => <RegistrationMasked.Provider value={masked}>
    <LegacyPhotoSupplement locale="en" labels={labels} auth={props.auth} eventId={props.row.eventId} entryId={entryId} dependents={[]} />
  </RegistrationMasked.Provider>;
  const {rerender} = render(view());
  const name = await screen.findByText(`Sample · ${labels.passportPhotoPending}`);
  expect(screen.getByRole('button', {name:'Add photo'})).toBeVisible();
  rerender(view(true));
  rechecking = true;
  rerender(view());
  expect(name).not.toBeVisible();
  expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull();
  const next = {...person, canSupplementPhoto:false, photoSupplementBlockedReason:'issuedVersionUnverified'};
  await act(async () => pending.resolve({people:[next]}));
  expect(await screen.findByText(labels.photoVersionUnverified)).toBeVisible();
  expect(screen.queryByRole('button', {name:'Add photo'})).toBeNull();
});

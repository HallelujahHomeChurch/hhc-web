import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, expect, it, vi} from 'vitest';
import {preparePassportPhoto} from '@hallelujahhomechurch/passport-scanner';
import {getMessages} from '@/i18n/messages';
import {AnnualPeople, type AnnualPeopleProps} from './AnnualPeople';
import {annualRequest} from './annualTransport';
import {scanPassport} from './ocr/passport-scan';

vi.mock('@hallelujahhomechurch/passport-scanner', () => ({preparePassportPhoto: vi.fn()}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: vi.fn()}));
vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));

const file = new File([Uint8Array.of(255, 216, 255, 217)], 'test.jpg', {type: 'image/jpeg'});
const labels = getMessages('en').registrations;
const subjectId = crypto.randomUUID();
const entryId = crypto.randomUUID();
const revision = crypto.randomUUID();
const person = {
  subjectId, kind: 'self', name: 'Sample', passportStatus: 'missing', passportMissing: ['passportPhoto'],
  canSupplementPhoto: true, sourcePhotoVersion: crypto.randomUUID(),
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
  expect(save()).toBeDisabled();
  const writes = vi.mocked(annualRequest).mock.calls.filter(([q]) => q.action === 'annual_photo_supplement');
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toMatchObject({imageBase64: '_9j_2Q', subjectId, entryId, samePassport: true, dataUseConsent: true});
  expect(scanPassport).not.toHaveBeenCalled();
  await act(async () => pending.resolve({attachmentVersion: crypto.randomUUID()}));
  expect(props.refresh).toHaveBeenCalledTimes(1);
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
  await userEvent.click(screen.getByRole('button', {name: 'Preview passport photo'}));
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

it('sends only the previewed source version when it replaces a selected file', async () => {
  await open();
  upload();
  await screen.findByText('Photo selected');
  vi.mocked(annualRequest).mockResolvedValueOnce({version: person.sourcePhotoVersion, imageBase64: '_9j_2Q'});
  await userEvent.click(screen.getByRole('button', {name: 'Preview passport photo'}));
  fireEvent.load(await screen.findByRole('img', {name: 'Preview passport photo'}));
  await userEvent.click(await screen.findByRole('button', {name: /Use uploaded photo/}));
  expect(screen.queryByText('Photo selected')).toBeNull();
  expect(consent()).toBeChecked();
  vi.mocked(annualRequest).mockResolvedValueOnce({attachmentVersion: crypto.randomUUID()});
  await userEvent.click(save());
  const request = vi.mocked(annualRequest).mock.calls.at(-1)![0];
  expect(request).toMatchObject({action: 'annual_photo_supplement', sourcePhotoVersion: person.sourcePhotoVersion});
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

it.each(['sourcePhotoVersion', 'pendingPhotoVersion'])('drops prior consent and selections on %s change', async key => {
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

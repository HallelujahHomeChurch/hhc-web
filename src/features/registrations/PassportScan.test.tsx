import {useState} from 'react';
import type {Passport} from './passport';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, onTestFinished, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {PassportScan} from './PassportScan';
import {preparePassportPhoto} from './ocr/prepare-passport-photo';
import {scanPassport} from './ocr/passport-scan';

vi.mock('./ocr/prepare-passport-photo', () => ({preparePassportPhoto: vi.fn()}));
vi.mock('./ocr/passport-scan', () => ({scanPassport: vi.fn()}));
const sample = {
  family: 'SAMPLE',
  given: 'DEMO',
  nationality: 'TW',
  issuer: 'US',
  number: 'TEST1',
  expiry: '2033-03-04',
};
const file = new File([Uint8Array.of(255, 216, 255, 217)], 'test.jpg', {type: 'image/jpeg'});
const scope = {Group: crypto.randomUUID(), Expected: crypto.randomUUID()};
const props = {
  scope, scanConsent: true,
  locale: 'en',
  onSelected: vi.fn(() => true),
  onBusy: vi.fn(),
  onPhoto: vi.fn(),
  onPicking: vi.fn(),
} as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(preparePassportPhoto).mockResolvedValue(file);
  vi.mocked(scanPassport).mockResolvedValue(sample);
});

function choose() {
  const input = screen.getByLabelText('Choose passport photo');
  fireEvent.click(input);
  fireEvent.change(input, {target: {files: [file]}});
}

it('returns base64url JPEG and six fields, clears only on replacement/removal, and releases the picker', async () => {
  render(<PassportScan {...props} />);
  choose();
  expect(props.onPicking.mock.calls).toEqual([[true], [false]]);
  await screen.findByText(/Check your passport/);
  expect(props.onPhoto.mock.calls).toEqual([
    ['_9j_2Q', undefined],
    [
      '_9j_2Q',
      {
        passportFamilyName: 'SAMPLE',
        passportGivenName: 'DEMO',
        passportNumber: 'TEST1',
        passportExpiry: '2033-03-04',
        nationality: 'TW',
        issuingCountry: 'US',
      },
    ],
  ]);
  choose();
  await waitFor(() => expect(props.onPhoto).toHaveBeenNthCalledWith(3, undefined));
  await screen.findByText(/Check your passport/);
  fireEvent.click(screen.getByRole('button', {name: 'Remove photo'}));
  expect(props.onPhoto).toHaveBeenNthCalledWith(6, undefined);
  const input = screen.getByLabelText('Choose passport photo');
  fireEvent.click(input);
  fireEvent(input, new Event('cancel'));
  expect(props.onPicking).toHaveBeenLastCalledWith(false);
  expect(props.onPhoto).toHaveBeenCalledTimes(6);
});

it('keeps the member upload picker through camera cancellation and revalidation', async () => {
  const user = userEvent.setup();
  const memberUpload = {required: true, disabled: false, actions: null, removeMemberPhoto: vi.fn()};
  const view = (hidden = false) => <PassportScan {...props} eventPhoto photoOnly memberUpload={memberUpload} hidden={hidden} />;
  const {rerender} = render(view());
  const input = screen.getByLabelText('Passport photo · Required');
  await user.click(screen.getByRole('button', {name: 'Choose photo'}));
  expect(props.onPicking).toHaveBeenLastCalledWith(true);
  fireEvent(input, new Event('cancel'));
  expect(props.onPicking.mock.calls).toEqual([[true], [false]]);
  expect(preparePassportPhoto).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', {name: 'Choose photo'}));
  rerender(view(true));
  fireEvent.change(input, {target: {files: [file]}});
  expect(props.onPicking.mock.calls).toEqual([[true], [false], [true], [false]]);
  expect(preparePassportPhoto).not.toHaveBeenCalled();
  rerender(view());
  expect(screen.getByLabelText('Passport photo · Required')).toBe(input);
  await waitFor(() => expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith('_9j_2Q', undefined));
  expect(scanPassport).not.toHaveBeenCalled();
});

it('clears a parent-held file after remount without discarding manual passport fields', async () => {
  const onRemoveFields = vi.fn();
  render(<PassportScan {...props} eventPhoto value={{passportNumber: 'MANUAL'}} onRemoveFields={onRemoveFields}
    memberUpload={{required: true, disabled: false, selected: 'file', actions: null, removeMemberPhoto: vi.fn()}} />);
  await userEvent.click(screen.getByRole('button', {name: 'Remove photo'}));
  expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(onRemoveFields).not.toHaveBeenCalled();
});

it('retains the selected member registration photo if a replacement is invalid', async () => {
  function Upload() {
    const [selected, setSelected] = useState(false);
    return <PassportScan {...props} eventPhoto photoOnly onPhoto={image => setSelected(!!image)}
      memberUpload={{required: false, disabled: false, selected: selected ? 'file' : undefined,
        actions: null, removeMemberPhoto: vi.fn()}} />;
  }
  render(<Upload />);
  const input = screen.getByLabelText('Passport photo');
  fireEvent.change(input, {target: {files: [file]}});
  await screen.findByText('Photo selected. It will be attached when you submit.');
  vi.mocked(preparePassportPhoto).mockRejectedValueOnce(new Error('invalid file'));
  fireEvent.change(input, {target: {files: [file]}});
  expect(await screen.findByRole('alert')).toHaveTextContent(/Choose a JPG/);
  expect(screen.getByText('Photo selected. It will be attached when you submit.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', {name: 'Remove photo'}));
  expect(screen.queryByText('Photo selected. It will be attached when you submit.')).toBeNull();
});

it('retains existing text and respects fields typed or cleared while recognizing', async () => {
  const {rerender} = render(<PassportScan {...props} value={{passportNumber: 'KEPT'}} />);
  choose();
  rerender(
    <PassportScan {...props} value={{passportNumber: 'KEPT', nationality: 'JP', issuingCountry: 'TW'}} />,
  );
  rerender(
    <PassportScan {...props} value={{passportNumber: 'KEPT', nationality: 'JP', issuingCountry: ''}} />,
  );
  await screen.findByText(/Check your passport/);
  expect(props.onPhoto).toHaveBeenCalledWith('_9j_2Q', {
    passportFamilyName: 'SAMPLE',
    passportGivenName: 'DEMO',
    passportExpiry: '2033-03-04',
  });
});

it('drops late work on removal', async () => {
  vi.mocked(scanPassport).mockImplementation(() => new Promise(() => {}));
  render(<PassportScan {...props} />);
  choose();
  await waitFor(() => expect(scanPassport).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', {name: 'Remove photo'}));
  expect(vi.mocked(scanPassport).mock.calls[0][1].aborted).toBe(true);
  expect(props.onBusy).toHaveBeenLastCalledWith(false);
  expect(props.onPhoto.mock.calls).toEqual([['_9j_2Q', undefined], [undefined]]);
});

it('allows manual input after OCR failure but rejects an invalid photo', async () => {
  vi.mocked(scanPassport).mockRejectedValue(new Error());
  render(<PassportScan {...props} />);
  choose();
  await screen.findByText(/Enter the details manually/);
  expect(props.onPhoto).toHaveBeenCalledWith('_9j_2Q', undefined);
  vi.mocked(preparePassportPhoto).mockRejectedValue(new Error());
  choose();
  await screen.findByText(/Choose a JPG/);
  expect(props.onPhoto.mock.calls).toEqual([['_9j_2Q', undefined]]);
  await userEvent.click(screen.getByRole('button', {name: 'Remove photo'}));
  expect(props.onPhoto).toHaveBeenLastCalledWith(undefined);
});

it.each(['partial', 'manual'])('clears %s guidance when deferring, without discarding the photo', async mode => {
  if (mode === 'manual') vi.mocked(scanPassport).mockRejectedValueOnce(new Error());
  else vi.mocked(scanPassport).mockResolvedValueOnce({number:sample.number, expiry:sample.expiry});
  const guidance = /Only the passport number|Enter the details manually/;
  const {rerender} = render(<PassportScan {...props} eventPhoto />);
  choose();
  await screen.findByText(guidance);
  rerender(<PassportScan {...props} eventPhoto photoOnly />);
  expect(screen.queryByText(guidance)).toBeNull();
  rerender(<PassportScan {...props} eventPhoto />);
  expect(screen.queryByText(guidance)).toBeNull();
  expect(props.onPhoto).toHaveBeenCalledTimes(mode === 'partial' ? 2 : 1);
  expect(scanPassport).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', {name:'Remove photo'}));
  expect(props.onPhoto).toHaveBeenLastCalledWith(undefined);
});

it('keeps the previous photo if the applicant declines replacement', async () => {
  render(<PassportScan {...props} />);
  choose();
  await screen.findByText(/Check your passport/);
  props.onSelected.mockReturnValueOnce(false);
  choose();
  expect(preparePassportPhoto).toHaveBeenCalledTimes(1);
  expect(props.onPhoto).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', {name: 'Remove photo'})).toBeVisible();
});

it('fills only missing fields and does not attach the photo to a text-only correction', async () => {
  const onFields = vi.fn();
  const prepared = new File([], 'demo.jpg');
  const read = vi.spyOn(prepared, 'arrayBuffer');
  vi.mocked(preparePassportPhoto).mockResolvedValue(prepared);
  render(
    <PassportScan scope={scope}
      locale="en"
      local={getMessages('en').registrations.party}
      value={{passportNumber: 'KEEP'}}
      onPicking={props.onPicking}
      onBusy={props.onBusy}
      onFields={onFields}
    />,
  );
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  await screen.findByText('Check the scanned details.');
  expect(read).not.toHaveBeenCalled();
  expect(onFields).toHaveBeenCalledWith({
    passportFamilyName: 'SAMPLE',
    passportGivenName: 'DEMO',
    passportExpiry: '2033-03-04',
    nationality: 'TW',
    issuingCountry: 'US',
  });
  expect(screen.queryByText(/Saved to your profile|Remove photo/)).toBeNull();
});

it('replaces prefilled values only and respects a cleared or manually edited value during a scan', async () => {
  const original = {passportNumber:'INITIAL', nationality:'GB', passportGivenName:'MEMBER'};
  const {rerender} = render(<PassportScan {...props} value={original} replaceable={original}/>);
  choose();
  rerender(<PassportScan {...props} value={{...original, passportNumber:'MANUAL', nationality:''}} replaceable={original}/>);
  await screen.findByText(/Check your passport/);
  expect(props.onPhoto).toHaveBeenCalledWith('_9j_2Q', {
    passportExpiry:'2033-03-04', issuingCountry:'US',
  });
});

const saved = {
  passportFamilyName: 'MEMBER', passportGivenName: 'ORIGINAL', passportNumber: 'SAVED1',
  passportExpiry: '2030-02-12', nationality: 'DE', issuingCountry: 'DE',
};
const scanned = {
  passportFamilyName: sample.family, passportGivenName: sample.given, passportNumber: sample.number,
  passportExpiry: sample.expiry, nationality: sample.nationality, issuingCountry: sample.issuer,
};
it('requires explicit approval to replace an existing document and preserves edited fields', async () => {
  const labels = getMessages('en').registrations;
  const onFields = vi.fn();
  const base = {scope, locale: props.locale, labels, local: labels.party, replaceable: saved,
    onBusy: props.onBusy, onPicking: props.onPicking, onFields};
  const {rerender} = render(<PassportScan {...base} value={saved} />);
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  await screen.findByText(labels.scanCompare);
  expect(onFields).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(labels.skipScan));
  expect(onFields).not.toHaveBeenCalled();
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  await screen.findByText(labels.scanCompare);
  rerender(<PassportScan {...base} value={{...saved, passportNumber: 'KEPT', issuingCountry: ''}} />);
  expect(screen.queryByText(labels.applyScan)).toBeNull();
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  fireEvent.click(await screen.findByText(labels.applyScan));
  expect(onFields).toHaveBeenCalledOnce();
  expect(onFields.mock.calls[0][0]).not.toHaveProperty('passportNumber');
  expect(onFields.mock.calls[0][0]).not.toHaveProperty('issuingCountry');
  expect(onFields.mock.calls[0][0]).toMatchObject({passportExpiry: sample.expiry, nationality: 'TW'});
});

it('waits for the revalidated original before processing a photo returned by a mobile camera', async () => {
  const labels = getMessages('en').registrations;
  const onFields = vi.fn();
  const base = {scope, locale: props.locale, labels, local: labels.party,
    onBusy: props.onBusy, onPicking: props.onPicking, onFields};
  const {rerender} = render(<PassportScan {...base} hidden />);
  choose();
  expect(preparePassportPhoto).not.toHaveBeenCalled();
  rerender(<PassportScan {...base} value={saved} replaceable={saved} />);
  fireEvent.click(await screen.findByText('Send for scanning'));
  expect(await screen.findByText(labels.scanCompare)).toBeVisible();
  expect(onFields).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(labels.applyScan));
  expect(onFields).toHaveBeenCalledWith(scanned);
});

it('does not mark unchanged scan results as applied', async () => {
  const labels = getMessages('en').registrations;
  const onFields = vi.fn();
  render(<PassportScan scope={scope} locale="en" labels={labels} local={labels.party} replaceable={scanned}
    value={scanned} onBusy={props.onBusy} onPicking={props.onPicking} onFields={onFields} />);
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  expect(await screen.findByText(labels.scanUnchanged)).toBeVisible();
  expect(onFields).not.toHaveBeenCalled();
});

function SavedPassportForm() {
  const [doc, setDoc] = useState<Passport>(saved);
  return (
    <>
      <PassportScan {...props} value={doc} replaceable={saved}
        onPhoto={(image, fields) => {
          props.onPhoto(image, fields);
          // The form restores untouched member values when a photo is removed.
          if (!image) setDoc({...saved, passportGivenName: doc.passportGivenName === 'EDITED' ? 'EDITED' : saved.passportGivenName});
          else setDoc({...doc, ...fields});
        }}
      />
      <input aria-label="Given name" value={doc.passportGivenName}
        onChange={(event) => setDoc({...doc, passportGivenName: event.target.value})}/>
      <input aria-label="Number" value={doc.passportNumber} readOnly/>
    </>
  );
}

it.each(['success', 'invalid', 'unreadable'])(
  'applies only the latest photo over a saved document and preserves corrections on replacement (%s)',
  async (result) => {
    render(<SavedPassportForm/>);
    choose();
    await screen.findByText(/Check your passport/);
    expect(screen.getByLabelText('Number')).toHaveValue('TEST1');
    fireEvent.change(screen.getByLabelText('Given name'), {target:{value:'EDITED'}});
    if (result === 'invalid') vi.mocked(preparePassportPhoto).mockRejectedValueOnce(new Error());
    else if (result === 'unreadable') vi.mocked(scanPassport).mockRejectedValueOnce(new Error());
    else vi.mocked(scanPassport).mockResolvedValueOnce({...sample, number:'TEST2', given:'NEXT', family:'NEXTFAMILY'});
    choose();
    await screen.findByText(result === 'invalid' ? /Choose a JPG/ : result === 'unreadable' ? /Enter the details manually/ : /Check your passport/);
    expect(screen.getByLabelText('Number')).toHaveValue(result === 'success' ? 'TEST2' : result === 'invalid' ? 'TEST1' : 'SAVED1');
    expect(screen.getByLabelText('Given name')).toHaveValue('EDITED');
    if (result === 'success') {
      expect(props.onPhoto).toHaveBeenLastCalledWith('_9j_2Q', {
        passportNumber:'TEST2', passportExpiry:'2033-03-04',
        nationality:'TW', issuingCountry:'US',
      });
    } else if (result === 'invalid') expect(props.onPhoto).toHaveBeenCalledTimes(2);
    else expect(props.onPhoto).toHaveBeenLastCalledWith('_9j_2Q', undefined);
  },
);

it('never fills half of a manually edited passport name', async () => {
  render(<PassportScan {...props} value={{passportFamilyName: 'MANUAL'}} />);
  choose();
  await screen.findByText(/Check your passport/);
  expect(props.onPhoto).toHaveBeenCalledWith('_9j_2Q', {
    passportNumber: 'TEST1', passportExpiry: '2033-03-04', nationality: 'TW', issuingCountry: 'US',
  });
});

it('offers verified document details without treating an unreadable name as a blank', async () => {
  vi.mocked(scanPassport).mockResolvedValueOnce({number:sample.number,expiry:sample.expiry});
  render(<PassportScan {...props} />);
  choose();
  await screen.findByText(/Only the passport number and expiry/);
  expect(props.onPhoto).toHaveBeenCalledWith('_9j_2Q', {passportNumber:sample.number,passportExpiry:sample.expiry});
});

it('compares all name parts together when the surname is unchanged', async () => {
  const labels = getMessages('en').registrations;
  const onFields = vi.fn();
  const old = {...scanned, passportGivenName: 'PREVIOUS'};
  render(<PassportScan scope={scope} locale="en" labels={labels} local={labels.party} replaceable={old}
    value={old} onBusy={props.onBusy} onPicking={props.onPicking} onFields={onFields} />);
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  fireEvent.click(await screen.findByText(labels.applyScan));
  expect(onFields).toHaveBeenCalledWith({
    passportFamilyName: 'SAMPLE', passportGivenName: 'DEMO',
  });
});

it('keeps an explicitly cleared full name empty when scanning another photo', async () => {
  const cleared = {passportFamilyName:'', passportGivenName:''};
  render(<PassportScan {...props} value={cleared} replaceable={saved} />);
  choose();
  await screen.findByText(/Check your passport/);
  const fields = props.onPhoto.mock.calls[1][1];
  expect(fields).toHaveProperty('passportNumber', sample.number);
  for (const key of Object.keys(cleared)) expect(fields).not.toHaveProperty(key);
});

it('preserves a saved printed name when the MRZ normalizes punctuation on initial signup', async () => {
  const original = {...saved, passportFamilyName:'LEE', passportGivenName:'YI-EN'};
  vi.mocked(scanPassport).mockResolvedValueOnce({...sample,family:'LEE',given:'YI EN'});
  render(<PassportScan {...props} value={original} replaceable={original}/>);
  choose();
  await screen.findByText(/Check your passport/);
  const fields = props.onPhoto.mock.calls[1][1];
  expect(fields).toHaveProperty('passportNumber', sample.number);
  for (const key of ['passportFamilyName','passportGivenName']) expect(fields).not.toHaveProperty(key);
});

it('removes suggestions from the old attachment and keeps manual edits on replacement', async () => {
  function Guest() {
    const [doc, setDoc] = useState<Passport>({});
    return <>
      <PassportScan {...props} value={doc} onRemoveFields={setDoc}
        onPhoto={(_, fields) => { if (fields) setDoc(current => ({...current, ...fields})); }} />
      <input aria-label="Number" value={doc.passportNumber ?? ''} readOnly />
      <input aria-label="Expiry" value={doc.passportExpiry ?? ''} onChange={e=>setDoc({...doc, passportExpiry:e.target.value})} />
      <input aria-label="Family" value={doc.passportFamilyName ?? ''} readOnly />
    </>;
  }
  render(<Guest/>);
  choose();
  await screen.findByDisplayValue('TEST1');
  fireEvent.change(screen.getByLabelText('Expiry'), {target:{value:'2038-10-01'}});
  vi.mocked(scanPassport).mockResolvedValueOnce({...sample, family:'OTHER', number:'TEST2'});
  choose();
  await screen.findByDisplayValue('TEST2');
  expect(screen.getByLabelText('Family')).toHaveValue('OTHER');
  expect(screen.getByLabelText('Expiry')).toHaveValue('2038-10-01');
  vi.mocked(scanPassport).mockResolvedValueOnce(undefined);
  choose();
  await screen.findByText(/Enter the details manually/);
  expect(screen.getByLabelText('Number')).toHaveValue('');
  expect(screen.getByLabelText('Family')).toHaveValue('');
  expect(screen.getByLabelText('Expiry')).toHaveValue('2038-10-01');
});

it.each(['remove','glare'])('preserves both name parts after a guest corrects one and chooses %s', async action => {
  const onRemoveFields = vi.fn();
  const {rerender} = render(<PassportScan {...props} onRemoveFields={onRemoveFields} />);
  choose();
  await screen.findByText(/Check your passport/);
  rerender(<PassportScan {...props} onRemoveFields={onRemoveFields}
    value={{...props.onPhoto.mock.calls[1][1],passportGivenName:'EDITED'}} />);
  if (action === 'remove') {
    fireEvent.click(screen.getByRole('button', {name:'Remove photo'}));
  } else {
    vi.mocked(scanPassport).mockImplementationOnce(async (_file,_signal,hint) => {
      hint?.('glare');
      return undefined;
    });
    choose();
    await screen.findByText(/Possible glare/);
  }
  expect(onRemoveFields).toHaveBeenCalledExactlyOnceWith({passportFamilyName:'SAMPLE',passportGivenName:'EDITED'});
});

it('retains deliberately cleared original fields before selecting a new attachment', async () => {
  render(<PassportScan {...props} value={{...saved, passportNumber:''}} replaceable={saved}/>);
  choose();
  await screen.findByText(/Check your passport/);
  expect(props.onPhoto.mock.calls[1][1]).not.toHaveProperty('passportNumber');
});

it('shows preparation, not recognition, and withholds the local preview during replacement', async () => {
  const pending = Promise.withResolvers<File>();
  vi.mocked(preparePassportPhoto).mockReturnValueOnce(pending.promise);
  render(<PassportScan {...props} eventPhoto photoOnly photoActions={<button>View selection</button>} />);
  choose();
  expect(screen.getByText('Preparing photo…')).toBeVisible();
  expect(screen.queryByText('View selection')).toBeNull();
  pending.resolve(file);
  await screen.findByText('Photo selected');
  expect(screen.getByText('View selection')).toBeVisible();
  expect(scanPassport).not.toHaveBeenCalled();
});

it.each(['reading', 'review'])('retires a local %s after rejecting a multi-file replacement', async phase => {
  const labels = getMessages('en').registrations;
  const onFields = vi.fn();
  const reading = Promise.withResolvers<typeof sample>();
  if (phase === 'reading') vi.mocked(scanPassport).mockReturnValueOnce(reading.promise);
  render(<PassportScan scope={scope} locale="en" labels={labels} local={labels.party} value={saved} replaceable={saved}
    onBusy={props.onBusy} onPicking={props.onPicking} onFields={onFields} />);
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  await waitFor(() => expect(scanPassport).toHaveBeenCalledOnce());
  if (phase === 'review') await screen.findByText(labels.applyScan);
  fireEvent.drop(screen.getByTestId('file-upload-dropzone'), {dataTransfer: {files: [file, file]}});
  reading.resolve(sample);
  await waitFor(() => expect(props.onBusy).toHaveBeenLastCalledWith(false));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose one photo per person.');
  expect(screen.queryByText(labels.applyScan)).toBeNull();
  expect(onFields).not.toHaveBeenCalled();
});

it.each(['glare', 'shadow'] as const)('keeps the selected photo and only changes the status for %s', async issue => {
  vi.mocked(scanPassport).mockImplementationOnce(async (_file, _signal, onUnreadable) => {
    onUnreadable?.(issue);
    return undefined;
  });
  const {rerender} = render(<PassportScan {...props} />);
  choose();
  expect(await screen.findByText(new RegExp(issue))).toHaveAttribute('role', 'status');
  expect(screen.getByText(new RegExp(issue))).toHaveTextContent('Photo selected');
  expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith(expect.any(String), undefined);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', {name:'Remove photo'})).toBeEnabled();
  rerender(<PassportScan {...props} photoOnly />);
  expect(screen.queryByText(new RegExp(issue))).toBeNull();
  expect(scanPassport).toHaveBeenCalledTimes(1);
});

it.each(['submit', 'defer', 'timeout'])('makes a prepared photo available before OCR and ignores a late result after %s', async action => {
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  onTestFinished(() => { vi.useRealTimers(); });
  const pending = Promise.withResolvers<typeof sample>();
  vi.mocked(scanPassport).mockReturnValueOnce(pending.promise);
  const view = (busy = false, later = false) => <PassportScan {...props} disabled={busy} photoOnly={later}
    eventPhoto photoActions={<button>Preview selected</button>} />;
  const {rerender} = render(view());
  await act(async () => { choose(); await vi.dynamicImportSettled(); });
  expect(scanPassport).toHaveBeenCalledOnce();
  expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith('_9j_2Q', undefined);
  expect(props.onBusy).toHaveBeenLastCalledWith(false);
  expect(screen.getByText('Preview selected')).toBeEnabled();
  expect(screen.getByText(/keep filling/i)).toHaveAttribute('role', 'status');
  const signal = vi.mocked(scanPassport).mock.calls[0][1];
  if (action === 'timeout') {
    await act(async () => { await vi.advanceTimersByTimeAsync(8_000); });
    expect(screen.getByText(/Enter the details manually/)).toBeVisible();
  } else {
    rerender(view(action === 'submit', action === 'defer'));
    rerender(view());
  }
  expect(signal.aborted).toBe(true);
  await act(async () => { pending.resolve(sample); });
  expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith('_9j_2Q', undefined);
  expect(screen.queryByText(/Check your passport/)).toBeNull();
  expect(screen.queryByText(/keep filling/i)).toBeNull();
});

it.each(['reading','review'])('retires local %s when the parent starts saving', async phase => {
  const labels = getMessages('en').registrations;
  const onFields = vi.fn();
  const pending = Promise.withResolvers<typeof sample>();
  if (phase === 'reading') vi.mocked(scanPassport).mockReturnValueOnce(pending.promise);
  const view = (disabled: boolean) => <PassportScan scope={scope} locale="en" labels={labels} local={labels.party}
    replaceable={saved} value={saved} disabled={disabled} onBusy={props.onBusy}
    onPicking={props.onPicking} onFields={onFields} />;
  const {rerender} = render(view(false));
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  await waitFor(() => expect(scanPassport).toHaveBeenCalledOnce());
  if (phase === 'review') await screen.findByText(labels.applyScan);
  rerender(view(true));
  expect(screen.queryByText(labels.applyScan)).toBeNull();
  rerender(view(false));
  await act(async () => { pending.resolve(sample); });
  expect(onFields).not.toHaveBeenCalled();
  expect(screen.queryByText(labels.applyScan)).toBeNull();
});

it('keeps the photo usable but requires an explicit send when consent was not given at selection', async () => {
  const {rerender} = render(<PassportScan {...props} scanConsent={false} />);
  expect(screen.getByText(/Send the photo for scanning/)).toBeVisible();
  choose();
  const send = await screen.findByRole('button', {name:'Send for scanning'});
  expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith('_9j_2Q', undefined);
  expect(props.onBusy).toHaveBeenLastCalledWith(false);
  rerender(<PassportScan {...props} />);
  expect(scanPassport).not.toHaveBeenCalled();
  fireEvent.click(send);
  await screen.findByText(/Check your passport/);
  expect(scanPassport).toHaveBeenCalledExactlyOnceWith(file, expect.any(AbortSignal), expect.any(Function), scope, '_9j_2Q');
});

it('does not transfer scan approval to replacements or deferred attachments', async () => {
  const view = (later = false) => <PassportScan {...props} scanConsent={false} photoOnly={later} />;
  const {rerender} = render(view());
  choose();
  fireEvent.click(await screen.findByText('Send for scanning'));
  await screen.findByText(/Check your passport/);
  choose();
  await screen.findByText('Send for scanning');
  rerender(view(true));
  expect(screen.queryByText('Send for scanning')).toBeNull();
  expect(scanPassport).toHaveBeenCalledOnce();
  expect(props.onPhoto).toHaveBeenLastCalledWith('_9j_2Q', undefined);
});

it('aborts an automatic scan when consent is revoked', async () => {
  vi.mocked(scanPassport).mockImplementation(() => new Promise(() => {}));
  const {rerender} = render(<PassportScan {...props} />);
  expect(screen.getByText(/Choosing a photo sends/)).toBeVisible();
  choose();
  await waitFor(() => expect(scanPassport).toHaveBeenCalledOnce());
  rerender(<PassportScan {...props} scanConsent={false} />);
  expect(vi.mocked(scanPassport).mock.calls[0][1].aborted).toBe(true);
  expect(screen.queryByText(/Reading passport/)).toBeNull();
});

it('ties the proxy permission statement to the scan action without submitting the form', async () => {
  const submit = vi.fn();
  render(<form onSubmit={submit}><PassportScan {...props} onBehalf scanConsent={false} /></form>);
  choose();
  const send = await screen.findByRole('button', {name: 'Send for scanning'});
  expect(send).toHaveAccessibleDescription(/permission from the participant or guardian/);
  expect(scanPassport).not.toHaveBeenCalled();
  fireEvent.click(send);
  await screen.findByText(/Check your passport/);
  expect(scanPassport).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
});

it('discards an explicitly requested scan if the overseas operator withdraws consent', async () => {
  const pending = Promise.withResolvers<typeof sample>();
  vi.mocked(scanPassport).mockReturnValueOnce(pending.promise);
  const view = (consent: boolean) => <PassportScan {...props} onBehalf scanConsent={consent} />;
  const {rerender} = render(view(false));
  choose();
  const send = await screen.findByRole('button', {name:'Send for scanning'});
  rerender(view(true));
  rerender(view(false));
  rerender(view(true));
  expect(scanPassport).not.toHaveBeenCalled();
  fireEvent.click(send);
  await waitFor(() => expect(scanPassport).toHaveBeenCalledOnce());
  rerender(view(false));
  expect(vi.mocked(scanPassport).mock.calls[0][1].aborted).toBe(true);
  await act(async () => { pending.resolve(sample); });
  expect(props.onPhoto).toHaveBeenCalledExactlyOnceWith('_9j_2Q', undefined);
  expect(screen.queryByText(/Check your passport/)).toBeNull();
});

it('never treats general annual consent as permission to scan a family member’s document', async () => {
  const annual = {auth: {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()},
    subjectId: crypto.randomUUID(), request: {entryId: crypto.randomUUID(), eventId: crypto.randomUUID()}};
  render(<PassportScan {...props} scope={annual} onBehalf />);
  choose();
  expect(await screen.findByText('Send for scanning')).toBeVisible();
  expect(scanPassport).not.toHaveBeenCalled();
});

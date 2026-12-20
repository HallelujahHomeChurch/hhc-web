import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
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
const props = {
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
  expect(props.onPhoto).toHaveBeenNthCalledWith(2, undefined);
  await screen.findByText(/Check your passport/);
  fireEvent.click(screen.getByRole('button', {name: 'Remove photo'}));
  expect(props.onPhoto).toHaveBeenNthCalledWith(4, undefined);
  const input = screen.getByLabelText('Choose passport photo');
  fireEvent.click(input);
  fireEvent(input, new Event('cancel'));
  expect(props.onPicking).toHaveBeenLastCalledWith(false);
  expect(props.onPhoto).toHaveBeenCalledTimes(4);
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
  expect(props.onPhoto).not.toHaveBeenCalled();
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
  expect(props.onPhoto.mock.calls).toEqual([['_9j_2Q', undefined], [undefined]]);
});

it('keeps the previous photo if the applicant declines replacement', async () => {
  render(<PassportScan {...props} />);
  choose();
  await screen.findByText(/Check your passport/);
  props.onSelected.mockReturnValueOnce(false);
  choose();
  expect(preparePassportPhoto).toHaveBeenCalledTimes(1);
  expect(props.onPhoto).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', {name: 'Remove photo'})).toBeVisible();
});

it('fills only missing fields without attaching or encoding an image on local-only scans', async () => {
  const onFields = vi.fn();
  const prepared = new File([], 'demo.jpg');
  const read = vi.spyOn(prepared, 'arrayBuffer');
  vi.mocked(preparePassportPhoto).mockResolvedValue(prepared);
  render(
    <PassportScan
      locale="en"
      local={getMessages('en').registrations.party}
      value={{passportNumber: 'KEEP'}}
      onPicking={props.onPicking}
      onBusy={props.onBusy}
      onFields={onFields}
    />,
  );
  choose();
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
    passportFamilyName:'SAMPLE', passportGivenName:'DEMO', passportExpiry:'2033-03-04', issuingCountry:'US',
  });
});

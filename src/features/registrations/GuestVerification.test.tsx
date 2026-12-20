import {act, fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {StrictMode} from 'react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {RegistrationPages} from './RegistrationPages';
import {captureFragment} from './pilot';

const api = vi.hoisted(() => ({guest: vi.fn(), page: vi.fn(), list: vi.fn(), home: vi.fn()}));
vi.mock('./client', () => ({publicClient: () => api}));

const id = (n: number) => '49a2da72-4131-4848-8912-' + String(n).padStart(12, '0');
const link = id(1);
const deadline = {endsAt: '2099-01-01T00:00:00Z', visibleUntil: '2099-01-01T00:00:00Z'};
const versions = {eventVersion: id(2), programRevision: id(3), surfaceRevision: id(4)};
const application = {
  ...deadline, ...versions, eventId: id(5), submissionEnabled: false,
  form: {ID: id(6), Pages: [{ID: id(7), Title: 'Schedule', Questions: [
    {ID: id(8), Label: 'Days', Kind: 'multi', Required: true, Options: [{ID: id(9), Label: 'Monday'}, {ID: id(10), Label: 'Sunday'}]},
    {ID: id(11), Label: 'Lunch', Kind: 'short', Individual: true, When: [{Parent: id(8), Option: id(9)}]}
  ]}]}
};
const form = {application, state: 'form', submissionEnabled: false, verificationRequired: true};
const proof = 'a'.repeat(42) + 'A';
const receipt = 'b'.repeat(42) + 'A';
const email = 'fixture@guest.test';

function open(locale: Parameters<typeof getMessages>[0] = 'en', direct = true, home = false) {
  history.replaceState(null, '', '/registrations/' + locale + (direct ? '#' + link : ''));
  captureFragment();
  return render(<StrictMode><RegistrationPages locale={locale} home={home} labels={getMessages(locale).registrations}/></StrictMode>);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('NEXT_PUBLIC_REGISTRATION_PILOT', '1');
  const page = {...deadline, link, layout: [{kind: 'heading', text: 'Workshop'}]};
  api.page.mockResolvedValue(page);
  api.list.mockResolvedValue({rows: [page]});
  api.home.mockResolvedValue({rows: [page]});
  api.guest.mockImplementation(async ({action}) => {
    const common = {submissionEnabled: false, expiresAt: new Date(Date.now() + 60000).toISOString()};
    if (action === 'form') return form;
    if (action === 'challenge') return {...common, state: 'challenged', challengeId: id(12)};
    if (action === 'verify') return {...common, state: 'verified', receiptId: id(13), receipt};
    return {state: action === 'query' ? 'verified' : 'revoked', submissionEnabled: false};
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each(['query', 'revoke'])('verifies only visible answers and consumes the receipt once for %s', async action => {
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByLabelText('Monday'));
  await user.type(screen.getByLabelText('Lunch'), 'discard');
  await user.click(screen.getByLabelText('Monday'));
  expect(screen.queryByLabelText('Lunch')).toBeNull();
  await user.click(screen.getByLabelText('Sunday'));
  fireEvent.change(screen.getByLabelText('Test email'), {target: {value: email}});
  await user.click(screen.getByRole('button', {name: 'Request code'}));
  const code = await screen.findByLabelText('Verification code');
  expect(screen.queryByLabelText('Test email')).toBeNull();
  await user.click(code);
  await user.paste(proof);
  await user.click(screen.getByRole('button', {name: 'Verify email'}));
  await user.click(await screen.findByRole('button', {name: action === 'query' ? 'Check verification' : 'Revoke verification'}));
  expect(await screen.findByText(action === 'query' ? /This confirmation can only be used once/ : /Verification revoked/)).toBeVisible();
  const draft = {link, ...versions, common: [{question: id(8), values: [id(10)]}], people: [[]], email};
  expect(api.guest.mock.calls.map(([body]) => body)).toEqual([
    {action: 'form', link}, {action: 'challenge', ...draft},
    {action: 'verify', ...draft, challengeId: id(12), proof}, {action, link, receiptId: id(13), receipt}
  ]);
  expect(screen.queryByRole('button', {name: 'Check verification'})).toBeNull();
  for (const value of [link, email, proof, receipt, id(12), id(13)]) {
    expect(document.body.innerHTML + location.href + JSON.stringify([localStorage, sessionStorage])).not.toContain(value);
  }
});

it.each([false, true])('does not ask for guest forms in listings (home=%s)', async home => {
  open('en', false, home);
  await screen.findByText('Workshop');
  expect(api.guest).not.toHaveBeenCalled();
});

it('only displays the public description when a member-only form is denied', async () => {
  api.guest.mockRejectedValue({status: 403, message: proof});
  open('zh-Hant');
  expect(await screen.findByText('Workshop')).toBeVisible();
  expect(screen.getByText(/未開放訪客驗信/)).toBeVisible();
  expect(document.querySelector('form')).toBeNull();
  expect(document.body.innerHTML).not.toContain(proof);
});

it('preserves drafts on same-version refresh and tab switches but resets on changed publication', async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, 'hidden', 'get');
  await act(async () => { open(); });
  fireEvent.change(screen.getByLabelText('Test email'), {target: {value: email}});
  await act(async () => vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByLabelText('Test email')).toHaveValue(email);
  hidden.mockReturnValue(true);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(screen.queryByLabelText('Test email')).toBeNull();
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(screen.getByLabelText('Test email')).toHaveValue(email);
  api.guest.mockResolvedValue({...form, application: {...application, surfaceRevision: id(21)}});
  await act(async () => vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByLabelText('Test email')).toHaveValue('');
});

it.each([
  {...form, verificationRequired: false},
  {...form, submissionEnabled: true},
  {...form, application: {...application, submissionEnabled: true}},
  {...form, application: {...application, eventVersion: ''}},
  {...form, application: {...application, form: {ID: id(6), Pages: [{ID: id(7), Questions: [{ID: id(8), Kind: 'member'}]}]}}}
])('refuses unsupported or unsafe responses %#', async response => {
  api.guest.mockResolvedValue(response);
  open();
  await screen.findByText(/Guest verification is unavailable/);
  expect(document.querySelector('form')).toBeNull();
});

it('closes guest access at the earlier verification deadline while the event remains visible', async () => {
  vi.useFakeTimers();
  api.guest.mockResolvedValue({...form, application: {...application, visibleUntil: new Date(Date.now() + 750).toISOString()}});
  await act(async () => { open(); });
  expect(screen.getByLabelText('Test email')).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(750));
  expect(screen.queryByLabelText('Test email')).toBeNull();
  expect(screen.getByText('Workshop')).toBeVisible();
});

it('accepts test mail only, handles rate limits and discards a challenge before editing', async () => {
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByLabelText('Monday'));
  const box = screen.getByLabelText('Test email');
  fireEvent.change(box, {target: {value: 'invalid@example.org'}});
  await user.click(screen.getByText('Request code'));
  expect(api.guest).toHaveBeenCalledTimes(1);
  fireEvent.change(box, {target: {value: email}});
  api.guest.mockRejectedValueOnce({status: 429, message: email});
  await user.click(screen.getByText('Request code'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
  expect(box).toHaveValue(email);
  await user.click(screen.getByText('Request code'));
  const input = await screen.findByLabelText('Verification code');
  api.guest.mockRejectedValueOnce({status: 403, message: proof});
  await user.click(input);
  await user.paste(proof);
  await user.click(screen.getByText('Verify email'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Verification failed');
  expect(input).toHaveValue('');
  await user.click(screen.getByText('Edit and request a new code'));
  expect(screen.getByLabelText('Test email')).toHaveValue(email);
  expect(screen.queryByLabelText('Verification code')).toBeNull();
  expect(document.body.innerHTML).not.toContain(proof);
});

it('aborts a challenge on unmount and discards its late response', async () => {
  const user = userEvent.setup();
  const page = open();
  await user.click(await screen.findByLabelText('Monday'));
  fireEvent.change(screen.getByLabelText('Test email'), {target: {value: email}});
  let resolve!: (result: object) => void;
  api.guest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await user.click(screen.getByText('Request code'));
  const signal: AbortSignal = api.guest.mock.calls.at(-1)?.[1];
  page.unmount();
  expect(signal.aborted).toBe(true);
  open();
  await act(async () => resolve({state: 'challenged', submissionEnabled: false, expiresAt: deadline.endsAt, challengeId: id(12)}));
  expect(await screen.findByLabelText('Test email')).toHaveValue('');
  expect(screen.queryByLabelText('Verification code')).toBeNull();
});

it('uses a fresh challenge after expiry and ignores duplicate submission while a request is pending', async () => {
  vi.useFakeTimers();
  await act(async () => { open(); });
  fireEvent.click(screen.getByLabelText('Monday'));
  fireEvent.change(screen.getByLabelText('Test email'), {target: {value: email}});
  const editor = screen.getByText('Request code').closest('form')!;
  await act(async () => {
    fireEvent.submit(editor);
    fireEvent.submit(editor);
  });
  expect(api.guest.mock.calls.filter(([body]) => body.action === 'challenge')).toHaveLength(1);
  expect(screen.getByLabelText('Verification code')).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(60001));
  expect(screen.queryByLabelText('Verification code')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('expired');
  expect(screen.getByLabelText('Test email')).toHaveValue(email);
});

it('does not replay a receipt when a one-use response is lost', async () => {
  const user = userEvent.setup();
  open();
  await user.click(await screen.findByLabelText('Monday'));
  await user.type(screen.getByLabelText('Lunch'), 'alpha');
  fireEvent.change(screen.getByLabelText('Test email'), {target: {value: email}});
  await user.click(screen.getByText('Request code'));
  await user.click(await screen.findByLabelText('Verification code'));
  await user.paste(proof);
  await user.click(screen.getByText('Verify email'));
  const expected = [[{question: id(11), values: ['alpha']}]];
  expect(api.guest.mock.calls[1][0].people).toEqual(expected);
  expect(api.guest.mock.calls[2][0].people).toEqual(expected);
  api.guest.mockRejectedValueOnce({message: receipt});
  await user.click(await screen.findByText('Revoke verification'));
  await screen.findByText(/receipt may have been used/);
  expect(screen.queryByText('Check verification')).toBeNull();
  expect(screen.queryByText('Revoke verification')).toBeNull();
  expect(document.body.innerHTML).not.toContain(receipt);
  expect(api.guest).toHaveBeenCalledTimes(4);
});

it.each([
  ['zh-Hans', '获取验证码'], ['ja', '確認コードを取得'], ['ko', '인증 코드 요청']
] as const)('localizes the direct guest rehearsal in %s', async (locale, label) => {
  open(locale);
  expect(await screen.findByRole('button', {name: label})).toBeVisible();
  expect(api.guest).toHaveBeenCalledTimes(1);
});

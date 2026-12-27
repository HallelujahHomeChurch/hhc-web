import {act, fireEvent, render, renderHook, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {PhotoPreview} from './AnnualPhotoControls';
import {useProtectedDraft} from './ProtectedDraft';
import {SignupReview} from './SignupReview';
import {annualRequest} from './annualTransport';
import {useBeforeUnload} from './useBeforeUnload';

const session = vi.hoisted(() => ({owner: 'member-1'}));
vi.mock('@/components/layout/AccountControl', () => ({useAccountIdentity: () => session.owner}));
vi.mock('./annualTransport', () => ({annualRequest: vi.fn()}));

const t = getMessages('zh-Hant').registrations;
const request = vi.mocked(annualRequest);

beforeEach(() => {
  sessionStorage.clear();
  vi.resetAllMocks();
  session.owner = 'member-1';
});

it('binds the participant label to the PhotoPreview dialog heading without exposing persistent thumbnails', async () => {
  render(<PhotoPreview locale="zh-Hant" origin="local" subjectLabel="2 · 王小華" imageBase64="_9j_2Q" />);

  // No passport image pixels are mounted before the user opens the preview modal.
  expect(screen.queryByRole('img')).toBeNull();

  fireEvent.click(screen.getByRole('button', {name: '預覽剛選的照片'}));

  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('預覽剛選的照片 · 2 · 王小華');
  expect(screen.getByRole('img', {name: '預覽剛選的照片'})).toBeVisible();
});

it('shows missing-field prompts and privacy-preserving passport/photo status tags in SignupReview', () => {
  const revisit = vi.fn();
  render(
    <SignupReview
      labels={t}
      busy={false}
      preference={t.party.office}
      revisit={revisit}
      rows={[
        {
          name: '王小明',
          ticket: 'saved',
          firstTime: '是',
          statusTags: [t.passportProvided, '照片已選好'],
        },
        {
          name: '王小華',
          ticket: 'unselected',
          missing: t.emergency.title,
        },
      ]}
    />,
  );

  expect(screen.getByRole('button', {name: /1 · 王小明/})).toHaveTextContent('教會協助 · 護照已提供 · 照片已選好');
  const incompleteRow = screen.getByRole('button', {name: /2 · 王小華/});
  expect(incompleteRow).toHaveTextContent(`${t.missingAnswer} · ${t.emergency.title}`);
  fireEvent.click(incompleteRow);
  expect(revisit).toHaveBeenCalledWith(1);
});

it('flags restored only when an earlier cloud draft is loaded and clears it on discard', async () => {
  type Command = {task: string; operationId: string; stamp: string; data: {note: string}};
  const savedEnvelopes = new Map<string, Command>();
  request.mockImplementation(async (body) => {
    const cmd = body.command as Command;
    if (cmd.task === 'draftSave') {
      savedEnvelopes.set(cmd.operationId, cmd);
      return {expiresAt: new Date(Date.now() + 1200000).toISOString()};
    }
    if (cmd.task === 'draftDrop') {
      savedEnvelopes.delete(cmd.operationId);
      return {removed: true};
    }
    const found = savedEnvelopes.get(cmd.operationId);
    if (!found || found.stamp !== cmd.stamp) throw {status: 412};
    return {expiresAt: new Date(Date.now() + 1200000).toISOString(), values: found.data};
  });

  const target = {eventId: crypto.randomUUID(), eventVersion: crypto.randomUUID(), kind: 'signup' as const};
  const auth = {getAccessToken: vi.fn(), refreshAfterUnauthorized: vi.fn()};
  const restore = vi.fn(() => true);

  const firstSession = renderHook(
    ({note}: {note?: string}) =>
      useProtectedDraft({
        auth,
        target,
        version: 'v1',
        values: note ? {note} : undefined,
        enabled: true,
        restoreWhen: note ? undefined : 'signup',
        restore,
      }),
    {initialProps: {note: 'draft-value'}},
  );

  // Normal typing never triggers the restored banner state.
  expect(firstSession.result.current.restored).toBe(false);
  await waitFor(() => expect(savedEnvelopes.size).toBe(1), {timeout: 3000});
  firstSession.unmount();

  const reopened = renderHook(() =>
    useProtectedDraft({
      auth,
      target,
      version: 'v1',
      values: undefined,
      enabled: true,
      restoreWhen: 'signup',
      restore,
    }),
  );

  await waitFor(() => expect(reopened.result.current.restored).toBe(true));
  expect(restore).toHaveBeenCalledWith({note: 'draft-value'});

  act(() => {
    reopened.result.current.discard();
  });
  expect(reopened.result.current.restored).toBe(false);
  await waitFor(() => expect(sessionStorage.length).toBe(0));
});

it('guards unsaved state on beforeunload only while enabled', () => {
  const {rerender} = renderHook(({enabled}) => useBeforeUnload(enabled), {
    initialProps: {enabled: true},
  });

  const blockedEvent = new Event('beforeunload', {cancelable: true});
  window.dispatchEvent(blockedEvent);
  expect(blockedEvent.defaultPrevented).toBe(true);

  rerender({enabled: false});
  const cleanEvent = new Event('beforeunload', {cancelable: true});
  window.dispatchEvent(cleanEvent);
  expect(cleanEvent.defaultPrevented).toBe(false);
});

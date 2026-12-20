import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {readerFixture} from '@/features/weekly-reader/test-fixture';
import {bulletinSeriesLabels, getMessages} from '@/i18n/messages';
import {offlineListCopy} from './offlineListCopy';
import {OfflineContentPage} from './OfflineContentPage';
const store = vi.hoisted(() => ({supportsOfflineReader: vi.fn(() => true), watchOfflineEdition: vi.fn<(_selector: unknown, changed: () => void) => () => void>(() => () => {}), getOfflineIdentity: vi.fn(), listOfflineSaves: vi.fn(), readOfflineSave: vi.fn(), removeOfflineSave: vi.fn(), readOfflineRemovalSnapshot: vi.fn()}));
const identity = vi.hoisted(() => ({accountId: null as string | null, changed: () => {}}));
vi.mock('@/features/weekly-reader/offline-store', () => store);
vi.mock('@/features/weekly-reader/offline-session', () => ({watchOfflineAccount: (changed: () => void) => {identity.changed = changed; return () => {};}}));
vi.mock('@/components/layout/AccountControl', () => ({useAccountIdentity: () => identity.accountId}));
const m = getMessages('en').weeklyReader;
const save = {selector: {accountId: 'account-a', issueNumber: 1739, series: 'general', contentLocale: 'zh-Hant'}, documentId: readerFixture().access.documentId, revision: 1, offlineValidUntil: readerFixture().access.offlineValidUntil, size: 1024};
const snapshot = {accountId: 'account-a', documentId: save.documentId, revision: 1, pending: false, instanceId: 'instance'};
beforeEach(() => {
  vi.resetAllMocks(); identity.accountId = null;
  vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'true');
  store.getOfflineIdentity.mockResolvedValue({accountId: 'account-a', epoch: 1});
  store.listOfflineSaves.mockResolvedValue([save]); store.readOfflineSave.mockResolvedValue({status: 'revalidation_required'});
  store.readOfflineRemovalSnapshot.mockResolvedValue(snapshot); store.removeOfflineSave.mockResolvedValue(undefined);
});
it('lists locked downloads without private text and removes only after the house dialog accepts the exact snapshot', async () => {
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  const link = await screen.findByRole('link', {name: /1739 · General bulletin/});
  expect(link).toHaveAttribute('href', '/en/literature-ministry/1739/read/general/zh-Hant');
  expect(screen.getByText(m.offlineLocked)).toBeInTheDocument();
  expect(screen.queryByText('Private weekly')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: /Remove download · 1739/}));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveAccessibleName(/Remove download · 1739 · General bulletin · .+/);
  expect(dialog.closest('.hhc-modal-overlay')).toHaveAttribute('data-reader-exit');
  expect(dialog).toHaveTextContent(m.offlineRemoveConfirm); expect(store.removeOfflineSave).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', {name: m.removeOffline}));
  await waitFor(() => expect(store.removeOfflineSave).toHaveBeenCalledExactlyOnceWith(save.selector, snapshot));
});
it('shows the unsynced warning and cancels without removing', async () => {
  store.readOfflineRemovalSnapshot.mockResolvedValue({...snapshot, pending: true});
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  fireEvent.click(await screen.findByRole('button', {name: /Remove download · 1739/}));
  const dialog = await screen.findByRole('alertdialog'); expect(dialog).toHaveTextContent(m.unsyncedWarning);
  expect(store.readOfflineRemovalSnapshot).toHaveBeenCalledWith(save.selector);
  fireEvent.click(within(dialog).getByRole('button', {name: m.noteCancel}));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(store.removeOfflineSave).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('button', {name: /Remove download · 1739/})).toHaveFocus());
});
it('retains the download and reloads after a stale decision or a storage failure', async () => {
  store.removeOfflineSave.mockRejectedValue(new Error('offline_replica_changed'));
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  fireEvent.click(await screen.findByRole('button', {name: /Remove download · 1739/}));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', {name: m.removeOffline}));
  expect(await screen.findByRole('alert')).toHaveTextContent(offlineListCopy.en.removal);
  expect(await screen.findByRole('link', {name: /1739 · General bulletin/})).toBeInTheDocument();
  await waitFor(() => expect(store.listOfflineSaves).toHaveBeenCalledTimes(2));
});
it.each(['account', 'owner', 'unmount'] as const)('invalidates a pending snapshot on %s change', async change => {
  let finish!: (value: unknown) => void;
  store.readOfflineRemovalSnapshot.mockReturnValue(new Promise(resolve => {finish = resolve;}));
  identity.accountId = 'account-a';
  const view = render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  fireEvent.click(await screen.findByRole('button', {name: /Remove download · 1739/}));
  fireEvent.click(screen.getByRole('button', {name: /Remove download · 1739/}));
  expect(store.readOfflineRemovalSnapshot).toHaveBeenCalledOnce();
  if (change === 'account') {identity.accountId = 'account-b'; view.rerender(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);}
  else if (change === 'owner') act(() => identity.changed());
  else view.unmount();
  await act(async () => finish(snapshot));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(); expect(store.removeOfflineSave).not.toHaveBeenCalled();
});
it('hides previous-account downloads immediately and discards their pending listing', async () => {
  let finish!: (value: unknown[]) => void;
  store.listOfflineSaves.mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
  identity.accountId = 'account-a';
  const view = render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  await waitFor(() => expect(finish).toBeDefined());
  identity.accountId = 'account-b'; view.rerender(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  await act(async () => finish([save]));
  expect(screen.queryByRole('link', {name: /1739 · General bulletin/})).not.toBeInTheDocument();
});

it('discards a pending listing on offline-owner notification even before auth changes', async () => {
  let finish!: (value: unknown[]) => void;
  store.listOfflineSaves.mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels("en")} messages={m}/>);
  await waitFor(() => expect(finish).toBeDefined());
  store.getOfflineIdentity.mockResolvedValue({accountId: null, epoch: 2});
  act(() => identity.changed());
  await act(async () => finish([save]));
  expect(screen.queryByRole('link', {name: /1739 · General bulletin/})).not.toBeInTheDocument();
});

it.each([8, 20])('renders all %i saved issues including the final action', async count => {
  store.listOfflineSaves.mockResolvedValue(Array.from({length: count}, (_, i) => ({
    ...save, documentId: 'issue-' + i, selector: {...save.selector, issueNumber: 1739 - i}
  })));
  render(<OfflineContentPage locale="zh-Hant" seriesLabels={bulletinSeriesLabels('zh-Hant')} messages={getMessages('zh-Hant').weeklyReader}/>);
  await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(count + 1));
  expect(screen.getAllByRole('button')).toHaveLength(count);
});

it('waits for storage and allows retry without reporting a false empty list', async () => {
  store.listOfflineSaves.mockRejectedValueOnce(new Error('blocked')).mockResolvedValueOnce([]);
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels('en')} messages={m}/>);
  expect(screen.getByRole('status')).toHaveTextContent(m.loading);
  expect(screen.queryByText(m.offlineEmpty)).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent(m.offlineInitError);
  expect(screen.queryByText(m.offlineEmpty)).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: m.retry}));
  expect(await screen.findByText(m.offlineEmpty)).toBeInTheDocument();
});

it.each(['disabled', 'unsupported', 'owner'] as const)('distinguishes %s from an empty library', async state => {
  if (state === 'disabled') vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'false');
  if (state === 'unsupported') store.supportsOfflineReader.mockReturnValue(false);
  if (state === 'owner') identity.accountId = 'different';
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels('en')} messages={m}/>);
  expect(await screen.findByText(offlineListCopy.en[state])).toBeInTheDocument();
  expect(screen.queryByText(m.offlineEmpty)).toBeNull();
  expect(store.listOfflineSaves).not.toHaveBeenCalled();
});

it.each([0, 1])('rechecks the authoritative list after a concurrent relist and focuses the remaining target (%i)', async count => {
  const next = {...save, documentId: 'second', selector: {...save.selector, issueNumber: 1740}};
  const rows = count ? [save, next] : [save];
  store.listOfflineSaves.mockResolvedValueOnce(rows).mockResolvedValueOnce(structuredClone(rows)).mockResolvedValue(rows.slice(1));
  store.readOfflineSave.mockResolvedValue({status: 'expired'});
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels('en')} messages={m}/>);
  fireEvent.click(await screen.findByRole('button', {name: /Remove download · 1739/}));
  const dialog = await screen.findByRole('alertdialog');
  await act(async () => store.watchOfflineEdition.mock.calls[0][1]());
  expect(store.listOfflineSaves).toHaveBeenCalledTimes(2);
  fireEvent.click(within(dialog).getByRole('button', {name: m.removeOffline}));
  const target = count ? await screen.findByRole('button', {name: /Remove download · 1740/}) : await screen.findByText(m.offlineEmpty);
  await waitFor(() => expect(target).toHaveFocus());
  if (count) expect(screen.getByText(offlineListCopy.en.expired)).toBeInTheDocument();
  expect(screen.queryByRole('link', {name: /1739/})).toBeNull();
  expect(store.removeOfflineSave).toHaveBeenCalledExactlyOnceWith(save.selector, snapshot);
});

it('retains a same-revision replacement after the store rejects a stale confirmation', async () => {
  store.removeOfflineSave.mockRejectedValue(new Error('offline_replica_changed'));
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels('en')} messages={m}/>);
  fireEvent.click(await screen.findByRole('button', {name: /Remove download · 1739/}));
  const dialog = await screen.findByRole('alertdialog');
  store.listOfflineSaves.mockResolvedValue([{...save, size: 2048}]);
  await act(async () => store.watchOfflineEdition.mock.calls[0][1]());
  fireEvent.click(within(dialog).getByRole('button', {name: m.removeOffline}));
  expect(await screen.findByRole('alert')).toHaveTextContent(offlineListCopy.en.removal);
  expect(await screen.findByText(/Size 2 KB/)).toBeInTheDocument();
  expect(store.readOfflineRemovalSnapshot).toHaveBeenCalledOnce();
  expect(store.removeOfflineSave).toHaveBeenCalledExactlyOnceWith(save.selector, snapshot);
});

it('restores the original item on cancel even when a cross-tab deletion changes its index', async () => {
  const other = (issueNumber: number) => ({...save, documentId: 'id' + issueNumber, selector: {...save.selector, issueNumber}});
  store.listOfflineSaves.mockResolvedValueOnce([other(1738), save, other(1740)]).mockResolvedValue([save, other(1740)]);
  render(<OfflineContentPage locale="en" seriesLabels={bulletinSeriesLabels('en')} messages={m}/>);
  fireEvent.click(await screen.findByRole('button', {name: /Remove download · 1739/}));
  const dialog = await screen.findByRole('alertdialog');
  await act(async () => store.watchOfflineEdition.mock.calls[0][1]());
  fireEvent.click(within(dialog).getByRole('button', {name: m.noteCancel}));
  await waitFor(() => expect(screen.getByRole('button', {name: /Remove download · 1739/})).toHaveFocus());
  expect(screen.queryByRole('link', {name: /1738/})).toBeNull();
  expect(store.removeOfflineSave).not.toHaveBeenCalled();
});

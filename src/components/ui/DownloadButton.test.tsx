import {Blob} from 'node:buffer';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {DownloadButton} from './DownloadButton';

const captureHandledError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability', () => ({captureHandledError}));

const bulletin = {
  issueId: '00000000-0000-4000-8000-000000000001', series: 'general' as const, locale: 'zh-Hant' as const,
  issueNumber: 1737, date: '2026-09-13', title: '週報', subtitle: '', downloadName: '1737.pdf'
};

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); captureHandledError.mockClear(); localStorage.clear(); });

describe('DownloadButton', () => {
  it('keeps simultaneous ready and failed downloads at their respective actions', async () => {
    vi.stubGlobal('Blob', Blob);
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const workflow = {
      createDownloadJob: vi.fn()
        .mockResolvedValueOnce({id: 'a', operationProgress: {status: 'ready', percent: 100}})
        .mockResolvedValueOnce({id: 'b', operationProgress: {status: 'failed', percent: 10}}),
      getDownloadJob: vi.fn(), downloadPreparedBulletin: vi.fn().mockResolvedValue(new Response('pdf'))
    };
    const {container} = render(<>
      <DownloadButton bulletin={bulletin} workflow={workflow} label="繁中" readyLabel="請再次點開" notice="下載說明" />
      <DownloadButton bulletin={{...bulletin, locale: 'en'}} workflow={workflow} label="English" errorLabel="無法下載" />
    </>);
    fireEvent.click(screen.getByRole('button', {name: '繁中'}));
    fireEvent.click(screen.getByRole('button', {name: 'English'}));
    expect(await screen.findByRole('link', {name: '繁中'})).toHaveAccessibleDescription('下載說明 請再次點開');
    expect(screen.getByRole('button', {name: 'English'})).toHaveAccessibleDescription('無法下載');
    expect(screen.getByRole('alert')).toHaveTextContent('無法下載');
    expect(container.querySelector('.hhc-toast-region')).toBeNull();
  });

  it.each(['setItem', 'removeItem'] as const)('completes a single download when %s is blocked', async method => {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weekly');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue({id: 'job', operationProgress: {status: 'ready', percent: 100}}),
      getDownloadJob: vi.fn(), downloadPreparedBulletin: vi.fn().mockResolvedValue(new Response('pdf'))
    };
    const view = render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);
    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    await act(async () => {});
    expect(click).toHaveBeenCalledOnce();
    expect(screen.getByRole('button')).toBeEnabled();
    view.unmount();
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);
    expect(workflow.getDownloadJob).not.toHaveBeenCalled();
    expect(workflow.createDownloadJob).toHaveBeenCalledOnce();
  });

  it('continues a transient failure with the same key even without storage', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const workflow = {createDownloadJob: vi.fn().mockRejectedValue(new Error('offline')), getDownloadJob: vi.fn(), downloadPreparedBulletin: vi.fn()};
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);
    for (let i = 0; i < 2; ++i) {
      fireEvent.click(screen.getByRole('button'));
      await act(async () => {});
      expect(screen.getByRole('alert')).toBeInTheDocument();
    }
    expect(workflow.createDownloadJob.mock.calls[1][1]).toBe(workflow.createDownloadJob.mock.calls[0][1]);
  });

  it('keeps the PWA file readable after opening and retrying, then releases it on unmount', async () => {
    vi.stubGlobal('Blob', Blob);
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'ready', stage: 'ready', percent: 100, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 1_000}}),
      getDownloadJob: vi.fn(),
      downloadPreparedBulletin: vi.fn().mockResolvedValue(new Response('pdf'))
    };
    const view = render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);
    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    const link = await screen.findByRole('link', {name: '下載週報'});
    const url = link.getAttribute('href')!;
    link.addEventListener('click', (event) => event.preventDefault());
    expect(await (await fetch(url)).text()).toBe('pdf');

    for (let attempt = 0; attempt < 2; attempt++) {
      fireEvent.click(link);
      expect(await (await fetch(url)).text()).toBe('pdf');
      expect(screen.getByRole('link', {name: '下載週報'})).toHaveAttribute('href', url);
    }
    view.unmount();
    await expect(fetch(url)).rejects.toThrow();
  });

  it('keeps a browser download readable beyond the handoff and releases replaced files', async () => {
    vi.stubGlobal('Blob', Blob);
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'ready', stage: 'ready', percent: 100, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 1_000}}),
      getDownloadJob: vi.fn(),
      downloadPreparedBulletin: vi.fn().mockImplementation(() => Promise.resolve(new Response('pdf')))
    };
    const urls: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { urls.push(this.href); });
    const view = render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);
    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(await (await fetch(urls[0])).text()).toBe('pdf');
    await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 1_100)); });
    expect(await (await fetch(urls[0])).text()).toBe('pdf');

    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    await waitFor(() => expect(urls).toHaveLength(2));
    await expect(fetch(urls[0])).rejects.toThrow();
    expect(await (await fetch(urls[1])).text()).toBe('pdf');
    view.unmount();
    await expect(fetch(urls[1])).rejects.toThrow();
  });

  it('does not resume a download from a different series', () => {
    localStorage.setItem(`weekly-download-job:anonymous:${bulletin.issueId}:${bulletin.locale}`, JSON.stringify({idempotencyKey: 'old', jobId: 'other-series'}));
    localStorage.setItem(`weekly-download-job:anonymous:${bulletin.issueId}:children:${bulletin.locale}`, JSON.stringify({idempotencyKey: 'other', jobId: 'children-job'}));
    const workflow = {createDownloadJob: vi.fn(), getDownloadJob: vi.fn(), downloadPreparedBulletin: vi.fn()};
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="Download" />);
    expect(workflow.getDownloadJob).not.toHaveBeenCalled();
  });
  it('downloads only the protected response and never exposes a direct file URL', async () => {
    const download = vi.fn().mockResolvedValue(new Response('pdf', {headers: {'content-disposition': "attachment; filename*=UTF-8''1737-%E9%80%B1%E5%A0%B1.pdf"}}));
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'ready', stage: 'ready', percent: 100, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 1_000}}),
      getDownloadJob: vi.fn(),
      downloadPreparedBulletin: download
    };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weekly');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);

    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(workflow.createDownloadJob).toHaveBeenCalledWith(bulletin, expect.any(String), expect.any(AbortSignal));
    expect(download).toHaveBeenCalledWith(bulletin, 'job-1', expect.any(AbortSignal));
    expect(click).toHaveBeenCalledOnce();
    expect(click.mock.instances[0]).toHaveProperty('href', 'blob:weekly');
    expect(click.mock.instances[0]).toHaveProperty('download', '1737-週報.pdf');
  });

  it('re-reads a ready PDF if its body is interrupted after HTTP 200', async () => {
    const ready = {id: 'job-1', operationProgress: {status: 'ready', percent: 100}};
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue(ready), getDownloadJob: vi.fn(),
      downloadPreparedBulletin: vi.fn()
        .mockResolvedValueOnce({blob: async () => {throw new TypeError('interrupted');}})
        .mockResolvedValueOnce(new Response('complete PDF'))
    };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:complete');
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="Download" />);
    fireEvent.click(screen.getByRole('button', {name: 'Download'}));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(workflow.createDownloadJob).toHaveBeenCalledOnce();
    expect(workflow.downloadPreparedBulletin).toHaveBeenCalledTimes(2);
  });

  it('replaces an obsolete persisted job with a fresh idempotency key', async () => {
    const key = `weekly-download-job:anonymous:${bulletin.issueId}:${bulletin.series}:${bulletin.locale}`;
    localStorage.setItem(key, JSON.stringify({idempotencyKey: 'old-key', jobId: 'old-job'}));
    const workflow = {
      getDownloadJob: vi.fn().mockRejectedValue({status: 409, code: 'bulletin_changed'}),
      createDownloadJob: vi.fn().mockResolvedValue({id: 'new-job', operationProgress: {status: 'running', percent: 10, retryAfterMs: 10000}}),
      downloadPreparedBulletin: vi.fn()
    };
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="Download" />);
    await screen.findByRole('progressbar');
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({jobId: 'new-job'}));
    expect(workflow.createDownloadJob).toHaveBeenCalledOnce();
    expect(workflow.createDownloadJob.mock.calls[0][1]).not.toBe('old-key');
  });
  it('keeps a failed protected download recoverable', async () => {
    const workflow = {createDownloadJob: vi.fn().mockRejectedValue(new Error('unavailable')), getDownloadJob: vi.fn(), downloadPreparedBulletin: vi.fn()};
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" errorLabel="暫時無法下載" />);

    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('暫時無法下載');
    expect(captureHandledError).toHaveBeenCalledWith(expect.anything(), {operation: 'weekly.download'});
  });

  it('resumes a persisted job without creating a duplicate', async () => {
    localStorage.setItem(`weekly-download-job:anonymous:${bulletin.issueId}:${bulletin.series}:${bulletin.locale}`, JSON.stringify({idempotencyKey: 'attempt-1', jobId: 'job-1'}));
    const download = vi.fn().mockResolvedValue(new Response('pdf'));
    const workflow = {
      createDownloadJob: vi.fn(),
      getDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'ready', stage: 'ready', percent: 100, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 1_000}}),
      downloadPreparedBulletin: download
    };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weekly');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" />);

    await waitFor(() => expect(download).toHaveBeenCalledWith(bulletin, 'job-1', expect.any(AbortSignal)));
    expect(workflow.createDownloadJob).not.toHaveBeenCalled();
    expect(localStorage.getItem(`weekly-download-job:anonymous:${bulletin.issueId}:${bulletin.series}:${bulletin.locale}`)).toBeNull();
  });

  it('keeps the same progress copy when resuming a running job', async () => {
    localStorage.setItem(`weekly-download-job:anonymous:${bulletin.issueId}:${bulletin.series}:${bulletin.locale}`, JSON.stringify({idempotencyKey: 'attempt-1', jobId: 'job-1'}));
    const workflow = {
      createDownloadJob: vi.fn(),
      getDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'running', stage: 'watermarking', percent: 65, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 10_000}}),
      downloadPreparedBulletin: vi.fn()
    };

    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" preparingLabel="正在準備下載週報 {progress} %。" />);

    expect(await screen.findByRole('progressbar', {name: '正在準備下載週報 65 %。'})).toHaveAttribute('aria-valuenow', '65');
    expect(workflow.createDownloadJob).not.toHaveBeenCalled();
  });

  it('polls with the server delay and reports determinate progress', async () => {
    vi.useFakeTimers();
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'running', stage: 'watermarking', percent: 40, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 10}}),
      getDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'ready', stage: 'ready', percent: 100, updatedAt: '2026-09-21T00:00:01Z', retryAfterMs: 1_000}}),
      downloadPreparedBulletin: vi.fn().mockResolvedValue(new Response('pdf'))
    };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:weekly');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" preparingLabel="正在準備下載週報 {progress} %。" />);

    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('progressbar', {name: '正在準備下載週報 40 %。'})).toHaveAttribute('aria-valuenow', '40');
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(workflow.getDownloadJob).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(workflow.getDownloadJob).toHaveBeenCalledWith(bulletin, 'job-1', expect.any(AbortSignal));
    expect(workflow.downloadPreparedBulletin).toHaveBeenCalledWith(bulletin, 'job-1', expect.any(AbortSignal));
  });

  it.each([0, 5, 65, 100])('formats %i percent with the localized percent sign', async (percent) => {
    const workflow = {
      createDownloadJob: vi.fn().mockResolvedValue({id: 'job-1', operationProgress: {status: 'running', stage: 'watermarking', percent, updatedAt: '2026-09-21T00:00:00Z', retryAfterMs: 10_000}}),
      getDownloadJob: vi.fn(),
      downloadPreparedBulletin: vi.fn()
    };
    render(<DownloadButton bulletin={bulletin} workflow={workflow} label="下載週報" preparingLabel="正在準備下載週報 {progress} %。" />);

    fireEvent.click(screen.getByRole('button', {name: '下載週報'}));

    expect(await screen.findByRole('progressbar', {name: `正在準備下載週報 ${percent} %。`})).toHaveAttribute('aria-valuenow', String(percent));
  });
});

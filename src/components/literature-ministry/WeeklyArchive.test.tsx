import {act, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {WeeklyArchive} from './WeeklyArchive';
import * as weeklyApi from '@/features/weekly/api';
import {getMessages} from '@/i18n/messages';
import type {Locale} from '@/i18n/locales';

const captureHandledError = vi.hoisted(() => vi.fn());
const authorization = vi.hoisted(() => ({getAccessToken: vi.fn().mockResolvedValue('token'), refreshAfterUnauthorized: vi.fn()}));
const bulletinAccess = vi.hoisted((): {status: 'available'; editions: Array<{series: 'general' | 'children'; locale: 'zh-Hant' | 'zh-Hans' | 'en'}>} => ({status: 'available', editions: [{series: 'general', locale: 'zh-Hant'}]}));
const search = vi.hoisted(() => ({value: ''}));
const account = vi.hoisted(() => ({id: 'member-a'}));
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountIdentity: () => account.id,
  useBulletinAccess: () => bulletinAccess,
  useBulletinAuthorization: () => authorization
}));
vi.mock('@/lib/observability', () => ({captureHandledError}));
vi.mock('next/navigation', () => ({useSearchParams: () => new URLSearchParams(search.value), useRouter: () => ({replace, push})}));

vi.mock('next/link', async original => ({
  ...await original<typeof import('next/link')>(),
  default: ({href, onNavigate, scroll, ...props}: import('react').ComponentProps<typeof import('next/link').default>) => {
    void scroll;
    return <a {...props} href={String(href)} onClick={event => {
      event.preventDefault();
      onNavigate?.({preventDefault: () => {}});
    }}/>;
  }
}));

const baseMessages = {
  eyebrow: 'Weekly Bulletin', archiveTitle: 'Downloads', archiveIntro: 'Available languages', latestLabel: 'Latest',
  general: 'General bulletin', children: "Children's bulletin",
  allIssuesTitle: 'History', paginationNote: 'Newest first', paginationLabel: 'Pages', previousPage: 'Previous',
  nextPage: 'Next', pageLabel: 'Page {page}', loading: 'Loading', loadError: 'Unavailable', retry: 'Retry', empty: 'No bulletins',
  downloading: 'Preparing download', downloadReady: 'Ready', downloadError: 'Download unavailable', readOnline:'Read online'
};
const messagesFor = (locale: Locale) => ({...getMessages(locale).literatureMinistry, ...baseMessages});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  search.value = '';
  account.id = 'member-a';
  bulletinAccess.editions = [{series: 'general', locale: 'zh-Hant'}];
});
beforeEach(() => vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'true'));

describe('WeeklyArchive', () => {
  it.each([
    ['zh-Hant', '下載 PDF: 简中', '原版部分內容為繁體'],
    ['zh-Hans', '下载 PDF: 简中', '原版部分内容为繁体']
  ] as const)('describes the Simplified PDF in %s without changing the heading', async (locale, label, notice) => {
    search.value = 'mode=pdf&series=general&contentLocale=zh-Hans&issueNumber=1253';
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hans'}];
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse({...bulletin, locale: 'zh-Hans', issueNumber: 1253})));
    render(<WeeklyArchive locale={locale} messages={messagesFor(locale)}/>);
    const button = await screen.findByRole('button', {name: label});
    expect(button).toHaveAccessibleDescription(notice);
    expect(screen.getByText(notice)).toBeVisible();
    expect(screen.getByRole('heading', {name: bulletin.title})).toBeInTheDocument();
  });

  it('does not annotate online reading of a mixed-script PDF issue', async () => {
    search.value = 'mode=online&series=general&contentLocale=zh-Hans&issueNumber=1253';
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hans'}];
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse({...bulletin, locale: 'zh-Hans', issueNumber: 1253}, 1, false)));
    render(<WeeklyArchive locale="zh-Hant" messages={messagesFor('zh-Hant')}/>);
    expect(await screen.findByRole('link', {name: 'Read online: 简中'})).toBeInTheDocument();
    expect(screen.queryByText('原版部分內容為繁體')).not.toBeInTheDocument();
  });

  it('keeps the requested edition for latest-issue returns from legal acceptance', async () => {
    search.value = 'series=general&contentLocale=en';
    bulletinAccess.editions = [{series: 'general', locale: 'en'}, {series: 'general', locale: 'zh-Hant'}];
    const fetcher = vi.fn<typeof fetch>(async () => discoveryResponse({...bulletin, locale: 'en'}, 100));
    vi.stubGlobal('fetch', fetcher);
    render(<WeeklyArchive locale="zh-Hant" messages={messagesFor("zh-Hant")}/>);
    expect(await screen.findByRole('button', {name: '下載 PDF: English'})).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledOnce();
    const query = new URL((fetcher.mock.calls[0]![0] as Request).url).searchParams;
    expect(query.get('locales')).toBe('en'); expect(query.get('limit')).toBe('1'); expect(query.has('issueNumber')).toBe(false);
    expect(screen.queryByRole('link', {name: 'Next'})).not.toBeInTheDocument();
  });
  it('keeps an exact issue and content language across PDF/online selection', async () => {
    search.value = 'series=children&issueNumber=1300&contentLocale=en&mode=online';
    bulletinAccess.editions = [{series: 'children', locale: 'en'}, {series: 'general', locale: 'zh-Hant'}];
    const fetcher = vi.fn<typeof fetch>(async () => discoveryResponse({...bulletin, series: 'children', locale: 'en', issueNumber: 1300}, 1, false));
    vi.stubGlobal('fetch', fetcher);
    render(<WeeklyArchive locale="zh-Hant" messages={messagesFor("zh-Hant")}/>);
    const link = await screen.findByRole('link', {name: /Read online:/});
    expect(link).toHaveAttribute('href', '/zh-Hant/literature-ministry/1300/read/children/en');
    expect(fetcher).toHaveBeenCalledOnce();
    const query = new URL((fetcher.mock.calls[0]![0] as Request).url).searchParams;
    expect(query.get('issueNumber')).toBe('1300');
    expect(query.get('locales')).toBe('en');
    expect(query.get('series')).toBe('children');
    expect(screen.queryByText('Latest')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', {name: '下載 PDF'}));
    expect(replace).toHaveBeenCalledWith('/zh-Hant/literature-ministry?series=children&issueNumber=1300&contentLocale=en', {scroll: false});
  });

  it.each([
    'series=children&issueNumber=1300&contentLocale=en',
    'series=general&issueNumber=0&contentLocale=zh-Hant',
    'series=general&issueNumber=1737&issueNumber=1738&contentLocale=zh-Hant',
    'issueNumber=1737',
  ])('never silently substitutes an unauthorized or invalid target: %s', async (query) => {
    search.value = query;
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(screen.getByRole('status')).toHaveTextContent('No bulletins');
    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByRole('link', {name: 'History'})).toHaveAttribute('href', '/en/literature-ministry');
  });

  it('defaults to PDF on the left and requests the selected mode for both latest and history', async () => {
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hant'}, {series: 'children', locale: 'zh-Hant'}];
    const fetcher = vi.fn(async () => {
      const payload = await discoveryResponse(bulletin, 36).json();
      payload.data.items[0].onlineRevision = 1;
      return Response.json(payload);
    });
    vi.stubGlobal('fetch', fetcher);
    const view = render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(await screen.findAllByRole('button', {name: 'Download PDF: 繁中'})).toHaveLength(2);
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Download PDF', 'Read online']);
    expect(screen.getByRole('tab', {name: 'Download PDF'})).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('link', {name: /Read online:/})).not.toBeInTheDocument();
    const requestCount = fetcher.mock.calls.length;
    await userEvent.click(screen.getByRole('tab', {name: 'Read online'}));
    expect(replace).toHaveBeenCalledWith('/en/literature-ministry?series=general&mode=online', {scroll: false});
    search.value = 'series=general&mode=online';
    view.rerender(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(screen.getByRole('tab', {name: 'Read online'})).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findAllByRole('link', {name: 'Read online: 繁中'})).toHaveLength(2);
    expect(screen.getByRole('link', {name: "Children's bulletin"})).toHaveAttribute('href', '/en/literature-ministry?series=children&mode=online');
    expect(screen.getByRole('link', {name: 'Next'})).toHaveAttribute('href', '/en/literature-ministry?series=general&page=2&mode=online');
    await userEvent.click(screen.getByRole('tab', {name: 'Download PDF'}));
    expect(replace).toHaveBeenCalledWith('/en/literature-ministry?series=general', {scroll: false});
    search.value = 'series=general';
    view.rerender(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(screen.getByRole('tab', {name: 'Download PDF'})).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(requestCount + 4));
  });

  it('shows entitled children PDFs under the children series tab with PDF selected by default', async () => {
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hant'}, {series: 'children', locale: 'zh-Hant'}];
    search.value = 'series=children';
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse({...bulletin, series: 'children', issueNumber: 1300})));
    render(<WeeklyArchive locale="zh-Hant" messages={getMessages('zh-Hant').literatureMinistry}/>);
    expect(await screen.findAllByRole('button', {name: '下載 PDF: 繁中'})).toHaveLength(2);
    expect(screen.getByRole('link', {name: '一般週報'})).toHaveAttribute('href', '/zh-Hant/literature-ministry?series=general');
    expect(screen.getByRole('link', {name: '兒童週報'})).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('tab', {name: '下載 PDF'})).toHaveAttribute('aria-selected', 'true');
  });

  it('separates online reading from PDF actions without hiding authorized languages', async () => {
    search.value = 'mode=online';
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hant'}, {series: 'general', locale: 'en'}];
    vi.stubGlobal('fetch', vi.fn(async () => {
      const payload = await discoveryResponse(bulletin).json();
      payload.data.items.push(
        {...payload.data.items[0], contentLocale: 'en', canonicalMetadata: {...payload.data.items[0].canonicalMetadata, title: 'English bulletin'}, onlineRevision: 1},
        {...payload.data.items[0], contentLocale: 'zh-Hans', onlineRevision: 1}
      );
      return Response.json(payload);
    }));
    const view = render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(await screen.findAllByRole('link', {name: 'Read online: English'})).toHaveLength(2);
    expect(screen.queryByRole('button', {name: /Download PDF:/})).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', {name: 'Download PDF'}));
    expect(replace).toHaveBeenCalledWith('/en/literature-ministry?series=general', {scroll: false});
    search.value = 'series=general&mode=pdf';
    view.rerender(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(screen.getByRole('tab', {name: 'Download PDF'})).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('link', {name: /Read online:/})).not.toBeInTheDocument();
    for (const label of ['English', '繁中']) {
      const buttons = await screen.findAllByRole('button', {name: `Download PDF: ${label}`});
      expect(buttons).toHaveLength(2);
      for (const button of buttons) {
        expect(button).toBeVisible();
        expect(button).toHaveTextContent(label);
      }
    }
    expect(screen.queryByText('Other languages', {selector: 'summary'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Download PDF: 简中'})).not.toBeInTheDocument();
    expect(screen.queryByRole('link', {name: 'Read online: 简中'})).not.toBeInTheDocument();
  });
  it('loads only entitled editions through protected member endpoints', async () => {
    search.value = 'mode=pdf';
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => discoveryResponse(bulletin));
    vi.stubGlobal('fetch', fetcher);

    render(<WeeklyArchive locale="en" messages={messagesFor("en")} />);

    expect((await screen.findAllByRole('button', {name: 'Download PDF: 繁中'})).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', {name: 'English'})).not.toBeInTheDocument();
    expect(screen.queryByRole('link', {name: '繁中'})).not.toBeInTheDocument();
    expect(fetcher.mock.calls.map(([input]) => (input as Request).url)).toContainEqual(expect.stringContaining('/api/member/bulletins/online?series=general&offset=0&limit=12&mode=pdf&locales=zh-Hant'));
  });

  it('keeps an unavailable protected archive empty without rendering download controls', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({}, {status: 404})));
    render(<WeeklyArchive locale="en" messages={messagesFor("en")} />);

    expect((await screen.findAllByText('Unavailable')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', {name: '繁中'})).not.toBeInTheDocument();
  });

  it('reports a protected archive failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({}, {status: 403})));
    render(<WeeklyArchive locale="zh-Hant" messages={messagesFor("zh-Hant")} />);

    expect((await screen.findAllByText('Unavailable')).length).toBeGreaterThan(0);
    expect(captureHandledError).toHaveBeenCalledWith(expect.anything(), {operation: 'weekly.archive', tags: {locale: 'zh-Hant', page: 1, series: 'general'}});
  });

  it('restores the selected series from the URL and keeps latest independent from history pages', async () => {
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hant'}, {series: 'children', locale: 'zh-Hant'}];
    search.value = 'series=children&page=2&mode=pdf';
    const children = {...bulletin, issueId: '00000000-0000-4000-8000-000000000002', issueNumber: 1300, series: 'children', title: '兒童週報'};
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => discoveryResponse(children,36));
    vi.stubGlobal('fetch', fetcher);

    const view = render(<WeeklyArchive locale="en" messages={messagesFor("en")} />);
    expect((await screen.findAllByText('Issue 1300')).length).toBeGreaterThan(0);
    expect(fetcher.mock.calls.map(([input]) => (input as Request).url)).toEqual(expect.arrayContaining([
      expect.stringContaining('series=children&offset=0&limit=1&mode=pdf&locales=zh-Hant'),
      expect.stringContaining('series=children&offset=12&limit=12&mode=pdf&locales=zh-Hant')
    ]));
    expect(screen.getByRole('link', {name: 'General bulletin'})).toHaveAttribute('href', '/en/literature-ministry?series=general');
    expect(screen.getByRole('link', {name: 'Next'})).toHaveAttribute('href', '/en/literature-ministry?series=children&page=3');

    search.value = 'series=children&page=3&mode=pdf';
    view.rerender(<WeeklyArchive locale="en" messages={messagesFor("en")} />);
    await waitFor(() => expect(fetcher.mock.calls.some(([input]) => (input as Request).url.includes('series=children&offset=24&limit=12&mode=pdf&locales=zh-Hant'))).toBe(true));
    expect(fetcher.mock.calls.filter(([input]) => new URL((input as Request).url).searchParams.get('limit')==='1')).toHaveLength(1);
    expect(screen.getAllByText('Issue 1300').length).toBeGreaterThan(0);
  });

  it('keeps Online-only readable without a Download button',async()=>{
    search.value = 'mode=online';
    vi.stubGlobal('fetch',vi.fn().mockImplementation(async()=>discoveryResponse(bulletin,1,false)));
    render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect((await screen.findAllByRole('link',{name:'Read online: 繁中'})).length).toBe(2);
    expect(screen.queryByRole('button',{name:'繁中'})).not.toBeInTheDocument();
  });

  it('keeps PDF-only history reachable while showing its unpublished online state', async () => {
    search.value = 'mode=online';
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse(bulletin)));
    const view = render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(await screen.findAllByText('Online reading is not available for this issue.')).toHaveLength(2);
    expect(screen.queryByRole('link', {name: /Read online:/})).not.toBeInTheDocument();
    search.value = 'mode=pdf';
    view.rerender(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(await screen.findAllByRole('button', {name: 'Download PDF: 繁中'})).toHaveLength(2);
  });

  it('does not invent PDF actions for an online-only issue in PDF mode', async () => {
    search.value = 'mode=pdf';
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse(bulletin, 1, false)));
    render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(await screen.findAllByText('PDF download is not available for this issue.')).toHaveLength(2);
    expect(screen.queryByRole('button', {name: /Download PDF:/})).not.toBeInTheDocument();
  });

  it('keeps the PDF entry available when online reading is disabled', async () => {
    search.value = 'mode=online';
    vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'false');
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse(bulletin)));
    render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
    expect(await screen.findAllByRole('button', {name: 'Download PDF: 繁中'})).toHaveLength(2);
    expect(screen.queryByRole('tab', {name: 'Read online'})).not.toBeInTheDocument();
  });

  it('keeps a Hans-only grant readable on a Traditional Chinese interface', async () => {
    search.value = 'mode=online';
    bulletinAccess.editions = [{series: 'general', locale: 'zh-Hans'}];
    vi.stubGlobal('fetch', vi.fn(async () => discoveryResponse({...bulletin, locale: 'zh-Hans'}, 1, false)));
    render(<WeeklyArchive locale="zh-Hant" messages={messagesFor("zh-Hant")}/>);
    expect(await screen.findAllByRole('link', {name: 'Read online: 简中'})).toHaveLength(2);
    expect(screen.getAllByRole('link', {name: 'Read online: 简中'})[0]).toHaveAttribute('href', '/zh-Hant/literature-ministry/1737/read/general/zh-Hans');
    expect(screen.queryByRole('link', {name: 'Read online: 繁中'})).not.toBeInTheDocument();
  });
});

const bulletin = {
  issueId: '00000000-0000-4000-8000-000000000001', issueDate: '2026-09-13', issueNumber: 1737,
  series: 'general', locale: 'zh-Hant', title: '週報', subtitle: '', downloadName: '1737.pdf', publishedAt: '2026-09-13T00:00:00Z', version: 1
};

function discoveryResponse(item: typeof bulletin,total=1,pdfPublished=true) {
  return Response.json({data:{items:[{issueId:item.issueId,issueDate:item.issueDate,issueNumber:item.issueNumber,series:item.series,contentLocale:item.locale,canonicalMetadata:{title:item.title,subtitle:item.subtitle,date:item.issueDate,issueNumber:item.issueNumber},pdfPublished,onlineRevision:pdfPublished?null:2}],total,offset:0,limit:12},meta:{},error:null});
}

describe('weekly revalidation', () => {
  const pdf = {name: 'Download PDF: 繁中'};
  function renderArchive() {
    const archive = () => <WeeklyArchive locale="en" messages={messagesFor('en')}/>;
    const view = render(archive());
    return () => {
      // AccountControl publishes a fresh editions array after visibility revalidation.
      bulletinAccess.editions = [...bulletinAccess.editions];
      view.rerender(archive());
    };
  }

  it.each([
    {latest: 403, history: 200},
    {latest: 200, history: 403},
    {latest: 403, history: 403},
    {latest: 401, history: 401}
  ])('removes only the denied issues and actions after latest $latest / history $history, then retries', async ({latest, history}) => {
    let rechecking = false;
    if (latest === 401) authorization.refreshAfterUnauthorized.mockResolvedValueOnce('renewed').mockResolvedValueOnce('renewed');
    const fetcher = vi.fn(async (request: Request) => {
      const isLatest = new URL(request.url).searchParams.get('limit') === '1';
      const status = isLatest ? latest : history;
      if (rechecking && status !== 200) return Response.json({}, {status});
      return discoveryResponse({...bulletin, title: isLatest ? 'Latest title' : 'History title'}, 36);
    });
    vi.stubGlobal('fetch', fetcher);
    const revalidate = renderArchive();
    expect(await screen.findAllByRole('button', pdf)).toHaveLength(2);
    rechecking = true;
    revalidate();
    const denied = Number(latest !== 200) + Number(history !== 200);
    await waitFor(() => expect(captureHandledError).toHaveBeenCalledTimes(denied));
    expect(screen.queryAllByText('Latest title')).toHaveLength(Number(latest === 200));
    expect(screen.queryAllByText('History title')).toHaveLength(Number(history === 200));
    expect(screen.queryAllByRole('link', {name: 'Next'})).toHaveLength(Number(history === 200));
    expect(screen.queryAllByRole('button', pdf)).toHaveLength(2 - denied);
    expect(fetcher).toHaveBeenCalledTimes(latest === 401 ? 6 : 4);
    rechecking = false;
    const beforeRetry = fetcher.mock.calls.length;
    await userEvent.click(screen.getAllByRole('button', {name: 'Retry'})[0]);
    await waitFor(() => expect(screen.getAllByRole('button', pdf)).toHaveLength(2));
    expect(fetcher).toHaveBeenCalledTimes(beforeRetry + denied);
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
  });

  it.each(['latest', 'archive'])('retries only the denied %s and keeps the other online issue usable', async denied => {
    search.value = 'mode=online';
    const online = {name: 'Read online: 繁中'};
    const source = (request: Request) => new URL(request.url).searchParams.get('limit') === '1' ? 'latest' : 'archive';
    const success = (request: Request) => discoveryResponse({...bulletin, title: source(request)}, 36, false);
    const fetcher = vi.fn(async (request: Request) => success(request));
    vi.stubGlobal('fetch', fetcher);
    const revalidate = renderArchive();
    expect(await screen.findAllByRole('link', online)).toHaveLength(2);
    fetcher.mockImplementation(async request => source(request) === denied ? Response.json({}, {status: 403}) : success(request));
    revalidate();
    const retry = await screen.findByRole('button', {name: 'Retry'});
    const readyTitle = screen.getByText(denied === 'latest' ? 'archive' : 'latest');
    const readyLink = screen.getByRole('link', online);
    const next = denied === 'latest' ? screen.getByRole('link', {name: 'Next'}) : null;
    const pending = Promise.withResolvers<Response>();
    fetcher.mockClear().mockImplementation(async request => source(request) === denied ? pending.promise : Response.json({}, {status: 503}));
    await userEvent.click(retry);
    expect(readyTitle).toBeVisible();
    expect(readyLink).toBeVisible();
    if (next) expect(next).toBeVisible();
    expect(fetcher.mock.calls.map(([request]) => source(request))).toEqual([denied]);
    expect(document.querySelector(`[data-loading-layout="weekly-${denied}"]`)).toBeInTheDocument();
    await act(async () => pending.resolve(success(fetcher.mock.calls[0][0])));
    expect(screen.getAllByRole('link', online)).toHaveLength(2);
    expect(screen.getByRole('link', {name: 'Next'})).toBeVisible();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
  });

  it('retains online actions on 503 but drops them on denial and ignores older successful responses', async () => {
    search.value = 'mode=online';
    const online = {name: 'Read online: 繁中'};
    const late = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
    const fetcher = vi.fn(async () => discoveryResponse(bulletin, 1, false));
    vi.stubGlobal('fetch', fetcher);
    const revalidate = renderArchive();
    expect(await screen.findAllByRole('link', online)).toHaveLength(2);
    fetcher.mockImplementation(async () => Response.json({}, {status: 503}));
    revalidate();
    await waitFor(() => expect(captureHandledError).toHaveBeenCalledTimes(2));
    expect(screen.getAllByRole('link', online)).toHaveLength(2);
    fetcher.mockImplementationOnce(() => late[0].promise).mockImplementationOnce(() => late[1].promise);
    revalidate();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(6));
    fetcher.mockImplementation(async () => Response.json({}, {status: 403}));
    revalidate();
    await waitFor(() => expect(captureHandledError).toHaveBeenCalledTimes(4));
    expect(screen.queryByRole('link', online)).not.toBeInTheDocument();
    await act(async () => {
      for (const request of late) request.resolve(discoveryResponse(bulletin, 1, false));
    });
    expect(screen.queryByText(bulletin.title)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', online)).not.toBeInTheDocument();
  });

  it('never reuses another account’s ready issues during a failed refresh', async () => {
    const fetcher = vi.fn(async () => discoveryResponse(bulletin));
    vi.stubGlobal('fetch', fetcher);
    const revalidate = renderArchive();
    expect(await screen.findAllByRole('button', pdf)).toHaveLength(2);
    fetcher.mockImplementation(async () => Response.json({}, {status: 503}));
    account.id = 'member-b';
    revalidate();
    expect(screen.queryByText(bulletin.title)).not.toBeInTheDocument();
    await waitFor(() => expect(captureHandledError).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', pdf)).not.toBeInTheDocument();
  });
});

it('settles the latest issue independently while the archive remains a skeleton',async()=>{
 let finish!:(value:Response)=>void;
 vi.stubGlobal('fetch',vi.fn((input:RequestInfo|URL)=>new URL((input as Request).url).searchParams.get('limit')==='1'?Promise.resolve(discoveryResponse(bulletin)):new Promise<Response>(resolve=>{finish=resolve})));
 const view=render(<WeeklyArchive locale="en" messages={messagesFor("en")}/>);
 expect(view.container.querySelector('[data-loading-layout="weekly-latest"]')).not.toBeNull();
 expect(view.container.querySelector('[data-loading-layout="weekly-archive"]')).not.toBeNull();
 await screen.findByRole('button',{name:'Download PDF: 繁中'});
 expect(view.container.querySelector('[data-loading-layout="weekly-latest"]')).toBeNull();
 expect(view.container.querySelector('[data-loading-layout="weekly-archive"]')).not.toBeNull();
 await act(async()=>finish(discoveryResponse(bulletin)));
 await waitFor(()=>expect(view.container.querySelector('[data-loading-layout="weekly-archive"]')).toBeNull());
});

describe('weekly archive controls', () => {
  function mockPages(total = 476, availableYears?: number[]) {
    const api = weeklyApi.createWeeklyBulletinApi(authorization);
    const fetchArchive = vi.fn<typeof api.fetchArchive>(async (_series, _locales, params) => ({
      page: params?.page ?? 1, pageSize: 12, totalPages: Math.max(1, Math.ceil(total / 12)),
      totalItems: total, items: [], availableYears
    }));
    const fetchLatest = vi.fn<typeof api.fetchLatest>().mockResolvedValue(null);
    vi.spyOn(weeklyApi, 'createWeeklyBulletinApi').mockReturnValue({...api, fetchArchive, fetchLatest});
    return {fetchArchive, fetchLatest};
  }

  const archive = () => <WeeklyArchive locale="en" messages={messagesFor('en')}/>;

  it('opens an online issue from page three without replacing the year-filtered history entry', async () => {
    search.value = 'series=general&page=3&mode=online&year=2026';
    const fetcher = vi.fn<typeof fetch>(async () => discoveryResponse(bulletin, 48, false));
    vi.stubGlobal('fetch', fetcher);
    render(archive());
    expect(screen.getByText('General bulletin')).toBeVisible();
    const links = await screen.findAllByRole('link', {name: /Read online:/});
    expect(links.at(-1)).toHaveAttribute('href', `/en/literature-ministry/${bulletin.issueNumber}/read/general/zh-Hant`);
    expect(screen.getByRole('link', {name: 'Previous'})).toHaveAttribute('href', '/en/literature-ministry?series=general&page=2&mode=online&year=2026');
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps year and issue search in the listing and resets paging on a mode switch', async () => {
    const {fetchArchive, fetchLatest} = mockPages(0, [2026, 2025]);
    search.value = 'series=general&mode=online&year=2025&issue=1730';
    render(archive());
    expect(await screen.findByText('No matching bulletins.')).toBeVisible();
    expect(fetchArchive).toHaveBeenCalledWith('general', ['zh-Hant'], {
      page: 1, pageSize: 12, mode: 'online', year: 2025, issueNumber: 1730
    }, expect.any(AbortSignal));
    expect(fetchLatest).toHaveBeenCalledWith('general', ['zh-Hant'], expect.any(AbortSignal), 'online');
    const year = screen.getByRole('button', {name: /Publication year/});
    expect(year).toHaveTextContent('2025');
    await userEvent.click(year);
    await userEvent.click(screen.getByRole('option', {name: '2026'}));
    expect(push).toHaveBeenCalledWith('/en/literature-ministry?series=general&mode=online&year=2026&issue=1730', {scroll: false});
    await userEvent.click(screen.getByRole('button', {name: 'Clear filters'}));
    expect(push).toHaveBeenCalledWith('/en/literature-ministry?series=general&mode=online', {scroll: false});
    await userEvent.click(screen.getByRole('tab', {name: 'Download PDF'}));
    expect(replace).toHaveBeenCalledWith('/en/literature-ministry?series=general&year=2025&issue=1730', {scroll: false});
  });

  it('validates the draft issue before switching to all years and resets the page', async () => {
    mockPages(476, [2026]);
    search.value = 'page=2&year=2026';
    render(archive());
    await screen.findByRole('link', {name: 'Next'});
    const input = screen.getByRole('searchbox');
    const year = screen.getByRole('button', {name: /Publication year/});
    const user = userEvent.setup();
    await user.type(input, 'invalid');
    await user.click(year);
    await user.click(screen.getByRole('option', {name: 'All years'}));
    expect(input).toBeInvalid();
    expect(push).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, '1738');
    await user.click(year);
    await user.click(screen.getByRole('option', {name: 'All years'}));
    expect(push).toHaveBeenCalledWith('/en/literature-ministry?series=general&issue=1738', {scroll: false});
  });

  it('allows clearing a year missing from the server and blocks invalid issue searches', async () => {
    mockPages(0);
    search.value = 'year=2010';
    render(archive());
    await screen.findByText('No matching bulletins.');
    const input = screen.getByRole('searchbox');
    await userEvent.type(input, '2147483648{Enter}');
    expect(input).toBeInvalid();
    expect(push).not.toHaveBeenCalled();
    await userEvent.clear(input);
    await userEvent.type(input, '1730{Enter}');
    expect(push).toHaveBeenCalledWith('/en/literature-ministry?series=general&year=2010&issue=1730', {scroll: false});
    await userEvent.click(screen.getByRole('button', {name: 'Clear filters'}));
    expect(push).toHaveBeenCalledWith('/en/literature-ministry?series=general', {scroll: false});
  });

  it('preserves the filtered URL, focuses the history title after a jump and restores scroll on return', async () => {
    mockPages(476, [2026]);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    search.value = 'page=20&year=2026';
    const view = render(archive());
    expect(await screen.findByRole('link', {name: 'Next'})).toHaveAttribute('href', '/en/literature-ministry?series=general&page=21&year=2026');
    await userEvent.click(screen.getByRole('button', {name: /Go to page/}));
    await userEvent.click(screen.getByRole('option', {name: '40 / 40'}));
    expect(push).toHaveBeenCalledWith('/en/literature-ministry?series=general&page=40&year=2026', {scroll: false});
    search.value = 'page=40&year=2026';
    view.rerender(archive());
    await waitFor(() => expect(screen.getByRole('heading', {name: 'History'})).toHaveFocus());
    search.value = 'page=20&year=2026';
    window.dispatchEvent(new PopStateEvent('popstate'));
    view.rerender(archive());
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, window.scrollY));
    expect(screen.getByRole('button', {name: /Go to page/})).toHaveFocus();
    await userEvent.click(screen.getByRole('tab', {name: 'Read online'}));
    expect(replace).toHaveBeenCalledWith('/en/literature-ministry?series=general&mode=online&year=2026', {scroll: false});
  });

  it.each([
    ['Page 2', false], ['Next', false], ['Next', true]
  ] as const)('restores scroll and focus after %s (outside focus %s)', async (name, outsideFocused) => {
    mockPages();
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1743);
    const page = () => <><button>Outside</button>{archive()}</>;
    const view = render(page());
    await userEvent.click(await screen.findByRole('link', {name}));
    search.value = 'page=2';
    view.rerender(page());
    await waitFor(() => expect(screen.getByRole('heading', {name: 'History'})).toHaveFocus());
    await userEvent.type(screen.getByRole('searchbox'), 'invalid{Enter}');
    expect(screen.getByRole('searchbox')).toBeInvalid();
    const outside = screen.getByRole('button', {name: 'Outside'});
    if (outsideFocused) outside.focus();
    scrollY.mockReturnValue(0);
    search.value = '';
    window.dispatchEvent(new PopStateEvent('popstate'));
    view.rerender(page());
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 1743));
    expect(outsideFocused ? outside : screen.getByRole('link', {name})).toHaveFocus();
  });

  it('corrects a stale page URL to the last online page', async () => {
    mockPages(13);
    search.value = 'page=40&mode=online';
    render(archive());
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/en/literature-ministry?series=general&page=2&mode=online', {scroll: false}));
  });
});

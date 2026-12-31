import {createHhcWebClient, type OnlineBulletinAccess, type BulletinReaderMutation} from '@hallelujahhomechurch/hhc-web-client';
import {getBulletinRendererCapabilities, requireBulletinRenderer, readBulletinTemplateSnapshot, BULLETIN_RENDERER_V2_ASSETS, BULLETIN_RENDERER_V7_ASSETS, type BulletinRenderableDocument} from '@hallelujahhomechurch/ui';
import type {BulletinLocale, BulletinSeries} from '@hallelujahhomechurch/preferences';
import {createProtectedFetch} from '@/features/weekly/api';
import assets from '../../../public/assets/weekly/v1/manifest.json';
import {verifyPrivateState} from './private-state';

export type ReaderSelector = {accountId: string; issueNumber: number; series: BulletinSeries; contentLocale: BulletinLocale};
type Authorization = Parameters<typeof createProtectedFetch>[0];
const hash = /^[0-9a-f]{64}$/;

const requests = new WeakMap<AbortSignal, Set<Promise<unknown>>>();
/** Keep the writer gate until transports settle, even if the UI deadline wins. */
export async function awaitReaderRequests(signal: AbortSignal) {
  while (requests.get(signal)?.size) await Promise.allSettled([...requests.get(signal)!]);
}

function withReaderDeadline<T>(operation: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let cancel!: () => void;
  const interrupted = new Promise<never>((_resolve, reject) => {
    cancel = () => {controller.abort(signal?.reason); reject(signal?.reason);};
    signal?.addEventListener('abort', cancel, {once: true});
    timer = setTimeout(() => {
      const failure = new TypeError('reader_request_timeout');
      controller.abort(failure); reject(failure);
    }, 20000);
  });
  const work = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();
    return operation(controller.signal);
  });
  if (signal) {
    const pending = requests.get(signal) ?? new Set<Promise<unknown>>();
    requests.set(signal, pending); pending.add(work);
    void work.then(() => pending.delete(work), () => pending.delete(work));
  }
  return Promise.race([interrupted, work]).finally(() => {clearTimeout(timer); signal?.removeEventListener('abort', cancel);});
}

export function verifyReaderAccess(value: OnlineBulletinAccess, expected: ReaderSelector): BulletinRenderableDocument {
  const {document, access} = value;
  const content = document.content;
  if (access.accountId !== expected.accountId ||
      document.series !== expected.series || document.contentLocale !== expected.contentLocale ||
      access.documentId !== document.documentId || access.series !== document.series || access.contentLocale !== document.contentLocale ||
      access.revision !== document.revision || !Number.isSafeInteger(document.revision) || document.revision < 1 || access.currentRevision < access.revision ||
      !access.receiptId || !access.traceCode || !Number.isFinite(Date.parse(access.validatedAt)) ||
      Date.parse(access.offlineValidUntil) - Date.parse(access.validatedAt) !== 604800000) throw new Error('invalid_reader_binding');
  requireBulletinRenderer(content.layoutManifest);
  const capabilities = getBulletinRendererCapabilities(content.layoutManifest.rendererVersion);
  if(capabilities.usesTemplateSnapshot)readBulletinTemplateSnapshot(content.templateSnapshot);
  else if(content.templateSnapshot!==undefined)throw new Error('update_required');
  const templateVersion=document.contentLocale==='zh-Hant'?'v1':document.contentLocale==='zh-Hans'?'v2':null;
  if (document.series !== 'general' || !templateVersion || content.schemaVersion !== '1' || content.templateVersion !== templateVersion ||
      !hash.test(content.layoutManifest.contentHash ?? '') || !hash.test(content.layoutManifest.layoutValidationHash ?? '') ||
      !Number.isInteger(content.printedBodyPageCount) || content.printedBodyPageCount < 2 || content.printedBodyPageCount > 38 ||
      !content.pages.length || content.pages.length > 80 || content.layoutManifest.pages.length !== content.pages.length) throw new Error('update_required');
  const v7Fonts = capabilities.fontFamily === 'v7';
  const knownAssets = templateVersion === 'v2'
    ? [...BULLETIN_RENDERER_V2_ASSETS, ...(v7Fonts ? BULLETIN_RENDERER_V7_ASSETS.filter(asset => asset.kind === 'font' && (asset.roles?.includes('body') || asset.roles?.includes('emphasis'))) : [])]
    : v7Fonts ? BULLETIN_RENDERER_V7_ASSETS : assets.assets;
  for (const asset of content.layoutManifest.assets) {
    if (!knownAssets.some(known => known.url === asset.url && known.sha256 === asset.sha256 && known.kind === asset.kind)) throw new Error('update_required');
  }
  const supportsIllustrations = 'supportsSourceIllustrations' in capabilities
    ? capabilities.supportsSourceIllustrations === true
    : content.layoutManifest.rendererVersion === 'v11';
  let imageBytes = 0;
  for (const component of content.components) for (const picture of component.illustrations ?? []) {
    if (!supportsIllustrations || !picture.png || picture.png.length > 2796204 || !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(picture.png)) throw new Error('invalid_reader_image');
    imageBytes += picture.sizeBytes;
    if (!Number.isSafeInteger(picture.sizeBytes) || picture.sizeBytes < 1 || imageBytes > 2097152) throw new Error('invalid_reader_image');
  }
  const pageIds = new Set<string>();
  for (const page of content.pages) {
    if (pageIds.has(page.id) || !Number.isFinite(page.width) || !Number.isFinite(page.height) || page.width <= 0 || page.height <= 0 ||
        content.layoutManifest.pages.filter(layout => layout.pageId === page.id).length !== 1) throw new Error('invalid_layout');
    pageIds.add(page.id);
  }
  // The worker proof binds its original document; the client already checked the
  // exact response-byte SHA-256. Never hash the redacted projection as that proof.
  return {...content, contentLocale: templateVersion==='v2'?'zh-Hans':'zh-Hant', sourcePageCount: content.printedBodyPageCount + 2};
}

export function createReaderApi(authorization: Authorization, fetcher = globalThis.fetch.bind(globalThis)) {
  const client = createHhcWebClient({baseUrl: '/api', getAccessToken: () => null, fetcher: createProtectedFetch(authorization, fetcher)});
  return {
    async current(selector: ReaderSelector, previous: OnlineBulletinAccess, clientRequestId: string, signal?: AbortSignal) {
      return withReaderDeadline(async signal => {
      verifyReaderAccess(previous, selector);
      const value = await client.openOnlineBulletin({issueId: previous.document.issueId, series: selector.series, locale: selector.contentLocale, clientRequestId, signal});
      signal?.throwIfAborted();
      verifyReaderAccess(value, selector);
      if (value.document.issueId !== previous.document.issueId || value.document.documentId !== previous.document.documentId || value.access.currentRevision !== value.access.revision || value.access.revision < previous.access.revision) throw new Error('invalid_reader_binding');
      return value;
      }, signal);
    },
    async privateState(selector: ReaderSelector, value: OnlineBulletinAccess, signal?: AbortSignal) {
      return withReaderDeadline(async signal => {
      verifyReaderAccess(value, selector);
      const response = await client.getReaderState({issueId: value.document.issueId, series: selector.series, locale: selector.contentLocale, fromRevision: value.document.revision, signal});
      signal?.throwIfAborted();
      verifyPrivateState(response.state, selector.accountId, value.document.documentId, value.document.revision);
      return response;
      }, signal);
    },
    async mutate(selector: ReaderSelector, value: OnlineBulletinAccess, mutations: BulletinReaderMutation[], signal?: AbortSignal) {
      return withReaderDeadline(async signal => {
      verifyReaderAccess(value, selector);
      const response = await client.applyReaderMutations({issueId: value.document.issueId, series: selector.series, locale: selector.contentLocale, mutations, signal});
      signal?.throwIfAborted();
      verifyPrivateState(response.state, selector.accountId, value.document.documentId, value.document.revision);
      if (response.results.length !== mutations.length || response.results.some((result, index) => result.mutationId !== mutations[index].mutationId)) throw new Error('invalid_reader_binding');
      return response;
      }, signal);
    },
    async renew(selector: ReaderSelector, saved: OnlineBulletinAccess, clientRequestId: string, signal?: AbortSignal) {
      return withReaderDeadline(async signal => {
      verifyReaderAccess(saved, selector);
      const value = await client.openOnlineBulletin({issueId: saved.document.issueId, series: selector.series, locale: selector.contentLocale,
        revision: saved.access.revision, receiptId: saved.access.receiptId, clientRequestId, signal});
      signal?.throwIfAborted();
      if (value.document.issueId !== saved.document.issueId || value.document.documentId !== saved.document.documentId || value.access.revision !== saved.access.revision) throw new Error('invalid_reader_binding');
      verifyReaderAccess(value, selector);
      return value;
      }, signal);
    },
    async open(selector: ReaderSelector, request: {clientRequestId: string; revision?: number; receiptId?: string}, signal?: AbortSignal) {
      return withReaderDeadline(async signal => {
      const found = await client.listOnlineBulletinDiscovery({series: selector.series, locale: selector.contentLocale, offset: 0, limit: 1, issueNumber: selector.issueNumber, signal});
      signal?.throwIfAborted();
      const edition = found.items.find(item => item.issueNumber === selector.issueNumber && item.series === selector.series && item.contentLocale === selector.contentLocale && item.onlineRevision);
      if (!edition) throw new Error('unavailable');
      const value = await client.openOnlineBulletin({issueId: edition.issueId, series: selector.series, locale: selector.contentLocale, ...request, signal});
      signal?.throwIfAborted();
      if (value.document.issueId !== edition.issueId) throw new Error('invalid_reader_binding');
      verifyReaderAccess(value, selector);
      return value;
      }, signal);
    }
  };
}

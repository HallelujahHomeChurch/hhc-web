function notificationPath(value) {
  try {
    const target = new URL(value || '/', self.location.origin);
    return target.origin === self.location.origin ? `${target.pathname}${target.search}${target.hash}` : '/';
  } catch {
    return '/';
  }
}

function notificationClickBehavior(payload) {
  if (payload?.clickBehavior === 'dismiss') return 'dismiss';
  if (payload?.clickBehavior === 'url') return 'url';
  if (payload?.clickBehavior === 'home') return 'home';
  return payload?.actionUrl ? 'url' : 'home';
}

const readerCodeCache = 'hhc-reader-public-code-v1';
const readerLocales = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];
const readerRoute = /^\/(zh-Hant|zh-Hans|en|ja|ko)\/literature-ministry\/[1-9]\d{0,8}\/read\/(general|children)\/(zh-Hant|zh-Hans|en)$/;
function readerShell(locale) {return `/${locale}/literature-ministry/offline/reader-shell`;}
function publicCode(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/_next/static/')) return !url.search || /^\?dpl=[a-f0-9]{40}$/.test(url.search);
  return !url.search && /^\/assets\/weekly\/v[1-9]\d*\/[a-z-]+-[a-f0-9]{64}\.(woff2|png|svg|txt)$/.test(url.pathname);
}
function cacheableCode(response) {
  const policy = response.headers.get('Cache-Control') || '';
  return response.ok && response.type !== 'opaque' && !response.redirected && /\bpublic\b/i.test(policy) && !/\b(private|no-store)\b/i.test(policy);
}
async function codeResponse(request, required = false) {
  let cache;
  try {
    cache = await caches.open(readerCodeCache);
    const cached = await cache.match(request.url);
    if (cached) return cached;
  } catch (error) {
    if (required) throw error;
    return fetch(new Request(request, {credentials: 'omit'}));
  }
  const response = await fetch(new Request(request, {credentials: 'omit'}));
  // A deployment tag changes every release. Persist tagged code only for the
  // offline shell and reader, leaving ordinary page loads to the HTTP cache.
  const referrer = request.referrer && new URL(request.referrer);
  const reader = referrer && referrer.origin === self.location.origin &&
    (readerRoute.test(referrer.pathname) || referrer.pathname.includes('/literature-ministry/offline'));
  if ((required || reader || !new URL(request.url).search) && cacheableCode(response)) {
    try {await cache.put(request.url, response.clone());}
    catch (error) {if (required) throw error;}
  }
  return response;
}
const offlineMessages = {
  'zh-Hant': {reader: '請連上網路以開啟閱讀器。', website: '請連上網路以開啟網站。', timeout: '載入逾時，請重新整理。', church: '哈利路亞家教會'},
  'zh-Hans': {reader: '请连接网络以打开阅读器。', website: '请连接网络以打开网站。', timeout: '加载超时，请刷新页面。', church: '哈利路亚家教会'},
  en: {reader: 'Connect to the internet to open the reader.', website: 'Connect to the internet to open the website.', timeout: 'Loading timed out. Please reload.', church: 'Hallelujah Home Church'},
  ja: {reader: 'インターネットに接続してリーダーを開いてください。', website: 'インターネットに接続してサイトを開いてください。', timeout: '読み込みがタイムアウトしました。再読み込みしてください。', church: 'ハレルヤホームチャーチ'},
  ko: {reader: '인터넷에 연결한 후 리더를 열어 주세요.', website: '인터넷에 연결한 후 웹사이트를 열어 주세요.', timeout: '로딩 시간이 초과되었습니다. 새로고침해 주세요.', church: '할렐루야홈처치'}
};
function workerLocale(preferred) {
  if (readerLocales.includes(preferred)) return preferred;
  const language = self.navigator?.language || 'zh-Hant';
  if (/^zh/i.test(language)) return /^zh-(Hans|CN|SG)/i.test(language) ? 'zh-Hans' : 'zh-Hant';
  return readerLocales.find(locale => locale === language.split('-')[0]) || 'en';
}
function offlineResponse(preferred, key) {
  const locale = workerLocale(preferred);
  return new Response(offlineMessages[locale][key], {status: 503, headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Content-Language': locale, 'Cache-Control': 'no-store'
  }});
}
async function readerNavigation(request, locale) {
  try {return await fetch(request);}
  catch {
    const cache = await caches.open(readerCodeCache).catch(() => null);
    return await cache?.match(readerShell(locale)).catch(() => null) || offlineResponse(locale, 'reader');
  }
}
async function offlineLaunch(request, preferredLocale) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const cancel = () => controller.abort();
  request.signal.addEventListener('abort', cancel, {once: true});
  try {
    if (request.signal.aborted) cancel();
    return await fetch(request, {signal: controller.signal});
  }
  catch {
    const cache = await caches.open(readerCodeCache).catch(() => null);
    const locales = [...new Set([preferredLocale, ...readerLocales].filter(Boolean))];
    for (const locale of locales) {
      if (await cache?.match(readerShell(locale)).catch(() => null)) return Response.redirect(`${self.location.origin}/${locale}/literature-ministry/offline`, 302);
    }
    return offlineResponse(preferredLocale, controller.signal.aborted ? 'timeout' : 'website');
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', cancel);
  }
}
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || request.headers.has('Authorization')) {
    return;
  }
  if (request.method !== 'GET') return;
  const route = url.pathname.match(readerRoute);
  if (request.mode === 'navigate' && route) {event.respondWith(readerNavigation(request, route[1])); return;}
  const offlineList = url.pathname.match(/^\/(zh-Hant|zh-Hans|en|ja|ko)\/literature-ministry\/offline$/);
  if (request.mode === 'navigate' && offlineList) {event.respondWith(readerNavigation(request, offlineList[1])); return;}
  const home = url.pathname.match(/^\/(?:(zh-Hant|zh-Hans|en|ja|ko)\/?)?$/);
  if (request.mode === 'navigate' && home) {event.respondWith(offlineLaunch(request, home[1])); return;}
  if (publicCode(url)) event.respondWith(codeResponse(request));
});

async function prepareReaderShell(locale) {
  const path = readerShell(locale);
  const response = await fetch(path, {credentials: 'omit', cache: 'no-store', redirect: 'error'});
  if (!response.ok || response.headers.get('X-HHC-Reader-Shell') !== 'public') throw new Error('invalid_reader_shell');
  const html = await response.clone().text();
  const urls = [...new Set(Array.from(html.matchAll(/(?:src|href)="([^"#]+)"/g), match => match[1]))]
    .map(value => new URL(value, self.location.origin)).filter(publicCode);
  if (!urls.some(url => url.pathname.endsWith('.js'))) throw new Error('invalid_reader_shell');
  for (const url of urls) {
    const asset = await codeResponse(new Request(url), true);
    if (!cacheableCode(asset)) throw new Error('invalid_reader_code');
    if (url.pathname.endsWith('.css')) {
      const css = await asset.clone().text();
      for (const match of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
        const dependency = new URL(match[1], url);
        if (publicCode(dependency) && !cacheableCode(await codeResponse(new Request(dependency), true))) throw new Error('invalid_reader_code');
      }
    }
  }
  const cache = await caches.open(readerCodeCache);
  await cache.put(path, response);
}
self.addEventListener('message', event => {
  if (event.data?.type !== 'PREPARE_READER_SHELL' || !readerLocales.includes(event.data.locale) || !event.source?.url || new URL(event.source.url).origin !== self.location.origin) return;
  event.waitUntil(prepareReaderShell(event.data.locale).then(() => event.ports[0]?.postMessage({ok: true}), () => event.ports[0]?.postMessage({ok: false})));
});

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data?.json() ?? {};
  } catch {
    payload = {};
  }

  const clickBehavior = notificationClickBehavior(payload);
  const path = clickBehavior === 'url' ? notificationPath(payload.actionUrl) : '/';
  const locale = workerLocale(path.split(/[/?#]/)[1]);
  event.waitUntil(self.registration.showNotification(payload.title || offlineMessages[locale].church, {
    body: payload.body || '',
    icon: '/assets/brand/logo.png',
    data: {
      clickBehavior,
      url: path
    }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const clickBehavior = event.notification.data?.clickBehavior;
  if (clickBehavior === 'dismiss') return;
  const path = clickBehavior === 'home' ? '/' : notificationPath(event.notification.data?.url);
  event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((windows) => {
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) return existing.navigate(path).then(() => existing.focus());
    return self.clients.openWindow(path);
  }));
});

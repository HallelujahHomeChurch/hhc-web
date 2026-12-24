import {existsSync} from 'node:fs';
import createNextIntlPlugin from 'next-intl/plugin';
import type {NextConfig} from 'next';
import {HTML_LIMITED_BOT_UA_RE} from 'next/dist/shared/lib/router/utils/html-bots';
import {accountProxyRewrites} from './src/lib/account-proxy';
import {getContentSecurityPolicy} from './src/lib/csp';
import weeklyTemplate from './public/assets/weekly/v1/manifest.json';

const reportOnlyCsp = getContentSecurityPolicy({
  development: process.env.NODE_ENV !== 'production',
  sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN
});
const uploadSourceMaps = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
);

const hasTransferSdk = existsSync('node_modules/@hallelujahhomechurch/operations-client/dist/secure-transfer/index.js');
if (!hasTransferSdk && process.env.NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK?.trim()) {
  throw new Error('Secure transfer requires a published Operations SDK with secure-transfer support.');
}

const nextConfig: NextConfig = {
  output: 'standalone',
  deploymentId: process.env.NEXT_PUBLIC_HHC_RELEASE_ID || process.env.NEXT_PUBLIC_SENTRY_RELEASE || undefined,
  // LINE's isolated handoff must retain its video metadata in the initial head.
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|\\bLINE/\\d`, HTML_LIMITED_BOT_UA_RE.flags),
  productionBrowserSourceMaps: uploadSourceMaps,
  poweredByHeader: false,
  allowedDevOrigins: ['www.hhc.test'],
  images: {
    minimumCacheTTL: 86_400,
    qualities: [70, 75],
    remotePatterns: [
      {protocol: 'https', hostname: 'www.alive.org.tw', pathname: '/assets/**'},
      {protocol: 'https', hostname: 'i.ytimg.com', pathname: '/vi/**'}
    ]
  },
  headers: async () => [
    {source: '/:locale/secure', headers: [
      {key: 'Cache-Control', value: 'private, no-store'},
      {key: 'Referrer-Policy', value: 'strict-origin'},
      {key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive'}
    ]},
    {source: '/registrations/:locale', headers: [
      {key: 'Cache-Control', value: 'private, no-store'},
      {key: 'Referrer-Policy', value: 'no-referrer'},
      {key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive'}
    ]},
    {source: '/video/:id', headers: [{key: 'Cache-Control', value: 'private, no-store'}, {key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive'}]},
    {source: '/:locale/video/:id', headers: [{key: 'Cache-Control', value: 'private, no-store'}, {key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive'}]},
    {source: '/:locale/member-videos/:id', headers: [{key: 'Cache-Control', value: 'private, no-store'}, {key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive'}]},
    {source: '/:locale/organizations/:path*', headers: [{key: 'Cache-Control', value: 'private, no-store'}, {key: 'X-Robots-Tag', value: 'noindex, nofollow'}]},
    {source: '/:locale/literature-ministry/offline/reader-shell', headers: [{key: 'X-HHC-Reader-Shell', value: 'public'}, {key: 'X-Robots-Tag', value: 'noindex, nofollow'}]},
    ...weeklyTemplate.assets.map(asset => ({source: asset.url, headers: [{key: 'Cache-Control', value: 'public, max-age=31536000, immutable'}]})),
    {source: '/assets/weekly/v2/body-bold-49bf74f95fef7d74142848883abe13de0aa8f19e32431abe9fe4cc9d3592448f.woff2', headers: [{key: 'Cache-Control', value: 'public, max-age=31536000, immutable'}]},
    {source: '/assets/weekly/v2/body-sc-400-0d9a3e4fd55d8e7bcfe5fa7e4f969d6d46519a76e3414c487b1fcf0a1005dd8d.woff2', headers: [{key: 'Cache-Control', value: 'public, max-age=31536000, immutable'}]},
    {source: '/assets/weekly/v2/body-sc-700-714f0a66d4e38eb4006744fc12126d837b9294eabbe67632b6b12945de3ca1b4.woff2', headers: [{key: 'Cache-Control', value: 'public, max-age=31536000, immutable'}]},
    {source: '/assets/weekly/v1/manifest.json', headers: [{key: 'Cache-Control', value: 'public, max-age=0, must-revalidate'}]},
    {source: '/:locale/statements/:slug', headers: [{key: 'X-Robots-Tag', value: 'noindex, follow'}]}, {
    source: '/(.*)',
    headers: [{key: 'Content-Security-Policy', value: reportOnlyCsp}]
  }, {
    // WASM runs only inside the same-origin OCR worker. The page CSP stays unchanged.
    source: '/assets/passport-ocr-7-2.0.6/worker.min.js',
    headers: [{key: 'Content-Security-Policy', value: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"}]
  }],
  rewrites: async () => [
    ...accountProxyRewrites(process.env.ACCOUNT_API_PROXY_TARGET),
    ...(process.env.NODE_ENV === 'development' && process.env.HHC_WEB_API_BASE_URL ? [{source: '/api/statements/active', destination: `${process.env.HHC_WEB_API_BASE_URL.replace(/\/$/, '')}/statements/active`}] : [])
  ]
};

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

export default withNextIntl(nextConfig);

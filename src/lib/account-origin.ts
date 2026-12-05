export function accountSiteUrlForBrowser() {
  const configured = process.env.NEXT_PUBLIC_ACCOUNT_SITE_URL?.replace(/\/$/, '');
  if (configured) return configured;
  if (typeof window === 'undefined') return 'https://account.alive.org.tw';
  if (window.location.hostname === 'www-test.alive.org.tw') return 'https://account-test.alive.org.tw';
  if (window.location.hostname === 'www.alive.org.tw') return 'https://account.alive.org.tw';
  return 'http://localhost:5173';
}

export function accountAuthorizeBaseUrlForBrowser() {
  const configured = process.env.NEXT_PUBLIC_ACCOUNT_AUTHORIZE_BASE_URL?.replace(/\/$/, '');
  return configured ?? `${accountSiteUrlForBrowser()}/api/account/v1`;
}

export function accountSessionBaseUrlForBrowser() {
  return '/api/account/v1';
}

export function bookingSiteUrlForBrowser(hostname = browserHostname()) {
  return productSiteUrl('booking', process.env.NEXT_PUBLIC_BOOKING_SITE_URL, hostname);
}

export function adminSiteUrlForBrowser(hostname = browserHostname()) {
  return productSiteUrl('admin', process.env.NEXT_PUBLIC_ADMIN_SITE_URL, hostname);
}

function browserHostname() {
  return typeof window === 'undefined' ? '' : window.location.hostname;
}

function productSiteUrl(product: 'booking' | 'admin', configured: string | undefined, hostname: string) {
  if (hostname === 'www.alive.org.tw') return `https://${product}.alive.org.tw/`;
  if (hostname === 'www-test.alive.org.tw') return `https://${product}-test.alive.org.tw/`;
  if (configured) return `${configured.replace(/\/$/, '')}/`;
  if (['localhost', '127.0.0.1', '[::1]'].includes(hostname)) return `https://${product}-test.alive.org.tw/`;
  return null;
}

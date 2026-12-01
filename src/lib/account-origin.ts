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

export function bookingSiteUrlForBrowser(hostname = typeof window === 'undefined' ? '' : window.location.hostname) {
  if (hostname === 'www.alive.org.tw') return 'https://booking.alive.org.tw/';
  if (['www-test.alive.org.tw', 'localhost', '127.0.0.1', '[::1]'].includes(hostname)) return 'https://booking-test.alive.org.tw/';
  return null;
}

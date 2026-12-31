'use client';

import {createAccountSessionClient, createBrowserAccountAuthRuntime, readOAuthTransaction, safeReturnTo, validateOAuthState, type BrowserAccountAuthRuntime} from '@hallelujahhomechurch/account-client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {isLocale, type Locale} from '@/i18n/locales';
import {webOAuthConfigForBrowser, webPassiveSsoAttemptKey} from './AccountControl';
import {captureAccountFailure, observeAccountFetch, recordAccountAuthEvent} from '@/lib/account-observability';
import {accountSessionBaseUrlForBrowser} from '@/lib/account-origin';

type CallbackLabels = {completing: string; error: string};
type WebOAuthCallbackProps = {
  currentUrl?: URL;
  labels?: CallbackLabels;
  navigate?: (url: string) => void;
  runtime?: Pick<BrowserAccountAuthRuntime, 'completeSignIn'>;
};

export function WebOAuthCallback({currentUrl, labels: labelsProp, navigate = defaultNavigate, runtime: providedRuntime}: WebOAuthCallbackProps) {
  const sessionClient = useMemo(() => createAccountSessionClient({baseUrl: accountSessionBaseUrlForBrowser(), fetcher: observeAccountFetch(fetch)}), []);
  const runtime = useMemo(() => providedRuntime ?? createBrowserAccountAuthRuntime({
    client: sessionClient,
    oauth: webOAuthConfigForBrowser(),
    onEvent: recordAccountAuthEvent
  }), [providedRuntime, sessionClient]);
  const [returnTo, setReturnTo] = useState('/');
  const [error, setError] = useState(false);
  const attempt = useRef<Promise<string> | null>(null);

  useEffect(() => {
    let active = true;
    async function complete() {
      const url = currentUrl ?? new URL(window.location.href);
      const transaction = readOAuthTransaction({storage: sessionStorage, storageKey: 'hhc:oauth:www-web'});
      const destination = safeReturnTo(transaction?.returnTo ?? '/');
      setReturnTo(destination);
      if (url.searchParams.get('error') === 'login_required'
        && validateOAuthState(transaction, url.searchParams.get('state') ?? '')
        && sessionStorage.getItem(webPassiveSsoAttemptKey) === '1') {
        sessionStorage.removeItem('hhc:oauth:www-web');
        return destination;
      }
      const result = await runtime.completeSignIn(url.toString());
      if (result.status !== 'authenticated') throw new Error('Sign in incomplete');
      return destination;
    }
    // React may reattach this effect after the SDK consumes the transaction.
    attempt.current ??= complete();
    void attempt.current.then(destination => {
      if (active) navigate(destination);
    }).catch(cause => {
      if (!active) return;
      captureAccountFailure(cause, 'oauth.callback');
      setError(true);
    });
    return () => { active = false; };
  }, [currentUrl, navigate, runtime]);

  const locale = callbackLocale(returnTo);
  const labels = labelsProp ?? callbackLabels(returnTo);
  const home = {'zh-Hant': '回首頁', 'zh-Hans': '返回首页', en: 'Back to home', ja: 'ホームに戻る', ko: '홈으로 돌아가기'};
  return (
    <main lang={locale} className="grid min-h-dvh place-items-center bg-paper px-6 text-center text-ink">
      {error ? <section role="alert">
        <h1 className="text-xl font-semibold">{labels.error}</h1>
        <a className="mt-4 inline-flex min-h-11 items-center text-primary underline" href={`/${locale}`}>{home[locale]}</a>
      </section> : <p role="status">{labels.completing}</p>}
    </main>
  );
}

function callbackLabels(returnTo = '/'): CallbackLabels {
  switch (callbackLocale(returnTo)) {
    case 'zh-Hant': return {completing: '正在完成登入…', error: '無法完成登入。'};
    case 'zh-Hans': return {completing: '正在完成登录…', error: '无法完成登录。'};
    case 'ja': return {completing: 'ログインを完了しています…', error: 'ログインを完了できませんでした。'};
    case 'ko': return {completing: '로그인을 완료하는 중입니다…', error: '로그인을 완료할 수 없습니다.'};
    default: return {completing: 'Completing sign in…', error: 'Unable to complete sign in.'};
  }
}

function callbackLocale(returnTo = '/'): Locale {
  const candidate = returnTo.match(/^\/([^/?#]+)(?:[/?#]|$)/)?.[1];
  return candidate && isLocale(candidate) ? candidate : 'en';
}

function defaultNavigate(url: string) {
  window.location.replace(url);
}

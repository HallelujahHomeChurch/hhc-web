'use client'

import * as Sentry from '@sentry/nextjs'
import { useEffect, useSyncExternalStore } from 'react'
import {defaultLocale, detectLocale, isLocale, type Locale} from '@/i18n/locales'

const errors = {
  'zh-Hant': ['頁面暫時無法載入', '請稍後再試。', '再試一次'],
  'zh-Hans': ['页面暂时无法加载', '请稍后再试。', '重试'],
  en: ['We couldn’t load this page.', 'Please try again later.', 'Try again'],
  ja: ['ページを読み込めませんでした。', 'しばらくしてからもう一度お試しください。', '再試行'],
  ko: ['페이지를 불러오지 못했습니다.', '잠시 후 다시 시도해 주세요.', '다시 시도']
} satisfies Record<Locale, [string, string, string]>

// The root layout and its locale provider may both be unavailable.
function browserLocale() {
  const [, first, second] = window.location.pathname.split('/')
  const candidate = first === 'registrations' ? second : first
  return isLocale(candidate) ? candidate : detectLocale(navigator.languages)
}

const subscribe = () => () => {}

export default function GlobalError({ error, reset }: {error: Error & {digest?: string}; reset: () => void}) {
  const locale = useSyncExternalStore(subscribe, browserLocale, () => defaultLocale)
  const [title, message, retry] = errors[locale]
  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  return (
    <html lang={locale}>
      <body className="grid min-h-screen place-items-center bg-paper px-6 text-ink">
        <main className="grid justify-items-center gap-4 text-center">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-muted">{message}</p>
          <button type="button" onClick={reset} className="min-h-11 rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground">
            {retry}
          </button>
        </main>
      </body>
    </html>
  )
}

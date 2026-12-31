'use client';

import {useEffect} from 'react';
import {ToastProvider, useToast} from '@hallelujahhomechurch/ui';
import type {Locale} from '@/i18n/locales';

import styles from './TranslationNotice.module.css';

const shownWithoutStorage = new Set<Locale>();

type TranslationNoticeProps = {
  locale: Locale;
  message: string;
  dismissLabel: string;
  regionLabel: string;
};

export function TranslationNotice({dismissLabel, regionLabel, ...notice}: TranslationNoticeProps) {
  return <div className={styles.notice} data-translation-notice>
    <ToastProvider key={notice.locale} dismissLabel={dismissLabel} regionLabel={regionLabel}><TranslationNoticeEffect {...notice} /></ToastProvider>
  </div>;
}

function TranslationNoticeEffect({locale, message}: Pick<TranslationNoticeProps, 'locale' | 'message'>) {
  const toast = useToast();

  useEffect(() => {
    if (locale === 'zh-Hant' || locale === 'zh-Hans') return;
    const key = `hhc_translation_notice:${locale}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      if (shownWithoutStorage.has(locale)) return;
      shownWithoutStorage.add(locale);
    }
    toast.add({message, tone: 'warning', durationMs: 8000});
  }, [locale, message, toast]);

  return null;
}

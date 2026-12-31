'use client';

import {Select} from '@hallelujahhomechurch/ui';
import {useEffect, useRef, useState} from 'react';
import {videoStartTime} from '@/features/member-videos/share';
import {getLocaleCookie, localeMetadata, type Locale} from '@/i18n/locales';
import {weeklyEntryTarget, targetQuery, validIssueNumber} from '@/features/weekly/entry-target';
import {newsPageNumber} from '@/features/news/pagination';
import {replaceLocale} from '@/i18n/navigation';

type LanguageSwitcherProps = {
  locale: Locale;
  pathname: string;
  label: string;
  navigate?: (href: string) => void;
};

export function LanguageSwitcher({label, locale, pathname, navigate = (href) => window.location.assign(href)}: LanguageSwitcherProps) {
  const navigationStarted = useRef(false);
  const [selectedLocale, setSelectedLocale] = useState(locale);
  const [isNavigating, setNavigating] = useState(false);

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      navigationStarted.current = false;
      setSelectedLocale(locale);
      setNavigating(false);
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [locale]);

  return (
    <div className="flex items-center" aria-busy={isNavigating}>
      <Select
        hideLabel
        label={label}
        items={localeMetadata.map(({code, nativeLabel, shortLabel}) => ({id: code, label: shortLabel, ariaLabel: nativeLabel}))}
        selectedKey={selectedLocale}
        variant="utility"
        isDisabled={isNavigating}
        onSelectionChange={(targetLocale) => {
          const nextLocale = targetLocale as Locale;

          if (navigationStarted.current || nextLocale === selectedLocale) return;
          navigationStarted.current = true;
          setNavigating(true);
          setSelectedLocale(nextLocale);
          document.cookie = getLocaleCookie(nextLocale);
          const href = replaceLocale(pathname, nextLocale);
          if (pathname.startsWith('/video/')) {
            // The short URL reads the locale cookie on a full navigation. A hash can keep us in this document.
            const times = new URLSearchParams(window.location.search).getAll('t');
            const start = times.length === 1 ? videoStartTime(times[0]) : undefined;
            navigate(start === undefined ? href : `${href}?t=${start}`);
            return;
          }
          const params = new URLSearchParams(window.location.search);
          if (pathname === `/${locale}/literature-ministry`) {
            const target = weeklyEntryTarget(params);
            // Keep malformed deep links invalid without copying arbitrary input.
            const query = target ? targetQuery(target) : new URLSearchParams();
            if (target === null) query.set('issueNumber', '');
            if (target === undefined) {
              const series = params.get('series');
              if (series === 'general' || series === 'children') query.set('series', series);
              for (const name of ['page', 'year', 'issue']) {
                const values = params.getAll(name);
                if (values.length === 1 && validIssueNumber(values[0])) query.set(name, values[0]);
              }
            }
            if (params.get('mode') === 'online') query.set('mode', 'online');
            navigate(query.size ? `${href}?${query}` : href);
            return;
          }
          if (pathname === `/${locale}/news`) {
            const pages = params.getAll('page');
            const page = newsPageNumber(pages.length === 1 ? pages[0] : null);
            if (page > 1) return navigate(`${href}?page=${page}`);
          }
          navigate(href);
        }}
      />
    </div>
  );
}

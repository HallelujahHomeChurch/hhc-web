'use client';

import {Select} from '@hallelujahhomechurch/ui';
import {useEffect, useRef, useState} from 'react';
import {videoStartTime} from '@/features/member-videos/share';
import {getLocaleCookie, localeMetadata, type Locale} from '@/i18n/locales';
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
          navigate(href);
        }}
      />
    </div>
  );
}

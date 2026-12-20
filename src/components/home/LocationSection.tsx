'use client';

import {useEffect, useRef} from 'react';
import {useNavigationPresentation} from '@/components/layout/AccountControl';
import type {LocationItem} from '@/features/locations/types';

type LocationSectionProps = {
  title: string;
  scheduleLink?: {href: string; label: string};
  mapLabel: string;
  items: LocationItem[];
};

export function LocationSection({title, mapLabel, items, scheduleLink}: LocationSectionProps) {
  const {ready} = useNavigationPresentation();
  const heading = useRef<HTMLHeadingElement>(null);
  const positioned = useRef(false);

  // The browser resolves the fragment before the member header and weekly card settle.
  useEffect(() => {
    if (positioned.current || window.location.hash !== '#locations-title') return;
    const events = new AbortController();
    let observer: ResizeObserver | undefined;
    const frame = ready ? requestAnimationFrame(() => {
      positioned.current = true;
      const target = heading.current;
      if (!target || window.location.hash !== '#locations-title') return;
      if (document.activeElement !== document.body && document.activeElement !== target) return;
      target.focus({preventScroll: true});
      target.scrollIntoView?.({block: 'center'});

      // WebKit may not anchor the scroll position when the weekly placeholder disappears.
      const main = target.closest('main');
      if (!main || typeof ResizeObserver === 'undefined') return;
      observer = new ResizeObserver(() => {
        if (document.activeElement !== target || window.location.hash !== '#locations-title') return;
        target.scrollIntoView({block: 'center'});
      });
      observer.observe(main);
    }) : 0;
    const stop = (event?: Event) => {
      if (event) positioned.current = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      events.abort();
    };
    for (const type of ['pointerdown', 'wheel', 'keydown', 'touchstart']) {
      window.addEventListener(type, stop, {signal: events.signal, passive: true});
    }
    heading.current?.addEventListener('blur', stop, {signal: events.signal});
    return stop;
  }, [ready]);

  return (
    <section className="shell mt-7" aria-labelledby="locations-title">
      <h2 ref={heading} id="locations-title" tabIndex={-1} className="mb-4 w-fit max-w-full [overflow-wrap:anywhere] border-b-[3px] border-teal text-[25px] font-semibold text-teal">
        {title}
      </h2>
      {scheduleLink && <a className="mb-3 inline-flex min-h-11 items-center text-teal underline" href={scheduleLink.href}>{scheduleLink.label}</a>}
      <div className="grid grid-cols-2 gap-5 max-[900px]:grid-cols-1">
        {items.map((item, index) => (
          <article key={item.id} className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-5 rounded-2xl border border-line/80 bg-paper/90 p-5 shadow-warm max-[620px]:grid-cols-[56px_minmax(0,1fr)] max-[620px]:gap-3 max-[620px]:p-4">
            <div className={`grid size-[74px] place-items-center rounded-full text-[42px] max-[620px]:size-14 max-[620px]:text-3xl ${index === 0 ? 'bg-[var(--hhc-badge-teal)] text-teal' : 'bg-[var(--hhc-badge-rose)] text-rose'}`} aria-hidden="true">
              ⌂
            </div>
            <div>
              <h3 className="mb-1.5 text-lg font-semibold">{item.name}</h3>
              <p className="mb-2.5 text-sm leading-relaxed text-muted">{item.address}</p>
              <a className="inline-flex min-h-11 items-center text-[13px] font-extrabold text-muted hover:text-rose" href={item.mapHref} target="_blank" rel="noreferrer">
                ⌖ {mapLabel}
              </a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

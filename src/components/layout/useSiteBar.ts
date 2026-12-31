'use client';

import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {mobileBarRef} from './useScrollChrome';

// Publish the border box only. It already includes the separator and safe area.
let measuredBar: HTMLElement | undefined;
export function siteBarRef(bar: HTMLElement | null) {
  if (!bar) return;
  const detach = mobileBarRef(bar);
  const root = document.documentElement;
  measuredBar = bar;
  function measure() {
    if (!bar || measuredBar !== bar) return;
    const height = bar.getBoundingClientRect().height;
    if (height) root.style.setProperty('--site-bar-height', height + 'px');
    else root.style.removeProperty('--site-bar-height');
  }
  measure();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  observer?.observe(bar, {box: 'border-box'});
  return () => {
    observer?.disconnect();
    if (measuredBar === bar) {
      measuredBar = undefined;
      root.style.removeProperty('--site-bar-height');
    }
    detach?.();
  };
}

// Both menus are mounted. If the open trigger disappears, dispose only that
// menu and continue at its visible counterpart, leaving the session intact.
export function useAccountBreakpoint(desktop: RefObject<HTMLElement | null>, mobile: RefObject<HTMLElement | null>) {
  const [menuKey, setMenuKey] = useState(0);
  const restore = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const narrow = window.matchMedia?.('(width < 768px)');
    const change = () => {
      const from = narrow.matches ? desktop.current : mobile.current;
      const to = narrow.matches ? mobile.current : desktop.current;
      if (!from || !to) return;
      if (from.querySelector('[aria-expanded="true"]')) {
        restore.current = to;
        setMenuKey(key => key + 1);
      } else if (from.contains(document.activeElement)) {
        to.querySelector('button')?.focus({preventScroll: true});
      }
    };
    narrow?.addEventListener?.('change', change);
    return () => narrow?.removeEventListener?.('change', change);
  }, [desktop, mobile]);
  useLayoutEffect(() => {
    restore.current?.querySelector('button')?.focus({preventScroll: true});
    restore.current = null;
  }, [menuKey]);
  return menuKey;
}

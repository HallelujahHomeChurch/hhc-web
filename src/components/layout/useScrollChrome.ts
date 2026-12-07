'use client';
import {useEffect, useEffectEvent, useRef, useState, type RefObject} from 'react';

export const mobileBarChanged = 'hhc:mobile-bar-changed';
export function mobileBarRef(node: HTMLElement | null) {
  if (!node) return;
  const notify = () => window.dispatchEvent(new Event(mobileBarChanged));
  notify();
  return () => {notify();};
}

/** Shared website/reader chrome policy; root omitted means document scrolling. */
export function useScrollChrome({root, blocked = false, resetKey, watchPlayback = false}: {root?: RefObject<HTMLElement | null>; blocked?: boolean; resetKey?: string; watchPlayback?: boolean} = {}) {
  const [state, setState] = useState({key: resetKey, visible: true});
  const ignored = useRef(false);
  const isBlocked = useEffectEvent(() => blocked);
  const reveal = () => {ignored.current = true; setState({key: resetKey, visible: true});};
  useEffect(() => {
    const target = root?.current ?? window;
    const position = () => Math.max(0, root?.current?.scrollTop ?? window.scrollY);
    let previous = position(), direction = 0, distance = 0, frame = 0;
    const intent = () => {if (ignored.current) {ignored.current = false; previous = position(); distance = 0;}};
    const scroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        const current = position(), delta = current - previous, next = Math.sign(delta);
        previous = current;
        if (ignored.current || isBlocked() || playingWatch?.hasAttribute("data-discussion-open")) {direction = 0; distance = 0; frame = 0; return;}
        if (next && next !== direction) {direction = next; distance = 0;}
        distance += Math.abs(delta);
        const threshold = playingWatch?.isConnected && direction < 0 ? 80 : 16;
        if (current <= 16 || distance >= threshold) {
          setState({key: resetKey, visible: current <= 16 || direction < 0}); distance = 0;
        }
        frame = 0;
      });
    };
    let playingWatch: Element | null = null;
    const playing = (event: Event) => {
      const video = event.target;
      const watch = video instanceof HTMLVideoElement && video.closest('[data-video-watch],[data-vod-watch]');
      if (!watch || playingWatch === watch || !window.matchMedia('(max-width:767px)').matches) return;
      playingWatch = watch;
      if (!isBlocked()) {
        ignored.current = true;
        setState({key: resetKey, visible: false});
      }
    };
    // At the document top a downward finger swipe cannot produce a scroll event.
    let touchStartY: number | undefined;
    const startTouch = (event: TouchEvent) => {
      touchStartY = playingWatch && !(event.target instanceof Node && playingWatch.firstElementChild?.contains(event.target)) && position() === 0 && event.touches.length === 1 &&
        !playingWatch.hasAttribute('data-discussion-open') ? event.touches[0].clientY : undefined;
    };
    const moveTouch = (event: TouchEvent) => {
      if (touchStartY === undefined || event.touches.length !== 1 || event.touches[0].clientY - touchStartY < 24) return;
      touchStartY = undefined;
      setState({key: resetKey, visible: true});
    };
    if (watchPlayback) {
      document.addEventListener('playing', playing, true);
      document.addEventListener('touchstart', startTouch, {passive:true});
      document.addEventListener('touchmove', moveTouch, {passive:true});
    }
    target.addEventListener('scroll', scroll, {passive: true});
    for (const event of ['wheel', 'touchmove', 'keydown', 'pointerdown']) target.addEventListener(event, intent, {passive: true});
    return () => {
      document.removeEventListener('playing', playing, true);
      document.removeEventListener('touchstart', startTouch);
      document.removeEventListener('touchmove', moveTouch);
      target.removeEventListener('scroll', scroll);
      for (const event of ['wheel', 'touchmove', 'keydown', 'pointerdown']) target.removeEventListener(event, intent);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [root, resetKey, watchPlayback]);
  return {visible: blocked || state.key !== resetKey || state.visible, reveal};
}

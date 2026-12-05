import {useLayoutEffect, type RefObject} from 'react';

/** Both discussion panels occupy the same visual viewport as the playing video. */
export function useDiscussionViewport(anchor: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const watch = anchor.current?.closest<HTMLElement>('[data-video-watch]');
    if (!watch || !open) return;
    const viewport = window.visualViewport;
    let readingHeight = viewport?.height ?? window.innerHeight;
    let lastWidth = window.innerWidth;
    const measure = () => {
      const height = viewport?.height ?? window.innerHeight;
      const offset = viewport?.offsetTop ?? 0;
      const fieldFocused = document.activeElement?.matches('textarea,input:not([type=checkbox])') &&
        watch.contains(document.activeElement);
      if (lastWidth !== window.innerWidth || (!fieldFocused && !watch.hasAttribute('data-writing'))) {
        readingHeight = height;
        lastWidth = window.innerWidth;
      }
      const keyboard = (fieldFocused || watch.hasAttribute('data-writing')) &&
        Math.max(window.innerHeight, readingHeight) - height > 100;
      const playerBottom = watch.firstElementChild?.getBoundingClientRect().bottom ?? height / 4;
      const readingTop = Math.max(offset, Math.min(playerBottom, offset + height - 240));
      watch.style.setProperty('--discussion-reading-top', readingTop + 'px');
      watch.style.setProperty('--discussion-bottom', Math.max(0, window.innerHeight - height - offset) + 'px');
      watch.style.setProperty('--discussion-height', height + 'px');
      watch.style.setProperty('--discussion-top', offset + 'px');
      watch.toggleAttribute('data-writing', keyboard);
    };
    const dismissKeyboard = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !watch.hasAttribute('data-writing')) return;
      const field = document.activeElement;
      if (!(field instanceof HTMLElement) || !watch.contains(field)) return;
      event.preventDefault();
      event.stopPropagation();
      field.blur();
    };
    watch.addEventListener('keydown', dismissKeyboard, true);
    watch.setAttribute('data-discussion-open', '');
    measure();
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    watch.addEventListener('focusin', measure);
    return () => {
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      watch.removeEventListener('focusin', measure);
      watch.removeEventListener('keydown', dismissKeyboard, true);
      watch.removeAttribute('data-discussion-open');
      watch.removeAttribute('data-writing');
      watch.style.removeProperty('--discussion-height');
      watch.style.removeProperty('--discussion-top');
      watch.style.removeProperty('--discussion-reading-top');
      watch.style.removeProperty('--discussion-bottom');
    };
  }, [anchor, open]);
}

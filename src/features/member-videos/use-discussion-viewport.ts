import {useEffectEvent, useLayoutEffect, type RefObject} from 'react';

/** Both discussion panels occupy the same visual viewport as the playing video. */
export function useDiscussionViewport(
  anchor: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: (mini: boolean) => void,
) {
  const close = useEffectEvent(onClose);
  useLayoutEffect(() => {
    const watch = anchor.current?.closest<HTMLElement>('[data-video-watch]');
    if (!watch || !open) return;
    const savedY = anchor.current?.matches("[data-comments-panel]") ? window.scrollY : undefined;
    const viewport = window.visualViewport;
    let readingHeight = viewport?.height ?? window.innerHeight;
    let lastWidth = window.innerWidth;
    const measure = () => {
      const height = viewport?.height ?? window.innerHeight;
      const offset = viewport?.offsetTop ?? 0;
      const fieldFocused =
        document.activeElement?.matches('textarea,input:not([type=checkbox])') &&
        watch.contains(document.activeElement);
      if (lastWidth !== window.innerWidth || (!fieldFocused && !watch.hasAttribute('data-writing'))) {
        readingHeight = height;
        lastWidth = window.innerWidth;
      }
      const keyboard =
        (fieldFocused || watch.hasAttribute('data-writing')) &&
        Math.max(window.innerHeight, readingHeight) - height > 100;
      const playerBottom = watch.firstElementChild?.getBoundingClientRect().bottom ?? height / 4;
      const readingTop = Math.max(offset, Math.min(playerBottom, offset + height - 240));
      watch.style.setProperty('--discussion-reading-top', readingTop + 'px');
      watch.style.setProperty('--discussion-bottom', Math.max(0, window.innerHeight - height - offset) + 'px');
      watch.style.setProperty('--discussion-height', height + 'px');
      watch.style.setProperty('--discussion-top', offset + 'px');
      watch.toggleAttribute('data-writing', keyboard);
    };
    let frame = 0;
    const schedule = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
    };
    const minimize = () => {
      const field = document.activeElement;
      if (field instanceof HTMLElement && watch.contains(field)) field.blur();
      close(true);
    };
    let start: {id: number; x: number; y: number} | undefined;
    function down(e: PointerEvent) {
      if (e.pointerType !== 'touch' || !e.isPrimary || !(e.target instanceof Element)) return;
      // Preserve keyboard geometry until the player commits or cancels the drag.
      if (watch?.hasAttribute('data-writing') && e.target.closest('[data-player-pull-surface]') && e.cancelable)
        e.preventDefault();
      if (e.target.closest('button,input,textarea,a')) return;
      const header = e.target.closest('[data-discussion-handle],.hhc-live-chat__header');
      if (!header) return;
      start = {id: e.pointerId, x: e.clientX, y: e.clientY};
      header.setPointerCapture?.(e.pointerId);
    }
    function up(e: PointerEvent) {
      if (start?.id !== e.pointerId) return;
      if (e.clientY - start.y > Math.max(52, Math.abs(e.clientX - start.x) * 1.5)) close(false);
      start = undefined;
    }
    const cancel = () => {
      start = undefined;
    };
    watch.addEventListener('hhc:minimize', minimize);
    watch.addEventListener('pointerdown', down);
    watch.addEventListener('pointerup', up);
    watch.addEventListener('pointercancel', cancel);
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
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    watch.addEventListener('focusin', schedule);
    return () => {
      cancelAnimationFrame(frame);
      watch.removeEventListener('hhc:minimize', minimize);
      watch.removeEventListener('pointerdown', down);
      watch.removeEventListener('pointerup', up);
      watch.removeEventListener('pointercancel', cancel);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      watch.removeEventListener('focusin', schedule);
      watch.removeEventListener('keydown', dismissKeyboard, true);
      watch.removeAttribute('data-discussion-open');
      watch.removeAttribute('data-writing');
      watch.style.removeProperty('--discussion-height');
      watch.style.removeProperty('--discussion-top');
      watch.style.removeProperty('--discussion-reading-top');
      watch.style.removeProperty('--discussion-bottom');
      if (savedY !== undefined && watch.isConnected && window.scrollY !== savedY)
        window.scrollTo({top:savedY, behavior:'instant'});
    };
  }, [anchor, open]);
}

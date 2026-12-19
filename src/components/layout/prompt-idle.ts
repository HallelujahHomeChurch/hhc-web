// Only watch the interaction currently delaying an eligible automatic prompt.
const activeInteraction = [
  'dialog[open]', '[role="dialog"]:not([hidden])', '[role="alertdialog"]',
  '[aria-haspopup][aria-expanded="true"]', '[role="menu"]', '[data-search-open="true"]',
  '[data-live-chat][data-open="true"]', '[data-discussion-open]',
  '.reader-private-panel:not([hidden])', '[data-mini-source]:not([hidden])',
  '[data-translation-notice] [role="status"]'
].join(',');

export function whenPromptIdle(show: () => void, {avoidPlayer = false} = {}) {
  let cancelled = false;
  const observer = new MutationObserver(check);
  function cleanup() {
    observer.disconnect();
    document.removeEventListener('focusout', afterBlur);
    document.removeEventListener('visibilitychange', check);
    document.removeEventListener('fullscreenchange', check);
  }

  function afterBlur() {
    // Let focus settle on the next control before checking the new interaction.
    queueMicrotask(check);
  }

  function check() {
    cleanup();
    if (cancelled) return;
    if (document.hidden || document.fullscreenElement) {
      document.addEventListener('visibilitychange', check);
      document.addEventListener('fullscreenchange', check);
      return;
    }
    const focus = document.activeElement;
    const editing = focus instanceof HTMLElement && (focus.matches('input,textarea,select') || focus.isContentEditable);
    const blocker = editing ? focus : document.querySelector(activeInteraction)
      ?? (avoidPlayer ? document.querySelector('[data-presentation="mini"]') : null);
    if (!blocker) {
      cancelled = true;
      show();
      return;
    }
    document.addEventListener('focusout', afterBlur);
    observer.observe(blocker, {attributes: true, attributeFilter: [
      'hidden', 'open', 'aria-expanded', 'data-search-open', 'data-open', 'data-discussion-open', 'data-presentation'
    ]});
    if (blocker.parentElement) observer.observe(blocker.parentElement, {childList: true});
  }

  check();
  return () => {cancelled = true; cleanup();};
}

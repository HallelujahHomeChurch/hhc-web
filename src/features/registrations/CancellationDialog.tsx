import {useContext, useLayoutEffect, useRef, type ReactNode} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';

export const dangerButton =
  'min-h-11 rounded-full border border-red-600 px-4 text-sm font-semibold text-red-700 dark:text-red-300 disabled:opacity-50';

export function CancellationDialog({
  labels: t,
  title,
  children,
  busy,
  dismiss,
  confirm,
}: {
  labels: Labels;
  title: string;
  children: ReactNode;
  busy: boolean;
  dismiss: () => void;
  confirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const masked = useContext(RegistrationMasked);
  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal || masked) return;
    modal.showModal();
    keep.current?.focus();
    return () => modal.close();
  }, [masked]);
  if (masked) return null;
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      aria-modal="true"
      data-sentry-block
      data-sentry-mask
      className="m-auto max-h-[85dvh] w-[min(28rem,calc(100%-2rem))] overflow-auto rounded-2xl border border-line bg-paper p-5 text-ink shadow-xl backdrop:bg-black/50"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) dismiss();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!busy) dismiss();
        }
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      }}
    >
      <div className="space-y-3 wrap-anywhere">
        <h2 className="text-lg font-bold text-red-700 dark:text-red-300">{t.requestCancel}</h2>
        {children}
        <div className="flex flex-wrap justify-end gap-3">
          <button
            type="button"
            ref={keep}
            className="min-h-11 rounded-full border border-line px-4 font-semibold"
            disabled={busy}
            onClick={dismiss}
          >
            {t.keepRegistration}
          </button>
          <button
            type="button"
            className="min-h-11 rounded-full bg-red-700 px-4 font-semibold text-white disabled:opacity-50"
            disabled={busy}
            onClick={confirm}
          >
            {busy ? t.loading : title}
          </button>
        </div>
      </div>
    </dialog>
  );
}

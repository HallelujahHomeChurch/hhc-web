import type {ComponentProps} from 'react';

/** Multiline counterpart of the shared form controls. The parent supplies the visible label. */
export function TextArea({className = '', rows = 4, ...props}: ComponentProps<'textarea'>) {
  return (
    <textarea
      {...props}
      rows={rows}
      className={`block min-h-28 w-full min-w-0 resize-y scroll-my-24 rounded-xl border border-[var(--hhc-control-border)] bg-[var(--hhc-surface-raised)] px-3 py-2.5 text-base leading-relaxed font-normal text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 aria-invalid:border-red-600 ${className}`}
    />
  );
}

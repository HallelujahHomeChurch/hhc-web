import {Button, Dialog} from '@hallelujahhomechurch/ui';
import {Loader2} from 'lucide-react';
import {useContext, useRef, useLayoutEffect, type ReactNode} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';

export const dangerButton = 'registration-cancel min-h-11 px-4 text-sm font-semibold disabled:opacity-50';

export function CancellationDialog({
  labels: t,
  title,
  heading,
  children,
  busy,
  dismiss,
  confirm,
}: {
  labels: Labels;
  title: string;
  heading?: string;
  children: ReactNode;
  busy: boolean;
  dismiss: () => void;
  confirm: () => void;
}) {
  const masked = useContext(RegistrationMasked);
  const actions = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!masked) actions.current?.querySelector('button')?.focus();
  }, [masked]);
  if (masked) return null;
  return (
    <Dialog
      title={heading ?? t.requestCancel}
      isOpen
      isDismissable={false}
      closeLabel={t.party.back}
      onOpenChange={(open) => {
        if (!open && !busy) dismiss();
      }}
    >
      <div
        data-sentry-block
        data-sentry-mask
        className="space-y-4 wrap-anywhere"
        onKeyDownCapture={(e) => {
          if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
        <div ref={actions} className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" autoFocus isDisabled={busy} onPress={dismiss}>
            {t.keepRegistration}
          </Button>
          <Button variant="danger" isDisabled={busy} onPress={confirm}>
            {busy ? (
              <>
                <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                {t.submittingRequest}
              </>
            ) : (
              title
            )}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

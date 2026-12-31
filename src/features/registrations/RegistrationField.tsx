import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';

export function useEditScope() {
  const active = useRef<(() => boolean) | null>(null);
  return useMemo(
    () => ({
      release: () => active.current?.() ?? true,
      register(release: () => boolean) {
        active.current = release;
        return () => {
          if (active.current === release) active.current = null;
        };
      },
    }),
    [],
  );
}

type Editor = ReturnType<typeof useEditScope>;
export const EditScope = createContext<Editor | null>(null);

// Ask the active editor to release its draft before another field takes over.
// The draft itself stays local to its owner and never enters browser storage.
export function useEditor(
  active: boolean,
  busy: boolean,
  discard: string,
  close: () => void,
  dirty = false,
  provided?: Editor,
) {
  const context = useContext(EditScope);
  const scope = provided ?? context;
  const changed = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function release() {
    if (busy || ((dirty || changed.current) && !window.confirm(discard))) return false;
    changed.current = false;
    close();
    return true;
  }
  useLayoutEffect(() => {
    if (!active) {
      changed.current = false;
      return;
    }
    return scope?.register(release);
  });
  return {
    trigger,
    change: () => {
      if (active) changed.current = true;
    },
    start: () => (active ? release() : (scope?.release() ?? true)),
    back: () => {
      if (!release()) return false;
      trigger.current?.focus();
      return true;
    },
  };
}

export function RegistrationField({
  label,
  children,
  action,
  name,
  expanded,
  open,
  trigger,
  primary,
  disabled,
}: {
  label: string;
  children: ReactNode;
  action?: string;
  name?: string;
  expanded?: boolean;
  open?: () => void;
  trigger?: RefObject<HTMLButtonElement | null>;
  primary?: boolean;
  disabled?: boolean;
}) {
  if (!label && !open)
    return <div className="flex flex-wrap items-center justify-between gap-2 py-1">{children}</div>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_fit-content(45%)] items-center gap-x-3 py-1 wrap-anywhere sm:grid-cols-[28%_minmax(0,1fr)_fit-content(35%)]">
      <p className="text-sm text-muted">{label}</p>
      <div className="col-start-1 sm:col-start-2">{children}</div>
      {open && (
        <button
          type="button"
          ref={trigger}
          disabled={disabled}
          className={
            'col-start-2 row-start-1 row-span-2 min-h-11 min-w-11 rounded-full px-3 text-sm font-semibold sm:col-start-3 sm:row-span-1 ' +
            (primary ? 'bg-primary-solid text-primary-foreground' : 'border border-line text-primary')
          }
          aria-label={[action, name, label].filter(Boolean).join(' · ')}
          aria-expanded={expanded}
          onClick={open}
        >
          {action}
        </button>
      )}
    </div>
  );
}

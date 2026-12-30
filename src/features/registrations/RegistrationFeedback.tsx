import {Input} from '@hallelujahhomechurch/ui';
import {ArrowRight} from 'lucide-react';
import {createContext, useContext, useId, useState, type FocusEvent, type ReactNode} from 'react';

const Check = createContext<{id?: string; select: (id?: string) => void}>({select: () => {}});

export function RegistrationValidation({children}: {children: ReactNode}) {
  const [id, select] = useState<string>();
  return <Check value={{id, select}}>{children}</Check>;
}

// An incomplete control is a navigation target even before it should announce an error.
export function useFieldFeedback(invalid: boolean, filled: boolean, disabled = false) {
  const id = useId();
  const check = useContext(Check);
  const [blurred, setBlurred] = useState(false);
  const issue = invalid && !disabled;
  const stage = useContext(PassportStage);
  const requested = check.id === id;
  const show = issue && stage !== 'reading' && (requested || (filled && blurred));
  if (blurred && !issue) setBlurred(false);
  return {
    show,
    props: {
      'data-registration-invalid': issue,
      'data-check-id': id,
      onBlur(event: FocusEvent<HTMLElement>) {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setBlurred(issue && filled);
      },
      onInputCapture: requested ? () => check.select() : undefined,
      onFocus() {
        if (requested) check.select();
        setBlurred(false);
      },
    },
  };
}

export function RegistrationInput({label, invalid, error, ...props}: {
  label: string; invalid: boolean; error: string;
} & React.ComponentProps<typeof Input>) {
  const feedback = useFieldFeedback(invalid, !!props.value, props.disabled);
  const errorId = useId();
  return <div className="grid min-w-0 content-start gap-1.5 text-sm">
    <label className="grid min-w-0 gap-1.5 font-semibold text-muted">
      {label}
      <Input required autoComplete="off" {...props} {...feedback.props}
        aria-invalid={feedback.show} aria-describedby={feedback.show ? errorId : undefined}/>
    </label>
    {feedback.show && <span role="alert" id={errorId} className="text-danger">{error}</span>}
  </div>;
}

export function useCheckField() {
  const {select} = useContext(Check);
  return (target?: HTMLElement | null, review = true) => {
    if (!target) return;
    const control = target.querySelector<HTMLElement>('[role=spinbutton], input[type=tel], input:checked') ??
      target.querySelector<HTMLElement>('input:not([type=hidden],[type=file]), select, button') ?? target;
    control.focus({preventScroll:true});
    if (review) select(target.dataset.checkId);
    control.scrollIntoView?.({block:'center'});
  };
}

export function RegistrationProgress({children, onClick, disabled}: {children: ReactNode; disabled?: boolean; onClick: React.MouseEventHandler<HTMLButtonElement>}) {
  return <button type="button" disabled={disabled} onClick={onClick}
    className="reg-inset flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-start text-sm font-semibold text-ink hover:underline">
    <span>{children}</span>
    <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-muted" />
  </button>;
}

// Only the scanner next to this participant's passport may change its feedback.
type ScanStage = 'idle' | 'reading' | 'review';
export const PassportStage = createContext<ScanStage>('idle');
export const ReportScan = createContext<(stage: ScanStage) => void>(() => {});
export function PassportValidation({children}: {children: ReactNode}) {
  const [stage, report] = useState<ScanStage>('idle');
  return <ReportScan value={report}><PassportStage value={stage}>{children}</PassportStage></ReportScan>;
}

import {Radio, Textarea} from '@hallelujahhomechurch/ui';
import {useId, type ComponentProps, type ReactNode} from 'react';
import {EmergencyFields} from './EmergencyFields';
import type {Labels} from './PassportFields';

type Answer = {id: string; label: string; disabled?: boolean};
import {Phone, Plane} from 'lucide-react';

type Question = {
  title: string;
  icon?: ReactNode;
  deadline?: ReactNode;
  items: Answer[];
  value?: string;
  change: (value: string) => void;
  disabled?: boolean;
};

export function Choices({question, compact = false}: {question: Question; compact?: boolean}) {
  const name = useId();
  return (
    <fieldset disabled={question.disabled} className="min-w-0 space-y-2">
      <legend className={question.icon ? 'text-lg font-bold' : 'font-semibold'}>{question.icon}{question.title}</legend>
      {question.deadline}
      <div className={compact ? 'grid grid-cols-2 gap-2' : 'grid gap-2 sm:grid-cols-2'}>
        {question.items.map(({id, label, disabled}) => (
          <label
            key={id}
            className={
              'flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 py-2 has-checked:bg-primary-soft has-checked:border-primary ' +
              (compact ? 'justify-center' : '')
            }
          >
            <Radio
              name={name}
              required
              disabled={disabled}
              checked={question.value === id}
              onChange={() => question.change(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const participantCardClass = 'min-w-0 space-y-4 rounded-2xl border border-line bg-paper p-4 sm:p-6';

// Keep visual, keyboard and screen-reader order identical for signup and corrections.
export function ParticipantSections({basic, emergency, activity, flight, passport, stay}: {
  basic: ReactNode;
  emergency: ReactNode;
  activity: ReactNode;
  flight: ReactNode;
  passport: ReactNode;
  stay: ReactNode;
}) {
  return (
    <div data-participant-form className="min-w-0 space-y-5 wrap-anywhere">
      {basic}
      {emergency}
      {flight}
      {passport}
      {stay}
      {activity}
    </div>
  );
}

export function ParticipantForm({
  labels: t,
  identity,
  identityOnly = false,
  emergency,
  flight,
  travel,
  stay,
  passport,
  activity,
}: {
  labels: Labels;
  identity: ReactNode;
  identityOnly?: boolean;
  emergency?: Omit<ComponentProps<typeof EmergencyFields>, 'labels'>;
  flight: Question;
  travel?: ReactNode;
  stay?: ReactNode;
  passport?: ReactNode;
  activity: ReactNode;
  needs?: {name: string; value: string; disabled: boolean; change: (text: string) => void};
}) {
  return (
    <ParticipantSections
      basic={identity}
      emergency={!identityOnly && emergency && (
        <section className="space-y-3 border-t border-line pt-4">
          <h4 className="text-lg font-bold"><Phone size={18} aria-hidden="true" className="me-2 inline text-primary" />{t.emergency.title}</h4>
          <EmergencyFields labels={t} {...emergency} />
        </section>
      )}
      flight={!identityOnly && (
        <section className="space-y-3 border-t border-line pt-4">
          <Choices question={{...flight, icon: <Plane size={19} aria-hidden="true" className="me-2 inline text-primary" />}} />
          {travel}
        </section>
      )}
      passport={!identityOnly && passport}
      stay={!identityOnly && stay}
      activity={!identityOnly && activity}
    />
  );
}

export function NeedsField({labels: t, needs}: {
  labels: Labels;
  needs: NonNullable<ComponentProps<typeof ParticipantForm>['needs']>;
}) {
  return (
    <label className="grid gap-1 font-semibold">
      {t.party.needs}
      <Textarea
        disabled={needs.disabled}
        rows={4}
        onFocus={(event) => event.currentTarget.scrollIntoView?.({block: 'nearest'})}
        aria-label={needs.name + ' ' + t.party.needs}
        autoComplete="off"
        placeholder={needs.disabled ? '—' : t.needsHint}
        value={needs.value}
        onChange={(e) => needs.change(Array.from(e.target.value).slice(0, 500).join(''))}
      />
      {!needs.disabled && (
        <span className="justify-self-end text-xs font-normal text-muted">
          {Array.from(needs.value).length} / 500
        </span>
      )}
    </label>
  );
}

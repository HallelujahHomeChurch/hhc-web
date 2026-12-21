import {Radio, Textarea} from '@hallelujahhomechurch/ui';
import {useId, type ComponentProps, type ReactNode} from 'react';
import {EmergencyFields} from './EmergencyFields';
import type {Labels} from './PassportFields';

type Answer = {id: string; label: string; disabled?: boolean};
type Question = {
  title: string;
  items: Answer[];
  value?: string;
  change: (value: string) => void;
  disabled?: boolean;
};

function Choices({question, compact = false}: {question: Question; compact?: boolean}) {
  const name = useId();
  return (
    <fieldset disabled={question.disabled} className="min-w-0 space-y-2">
      <legend className="font-semibold">{question.title}</legend>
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

// Receipts may promote the applicant's passport. Identity and travel capabilities
// come from different services, so callers supply their authorized sections.
export function ParticipantForm({
  labels: t,
  identity,
  identityOnly = false,
  collapsed = false,
  emergency,
  first,
  flight,
  travel,
  stay,
  needs,
  passport,
  passportFirst = false,
}: {
  labels: Labels;
  identity: ReactNode;
  identityOnly?: boolean;
  collapsed?: boolean;
  emergency?: Omit<ComponentProps<typeof EmergencyFields>, 'labels'>;
  first: Question;
  flight: Question;
  travel?: ReactNode;
  stay?: ReactNode;
  passport?: ReactNode;
  passportFirst?: boolean;
  needs?: {name: string; value: string; disabled: boolean; change: (text: string) => void};
}) {
  return (
    <div data-participant-form className="min-w-0 space-y-5 wrap-anywhere">
      {passportFirst && !identityOnly && passport}
      {!collapsed && identity}
      {!collapsed && !identityOnly && emergency && (
        <div className="border-t border-line pt-4">
          <EmergencyFields labels={t} {...emergency} />
        </div>
      )}
      {!collapsed && !identityOnly && (
        <section className="space-y-4 border-t border-line pt-4">
          <h4 className="text-lg font-bold">{t.activityDetails}</h4>
          <Choices question={first} compact />
          {needs && <NeedsField labels={t} needs={needs} />}
        </section>
      )}
      {!collapsed && !identityOnly && (
        <section className="space-y-3 border-t border-line pt-4">
          <Choices question={flight} />
          {travel}
        </section>
      )}
      {!passportFirst && !identityOnly && passport}
      {!collapsed && !identityOnly && stay}
    </div>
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

import {Textarea} from '@hallelujahhomechurch/ui';
import {type ComponentProps, type ReactNode} from 'react';
import {EmergencyFields} from './EmergencyFields';
import type {Labels} from './PassportFields';
import {Choices, type Question} from './RegistrationControls';
import {Phone, Plane} from 'lucide-react';

export const participantCardClass = 'reg-card min-w-0 space-y-5 p-4 sm:p-6';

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
  emergencyAction,
  flight,
  stay,
  passport,
  activity,
}: {
  labels: Labels;
  identity: ReactNode;
  identityOnly?: boolean;
  emergency?: Omit<ComponentProps<typeof EmergencyFields>, 'labels'>;
  emergencyAction?: ReactNode;
  flight: Question;
  stay?: ReactNode;
  passport?: ReactNode;
  activity: ReactNode;
  needs?: {name: string; value: string; disabled: boolean; change: (text: string) => void};
}) {
  return (
    <ParticipantSections
      basic={identity}
      emergency={!identityOnly && emergency && (
        <section className="space-y-3 border-t border-line pt-5">
          <h4 className="flex items-center gap-2.5 text-base font-bold sm:text-lg">
            <span className="reg-sec-icon"><Phone size={16} aria-hidden="true" /></span>
            <span>{t.emergency.title}</span>
          </h4>
          {emergencyAction}
          <EmergencyFields labels={t} {...emergency} />
        </section>
      )}
      flight={!identityOnly && (
        <section className="space-y-3 border-t border-line pt-5">
          <Choices question={{...flight, icon: <span className="reg-sec-icon me-2.5 inline-flex"><Plane size={16} aria-hidden="true" /></span>}} />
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

import {ChevronRight} from 'lucide-react';
import {type Person} from './annual';
import type {Labels} from './PassportFields';

// Only a summary of intended choices. Never copy a document, invitation code,
// contact number or free-text request into this second view of the form.
export function SignupReview({labels: t, rows, preference, revisit, revisitStay, busy}: {
  labels: Labels;
  rows: {
    name: string;
    ticket: Person['ticket'];
    independent?: Person['independent'];
    firstTime?: string;
    blankNameField?: string;
    missing?: string;
    statusTags?: string[];
  }[];
  preference?: string;
  revisit: (index: number) => void;
  revisitStay?: () => void;
  busy: boolean;
}) {
  const copy = t.signupReview;
  return (
    <section aria-label={copy.title} data-sentry-mask className="reg-inset px-4 py-1 sm:px-5">
      <h3 className="pt-3 pb-2 text-base font-bold">{copy.title}</h3>
      <ol className="divide-y divide-line">
        {rows.map(({name, ticket, independent, firstTime, blankNameField, missing, statusTags}, index) => (
          <li key={index}>
            <button type="button" disabled={busy} onClick={() => revisit(index)}
              className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg py-2.5 text-start transition-colors hover:bg-primary-soft/60 focus-visible:outline-2 focus-visible:outline-primary">
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-sm font-bold">{index + 1} · {name}</span>
                {missing ? (
                  <span className="block text-xs font-semibold text-primary">
                    {t.missingAnswer} · {missing}
                  </span>
                ) : (
                  <span className="block text-xs text-muted">
                    {independent ? t[independent] : t.assisted}
                    {ticket === 'pending' && <strong className="text-ink"> · {copy.later}</strong>}
                    {statusTags?.map((tag) => (
                      <span key={tag}> · {tag}</span>
                    ))}
                  </span>
                )}
                {!missing && firstTime && <span className="block text-xs text-muted">{t.party.first} · {firstTime}</span>}
                {!missing && blankNameField && <span className="block text-xs text-muted">
                  {t.passportBlankConfirm.replace('{field}', blankNameField === 'family' ? t.passportFamilyName : t.passportGivenName)}
                </span>}
              </span>
              <span className="flex shrink-0 items-center text-xs font-semibold text-primary">
                {t.party.edit}<ChevronRight size={15} aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ol>
      {preference && <div className="space-y-1 border-t border-line py-3 text-xs sm:text-sm">
        {revisitStay ? <button type="button" disabled={busy} onClick={revisitStay}
          className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 text-start hover:underline">
          <span><strong>{copy.stay}</strong> · {preference}</span>
          <span className="flex shrink-0 items-center text-xs font-semibold text-primary">
            {t.party.edit}<ChevronRight size={15} aria-hidden="true" />
          </span>
        </button> : <p><strong>{copy.stay}</strong> · {preference}</p>}
        <p className="text-xs text-muted">{t.room.preference}</p>
      </div>}
    </section>
  );
}

import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import type {Labels} from './PassportFields';
import type {Locale} from '@/i18n/locales';
import {LoadingBlock} from '@/components/ui/ContentLoading';
import {useStayDeadline} from './stayDeadline';
import {personalIntake} from './annual';
import {formatDeadlineDate, personalDeadline} from './deadlineDate';

export type AnnualWindow = RegistrationWindowMember & {passportUntil?: string};

export function eventPassportDeadline(row: AnnualWindow) {
  return row.passportUntil ?? row.activityUntil;
}

function Cutoff({title,until,closed,locale,exact}:{exact:boolean;title:string;until:string;closed:string;locale:Locale}){
  const expired=useStayDeadline(until);
  const boundary=Date.parse(until);
  if(!Number.isFinite(boundary))return null;
  return <div className="flex flex-wrap justify-between gap-x-3 py-1.5">
    <dt>{title}</dt>
    <dd className="font-medium tabular-nums">{expired && <strong>{closed} · </strong>}<time dateTime={new Date(boundary - 1).toISOString()}>{exact ? personalDeadline(locale,until) : formatDeadlineDate(locale, boundary)}</time></dd>
  </div>;
}
export function AnnualDates({row,labels:t,locale,panel,bodyOnly,loading}:{row:AnnualWindow;labels:Labels;locale:Locale;panel?:boolean;bodyOnly?:boolean;loading?:boolean}){
  if(!row.basicUntil||!row.activityUntil)return null;
  const personal = personalIntake(row);
  const deadlines = [
    {title: t.annualDates.registration, until: row.closesAt},
    ...(personal ? [{title:t.annualDates.personal,until:personal}] : []),
    {title: t.annualDates.tickets, until: row.basicUntil},
    {title: t.annualDates.passport, until: eventPassportDeadline(row)!},
    {title: t.annualDates.survey, until: row.activityUntil},
  ];
  const body = <>
    <dl className="divide-y divide-line text-ink">
      {deadlines.map(({title, until}) => <Cutoff exact={title===t.annualDates.personal} key={title} title={title} until={until} locale={locale} closed={t.closed}/>)}
    </dl>
    {row.stayLocked&&<p className="text-muted">{t.party.locked}</p>}
  </>;
  if (bodyOnly) return body;
  if (panel) return <section id="registration-annual-dates" tabIndex={-1} aria-labelledby="registration-annual-dates-heading"
    aria-busy={loading} className="reg-card min-w-0 scroll-mt-24 space-y-2.5 p-4 text-sm focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-5">
    <h3 id="registration-annual-dates-heading" className="border-b border-line pb-2 text-base font-bold">{t.annualDates.title}</h3>
    {loading ? (
      <div aria-hidden="true" className="divide-y divide-line">
        {deadlines.map(({title}) => (
          <div key={title} className="flex min-h-8 items-center justify-between gap-x-3 py-1.5">
            <LoadingBlock className="h-3.5 w-2/5" />
            <LoadingBlock className="h-3.5 w-20 max-w-1/3" />
          </div>
        ))}
      </div>
    ) : body}
  </section>;
  return <details className="min-w-0 text-sm open:basis-full">
    <summary className="reg-btn-outline min-h-9 cursor-pointer list-none text-xs sm:text-sm [&::-webkit-details-marker]:hidden">{t.annualDates.title}</summary>
    <div className="reg-inset mt-2 p-3.5">{body}</div>
  </details>;
}

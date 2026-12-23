import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import type {Labels} from './PassportFields';
import type {Locale} from '@/i18n/locales';
import {useStayDeadline} from './stayDeadline';

export type AnnualWindow = RegistrationWindowMember & {passportUntil?: string};

export function eventPassportDeadline(row: AnnualWindow) {
  return row.passportUntil ?? row.activityUntil;
}

function Cutoff({title,until,closed,locale}:{title:string;until:string;closed:string;locale:Locale}){
  const expired=useStayDeadline(until);
  // Show the final available second in Taiwan, preserving the server boundary.
  const last=Date.parse(until)-1;
  if(!Number.isFinite(last))return null;
  const format=new Intl.DateTimeFormat(locale,{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  return <div className="flex flex-wrap justify-between gap-x-3 py-1.5">
    <dt>{title}</dt>
    <dd className="font-medium tabular-nums">{expired && <strong>{closed} · </strong>}<time dateTime={new Date(last).toISOString()}>{format.format(last)}</time></dd>
  </div>;
}
export function AnnualDates({row,labels:t,locale,panel}:{row:AnnualWindow;labels:Labels;locale:Locale;panel?:boolean}){
  if(!row.basicUntil||!row.activityUntil)return null;
  const body = <>
    <dl className="divide-y divide-line text-ink">
      <Cutoff title={t.annualDates.registration} until={row.closesAt} locale={locale} closed={t.closed}/>
      <Cutoff title={t.annualDates.tickets} until={row.basicUntil} locale={locale} closed={t.closed}/>
      <Cutoff title={t.annualDates.passport} until={eventPassportDeadline(row)!} locale={locale} closed={t.closed}/>
      <Cutoff title={t.annualDates.survey} until={row.activityUntil} locale={locale} closed={t.closed}/>
    </dl>
    {row.stayLocked&&<p className="text-muted">{t.party.locked}</p>}
  </>;
  if (panel) return <section id="registration-annual-dates" tabIndex={-1} className="min-w-0 scroll-mt-24 space-y-2 rounded-2xl border border-line bg-paper p-4 text-sm sm:p-6">
    <h3 className="text-lg font-bold">{t.annualDates.title}</h3>
    {body}
  </section>;
  return <details className="min-w-0 text-sm open:basis-full">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">{t.annualDates.title}</summary>
    {body}
  </details>;
}

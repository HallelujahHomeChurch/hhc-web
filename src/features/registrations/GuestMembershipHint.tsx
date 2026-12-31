import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {AddFamily} from './FamilyInvites';
import type {FamilyAccess} from './household';
import type {Labels} from './PassportFields';
import type {Person} from './annual';

type Props = {labels:Labels; family?: FamilyAccess; person: Person; proceed:()=>void; remove:()=>void; disabled?:boolean};
const action='inline-flex min-h-11 items-center font-semibold text-primary underline';
export function GuestMembershipHint({labels,family,person:p,proceed,remove,disabled}:Props) {
  const t=labels.party;
  const spouse=p.typeId==='spouse';
  const origin=accountSiteUrlForBrowser();
  const entered=!!(p.proceed || p.registrationName.trim() || p.emergencyContact || p.guestPhone?.raw ||
    p.firstTime || p.needs || p.passport || p.proxyConfirmed || p.independent || p.ticket!=='manual' ||
    Object.values(p.guest??{}).some(value=>!!value));
  return <div className="col-span-full space-y-2 rounded-xl bg-primary-soft p-4 text-ink">
    {spouse ? <>
      <strong>{t.spouseQuestion}</strong>
      <p>{t.spouseMember}</p>
      <p>{t.spouseGuest}</p>
    </> : <p>{t.membership}</p>}
    <div className="flex flex-wrap items-center gap-x-4">
      <a href={origin+'/profile/member-details#family'} target="_blank" rel="noopener noreferrer"
        onClick={event=>{
          if(disabled || (spouse && entered && !window.confirm(t.discardSpouse))) {
            event.preventDefault();
            return;
          }
          if(spouse) remove();
        }} className={action}>{t.linkFamily}</a>
      {spouse && family && <AddFamily family={family} labels={labels} disabled={disabled}
        closed={!family.data?.open} unsure/>}
      {spouse && !p.proceed && <button type="button" disabled={disabled} className="min-h-11 rounded-full bg-primary-solid px-4 font-semibold text-white" onClick={proceed}>{t.proceed}</button>}
    </div>
    <details>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">{t.howToJoin}</summary>
      <p>{t.joinDetails}</p>
      <a className={action} href={origin+'/register'} target="_blank" rel="noopener noreferrer">{t.joinLink}</a>
    </details>
  </div>;
}

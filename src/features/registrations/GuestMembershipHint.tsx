import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import type {Labels} from './PassportFields';

export function GuestMembershipHint({labels:t}:{labels:Labels}) {
  return <div className="col-span-full rounded-xl bg-primary-soft p-4 text-ink">
    <p>{t.party.membership}</p>
    <a href={accountSiteUrlForBrowser()+'/profile/member-details#family'} target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center font-semibold text-primary underline">{t.party.linkFamily}</a>
  </div>;
}

import {useEffect, useState} from 'react';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import type {Locale} from '@/i18n/locales';
import {profiles, type Auth, type Person, type Profile} from './annual';
import {guestLabel, guestPolicy, possibleGuests, type GuestType} from './GuestPolicy';
import type {Labels} from './PassportFields';

export type AppendChoice = 'manual' | {subjectId:string};
type Saved = Pick<Profile, 'subjectId'|'kind'|'registrationName'>;
type Props = {labels: Labels; locale: Locale; choose: (choice: AppendChoice)=>void};

export function sameNameSuffix(names: string[], index: number) {
  const current=names[index];
  const matches=names.filter(name=>name===current);
  return matches.length>1?' · '+names.slice(0,index+1).filter(name=>name===current).length:'';
}

export function availableFamily<T extends Saved>(family: T[], choices: GuestType[], row: RegistrationWindowMember, party: Person[] = []) {
  return family.filter(f => (f.kind === 'child' || f.kind === 'elder') &&
    choices.some(t => t.typeId === f.kind) &&
    !party.some(p => p.profile.subjectId === f.subjectId) &&
    !row.participants?.some(p => p.subjectId === f.subjectId));
}

export function FamilyChoice({name, detail, action, choose}: {name:string;detail?:string;action:string;choose:()=>void}) {
  return <button type="button" onClick={choose}
    className="flex min-h-12 w-full min-w-0 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-[var(--hhc-control-border)] bg-[var(--hhc-surface-raised)] px-3.5 py-2.5 text-start shadow-[0_1px_2px_rgb(55_45_43/5%)] transition-colors hover:border-primary/50 hover:bg-primary-soft/50">
    <span className="min-w-0 flex-1 basis-28 wrap-anywhere">
      <strong className="text-sm sm:text-base">{name}</strong>
      {detail && <span className="block text-xs text-muted sm:text-sm">{detail}</span>}
    </span>
    <span className="reg-pill reg-pill--primary shrink-0">{action}</span>
  </button>;
}

export function FamilyChoices({labels:t, locale, available, choices, manual, choose}:Props & {
  available: Saved[]; choices: GuestType[]; manual: boolean;
}) {
  const a = t.familyAdd;
  const names=available.map(f=>f.registrationName||t.party.familyMember);
  return <>
    {available.map((f,i) => {
      const relation = guestLabel(choices.find(type=>type.typeId===f.kind)!,locale,f.kind==='elder'?t.party.elder:t.party.child);
      return <FamilyChoice key={f.subjectId} name={names[i]}
        detail={relation+' · '+a.saved+sameNameSuffix(names,i)} action={a.use} choose={()=>choose({subjectId:f.subjectId})}/>;
    })}
    {manual ? <button type="button" className="min-h-11 text-start font-semibold text-primary" onClick={()=>choose('manual')}>＋ {a.manual}</button>
      : !available.length && <p role="status">{t.party.unavailable}</p>}
  </>;
}

// Only fetch this order's owner directory when the picker is open. Retain
// display fields only. The form resolves the selected ID again on entry.
export function AppendChoices({auth, row, ...props}:Props & {auth:Auth;row:RegistrationWindowMember}) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{auth:Auth; row:RegistrationWindowMember; attempt:number; saved?:Saved[]; manual?:boolean}>();
  useEffect(()=>{
    const task = new AbortController();
    profiles(row,auth,task.signal,'picker').then(data=>{
      if (task.signal.aborted) return;
      const saved = data.family.slice(1).map(({subjectId,kind,registrationName})=>({subjectId,kind,registrationName}));
      setResult({auth,row,attempt,saved,manual:data.guestEnabled});
    }).catch(()=>{if (!task.signal.aborted) setResult({auth,row,attempt});});
    return ()=>task.abort();
  },[row,auth,attempt]);
  const t = props.labels;
  if (result?.auth!==auth || result.row!==row || result.attempt!==attempt) return <p role="status">{t.loading}</p>;
  if (!result.saved) return <p role="alert">{t.familyAdd.failed}{' '}
    <button className="min-h-11 text-primary underline" type="button" onClick={()=>retry(n=>n+1)}>{t.retry}</button></p>;
  const choices=possibleGuests(guestPolicy(row).types,[],row.participants??[]);
  return <FamilyChoices {...props} available={availableFamily(result.saved,choices,row)}
    choices={choices} manual={!!result.manual && choices.length>0}/>;
}

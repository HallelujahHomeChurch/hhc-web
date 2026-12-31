import type {Person} from './annual';
import {validId} from './registrationId';
import type {Locale} from '@/i18n/locales';

// Validate optional server extensions at the boundary, including when this
// page is still running against a pre-policy Operations deployment.
export type GuestType = {
  typeId: string;
  labels: Record<string,string>;
  enabled: boolean;
  rule: 'ageBased'|'adultOnly';
  maxPerEntry: number;
  sortOrder: number;
  remindMembership: boolean;
};
const legacy: GuestType[] = ['child','elder'].map((typeId,sortOrder)=>({
  typeId,sortOrder,labels:{},enabled:true,rule:sortOrder ? 'adultOnly':'ageBased',
  maxPerEntry:0,remindMembership:false,
}));
function isGuestType(value: unknown): value is GuestType {
  const t=value as GuestType;
  return !!t && (t.typeId==='child'||t.typeId==='elder'||validId(t.typeId)||(t.typeId==='spouse' && t.rule==='adultOnly' && t.maxPerEntry===1)) &&
    typeof t.labels?.['zh-Hant']==='string' && !!t.labels['zh-Hant'].trim() &&
    Object.values(t.labels).every(v=>typeof v==='string' && !!v.trim()) &&
    (t.rule==='ageBased'||t.rule==='adultOnly') &&
    typeof t.enabled==='boolean' && typeof t.remindMembership==='boolean' &&
    Number.isInteger(t.maxPerEntry) && t.maxPerEntry>=0 && Number.isInteger(t.sortOrder);
}
export function guestPolicy(row:object): {revision?:string;types:GuestType[]} {
  if (!('guestPolicy' in row)) return {types:legacy};
  const p=row.guestPolicy as {revision:string;types:unknown[]};
  if(!validId(p?.revision)||!Array.isArray(p.types)||!p.types.every(isGuestType)||
      new Set(p.types.map(t=>t.typeId)).size!==p.types.length) return {types:[]};
  return {revision:p.revision,types:p.types.filter(t=>t.enabled).sort((a,b)=>a.sortOrder-b.sortOrder)};
}
export function savedType(person:object) {
  return 'guestType' in person && isGuestType(person.guestType) ? person.guestType : undefined;
}
export function guestLabel(t:GuestType,locale:Locale, fallback:string) {
  return t.labels[locale] || t.labels['zh-Hant'] || fallback;
}
export function selectType(p:Person,t:GuestType):Partial<Person> {
  const kind=t.typeId==='child'||t.typeId==='elder'?t.typeId:'eventGuest';
  return {profile:{...p.profile,kind},typeId:t.typeId,proxyConfirmed:false,proceed:false,
    ticket:'manual',passport:undefined};
}
export const category=(p:Person)=>p.typeId??p.profile.kind;
export function possibleGuests(types:GuestType[],party:Person[],saved:{state?:string;guestType?:unknown}[]) {
  return types.filter(t=>!t.maxPerEntry ||
    party.filter(p=>category(p)===t.typeId).length+
    saved.filter(p=>p.state!=='canceled'&&p.state!=='rejected'&&savedType(p)?.typeId===t.typeId).length<t.maxPerEntry);
}
export function adult(date?:string) {
  if(!date) return false;
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  return date<=String(Number(today.slice(0,4))-18)+today.slice(4);
}

export function invalidGuestAge(p: Person, rule?: GuestType['rule']) {
  const birth = p.guest?.birthDate;
  return !!birth && (p.profile.kind === 'elder' || (p.profile.kind === 'eventGuest' && rule === 'adultOnly')) && !adult(birth);
}

export function awaitingChoice(p:Person,choices:GuestType[]) {
  return p.typeId==='spouse' && !p.proceed && !!choices.find(t=>t.typeId==='spouse')?.remindMembership;
}
// Re-read intake before allocating event-only IDs. A display-only edit may
// advance the revision without invalidating this household's selections.
export function canRefresh(previous:GuestType[],latest:GuestType[],party:Person[],saved:{state?:string;guestType?:unknown}[]) {
  return party.every((p,index)=>{
    if(p.profile.kind==='self') return true;
    const before=previous.find(t=>t.typeId===category(p));
    const eligible=possibleGuests(latest,party.filter((_,i)=>i!==index),saved);
    return !!before && eligible.some(t=>t.typeId===category(p)&&t.rule===before.rule);
  });
}

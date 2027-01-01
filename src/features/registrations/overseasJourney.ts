import type {GroupLeg, Page, Person} from './overseas';
import {validId} from './registrationId';

type Journey = NonNullable<Person['Journey']>;
export type JourneyWrite = {Expected: string; Operation: string; Journeys: Journey[]};
const fields: (keyof GroupLeg)[] = ['direction','flight','route','date','time','zone','bookingCode','ticketNumber'];

export function sameJourney(a: Journey, b: Journey) {
  return a.OneWay === b.OneWay && a.Legs.length === b.Legs.length && a.Legs.every(leg => {
    const other = b.Legs.find(l => l.direction === leg.direction);
    return !!other && fields.every(key => (leg[key] ?? '') === (other[key] ?? ''));
  });
}

// Compare against the editor's original saved leg, not the latest leg or a retained candidate.
export function rebaseEditedLegs(current:Journey, original:Journey|undefined, active:GroupLeg[], hidden:GroupLeg[]):GroupLeg[] {
  const changes=(own:GroupLeg)=>{
    const prior=original?.Legs.find(l=>l.direction===own.direction);
    return Object.fromEntries(fields.filter(key=>key!=='direction'&&(own[key]??'')!==(prior?.[key]??'')).map(key=>[key,own[key]??'']));
  };
  const result=current.Legs.map(saved=>{
    const own=active.find(l=>l.direction===saved.direction)??hidden.find(l=>l.direction===saved.direction);
    return own?{...saved,...changes(own)}:saved;
  });
  for(const own of active){
    if(current.OneWay||result.some(l=>l.direction===own.direction))continue;
    const modified=changes(own);
    if(Object.keys(modified).length)result.push({direction:own.direction,flight:'',route:'',date:'',time:'',zone:'',...modified});
  }
  return result;
}

export function journeyRequestFits(Group: string, Expected: string, request: JourneyWrite) {
  return request.Journeys.length <= 50 && new TextEncoder().encode(JSON.stringify({Action:'journeys',Group,...request,Expected})).byteLength <= 64 * 1024;
}

export function journeyReadResult(request: JourneyWrite, page: Page): 'matched' | 'retry' | 'blocked' {
  const current = request.Journeys.map(j => page.People.find(p => p.Entry === j.Entry)?.Journey);
  if (current.every((j,i) => j && j.Entry === request.Journeys[i].Entry && sameJourney(j, request.Journeys[i]))) return 'matched';
  return page.Revision === request.Expected && current.every((j,i) => j?.Entry === request.Journeys[i].Entry && j.Revision === request.Journeys[i].Revision)
    ? 'retry' : 'blocked';
}

// A fresh operation may target only still-unregistered members after an explicit comparison.
export function remainingJourneyMembers(request: JourneyWrite, page: Page): Person[] {
  const rows = request.Journeys.map(j => page.People.find(p => p.Entry === j.Entry));
  if (rows.some(row => !row?.Journey || row.Journey.Entry !== row.Entry || !validId(row.Journey.Revision))) return [];
  const remaining = rows.filter((row): row is Person => !!row?.Journey && !row.Journey.Legs.length);
  return remaining.length < rows.length ? remaining : [];
}

// Resolve the wall time with the departure location's rules, including DST.
export function departureTime(leg: GroupLeg): {instant:number; offset:string} | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(leg.date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(leg.time) || !leg.zone.includes('/') || leg.zone.length > 64) return;
  const wall = leg.date + 'T' + leg.time;
  const naive = Date.parse(wall + ':00Z');
  if (!Number.isFinite(naive) || new Date(naive).toISOString().slice(0,16) !== wall) return;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {timeZone:leg.zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'});
    const asWall = (instant:number) => {
      const parts = Object.fromEntries(formatter.formatToParts(instant).map(p=>[p.type,p.value]));
      return Date.parse(parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute+':'+parts.second+'Z');
    };
    const offsets = new Set<number>();
    for (let hours=-48; hours<=48; hours+=12) {
      const instant=naive+hours*3600000;
      offsets.add(asWall(instant)-instant);
    }
    const matches=[...offsets].filter(offset=>asWall(naive-offset)===naive);
    // The wire format has no offset disambiguator for repeated local times.
    if (matches.length!==1) return;
    const offset=matches[0], minutes=Math.abs(offset)/60000;
    return {instant:naive-offset,offset:'UTC'+(offset<0?'−':'+')+String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(Math.floor(minutes%60)).padStart(2,'0')};
  } catch { return; }
}

export function validJourneyTimes(legs: GroupLeg[]): boolean {
  const times=legs.map(departureTime);
  if (times.some(t=>!t)) return false;
  if (legs.length!==2) return true;
  return times[legs.findIndex(l=>l.direction==='out')]!.instant < times[legs.findIndex(l=>l.direction==='back')]!.instant;
}

// Operations ValidFlight and ticketIDValid use Unicode rune counts and reject
// surrounding whitespace/control characters; the IANA zone bound is in bytes.
export function invalidFlightField(leg: GroupLeg): keyof GroupLeg | undefined {
  for (const field of ['flight','route'] as const) {
    const value=leg[field];
    if (!value || /^\p{White_Space}|\p{White_Space}$/u.test(value) || [...value].length>80 || /\p{Cc}/u.test(value)) return field;
  }
  for(const field of ['bookingCode','ticketNumber'] as const)
    if(leg[field] && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(leg[field]!))return field;
  if(new TextEncoder().encode(leg.zone).length>64 || !departureTime(leg))return 'zone';
}

import type {GroupLeg, Page, Person} from './overseas';

type Journey = NonNullable<Person['Journey']>;
export type JourneyWrite = {Expected: string; Operation: string; Journeys: Journey[]};
const fields: (keyof GroupLeg)[] = ['direction','flight','route','date','time','zone','bookingCode','ticketNumber'];

export function sameJourney(a: Journey, b: Journey) {
  return a.OneWay === b.OneWay && a.Legs.length === b.Legs.length && a.Legs.every(leg => {
    const other = b.Legs.find(l => l.direction === leg.direction);
    return !!other && fields.every(key => (leg[key] ?? '') === (other[key] ?? ''));
  });
}

export function journeyRequestFits(Group: string, Expected: string, request: JourneyWrite) {
  return request.Journeys.length <= 50 && new TextEncoder().encode(JSON.stringify({Action:'journeys',Group,...request,Expected})).byteLength <= 64 * 1024;
}

export function journeyReadResult(request: JourneyWrite, page: Page): 'matched' | 'retry' | 'blocked' {
  const current = request.Journeys.map(j => page.People.find(p => p.Entry === j.Entry)?.Journey);
  if (current.every((j,i) => j && sameJourney(j, request.Journeys[i]))) return 'matched';
  return page.Revision === request.Expected && current.every((j,i) => j?.Revision === request.Journeys[i].Revision)
    ? 'retry' : 'blocked';
}

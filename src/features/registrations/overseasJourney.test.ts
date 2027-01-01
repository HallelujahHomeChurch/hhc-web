import {expect, it} from 'vitest';
import {journeyReadResult, journeyRequestFits, sameJourney, type JourneyWrite} from './overseasJourney';
import type {Page} from './overseas';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const leg = {direction:'out' as const, flight:'JX725', route:'TPE-KUL', date:'2027-05-01', time:'12:00', zone:'Asia/Taipei'};
const trip = {Entry:id(1), Revision:id(2), Legs:[leg], OneWay:false};
const write: JourneyWrite = {Expected:id(3), Operation:id(4), Journeys:[trip]};
const page = (journeys: (typeof trip)[], revision = write.Expected) => ({Revision:revision, People:journeys.map(Journey=>({Entry:Journey.Entry,Journey}))}) as Page;

it('checks both trip mode and every passenger-specific field without requiring optional empty strings',()=>{
  expect(sameJourney(trip,{...trip,Legs:[{...leg,bookingCode:''}]})).toBe(true);
  expect(sameJourney(trip,{...trip,OneWay:true})).toBe(false);
  expect(sameJourney(trip,{...trip,Legs:[{...leg,ticketNumber:'SYNTHETIC'}]})).toBe(false);
});
it('requires fresh matching revisions to retry and recognizes only all selected matching trips',()=>{
  expect(journeyReadResult(write,page([{...trip,Legs:[]}]))).toBe('retry');
  expect(journeyReadResult(write,page([{...trip,Revision:id(5)}],id(6)))).toBe('matched');
  expect(journeyReadResult(write,page([{...trip,Legs:[{...leg,time:'03:00'}],Revision:id(5)}],id(6)))).toBe('blocked');
  expect(journeyReadResult(write,page([]))).toBe('blocked');
  expect(journeyReadResult(write,page([{...trip,Legs:[]}],id(6)))).toBe('blocked');
});
it('counts serialized UTF-8 bytes and enforces the server batch limit',()=>{
  const trips = Array.from({length:50},(_,i)=>({...trip,Entry:id(i+10)}));
  expect(journeyRequestFits(id(9),write.Expected,{...write,Journeys:trips})).toBe(true);
  expect(journeyRequestFits(id(9),write.Expected,{...write,Journeys:[...trips,trip]})).toBe(false);
  const large = trips.map(t=>({...t,Legs:[{...leg,flight:'航'.repeat(80),route:'線'.repeat(80),bookingCode:'"'.repeat(64),ticketNumber:'"'.repeat(64)}, {...leg,direction:'back' as const,flight:'航'.repeat(80),route:'線'.repeat(80)}]}));
  expect(journeyRequestFits(id(9),write.Expected,{...write,Journeys:large})).toBe(false);
});

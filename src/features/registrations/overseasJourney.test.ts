import {endpoints,joinRoute,reverseRoute,withRoute} from './flightRoute';
import {expect, it} from 'vitest';
import {journeyReadResult, journeyRequestFits, sameJourney, departureTime, validJourneyTimes, invalidFlightField, remainingJourneyMembers, type JourneyWrite} from './overseasJourney';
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

it('orders actual departure instants across date lines and rejects invalid or repeated wall times',()=>{
  const outbound={...leg,date:'2027-07-11',time:'01:00',zone:'Asia/Taipei'};
  const returning={...leg,direction:'back' as const,date:'2027-07-10',time:'14:00',zone:'America/Los_Angeles'};
  expect(departureTime(outbound)?.offset).toBe('UTC+08:00');
  expect(departureTime(returning)?.offset).toBe('UTC−07:00');
  expect(validJourneyTimes([outbound,returning])).toBe(true);
  expect(validJourneyTimes([outbound,{...returning,time:'09:00'}])).toBe(false);
  expect(departureTime({...leg,date:'2027-03-14',time:'02:30',zone:'America/New_York'})).toBeUndefined();
  expect(departureTime({...leg,date:'2027-11-07',time:'01:30',zone:'America/New_York'})).toBeUndefined();
  expect(departureTime({...leg,date:'2027-11-07',time:'03:30',zone:'America/New_York'})?.offset).toBe('UTC−05:00');
  expect(departureTime({...leg,date:'2027-02-30'})).toBeUndefined();
});
it('requires visible writable entries and returns only remaining unregistered people after a mixed read',()=>{
  const second={...trip,Entry:id(11),Revision:id(12)};
  const request={...write,Journeys:[trip,second]};
  const remaining={...second,Legs:[],Revision:id(13)};
  const changed=page([trip,remaining],id(14));
  expect(remainingJourneyMembers(request,changed).map(row=>row.Entry)).toEqual([second.Entry]);
  expect(remainingJourneyMembers(request,page([trip],id(14)))).toEqual([]);
  expect(remainingJourneyMembers(request,page([{...trip,Legs:[]},remaining],id(14)))).toEqual([]);
});

it('checks Operations field boundaries without changing entered text',()=>{
  for(const flight of [' JX725','JX725　','JX\u0001725','航'.repeat(81)])expect(invalidFlightField({...leg,flight})).toBe('flight');
  expect(invalidFlightField({...leg,flight:'航'.repeat(80),bookingCode:'ABC-123',ticketNumber:'1/234'})).toBeUndefined();
  expect(invalidFlightField({...leg,route:'TPE-KUL '})).toBe('route');
  expect(invalidFlightField({...leg,bookingCode:' ABC'})).toBe('bookingCode');
  expect(invalidFlightField({...leg,ticketNumber:'A'.repeat(65)})).toBe('ticketNumber');
});

it('reverses the route without copying booking details, dates or the departure zone',()=>{
  expect(reverseRoute(leg)).toBe('KUL-TPE');
  expect(endpoints('東京 → 吉隆坡')).toEqual(['東京','吉隆坡']);
  expect(endpoints('via HKG, then KUL')).toBeUndefined();
  expect(joinRoute('tpe','kul')).toBe('TPE-KUL');
  expect(withRoute(leg,'KUL-TPE').zone).toBe('Asia/Kuala_Lumpur');
  expect(withRoute(leg,'XYZ-TPE').zone).toBe('');
  expect(withRoute({...leg,zone:'Asia/Hong_Kong'},'KUL-TPE').zone).toBe('Asia/Hong_Kong');
});

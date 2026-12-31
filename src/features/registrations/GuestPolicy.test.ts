import {expect,it,vi} from 'vitest';
import {approval,guestReady} from './annual';
import {guestPolicy,invalidGuestAge,possibleGuests,selectType} from './GuestPolicy';
import {newGuest} from './GuestFields';
const revision=crypto.randomUUID(),typeId=crypto.randomUUID();
const adult={typeId, labels:{'zh-Hant':'家人'}, rule:'adultOnly' as const, maxPerEntry:1, enabled:true,sortOrder:1,remindMembership:true};
it('distinguishes old schedules, invalid policy, no intake and active types',()=>{
  expect(guestPolicy({}).types.map(t=>t.typeId)).toEqual(['child','elder']);
  expect(guestPolicy({guestPolicy:{revision,types:[]}}).types).toEqual([]);
  expect(guestPolicy({guestPolicy:{revision,types:[{...adult,rule:'unknown'}]}}).types).toEqual([]);
  expect(guestPolicy({guestPolicy:{revision,types:[adult]}}).types).toEqual([adult]);
});
it('counts existing, pending and unsent people, and clears proxy consent on category change',()=>{
  const guest={...newGuest(),...selectType(newGuest(),adult),emergencyContact:{name:'王',phone:'+886912345678'},registrationName:'王安',guest:{birthDate:'1980-01-01',gender:'female'}};
  expect(guestReady(guest)).toBe(false);
  expect(()=>approval(guest)).toThrow();
  const ready={...guest,proxyConfirmed:true,ticket:'pending' as const};
  expect(approval(ready)).toMatchObject({kind:'eventGuest',proxyConfirmed:true});
  expect(guestReady(ready)).toBe(true);
  expect(approval({...ready,...selectType(ready,guestPolicy({}).types[0]),ticket:'pending'})).not.toHaveProperty('proxyConfirmed');
  expect(possibleGuests([adult],[guest],[])).toEqual([]);
  expect(possibleGuests([adult],[],[{state:'append_pending',guestType:adult}])).toEqual([]);
  expect(possibleGuests([adult],[],[{state:'canceled',guestType:adult}])).toEqual([adult]);
});

it('uses a refreshed revision only for an equivalent, available selection', async ()=>{
  const {canRefresh}=await import('./GuestPolicy');
  const t={...adult,labels:{'zh-Hant':'更名'},remindMembership:false};
  const guest={...newGuest(),...selectType(newGuest(),adult)};
  expect(canRefresh([adult],[t],[guest],[])).toBe(true);
  expect(canRefresh([adult],[],[guest],[])).toBe(false);
  expect(canRefresh([adult],[{...t,rule:'ageBased'}],[guest],[])).toBe(false);
  expect(canRefresh([adult],[t],[guest],[{guestType:t,state:'active'}])).toBe(false);
});

it('checks an entered elder birthday at midnight in Taipei without requiring a saved birthday again', () => {
  const clock = vi.spyOn(Date, 'now');
  try {
    const elder = newGuest([guestPolicy({}).types[1]]);
    const entered = {...elder, guest: {birthDate: '2008-12-27'}};
    clock.mockReturnValue(Date.parse('2026-12-26T15:59:59Z'));
    expect(invalidGuestAge(entered)).toBe(true);
    expect(invalidGuestAge({...elder, local: false})).toBe(false);
    clock.mockReturnValue(Date.parse('2026-12-26T16:00:00Z'));
    expect(invalidGuestAge(entered)).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

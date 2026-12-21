import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';
import {useState} from 'react';
import {getMessages} from '@/i18n/messages';
import {GuestFields, newGuest} from './GuestFields';
import {approval, guestReady, type Person} from './annual';
import {basicChange, originalFields} from './basicChange';
import {emergencyValue} from './EmergencyFields';

const labels = getMessages('zh-Hant').registrations;
function Harness() {
  const [p, set] = useState<Person>(() => ({...newGuest(), ticket: 'independent',
    emergencyContact: {name: 'Demo', phone: '+61293744000'},
    guest: {familyName: 'Example', givenName: 'Test', birthDate: '2018-01-01', gender: 'female'}}));
  return <>
    <GuestFields value={p} labels={labels} remove={() => {}} change={patch => set({...p,...patch})} />
    <output>{guestReady(p) ? JSON.stringify(approval(p)) : 'incomplete'}</output>
  </>;
}

it('never guesses Taiwan midway through typing a Japanese guest number and forgets own contact on opt-out', () => {
  render(<Harness/>);
  const own = screen.getByRole('checkbox', {name: labels.party.own});
  fireEvent.click(own);
  fireEvent.change(screen.getByLabelText(labels.party.contact), {target:{value:'guest@example.invalid'}});
  const input = screen.getByLabelText(labels.profileFields.phone) as HTMLInputElement;
  for (const digit of '09012345678') fireEvent.change(input,{target:{value: input.value + digit}});
  expect(input).toHaveValue('09012345678');
  expect(screen.getByRole('status')).toHaveTextContent('incomplete');
  fireEvent.change(input,{target:{value:'+81 90 1234 5678'}});
  expect(JSON.parse(screen.getByRole('status').textContent!)).toMatchObject({
    guest: {mobile:'+819012345678'}, useApplicantContact:false,
  });
  fireEvent.click(own);
  const saved = JSON.parse(screen.getByRole('status').textContent!);
  expect(saved.useApplicantContact).toBe(true);
  expect(saved.guest).not.toHaveProperty('mobile');
  expect(saved.guest).not.toHaveProperty('email');
});

it('requires an explicit region for new local emergency numbers and preserves international landlines', () => {
  expect(emergencyValue({name:'Example',phone:'0223456789'})).toBeUndefined();
  expect(emergencyValue({name:'Example',phone:'+39 02 3661 8300'})).toEqual({name:'Example',phone:'+390236618300'});
});

it('preserves legacy unsplit names and never writes unrelated fields for phone-only corrections', () => {
  const source = {subjectId:'person',kind:'self' as const,name:'Legacy',identityLocked:true,
    basic:{familyName:'Legacy',givenName:'',mobile:'+886912345678',needs:'',gender:'other',birthDate:'2000-01-01'}};
  expect(basicChange(source,{...originalFields(source)!,mobile:'+819012345678'},'')).toEqual({
    contactOnly:true,basic:{mobile:'+819012345678'},
  });
});

it('does not invent a surname for explicit single names, including changes back to split form', () => {
  const source = {subjectId:'person',kind:'self' as const,name:'Multi Word',singleNameEnabled:true,
    basic:{familyName:'',givenName:'',singleName:'Multi Word',mobile:'+819012345678',needs:'',gender:'other',birthDate:'2000-01-01'}};
  const original = originalFields(source)!;
  expect(original.singleName).toBe('Multi Word');
  expect(basicChange(source, {...original, singleName:'New Name'},'')?.basic).toMatchObject({
    singleName:'New Name',familyName:'',givenName:'',
  });
  expect(basicChange(source, {...original,singleName:undefined,familyName:'Tan',givenName:'Wei Ming'},'')?.basic)
    .toMatchObject({singleName:'',familyName:'Tan',givenName:'Wei Ming'});
  expect(basicChange(source, {...original,mobile:'+60123456789'},'')).toEqual({
    contactOnly:true,basic:{mobile:'+60123456789'},
  });
});

it('accepts a single name only when explicitly provided and does not send placeholder names', () => {
  const p:Person = {...newGuest(), ticket:'overseas', emergencyContact:{name:'Test',phone:'+819012345678'},
    guest:{singleName:'Single',gender:'other',birthDate:'2019-01-01'}};
  expect(guestReady(p)).toBe(true);
  expect(approval(p).guest).toEqual(p.guest);
  expect(guestReady({...p,guest:{...p.guest,singleName:'  '}})).toBe(false);
  expect(guestReady({...p,guest:{...p.guest,familyName:'Conflicting'}})).toBe(false);
});

describe('existing annual registration snapshot', () => {
  const source = {
    subjectId: 'existing', kind: 'self' as const, name: '林安',
    registrationEmail: 'example@example.invalid',
    basic: {familyName: '林', givenName: '安', mobile: '+886900000000', needs: '素食',
      gender: 'female', birthDate: '1988-01-01'},
  };
  const before = originalFields(source)!;
  it('projects only the explicitly edited contact field and preserves empty vs unchanged', () => {
    expect(basicChange(source, before, source.basic.needs)).toBeUndefined();
    expect(basicChange(source, before, '')).toEqual({contactOnly: true, basic: {needs: ''}});
    expect(basicChange(source, {...before, mobile: '+819012345678'}, source.basic.needs))
      .toEqual({contactOnly: true, basic: {mobile: '+819012345678'}});
  });
  it('retains the original needs when the identity contract requires a complete record', () => {
    expect(basicChange(source, {...before, givenName: '安安'}, source.basic.needs))
      .toEqual({basic: {...source.basic, givenName: '安安'}});
    expect(source.basic.givenName).toBe('安');
  });
});

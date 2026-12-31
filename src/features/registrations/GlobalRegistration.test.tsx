import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';
import {useState} from 'react';
import {getMessages} from '@/i18n/messages';
import {GuestFields, newGuest} from './GuestFields';
import {approval, guestReady, type Person} from './annual';
import {basicIssue, basicChange, originalFields} from './basicChange';
import {eventSnapshot} from './participantChanges';
import {restoredName} from './registrationName';
import {emergencyValue} from './EmergencyFields';

const labels = getMessages('zh-Hant').registrations;
function Harness() {
  const [p, set] = useState<Person>(() => ({...newGuest(), ticket:'pending', independent: 'overseas',
    emergencyContact: {name: 'Demo', phone: '+61293744000'},
    registrationName: 'Example Test', guest: { birthDate: '2018-01-01', gender: 'female'}}));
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
    basic:{registrationName:'Legacy',mobile:'+886912345678',needs:'',gender:'other',birthDate:'2000-01-01'}};
  expect(basicChange(source,{...originalFields(source)!,mobile:'+819012345678'},'')).toEqual({
    contactOnly:true,basic:{mobile:'+819012345678'},
  });
});

it('keeps full names in a single field across scripts and isolates contact changes', () => {
  const source = {subjectId:'person',kind:'self' as const,name:'Multi Word',
    basic:{registrationName:'Multi Word',mobile:'+819012345678',needs:'',gender:'other',birthDate:'2000-01-01'}};
  const original = originalFields(source)!;
  expect(original.registrationName).toBe('Multi Word');
  for (const name of ['A', 'Tan Wei Ming', '王 小明', '山田太郎'])
    expect(basicChange(source, {...original, registrationName:name},'')?.basic)
      .toEqual({...source.basic, registrationName:name});
  expect(basicChange(source, {...original,mobile:'+60123456789'},'')).toEqual({
    contactOnly:true,basic:{mobile:'+60123456789'},
  });
});

it('keeps an unchanged long historical name when correcting a birthday but rejects a new long name', () => {
  const name='安'.repeat(201);
  const source={subjectId:'person',kind:'self' as const,name,
    basic:{registrationName:name,mobile:'+819012345678',needs:'',gender:'other',birthDate:'2000-01-01'}};
  const original=originalFields(source)!;
  const change=basicChange(source,{...original,birthDate:'2000-01-02'},'')!;
  expect(change.basic).toEqual({...source.basic,birthDate:'2000-01-02'});
  expect(basicIssue(change,labels,name)).toBeUndefined();
  const edited=basicChange(source,{...original,registrationName:'林'+name},'')!;
  expect(basicIssue(edited,labels,name)).toBe(labels.profileFields.name);
});

it('sends the event name only on the participant, even when guest demographics are present', () => {
  const p:Person = {...newGuest(), ticket:'pending', independent:'overseas', emergencyContact:{name:'Test',phone:'+819012345678'},
    registrationName:'Single',guest:{gender:'other',birthDate:'2019-01-01'}};
  expect(guestReady(p)).toBe(true);
  expect(approval(p).registrationName).toBe('Single');
  expect(approval(p).guest).toEqual(p.guest);
  expect(guestReady({...p,registrationName:'  '})).toBe(false);
  expect(()=>approval({...p,registrationName:''})).toThrow();
});

it('L13-9 keeps only event attributes from a transitional receipt', () => {
  const basic={registrationName:'Event name',gender:'other',birthDate:'2001-01-01',mobile:'+819012345678',needs:''};
  const transitional={subjectId:'person',kind:'self' as const,name:'Event name',registrationNameEnabled:true,
    basic:{...basic,familyName:'Not',givenName:'Retained'}};
  const snapshot=eventSnapshot(transitional);
  expect(snapshot.basic).toEqual(basic);
  expect(JSON.stringify(snapshot)).not.toMatch(/familyName|givenName|registrationNameEnabled/);
  expect(basicChange(snapshot,{...originalFields(snapshot)!,registrationName:'New name'},''))
    .toEqual({basic:{...basic,registrationName:'New name'}});
});

it('L13-9 reads historical draft names without overwriting a saved event name', () => {
  const source={registrationName:'林安'};
  expect(restoredName({familyName:'林',givenName:'安'},source)).toBe('林安');
  expect(restoredName({familyName:'林',givenName:'宇'},source)).toBe('林 宇');
  expect(restoredName({singleName:'星'},source)).toBe('星');
  expect(restoredName({registrationName:'A B',singleName:'舊'},source)).toBe('A B');
  expect(restoredName({registrationName:''},source)).toBe('');
  const latin = {registrationName:'John Smith'};
  expect(restoredName({singleName:'',familyName:'Smith',givenName:'John'},latin)).toBe('John Smith');
  expect(restoredName({familyName:'Smith',givenName:'Anna'},latin)).toBe('Smith Anna');
  expect(restoredName({registrationName:'Smith John',familyName:'Smith',givenName:'John'},latin)).toBe('Smith John');
  expect(restoredName({},source)).toBe('林安');
});

describe('existing annual registration snapshot', () => {
  const source = {
    subjectId: 'existing', kind: 'self' as const, name: '林安',
    registrationEmail: 'example@example.invalid',
    basic: {registrationName: '林安', mobile: '+886900000000', needs: '素食',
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
    expect(basicChange(source, {...before, registrationName: '林安安'}, source.basic.needs))
      .toEqual({basic: {...source.basic, registrationName: '林安安'}});
    expect(source.basic.registrationName).toBe('林安');
  });
});

it('rejects consecutive dots in the guest address and clears the error after correction', () => {
  render(<Harness/>);
  fireEvent.click(screen.getByRole('checkbox', {name:labels.party.own}));
  fireEvent.change(screen.getByLabelText(labels.profileFields.phone), {target:{value:'+819012345678'}});
  const email = screen.getByLabelText(labels.party.contact);
  fireEvent.change(email, {target:{value:'child..family@example.invalid'}});
  expect(email).not.toHaveAttribute('aria-invalid','true');
  expect(screen.queryByText(labels.invalidGuestEmail)).toBeNull();
  fireEvent.blur(email);
  expect(email).toHaveAttribute('aria-invalid','true');
  expect(screen.getByText(labels.invalidGuestEmail)).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('incomplete');
  fireEvent.change(email, {target:{value:'child.family+test@example.invalid'}});
  expect(screen.queryByText(labels.invalidGuestEmail)).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('child.family+test@example.invalid');
});

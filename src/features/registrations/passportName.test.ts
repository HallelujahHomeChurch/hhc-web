import {expect, it} from 'vitest';
import {complete, isPassportDocument, isPassportDraft, manualName, passportNameOf, passportWire} from './annual';

const saved = {
  passportFamilyName: ' DE LA CRUZ ', passportGivenName: ' YI-EN ', passportNumber: 'SYNTH',
  nationality: 'TW', issuingCountry: 'TW', passportExpiry: '2099-09-25',
};

it('reads six-field drafts and keeps trusted parts when editing other details', () => {
  expect(isPassportDocument(saved)).toBe(true);
  expect(passportNameOf(saved)).toBe('DE LA CRUZ YI-EN');
  expect(passportWire(saved)).toEqual({...saved, passportName: 'DE LA CRUZ YI-EN',
    passportFamilyName:'DE LA CRUZ', passportGivenName:'YI-EN'});
  expect(isPassportDocument({...saved, unknown: 'x'})).toBe(false);
});

it.each(['DE LA CRUZ,  YI-EN', 'しずか', 'X'.repeat(257)])('round-trips a complete original name without guessing its parts', name => {
  const changed = manualName(saved, ' ' + name + ' ');
  const result = passportWire(changed);
  expect(isPassportDocument(result)).toBe(true);
  expect(result).toEqual({...saved, passportName:name, passportFamilyName:'', passportGivenName:''});
  expect(passportNameOf(result)).toBe(name);
});

it('never sends partial or contradictory name data, controls or overlong text', () => {
  const conflict = {...saved, passportName: 'ORIGINAL'};
  expect(passportNameOf(conflict)).toBe('ORIGINAL');
  for (const value of [conflict, {...saved, passportGivenName:''},
    ...[' ', 'SAMPLE\n', 'A\uFFFE', 'A\uFFFF', 'A_X003c_', 'X'.repeat(258)].map(name => manualName(saved, name))]) {
    expect(complete(value)).toBe(false);
    expect(() => passportWire(value)).toThrow();
  }
});

it('allows partial old and new draft text without accepting photos or malformed values', () => {
  expect(isPassportDraft({passportGivenName:'SAMPLE'})).toBe(true);
  expect(isPassportDraft({passportName:'SAMPLE'})).toBe(true);
  for (const value of [null, [], {passportName:1}, {passportName:null}, {image:'SYNTH'}, {passportAlias:'OTHER'}])
    expect(isPassportDraft(value)).toBe(false);
});

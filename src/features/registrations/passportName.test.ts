import {expect, it} from 'vitest';
import {complete, isPassportDocument, isPassportDraft, passportNameOf, passportWire, samePassport} from './annual';

const saved = {
  passportFamilyName: ' DE LA CRUZ ', passportGivenName: ' YI-EN ', passportNumber: 'SYNTH',
  nationality: 'TW', issuingCountry: 'TW', passportExpiry: '2099-09-25',
};
const previousUnsplit = (passportUnsplitName: string) => ({
  ...saved, passportFamilyName:'', passportGivenName:'', passportUnsplitName,
});

it('reads six-field drafts and keeps trusted parts when editing other details', () => {
  expect(isPassportDocument(saved)).toBe(true);
  expect(passportNameOf(saved)).toBe('DE LA CRUZ YI-EN');
  const parts = {...saved, passportFamilyName:'DE LA CRUZ', passportGivenName:'YI-EN'};
  expect(passportWire(saved)).toEqual(parts);
  expect(passportWire({...saved, passportName: 'DE LA CRUZ YI-EN'})).toEqual(parts);
  expect(isPassportDocument({...saved, unknown: 'x'})).toBe(false);
});

it.each(['DE LA CRUZ,  YI-EN', 'しずか', 'X'.repeat(257)])('round-trips a complete original name without guessing its parts', name => {
  const changed = previousUnsplit(' ' + name + ' ');
  const result = passportWire(changed);
  expect(isPassportDocument(result)).toBe(true);
  expect(result).toEqual({...saved, passportUnsplitName:name, passportFamilyName:'', passportGivenName:''});
  expect(passportNameOf(result)).toBe(name);
});

it.each(['family','given'] as const)('seals an explicit blank %s only after accepting the input', blank => {
  const value={...saved, [blank==='family'?'passportFamilyName':'passportGivenName']:''};
  expect(() => passportWire(value)).toThrow();
  const confirmed=passportWire({...value, passportNameBlank:blank});
  expect(confirmed.passportNameBlank).toBe(blank);
  expect(confirmed).not.toHaveProperty('passportName');
  expect(samePassport(value,confirmed)).toBe(false);
});

it('accepts the full-name length under given names when the surname is confirmed blank', () => {
  const full = '𠮷'.repeat(257);
  const value = {...saved, passportFamilyName:'', passportGivenName:full, passportNameBlank:'family' as const};
  expect(passportWire(value)).toEqual(value);
  expect(complete({...value, passportGivenName:full+'X'})).toBe(false);
  expect(complete({...saved, passportGivenName:full})).toBe(false);
});

it('never sends partial or contradictory name data, controls or overlong text', () => {
  const conflict = {...saved, passportName: 'ORIGINAL'};
  expect(passportNameOf(conflict)).toBe('ORIGINAL');
  for (const value of [conflict, {...saved, passportGivenName:''},
    ...[' ', 'SAMPLE\n', 'A\uFFFE', 'A\uFFFF', 'A_X003c_', 'X'.repeat(258)].map(previousUnsplit)]) {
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

it('compares name components even when corrections render as the same full name', () => {
  const split = passportWire(saved);
  const full = passportNameOf(split);
  expect(samePassport(split, {...split, passportName: full})).toBe(true);
  expect(samePassport(previousUnsplit(full), split)).toBe(false);
  expect(samePassport({...split, passportFamilyName: 'DE LA', passportGivenName: 'CRUZ YI-EN'}, split)).toBe(false);
});

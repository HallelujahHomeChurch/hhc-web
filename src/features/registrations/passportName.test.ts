import {expect, it} from 'vitest';
import {complete, isPassportDocument, isPassportDraft, passportWire, readPassport, samePassport} from './annual';

const saved = {
  passportFamilyName: ' DE LA CRUZ ', passportGivenName: ' YI-EN ', passportNumber: 'SYNTH',
  nationality: 'TW', issuingCountry: 'TW', passportExpiry: '2099-09-25',
};
it('reads six-field drafts and keeps trusted parts when editing other details', () => {
  expect(isPassportDocument(saved)).toBe(true);
  const parts = {...saved, passportFamilyName:'DE LA CRUZ', passportGivenName:'YI-EN'};
  expect(passportWire(saved)).toEqual(parts);
  expect(isPassportDocument({...saved, unknown: 'x'})).toBe(false);
});

it.each(['passportName', 'passportUnsplitName'])('ignores %s in server responses and requires new name fields', key => {
  const emptyNames = {...saved, passportFamilyName:'', passportGivenName:''};
  const response = {...emptyNames, [key]:'ORIGINAL NAME'};
  expect(isPassportDraft(response)).toBe(false);
  const passport = readPassport(response);
  expect(passport).toEqual(emptyNames);
  expect(complete(passport)).toBe(false);
  expect(() => passportWire(passport)).toThrow();
  expect(readPassport({...saved, [key]:'ORIGINAL NAME'})).toEqual(saved);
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

it('never sends partial name data, controls or overlong text', () => {
  for (const passportGivenName of [' ', 'SAMPLE\n', 'A\uFFFE', 'A\uFFFF', 'A_X003c_', 'X'.repeat(129)]) {
    const value = {...saved, passportGivenName};
    expect(complete(value)).toBe(false);
    expect(() => passportWire(value)).toThrow();
  }
});

it('allows partial name drafts without accepting photos or malformed values', () => {
  expect(isPassportDraft({passportGivenName:'SAMPLE'})).toBe(true);
  for (const value of [null, [], {passportGivenName:1}, {passportFamilyName:null}, {image:'SYNTH'}, {passportAlias:1}])
    expect(isPassportDraft(value)).toBe(false);
});

it('compares name components even when corrections render as the same full name', () => {
  const split = passportWire(saved);
  expect(samePassport(saved, split)).toBe(true);
  expect(samePassport({...split, passportFamilyName: 'DE LA', passportGivenName: 'CRUZ YI-EN'}, split)).toBe(false);
});

it('keeps the optional event passport alias through draft, read and wire without replacing the formal name', () => {
  const value = {...saved, passportAlias: ' ANN LIN '};
  expect(isPassportDraft(value)).toBe(true);
  const wire = passportWire(value);
  expect(wire).toMatchObject({passportFamilyName:'DE LA CRUZ', passportGivenName:'YI-EN', passportAlias:'ANN LIN'});
  expect(readPassport(wire)).toEqual(wire);
  expect(samePassport(wire, saved)).toBe(false);
  expect(passportWire({...saved, passportAlias:' '})).not.toHaveProperty('passportAlias');
  expect(complete({...saved, passportAlias:'A\nB'})).toBe(false);
  expect(complete({...saved, passportAlias:'X'.repeat(129)})).toBe(false);
});

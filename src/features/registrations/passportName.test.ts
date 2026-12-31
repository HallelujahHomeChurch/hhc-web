import {expect, it} from 'vitest';
import {completePassportInput, completeCurrentSplitPassport, passportNeedsRenewal, isPassportDocument, isPassportDraft, passportWire, readPassport, samePassport} from './passport';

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
  expect(completePassportInput(passport)).toBe(false);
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
  expect(completePassportInput({...value, passportGivenName:full+'X'})).toBe(false);
  expect(completePassportInput({...saved, passportGivenName:full})).toBe(false);
});

it('never sends partial name data, controls or overlong text', () => {
  for (const passportGivenName of [' ', 'SAMPLE\n', 'A\uFFFE', 'A\uFFFF', 'A_X003c_', 'X'.repeat(129)]) {
    const value = {...saved, passportGivenName};
    expect(completePassportInput(value)).toBe(false);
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
  expect(completePassportInput({...saved, passportAlias:'A\nB'})).toBe(false);
  expect(completePassportInput({...saved, passportAlias:'X'.repeat(129)})).toBe(false);
});

it('separates registration input from passport renewal and rejects malformed dates', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  const past = {...saved, passportExpiry: '2000-01-01'};
  expect(completePassportInput(past)).toBe(true);
  expect(passportWire(past).passportExpiry).toBe('2000-01-01');
  expect(completeCurrentSplitPassport(past)).toBe(false);
  expect(passportNeedsRenewal(past, '2027-10-03', now)).toBe(true);
  expect(passportNeedsRenewal({...saved, passportExpiry: '2027-10-02'}, '2027-10-03', now)).toBe(true);
  expect(passportNeedsRenewal({...saved, passportExpiry: '2027-10-03'}, '2027-10-03', now)).toBe(false);
  for (const expiry of ['', '0000-01-01', '2027-02-29', '2027-04-31']) {
    const invalid = {...saved, passportExpiry: expiry};
    expect(completePassportInput(invalid)).toBe(false);
    expect(() => passportWire(invalid)).toThrow();
  }
});

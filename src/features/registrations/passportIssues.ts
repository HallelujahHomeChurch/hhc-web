import type {Labels} from './PassportFields';

export function onlyPassportPhotoMissing(missing?: string[]) {
  return missing?.length === 1 && missing[0] === 'passportPhoto';
}

export function passportReasons(t: Labels, missing?: string[]) {
  const reasons: Record<string,string> = {
    passportName: `${t.passportFamilyName} / ${t.passportGivenName}`, passportNumber:t.passportNumber,
    issuingCountry:t.issuingCountry, nationality:t.nationality, passportExpiry:t.passportExpiry,
    shortValidity:t.passportValidity, passportPhoto:t.passportPhotoRequired,
  };
  return Array.isArray(missing) ? missing.filter(key=>Object.hasOwn(reasons,key)).map(key=>reasons[key]) : [];
}

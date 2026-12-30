import type {Labels} from './PassportFields';

export function onlyPassportPhotoMissing(missing?: string[]) {
  return missing?.length === 1 && missing[0] === 'passportPhoto';
}

export function needsPassportRenewal(missing?: string[]) {
  return !!missing?.length && missing.some(key => key === 'passportExpiry' || key === 'shortValidity') &&
    missing.every(key => key === 'passportExpiry' || key === 'shortValidity' || key === 'passportPhoto');
}

export function passportReasons(t: Labels, missing?: string[]) {
  const reasons: Record<string,string> = {
    passportName: `${t.passportFamilyName} / ${t.passportGivenName}`, passportAlias:t.passportAlias, passportNumber:t.passportNumber,
    issuingCountry:t.issuingCountry, nationality:t.nationality, passportExpiry:t.passportExpiry,
    shortValidity:t.passportValidity, passportPhoto:t.passportPhotoRequired,
  };
  return Array.isArray(missing) ? missing.filter(key=>Object.hasOwn(reasons,key)).map(key=>reasons[key]) : [];
}

export function photoSupplementReason(t: Labels, reason?: string, expired?: boolean) {
  if (expired || reason === 'deadline') return t.passportClosed;
  if (reason === 'issuedVersionUnverified') return t.photoVersionUnverified;
  if (reason === 'attachmentNeedsReview') return t.photoAttachmentNeedsReview;
  if (reason === 'documentUnverified') return t.photoNeedsDocument;
  return t.photoSupplementRestricted;
}

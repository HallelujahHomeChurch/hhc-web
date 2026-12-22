// Account counts Unicode code points, not UTF-16 units. Do not truncate
// a pasted name or infer how it should be split from the browser locale.
export function validRegistrationName(value: string, original?: string) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return !!text && (Array.from(text).length <= 200 || value === original) && !/(?![\u200c\u200d])[\p{Cc}\p{Cf}]/u.test(value);
}

// Read old encrypted drafts once. Never carry these keys into the editor,
// a subsequent draft or an authorization. Preserve order and internal spaces.
type DraftName = {registrationName?: string; singleName?: string; familyName?: string; givenName?: string};
export function restoredName(value: object, source: {registrationName: string}) {
  const saved = value as DraftName;
  if (typeof saved.registrationName === 'string') return saved.registrationName;
  if (!saved.singleName && !saved.familyName && !saved.givenName) return source.registrationName;
  if (typeof saved.singleName === 'string' && saved.singleName.trim()) return saved.singleName;
  const parts = [saved.familyName, saved.givenName].filter(part => typeof part === 'string' && part);
  // A contact-only draft must preserve the authorized display order.
  if (parts.length === 2 && [parts.join(''), parts[1] + ' ' + parts[0]].includes(source.registrationName))
    return source.registrationName;
  return parts.join(' ');
}

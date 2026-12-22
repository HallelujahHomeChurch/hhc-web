// Account counts Unicode code points, not UTF-16 units. Do not truncate
// a pasted name or infer how it should be split from the browser locale.
export function validRegistrationName(value: string) {
  const text = value.trim();
  return !!text && Array.from(text).length <= 200 && !/(?![\u200c\u200d])[\p{Cc}\p{Cf}]/u.test(value);
}

type DraftName = {registrationName?:string;singleName?:string;familyName?:string;givenName?:string};

// A legacy draft may contain an explicitly edited name. Preserve the visible
// spelling and order of that input, but prefer Account's prefill for unedited names.
export function restoredName(saved: DraftName, source: DraftName) {
  if (saved.registrationName !== undefined) return saved.registrationName;
  if (saved.singleName === source.singleName && saved.familyName === source.familyName && saved.givenName === source.givenName)
    return source.registrationName ?? '';
  return saved.singleName ?? [saved.familyName,saved.givenName].filter(Boolean).join(' ');
}

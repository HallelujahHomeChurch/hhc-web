import {validId} from './annual';
import type {memberClient} from './memberClient';

type MemberClient = ReturnType<typeof memberClient>;
export type RegistrationCompanions = Awaited<ReturnType<MemberClient['myRegistrationCompanions']>>;
export type RegistrationPreferences = Awaited<ReturnType<MemberClient['myRegistrationPreferences']>>;
export type MyRegistrationPage = Awaited<ReturnType<MemberClient['queryMyRegistrations']>>;
export type Entry = MyRegistrationPage['rows'][number];

export type CompanionAction =
  | {action: 'query' | 'invite' | 'revoke' | 'leave' | 'clear'}
  | {action: 'join'; code: string}
  | {action: 'choose'; personId: string};

export const invitationCode = /^[A-Z2-7]{16}$/;

// Never render a secret on a read, a stale receipt, or a one-sided match as mutual.
export function validCompanions(
  group: RegistrationCompanions,
  command: CompanionAction,
  previous: string | undefined,
  endsAt: string,
) {
  const {enabled, joined, automatic, revision, rows, expiresAt, code} = group;
  if (
    typeof enabled !== 'boolean' ||
    typeof joined !== 'boolean' ||
    !Array.isArray(rows) ||
    (automatic !== undefined && typeof automatic !== 'boolean') ||
    (automatic && (!joined || expiresAt !== undefined || code !== undefined)) ||
    ((joined || revision !== undefined) && !validId(revision)) ||
    (!joined && (rows.length || expiresAt !== undefined)) ||
    (expiresAt !== undefined &&
      !(
        typeof expiresAt === 'string' &&
        Date.parse(expiresAt) > Date.now() &&
        Date.parse(expiresAt) <= Date.parse(endsAt) &&
        Date.parse(expiresAt) - Date.now() < 2 ** 31
      )) ||
    (command.action !== 'invite' && code !== undefined) ||
    (command.action !== 'query' &&
      (!revision || revision === previous || joined !== (command.action !== 'leave')))
  )
    return false;

  if (
    new Set(rows.map((row) => row.personId)).size !== rows.length ||
    new Set(rows.map((row) => row.label)).size !== rows.length ||
    rows.some(
      (row) =>
        !validId(row.personId) ||
        row.label !== '報名 ' + row.personId.slice(0, 8).toUpperCase() ||
        typeof row.selected !== 'boolean' ||
        typeof row.mutual !== 'boolean' ||
        (row.selected && !enabled) ||
        (row.mutual && !row.selected),
    )
  )
    return false;
  const selected = rows.filter((row) => row.selected);
  if (selected.length > 1) return false;
  switch (command.action) {
    case 'invite':
      return !!expiresAt && typeof code === 'string' && invitationCode.test(code);
    case 'revoke':
      return !expiresAt;
    case 'choose':
      return selected[0]?.personId === command.personId;
    case 'clear':
      return !selected.length;
    case 'join':
      return rows.length > 0 && !expiresAt && !selected.length;
    default:
      return true;
  }
}

// Only server-issued aliases identify people. Array order must match the subject order.
function windowLabels(entry: Entry, labels: string[]) {
  const prefix = '報名 ' + entry.entryId.slice(0, 8).toUpperCase();
  return (
    labels.length > 0 &&
    labels.length <= 100 &&
    labels.every((label, i) => label === (labels.length === 1 ? prefix : prefix + ' · ' + (i + 1)))
  );
}

export function participantLabels(entry: Entry) {
  const {subjects, labels} = entry;
  if (
    !Array.isArray(labels) ||
    labels.length !== subjects.length ||
    new Set(subjects).size !== subjects.length ||
    new Set(labels).size !== labels.length ||
    (!windowLabels(entry, labels) &&
      subjects.some((_, i) => typeof labels[i] !== 'string' || !/^報名 [A-F0-9]{8}$/.test(labels[i])))
  )
    return undefined;
  return labels;
}

// Operations omits windowKind on unscheduled legacy entries. A missing field on a
// known window must never opt newer registrations into the legacy actions.
export function windowKind(entry: Entry) {
  if (!('windowKind' in entry)) return undefined;
  if (entry.windowKind === 'annual' || entry.windowKind === 'general') return entry.windowKind;
  throw Error();
}

export type PreferenceChange =
  | {action: 'ticket'; ticket: 'self' | 'group'}
  | {action: 'withdraw'}
  | {action: 'reminders'; allow: boolean; email?: boolean};

export function validPreferences(
  preferences: RegistrationPreferences,
  setting: PreferenceChange | {action: 'query'},
  revision?: string,
) {
  const writing = setting.action !== 'query';
  const {
    travel,
    reminders,
    email,
    emailAvailable,
    latestReminder,
    ticket,
    pending,
    revision: next,
  } = preferences;
  if (
    typeof travel !== 'boolean' ||
    typeof reminders !== 'boolean' ||
    [email, emailAvailable].some((value) => value !== undefined && typeof value !== 'boolean') ||
    (email && !reminders) ||
    (latestReminder !== undefined &&
      (!reminders ||
        typeof latestReminder !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(latestReminder) ||
        !Number.isFinite(Date.parse(latestReminder)))) ||
    (next !== undefined && !validId(next)) ||
    ((writing || pending || ticket || reminders) && !next) ||
    (writing && next === revision) ||
    [pending, ticket].some(
      (value) => value !== undefined && (!travel || !['self', 'group'].includes(value)),
    ) ||
    (setting.action === 'reminders' && (setting.allow !== reminders || !!setting.email !== !!email)) ||
    (setting.action === 'ticket' && pending !== setting.ticket) ||
    (setting.action === 'withdraw' && pending)
  )
    return false;
  return true;
}

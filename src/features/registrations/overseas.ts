import {validId} from './registrationId';
export type Basic = {
  registrationName: string;
  gender: string;
  birthDate: string;
  mobile: string;
  needs: string;
};
type PassportWindow = {PassportUntil?: string; EditPassport?: boolean};
export type GroupLeg = {
  direction: 'out' | 'back';
  flight: string; route: string; date: string; time: string; zone: string;
  bookingCode?: string; ticketNumber?: string;
};
export type Person = PassportWindow & {
  Revision?: string;
  TicketProgress?: import('./participantChanges').TicketProgress;
  CanEditEmergency?: boolean;
  CanEditActivity?: boolean;
  IdentityLockReason?: string;
  Journey?: {Entry: string; Revision: string; Legs: GroupLeg[]; OneWay: boolean};
  PhotoProvided?:boolean;
  CanSupplementPhoto?: boolean;
  SupplementPassportVersion?: string;
  PhotoSupplementBlockedReason?: string;
  CareReview?: boolean;
  CareRequired?: boolean;
  CarePending?: boolean;
  CanConfirmCare?: boolean;
  CaregiverEntries?: string[];
  Entry: string;
  Room: string;
  Guardian: string;
  Adult: boolean;
  First: boolean;
  Provided: boolean;
  PassportStatus?: 'provided'|'missing'|'overdue'|'unverified';
  PassportMissing?: string[];
  Locked: boolean;
  IdentityLocked: boolean;
  Basic: Basic;
  Emergency: {name: string; phone: string};
};
export type Page = PassportWindow & {
  ReadRevision?: string;
  MinimumPassportExpiry?: string;
  PhotoEnabled?: boolean;
  PhotoRequired?: boolean;
  Label: string;
  Revision: string;
  BasicUntil: string;
  ActivityUntil: string;
  Expires: string;
  Create: boolean;
  EditBasic: boolean;
  EditActivity: boolean;
  EditStay: boolean;
  People: Person[];
};
export const fullName = (p: Person) => p.Basic.registrationName;
export const requiresCare = (p: Person) => p.CareRequired ?? !p.Adult;
export const independentRoomMember = (p: Person) => !requiresCare(p) && !validId(p.Guardian);
export function frozenRooms(people: Person[]) {
  return new Set(people.filter(p => validId(p.Room) && (p.Locked || p.CarePending)).map(p => p.Room));
}
export function availableNewGuardian(p: Person, canGroup = false, frozen = new Set<string>()) {
  return independentRoomMember(p) && !p.CarePending && !p.Locked &&
    (!validId(p.Room) || canGroup && !frozen.has(p.Room));
}
export function minor(day: string, now = Date.now()) {
  if (!day) return false;
  const birthday = new Date(day);
  birthday.setUTCFullYear(birthday.getUTCFullYear() + 18);
  return birthday.getTime() > now + 8 * 3600000;
}
export function roomNumbers(people: Person[]) {
  const ids = [...new Set(people.filter((p) => validId(p.Room)).map((p) => p.Room))];
  return Object.fromEntries(people.map((p) => [p.Entry, ids.indexOf(p.Room) + 1]));
}
export function partition(people: Person[], choices: Record<string, number>) {
  const groups = new Map<number, string[]>([[0, []]]);
  const frozen = frozenRooms(people);
  for (const p of people) {
    if (p.Locked || frozen.has(p.Room)) continue;
    const n = p.CarePending ? 0 : choices[validId(p.Guardian) ? p.Guardian : p.Entry];
    if (n === undefined) throw Error();
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n)!.push(p.Entry);
  }
  const office = groups.get(0)!;
  const shared: string[][] = [];
  for (const [n, ids] of groups)
    if (n) {
      if (ids.length < 2) office.push(...ids);
      else shared.push(ids);
    }
  return [office, ...shared];
}

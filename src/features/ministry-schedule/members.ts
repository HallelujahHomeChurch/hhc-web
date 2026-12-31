import {shift} from './mock';

export type MembershipPeriod = {churchId: string; from: string; until?: string};
export type MockMember = {
  memberId: string;
  name: string;
  group?: string;
  // Only the last three digits are retained by this mock.
  phoneLast3?: string;
  shortCode?: string;
  periods: MembershipPeriod[];
  // Records at or after this time are complete. Omitted means complete history.
  historyKnownSince?: string;
};
export type MembershipResult = 'eligible' | 'ineligible' | 'unknown';
export type CandidatePermissions = {group: boolean; phoneLast3: boolean; shortCode: boolean};
export type Candidate = {
  memberId: string;
  name: string;
  group?: string;
  phoneLast3?: string;
  shortCode?: string;
  eligibility: MembershipResult;
  selectable: boolean;
  reason?: string;
};

export const TAIPEI_CHURCH = 'taipei';

// Times use Taipei local ISO strings; periods are [from, until).
export function membershipAt(member: MockMember, at: string, churchId = TAIPEI_CHURCH): MembershipResult {
  if (member.periods.some(period => period.churchId === churchId && period.from <= at && (!period.until || at < period.until))) {
    return 'eligible';
  }
  return member.historyKnownSince && at < member.historyKnownSince ? 'unknown' : 'ineligible';
}

export function membershipDuring(member: MockMember, from: string, until: string, churchId = TAIPEI_CHURCH): MembershipResult {
  if (until <= from) return 'ineligible';
  if (member.periods.some(period => period.churchId === churchId && period.from < until && (!period.until || period.until > from))) {
    return 'eligible';
  }
  return member.historyKnownSince && from < member.historyKnownSince ? 'unknown' : 'ineligible';
}

// Candidate projections never contain the full phone, email or unauthorized fields.
// A collision only disables the candidates whose visible identifiers remain ambiguous.
export function candidatesAt(members: MockMember[], at: string, query: string, permissions: CandidatePermissions): Candidate[] {
  const visible = members.filter(member => member.name.includes(query.trim())).map(member => ({
    member,
    eligibility: membershipAt(member, at),
    group: permissions.group ? member.group : undefined
  })).filter(row => row.eligibility !== 'ineligible');
  return visible.map(row => {
    const peers = visible.filter(other => other.member.name === row.member.name && other.group === row.group);
    let phoneLast3: string | undefined;
    let shortCode: string | undefined;
    let distinguishable = true;
    if (peers.length > 1) {
      const suffix = permissions.phoneLast3 ? row.member.phoneLast3 : undefined;
      if (suffix && peers.filter(other => other.member.phoneLast3 === suffix).length === 1) {
        phoneLast3 = suffix;
      } else {
        const code = permissions.shortCode ? row.member.shortCode : undefined;
        if (code && peers.filter(other => other.member.shortCode === code).length === 1) shortCode = code;
        else distinguishable = false;
      }
    }
    const selectable = row.eligibility === 'eligible' && distinguishable;
    return {memberId: row.member.memberId, name: row.member.name,
      ...(row.group ? {group: row.group} : {}), ...(phoneLast3 ? {phoneLast3} : {}),
      ...(shortCode ? {shortCode} : {}), eligibility: row.eligibility, selectable,
      ...(row.eligibility === 'unknown' ? {reason:'無法確認該場次的歷史資格，請先確認相關資料。'} :
        !distinguishable ? {reason:'無法安全區分同名會員，請先確認辨識資料。'} : {})};
  });
}

export function createMockMembers(today: string): MockMember[] {
  const start = '2020-01-01T00:00';
  const departed = shift(today,-2) + 'T00:00';
  const names = ['陳以恩','林信宏','周文傑','黃詩涵','李欣怡','林美惠','許恩慈',
    '張以諾','王俊翔','林雅婷','李柏翰','吳恩典','陳安平'];
  return [
    ...names.map((name,index): MockMember => ({memberId:'member-'+(index+1), name,
      group: index % 2 ? '恩典小組' : '盼望小組', shortCode:'M'+String(index+1).padStart(3,'0'),
      periods:[{churchId:TAIPEI_CHURCH,from:start,...(name==='李柏翰' ? {until:departed} : {})}],
      ...(name==='王俊翔' ? {historyKnownSince:shift(today,-7)+'T00:00', periods:[{churchId:TAIPEI_CHURCH,from:shift(today,-7)+'T00:00'}]} : {})})),
    {memberId:'same-1',name:'王小明',group:'恩典小組',phoneLast3:'123',shortCode:'D101',periods:[{churchId:TAIPEI_CHURCH,from:start}]},
    {memberId:'same-2',name:'王小明',group:'恩典小組',phoneLast3:'456',shortCode:'D102',periods:[{churchId:TAIPEI_CHURCH,from:start}]},
    {memberId:'same-3',name:'王小明',group:'盼望小組',shortCode:'D103',periods:[{churchId:TAIPEI_CHURCH,from:start}]},
    {memberId:'other-church',name:'陳外區',group:'外區小組',shortCode:'O001',periods:[{churchId:'other',from:start}]}
  ];
}

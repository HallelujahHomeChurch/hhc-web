import {definitions, meetingIndex, member, myRole, named, published, schedule, shift, tasks, weekday, type Catalog, type Schedule, type Servant} from './mock';
import {createMockMembers, membershipAt, type MockMember} from './members';

export type Period = {start: string; end: string};
export type Block = Period & {id: string; name: string; memberId?: string};
export type Session = {base: Schedule; live?: Schedule; draft?: Schedule};
export type Plan = {
  catalog?:Catalog;
  // Freeze example publications at the initial preview week, even after time passes.
  seedThrough?: string;
  members?: MockMember[];
  blocks: Block[];
  live: Record<string, Schedule>;
  drafts: Record<string, Schedule | null>;
  reasons: Record<string, Record<string, string>>;
  history: {time: string; label: string; recipients: string[]; changes: string[];
    before?: Schedule; after?: Schedule; reasons?: Record<string, string>}[];
};
export const candidates = [member, '林信宏', '周文傑', '黃詩涵', '李欣怡', '林美惠', '許恩慈',
  '張以諾', '王俊翔', '林雅婷', '李柏翰', '吳恩典'];
export const statuses = ['尚未排班', '草稿', '已發布', '有待發布變更', '已發布（無崗位）'];
export const monday = (day: string) => shift(day, -((weekday(day) + 6) % 7));
export const seedEnd = (day: string) => shift(monday(day), 6);
export const dateText = (day: string) => day.slice(5, 10).replace('-', '/') + '（' + '日一二三四五六'[weekday(day.slice(0,10))] + '）';
export const stamp = (time: string) => time.slice(0, 16).replace('T', ' ').replaceAll('-', '/');
export const spanText = ({start,end}: Period) => stamp(start) + ' – ' + (start.slice(0,10) === end.slice(0,10) ? end.slice(11,16) : stamp(end));
export const bounds = ({occurrence}: Schedule) => ({start: occurrence.startsAt.slice(0,16), end: occurrence.endsAt.slice(0,16)});
export const overlaps = (a: Period, b: Period) => a.start < b.end && b.start < a.end;
export const idOf = (item: Schedule) => item.occurrence.occurrenceId;
export const status = ({draft,live}: Session) => draft ? live ? statuses[3] : statuses[1]
  : live ? live.positions.length ? statuses[2] : statuses[4] : statuses[0];

export function initialPlan(today: string): Plan {
  const sunday = shift(monday(today), 6);
  const next = shift(today, 3);
  const past = shift(today, -7);
  return {seedThrough:seedEnd(today), members:createMockMembers(today), live: {}, drafts: {}, reasons: {}, history: [], blocks: [
    {id:'sample-1', name:member, start:next+'T15:00', end:next+'T18:00'},
    {id:'sample-2', name:member, start:past+'T09:00', end:past+'T12:00'},
    {id:'sample-3', name:'林雅婷', start:sunday+'T09:00', end:sunday+'T12:30'},
    {id:'sample-4', name:'李柏翰', start:shift(sunday,-1)+'T08:00', end:shift(sunday,-1)+'T17:30'}
  ]};
}

export function validateBlock(block: Block, blocks: Block[], now: string) {
  const original = blocks.find(b => b.id === block.id);
  if (original && original.end <= now) return '這個時段已結束，無法修改。';
  if (!block.start || !block.end || block.end <= block.start) return '結束時間須晚於開始時間。';
  if (original && original.start <= now) {
    if (block.start !== original.start || block.end < now) return '時段已開始，只能將結束時間設為現在或之後。';
  } else if (block.start < now) return '開始時間不能早於現在。';
  const other = blocks.find(b => b.id !== block.id &&
    (b.memberId && block.memberId ? b.memberId===block.memberId : b.name===block.name) && overlaps(b, block));
  if (other) return '與 ' + spanText(other) + ' 重疊，請修改時間。';
}

export function withdraw(block: Block, now: string) {
  if (block.end <= now) return block;
  return block.start <= now ? {...block, end: now} : null;
}

export function weekSessions(first: string, plan: Plan, today: string): Session[] {
  const last = shift(first, 6);
  const months = new Set([first.slice(0,7),last.slice(0,7)]);
  const live = [...months].flatMap(m => published(m, 'list', false, today, plan.live,plan.catalog,plan.seedThrough))
    .filter(item => idOf(item).slice(0,10) >= first && idOf(item).slice(0,10) <= last);
  const sessions = new Map<string, Session>();
  for (const item of live) sessions.set(idOf(item), {base: item, live: item});
  // Meetings recur, but their assignments do not. Build unassigned occurrences
  // independently from the finite set of seeded published schedules.
  for (let day = first; day <= last; day = shift(day, 1)) {
    const examples: Schedule[] = [];
    if (weekday(day) === 0) {
      examples.push(schedule(day,0,'10:00','12:00',[]));
      if (Math.ceil(Number(day.slice(-2))/7) % 2) examples.push(schedule(day,1,'14:00','16:00',[]));
    }
    if (weekday(day) === 3) examples.push(schedule(day,2,'19:30','21:00',[]));
    if (weekday(day) === 5) examples.push(schedule(day,5,'19:30','21:00',[]));
    if (weekday(day) === 6) {
      if (Math.ceil(Number(day.slice(-2))/7) === 2) examples.push(schedule(day,4,'09:00','10:00',[]));
      examples.push(schedule(day,6,'09:30','11:30',[]));
    }
    if (day.endsWith('12-31')) examples.push(schedule(day,3,'22:00','01:00',[]));
    for (const base of examples) {
      if (sessions.has(idOf(base))) continue;
      const isSampleDraft = base.occurrence.meetingName === '小組聚會' && first === monday(plan.seedThrough ?? today);
      const draft = isSampleDraft ? schedule(day,5,'19:30','21:00', [['主領','周文傑'], ['招待','許恩慈']]) : undefined;
      sessions.set(idOf(base), {base, draft});
    }
  }
  for (const [id, row] of sessions) {
    if (Object.hasOwn(plan.drafts, id)) row.draft = plan.drafts[id] ?? undefined;
    if (row.draft) row.draft = named(row.draft,plan.catalog);
  }
  return [...sessions.values()].sort((a,b) => bounds(a.base).start.localeCompare(bounds(b.base).start));
}

export function roster(item?: Schedule) {
  return item?.positions.map(p => [p.name, ...p.servants.map(person =>
    person.status === 'assigned' ? person.displayName : '-')]) ?? [];
}

export function arrange(item: Schedule, rows: string[][]): Schedule {
  const {occurrence} = item;
  const meeting = Number(occurrence.occurrenceId.split('-').at(-1));
  const {positions} = schedule(occurrence.startsAt.slice(0,10), meeting, '', '', rows);
  // A masked former/deleted member must stay masked when another role is edited.
  // The display placeholder is not a new member assignment.
  for (const position of positions) {
    const old = item.positions.find(p => p.name === position.name);
    const masked = old?.servants.filter(person => person.status !== 'assigned') ?? [];
    let index = 0;
    position.servants = position.servants.map(person =>
      person.status === 'to_be_rearranged' ? masked[index++] ?? person : person);
  }
  return {occurrence, positions};
}

export type PersonRow = {role: string; people: Servant[]};
export function personRows(item?: Schedule): PersonRow[] {
  return item?.positions.map(position => ({role:position.name, people:position.servants.map(person=>({...person}))})) ?? [];
}
export function arrangePeople(item: Schedule, rows: PersonRow[]): Schedule {
  const result = arrange(item,rows.map(row=>[row.role]));
  result.positions.forEach((position,index)=>{position.servants=rows[index].people.map(person=>({...person}));});
  return result;
}
export function membersFor(plan: Plan, today: string): MockMember[] {
  // Older browser-local plans have no fixture. Use their frozen seed week so
  // simulated departure dates don't drift with each refresh.
  return plan.members ?? createMockMembers(plan.seedThrough ?? today);
}
export function personId(person: Servant, members: MockMember[]): string | undefined {
  if (person.status !== 'assigned') return undefined;
  if (person.memberId) return person.memberId;
  const matches = members.filter(member=>member.name===person.displayName);
  return matches.length===1 ? matches[0].memberId : undefined;
}
export function assignments(item?: Schedule, members: MockMember[] = createMockMembers('2026-12-24')) {
  return item?.positions.flatMap(position => position.servants.map(person => {
    const name = person.status === 'assigned' ? person.displayName : '-';
    const memberId = personId(person,members);
    const duplicateName = members.filter(member=>member.name===name).length > 1;
    return {role:position.name, name, memberId, key:position.name + '/' + (duplicateName ? memberId ?? name : name),positionId:position.positionId};
  })) ?? [];
}

export function equivalent(a: Schedule, b: Schedule) {
  const members = createMockMembers('2026-12-24');
  const signature = (s: Schedule) => JSON.stringify(s.positions.map(position =>
    [position.positionId,...position.servants.map(person=>personId(person,members) ??
      (person.status==='assigned' ? 'legacy:'+person.displayName : person.status)).sort()])
    .sort((x,y) => x[0].localeCompare(y[0])));
  return signature(a) === signature(b);
}

export function saveDraft(plan: Plan, session: Session, edited: Schedule, reasons: Record<string,string>) {
  const id = idOf(edited);
  const draft = session.live && equivalent(session.live, edited) ? null : edited;
  return {...plan, drafts: {...plan.drafts, [id]:draft}, reasons: {...plan.reasons, [id]:draft ? reasons : {}}};
}

export function review(session: Session, plan: Plan, now: string, others: Schedule[] = []) {
  const {base, live, draft} = session;
  const item = draft ?? live ?? base;
  const members = membersFor(plan,now.slice(0,10));
  const before = assignments(live,members);
  const after = assignments(draft ?? live,members);
  const same = (a: typeof after[number], b: typeof after[number]) => a.positionId===b.positionId &&
    (a.memberId && b.memberId ? a.memberId===b.memberId : !a.memberId && !b.memberId && a.name===b.name);
  const added = after.filter(a => !before.some(b => same(a,b)));
  const removed = before.filter(a => !after.some(b => same(a,b)));
  const ended = bounds(base).end <= now;
  const errors: string[] = [], warnings: string[] = [], missing: string[] = [];
  const reasons: string[] = [];
  const list = definitions(meetingIndex(base),plan.catalog);
  for (const p of item.positions) {
    if (list.find(r=>r.id===p.positionId)?.deleted && !live?.positions.some(old=>old.positionId===p.positionId))
      missing.push(p.name+' 已刪除，請移出此崗位再發布。');
  }
  for (const p of item.positions) if (!p.servants.length) missing.push(p.name + ' 尚未指派，請選人或移除此崗位。');
  for (const a of after) {
    const isNew = added.includes(a);
    if (a.name === '-') {
      warnings.push(a.role + ' 待重新安排');
      continue;
    }
    if (isNew) {
      const profile = members.find(member=>member.memberId===a.memberId);
      const eligible = profile && membershipAt(profile,ended ? bounds(base).start : now);
      if (eligible !== 'eligible') {
        errors.push(a.name + (eligible==='unknown' ? ' 無法確認該場次的歷史資格，請先確認相關資料。' : ' 不具備此場次的有效台北會籍或無法確認身分。'));
      }
    }
    const block = plan.blocks.find(b => (b.memberId && a.memberId ? b.memberId===a.memberId : b.name===a.name) && overlaps(bounds(item),b));
    if (block) {
      const message = a.name + '（' + a.role + '）不可服事 · ' + spanText(block);
      if (isNew && !ended) errors.push(message);
      else warnings.push(message);
      if (isNew && ended) {
        reasons.push(a.key);
        if (!plan.reasons[idOf(item)]?.[a.key]?.trim()) errors.push(a.name + '（' + a.role + '）須填寫更正原因。');
      }
    }
    const samePerson = (b: typeof a) => a.memberId && b.memberId ? a.memberId===b.memberId : !a.memberId && !b.memberId && b.name===a.name;
    const conflicts = others.filter(o => idOf(o) !== idOf(item) && overlaps(bounds(item),bounds(o)) &&
      assignments(o,members).some(samePerson));
    for (const other of conflicts) {
      const otherRoles = assignments(other,members).filter(samePerson).map(b => b.role).join('、');
      warnings.push(a.name + ' 同時在「' + other.occurrence.meetingName + '」' +
        spanText(bounds(other)) + ' 服事（' + otherRoles + '）。');
    }
  }
  const recipientsById = new Map<string,string>();
  if (!ended) for (const a of [...added,...removed]) {
    if (a.name==='-') continue;
    const profile = members.find(member=>member.memberId===a.memberId);
    if (profile && membershipAt(profile,now)!=='eligible') continue;
    const duplicate = members.filter(member=>member.name===a.name).length>1;
    const label = duplicate && profile ? [a.name,profile.group,profile.shortCode].filter(Boolean).join(' · ') : a.name;
    recipientsById.set(a.memberId ?? 'legacy:'+a.name,label);
  }
  const recipients = [...recipientsById.values()];
  const changes = [...added.map(a=>'新增 ' + a.role + ' · ' + a.name),
    ...removed.map(a=>'移除 ' + a.role + ' · ' + (a.name==='-' ? '待重新安排' : a.name))];
  const count = (items: typeof added) => items.filter(a => {
    const p = (items===added?draft:live)?.positions.find(p=>p.positionId===a.positionId);
    const template = list.find(r=>r.id===p?.positionId)?.items;
    return a.name!=='-' && (items===added ? template : p?.snapshot??tasks[a.role])?.length;
  }).length;
  return {ended, errors: [...errors, ...missing], draftErrors: errors, warnings: [...new Set(warnings)], recipients, changes, reasons,
    create: ended ? 0 : count(added), remove: count(removed)};
}

export function publish(plan: Plan, session: Session, now: string, others: Schedule[] = []) {
  if (!session.draft) return plan;
  const result = review(session, plan, now, others);
  if (result.errors.length) return plan;
  const id = idOf(session.base);
  const live = {...session.draft, positions:session.draft.positions.map(p => {
    const previous = session.live?.positions.find(old=>old.positionId===p.positionId && myRole(old));
    if (result.ended && myRole(p) && (!previous || previous.noPersonalChecklist)) {
      return {...p,noPersonalChecklist:true};
    }
    const template = definitions(meetingIndex(session.base),plan.catalog).find(r=>r.id===p.positionId);
    const snapshot = previous && myRole(p) ? previous.snapshot??tasks[previous.name]??[] : template?.items??[];
    return {...p,snapshot};
  })};
  const entry = {time: now, label:stamp(bounds(session.base).start) + ' ' + session.base.occurrence.meetingName,
    changes:result.changes, recipients:result.recipients, before:session.live, after:live,
    reasons:Object.fromEntries(result.reasons.map(key => [key, plan.reasons[id]?.[key] ?? '']))};
  return {...plan, live:{...plan.live, [id]:live}, drafts:{...plan.drafts, [id]:null},
    history:[entry,...plan.history]};
}

// Keep progress only for assignments that survived publication.
export function retainChecks(session: Session, checks: string[]) {
  return checks.filter(key => session.live?.positions.some(p => myRole(p) && key.startsWith(p.positionId + ':') &&
    session.draft?.positions.some(next => next.positionId === p.positionId && myRole(next))));
}

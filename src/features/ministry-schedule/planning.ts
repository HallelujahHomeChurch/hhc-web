import {definitions, meetingIndex, member, myRole, named, published, schedule, shift, tasks, weekday, type Catalog, type Schedule} from './mock';

export type Period = {start: string; end: string};
export type Block = Period & {id: string; name: string};
export type Session = {base: Schedule; live?: Schedule; draft?: Schedule};
export type Plan = {
  catalog?:Catalog;
  blocks: Block[];
  live: Record<string, Schedule>;
  drafts: Record<string, Schedule | null>;
  reasons: Record<string, Record<string, string>>;
  history: {time: string; label: string; recipients: string[]; changes: string[]}[];
};
export const candidates = [member, '林信宏', '周文傑', '黃詩涵', '李欣怡', '林美惠', '許恩慈',
  '張以諾', '王俊翔', '林雅婷', '李柏翰', '吳恩典'];
export const statuses = ['尚未排班', '草稿', '已發布', '有待發布變更', '已發布（無崗位）'];
export const monday = (day: string) => shift(day, -((weekday(day) + 6) % 7));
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
  return {live: {}, drafts: {}, reasons: {}, history: [], blocks: [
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
  const other = blocks.find(b => b.id !== block.id && b.name === block.name && overlaps(b, block));
  if (other) return '與 ' + spanText(other) + ' 重疊，請修改時間。';
}

export function withdraw(block: Block, now: string) {
  if (block.end <= now) return block;
  return block.start <= now ? {...block, end: now} : null;
}

export function weekSessions(first: string, plan: Plan, today: string): Session[] {
  const last = shift(first, 6);
  const months = new Set([first.slice(0,7),last.slice(0,7)]);
  const live = [...months].flatMap(m => published(m, 'list', false, today, plan.live,plan.catalog))
    .filter(item => idOf(item).slice(0,10) >= first && idOf(item).slice(0,10) <= last);
  const sessions = new Map<string, Session>();
  for (const item of live) sessions.set(idOf(item), {base: item, live: item});
  const friday = schedule(shift(first,4), 5, '19:30','21:00', [['主領','周文傑'], ['招待','許恩慈']]);
  const saturday = schedule(shift(first,5), 6, '09:30','11:30', []);
  if (!sessions.has(idOf(friday))) sessions.set(idOf(friday), {base: friday, draft: friday});
  if (!sessions.has(idOf(saturday))) sessions.set(idOf(saturday), {base: saturday});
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
  return {occurrence, positions};
}

export function assignments(item?: Schedule) {
  return roster(item).flatMap(([role, ...names],i) => names.map(name => ({role, name, key:role + '/' + name,positionId:item!.positions[i].positionId})));
}

export function equivalent(a: Schedule, b: Schedule) {
  const signature = (s: Schedule) => JSON.stringify(roster(s).map((row,i) =>
    [s.positions[i].positionId,...row.slice(1).sort()]).sort((x,y) => x[0].localeCompare(y[0])));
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
  const before = assignments(live);
  const after = assignments(draft ?? live);
  const added = after.filter(a => !before.some(b => b.positionId===a.positionId && b.name===a.name));
  const removed = before.filter(a => !after.some(b => b.positionId===a.positionId && b.name===a.name));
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
    const block = plan.blocks.find(b => b.name === a.name && overlaps(bounds(item),b));
    if (block) {
      const message = a.name + '（' + a.role + '）不可服事 · ' + spanText(block);
      if (isNew && !ended) errors.push(message);
      else warnings.push(message);
      if (isNew && ended) {
        reasons.push(a.key);
        if (!plan.reasons[idOf(item)]?.[a.key]?.trim()) errors.push(a.name + '（' + a.role + '）須填寫更正原因。');
      }
    }
    const other = others.find(o => idOf(o) !== idOf(item) && overlaps(bounds(item),bounds(o)) &&
      assignments(o).some(b => b.name === a.name));
    if (other) warnings.push(a.name + ' 同時在「' + other.occurrence.meetingName + '」服事。');
  }
  const recipients = ended ? [] : [...new Set([...added,...removed].map(a=>a.name).filter(name=>name!=='-'))];
  const changes = [...added.map(a=>'新增 ' + a.role + ' · ' + a.name),
    ...removed.map(a=>'移除 ' + a.role + ' · ' + (a.name==='-' ? '待重新安排' : a.name))];
  const count = (items: typeof added) => items.filter(a => {
    const p = (items===added?draft:live)?.positions.find(p=>p.name===a.role);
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
  const entry = {time: now, label:stamp(bounds(session.base).start) + ' ' + session.base.occurrence.meetingName,
    changes:result.changes, recipients:result.recipients};
  const live = {...session.draft, positions:session.draft.positions.map(p => {
    const previous = session.live?.positions.find(old=>old.positionId===p.positionId && myRole(old));
    if (result.ended && myRole(p) && (!previous || previous.noPersonalChecklist)) {
      return {...p,noPersonalChecklist:true};
    }
    const template = definitions(meetingIndex(session.base),plan.catalog).find(r=>r.id===p.positionId);
    const snapshot = previous && myRole(p) ? previous.snapshot??tasks[previous.name]??[] : template?.items??[];
    return {...p,snapshot};
  })};
  return {...plan, live:{...plan.live, [id]:live}, drafts:{...plan.drafts, [id]:null},
    history:[entry,...plan.history]};
}

// Keep progress only for assignments that survived publication.
export function retainChecks(session: Session, checks: string[]) {
  return checks.filter(key => session.live?.positions.some(p => myRole(p) && key.startsWith(p.positionId + ':') &&
    session.draft?.positions.some(next => next.positionId === p.positionId && myRole(next))));
}

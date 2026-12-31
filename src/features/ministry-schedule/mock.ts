// Member projection of PublishedSchedule in the draft OpenAPI. All times are Taipei local.
export type Servant =
  | {status: 'assigned'; displayName: string; isMe: boolean; memberId?: string}
  | {status: 'to_be_rearranged'; isMe: false}
  | {status: 'deleted_member'; isMe: false; anonymousId?: string; historicalEligibility?: 'eligible' | 'ineligible' | 'unknown'};
export type Position = {positionId: string; name: string; servants: Servant[]; noPersonalChecklist?: boolean; snapshot?: string[]};
export type Role = {id:string; name:string; items:string[]; deleted?:boolean; names?:{until:string; name:string}[]};
export type Catalog = Record<string,Role[]>;
export type Schedule = {
  occurrence: {occurrenceId: string; meetingId: string; meetingName: string; startsAt: string; endsAt: string};
  positions: Position[];
};
export type View = 'list' | 'calendar';
export const member = '陳以恩';

export function taipeiTime(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 16);
}

export function shift(day: string, days: number, months = 0) {
  const date = new Date(day + 'T00:00Z');
  date.setUTCMonth(date.getUTCMonth() + months);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekday(day: string) {
  return new Date(day + 'T00:00Z').getUTCDay();
}

export const myRole = (position: Position) => position.servants.some(person => person.isMe);
export const covers = ({occurrence}: Schedule, day: string) =>
  occurrence.startsAt.slice(0, 10) <= day && occurrence.endsAt > day + 'T00:00:00+08:00';

export const meetings = ['主日聚會', '青年聚會', '週三禱告會', '跨年禱告會', '讀經聚會', '小組聚會', '敬拜練習'];
export const roles = ['主領', '敬拜', '招待', '音控', '投影', '司琴'];
export function schedule(day: string, meeting: number, start: string, end: string, roster: string[][]): Schedule {
  const meetingId = '3f0c1c1e-1111-4111-8111-00000000000' + (meeting + 1);
  return {
    occurrence: {
      occurrenceId: day + '-' + meeting,
      meetingId,
      meetingName: meetings[meeting],
      startsAt: day + 'T' + start + ':00+08:00',
      endsAt: (end < start ? shift(day, 1) : day) + 'T' + end + ':00+08:00'
    },
    positions: roster.map(([name, ...people]) => ({
      name,
      positionId: '3f0c1c1e-2222-4222-8222-0000000000' + meeting + (roles.indexOf(name) + 1),
      servants: people.map(displayName => displayName === '-' ? {status: 'to_be_rearranged', isMe: false}
        : {status: 'assigned', displayName, isMe: displayName === member})
    }))
  };
}

export function definitions(meeting:number, catalog:Catalog = {}):Role[] {
  return catalog[meeting] ?? roles.map((name,i)=>({
    id:'3f0c1c1e-2222-4222-8222-0000000000'+meeting+(i+1), name, items:tasks[name]??[]
  }));
}

export function meetingIndex(item:Schedule) {
  return meetings.indexOf(item.occurrence.meetingName);
}

export function named(item:Schedule, catalog?:Catalog):Schedule {
  const list = catalog?.[meetingIndex(item)];
  if (!list) return item;
  return {...item,positions:item.positions.map(p=>{
    const role = list.find(r=>r.id===p.positionId);
    if (!role) return p;
    const old = role.names?.find(n=>item.occurrence.endsAt.slice(0,16)<=n.until);
    return {...p,name:old?.name??role.name,snapshot:p.snapshot??tasks[p.name]??[]};
  })};
}

export function published(month: string, view: View, mineOnly: boolean, today: string, changes: Record<string, Schedule> = {}, catalog?:Catalog, seedThrough?:string) {
  const entries: Schedule[] = [];
  const first = month + '-01';
  const after = shift(first, 0, 1);
  for (let day = view === 'calendar' ? shift(first, -1) : first; day < after; day = shift(day, 1)) {
    if (seedThrough && day > seedThrough) continue;
    const week = Math.ceil(Number(day.slice(-2)) / 7);
    if (weekday(day) === 0) {
      entries.push(schedule(day, 0, '10:00', '12:00', [
        ['主領', week % 2 ? '林信宏' : '周文傑'], ['敬拜', '黃詩涵', '李欣怡'],
        ['招待', week % 2 ? member : '林美惠', '許恩慈'], ['音控', week % 2 ? member : '張以諾'],
        ['投影', week === 2 && day > today ? '-' : '王俊翔'], ['司琴', '林雅婷']
      ]));
      if (week % 2) entries.push(schedule(day, 1, '14:00', '16:00', [
        ['主領', '周文傑'], ['敬拜', '林雅婷'], ['招待', '張以諾'], ['音控', '李柏翰']
      ]));
    }
    if (weekday(day) === 3) entries.push(schedule(day, 2, '19:30', '21:00', [
      ['主領', '吳恩典'], ['司琴', '李欣怡'], ['音控', week % 2 ? '王俊翔' : member]
    ]));
    if (weekday(day) === 6 && week === 2) entries.push(schedule(day, 4, '09:00', '10:00', []));
    if (day.endsWith('12-31')) entries.push(schedule(day, 3, '22:00', '01:00', [
      ['主領', '周文傑'], ['招待', member], ['敬拜', '黃詩涵']
    ]));
  }
  const all = new Map(entries.map(item => [item.occurrence.occurrenceId, item]));
  for (const item of Object.values(changes)) all.set(item.occurrence.occurrenceId, item);
  const visible = [...all.values()].filter(item => item.occurrence.startsAt < after &&
    (item.occurrence.startsAt >= first || (view === 'calendar' && covers(item, first))))
    .sort((a, b) => a.occurrence.startsAt.localeCompare(b.occurrence.startsAt)).map(item=>named(item,catalog));
  return mineOnly ? visible.map(item => ({...item, positions: item.positions.filter(myRole)}))
    .filter(item => item.positions.length > 0) : visible;
}

export function nextService(now: string, changes: Record<string, Schedule> = {}, catalog?:Catalog, seedThrough?:string) {
  const first = now.slice(0, 7) + '-01';
  for (const month of [first, shift(first, 0, 1)]) {
    const next = published(month.slice(0, 7), 'calendar', true, now.slice(0, 10), changes,catalog,seedThrough)
      .find(item => item.occurrence.endsAt.slice(0, 16) > now);
    if (next) return next;
  }
}

export const tasks: Partial<Record<string, string[]>> = {
  招待: ['預備週報與新朋友資料', '確認座位與走道暢通', '迎接會眾並協助入座'],
  音控: ['開啟音控設備', '測試麥克風與樂器音量', '聚會後關閉設備並收線']
};

export function checklist(position: Position) {
  const items = position.snapshot ?? tasks[position.name];
  return myRole(position) && !position.noPersonalChecklist && items?.length ? items : undefined;
}

'use client';

import {useEffect, useRef, useState} from 'react';
import {
  CalendarDays, CalendarOff, ChevronLeft, ChevronRight, Church, ClipboardCheck, Clock3, List, UsersRound, X
} from 'lucide-react';
import {Hills} from './Hills';
import {
  checklist, covers, member, myRole, published, shift, taipeiTime, weekday,
  type Position, type Schedule, type View
} from './mock';
import styles from './schedule.module.css';
import {Availability} from './Availability';
import {Management} from './Management';
import {Positions} from './Positions';
import {Statistics} from './Statistics';
import {ChartColumn, ListChecks} from 'lucide-react';
import {candidates, initialPlan, type Plan} from './planning';
import {mockApi, MockConflictError, type PreviewRole} from './mock-api';
import {memberSchedule} from './member-projection';
import s from './planning.module.css';

const week = [...'日一二三四五六'];
const dayOf = (item: Schedule) => item.occurrence.startsAt.slice(0, 10);
const dateLabel = (date: string) => Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10)) + '（' + week[weekday(date)] + '）';
function hours({occurrence: {startsAt, endsAt}}: Schedule) {
  const next = startsAt.slice(0, 10) !== endsAt.slice(0, 10);
  return startsAt.slice(11, 16) + ' – ' + (next ? '翌日 ' : '') + endsAt.slice(11, 16);
}
const roles = (item: Schedule) => item.positions.filter(myRole).map(p => p.name).join('、');
type Open = (item: Schedule, position?: Position) => void;

function Roster({item, open}: {item: Schedule; open?: Open}) {
  if (!item.positions.length) return <p className={styles.note}>本場無需安排服事</p>;
  return <dl className={styles.roster}>
    {item.positions.map(p => <div key={p.positionId}>
      <dt>{p.name}</dt>
      <dd>{p.servants.map((person, index) => {
        if (person.status !== 'assigned') return <span key={index} className={styles.note}>
          {person.status === 'deleted_member' ? '已刪除的會員' : '待重新安排'}
        </span>;
        if (!person.isMe) return <span key={index}>{person.displayName}</span>;
        return open && checklist(p)
          ? <button key={index} className={styles.me} onClick={() => open(item, p)}
              aria-label={`開啟我的${p.name}清單`}><ClipboardCheck size={15}/>{person.displayName}（我）</button>
          : <strong key={index} className={styles.me}>{person.displayName}（我）</strong>;
      })}</dd>
    </div>)}
  </dl>;
}

function Details({item, position, close}: {item: Schedule; position?: Position; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const positions = item.positions.filter(p => checklist(p));
  const [current, select] = useState(position ?? positions[0]);
  const [unsaved, warn] = useState(false);
  const [checks, setChecks] = useState<string[]>(() => {
    try {
      return mockApi.loadChecklist(item.occurrence.occurrenceId);
    } catch { return []; }
  });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function toggle(id: string) {
    const next = checks.includes(id) ? checks.filter(x => x !== id) : [...checks, id];
    setChecks(next);
    try { mockApi.saveChecklist(item.occurrence.occurrenceId, next); warn(false); } catch { warn(true); }
  }
  const tasks = current && checklist(current);
  const done = checks.filter(id => id.startsWith(current?.positionId + ':')).length;
  return <dialog className={styles.dialog} ref={dialog} aria-labelledby="service-title" onCancel={close}
    onClick={event => { if (event.target === dialog.current) close(); }}>
    <div>
      <button type="button" aria-label="關閉" className={styles.close} onClick={close}><X size={22}/></button>
      <h2 id="service-title">{item.occurrence.meetingName}</h2>
      <p className={styles.when}><Clock3 size={16}/>{dateLabel(dayOf(item))} {hours(item)}</p>
      {tasks && <section className={styles.tasks}>
        <h3>我的準備清單 <small aria-live="polite">已完成 {done} / {tasks.length}</small></h3>
        {positions.map(p => <button key={p.positionId} aria-pressed={current===p} onClick={() => select(p)}>{p.name}</button>)}
        {tasks.map((task, i) => {
          const id = current.positionId + ':' + i;
          return <label key={id}><input type="checkbox" checked={checks.includes(id)} onChange={() => toggle(id)}/><span>{task}</span></label>;
        })}
        <small role="status">{unsaved ? '無法儲存，關閉後進度會消失。' : '預覽進度僅保存在此瀏覽器。'}</small>
      </section>}
      <h3>服事安排</h3>
      <Roster item={item}/>
    </div>
  </dialog>;
}

function Calendar({items, first, today, open}: {items: Schedule[]; first: string; today: string; open: Open}) {
  const leading = weekday(first);
  const days = Number(shift(first, -1, 1).slice(8));
  return <div className={styles.grid}>
    {week.map(name => <b key={name}>{name}</b>)}
    {Array.from({length: Math.ceil((days + leading) / 7) * 7}, (_, i) => {
      const day = shift(first, i - leading);
      if (i < leading || i >= days + leading) return <div key={day} className={styles.blank}/>;
      return <div key={day}>
        <span aria-current={day === today ? 'date' : undefined}>{Number(day.slice(8))}</span>
        {items.filter(item => covers(item, day)).map(item => (
          <button key={item.occurrence.occurrenceId} data-mine={!!roles(item)} onClick={() => open(item)}
            aria-label={dateLabel(day) + item.occurrence.meetingName + hours(item) + roles(item)}>
            <small>{dayOf(item) === day ? item.occurrence.startsAt.slice(11,16) : '跨日'}</small>
            <strong>{item.occurrence.meetingName}</strong>
            {roles(item) && <em>{item.positions.filter(myRole).map(p =>
              <span key={p.positionId}>{p.name}</span>)}</em>}
          </button>
        ))}
      </div>;
    })}
  </div>;
}

export function MinistrySchedule({initialTime}: {initialTime: string}) {
  const [now, setNow] = useState(initialTime);
  const [month, changeMonth] = useState(now.slice(0, 7));
  const [view, setView] = useState<View>('list');
  const [mine, setMine] = useState(false);
  const [detail, show] = useState<{item: Schedule; position?: Position}>();
  const [screen, switchTo] = useState('服事表');
  const [role, setRole] = useState<PreviewRole>('manager');
  const [actingEditor, setActingEditor] = useState('');
  const [editors, setEditors] = useState<string[]>([]);
  const [editorName, setEditorName] = useState('');
  const [plan, setPlan] = useState(()=>initialPlan(initialTime.slice(0,10)));
  const [temporary, setTemporary] = useState(false);
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    function restore() {
      try {
        setPlan(mockApi.loadPlan(initialTime.slice(0,10)));
        setEditors(mockApi.loadEditors());
      } catch { setTemporary(true); }
    }
    restore();
  }, [initialTime]);
  function change(next:Plan): boolean {
    if (conflict) { setPlan(next); return false; }
    try { setPlan(mockApi.savePlan(next)); return true; }
    catch (error) {
      setPlan(next);
      if (error instanceof MockConflictError) { setConflict(true); return false; }
      setTemporary(true);
      return true;
    }
  }
  useEffect(() => {
    const timer = setInterval(() => setNow(taipeiTime()), 60000);
    return () => clearInterval(timer);
  }, []);
  const today = now.slice(0, 10);
  const first = month + '-01';
  const project = (item:Schedule) => memberSchedule(item,plan,now);
  const publishedFor = (m:string,v:View) => published(m,v,false,today,plan.live,plan.catalog,plan.seedThrough).map(project);
  const next = [today.slice(0,7),shift(today.slice(0,7)+'-01',0,1).slice(0,7)]
    .flatMap(m=>publishedFor(m,'calendar'))
    .find(item=>item.occurrence.endsAt.slice(0,16)>now && item.positions.some(myRole));
  const allItems = publishedFor(month,view);
  const items = mine ? allItems.map(item=>({...item,positions:item.positions.filter(myRole)})).filter(item=>item.positions.length) : allItems;
  const open: Open = (item, position) => show({item, position});
  const days = [...new Set(items.map(dayOf))];
  function move(delta: number) { changeMonth(shift(first, 0, delta).slice(0, 7)); }
  function changeRole(next: string) {
    setRole(next.startsWith('editor:') ? 'editor' : next as PreviewRole);
    setActingEditor(next.startsWith('editor:') ? next.slice(7) : '');
    switchTo('服事表');
  }
  function updateEditors(next: string[]) {
    setEditors(next);
    try { mockApi.saveEditors(next); } catch { setTemporary(true); }
  }
  const screens = ['服事表', '不可服事時段', ...(role === 'member' ? [] : ['管理排班', '崗位管理', '服事統計']),
    ...(role === 'manager' ? ['編輯者管理'] : [])];
  return <main className={styles.page} lang="zh-Hant">
    <div className={s.filters}>
      <label>預覽身分　<select aria-label="預覽身分" value={role === 'editor' ? 'editor:' + actingEditor : role} onChange={event => changeRole(event.target.value)}>
        <option value="manager">台北家教會管理者</option><option value="member">一般會員</option>
        {editors.map(name=><option key={name} value={'editor:'+name}>{name}（服事表編輯者）</option>)}
      </select></label>
      <span>模擬資料僅保存在此瀏覽器；個人服事以 {member} 為示範。</span>
    </div>
    <nav className={s.nav} aria-label="服事表功能">
      {screens.map(name=>{
        const Icon = ({'服事表':CalendarDays,'不可服事時段':CalendarOff,'管理排班':UsersRound,
          '崗位管理':ListChecks,'服事統計':ChartColumn,'編輯者管理':UsersRound} as Record<string, typeof CalendarDays>)[name];
        return <button key={name} aria-current={screen===name?'page':undefined} onClick={()=>switchTo(name)}>
          <Icon size={17}/>{name}
        </button>;
      })}
    </nav>
    {temporary && <p role="alert" className={s.warning}>瀏覽器無法保存預覽資料，重新整理後會失去變更。</p>}
    {conflict && <div role="alert" className={s.warning}>其他頁籤已更新預覽資料，目前變更尚未儲存。
      <button className={s.outline} onClick={()=>{
        try { setPlan(mockApi.loadPlan(today)); setConflict(false); switchTo('服事表'); show(undefined); }
        catch { setTemporary(true); }
      }}>捨棄本頁變更並載入最新資料</button></div>}
    {screen==='編輯者管理' && role==='manager' ? <section className={s.screen}>
      <div className={s.heading}><div><h2>服事表編輯者</h2><p>管理台北家教會的模擬編輯者名單，可切換身分預覽其畫面。</p></div></div>
      <div className={s.filters}><label>選擇會員　<select aria-label="選擇編輯者" value={editorName} onChange={event=>setEditorName(event.target.value)}>
        <option value="">請選擇會員</option>{candidates.filter(name=>!editors.includes(name)).map(name=><option key={name}>{name}</option>)}
      </select></label><button className={s.primary} disabled={!editorName} onClick={()=>{updateEditors([...editors,editorName]);setEditorName('');}}>指派編輯者</button></div>
      {editors.length ? editors.map(name=><div className={s.block} key={name}><span className={s.fill}>{name}</span>
        <button className={s.outline} onClick={()=>updateEditors(editors.filter(item=>item!==name))}>撤銷權限</button></div>)
        : <p className={s.empty}>目前沒有受委派的編輯者。</p>}
    </section> : screen==='不可服事時段' ? <Availability plan={plan} change={change} now={now}/> :
      screen==='管理排班' && role!=='member' ? <Management plan={plan} change={change} now={now} role={role}/> :
      screen==='崗位管理' ? <Positions plan={plan} change={change} now={now}/> :
      screen==='服事統計' ? <Statistics plan={plan} change={change} now={now}/> : <>
    <section className={styles.hero}>
      <Hills/>
      <div className={styles.label}><Church size={17}/>台北家教會</div>
      <h1>服事表</h1>
      {next && <button onClick={() => open(next)} className={styles.upcoming} title={next.occurrence.meetingName}>
        <span>{next.occurrence.startsAt.slice(0, 16) <= now ? '服事中' : '下次服事'}</span>
        <strong>{dateLabel(dayOf(next))} {next.occurrence.startsAt.slice(11,16)}</strong>
        {roles(next)} <ChevronRight size={17}/>
      </button>}
    </section>
    <div className={styles.tools}>
      <div className={styles.month}>
        <button aria-label="上個月" onClick={() => move(-1)}><ChevronLeft size={20}/></button>
        <h2 aria-live="polite">{month.slice(0,4)} 年 {Number(month.slice(5))} 月</h2>
        <button aria-label="下個月" onClick={() => move(1)}><ChevronRight size={20}/></button>
        <button onClick={() => changeMonth(today.slice(0,7))}>本月</button>
      </div>
      <div className={styles.filters}>
        <button role="switch" aria-checked={mine} onClick={() => setMine(!mine)}><i/>只看我的服事</button>
        <div className={styles.views}>
          <button aria-pressed={view==='list'} onClick={() => setView('list')}><List size={17}/>清單</button>
          <button aria-pressed={view==='calendar'} onClick={() => setView('calendar')}><CalendarDays size={17}/>月曆</button>
        </div>
      </div>
    </div>
    {!items.length ? <div className={styles.empty}><CalendarOff/>本月沒有{mine ? '我的' : '已發布的'}服事安排</div>
      : view === 'calendar' ? <Calendar items={items} first={first} today={today} open={open}/>
      : days.map(day => <section className={styles.day} key={day}>
        <time dateTime={day} aria-current={day===today ? 'date' : undefined}>
          <b>{day.slice(8)}</b>{day===today ? '今天' : '週' + week[weekday(day)]}
        </time>
        <div>{items.filter(item => dayOf(item) === day).map(item => (
          <article key={item.occurrence.occurrenceId} className={styles.event}>
            <button className={styles.summary} onClick={() => open(item)}>
              <strong>{item.occurrence.meetingName}</strong>
              <span className={styles.when}><Clock3 size={15}/>{hours(item)}</span>
              {roles(item) && <span className={styles.badge}>我的服事</span>}
              <ChevronRight size={19}/>
            </button>
            <Roster item={item} open={open}/>
          </article>
        ))}</div>
      </section>)}
    </>}
    <p className={styles.foot}>台北時間（UTC+8） · 模擬會員 {member} · 僅供預覽</p>
    {detail && <Details {...detail} close={() => show(undefined)}/>}
  </main>;
}

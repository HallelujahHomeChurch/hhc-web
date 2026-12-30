import {useState} from 'react';
import {ChevronLeft, ChevronRight, Clock3, CalendarOff, History, Pencil, Plus, X} from 'lucide-react';
import {meetings, shift, taipeiTime} from './mock';
import {assignments, bounds, dateText, idOf, monday, overlaps, publish, retainChecks, review,
  spanText, stamp, status, statuses, weekSessions, type Session} from './planning';
import {Panel, type ScreenProps} from './Availability';
import {Editor} from './Editor';
import s from './planning.module.css';

export function Management({plan, now, change}: ScreenProps) {
  const today = now.slice(0,10);
  const [start, go] = useState(monday(today));
  const [meeting, filterMeeting] = useState('');
  const [state, filterStatus] = useState('');
  const [selected, select] = useState<string[]>([]);
  const [editing, edit] = useState<Session>();
  const [preview, show] = useState<string[]>([]);
  const [list, openList] = useState<'history'|'blocks'|'selection'>();
  const [message, notify] = useState('');
  const end = shift(start,6);
  const rows = weekSessions(start,plan,today);
  const visible = rows.filter(row=>(!meeting || meeting === row.base.occurrence.meetingName) && (!state || state===status(row)));
  const ids = visible.map(row=>idOf(row.base));
  const hidden = selected.filter(id=>!ids.includes(id));
  const blocks = plan.blocks.filter(b=>overlaps(b,{start:start+'T00:00',end:shift(end,1)+'T00:00'}))
    .sort((a,b)=>a.start.localeCompare(b.start));
  const selectedWeeks = new Set([...preview,...selected].map(id=>monday(id.slice(0,10))));
  const allRows = [...new Set([...selectedWeeks,start])].sort().flatMap(day=>weekSessions(day,plan,today));
  const chosen = allRows.filter(row=>row.draft);
  const pending = chosen.filter(row=>preview.includes(idOf(row.base)));
  const others = [...chosen.filter(row=>preview.includes(idOf(row.base))).map(row=>row.draft!),
    ...allRows.flatMap(row=>row.live && !preview.includes(idOf(row.base)) ? [row.live] : [])];
  const reports = pending.map(row=>review(row,plan,now,others));
  const mixed = reports.some(r=>r.ended) && reports.some(r=>!r.ended);
  const title = (row:Session) => row.base.occurrence.meetingName + ' · ' + stamp(bounds(row.base).start);
  function toggle(id:string) { select(selected.includes(id) ? selected.filter(x=>x!==id) : [...selected,id]); }
  function confirm() {
    const current = taipeiTime();
    if (pending.some((row,i)=>review(row,plan,current,others).ended!==reports[i].ended)) {
      show([]); notify('場次時間已變動，請重新預覽。'); return;
    }
    let next = plan;
    const done:string[] = [];
    for (const row of pending) {
      const result = publish(next, row, current, others);
      if (result === next) continue;
      const id = idOf(row.base);
      const key = 'hhc:mock:checklist:' + id;
      try {
        const old = JSON.parse(localStorage.getItem(key) || '[]');
        localStorage.setItem(key, JSON.stringify(retainChecks(row,old)));
      } catch { /* Browser storage can be disabled in the preview. */ }
      next = result;
      done.push(id);
    }
    change(next);
    select(selected.filter(id=>!done.includes(id)));
    show([]);
    notify('已發布 ' + done.length + ' 場。' + (pending.length>done.length ? '另有 ' + (pending.length-done.length) + ' 場未通過檢查，已保留草稿。' : '') + '模擬預覽不會寄信。');
  }
  return <section className={s.screen}>
    <div className={s.heading}>
      <div><h2>管理排班</h2><p>台北家教會管理者 · 預覽身分</p></div>
      <div className={s.actions}>
        <button className={s.outline} onClick={()=>openList('blocks')}><CalendarOff size={16}/>本週不可服事 · {blocks.length}</button>
        <button className={s.outline} onClick={()=>openList('history')}><History size={16}/>發布歷程</button>
      </div>
    </div>
    <div className={s.filters}>
      <div className={s.week}>
        <button aria-label="上一週" onClick={()=>go(shift(start,-7))}><ChevronLeft size={20}/></button>
        <label title="指定週次">{start.slice(0,4)} / {start.slice(5).replace('-','/')} – {end.slice(5).replace('-','/')}
          <input aria-label="指定週次" type="date" value={start} onClick={e=>e.currentTarget.showPicker?.()}
            onChange={e=>{if(e.target.value)go(monday(e.target.value));}}/></label>
        <button aria-label="下一週" onClick={()=>go(shift(start,7))}><ChevronRight size={20}/></button>
        <button className={s.outline} onClick={()=>go(monday(today))}>本週</button>
      </div>
      <div className={s.actions}>
        <select aria-label="聚會" value={meeting} onChange={e=>filterMeeting(e.target.value)}>
          <option value="">全部聚會</option>{meetings.map(name=><option key={name}>{name}</option>)}
        </select>
        <select aria-label="排班狀態" value={state} onChange={e=>filterStatus(e.target.value)}>
          <option value="">全部狀態</option>{statuses.map(name=><option key={name}>{name}</option>)}
        </select>
        <button className={s.link} onClick={()=>{filterMeeting('');filterStatus('');}}>清除篩選</button>
      </div>
    </div>
    {message && <p role="status" className={s.notice}>{message}<button aria-label="關閉訊息" onClick={()=>notify('')}><X size={16}/></button></p>}
    <div className={s.bulk}>
      <span>共 {visible.length} 場</span>
      {selected.length>0 && <button className={s.link} onClick={()=>openList('selection')}>已選 {selected.length} 場（隱藏 {hidden.length} 場）</button>}
      <button className={s.primary} disabled={!selected.length} onClick={()=>show(selected)}>批次發布</button>
    </div>
    {!visible.length && <div className={s.empty}><CalendarOff/>這週沒有符合條件的場次</div>}
    {visible.map(row=>{
      const {base,draft,live}=row;
      const id = idOf(base);
      const item = draft ?? live;
      const {start:from,end:to}=bounds(base);
      const report = review(row,plan,now,others);
      const conflict = live && assignments(live).some(a=>plan.blocks.some(b=>b.name===a.name && overlaps(b,bounds(base))));
      const summary = item?.positions.map(p=>p.name+' '+p.servants.map(person=>person.status==='assigned'?person.displayName:'待重新安排').join('、'));
      return <article className={s.card} key={id}>
        <div className={s.cardTop}>
          <input type="checkbox" aria-label={'勾選'+title(row)} disabled={!draft} checked={selected.includes(id)} onChange={()=>toggle(id)}/>
          <div className={s.fill}><h3>{base.occurrence.meetingName}<span className={s.tag} data-state={statuses.indexOf(status(row))}>{status(row)}</span></h3>
            <p><Clock3 size={15}/>{dateText(from)} {from.slice(11)} – {from.slice(0,10)!==to.slice(0,10)?'翌日 ':''}{to.slice(11)}{report.ended?' · 已結束':''}</p>
          </div>
          <div className={s.actions}>
            <button className={s.outline} onClick={()=>{edit(row);notify('');}}>
              {item?<Pencil size={15}/>:<Plus size={16}/>}{report.ended?'歷史補登':item?'編輯排班':'開始排班'}
            </button>
            {draft && <button className={s.primary} onClick={()=>show([id])}>預覽發布</button>}
          </div>
        </div>
        <div className={s.summary}>
          {summary?.length ? summary.map(label=><span key={label}>{label}</span>) :
            <span>{item?'本場無需安排服事':'尚未安排崗位與服事人員'}</span>}
        </div>
        {conflict && !report.ended && draft && <p className={s.warning}>目前已發布的指派與不可服事時段重疊，發布變更前仍保留原指派。</p>}
        {[...report.warnings,...report.errors].map(w=><p key={w} className={s.warning}>{w}</p>)}
      </article>;
    })}
    {editing && <Editor session={editing} plan={plan} now={now} others={others} close={()=>edit(undefined)}
      change={next=>{
        change(next);
        const id = idOf(editing.base);
        if (!next.drafts[id]) select(selected.filter(x=>x!==id));
        notify(next.drafts[id]?'已儲存草稿，會員仍只看得到已發布的安排。':'已清除草稿。');
        edit(undefined);
      }}/>}
    {preview.length>0 && <Panel title={'發布預覽 · '+pending.length+' 場'} close={()=>show([])}>
      <div className={s.body}>
        <p>確認後將同步更新會員服事表。模擬預覽不會寄出 Email。</p>
        {mixed && <p className={s.error} role="alert">歷史補登和未結束場次須分批發布，請調整勾選。</p>}
        {pending.map((row,i)=>{
          const r=reports[i];
          return <div className={s.role} key={idOf(row.base)}>
            <h3>{title(row)}</h3>
            {r.changes.length ? r.changes.map(c=><p key={c}>{c}</p>) : <p>本場無需安排服事</p>}
            <p>預計通知　{r.recipients.join('、') || '無'}</p>
            <p>個人清單　新增 {r.create} 份，移除 {r.remove} 份</p>
            {r.warnings.map(w=><p key={w} className={s.warning}>提醒 · {w}</p>)}
            {r.errors.map(e=><p key={e} className={s.error}>無法發布 · {e}</p>)}
          </div>;
        })}
      </div>
      <div className={s.footer}><button className={s.outline} onClick={()=>show([])}>取消</button>
        <button className={s.primary} disabled={mixed || reports.every(r=>r.errors.length>0)} onClick={confirm}>
          {reports.some(r=>r.errors.length)?'僅發布通過的場次':'確認發布'}</button></div>
    </Panel>}
    {list && <Panel title={{selection:'已選場次',history:'發布歷程',blocks:'本週不可服事時段'}[list]} close={()=>openList(undefined)}>
      <div className={s.body}>
        {list==='blocks' && (blocks.length?blocks.map(b=><div className={s.role} key={b.id}><h3>{b.name}</h3><p>{spanText(b)}</p></div>):<p>本週沒有不可服事時段。</p>)}
        {list==='history' && (plan.history.length ? plan.history.map((entry,i)=><div className={s.role} key={i}>
          <h3>{entry.label}</h3><p>{stamp(entry.time)} 模擬發布</p><p>{entry.changes.join('、')||'無崗位'}</p>
          <p>模擬通知　{entry.recipients.join('、')||'無'}</p></div>):<p>尚無此次預覽的發布紀錄。</p>)}
        {list==='selection' && chosen.filter(row=>selected.includes(idOf(row.base))).map(row=>
          <div key={idOf(row.base)} className={s.line}>{title(row)}{hidden.includes(idOf(row.base))?'（隱藏）':''}
            <button className={s.link} onClick={()=>toggle(idOf(row.base))}>取消勾選</button></div>)}
      </div>
      {list==='selection' && <div className={s.footer}>
        <button className={s.link} onClick={()=>{select([]);openList(undefined);}}>全部取消</button>
        <button className={s.outline} onClick={()=>{select(selected.filter(id=>ids.includes(id)));openList(undefined);}}>取消隱藏項目</button>
      </div>}
    </Panel>}
  </section>;
}

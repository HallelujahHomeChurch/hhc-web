import {useEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, Clock3, CalendarOff, History, Pencil, Plus, X} from 'lucide-react';
import {meetings, shift, taipeiTime} from './mock';
import {assignments, bounds, dateText, idOf, monday, overlaps, retainChecks, review,
  membersFor, personId, spanText, stamp, status, statuses, weekSessions, type Plan, type Session} from './planning';
import {Panel, type ScreenProps} from './Availability';
import {Editor} from './Editor';
import s from './planning.module.css';
import {mockApi} from './mock-api';
import {assertOccurrenceWritable, getPublication} from './mock-publication';
import {acceptPlanPreview, beginPlanPreview, finishPlanPublication, publicationState, type PublicationPlan} from './publication-integration';
import {membershipAt} from './members';

export function Management({plan, now, change, role}: Omit<ScreenProps, 'change'> & {change: (next: Plan) => boolean; role: 'manager' | 'editor'}) {
  const today = now.slice(0,10);
  const [start, go] = useState(monday(today));
  const [meeting, filterMeeting] = useState('');
  const [state, filterStatus] = useState('');
  const [selected, select] = useState<string[]>([]);
  const [editing, edit] = useState<Session>();
  const [preview, show] = useState<string[]>([]);
  const [previewTime, setPreviewTime] = useState(now);
  const [operationId, setOperationId] = useState('');
  const [list, openList] = useState<'history'|'blocks'|'selection'>();
  const [message, notify] = useState('');
  const recoveryAttempted = useRef(new Set<string>());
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
  const others = [...chosen.map(row=>row.draft!), ...Object.values(plan.drafts).filter((item): item is NonNullable<typeof item> => !!item),
    ...allRows.flatMap(row=>row.live ? [row.live] : []), ...Object.values(plan.live)];
  const reports = pending.map(row=>review(row,plan,previewTime,others));
  const mixed = reports.some(r=>r.ended) && reports.some(r=>!r.ended);
  const title = (row:Session) => row.base.occurrence.meetingName + ' · ' + stamp(bounds(row.base).start);
  function toggle(id:string) { select(selected.includes(id) ? selected.filter(x=>x!==id) : [...selected,id]); }
  function openPreview(ids:string[]) {
    const time = taipeiTime();
    const selectedRows = ids.flatMap(id=>weekSessions(monday(id.slice(0,10)),plan,today).filter(row=>idOf(row.base)===id && row.draft));
    if (!selectedRows.length) return;
    try {
      for (const row of selectedRows) assertOccurrenceWritable(publicationState(plan),idOf(row.base));
      const id = crypto.randomUUID();
      if (!change(beginPlanPreview(plan,selectedRows,others,time,id,role))) return;
      setOperationId(id); setPreviewTime(time); show(ids);
    } catch { notify('場次的發布結果尚在確認中，請先查詢原操作。'); }
  }
  function completeAccepted(committed: PublicationPlan, id: string, current: string) {
    const finished = finishPlanPublication(committed,id,current);
    if (!change(finished.plan)) return undefined;
    // A browser storage failure can leave an in-memory plan visible; do not
    // alter checklist storage or report completion unless the result persisted.
    let saved;
    try { saved = getPublication(publicationState(mockApi.loadPlan(today)),id); }
    catch { notify('無法保存發布結果，請重新進入管理頁恢復處理。'); return undefined; }
    if (saved?.phase !== 'complete') {
      notify('發布結果尚未保存，請重新進入管理頁恢復處理。');
      return undefined;
    }
    for (const row of finished.published) {
      const occurrenceId = idOf(row.base);
      try {
        const old = mockApi.loadChecklist(occurrenceId);
        mockApi.saveChecklist(occurrenceId, retainChecks(row,old));
      } catch { /* Browser storage can be disabled in the preview. */ }
    }
    return saved.results;
  }
  useEffect(()=>{
    const timer = setTimeout(()=>{
      for (const op of Object.values(publicationState(plan).operations)) {
        if (op.phase!=='accepted' || recoveryAttempted.current.has(op.operationId)) continue;
        recoveryAttempted.current.add(op.operationId);
        try {
          const committed = mockApi.loadPlan(today);
          const current = getPublication(publicationState(committed),op.operationId);
          if (current?.phase !== 'accepted') continue;
          const results = completeAccepted(committed,op.operationId,taipeiTime());
          if (results) notify('已恢復處理先前的發布操作，請至發布歷程查看逐場結果。');
        } catch { notify('發布結果仍在確認中，請重新進入管理頁後再試。'); }
      }
    },0);
    return ()=>clearTimeout(timer);
  // Re-entry simulates the mock worker resuming an accepted operation. The
  // history query itself remains read-only and never submits another command.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[plan]);
  function confirm() {
    const current = taipeiTime();
    if (mixed || !operationId) return;
    let accepted: PublicationPlan;
    try { accepted = acceptPlanPreview(plan,operationId); }
    catch { notify('發布預覽已失效，請重新預覽。'); show([]); return; }
    if (!change(accepted)) return;
    // Read the committed version before resolving; a reload during this gap
    // retains the accepted operation and its locks for later inspection.
    let committed: PublicationPlan;
    try {
      committed = mockApi.loadPlan(today);
      if (getPublication(publicationState(committed),operationId)?.phase !== 'accepted') throw new Error('not accepted');
    } catch { notify('無法確認發布受理狀態，請稍後查詢。'); show([]); return; }
    const results = completeAccepted(committed,operationId,current);
    if (!results) { show([]); return; }
    const done = results.filter(result=>result.status==='published').map(result=>result.occurrenceId);
    select(selected.filter(id=>!done.includes(id)));
    show([]);
    const failed = results.filter(result=>result.status==='rejected');
    notify('已發布 ' + done.length + ' 場。' + (failed.length ? '另有 ' + failed.length + ' 場未發布，已保留草稿。' : '') + '模擬預覽不會寄信。');
  }
  return <section className={s.screen}>
    <div className={s.heading}>
      <div><h2>管理排班</h2><p>{role === 'manager' ? '台北家教會管理者' : '服事表編輯者'} · 預覽身分</p></div>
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
      <button className={s.primary} disabled={!selected.length} onClick={()=>openPreview(selected)}>批次發布</button>
    </div>
    {!visible.length && <div className={s.empty}><CalendarOff/>這週沒有符合條件的場次</div>}
    {visible.map(row=>{
      const {base,draft,live}=row;
      const id = idOf(base);
      const item = draft ?? live;
      const {start:from,end:to}=bounds(base);
      const report = review(row,plan,now,others);
      const locked = Object.hasOwn(publicationState(plan).locks,id);
      const conflict = live && assignments(live).some(a=>plan.blocks.some(b=>b.name===a.name && overlaps(b,bounds(base))));
      const summary = item?.positions.map(p=>p.name+' '+p.servants.map(person=>person.status==='assigned'?person.displayName:'待重新安排').join('、'));
      const members = membersFor(plan,today);
      const inactiveLive = !report.ended ? live?.positions.flatMap(position=>position.servants.flatMap(person=>{
        if (person.status!=='assigned') return [];
        const profile = members.find(member=>member.memberId===personId(person,members));
        return profile && membershipAt(profile,now)==='ineligible' ? [position.name+' · '+person.displayName+'（會籍已失效）'] : [];
      })) ?? [] : [];
      return <article className={s.card} key={id}>
        <div className={s.cardTop}>
          <input type="checkbox" aria-label={'勾選'+title(row)} disabled={!draft || locked} checked={selected.includes(id)} onChange={()=>toggle(id)}/>
          <div className={s.fill}><h3>{base.occurrence.meetingName}<span className={s.tag} data-state={statuses.indexOf(status(row))}>{status(row)}</span></h3>
            <p><Clock3 size={15}/>{dateText(from)} {from.slice(11)} – {from.slice(0,10)!==to.slice(0,10)?'翌日 ':''}{to.slice(11)}{report.ended?' · 已結束':''}</p>
          </div>
          <div className={s.actions}>
            <button className={s.outline} disabled={locked} onClick={()=>{edit(row);notify('');}}>
              {item?<Pencil size={15}/>:<Plus size={16}/>}{report.ended?'歷史補登':item?'編輯排班':'開始排班'}
            </button>
            {draft && <button className={s.primary} disabled={locked} onClick={()=>openPreview([id])}>預覽發布</button>}
          </div>
        </div>
        <div className={s.summary}>
          {summary?.length ? summary.map(label=><span key={label}>{label}</span>) :
            <span>{item?'本場無需安排服事':'尚未安排崗位與服事人員'}</span>}
        </div>
        {locked && <p className={s.warning}>發布結果確認中；此場暫時無法編輯或再次發布，請至發布歷程查詢。</p>}
        {inactiveLive.map(label=><p className={s.warning} key={label}>已發布指派：{label}</p>)}
        {conflict && !report.ended && draft && <p className={s.warning}>目前已發布的指派與不可服事時段重疊，發布變更前仍保留原指派。</p>}
        {[...report.warnings,...report.errors].map(w=><p key={w} className={s.warning}>{w}</p>)}
      </article>;
    })}
    {editing && <Editor session={editing} plan={plan} now={now} others={others} close={()=>edit(undefined)}
      change={next=>{
        try { assertOccurrenceWritable(publicationState(plan),idOf(editing.base)); }
        catch { notify('此場發布結果確認中，不能修改草稿。'); return false; }
        if (!change(next)) return false;
        const id = idOf(editing.base);
        if (!next.drafts[id]) select(selected.filter(x=>x!==id));
        notify(next.drafts[id]?'已儲存草稿，會員仍只看得到已發布的安排。':'已清除草稿。');
        edit(undefined);
        return true;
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
        {list==='history' && <><h3>發布操作結果</h3>{Object.values(publicationState(plan).operations).filter(op=>op.phase!=='preview').reverse().map(op=><div className={s.role} key={op.operationId}>
          <h3>{op.phase==='accepted'?'發布結果確認中':'發布結果'} · {op.actorId==='manager'?'管理者':'編輯者'}</h3>
          <p>操作識別：{op.operationId}</p>
          {op.results.map(result=><p key={result.occurrenceId}>{result.occurrenceId}：{result.status==='pending'?'確認中':result.status==='published'?'已發布':'未發布 · '+result.reason}</p>)}
          {op.phase==='accepted' && <button className={s.outline} onClick={()=>{
            try {
              const latest = getPublication(publicationState(mockApi.loadPlan(today)),op.operationId);
              notify(latest ? '原操作目前'+(latest.phase==='accepted'?'仍在確認中。':'已有結果，請重新載入檢視。') : '找不到原操作。');
              openList(undefined);
            } catch { notify('無法查詢發布結果，請稍後再試。'); }
          }}>重新查詢</button>}
        </div>)}
        <h3>發布異動</h3>{plan.history.length ? plan.history.map((entry,i)=><div className={s.role} key={i}>
          <h3>{entry.label}</h3><p>{stamp(entry.time)} 模擬發布</p><p>{entry.changes.join('、')||'無崗位'}</p>
          <p>模擬通知　{entry.recipients.join('、')||'無'}</p>
          {entry.after && <details><summary>查看發布前後與更正原因</summary>
            <p>發布前：{entry.before ? entry.before.positions.map(p=>p.name+'：'+p.servants.map(person=>person.status==='assigned'?person.displayName:'待重新安排').join('、')).join('；') || '無崗位' : '尚未發布'}</p>
            <p>發布後：{entry.after.positions.map(p=>p.name+'：'+p.servants.map(person=>person.status==='assigned'?person.displayName:'待重新安排').join('、')).join('；') || '無崗位'}</p>
            {Object.entries(entry.reasons ?? {}).map(([key,reason])=><p key={key}>{key}：{reason}</p>)}
          </details>}</div>):<p>尚無此次預覽的發布紀錄。</p>}</>}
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

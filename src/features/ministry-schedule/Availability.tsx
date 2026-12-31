import {useEffect, useRef, useState, type ReactNode} from 'react';
import {CalendarOff, Clock3, Pencil, Plus, X} from 'lucide-react';
import {member, shift, taipeiTime, weekday} from './mock';
import {bounds, membersFor, monday, overlaps, spanText, validateBlock, weekSessions, withdraw, type Block, type Plan} from './planning';
import s from './planning.module.css';

export function Panel({title, close, children}: {title:string; close:()=>void; children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = ref.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  return <dialog className={s.panel} ref={ref} onCancel={close} aria-label={title}>
    <div className={s.panelHead}><h2>{title}</h2><button aria-label="關閉" onClick={close}><X size={21}/></button></div>
    {children}
  </dialog>;
}

export type ScreenProps = {plan:Plan; now:string; change:(next:Plan)=>boolean};

export function Availability({plan,now,change}: ScreenProps) {
  const [form, edit] = useState<Block>();
  const [removing, remove] = useState<Block>();
  const [error, setError] = useState('');
  const [message, notify] = useState('');
  const [history, showHistory] = useState(false);
  const memberId = membersFor(plan, now.slice(0,10)).find(person => person.name === member)?.memberId;
  const personal = plan.blocks.filter(b => b.memberId ? b.memberId === memberId : b.name === member).sort((a,b)=>a.start.localeCompare(b.start));
  const active = personal.filter(b => b.end > now);
  const past = personal.filter(b => b.end <= now).reverse();
  const original = personal.find(b => b.id === form?.id);
  const started = original && original.start <= now;
  const tomorrow = shift(now.slice(0,10),1);
  function overlappingAssignment(block:Block) {
    if (!block.start || !block.end || validateBlock(block,personal,now)) return;
    const first = monday(shift(block.start.slice(0,10),-1));
    for (let day=first; day<=block.end.slice(0,10); day=shift(day,7)) {
      const match = weekSessions(day, plan, now.slice(0,10)).find(row =>
        row.live && overlaps(block,bounds(row.live)) && row.live.positions.some(p => p.servants.some(person=>person.isMe)));
      if (match) return match.base.occurrence.meetingName;
    }
  }
  const preview = form && overlappingAssignment(form);
  function open(block:Block) { edit(block); setError(''); notify(''); }
  function update(block:Block, replacement:Block | null) {
    const blocks = plan.blocks.filter(b=>b.id!==block.id);
    if (replacement) blocks.push(replacement);
    if (!change({...plan,blocks})) return false;
    edit(undefined);
    remove(undefined);
    return true;
  }
  return <section className={s.screen}>
    <div className={s.heading}>
      <div><h2>我的不可服事時段</h2><p>以台北時間為準。已排定的服事會保留，請與排班同工商量調整。</p></div>
      <button className={s.primary} onClick={()=>open({id:crypto.randomUUID(),name:member,memberId,start:tomorrow+'T09:00',end:tomorrow+'T12:00'})}>
        <Plus size={18}/>新增時段
      </button>
    </div>
    {message && <p className={s.notice} role="status">{message}</p>}
    <div className={s.pills}>
      <button aria-pressed={!history} onClick={()=>showHistory(false)}>目前與未來 · {active.length}</button>
      <button aria-pressed={history} onClick={()=>showHistory(true)}>已結束 · {past.length}</button>
    </div>
    {(history ? past : active).map(b => <article key={b.id} className={s.block}>
      <div className={s.date}><b>{b.start.slice(8,10)}</b>週{'日一二三四五六'[weekday(b.start.slice(0,10))]}</div>
      <div className={s.fill}><h3>{b.start.slice(0,4)} 年 {Number(b.start.slice(5,7))} 月 {Number(b.start.slice(8,10))} 日
        <span className={s.tag}>{history ? '已結束' : b.start <= now ? '進行中' : '尚未開始'}</span></h3>
        <p><Clock3 size={15}/>{b.start.slice(11)} – {b.start.slice(0,10) === b.end.slice(0,10) ? '' : b.end.slice(0,10).replaceAll('-','/') + ' '}{b.end.slice(11)}</p>
      </div>
      {!history && <div className={s.actions}>
        <button className={s.outline} onClick={()=>open(b)}><Pencil size={15}/>修改</button>
        <button className={s.link} onClick={()=>remove(b)}>撤回</button>
      </div>}
    </article>)}
    {!(history ? past : active).length && <div className={s.empty}><CalendarOff/>目前沒有{history?'已結束的':'已登記的'}時段</div>}
    {form && <Panel title={original ? '修改不可服事時段' : '新增不可服事時段'} close={()=>edit(undefined)}>
      <form onSubmit={e=>{
        e.preventDefault();
        const issue = validateBlock(form,personal,taipeiTime());
        if (issue) return setError(issue);
        if (!update(form,form)) return;
        showHistory(false);
        notify(original ? '時段已更新。' : '已新增不可服事時段。');
      }}>
        <div className={s.body}>
          <p>台北時間（UTC+8）</p>
          <label>開始時間<input required type="datetime-local" disabled={started} value={form.start} onChange={e=>{edit({...form,start:e.target.value});setError('');}}/></label>
          <label>結束時間<input required type="datetime-local" value={form.end} onChange={e=>{edit({...form,end:e.target.value});setError('');}}/></label>
          {started && <p>時段已開始，僅能修改結束時間。</p>}
          {preview && <p className={s.warning}>與已排定的{preview}重疊，原指派仍會保留。</p>}
          {error && <p role="alert" className={s.error}>{error}</p>}
        </div>
        <div className={s.footer}><button type="button" className={s.outline} onClick={()=>edit(undefined)}>取消</button>
          <button className={s.primary}>儲存時段</button></div>
      </form>
    </Panel>}
    {removing && <Panel title="撤回不可服事時段" close={()=>remove(undefined)}>
      <div className={s.body}><h3>{spanText(removing)}</h3>
        <p>{removing.start<=now ? '將立即結束並保留已經過的時段。' : '撤回後，排班同工可在這段時間安排你的服事。'}</p></div>
      <div className={s.footer}><button className={s.outline} onClick={()=>remove(undefined)}>取消</button>
        <button className={s.primary} onClick={()=>{
          const replacement = withdraw(removing,taipeiTime());
          if (replacement === removing) { remove(undefined); notify('時段已結束，無法撤回。'); return; }
          if (!update(removing,replacement)) return;
          notify(replacement ? '已結束時段，過去的紀錄已保留。' : '已撤回時段。');
        }}>確認撤回</button></div>
    </Panel>}
  </section>;
}

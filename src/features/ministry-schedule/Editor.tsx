import {useState} from 'react';
import {Check, Plus, Search, Trash2, X} from 'lucide-react';
import {definitions, meetingIndex, taipeiTime, type Schedule} from './mock';
import {candidatesAt, membershipAt} from './members';
import {arrangePeople, bounds, equivalent, idOf, membersFor, overlaps, personId, personRows, review, saveDraft, spanText, type PersonRow, type Session} from './planning';
import {Panel, type ScreenProps} from './Availability';
import s from './planning.module.css';

type Props = ScreenProps & {session:Session; others:Schedule[]; close:()=>void};
export function Editor({session, plan, now, change, others, close}: Props) {
  const {base,draft,live} = session;
  const id = idOf(base);
  const [rows, setRows] = useState<PersonRow[]>(()=>personRows(draft ?? live));
  const [positionIds, setPositionIds] = useState(()=>new Map((draft??live)?.positions.map(p=>[p.name,p.positionId])));
  const [reasons, setReasons] = useState(plan.reasons[id] ?? {});
  const [choosing, setChoosing] = useState<string>();
  const [query, search] = useState('');
  const [error, showError] = useState('');
  const [discard, askDiscard] = useState(false);
  const item = arrangePeople(base, rows);
  const catalog = definitions(meetingIndex(base),plan.catalog);
  const roles = catalog.filter(r=>!r.deleted).map(r=>r.name);
  for (const p of item.positions) {
    p.positionId = positionIds.get(p.name) ?? catalog.find(r=>!r.deleted && r.name===p.name)?.id ?? p.positionId;
  }
  const validPlan = {...plan,reasons:{...plan.reasons,[id]:reasons}};
  const report = review({...session,draft:item}, validPlan, now, others);
  const unavailable = plan.blocks.filter(b => overlaps(b, bounds(base)));
  const changed = !equivalent(item,draft ?? live ?? arrangePeople(base,[]));
  const unselected = roles.filter(name => !rows.some(row=>row.role===name));
  const members = membersFor(plan,now.slice(0,10));
  const choices = candidatesAt(members,report.ended ? bounds(base).start : now,query,{group:true,phoneLast3:true,shortCode:true});
  function choose(role?:string) { setChoosing(role); search(''); }
  function update(role:string, replacement?:PersonRow) {
    if (!replacement) {
      const ids = new Map(positionIds);
      ids.delete(role);
      setPositionIds(ids);
    }
    setRows(rows.flatMap(row=>row.role!==role ? [row] : replacement ? [replacement] : []));
    showError('');
  }
  return <Panel title={base.occurrence.meetingName + (report.ended ? ' · 歷史補登' : ' · 編輯排班')} close={close}>
    <div className={s.body}>
      <p>{spanText(bounds(base))}　台北時間</p>
      {unavailable.length>0 && <div className={s.warning}>此時段不可服事
        {unavailable.map(b=><div key={b.id}>{b.name}　{spanText(b)}</div>)}</div>}
      {rows.map(({role,people})=><div className={s.role} key={role}>
        <div className={s.line}><h3>{role}</h3>
          <button aria-label={'移除崗位'+role} onClick={()=>{update(role);choose();}}><Trash2 size={16}/></button></div>
        <div className={s.chips}>
          {people.map((person,index)=>{
            const name = person.status==='assigned' ? person.displayName : person.status==='deleted_member' ? '已刪除的會員' : '待重新安排';
            const profile = person.status==='assigned' ? members.find(item=>item.memberId===personId(person,members)) : undefined;
            const identity = profile && members.filter(item=>item.name===profile.name).length>1 ? `${name} · ${profile.group ?? ''} · ${profile.shortCode ?? ''}` : name;
            const membership = profile && !report.ended ? membershipAt(profile,now) : 'eligible';
            const label = identity + (membership==='ineligible' ? '（會籍已失效）' : membership==='unknown' ? '（會籍待確認）' : '');
            return <button key={personId(person,members) ?? index} onClick={()=>update(role,{role,people:people.filter((_,i)=>i!==index)})}
              aria-label={'移除'+role+label}>{label}<X size={14}/></button>;
          })}
          <button className={s.add} aria-label={'指派'+role} aria-expanded={choosing===role}
            onClick={()=>choose(choosing===role ? undefined : role)}><Plus size={15}/>選人</button>
        </div>
        {choosing===role && <div className={s.picker}>
          <div className={s.line}><Search size={17}/><input type="search" placeholder="搜尋會員姓名" aria-label="搜尋會員姓名" value={query} onChange={e=>search(e.target.value)}/>
            <button onClick={()=>choose()}><Check size={16}/>完成</button></div>
          <div className={s.chips}>
            {choices.map(choice=>{
              const selected = people.some(person=>personId(person,members)===choice.memberId);
              const blocked = !report.ended && unavailable.some(b=>b.memberId ? b.memberId===choice.memberId : b.name===choice.name) &&
                !live?.positions.some(position=>position.name===role && position.servants.some(person=>personId(person,members)===choice.memberId));
              const detail = [choice.group,choice.phoneLast3 ? '•••'+choice.phoneLast3 : undefined,choice.shortCode].filter(Boolean).join(' · ');
              return <button key={choice.memberId} disabled={selected||blocked||!choice.selectable}
                onClick={()=>update(role,{role,people:[...people,{status:'assigned',displayName:choice.name,memberId:choice.memberId,isMe:choice.memberId==='member-1'}]})}>
                {choice.name}{detail ? ' · '+detail : ''}{selected ? ' · 已選' : blocked ? ' · 不可服事' : choice.reason ? ' · '+choice.reason : ''}
              </button>;
            })}
            {!choices.length && <p>查無符合的會員</p>}
          </div>
        </div>}
      </div>)}
      {unselected.length>0 && <div className={s.role}>
        <h3>{rows.length ? '加入其他崗位' : '選擇本場崗位'}</h3>
        <div className={s.chips}>{unselected.map(name=><button key={name} className={s.add}
          onClick={()=>{ setRows([...rows,{role:name,people:[]}]); choose(name); showError(''); }}><Plus size={15}/>{name}</button>)}</div>
      </div>}
      {!rows.length && <p>不選崗位即可儲存「本場無需安排服事」。</p>}
      {report.warnings.map(w=><p className={s.warning} key={w}>{w}</p>)}
      {report.reasons.map(key=><label key={key}>{key} 更正原因<input type="text" value={reasons[key] ?? ''}
        onChange={e=>{setReasons({...reasons,[key]:e.target.value});showError('');}}/></label>)}
      {error && <p className={s.error} role="alert">{error}</p>}
      {discard && <p className={s.warning}>{live?'將回復最近一次發布的安排。':'將清除這場草稿，回到尚未排班。'}</p>}
    </div>
    <div className={s.footer}>
      {draft && <button className={s.link} onClick={()=>{
        if (!discard) return askDiscard(true);
        change({...plan,drafts:{...plan.drafts,[id]:null},reasons:{...plan.reasons,[id]:{}}});
      }}>{discard?'確認放棄':'放棄變更'}</button>}
      <button className={s.outline} onClick={()=>discard ? askDiscard(false) : close()}>取消</button>
      {!discard && <button className={s.primary} disabled={!!live && !draft && !changed} onClick={()=>{
        const current = review({...session,draft:item},validPlan,taipeiTime(),others);
        if (current.draftErrors.length) return showError(current.draftErrors.join(' '));
        change(saveDraft(plan,session,item,reasons));
      }}>儲存草稿</button>}
    </div>
  </Panel>;
}

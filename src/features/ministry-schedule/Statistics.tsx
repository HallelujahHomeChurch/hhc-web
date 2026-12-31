import {useMemo,useState} from 'react';
import {ChevronRight, Search} from 'lucide-react';
import {Panel,type ScreenProps} from './Availability';
import {shift} from './mock';
import {stamp} from './planning';
import {statistics} from './counts';
import s from './planning.module.css';

export function Statistics({plan,now}:ScreenProps) {
  const today=now.slice(0,10);
  const [range,setRange]=useState({from:shift(today,-29),to:today});
  const [query,search]=useState('');
  const [filter,show]=useState('全部');
  const [memberId,select]=useState('');
  const {from,to}=range;
  const error=!from||!to?'請選擇完整的日期區間。':from>to?'結束日期不能早於開始日期。':'';
  const rows=useMemo(()=>error?[]:statistics(plan,now,from,to),[plan,now,from,to,error]);
  const total=rows.reduce((n,r)=>n+r.count,0);
  const pending=rows.reduce((n,r)=>n+r.pending,0);
  const zero=rows.filter(r=>!r.count&&!r.pending&&!r.membershipUnknown).length;
  const shown=rows.filter(r=>r.name.includes(query.trim()) && (filter==='全部' ||
    (filter==='資格待確認'?r.pending>0||r.membershipUnknown:!r.count&&!r.pending&&!r.membershipUnknown)));
  const person=rows.find(row=>row.memberId===memberId);
  const label=(row:typeof rows[number]) => rows.filter(other=>other.name===row.name).length > 1
    ? [row.name,row.group,row.shortCode].filter(Boolean).join(' · ') : row.name;
  const max=rows[0]?.count||1;
  return <section className={s.screen}>
    <div className={s.heading}><div><h2>服事次數統計</h2>
      <p>依台北時間的場次開始日統計，僅計已結束且已發布的安排。同場兼任兩個崗位計兩次。</p></div></div>
    <div className={s.filters}>
      <div className={s.dates}>
        <input aria-label="開始日期" type="date" value={from} onChange={e=>setRange({...range,from:e.target.value})}/> 至
        <input aria-label="結束日期" type="date" value={to} onChange={e=>setRange({...range,to:e.target.value})}/>
      </div>
      <div className={s.actions}>
        <button className={s.outline} onClick={()=>setRange({from:shift(today,-29),to:today})}>近 30 天</button>
        <button className={s.outline} onClick={()=>setRange({from:today.slice(0,7)+'-01',to:today})}>本月</button>
        <button className={s.outline} onClick={()=>setRange({from:shift(today.slice(0,7)+'-01',0,-1),to:shift(today.slice(0,7)+'-01',-1)})}>上月</button>
      </div>
    </div>
    {error ? <p className={s.error} role="alert">{error}</p> : <>
      <div className={s.metrics}>
        <div>服事總次數<b>{total}</b></div><div>參與人數<b>{rows.filter(r=>r.count).length}</b></div>
        <div>零次會員<b>{zero}</b></div><div>待確認次數<b>{pending}</b></div>
      </div>
      {(pending>0 || rows.some(row=>row.membershipUnknown)) && <p className={s.warning}>部分會籍歷程不完整，待確認的指派暫不計次，相關會員也不列入零次名單。</p>}
      <div className={s.search}>
        <label><Search size={16}/><input aria-label="搜尋會員" type="search" placeholder="搜尋會員姓名" value={query} onChange={e=>search(e.target.value)}/></label>
        <select aria-label="統計篩選" value={filter} onChange={e=>show(e.target.value)}><option>全部</option><option>零次會員</option><option>資格待確認</option></select>
      </div>
      <div className={s.table}>
        <div><span>會員 · {shown.length} 人</span><span>服事次數</span><span>待確認</span></div>
        {shown.map(row=><button key={row.memberId} onClick={()=>select(row.memberId)}>
          <span>{label(row)}{row.inactive && <small>已離會</small>}{row.membershipUnknown && <small>會籍歷程待確認</small>}</span>
          <span><i style={{width:row.count/max*75+'%'}}/>{row.count}</span>
          <span>{row.pending||'—'}</span><ChevronRight size={16}/>
        </button>)}
        {!shown.length && <p className={s.empty}>查無符合條件的會員</p>}
      </div>
    </>}
    {person && <Panel title={label(person)+' · 服事明細'} close={()=>select('')}>
      <div className={s.body}><h3>已確認 {person.count} 次 · 待確認 {person.pending} 次</h3>
        <p>{from} 至 {to}　{person.inactive?'已離會':'目前會籍有效'}</p>
        {person.details.slice().reverse().map(d=><div key={d.start+d.positionId} className={s.role}>
          <strong>{d.meeting} · {d.role}</strong>{d.pending&&<span className={s.tag} data-state="1">資格待確認</span>}
          <p>{stamp(d.start)}</p>
        </div>)}
        {!person.details.length && <p className={s.empty}>這段期間沒有服事紀錄</p>}
      </div>
    </Panel>}
  </section>;
}

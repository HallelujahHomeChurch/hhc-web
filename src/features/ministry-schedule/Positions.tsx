import {useState} from 'react';
import {ArrowDown, ArrowUp, ClipboardList, Pencil, Plus, Trash2, X} from 'lucide-react';
import {definitions, meetings, taipeiTime, type Role} from './mock';
import {Panel, type ScreenProps} from './Availability';
import s from './planning.module.css';

export function Positions({plan,change}:ScreenProps) {
  const [meeting,setMeeting] = useState(0);
  const [form,edit] = useState<Role>();
  const [removing,remove] = useState<Role>();
  const [error,warn] = useState('');
  const [message,notify] = useState('');
  const all = definitions(meeting,plan.catalog);
  const active = all.filter(r=>!r.deleted);
  const original = active.find(r=>r.id===form?.id);
  function save(role:Role) {
    const list = all.some(r=>r.id===role.id) ? all.map(r=>r.id===role.id?role:r) : [...all,role];
    if (!change({...plan,catalog:{...plan.catalog,[meeting]:list}})) return;
    notify('已'+(role.deleted?'刪除':'儲存')+'「'+role.name+'」。');
    edit(undefined); remove(undefined);
  }
  function open(role:Role) {edit(role); warn(''); notify('');}
  function move(i:number,delta:number) {
    if (!form) return;
    const items = [...form.items];
    items.splice(i+delta,0,...items.splice(i,1));
    edit({...form,items});
  }
  return <section className={s.screen}>
    <div className={s.heading}>
      <div><h2>服事崗位管理</h2><p>依聚會設定崗位與準備清單。修改範本不會改動已發出的清單。</p></div>
      <button className={s.primary} onClick={()=>open({id:crypto.randomUUID(),name:'',items:[]})}><Plus size={17}/>新增崗位</button>
    </div>
    <div className={s.filters}>
      <label>聚會　<select aria-label="聚會" value={meeting} onChange={e=>{setMeeting(Number(e.target.value));notify('');}}>
        {meetings.map((m,i)=><option key={m} value={i}>{m}</option>)}</select></label>
      <span>共 {active.length} 個崗位 · {active.filter(r=>r.items.length).length} 份範本</span>
    </div>
    {message && <p className={s.notice} role="status">{message}</p>}
    <div className={s.tiles}>
      {active.map(role=><article className={s.card} key={role.id}>
        <div className={s.line}><h3>{role.name}</h3>
          <button aria-label={'刪除'+role.name} onClick={()=>remove(role)}><Trash2 size={17}/></button></div>
        {role.items.length ? <ol>{role.items.map((item,i)=><li key={i}>{item}</li>)}</ol> : <p>尚未設定準備清單</p>}
        <div className={s.line}>
          <button className={s.link} onClick={()=>open(role)}><Pencil size={15}/>編輯崗位</button>
          <button className={s.outline} onClick={()=>open(role)}><ClipboardList size={16}/>Checklist 範本 · {role.items.length}</button>
        </div>
      </article>)}
    </div>
    {!active.length && <p className={s.empty}>這個聚會還沒有崗位，請先新增。</p>}
    {form && <Panel title={original?'編輯崗位與 Checklist 範本':'新增崗位'} close={()=>edit(undefined)}>
      <form onSubmit={e=>{
        e.preventDefault();
        const name=form.name.trim(), items=form.items.map(t=>t.trim());
        if (!name) return warn('請填寫崗位名稱。');
        if (active.some(r=>r.id!==form.id && r.name===name)) return warn('這個聚會已有同名崗位。');
        if (items.some(t=>!t)) return warn('請填寫或移除空白項目。');
        const names=original && original.name!==name ? [...original.names??[],{until:taipeiTime(),name:original.name}] : form.names;
        save({...form,name,items,names});
      }}>
        <div className={s.body}>
          <p>{meetings[meeting]}</p>
          <label>崗位名稱<input value={form.name} onChange={e=>edit({...form,name:e.target.value})}/></label>
          <div className={s.role}><h3>Checklist 範本</h3><p>可調整順序。未設定項目時，發布後不會建立個人清單。</p></div>
          {form.items.map((value,i)=><div className={s.taskRow} key={i}>
            <span>{i+1}</span>
            <input aria-label={'項目'+(i+1)} value={value} onChange={e=>edit({...form,items:form.items.map((v,j)=>i===j?e.target.value:v)})}/>
            <button type="button" disabled={!i} aria-label={'上移項目'+(i+1)} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
            <button type="button" disabled={i===form.items.length-1} aria-label={'下移項目'+(i+1)} onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
            <button type="button" aria-label={'移除項目'+(i+1)} onClick={()=>edit({...form,items:form.items.filter((_,j)=>i!==j)})}><X size={16}/></button>
          </div>)}
          <button type="button" className={s.link} onClick={()=>edit({...form,items:[...form.items,'']})}><Plus size={17}/>新增項目</button>
          {error && <p className={s.error} role="alert">{error}</p>}
        </div>
        <div className={s.footer}><button type="button" className={s.outline} onClick={()=>edit(undefined)}>取消</button>
          <button className={s.primary}>儲存設定</button></div>
      </form>
    </Panel>}
    {removing && <Panel title={'刪除「'+removing.name+'」？'} close={()=>remove(undefined)}>
      <div className={s.body}>保留已發布的指派與歷史紀錄。新場次不能再選用，僅在草稿中的崗位須移除後才能發布。</div>
      <div className={s.footer}><button className={s.outline} onClick={()=>remove(undefined)}>取消</button>
        <button className={s.primary} onClick={()=>save({...removing,deleted:true})}>確認刪除</button></div>
    </Panel>}
  </section>;
}

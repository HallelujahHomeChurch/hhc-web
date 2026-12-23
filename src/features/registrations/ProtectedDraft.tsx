import {useLayoutEffect,useContext,useEffect,useRef,useState} from 'react';
import {useAccountIdentity} from '@/components/layout/AccountControl';
import {familyRequest,type AnnualScope} from './household';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';
import {validId,type Auth} from './annual';

type Target=AnnualScope&{scopeId?:string;entryId?:string;subjectId?:string;kind:'signup'|'append'|'person'};
type Status='empty'|'offered'|'reading'|'changed'|'error'|'saved'|'saving'|'unsaved'|'expired';
type Slot={key:string;stamp:string;tag:string};
type Loaded<T>={values:T;expiresAt:string};
async function digest(value:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
function pointers(key:string){
  return (sessionStorage.getItem(key)??'').split('/').filter(validId).slice(0,2);
}
function keep(key:string,ids:string[]){
  if(ids.length)sessionStorage.setItem(key,ids.join('/'));
  else sessionStorage.removeItem(key);
}

// Removal is idempotent. Unconfirmed removals are never offered for
// restoration. Retry with the same identity and IDs, including after reload.
const dropping=new Set<string>();
function clean(auth:Auth,event:AnnualScope,key:string,ids:string[]=[]){
  const trash=key+'.drop';
  const pending=()=> (sessionStorage.getItem(trash)??'').split('/').filter(validId);
  const queued=Array.from(new Set([...pending(),...ids]));
  keep(trash,queued);
  for(const operationId of queued){
    if(dropping.has(operationId)||document.hidden)continue;
    dropping.add(operationId);
    void familyRequest<{removed:boolean}>(auth,event,'draftDrop',{operationId},new AbortController().signal)
      .then(r=>{if(r?.removed)keep(trash,pending().filter(id=>id!==operationId));})
      .catch(()=>{}).finally(()=>dropping.delete(operationId));
  }
}

// The tab holds only random operation IDs, never input values or photo bytes.
// A new encrypted envelope replaces the previous one only after acknowledgement.
export function useProtectedDraft<T extends object>({auth,target,partition,version,previousNameEditor,values,enabled,paused=false,restore}:{
  partition?:string;previousNameEditor?:boolean;
  auth:Auth;target:Target;version:unknown;values?:T;enabled:boolean;paused?:boolean;restore:(values:T)=>boolean|null;
}){
  const owner=useAccountIdentity();
  const masked=useContext(RegistrationMasked);
  const active=!!owner&&enabled;
  const {eventId,eventVersion,scopeId,entryId,subjectId,kind}=target;
  const source=JSON.stringify([owner,eventId,eventVersion,scopeId,entryId,subjectId,kind,...(partition?[partition]:[])]);
  const tag=JSON.stringify([source,version]);
  const content=values?JSON.stringify(values):undefined;
  const [place,setPlace]=useState<Slot>();
  const slot=active&&place?.tag===tag?place:undefined;
  const [status,setStatus]=useState<Status>('empty');
  const [expires,expire]=useState(0);
  const [acknowledged,ack]=useState<string>();
  const [retry,again]=useState(0);
  const latest=useRef({paused,masked,content,restore});
  useLayoutEffect(()=>{latest.current={paused,masked,content,restore};});
  const job=useRef<AbortController|null>(null);
  const stored=useRef<{content:string;id:string}|undefined>(undefined);

  const saving=useRef<{content:string;id:string}|undefined>(undefined);
  const suspended=masked||paused;
  const offered=status==='offered'||status==='reading'||status==='error'||status==='changed';

  useEffect(()=>{
    if(!active)return;
    let live=true;
    Promise.all([digest(source),digest(tag)]).then(([id,stamp])=>{
      if(!live)return;
      const key='annual.v1.'+id;
      const ids=pointers(key);
      setPlace({key,stamp,tag});
      stored.current=undefined;
      ack(undefined);
      saving.current=undefined;
      setStatus(ids.length?'offered':'empty');
    }).catch(()=>{if(live)setStatus('unsaved');});
    return ()=>{live=false;job.current?.abort();job.current=null;};
  },[source,tag,active]);
  useEffect(()=>{
    if(status!=='saved'||!expires)return;
    const timer=setTimeout(()=>setStatus('expired'),Math.min(1200000,Math.max(0,expires-Date.now())));
    return ()=>clearTimeout(timer);
  },[status,expires]);

  useEffect(()=>{
    if(!slot)return;
    function online(){
      if(!slot||document.hidden)return;
      try{clean(auth,{eventId,eventVersion},slot.key);}catch{setStatus('unsaved');}
    }
    online();
    window.addEventListener('online',online);
    document.addEventListener('visibilitychange',online);
    return ()=>{
      window.removeEventListener('online',online);
      document.removeEventListener('visibilitychange',online);
    };
  },[slot,auth,eventId,eventVersion]);
  useEffect(()=>{
    if(!slot||offered)return;
    const {key,stamp}=slot;
    const event={eventId,eventVersion};
    // Resolve the visible state after the tab pointer has been reconciled.
    function reconciled(state:Status){
      queueMicrotask(()=>{
        if(latest.current.content!==content||job.current)return;
        ack(stored.current?.content);
        setStatus(state);
      });
    }
    try{
      if(saving.current&&saving.current.content!==content){
        const obsolete=saving.current.id;
        job.current?.abort();
        job.current=null;
        saving.current=undefined;
        keep(key,pointers(key).filter(id=>id!==obsolete));
        clean(auth,event,key,[obsolete]);
        reconciled(stored.current?'saved':'empty');
      }
      if(!content&&stored.current&&!suspended){
        stored.current=undefined;
        const ids=pointers(key);
        keep(key,[]);
        clean(auth,event,key,ids);
        reconciled('empty');
      }
    }catch{reconciled('unsaved');return;}
    if(suspended||!content||content===stored.current?.content||job.current)return;
    const timer=setTimeout(async()=>{
      if(document.hidden||latest.current.content!==content||job.current)return;
      const work=new AbortController();
      job.current=work;
      try{
        const operationId=crypto.randomUUID();
        const previous=stored.current?.id;
        const obsolete=pointers(key).filter(id=>id!==previous);
        saving.current={content,id:operationId};
        keep(key,previous?[operationId,previous]:[operationId]);
        clean(auth,event,key,obsolete);
        setStatus('saving');
        const fields={scopeId,entryId,subjectId,stamp,operationId};
        const {expiresAt}=await familyRequest<{expiresAt:string}>(auth,event,'draftSave',{...fields,data:JSON.parse(content)},work.signal)
          .catch(async(error)=>{
            if(work.signal.aborted||error?.status<500)throw error;
            return familyRequest<Loaded<T>>(auth,event,'draftLoad',fields,work.signal);
          });
        if(!(Date.parse(expiresAt)>Date.now()))throw Error();
        if(job.current!==work||latest.current.content!==content||pointers(key)[0]!==operationId)return;
        keep(key,[operationId]);
        stored.current={content,id:operationId};
        ack(content);
        saving.current=undefined;
        expire(Date.parse(expiresAt));
        setStatus('saved');
        if(previous)clean(auth,event,key,[previous]);
      }catch{
        if(!work.signal.aborted)setStatus('unsaved');
      }finally{if(job.current===work)job.current=null;}
    },1250);
    return ()=>clearTimeout(timer);
  },[auth,content,slot,offered,suspended,scopeId,entryId,subjectId,eventId,eventVersion,retry]);

  function discard(){
    job.current?.abort();
    job.current=null;
    saving.current=undefined;
    stored.current=undefined;
    ack(undefined);
    setStatus('empty');
    if(!slot)return;
    try{
      const ids=pointers(slot.key);
      keep(slot.key,[]);
      clean(auth,target,slot.key,ids);
    }catch{setStatus('unsaved');}
  }
  async function load(){
    if(suspended||document.hidden||!slot||job.current)return;
    const work=new AbortController();
    job.current=work;
    setStatus('reading');
    try{
      for(const operationId of pointers(slot.key)){
        const read=(stamp:string)=>familyRequest<Loaded<T>>(auth,target,'draftLoad',
          {scopeId,entryId,subjectId,operationId,stamp},work.signal);
        let response:Loaded<T>;
        try{
          response=await read(slot.stamp).catch(async(error)=>{
            if(error?.status!==412||!previousNameEditor||kind==='person'||!Array.isArray(version)||version.at(-1)!==true)throw error;
            const stamp=await digest(JSON.stringify([source,[...version.slice(0,-1),false]]));
            if(work.signal.aborted||document.hidden||latest.current.paused||latest.current.masked||
              latest.current.content!==content||!pointers(slot.key).includes(operationId))throw error;
            return read(stamp);
          });
        }catch(e){
          if((e as {status?:number}).status===412)continue;
          throw e;
        }
        if(work.signal.aborted||document.hidden||latest.current.paused||latest.current.masked||latest.current.content!==content||!pointers(slot.key).includes(operationId))throw Error();
        const restored=Date.parse(response.expiresAt)>Date.now()&&!!response.values&&latest.current.restore(response.values);
        if(restored===null){setStatus('offered');return;}
        if(!restored){
          setStatus('changed');return;
        }
        const obsolete=pointers(slot.key).filter(id=>id!==operationId);
        keep(slot.key,[operationId]);
        clean(auth,target,slot.key,obsolete);
        stored.current={id:operationId,content:JSON.stringify(response.values)};
        ack(stored.current.content);
        expire(Date.parse(response.expiresAt));
        setStatus('saved');
        return;
      }
      setStatus('changed');
    }catch(e){
      if(!work.signal.aborted)setStatus([400,401,403,410].includes((e as {status:number}).status)?'changed':'error');
    }finally{if(job.current===work)job.current=null;}
  }
  const display=status==='saved'&&content!==acknowledged?'saving':status;
  return {status:active?display:'empty' as const,offered,load,discard,blocked:suspended||!slot,retry:()=>again(v=>v+1)};
}

export function DraftNotice({draft,labels:t}:{draft:ReturnType<typeof useProtectedDraft>;labels:Labels}){
  const {status,blocked}=draft;
  const d=t.drafts;
  const link='min-h-11 text-primary font-semibold';
  if(status==='empty')return null;
  return <div className="flex flex-wrap items-center gap-x-4 text-sm text-muted" role="status">
    <span>{d[status]}</span>
    {draft.offered&&status!=='reading'&&<>
      {status!=='changed'&&<button type="button" className={link} disabled={blocked} onClick={()=>void draft.load()}>{d.resume}</button>}
      <button type="button" className={link} disabled={blocked} onClick={draft.discard}>{d.discard}</button>
    </>}
    {status==='unsaved'&&<button type="button" className={link} disabled={blocked} onClick={draft.retry}>{t.retry}</button>}
  </div>;
}

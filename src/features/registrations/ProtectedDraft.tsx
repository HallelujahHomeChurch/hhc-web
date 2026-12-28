import {useLayoutEffect,useContext,useEffect,useRef,useState} from 'react';
import {annualStep} from './annualStep';
import {useAccountIdentity} from '@/components/layout/AccountControl';
import {familyRequest,type AnnualScope} from './household';
import {RegistrationMasked} from './RegistrationControls';
import {validId,type Auth} from './annual';

type Target=AnnualScope&{scopeId?:string;entryId?:string;subjectId?:string;kind:'signup'|'append'|'person'};
type Slot={key:string;stamp:string;tag:string};
type Loaded<T>={values:T;expiresAt:string};
type Envelope={id:string;content:string};
type Stored=Envelope&{expiresAt:number};
function saved(draft:Stored|undefined,content:string){
  return draft?.content===content&&draft.expiresAt>Date.now();
}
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

// Removal is idempotent. Retry unconfirmed removals on reconnect or reload;
// the pointers in this queue are never eligible for restoration.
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
// A pending save is recoverable after reload, with the last envelope as a
// fallback. Reading a prior envelope never gates a new save or submission.
export function useProtectedDraft<T extends object>({auth,target,partition,version,previousNameEditor,values,enabled,paused=false,restoreWhen,restore}:{
  partition?:string;previousNameEditor?:boolean;
  auth:Auth;target:Target;version:unknown;values?:T;enabled:boolean;paused?:boolean;
  restoreWhen?:string;restore:(values:T)=>boolean|null;
}){
  const owner=useAccountIdentity();
  const masked=useContext(RegistrationMasked);
  const active=!!owner&&enabled;
  const {eventId,eventVersion,scopeId,entryId,subjectId,kind}=target;
  const source=JSON.stringify([owner,eventId,eventVersion,scopeId,entryId,subjectId,kind,...(partition?[partition]:[])]);
  const tag=JSON.stringify([source,version]);
  // Keep the migration for existing tab pointers, but only vary the retired flag.
  const previousTag=previousNameEditor&&kind!=='person'&&Array.isArray(version)&&version.at(-1)===true
    ? JSON.stringify([source,[...version.slice(0,-1),false]]) : undefined;
  const content=values?JSON.stringify(values):undefined;
  const [place,setPlace]=useState<Slot>();
  const slot=active&&place?.tag===tag?place:undefined;
  const [restoredSlot,setRestoredSlot]=useState<string>();
  const restored=!!slot&&restoredSlot===slot.tag;
  const [retry,again]=useState(0);
  const reading=useRef<AbortController|null>(null);
  const writeNow=useRef<(() => Promise<void>) | undefined>(undefined);
  const writing=useRef<AbortController|null>(null);
  const stored=useRef<Stored|undefined>(undefined);
  const saving=useRef<Envelope|undefined>(undefined);
  const generation=useRef(0);
  const suspended=masked||paused;
  const latest=useRef({slot,suspended,restoreWhen,content,restore});
  useLayoutEffect(()=>{latest.current={slot,suspended,restoreWhen,content,restore};});

  useEffect(()=>{
    if(!active)return;
    let live=true;
    Promise.all([digest(source),digest(tag)]).then(([id,stamp])=>{
      if(!live)return;
      stored.current=undefined;
      setRestoredSlot(undefined);
      saving.current=undefined;
      setPlace({key:'annual.v1.'+id,stamp,tag});
    }).catch(()=>{});
    return ()=>{
      live=false;
      reading.current?.abort();
      writing.current?.abort();
      writing.current=null;
      writeNow.current=undefined;
    };
  },[source,tag,active]);

  useEffect(()=>{
    if(!slot)return;
    const flush=()=>{
      try{clean(auth,{eventId,eventVersion},slot.key);}catch{/* Storage can be unavailable. */}
    };
    flush();
    function visibility(){
      if(document.hidden)reading.current?.abort();
      else online();
    }
    function online(){
      if(document.hidden)return;
      flush();
      again(v=>v+1);
    }
    window.addEventListener('online',online);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      window.removeEventListener('online',online);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[slot,auth,eventId,eventVersion]);

  useEffect(()=>{
    if(!slot||suspended||!restoreWhen||content||document.hidden||stored.current)return;
    const work=new AbortController();
    reading.current=work;
    const event={eventId,eventVersion};
    const {key,stamp,tag:restoredTag}=slot;
    const eligible=()=>!work.signal.aborted&&!document.hidden&&latest.current.slot===slot&&
      !latest.current.suspended&&!latest.current.content&&latest.current.restoreWhen===restoreWhen;
    async function load(){
      for(const operationId of pointers(key)){
        if(!eligible())return;
        const read=(stamp:string)=>familyRequest<Loaded<T>>(auth,event,'draftLoad',
          {scopeId,entryId,subjectId,operationId,stamp},work.signal);
        let response:Loaded<T>|undefined;
        try{
          response=await read(stamp).catch(async error=>{
            if(error?.status!==412||!previousTag)throw error;
            const legacyStamp=await digest(previousTag);
            if(!eligible()||!pointers(key).includes(operationId))throw error;
            return read(legacyStamp);
          });
        }catch(error){
          // A temporary failure must not destroy a potentially usable envelope.
          if(![400,401,403,404,410,412].includes((error as {status?:number}|null)?.status??0))return;
        }
        if(!eligible()||!pointers(key).includes(operationId))return;
        const expiresAt=response?Date.parse(response.expiresAt):0;
        const restored=!!response?.values&&expiresAt>Date.now()&&latest.current.restore(response.values);
        // null: another section or an editor that has already been touched.
        if(restored===null)return;
        if(response&&restored){
          stored.current={id:operationId,content:JSON.stringify(response.values),expiresAt};
          setRestoredSlot(restoredTag);
          const obsolete=pointers(key).filter(id=>id!==operationId);
          keep(key,[operationId]);
          clean(auth,event,key,obsolete);
          return;
        }
        keep(key,pointers(key).filter(id=>id!==operationId));
        clean(auth,event,key,[operationId]);
      }
    }
    void load().catch(()=>{}).finally(()=>{if(reading.current===work)reading.current=null;});
    return ()=>work.abort();
  },[auth,content,slot,suspended,restoreWhen,previousTag,scopeId,entryId,subjectId,eventId,eventVersion,retry]);

  useEffect(()=>{
    if(!slot)return;
    const {key,stamp}=slot;
    const event={eventId,eventVersion};
    try{
      if(saving.current&&saving.current.content!==content){
        const obsolete=saving.current.id;
        writing.current?.abort();
        writing.current=null;
        saving.current=undefined;
        keep(key,pointers(key).filter(id=>id!==obsolete));
        clean(auth,event,key,[obsolete]);
      }
      if(!content&&stored.current&&!suspended){
        stored.current=undefined;
        const ids=pointers(key);
        keep(key,[]);
        clean(auth,event,key,ids);
      }
    }catch{return;}
    if(suspended||!content||writing.current)return;
    const epoch=generation.current;
    const save=async()=>{
      if(document.hidden||latest.current.slot!==slot||latest.current.suspended||latest.current.content!==content||
         generation.current!==epoch||writing.current||saved(stored.current,content))return;
      reading.current?.abort();
      const work=new AbortController();
      writing.current=work;
      try{
        const ids=pointers(key);
        const operationId=saving.current?.id??crypto.randomUUID();
        const previous=stored.current?.id??ids.find(id=>id!==operationId);
        saving.current={content,id:operationId};
        keep(key,previous?[operationId,previous]:[operationId]);
        clean(auth,event,key,ids.filter(id=>id!==operationId&&id!==previous));
        const fields={scopeId,entryId,subjectId,stamp,operationId};
        const result=await annualStep(work.signal,signal=>
          familyRequest<{expiresAt:string}>(auth,event,'draftSave',{...fields,data:JSON.parse(content)},signal)
          .catch(async(error)=>{
            // An earlier unacknowledged save may already own this ID.
            if(signal.aborted||(error?.status<500&&error.status!==412))throw error;
            return familyRequest<Loaded<T>>(auth,event,'draftLoad',fields,signal);
          }));
        const expiresAt=Date.parse(result.expiresAt);
        if(work.signal.aborted||latest.current.slot!==slot||latest.current.content!==content||
           !(expiresAt>Date.now())||pointers(key)[0]!==operationId)return;
        keep(key,[operationId]);
        stored.current={content,id:operationId,expiresAt};
        saving.current=undefined;
        if(previous)clean(auth,event,key,[previous]);
      }catch{/* Background recovery is best effort, never a submit prerequisite. */}
      finally{if(writing.current===work)writing.current=null;}
    };
    // The return button and debounce must join the same in-flight request.
    let pending: Promise<void> | undefined;
    const start=()=>{
      clearTimeout(timer);
      return pending ??= save().finally(()=>{pending=undefined;});
    };
    writeNow.current=start;
    // Unchanged drafts expire normally. Only an explicit return may renew them.
    const timer=content===stored.current?.content?undefined:setTimeout(start,1250);
    return ()=>{
      clearTimeout(timer);
      if(!pending)writeNow.current=undefined;
    };
  },[auth,content,slot,suspended,scopeId,entryId,subjectId,eventId,eventVersion,retry]);

  return {
    restored,
    storedUntil: () => content && saved(stored.current,content) ? stored.current?.expiresAt : undefined,
    async flush(){
      if(!content)return true;
      if(!slot||suspended)return false;
      if(!saved(stored.current,content))await writeNow.current?.();
      return latest.current.slot===slot&&latest.current.content===content&&saved(stored.current,content);
    },
    dismissRestored(){
      setRestoredSlot(undefined);
    },
    discard(){
      setRestoredSlot(undefined);
      generation.current++;
    reading.current?.abort();
    writing.current?.abort();
    writing.current=null;
    saving.current=undefined;
    stored.current=undefined;
    if(!active)return;
    const clear=(key:string)=>{
      try{
        const ids=pointers(key);
        keep(key,[]);
        clean(auth,target,key,ids);
      }catch{/* The envelope still has its server-side expiry. */}
    };
    if(slot)clear(slot.key);
    else void digest(source).then(id=>clear('annual.v1.'+id)).catch(()=>{});
  }};
}

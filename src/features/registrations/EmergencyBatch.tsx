import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import {Loader2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import type {EmergencyContact} from './EmergencyFields';
import type {Labels} from './PassportFields';
import {useEditor} from './RegistrationField';

export function emptyContact(value?:EmergencyContact) {
  return !value?.name && !value?.phone && !value?.draft?.raw;
}

type Recipient={id:string;name:string;position:number};
export function EmergencyBatch({source,targets,labels:t,apply,refresh,disabled}:{
  source:EmergencyContact;
  targets:Recipient[];
  labels:Labels;
  apply:(ids:string[],signal:AbortSignal,report:(id:string,saved:boolean)=>void)=>Promise<void>;
  refresh?:()=>void;
  disabled?:boolean;
}) {
  const [chosen,setChosen]=useState<string[]>([]);
  const [open,toggle]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const [status,report]=useState<Record<string,boolean>>({});
  const [submitted,setSubmitted]=useState<Recipient[]>([]);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const {trigger,start}=useEditor(open&&!!refresh,busy,t.party.discard,()=>{toggle(false);setChosen([]);});
  const selected=targets.filter(p=>chosen.includes(p.id));
  if (refresh && open && !busy && !failed) {
    if (!targets.length) toggle(false);
    if (selected.length !== chosen.length) setChosen(selected.map(p => p.id));
  }
  async function save(){
    if(disabled||!selected.length||request.current||document.hidden)return;
    const task=new AbortController();
    request.current=task;
    setBusy(true);
    setSubmitted(selected);
    report({});
    try {
      await apply(selected.map(p=>p.id),task.signal,(id,saved)=>report(previous=>({...previous,[id]:saved})));
      if(!task.signal.aborted){
        toggle(false);
        setChosen([]);
        refresh?.();
      }
    }catch{
      if(!task.signal.aborted)setFailed(true);
    }finally{
      request.current=null;
      if(!task.signal.aborted)setBusy(false);
    }
  }
  if(failed)return <div role="alert" className="reg-callout reg-callout--danger space-y-2">{t.partialSave}
    <ul className="list-disc ps-5">{submitted.map(p=><li key={p.id}>{p.name} · {status[p.id]===true?t.savedSections:status[p.id]===false?t.unknownSections:t.unsentSections}</li>)}</ul> <button type="button" className="reg-btn-outline min-h-9 text-xs" onClick={()=>{setFailed(false);toggle(false);setChosen([]);refresh?.();}}>{t.retry}</button></div>;
  if(!targets.length)return busy ? <p role="status">{t.savingChanges}</p> : null;
  return <div className="space-y-2">
    <button ref={trigger} type="button" disabled={disabled||busy} className="reg-btn-soft" aria-expanded={open}
      onClick={()=>{if(open){toggle(false);setChosen([]);}else if(!refresh||start())toggle(true);}}>{t.annualDates.applyEmergency}</button>
    {open&&<fieldset disabled={busy||disabled} className="reg-inset min-w-0 space-y-2 p-3.5">
      <legend className="px-1 text-sm font-bold">{source.name} · {source.phone}</legend>
      {targets.map(p=><label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <Checkbox checked={chosen.includes(p.id)} onChange={e=>setChosen(e.target.checked?[...chosen,p.id]:chosen.filter(id=>id!==p.id))}/>
        {p.position} · {p.name}
      </label>)}
      <Button isDisabled={disabled||!selected.length||busy} onPress={()=>void save()}>
        {busy ? (
          <>
            <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {t.savingChanges}
          </>
        ) : (
          `${t.annualDates.apply} · ${selected.length}`
        )}
      </Button>
    </fieldset>}
  </div>;
}

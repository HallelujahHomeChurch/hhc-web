import {Button,Checkbox,Dialog} from '@hallelujahhomechurch/ui';
import {useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import {FamilyChoice,sameNameSuffix} from './FamilyChoices';
import {familyRequest,type FamilyAccess,type FamilyMatch,type FamilyInvite} from './household';
import {validId,office,independentFlights} from './annual';
import type {Labels} from './PassportFields';
import type {Locale} from '@/i18n/locales';

const relationships=['spouse','father','mother','son','daughter','olderBrother','olderSister','youngerBrother','youngerSister','grandfather','grandmother','maternalGrandfather','maternalGrandmother','grandson','granddaughter','daughtersSon','daughtersDaughter'];
const control='min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-ink';
const link='min-h-11 text-start font-semibold text-primary';
type Props={family:FamilyAccess;labels:Labels};
type Candidate={name:string;token?:string;linkId?:string;linked?:boolean};

function InviteForm({family,labels:t,candidate,onDone,back,closed}:Props&{candidate:Candidate;onDone:()=>void;back:()=>void;closed:boolean}){
  const c=t.co;
  const [relationship,setRelation]=useState('');
  const [flight,setFlight]=useState('');
  const [permanent,save]=useState(false);
  const [consent,agree]=useState(false);
  const [operationId]=useState(()=>crypto.randomUUID());
  const delivered=family.data?.items.some(i=>i.direction==='sent'&&i.operationId===operationId);
  const blocked=family.pending||!family.data||!!delivered||family.data.items.some(i=>i.state==='incomplete')||
    (family.data.registered&&!family.data.supported);
  useEffect(()=>{if(delivered)onDone();},[delivered,onDone]);
  return <fieldset className="min-w-0 space-y-3" disabled={blocked}>
    <legend className="py-2 font-bold">{candidate.name}</legend>
    <p className="text-sm">{t.familyAdd.invitation} {closed?c.inviteOnly:t.familyAdd.registration}</p>
    <label className="grid gap-1">{c.relation}
      <select value={relationship} className={control} onChange={e=>setRelation(e.target.value)}>
        <option value="">—</option>
        {relationships.map((value,i)=><option key={value} value={value}>{c.relationship.split(/[,、]/)[i]}</option>)}
      </select>
    </label>
    {!closed&&<label className="grid gap-1">{t.party.flight} · {c.option}
      <select value={flight} className={control} onChange={e=>setFlight(e.target.value)}>
        <option value="">{c.skip}</option>
        <option value={office}>{t.assisted}</option>
        <option value={independentFlights.overseas}>{t.overseas}</option>
        <option value={independentFlights.specialCircumstances}>{t.specialCircumstances}</option>
      </select>
    </label>}
    <p className="text-sm text-muted">{c.scope}</p>
    <label className="flex min-h-11 items-center gap-3"><Checkbox checked={consent} onChange={e=>agree(e.target.checked)}/>{t.familyAdd.consent}</label>
    {!candidate.linked&&<label className="flex min-h-11 items-center gap-3"><Checkbox checked={permanent} onChange={e=>save(e.target.checked)}/>{c.permanent}</label>}
    <div className="flex flex-wrap items-center gap-4">
      <Button isDisabled={blocked||!relationship||!consent} onPress={async()=>{
        if(true===await family.act('invite',{operationId,relationship,permanent,consent:true,
          ...(!closed&&flight&&{flightOptionId:flight}),linkId:candidate.linkId,token:candidate.token}))onDone();
      }}>{c.send}</Button>
      <button type="button" className={link} onClick={back}>← {t.party.back}</button>
    </div>
  </fieldset>;
}

function Search({family,labels:t,choose}:Props&{choose:(candidate:Candidate)=>void}){
  const [query,change]=useState('');
  const [matches,setMatches]=useState<FamilyMatch[]>();
  const [status,setStatus]=useState<'loading'|'error'>();
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function search(){
    if(query.trim().length<2||pending.current)return;
    const controller=new AbortController();
    pending.current=controller;
    setMatches(undefined);
    setStatus('loading');
    try{
      const v=await familyRequest<{matches:FamilyMatch[]}>(family.auth,family.scope,'search',{query:query.trim()},controller.signal);
      if(!Array.isArray(v.matches)||v.matches.some(x=>!validId(x.token)))throw Error();
      if(!controller.signal.aborted){setMatches(v.matches);setStatus(undefined);}
    }catch{if(!controller.signal.aborted)setStatus('error');}
    finally{if(pending.current===controller)pending.current=null;}
  }
  return <div className="space-y-2.5">
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold text-muted">{t.co.search}
        <input type="search" autoComplete="off" className={control} value={query} maxLength={254}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void search();}}}
          onChange={e=>{pending.current?.abort();pending.current=null;change(e.target.value);setMatches(undefined);setStatus(undefined);}}/>
      </label>
      <Button variant="outline" isDisabled={query.trim().length<2||status==='loading'} onPress={()=>void search()}>{status==='loading'?t.loading:t.co.lookup}</Button>
    </div>
    {status==='error'&&<p role="alert" className="reg-callout reg-callout--danger">{t.failed}</p>}
    {matches?.length===0&&<p role="status" className="text-sm text-muted">{t.co.noMatches}</p>}
    {matches?.map(m=><FamilyChoice key={m.token} name={m.nickname+' · '+m.maskedEmail} action={t.familyAdd.invite}
      detail={m.linked?t.familyAdd.linked:undefined} choose={()=>choose({name:m.nickname+' · '+m.maskedEmail,token:m.token,linked:m.linked})}/> )}
  </div>;
}

export function AddFamily({family,labels:t,blocked,children,disabled,closed}:Props&{
  blocked?:string; children:(close:()=>void)=>ReactNode; disabled?:boolean; closed:boolean;
}){
  const [open,show]=useState(false);
  const [candidate,choose]=useState<Candidate>();
  const masked=useContext(RegistrationMasked);
  const body=useRef<HTMLFieldSetElement>(null);
  function close(){show(false);choose(undefined);}
  useEffect(()=>{
    if(open && !masked)body.current?.focus();
  },[open,candidate,masked]);
  const {data}=family;
  const c=t.co, a=t.familyAdd;
  const unsupported=(data?.registered&&!data.supported)||data?.items.some(i=>i.state==='incomplete');
  const stop=closed||data?.open===false;
  const sent=data?.items.filter(item=>item.direction==='sent'&&item.state==='pending');
  const names=data?.linked.map(({displayName})=>displayName||t.party.familyMember)??[];
  return <div>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} className="reg-btn-soft" disabled={disabled||family.pending}
      onClick={()=>show(true)}>＋ {t.party.append}</button>
    {open&&!masked&&<Dialog isOpen title={t.party.append} closeLabel={t.cancelSection}
      onOpenChange={value=>{if(!value&&!family.pending)close();}}>
      <fieldset data-sentry-block data-sentry-mask ref={body} tabIndex={-1} disabled={(disabled&&!family.failed)||family.pending}
        className="min-w-0 space-y-4 wrap-anywhere">
        {family.issue&&<p role="alert" className="reg-callout reg-callout--danger">{family.unknown?t.unknownSections:c[family.issue]}{' '}
          <button type="button" className={link} onClick={()=>{family.ack();family.refresh();}}>{t.retry}</button></p>}
        {unsupported&&<p role="alert" className="reg-callout reg-callout--warning">{c.incomplete}</p>}
        {candidate?<InviteForm family={family} labels={t} candidate={candidate} closed={stop}
          onDone={close} back={()=>choose(undefined)}/>:<>
          <section className="reg-inset space-y-2.5 p-3.5" aria-label={a.member}>
            <div><h3 className="text-base font-bold sm:text-lg">{a.member}</h3>
              <p className="text-sm text-muted">{stop?c.inviteOnly:a.memberHint}</p></div>
            {sent?.map(item=><p key={item.scopeId} role="status" className="reg-pill reg-pill--warning w-fit">{item.name} · {c.pending}</p>)}
            {!data&&!family.issue&&<p role="status">{t.loading}</p>}
            {data&&!unsupported&&<>
              {data.linked.map(({linkId},i)=><FamilyChoice key={linkId}
                name={names[i]} detail={a.linked+sameNameSuffix(names,i)} action={a.invite}
                choose={()=>choose({name:names[i]+sameNameSuffix(names,i),linkId,linked:true})}/>)}
              <Search family={family} labels={t} choose={choose}/>
            </>}
          </section>
          <section className="reg-inset space-y-2.5 p-3.5" aria-label={a.guest}>
            <div><h3 className="text-base font-bold sm:text-lg">{a.guest}</h3>
              <p className="text-sm text-muted">{a.guestHint}</p></div>
            {stop||blocked?<p role="status" className="text-sm text-muted">{stop?a.closed:blocked}</p>:children(close)}
          </section>
        </>}
      </fieldset>
    </Dialog>}
  </div>;
}

const past=['expired','withdrawn','declined','revoked','superseded'];
export function FamilyInvites({family,labels:t,locale,busy}:Props&{locale:Locale;busy:boolean}){
  const {data,act,chosen}=family;
  const c=t.co;
  const items=data?.items.filter(i=>!past.includes(i.state))??[];
  const history=data?.items.filter(i=>past.includes(i.state)&&i.state!=='superseded')??[];
  if(!family.enabled)return null;
  const display=(item:FamilyInvite)=>{
    const {scopeId,state,direction,linkResult}=item;
    const current=state==='active'||state==='incomplete';
    const incoming=direction==='received'&&state==='pending';
    const term=state==='superseded'?c.revoked:c[state];
    const run=(task:string)=>void act(task,{scopeId,consent:true});
    const action=(text:string,onClick:()=>void,tone:'soft'|'outline'|'danger'='soft')=><button type="button"
      className={tone==='soft'?'reg-btn-soft min-h-9 text-xs sm:text-sm':tone==='danger'?'reg-btn-outline min-h-9 border-danger/50 text-xs text-danger hover:bg-danger/10 sm:text-sm':'reg-btn-outline min-h-9 text-xs sm:text-sm'}
      disabled={busy||family.pending} onClick={onClick}>{text}</button>;
    return <li key={scopeId} className="space-y-1.5 py-3">
      <p className="font-semibold"> {(!current||!item.scope?.length)&&item.name&&item.name+' · '}<span className={'reg-pill '+(state==='active'?'reg-pill--success':incoming||state==='review'?'reg-pill--warning':'reg-pill--muted')}>{incoming?c.received:term}</span></p>
      {direction!=='review'&&item.relationship&&<p className="text-sm text-muted">{direction==='received'?c.as:c.relation} · {c.relationship.split(/[,、]/)[relationships.indexOf(item.relationship)]}</p>}
      {state==='incomplete'&&<p role="alert" className="text-sm">{c.stopHelp}</p>}
      {item.memberCount&&(!current||state==='active')&&<p className="text-sm text-muted">{c.groupSize} · {item.memberCount}</p>}
      {state==='active'&&!!item.scope?.length&&<p className="text-sm">{item.scope.join(' · ')}</p>}
      {(incoming||state==='review')&&<p className="text-sm text-muted">{(item.memberCount??0)>2?c.groupScope:c.scope}</p>}
      {!past.includes(state)&&!current&&<p className="text-xs text-muted">{c.until} · {new Date(item.expiresAt).toLocaleString(locale,{timeZone:'Asia/Taipei'})} (UTC+8)</p>}
      {linkResult==='pending'&&!past.includes(state)&&<p className="text-xs text-muted">{c.permanent}</p>}
      {current&&['existing','created'].includes(linkResult)&&<p className="text-xs text-muted">{c.linked}</p>}
      {current&&linkResult==='failed'&&<p role="alert">{c.failed} {action(c.retryLink,()=>run('retryLink'),'outline')}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {incoming&&(data?.registered?data.supported?action(c.accept,()=>run('accept'),'soft'):<p>{c.incomplete}</p>:
          data?.open?chosen?.scopeId===scopeId?<>{c.selected} {action(t.cancelSection,()=>family.select(undefined),'outline')}</>:action(c.join,()=>family.select(item),'soft'):<p>{c.inviteOnly}</p>)}
        {((state==='review'&&!item.confirmed)||state==='ready')&&(
          !data?.registered?<p>{data?.open?c.finishRegistration:c.inviteOnly}</p>:
          !data.supported?<p>{c.incomplete}</p>:
          state==='review'?action(c.approve,()=>run('approve'),'soft'):action(c.resume,()=>run('resume'),'soft')
        )}
        {state==='ready'&&family.possibleMatch===scopeId&&<p role="alert">{c.notActive} {c.verifyGuest}</p>}
        {!current&&!past.includes(state)&&action(direction==='sent'?c.withdraw:c.decline,()=>run(direction==='sent'?'withdraw':'decline'),'outline')}
        {current&&action(c.stop,()=>{if(window.confirm(c.stopConfirm))run('stop');},'danger')}
      </div>
    </li>;
  };
  return <>
    {family.decision&&<p role="status" className="reg-callout reg-callout--info">
      {t.number} · {family.decision.entryId.slice(0,8).toUpperCase()} · {t.party.members} {family.decision.position} · {family.decision.state==='unknown'?c.unknownCancel:t.party[family.decision.state]}
    </p>}
    {family.confirmAgain&&<p role="alert" className="reg-callout reg-callout--warning">{t.groupChanged} <button type="button" disabled={busy} className={link} onClick={()=>family.select(undefined)}>{t.cancelSection}</button></p>}
    {family.uncertain&&<p role="alert" className="reg-callout reg-callout--warning">{c.separate} <button type="button" disabled={busy} className={link} onClick={()=>{family.refresh();family.setUncertain(false);}}>{t.retry}</button></p>}
    {family.issue&&<p role="alert" className="reg-callout reg-callout--danger">{family.unknown?t.unknownSections:c[family.issue]}{' '}
      <button type="button" className={link} disabled={busy||family.pending} onClick={()=>{family.ack();family.refresh();}}>{t.retry}</button></p>}
    {(items.length>0||history.length>0)&&<section aria-label={c.manage} className="reg-card min-w-0 px-4 py-3.5 wrap-anywhere sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line pb-2.5"><h2 className="text-base font-bold">{c.manage}</h2>
        <button type="button" disabled={busy||family.pending} className="reg-btn-outline min-h-8 text-xs" onClick={family.refresh}>{t.retry}</button></div>
      {items.some(i=>i.state==='active'&&i.linkResult!=='failed')&&<details><summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary">{c.active}</summary>
        <ul>{items.filter(i=>i.state==='active'&&i.linkResult!=='failed').map(display)}</ul></details>}
      <ul className="divide-y divide-line">{items.filter(i=>i.state!=='active'||i.linkResult==='failed').map(display)}</ul>
      {!!history.length&&<details><summary className="cursor-pointer py-3">{c.history} · {history.length}</summary><ul>{history.map(display)}</ul></details>}
    </section>}
  </>;
}

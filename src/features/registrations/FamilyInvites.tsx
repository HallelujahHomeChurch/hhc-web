import {Button,Checkbox,Dialog} from '@hallelujahhomechurch/ui';
import {Loader2} from 'lucide-react';
import {useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import {FamilyChoice,sameNameSuffix} from './FamilyChoices';
import {relationships,familyRequest,type FamilyAccess,type FamilyMatch,type FamilyInvite,type FamilyLink} from './household';
import {validId} from './annual';
import type {Labels} from './PassportFields';
import type {Locale} from '@/i18n/locales';

const control='min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-ink';
const link='min-h-11 text-start font-semibold text-primary';
type Props={family:FamilyAccess;labels:Labels};
type Candidate={name:string;token?:string;linkId?:string};

// Only outstanding historical invitations need a reply.
function Scope({labels:t,dependents,checked,change,upgrade,group}:{
  labels:Labels;dependents?:FamilyLink['dependents'];checked:boolean;change:(value:boolean)=>void;
  upgrade?:boolean;group?:boolean;
}){
  const c=t.co;
  return <>
    <h3 className="font-bold">{c.general}</h3>
    <p className="text-sm text-muted">{group?c.groupScope:c.scope}</p>
    {dependents&&<>
      <div className="reg-inset space-y-2 p-3.5">
        <h3 className="font-bold text-primary">{c.joint}</h3>
        <ul className="font-semibold">{dependents.map((d,index)=><li key={index}>{d.name} · {t.party[d.kind]}</li>)}</ul>
        <p className="text-sm">{c.jointScope}</p>
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <Checkbox checked={checked} onChange={e=>change(e.target.checked)}/>{c.agreeJoint}
      </label>
      <p className="text-sm text-muted">{upgrade?c.keepGeneral:c.generalOnly}</p>
    </>}
  </>;
}

// The pointer event that opened a dialog must never also submit it.
function SubmitChoice({disabled,busy,busyLabel,run,label}:{disabled:boolean;busy?:boolean;busyLabel?:string;run:()=>void;label:string}){
  const [opened]=useState(()=>performance.now());
  return <button type="button" disabled={disabled} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary-solid px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
    onClick={event=>{if(!event.detail||(event.detail===1&&performance.now()-opened>=400))run();}}>
    {busy ? <><Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />{busyLabel ?? label}</> : label}
  </button>;
}

function InviteForm({family,labels:t,candidate,onDone,back}:Props&{candidate:Candidate;onDone:()=>void;back:()=>void}){
  const c=t.co;
  const {linkId,token}=candidate;
  const linked=family.data?.linked.find(l=>l.linkId===linkId);
  const [relationship,setRelation]=useState(linked?.canJoint?'spouse':'');
  const [approved,approve]=useState<{confirmationId:string;indices:number[]}>();
  const [operationId]=useState(()=>crypto.randomUUID());
  const eligible=!!linked?.dependents?.length&&linked.canJoint&&relationship==='spouse'&&linked.confirmationId;
  const selected=eligible&&approved?.confirmationId===eligible?approved.indices:[];
  const ambiguous=linked?.dependents?.some((d,i,all)=>!d.position&&all.some((v,j)=>i!==j&&v.name===d.name&&v.kind===d.kind));
  const delivered=family.data?.items.some(i=>i.direction==='sent'&&i.operationId===operationId);
  const blocked=family.pending||!family.data||!!delivered||family.data.items.some(i=>i.state==='incomplete')||
    (family.data.registered&&!family.data.supported)||!!(linkId&&!linked);
  useEffect(()=>{if(delivered)onDone();},[delivered,onDone]);
  return <fieldset className="min-w-0 space-y-3" disabled={blocked}>
    <legend className="py-2 font-bold">{candidate.name}</legend>
    {linked?.canJoint?<p>{c.relationship.split(/[,、]/)[0]}</p>:<label className="grid gap-1">{c.relation}
      <select value={relationship} className={control} onChange={e=>setRelation(e.target.value)}>
        <option value="">—</option>
        {relationships.map((value,i)=><option key={value} value={value}>{c.relationship.split(/[,、]/)[i]}</option>)}
      </select>
    </label>}
    {token?<p className="text-sm">{c.linkNotice}</p>:eligible?<div className="reg-inset space-y-2 p-3">
      <p>{c.directScope}</p>
      {ambiguous&&<p role="alert">{c.unavailable}</p>}
      {linked.dependents?.map((d,index)=><label key={index} className="flex min-h-11 items-center gap-3">
        <Checkbox checked={selected.includes(index)} onChange={()=>approve({confirmationId:eligible,indices:
          selected.includes(index)?selected.filter(i=>i!==index):[...selected,index].sort((a,b)=>a-b)})}/>
        {d.name} · {t.party[d.kind]}{d.position&&` · #${d.position}`}
      </label>)}
    </div>:<p>{t.familyAdd.linked}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className={link} onClick={back}>← {t.party.back}</button>
      {(token||eligible)&&<SubmitChoice disabled={!!blocked||!relationship||(!token&&(!selected.length||!!ambiguous))} busy={family.pending} busyLabel={t.submittingRequest} label={token?c.linkAction:c.sendJoint} run={async()=>{
        if(true===await family.act(token?'linkFamily':'assist',{operationId,relationship,consent:true,
          ...(token?{token}:{linkId,joint:true,confirmationId:eligible,jointIndices:selected})}))onDone();
      }}/>}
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
      <Button variant="outline" isDisabled={query.trim().length<2||status==='loading'} onPress={()=>void search()}>
        {status==='loading'?<><Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none"/>{t.loading}</>:t.co.lookup}
      </Button>
    </div>
    {status==='error'&&<p role="alert" className="reg-callout reg-callout--danger">{t.failed}</p>}
    {matches?.length===0&&<p role="status" className="text-sm text-muted">{t.co.noMatches}</p>}
    {matches?.filter(m=>!m.linked).map(m=><FamilyChoice key={m.token} name={m.nickname+' · '+m.maskedEmail} action={t.familyAdd.invite}
      detail={m.linked?t.familyAdd.linked:undefined} choose={()=>choose({name:m.nickname+' · '+m.maskedEmail,token:m.token})}/> )}
  </div>;
}

export function AddFamily({family,labels:t,blocked,pendingReason,children,disabled,closed,unsure}:Props&{
  unsure?:boolean; blocked?:string; pendingReason?: string; children?:(close:()=>void)=>ReactNode; disabled?:boolean; closed:boolean;
}){
  const [open,show]=useState(false);
  const [candidate,choose]=useState<Candidate>();
  const initialPath=pendingReason?'member':children?'guest':unsure?'unsure':'member';
  const [path,setPath]=useState<'guest'|'member'|'unsure'>(initialPath);
  const masked=useContext(RegistrationMasked);
  const body=useRef<HTMLFieldSetElement>(null);
  function close(){show(false);choose(undefined);setPath(initialPath);}
  useEffect(()=>{
    if(open && !masked)body.current?.focus();
  },[open,candidate,masked]);
  const {data}=family;
  const c=t.co, a=t.familyAdd;
  const unsupported=(data?.registered&&!data.supported)||data?.items.some(i=>i.state==='incomplete');
  const stop=closed||data?.open===false;
  const sent=data?.items.filter(item=>item.direction==='sent'&&item.state==='pending');
  const names=data?.linked.map(({displayName})=>displayName||t.party.familyMember)??[];
  const title=children?t.party.append:unsure?a.unsure:c.invite;
  return <div>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} className="reg-btn-soft" disabled={disabled||family.pending}
      onClick={()=>show(true)}>＋ {title}</button>
    {pendingReason&&<p role="status" className="text-sm text-muted">{pendingReason}</p>}
    {open&&!masked&&<Dialog isOpen title={title} closeLabel={t.cancelSection}
      onOpenChange={value=>{if(!value&&!family.pending)close();}}>
      <fieldset data-sentry-block data-sentry-mask ref={body} tabIndex={-1} disabled={(disabled&&!family.failed)||family.pending}
        className="min-w-0 space-y-4 wrap-anywhere">
        {family.issue&&<p role="alert" className="reg-callout reg-callout--danger">{family.unknown?t.unknownSections:c[family.issue]}{' '}
          <button type="button" className={link} onClick={()=>{family.ack();family.refresh();}}>{t.retry}</button></p>}
        {!children&&unsupported&&<p role="alert" className="reg-callout reg-callout--warning">{c.incomplete}</p>}
        {candidate&&(!candidate.linkId||data?.linked.some(l=>l.linkId===candidate.linkId))?<InviteForm family={family} labels={t} candidate={candidate}
          onDone={close} back={()=>choose(undefined)}/>:<>
          {children&&<div className="flex flex-wrap gap-2">
            {(['guest','member','unsure'] as const).map(id=>
              <button type="button" key={id} aria-pressed={path===id} className="reg-btn-outline min-h-11 aria-pressed:bg-primary-soft"
                onClick={()=>setPath(id)}>{a[id]}</button>)}
          </div>}
          {path!=='guest'&&<section className="reg-inset space-y-2.5 p-3.5" aria-label={a.member}>
            <div><h3 className="text-base font-bold sm:text-lg">{a.member}</h3>
              <p className="text-sm text-muted">{stop?c.inviteOnly:a.memberHint}</p></div>
            {sent?.map(item=><p key={item.scopeId} role="status" className="reg-pill reg-pill--warning w-fit">{item.name} · {c.pending}</p>)}
            {!data&&!family.issue&&<p role="status">{t.loading}</p>}
            {data&&!unsupported&&<>
              {data.linked.map(({linkId},i)=>{
                if(!data.linked[i].canJoint||!data.linked[i].dependents?.length)
                  return <p key={linkId} className="py-2">{names[i]} · {a.linked}{sameNameSuffix(names,i)}</p>;
                return <FamilyChoice key={linkId}
                name={names[i]} detail={a.linked+sameNameSuffix(names,i)} action={c.upgrade}
                choose={()=>choose({name:names[i]+sameNameSuffix(names,i),linkId})}/>;})}
              {path==='unsure'&&<p className="text-sm text-muted">{a.privacy}</p>}
              <Search family={family} labels={t} choose={choose}/>
            </>}
          </section>}
          {children&&<section hidden={path!=='guest'} className="reg-inset space-y-2.5 p-3.5" aria-label={a.guest}>
            <div><h3 className="text-base font-bold sm:text-lg">{a.guest}</h3>
              <p className="text-sm text-muted">{a.guestHint}</p></div>
            {stop||blocked?<p role="status" className="text-sm text-muted">{stop?a.closed:blocked}</p>:children(close)}
          </section>}
        </>}
      </fieldset>
    </Dialog>}
  </div>;
}

const past=['expired','withdrawn','declined','revoked','superseded'];
function Reply({family,labels:t,item,close}:Props&{item:FamilyInvite;close:()=>void}){
  const c=t.co;
  const [joint,agree]=useState(false);
  const task=item.state==='review'?'approve':item.state==='ready'?'resume':'accept';
  const {scopeId,confirmationId,upgrade}=item;
  const offer=task==='accept'&&item.joint;
  return <Dialog isOpen title={c.respond} closeLabel={c.later} onOpenChange={value=>{if(!value&&!family.pending)close();}}>
    <fieldset data-sentry-block data-sentry-mask disabled={family.pending} className="min-w-0 space-y-4 wrap-anywhere">
      <legend className="py-2 font-bold">{item.scope?.join(' · ')||item.name}</legend>
      <Scope labels={t} group={(item.memberCount??0)>2} upgrade={upgrade}
        dependents={offer?item.dependents??[]:undefined} checked={joint} change={agree}/>
      {item.joint&&!offer&&<p>{c.joint} · {item.dependents?.map(d=>d.name).join(' · ')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="reg-btn-outline" onClick={close}>{c.later}</button>
        <SubmitChoice disabled={!confirmationId||!!upgrade&&!!offer&&!joint||family.pending} busy={family.pending} busyLabel={t.submittingRequest}
          label={task==='resume'?c.resume:task==='approve'?c.approve:joint?c.acceptJoint:c.accept} run={async()=>{
            await family.act(task,{scopeId,confirmationId,consent:true,
              ...(task==='resume'&&family.possibleMatch===scopeId&&{guestsReviewed:true}),...(joint&&{joint:true})});
            close();
          }}/>
      </div>
    </fieldset>
  </Dialog>;
}

function RelationshipRequest({family,labels:t,request}:Props&{request:FamilyLink}){
  const [relationship,select]=useState('');
  const linkId=request.linkId;
  return <fieldset className="reg-inset space-y-2 p-3" disabled={family.pending}>
    <legend>{request.displayName} · {t.co.linkAction}</legend>
    <p>{t.co.linkNotice}</p>
    <label className="grid gap-1">{t.co.relation}
      <select className={control} value={relationship} onChange={e=>select(e.target.value)}>
        <option value="">—</option>
        {relationships.map((r,i)=><option key={r} value={r}>{t.co.relationship.split(/[,、]/)[i]}</option>)}
      </select>
    </label>
    <button className="reg-btn-soft min-h-11" type="button" disabled={!relationship}
      onClick={()=>void family.act('confirmFamily',{linkId,relationship,consent:true})}>{t.co.linkAction}</button>
    <button className="reg-btn-outline min-h-11" type="button"
      onClick={()=>void family.act('declineFamily',{linkId})}>{t.co.decline}</button>
  </fieldset>;
}

export function FamilyInvites({family,labels:t,locale,busy,inviteOnly=false}:Props&{locale:Locale;busy:boolean;inviteOnly?:boolean}){
  const {data,act}=family;
  const masked=useContext(RegistrationMasked);
  const [view,show]=useState<Pick<FamilyInvite,'scopeId'|'confirmationId'|'state'>>();
  const c=t.co;
  const items=data?.items.filter(i=>!past.includes(i.state))??[];
  const history=data?.items.filter(i=>past.includes(i.state)&&i.state!=='superseded')??[];
  const reply=view&&items.find(i=>i.scopeId===view.scopeId&&i.confirmationId===view.confirmationId&&i.state===view.state);
  if(!family.enabled)return null;
  const display=(item:FamilyInvite)=>{
    const {scopeId,state,direction}=item;
    const current=state==='active'||state==='incomplete'||state==='binding';
    const incoming=direction==='received'&&state==='pending';
    const term=state==='superseded'?c.revoked:c[state];
    const name=item.scope?.join(' · ')||item.name;
    const action=(text:string,onClick:()=>void,tone:'soft'|'outline'|'danger'='soft')=><button type="button"
      className={tone==='soft'?'reg-btn-soft min-h-11 text-sm':tone==='danger'?'reg-btn-outline min-h-11 border-danger/50 text-sm text-danger hover:bg-danger/10':'reg-btn-outline min-h-11 text-sm'}
      disabled={busy||family.pending} onClick={onClick}>{text}</button>;
    const relationship=direction!=='review'&&item.relationship&&<p className="text-sm text-muted">{direction==='received'?c.as:c.relation} · {c.relationship.split(/[,、]/)[relationships.indexOf(item.relationship)]}</p>;
    const subjectLabel=item.dependentOnly?item.dependents?.map(d=>' · '+d.name+(d.position?` #${d.position}`:'')).join(''):undefined;
    if(state==='active')return <li key={scopeId}>
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">{name}{subjectLabel} <span className="reg-pill reg-pill--success">{term}</span></summary>
        {relationship}
        <p className="text-sm">{item.dependentOnly?c.directScope:item.joint?c.joint:c.general}</p>
        <div className="flex flex-wrap gap-2 py-2">
          {action(c.stop,()=>{if((item.dependentOnly&&subjectLabel&&item.dependents?.[0]?.position)||window.confirm(name+' · '+c.stopConfirm))void act('stop',{scopeId});},'danger')}
          {!family.issue&&refresh}
        </div>
      </details>
    </li>;
    return <li key={scopeId} className="space-y-1.5 py-3">
      <p className="flex flex-wrap items-center justify-between gap-2 font-semibold">{name}{subjectLabel}
        <span className={'reg-pill '+(incoming||state==='review'?'reg-pill--warning':'reg-pill--muted')}>{incoming?c.received:term}</span></p>
      {relationship}
      {state==='incomplete'&&<p role="alert" className="text-sm">{c.stopHelp}</p>}
      {item.upgrade&&<p className="text-sm">{c.upgrade} · {c.keepGeneral}</p>}
      {!past.includes(state)&&!current&&<p className="text-xs text-muted">{c.until} · {new Date(item.expiresAt).toLocaleString(locale,{timeZone:'Asia/Taipei'})} (UTC+8)</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {(incoming||(state==='review'&&!item.confirmed)||state==='ready')&&(
          !data?.registered?<p>{data?.open?c.finishRegistration:c.inviteOnly}</p>:
          !data.supported||!item.confirmationId?<p>{c.incomplete}</p>:
          action(state==='ready'?c.resume:c.respond,()=>show({scopeId,state,confirmationId:item.confirmationId}))
        )}
        {state==='ready'&&family.possibleMatch===scopeId&&<p role="alert">{c.notActive} {c.verifyGuest}</p>}
        {!current&&!past.includes(state)&&(direction==='sent'?
          action(c.withdraw+' · '+name,()=>{if(window.confirm(c.withdraw+' · '+name))void act('withdraw',{scopeId});},'outline'):
          action(c.decline,()=>void act('decline',{scopeId}),'outline'))}
        {current&&action(c.stop,()=>{if((item.dependentOnly&&subjectLabel&&item.dependents?.[0]?.position)||window.confirm(name+' · '+c.stopConfirm))void act('stop',{scopeId});},'danger')}
      </div>
    </li>;
  };
  const pending=items.filter(i=>i.state!=='active');
  const active=items.filter(i=>i.state==='active');
  if(data&&!inviteOnly&&!data.requests?.length&&!items.length&&!history.length&&!family.issue&&!family.decision&&!view)return null;
  const refresh=<button type="button" disabled={busy||family.pending} className="reg-btn-outline min-h-11" onClick={()=>{family.ack();family.refresh();}}>{t.retry}</button>;
  return <section aria-label={c.manage} className="reg-card min-w-0 space-y-2 p-4 wrap-anywhere sm:p-5">
    {(!data||family.issue)&&refresh}
    {family.decision&&<p role="status" className="reg-callout reg-callout--info">
      {t.number} · {family.decision.entryId.slice(0,8).toUpperCase()} · {t.party.members} {family.decision.position} · {family.decision.state==='unknown'?c.unknownCancel:t.party[family.decision.state]}
    </p>}
    {family.issue&&<p role="alert" className="reg-callout reg-callout--danger">{family.unknown?t.unknownSections:c[family.issue]}</p>}
    {!data&&!family.issue&&<p role="status">{t.loading}</p>}
    {view&&data&&!reply&&<p role="alert">{c.conflict}</p>}
    {data?.requests?.map(request=><RelationshipRequest key={request.linkId} request={request} family={family} labels={t}/>)}
    {!!pending.length&&<ul aria-live="polite" className="divide-y divide-line">{pending.map(display)}</ul>}
    {!!active.length&&<ul className="divide-y divide-line">{active.map(display)}</ul>}
    {inviteOnly&&<AddFamily family={family} labels={t} closed={!data?.open} disabled={busy||!data||(data.registered&&!data.supported)}/>}
    {!!history.length&&<details><summary className="cursor-pointer py-3">{c.history} · {history.length}</summary><ul>{history.map(display)}</ul></details>}
    {!masked&&reply&&data?.registered&&data.supported&&<Reply key={reply.confirmationId} family={family} labels={t} item={reply} close={()=>show(undefined)}/>}
  </section>;
}

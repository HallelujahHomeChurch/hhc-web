import {Button,Checkbox,Dialog} from '@hallelujahhomechurch/ui';
import {Loader2} from 'lucide-react';
import {useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import {FamilyChoice,sameNameSuffix} from './FamilyChoices';
import {familyRequest,type FamilyAccess,type FamilyMatch,type FamilyInvite,type FamilyLink} from './household';
import {validId} from './annual';
import type {Labels} from './PassportFields';
import type {Locale} from '@/i18n/locales';

const relationships=['spouse','father','mother','son','daughter','olderBrother','olderSister','youngerBrother','youngerSister','grandfather','grandmother','maternalGrandfather','maternalGrandmother','grandson','granddaughter','daughtersSon','daughtersDaughter'];
const control='min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-ink';
const link='min-h-11 text-start font-semibold text-primary';
type Props={family:FamilyAccess;labels:Labels};
type Candidate={name:string;token?:string;linkId?:string;upgrade?:string};

function Scope({labels:t,dependents,checked,change,receiving,upgrade,group,selection}:{
  labels:Labels;dependents?:FamilyLink['dependents'];checked:boolean;change:(value:boolean)=>void;
  receiving?:boolean;upgrade?:boolean;group?:boolean;
  selection?:{indices:number[];toggle:(index:number)=>void};
}){
  const c=t.co;
  return <>
    <h3 className="font-bold">{c.general}</h3>
    <p className="text-sm text-muted">{group?c.groupScope:c.scope}</p>
    {dependents&&<>
      <div className="reg-inset space-y-2 p-3.5">
        <h3 className="font-bold text-primary">{c.joint}</h3>
        {!receiving&&dependents.length>0&&<p className="text-sm">{c.jointSelection}</p>}
        <ul className="font-semibold">{dependents.map((d,index)=><li key={index}>
          {selection?<label className="flex min-h-11 items-center gap-3">
            <Checkbox checked={selection.indices.includes(index)} onChange={()=>selection.toggle(index)}/>
            {d.name} · {t.party[d.kind]}
          </label>:<span>{d.name} · {t.party[d.kind]}</span>}
        </li>)}</ul>
        <p className="text-sm">{c.jointScope}</p>
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <Checkbox checked={checked} onChange={e=>change(e.target.checked)}/>{receiving?c.agreeJoint:c.inviteConsent}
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

function InviteForm({family,labels:t,candidate,onDone,back,closed}:Props&{candidate:Candidate;onDone:()=>void;back:()=>void;closed:boolean}){
  const c=t.co;
  const {linkId,token,upgrade}=candidate;
  const linked=family.data?.linked.find(l=>l.linkId===linkId);
  const [relationship,setRelation]=useState(linked?.canJoint?'spouse':'');
  const [approved,approve]=useState<{confirmationId:string;indices:number[]}>();
  const [operationId]=useState(()=>crypto.randomUUID());
  const eligible=linked?.canJoint&&relationship==='spouse'&&linked.confirmationId;
  const joint=!!eligible&&approved?.confirmationId===eligible;
  const needsSelection=joint&&!!linked?.dependents?.length&&!approved.indices.length;
  const delivered=family.data?.items.some(i=>i.direction==='sent'&&i.operationId===operationId);
  const blocked=family.pending||!family.data||!!delivered||family.data.items.some(i=>i.state==='incomplete')||
    (family.data.registered&&!family.data.supported)||!!(linkId&&!linked);
  useEffect(()=>{if(delivered)onDone();},[delivered,onDone]);
  return <fieldset className="min-w-0 space-y-3" disabled={blocked}>
    <legend className="py-2 font-bold">{candidate.name}</legend>
    <p className="text-sm">{t.familyAdd.invitation} {closed?c.inviteOnly:t.familyAdd.registration}</p>
    {linked?.canJoint?<p>{c.relationship.split(/[,、]/)[0]}</p>:<label className="grid gap-1">{c.relation}
      <select value={relationship} className={control} onChange={e=>setRelation(e.target.value)}>
        <option value="">—</option>
        {relationships.map((value,i)=><option key={value} value={value}>{c.relationship.split(/[,、]/)[i]}</option>)}
      </select>
    </label>}
    <Scope labels={t} upgrade={!!upgrade} dependents={eligible?linked.dependents??[]:undefined}
      checked={joint} change={value=>approve(value&&eligible?{confirmationId:eligible,indices:[]}:undefined)}
      selection={joint?{indices:approved.indices,toggle:index=>{
        const selected=approved.indices;
        approve({...approved,indices:selected.includes(index)?selected.filter(i=>i!==index):[...selected,index].sort((a,b)=>a-b)});
      }}:undefined}/>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className={link} onClick={back}>← {t.party.back}</button>
      <SubmitChoice disabled={!!blocked||!relationship||needsSelection||!!upgrade&&!joint} busy={family.pending} busyLabel={t.submittingRequest} label={joint?c.sendJoint:c.send} run={async()=>{
        if(true===await family.act('invite',{operationId,relationship,consent:true,
          ...(upgrade&&{scopeId:upgrade}),...(joint&&{joint:true,confirmationId:approved.confirmationId,jointIndices:approved.indices}),...(linkId?{linkId}:{token})}))onDone();
      }}/>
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
    {matches?.map(m=><FamilyChoice key={m.token} name={m.nickname+' · '+m.maskedEmail} action={t.familyAdd.invite}
      detail={m.linked?t.familyAdd.linked:undefined} choose={()=>choose({name:m.nickname+' · '+m.maskedEmail,token:m.token})}/> )}
  </div>;
}

export function AddFamily({family,labels:t,blocked,pendingReason,children,disabled,closed,unsure}:Props&{
  unsure?:boolean; blocked?:string; pendingReason?: string; children?:(close:()=>void)=>ReactNode; disabled?:boolean; closed:boolean;
}){
  const [open,show]=useState(false);
  const [candidate,choose]=useState<Candidate>();
  const initialPath=children?'guest':unsure?'unsure':'member';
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
  if (pendingReason) return <div className="space-y-1">
    <button type="button" className="reg-btn-soft" disabled>＋ {title}</button>
    <p role="status" className="text-sm text-muted">{pendingReason}</p>
  </div>;
  return <div>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} className="reg-btn-soft" disabled={disabled||family.pending}
      onClick={()=>show(true)}>＋ {title}</button>
    {open&&!masked&&<Dialog isOpen title={title} closeLabel={t.cancelSection}
      onOpenChange={value=>{if(!value&&!family.pending)close();}}>
      <fieldset data-sentry-block data-sentry-mask ref={body} tabIndex={-1} disabled={(disabled&&!family.failed)||family.pending}
        className="min-w-0 space-y-4 wrap-anywhere">
        {family.issue&&<p role="alert" className="reg-callout reg-callout--danger">{family.unknown?t.unknownSections:c[family.issue]}{' '}
          <button type="button" className={link} onClick={()=>{family.ack();family.refresh();}}>{t.retry}</button></p>}
        {!children&&unsupported&&<p role="alert" className="reg-callout reg-callout--warning">{c.incomplete}</p>}
        {candidate&&(!candidate.linkId||data?.linked.some(l=>l.linkId===candidate.linkId))?<InviteForm family={family} labels={t} candidate={candidate} closed={stop}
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
                const active=data.items.find(p=>p.state==='active'&&p.linkId===linkId);
                if(active&&!active.canJoint)return null;
                if(data.items.some(p=>p.linkId===linkId&&['pending','review','ready'].includes(p.state)))return null;
                return <FamilyChoice key={linkId}
                name={names[i]} detail={a.linked+sameNameSuffix(names,i)} action={active?c.upgrade:a.invite}
                choose={()=>choose({name:names[i]+sameNameSuffix(names,i),linkId,upgrade:active?.scopeId})}/>;})}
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
      <Scope labels={t} receiving group={(item.memberCount??0)>2} upgrade={upgrade}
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

export function FamilyInvites({family,labels:t,locale,busy}:Props&{locale:Locale;busy:boolean}){
  const {data,act}=family;
  const masked=useContext(RegistrationMasked);
  const [view,show]=useState<Pick<FamilyInvite,'scopeId'|'confirmationId'|'state'>>();
  const [upgrade,choose]=useState<string>();
  const c=t.co;
  const items=data?.items.filter(i=>!past.includes(i.state))??[];
  const history=data?.items.filter(i=>past.includes(i.state)&&i.state!=='superseded')??[];
  const reply=view&&items.find(i=>i.scopeId===view.scopeId&&i.confirmationId===view.confirmationId&&i.state===view.state);
  const group=upgrade&&items.find(i=>i.state==='active'&&i.canJoint&&i.scopeId===upgrade);
  const linked=group&&data?.linked.find(l=>l.linkId===group.linkId&&l.canJoint);
  if(!family.enabled)return null;
  const display=(item:FamilyInvite)=>{
    const {scopeId,state,direction}=item;
    const current=state==='active'||state==='incomplete';
    const incoming=direction==='received'&&state==='pending';
    const term=state==='superseded'?c.revoked:c[state];
    const name=item.scope?.join(' · ')||item.name;
    const action=(text:string,onClick:()=>void,tone:'soft'|'outline'|'danger'='soft')=><button type="button"
      className={tone==='soft'?'reg-btn-soft min-h-11 text-sm':tone==='danger'?'reg-btn-outline min-h-11 border-danger/50 text-sm text-danger hover:bg-danger/10':'reg-btn-outline min-h-11 text-sm'}
      disabled={busy||family.pending} onClick={onClick}>{text}</button>;
    return <li key={scopeId} className="space-y-1.5 py-3">
      <p className="flex flex-wrap items-center justify-between gap-2 font-semibold">{name}
        <span className={'reg-pill '+(state==='active'?'reg-pill--success':incoming||state==='review'?'reg-pill--warning':'reg-pill--muted')}>{incoming?c.received:term}</span></p>
      {direction!=='review'&&item.relationship&&<p className="text-sm text-muted">{direction==='received'?c.as:c.relation} · {c.relationship.split(/[,、]/)[relationships.indexOf(item.relationship)]}</p>}
      {state==='incomplete'&&<p role="alert" className="text-sm">{c.stopHelp}</p>}
      {!!item.memberCount&&(!current||state==='active')&&<p className="text-sm text-muted">{c.groupSize} · {item.memberCount}</p>}
      {state==='active'&&<p className="text-sm">{item.joint?c.joint:c.general}</p>}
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
        {state==='active'&&item.canJoint&&item.linkId&&action(c.upgrade,()=>choose(item.scopeId))}
        {current&&action(c.stop,()=>{if(window.confirm(name+' · '+c.stopConfirm))void act('stop',{scopeId});},'danger')}
      </div>
    </li>;
  };
  return <section aria-label={c.manage} className="reg-card min-w-0 space-y-3 px-4 py-3.5 wrap-anywhere sm:px-5">
    <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line pb-2.5"><h2 className="text-base font-bold">{c.manage}</h2>
      <button type="button" disabled={busy||family.pending} className="reg-btn-outline min-h-9 text-xs" onClick={()=>{family.ack();family.refresh();}}>{t.retry}</button></div>
    {family.decision&&<p role="status" className="reg-callout reg-callout--info">
      {t.number} · {family.decision.entryId.slice(0,8).toUpperCase()} · {t.party.members} {family.decision.position} · {family.decision.state==='unknown'?c.unknownCancel:t.party[family.decision.state]}
    </p>}
    {family.issue&&<p role="alert" className="reg-callout reg-callout--danger">{family.unknown?t.unknownSections:c[family.issue]}</p>}
    {!data&&!family.issue&&<p role="status">{t.loading}</p>}
    {view&&data&&!reply&&<p role="alert">{c.conflict}</p>}
    <ul aria-live="polite" className="divide-y divide-line">{items.map(display)}</ul>
    <AddFamily family={family} labels={t} closed={!data?.open} disabled={busy||!data||(data.registered&&!data.supported)}/>
    {!!history.length&&<details><summary className="cursor-pointer py-3">{c.history} · {history.length}</summary><ul>{history.map(display)}</ul></details>}
    {!masked&&reply&&data?.registered&&data.supported&&<Reply key={reply.confirmationId} family={family} labels={t} item={reply} close={()=>show(undefined)}/>}
    {!masked&&linked&&<Dialog isOpen title={c.upgrade} closeLabel={t.cancelSection} onOpenChange={value=>{if(!value&&!family.pending)choose(undefined);}}>
      <div data-sentry-block data-sentry-mask>
        <InviteForm family={family} labels={t} candidate={{name:linked.displayName||t.party.familyMember,linkId:linked.linkId,upgrade}}
          closed={!data?.open} back={()=>choose(undefined)} onDone={()=>choose(undefined)}/>
      </div>
    </Dialog>}
  </section>;
}

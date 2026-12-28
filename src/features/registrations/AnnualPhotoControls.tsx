import {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Image as ImageIcon, Loader2} from 'lucide-react';
import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import {PassportPhotoPreview} from '@hallelujahhomechurch/ui/passport';
import type {Locale} from '@/i18n/locales';
import {annualRequest} from './annualTransport';
import {annualStep} from './annualStep';
import {validId, type Auth} from './annual';
import {PassportScan} from './PassportScan';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';

import {memberPhotoCopy, photoCopy, photoOriginCopy} from './annualPhotoCopy';
import {useBeforeUnload} from './useBeforeUnload';

type PreviewProps = {locale: Locale; subjectLabel?: string; autoFocus?: boolean; textButton?: boolean; onUsePhoto?: () => void} & (
  {imageBase64: string; auth?: never; request?: never; version?: never; origin?: 'local'} |
  {imageBase64?: never; auth: Auth; request: Record<string, unknown>; version: string; origin?: 'pending' | 'source'}
);

export function PhotoPreview(props: PreviewProps) {
  const {locale, version, onUsePhoto, origin} = props;
  const c=photoCopy[locale];
  const member = memberPhotoCopy[locale];
  const labels = photoOriginCopy[locale];
  const title = origin ? labels[origin] : c[0];
  const modalTitle = props.subjectLabel ? `${title} · ${props.subjectLabel}` : title;
  const button = props.textButton && onUsePhoto ? member.previewToUse : member.preview;
  const [image,setImage]=useState<string>();
  const [failed,fail]=useState(false);
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController | undefined>(undefined);
  function close(){
    controller.current?.abort();
    controller.current=undefined;
    setImage(undefined);setBusy(false);fail(false);
  }
  useLayoutEffect(()=>()=>controller.current?.abort(),[]);
  useEffect(()=>{
    if(!image)return;
    const timeout=setTimeout(close,60000);
    return()=>clearTimeout(timeout);
  },[image]);
  async function preview(){
    if(controller.current || document.hidden)return;
    const active=new AbortController();
    controller.current=active;
    setBusy(true);
    fail(false);
    try{
      const result = props.imageBase64 === undefined
        ? await annualRequest(props.request, props.auth, active.signal) as {version?: string; imageBase64?: string}
        : {imageBase64: props.imageBase64, version};
      if(result.version!==version || !result.imageBase64 || !/^[A-Za-z0-9_-]+$/.test(result.imageBase64))throw Error();
      if(!active.signal.aborted && !document.hidden)setImage('data:image/jpeg;base64,'+result.imageBase64.replace(/-/g,'+').replace(/_/g,'/'));
    }catch{if(!active.signal.aborted)fail(true)}
    finally{if(controller.current===active){controller.current=undefined;setBusy(false)}}
  }
  return <>
    <Button type="button" variant={origin ? 'secondary' : 'ghost'} aria-label={props.textButton ? undefined : title}
      className="min-h-11 min-w-11 max-w-full whitespace-normal"
      autoFocus={props.autoFocus} isDisabled={busy} onPress={()=>void preview()}>
      {!props.textButton && <ImageIcon size={18} aria-hidden="true"/>}
      {button}
    </Button>
    {(busy || failed || image) && <PassportPhotoPreview
      source={image} locale={locale} title={modalTitle} alt={title} closeLabel={c[7]}
      pending={busy ? modalTitle+'…' : undefined} error={failed ? c[6] : undefined}
      onClose={close} onError={()=>fail(true)}
      actions={onUsePhoto && <>
        {!origin && <p>{c[5]}</p>}
        <Button type="button" className="whitespace-normal" onPress={()=>{onUsePhoto();close()}}>{origin ? labels.use : member.use}</Button>
      </>}
    />}
  </>;
}

export function SupplementPhoto({locale,t,auth,eventId,entryId,subjectId,subjectLabel,refresh,reloading,stale,setStale,passportVersion,eventVersion,scopeId,pendingPhotoVersion,sourcePhotoVersion,hidden}:{
  locale:Locale;t:Labels;auth:Auth;eventId:string;entryId:string;subjectId:string;subjectLabel?:string;refresh:(saved?:boolean)=>void;
  reloading?:boolean;stale?:'focus'|'notice';setStale:(value?:'focus'|'notice')=>void;
  passportVersion:string;eventVersion?:string;scopeId?:string;pendingPhotoVersion?:string;sourcePhotoVersion?:string;hidden?:boolean;
}){
  const c=photoCopy[locale];
  const labels=photoOriginCopy[locale];
  const masked = useContext(RegistrationMasked) || !!hidden;
  const [open,show]=useState(false);
  const [image,select]=useState<string>();
  const [reuse,setReuse]=useState<"pending"|"source">();
  const [scanKey,resetScan]=useState(0);
  const [consent,agree]=useState(false);
  const [busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const [slowSave,setSlowSave]=useState(false);
  const [picking,pick]=useState(false);
  const [failed,fail]=useState<boolean | 'unconfirmed'>(false);
  const operation=useRef(crypto.randomUUID());
  const active=useRef<AbortController | undefined>(undefined);
  const addWrap=useRef<HTMLSpanElement>(null);
  const locked = masked || busy || saving || picking;
  const canSave = !locked && consent && !!(image || reuse);
  useBeforeUnload(open && !!image && !saving);
  useLayoutEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{
    if(!open && !masked && !reloading && stale==='focus'){
      const id = requestAnimationFrame(() => addWrap.current?.querySelector('button')?.focus());
      return () => cancelAnimationFrame(id);
    }
  },[open,masked,reloading,stale]);
  function choose(value?: string, stored?: 'pending' | 'source') {
    select(value);
    setReuse(stored);
    agree(false);
    fail(false);
    operation.current=crypto.randomUUID();
    if (stored) resetScan(key => key + 1);
  }
  function close() {
    choose();
    show(false);
  }
  async function save(){
    if(!canSave || document.hidden || active.current)return;
    const controller=new AbortController();
    active.current=controller;
    setSaving(true);fail(false);
    const slow = window.setTimeout(() => setSlowSave(true), 5000);
    controller.signal.addEventListener('abort', () => window.clearTimeout(slow), {once: true});
    try{
      const result=await annualStep(controller.signal, step => annualRequest({action:'annual_photo_supplement',eventId,entryId,subjectId,passportVersion,operationId:operation.current,
        ...(scopeId ? {scopeId,eventVersion} : {}),
        ...(reuse==='pending'?{pendingPhotoVersion}:reuse==='source'?{sourcePhotoVersion}:{imageBase64:image}),
        dataUseConsent:true,samePassport:true},auth,step)) as {attachmentVersion?:string};
      if(!validId(result.attachmentVersion))throw Error();
      if(!controller.signal.aborted){close();refresh(true)}
    }catch(error){
      if(controller.signal.aborted)return;
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        agree(false);
        fail('unconfirmed');
        refresh(false);
      } else if(error && typeof error==='object' && 'status' in error && (error.status===412 || error.status===409)){
        close();
        setStale('focus');
        refresh(false);
      }else fail(true);
    }
    finally{
      window.clearTimeout(slow);
      if(active.current===controller){active.current=undefined;setSlowSave(false);setSaving(false)}
    }
  }
  if(!open)return masked ? null : <>
    {stale && <p role="alert" className="reg-callout reg-callout--warning">{t.party.reconnect}</p>}
    <span ref={addWrap} className="contents">
      <Button variant="secondary" className="min-h-11 scroll-mt-28" autoFocus={!reloading && stale==='focus'}
        onFocus={()=>{if(stale==='focus')setStale('notice')}}
        onPress={()=>{setStale();show(true)}}>{c[1]}</Button>
    </span>
  </>;
  return <div hidden={masked} className="reg-inset grid min-w-0 basis-full gap-3 p-3">
    <PassportScan key={scanKey} locale={locale} eventPhoto photoOnly hidden={masked} disabled={busy || saving}
      photoActions={!locked && image ? <PhotoPreview locale={locale} subjectLabel={subjectLabel} imageBase64={image} origin="local" /> : undefined}
      onPicking={pick} onBusy={setBusy} onSelected={()=>{
        if (masked || active.current) return false;
        // A rejected replacement keeps the prior image, but not its confirmation.
        agree(false);
        return true;
      }} onPhoto={value=>choose(value)}/>
    {!locked && validId(pendingPhotoVersion) && <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold">{labels.pendingLabel}</span>
      <PhotoPreview locale={locale} subjectLabel={subjectLabel} auth={auth} origin="pending" version={pendingPhotoVersion}
        request={{action:'annual_photo_preview',eventId,entryId,subjectId,version:pendingPhotoVersion}}
        onUsePhoto={reuse==='pending' ? undefined : ()=>choose(undefined,'pending')}/>
      {reuse==='pending' && <span className="reg-pill reg-pill--primary" role="status">{c[9]}</span>}
    </div>}
    {!locked && validId(sourcePhotoVersion) && <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold">{labels.sourceLabel}</span>
      <PhotoPreview locale={locale} subjectLabel={subjectLabel} auth={auth} origin="source" version={sourcePhotoVersion}
        request={{action:'annual_photo_supplement_source_preview',eventId,entryId,subjectId,version:sourcePhotoVersion}}
        onUsePhoto={reuse==='source' ? undefined : ()=>choose(undefined,'source')}/>
      {reuse==='source' && <span className="reg-pill reg-pill--primary" role="status">{c[4]}</span>}
    </div>}
    <label className="flex min-h-11 items-center gap-2"><Checkbox disabled={locked || !(image || reuse)} checked={consent} onChange={e=>agree(e.target.checked)}/>{c[5]}</label>
    {saving && slowSave && (
      <p role="status" className="reg-callout reg-callout--info flex items-center gap-2 font-semibold text-ink">
        <Loader2 size={15} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none text-primary" />
        {t.saveWaiting}
      </p>
    )}
    {failed && <p role="alert" className="reg-callout reg-callout--danger">
      {failed === 'unconfirmed' ? t.saveUnconfirmed : t.party.reconnect + ' · ' + t.checkWithOffice}
    </p>}
    <div className="grid grid-cols-2 gap-3 border-t border-line pt-3 sm:ms-auto sm:max-w-64">
      <Button variant="outline" isDisabled={locked} onPress={close}>{t.cancelEdit}</Button>
      <Button isDisabled={!canSave} onPress={()=>void save()}>
        {saving ? (
          <>
            <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {t.savingChanges}
          </>
        ) : t.saveChanges}
      </Button>
    </div>
  </div>;
}

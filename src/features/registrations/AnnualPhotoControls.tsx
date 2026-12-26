import {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Image as ImageIcon} from 'lucide-react';
import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import {PassportPhotoPreview} from '@hallelujahhomechurch/ui/passport';
import type {Locale} from '@/i18n/locales';
import {annualRequest} from './annualTransport';
import {validId, type Auth} from './annual';
import {PassportScan} from './PassportScan';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';

import {memberPhotoCopy, photoCopy, photoOriginCopy} from './annualPhotoCopy';

type PreviewProps = {locale: Locale; autoFocus?: boolean; textButton?: boolean; onUsePhoto?: () => void} & (
  {imageBase64: string; auth?: never; request?: never; version?: never; origin?: 'local'} |
  {imageBase64?: never; auth: Auth; request: Record<string, unknown>; version: string; origin?: 'pending' | 'source'}
);

export function PhotoPreview(props: PreviewProps) {
  const {locale, version, onUsePhoto, origin} = props;
  const c=photoCopy[locale];
  const member = memberPhotoCopy[locale];
  const labels = photoOriginCopy[locale];
  const title = origin ? labels[origin] : c[0];
  const confirm = origin === 'pending' ? labels.usePending : origin === 'source' ? labels.useSource : member.use;
  const button = origin ? title : props.textButton ? onUsePhoto ? member.previewToUse : member.preview : undefined;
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
    <Button type="button" variant={origin ? 'secondary' : 'ghost'} aria-label={button ? undefined : title}
      className="min-h-11 min-w-11 max-w-full whitespace-normal"
      autoFocus={props.autoFocus} isDisabled={busy} onPress={()=>void preview()}>
      {(!button || origin) && <ImageIcon size={18} aria-hidden="true"/>}
      {button}
    </Button>
    {(busy || failed || image) && <PassportPhotoPreview
      source={image} locale={locale} title={title} closeLabel={c[7]}
      pending={busy ? title+'…' : undefined} error={failed ? c[6] : undefined}
      onClose={close} onError={()=>fail(true)}
      actions={onUsePhoto && <>
        <p>{c[5]}</p>
        <Button type="button" className="whitespace-normal" onPress={()=>{onUsePhoto();close()}}>{confirm}</Button>
      </>}
    />}
  </>;
}

export function SupplementPhoto({locale,t,auth,eventId,entryId,subjectId,refresh,eventVersion,scopeId,pendingPhotoVersion,sourcePhotoVersion,hidden}:{
  locale:Locale;t:Labels;auth:Auth;eventId:string;entryId:string;subjectId:string;refresh:()=>void;
  eventVersion?:string;scopeId?:string;pendingPhotoVersion?:string;sourcePhotoVersion?:string;hidden?:boolean;
}){
  const c=photoCopy[locale];
  const masked = useContext(RegistrationMasked) || !!hidden;
  const [open,show]=useState(false);
  const [image,select]=useState<string>();
  const [reuse,setReuse]=useState<"pending"|"source">();
  const [scanKey,resetScan]=useState(0);
  const [consent,agree]=useState(false);
  const [busy,setBusy]=useState(false);
  const [picking,pick]=useState(false);
  const [failed,fail]=useState(false);
  const operation=useRef(crypto.randomUUID());
  const active=useRef<AbortController | undefined>(undefined);
  const locked = masked || busy || picking;
  const canSave = !locked && consent && !!(image || reuse);
  useLayoutEffect(()=>()=>active.current?.abort(),[]);
  function choose(value?: string, stored?: 'pending' | 'source') {
    select(value);
    setReuse(stored);
    agree(!!stored);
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
    setBusy(true);fail(false);
    try{
      const result=await annualRequest({action:'annual_photo_supplement',eventId,entryId,subjectId,operationId:operation.current,
        ...(scopeId ? {scopeId,eventVersion} : {}),
        ...(reuse==='pending'?{pendingPhotoVersion}:reuse==='source'?{sourcePhotoVersion}:{imageBase64:image}),
        dataUseConsent:true,samePassport:true},auth,controller.signal) as {attachmentVersion?:string};
      if(!validId(result.attachmentVersion))throw Error();
      if(!controller.signal.aborted){close();refresh()}
    }catch{if(!controller.signal.aborted)fail(true)}
    finally{if(active.current===controller){active.current=undefined;setBusy(false)}}
  }
  if(!open)return masked ? null : <Button variant="ghost" onPress={()=>show(true)}>{c[1]}</Button>;
  return <div hidden={masked} className="grid gap-2">
    <PassportScan key={scanKey} locale={locale} eventPhoto photoOnly hidden={masked} disabled={busy}
      photoActions={!locked && image ? <PhotoPreview locale={locale} imageBase64={image} origin="local" /> : undefined}
      onPicking={pick} onBusy={setBusy} onSelected={()=>{
        if (masked || active.current) return false;
        // A rejected replacement keeps the prior image, but not its confirmation.
        agree(false);
        return true;
      }} onPhoto={value=>choose(value)}/>
    {!locked && validId(pendingPhotoVersion) && <div className="flex flex-wrap items-center gap-2">
      <PhotoPreview locale={locale} auth={auth} origin="pending" version={pendingPhotoVersion}
        request={{action:'annual_photo_preview',eventId,entryId,subjectId,version:pendingPhotoVersion}}
        onUsePhoto={()=>choose(undefined,'pending')}/>
      {reuse==='pending' && <span role="status">{c[9]}</span>}
    </div>}
    {!locked && validId(sourcePhotoVersion) && <div className="flex flex-wrap items-center gap-2">
      <PhotoPreview locale={locale} auth={auth} origin="source" version={sourcePhotoVersion}
        request={{action:'annual_photo_supplement_source_preview',eventId,entryId,subjectId,version:sourcePhotoVersion}}
        onUsePhoto={()=>choose(undefined,'source')}/>
      {reuse==='source' && <span role="status">{c[4]}</span>}
    </div>}
    <label className="flex min-h-11 items-center gap-2"><Checkbox disabled={locked} checked={consent} onChange={e=>agree(e.target.checked)}/>{c[5]}</label>
    {failed && <p role="alert">{t.party.reconnect} · {t.checkWithOffice}</p>}
    <div className="flex gap-2"><Button isDisabled={!canSave} onPress={()=>void save()}>{t.saveChanges}</Button>
      <Button variant="ghost" isDisabled={locked} onPress={close}>{t.cancelEdit}</Button></div>
  </div>;
}

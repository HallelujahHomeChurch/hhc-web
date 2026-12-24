import {useEffect, useRef, useState} from 'react';
import {Image as ImageIcon} from 'lucide-react';
import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import type {Locale} from '@/i18n/locales';
import {annualRequest} from './annualTransport';
import {validId, type Auth} from './annual';
import {PassportScan} from './PassportScan';
import type {Labels} from './PassportFields';

import {memberPhotoCopy, photoCopy} from './annualPhotoCopy';

type PreviewProps = {locale: Locale; textButton?: boolean; onUsePhoto?: () => void} & (
  {imageBase64: string; auth?: never; request?: never; version?: never} |
  {imageBase64?: never; auth: Auth; request: Record<string, unknown>; version: string}
);

export function PhotoPreview(props: PreviewProps) {
  const {locale, version, onUsePhoto, textButton} = props;
  const c=photoCopy[locale];
  const member = memberPhotoCopy[locale];
  const [image,setImage]=useState<string>();
  const [failed,fail]=useState(false);
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController | undefined>(undefined);
  const dialog=useRef<HTMLDialogElement>(null);
  function close(){
    controller.current?.abort();
    controller.current=undefined;
    setImage(undefined);setBusy(false);fail(false);
    if(dialog.current?.open)dialog.current.close();
  }
  useEffect(()=>{
    const hide=()=>{if(document.hidden)close()};
    document.addEventListener('visibilitychange',hide);
    return()=>{document.removeEventListener('visibilitychange',hide);controller.current?.abort()};
  },[]);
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
    dialog.current?.showModal();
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
    <Button variant="ghost" aria-label={textButton ? undefined : c[0]} className="min-h-11 min-w-11 rounded-full"
      isDisabled={busy} onPress={()=>void preview()}>
      {textButton ? onUsePhoto ? member.previewToUse : member.preview : <ImageIcon size={20} aria-hidden="true"/>}
    </Button>
    <dialog ref={dialog} onCancel={close} onClose={close} aria-label={c[0]} className="sentry-block m-auto max-h-[90vh] max-w-[min(95vw,50rem)] overflow-auto rounded-xl bg-paper p-4 text-foreground backdrop:bg-black/50" data-sentry-block>
      {busy && <p role="status" aria-busy="true">{c[0]}…</p>}
      {failed && <p role="alert">{c[6]}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element -- Render the private preview directly from memory. */}
      {image && <img src={image} alt={c[0]} className="max-h-[70vh] max-w-full object-contain" />}
      {image && onUsePhoto && textButton && <p>{c[5]}</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        {image && onUsePhoto && <Button onPress={()=>{onUsePhoto();close()}}>{textButton ? member.use : c[4] + ' · ' + c[5]}</Button>}
        <Button variant="ghost" onPress={close}>{c[7]}</Button>
      </div>
    </dialog>
  </>;
}

export function SupplementPhoto({locale,t,auth,eventId,entryId,subjectId,refresh,eventVersion,scopeId,pendingPhotoVersion,sourcePhotoVersion}:{
  locale:Locale;t:Labels;auth:Auth;eventId:string;entryId:string;subjectId:string;refresh:()=>void;
  eventVersion?:string;scopeId?:string;pendingPhotoVersion?:string;sourcePhotoVersion?:string;
}){
  const c=photoCopy[locale];
  const [open,show]=useState(false);
  const [image,select]=useState<string>();
  const [reuse,setReuse]=useState<"pending"|"source">();
  const [consent,agree]=useState(false);
  const [busy,setBusy]=useState(false);
  const [picking,pick]=useState(false);
  const [failed,fail]=useState(false);
  const operation=useRef(crypto.randomUUID());
  const active=useRef<AbortController | undefined>(undefined);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function save(){
    if((!image&&!reuse) || !consent || active.current)return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);fail(false);
    try{
      const result=await annualRequest({action:'annual_photo_supplement',eventId,entryId,subjectId,operationId:operation.current,
        ...(scopeId ? {scopeId,eventVersion} : {}),
        ...(reuse==='pending'?{pendingPhotoVersion}:reuse==='source'?{sourcePhotoVersion}:{imageBase64:image}),
        dataUseConsent:true,samePassport:true},auth,controller.signal) as {attachmentVersion?:string};
      if(!validId(result.attachmentVersion))throw Error();
      if(!controller.signal.aborted){select(undefined);show(false);refresh()}
    }catch{if(!controller.signal.aborted)fail(true)}
    finally{if(active.current===controller){active.current=undefined;setBusy(false)}}
  }
  if(!open)return <Button variant="ghost" onPress={()=>show(true)}>{c[1]}</Button>;
  return <div className="grid gap-2">
    <PassportScan locale={locale} eventPhoto photoOnly onPicking={pick} onBusy={setBusy} onSelected={()=>!active.current} onPhoto={value=>{select(value);setReuse(undefined);operation.current=crypto.randomUUID();agree(false)}}/>
    {validId(pendingPhotoVersion) && <div className="flex items-center gap-2"><PhotoPreview locale={locale} auth={auth} version={pendingPhotoVersion} request={{action:'annual_photo_preview',eventId,entryId,subjectId,version:pendingPhotoVersion}} onUsePhoto={()=>{setReuse('pending');select(undefined);agree(true)}}/>{reuse==='pending'?c[9]:c[4]}</div>}
    {validId(sourcePhotoVersion) && <div className="flex items-center gap-2"><PhotoPreview locale={locale} auth={auth} version={sourcePhotoVersion} request={{action:'annual_photo_supplement_source_preview',eventId,entryId,subjectId,version:sourcePhotoVersion}} onUsePhoto={()=>{setReuse('source');select(undefined);agree(true)}}/>{reuse==='source'?c[9]:c[4]}</div>}
    <label className="flex min-h-11 items-center gap-2"><Checkbox checked={consent} onChange={e=>agree(e.target.checked)}/>{c[5]}</label>
    {failed && <p role="alert">{t.party.reconnect} · {t.checkWithOffice}</p>}
    <div className="flex gap-2"><Button isDisabled={(!image&&!reuse)||!consent||busy||picking} onPress={()=>void save()}>{t.saveChanges}</Button>
      <Button variant="ghost" isDisabled={busy} onPress={()=>{select(undefined);setReuse(undefined);show(false);agree(false)}}>{t.cancelEdit}</Button></div>
  </div>;
}

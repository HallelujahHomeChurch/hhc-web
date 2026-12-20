'use client';
import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction} from 'react';
import {ArrowDownWideNarrow, ArrowLeft, ChevronDown, ChevronRight, ChevronUp, MoreVertical, RefreshCw, SendHorizontal, ThumbsDown, ThumbsUp, X} from 'lucide-react';
import {Button, Menu} from '@hallelujahhomechurch/ui';
import {MediaTeaserCard} from '@hallelujahhomechurch/ui/player';
import type {RecordingComment} from '@hallelujahhomechurch/hhc-web-client';
import type {createMemberVideoApi} from './api';
import {useAccountAuth} from '@/components/layout/AccountControl';
import {prepareCommentAvatars} from './comment-avatar-cache';
import {DiscussionSession,useDraft} from './discussion-session';
import {useDiscussionViewport} from './use-discussion-viewport';
import {CommentAvatar, type CommentProfile} from './CommentAvatar';
import {videoCountLabel, videoLabels, type VideoLabels as Labels} from './video-labels';
import {relativeVideoTime} from './video-format';
import {VideoCommentsSkeleton} from './VideoLoading';
import {LoadingBlock, LoadingStatus} from '@/components/ui/ContentLoading';
import styles from './VideoComments.module.css';

type Api = ReturnType<typeof createMemberVideoApi>;
type CommentOptions = NonNullable<Parameters<Api['comments']>[1]>;
type Presentation = {
 reading:{order:'top'|'newest';counts:Map<string,number>};
 setReadingOrder:(order:'top'|'newest')=>void;
 deferBlur: (action: () => void) => void;
 readComments: (options: CommentOptions) => ReturnType<Api['comments']>;
 mobile: boolean; thread: string | null; composer: string | null; viewer: CommentProfile;
 setScrollNode: (node: HTMLDivElement | null) => void;
 showThread: (id: string | null) => void; selectComposer: Dispatch<SetStateAction<string | null>>;
 close: () => void; measureComposer: (height: number) => void;
};
const PresentationContext = createContext<Presentation>(null!);

export function VideoComments({api,id,locale,count,enabled,onChanged,recommendations}:{recommendations?:ReactNode;api:Api;id:string;locale:string;count?:number;enabled:boolean;onChanged:()=>void}) {
 const t=videoLabels(locale), auth=useAccountAuth();
 const dialog=useRef<HTMLDialogElement>(null), trigger=useRef<HTMLButtonElement>(null), scrollRef=useRef<HTMLDivElement>(null);
 const session=useContext(DiscussionSession);
 const [saved]=useState(()=>session?.panels.get('vod:'+id));
 const [reading,setReading]=useState(()=>({order:saved?.order??'top',counts:saved?.counts??new Map<string,number>()}));
 const positions=useRef(new Map<string|null,number>(saved?[[saved.thread??null,saved.scroll]]:[]));
 useEffect(()=>{session?.panels.delete('vod:'+id);},[session,id]);
 const pointerActive=useRef(false),deferredBlur=useRef<(() => void)[]>([]),pointerTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const deferBlur=useCallback((action:()=>void)=>{if(pointerActive.current)deferredBlur.current.push(action);else action();},[]);
 useEffect(()=>{
  const end=()=>{clearTimeout(pointerTimer.current);pointerTimer.current=setTimeout(()=>{pointerActive.current=false;deferredBlur.current.splice(0).forEach(action=>action());},0);};
  window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);window.addEventListener('blur',end);
  return()=>{clearTimeout(pointerTimer.current);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);window.removeEventListener('blur',end);};
 },[]);
 const readTail=useRef<Promise<unknown>>(Promise.resolve());
 const readComments=useCallback((options:CommentOptions)=>{
  // Queue before fetch so one discussion cannot fill SQL slots with same-user lock waiters.
  const result=readTail.current.then(()=>{options.signal?.throwIfAborted();return api.comments(id,options);});
  readTail.current=result.catch(()=>undefined);return result;
 },[api,id]);
 const [mobile,setMobile]=useState(false),[open,setOpen]=useState(Boolean(saved)),[thread,setThread]=useState<string|null>(saved?.thread??null),[composer,setComposer]=useState<string|null>(saved?.composer??null);
 useLayoutEffect(()=>{
  const node=scrollRef.current;
  if(!saved?.scroll||!node||!mobile||!open||thread!==(saved.thread??null))return;
  const restore=()=>{node.scrollTop=saved.scroll;if(node.scrollTop>=saved.scroll-1)observer.disconnect();};
  const observer=new MutationObserver(restore);
  observer.observe(node,{childList:true,subtree:true});
  node.addEventListener('touchstart',stop,{once:true});
  function stop(){observer.disconnect();}
  return ()=>{observer.disconnect();node.removeEventListener('touchstart',stop);};
 },[saved,mobile,open,thread]);
 const setScrollNode=useCallback((node:HTMLDivElement|null)=>{scrollRef.current=node;},[]);
 const [rootRevision,setRootRevision]=useState(0),[preview,setPreview]=useState<RecordingComment>(),[composerHeight,setComposerHeight]=useState(64);
 const user=auth.status==='authenticated'?auth.session?.user:undefined;
 const viewer=useMemo(()=>({displayName:user?.display_name??'',avatarUrl:user?.avatar_url??undefined}),[user?.display_name,user?.avatar_url]);
 useEffect(()=>{const query=window.matchMedia('(max-width:767px)');const change=()=>setMobile(query.matches);change();query.addEventListener('change',change);return()=>query.removeEventListener('change',change);},[]);
 const showThread=useCallback((next:string|null)=>{positions.current.set(thread,scrollRef.current?.scrollTop??0);setThread(next);setComposer(next);},[thread]);
 const returnFocus=useRef(false);
 const close=useCallback(()=>{returnFocus.current=true;positions.current.set(thread,scrollRef.current?.scrollTop??0);setOpen(false);},[thread]);
 useLayoutEffect(()=>{if(scrollRef.current)scrollRef.current.scrollTop=positions.current.get(thread)??0;},[thread,open,mobile]);
 useDiscussionViewport(dialog, mobile && open,mini=>{
   if(!mini){close();return;}
   session?.panels.set('vod:'+id,{scroll:scrollRef.current?.scrollTop??0,thread,composer,...reading});
   setOpen(false);
 });
 useLayoutEffect(()=>{
  const node=dialog.current;if(!node)return;
  node.toggleAttribute('open',!mobile||open);
  if(!mobile||!open){
   if(mobile && returnFocus.current) trigger.current?.focus({preventScroll:true});
   returnFocus.current=false;
   return;
  }
  // A modal dialog would also disable the player, which remains visible above the panel.
  const interactions=node.closest('[data-video-interactions]');
  const covered=[
   ...Array.from(interactions?.children ?? []).filter(child=>!child.contains(node)),
   ...document.querySelectorAll('.site-footer')
  ].filter(element=>!element.hasAttribute('inert'));
  covered.forEach(element=>element.setAttribute('inert',''));
  const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
  node.querySelector<HTMLButtonElement>('[data-comments-close]')?.focus({preventScroll:true});
  return()=>{
   covered.forEach(element=>element.removeAttribute('inert'));
   document.body.style.overflow=overflow;
  };
 },[mobile,open]);
 const heading=`${count===undefined?'—':new Intl.NumberFormat(locale).format(count)} ${videoCountLabel(locale, 'comments', count)}`;
 const presentation={reading,setReadingOrder:(order:'top'|'newest')=>setReading(previous=>({...previous,order})),deferBlur,readComments,mobile,thread,composer,viewer,setScrollNode,showThread,selectComposer:setComposer,close,measureComposer:setComposerHeight};
 return <PresentationContext.Provider value={presentation}>
  <MediaTeaserCard buttonRef={trigger} className={styles.mobileEntry} title={heading} ariaExpanded={open} avatar={preview && <CommentAvatar comment={preview} size="preview"/>} previewText={preview?.text||(enabled?(count===0?t.firstComment:t.add):t.closed)} onClick={()=>setOpen(true)}/>
  {recommendations}
  <dialog data-comments-panel ref={dialog} onPointerDownCapture={()=>{pointerActive.current=true;}} className={styles.surface} data-mobile={mobile} data-thread={Boolean(thread)} style={{'--comments-composer-height':`${composerHeight}px`} as CSSProperties} aria-label={heading} role={mobile?'dialog':'region'} onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>{if(mobile&&e.key==='Escape'&&!e.defaultPrevented&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();close();}}}>
   <CommentList api={api} id={id} t={t} locale={locale} enabled={enabled} revision={rootRevision} heading={heading} onPreview={setPreview} onCountChanged={onChanged}>
    {enabled?<CommentComposer api={api} id={id} t={t} active={!mobile||composer===null&&thread===null} onDone={()=>{setRootRevision(v=>v+1);onChanged();}}/>:<p>{t.closed}</p>}
   </CommentList>
  </dialog>
 </PresentationContext.Provider>;
}

function CommentComposer({api,id,t,parent,replyTo,active=true,focusOnOpen=true,onDone,onCancel}:{api:Api;id:string;t:Labels;parent?:string;replyTo?:RecordingComment;active?:boolean;focusOnOpen?:boolean;onDone:()=>void;onCancel?:()=>void}) {
 const presentation=useContext(PresentationContext);
 const {mobile,measureComposer}=presentation;

 const session=useContext(DiscussionSession);
 const draftKey='vod:'+id+':'+(replyTo?.id??'root');
 const [text,setText]=useDraft(draftKey),[focused,setFocused]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false),[uncertain,setUncertain]=useState(false);
 const textarea=useRef<HTMLTextAreaElement>(null),form=useRef<HTMLFormElement>(null);
 const intent=useRef<{clientMutationId:string;parentId?:string;replyToId?:string;text:string}|null>(null);
 useLayoutEffect(()=>{const field=textarea.current;if(!active||!field)return;field.style.height='auto';field.style.height=`${Math.min(field.scrollHeight||20,mobile?88:160)}px`;if(mobile)measureComposer(Math.max(64,form.current?.getBoundingClientRect().height??64));},[text,focused,active,mobile,measureComposer]);
 useLayoutEffect(()=>{if(parent&&active&&focusOnOpen)textarea.current?.focus({preventScroll:true});},[parent,active,focusOnOpen]);
 const send=async()=>{
  if(busy||!text.trim())return;setBusy(true);setError(false);
  const saved=session?.attempts.get(draftKey);
  const input=intent.current??{clientMutationId:saved?.text===text?saved.key:crypto.randomUUID(),parentId:parent,replyToId:replyTo?.id,text};
  session?.attempts.set(draftKey,{text,key:input.clientMutationId});
  intent.current=input;setUncertain(true);
  try{await api.createComment(id,input);intent.current=null;setUncertain(false);
  if(!session||session.attempts.get(draftKey)?.key===input.clientMutationId){
   session?.attempts.delete(draftKey);
   if(!session||session.drafts.get(draftKey)===input.text)setText('');
  }setFocused(false);onDone();}
  catch(e){if((e as {status?:number}).status&&[400,403,404,409].includes((e as {status:number}).status)){intent.current=null;setUncertain(false);}setError(true);}
  finally{setBusy(false);}
 };
 const cancel=()=>{session?.attempts.delete(draftKey);setText('');setFocused(false);onCancel?.();};
 const engaged=focused||Boolean(text)||Boolean(parent);
 return <form ref={form} className={`${styles.composer} ${parent?styles.replyComposer:''}`} hidden={!active} data-engaged={engaged} data-editing={focused} onFocus={()=>setFocused(true)} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))presentation.deferBlur(()=>{if(!form.current?.contains(document.activeElement))setFocused(false);});}} onSubmit={e=>{e.preventDefault();void send();}}>
  <span><CommentAvatar comment={presentation.viewer} size={parent?'reply':'composer'}/></span>
  <div className={styles.composerBody}>
   <label className={styles.inputLine}>{replyTo?<span className={styles.replyTarget}>{t.replying} {replyTo.displayName}</span>:null}<span className="sr-only">{parent?t.reply:t.add}</span><textarea ref={textarea} value={text} maxLength={2000} rows={1} placeholder={parent?t.reply:t.add} disabled={busy||uncertain} onFocus={()=>setFocused(true)} onChange={e=>setText(e.target.value)}/></label>
   <div className={styles.composerActions} hidden={!engaged&&!mobile}>
    {engaged?<button type="button" disabled={busy||uncertain} aria-label={t.cancel} onClick={cancel}>{mobile?<X size={18} aria-hidden="true"/>:t.cancel}</button>:null}
    <button className={styles.submit} type="submit" disabled={busy||!text.trim()} aria-label={error?t.retry:parent?t.reply:t.send}>{mobile?<SendHorizontal size={18} aria-hidden="true"/>:error?t.retry:parent?t.reply:t.send}</button>
   </div>
   {error?<p role="alert">{t.error}</p>:null}
  </div>
 </form>;
}

function checkThreadPage(items:RecordingComment[],parent:string|undefined,ancestors:string[]) {
 for(const item of items){
  const direct=item.directChildCount,total=item.descendantReplyCount;
  const directValid=typeof direct==='number'&&Number.isSafeInteger(direct)&&direct>=0||direct===undefined&&item.hasChildren===true&&!item.parentId;
  const totalValid=total===undefined&&Boolean(item.parentId)||typeof total==='number'&&Number.isSafeInteger(total)&&total>=0;
  if(!directValid||!totalValid||ancestors.includes(item.id)||(parent?item.threadParentId!==parent||item.parentId!==ancestors[0]:Boolean(item.parentId||item.threadParentId)))throw new Error('Invalid threaded comment page');
 }
}

function CommentList({api,id,t,locale,parent,ancestors=[],enabled,revision,heading,onCountChanged,onPreview,children}:{api:Api;id:string;t:Labels;locale:string;parent?:string;ancestors?:string[];enabled:boolean;revision:number;heading?:string;onCountChanged?:()=>void;onPreview?:(comment:RecordingComment|undefined)=>void;children?:ReactNode}) {
 const {setScrollNode,readComments,...presentation}=useContext(PresentationContext);
 const [items,setItems]=useState<RecordingComment[]>([]),[cursor,setCursor]=useState<string>(),[order,setOrder]=useState<'top'|'newest'>(presentation.reading.order),[error,setError]=useState(false),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 const request=useRef<AbortController|null>(null),[failedCursor,setFailedCursor]=useState<string>(),[expired,setExpired]=useState(false),[limited,setLimited]=useState(false);
 const ancestry=ancestors.join(':');
 const load=useCallback((next?:string,fresh=false,retain?:number)=>{
  request.current?.abort();const controller=new AbortController();request.current=controller;
  const collect=async()=>{
   let cursor=next;const items:RecordingComment[]=[];
   do{
    const page=await readComments({view:'threaded',parentId:parent,cursor,order:parent?'oldest':order,refresh:!parent&&order==='top'&&fresh&&!cursor?true:undefined,signal:controller.signal});
    checkThreadPage(page.items,parent,ancestry?ancestry.split(':'):[]);items.push(...page.items);cursor=page.nextCursor;
   }while(retain!==undefined&&cursor&&items.length<retain);
   return {items,nextCursor:cursor};
  };
  return collect().then(async page=>{
   const prepared=await prepareCommentAvatars(page.items);if(controller.signal.aborted)return;
   setItems(old=>next&&retain===undefined?[...old,...prepared.filter(item=>!old.some(v=>v.id===item.id))]:prepared);setCursor(page.nextCursor);if(!next)onPreview?.(prepared.find(item=>!item.deleted&&!item.hidden));setError(false);setExpired(false);setLimited(false);
  }).catch(error=>{if(!controller.signal.aborted){setError(true);setLimited(error?.code==='recording_comment_thread_too_large');setExpired(error?.code==='recording_comment_cursor_expired'||error?.status===400);setFailedCursor(next);}}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
 },[readComments,parent,order,onPreview,ancestry]);
 const {reading}=presentation;
 useLayoutEffect(()=>{
  if(items.length)reading.counts.set(parent??'',items.length);
 },[reading,order,parent,items]);
 useEffect(()=>{void load(undefined,false,reading.counts.get(parent??''));return()=>request.current?.abort();},[load,reading,parent]);
 const previousRevision=useRef(revision);
 useEffect(()=>{
  if(!refresh&&previousRevision.current===revision)return;
  const changed=previousRevision.current!==revision;previousRevision.current=revision;
  void load(undefined,changed,items.length);return()=>request.current?.abort();
  // Explicit mutations retain loaded pages; initial mounting and order changes use the same cancellable load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[refresh,revision]);
 const list=<div className={styles.list}>
  {loading&&!items.length?<VideoCommentsSkeleton label={t.loading} replies={Boolean(parent)}/>:null}
  {loading&&items.length?<LoadingStatus label={t.loading}/>:null}
  {items.map(comment=><CommentItem key={comment.id} api={api} id={id} t={t} locale={locale} comment={comment} ancestors={ancestry?ancestry.split(':'):[]} enabled={enabled} onChanged={(counts=true)=>{setRefresh(v=>v+1);if(counts)onCountChanged?.();}}/>)}
  {loading&&items.length?<div aria-busy="true"><LoadingBlock className={styles.skeletonTail}/></div>:null}
  {!loading&&!error&&!items.length&&!parent?<p>{t.empty}</p>:null}
  {error?<p role="status">{limited?t.threadLimit:t.error} {!limited?<button type="button" onClick={()=>{setLoading(true);void load(expired?undefined:failedCursor,expired);}}>{t.retry}</button>:null}</p>:null}
  {cursor&&!limited?<button className={styles.loadMore} type="button" disabled={loading} onClick={()=>{setLoading(true);void load(cursor);}}>{t.load}</button>:null}
 </div>;
 if(parent)return list;
 const changeOrder=(next:string)=>{if((next==='top'||next==='newest')&&next!==order){setLoading(true);reading.counts.clear();presentation.setReadingOrder(next);setOrder(next);}};
 return <div className={styles.discussion}>
  <header data-discussion-handle className={styles.heading}>
   {presentation.mobile&&presentation.thread?<button className={styles.back} type="button" aria-label={t.back} onClick={()=>presentation.showThread(null)}><ArrowLeft aria-hidden="true"/></button>:null}
   <h3>{presentation.mobile&&presentation.thread?t.reply:heading}</h3>
   <span className={styles.desktopSort}><Menu label={t.sort} items={[{id:'top',label:t.top,isSelected:order==='top'},{id:'newest',label:t.newest,isSelected:order==='newest'}]} onAction={changeOrder} trigger={<Button className={styles.sortButton} variant="ghost"><ArrowDownWideNarrow size={24} aria-hidden="true"/>{t.sort}</Button>}/></span>
   <button className={styles.refresh} type="button" aria-label={t.refresh} title={t.refresh} disabled={loading} onClick={()=>{setLoading(true);void load(undefined,true);}}><RefreshCw size={18} aria-hidden="true"/></button>
   <button className={styles.close} data-comments-close type="button" aria-label={t.close} onClick={presentation.close}><X aria-hidden="true"/></button>
   {presentation.mobile&&!presentation.thread?<div className={styles.mobileSort} aria-label={t.sort}>{(['top','newest'] as const).map(value=><button key={value} type="button" aria-pressed={order===value} onClick={()=>changeOrder(value)}>{value==='top'?t.top:t.newest}</button>)}</div>:null}
  </header>
  <div ref={setScrollNode} className={styles.content}>{children}{list}</div>
 </div>;
}

function CommentItem({api,id,t,locale,comment,ancestors,enabled,onChanged}:{api:Api;id:string;t:Labels;locale:string;comment:RecordingComment;ancestors:string[];enabled:boolean;onChanged:(counts?:boolean)=>void}) {
 const presentation=useContext(PresentationContext),removed=comment.deleted||comment.hidden,root=comment.parentId??comment.id,isRoot=!comment.parentId;
 const [reaction,setReaction]=useState(comment.reaction??null),[likes,setLikes]=useState(comment.likes??0),[reactionBusy,setReactionBusy]=useState(false),[expanded,setExpanded]=useState(false);
 const desiredReaction=useRef<{reaction:'like'|'dislike'|null}|null>(null);
 useEffect(()=>{if(desiredReaction.current)return;setReaction(comment.reaction??null);setLikes(comment.likes??0);},[comment]);
 const [mode,setMode]=useState<'none'|'edit'|'reply'|'report'|'delete'>('none'),[text,setText]=useState(comment.text),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(false),[replies,setReplies]=useState(presentation.thread===comment.id),[loaded,setLoaded]=useState(presentation.thread===comment.id),[replyRevision,setReplyRevision]=useState(0),[reported,setReported]=useState(false);
 const attempted=useRef<{mode:string;text:string;revision:number}|null>(null);
 useEffect(()=>{const prior=attempted.current;if(!prior||comment.revision===prior.revision)return;if(prior.mode==='edit'&&comment.text===prior.text||prior.mode==='delete'&&comment.deleted){setMode('none');setError(false);}attempted.current=null;},[comment.revision,comment.text,comment.deleted]);
 const react=async(value:'like'|'dislike')=>{
  if(reactionBusy)return;setReactionBusy(true);setError(false);const input=desiredReaction.current??{reaction:reaction===value?null:value};desiredReaction.current=input;
  try{const result=await api.setCommentReaction(id,comment.id,input);setReaction(result.reaction);setLikes(result.likes);desiredReaction.current=null;}catch{setError(true);}finally{setReactionBusy(false);}
 };
 const action=async()=>{
  attempted.current={mode,text,revision:comment.revision};setBusy(true);setError(false);
  try{if(mode==='edit')await api.updateComment(id,comment.id,{text,expectedRevision:comment.revision});if(mode==='delete')await api.deleteComment(id,comment.id,{expectedRevision:comment.revision});if(mode==='report'){await api.reportComment(id,comment.id,{reason});setReported(true);}setMode('none');if(mode!=='report')onChanged(mode==='delete');}
  catch{setError(true);if(mode!=='report')onChanged(mode==='delete');}finally{setBusy(false);}
 };
 const visible=replies&&(!presentation.mobile||presentation.thread===root);
 const toggle=()=>{setLoaded(true);setReplies(!visible);if(presentation.mobile&&isRoot)presentation.showThread(visible?null:root);};
 const reply=()=>{setMode('reply');if(presentation.mobile){setLoaded(true);setReplies(true);presentation.showThread(root);}presentation.selectComposer(comment.id);};
 const replyTotal=comment.descendantReplyCount,hasChildren=(comment.directChildCount??(comment.hasChildren?1:0))>0;
 const long=comment.text.length>300||comment.text.split('\n').length>4;
 return <div className={`${styles.thread} ${isRoot?styles.rootThread:styles.replyThread}`} data-children={hasChildren} hidden={presentation.mobile&&Boolean(presentation.thread)&&isRoot&&presentation.thread!==root}>
  <article className={styles.comment} data-reply={!isRoot}>
   <span className={styles.avatarCell}><CommentAvatar comment={comment} size={isRoot?'root':'reply'}/></span>
   <div className={styles.commentBody}>
    <header className={styles.identity}><strong>{removed?comment.deleted?t.deleted:t.removed:comment.displayName}</strong>{!removed?<><time dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString(locale)}>{relativeVideoTime(comment.createdAt,locale)}</time>{comment.editedAt?<span>{t.edited}</span>:null}</>:null}</header>
    {!removed?<>
     <p className={expanded||!long?styles.text:`${styles.text} ${styles.collapsed}`}>{comment.replyTo?<span className={styles.replyMention}>{comment.replyTo.displayName} </span>:null}{comment.text}</p>
     {long?<button className={styles.textToggle} type="button" onClick={()=>setExpanded(!expanded)} aria-expanded={expanded}>{expanded?t.less:t.more}</button>:null}
     <div className={styles.actions}>
      {enabled?<><button className={styles.reaction} type="button" disabled={reactionBusy} aria-label={t.like} aria-pressed={reaction==='like'} onClick={()=>void react('like')}><ThumbsUp size={18} aria-hidden="true"/>{likes?<span>{new Intl.NumberFormat(locale).format(likes)}</span>:null}</button><button className={styles.reaction} type="button" disabled={reactionBusy} aria-label={t.dislike} aria-pressed={reaction==='dislike'} onClick={()=>void react('dislike')}><ThumbsDown size={18} aria-hidden="true"/></button><button type="button" onClick={reply}>{t.reply}</button></>:null}
     </div>
    </>:null}
    {error&&mode==='none'?<p role="alert">{t.error}<button type="button" onClick={()=>desiredReaction.current?void react(desiredReaction.current.reaction??'like'):onChanged()}>{t.retry}</button></p>:null}
    {(mode==='reply'||isRoot&&loaded||presentation.composer===comment.id)&&!removed?<CommentComposer api={api} id={id} t={t} parent={root} replyTo={comment} focusOnOpen={mode==='reply'} active={presentation.mobile?presentation.composer===comment.id&&presentation.thread===root:mode==='reply'} onCancel={()=>{setMode('none');presentation.selectComposer(presentation.thread);}} onDone={()=>{setMode('none');presentation.selectComposer(current=>current===comment.id?root:current);setReplies(true);setLoaded(true);setReplyRevision(v=>v+1);onChanged();}}/>:null}
    {['edit','report','delete'].includes(mode)&&!removed?<form className={styles.editForm} onSubmit={e=>{e.preventDefault();void action();}}>{mode==='delete'?<p>{t.confirm}</p>:<label>{mode==='edit'?t.edit:t.reason}<textarea disabled={busy} maxLength={mode==='edit'?2000:500} value={mode==='edit'?text:reason} onChange={e=>mode==='edit'?setText(e.target.value):setReason(e.target.value)}/></label>}<div className={styles.composerActions}><button type="button" disabled={busy} onClick={()=>setMode('none')}>{t.cancel}</button><button className={mode==='edit'?styles.submit:undefined} type="submit" disabled={busy||mode==='edit'&&!text.trim()||mode==='report'&&!reason.trim()}>{mode==='delete'?t.remove:mode==='report'?t.report:t.save}</button></div>{error?<p role="alert">{t.error}</p>:null}</form>:null}
   </div>
   {!removed?<details className={styles.more}><summary aria-label={t.actions}><MoreVertical size={20}/></summary><div>{comment.mine?<><button type="button" onClick={()=>{setText(comment.text);setMode('edit');}}>{t.edit}</button><button type="button" onClick={()=>setMode('delete')}>{t.remove}</button></>:<button type="button" disabled={reported} onClick={()=>setMode('report')}>{reported?t.reported:t.report}</button>}</div></details>:null}
  </article>
  {loaded?<div className={styles.branch} hidden={!visible}><CommentList api={api} id={id} t={t} locale={locale} parent={comment.id} ancestors={[...ancestors,comment.id]} enabled={enabled} revision={replyRevision} onCountChanged={onChanged}/></div>:null}
  {hasChildren?<div className={styles.branchFooter} hidden={presentation.mobile&&isRoot&&presentation.thread===root}><button className={styles.replyToggle} type="button" aria-expanded={visible} onClick={toggle}>{!visible&&comment.replyPreviewAuthors?.[0]?<><CommentAvatar comment={comment.replyPreviewAuthors[0]} size="preview"/><span aria-hidden="true">·</span></>:null}{visible?t.hideReplies:replyTotal===undefined?t.viewReplies:`${new Intl.NumberFormat(locale).format(replyTotal)} ${videoCountLabel(locale, 'replies', replyTotal)}`}{visible?<ChevronUp size={20} aria-hidden="true"/>:presentation.mobile&&isRoot?<ChevronRight size={20} aria-hidden="true"/>:<ChevronDown size={20} aria-hidden="true"/>}</button></div>:null}
 </div>;
}

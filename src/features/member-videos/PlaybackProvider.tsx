'use client';
import {videoLabels} from './video-labels';

import {DiscussionSession,createDiscussionSession} from './discussion-session';
import {Suspense, createContext, useCallback, useContext, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type ReactNode} from 'react';
import {usePathname, useSearchParams, useRouter} from 'next/navigation';
import Link from 'next/link';
import type {MemberLiveRecording} from '@hallelujahhomechurch/hhc-web-client';
import styles from './mini-player.module.css';
import {X, ChevronUp, ChevronDown} from 'lucide-react';
import {useAccountIdentity, useAccountAuth, useVideoAccess} from '@/components/layout/AccountControl';
import {useMediaDocument} from '@/components/layout/MediaDocument';
import type {ContinuityLabels} from './ContinueWatching';
import {createCardProgressStore} from './card-progress';
import {createPlaybackHistory} from './playback-history';
import {PlaybackHost} from './PlaybackHost';
import {RetainedLibrary, type LibrarySurface} from './RetainedLibrary';
import {bindResumeDismissalAccount, clearResumeDismissals, dismissResume, type ResumeIdentity} from './resume-dismissal';

export type SourceItem = {id: string; href: string; title: string; fromRecordingList?: boolean};
type SourceSnapshot = {sourceHref: string; items: SourceItem[]; generation: number};
type Playback = {key: string; href: string; title: string; player: ReactNode; source?: SourceSnapshot; live?: MemberLiveRecording; hasStarted?: boolean};
type Slot = {key: string; element: HTMLElement};
type PlaybackControl = {
  cardProgress: ReturnType<typeof createCardProgressStore>;
  activeKey: string | undefined;
  captureSource: (source: Omit<SourceSnapshot, 'generation'>, targetHref: string) => void;
  recordingCatalog: {
    subscribe: (clear: () => void) => () => void;
    deny: () => void;
  };
  activeLive: MemberLiveRecording | undefined;
  markStarted: (key: string) => void;
  activeHref: string | undefined;
  labels: ContinuityLabels;
  inWatch: boolean;
  miniCompact: boolean;
  expand: () => void;
  minimize: (navigate: () => void) => void;
  setMinimizeOffset: (offset: number, phase?: 'tracking' | 'reset') => void | false;
  start: (playback: Playback, explicit?: boolean) => void;
  setSlot: (key: string, element: HTMLElement | null) => void;
  close: (key: string) => void;
  rememberLibrary: (href: string, scroll: number, watchHref?: string) => void;
  retainLibrary: (surface: LibrarySurface, element: HTMLElement | null) => void;
  prepareLibrary: (surface: LibrarySurface) => void;
  returnToLibrary: (fallback: string) => {href: string; scroll: number; method: 'back' | 'replace'};
  takeLibraryScroll: () => number | undefined;
  registerPlayback: (flush: () => void, time: () => number, identity: () => ResumeIdentity) => () => void;
  currentTime: () => number;
};

const Context = createContext<PlaybackControl | null>(null);
export const usePersistentPlayback = () => useContext(Context);

type Props = {children: ReactNode; locale: string; labels: ContinuityLabels};

export function PlaybackProvider({children, locale, labels}: Props) {
  const identity = useAccountIdentity();
  const access = useVideoAccess();
  const auth = useAccountAuth();
  useEffect(() => {
    if (auth.status === 'anonymous') clearResumeDismissals();
    else if (identity) bindResumeDismissalAccount(identity);
  }, [identity, auth.status]);
  const {privateMediaReady} = useMediaDocument();
  const member = access === 'available' && privateMediaReady ? identity : null;
  return <MemberPlaybackProvider member={member} locale={locale} labels={labels}>{children}</MemberPlaybackProvider>;
}

function PlaybackHistoryObserver({navigation}: {navigation: ReturnType<typeof createPlaybackHistory>}) {
  const pathname = usePathname(), search = useSearchParams()?.toString() ?? '';
  useEffect(() => { navigation.arrived(); }, [navigation, pathname, search]);
  return null;
}

function MemberPlaybackProvider({children, labels, member, locale}: Props & {member: string | null}) {
  const router = useRouter();
  const invalidPull = useRef(false);
  const [owner, setOwner] = useState(() => ({member, generation: 0, discussion:createDiscussionSession(), cardProgress: createCardProgressStore()}));
  const currentOwner = useRef(owner);
  const sourceGeneration = useRef(0);
  const pendingSource = useRef<(SourceSnapshot & {member: string | null; targetHref: string}) | null>(null);
  useLayoutEffect(() => { currentOwner.current = owner; pendingSource.current = null; }, [owner]);
  const [sourceExpanded, setSourceExpanded] = useState(false);
  const sourcePanelId = useId();
  const sourceToggle = useRef<HTMLButtonElement>(null);
  const captureSource = useCallback((source: Omit<SourceSnapshot, 'generation'>, targetHref: string) => {
    if (currentOwner.current !== owner) return;
    const ids = new Set<string>();
    const items = source.items.filter(item=>{if(ids.has(item.id))return false;ids.add(item.id);return true;});
    pendingSource.current = member && items.some(item=>item.href===targetHref) ? {...source, items, member, targetHref, generation: ++sourceGeneration.current} : null;
  }, [member, owner]);
  const cardProgress = owner.cardProgress;
  const [navigation] = useState(() => createPlaybackHistory(
    () => ({href: window.location.pathname + window.location.search + window.location.hash, length: window.history.length, tag: window.history.state?.hhcMediaEntry}),
    () => {
      const tag = crypto.randomUUID();
      window.history.replaceState({...window.history.state, hhcMediaEntry: tag}, '');
      return tag;
    },
  ));
  useEffect(() => {
    const pop = () => navigation.arrived();
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [navigation]);
  useEffect(() => { navigation.reset(); }, [member, navigation]);
  const [miniCompact, setMiniCompact] = useState(false);
  const [minimizeOffset, setMinimizeOffset] = useState(0);
  const [pullTracking, setPullTracking] = useState(false);
  const updateMinimizeOffset = useCallback((offset: number, phase?: 'tracking' | 'reset') => {
    const tracking = phase === 'tracking' || phase !== 'reset' && offset !== 0;
    if (!tracking) invalidPull.current = false;
    if (invalidPull.current) return false;
    setPullTracking(tracking); setMinimizeOffset(offset);
  }, []);
  const cancelPull = useCallback(() => {invalidPull.current = true; setPullTracking(false); setMinimizeOffset(0);}, []);
  const [minimizing, setMinimizing] = useState<{id: number; settled: boolean} | null>(null);
  const [slowTransition, setSlowTransition] = useState(0);
  const navigateToLibrary = useRef<(() => void) | null>(null);
  const transitionId = useRef(0);
  const pendingTransition = useRef(false);
  const minimize = useCallback((navigate: () => void) => {
    if (pendingTransition.current) return;
    pendingTransition.current = true;
    setPullTracking(false);
    const id = ++transitionId.current;
    setMinimizing({id, settled: false});
    navigateToLibrary.current = navigate;
    try { navigate(); } catch { setSlowTransition(id); }
  }, []);
  const cancelTransition = useCallback(() => {
    invalidPull.current = false;
    setPullTracking(false);
    pendingTransition.current = false;
    navigateToLibrary.current = null;
    setMinimizing(null);
    setMinimizeOffset(0);
  }, []);
  const [playback, setPlayback] = useState<Playback | null>(null);
  // A retained library and a watch page can hold the same member catalog at once.
  const recordingCatalog = useMemo(() => {
    const listeners = new Set<() => void>();
    return {
      subscribe(clear: () => void) {
        listeners.add(clear);
        return () => { listeners.delete(clear); };
      },
      deny() {
        if (currentOwner.current !== owner) return;
        for (const clear of listeners) clear();
        const pending = pendingSource.current;
        if (pending) {
          const items = pending.items.filter(item => !item.fromRecordingList);
          pendingSource.current = items.some(item => item.href === pending.targetHref) ? {...pending, items} : null;
        }
        setPlayback(current => {
          if (!current?.source?.items.some(item => item.fromRecordingList)) return current;
          const items = current.source.items.filter(item => !item.fromRecordingList);
          return {...current, source: items.length ? {...current.source, items} : undefined};
        });
      },
    };
  }, [owner]);
  const [slot, setWatchSlot] = useState<Slot | null>(null);
  const [closed, setClosed] = useState<string>();
  const lastWatchSlot = useRef<(Slot & {member: string | null}) | null>(null);
  const closedWatchSlots = useRef(new WeakMap<HTMLElement, string>());
  useEffect(() => {
    if (lastWatchSlot.current?.member !== member) lastWatchSlot.current = null;
  }, [member]);
  const [librarySurface, setLibrarySurface] = useState<LibrarySurface | null>(null);
  const [libraryScroll, setLibraryScroll] = useState(0);
  const [librarySlot, setLibrarySlot] = useState<Slot | null>(null);
  useEffect(() => {
    if (!minimizing || librarySlot) return;
    const timer = window.setTimeout(() => setSlowTransition(minimizing.id), 2000);
    return () => window.clearTimeout(timer);
  }, [minimizing, librarySlot]);
  if (member !== owner.member) {
    setOwner({member, generation: owner.generation + 1, discussion:createDiscussionSession(), cardProgress: createCardProgressStore()});
    setSourceExpanded(false);
    setPlayback(null);
    setWatchSlot(null);
    setClosed(undefined);
    setLibrarySurface(null);
    setLibrarySlot(null);
    setLibraryScroll(0);
    setPullTracking(false);
    setMinimizing(null);
    setMinimizeOffset(0);
  }
  const library = useRef<{member: string | null; href: string; scroll: number} | undefined>(undefined);
  const restoreScroll = useRef<number | undefined>(undefined);
  const retainLibrary = useCallback((surface: LibrarySurface, element: HTMLElement | null) => {
    if (element) setLibrarySurface(surface);
    setLibrarySlot(current => element ? {key: surface.key, element} : current?.key === surface.key ? null : current);
  }, []);
  const prepareLibrary = useCallback((surface: LibrarySurface) => { setLibrarySurface(current => current ?? surface); }, []);
  const rememberLibrary = useCallback((href: string, scroll: number, watchHref?: string) => {
    library.current = {member, href, scroll}; setLibraryScroll(scroll);
    if (watchHref) navigation.remember(href, watchHref); else navigation.reset();
  }, [member, navigation]);
  const returnToLibrary = useCallback((fallback: string) => {
    const target = library.current?.member === member ? library.current : {href: fallback, scroll: 0};
    restoreScroll.current = target.scroll;
    return {...target, method: navigation.minimize(target.href, playback?.href ?? '')};
  }, [member, navigation, playback?.href]);
  const takeLibraryScroll = useCallback(() => {
    const value = restoreScroll.current;
    restoreScroll.current = undefined;
    return value;
  }, []);
  const playbackAccess = useRef<{flush: () => void; time: () => number; identity: () => ResumeIdentity} | null>(null);
  const previousPlaybackKey = playback?.key;
  const start = useCallback((next: Playback, explicit = false) => {
    if (currentOwner.current !== owner) return;
    if (!explicit && closed === next.key) return;
    if (previousPlaybackKey && previousPlaybackKey !== next.key) playbackAccess.current?.flush();
    if (previousPlaybackKey !== next.key) cancelTransition();
    const source = pendingSource.current;
    const matching = source?.member === member && source?.targetHref === next.href ? source : undefined;
    if (source) pendingSource.current = null;
    setPlayback(current => ({...next, hasStarted: current?.key === next.key && current.hasStarted, source: matching ?? (current?.key === next.key ? current.source : undefined)}));
    if (previousPlaybackKey !== next.key || matching) setSourceExpanded(false);
    if (explicit || next.key !== closed) setClosed(undefined);
  }, [closed, previousPlaybackKey, cancelTransition, member, owner]);
  const markStarted = useCallback((key: string) => {
    setPlayback(current => current?.key === key && !current.hasStarted ? {...current, hasStarted: true} : current);
  }, []);
  const setSlot = useCallback((key: string, element: HTMLElement | null) => {
    if (element && closedWatchSlots.current.get(element) === key) return;
    if (element) lastWatchSlot.current = {key, element, member};
    setWatchSlot(current => element ? {key, element} : current?.key === key ? null : current);
    if (!element) {
      setPullTracking(false); setMinimizeOffset(0);
      setPlayback(current => current?.key === key && !current.hasStarted ? null : current);
    }
    if (element) setClosed(current => current === key ? undefined : current);
  }, [member]);
  const close = useCallback((key: string) => {
    if (currentOwner.current !== owner) return;
    cancelTransition();
    setSourceExpanded(false);
    pendingSource.current = null;
    if (previousPlaybackKey === key) playbackAccess.current?.flush();
    if (lastWatchSlot.current?.key === key && lastWatchSlot.current.member === member) closedWatchSlots.current.set(lastWatchSlot.current.element, key);
    setClosed(key);
    setPlayback(current => current?.key === key ? null : current);
  }, [previousPlaybackKey, cancelTransition, member, owner]);
  const registerPlayback = useCallback((flush: () => void, time: () => number, identity: () => ResumeIdentity) => {
    const value = {flush, time, identity};
    playbackAccess.current = value;
    return () => { if (playbackAccess.current === value) playbackAccess.current = null; };
  }, []);
  const currentTime = useCallback(() => playbackAccess.current?.time() ?? 0, []);
  const activeKey = playback?.key;
  const activeLive = playback?.live;
  const activeHref = playback?.href;
  const closeActive = useCallback(() => {
    if (!activeKey) return;
    const identity = playbackAccess.current?.identity();
    if (member && identity) dismissResume(member, identity);
    close(activeKey);
  }, [activeKey, close, member]);
  const settlingId = minimizing?.id;
  const settled = useCallback(() => {
    setMinimizing(current => current && current.id === settlingId ? {...current, settled: true} : current);
  }, [settlingId]);
  useEffect(() => { if (!minimizing) { pendingTransition.current = false; navigateToLibrary.current = null; } }, [minimizing]);
  if (minimizing?.settled && librarySlot && !slot) {
    setMinimizing(null);
    setMinimizeOffset(0);
  }
  const watchSlot = !minimizing && playback && slot?.key === playback.key ? slot.element : null;
  const inWatch = Boolean(watchSlot);
  if ((inWatch || miniCompact || !playback?.source) && sourceExpanded) setSourceExpanded(false);
  const expand = useCallback(() => { if (activeHref) { cancelTransition(); const method = navigation.expand(activeHref);
      if (method === 'forward') router.forward(); else router[method](activeHref);  } }, [activeHref, router, cancelTransition, navigation]);
  const controls = useMemo(() => ({cardProgress, activeKey, activeLive, activeHref, captureSource, recordingCatalog, markStarted, start, setSlot, close, labels, inWatch, miniCompact, expand, minimize, setMinimizeOffset: updateMinimizeOffset, registerPlayback, currentTime, rememberLibrary, returnToLibrary, takeLibraryScroll, retainLibrary, prepareLibrary}), [cardProgress, activeKey, activeLive, activeHref, captureSource, recordingCatalog, markStarted, start, setSlot, close, labels, inWatch, miniCompact, expand, minimize, updateMinimizeOffset, registerPlayback, currentTime, rememberLibrary, returnToLibrary, takeLibraryScroll, retainLibrary, prepareLibrary]);

  return <DiscussionSession.Provider value={member?owner.discussion:null}><Context.Provider value={member ? controls : null}>
    <Suspense fallback={null}><PlaybackHistoryObserver navigation={navigation}/></Suspense>
    {children}
    {member && <RetainedLibrary surface={librarySurface} slot={librarySlot?.element ?? null} visible={pullTracking || Boolean(minimizing)}
      scroll={libraryScroll}/>}
    {member && playback && minimizing && !librarySlot && slowTransition === minimizing.id && <div className={styles.routeNotice}>
      <p role="status">{labels.returningToLibrary ?? 'Returning to videos…'}</p>
      <button type="button" className="min-h-11 cursor-pointer underline" onClick={() => {
        try { navigateToLibrary.current?.(); } catch { /* Keep the same explicit retry; never navigate backwards on a timer. */ }
      }}>{labels.retryNavigation ?? 'Try again'}</button>
    </div>}
    {member && playback && (watchSlot || playback.hasStarted) && <PlaybackHost dockLabels={!playback.live ? labels.dock : undefined} onCompactChange={setMiniCompact} tracking={pullTracking} sessionKey={playback.key} onPullCancel={cancelPull} watchSlot={watchSlot} minimizeOffset={minimizeOffset} onSettled={settled} onClose={closeActive}
      onCollapseSource={sourceExpanded ? () => {setSourceExpanded(false); sourceToggle.current?.focus({preventScroll:true});} : undefined}
      moveLabel={labels.move} resizeLabel={labels.resize}>
      <div key={playback.key}>{playback.player}</div>
      {!watchSlot && <div className={styles.close}>
        <button type="button" aria-label={labels.close} className="grid size-11 place-items-center" onClick={closeActive}><X size={20}/></button>
      </div>}
      {!watchSlot && <>
        <div className={styles.caption} data-mini-caption>
          <Link href={playback.href} aria-label={playback.title} onNavigate={event=>{event.preventDefault();expand();}} className={styles.captionLink}>
            <span className={styles.captionTitle}>{playback.title}</span><span className={styles.captionBrand}>{videoLabels(locale).channelName}</span>
          </Link>
          {playback.source?.items.length ? <button ref={sourceToggle} type="button" className={styles.sourceToggle}
            aria-expanded={sourceExpanded} aria-controls={sourcePanelId} aria-label={sourceExpanded ? labels.collapseSource ?? 'Collapse video list' : labels.expandSource ?? 'Expand video list'}
            onClick={()=>{if(sourceExpanded && document.getElementById(sourcePanelId)?.contains(document.activeElement)) sourceToggle.current?.focus({preventScroll:true});setSourceExpanded(value=>!value);}}>{sourceExpanded ? <ChevronDown size={20}/> : <ChevronUp size={20}/>}</button> : null}
        </div>
        {playback.source && <nav data-mini-source id={sourcePanelId} className={styles.sourcePanel} hidden={!sourceExpanded} aria-label={labels.sourceList ?? 'Video list'}>
          <p className={styles.sourceHeading}>{labels.sourceList ?? 'Video list'}</p>
          <ol>{playback.source.items.map(item=><li key={item.id}><Link href={item.href} aria-current={item.href===playback.href ? 'true' : undefined}
            onNavigate={event=>{setSourceExpanded(false);cancelTransition();if(item.href===playback.href){event.preventDefault();expand();}else if(playback.source)captureSource(playback.source,item.href);}}>{item.title}</Link></li>)}</ol>
        </nav>}
      </>}
    </PlaybackHost>}
  </Context.Provider></DiscussionSession.Provider>;
}

'use client';

import {PassportValidation, RegistrationValidation} from './RegistrationFeedback';

import {createRegistrationRefresh, registrationRefresh} from '@hallelujahhomechurch/operations-client';
import {useReleaseHold} from '@/lib/use-release-hold';
import {useCallback, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Button, SearchInput, type PhoneDraft} from '@hallelujahhomechurch/ui';
import {ArrowLeft, BedDouble, IdCard, Loader2, Lock, Phone, Plane, PlaneLanding, PlaneTakeoff, UserRound, Users} from 'lucide-react';
import {AnnualTabs, panelProps, type AnnualPanel} from './AnnualTabs';
import {MemberMark} from './AnnualVisuals';
import type {Locale} from '@/i18n/locales';
import type {GroupLeg} from './overseas';
import Image from 'next/image';
import {FlightRouteFields} from './FlightRouteFields';
import {endpoints,reverseRoute,withRoute} from './flightRoute';
import {flightDesignator} from './flightDesignator';
import {sameJourney, rebaseEditedLegs, journeyReadResult, journeyRequestFits, remainingJourneyMembers, departureTime, validJourneyTimes, invalidFlightField, type JourneyWrite} from './overseasJourney';
import {validId} from './registrationId';
import {ticketProgressLabel} from './participantChanges';
import {annualStep} from './annualStep';
import {AnnualTransportError, overseasRequest} from './annualTransport';
import {Choices, RegistrationDate} from './RegistrationControls';
import {EmergencyFields, emergencyValue, type EmergencyContact} from './EmergencyFields';
import {RegistrationPhone} from './RegistrationPhone';
import {deadlinePassed, useStayDeadline} from './stayDeadline';
import {SectionDeadline} from './SectionDeadline';
import {PassportScan} from './PassportScan';
import {PhotoPreview} from './AnnualPhotoControls';
import {memberPhotoCopy, photoCopy} from './annualPhotoCopy';
import {onlyPassportPhotoMissing, needsPassportRenewal, passportReasons, photoSupplementReason} from './passportIssues';
import {PassportFields, type Labels} from './PassportFields';
import {OverseasSaveHint, saveCopy} from './OverseasSaveHint';
import {NameFields} from './NameFields';
import {validRegistrationName} from './registrationName';
import {validBirthday} from './annual';
import {completePassportInput, passportWire, passportNeedsRenewal, type Passport} from './passport';
import {overseasCopy} from './overseasCopy';
import {availableNewGuardian, frozenRooms, fullName, independentRoomMember, minor, partition, requiresCare, roomNumbers, type Page, type Person} from './overseas';
import {useBeforeUnload} from './useBeforeUnload';
type Props = {locale: Locale; labels: Labels};
const card = 'reg-card grid min-w-0 gap-4 p-5 sm:p-7';
const select = 'mt-1 block min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2.5 text-ink';
const normalize = (v: string) => v.replace(/\s/g, '').normalize('NFKC').toLowerCase();
function rosterName(person: Person, people: Person[], birthYear?: string) {
  const name = fullName(person);
  const key = normalize(name);
  if (!people.some(p => p.Entry !== person.Entry && normalize(fullName(p)) === key)) return name;
  const position = people.findIndex(p=>p.Entry===person.Entry);
  return [position>=0?'#'+(position+1):undefined, name, birthYear].filter(Boolean).join(' · ');
}

function PassportStatus({person, until, labels: t, badge}: {person?: Person | null; until: string; labels: Labels; badge?: boolean}) {
  const closed = useStayDeadline(until) || person?.PassportStatus === 'overdue';
  const photoOnly = onlyPassportPhotoMissing(person?.PassportMissing);
  let label = t.passportPending;
  let tone = 'warning';
  if (person?.PassportStatus === 'unverified') {
    label = t.passportUnavailable;
    tone = 'muted';
  } else if (person && !needsPassport(person)) {
    label = t.passportProvided;
    tone = 'success';
  } else if (person && closed) {
    label = [t.passportOverdue, ...passportReasons(t, person.PassportMissing)].join(' · ');
    tone = 'danger';
  } else if (photoOnly) {
    label = t.passportPhotoPending;
    tone = 'info';
  } else if (person?.PassportMissing) {
    label = [needsPassportRenewal(person.PassportMissing) ? t.passportRenewalPending : label, ...passportReasons(t, person.PassportMissing)].join(' · ');
  }
  return badge ? <span className={'reg-pill reg-pill--' + tone}>{label}</span> : label;
}
function needsPassport(p: Person) {
  return p.PassportStatus ? p.PassportStatus === 'missing' || p.PassportStatus === 'overdue' : !p.Provided;
}

function identityLocked(person: Person) {
  return person.IdentityLocked || (person.TicketProgress === 'purchased' && needsPassport(person) &&
    onlyPassportPhotoMissing(person.PassportMissing));
}

function PersonEdit({person, page, busy, open, labels}: {
  person: Person; page: Page; busy: boolean; open: () => void; labels: Labels;
}) {
  const basicClosed = useStayDeadline(page.BasicUntil);
  const activityClosed = useStayDeadline(page.ActivityUntil);
  const passportClosed = useStayDeadline(person.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil);
  const canActivity = (person.TicketProgress ? person.CanEditActivity === true : page.EditActivity) && !activityClosed;
  const allowed = !identityLocked(person) && ((page.EditBasic && !basicClosed) || (person.EditPassport && !passportClosed)) ||
    canActivity && (!identityLocked(person) || !!person.TicketProgress);
  if (!allowed) return null;
  return <Button variant="ghost" isDisabled={busy} onPress={open}>{labels.editPerson}</Button>;
}

function PhotoAction({person, page, busy, open, labels: t, locale}: {
  person: Person; page: Page; busy: boolean; open: () => void; labels: Labels; locale: Locale;
}) {
  const until = person.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil;
  const closed = useStayDeadline(until) || person.PassportStatus === 'overdue';
  if (person.CanSupplementPhoto && validId(person.SupplementPassportVersion) && !closed)
    return <div className="space-y-1">
      {person.TicketProgress === 'purchased' && onlyPassportPhotoMissing(person.PassportMissing) &&
        <p className="text-sm text-muted">{t.bookedPhotoHint}</p>}
      <Button variant="secondary" isDisabled={busy} onPress={open}>{photoCopy[locale][1]}</Button>
    </div>;
  if (person.PassportMissing?.includes('passportPhoto'))
    return <p className="text-sm text-muted">{photoSupplementReason(t, person.PhotoSupplementBlockedReason, closed)}</p>;
  return null;
}

type Review = {kind: 'conflict' | 'uncertain'; state: 'pending' | 'blocked' | 'retry'} |
  {kind: 'renew'; state: 'blocked'};
type EditMode = 'details' | 'basic' | 'passport' | 'photo' | 'care' | 'emergency';
type LeaveGuard = {current: (() => boolean) | null};
type DetailsDraft = {Expected:string; personRevision?:string; basic:Person['Basic']; emergency:EmergencyContact; mobile?:PhoneDraft; first:string; guardian:string; optionalPassport:boolean; doc:Passport; image?:string; consent:boolean; distinct:string};
type DeferredLegs = Partial<Record<GroupLeg['direction'],GroupLeg>>;
type FlightDraft = {selected:Person[]; legs:GroupLeg[]; oneWay:boolean; hiddenLegs:DeferredLegs; sharedLegs?:DeferredLegs; needsReview?:boolean; batchReview?:NonNullable<Person['Journey']>; unconfirmedLegs?:GroupLeg[]};
type FlightOperation = {key:string; request:JourneyWrite; draft:FlightDraft; revokedEntries?:string[]};
type FlightReview = FlightOperation & {state:'pending'|'retry'|'blocked'|'mixed'; conflictUntil?:number};
type RestrictedFlightReview = {entry:string; ready:boolean; conflictUntil?:number};
function writableJourney(row?:Person) {
  return !!row?.Journey && row.Journey.Entry===row.Entry && validId(row.Journey.Revision);
}

function sameFlightDraft(a:FlightDraft,b:FlightDraft) {
  return a.selected.length===b.selected.length && a.selected.every((p,i)=>p.Entry===b.selected[i].Entry) &&
    sameJourney({Entry:'',Revision:'',Legs:a.legs,OneWay:a.oneWay},{Entry:'',Revision:'',Legs:b.legs,OneWay:b.oneWay}) &&
    JSON.stringify(a.hiddenLegs)===JSON.stringify(b.hiddenLegs) && JSON.stringify(a.sharedLegs??{})===JSON.stringify(b.sharedLegs??{}) && JSON.stringify(a.unconfirmedLegs??[])===JSON.stringify(b.unconfirmedLegs??[]);
}

const sharedLeg = (leg:GroupLeg):GroupLeg => ({direction:leg.direction,flight:leg.flight,route:leg.route,date:leg.date,time:leg.time,zone:leg.zone});
const hasLegInput = (leg:GroupLeg) => Object.entries(leg).some(([key,value])=>key!=='direction' && !!value);
function recordFlightRevocations(review:FlightReview,page:Page):FlightReview {
  if(review.key!=='batch')return review;
  const revoked=new Set(review.revokedEntries);
  for(const submitted of review.request.Journeys)
    if(!writableJourney(page.People.find(p=>p.Entry===submitted.Entry)))revoked.add(submitted.Entry);
  return revoked.size===(review.revokedEntries?.length??0)?review:{...review,revokedEntries:[...revoked]};
}
function rebuildableMembers(review:FlightReview,page:Page){
  // Rebuilding reuses shared inputs and allows reselection, even after access returns.
  return review.key==='batch'&&!review.revokedEntries?.length ? remainingJourneyMembers(review.request,page) : [];
}
function availableUnconfirmedSegments(review:FlightReview,page:Page){
  return review.request.Journeys.flatMap(submitted=>{
    if(review.revokedEntries?.includes(submitted.Entry))return [];
    const row=page.People.find(p=>p.Entry===submitted.Entry);
    if(!row?.Journey||!writableJourney(row)||row.Journey.OneWay)return [];
    const legs=Object.values(review.draft.hiddenLegs).filter(leg=>!submitted.Legs.some(l=>l.direction===leg.direction)&&!row.Journey!.Legs.some(l=>l.direction===leg.direction)).map(sharedLeg);
    return legs.length?[{row,legs}]:[];
  });
}

type PortalView = {panel:AnnualPanel; edit?:{entry:string|null; mode:EditMode}; flight?:{entry?:string}; room?:{entry?:string}};
type PortalHistory = {session:string; position:number; views:Map<number,PortalView>};
const nilEntry = '00000000-0000-0000-0000-000000000000';

function careCandidates(person: Person, page: Page) {
  const allowed = new Set(person.CaregiverEntries ?? []);
  return page.People.filter(candidate => candidate.Entry !== person.Entry && validId(candidate.Entry) &&
    allowed.has(candidate.Entry) && independentRoomMember(candidate));
}

function canReleaseCare(person: Person) {
  return person.CareRequired === false && (validId(person.Guardian) || person.CarePending === true);
}

function careActionLabel(person: Person, c: ReturnType<typeof overseasCopy>) {
  if (!canReleaseCare(person)) return c.careAssign;
  return validId(person.Guardian) ? c.careRelease : c.careResolveAdult;
}

function canConfirmCare(person: Person, page: Page) {
  return person.CanConfirmCare === true &&
    (canReleaseCare(person) || (requiresCare(person) && careCandidates(person, page).length > 0));
}

function canRetry(before: Page, next: Page, person: Person | null, kind: Review['kind'], mode: EditMode = 'details') {
  const rotated = before.Revision !== next.Revision;
  // An uncertain add/edit may already have committed. Only replay its exact request.
  if (rotated && kind === 'uncertain') return false;
  if (mode === 'care' && person) {
    const matches = next.People.filter(row => row.Entry === person.Entry);
    return kind === 'renew' && !rotated && matches.length === 1 && canConfirmCare(matches[0], next) &&
      JSON.stringify(matches[0]) === JSON.stringify(person);
  }
  if (mode === 'emergency' && person) {
    const matches = next.People.filter(row => row.Entry === person.Entry);
    return matches.length === 1 && matches[0].CanEditEmergency === true &&
      JSON.stringify(matches[0].Emergency) === JSON.stringify(person.Emergency) &&
      before.BasicUntil === next.BasicUntil && !deadlinePassed(Date.parse(next.BasicUntil));
  }
  if (mode === 'photo' && person) {
    const matches = next.People.filter(row => row.Entry === person.Entry);
    const until = person.PassportUntil ?? before.PassportUntil ?? before.ActivityUntil;
    return matches.length === 1 && matches[0].CanSupplementPhoto === true &&
      validId(person.SupplementPassportVersion) && matches[0].SupplementPassportVersion === person.SupplementPassportVersion &&
      matches[0].Revision === person.Revision &&
      (matches[0].PassportUntil ?? next.PassportUntil ?? next.ActivityUntil) === until &&
      !deadlinePassed(Date.parse(until));
  }
  // On renewal only, a scheduled cutoff can close a section without changing its data.
  const closed = (until: string) => kind === 'renew' && !rotated && Date.now() >= Date.parse(until);
  const sameAccess = (was: boolean | undefined, now: boolean | undefined, until: string) =>
    was === now || (was && now === false && closed(until));
  if (!sameAccess(before.EditBasic, next.EditBasic, before.BasicUntil) ||
      !sameAccess(before.EditActivity, next.EditActivity, before.ActivityUntil) ||
      !sameAccess(before.EditPassport, next.EditPassport, before.PassportUntil ?? before.ActivityUntil) ||
      before.MinimumPassportExpiry !== next.MinimumPassportExpiry || before.PhotoEnabled !== next.PhotoEnabled ||
      before.PhotoRequired !== next.PhotoRequired || before.BasicUntil !== next.BasicUntil ||
      before.ActivityUntil !== next.ActivityUntil || before.PassportUntil !== next.PassportUntil) return false;
  function samePerson(prior: Person, current: Person) {
    const until = prior.PassportUntil ?? before.PassportUntil ?? before.ActivityUntil;
    if (!sameAccess(prior.EditPassport, current.EditPassport, until)) return false;
    const overdue = closed(until) && prior.PassportStatus === 'missing' && current.PassportStatus === 'overdue';
    return JSON.stringify({...prior, EditPassport: current.EditPassport,
      PassportStatus: overdue ? 'overdue' : prior.PassportStatus}) === JSON.stringify(current);
  }
  if (!person) return next.Create && before.People.length === next.People.length &&
    before.People.every((row, i) => samePerson(row, next.People[i]));
  const matches = next.People.filter(row => row.Entry === person.Entry);
  // The per-person revision covers passport and photo changes that aren't visible in the roster.
  return matches.length === 1 && (!matches[0].IdentityLocked || !!matches[0].TicketProgress) &&
    (!rotated || validId(person.Revision)) && samePerson(person, matches[0]);
}

function subscribeGroupLink(changed: () => void) {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

export function OverseasPortal({locale, labels: t}: Props) {
  const c = overseasCopy(locale);
  const missingLink = useSyncExternalStore(subscribeGroupLink, () => !validId(location.hash.slice(1)), () => undefined);
  const [page, setPage] = useState<Page>();
  const [latest, setLatest] = useState<Page>();
  const [background] = useState(createRegistrationRefresh);
  const [edit, setEdit] = useState<Person | null>();
  const [editMode, setEditMode] = useState<EditMode>('details');
  const navigationRef = useRef<PortalHistory|null>(null);
  const confirmedBasicRef = useRef<{before:Page; person:Person; revision:string; basic:Person['Basic']; emergency:Person['Emergency']; first:boolean}|null>(null);
  const confirmedFlightRef = useRef<FlightOperation|null>(null);
  const [detailDrafts,setDetailDrafts] = useState(() => new Map<string,DetailsDraft>());
  const detailDraftKey = edit === null ? 'add' : `${edit?.Entry??''}-${editMode}`;
  const retainDetailDraft = (draft?:DetailsDraft) => setDetailDrafts(current=>{
    const next=new Map(current);
    if(draft)next.set(detailDraftKey,draft);else next.delete(detailDraftKey);
    return next;
  });
  const photoOnly = editMode === 'photo';
  const careOnly = editMode === 'care';
  const emergencyOnly = editMode === 'emergency';
  const [panel, setPanel] = useState<AnnualPanel>('mine');
  const [rooms, setRooms] = useState(false);
  const [roomPerson, setRoomPerson] = useState<Person>();
  const leaveGuardRef = useRef<(() => boolean) | null>(null);
  const [flights, setFlights] = useState(false);
  const [flightPerson, setFlightPerson] = useState<Person>();
  const [flightDrafts, setFlightDrafts] = useState(() => new Map<string,FlightDraft>());
  const flightDraftKey = flightPerson?.Entry ?? 'batch';
  const retainFlightDraft = (draft?: FlightDraft) => setFlightDrafts(current=>{
    const next=new Map(current);
    if (draft && (flightDraftKey==='batch'||writableJourney((latest??page)?.People.find(p=>p.Entry===flightDraftKey)))) next.set(flightDraftKey,draft); else next.delete(flightDraftKey);
    return next;
  });
  const [flightReview, setFlightReview] = useState<FlightReview>();
  const [restrictedFlightReview,setRestrictedFlightReview]=useState<RestrictedFlightReview>();
  const restrictedStatusRef=useRef<HTMLParagraphElement>(null);
  const [unconfirmedExit,setUnconfirmedExit]=useState<{kind:'retained'|'discarded'}>();
  const unconfirmedExitRef=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    if(unconfirmedExit){
      unconfirmedExitRef.current?.focus({preventScroll:true});
      unconfirmedExitRef.current?.scrollIntoView({block:'start'});
    }
  },[unconfirmedExit]);
  const flightWriteBlocked=!!flightReview||!!restrictedFlightReview;
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string>();
  const [savingAgain, setSavingAgain] = useState(false);
  const [review, setReview] = useState<Review>();
  const [editorKey, setEditorKey] = useState(0);
  useReleaseHold(busy || edit !== undefined || rooms || flights || flightWriteBlocked);
  useBeforeUnload(!busy && (edit !== undefined || rooms || flights || detailDrafts.size > 0 || flightDrafts.size > 0 || flightWriteBlocked));
  const [search, query] = useState('');
  const [asideSearch, searchAside] = useState('');
  const [rosterFilter, setRosterFilter] = useState('all');
  const [missing, filter] = useState(false);
  const [notice, tell] = useState('');
  const active = useRef<AbortController | null>(null);
  const staged = useRef(new Map<string, string>());
  const until = useRef(0);
  const [renewable, setRenewable] = useState(false);
  const [minutes, setMinutes] = useState(0);
  const outcome = useRef<'pending' | 'saved' | null>(null);
  const [refreshOnly, refresh] = useState(false);
  const dismiss = useCallback(() => {
    setLatest(undefined);
    setReview(undefined);
    staged.current.clear();
    setEdit(undefined);
    setEditMode('details');
    setRooms(false);
    setRoomPerson(undefined);
    setFlights(false);
    setFlightPerson(undefined);
  }, []);
  const clear = useCallback(() => {
    background.clear();
    until.current = 0;
    setMinutes(0);
    query('');
    searchAside('');
    setRosterFilter('all');
    filter(false);
    refresh(false);
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setBusyAction(undefined);
    setSavingAgain(false);
    setPage(undefined);
    setFlightDrafts(new Map());
    setFlightReview(undefined);
    setRestrictedFlightReview(undefined);
    setUnconfirmedExit(undefined);
    setDetailDrafts(new Map());
    navigationRef.current=null;
    confirmedBasicRef.current=null;
    confirmedFlightRef.current=null;
    setPanel('mine');
    dismiss();
    tell('');
  }, [dismiss, background]);
  const checkSession = useCallback(() => {
    if (!until.current) return;
    const left = until.current - Date.now();
    if (left > 0) {
      setMinutes(left <= 300000 ? Math.ceil(left / 60000) : 0);
      return;
    }
    clear();
    tell(outcome.current === 'saved' ? c.saved + ' · ' + c.sessionExpired :
      outcome.current === 'pending' ? c.sessionExpired + ' ' + c.checkRoster : c.sessionExpired);
  }, [clear, c.checkRoster, c.saved, c.sessionExpired]);
  useEffect(() => {
    const leave = () => {
      clear();
      location.reload();
    };
    const interval = setInterval(checkSession, 1000);
    document.addEventListener('visibilitychange', checkSession);
    window.addEventListener('hashchange', leave);
    window.addEventListener('pagehide', clear);
    return () => {
      active.current?.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkSession);
      window.removeEventListener('hashchange', leave);
      window.removeEventListener('pagehide', clear);
    };
  }, [checkSession, clear]);
  const discardRevokedFlightDrafts=useCallback((next:Page)=>{
    setFlightDrafts(drafts=>{
      const updated=new Map(drafts);
      for(const entry of drafts.keys())if(entry!=='batch'&&!writableJourney(next.People.find(p=>p.Entry===entry)))updated.delete(entry);
      return updated.size===drafts.size?drafts:updated;
    });
    if(flights&&flightPerson&&!writableJourney(next.People.find(p=>p.Entry===flightPerson.Entry))){
      setFlights(false);setFlightPerson(undefined);setPanel('mine');
    }
    if(flightReview?.key==='batch'){
      const checked=recordFlightRevocations(flightReview,next);
      if(checked!==flightReview)setFlightReview({...checked,state:'pending'});
    }
    if(flightReview&&flightReview.key!=='batch'&&!writableJourney(next.People.find(p=>p.Entry===flightReview.key))){
      // The old request contains individual ticket data. Keep only the unresolved identity.
      setRestrictedFlightReview({entry:flightReview.key,ready:true,conflictUntil:flightReview.conflictUntil});
      setFlightReview(undefined);
      return true;
    }
    return false;
  },[flightReview,flights,flightPerson]);
  const idle = edit === undefined && !rooms && !flights;
  const restrictedEntry=restrictedFlightReview?.entry;
  useEffect(()=>{
    if(restrictedEntry&&idle){
      restrictedStatusRef.current?.focus({preventScroll:true});
      restrictedStatusRef.current?.scrollIntoView({block:'start'});
    }
  },[restrictedEntry,idle]);
  const displayed = latest ?? page;
  const cancel = () => {
    if (latest) setPage(latest);
    dismiss();
  };
  useEffect(() => {
    const version = displayed?.ReadRevision;
    if (!page || !version || busy || refreshOnly) return;
    const original = page;
    const Group = location.hash.slice(1);
    if (!validId(Group)) return;
    let failures = 0;
    const schedule = () => background.schedule('group',
      failures ? Math.max(registrationRefresh.stableMs, registrationRefresh.delay(failures)) : registrationRefresh.stableMs, sync);
    async function sync(signal: AbortSignal) {
      if (active.current || document.hidden) return;
      const read = <T,>(Action: string) => annualStep(signal,
        step => overseasRequest<T>({Group, Action}, step));
      try {
        if (until.current <= Date.now()) return checkSession();
        const progress = await read<{ReadRevision: string}>('progress');
        signal.throwIfAborted();
        if (until.current <= Date.now()) return checkSession();
        if (typeof progress.ReadRevision !== 'string' || !progress.ReadRevision) throw Error();
        if (progress.ReadRevision === version) {
          failures = 0;
          return;
        }
        const next = await read<Page>('list');
        signal.throwIfAborted();
        if (until.current <= Date.now()) return checkSession();
        if (!(Date.parse(next.Expires) > Date.now())) throw new AnnualTransportError(403);
        if (!validId(next.Revision) || !Array.isArray(next.People) ||
          typeof next.ReadRevision !== 'string' || !next.ReadRevision) throw Error();
        until.current = Math.min(until.current, Date.parse(next.Expires));
        discardRevokedFlightDrafts(next);
        // Preserve the original Expected and the editor's person and journey revisions.
        if (idle) setPage(next);
        else {
          setLatest(next);
          if (edit !== undefined && !review &&
            (original.Revision !== next.Revision || !canRetry(original, next, edit, 'renew', editMode))) {
            setReview({kind:'renew', state:'blocked'});
          }
        }
        failures = 0;
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof AnnualTransportError && [401,403,410].includes(error.status)) {
          clear();
          tell(c.denied);
        } else failures++;
      } finally {
        if (!signal.aborted && !document.hidden) schedule();
      }
    }
    const visibility = () => {
      if (document.hidden) background.clear();
      else void background.run('group', sync);
    };
    if (!document.hidden) schedule();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      background.clear();
    };
  }, [displayed, page, busy, refreshOnly, idle, edit, editMode, review, clear, checkSession, c.denied, background, discardRevokedFlightDrafts]);

  function reconcileConfirmedDrafts(next: Page, keepBatch = false) {
    const basic = confirmedBasicRef.current;
    confirmedBasicRef.current=null;
    if (basic && next.Revision===basic.revision) {
      const current=next.People.find(p=>p.Entry===basic.person.Entry);
      const priorTrip=basic.person.Journey, readTrip=current?.Journey;
      const journeyUnchanged = !priorTrip && !readTrip || !!priorTrip && !!readTrip &&
        priorTrip.Entry===basic.person.Entry && readTrip.Entry===basic.person.Entry &&
        validId(priorTrip.Revision) && validId(readTrip.Revision) && sameJourney(priorTrip,readTrip);
      if(current && journeyUnchanged && validId(current.Revision) && !identityLocked(current) &&
        (current.EditPassport ?? next.EditPassport ?? next.EditActivity) &&
        !deadlinePassed(Date.parse(current.PassportUntil ?? next.PassportUntil ?? next.ActivityUntil)) &&
        Object.keys(basic.person.Basic).every(key=>basic.basic[key as keyof Person['Basic']]===current.Basic[key as keyof Person['Basic']]) &&
        current.Emergency.name===basic.emergency.name && current.Emergency.phone===basic.emergency.phone && current.First===basic.first &&
        canRetry(basic.before,next,{...basic.person,Basic:current.Basic,Emergency:current.Emergency,First:current.First,Revision:current.Revision,Journey:current.Journey},'conflict','passport')) {
        setDetailDrafts(drafts=>{
          const key=current.Entry+'-passport',draft=drafts.get(key);
          if(!draft||draft.Expected!==basic.before.Revision||!validId(draft.personRevision)||draft.personRevision!==basic.person.Revision)return drafts;
          const updated=new Map(drafts);
          updated.set(key,{...draft,Expected:next.Revision,personRevision:current.Revision,basic:current.Basic,emergency:current.Emergency,mobile:undefined,first:String(current.First),guardian:current.Guardian??'',consent:false});
          return updated;
        });
      }
    }
    const flight=confirmedFlightRef.current;
    confirmedFlightRef.current=null;
    if(!flight)return;
    setFlightDrafts(drafts=>{
      const draft=drafts.get(flight.key)??flight.draft;
      const sentDraft=flight.draft;
      const updated=new Map(drafts);
      if(flight.key==='batch'){
        for(const submitted of flight.request.Journeys){
          if(flight.revokedEntries?.includes(submitted.Entry))continue;
          const row=next.People.find(p=>p.Entry===submitted.Entry);
          if(!row?.Journey || row.Journey.Entry!==row.Entry || !validId(row.Journey.Revision) ||
            !row.Journey.Legs.length) continue;
          const matches=sameJourney(row.Journey,submitted);
          if(keepBatch&&!matches)continue;
          const deferred=row.Journey.OneWay?[]:Object.values(sentDraft.hiddenLegs).filter(leg=>!row.Journey!.Legs.some(l=>l.direction===leg.direction));
          const personal=updated.get(row.Entry);
          if(!deferred.length){
            const prior=personal?.selected[0]?.Journey;
            if(matches&&personal&&prior?.Entry===row.Entry&&prior.Revision===submitted.Revision&&!prior.Legs.length)
              updated.set(row.Entry,{...personal,needsReview:true,batchReview:row.Journey});
            continue;
          }
          const hiddenLegs={...personal?.hiddenLegs}, sharedLegs={...personal?.sharedLegs};
          const prior=personal?.selected[0]?.Journey;
          // Preserve stale individual drafts, and never silently rebase their edits.
          const editedSaved=personal?.legs.some(leg=>row.Journey!.Legs.some(saved=>saved.direction===leg.direction)&&hasLegInput(leg)) ||
            Object.values(personal?.hiddenLegs??{}).some(leg=>row.Journey!.Legs.some(saved=>saved.direction===leg.direction)&&hasLegInput(leg));
          const canRebase=!personal || prior?.Entry===row.Entry && prior.Revision===submitted.Revision && !prior.Legs.length && (matches||!editedSaved);
          if(!canRebase){
            for(const leg of deferred)sharedLegs[leg.direction]=sharedLeg(leg);
            updated.set(row.Entry,{...personal!,sharedLegs,needsReview:true});
            continue;
          }
          const legs=row.Journey.Legs.map(saved=>{
            const own=personal?.legs.find(l=>l.direction===saved.direction)??personal?.hiddenLegs[saved.direction];
            delete hiddenLegs[saved.direction];
            if(!own)return saved;
            return {...saved,...Object.fromEntries(Object.entries(own).filter(([key,value])=>key!=='direction'&&!!value))};
          });
          for(const own of personal?.legs??[]){
            if(!legs.some(l=>l.direction===own.direction)&&hasLegInput(own))legs.push(own);
          }
          for(const leg of deferred){
            const own=legs.find(l=>l.direction===leg.direction)??hiddenLegs[leg.direction];
            if(!matches||own&&hasLegInput(own))sharedLegs[leg.direction]=sharedLeg(leg);
            else hiddenLegs[leg.direction]=sharedLeg(leg);
          }
          updated.set(row.Entry,{selected:[row],legs,oneWay:false,hiddenLegs,sharedLegs});
        }
        if(!keepBatch) {
          const remaining=draft.selected.filter(p=>next.People.some(row=>row.Entry===p.Entry&&row.Journey&&!row.Journey.Legs.length&&row.Journey.Revision===p.Journey?.Revision));
          if(!sameFlightDraft(draft,sentDraft)&&remaining.length)updated.set(flight.key,{...draft,selected:remaining});
          else updated.delete(flight.key);
        }
        return updated;
      }
      const row=next.People.find(p=>p.Entry===flight.key);
      const submitted=flight.request.Journeys.find(j=>j.Entry===flight.key);
      if(!row?.Journey||!submitted){updated.delete(flight.key);return updated;}
      if(!sameJourney(row.Journey,submitted))return drafts;
      const laterEdits=!sameFlightDraft(draft,sentDraft);
      if(laterEdits){
        updated.set(flight.key,{...draft,selected:[row]});
        return updated;
      }
      const hiddenLegs=Object.fromEntries(Object.entries(draft.hiddenLegs).filter(([direction])=>!row.Journey!.Legs.some(l=>l.direction===direction)));
      const sharedLegs=Object.fromEntries(Object.entries(draft.sharedLegs??{}).filter(([direction])=>!row.Journey!.Legs.some(l=>l.direction===direction)));
      const unconfirmedLegs=(draft.unconfirmedLegs??[]).filter(l=>!row.Journey!.Legs.some(saved=>saved.direction===l.direction));
      if(row.Journey.OneWay||!Object.keys(hiddenLegs).length&&!Object.keys(sharedLegs).length&&!unconfirmedLegs.length)updated.delete(flight.key);
      else updated.set(flight.key,{selected:[row],legs:row.Journey.Legs,oneWay:row.Journey.OneWay,hiddenLegs,sharedLegs,unconfirmedLegs});
      return updated;
    });
  }

  async function run(Action: string, details?: object, again = false, image?: string, writeUntil = Infinity, submittedDraft?:FlightDraft) {
    if (active.current) return;
    if(flightWriteBlocked && !['list','login','logout'].includes(Action) &&
      !(Action==='journeys'&&!details&&flightReview?.state==='retry'&&!restrictedFlightReview)) {
      tell(flightPendingCopy[locale].pending);
      return;
    }
    if(flightWriteBlocked&&(Action==='list'||Action==='journeys'||Action==='login')&&leaveGuardRef.current&&!leaveGuardRef.current())return;
    background.clear();
    if (page && until.current <= Date.now()) {
      checkSession();
      return;
    }
    const renewing = Action === 'login' && !!page;
    if (Action === 'logout') {
      outcome.current = null;
      clear();
    }
    let saved = false;
    let renewalDenied = false;
    let careRejected = false;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setBusyAction(Action);
    setSavingAgain(again);
    tell('');
    const Group = location.hash.slice(1);
    const call = <T,>(action: string, data?: object, photo = false) => {
      const body = {Action: action, Group, ...data};
      if (action === 'rooms' || action === 'journeys' || action === 'logout') return overseasRequest<T>(body, request.signal);
      return annualStep(request.signal, signal => overseasRequest<T>(body, signal, photo));
    };
    let check = Action === 'list' && review?.kind !== 'renew' ? review : undefined;
    try {
      if (!validId(Group)) throw new AnnualTransportError(403);
      if (Action === 'add' || Action === 'edit' || Action === 'photoSupplement' || Action === 'care') {
        const data = details as {Operation:string; Entry?:string; Passport?:object; Consent:boolean; PassportVersion?:string; Basic?:Person['Basic']; Emergency?:Person['Emergency']; First?:boolean};
        try {
          if (deadlinePassed(writeUntil)) return;
          let attachment = staged.current.get(data.Operation);
          if (image && !attachment) {
            const result = await call<{attachmentVersion: string}>(Action, {
              Expected: page?.Revision, Operation: data.Operation, Entry: data.Entry,
              ...(Action === 'photoSupplement' ? {PassportVersion: data.PassportVersion} : {Passport: data.Passport}),
              Consent: data.Consent, ImageBase64: image,
            }, true);
            if (request.signal.aborted) return;
            if (!validId(result.attachmentVersion)) throw new AnnualTransportError();
            attachment = result.attachmentVersion;
            staged.current.set(data.Operation, attachment);
          }
          if (until.current <= Date.now()) {
            checkSession();
            return;
          }
          // Upload may finish after a section closes. Leave its changes for explicit discard.
          if (deadlinePassed(writeUntil)) return;
          outcome.current = 'pending';
          const result = await call<{saved:boolean; revision?:string}>(Action, {
            Expected: page?.Revision, ...data, ...(attachment ? {AttachmentVersion: attachment} : {}),
          });
          if (result?.saved !== true) throw new AnnualTransportError();
          if (Action==='edit'&&editMode==='basic'&&page&&edit&&data.Entry===edit.Entry&&data.Basic&&data.Emergency&&typeof data.First==='boolean'&&validId(result.revision))
            confirmedBasicRef.current={before:page,person:edit,revision:result.revision!,basic:data.Basic,emergency:data.Emergency,first:data.First};
        } catch (error) {
          if (request.signal.aborted) return;
          const status = error instanceof AnnualTransportError ? error.status : 0;
          careRejected = Action === 'care' && [400, 403, 422].includes(status);
          const conflict = status === 409 || ((Action === 'photoSupplement' || Action === 'care') && status === 412) || careRejected;
          if (status && status < 500 && status !== 408) {
            outcome.current = null;
            if (!conflict) throw error;
          }
          if (conflict) staged.current.delete(data.Operation);
          check = {kind: conflict ? 'conflict' : 'uncertain', state: 'pending'};
          setReview(check);
        }
      } else if (Action === 'journeys') {
        const data = (flightReview?.request ?? details) as JourneyWrite;
        const operation:FlightOperation=flightReview??{key:flightDraftKey,request:data,draft:submittedDraft!};
        if (!journeyRequestFits(Group, page!.Revision, data)) {
          tell(flightWorkflowCopy[locale].tooLarge);
          return;
        }
        if (flightReview && (flightReview.state !== 'retry' || !!flightReview.revokedEntries?.length || data.Expected !== page?.Revision)) return;
        outcome.current = 'pending';
        try {
          const result = await call<{saved: boolean}>('journeys', data);
          if (result?.saved !== true) throw new AnnualTransportError();
          confirmedFlightRef.current=operation;
          setFlightReview(undefined);
        } catch (error) {
          if (request.signal.aborted) return;
          const status = error instanceof AnnualTransportError ? error.status : 0;
          if ([401,403,410].includes(status)) throw error;
          if (status >= 400 && status < 500 && status !== 408 && status !== 409) {
            outcome.current = null;
            if(status===413){
              setFlightReview(undefined);
              tell(flightWorkflowCopy[locale].tooLarge);
            }else tell(c.error);
            return;
          }
          setFlightReview({...operation, state:'pending', conflictUntil:status===409?Date.now()+20000:flightReview?.conflictUntil});
          return;
        }
      } else if (renewing) {
        try {
          await call('login', details);
        } catch (e) {
          // A mistyped password does not revoke the old cookie. Check it before retaining the editor.
          if (!(e instanceof AnnualTransportError) || e.status !== 403) throw e;
          renewalDenied = true;
        }
      } else if (Action === 'rooms') {
        if (!page?.EditStay || deadlinePassed(Date.parse(page.ActivityUntil))) return;
        outcome.current = 'pending';
        const result = await call<{saved: boolean}>(Action, {Expected: page.Revision, ...details});
        if (result?.saved !== true) throw new AnnualTransportError();
      } else if (Action !== 'list') {
        await call(Action, {Expected: page?.Revision, ...details});
      }
      if (request.signal.aborted) return;
      if (Action === 'logout') {
        clear();
        return;
      }
      const loginDeadline = Action === 'login' && !renewalDenied ? Date.now() + 29 * 60000 : until.current;
      if (Action !== 'list' && Action !== 'login' && !check) {
        if (Action==='add'||Action==='edit'&&['details','basic','passport'].includes(editMode)) retainDetailDraft();
        dismiss();
        saved = true;
        outcome.current = 'saved';
      }
      const next = await call<Page>('list');
      if (request.signal.aborted) return;
      if (!(Date.parse(next.Expires) > Date.now())) throw new AnnualTransportError(403);
      if (!validId(next.Revision) || !Array.isArray(next.People)) throw new AnnualTransportError();
      if (page && until.current <= Date.now()) {
        checkSession();
        return;
      }
      setRenewable(loginDeadline < Date.parse(next.Expires));
      until.current = Math.min(loginDeadline, Date.parse(next.Expires));
      checkSession();
      refresh(false);
      setLatest(undefined);
      setPage(next);
      const newlyRestricted=discardRevokedFlightDrafts(next);
      if(newlyRestricted||restrictedFlightReview){
        if(restrictedFlightReview)setRestrictedFlightReview({...restrictedFlightReview,ready:true,
          conflictUntil:restrictedFlightReview.conflictUntil&&Date.now()<restrictedFlightReview.conflictUntil?restrictedFlightReview.conflictUntil:undefined});
        outcome.current='pending';
        dismiss();setPanel('mine');
        return;
      }
      if (Action === 'list' && flightReview) {
        const checked=recordFlightRevocations(flightReview,next);
        const readResult=journeyReadResult(checked.request,next);
        const result=readResult==='retry'&&checked.revokedEntries?.length?'blocked':readResult;
        outcome.current = result==='matched'?null:'pending';
        if (result === 'matched') {
          confirmedFlightRef.current=checked;
          reconcileConfirmedDrafts(next);
          setFlightReview(undefined);
          dismiss();
          tell(flightWorkflowCopy[locale].matched);
        } else {
          const mixed=result==='blocked' && rebuildableMembers(checked,next).length>0;
          setFlightReview({...checked, state:mixed?'mixed':result, conflictUntil:flightReview.conflictUntil&&Date.now()<flightReview.conflictUntil?flightReview.conflictUntil:undefined});
          if(!flights||flightDraftKey!==flightReview.key)dismiss();
        }
        return;
      }
      reconcileConfirmedDrafts(next);
      if (renewing && edit !== undefined) {
        if (renewalDenied) tell(c.denied);
        // A fresh login must not silently rebase edits onto a changed participant.
        if (!canRetry(page, next, edit, 'renew', editMode)) setReview({kind: 'renew', state: 'blocked'});
        else if (edit) setEdit(next.People.find(row => row.Entry === edit.Entry));
        return;
      }
      if (Action === 'login' && outcome.current === 'pending') tell(c.checkRoster);
      if (!check) outcome.current = null;
      if (check && page && edit !== undefined) {
        if (careOnly && edit) {
          const matches = next.People.filter(person => person.Entry === edit.Entry);
          outcome.current = null;
          dismiss();
          filter(false);
          query('');
          tell(careRejected ? c.careInvalid : matches.length === 1 && !matches[0].CarePending ? c.careCurrent : c.careRefresh);
          return;
        }
        if (photoOnly && edit) {
          const matches = next.People.filter(person => person.Entry === edit.Entry);
          if (matches.length === 1 && matches[0].PhotoProvided && !matches[0].PassportMissing?.includes('passportPhoto')) {
            // A fresh roster establishes the current attachment, regardless of which device supplied it.
            outcome.current = null;
            dismiss();
            filter(false);
            query('');
            tell(t.currentPhotoProvided);
            return;
          }
        }
        const retry = canRetry(page, next, edit, check.kind, editMode);
        setReview({...check, state: retry ? 'retry' : 'blocked'});
        return;
      }
      dismiss();
      if (saved && again && next.Create) {
        setEditorKey(key => key + 1);
        setEdit(null);
      }
      if (Action !== 'login' && Action !== 'list') tell(c.saved);
    } catch (e) {
      if (request.signal.aborted) return;
      if (Action === 'logout') {
        tell(c.logoutError);
        return;
      }
      if (renewalDenied || (e instanceof AnnualTransportError && [401,403,410].includes(e.status))) {
        clear();
        tell(saved ? c.saved + ' · ' + c.denied : outcome.current === 'pending' ? c.denied + ' ' + c.checkRoster : c.denied);
        return;
      }
      if (saved) {
        refresh(true);
        tell(c.saved + ' · ' + c.refresh);
        return;
      }
      if (Action === 'rooms') {
        dismiss();
        refresh(true);
        tell(c.checkRoster);
        return;
      }
      if(restrictedFlightReview&&Action==='list'){
        setRestrictedFlightReview({...restrictedFlightReview,ready:false});
        tell(c.error);
        return;
      }
      if (flightReview && Action === 'list') {
        setFlightReview({...flightReview, state:'pending'});
        tell(c.error);
        return;
      }
      if (check) {
        setPanel('mine');
        refresh(true);
        return;
      }
      tell(e instanceof AnnualTransportError && e.status === 422 && Action === 'add' ? c.shortExpiry : c.error);
    } finally {
      if (active.current === request) {
        active.current = null;
        setBusy(false);
        setBusyAction(undefined);
        setSavingAgain(false);
      }
    }
  }
  function login(form: HTMLFormElement) {
    const Password = new FormData(form).get('password');
    form.reset();
    void run('login', {Password});
  }
  const shown =
    page?.People.filter(
      (p) => (!missing || needsPassport(p)) && (rosterFilter!=='flight' || !!p.Journey && !p.Journey.Legs.length) &&
        (rosterFilter!=='room' || !validId(p.Room)) && normalize(fullName(p)).includes(normalize(search)),
    ) ?? [];
  const roommates = new Map<string,string[]>();
  if (page) for (const person of page.People) {
    if (!validId(person.Room)) continue;
    if (!roommates.has(person.Room)) roommates.set(person.Room, []);
    roommates.get(person.Room)!.push(rosterName(person, page.People));
  }
  const stayClosed = useStayDeadline(page?.ActivityUntil);
  const carePending = page?.People.some(person => person.CarePending);
  const frozen = frozenRooms(page?.People ?? []);
  const roomsBlocked = page?.People.some(person => person.CarePending && !person.Locked && validId(person.Room));
  const canGroup = page?.EditStay && !stayClosed;
  const canChangeRooms = canGroup && page.People.some(p => availableNewGuardian(p, true, frozen)) &&
    page.People.every(p => p.Locked || p.CarePending || frozen.has(p.Room) || independentRoomMember(p) ||
      page.People.some(x => x.Entry === p.Guardian && x.Room === p.Room && availableNewGuardian(x, true, frozen)));
  const member = edit ?? flightPerson;
  const memberDetail = edit !== undefined || !!flightPerson;
  const mc = memberWorkflowCopy[locale];
  function navigateMember(person: Person | null, target: 'details' | 'passport' | 'flights' | 'stay' = 'details') {
    if (busy || review || (memberDetail && !(leaveGuardRef.current?.() ?? window.confirm(t.party.discard)))) return;
    const source = latest ?? page!;
    const current = person ? source.People.find(p=>p.Entry===person.Entry) : null;
    if (person && !current) return;
    setPage(source); dismiss(); tell('');
    if (target==='stay') {setPanel('stay'); if (canChangeRooms && current && source.Revision===page?.Revision) {setRoomPerson(current); setRooms(true);} return;}
    setPanel('mine');
    if (target==='flights' && current?.Journey) {setFlightPerson(current); setFlights(true); return;}
    setEditMode(target==='passport'?'passport':'basic');
    setEdit(current ?? null);
    if (!current) setEditorKey(key=>key+1);
  }
  function exitMember() {
    if (busy || review || !(leaveGuardRef.current?.() ?? window.confirm(t.party.discard))) return;
    cancel();
  }
  // History stores only a random session marker and position; its routes and all drafts stay in memory.
  useEffect(()=>{
    if(!page)return;
    const view:PortalView={panel,
      ...(edit!==undefined&&{edit:{entry:edit?.Entry??null,mode:editMode}}),
      ...(flights&&{flight:{entry:flightPerson?.Entry}}),
      ...(rooms&&{room:{entry:roomPerson?.Entry}})};
    let navigation=navigationRef.current;
    if(!navigation){
      navigation={session:crypto.randomUUID(),position:0,views:new Map([[0,view]])};
      navigationRef.current=navigation;
      history.replaceState({...history.state,hhcOverseas:{session:navigation.session,position:0}},'');
      return;
    }
    if(JSON.stringify(navigation.views.get(navigation.position))===JSON.stringify(view))return;
    for(const position of navigation.views.keys())if(position>navigation.position)navigation.views.delete(position);
    navigation.position++;
    navigation.views.set(navigation.position,view);
    history.pushState({...history.state,hhcOverseas:{session:navigation.session,position:navigation.position}},'');
  },[page,panel,edit,editMode,flights,flightPerson,rooms,roomPerson]);
  useEffect(()=>{
    if(!page)return;
    function restore(event:PopStateEvent){
      const navigation=navigationRef.current;
      if(!navigation)return;
      if(until.current<=Date.now()){checkSession();return;}
      const marker=event.state?.hhcOverseas;
      if(marker?.session!==navigation.session){clear();return;}
      if(marker.position===navigation.position)return;
      const view=navigation.views.get(marker.position);
      if(!view){clear();return;}
      if(active.current||busy||refreshOnly||review||(!idle&&!(leaveGuardRef.current?.()??window.confirm(t.party.discard)))){
        history.go(navigation.position-marker.position);
        return;
      }
      const source=latest??page!;
      navigation.position=marker.position;
      const lookup=(entry?:string|null)=>source.People.find(p=>p.Entry===entry);
      const editing=view.edit?.entry===null?null:lookup(view.edit?.entry);
      const flyer=lookup(view.flight?.entry);
      const lodging=lookup(view.room?.entry);
      const invalid=!!view.edit&&(editing===undefined||editing===null&&!source.Create)||
        !!view.flight?.entry&&!flyer?.Journey||!!view.room&&(!canChangeRooms||source.Revision!==page?.Revision);
      if(invalid){navigation.views.set(navigation.position,{panel:'mine'});}
      setPage(source);dismiss();tell('');
      setPanel(invalid?'mine':view.panel);
      if(invalid)return;
      if(view.edit){setEdit(editing);setEditMode(view.edit.mode);setEditorKey(k=>k+1);}
      if(view.flight){setFlights(true);setFlightPerson(flyer);}
      if(view.room){setRooms(true);setRoomPerson(lodging);}
    }
    window.addEventListener('popstate',restore);
    return ()=>window.removeEventListener('popstate',restore);
  },[page,latest,busy,refreshOnly,review,flightReview,idle,canChangeRooms,clear,checkSession,dismiss,t.party.discard]);
  function openPending(){
    if(!flightReview||busy||refreshOnly||review||(!idle&&!(leaveGuardRef.current?.()??window.confirm(t.party.discard))))return;
    const source=latest??page!;
    const owner=source.People.find(p=>p.Entry===flightReview.key);
    if(flightReview.key!=='batch'&&!writableJourney(owner)){
      discardRevokedFlightDrafts(source);dismiss();setPage(source);setPanel('mine');return;
    }
    dismiss();setPage(source);setPanel('mine');setFlightPerson(owner);setFlights(true);tell('');
  }
  function finishRestricted(){
    if(!restrictedFlightReview?.ready||restrictedFlightReview.conflictUntil||busy)return;
    if(!idle&&!(leaveGuardRef.current?.()??window.confirm(t.party.discard)))return;
    setRestrictedFlightReview(undefined);
    outcome.current=null;
    tell(flightExitCopy[locale].ended);
  }
  function resolveFlightReview(action:'revise'|'discard'){
    if(!flightReview||flightReview.conflictUntil||busy||!page||latest&&(latest.Revision!==page.Revision||latest.ReadRevision!==page.ReadRevision))return;
    if(action==='discard'){
      if(flightReview.state!=='mixed'&&flightReview.state!=='blocked')return;
      setUnconfirmedExit({kind:'discarded'});
      outcome.current=null;
    }else if(flightReview.state==='mixed'){
      confirmedFlightRef.current=flightReview;
      reconcileConfirmedDrafts(latest??page,true);
    }
    setFlightReview(undefined);
  }
  function retainUnconfirmedSegments(){
    if(!flightReview||flightReview.key!=='batch'||!['blocked','mixed'].includes(flightReview.state)||flightReview.conflictUntil||busy||!page||
      latest&&(latest.Revision!==page.Revision||latest.ReadRevision!==page.ReadRevision))return;
    const source=latest??page;
    const available=availableUnconfirmedSegments(flightReview,source);
    if(!available.length)return;
    setFlightDrafts(drafts=>{
      const updated=new Map(drafts);
      for(const {row,legs:retained} of available){
        const personal=updated.get(row.Entry);
        const unconfirmedLegs=[...(personal?.unconfirmedLegs??[])];
        for(const leg of retained)if(!unconfirmedLegs.some(l=>JSON.stringify(l)===JSON.stringify(leg)))unconfirmedLegs.push(leg);
        const stale=!!personal&&personal.selected[0]?.Journey?.Revision!==row.Journey!.Revision;
        updated.set(row.Entry,personal?{...personal,unconfirmedLegs,needsReview:stale||personal.needsReview,
          ...(stale&&{batchReview:row.Journey})}:{selected:[row],legs:row.Journey!.Legs,oneWay:false,hiddenLegs:{},unconfirmedLegs});
      }
      updated.delete('batch');
      return updated;
    });
    setFlightReview(undefined);
    outcome.current=null;
    dismiss();setPanel('mine');tell('');setUnconfirmedExit({kind:'retained'});
  }
  const actualFlightDraft=(entry:string)=>{
    const draft=flightDrafts.get(entry);
    return !!draft&&(flightReview?.key!==entry||!sameFlightDraft(draft,flightReview.draft));
  };
  const restrictedOwner=restrictedFlightReview&&(latest??page)?.People.find(p=>p.Entry===restrictedFlightReview.entry);
  const ownsFlightReview=flights&&flightReview?.key===flightDraftKey;
  const flightNotice = flights && notice ? notice : '';
  const editorNotice = edit !== undefined && ['details','basic','passport'].includes(editMode) && (notice === c.saved || notice === c.error || notice === c.shortExpiry)
    ? notice : '';
  return (
    <RegistrationValidation>
    <main
      data-registration-page
      className={'sentry-block mx-auto grid w-full gap-3 px-4 py-4 sm:gap-5 sm:py-10 [overflow-wrap:anywhere] ' +
        (page ? 'max-w-6xl' : 'max-w-4xl')}
      data-sentry-block=""
      aria-busy={busy}
    >
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{c.title}</h1>
      {unconfirmedExit&&page&&<p role="status" tabIndex={-1} ref={unconfirmedExitRef} className="scroll-mt-24 reg-callout reg-callout--warning font-semibold">
        {unconfirmedExit.kind==='retained'?flightExitCopy[locale].retained:flightCandidateCopy[locale].discarded}
      </p>}
      {notice && !editorNotice && !flightNotice && (
        <p role="status" className="reg-callout reg-callout--primary font-semibold">
          {notice}
        </p>
      )}
      {missingLink === undefined ? null : missingLink ? <p role="alert" className={card}>{c.missingLink}</p> : !page ? (
        <form
          className={card + ' mx-auto w-full max-w-md'}
          onSubmit={(e) => {
            e.preventDefault();
            login(e.currentTarget);
          }}
        >
          <div className="flex items-center gap-2.5 border-b border-line pb-3">
            <span className="reg-sec-icon"><Lock size={16} aria-hidden="true" /></span>
            <span className="text-base font-bold">{c.title}</span>
          </div>
          <label className="text-sm font-semibold text-muted">
            {c.password}
            <input
              className={select}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <Button type="submit" isDisabled={busy}>
            {busy && busyAction === 'login' ? (
              <>
                <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                {t.submittingRequest}
              </>
            ) : (
              c.login
            )}
          </Button>
        </form>
      ) : (
        <>
          {minutes > 0 && (
            <div className="reg-callout reg-callout--warning sticky top-2 z-10 grid gap-2 text-sm">
              <p role="alert">{c.sessionWarning.replace('{n}', String(minutes))}</p>
              {edit !== undefined && !review && renewable && (
                <form className="flex flex-wrap items-end gap-2" onSubmit={e => {e.preventDefault(); login(e.currentTarget);}}>
                  <label className="min-w-0 flex-1">{c.password}
                    <input className={select} name="password" type="password" autoComplete="current-password" disabled={busy} required />
                  </label>
                  <Button type="submit" isDisabled={busy}>{c.renew}</Button>
                </form>
              )}
            </div>
          )}
          <header className={'reg-card grid min-w-0 gap-2 p-3 sm:gap-4 sm:p-7' + (memberDetail ? ' hidden lg:grid' : '')}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold">
                  {displayed!.Label} · {displayed!.People.length}
                </h2>
                <span className="reg-pill reg-pill--warning">
                  {c.missing} · {displayed!.People.filter(needsPassport).length}
                </span>
              </div>
              <Button variant="ghost" isDisabled={busy} onPress={() => void run('logout')}>
                {c.logout}
              </Button>
            </div>
            <p className="reg-callout reg-callout--info text-xs sm:text-sm">{c.info}</p>
            <div className="grid grid-cols-2 gap-1.5 border-t border-line pt-2 text-xs sm:pt-3 sm:text-sm">
              {(
                [
                  [c.expires, page.Expires],
                  [c.basic, page.BasicUntil],
                  [t.annualDates.passport, page.PassportUntil ?? page.ActivityUntil],
                  [t.annualDates.survey, page.ActivityUntil],
                ] as const
              ).map(([label, until]) => (
                <SectionDeadline
                  key={label}
                  label={label}
                  closedLabel={label + ' · ' + c.locked}
                  until={until}
                  labels={t}
                  locale={locale}
                />
              ))}
            </div>
          </header>
          {refreshOnly && !review && (
            <Button isDisabled={busy} onPress={() => void run('list')}>
              {busy && busyAction === 'list' ? (
                <>
                  <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                  {t.loading}
                </>
              ) : (
                c.refresh
              )}
            </Button>
          )}
          {restrictedFlightReview&&!refreshOnly&&<section className="reg-callout reg-callout--warning grid gap-2" aria-label={flightExitCopy[locale].restrictedTitle}>
            <p role="status" tabIndex={-1} ref={restrictedStatusRef} className="scroll-mt-24">{writableJourney(restrictedOwner)?flightExitCopy[locale].restored:restrictedOwner?flightExitCopy[locale].restricted:flightExitCopy[locale].missing}</p>
            <p>{flightExitCopy[locale].unknown}</p>
            {restrictedFlightReview.conflictUntil&&<p>{flightPendingCopy[locale].wait}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" isDisabled={busy} onPress={()=>void run('list')}>{c.refresh}</Button>
              <Button isDisabled={busy||!restrictedFlightReview.ready||!!restrictedFlightReview.conflictUntil} onPress={finishRestricted}>{flightExitCopy[locale].finish}</Button>
            </div>
          </section>}
          {flightReview&&!ownsFlightReview&&!refreshOnly&&<section className="reg-callout reg-callout--warning grid gap-2">
            <p role="status">{flightPendingCopy[locale].pending}</p>
            <Button variant="secondary" isDisabled={busy} onPress={openPending}>{flightPendingCopy[locale].open}</Button>
          </section>}
          {!refreshOnly && <AnnualTabs title={page.Label} labels={t} selected={panel} select={setPanel}
            minePending={!!carePending || (!idle && !rooms)} stayPending={rooms} />}
          <div {...panelProps('mine', panel)} className="min-w-0 space-y-4">
          {idle && !refreshOnly && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {([
              [Users,mc.count,page.People.length], [IdCard,mc.passports,page.People.filter(p=>p.PassportStatus==='provided'||!p.PassportStatus&&p.Provided).length],
              [Plane,mc.flights,page.People.filter(p=>p.Journey?.Legs.length).length], [BedDouble,mc.rooms,page.People.filter(p=>validId(p.Room)).length],
            ] as const).map(([Icon,label,count])=><div className="reg-card flex min-w-0 items-center gap-3 p-3 sm:p-4" key={label}>
              <span className="reg-sec-icon shrink-0"><Icon size={17} aria-hidden="true"/></span><div className="min-w-0"><p className="text-sm text-muted wrap-anywhere">{label}</p><strong className="text-xl tabular-nums">{count}</strong></div>
            </div>)}
          </div>}

          {rooms && <p role="status">{c.returnEditor}</p>}
          {(idle || rooms) && !refreshOnly && (
            <>
              <div className="flex flex-wrap items-center gap-2.5">
                {page.Create && (
                  <Button
                    isDisabled={busy || rooms}
                    onPress={() => {
                      tell('');
                      setEdit(null);
                    }}
                  >
                    ＋ {c.add}
                  </Button>
                )}
                {page.People.some(p => p.Journey && !p.Journey.Legs.length) && (
                  <Button variant="secondary" isDisabled={busy || rooms} onPress={() => { tell(''); setFlightPerson(undefined); setFlights(true); }}>
                    <Plane size={16} aria-hidden="true" />
                    {flightWorkflowCopy[locale].batch}
                  </Button>
                )}
                <Button variant="ghost" isDisabled={busy || rooms} onPress={() => void run('list')}>
                  {busy && busyAction === 'list' ? (
                    <>
                      <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                      {t.loading}
                    </>
                  ) : (
                    c.refresh
                  )}
                </Button>
              </div>
              {panel === 'mine' && carePending && page.EditStay && !stayClosed &&
                <p role="status" className="reg-callout reg-callout--warning text-sm">{roomsBlocked ? c.careRoomsBlocked : c.careRoomsPendingOffice}</p>}
              {page.Create && !page.People.some(p => availableNewGuardian(p, canGroup, frozen)) && <p className="text-sm text-muted">{c.guardianHint}</p>}
              {page.People.length > 0 && (
                <div className="reg-inset flex flex-wrap items-end gap-4 p-3.5">
                  <div className="min-w-0 grow basis-48">
                    <SearchInput label={c.search} clearLabel={c.clearSearch} value={search} onChange={query} />
                  </div>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-paper px-3.5 text-sm font-semibold">
                    <input type="checkbox" className="size-4 accent-primary-solid" checked={missing} onChange={(e) => filter(e.target.checked)} />
                    <span>{c.missingOnly}</span>
                  </label>
                  <label className="text-sm font-semibold">{mc.filter}
                    <select className={select} value={rosterFilter} onChange={e=>setRosterFilter(e.target.value)}>
                      <option value="all">{mc.all}</option><option value="flight">{flightExtraCopy[locale].unregistered}</option><option value="room">{mc.ungrouped}</option>
                    </select>
                  </label>
                  <span role="status" className="flex min-h-11 items-center text-sm text-muted">
                    {c.shown.replace('{shown}', String(shown.length)).replace('{total}', String(page.People.length))}
                  </span>
                  {!shown.length && <Button variant="outline" onPress={() => {query(''); filter(false); setRosterFilter('all');}}>
                    {c.clearFilters}
                  </Button>}
                </div>
              )}
              <div className="space-y-3">
                <h2 className="text-lg font-bold">{mc.members}</h2>
                {shown.map((p) => {
                  const caregiver = page.People.find(person => person.Entry === p.Guardian);
                  const canCare = canConfirmCare(p, page) && (p.CarePending || canReleaseCare(p));
                  return <article key={p.Entry} className="reg-card grid min-w-0 items-start gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,3fr)_minmax(0,1.25fr)]">
                    <div className="flex min-w-0 items-start gap-3">
                      <MemberMark name={fullName(p)} />
                      <div className="min-w-0 grow space-y-1">
                        <h2 className="text-base font-bold wrap-anywhere">{rosterName(p, page.People)}</h2>
                        {(actualFlightDraft(p.Entry)||detailDrafts.has(p.Entry+'-basic')||detailDrafts.has(p.Entry+'-passport')) && <span className="reg-pill reg-pill--warning">{mc.unsaved}</span>}
                        {identityLocked(p) && <p className="text-sm text-muted">{c.identityLocked}</p>}
                        {caregiver && <p className="text-sm text-muted">{c.careGuardian} · {rosterName(caregiver, page.People, caregiver.Basic.birthDate.slice(0, 4))}</p>}
                        {p.CarePending ? <p role="status" className="text-sm font-semibold">{c.carePending}</p> :
                          p.CareReview && <p role="status" className="text-sm text-muted">{p.CareRequired === undefined ? t.careReview : c.careHistory}</p>}
                        {(p.CarePending || canReleaseCare(p)) && !canCare && <p className="text-sm text-muted">{c.careOffice}</p>}
                      </div>
                    </div>
                    <div className="grid min-w-0 grid-cols-2 gap-2 border-t border-line pt-3 lg:grid-cols-4 lg:border-0 lg:pt-0">
                      <div className="min-w-0 space-y-1"><p className="text-xs font-semibold text-muted">{c.basic}</p>
                        <span className="reg-pill reg-pill--muted">{identityLocked(p)?mc.identityLock:mc.created}</span>
                      </div>
                      <div className="min-w-0 space-y-1"><p className="text-xs font-semibold text-muted">{mc.passport}</p>
                        <PassportStatus badge person={p} until={p.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil} labels={t} />
                        {p.PassportUntil && p.PassportUntil !== page.PassportUntil && <SectionDeadline labels={t} locale={locale} until={p.PassportUntil} label={t.due} closedLabel={t.passportClosed} />}
                      </div>
                      <div className="min-w-0 space-y-1"><p className="text-xs font-semibold text-muted">{mc.flight}</p>
                        {p.Journey && <span className={'reg-pill max-w-full wrap-anywhere ' + (p.Journey.Legs.length === 1 && !p.Journey.OneWay ? 'reg-pill--warning' : p.Journey.Legs.length ? 'reg-pill--success' : 'reg-pill--muted')}>
                          {tripLabel(p.Journey, locale)}
                        </span>}
                        {p.TicketProgress && <span className={'reg-pill max-w-full wrap-anywhere ' + (p.TicketProgress === 'purchased' ? 'reg-pill--success' : 'reg-pill--muted')}>{ticketProgressLabel({ticketProgress:p.TicketProgress}, t)}</span>}
                        {!p.Journey && !p.TicketProgress && <span aria-hidden="true">—</span>}
                      </div>
                      <div className="min-w-0 space-y-1"><p className="text-xs font-semibold text-muted">{mc.stay}</p>
                        <span className="reg-pill reg-pill--muted max-w-full wrap-anywhere">{validId(p.Room) ? c.group + ' · ' + roommates.get(p.Room)?.join('、') : c.office}</span>
                        {p.Locked && <span className="reg-pill reg-pill--muted">{c.locked}</span>}
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-start gap-2">
                    {p.Journey && <Button variant="secondary" isDisabled={busy || rooms} onPress={() => {tell(''); setFlightPerson(p); setFlights(true);}}>{flightWorkflowCopy[locale].individual}</Button>}
                    <PhotoAction person={p} page={page} busy={busy || rooms} labels={t} locale={locale} open={() => {
                      tell('');
                      setEditMode('photo');
                      setEdit(p);
                    }} />
                    {canCare && <Button variant="secondary" isDisabled={busy || rooms} onPress={() => {
                      tell('');
                      setEditMode('care');
                      setEdit(p);
                    }}>{careActionLabel(p, c)}</Button>}
                    {p.CanEditEmergency && <EmergencyAction person={p} page={page} labels={t} busy={busy || rooms} open={() => {
                      tell('');
                      setEditMode('emergency');
                      setEdit(p);
                    }} />}
                    <Button aria-label={mc.open+' · '+rosterName(p,page.People,p.Basic.birthDate.slice(0,4))} isDisabled={busy || rooms} onPress={()=>navigateMember(p)}>{mc.open}</Button>
                    <PersonEdit person={p} page={page} busy={busy || rooms} labels={t} open={() => {
                      tell('');
                      setEdit(p);
                    }} />
                    </div>
                  </article>;
                })}
              </div>
            </>
          )}
          <div className={memberDetail ? 'grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2.4fr)]' : 'min-w-0'}>
          {memberDetail && <aside className={card+' hidden lg:grid lg:max-h-[70vh] lg:overflow-y-auto'} aria-label={mc.members}>
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{mc.members} · {page.People.length}</h2>
              {page.Create && <Button variant="secondary" isDisabled={busy || !!review} onPress={()=>navigateMember(null)}>{c.add}</Button>}
            </div>
            <SearchInput label={mc.searchMembers} clearLabel={c.clearSearch} value={asideSearch} onChange={searchAside}/>
            {page.People.filter(p=>normalize(fullName(p)).includes(normalize(asideSearch))).map(p=><button key={p.Entry} type="button" aria-current={member?.Entry===p.Entry?'true':undefined} disabled={busy || !!review}
              onClick={()=>{if(member?.Entry!==p.Entry)navigateMember(p);}} className={'flex min-h-14 w-full min-w-0 items-center gap-3 rounded-xl border p-3 text-start focus-visible:outline-2 focus-visible:outline-primary '+(member?.Entry===p.Entry?'border-primary bg-primary-soft/30':'border-line')}>
              <MemberMark name={fullName(p)}/><span className="grid min-w-0 grow gap-1"><strong className="wrap-anywhere">{rosterName(p,page.People,p.Basic.birthDate.slice(0,4))}</strong>
              <PassportStatus person={p} until={p.PassportUntil??page.PassportUntil??page.ActivityUntil} labels={t} badge/>
              {(actualFlightDraft(p.Entry)||detailDrafts.has(p.Entry+'-basic')||detailDrafts.has(p.Entry+'-passport')) && <span className="reg-pill reg-pill--warning">{mc.unsaved}</span>}
              {p.Journey && <span className="text-xs text-muted wrap-anywhere">{tripLabel(p.Journey,locale)}</span>}</span>
            </button>)}
          </aside>}
          <div className="min-w-0 space-y-3">
          {memberDetail && <>
            <p className="text-sm font-semibold text-muted lg:hidden">{page.Label}</p>
            <Button variant="ghost" className="w-fit" isDisabled={busy || !!review} onPress={exitMember}><ArrowLeft size={16} aria-hidden="true"/>{mc.back}</Button>
            {member && <nav aria-label={mc.sections} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                ['details',c.basic,UserRound],['passport',mc.passport,IdCard],['flights',mc.flight,Plane],['stay',mc.stay,BedDouble],
              ] as const).map(([target,label,Icon])=>{
                const active = target==='flights'?flights:target==='passport'?editMode==='passport'||photoOnly:target==='details'&&!flights&&!photoOnly&&editMode!=='passport';
                return <Button key={target} variant={active?'primary':'outline'} aria-current={active?'page':undefined}
                  isDisabled={busy || !!review || target==='flights'&&!member.Journey} onPress={()=>{if(!active)navigateMember(member,target);}}><Icon size={16} aria-hidden="true"/>{label}</Button>;
              })}
            </nav>}
          </>}
          {flights && (!flightPerson||writableJourney(displayed?.People.find(p=>p.Entry===flightPerson.Entry))) && <Flights key={flightDraftKey} page={page} latest={latest} person={flightPerson} draft={flightDrafts.get(flightDraftKey)??(ownsFlightReview?flightReview?.draft:undefined)} onDraft={retainFlightDraft} exit={exitMember} locale={locale} labels={t} busy={busy} cancel={cancel}
            leaveGuardRef={leaveGuardRef} notice={flightNotice} review={ownsFlightReview?flightReview:undefined} writeBlocked={flightWriteBlocked} retainUnconfirmed={retainUnconfirmedSegments} reload={() => void run('list')} retry={() => void run('journeys')} resolveReview={resolveFlightReview}
            save={(Journeys,draft) => void run('journeys', {Expected:page.Revision, Journeys, Operation:crypto.randomUUID()}, false, undefined, Infinity, draft)} />}
          {edit && photoOnly && <PhotoEditor page={page} person={edit} locale={locale} labels={t}
            busy={busy} cancel={cancel} review={review} reload={() => void run('list')}
            save={(data, again, image, writeUntil) => void run('photoSupplement', data, again, image, writeUntil)} />}
          {edit && careOnly && <CareEditor page={page} person={edit} locale={locale} labels={t}
            busy={busy} cancel={cancel} review={review} reload={() => void run('list')}
            save={(data, again, image, writeUntil) => void run('care', data, again, image, writeUntil)} />}
          {edit && emergencyOnly && <EmergencyEditor page={page} person={edit} locale={locale} labels={t}
            busy={busy} cancel={cancel} review={review} reload={() => void run('list')}
            save={(data, again, image, writeUntil) => void run('edit', data, again, image, writeUntil)} />}
          {edit && editMode==='passport' && (!(edit.EditPassport??page.EditPassport??page.EditActivity) || identityLocked(edit)) && <section className={card}>
            <h2 className="text-xl font-bold">{rosterName(edit,page.People,edit.Basic.birthDate.slice(0,4))} · {mc.passport}</h2>
            <PassportStatus person={edit} until={edit.PassportUntil??page.PassportUntil??page.ActivityUntil} labels={t} badge/>
            <PhotoAction person={edit} page={page} busy={busy} labels={t} locale={locale} open={()=>{setEditMode('photo');}}/>
            <p className="text-sm text-muted">{c.locked}</p>
          </section>}
          {edit && editMode==='passport' && (edit.EditPassport??page.EditPassport??page.EditActivity) && !identityLocked(edit) && <PhotoAction person={edit} page={page} busy={busy} labels={t} locale={locale} open={()=>{if (leaveGuardRef.current?.() ?? true) setEditMode('photo');}}/>}
          {edit !== undefined && (editMode === 'details' || editMode==='basic' || editMode==='passport' && edit && (edit.EditPassport??page.EditPassport??page.EditActivity) && !identityLocked(edit)) && (
            <Editor
              page={page}
              person={edit}
              section={edit ? editMode==='passport'?'passport':editMode==='basic'?'basic':'combined' : 'add'}
              leaveGuardRef={leaveGuardRef}
              draft={detailDrafts.get(detailDraftKey)} onDraft={retainDetailDraft}
              locale={locale}
              labels={t}
              busy={busy}
              savingAgain={savingAgain}
              notice={editorNotice}
              cancel={() => { tell(''); retainDetailDraft(); cancel(); }}
              key={`${editorKey}-${edit?.Entry??'new'}-${editMode}`}
              review={review}
              reload={() => void run('list')}
              save={(data, again, image, writeUntil) => void run(edit ? 'edit' : 'add', data, again, image, writeUntil)}
            />
          )}
          </div>
          </div>
          </div>
          {!refreshOnly && <div {...panelProps('stay',panel)} className="min-w-0 space-y-4">
            <SectionDeadline label={c.stayUntil} closedLabel={t.stayClosed} until={page.ActivityUntil} labels={t} locale={locale} />
            {!idle && !rooms && <p role="status">{c.returnEditor}</p>}
            {panel === 'stay' && carePending && <p role="status" className="reg-callout reg-callout--warning text-sm">{roomsBlocked ? c.careRoomsBlocked : c.careRoomsPendingOffice}</p>}
            {rooms && stayClosed && <Button onPress={cancel}>{t.cancelEdit}</Button>}
            {!rooms && canChangeRooms && <Button variant="outline" isDisabled={busy || !idle}
              onPress={() => {tell('');setRooms(true);}}>{c.rooms}</Button>}
            {!canChangeRooms && !stayClosed && <p role="status">{c.stayUnavailable}</p>}
            {(panel === 'stay' || rooms) && <Rooms latest={latest} person={roomPerson} key={String(rooms)} editing={rooms && !stayClosed} page={page} locale={locale} labels={t}
              busy={busy} cancel={cancel} save={Rooms => void run('rooms', {Rooms})} />}
          </div>}
        </>
      )}
    </main>
    </RegistrationValidation>
  );
}
type FormProps = Props & {
  latest?: Page;
  page: Page;
  busy: boolean;
  cancel: () => void;
  save: (data: object, again?: boolean, image?: string, writeUntil?: number) => void;
};
const flightCopy = {
  'zh-Hant': ['登記或編輯機票','同班機的團員可一起勾選（最多 50 人）。已有行程請單獨編輯。','去程','回程','航班號碼','航線','當地日期','起飛時間','起飛地時區','訂位代號','機票號碼'],
  'zh-Hans': ['登记或编辑机票','同一航班的团员可一起勾选（最多 50 人）。已有行程请单独编辑。','去程','回程','航班号','航线','当地日期','起飞时间','出发地时区','订位代号','机票号码'],
  en: ['Register or edit flights','Select up to 50 people sharing flights. Edit existing trips individually.','Outbound','Return','Flight number','Route','Local date','Departure time','Departure time zone','Booking code','Ticket number'],
  ja: ['航空券の登録・編集','同じ便の方を最大50人選択できます。登録済みの旅程は個別に編集してください。','往路','復路','便名','区間','現地日付','出発時刻','出発地のタイムゾーン','予約番号','航空券番号'],
  ko: ['항공권 등록 및 수정','같은 항공편을 이용하는 일행을 최대 50명까지 선택하세요. 등록된 일정은 개별 수정하세요.','가는 편','오는 편','항공편 번호','구간','현지 날짜','출발 시간','출발지 시간대','예약 번호','항공권 번호'],
};

const flightExtraCopy = {
  'zh-Hant': {unregistered: '未登記機票', selectUnregistered: '全選未登記', clear: '清除選取', members: '選擇團員', selectedCount: '已選', collapse: '收合團員名單', expand: '展開團員名單'},
  'zh-Hans': {unregistered: '未登记机票', selectUnregistered: '全选未登记', clear: '清除选择', members: '选择团员', selectedCount: '已选', collapse: '收合团员名单', expand: '展开团员名单'},
  en: {unregistered: 'No flight yet', selectUnregistered: 'Select unregistered', clear: 'Clear', members: 'Select members', selectedCount: 'Selected', collapse: 'Hide member list', expand: 'Show member list'},
  ja: {unregistered: '未登録', selectUnregistered: '未登録を全選択', clear: '選択解除', members: 'メンバーを選択', selectedCount: '選択中', collapse: 'メンバー一覧を閉じる', expand: 'メンバー一覧を開く'},
  ko: {unregistered: '항공권 미등록', selectUnregistered: '미등록 전체 선택', clear: '선택 해제', members: '일행 선택', selectedCount: '선택됨', collapse: '일행 명단 접기', expand: '일행 명단 펼치기'},
};

const memberWorkflowCopy = {
  'zh-Hant': {members:'團員名單',created:'已建立',identityLock:'基本資料已鎖定',draft:'已保留未儲存草稿，請確認後儲存。',unsaved:'未儲存草稿',count:'團員人數',filter:'篩選團員',all:'全部團員',ungrouped:'住宿未分組',searchMembers:'搜尋團員',passports:'護照已完成',flights:'已有航班',rooms:'住宿已分組',passport:'護照',flight:'航班',stay:'同住',back:'返回團員名單',open:'查看團員',sections:'個人資料功能',replacePassport:'請完整填寫需更新的護照資料。'},
  'zh-Hans': {members:'团员名单',created:'已建立',identityLock:'基本资料已锁定',draft:'已保留未保存草稿，请确认后保存。',unsaved:'未保存草稿',count:'团员人数',filter:'筛选团员',all:'全部团员',ungrouped:'住宿未分组',searchMembers:'搜索团员',passports:'护照已完成',flights:'已有航班',rooms:'住宿已分组',passport:'护照',flight:'航班',stay:'同住',back:'返回团员名单',open:'查看团员',sections:'个人资料功能',replacePassport:'请完整填写需更新的护照资料。'},
  en: {members:'Members',created:'Created',identityLock:'Identity locked',draft:'Your unsaved draft is retained. Review and save it.',unsaved:'Unsaved draft',count:'Total members',filter:'Filter members',all:'All members',ungrouped:'No room group',searchMembers:'Search members',passports:'Passports complete',flights:'Flights registered',rooms:'Rooms grouped',passport:'Passport',flight:'Flights',stay:'Roommates',back:'Back to members',open:'View member',sections:'Member details',replacePassport:'Enter all passport details for the update.'},
  ja: {members:'メンバー一覧',created:'登録済み',identityLock:'基本情報ロック済み',draft:'未保存の下書きを保持しました。確認して保存してください。',unsaved:'未保存の下書き',count:'メンバー数',filter:'メンバーの絞り込み',all:'全員',ungrouped:'宿泊グループ未設定',searchMembers:'メンバー検索',passports:'旅券入力済み',flights:'航空便登録済み',rooms:'宿泊グループ済み',passport:'旅券',flight:'航空便',stay:'同室',back:'メンバー一覧へ戻る',open:'詳細を表示',sections:'個人情報',replacePassport:'更新する旅券情報をすべて入力してください。'},
  ko: {members:'일행 명단',created:'등록됨',identityLock:'기본 정보 잠김',draft:'저장하지 않은 초안을 보관했습니다. 확인 후 저장하세요.',unsaved:'저장하지 않은 초안',count:'일행 수',filter:'일행 필터',all:'모든 일행',ungrouped:'숙박 미분류',searchMembers:'일행 검색',passports:'여권 입력 완료',flights:'항공편 등록',rooms:'숙박 그룹 완료',passport:'여권',flight:'항공편',stay:'동숙',back:'일행 명단으로 돌아가기',open:'일행 보기',sections:'개인 정보',replacePassport:'갱신할 여권 정보를 모두 입력하세요.'},
};

const flightWorkflowCopy = {
  'zh-Hant': {batch:'同班首次登記',deferred:'已保留草稿，本段不會送出。',individual:'個人航班',matched:'目前航班與本次送出資料相符。',unchanged:'航班與已儲存資料相同，無須再次送出。',tooLarge:'本次航班資料超過 64 KiB，請減少團員人數。',saved:'已儲存行程',draft:'本次修改',invalid:'請確認各段出發日期、時間、時區及航班欄位。'},
  'zh-Hans': {batch:'同班首次登记',deferred:'已保留草稿，本段不会提交。',individual:'个人航班',matched:'当前航班与本次提交资料相符。',unchanged:'航班与已保存资料相同，无需再次提交。',tooLarge:'本次航班资料超过 64 KiB，请减少团员人数。',saved:'已保存行程',draft:'本次修改',invalid:'请确认各段出发日期、时间、时区及航班字段。'},
  en: {batch:'Register shared flights',deferred:'Draft retained. This leg will not be submitted.',individual:'Individual flights',matched:'The current flights match the submitted details.',unchanged:'The itinerary is unchanged. No submission is needed.',tooLarge:'The request exceeds 64 KiB. Select fewer travelers.',saved:'Saved itinerary',draft:'Your changes',invalid:'Check each departure date, time, time zone and flight field.'},
  ja: {batch:'同一便の初回登録',deferred:'下書きを保持しました。この区間は送信されません。',individual:'個人の航空便',matched:'現在の旅程は送信内容と一致しています。',unchanged:'保存済みの旅程と同じため、再送信は不要です。',tooLarge:'データが64 KiBを超えています。人数を減らしてください。',saved:'保存済みの旅程',draft:'変更内容',invalid:'各便の出発日、時刻、タイムゾーン、便名を確認してください。'},
  ko: {batch:'동일 항공편 최초 등록',deferred:'초안을 보관했습니다. 이 구간은 제출하지 않습니다.',individual:'개별 항공편',matched:'현재 일정과 제출한 내용이 일치합니다.',unchanged:'저장된 일정과 동일하여 다시 제출할 필요가 없습니다.',tooLarge:'요청이 64 KiB를 초과합니다. 인원을 줄여 주세요.',saved:'저장된 일정',draft:'수정 내용',invalid:'각 구간 출발 날짜, 시간, 시간대 및 항공편 정보를 확인하세요.'},
};

const flightRecoveryCopy = {
  'zh-Hant': {revise:'確認未套用，調整後重新提交',mixed:'部分團員已有行程。請逐人核對，再開始剩餘未登記者的新操作。',remaining:'核對完畢，只處理剩餘未登記者',shared:'同班共用草稿',useShared:'採用共用航段資料',keepPersonal:'保留個人草稿',invalidTime:'請確認出發地當地時間有效且沒有日光節約時間歧義，回程須晚於去程。'},
  'zh-Hans': {revise:'确认未应用，调整后重新提交',mixed:'部分团员已有行程。请逐人核对，再开始剩余未登记者的新操作。',remaining:'核对完毕，只处理剩余未登记者',shared:'同班共用草稿',useShared:'采用共用航段资料',keepPersonal:'保留个人草稿',invalidTime:'请确认出发地当地时间有效且没有夏令时歧义，回程须晚于去程。'},
  en: {revise:'Confirmed unapplied — edit and submit anew',mixed:'Some travelers already have flights. Review each result, then start a new operation for those still unregistered.',remaining:'Reviewed — continue with unregistered travelers',shared:'Shared flight draft',useShared:'Use shared segment details',keepPersonal:'Keep individual draft',invalidTime:'Check for valid, unambiguous local departure times, including daylight saving time. Return must depart after outbound.'},
  ja: {revise:'未反映を確認し、修正して新規送信',mixed:'一部のメンバーは登録済みです。各結果を確認し、未登録者のみ新規操作を開始してください。',remaining:'確認完了・未登録者のみ続行',shared:'共通区間の下書き',useShared:'共通区間情報を使用',keepPersonal:'個人の下書きを保持',invalidTime:'現地出発時刻が有効で夏時間の曖昧さがないこと、復路が往路より後であることを確認してください。'},
  ko: {revise:'미반영 확인 후 수정하여 새로 제출',mixed:'일부 일행은 이미 등록되었습니다. 각 결과를 확인한 뒤 미등록 일행만 새 작업을 시작하세요.',remaining:'확인 완료 — 미등록 일행만 진행',shared:'공통 구간 초안',useShared:'공통 구간 정보 사용',keepPersonal:'개인 초안 유지',invalidTime:'현지 출발 시간이 유효하며 서머타임 모호성이 없는지, 복편이 가는 편보다 늦은지 확인하세요.'},
};

const flightPendingCopy = {
  'zh-Hant': {pending:'有一筆航班尚待核對，可繼續編輯草稿，完成原作業前無法另行儲存。',open:'返回待核對航班',submitted:'前次送出資料',wait:'若服務仍在處理前次操作，請稍候約 20 秒，重新讀取確認後再試。',field:'請確認欄位長度、格式及首尾空白。',oneWay:'確定單程將捨棄尚未提交的另一航段草稿，確定？',compareShared:'已存行程或個人草稿與共用資料需要核對，請選用後再儲存。',reviewPersonal:'個人舊草稿與目前已存行程有版本差異。請先核對兩者，保留個人修改為新的草稿後逐欄確認。',reviewVersion:'核對完畢，以目前版本續編個人草稿'},
  'zh-Hans': {pending:'有一笔航班尚待核对，可继续编辑草稿，完成原操作前无法另行保存。',open:'返回待核对航班',submitted:'上次提交资料',wait:'若服务仍在处理上次操作，请稍候约 20 秒，重新读取确认后再试。',field:'请确认字段长度、格式及首尾空白。',oneWay:'确定单程将丢弃尚未提交的另一航段草稿，确定？',compareShared:'已存行程或个人草稿与共用资料需要核对，请选用后再保存。',reviewPersonal:'个人旧草稿与当前已存行程有版本差异。请核对两者，保留个人修改为新草稿后逐栏确认。',reviewVersion:'核对完毕，以当前版本续编个人草稿'},
  en: {pending:'A flight submission needs review. You can edit drafts, but saving another operation must wait.',open:'Return to pending flights',submitted:'Previous submission',wait:'If the service is still processing the previous operation, wait about 20 seconds, reload and check before trying again.',field:'Check field length, format and surrounding spaces.',oneWay:'Confirming one-way discards the unsubmitted other segment draft. Continue?',compareShared:'Compare the shared details with the saved itinerary or individual draft before choosing and saving.',reviewPersonal:'The individual draft is based on an older version. Compare it with the saved trip, then review each field of the new draft.',reviewVersion:'Reviewed — continue individual draft on current version'},
  ja: {pending:'確認待ちの航空便があります。下書きは編集できますが、完了まで別の保存はできません。',open:'確認待ちの航空便に戻る',submitted:'前回の送信内容',wait:'処理中の場合は約20秒待ち、再読み込みで確認してからお試しください。',field:'文字数、形式、前後の空白を確認してください。',oneWay:'片道を確定すると未送信の他区間の下書きが削除されます。よろしいですか？',compareShared:'保存済み旅程または個人の下書きと共通情報を照合し、選択して保存してください。',reviewPersonal:'個人の下書きは古いバージョンです。保存済み旅程と照合し、新しい下書きの各項目を確認してください。',reviewVersion:'確認完了・現在の版で個人の下書きを編集'},
  ko: {pending:'확인이 필요한 항공편 제출이 있습니다. 초안은 편집할 수 있지만 완료 전 다른 저장은 할 수 없습니다.',open:'확인 대기 항공편으로 돌아가기',submitted:'이전 제출 내용',wait:'이전 작업을 처리 중이면 약 20초 기다린 후 다시 읽어 확인하고 시도하세요.',field:'길이, 형식, 앞뒤 공백을 확인하세요.',oneWay:'편도 확정 시 제출하지 않은 다른 구간 초안이 삭제됩니다. 계속할까요?',compareShared:'저장된 일정 또는 개인 초안과 공통 정보를 비교하고 선택한 뒤 저장하세요.',reviewPersonal:'개인 초안은 이전 버전입니다. 저장된 일정과 비교한 뒤 새 초안의 각 항목을 확인하세요.',reviewVersion:'확인 완료 — 현재 버전에서 개인 초안 편집'},
};

const flightExitCopy = {
 'zh-Hant': {restrictedTitle:'原航班待核對',restricted:'該團員目前的航班不可編輯，可能由辦公室接手。',missing:'最新名單已無該團員。',restored:'該團員目前已恢復航班編輯權限，可於結束核對後查看最新行程。',unknown:'前次送出結果仍未確認，原送出資料已清除。請重讀名單或明確結束核對。',finish:'結束核對（結果未確認）',ended:'已結束核對，前次送出結果仍未確認。',retain:'保留未送航段並退出核對',retained:'送出結果仍未確認，未送航段已保留為個人核對候選。',candidate:'未確認操作的未送航段',choose:'核對後採用此航段',discard:'捨棄此候選'},
 'zh-Hans': {restrictedTitle:'原航班待核对',restricted:'该团员当前航班不可编辑，可能由办公室接手。',missing:'最新名单已无该团员。',restored:'该团员已恢复航班编辑权限，结束核对后可查看最新行程。',unknown:'上次提交结果仍未确认，原提交资料已清除。请重新加载名单或明确结束核对。',finish:'结束核对（结果未确认）',ended:'已结束核对，上次提交结果仍未确认。',retain:'保留未送航段并退出核对',retained:'提交结果仍未确认，未送航段已保留为个人核对候选。',candidate:'未确认操作的未送航段',choose:'核对后采用此航段',discard:'丢弃此候选'},
 en: {restrictedTitle:'Pending flight review',restricted:'This traveler’s flights are currently unavailable for editing and may be handled by the office.',missing:'This traveler is absent from the latest roster.',restored:'Flight editing is available again. View the latest itinerary after ending review.',unknown:'The previous submission result is still unconfirmed; its submitted details have been cleared. Reload the roster or explicitly end review.',finish:'End review (result unconfirmed)',ended:'Review ended. The previous submission result remains unconfirmed.',retain:'Keep unsubmitted segments and exit review',retained:'The previous result is unconfirmed. Unsubmitted segments are retained for individual review.',candidate:'Unsubmitted segment from unconfirmed operation',choose:'Review and use this segment',discard:'Discard this candidate'},
 ja: {restrictedTitle:'航空便の確認待ち',restricted:'このメンバーの航空便は現在編集できません。事務局で処理中の可能性があります。',missing:'最新の名簿にこのメンバーはいません。',restored:'編集権限が戻りました。確認終了後に最新の旅程を表示できます。',unknown:'前回の送信結果は未確認であり、送信情報は削除しました。再読み込みまたは確認終了を選択してください。',finish:'確認終了（結果未確認）',ended:'確認を終了しました。前回の送信結果は未確認です。',retain:'未送信区間を保持して確認終了',retained:'送信結果は未確認です。未送信区間は個別確認用に保持されました。',candidate:'未確認操作の未送信区間',choose:'照合してこの区間を使用',discard:'候補を削除'},
 ko: {restrictedTitle:'항공편 확인 대기',restricted:'이 일행의 항공편은 현재 편집할 수 없으며 사무실에서 처리 중일 수 있습니다.',missing:'최신 명단에 이 일행이 없습니다.',restored:'편집 권한이 복구되었습니다. 확인을 종료한 뒤 최신 일정을 볼 수 있습니다.',unknown:'이전 제출 결과는 아직 확인되지 않았으며 제출 정보는 삭제되었습니다. 다시 읽거나 확인을 종료하세요.',finish:'확인 종료 (결과 미확인)',ended:'확인을 종료했습니다. 이전 제출 결과는 여전히 미확인입니다.',retain:'미제출 구간을 보관하고 확인 종료',retained:'제출 결과는 미확인입니다. 미제출 구간은 개인 확인용으로 보관되었습니다.',candidate:'미확인 작업의 미제출 구간',choose:'확인 후 이 구간 사용',discard:'이 후보 삭제'},
};

const flightCandidateCopy = {
 'zh-Hant': {discarded:'已捨棄未保存的輸入，前次送出結果仍未確認。',difference:'此方向已有最新儲存航段，預設保留目前行程。請核對差異，再決定是否替換。',replace:'核對後替換已存航段',private:'請分別確認此航段的訂位代號與機票號碼。',confirm:'請選擇',keep:'保留目前欄位',clear:'明確清除此欄',empty:'空白',review:'確認'},
 'zh-Hans': {discarded:'已丢弃未保存的输入，上次提交结果仍未确认。',difference:'此方向已有最新保存航段，默认保留当前行程。请核对差异，再决定是否替换。',replace:'核对后替换已存航段',private:'请分别确认此航段的订位代号与机票号码。',confirm:'请选择',keep:'保留当前字段',clear:'明确清除此字段',empty:'空白',review:'确认'},
 en: {discarded:'Unsaved input was discarded. The previous submission result remains unconfirmed.',difference:'This direction has a saved segment. The current itinerary is kept unless you review the differences and choose to replace it.',replace:'Review and replace saved segment',private:'Confirm the booking reference and ticket number separately for this segment.',confirm:'Select an option',keep:'Keep current field',clear:'Explicitly clear field',empty:'Empty',review:'Confirm'},
 ja: {discarded:'未保存の入力を削除しました。前回の送信結果は未確認です。',difference:'この区間には保存済みの便があります。現在の旅程を保持します。相違点を確認して置換を選択できます。',replace:'照合して保存済みの区間を置換',private:'この区間の予約番号と航空券番号をそれぞれ確認してください。',confirm:'選択してください',keep:'現在の項目を保持',clear:'項目を明示的に削除',empty:'空欄',review:'確認'},
 ko: {discarded:'저장하지 않은 입력을 삭제했습니다. 이전 제출 결과는 여전히 미확인입니다.',difference:'이 방향의 저장된 구간이 있습니다. 현재 일정을 유지하며, 차이를 확인 후 교체를 선택할 수 있습니다.',replace:'확인 후 저장된 구간 교체',private:'이 구간의 예약 번호와 항공권 번호를 각각 확인하세요.',confirm:'선택하세요',keep:'현재 항목 유지',clear:'항목 명시적 삭제',empty:'빈칸',review:'확인'},
};

const tripCopy = {
  'zh-Hant': ['確定只需要單程', '登記中，待補', '再選', '尚未選取'],
  'zh-Hans': ['确定只需要单程', '登记中，待补', '再选', '尚未选取'],
  en: ['One-way trip only', 'Pending segment:', 'Add', 'Unselected'],
  ja: ['片道のみ', '登録中・未入力', '追加選択', '未選択'],
  ko: ['편도만 필요', '등록 중 · 미입력', '추가 선택', '미선택'],
};

const copyReferences = {
  'zh-Hant':'沿用去程訂位資料','zh-Hans':'沿用去程订位资料',en:'Copy outbound booking details',
  ja:'往路の予約情報を使用',ko:'가는 편 예약 정보 사용',
};

const airlines = {
  CI: ['中華航空', '中华航空', 'China Airlines', 'チャイナエアライン', '중화항공'],
  JX: ['星宇航空', '星宇航空', 'STARLUX Airlines', 'スターラックス航空', '스타룩스 항공'],
  BR: ['長榮航空', '长荣航空', 'EVA Air', 'エバー航空', '에바항공'],
  MH: ['馬來西亞航空', '马来西亚航空', 'Malaysia Airlines', 'マレーシア航空', '말레이시아 항공'],
  AK: ['亞洲航空', '亚洲航空', 'AirAsia', 'エアアジア', '에어아시아'],
  OD: ['峇迪航空', '峇迪航空', 'Batik Air', 'バティック・エア', '바틱 에어'],
};
function flightAirline(flight: string, locale: Locale) {
  const code = flightDesignator(flight)?.slice(0, 2) as keyof typeof airlines | undefined;
  return code ? airlines[code]?.[['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'].indexOf(locale)] : undefined;
}

function AirlineMark({flight,locale,showName=false}:{flight:string;locale:Locale;showName?:boolean}) {
  const name=flightAirline(flight,locale);
  if(!name)return <Plane size={18} aria-hidden="true" className="shrink-0 text-muted"/>;
  const code=flightDesignator(flight)!.slice(0,2);
  return <><Image unoptimized src={'/assets/airlines/'+code+'.png'} alt={showName?'':name} width={22} height={22} className="size-[22px] shrink-0 rounded bg-white"/>{showName&&name}</>;
}

function tripLabel(trip: NonNullable<Person['Journey']>, locale: Locale) {
  if (!trip.Legs.length) return flightExtraCopy[locale].unregistered;
  const direction = flightCopy[locale][trip.Legs[0].direction === 'out' ? 3 : 2];
  return <span className="grid min-w-0 gap-1 text-start tabular-nums">
    {trip.Legs.map(l=><span key={l.direction} className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      <span>{flightCopy[locale][l.direction==='out'?2:3]}</span>
      <AirlineMark flight={l.flight} locale={locale}/>
      <b className="wrap-anywhere">{flightAirline(l.flight,locale)?flightDesignator(l.flight):l.flight}</b>
      <span>{l.date} {l.time}</span>
    </span>)}
    {trip.Legs.length===1&&<span>{trip.OneWay ? tripCopy[locale][0] : tripCopy[locale][1] + ' ' + direction}</span>}
  </span>;
}

function JourneyDetails({trip,locale}:{trip?:NonNullable<Person['Journey']>;locale:Locale}) {
  if (!trip) return <p>{overseasCopy(locale).locked}</p>;
  if (!trip.Legs.length) return <p>{flightExtraCopy[locale].unregistered}</p>;
  return <div className="grid min-w-0 gap-2 text-sm">
    {trip.Legs.map(leg=><div className="min-w-0 wrap-anywhere" key={leg.direction}>
      <strong className="flex items-center gap-2"><AirlineMark flight={leg.flight} locale={locale}/><span>{flightCopy[locale][leg.direction==='out'?2:3]} · {leg.flight}</span></strong>
      <p>{[leg.route,leg.date,leg.time,leg.zone].filter(Boolean).join(' · ')}</p>
      {leg.bookingCode && <p>{flightCopy[locale][9]} · {leg.bookingCode}</p>}
      {leg.ticketNumber && <p>{flightCopy[locale][10]} · {leg.ticketNumber}</p>}
    </div>)}
    {trip.Legs.length===1 && <p>{trip.OneWay?tripCopy[locale][0]:tripCopy[locale][1]+' '+flightCopy[locale][trip.Legs[0].direction==='out'?3:2]}</p>}
  </div>;
}

function UnconfirmedCandidate({candidate,current,saved,locale,disabled,discardDisabled,choose,discard}:{candidate:GroupLeg;current?:GroupLeg;saved?:GroupLeg;locale:Locale;disabled:boolean;discardDisabled:boolean;choose:(leg:GroupLeg)=>void;discard:()=>void}) {
  const copy=flightCandidateCopy[locale];
  const exit=flightExitCopy[locale];
  const [decisions,setDecisions]=useState<{bookingCode?:string;ticketNumber?:string}>({});
  const requiresConfirmation=!!saved||!!current?.bookingCode||!!current?.ticketNumber;
  const fields=flightCopy[locale].slice(4);
  const ready=!requiresConfirmation||!!decisions.bookingCode&&!!decisions.ticketNumber;
  return <div className="reg-card grid gap-2 p-3 text-sm">
    <strong>{exit.candidate}</strong>
    <p>{saved?copy.difference:flightPendingCopy[locale].compareShared}</p>
    {saved&&<div><strong>{flightWorkflowCopy[locale].saved}</strong><p className="wrap-anywhere">{[saved.flight,saved.route,saved.date,saved.time,saved.zone].join(' · ')}</p></div>}
    <p className="wrap-anywhere">{[candidate.flight,candidate.route,candidate.date,candidate.time,candidate.zone].filter(Boolean).join(' · ')}</p>
    {requiresConfirmation&&<div className="grid gap-2">
      <p>{copy.private}</p>
      {(['bookingCode','ticketNumber'] as const).map((field,i)=><label key={field} className="grid gap-1">
        <span>{copy.review} · {fields[5+i]} · {current?.[field]||copy.empty}</span>
        <select aria-label={copy.review+' · '+fields[5+i]} disabled={disabled} className="min-h-11 rounded-xl border border-line bg-paper px-3 py-2"
          value={decisions[field]??''} onChange={e=>setDecisions(previous=>({...previous,[field]:e.target.value}))}>
          <option value="">{copy.confirm}</option><option value="keep">{copy.keep}</option><option value="clear">{copy.clear}</option>
        </select>
      </label>)}
    </div>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" isDisabled={disabled||!ready} onPress={()=>{
        const adopted={...current,...sharedLeg(candidate)};
        if(requiresConfirmation){
          adopted.bookingCode=decisions.bookingCode==='keep'?current?.bookingCode??'':'';
          adopted.ticketNumber=decisions.ticketNumber==='keep'?current?.ticketNumber??'':'';
        }
        choose(adopted);
      }}>{saved?copy.replace:exit.choose}</Button>
      <Button type="button" variant="ghost" isDisabled={discardDisabled} onPress={discard}>{exit.discard}</Button>
    </div>
  </div>;
}

function Flights({page, latest, person, locale, labels: t, busy, cancel, save, review, writeBlocked, retainUnconfirmed, reload, retry, resolveReview, notice, leaveGuardRef, draft, onDraft, exit}: Omit<FormProps,'save'> & {save:(journeys:JourneyWrite['Journeys'],draft:FlightDraft)=>void; writeBlocked:boolean; retainUnconfirmed:()=>void; person?: Person; review?: FlightReview; reload:()=>void; retry:()=>void; resolveReview:(action:'revise'|'discard')=>void; notice:string; leaveGuardRef:LeaveGuard; draft?:FlightDraft; onDraft:(draft?:FlightDraft)=>void; exit:()=>void}) {
  const [title, hint, out, back, ...fields] = flightCopy[locale];
  const extra = flightExtraCopy[locale];
  const c = overseasCopy(locale);
  const workflow = flightWorkflowCopy[locale];
  const blank = (direction: GroupLeg['direction']): GroupLeg => ({direction, flight:'', route:'', date:'', time:'', zone:''});
  const [selected, select] = useState<Person[]>(() => draft?.selected ?? (person ? [person] : []));
  const [originalRoster] = useState(page.People);
  const roster = [...originalRoster,...(latest??page).People.filter(p=>!originalRoster.some(prior=>prior.Entry===p.Entry))];
  const selectedEntry = (entry:string) => selected.some(p=>p.Entry===entry);
  const headingRef=useRef<HTMLHeadingElement>(null);
  const reviewRef=useRef<HTMLParagraphElement>(null);
  const reviewState=review?.state;
  useEffect(()=>{
    const target=reviewState ? reviewRef.current : headingRef.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView?.({block:'start'});
  },[reviewState]);
  const [legs, setLegs] = useState<GroupLeg[]>(() => draft?.legs ?? (person ? (person.Journey?.Legs.length ? person.Journey.Legs : [blank('out'), blank('back')]) : []));
  const [oneWay, setOneWay] = useState(draft?.oneWay ?? person?.Journey?.OneWay ?? false);
  const [hiddenLegs, setHiddenLegs] = useState<Partial<Record<GroupLeg['direction'],GroupLeg>>>(draft?.hiddenLegs ?? {});
  const [sharedLegs,setSharedLegs]=useState<DeferredLegs>(draft?.sharedLegs??{});
  const [needsReview,setNeedsReview]=useState(draft?.needsReview??false);
  const [batchReview,setBatchReview]=useState(draft?.batchReview);
  const [unconfirmedLegs,setUnconfirmedLegs]=useState(draft?.unconfirmedLegs??[]);
  const [feedback, setFeedback] = useState('');
  const [feedbackAttempt,setFeedbackAttempt]=useState(0);
  function reject(message:string){setFeedback(message);setFeedbackAttempt(n=>n+1);}
  const [invalidField,setInvalidField]=useState<{direction:GroupLeg['direction'];field:keyof GroupLeg}>();
  const feedbackRef=useRef<HTMLParagraphElement>(null);
  const memberListRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!(feedback||notice))return;
    feedbackRef.current?.focus({preventScroll:true});
    feedbackRef.current?.scrollIntoView?.({block:'start'});
  },[feedback,notice,feedbackAttempt]);
  const [collapsed, setCollapsed] = useState(false);
  const [single, pending, add, left] = tripCopy[locale];
  const existing = selected[0]?.Journey;
  function updateLeg(original:GroupLeg,next:GroupLeg){
    setFeedback('');
    setInvalidField(undefined);
    setLegs(legs.map(l=>l===original?next:l));
  }
  const changed = (leg: GroupLeg) => {
    const prior = existing?.Legs.find(l => l.direction === leg.direction) ?? blank(leg.direction);
    return (Object.keys(leg) as (keyof GroupLeg)[]).some(k => (leg[k] ?? '') !== (prior[k] ?? ''));
  };
  const dirty = oneWay !== (existing?.OneWay ?? false) || legs.some(changed) || Object.values(hiddenLegs).some(changed) || Object.keys(sharedLegs).length>0 || unconfirmedLegs.length>0;
  const reviewLocked=busy||!!review?.conflictUntil||!!latest&&(latest.Revision!==page.Revision||latest.ReadRevision!==page.ReadRevision);
  const canDiscardReview=review?.state==='blocked'||review?.state==='mixed';
  const discard = () => !dirty || window.confirm(t.party.discard);
  useEffect(()=>{
    leaveGuardRef.current=()=>{
      const deferred=Object.fromEntries(Object.entries(hiddenLegs).filter(([direction,leg])=>!legs.some(l=>l.direction===direction)&&changed(leg)));
      const current={selected,legs,oneWay,hiddenLegs:deferred,sharedLegs,needsReview,batchReview,unconfirmedLegs};
      onDraft(review ? sameFlightDraft(current,review.draft)?undefined:current : dirty || !person && selected.length ? current : undefined);
      return true;
    };
    return ()=>{leaveGuardRef.current=null;};
  });
  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);
  const changedTarget = selected.length > 0 && (!!latest && page.Revision !== latest.Revision || selected.some(person => {
    const row = (latest??page).People.find(p => p.Entry === person.Entry);
    return !row?.Journey || row.Journey.Revision !== person.Journey?.Revision ||
      row.Locked !== person.Locked || row.TicketProgress !== person.TicketProgress;
  }));
  const currentTrip=person?(latest??page).People.find(p=>p.Entry===person.Entry)?.Journey:undefined;
  const needsCandidateReview=unconfirmedLegs.length>0&&changedTarget;
  const mergedPreview=currentTrip&&(needsReview||needsCandidateReview)?rebaseEditedLegs(currentTrip,existing,legs,Object.values(hiddenLegs)):legs;
  const eligiblePeople = (latest ?? page).People.filter((p) => p.Journey);
  const unregistered = eligiblePeople.filter((p) => !p.Journey?.Legs.length && !selectedEntry(p.Entry));
  const additions = unregistered.slice(0, 50 - selected.length);
  const canBulkSelect = additions.length > 0 && !existing?.Legs.length && !legs.some((l) => l.ticketNumber || l.bookingCode);
  return (
    <form
      className="reg-card min-w-0 space-y-5 p-3 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || writeBlocked || changedTarget || needsReview || !selected.length || !legs.length) return;
        const journeys = selected.map(p => ({Entry:p.Entry, Revision:p.Journey!.Revision, Legs:legs, OneWay:legs.length === 1 && oneWay}));
        if (existing?.Legs.length && sameJourney(existing, journeys[0])) {reject(workflow.unchanged); return;}
        const bad=legs.find(l=>invalidFlightField(l));
        if(bad){
          const field=invalidFlightField(bad)!;
          setInvalidField({direction:bad.direction,field});
          reject((bad.direction==='out'?out:back)+' · '+(field==='zone'?flightRecoveryCopy[locale].invalidTime:flightPendingCopy[locale].field));
          return;
        }
        if (!validJourneyTimes(legs)) {setInvalidField({direction:'back',field:'date'});reject(flightRecoveryCopy[locale].invalidTime); return;}
        setInvalidField(undefined);
        if (!journeyRequestFits(location.hash.slice(1), page.Revision, {Expected:page.Revision, Operation:'00000000-0000-0000-0000-000000000000', Journeys:journeys})) {reject(workflow.tooLarge); return;}
        setFeedback('');setFeedbackAttempt(n=>n+1);
        // Only deferred, genuinely edited segments survive a successful submission.
        const unsent=Object.fromEntries(Object.entries(hiddenLegs).filter(([direction,leg])=>!legs.some(l=>l.direction===direction)&&changed(leg)));
        const submission={selected,legs,oneWay,hiddenLegs:unsent,sharedLegs,unconfirmedLegs};
        onDraft(submission);
        save(journeys,submission);
      }}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-24 flex items-center gap-2 text-lg font-bold">
            <Plane size={18} aria-hidden="true" />
            {person ? rosterName(person,roster,person.Basic.birthDate.slice(0,4)) + ' · ' + workflow.individual : workflow.batch}
          </h2>
          {!person && <span className="reg-pill reg-pill--muted">
            {extra.selectedCount} {selected.length} / 50
          </span>}
        </div>
        <p className="text-sm text-muted">{person ? title : hint}</p>
        {person && <div className="lg:hidden"><SectionDeadline labels={t} locale={locale} until={page.Expires} label={c.expires} closedLabel={c.locked}/></div>}
        {!person && <Button type="button" variant="ghost" isDisabled={busy} onPress={exit}><ArrowLeft size={16} aria-hidden="true"/>{memberWorkflowCopy[locale].back}</Button>}
      </div>

      {(feedback || notice) && <div className="reg-callout reg-callout--warning grid gap-2">
        <p ref={feedbackRef} tabIndex={-1} className="scroll-mt-24" role="status">{feedback || notice}</p>
        {!person&&(feedback===workflow.tooLarge||notice===workflow.tooLarge)&&<Button type="button" variant="secondary" onPress={()=>{
          setCollapsed(false);memberListRef.current?.focus({preventScroll:true});memberListRef.current?.scrollIntoView({block:'start'});
        }}>{extra.members}</Button>}
      </div>}
      {review && <section className="reg-callout reg-callout--warning grid gap-2">
        <p ref={reviewRef} tabIndex={-1} className="scroll-mt-24" role="status">{review.state==='pending' ? c.checkRoster : review.state==='retry' ? c.confirmRetry : review.state==='mixed' ? flightRecoveryCopy[locale].mixed : c.blocked}</p>
        {review.state==='pending' && <Button type="button" isDisabled={busy} onPress={reload}>{c.refresh}</Button>}
        {review.state==='retry' && <div className="flex flex-wrap gap-2">
          <Button type="button" isDisabled={busy || review.request.Expected!==page.Revision || !!latest&&latest.Revision!==page.Revision} onPress={retry}>{t.saveChanges}</Button>
          <Button type="button" variant="secondary" isDisabled={reviewLocked || review.request.Expected!==page.Revision} onPress={()=>resolveReview('revise')}>{flightRecoveryCopy[locale].revise}</Button>
        </div>}
        {review.conflictUntil && <><p>{flightPendingCopy[locale].wait}</p>{review.state!=='pending'&&<Button type="button" isDisabled={busy} onPress={reload}>{c.refresh}</Button>}</>}
        {review.request.Journeys.map(j=>{
          const current=(latest??page).People.find(p=>p.Entry===j.Entry);
          if(!writableJourney(current)||review.revokedEntries?.includes(j.Entry))return <p key={j.Entry}>{c.locked}</p>;
          const original=selected.find(p=>p.Entry===j.Entry);
          return <section key={j.Entry} className="reg-card space-y-2 p-3"><strong>{original?rosterName(original,roster):current?rosterName(current,roster):c.locked}</strong><div className="grid gap-2 sm:grid-cols-2"><div><p>{workflow.saved}</p><JourneyDetails trip={current?.Journey} locale={locale}/></div><div><p>{flightPendingCopy[locale].submitted}</p><JourneyDetails trip={j} locale={locale}/></div></div></section>;
        })}
        {review.state==='mixed' && <Button type="button" isDisabled={reviewLocked} onPress={()=>{
          const remaining=rebuildableMembers(review,page);
          if(!remaining.length)return;
          select(remaining);
          onDraft({selected:remaining,legs,oneWay,hiddenLegs,sharedLegs});
          resolveReview('revise');
        }}>{flightRecoveryCopy[locale].remaining}</Button>}
        {!person&&['blocked','mixed'].includes(review.state)&&availableUnconfirmedSegments(review,latest??page).length>0&&<Button type="button" variant="secondary"
          isDisabled={reviewLocked} onPress={retainUnconfirmed}>{flightExitCopy[locale].retain}</Button>}
        {['blocked','mixed'].includes(review.state)&&!review.conflictUntil&&<Button type="button" variant="secondary" isDisabled={busy} onPress={reload}>{c.refresh}</Button>}
      </section>}
      <div className={person?'space-y-4':'grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'}>
      {!person && <section ref={memberListRef} tabIndex={-1} className="scroll-mt-24 min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{extra.members}</h3>
          <div className="flex items-center gap-2">
            {!existing?.Legs.length && <small>{left} {unregistered.length}</small>}
            {canBulkSelect && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                isDisabled={busy || !!review}
                onPress={() => {
                  if (!selected.length) setLegs([blank('out'), blank('back')]);
                  select([...selected, ...additions]);
                }}
              >
                {additions.length === unregistered.length && !selected.length ? extra.selectUnregistered : add} {additions.length}
              </Button>
            )}
            {selected.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                isDisabled={busy || !!review}
                onPress={() => {
                  if (!discard()) return;
                  setOneWay(false);
                  setHiddenLegs({});
                  setCollapsed(false);
                  select([]);
                  setLegs([]);
                }}
              >
                {extra.clear}
              </Button>
            )}
          </div>
        </div>
        {selected.length > 0 && (
          <Button type="button" variant="secondary" className="w-full" aria-expanded={!collapsed}
            onPress={() => setCollapsed(!collapsed)}>
            {collapsed ? extra.expand : extra.collapse}
          </Button>
        )}
        <fieldset disabled={busy || !!review} hidden={collapsed} className={collapsed ? 'hidden' : 'grid gap-2.5'}>
          {eligiblePeople.map((p) => {
            const trip = p.Journey!;
            const checked = selectedEntry(p.Entry);
            const isDisabled =
              !checked &&
              (!!trip.Legs.length || selected.length >= 50 ||
                !!existing?.Legs.length ||
                (!!trip.Legs.length && !!selected.length) ||
                legs.some((l) => l.ticketNumber || l.bookingCode));
            return (
              <label
                key={p.Entry}
                className={
                  'flex items-center justify-between gap-3 rounded-xl border p-3 text-sm transition ' +
                  (checked
                    ? 'border-primary-solid bg-primary-soft/30'
                    : isDisabled
                      ? 'cursor-not-allowed border-line bg-paper/50 opacity-55'
                      : 'cursor-pointer border-line bg-paper hover:border-primary-solid/50')
                }
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary-solid"
                    checked={checked}
                    disabled={isDisabled}
                    onChange={() => {
                      if (checked && selected.length === 1) {
                        if (!discard()) return;
                        setOneWay(false);
                      }
                      if (!selected.length) {setLegs([blank('out'), blank('back')]); setHiddenLegs({});}
                      select(checked ? selected.filter(x=>x.Entry!==p.Entry) : [...selected,p]);
                      if (checked && selected.length === 1) {setLegs([]); setHiddenLegs({});}
                    }}
                  />
                  <span className="min-w-0 wrap-anywhere font-medium">{rosterName(p,roster,p.Basic.birthDate.slice(0,4))}</span>
                </span>
                <span className={'reg-pill min-w-0 max-w-[55%] wrap-anywhere ' + (trip.Legs.length===1&&!trip.OneWay?'reg-pill--warning':trip.Legs.length?'reg-pill--success':'reg-pill--muted')}>
                  {tripLabel(trip, locale)}
                </span>
              </label>
            );
          })}
        </fieldset>
      </section>}

      {person && (existing?.Legs.length || review || needsReview || Object.keys(sharedLegs).length || unconfirmedLegs.length) ? <div className="grid gap-2 sm:grid-cols-2"><div className="reg-inset p-3"><strong>{workflow.saved}</strong><JourneyDetails trip={(latest??page).People.find(p=>p.Entry===person.Entry)?.Journey} locale={locale}/></div><div className="reg-inset p-3"><strong>{workflow.draft}</strong><JourneyDetails trip={{...person.Journey!,Legs:mergedPreview,OneWay:needsReview||needsCandidateReview?currentTrip?.OneWay??oneWay:oneWay}} locale={locale}/></div></div> : null}
      {person&&(needsReview||unconfirmedLegs.length>0&&changedTarget)&&<section className="reg-callout reg-callout--warning grid gap-2">
        <p>{flightPendingCopy[locale].reviewPersonal}</p>
        <Button type="button" variant="secondary" isDisabled={busy || writeBlocked || !!latest && (latest.Revision!==page.Revision||latest.ReadRevision!==page.ReadRevision) || !page.People.some(p=>p.Entry===person.Entry&&p.Journey?.Entry===p.Entry&&validId(p.Journey.Revision)&&(!p.Journey.OneWay||!!batchReview)&&(!batchReview||unconfirmedLegs.length>0||p.Journey.Revision===batchReview.Revision&&sameJourney(p.Journey,batchReview)))} onPress={()=>{
          const row=page.People.find(p=>p.Entry===person.Entry);
          if(!row?.Journey||row.Journey.Entry!==row.Entry||!validId(row.Journey.Revision)||row.Journey.OneWay&&!batchReview||
            batchReview&&!unconfirmedLegs.length&&(row.Journey.Revision!==batchReview.Revision||!sameJourney(row.Journey,batchReview)))return;
          if(row.Journey.OneWay&&legs.some(own=>!row.Journey!.Legs.some(saved=>saved.direction===own.direction)&&hasLegInput(own))&&
            !window.confirm(flightPendingCopy[locale].oneWay))return;
          const merged=rebaseEditedLegs(row.Journey,existing,legs,Object.values(hiddenLegs));
          select([row]);setLegs(merged);setOneWay(row.Journey.OneWay);setNeedsReview(false);setBatchReview(undefined);
          setHiddenLegs(Object.fromEntries(Object.entries(hiddenLegs).filter(([direction])=>!merged.some(l=>l.direction===direction))));
        }}>{flightPendingCopy[locale].reviewVersion}</Button>
      </section>}
      {!!selected.length && (
        <div className="grid gap-4">
          {legs.length === 1 && !existing?.OneWay && <div className="space-y-2">
            {!existing?.Legs.length && <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={oneWay} disabled={busy || !!review&&!person} onChange={e=>{
                if(e.target.checked&&(Object.values(hiddenLegs).some(hasLegInput)||Object.keys(sharedLegs).length||unconfirmedLegs.length)&&!window.confirm(flightPendingCopy[locale].oneWay))return;
                setOneWay(e.target.checked);
                if(e.target.checked){setHiddenLegs({});setSharedLegs({});setUnconfirmedLegs([]);}
              }} />
              {single}
            </label>}
            {!oneWay && <p role="status">{pending} {legs[0].direction === 'out' ? back : out}</p>}
          </div>}
          {(['out', 'back'] as const).map((direction) => {
            const leg = legs.find((l) => l.direction === direction);
            const Icon = direction === 'out' ? PlaneTakeoff : PlaneLanding;
            const shared=sharedLegs[direction];
            const other=legs.find(l=>l.direction!==direction);
            const savedRoute=existing?.Legs.find(l=>l.direction===direction)?.route;
            const splitRoute=(!savedRoute||!!endpoints(savedRoute))&&(!leg?.route||!!endpoints(leg.route));
            const departure=leg && departureTime(leg);
            const copyFrom=leg&&direction==='back'&&person&&other&&other.direction==='out' ? other : undefined;
            const refs={
              ...(!leg?.bookingCode&&copyFrom?.bookingCode?{bookingCode:copyFrom.bookingCode}:{}),
              ...(!leg?.ticketNumber&&copyFrom?.ticketNumber?{ticketNumber:copyFrom.ticketNumber}:{}),
            };
            return (
              <fieldset key={direction} disabled={busy || !!review&&!person} className="reg-inset min-w-0 space-y-3 rounded-xl p-3 sm:p-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-base font-semibold">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary-solid"
                    checked={!!leg}
                    disabled={
                      needsCandidateReview || !!existing?.OneWay ||
                      !!existing?.Legs.some((l) => l.direction === direction) ||
                      (!!leg && legs.length === 1)
                    }
                    onChange={() => {
                      // Deferring a leg retains its draft. Confirm only when actually discarding it.
                      setOneWay(false);
                      if (leg) setHiddenLegs({...hiddenLegs,[direction]:leg});
                      setLegs(leg ? legs.filter(l => l !== leg) : [...legs, hiddenLegs[direction] ?? withRoute(blank(direction),reverseRoute(other))]);
                    }}
                  />
                  <Icon size={16} aria-hidden="true" />
                  <span>{direction === 'out' ? out : back}</span>
                </label>
                {!leg&&hiddenLegs[direction]&&hasLegInput(hiddenLegs[direction])&&<p role="status" className="text-sm text-muted">{workflow.deferred}</p>}
                {shared && <div className="reg-card grid gap-2 p-3 text-sm">
                  <strong>{flightRecoveryCopy[locale].shared}</strong>
                  <p>{flightPendingCopy[locale].compareShared}</p>
                  <p className="wrap-anywhere">{[shared.flight,shared.route,shared.date,shared.time,shared.zone].filter(Boolean).join(' · ')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" isDisabled={busy || changedTarget} onPress={()=>{
                      const adopted={...(leg??hiddenLegs[direction]),...shared};
                      if(leg)setLegs(legs.map(l=>l===leg?adopted:l));
                      else setHiddenLegs({...hiddenLegs,[direction]:adopted});
                      setSharedLegs(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key!==direction)));
                    }}>{flightRecoveryCopy[locale].useShared}</Button>
                    <Button type="button" variant="ghost" isDisabled={busy || changedTarget} onPress={()=>setSharedLegs(previous=>Object.fromEntries(Object.entries(previous).filter(([key])=>key!==direction)))}>{flightRecoveryCopy[locale].keepPersonal}</Button>
                  </div>
                </div>}
                {unconfirmedLegs.filter(l=>l.direction===direction).map(candidate=><UnconfirmedCandidate
                  key={JSON.stringify([candidate,currentTrip?.Revision,leg??hiddenLegs[direction]])} candidate={candidate}
                  current={leg??hiddenLegs[direction]} saved={currentTrip?.Legs.find(l=>l.direction===direction)} locale={locale}
                  disabled={busy||writeBlocked||changedTarget||needsReview||!!existing?.OneWay} discardDisabled={busy}
                  choose={adopted=>{
                    if(leg)setLegs(legs.map(l=>l===leg?adopted:l));
                    else setHiddenLegs({...hiddenLegs,[direction]:adopted});
                    setUnconfirmedLegs(previous=>previous.filter(l=>l.direction!==direction));
                  }}
                  discard={()=>setUnconfirmedLegs(previous=>previous.filter(l=>l!==candidate))}/>)}
                {leg && flightAirline(leg.flight,locale) && <span id={'airline-'+direction} className="ms-3 inline-flex items-center gap-2 align-middle text-sm text-muted"><AirlineMark flight={leg.flight} locale={locale} showName/></span>}
                {leg && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(['flight', 'route', 'date', 'time', 'zone', 'bookingCode', 'ticketNumber'] as const).map(
                      (key, i) =>
                        i >= 5 && !person ? null : key==='route'&&splitRoute ? (
                          <FlightRouteFields key={key} locale={locale} leg={leg} other={other} disabled={needsCandidateReview}
                            error={invalidField?.direction===direction&&invalidField.field===key?feedback:undefined}
                            change={route=>updateLeg(leg,withRoute(leg,route))}/>
                        ) : (
                          <label key={key} className={'grid min-w-0 content-start gap-1 text-sm ' + (['flight','route','zone'].includes(key) ? 'sm:col-span-2' : '')}>
                            <span className="font-medium">{fields[i]}</span>
                            <input
                              className="h-11 min-w-0 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm tabular-nums"
                              aria-label={fields[i]}
                              disabled={needsCandidateReview}
                              aria-invalid={invalidField?.direction===direction&&invalidField.field===key||undefined}
                              aria-describedby={invalidField?.direction===direction&&invalidField.field===key?'flight-error-'+direction:key==='flight' && flightAirline(leg.flight,locale) ? 'airline-'+direction : undefined}
                              type={key === 'date' ? 'date' : 'text'}
                              placeholder={key==='time'?'HH:mm':undefined}
                              pattern={key==='time'?'(?:[01][0-9]|2[0-3]):[0-5][0-9]':undefined}
                              list={key === 'zone' ? 'flight-zones' : undefined}
                              required={i < 5}
                              maxLength={key==='time'?5:key === 'zone' || i >= 5 ? 64 : 80}
                              value={leg[key] ?? ''}
                              onChange={(e) =>
                                {
                                  const base=key==='flight'&&!leg.flight&&!leg.route&&!savedRoute
                                    ? withRoute(leg,reverseRoute(other)):leg;
                                  updateLeg(leg,{...base,[key]:e.target.value});
                                }
                              }
                            />
                            {invalidField?.direction===direction&&invalidField.field===key&&<small id={'flight-error-'+direction} className="text-danger">{feedback}</small>}
                            {key === 'zone' && leg.date && leg.time && leg.zone && <small className="text-muted">{departure?.offset ?? flightRecoveryCopy[locale].invalidTime}</small>}
                          </label>
                        ),
                    )}
                    {!!Object.keys(refs).length&&<button type="button" disabled={needsCandidateReview}
                      className="min-h-11 text-start text-sm font-semibold underline underline-offset-4 sm:col-span-2"
                      onClick={()=>updateLeg(leg,{...leg,...refs})}>
                      {copyReferences[locale]} · {[refs.bookingCode&&fields[5],refs.ticketNumber&&fields[6]].filter(Boolean).join(' / ')}
                    </button>}
                  </div>
                )}
              </fieldset>
            );
          })}
          <datalist id="flight-zones">
            {Intl.supportedValuesOf('timeZone').map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        </div>
      )}

      {!person && !selected.length && <p className="reg-inset p-4 text-sm text-muted">{left}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line pt-4">
        <Button type="button" variant="ghost" isDisabled={busy || canDiscardReview && reviewLocked} onPress={() => {
          if (!discard()) return;
          onDraft(canDiscardReview ? undefined : review?.draft);
          if (canDiscardReview) resolveReview('discard');
          cancel();
        }}>
          {t.cancelEdit}
        </Button>
        {changedTarget && <p role="alert">{overseasCopy(locale).renewBlocked}</p>}
        <Button type="submit" isDisabled={busy || writeBlocked || changedTarget || needsReview || !selected.length}>
          {busy ? (
            <>
              <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              {t.savingChanges}
            </>
          ) : (
            `${t.saveChanges} · ${selected.length}`
          )}
        </Button>
      </div>
    </form>
  );
}

function Rooms({page, latest, person, locale, labels: t, busy, cancel, save, editing}: FormProps & {editing: boolean; person?:Person}) {
  const c = overseasCopy(locale);
  const people = page.People;
  const before = roomNumbers(people);
  const [choices, change] = useState(before);
  const [remaining, markRemaining] = useState<string[]>([]);
  const [selected, selectMembers] = useState<string[]>(() => {
    const adult=person && page.People.find(p=>p.Entry===(validId(person.Guardian)?person.Guardian:person.Entry));
    return adult && availableNewGuardian(adult,true,frozenRooms(page.People)) ? [adult.Entry] : [];
  });
  const [search, query] = useState('');
  const roster = (p: Page) => p.People.map(({Entry,Room,Locked,Guardian,CarePending,Adult,CareRequired}) =>
    [Entry,Room,Locked,Guardian,CarePending,Adult,CareRequired]);
  const stale = latest && (!latest.EditStay || page.Revision !== latest.Revision ||
    latest.ActivityUntil !== page.ActivityUntil || JSON.stringify(roster(page)) !== JSON.stringify(roster(latest)));
  const frozen = frozenRooms(people);
  const names = new Map(people.map(p => [p.Entry, rosterName(p, people)]));
  const list = (ids: string[]) => ids.map(id => names.get(id)).join('、');
  const current = new Map<number, string[]>();
  for (const p of people) {
    const n = before[p.Entry];
    if (!current.has(n)) current.set(n, []);
    current.get(n)!.push(p.Entry);
  }
  function summary(ids: string[], office: boolean, locked = false) {
    return ids.length ? <p key={ids[0]} className="reg-inset p-3 text-sm">
      {office ? c.office : c.group} · {list(ids)} ({ids.length}){locked && ' · ' + c.locked}
    </p> : null;
  }
  const held = new Set(people.filter(p => p.Locked || frozen.has(p.Room)).map(p => p.Entry));
  const fixed = [...current].map(([n,ids]) => summary(ids.filter(id => held.has(id)),n===0,true));
  if (!editing) return <section className={card}>
    <h2 className="text-lg font-bold">{c.group}</h2>
    <p className="text-sm text-muted">{t.room.preference}</p>
    {[...current].map(([n,ids]) => summary(ids.filter(id => !held.has(id)),n===0))}
    {fixed}
  </section>;

  const groups = partition(people, choices);
  // Partition follows roster order even when the user selects a group in reverse.
  const original = partition(people, before);
  const changed = JSON.stringify(groups.slice(1)) !== JSON.stringify(original.slice(1));
  function cancelRooms() {
    if (!changed || window.confirm(t.party.discard)) cancel();
  }
  const units = people.filter(p => availableNewGuardian(p,true,frozen)).map(p => ({
    person: p, ids: [p.Entry, ...people.filter(x => !x.CarePending && !x.Locked && x.Guardian === p.Entry).map(x => x.Entry)],
  }));
  const moving = units.filter(u => selected.includes(u.person.Entry)).flatMap(u => u.ids);
  function move(n: number) {
    if (busy || !selected.length) return;
    const next = {...choices};
    for (const id of moving) next[id] = n;
    // Commit singletons to office in the local draft too. A later move must
    // not accidentally reunite them with a newly created group.
    const office = partition(people,next)[0];
    markRemaining(office.filter(id => !!next[id] || remaining.includes(id)));
    for (const id of office) next[id] = 0;
    change(next);
    selectMembers([]);
  }
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
    <section className={card}>
      <h2 className="flex items-center gap-2 text-lg font-bold"><BedDouble size={16} aria-hidden="true" />{c.rooms}</h2>
      <p className="text-sm text-muted">{c.hint}</p>
      <button type="button" className="min-h-11 text-sm font-semibold underline lg:hidden" onClick={() =>
        document.getElementById('overseas-preview')?.focus()}>{c.preview}</button>
      <SearchInput label={c.search} clearLabel={c.clearSearch} value={search} onChange={query} />
      <div className="space-y-2 lg:max-h-[45vh] lg:overflow-y-auto">
        {units.filter(u => normalize(list(u.ids)).includes(normalize(search))).map(({person,ids}) =>
          <label key={person.Entry} className="reg-inset flex min-h-11 cursor-pointer items-start gap-3 p-3">
            <input className="mt-1 size-4 shrink-0 accent-primary-solid" type="checkbox" disabled={busy}
              checked={selected.includes(person.Entry)}
              onChange={e => selectMembers(e.target.checked ? [...selected,person.Entry] : selected.filter(id => id !== person.Entry))} />
            <span className="min-w-0 font-semibold">{list(ids)}
              <span className="block text-sm font-normal text-muted">{c.before} · {before[person.Entry] ? list(current.get(before[person.Entry])!) : c.office}</span>
            </span>
          </label>)}
      </div>
      {moving.length > 0 && <p role="status">{flightExtraCopy[locale].selectedCount} · {list(moving)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" isDisabled={busy || moving.length < 2}
          onPress={() => move(Math.max(...Object.values(choices),0)+1)}>{c.newGroup}</Button>
        <Button variant="outline" isDisabled={busy || !moving.length} onPress={() => move(0)}>{c.office}</Button>
      </div>
      {groups.length > 1 && <label className="font-semibold">{c.moveGroup}
        <select className={select} disabled={busy || !moving.length} value="" onChange={e => move(Number(e.target.value))}>
          <option value="" disabled>{c.choose}</option>
          {groups.slice(1).map(ids => <option key={ids[0]} value={choices[ids[0]]}>{list(ids)}</option>)}
        </select>
      </label>}
    </section>
    <section className={card}>
      <h2 tabIndex={-1} id="overseas-preview" className="scroll-mt-24 text-lg font-bold">{c.preview} · {people.length}</h2>
      <p className="text-sm text-muted">{t.room.preference}</p>
      {groups.map((ids,n) => summary(ids,n===0))}
      {fixed}
      {changed && remaining.length > 0 && <p role="status">{c.singleton} · {list(remaining)}</p>}
      <div className="flex flex-wrap gap-2">
        {stale && <p role="alert">{c.renewBlocked}</p>}
        <Button isDisabled={busy || !!stale || !changed || !!selected.length} onPress={() => save(groups)}>
          {busy ? t.savingChanges : t.saveChanges}
        </Button>
        <Button variant="ghost" isDisabled={busy} onPress={cancelRooms}>{t.cancelEdit}</Button>
      </div>
    </section>
  </div>;
}

function CareEditor({page, person, locale, labels: t, busy, cancel, save, review, reload}:
  FormProps & {person: Person; review?: Review; reload: () => void}) {
  const c = overseasCopy(locale);
  const release = canReleaseCare(person);
  const candidates = careCandidates(person, page);
  const [guardian, selectGuardian] = useState('');
  const [consent, agree] = useState(false);
  const unavailable = !canConfirmCare(person, page);
  const valid = !busy && !review && !unavailable && consent && (release || candidates.some(p => p.Entry === guardian));
  const currentGuardian = page.People.find(p => p.Entry === person.Guardian);
  const resolvesAdult = release && !validId(person.Guardian);
  function submit() {
    if (!valid) return;
    save({Entry: person.Entry, Guardian: release ? nilEntry : guardian, Operation: crypto.randomUUID(), Consent: true});
  }
  return <section className={card}>
    <h2 className="text-xl font-bold">{fullName(person)} · {careActionLabel(person, c)}</h2>
    {currentGuardian && <p>{c.careGuardian} · {rosterName(currentGuardian, page.People, currentGuardian.Basic.birthDate.slice(0, 4))}</p>}
    <p>{resolvesAdult ? c.careResolveAdultHint : release ? c.careReleaseHint : c.careHint}</p>
    {!release && <label className="text-sm font-semibold">
      {c.careAssign}
      <select className={select} value={guardian} disabled={busy || unavailable || !!review} onChange={e => {
        selectGuardian(e.target.value);
        agree(false);
      }}>
        <option value="">{c.choose}</option>
        {candidates.map(p => <option key={p.Entry} value={p.Entry}>{rosterName(p, page.People, p.Basic.birthDate.slice(0, 4))}</option>)}
      </select>
    </label>}
    {unavailable && <p role="status" className="text-sm text-muted">{c.careOffice}</p>}
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={consent} disabled={busy || unavailable || !!review || (!release && !guardian)} onChange={e => agree(e.target.checked)} />
      {resolvesAdult ? c.careResolveConsent : c.careConsent}
    </label>
    {review && <div role="status" className="reg-callout reg-callout--warning grid gap-2">
      <p>{review.kind === 'renew' ? c.renewBlocked : <>{c[review.kind]} {review.state === 'blocked' && c.blocked}</>}</p>
      {review.state === 'pending' && <Button isDisabled={busy} onPress={reload}>{busy ? t.loading : c.refresh}</Button>}
    </div>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" isDisabled={busy} onPress={cancel}>{t.cancelEdit}</Button>
      <Button isDisabled={!valid} onPress={submit}>{busy ? t.savingChanges : t.saveChanges}</Button>
    </div>
  </section>;
}

function EmergencyAction({person, page, labels: t, busy, open}: {person: Person; page: Page; labels: Labels; busy: boolean; open: () => void}) {
  const closed = useStayDeadline(page.BasicUntil);
  if (closed || !person.CanEditEmergency) return null;
  return <Button variant="secondary" isDisabled={busy} aria-label={`${t.party.edit} · ${fullName(person)} · ${t.emergency.title}`} onPress={open}>{t.emergency.title}</Button>;
}

function EmergencyEditor({page, person, locale, labels: t, busy, cancel, save, review, reload}:
  FormProps & {person: Person; review?: Review; reload: () => void}) {
  const c = overseasCopy(locale);
  const [contact, setContact] = useState<EmergencyContact>(person.Emergency);
  const [consent, setConsent] = useState(false);
  const [confirmed, confirm] = useState(false);
  const operation = useRef(crypto.randomUUID());
  const closed = useStayDeadline(page.BasicUntil);
  const value = emergencyValue(contact, person.Emergency.phone);
  const changed = !!value && (value.name !== person.Emergency.name || value.phone !== person.Emergency.phone);
  const disabled = busy || closed || !person.CanEditEmergency || !!review;
  const valid = !busy && !closed && person.CanEditEmergency && changed && consent && (!review || (review.state === 'retry' && confirmed));
  function submit() {
    if (!valid || !value) return;
    if (review?.kind === 'conflict') operation.current = crypto.randomUUID();
    confirm(false);
    save({Entry: person.Entry, Operation: operation.current, Consent: true, Emergency: value}, false, undefined, Date.parse(page.BasicUntil));
  }
  return <section className={card}>
    <h2 className="text-xl font-bold">{fullName(person)} · {t.emergency.title}</h2>
    <SectionDeadline labels={t} locale={locale} until={page.BasicUntil} label={t.due} />
    <EmergencyFields labels={t} value={contact} disabled={disabled} change={next => {
      setContact(next); setConsent(false); operation.current = crypto.randomUUID();
    }} />
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" disabled={disabled} checked={consent} onChange={e => setConsent(e.target.checked)} />{c.consent}
    </label>
    {review && <div role="status" className="reg-callout reg-callout--warning grid gap-2">
      <p>{review.kind === 'renew' ? c.renewBlocked : <>{c[review.kind]} {review.state === 'blocked' && c.blocked}</>}</p>
      {review.state === 'pending' && <Button isDisabled={busy} onPress={reload}>{c.refresh}</Button>}
      {review.state === 'retry' && <label><input type="checkbox" checked={confirmed} disabled={busy || closed} onChange={e => confirm(e.target.checked)} /> {c.confirmRetry}</label>}
    </div>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" isDisabled={busy} onPress={() => {if (!changed || window.confirm(t.party.discard)) cancel();}}>{t.cancelEdit}</Button>
      <Button isDisabled={!valid} onPress={submit}>{busy ? t.savingChanges : t.saveChanges}</Button>
    </div>
  </section>;
}

function PhotoEditor({page, person, locale, labels: t, busy, cancel, save, review, reload}:
  FormProps & {person: Person; review?: Review; reload: () => void}) {
  const c = overseasCopy(locale);
  const [image, select] = useState<string>();
  const [picking, pick] = useState(false);
  const [scanning, scan] = useState(false);
  const [consent, agree] = useState(false);
  const [confirmed, confirm] = useState(false);
  const operation = useRef(crypto.randomUUID());
  const until = person.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil;
  const closed = useStayDeadline(until);
  const disabled = busy || closed || !!review;
  const valid = !busy && !closed && !picking && !scanning && consent && image &&
    person.CanSupplementPhoto && validId(person.SupplementPassportVersion) &&
    (!review || (review.state === 'retry' && confirmed));
  function submit() {
    if (!valid) return;
    if (review?.kind === 'conflict') operation.current = crypto.randomUUID();
    confirm(false);
    save({Entry: person.Entry, Operation: operation.current, PassportVersion: person.SupplementPassportVersion,
      Consent: true}, false, image, Date.parse(until));
  }
  return <section className={card}>
    <h2 className="text-xl font-bold">{fullName(person)} · {photoCopy[locale][1]}</h2>
    <SectionDeadline labels={t} locale={locale} until={until} label={t.due} closedLabel={t.passportClosed} />
    <p>{photoCopy[locale][2]}</p>
    <PassportScan locale={locale} eventPhoto photoOnly disabled={disabled}
      photoActions={image && !busy && !picking ? <PhotoPreview locale={locale} subjectLabel={fullName(person)} imageBase64={image} origin="local" /> : undefined}
      onSelected={() => {
        if (disabled) return false;
        agree(false);
        confirm(false);
        return true;
      }} onPicking={pick} onBusy={scan} onPhoto={data => {
        select(data); agree(false); operation.current = crypto.randomUUID();
      }} />
    <p>{t.eventPassportConsent}</p>
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" disabled={disabled || !image} checked={consent} onChange={e => agree(e.target.checked)} />
      {c.consent} {photoCopy[locale][5]}
    </label>
    {review && <div role="status" className="reg-callout reg-callout--warning grid gap-2">
      <p>{review.kind === 'renew' ? c.renewBlocked : <>{c[review.kind]} {review.state === 'blocked' && c.blocked}</>}</p>
      {review.state === 'pending' && <Button isDisabled={busy} onPress={reload}>{busy ? t.loading : c.refresh}</Button>}
      {review.state === 'retry' && <label>
        <input type="checkbox" checked={confirmed} disabled={busy || closed} onChange={e => confirm(e.target.checked)} />{' '}{c.confirmRetry}
      </label>}
    </div>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="ghost" isDisabled={busy} onPress={cancel}>{t.cancelEdit}</Button>
      <Button isDisabled={!valid} onPress={submit}>{busy ? t.savingChanges : t.saveChanges}</Button>
    </div>
  </section>;
}

function Editor({
  page,
  person: p,
  section,
  leaveGuardRef,
  draft,
  onDraft,
  locale,
  labels: t,
  busy: submitting,
  review,
  reload,
  savingAgain = false,
  notice,
  cancel,
  save,
}: FormProps & {person: Person | null; notice: string; savingAgain?: boolean; review?: Review; reload: () => void; section:'basic'|'passport'|'add'|'combined'; leaveGuardRef:LeaveGuard; draft?:DetailsDraft; onDraft:(draft?:DetailsDraft)=>void}) {
  const passportOnly=section==='passport';
  const basicOnly=section==='basic';
  const busy = submitting || (!!review && (review.state !== 'retry' || review.kind === 'uncertain'));
  const [confirmed, confirm] = useState(false);
  const c = overseasCopy(locale);
  const [b, update] = useState(
    draft?.basic ?? p?.Basic ?? {registrationName: '', gender: '', mobile: '', birthDate: '', needs: ''},
  );
  const [emergency, contact] = useState<EmergencyContact>(draft?.emergency ?? p?.Emergency ?? {name: '', phone: ''});
  const [mobile, phone] = useState<PhoneDraft|undefined>(draft?.mobile);
  const normalizedContact = p && (passportOnly || p.TicketProgress) ? p.Emergency : emergencyValue(emergency, p?.Emergency.phone);
  const [first, setFirst] = useState(draft?.first ?? (p ? String(p.First) : ''));
  const [guardian, care] = useState(draft?.guardian ?? p?.Guardian ?? '');
  const until = p?.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil;
  const closed = useStayDeadline(until);
  const canEditPassport = (!p || !identityLocked(p)) && !closed && (p?.EditPassport ?? page.EditPassport ?? page.EditActivity);
  const [optionalPassport, toggle] = useState(draft?.optionalPassport ?? (passportOnly || !p && !canEditPassport));
  const expiredEdit = !!p && optionalPassport && !canEditPassport;
  const provide = !basicOnly && (optionalPassport || (!p && !canEditPassport));
  const [doc, passport] = useState<Passport>(draft?.doc ?? {});
  const minExpiry = page.MinimumPassportExpiry;
  const needsRenewal = passportNeedsRenewal(doc, minExpiry);
  const shortExpiry = !canEditPassport && needsRenewal;
  const [image, photo] = useState<string|undefined>(draft?.image);
  const [picking, pick] = useState(false);
  const [scanning, scan] = useState(false);
  const imageRequired = page.PhotoRequired && provide;
  const [consent, agree] = useState(draft?.consent ?? false);
  const operation = useRef<{key: string; id: string} | null>(null);
  const basicClosed = useStayDeadline(page.BasicUntil);
  const activityClosed = useStayDeadline(page.ActivityUntil);
  const locked = busy || (!!p && (identityLocked(p) || !page.EditBasic || basicClosed));
  const activity = busy || (!!p && (!(p.TicketProgress ? p.CanEditActivity === true : page.EditActivity) || activityClosed));
  const changedBasic = p && (normalizedContact?.name !== p.Emergency.name || normalizedContact.phone !== p.Emergency.phone ||
    b.registrationName !== p.Basic.registrationName || b.mobile !== p.Basic.mobile ||
    b.gender !== p.Basic.gender || b.birthDate !== p.Basic.birthDate);
  const changedActivity = p && (first !== String(p.First) || b.needs !== p.Basic.needs);
  const activityOnly = !!p?.TicketProgress && changedActivity && !changedBasic && !provide;
  const staleBasic = basicClosed && changedBasic;
  const staleActivity = activityClosed && changedActivity;
  const child = p ? requiresCare(p) || validId(p.Guardian) : minor(b.birthDate);
  const frozen = frozenRooms(page.People);
  const guardians = child ? page.People.filter(x => availableNewGuardian(x, page.EditStay && !activityClosed, frozen) || (p && x.Entry === guardian)) : [];
  const selectedGuardian = guardians.find(x => x.Entry === guardian);
  function guardianDestination(person: Person) {
    const name = rosterName(person, page.People, person.Basic.birthDate.slice(0, 4));
    const group = validId(person.Room)
      ? page.People.filter(other => other.Room === person.Room).map(other => rosterName(other, page.People)).join('、')
      : c.office;
    return name + ' · ' + group;
  }
  const changedAgeGroup = p && b.birthDate !== p.Basic.birthDate && validBirthday(b.birthDate) &&
    minor(b.birthDate) !== requiresCare(p);
  const [distinct, verify] = useState(draft?.distinct ?? '');
  const enteringName = useRef(false);
  const [scanKey, resetScan] = useState(0);
  function identity(field: 'registrationName' | 'birthDate' | 'gender', value: string) {
    const prior = b[field].trim();
    if (!p && prior !== value.trim()) {
      const initialName = field === 'registrationName' && enteringName.current && value.trim();
      if (prior && !initialName && (picking || scanning || image || Object.values(doc).some(Boolean))) {
        if (!window.confirm(t.discardPassport)) return;
        // Remount to abort the previous person's file preparation and pending OCR.
        resetScan(key => key + 1);
        pick(false);
        photo(undefined);
        passport({});
      }
      agree(false);
      verify('');
      confirm(false);
    }
    update({...b, [field]: value});
  }
  const same = page.People.find(
    (x) =>
      x.Entry !== p?.Entry &&
      b.birthDate &&
      x.Basic.birthDate === b.birthDate &&
      fullName(x).normalize('NFKC').toLowerCase() ===
        b.registrationName.trim().normalize('NFKC').toLowerCase(),
  );
  const staleDraft = !!draft && (p && validId(draft.personRevision) ? draft.personRevision!==p.Revision : draft.Expected!==page.Revision);
  const valid =
    !staleDraft &&
    (!review || (review.state === 'retry' && confirmed)) &&
    (!p || changedBasic || changedActivity || provide) && (!passportOnly || canEditPassport) &&
    !staleBasic && !staleActivity && !expiredEdit &&
    (passportOnly || activityOnly || ((!same || distinct === same.Entry) &&
      validRegistrationName(b.registrationName, p?.Basic.registrationName) && validBirthday(b.birthDate) &&
      b.mobile && b.gender && normalizedContact && (p || !child || !!selectedGuardian))) &&
    first &&
    (!provide || completePassportInput(doc)) && !shortExpiry &&
    (!imageRequired || !!image) && !picking && !scanning &&
    consent;
  function firstIssue() {
    if(staleDraft)return {label:c.renewBlocked};
    const copy = saveCopy[locale];
    if (staleBasic) return {label:c.discardBasic, field:'[data-discard-basic]'};
    if (staleActivity) return {label:c.discardActivity, field:'[data-discard-activity]'};
    if (expiredEdit) return {label:c.discardPassport, field:'[data-discard-passport]'};
    if (picking || scanning) return {label:copy.scan};
    if (p && !changedBasic && !changedActivity && !provide)
      return {label:locked && activity && !canEditPassport ? c.locked : copy.unchanged};
    if (passportOnly) {
      if (!canEditPassport) return {label:c.locked};
      if (!completePassportInput(doc)) return {label:t.passportTitle,field:'[data-document]'};
      if (imageRequired && !image) return {label:photoCopy[locale][3],field:'[data-photo]'};
      return !consent ? {label:c.consent,field:'[data-consent]'} : undefined;
    }
    if (activityOnly) return !consent ? {label:c.consent, field:'[data-consent]'} : undefined;
    if (same && distinct !== same.Entry) return {label:c.distinct, field:'[data-distinct]'};
    if (!validRegistrationName(b.registrationName, p?.Basic.registrationName)) return {label:t.profileFields.name, field:'[data-name]'};
    if (!validBirthday(b.birthDate)) return {label:t.profileFields.birthday, field:'[data-birthday]'};
    if (!b.gender) return {label:t.profileFields.gender, field:'[data-gender]'};
    if (!b.mobile) return {label:t.profileFields.phone, field:'[data-mobile] input[type=tel]'};
    if (!p && child && !selectedGuardian) return {label:c.guardian, field:'[data-guardian]'};
    if (!normalizedContact) return {label:t.emergency.title, field:'[data-emergency]'};
    if (!first) return {label:c.first, field:'[data-first]'};
    if (provide && !completePassportInput(doc)) return {label:t.passportTitle, field:'[data-document]'};
    if (shortExpiry) return {label:t.passportExpiry, field:'[data-document] [role=spinbutton]'};
    if (imageRequired && !image) return page.PhotoEnabled
      ? {label:photoCopy[locale][3], field:'[data-photo]'} : {label:t.photoUnavailable};
    if (!consent) return {label:c.consent, field:'[data-consent]'};
  }
  const issue = valid || (review && (review.state !== 'retry' || !confirmed)) ? undefined : firstIssue();
  function submit(again: boolean) {
    if (!valid) return;
    const travel = provide ? passportWire(doc) : undefined;
    const data = activityOnly ? {Entry:p?.Entry, Consent:consent, First:first === 'true', Needs:b.needs} : {
      Entry: p?.Entry,
      Basic: b,
      Emergency: normalizedContact,
      Consent: consent,
      First: first === 'true',
      Guardian: p ? p.Guardian || undefined : child ? guardian : undefined,
      Passport: travel
        ? {
            ...(travel.passportNameBlank ? {NameBlank: travel.passportNameBlank} : {}),
            Family: travel.passportFamilyName,
            Given: travel.passportGivenName,
            ...(travel.passportAlias && {PassportAlias: travel.passportAlias}),
            Nationality: travel.nationality,
            IssuingCountry: travel.issuingCountry,
            Number: travel.passportNumber,
            Expiry: travel.passportExpiry,
          }
        : undefined,
    };
    const key = JSON.stringify({data, image});
    confirm(false);
    if (review?.kind === 'conflict' || operation.current?.key !== key) operation.current = {key, id: crypto.randomUUID()};
    const needsOpenPassport = p ? provide : !provide || needsRenewal;
    const writeUntil = Math.min(
      changedBasic ? Date.parse(page.BasicUntil) : Infinity,
      changedActivity || (!p && validId(selectedGuardian?.Room)) ? Date.parse(page.ActivityUntil) : Infinity,
      needsOpenPassport ? Date.parse(until) : Infinity,
    );
    save({...data, Operation: operation.current.id}, again, provide ? image : undefined, writeUntil);
  }
  const heading = useRef<HTMLHeadingElement>(null);
  const nextPerson = !p && notice === c.saved;
  const focusHeading = !!p || nextPerson;
  useEffect(() => {
    if (!focusHeading) return;
    heading.current?.focus({preventScroll: true});
    heading.current?.scrollIntoView?.({block: 'start'});
  }, [focusHeading]);
  function choosePassport(fill: boolean) {
    if (fill === provide) return;
    if (!fill && (image || Object.values(doc).some(Boolean)) && !window.confirm(t.discardPassport)) return;
    toggle(fill);
    photo(undefined);
    passport({});
  }
  function hasUnsaved() {
    const changed = p ? changedBasic || changedActivity || guardian !== (p.Guardian ?? '')
      : Object.values(b).some(Boolean) || first || guardian || emergency.name || emergency.phone;
    const unsaved = changed || consent || picking || scanning || image || Object.values(doc).some(Boolean) ||
      (section==='combined' && optionalPassport) || (!p && optionalPassport && canEditPassport) || (!p && (mobile?.raw || emergency.draft?.raw));
    return !!unsaved;
  }
  function canLeave(){return !hasUnsaved()||window.confirm(t.party.discard);}
  useEffect(()=>{
    leaveGuardRef.current=()=>{
      if(section==='combined')return canLeave();
      if(picking||scanning)return false;
      onDraft(hasUnsaved()?{Expected:draft?.Expected??page.Revision,personRevision:draft?.personRevision??p?.Revision,basic:b,emergency,mobile,first,guardian,optionalPassport,doc,image,consent,distinct}:undefined);
      return true;
    };
    return ()=>{leaveGuardRef.current=null;};
  });
  function cancelEdit() {if (canLeave()) cancel();}
  return (
    <section className={card} onMouseDown={e => {
      // WebKit can move the next control between press and click when the international phone hint collapses.
      if (e.button !== 0 || !document.activeElement?.matches('[data-international="true"] input[type="tel"]')) return;
      const target = e.target as Element;
      if (target.closest('button') || target.closest('label')?.querySelector('input[type=radio], input[type=checkbox]'))
        e.preventDefault();
    }}>
      <div className="flex items-center gap-2.5 border-b border-line pb-3">
        <span className="reg-sec-icon"><UserRound size={16} aria-hidden="true" /></span>
        <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 text-xl font-bold">{p ? rosterName(p,page.People,p.Basic.birthDate.slice(0,4)) : c.add}</h2>
        {nextPerson && <span role="status" className="reg-pill reg-pill--primary">{notice}</span>}
      </div>
      {draft && !staleDraft && <p role="status" className="reg-callout reg-callout--info">{memberWorkflowCopy[locale].draft}</p>}
      {staleDraft && <p role="alert" className="reg-callout reg-callout--warning">{c.renewBlocked}</p>}
      {section!=='combined' && !passportOnly && <div className="grid gap-1 lg:hidden"><SectionDeadline labels={t} locale={locale} until={page.BasicUntil} label={c.basic} closedLabel={c.locked}/><SectionDeadline labels={t} locale={locale} until={page.ActivityUntil} label={t.annualDates.survey} closedLabel={c.locked}/></div>}
      {!p && (basicClosed || activityClosed || !page.EditBasic || !page.EditActivity || !canEditPassport) && <p className="reg-callout reg-callout--warning">{c.late}</p>}
      {!passportOnly && <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div data-name className="contents" onFocus={() => { enteringName.current = !b.registrationName.trim(); }}
          onBlur={() => { enteringName.current = false; }}>
          <NameFields labels={t} disabled={locked} original={p?.Basic.registrationName}
            value={b.registrationName} change={name => identity('registrationName', name)} />
        </div>
        <div className="contents" data-birthday><RegistrationDate
          labels={t}
          label={t.profileFields.birthday}
          value={b.birthDate}
          invalid={!validBirthday(b.birthDate)}
          disabled={locked}
          onChange={date => identity('birthDate', date)}
        /></div>
        {(changedAgeGroup || p?.CareReview) && <p role="status" className="text-sm text-muted">{t.careReview}</p>}
        <label className="text-sm font-semibold text-muted">
          {t.profileFields.gender}
          <select data-gender
            className={select}
            value={b.gender}
            disabled={locked}
            onChange={e => identity('gender', e.target.value)}
          >
            <option value="">{c.choose}</option>
            <option value="prefer_not_to_say">{t.privateGender}</option>
            <option value="male">{t.male}</option>
            <option value="female">{t.female}</option>
            <option value="other">{t.otherGender}</option>
          </select>
        </label>
        <div data-mobile className="sm:col-span-2">
          <RegistrationPhone
            labels={t}
            draft={mobile}
            value={b.mobile}
            disabled={locked}
            change={(d, mobile) => {
              phone(d);
              update({...b, mobile});
            }}
          />
        </div>
        {child && !p && !guardians.length ? (
          <p data-guardian tabIndex={-1} role="alert" className="reg-callout reg-callout--warning sm:col-span-2">{c.cancelGuardian}</p>
        ) : child && (
          <label data-guardian className="reg-inset p-3.5 text-sm font-semibold text-muted sm:col-span-2">
            {c.guardian}
            <select
              className={select}
              value={guardian}
              disabled={busy || !!p}
              onChange={(e) => care(e.target.value)}
            >
              <option value="">{c.choose}</option>
              {guardians.map((x) => (
                <option key={x.Entry} value={x.Entry}>{guardianDestination(x)}</option>
              ))}
            </select>
            {selectedGuardian && (
              <span aria-hidden="true" className="mt-2 block wrap-anywhere text-ink">
                {guardianDestination(selectedGuardian)}
              </span>
            )}
          </label>
        )}
      </div>
      <h3 className="flex items-center gap-2.5 border-t border-line pt-4 text-base font-bold">
        <span className="reg-sec-icon"><Phone size={16} aria-hidden="true" /></span>
        <span>{t.emergency.title}</span>
      </h3>
      {!p && !emergency.name && !emergency.phone && !emergency.draft?.raw && page.People.length > 0 && (
        <label>
          {c.copy}
          <select
            className={select}
            disabled={busy}
            value=""
            onChange={(e) => {
              const from = page.People.find((x) => x.Entry === e.target.value);
              if (from) contact({...from.Emergency});
            }}
          >
            <option value="">{c.choose}</option>
            {page.People.map((x) => (
              <option key={x.Entry} value={x.Entry}>
                {fullName(x)} · {x.Emergency.name} · …{x.Emergency.phone.slice(-4)}
              </option>
            ))}
          </select>
        </label>
      )}
      <EmergencyFields labels={t} disabled={locked || !!p?.TicketProgress} value={emergency} change={contact} />
      <label data-first>
        {c.first}
        <select
          className={select}
          disabled={activity}
          value={first}
          onChange={(e) => setFirst(e.target.value)}
        >
          <option value="">{c.choose}</option>
          <option value="true">{c.yes}</option>
          <option value="false">{c.no}</option>
        </select>
      </label>
      <label>
        {c.needs}
        <textarea
          className={select}
          maxLength={500}
          disabled={activity}
          value={b.needs}
          onChange={(e) => update({...b, needs: e.target.value})}
        />
      </label>
      </>}
      {!basicOnly && <>
      <h3 className="flex items-center gap-2.5 border-t border-line pt-4 text-base font-bold">
        <span className="reg-sec-icon"><IdCard size={16} aria-hidden="true" /></span>
        <PassportStatus person={p} until={until} labels={t} />
      </h3>
      {canEditPassport && <SectionDeadline labels={t} locale={locale} until={until} label={t.due} />}
      {p && staleBasic && <div data-discard-basic role="alert">
        <p>{t.expiredBasic}</p>
        <Button variant="outline" isDisabled={busy} onPress={() => {
          update({...p.Basic, needs: b.needs});
          phone(undefined);
          contact(p.Emergency);
          verify('');
          confirm(false);
        }}>{c.discardBasic}</Button>
      </div>}
      {p && staleActivity && <div data-discard-activity role="alert">
        <p>{t.annualDates.survey} · {t.closed}</p>
        <Button variant="outline" isDisabled={busy} onPress={() => {
          update({...b, needs: p.Basic.needs});
          setFirst(String(p.First));
          confirm(false);
        }}>{c.discardActivity}</Button>
      </div>}
      {expiredEdit && <div data-discard-passport role="alert">
        <p>{t.passportClosed}</p>
        <Button variant="outline" isDisabled={busy} onPress={() => {
          if (!window.confirm(t.discardPassport)) return;
          toggle(false);
          photo(undefined);
          passport({});
          pick(false);
          scan(false);
          operation.current = null;
          confirm(false);
        }}>{c.discardPassport}</Button>
      </div>}
      {!p && canEditPassport && <Choices question={{
        title:t.passportTitle,disabled:busy || picking || scanning,value:provide?'fill':'later',
        items:[{id:'fill',label:t.fillPassport},{id:'later',label:t.deferPassport}],
        change: id => choosePassport(id === 'fill'),
      }}/>}
      {passportOnly && <p className="text-sm text-muted">{memberWorkflowCopy[locale].replacePassport}</p>}
      {p && canEditPassport && !passportOnly && (
        <label>
          <input
            type="checkbox"
            disabled={busy || picking || scanning}
            checked={provide}
            onChange={(e) => choosePassport(e.target.checked)}
          />{' '}
          {c.passport}
        </label>
      )}
      <PassportValidation>
      {provide && <div className="contents" data-document><PassportFields minimumExpiry={minExpiry} renewalBlocked={shortExpiry} labels={t} locale={locale} value={doc} change={passport} disabled={busy || expiredEdit} /></div>}
      {shortExpiry && <p role="alert">{c.minExpiry.replace('{date}', minExpiry ?? '')}</p>}
      {!provide && !p && page.PhotoRequired && !image && <p role="status">{memberPhotoCopy[locale].deferred}</p>}
      {imageRequired && !page.PhotoEnabled && <p role="alert">{!p && canEditPassport ? t.photoUnavailable : t.profileFailed}</p>}
      {page.PhotoEnabled && provide && (
        <div data-photo>
          {imageRequired && !image && <p role="status">{photoCopy[locale][3]}</p>}
          <PassportScan key={scanKey} locale={locale} eventPhoto value={doc}
            scope={{Group: location.hash.slice(1), Expected: page.Revision, Entry: p?.Entry}} onBehalf scanConsent={consent}
            photoActions={image && !busy && !picking && !expiredEdit ?
              <PhotoPreview locale={locale} subjectLabel={b.registrationName.trim() || (p ? fullName(p) : undefined)} imageBase64={image} origin="local" /> : undefined}
            disabled={busy || expiredEdit} onSelected={() => !busy && !expiredEdit}
            onRemoveFields={passport}
            onPicking={pick} onBusy={scan} onPhoto={(data, recognized) => {
              photo(data);
              if (recognized) passport(current => ({...current, ...recognized}));
            }} />
        </div>
      )}
      </PassportValidation>
      </>}
      <p>{t.eventPassportConsent}</p>
      <label data-consent>
        <input type="checkbox" disabled={busy} checked={consent} onChange={(e) => agree(e.target.checked)} />{' '}
        {c.consent}
      </label>
      {!passportOnly && same && (
        <label data-distinct>
          {c.duplicate}
          <input
            type="checkbox"
            disabled={busy}
            checked={distinct === same.Entry}
            onChange={(e) => verify(e.target.checked ? same.Entry : '')}
          />{' '}
          {c.distinct}
        </label>
      )}
      {review && (
        <div role="status" className="reg-callout reg-callout--warning grid gap-2">
          {review.kind === 'renew' ? <p>{c.renewBlocked}</p> : <p>{c[review.kind]} {review.state === 'blocked' && c.blocked}
            {review.state === 'pending' && !submitting && c.reloadRoster}
          </p>}
          {review.state === 'pending' && (
            <Button isDisabled={submitting} onPress={reload}>{submitting ? t.loading : c.refresh}</Button>
          )}
          {review.state === 'retry' && (
            <label>
              <input type="checkbox" checked={confirmed} disabled={submitting} onChange={e => confirm(e.target.checked)} />{' '}
              {c.confirmRetry}
            </label>
          )}
        </div>
      )}
      {notice && !nextPerson && <p role="alert" className="reg-callout reg-callout--warning">{notice}</p>}
      {!submitting && issue && <OverseasSaveHint locale={locale} issue={issue} />}
      <div className="reg-card-footer -mx-5 -mb-5 mt-2 sm:-mx-7 sm:-mb-7">
        <Button variant="ghost" isDisabled={submitting} onPress={cancelEdit}>
          {t.cancelEdit}
        </Button>
        <div className="flex flex-wrap gap-2">
          {!p && (
            <Button variant="outline" isDisabled={submitting || !valid} onPress={() => submit(true)}>
              {submitting && savingAgain ? (
                <>
                  <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                  {t.savingChanges}
                </>
              ) : (
                c.again
              )}
            </Button>
          )}
          <Button isDisabled={submitting || !valid} onPress={() => submit(false)}>
            {submitting && !savingAgain ? (
              <>
                <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                {t.savingChanges}
              </>
            ) : (
              t.saveChanges
            )}
          </Button>
        </div>
      </div>
    </section>
  );
}

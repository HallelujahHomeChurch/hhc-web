import {onlyPassportPhotoMissing, needsPassportRenewal, photoSupplementReason} from './passportIssues';
import {createPortal} from 'react-dom';
import {AnnualTickets, TicketFeedback} from './AnnualTickets';
import {ArrowRight} from 'lucide-react';
import {LoadingBlock} from '@/components/ui/ContentLoading';
import {useReportCounts} from './FamilyProgress';
import {DirectoryCheck, RegistrationMasked} from './RegistrationControls';
import {EmergencyBatch} from './EmergencyBatch';
import {Button} from '@hallelujahhomechurch/ui';
import {useContext, useEffect, useEffectEvent, useId, useState, useCallback, useLayoutEffect, useRef} from 'react';
import {guestPolicy, possibleGuests} from './GuestPolicy';
import {EditScope} from './RegistrationField';
import type {
  RegistrationWindowMember,
  RegistrationStayResult,
  createRegistrationWindowsClient,
} from '@hallelujahhomechurch/operations-client';
import {validId, self, type Auth} from './annual';
import {annualRequest} from './annualTransport';
import type {Household} from './Stay';
import type {Labels} from './PassportFields';
import {ParticipantCard, type ReceiptSection, type Task} from './ParticipantCard';
import {eventSnapshot, officeBooking, type Person, type Snapshot} from './participantChanges';
import {formatDeadlineDate} from './deadlineDate';
import {roomSectionId} from './PersonalRoom';
import {deadlinePassed, useDeadlineUpdates} from './stayDeadline';

export type ParticipantRead =
  | {scope: string; status: 'loading' | 'failed'}
  | {scope: string; status: 'ready'; bySubject: Map<string, Pick<Snapshot, "name" | "kind">>};
export function nameScope(entryId: string, members: Person[], resume: number) {
  return JSON.stringify([entryId, resume, members.map((p) => [p.subjectId, p.agentVersion, p.state, p.ticketProgress])]);
}
export type AnnualPeopleProps = {
  reportKey?:string;
  locale: import('@/i18n/locales').Locale;
  resume: number;
  members: Person[];
  row: RegistrationWindowMember;
  entryId: string;
  auth: Auth;
  labels: Labels;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  refresh: () => void;
  masked?: boolean;
  peer?:import('./peer').Peer;
  originalApplicant?:string;
  peerCheck?:number;
  peerOrder?:import('./peer').SharedOrder;
  reportCancel?:import('./household').FamilyAccess['report'];
  delegated?: boolean;
  compactFamily?: boolean;
  headerTarget?: HTMLDivElement | null;
  invitationOnly?: boolean;
  canCancelAll?: boolean;
  household?: Household;
  stayStatus?: RegistrationStayResult;
  stayReceipt?: RegistrationWindowMember['receipt'];
  onAppend?: () => void;
  namesAttempt?: number;
  onPeople?: (read: ParticipantRead) => void;
};

// Only mounted cards can receive a task. Never infer the target from DOM order.
function createTaskRegistry() {
  const handlers = new Map<string, (task: Task) => void>();
  return {
    register(subject: string, handler: (task: Task) => void) {
      handlers.set(subject, handler);
      return () => { handlers.delete(subject); };
    },
    open(subject: string, task: Task) {
      handlers.get(subject)?.(task);
    },
  };
}

export function AnnualPeople(props: AnnualPeopleProps) {
  const {
    row: {eventId},
    auth,
    labels: t,
    entryId,
    peer,peerOrder,
    members,
    onPeople,
    resume,
  } = props;
  const hidden = useContext(RegistrationMasked);
  const foregroundCheck = useContext(DirectoryCheck);
  const check = peer ? props.peerCheck : props.invitationOnly ? 0 : foregroundCheck;
  const keys = members.map((p) => p.subjectId).join(',');
  const activeKeys = members
    .filter((p) => p.state === 'active')
    .map((p) => p.subjectId)
    .join(',');
  const permissions = nameScope(entryId, members, resume);
  const [checkedOrder,checked]=useState(peerOrder);
  const [reloading, setReloading] = useState(false);
  const [lastScope, setLastScope] = useState(permissions);
  const [people, setPeople] = useState<Snapshot[]>();
  const [attempt, retry] = useState(0);
  const [failedScope, setFailedScope] = useState<{permissions:string; attempt:number}>();
  const blocked = failedScope?.permissions === permissions;
  const failed = blocked && failedScope.attempt === attempt;
  const [ticketStates, setTicketStates] = useState<Record<string, string>>({});
  const [ticketEnds, setTicketEnds] = useState<Record<string,string|undefined>>({});
  const onTicket = useCallback(
    (subjectId: string, state: string, until?:string) => {
      setTicketStates((old) => ({...old, [subjectId]: state}));
      setTicketEnds(old=>old[subjectId]===until?old:{...old,[subjectId]:until});
    },
    [],
  );
  const scope = useContext(EditScope);
  const emergencyUntil = (p: Snapshot) => p.basicUntil ?? props.row.basicUntil;
  const contactCandidates = (people ?? []).filter(p => p.canEditEmergency && !p.emergencyContact &&
    members.some(member => member.subjectId === p.subjectId && member.state === 'active' && (!peer || member.joint)));
  useDeadlineUpdates([...contactCandidates.map(emergencyUntil), ...(people ?? []).map(p => p.passportUntil)]);
  const pendingContacts = new Set(contactCandidates.filter(p => {
    const until = emergencyUntil(p);
    return until === undefined || !deadlinePassed(Date.parse(until));
  }).map(p => p.subjectId));
  // The card knows the individual's effective deadline and whether its editor can open.
  const [activities, setActivities] = useState<Record<string, string>>({});
  const onActivity = useCallback((id: string, until: string) => {
    setActivities(old => ({...old, [id]: until}));
    return () => setActivities(old => {
      const remaining = {...old};
      delete remaining[id];
      return remaining;
    });
  }, []);
  const canConfirm = (p: Person) => !peer && p.contactPending && validId(p.agentVersion);
  const deadlinePrefix = useId();
  const pendingTasks = members.flatMap((p) => {
    const person = people?.find(item => item.subjectId === p.subjectId);
    if (p.state !== 'active' || !person) return [];
    const actions: {target: Task; label: string; until?: string}[] = [];
    if (pendingContacts.has(p.subjectId)) actions.push({target: 'emergency', label: t.party.fill + ' · ' + t.emergency.title, until: emergencyUntil(person)});
    if (canConfirm(p)) actions.push({target: 'contact', label: t.party.pendingContact});
    const state = person.passportStatus === 'missing' && person.passportUntil && deadlinePassed(Date.parse(person.passportUntil))
      ? 'overdue' : person.passportStatus ?? ticketStates[p.subjectId];
    if ((!peer || p.joint) && (person.passportStatus || ((officeBooking(p) || person.passportMode === 'event') && p.ticketChange !== 'pending')) && (state === 'missing' || state === 'overdue' || state === 'returned')) {
      const photoOnly = onlyPassportPhotoMissing(person.passportMissing);
      const label = state === 'overdue' ? [t.passportOverdue, photoOnly && t.passportPhotoPending].filter(Boolean).join(' · ') :
        state === 'returned' ? t.party.returned : photoOnly ? t.passportPhotoPending : needsPassportRenewal(person.passportMissing) ? t.passportRenewalPending :
          t.passportTitle + ' · ' + t.party.missingDocument;
      const actionablePhoto = person.canSupplementPhoto && validId(person.supplementPassportVersion);
      actions.push({target: 'ticket', label: photoOnly && !actionablePhoto ?
        label + ' · ' + photoSupplementReason(t, person.photoSupplementBlockedReason, state === 'overdue') : label,
        until: person.passportUntil ?? ticketEnds[p.subjectId] ?? props.row.basicUntil});
    }
    if (activities[p.subjectId]) actions.push({target: 'activity', label: t.party.first, until: activities[p.subjectId]});
    const position = props.compactFamily ? ` · ${entryId.slice(0, 8).toUpperCase()} / ${p.position}` : '';
    return actions.map(({target, label, until}) => {
      const stamp = Date.parse(until ?? '');
      return {target, label, subject: p.subjectId, name: person.name + position, at: Number.isFinite(stamp) ? stamp : Infinity};
    });
  }).sort((a, b) => a.at - b.at);
  const waiting = new Set(pendingTasks.map(task => task.subject)).size;
  // General co-managers can follow up, but only the applicant can submit.
  const ownerFollowUp = peer && people?.find(person =>
    (person.passportStatus === 'missing' || person.passportStatus === 'overdue') &&
    members.some(p => p.subjectId === person.subjectId && p.state === 'active' && !p.joint));
  const firstTask = pendingTasks[0];
  const nextAt = firstTask?.at;
  function deadline(at: number, label: string = t.deadline) {
    return Number.isFinite(at) ? label + ' ' + formatDeadlineDate(props.locale, at) : '';
  }
  const nextLabel = firstTask && [firstTask.name, firstTask.label, deadline(firstTask.at)].filter(Boolean).join(' · ');
  const [savedPerson, showSaved] = useState<string>();
  const [tasksByPerson] = useState(createTaskRegistry);
  const [savedSection, setSavedSection] = useState<ReceiptSection>();
  const [reloadCount, setReloadCount] = useState(0);
  const announceUpdate = useRef(false);
  const isReloading = useEffectEvent(() => reloading);
  const sameScope = useEffectEvent(() => lastScope === permissions && checkedOrder === peerOrder);
  const namesOnly = props.invitationOnly;
  useEffect(() => {
    if (hidden || props.masked || document.hidden) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const subjectId = peer ? undefined : await self(auth, signal);
      async function read(subjects: string[]) {
        if(peer){
          if(!peerOrder)throw Error();
          return peer.people(peerOrder.participants.filter(p=>subjects.includes(p.subjectId)),signal);
        }
        const {people} = (await annualRequest(
          {action: 'annual_people', subjectId, eventId, entryId, subjects, ...(namesOnly && {namesOnly: true})},
          auth,
          signal,
        )) as {people: Snapshot[]};
        if (
          !Array.isArray(people) ||
          people.length !== subjects.length ||
          people.some((p, i) => p.subjectId !== subjects[i] || !p.name?.trim())
        )
          throw Error();
        return people;
      }
      // An added person may still be awaiting the Account receipt. Keep active
      // family members available, without inventing a name for that new row.
      const people = await read(keys.split(',')).catch((e) => {
        signal.throwIfAborted();
        if (!activeKeys || keys === activeKeys || e?.status === 429) throw e;
        return read(activeKeys.split(','));
      });
      if (!signal.aborted) {
        setReloading(false);
        setReloadCount((n) => n + 1);
        setLastScope(permissions);
        setFailedScope(undefined);
        checked(peerOrder);
        setPeople(people.map(eventSnapshot));
      }
    }
    function fail(error?: unknown) {
      if (signal.aborted) return;
      controller.abort();
      const status = (error as {status?: number} | undefined)?.status;
      const retryable = status && (status >= 500 || [408, 409, 412, 429].includes(status));
      if (status === 401 || status === 403 || status === 410 ||
        (!isReloading() && !(check && sameScope() && retryable))) setPeople(undefined);
      setFailedScope({permissions,attempt});
    }
    const deadline = isReloading() ? window.setTimeout(fail, 30_000) : undefined;
    load().catch(fail).finally(() => window.clearTimeout(deadline));
    return () => {
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [auth, peer, peerOrder, props.masked, keys, activeKeys, eventId, entryId, attempt, props.namesAttempt, resume, permissions, namesOnly, check, hidden]);
  const scopeMasked = blocked || props.masked || checkedOrder!==peerOrder || !people || lastScope !== permissions;
  const masked = scopeMasked || reloading;
  const loading = masked || members.some((p) => ticketStates[p.subjectId] === 'loading');
  useReportCounts(props.reportKey ?? entryId, !loading && !failed && !props.delegated && !namesOnly, {
    total: members.filter(p => p.state !== 'canceled' && p.state !== 'rejected').length,
    waiting, nextAt, nextLabel, ownerFollowUp: !!ownerFollowUp,
    uncertain: members.some(p => (p.contactPending && !canConfirm(p)) || ticketStates[p.subjectId] === 'failed' || !people?.some(person => person.subjectId === p.subjectId && person.passportStatus !== 'unverified')),
  });
  // Only the people/authorization check blocks the cards. Post-save reloads keep
  // the verified cards mounted in place instead of flashing skeleton blocks.
  const hideCards = scopeMasked;
  useLayoutEffect(() => {
    if (hideCards || reloading || !savedPerson || !announceUpdate.current || document.hidden) return;
    announceUpdate.current = false;
    const focused=document.activeElement;
    const card = document.getElementById('person-' + entryId + '-' + savedPerson);
    const area = savedSection === 'stay' ? document.getElementById(roomSectionId(entryId,savedPerson)) :
      card?.querySelector<HTMLElement>(`[data-section="${savedSection}"]`);
    if (!area || area.closest('[hidden]') ||
        (focused && focused!==document.body && !card?.contains(focused) && !area.contains(focused))) return;
    area.focus({preventScroll: true});
    area.scrollIntoView?.({block: 'nearest'});
  }, [hideCards, reloading, savedPerson, savedSection, entryId]);
  useLayoutEffect(() => {
    onPeople?.(
      failed || scopeMasked
        ? {scope: permissions, status: failed ? 'failed' : 'loading'}
        : {
            scope: permissions,
            status: 'ready',
            bySubject: new Map(people.map(({subjectId, name, kind}) => [subjectId, {name, kind}])),
          },
    );
  }, [onPeople, people, permissions, scopeMasked, failed]);
  const refreshingSave = reloading && savedPerson;
  const request = savedSection === 'flight' || savedSection === 'stay';
  const failure = failed ? (
      <p role="alert" className="reg-callout reg-callout--warning">
        {!refreshingSave ? t.failed : request ? t.requestSubmitted + ' · ' + t.failed : t.basicSavedReload}{' '}
        <button
          className="min-h-11 font-semibold text-primary underline"
          type="button"
          onClick={() => retry((n) => n + 1)}
        >
          {t.retry}
        </button>
      </p>
    ) : null;
  const heading = props.delegated ? t.party.delegatedRecords : peer ? members.some(p=>p.joint)?t.co.joint:t.co.general : t.party.members;
  const placeholder = failure ?? (hideCards && (
    <div className="space-y-3">
      {refreshingSave ? (
        <p role="status" className="rounded-xl bg-primary-soft px-4 py-3 font-semibold text-primary">
          {request ? t.requestSubmitted : t.savedRefreshing}
        </p>
      ) : <span role="status" aria-label={heading} className="sr-only">{t.loading}</span>}
      {members.map((member, index) => (
        <div
          key={member.subjectId}
          className="space-y-3 rounded-2xl border border-line bg-paper p-4 sm:p-6"
        >
          {index === 0 && <h2 className="text-lg font-bold">{heading}</h2>}
          <div className="flex items-center gap-3">
            <LoadingBlock className="size-9 shrink-0 [&>div]:rounded-full sm:size-10" />
            <LoadingBlock className="h-4 w-1/3" />
          </div>
          <LoadingBlock className="h-4 w-3/5" />
          {officeBooking(member) && <LoadingBlock className="h-4 w-2/5" />}
        </div>
      ))}
    </div>
  ));
  if (props.invitationOnly) return placeholder;
  const tickets=!hidden && !props.masked && (masked || !people
    ? <TicketFeedback labels={t} failure={failure}/>
    : <AnnualTickets group={props} people={people}/>);
  if (!people) return <>{placeholder}{tickets}</>;
  const summary=(
      <div inert={reloading} className="flex flex-wrap items-center justify-between gap-2">
        <h2 aria-live="polite" className={!props.headerTarget && props.row.annualHousehold && !props.compactFamily && !props.delegated && !peer && members.length === 1 ? 'sr-only' : 'font-bold text-lg'}>
          {heading} ·{' '}
          {(props.delegated||peer) && <span className="text-sm">{entryId.slice(0, 8).toUpperCase()} · </span>}
          {members.filter((p) => p.state !== 'canceled' && p.state !== 'rejected').length} {t.party.count}
          {!props.compactFamily && waiting > 0 && (
            <span className="ml-2 text-sm font-normal text-muted">
              {waiting} {t.party.count}
              {pendingTasks.every(task => task.target === 'ticket') ? t.party.wait :
                pendingTasks.some(task => task.target === 'contact') ? t.actionNeeded : t.emergency.waiting}
            </span>
          )}
        </h2>
        {props.onAppend && possibleGuests(guestPolicy(props.row).types, [], members).length > 0 && (
          <Button
            variant="outline"
            onPress={() => {
              if (scope?.release() !== false) props.onAppend?.();
            }}
          >
            ＋ {t.party.append}
          </Button>
        )}
      </div>
  );
  const source=people.find(p=>p.kind==='self')?.emergencyContact;
  const cards = (
    <div
      className={(props.compactFamily ? 'space-y-2' : 'space-y-3') + (reloading && !hideCards ? ' opacity-85 transition-opacity' : '')}
      hidden={hideCards}
      inert={reloading && !hideCards ? true : undefined}
      aria-busy={reloading || undefined}
    >
      {props.headerTarget ? !hideCards && createPortal(summary,props.headerTarget) : summary}
      {source && !props.delegated &&
        <EmergencyBatch labels={t} source={source} key={permissions+attempt}
          targets={members.flatMap((member, index) => {
            if (member.state !== 'active' || !pendingContacts.has(member.subjectId)) return [];
            const person = people.find(p => p.subjectId === member.subjectId);
            return person ? [{id: person.subjectId, name: person.name, position: member.position ?? index + 1}] : [];
          })}
          apply={async (ids,signal,report)=>{
            const subjectId=peer?undefined:await self(auth,signal);
            for(const participantId of ids){
              const recipient = contactCandidates.find(p => p.subjectId === participantId);
              const until = recipient && emergencyUntil(recipient);
              if(document.hidden||signal.aborted||!recipient||(until !== undefined && deadlinePassed(Date.parse(until))))throw Error();
              report(participantId,false);
              const result=peer?await peer.update('emergency',participantId,{previous:people.find(p=>p.subjectId===participantId)?.emergencyVersion,contact:source},signal):await annualRequest({action:'annual_emergency_update',subjectId,eventId,entryId,participantId,emergencyContact:source},auth,signal) as {saved:boolean};
              if(!result.saved)throw Error();
              report(participantId,true);
            }
          }} refresh={()=>{showSaved(undefined);setReloading(true);retry(n=>n+1);}}/>}
      {ownerFollowUp && <p className="reg-callout reg-callout--info">{ownerFollowUp.name} · {t.co.ownerFollowUp}</p>}
      {waiting > 0 && (
        <details className="group/tasks reg-card border-primary/30" open={!props.compactFamily || (!peer && waiting <= 3) || undefined}>
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 bg-primary-soft px-4 py-3 font-semibold text-primary">
          <span className="reg-pill reg-pill--primary">{t.actionNeeded} · {waiting} {t.party.count}</span>
          {Number.isFinite(nextAt) && <span className={'inline-block text-xs font-medium text-muted sm:text-sm' + (pendingTasks.length > 1 ? ' group-open/tasks:hidden' : '')}>
            {deadline(nextAt, pendingTasks.length > 1 ? t.earliestDeadline : t.deadline)}
          </span>}
        </summary>
        <nav id={props.delegated ? undefined : 'waiting-'+(props.reportKey ?? entryId)} aria-label={t.pendingJump} className="divide-y divide-line border-t border-line px-4">
          {pendingTasks.map(({subject, target, name, label, at}, index) => (
            <button key={subject + target} type="button" aria-label={`${name} · ${label}`}
              aria-describedby={Number.isFinite(at) ? `${deadlinePrefix}-${index}` : undefined}
              className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-2 py-3 text-start text-sm font-semibold text-primary hover:underline"
              onClick={() => tasksByPerson.open(subject, target)}>
              <span className="min-w-0 text-ink wrap-anywhere">
                {name} · {label}
                {Number.isFinite(at) && (
                  <span id={`${deadlinePrefix}-${index}`} className={pendingTasks.length > 1 ? 'mt-0.5 block text-xs font-normal text-muted' : 'sr-only'}>{deadline(at)}</span>
                )}
              </span>
              <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
            </button>
          ))}
        </nav>
        </details>
      )}
      {members.map((member) => {
        const person = people.find((p) => p.subjectId === member.subjectId);
        if (!person)
          return (
            <p key={member.subjectId} role="alert">
              {t.failed}{' '}
              <button type="button" className={button} onClick={() => retry((n) => n + 1)}>
                {t.retry}
              </button>
            </p>
          );
        return (
          <ParticipantCard
            // Keep the editor mounted when a flight or stay request appears on recheck.
            key={[
              member.subjectId,
              member.agentVersion,
              member.returnId,
              member.state,
              member.ticketProgress ? undefined : member.bookingState,
              member.canDelegateFlight,
            ].join('/')}
            {...props}
            originalApplicant={peer&&member.joint?people.find(p=>p.kind==='self')?.name:undefined}
            masked={hideCards}
            nextTask={props.compactFamily ? pendingTasks.find(task => task.subject === member.subjectId)?.label : undefined}
            registerTask={(handler) => tasksByPerson.register(member.subjectId, handler)}
            onEdit={() => {
              showSaved(undefined);
            }}
            restore={savedPerson === member.subjectId ? savedSection : undefined}
            savedFeedback={savedPerson === member.subjectId ? {section: savedSection, reloading, request} : undefined}
            reloadCount={reloadCount}
            reloading={reloading}
            markSaved={(section) => {
              setSavedSection(section);
              showSaved(member.subjectId);
            }}
            reloadBasic={(saved, section) => {
              setSavedSection(section);
              setReloading(true);
              const before=document.activeElement;
              announceUpdate.current = !!saved && (!before || before===document.body ||
                !!document.getElementById('person-'+entryId+'-'+member.subjectId)?.contains(before) ||
                (section === 'stay' && !!document.getElementById(roomSectionId(entryId,member.subjectId))?.contains(before)));
              showSaved(saved ? member.subjectId : undefined);
              retry((n) => n + 1);
            }}
            onTicket={onTicket}
            onActivity={onActivity}
            childNames={members
              .filter((m) => m.requiresCare && m.state === 'active')
              .map((m) => people.find((p) => p.subjectId === m.subjectId)?.name)
              .filter((v): v is string => !!v)}
            person={person}
            member={member}
          />
        );
      })}
    </div>
  );
  // Keep the editor and file inputs mounted, but masked, across a tab switch.
  return (
    <>
      {placeholder}
      {tickets}
      {peer?<RegistrationMasked value={!!scopeMasked}>{cards}</RegistrationMasked>:cards}
    </>
  );
}

const button =
  'min-h-11 text-left text-sm font-semibold text-primary underline underline-offset-4 disabled:opacity-50';

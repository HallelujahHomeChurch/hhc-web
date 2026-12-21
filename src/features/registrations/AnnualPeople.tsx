import {useStayDeadline} from './stayDeadline';
import type {AnnualWindow} from './AnnualDates';
import {useReportCounts} from './FamilyProgress';
import {RegistrationMasked} from './RegistrationControls';
import {EmergencyBatch} from './EmergencyBatch';
import {Button} from '@hallelujahhomechurch/ui';
import {useContext, useEffect, useState, useCallback, useLayoutEffect, useRef} from 'react';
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
import {officeBooking, type Person, type Snapshot} from './participantChanges';

export type ParticipantNames = {scope: string; bySubject: Map<string, string>};
export function nameScope(entryId: string, members: Person[], resume: number) {
  return JSON.stringify([entryId, resume, members.map((p) => [p.subjectId, p.agentVersion, p.state])]);
}
export type AnnualPeopleProps = {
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
  peerOrder?:import('./peer').SharedOrder;
  reportCancel?:import('./household').FamilyAccess['report'];
  delegated?: boolean;
  compactFamily?: boolean;
  surveyOrder?: number;
  invitationOnly?: boolean;
  canCancelAll?: boolean;
  household?: Household;
  stayStatus?: RegistrationStayResult;
  onAppend?: () => void;
  namesAttempt?: number;
  onNames?: (names: ParticipantNames | undefined) => void;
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
    onNames,
    resume,
  } = props;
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
  const [failed, setFailed] = useState(false);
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
  const pendingContacts = new Set(
    people?.filter((p) => p.canEditEmergency && !p.emergencyContact).map((p) => p.subjectId),
  );
  const tasks = members.filter(
    (p) =>
      p.state === 'active' &&
      officeBooking(p) &&
      p.ticketChange !== 'pending' &&
      ['missing', 'returned', 'closed', 'failed'].includes(ticketStates[p.subjectId]),
  );
  const canConfirm = (p: Person) => !peer && p.contactPending && validId(p.agentVersion);
  const surveyUntil=(props.row as AnnualWindow).activityUntil;
  const surveyClosed=useStayDeadline(surveyUntil);
  const surveyDue=(p:Person)=>!!surveyUntil&&!surveyClosed&&p.firstTime===undefined&&validId(p.revision);
  function taskDeadline(p:Person,task:Task) {
    const until=task==='emergency'?props.row.endsAt:task==='activity'?surveyUntil:
      task==='ticket'?ticketEnds[p.subjectId]??(props.row as AnnualWindow).basicUntil:undefined;
    const stamp=Date.parse(until??'');
    return Number.isFinite(stamp)?stamp:Infinity;
  }
  const pendingTasks = members.filter(
    (p) =>
      p.state === 'active' &&
      (pendingContacts.has(p.subjectId) ||
        canConfirm(p) || surveyDue(p) ||
        (tasks.includes(p) && ['missing', 'returned'].includes(ticketStates[p.subjectId]))),
  );
  const waiting = pendingTasks.length;
  function tasksFor(p:Person) {
    const actions: [Task, string][] = [];
    if (pendingContacts.has(p.subjectId)) actions.push(['emergency', t.party.fill + ' · ' + t.emergency.title]);
    if (canConfirm(p)) actions.push(['contact', t.party.pendingContact]);
    if (tasks.includes(p)) {
      const state = ticketStates[p.subjectId];
      if (['missing', 'returned'].includes(state))
        actions.push(['ticket', state === 'returned' ? t.party.returned : t.passportTitle + ' · ' + t.party.missingDocument]);
    }
    if(surveyDue(p))actions.push(['activity',t.party.first]);
    return actions.sort(([a],[b])=>taskDeadline(p,a)-taskDeadline(p,b));
  }
  const firstDeadline=(p:Person)=>taskDeadline(p,tasksFor(p)[0][0]);
  pendingTasks.sort((a,b)=>firstDeadline(a)-firstDeadline(b));
  const firstTask=pendingTasks[0];
  const nextAt=firstTask&&firstDeadline(firstTask);
  const deadline=Number.isFinite(nextAt)?t.deadline+' '+new Date(nextAt-1).toLocaleString(props.locale,{timeZone:'Asia/Taipei',hourCycle:'h23'})+' (UTC+8)':'';
  const next=firstTask && people?.find(p=>p.subjectId===firstTask.subjectId)?.name;
  const nextLabel=next&&[next,tasksFor(firstTask)[0][1],deadline].filter(Boolean).join(' · ');
  const [savedPerson, showSaved] = useState<string>();
  const [tasksByPerson] = useState(createTaskRegistry);
  const [savedSection, setSavedSection] = useState<ReceiptSection>();
  const savedNotice = useRef<HTMLParagraphElement>(null);
  const announceUpdate = useRef(false);
  const [attempt, retry] = useState(0);
  const namesOnly = props.invitationOnly;
  useEffect(() => {
    if(peer&&props.masked)return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const subjectId = peer ? undefined : await self(auth, signal);
      async function read(subjects: string[]) {
        if(peer)return peer.people(subjects,signal);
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
        setLastScope(permissions);
        setFailed(false);
        checked(peerOrder);
        setPeople(people);
      }
    }
    load().catch(() => {
      if (!signal.aborted) {
        setPeople(undefined);
        setFailed(true);
      }
    });
    return () => controller.abort();
  }, [auth, peer, peerOrder, props.masked, keys, activeKeys, eventId, entryId, attempt, props.namesAttempt, resume, permissions, namesOnly]);
  const masked = props.masked || checkedOrder!==peerOrder || reloading || !people || lastScope !== permissions;
  const loading = masked || members.some((p) => ticketStates[p.subjectId] === 'loading');
  useReportCounts(entryId, !loading && !failed && !props.delegated && !namesOnly, {
    total: members.filter(p => p.state !== 'canceled' && p.state !== 'rejected').length,
    waiting, nextAt, nextLabel,
    uncertain: members.some(p => (p.contactPending && !canConfirm(p)) || ticketStates[p.subjectId] === 'failed' || !people?.some(person => person.subjectId === p.subjectId)),
  });
  // Keep a single applicant's controls still while their own status arrives.
  // A slow family lookup must not block the other cards.
  const hideCards = masked || (members.length === 1 && loading);
  useLayoutEffect(() => {
    if (hideCards || !savedPerson || !announceUpdate.current || !savedNotice.current || document.hidden) return;
    announceUpdate.current = false;
    const focused=document.activeElement;
    if(focused&&focused!==document.body&&!document.getElementById('person-'+entryId+'-'+savedPerson)?.contains(focused)&&!document.getElementById('survey-'+entryId+'-'+savedPerson)?.contains(focused))return;
    const area = document.getElementById((savedSection==='activity'?'survey-':'person-') + entryId + '-' + savedPerson)
      ?.querySelector<HTMLElement>(`[data-section="${savedSection}"]`);
    const target = area ?? savedNotice.current;
    target.focus({preventScroll: true});
    target.scrollIntoView?.({block: 'start'});
  }, [hideCards, savedPerson, savedSection, entryId]);
  // Report a usable list only once the passport rows have their final layout.
  // A failed status has its own retry row and must not block the other actions.
  useLayoutEffect(() => {
    onNames?.(
      loading
        ? undefined
        : {
            scope: permissions,
            bySubject: new Map(people.map((p) => [p.subjectId, p.name])),
          },
    );
  }, [onNames, people, permissions, loading]);
  if (failed)
    return (
      <p role="alert">
        {t.failed}{' '}
        <button
          className="underline min-h-11"
          onClick={() => {
            setFailed(false);
            retry((n) => n + 1);
          }}
        >
          {t.retry}
        </button>
      </p>
    );
  const placeholder = hideCards && (
    <div role="status" aria-label={t.party.members} className="space-y-3">
      <p className="flex min-h-11 items-center gap-2">
        <strong className="text-lg">{t.party.members}</strong>
        <span className="text-sm text-muted">{t.loading}</span>
      </p>
      {members.map((member) => (
        <div
          key={member.subjectId}
          aria-hidden="true"
          className="space-y-4 rounded-xl border border-line bg-paper p-4"
        >
          <div className="h-6 w-1/4 rounded bg-line" />
          <div className="h-11 w-1/3 rounded bg-line" />
          <div className="h-11 w-1/2 rounded bg-line" />
          {officeBooking(member) && <div className="h-11 w-1/3 rounded bg-line" />}
        </div>
      ))}
    </div>
  );
  if (!people) return placeholder;
  if (props.invitationOnly) return placeholder;
  const source=people.find(p=>p.kind==='self')?.emergencyContact;
  const cards = (
    <div className={props.compactFamily?"space-y-2":"space-y-3"} hidden={hideCards}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 aria-live="polite" className="font-bold text-lg">
          {props.delegated ? t.party.delegatedRecords : peer ? t.co.peer : t.party.members} ·{' '}
          {(props.delegated||peer) && <span className="text-sm">{entryId.slice(0, 8).toUpperCase()} · </span>}
          {members.filter((p) => p.state !== 'canceled' && p.state !== 'rejected').length} {t.party.count}
          {!props.compactFamily && waiting > 0 && (
            <span className="ml-2 text-sm font-normal text-muted">
              {waiting} {t.party.count}
              {pendingContacts.size
                ? t.emergency.waiting
                : pendingTasks.some((p) => p.contactPending)
                  ? t.actionNeeded
                  : t.party.wait}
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
      {source && !props.delegated && pendingContacts.size>0 &&
        <EmergencyBatch labels={t} source={source} key={permissions+attempt}
          targets={people.filter(p=>pendingContacts.has(p.subjectId)&&members.some(m=>m.subjectId===p.subjectId&&m.state==='active')).map(p=>({id:p.subjectId,name:p.name}))}
          apply={async (ids,signal,report)=>{
            const subjectId=peer?undefined:await self(auth,signal);
            for(const participantId of ids){
              if(document.hidden||signal.aborted)throw Error();
              report(participantId,false);
              const result=peer?await peer.update('emergency',participantId,{previous:people.find(p=>p.subjectId===participantId)?.emergencyVersion,contact:source},signal):await annualRequest({action:'annual_emergency_update',subjectId,eventId,entryId,participantId,emergencyContact:source},auth,signal) as {saved:boolean};
              if(!result.saved)throw Error();
              report(participantId,true);
            }
          }} refresh={()=>{setReloading(true);retry(n=>n+1);}}/>}
      {savedPerson && (
        <p ref={savedNotice} tabIndex={-1} role="status" className="scroll-mt-28 rounded-xl bg-primary-soft px-4 py-3 font-bold text-primary">
          <span>{t.originalEntry}</span> · {people.find((p) => p.subjectId === savedPerson)?.name}
        </p>
      )}
      {waiting > 0 && (
        <details open={!props.compactFamily || undefined}>
        <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary">{t.actionNeeded} · {waiting} {t.party.count}{!props.compactFamily&&deadline&&' · '+deadline}</summary>
        <nav id={props.delegated ? undefined : 'waiting-'+entryId} aria-label={t.pendingJump} className="divide-y divide-line rounded-xl border border-line bg-primary-soft px-3">
          {pendingTasks.flatMap((p) => {
            const actions=tasksFor(p);
            return actions.map(([target, label]) => (
              <button
                key={p.subjectId + target}
                type="button"
                className="flex min-h-12 w-full items-center justify-between gap-2 py-2 text-start font-semibold text-primary"
                onClick={() => tasksByPerson.open(p.subjectId, target)}
              >
                <span>{people.find((x) => x.subjectId === p.subjectId)?.name} · {label}{props.compactFamily&&' · '+entryId.slice(0,8).toUpperCase()+' / '+p.position}</span>
                <span aria-hidden="true">→</span>
              </button>
            ));
          })}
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
            key={[
              member.subjectId,
              member.agentVersion,
              member.returnId,
              member.state,
              member.bookingState,
              member.ticketChange,
              member.canDelegateFlight,
              member.pendingStay?.choice,
              member.stay?.choice,
            ].join('/')}
            {...props}
            masked={hideCards}
            registerTask={(handler) => tasksByPerson.register(member.subjectId, handler)}
            restore={savedPerson === member.subjectId ? savedSection : undefined}
            reloadBasic={(saved, section) => {
              setSavedSection(section);
              setReloading(true);
              const before=document.activeElement;
              announceUpdate.current = !!saved && (!before || before===document.body ||
                ['person-','survey-'].some(prefix=>document.getElementById(prefix+entryId+'-'+member.subjectId)?.contains(before)));
              showSaved(saved ? member.subjectId : undefined);
              retry((n) => n + 1);
            }}
            onTicket={onTicket}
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
      {peer?<RegistrationMasked value={!!masked}>{cards}</RegistrationMasked>:cards}
    </>
  );
}

const button =
  'min-h-11 text-left text-sm font-semibold text-primary underline underline-offset-4 disabled:opacity-50';

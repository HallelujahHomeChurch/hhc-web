import {DraftNotice,useProtectedDraft} from './ProtectedDraft';
import {AddFamily} from './FamilyInvites';
import {mayAppend,sameInvite,familyRequest,type FamilyAccess} from './household';
import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import {EmergencyBatch,emptyContact} from './EmergencyBatch';
import {emergencyValue} from './EmergencyFields';
import {awaitingChoice,canRefresh,guestPolicy,possibleGuests,category,adult,guestLabel} from "./GuestPolicy";
import type {Locale} from '@/i18n/locales';
import {ApplicantFields, asInput, asProfile, changed, firstApplicantIssue} from './ApplicantFields';
import {PassportScan} from './PassportScan';
import {Check} from 'lucide-react';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {eventPassportDeadline} from './AnnualDates';
import {SectionDeadline} from './SectionDeadline';
import {Choices, NeedsField, participantCardClass, ParticipantForm} from './ParticipantForm';
import {GuestFields, guestName, newGuest} from './GuestFields';
import {useStaySelection, StayFields, stayRequest, type Selection} from './Stay';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {
  createRegistrationWindowsClient,
  RegistrationWindowMember,
  RegistrationWindowReceipt,
} from '@hallelujahhomechurch/operations-client';
import {
  answers,validId,
  canApply,
  currentWindow,
  allocateGuests,
  checkAnnualAuthorization,
  guestReady,
  approval,
  complete,
  first,
  flight,
  office,
  independentFlights,
  isIndependent,
  splitFlights,
  type IndependentFlight,
  person,
  passportEdit,
  passportKeys,
  profiles,
  saveProfile,
  type Editable,
  type Auth,
  type Person,
  type Passport,
} from './annual';
import {annualRequest} from './annualTransport';
import {PassportFields, type Labels} from './PassportFields';

type Props = {
  family:FamilyAccess;
  appendMode?:'saved'|'manual';
  append?: string;
  locale: Locale;
  resume: number;
  row: RegistrationWindowMember;
  auth: Auth;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  labels: Labels;
  done: (r: RegistrationWindowReceipt, added?: string) => void;
  records: () => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
};
const link = 'min-h-11 text-left font-semibold text-primary underline';
const pill =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-[0.9375rem] accent-primary-solid has-checked:border-primary has-checked:bg-primary-soft';

export function AnnualRegistration({
  family,appendMode,
  locale,
  append,
  resume,
  row,
  auth,
  api,
  labels: t,
  done,
  records,
  busy,
  setBusy,
}: Props) {
  const {eventId, eventVersion, programRevision, surfaceRevision} = row;
  const [dataUseConsent, consent] = useState(false);
  const locked = 'stayLocked' in row && row.stayLocked === true;
  const showStay = !append && canApply(row) && !!row.stayEnabled && !locked;
  const [directory, setDirectory] = useState<Awaited<ReturnType<typeof profiles>>>();
  const [party, setParty] = useState<Person[]>([]);
  const policy = guestPolicy(row);
  const dynamic = !!policy.revision && (policy.types.length !== 2 || policy.types.some(t=>t.typeId!=='child' && t.typeId!=='elder'));
  const optionsFor = (except = -1) => possibleGuests(policy.types,party.filter((_,i)=>i!==except),row.participants??[]);
  const choices = optionsFor();
  const canAdd = directory?.guestEnabled && choices.length>0;
  const ruleFor = (p:Person) => policy.types.find(t=>t.typeId===category(p))?.rule;
  const form = useRef<HTMLFormElement>(null);
  const focusAfterChange = useRef<number | null>(null);
  function focusPerson(id: number) {
    const section = form.current?.querySelector<HTMLElement>('[data-annual-person="' + id + '"]');
    if (!section) return;
    // Checking :invalid can dispatch validation events on the date picker's hidden input.
    // Use the visible field's validation state and focus its first interactive control.
    const fields = section.querySelectorAll<HTMLElement>('input, [data-registration-invalid], a[href]');
    const target = Array.from(fields).find((field) => {
      if (field instanceof HTMLInputElement) {
        return !field.closest('[data-registration-invalid]') &&
          (field.getAttribute('aria-invalid') === 'true' || !field.validity.valid);
      }
      return field.tagName === 'A' || field.dataset.registrationInvalid === 'true';
    }) ?? ((!party[id]?.firstTime && section.querySelector<HTMLInputElement>('[data-survey-person] input')) || section);
    const control = target === section ? null : target.querySelector<HTMLElement>('[role="spinbutton"], button');
    (control ?? target).focus();
    target?.scrollIntoView?.({block: 'center'});
  }
  function addPerson(p: Person) {
    focusAfterChange.current = party.length;
    setParty([...party, p]);
  }
  function removePerson(index: number) {
    focusAfterChange.current = index + 1 < party.length ? index : index - 1;
    setParty(party.filter((_, i) => i !== index));
  }
  const focusChangedPerson=useEffectEvent(focusPerson);
  useEffect(() => {
    if (focusAfterChange.current === null) return;
    focusChangedPerson(focusAfterChange.current);
    focusAfterChange.current = null;
  }, [party.length]);
  const {stay, changeStay, needsSelection, familyUI} = useStaySelection(
    api,
    eventId,
    showStay,
    party.slice(1).map((p) => ({
      subjectId: p.profile.subjectId,
      name: guestName(p),
      required: p.profile.kind === 'child' || (ruleFor(p)==='ageBased' && !adult(p.guest?.birthDate)),
    })),
    resume,
  );
  const [editProfile,showProfile] = useState(false);
  const [fields, setFields] = useState<Editable>();
  const [error, setError] = useState<
    'groupChanged' | 'profile' | 'submit' | 'checkParty' | 'staleProfile' | 'profileSaved' | 'noUpdate' | 'checkProfile'
  >();
  const [notice, setNotice] = useState('');
  const edits = fields && asProfile(fields);
  const dirty = !append && !!(directory && edits && changed(directory.editable, edits));
  const recognized = useRef<Passport>({});
  const [photo, setPhoto] = useState<string>();
  const [picking, onPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [guestScans, setGuestScans] = useState<string[]>([]);
  function guestBusy(id: string, busy: boolean) {
    setGuestScans((ids) => (busy ? [...ids, id] : ids.filter((key) => key !== id)));
  }
  const [scanKey, resetScan] = useState(0);
  const sync = directory?.passportSync;
  const applicant = party[0];
  // A saved version alone does not mean the person has seen the document.
  const confirmPassport = !append && applicant?.profile.kind === 'self' && (
    (applicant.ticket === 'saved' && complete(directory?.passport)) ||
    (applicant.ticket === 'manual' && complete(applicant.passport))
  );
  const syncTravel = !!sync && !append && party[0]?.ticket === 'manual';
  const clearPhoto = () => {
    recognized.current = {};
    setPhoto(undefined);
    setScanning(false);
    resetScan((n) => n + 1);
    onPicking(false);
  };
  function scanned(image: string | undefined, values?: Passport) {
    const previous = recognized.current;
    const suggested: Passport = {};
    // Limit removal and replacement to values we actually filled. Manual
    // corrections may have landed while the selected image was being encoded.
    for (const key of Object.keys(values ?? {}) as (keyof Passport)[]) {
      const current = party[0]?.passport?.[key];
      if (!current || current === previous[key] || current === directory?.passport?.[key])
        suggested[key] = values?.[key];
    }
    if (!suggested.passportFamilyName || !suggested.passportGivenName) {
      delete suggested.passportFamilyName;
      delete suggested.passportGivenName;
    }
    recognized.current = suggested;
    setPhoto(image);
    setParty((current) =>
      current.map((person, i) => {
        if (i !== 0 || person.ticket === 'unselected' || isIndependent(person.ticket)) return person;
        const original = directory?.passport;
        const passport = {...(person.passport ?? original)};
        if (!image) {
          const nameEdited = passport.passportFamilyName !== previous.passportFamilyName ||
            passport.passportGivenName !== previous.passportGivenName;
          for (const key of Object.keys(previous) as (keyof Passport)[]) {
            if (nameEdited && (key === 'passportFamilyName' || key === 'passportGivenName')) continue;
            if (passport[key] !== previous[key]) continue;
            if (original) passport[key] = original[key];
            else delete passport[key];
          }
          if (!Object.keys(passport).length && person.profile.travelVersion)
            return {...person, passport: undefined, ticket: 'saved'};
          return {...person, ...passportEdit(passport, original, !!person.profile.travelVersion, false)};
        }
        return {...person, ticket: 'manual', passport: {...passport, ...suggested}};
      }),
    );
  }
  const [attempt, retry] = useState(0);
  const pending = useRef<AbortController | null>(null);

  const enabled = canApply(row) && 'annualConsent' in row && row.annualConsent === true;
  const questions = row.form?.Pages.flatMap((p) => p.Questions) ?? [];
  const initial = questions.find((q) => q.ID === first);
  const travel = questions.find((q) => q.ID === flight);
  const options = splitFlights;
  const valid =
    enabled &&
    initial?.Options?.length === 2 &&
    [office, ...Object.values(independentFlights)].every((id) => travel?.Options?.some((o) => o.ID === id));
  const [verifiedResume, verified] = useState(resume);
  const [checkedAttempt, setCheckedAttempt] = useState(0);
  const accept = useEffectEvent((data: Awaited<ReturnType<typeof profiles>>) => {
    if (party.length === 0) {
      const applicant = person(data.family[0]);
      setParty([
        applicant,
        ...(append&&appendMode==='manual'&&data.guestEnabled&&choices.length?[newGuest(choices)]:[]),
      ]);
      setFields(asInput(data.editable));
    } else {
      let changed = false;
      const next = party.flatMap((p, index): Person[] => {
        if (p.local && data.guestEnabled) return [data.needsEnabled ? p : {...p, needs: undefined}];
        const profile = data.family.find(
          (f) => f.subjectId === p.profile.subjectId && f.kind === p.profile.kind,
        );
        if (!profile) {
          changed = true;
          return [];
        }
        if (
          profile.basicVersion !== p.profile.basicVersion ||
          profile.additionalVersion !== p.profile.additionalVersion ||
          (p.ticket === 'saved' && profile.travelVersion !== p.profile.travelVersion) ||
          (index === 0 &&
            p.ticket === 'manual' &&
            (sync?.version !== data.passportSync?.version ||
              sync?.photoVersion !== data.passportSync?.photoVersion ||
              sync?.photoUpload !== data.passportSync?.photoUpload))
        ) {
          changed = true;
          if (index === 0) {
            clearPhoto();
            setFields(asInput(data.editable));
          }
          return [
            {
              ...person(profile),
              firstTime: p.firstTime,
              emergencyContact: p.emergencyContact,
              needs: data.needsEnabled ? p.needs : undefined,
              ...(isIndependent(p.ticket) || p.ticket === 'unselected' ? {ticket: p.ticket} : {}),
            },
          ];
        }
        return [{...p, profile, needs: data.needsEnabled ? p.needs : undefined}];
      });
      if (next[0]?.profile.kind !== 'self') {
        clearPhoto();
        setParty([]);
        setFields(undefined);
        setDirectory(undefined);
        setError('profile');
        return;
      }
      if (changed) setNotice(t.groupChanged);
      setParty(next);
    }
    setDirectory(data);
    verified(resume);
    setCheckedAttempt(attempt);
  });
  useEffect(() => {
  if (!valid) return;
    const controller = new AbortController();
    const {signal} = controller;
    profiles({eventId, eventVersion, programRevision, surfaceRevision}, auth, signal)
      .then((data) => {
        if (signal.aborted) return;
        accept(data);
      })
      .catch(() => {
        if (!signal.aborted) setError('profile');
      });
    return () => controller.abort();
  }, [eventId, eventVersion, programRevision, surfaceRevision, valid, auth, attempt, resume]);
  useEffect(() => () => pending.current?.abort(), []);
  const verifiedEmail = !!edits?.email && !party[0]?.profile.missingFields?.includes('email');
  const applicantIssue = !append && fields
    ? firstApplicantIssue(fields, t) ?? (!verifiedEmail ? t.profileFields.email : undefined)
    : undefined;
  const incompletePassport = (p: Person) => p.ticket === 'manual' && !complete(p.passport);
  const isMissing = (p: Person, index: number) => append && index === 0 ? false :
    (index === 0 ? !!applicantIssue : awaitingChoice(p,policy.types) || !guestReady(p) ||
      !optionsFor(index).some(t=>t.typeId===category(p)) ||
      (p.profile.kind==='eventGuest' && ruleFor(p)==='adultOnly' && !adult(p.guest?.birthDate))) ||
    p.ticket === 'unselected' || !emergencyValue(p.emergencyContact) ||
    incompletePassport(p) || !p.firstTime;
  const missingPerson = party.findIndex(isMissing);
  const intakeClosed=useStayDeadline(row.closesAt);
  const rechecking = resume !== verifiedResume || attempt !== checkedAttempt;
  const started=!!(dirty||party.length>1||(!append&&applicant&&(
    applicant.firstTime||applicant.needs||applicant.emergencyContact||applicant.passport||
    applicant.ticket!==person(applicant.profile).ticket)));
  // Resolve every saved subject against the new directory. Do not restore
  // consent, a passport image, saved credentials or an invitation code.
  const inputs=party.map(({profile,local,typeId,guest,guestPhone,needs,firstTime,emergencyContact,ticket,passport})=>({
    subjectId:profile.subjectId,local,typeId,guest,guestPhone,needs,firstTime,emergencyContact,ticket,passport,
  }));
  type SavedSignup={inputs:typeof inputs;fields?:Editable;stay?:Selection};
  const recovery=useProtectedDraft<SavedSignup>({
    auth,target:{eventId,eventVersion,entryId:append,subjectId:append?applicant?.profile.subjectId:undefined,kind:append?'append':'signup'},
    enabled:family.enabled&&valid&&!!directory&&!!applicant,
    paused:busy||rechecking||!!error||intakeClosed||picking||scanning||!!guestScans.length,
    version:[programRevision,surfaceRevision,row.receipt?.entryVersion,row.closesAt,policy.revision,locked,
      directory?.family.map(f=>[f.subjectId,f.basicVersion,f.additionalVersion,f.travelVersion,f.kind,f.missingFields]),
      sync?.version,sync?.photoVersion,directory?.guestEnabled,directory?.needsEnabled,directory?.singleNameEnabled],
    values:started?{inputs,fields:dirty?fields:undefined,stay:showStay&&stay.choice!=='friends'?{choice:stay.choice,familySubjects:stay.familySubjects}:undefined}:undefined,
    restore(value){
      if(!directory||!Array.isArray(value.inputs)||!value.inputs.length||value.inputs.length>(append?2:100)||
        value.inputs[0].subjectId!==directory.family[0].subjectId||value.inputs[0].local||
        new Set(value.inputs.map(p=>p.subjectId)).size!==value.inputs.length)return false;
      const next:Person[]=[];
      for(const saved of value.inputs){
        const {subjectId,local,...edits}=saved;
        const type=policy.types.find(t=>t.typeId===saved.typeId);
        if(!validId(subjectId)||(local&&(!type||!directory.guestEnabled)))return false;
        const profile=local&&type?{...newGuest([type]).profile,subjectId}:directory.family.find(f=>f.subjectId===subjectId);
        if(!profile||(!directory.needsEnabled&&edits.needs))return false;
        if(append && !next.length) { next.push(person(profile)); continue; }
        else if(!['manual','saved','pending',...options].includes(edits.ticket)) edits.ticket='unselected';
        next.push({...edits,profile,local});
      }
      if(!canRefresh(policy.types,policy.types,next,row.participants??[]))return false;
      if(started&&!window.confirm(t.drafts.replace))return null;
      clearPhoto();
      consent(false);
      family.select(undefined);
      setFields(!append&&value.fields?{...value.fields,email:directory.editable.email}:asInput(directory.editable));
      setParty(next);
      if(!familyUI.locked&&value.stay&&value.stay.choice!=='friends'){
        changeStay({choice:value.stay.choice});
        if(value.stay.choice==='family'){
          const ids=value.stay.familySubjects??[];
          for(const id of new Set([...familyUI.relatives.map(p=>p.subjectId),...next.slice(1).map(p=>p.profile.subjectId)]))familyUI.toggle(id,ids.includes(id));
        }
      }
      return true;
    },
  });
  const ready = (!family.enabled||(append?mayAppend(family.data):(!family.data?.registered&&!family.confirmAgain)))&&!family.pending&&(!intakeClosed || row.mode!=='live') &&
    dataUseConsent &&
    !picking &&
    !scanning &&
    guestScans.length === 0 &&
    (!append || party.length === 2) &&
    (!showStay || (!needsSelection && (stay.code === undefined || stay.checked))) &&
    (!photo || (syncTravel && sync?.photoUpload)) &&
    party.length > 0 &&
    missingPerson === -1;
  async function submit() {
    if (
      document.hidden ||
      !ready ||
      pending.current ||
      !valid ||
      error ||
      resume !== verifiedResume ||
      attempt !== checkedAttempt
    )
      return;
    const controller = new AbortController();
    pending.current = controller;
    const {signal} = controller;
    setBusy(true);
    let added: string | undefined;
    let sending = false;
    let writing = false;
    let saved = false;
    let authorizedTravel = false;
    setNotice('');
    try {
      if(append&&family.enabled){
        const updated=await familyRequest<import('./household').FamilyData>(auth,family.scope,'list',{},signal).catch(()=>undefined);
        if(!mayAppend(updated)){
          family.refresh();
          setNotice(!updated?t.co.unavailable:!updated.open?t.co.late:t.co.stopHelp);
          return;
        }
      }
      const names=new Set<string>();
      for(const p of party.slice(1)){
        if(!p.guest?.birthDate||adult(p.guest.birthDate)||!guestName(p))continue;
        const key=p.guest.birthDate+'/'+guestName(p).normalize('NFKC').toLowerCase().replace(/\s/g,'');
        if(names.has(key)){setNotice(t.co.verifyGuest);return;}
        names.add(key);
      }
      const accepted=append?undefined:family.chosen;
      if (accepted) {
        const view=await familyRequest<import('./household').FamilyData>(auth,row,'list',{},signal);
        if(view.registered){setError('checkParty');return;}
        if(!view.open||!view.items.some(p=>sameInvite(accepted,p)&&Date.parse(p.expiresAt)>Date.now())){
          family.refresh();setNotice(t.groupChanged);return;
        }
      }
      const operationId = crypto.randomUUID();
      let people = party;
      let allocationRow: RegistrationWindowMember = row;
      if (party.some(p=>p.local && p.profile.kind==='eventGuest')) {
        const {rows}=await api.query({},signal);
        signal.throwIfAborted();
        const latest=rows.find(r=>currentWindow(r) && r.eventId===eventId &&
          r.eventVersion===eventVersion && r.programRevision===programRevision && r.surfaceRevision===surfaceRevision);
        if (!latest || !('annualConsent' in latest) || latest.annualConsent !== true ||
          !canApply(latest) || (latest.receipt?.entryId || undefined)!==(append || undefined) ||
          !canRefresh(policy.types,guestPolicy(latest).types,party,latest.participants??[])) {
          setNotice(t.groupChanged);
          return;
        }
        allocationRow=latest;
      }
      if (directory && edits) {
        if (directory.passport && !sync && party[0]?.ticket === 'manual')
          throw Object.assign(Error(), {status: 412});
        writing = dirty;
        const fresh = dirty
          ? await saveProfile(row, directory, edits, auth, signal)
          : await profiles(row, auth, signal);
        signal.throwIfAborted();
        saved = dirty;
        writing = false;
        if (!fresh.needsEnabled && party.some((p) => p.needs?.trim()))
          throw Object.assign(Error(), {status: 412});
        people = party.map((p, index) => {
          if (p.local) {
            if (!fresh.guestEnabled) throw Object.assign(Error(), {status: 412});
            return p;
          }
          const updated = fresh.family.find(
            (f) => f.subjectId === p.profile.subjectId && f.kind === p.profile.kind,
          );
          if (
            !updated ||
            (index === 0 && !append && updated.missingFields?.length) ||
            (index !== 0 &&
              JSON.stringify(updated.missingFields) !== JSON.stringify(p.profile.missingFields)) ||
            ((!dirty || index !== 0) &&
              (updated.basicVersion !== p.profile.basicVersion ||
                updated.additionalVersion !== p.profile.additionalVersion)) ||
            (p.ticket === 'saved' && updated.travelVersion !== p.profile.travelVersion) ||
            (index === 0 && confirmPassport && p.ticket === 'saved' &&
              passportKeys.some((key) => fresh.passport?.[key] !== directory.passport?.[key])) ||
            (index === 0 &&
              p.ticket === 'manual' &&
              (fresh.passportSync?.version !== sync?.version ||
                fresh.passportSync?.photoVersion !== sync?.photoVersion ||
                fresh.passportSync?.photoUpload !== sync?.photoUpload))
          )
            throw Object.assign(Error(), {status: 412});
          return {...p, profile: updated};
        });
        setParty(people);
        setDirectory(fresh);
        setFields(asInput(fresh.editable));
      }
      people = await allocateGuests(allocationRow, people, auth, signal);
      added = append ? people[1]?.profile.subjectId : undefined;
      const submission = {
        eventId,
        eventVersion,
        operationId,
        ...(append ? {entryId: append} : {}),
        mode: 'live' as const,
        subjects: people.map((p) => p.profile.subjectId),
        application: {programRevision, surfaceRevision, common: [], people: people.map((p, i) => append && i === 0 ? [] : answers(p))},
      };
      // Room invites are used only by Operations. No invitation is needed to freeze contact or travel data.
      // Event-only guests receive permanent event subjects after the selection.
      const allocated = new Map(party.map((p, i) => [p.profile.subjectId, people[i].profile.subjectId]));
      const request = showStay
        ? {
            ...submission,
            stay: stayRequest({
              ...stay,
              familySubjects: stay.familySubjects?.map((subject) => allocated.get(subject) ?? subject),
            }),
          }
        : submission;
      const review = await api.review(request, signal);
      signal.throwIfAborted();
      if (review.mode !== submission.mode || review.operationId !== operationId || review.state !== 'pending')
        throw Error();
      const participants = people.map((p, index) =>
        append && index === 0
          ? {
              kind: 'self',
              subjectId: p.profile.subjectId,
              choice: 'independent',
              useCurrentProfile: true,
              useContact: true,
              delegateToOffice: false,
            }
          : {
              ...approval(p),
              ...(index === 0 && confirmPassport ? {passportConfirmed: true} : {}),
              ...(index === 0 && syncTravel && directory?.passportSync
                ? {updatePassport: true, passportProfileVersion: directory.passportSync.version}
                : {}),
            },
      );
      const result = (await annualRequest(
        {
          submission,
          dataUseConsent,
          participants,
          ...(syncTravel ? {photoVersion: sync?.photoVersion ?? null} : {}),
          ...(photo
            ? {action: 'annual_authorize_photo', imageBase64: photo}
            : {action: 'annual_authorize'}),
        },
        auth,
        signal,
      ).catch(async (error) => {
        signal.throwIfAborted();
        if (error?.status && error.status < 500) throw error;
        // A lost response may already have sealed the mandate. Read it by
        // identity and operation, never send a passport twice.
        return annualRequest(
          {
            action: 'annual_resume',
            submission,
            participants: participants.map(({subjectId, kind, choice}) => ({subjectId, kind, choice})),
          },
          auth,
          signal,
        );
      })) as {operationId: string; expiresAt: number};
      if(result&&'checkGuests' in result&&result.checkGuests===true){
        setNotice((saved?t.profileSaved+' ':'')+t.co.verifyGuest);
        return;
      }
      checkAnnualAuthorization(result,operationId);
      authorizedTravel = syncTravel;
      signal.throwIfAborted();
      sending = true;
      const receipt = await api.submit(request, signal);
      if (receipt.mode !== submission.mode || !receipt.entryId || (append && receipt.entryId !== append))
        throw Error();
      if(accepted&&!signal.aborted&&['confirmed','pending'].includes(receipt.state)){
        // Verify this exact application before granting access. A successful
        // registration survives a separate consent or permanent-link failure.
        try{
          const applicantId=people[0].profile.subjectId;
          const checked=await annualRequest({action:'annual_people',eventId,entryId:receipt.entryId,subjectId:applicantId,subjects:[applicantId]},auth,signal) as {people?:{subjectId:string}[]};
          if(checked?.people?.[0]?.subjectId!==applicantId)throw Error();
          const confirmed=await family.act('accept',{scopeId:accepted.scopeId,consent:true});
          if(!confirmed)throw Error();
        }catch{family.setUncertain(true);family.refresh();}
        family.select(undefined);
      }
      if (!signal.aborted) {recovery.discard();done(receipt, added);}
    } catch (cause) {
      if (signal.aborted) return;
      const failure = cause as {status?: number; saved?: boolean};
      if (!sending && !saved && !authorizedTravel && !failure?.saved && failure?.status === 400) {
        setNotice(t.checkProfile);
        return;
      }
      if (photo && (sending || authorizedTravel || saved || failure?.saved)) {
        clearPhoto();
        setParty((current) =>
          current.map((person, i) => (i === 0 ? {...person, ticket: 'manual', passport: undefined} : person)),
        );
      }
      if (sending) {
        try {
          const {rows} = await api.query({}, signal);
          const found = rows.find(
            (r) => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion && r.receipt?.mode === 'live',
          );
          if (signal.aborted) return;
          if (found?.receipt) {
            // A receipt has no operation id. Another tab could have registered
            // the same applicant with a different party or different answers.
            if (append && added && found.receipt.entryId === append &&
                ['pending', 'confirmed'].includes(found.receipt.state) &&
                found.participants?.some((p) => p.subjectId === added &&
                  (p.state === 'active' || p.state === 'append_pending')))
              {recovery.discard();done(found.receipt, added);}
            else setError('checkParty');
            return;
          }
        } catch {
          /* Keep the manual lookup available. */
        }
        setError('submit');
        return;
      }
      if (saved || authorizedTravel || failure?.saved) {
        setError('profileSaved');
        return;
      }
      if (failure?.status === 412) {
        setError('staleProfile');
        return;
      }

      setError(writing ? 'noUpdate' : 'checkProfile');
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  if(family.enabled&&!append&&family.data?.registered)return <p role="alert">{t.co.registered} <button className={link} onClick={records}>{t.mine}</button></p>;
  if (!valid) return <p role="alert">{t.failed}</p>;
  if (error === 'submit' || error === 'checkParty')
    return (
      <div role="alert">
        {error === 'checkParty' ? t.checkParty : t.checkRecords}{' '}
        <button className={link} onClick={records}>
          {t.mine}
        </button>
      </div>
    );
  if (error)
    return (
      <div role="alert">
        {error === 'profile' ? t.profileFailed : t[error]}{' '}
        <button
          className={link}
          onClick={() => {
            setError(undefined);
            retry((n) => n + 1);
          }}
        >
          {t.retry}
        </button>
      </div>
    );
  if (!party.length || !directory) return <p role="status">{t.loading}</p>;
  const basicDeadline = row.basicUntil && (
    <SectionDeadline labels={t} locale={locale} until={row.basicUntil} signup />
  );
  const nameOf = (p: Person, index: number) =>
    index === 0 ? fields?.singleName || [fields?.familyName, fields?.givenName].filter(Boolean).join(' ') || t.applicant
      : guestName(p) || t.party.familyMember + ' ' + index;
  const available =
    directory?.family.filter(
      (f) =>
        choices.some(t=>t.typeId===f.kind) &&
        !party.some((p) => p.profile.subjectId === f.subjectId) &&
        !row.participants?.some((p) => p.subjectId === f.subjectId),
    ) ?? [];
  const familyOptions = (
      <div className="flex flex-wrap gap-2">
        {available.map((f) => (
          <button
            type="button"
            key={f.subjectId}
            disabled={busy}
            className={pill}
            onClick={() => addPerson(person(f))}
          >
            {f.name || guestLabel(choices.find(t=>t.typeId===f.kind)!,locale,f.kind==='elder'?t.party.elder:t.party.child)}
          </button>
        ))}
        {canAdd && (!family.enabled||append) && (
          <button
            className={pill}
            type="button"
            disabled={busy}
            onClick={() => addPerson(newGuest(choices))}
          >
            ＋ {append ? (dynamic ? t.party.newDynamic : t.party.newGuest) : t.party.guest}
          </button>
        )}
      </div>
  );
  const content = (
    <form
      ref={form}
      hidden={rechecking}
      className="min-w-0 space-y-5 wrap-anywhere [&_input]:scroll-mt-24 [&_textarea]:scroll-mt-24"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <DraftNotice draft={recovery} labels={t}/>
      {family.enabled&&!append&&party.length<100&&<AddFamily family={family} labels={t} canAdd={!intakeClosed} saved={available.length?familyOptions:undefined}
        manual={canAdd?()=>addPerson(newGuest(choices)):undefined} disabled={busy}/>}
      {family.enabled&&!append&&directory.familyUnavailable&&<p role="alert">{t.party.familyError}{' '}
        <button className={link} disabled={busy} type="button" onClick={()=>retry(n=>n+1)}>{t.retry}</button></p>}
      {family.chosen&&!append&&<div className="rounded-xl bg-primary-soft p-3">
        <p>{family.chosen.name} · {t.co.selected}</p>
        {family.chosen.flightOptionId&&<div>{t.co.option} · {family.chosen.flightOptionId===office?t.assisted:
          options.map(v=>independentFlights[v]===family.chosen?.flightOptionId?t[v]:null)}
          <button type="button" className={link+' ms-3'} disabled={busy||!!party[0].passport||!!photo}
            onClick={()=>{
              const target=family.chosen?.flightOptionId;
              const ticket=target===office?(party[0].profile.travelVersion?'saved':'pending'): options.find(v=>independentFlights[v]===target);
              if(ticket)setParty(now=>now.map((p,i)=>i===0?{...p,ticket}:p));
            }}>{t.annualDates.apply}</button>
        </div>}
      </div>}
      {append && (
        <div className="space-y-1">
          <h2 className="text-xl font-bold">{t.party.append}</h2>
          {party.length === 1 && (
            <p className="text-sm text-muted">
              {available.length || canAdd
                ? dynamic
                  ? t.party.appendDynamic
                  : t.party.appendHint
                : t.party.unavailable}
            </p>
          )}
        </div>
      )}
      {!append&&party.length>1&&party[0]?.emergencyContact&&emergencyValue(party[0].emergencyContact)&&
        <EmergencyBatch source={emergencyValue(party[0].emergencyContact)!} labels={t} disabled={busy}
          targets={party.flatMap((p,i)=>i&&emptyContact(p.emergencyContact)?[{id:p.profile.subjectId,name:nameOf(p,i)}]:[])}
          apply={async ids=>setParty(current=>current.map(p=>ids.includes(p.profile.subjectId)&&emptyContact(p.emergencyContact)
            ?{...p,emergencyContact:emergencyValue(current[0].emergencyContact)}:p))}/>}
      {!append && party.length > 1 && (
        <nav aria-label={t.applicant} className="flex flex-wrap gap-2">
          {party.map((p, i) => (
            <button type="button" key={p.profile.subjectId} className={pill} onClick={() => focusPerson(i)}>
              {nameOf(p, i)} · {isMissing(p, i) ? t.missingAnswer : p.ticket === 'pending' || isIndependent(p.ticket) ? t.passportLater : t.personComplete}
            </button>
          ))}
        </nav>
      )}
      {party.map((p, index) => {
        if (append && index === 0) return null;
        const update = (patch: Partial<Person>) =>
          setParty((current) => current.map((v, i) => (i === index ? {...v, ...patch} : v)));
        const assisted = p.ticket !== 'unselected' && !isIndependent(p.ticket);
        const original = index === 0 ? directory.passport : undefined;
        const documentFields = p.passport ?? original;
        const savedWithoutValues = p.ticket === 'saved' && !documentFields;
        return (
          <fieldset
            disabled={busy}
            key={p.profile.subjectId}
            data-annual-person={index}
            tabIndex={-1}
            className={participantCardClass}
          >
            <ParticipantForm
              identityOnly={index > 0 && awaitingChoice(p, policy.types)}
              labels={t}
              identity={
                <>
                  {index===0 && fields && family.enabled && !editProfile && !applicantIssue && !dirty ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <h3 className="text-lg font-bold">{nameOf(p,0)}</h3>
                        {basicDeadline}
                        <p className="text-sm text-muted">{fields.mobile} · {fields.birthDate}</p>
                      </div>
                      <button type="button" className={link} onClick={()=>showProfile(true)}>{t.party.edit} · {t.basicTitle}</button>
                    </div>
                  ) : index === 0 && fields && (
                    <ApplicantFields
                      signupDeadline={basicDeadline}
                      singleNameEnabled={directory.singleNameEnabled}
                      disabled={busy}
                      labels={t}
                      verifiedEmail={verifiedEmail}
                      value={fields}
                      originalGender={directory.editable.gender}
                      change={setFields}
                    />
                  )}
                  {index > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="min-w-0 text-lg font-bold wrap-anywhere">{nameOf(p, index)}</h3>
                        <button type="button" className={link} onClick={() => removePerson(index)}>
                          {t.removePerson}
                        </button>
                      </div>
                      {basicDeadline}
                    </div>
                  )}
                  {index > 0 && (
                    <GuestFields
                      singleNameEnabled={directory.singleNameEnabled}
                      remove={() => removePerson(index)}
                      types={optionsFor(index)}
                      locale={locale}
                      disabled={busy}
                      value={p}
                      change={update}
                      labels={t}
                    />
                  )}
                </>
              }
              emergency={{
                disabled: busy,
                value: p.emergencyContact,
                change: (emergencyContact) => update({emergencyContact}),
              }}
              flight={{
                title: travel?.Label ?? t.party.flight,
                deadline: basicDeadline,
                items: [
                  {id: 'assisted', label: t.assisted},
                  ...options.map((id) => ({id, label: t[id]})),
                ],
                value: assisted ? 'assisted' : p.ticket === 'unselected' ? undefined : p.ticket,
                change: (id) => {
                  if (id === 'assisted') update({ticket: p.profile.travelVersion ? 'saved' : 'pending'});
                  else {
                    if (index === 0) clearPhoto();
                    update({ticket: id as IndependentFlight, passport: undefined});
                  }
                },
              }}
              travel={assisted && <p className="text-sm text-muted">{t.party.delegate}</p>}
              stay={
                index === 0 &&
                showStay && (
                  <StayFields
                    signupDeadline={
                      <SectionDeadline labels={t} locale={locale} until={stayDeadlineOf(row) ?? row.activityUntil} signup />
                    }
                    eventId={eventId}
                    api={api}
                    labels={t}
                    value={stay}
                    change={changeStay}
                    familyUI={familyUI}
                    names={party.map(nameOf)}
                  />
                )
              }
              activity={
                <fieldset data-survey-person={index} className="min-w-0 space-y-3 border-t border-line pt-4">
                  <legend className="pe-3 text-lg font-bold">
                    {t.activityDetails}<span className="sr-only"> · {nameOf(p, index)}</span>
                  </legend>
                  <SectionDeadline labels={t} locale={locale} until={row.activityUntil} signup />
                  <Choices compact question={{
                    title: initial?.Label ?? t.party.first,
                    items: (initial?.Options ?? []).map((o) => ({id: o.ID, label: o.Label})),
                    value: p.firstTime,
                    change: (firstTime) => update({firstTime}),
                  }} />
                  {directory.needsEnabled && (
                    <NeedsField labels={t} needs={{
                      name: nameOf(p, index),
                      value: p.needs ?? '',
                      disabled: busy,
                      change: (needs) => update({needs}),
                    }} />
                  )}
                </fieldset>
              }
              passport={
                isIndependent(p.ticket) ? <div className="space-y-2 border-t border-line pt-4">
                  <h4 className="font-semibold">{t.passportLater}</h4>
                  <SectionDeadline labels={t} locale={locale} until={eventPassportDeadline(row)} signup />
                  <p className="text-sm text-muted">{t.eventPassportConsent}</p>
                </div> : assisted && (
                  <fieldset className="min-w-0 space-y-3 border-t border-line pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-lg font-bold">{t.passportTitle}</h4>
                      {p.ticket === 'saved' ? (
                        <span className="inline-flex items-center gap-1 text-sm text-muted">
                          <Check size={16} aria-hidden="true" />
                          {t.savedPassport}
                        </span>
                      ) : p.ticket === 'pending' ? (
                        <span className="text-sm text-muted">{t.optionalPassport}</span>
                      ) : (
                        <span className="text-sm text-muted">
                          {index === 0 && syncTravel ? t.savedSync : t.savedOnly}
                        </span>
                      )}
                    </div>
                    {basicDeadline}
                    {original && p.ticket === 'saved' && sync && (
                      <p className="text-sm text-muted">{t.passportPrefilled}</p>
                    )}
                    {p.ticket === 'pending' && documentFields && Object.values(documentFields).some(Boolean) && (
                      <p role="alert" className="rounded-lg border border-amber-500 bg-amber-500/10 p-3">
                        {t.passportNotUsed}
                      </p>
                    )}
                    {family.enabled && p.ticket==='pending' ?
                      <button type="button" className={link} onClick={()=>update({ticket:'manual',passport:documentFields??{}})}>{t.co.fillNow}</button> :
                    savedWithoutValues ? (
                      <>
                        <p className="text-sm text-muted">{index === 0 ? t.savedPassportPrivate : t.familyPassportPrivate}</p>
                        <button type="button" className={link} onClick={() => update({ticket: 'manual', passport: {}})}>
                          {t.amendPassport}
                        </button>
                      </>
                    ) : <PassportFields
                      disabled={busy}
                      locale={locale}
                      labels={t}
                      value={documentFields ?? {}}
                      optional={p.ticket !== 'manual'}
                      change={(passport) =>
                        update(
                          passportEdit(passport, original, !!p.profile.travelVersion, index === 0 && !!photo),
                        )
                      }
                    />}
                    {(!family.enabled||p.ticket!=='pending') && index === 0 && sync?.photoUpload && (
                      <PassportScan
                        key={scanKey}
                        locale={locale}
                        value={documentFields}
                        replaceable={original}
                        onPicking={onPicking}
                        onBusy={setScanning}
                        onPhoto={scanned}
                        onSelected={() => true}
                      />
                    )}
                    {(!family.enabled||p.ticket!=='pending') && index > 0 && (
                      <PassportScan
                        key={category(p)}
                        local={t.party}
                        labels={t}
                        locale={locale}
                        value={p.passport}
                        onPicking={(busy) => guestBusy('pick-' + p.profile.subjectId, busy)}
                        onBusy={(busy) => guestBusy('scan-' + p.profile.subjectId, busy)}
                        onFields={(fields) =>
                          update({ticket: 'manual', passport: {...p.passport, ...fields}})
                        }
                      />
                    )}
                    <div className="flex flex-wrap items-center gap-x-4 text-sm">
                      {p.ticket !== 'pending' && (
                        <button
                          className={link}
                          type="button"
                          disabled={index > 0 && guestScans.includes('scan-' + p.profile.subjectId)}
                          onClick={() => {
                            if (index === 0) clearPhoto();
                            update({ticket: 'pending', passport: {}});
                          }}
                        >
                          {t.deferPassport}
                        </button>
                      )}
                      {p.ticket !== 'saved' && p.profile.travelVersion && (
                        <button
                          className={link}
                          type="button"
                          disabled={index > 0 && guestScans.includes('scan-' + p.profile.subjectId)}
                          onClick={() => {
                            if (index === 0) clearPhoto();
                            update({ticket: 'saved', passport: undefined});
                          }}
                        >
                          {t.usePassport}
                        </button>
                      )}
                      {p.ticket === 'manual' && !complete(p.passport) && (
                        <p role="alert">{t.party.incomplete}</p>
                      )}
                      {index === 0 && confirmPassport ? (
                        <p className="text-muted">{t.confirmPassportHint}</p>
                      ) : (
                        p.ticket === 'manual' &&
                        complete(p.passport) && <span className="text-muted">{t.confirmTravel}</span>
                      )}
                    </div>
                  </fieldset>
                )
              }
            />
          </fieldset>
        );
      })}
      {(!family.enabled||append)&&(!append || party.length === 1) && party.length < 100 && (
        <>
          {directory?.familyUnavailable && (
            <p role="alert">
              {t.party.familyError}{' '}
              <button className={link} type="button" onClick={() => retry((n) => n + 1)}>
                {t.retry}
              </button>
            </p>
          )}
          {available.length ? (
            append ? (
              familyOptions
            ) : (
              <details>
                <summary className={link + ' cursor-pointer'}>＋ {t.party.guest}</summary>
                {familyOptions}
              </details>
            )
          ) : (
            canAdd && (
              <button
                className={link}
                type="button"
                disabled={busy}
                onClick={() => addPerson(newGuest(choices))}
              >
                ＋ {append ? (dynamic ? t.party.newDynamic : t.party.newGuest) : t.party.guest}
              </button>
            )
          )}
        </>
      )}
      {intakeClosed && row.mode==='live' && <p role="status">{t.closed}</p>}
      {!append && row.stayEnabled && locked && <p>{t.party.locked}</p>}
      {(!append || party.length > 1) && (
        <div className="space-y-2 border-t border-line pt-4">
          {family.enabled&&<p className="font-semibold">{t.applicant} · {append?1:party.length} {t.party.count}
            {family.data?.items.some(p=>p.direction==='sent'&&p.state==='pending')&& <span className="block text-sm font-normal">{family.data.items.filter(p=>p.direction==='sent'&&p.state==='pending').length} {t.party.count} · {t.co.pending} · {family.data.items.filter(p=>p.direction==='sent'&&p.state==='pending').map(p=>p.name).join('、')}</span>}
          </p>}
          <p id="annual-data-use" className="text-sm leading-relaxed text-muted">
            {t.party.dataUse}
          </p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
            <Checkbox
              name="dataUseConsent"
              required
              checked={dataUseConsent}
              disabled={busy}
              className="size-5 shrink-0 accent-primary-solid"
              aria-describedby="annual-data-use"
              onChange={(e) => consent(e.target.checked)}
            />
            {t.party.dataConfirm}
          </label>
        </div>
      )}
      {notice && <p role="alert">{notice}</p>}
      {missingPerson >= 0 && (
        <button className={link} type="button" onClick={() => focusPerson(missingPerson)}>
          {t.completeFirst} · {nameOf(party[missingPerson], missingPerson)} ·{' '}
          {missingPerson === 0 && applicantIssue
            ? applicantIssue
            : missingPerson > 0 && !guestReady(party[missingPerson])
              ? t.applicant
              : !emergencyValue(party[missingPerson].emergencyContact)
                ? t.emergency.title
                : incompletePassport(party[missingPerson])
                  ? t.passportTitle
                  : initial?.Label ?? t.party.first}
        </button>
      )}
      {(!append || party.length > 1) && (
        <Button
          type="submit"
          isDisabled={busy || !ready}
          className="min-h-12 w-full rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground disabled:opacity-50"
        >
          {busy
            ? t.registrationSending
            : append
              ? t.party.append
              : dirty || syncTravel
                ? t.syncAndRegister
                : t.confirmRegistration}
        </Button>
      )}
    </form>
  );
  return (
    <>
      {rechecking && <p role="status">{t.loading}</p>}
      {content}
    </>
  );
}

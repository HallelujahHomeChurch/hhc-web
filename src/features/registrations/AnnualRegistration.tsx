import {minimumPassportExpiry} from './deadlineDate';
import {useReleaseHold} from '@/lib/use-release-hold';
import {useProtectedDraft} from './ProtectedDraft';
import {useBeforeUnload} from './useBeforeUnload';
import type {Snapshot} from './participantChanges';
import {AddFamily} from './FamilyInvites';
import {validRegistrationName} from './registrationName';
import {SignupReview} from './SignupReview';
import {MemberMark} from './AnnualVisuals';
import {availableFamily,FamilyChoices,type AppendChoice} from './FamilyChoices';
import {restoredName} from './registrationName';
import {mayAppend,familyRequest,type FamilyAccess} from './household';
import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import {EmergencyBatch,emptyContact} from './EmergencyBatch';
import {emergencyValue} from './EmergencyFields';
import {awaitingChoice,canRefresh,guestPolicy,possibleGuests,category,adult,invalidGuestAge,guestLabel} from "./GuestPolicy";
import type {Locale} from '@/i18n/locales';
import {ApplicantFields, asInput, asProfile, changed, firstApplicantIssue} from './ApplicantFields';
import {PassportScan} from './PassportScan';
import {PassportScanReview} from '@hallelujahhomechurch/ui/passport';
import {PhotoPreview} from './AnnualPhotoControls';
import {memberPhotoCopy, photoCopy} from './annualPhotoCopy';
import {ArrowRight, CalendarDays, ChevronDown, Loader2} from 'lucide-react';
import {deadlinePassed, stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {eventPassportDeadline} from './AnnualDates';
import {SectionDeadline} from './SectionDeadline';
import {NeedsField, participantCardClass, ParticipantForm} from './ParticipantForm';
import {Choices} from './RegistrationControls';
import {GuestFields, guestName, newGuest} from './GuestFields';
import {panelProps,type AnnualPanel} from './AnnualTabs';
import {useStaySelection, StayFields, stayRequest, type Selection} from './Stay';
import {type Ref, useImperativeHandle, useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react';
import type {
  createRegistrationWindowsClient,
  RegistrationWindowMember,
  RegistrationWindowReceipt,
  RegistrationStayResult,
} from '@hallelujahhomechurch/operations-client';
import {
  answers,
  validId,
  canApply,
  currentWindow,
  allocateGuests,
  checkAnnualAuthorization,
  annualRetryAt,
  matchesAnnualSubmission,
  guestReady,
  validBirthday,
  validGuestEmail,
  validMobile,
  approval,
  first,
  flight,
  office,
  independentFlights,
  isIndependent,
  splitFlights,
  type IndependentFlight,
  person,
  profiles,
  saveProfile,
  type Editable,
  type Auth,
  type Person,
} from './annual';
import {
  completePassportInput,
  completeCurrentSplitPassport,
  passportEdit,
  samePassport,
  passportKeys,
  passportInputKeys,
  nameIssue,
  passportWire,
  passportNameKeys,
  isPassportDraft,
  keepScannedName,
  passportNeedsRenewal,
  type Passport,
} from './passport';
import {annualRequest} from './annualTransport';
import {annualStep} from './annualStep';
import {PassportFields, type Labels} from './PassportFields';

const removalPrompt = {
  'zh-Hant': '要移除這位家人嗎？這次填寫的資料和選取的照片都會清除。',
  'zh-Hans': '要移除这位家人吗？这次填写的资料和选择的照片都会清除。',
  en: 'Remove this family member? Their new entries and selected photo will be discarded.',
  ja: 'この家族を外しますか？今回入力した内容と選んだ写真は破棄されます。',
  ko: '이 가족을 제외할까요? 이번에 입력한 정보와 선택한 사진이 사라집니다.',
};
const receiptFound = {
  'zh-Hant': '已找到報名紀錄，請勿重複送出。',
  'zh-Hans': '已找到报名记录，请勿重复提交。',
  en: 'Registration record found. Please do not submit again.',
  ja: '申込記録が見つかりました。再送信しないでください。',
  ko: '신청 기록을 찾았습니다. 다시 제출하지 마세요.',
};

type Props = {
  selected?:AnnualPanel;
  selectPanel:(panel:AnnualPanel)=>void;
  delegatedRoomTarget?:(target: HTMLDivElement|null)=>void;
  family:FamilyAccess;
  appendMode?:AppendChoice;
  onAppendStored?: (expiresAt: number, position?: number) => void;
  leaving?: boolean;
  beforeReturn?:Ref<() => Promise<boolean>>;
  returnToEntry?:()=>void;
  appendStay?: Pick<RegistrationStayResult,'choice'|'locked'|'familyLocked'|'stayChangeUntil'|'pending'>;
  append?: string;
  locale: Locale;
  resume: number;
  row: RegistrationWindowMember;
  auth: Auth;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  labels: Labels;
  done: (r: RegistrationWindowReceipt, added?: string, syncStatus?: Snapshot['profileSyncStatus']) => void;
  records: () => void;
  refresh: () => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
};
// Keep only the operation ID and lease if the browser refuses a tab-storage write.
const unsavedSubmissions = new Map<string, string>();
function readPendingSubmission(key: string) {
  const prior = unsavedSubmissions.get(key);
  if (prior) return prior;
  try { return sessionStorage.getItem(key); }
  catch { return undefined; }
}
function rememberSubmission(key: string, value: string) {
  try { sessionStorage.setItem(key, value); }
  catch { unsavedSubmissions.set(key, value); }
}
function forgetPendingSubmission(key: string) {
  unsavedSubmissions.delete(key);
  try { sessionStorage.removeItem(key); }
  catch { /* A stale pointer still requires a matching receipt on re-entry. */ }
}
const link = 'min-h-11 text-left font-semibold text-primary underline';
const pill =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-[0.9375rem] accent-primary-solid has-checked:border-primary has-checked:bg-primary-soft';

export function AnnualRegistration({
  selected,selectPanel,delegatedRoomTarget,family,appendMode,appendStay,onAppendStored,returnToEntry,beforeReturn,leaving,
  locale,
  append,
  resume,
  row,
  auth,
  api,
  labels: t,
  done,
  records,
  refresh,
  busy,
  setBusy,
}: Props) {
  const {eventId, eventVersion, programRevision, surfaceRevision} = row;
  const minimumExpiry = minimumPassportExpiry(row);
  const photoLabels = memberPhotoCopy[locale];
  const [dataUseConsent, consent] = useState(false);
  const locked = 'stayLocked' in row && row.stayLocked === true;
  const showStay = !append && canApply(row) && !!row.stayEnabled && !locked;
  const [directory, setDirectory] = useState<Awaited<ReturnType<typeof profiles>>>();
  const basicClosed = useStayDeadline(row.basicUntil);
  const otherClosed = useStayDeadline(eventPassportDeadline(row));
  const cutoffPassed = (p: Person) => p.independent ? otherClosed : basicClosed;
  const [peopleDraft, setParty] = useState<Person[]>([]);
  // A cutoff can pass with the form open or while an encrypted draft was suspended.
  const party = peopleDraft.map(p => p.ticket==='pending' && cutoffPassed(p)
    ? {...p, ticket:'manual' as const, passport:{}} : p);
  // Never persist consent in a restored draft or transfer it to a different guest.
  const [jointChoice, setJointChoice] = useState('');
  const [helpers,setHelpers]=useState<Record<string,string>>({});
  const [reviewedGuests, setReviewedGuests] = useState('');
  const guestKey = party.length > 1 ? JSON.stringify([eventId,eventVersion,append,
    party.slice(1).map(p => [p.profile.subjectId,guestName(p),p.guest?.birthDate])]) : '';
  const guestsReviewed = !!guestKey && reviewedGuests === guestKey;
  const addedGuest = append && party.length === 2 ? party[1] : undefined;
  const birthday = addedGuest?.guest?.birthDate;
  const kind = addedGuest?.profile.kind;
  const eligible = addedGuest && (kind === 'elder' || kind === 'child') &&
    (addedGuest.local || addedGuest.profile.missingFields?.includes('birthday')
      ? validBirthday(birthday) && adult(birthday) === (kind === 'elder')
      : addedGuest.profile.jointEligible === true);
  const joint = eligible && family.enabled ? family.data?.items.find(item =>
    item.state === 'active' && item.joint && item.jointName?.trim() && item.jointScopeId && validId(item.jointScopeId)) : undefined;
  const jointKey = joint && addedGuest ? JSON.stringify([eventId,eventVersion,append,joint.scopeId,
    joint.jointScopeId,addedGuest.profile.subjectId,guestName(addedGuest),addedGuest.guest?.birthDate]) : '';
  const shareAppend = !!jointKey && jointChoice === jointKey;
  const helpersAvailable=family.enabled&&!joint ? family.data?.linked.filter(l=>l.canHelp&&validId(l.linkId)&&l.displayName?.trim())??[] : [];
  function helperKey(p:Person){
    return JSON.stringify([guestKey,p.profile.subjectId,helpersAvailable.map(l=>[l.linkId,l.displayName])]);
  }
  function canHelp(p:Person){
    const kind=p.profile.kind;
    const birthday=p.guest?.birthDate;
    return (kind==='child'||kind==='elder')&&(p.local||p.profile.missingFields?.includes('birthday')
      ? validBirthday(birthday)&&adult(birthday)===(kind==='elder') : p.profile.jointEligible===true);
  }
  const policy = guestPolicy(row);
  const dynamic = !!policy.revision && (policy.types.length !== 2 || policy.types.some(t=>t.typeId!=='child' && t.typeId!=='elder'));
  const optionsFor = (except = -1) => possibleGuests(policy.types,party.filter((_,i)=>i!==except),row.participants??[]);
  const choices = optionsFor();
  const canAdd = directory?.guestEnabled && choices.length>0;
  const ruleFor = (p:Person) => policy.types.find(t=>t.typeId===category(p))?.rule;
  const form = useRef<HTMLFormElement>(null);
  const focusAfterChange = useRef<number | null>(null);
  const [selectedSubject, selectSubject] = useState<string>();
  const switching = family.enabled && !append && party.length > 1;
  const activePerson = switching ? Math.max(0, party.findIndex(p => p.profile.subjectId === selectedSubject)) : 0;
  const afterSwitch = useRef<(() => void) | null>(null);
  // Keep all controlled editors mounted (including photo and recovery state),
  // but move focus only after the requested participant becomes visible.
  function activate(index: number, focus: () => void) {
    if (!switching || activePerson === index) return focus();
    afterSwitch.current = focus;
    selectSubject(party[index].profile.subjectId);
  }
  useLayoutEffect(() => {
    const focus = afterSwitch.current;
    afterSwitch.current = null;
    focus?.();
  }, [activePerson]);
  const reviewRef = useRef<HTMLDivElement>(null);
  const stayRef = useRef<HTMLDivElement>(null);
  function showRoom(selector?: string) {
    selectPanel('stay');
    requestAnimationFrame(() => jumpTo((selector && stayRef.current?.querySelector<HTMLElement>(selector)) || stayRef.current));
  }
  function jumpTo(element: HTMLElement | null) {
    element?.focus({preventScroll: true});
    element?.scrollIntoView?.({block: 'start'});
  }
  function revisit(index: number) {
    activate(index, () => jumpTo(form.current?.querySelector<HTMLElement>(`[data-annual-person="${index}"]`) ?? null));
  }
  function focusPerson(id: number) {
    activate(id, () => focusField(id));
  }
  function focusField(id: number) {
    const section = form.current?.querySelector<HTMLElement>('[data-annual-person="' + id + '"]');
    if (!section) return;
    if (typeof missingFields[id] === 'object') {
      const check = section.querySelector<HTMLElement>('[data-passport-check] button, [data-passport-check] input');
      if (check) {
        check.focus({preventScroll: true});
        check.closest('[data-passport-check]')?.scrollIntoView?.({block: 'center'});
        return;
      }
    }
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
    const control = target === section ? null : target.querySelector<HTMLElement>('[role="spinbutton"], button') ??
      target.querySelector<HTMLElement>('input:checked') ?? target.querySelector<HTMLElement>('input');
    (control ?? target).focus();
    target?.scrollIntoView?.({block: 'center'});
  }
  function addPerson(p: Person) {
    beginFilling();
    focusAfterChange.current = party.length;
    setParty([...party, p]);
  }
  function requestRemoval(index: number) {
    const p = party[index];
    const subject = p.profile.subjectId;
    const entered = p.registrationName !== p.profile.registrationName || p.guestPhone?.raw ||
      Object.values(p.guest ?? {}).some(Boolean) || !emptyContact(p.emergencyContact) || p.needs ||
      p.firstTime || p.independent || p.ticket !== person(p.profile).ticket ||
      Object.values(p.passport ?? {}).some(Boolean) || guestPhotos[subject] || guestScans.includes('scan-' + subject);
    if (!entered || window.confirm(removalPrompt[locale])) removePerson(index);
  }
  // Linking a spouse through GuestMembershipHint already confirms the discard.
  function removePerson(index: number) {
    if(appendMode&&returnToEntry){recovery.discard();returnToEntry();return;}
    beginFilling();
    focusAfterChange.current = index + 1 < party.length ? index : index - 1;
    consent(false);
    clearGuestPhoto(party[index].profile.subjectId);
    setParty(party.filter((_, i) => i !== index));
  }
  const focusChangedPerson=useEffectEvent(focusPerson);
  useEffect(() => {
    if (focusAfterChange.current === null) return;
    focusChangedPerson(focusAfterChange.current);
    focusAfterChange.current = null;
  }, [party.length]);
  const [fields, setFields] = useState<Editable>();
  const {stay, changeStay, needsSelection, familyUI, edited: stayEdited, reset: resetStay} = useStaySelection(
    api,
    eventId,
    showStay,
    party.slice(1).map((p) => ({
      subjectId: p.profile.subjectId,
      name: guestName(p),
      required: p.profile.kind === 'child' || (ruleFor(p)==='ageBased' && !adult(p.guest?.birthDate)),
    })),
    resume,
    undefined,
    validBirthday(fields?.birthDate) && adult(fields?.birthDate),
  );
  const [editProfile,showProfile] = useState(false);
  const [error, setError] = useState<
    'groupChanged' | 'profile' | 'submit' | 'checkParty' | 'syncUnknown' | 'staleProfile' | 'profileSaved' | 'noUpdate' | 'checkProfile'
  >();
  const [notice, setNotice] = useState('');
  const [retryAt, setRetryAt] = useState<string>();
  type Attempt = {operationId: string; subjectId: string; added?: string; checkSync: boolean; lease?: number};
  const [lastAttempt, setLastAttempt] = useState<Attempt>();
  const [lookupMessage, setLookupMessage] = useState('');
  const waitOver = useStayDeadline(retryAt);
  const waiting = !!retryAt && !waitOver;
  const [photoProgress, setPhotoProgress] = useState<{current: number; total: number}>();
  const [slowSubmit, setSlowSubmit] = useState(false);
  const edits = fields && asProfile(fields);
  const dirty = !append && !!(directory && edits && changed(directory.editable, edits));
  const nameEdited = !append && !!directory && edits?.registrationName !== directory.editable.registrationName;
  const recognized = useRef<Passport>({});
  const [photo, setPhoto] = useState<string>();
  const [sourcePhoto, setSourcePhoto] = useState<string>();
  const [guestPhotos, setGuestPhotos] = useState<Record<string, string | undefined>>({});
  const [guestScanKeys,setGuestScanKeys]=useState<Record<string,number>>({});
  function clearGuestPhoto(subject:string){
    setGuestPhotos(current=>{const next={...current};delete next[subject];return next});
    setGuestScanKeys(current=>({...current,[subject]:(current[subject]??0)+1}));
  }
  const eventPhotos = !!directory?.eventPhotoEnabled;
  const photoRequired = (p: Person) => !!directory?.eventPhotoRequired && p.ticket !== 'pending';
  const localImage = (index: number) => index === 0 ? photo : guestPhotos[party[index].profile.subjectId];
  const selectedPhoto = (index: number) => party[index].ticket === 'pending' ? undefined : localImage(index);
  const needsPhotoCheck = (p: Person, index: number) => eventPhotos && !!selectedPhoto(index) &&
    (p.ticket === 'saved' || !!p.photoReview || (index === 0 && p.ticket === 'manual' && !!directory?.passport?.passportNumber &&
      p.passport?.passportNumber === directory.passport.passportNumber));
  const [picking, onPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [guestScans, setGuestScans] = useState<string[]>([]);
  function guestBusy(id: string, busy: boolean) {
    setGuestScans((ids) => (busy ? [...ids, id] : ids.filter((key) => key !== id)));
  }
  const [scanKey, resetScan] = useState(0);
  const sync = directory?.passportSync;
  const applicant = party[0];
  // The optional event alias can change while retaining the same official document.
  const sameSavedDocument = !!applicant?.passport && !!directory?.passport &&
    samePassport({...applicant.passport, passportAlias: undefined}, {...directory.passport, passportAlias: undefined});
  const savedPhotoDocument = applicant?.ticket === 'saved' || applicant?.ticket === 'manual' && sameSavedDocument;
  const reusablePhoto = eventPhotos && !!sourcePhoto && sourcePhoto === sync?.photoVersion && savedPhotoDocument && !!applicant?.profile.travelVersion;
  // A saved version alone does not mean the person has seen the document.
  const confirmPassport = !append && !applicant?.independent && applicant?.profile.kind === 'self' && (
    (applicant.ticket === 'saved' && completeCurrentSplitPassport(directory?.passport, minimumExpiry)) ||
    (applicant.ticket === 'manual' && completeCurrentSplitPassport(applicant.passport, minimumExpiry))
  );
  const syncableName = !sync?.version || (!!directory?.passport && !nameIssue(directory.passport));
  const syncTravel = !!sync && syncableName && !append && !applicant?.independent && applicant?.ticket === 'manual' &&
    completeCurrentSplitPassport(applicant.passport) && (!sameSavedDocument || !!photo);
  const clearPhoto = () => {
    recognized.current = {};
    setPhoto(undefined);
    setSourcePhoto(undefined);
    setScanning(false);
    resetScan((n) => n + 1);
    onPicking(false);
  };
  function scanned(image: string | undefined, values?: Passport) {
    beginFilling();
    const previous = recognized.current;
    const suggested: Passport = {};
    // Limit removal and replacement to values we actually filled. Manual
    // corrections may have landed while the selected image was being encoded.
    for (const key of Object.keys(values ?? {}) as (keyof Passport)[]) {
      const current = party[0]?.passport?.[key];
      if (!current || current === previous[key] || current === directory?.passport?.[key])
        suggested[key] = values?.[key];
    }
    keepScannedName(suggested, directory?.passport);
    recognized.current = suggested;
    setPhoto(image);
    setParty((current) =>
      current.map((person, i) => {
        if (i !== 0 || person.ticket === 'unselected' || (person.ticket === 'pending' && !cutoffPassed(person))) return person;
        const original = directory?.passport;
        const passport = {...(person.passport ?? original)};
        if (!image) {
          const nameEdited = passportNameKeys.some(key => passport[key] !== previous[key]);
          for (const key of Object.keys(previous) as (keyof Passport)[]) {
            if (nameEdited && passportNameKeys.some(part => part === key)) continue;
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
    if (!party.length || (appendMode && party.length === 1 && directory?.familyUnavailable)) {
      const applicant = person(data.family[0]);
      const selected = append && appendMode && appendMode !== 'manual'
        ? availableFamily(data.family,choices,row).find(p=>p.subjectId===appendMode.subjectId)
        : undefined;
      setParty([
        applicant,
        ...(selected?[person(selected)]:append&&appendMode==='manual'&&data.guestEnabled&&choices.length
          ?[newGuest(choices)]:[]),
      ]);
      setFields(asInput(data.editable));
    } else {
      let changed = false;
      const next = party.flatMap((p, index): Person[] => {
        // A self-only fallback cannot establish that a family member was removed.
        if (index > 0 && data.familyUnavailable) return [p];
        if (p.local && data.guestEnabled) return [data.needsEnabled ? p : {...p, needs: undefined}];
        const profile = data.family.find(
          (f) => f.subjectId === p.profile.subjectId && f.kind === p.profile.kind,
        );
        if (!profile) {
          changed = true;
          if(index>0)clearGuestPhoto(p.profile.subjectId);
          return [];
        }
        if (
          profile.basicVersion !== p.profile.basicVersion ||
          profile.additionalVersion !== p.profile.additionalVersion ||
          ((eventPhotos || p.ticket === 'saved') && profile.travelVersion !== p.profile.travelVersion) ||
          (index === 0 &&
            !p.independent && p.ticket === 'manual' &&
            (sync?.version !== data.passportSync?.version ||
              sync?.photoVersion !== data.passportSync?.photoVersion ||
              sync?.photoUpload !== data.passportSync?.photoUpload))
        ) {
          changed = true;
          if (index === 0) {
            clearPhoto();
            setFields({...asInput(data.editable),...(nameEdited&&fields&&{registrationName:fields.registrationName})});
          } else clearGuestPhoto(p.profile.subjectId);
          return [
            {
              ...person(profile),
              ...(p.registrationName !== p.profile.registrationName && {registrationName:p.registrationName}),
              firstTime: p.firstTime,
              emergencyContact: p.emergencyContact,
              needs: data.needsEnabled ? p.needs : undefined,
              independent:p.independent,
              ...(p.ticket === 'unselected' || p.ticket === 'pending' ? {ticket: p.ticket} : {}),
            },
          ];
        }
        return [{...p, profile, needs: data.needsEnabled ? p.needs : undefined}];
      });
      if (next[0]?.profile.kind !== 'self') {
        clearPhoto();
        setGuestPhotos({});
        setParty([]);
        setFields(undefined);
        setDirectory(undefined);
        setError('profile');
        return;
      }
      if (next.length < party.length) consent(false);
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
    annualStep(signal, step => profiles({eventId, eventVersion, programRevision, surfaceRevision}, auth, step))
      .then((data) => {
        if (signal.aborted) return;
        accept(data);
      })
      .catch(() => {
        if (!signal.aborted) setError('profile');
      });
    return () => controller.abort();
  }, [eventId, eventVersion, programRevision, surfaceRevision, valid, auth, attempt, resume]);
  useEffect(() => () => {
    // A directory refresh can mount the receipt before submit returns.
    if (pending.current) {
      pending.current.abort();
      setBusy(false);
    }
  }, [setBusy]);
  const verifiedEmail = !!edits?.email && !party[0]?.profile.missingFields?.includes('email');
  const applicantIssue = !append && fields
    ? firstApplicantIssue(fields, t) ?? (!verifiedEmail ? t.profileFields.email : undefined)
    : undefined;
  const incompletePassport = (p: Person) =>
    p.ticket === 'manual' ? !completePassportInput(p.passport) : p.ticket === 'pending' && cutoffPassed(p);
  const photoChecks = party.map((p, index) => {
    if (!needsPhotoCheck(p, index)) return;
    const values = p.passport ?? (index === 0 ? directory?.passport : undefined);
    const differences = passportInputKeys.filter(key => p.photoReview?.[key] && p.photoReview[key] !== values?.[key]);
    return {differences, prompt: differences.length ? t.reviewPassportDifferences : t.confirmSamePassport};
  });
  const missingFields = party.map((p, index) => {
    if (index === 0 && append) return undefined;
    if (index === 0 && applicantIssue) return applicantIssue;
    if (index > 0) {
      if (awaitingChoice(p, policy.types)) return t.applicant;
      if (!validRegistrationName(p.registrationName)) return t.profileFields.name;
      const checkBirthday = p.guest?.birthDate || p.local || p.profile.missingFields?.includes('birthday');
      if ((checkBirthday && !validBirthday(p.guest?.birthDate)) || invalidGuestAge(p, ruleFor(p)))
        return t.profileFields.birthday;
      if ((p.local || p.profile.missingFields?.includes('gender')) && !p.guest?.gender) return t.profileFields.gender;
      if (p.guest?.mobile !== undefined) {
        if (!validMobile(p.guest.mobile)) return t.profileFields.phone;
        if (!validGuestEmail(p.guest.email)) return t.party.contact;
      }
      if (p.profile.kind === 'eventGuest' && !p.proxyConfirmed) return t.proxyConfirmation;
      if (!guestReady(p) || !optionsFor(index).some(t => t.typeId === category(p))) return t.applicant;
    }
    if (p.ticket === 'unselected') return travel?.Label ?? t.party.flight;
    if (!emergencyValue(p.emergencyContact)) return t.emergency.title;
    if (photoRequired(p) && !(eventPhotos && (selectedPhoto(index) || (index === 0 && reusablePhoto))))
      return photoLabels.title;
    if (incompletePassport(p)) return t.passportTitle;
    if (photoChecks[index] && !p.photoConfirmed) return photoChecks[index];
    if (!p.firstTime) return initial?.Label || t.party.first;
  });
  const missingPerson = missingFields.findIndex(field => field !== undefined);
  const firstMissing = missingFields[missingPerson];
  const progressLabel = (index: number) => {
    const field = missingFields[index];
    return typeof field === 'string' ? t.missingAnswer + ' · ' + field : field?.prompt;
  };
  const intakeClosed=useStayDeadline(row.closesAt);
  const stayClosed=useStayDeadline(stayDeadlineOf(appendStay)??stayDeadlineOf(row)??row.activityUntil);
  const familyRetry = directory?.familyUnavailable && (party.length > 1 || !!appendMode);
  const rechecking = resume !== verifiedResume || attempt !== checkedAttempt;
  const hideForm = rechecking || !!error || familyRetry;
  const started=!!(nameEdited||dirty||party.length>1||
    (showStay && stayEdited && stay.choice !== 'friends')||(!append&&applicant&&(
    applicant.independent||applicant.firstTime||applicant.needs||applicant.emergencyContact||applicant.passport||
    applicant.ticket!==person(applicant.profile).ticket)));
  const [draftStarted, setDraftStarted] = useState(false);
  useReleaseHold(busy || draftStarted || picking || scanning || guestScans.length > 0);
  const localPhoto = !!photo || Object.values(guestPhotos).some(Boolean);
  useBeforeUnload(!busy && localPhoto);
  const interacted = useRef(false);
  // Focus, scrolling and navigation can happen before the protected draft arrives.
  function beginFilling() {
    interacted.current = true;
    setDraftStarted(true);
    if (recovery.restored) recovery.dismissRestored();
  }
  const canResumeDraft = append ? mayAppend(family.data)&&family.data?.supported&&(!appendMode||party.length===2)
    : family.data?.open&&!family.data.registered;
  // Resolve every saved subject against the new directory. Do not restore
  // consent, a passport image, saved credentials or an invitation code.
  const inputs=party.map(({profile,registrationName,local,typeId,guest,guestPhone,needs,firstTime,emergencyContact,ticket,independent,passport})=>({
    subjectId:profile.subjectId,...(profile.kind!=='self'&&{registrationName}),local,typeId,guest,guestPhone,needs,firstTime,emergencyContact,ticket,independent,passport,
  }));
  type SavedSignup={inputs:typeof inputs;fields?:Editable;stay?:Selection};
  const draftVersion=[programRevision,surfaceRevision,row.receipt?.entryVersion,row.closesAt,policy.revision,locked,
    directory?.family.map(f=>[f.subjectId,f.basicVersion,f.additionalVersion,f.travelVersion,f.kind,f.missingFields]),
    sync?.version,sync?.photoVersion,directory?.guestEnabled,directory?.needsEnabled];
  const recovery=useProtectedDraft<SavedSignup>({
    auth,target:{eventId,eventVersion,entryId:append,subjectId:append?applicant?.profile.subjectId:undefined,kind:append?'append':'signup'},
    partition:append&&appendMode ? (appendMode==='manual'?'manual':appendMode.subjectId):undefined,
    enabled:family.enabled&&valid&&!!directory&&!!applicant,
    paused:busy||rechecking||directory?.familyUnavailable||!!error||intakeClosed||picking||scanning||!!guestScans.length||family.pending||!canResumeDraft,
    restoreWhen:!draftStarted&&!familyUI.loading?'signup':undefined,
    // The old draft digest ended with a boolean for the retired name editor.
    // All scope, consent and record revisions remain identical on both reads.
    version:[...draftVersion,true], previousNameEditor:true,
    values:draftStarted&&started?{inputs,fields:dirty||nameEdited?fields:undefined,stay:showStay&&!stay.leaveFamily&&stay.choice!=='friends'?{choice:stay.choice,familySubjects:stay.familySubjects}:undefined}:undefined,
    restore(value){
      if(interacted.current||pending.current)return null;
      if(!directory||!Array.isArray(value.inputs)||!value.inputs.length||value.inputs.length>(append?2:100)||
        value.inputs[0].subjectId!==directory.family[0].subjectId||value.inputs[0].local||
        new Set(value.inputs.map(p=>p.subjectId)).size!==value.inputs.length)return false;
      const guest=value.inputs[1];
      if(append&&appendMode&&(!guest||(appendMode==='manual'?!guest.local:guest.local||guest.subjectId!==appendMode.subjectId)))return false;
      const next:Person[]=[];
      for(const saved of value.inputs){
        const {subjectId,local,...edits}=saved;
        if(edits.passport!==undefined&&!isPassportDraft(edits.passport))return false;
        const type=policy.types.find(t=>t.typeId===saved.typeId);
        if(!validId(subjectId)||(local&&(!type||!directory.guestEnabled)))return false;
        const profile=local&&type?{...newGuest([type]).profile,subjectId}:directory.family.find(f=>f.subjectId===subjectId);
        if(!profile||(!directory.needsEnabled&&edits.needs))return false;
        if(append && !next.length) { next.push(person(profile)); continue; }
        if (isIndependent(edits.ticket)) {
          edits.independent = edits.ticket;
          edits.ticket = 'pending';
        }
        if (edits.independent && !options.includes(edits.independent)) return false;
        if (!['manual','saved','pending'].includes(edits.ticket)) edits.ticket='unselected';
        const registrationName = profile.kind==='self' ? profile.registrationName :
          edits.registrationName ?? restoredName(edits.guest??{},profile);
        if(edits.guest){
          const {gender,birthDate,mobile,email}=edits.guest;
          edits.guest=gender||birthDate||mobile!==undefined?{
            ...(gender&&{gender}),...(birthDate&&{birthDate}),...(mobile!==undefined&&{mobile,email})}:undefined;
        }
        next.push({...edits,profile,local,registrationName});
      }
      if(!canRefresh(policy.types,policy.types,next,row.participants??[]))return false;
      setDraftStarted(true);
      clearPhoto();
      consent(false);
      setJointChoice('');setHelpers({});
      setFields(asInput(!append&&value.fields?{...value.fields,email:directory.editable.email,
        registrationName:restoredName(value.fields,directory.editable)}:directory.editable));
      setParty(next);
      if(!familyUI.inherited&&value.stay&&value.stay.choice!=='friends'){
        changeStay({choice:value.stay.choice});
        if(value.stay.choice==='family'){
          const ids=value.stay.familySubjects??[];
          for(const id of new Set([...familyUI.relatives.map(p=>p.subjectId),...next.slice(1).map(p=>p.profile.subjectId)]))familyUI.toggle(id,ids.includes(id));
        }
      }
      return true;
    },
  });
  const photoAtRisk = localPhoto || picking || scanning || guestScans.length > 0;
  useImperativeHandle(photoAtRisk || (draftStarted && started) ? beforeReturn : null, () => async () => {
    const stored = !draftStarted || !started || await recovery.flush();
    if (photoAtRisk && !window.confirm(stored ? t.drafts.leavePhoto : t.drafts.leaveBoth)) return false;
    if (!stored) return photoAtRisk || window.confirm(t.drafts.leaveUnsaved);
    const expiresAt = recovery.storedUntil();
    if (expiresAt && append && appendMode && party.length === 2 && directory) {
      if (appendMode === 'manual') onAppendStored?.(expiresAt);
      else {
        const candidates = availableFamily(directory.family, optionsFor(1), row);
        const index = candidates.findIndex(p => p.subjectId === appendMode.subjectId);
        if (index >= 0 && party[1].profile.subjectId === appendMode.subjectId) onAppendStored?.(expiresAt, index + 1);
      }
    }
    return true;
  });
  const stayBlocked = showStay && (needsSelection || (stay.code !== undefined && !stay.checked));
  function discardRestoredDraft() {
    recovery.discard();
    if (!directory) return;
    interacted.current = false;
    setDraftStarted(false);
    clearPhoto();
    setGuestPhotos({});
    consent(false);
    setJointChoice('');setHelpers({});
    setNotice('');
    resetStay();
    showProfile(false);
    const initialApplicant = person(directory.family[0]);
    const selected =
      append && appendMode && appendMode !== 'manual'
        ? availableFamily(directory.family, choices, row).find((p) => p.subjectId === appendMode.subjectId)
        : undefined;
    setParty([
      initialApplicant,
      ...(selected
        ? [person(selected)]
        : append && appendMode === 'manual' && directory.guestEnabled && choices.length
          ? [newGuest(choices)]
          : []),
    ]);
    setFields(asInput(directory.editable));
  }
  const appendIssue = append && family.enabled && (
    row.participants?.some(p => p.pendingStay) ? t.familyAdd.stayPending :
    row.participants?.some(p => p.state === 'append_pending') ? t.familyAdd.appendPending :
    row.participants?.some(p => p.subjectId === addedGuest?.profile.subjectId) ? t.familyAdd.reselect : undefined
  );
  const ready = !appendIssue && (!family.enabled||(append?mayAppend(family.data)&&family.data?.supported:(!family.data?.registered)))&&!family.pending&&(!intakeClosed || row.mode!=='live') &&
    !waiting && !familyRetry && dataUseConsent &&
    !picking &&
    !scanning &&
    guestScans.length === 0 &&
    (!append || party.length === 2) &&
    !stayBlocked &&
    (eventPhotos || !photo || applicant?.independent || (syncTravel && sync?.photoUpload)) &&
    party.length > 0 &&
    missingPerson === -1;
  const pendingKey = ['annual-submission', eventId, eventVersion, party[0]?.profile.subjectId].join('/');
  const forgetSubmission = () => forgetPendingSubmission(pendingKey);
  const stillOpen = (current: RegistrationWindowMember) =>
    canApply(current) && current.programRevision === programRevision && current.surfaceRevision === surfaceRevision &&
    'annualConsent' in current && current.annualConsent === true;
  async function acceptReceipt(record: RegistrationWindowMember, sent: Attempt, signal: AbortSignal) {
    const {operationId, subjectId, added, checkSync} = sent;
    const receipt = record.receipt;
    if (!receipt || subjectId !== party[0]?.profile.subjectId ||
        !matchesAnnualSubmission(record, sent, append, added)) {
      const original = append && receipt?.entryId === append && receipt.mode === 'live' &&
        (receipt.state === 'confirmed' || receipt.state === 'pending') && subjectId === party[0]?.profile.subjectId &&
        record.participants?.some(p => p.position === 1 && p.subjectId === subjectId && p.state === 'active');
      if (append) setLookupMessage(original ? t.appendUnconfirmed : t.submissionLookupFailed);
      setError('checkParty');
      return;
    }
    let syncStatus: Snapshot['profileSyncStatus'];
    if (checkSync) {
      try {
        const result = await annualStep(signal, step => annualRequest({
          action: 'annual_result', eventId, entryId: receipt.entryId, operationId, subjectId,
        }, auth, step)) as Pick<Snapshot, 'profileSyncStatus'>;
        signal.throwIfAborted();
        syncStatus = result.profileSyncStatus;
      } catch {
        // Keep the original operation and lease. Only retry the lookup.
        if (!signal.aborted) setError('syncUnknown');
        return;
      }
      forgetSubmission();
    }
    recovery.discard();
    done(receipt, added, syncStatus);
  }
  function prepareRetry(message = t.submitConflict) {
    consent(false);
    setNotice(message);
    if (showStay && stay.choice === 'friends' && stay.checked) {
      changeStay({choice: 'friends', code: stay.code, leaveFamily: stay.leaveFamily});
    }
  }
  // An explicit lookup never calls submit, renews a lease or stages another photo.
  async function checkSubmission() {
    if (!lastAttempt || document.hidden || busy || pending.current || rechecking || leaving) return;
    const controller = new AbortController();
    pending.current = controller;
    const {signal} = controller;
    setBusy(true);
    setLookupMessage('');
    try {
      const {rows} = await annualStep(signal, step => api.query({}, step));
      signal.throwIfAborted();
      const record = rows.find(r => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion);
      if (record?.receipt) await acceptReceipt(record, lastAttempt, signal);
      else if (error === 'syncUnknown') setLookupMessage(t.submissionLookupFailed);
      else if (record && stillOpen(record)) {
        // Restore edits only when the same lease still guards a new submission.
        const retry = lastAttempt.lease && annualRetryAt(lastAttempt.lease);
        if (error === 'submit' && retry && !append) {
          setError(undefined);
          setRetryAt(retry);
          prepareRetry();
        }
        setLookupMessage(t.submissionNotFound);
      } else setLookupMessage(t.submissionLookupFailed);
    } catch {
      if (!signal.aborted) setLookupMessage(t.submissionLookupFailed);
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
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
    const query = () => annualStep(signal, step => api.query({}, step));
    const account = (body: Record<string, unknown>) => annualStep(signal, step => annualRequest(body, auth, step));
    const confirmedContact = !append && directory?.confirmedContactEnabled && (eventPhotos || !photo) ? edits : undefined;
    let submitted: Attempt | undefined;
    setLastAttempt(undefined);
    setLookupMessage('');
    setBusy(true);
    setPhotoProgress(undefined);
    const slow = window.setTimeout(() => setSlowSubmit(true), 5000);
    signal.addEventListener('abort', () => window.clearTimeout(slow), {once: true});
    let added: string | undefined;
    let reviewing = false;
    let sending = false;
    let staging: number | undefined;
    let authorizedUntil: number | undefined;
    let writing = false;
    let saved = false;
    let authorizedTravel = false;
    setNotice('');
    try {
      const prior = !append && readPendingSubmission(pendingKey);
      if (prior === undefined) {
        // Storage is unreadable. Require a fresh open window without a receipt before writing.
        const result = await query().catch(() => undefined);
        signal.throwIfAborted();
        const current = result?.rows.find(r => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion);
        if (!current || current.receipt || !stillOpen(current)) {
          setError(current?.receipt ? 'checkParty' : 'submit');
          return;
        }
      }
      if (prior) {
        const [operationId, lease] = prior.split('/');
        if (!validId(operationId) || !Number.isFinite(Number(lease))) {
          forgetSubmission();
        } else {
          const lookup = await query().catch(() => undefined);
          const record = lookup?.rows.find(r => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion);
          const subjectId = party[0].profile.subjectId;
          signal.throwIfAborted();
          const sent = {operationId, subjectId, checkSync: true, lease: Number(lease)};
          setLastAttempt(sent);
          if (record?.receipt) {
            try { await acceptReceipt(record, sent, signal); }
            catch { if (!signal.aborted) setError('submit'); }
            return;
          }
          // A stale tab cannot use an earlier lease to submit a new operation.
          if (!record || !stillOpen(record)) {
            setError('submit');
            return;
          }
          const retry = annualRetryAt(Number(lease));
          if (!retry) { setError('submit'); return; }
          if (!deadlinePassed(Date.parse(retry))) {
            setRetryAt(retry);
            return;
          }
          forgetSubmission();
        }
      }
      if(append&&family.enabled){
        const updated=await annualStep(signal, step => familyRequest<import('./household').FamilyData>(
          auth, family.scope, 'list', {}, step,
        )).catch(()=>undefined);
        signal.throwIfAborted();
        if (shareAppend && !updated?.items.some(item=>item.state==='active' && item.joint &&
          item.scopeId===joint?.scopeId && item.jointScopeId===joint?.jointScopeId)) {
          setJointChoice('');setHelpers({});
          family.refresh();
          setNotice(t.co.unavailable);
          return;
        }
        if(!mayAppend(updated)||!updated?.supported){
          family.refresh();
          setNotice(!updated?t.co.unavailable:!updated.open?t.co.late:t.co.stopHelp);
          return;
        }
      }
      const names=new Set<string>();
      for(const p of party.slice(1)){
        if(!p.guest?.birthDate||adult(p.guest.birthDate)||!guestName(p))continue;
        const key=p.guest.birthDate+'/'+guestName(p).normalize('NFKC').toLowerCase().replace(/\s/g,'');
        if(!guestsReviewed&&names.has(key)){setReviewedGuests(guestKey);setNotice(t.co.verifyGuest);return;}
        names.add(key);
      }
      if (showStay && confirmedContact && await annualStep(signal, step => familyUI.changedBeforeSubmit(step))) {
        consent(false);
        setNotice(t.stayChanged);
        showRoom();
        return;
      }
      const operationId = crypto.randomUUID();
      let people = party;
      let allocationRow: RegistrationWindowMember = row;
      if ((append&&family.enabled)||party.some(p=>p.local && p.profile.kind==='eventGuest')) {
        const {rows}=await query();
        signal.throwIfAborted();
        const latest=rows.find(r=>currentWindow(r) && r.eventId===eventId &&
          r.eventVersion===eventVersion && r.programRevision===programRevision && r.surfaceRevision===surfaceRevision);
        if (!latest || !('annualConsent' in latest) || latest.annualConsent !== true ||
          !canApply(latest) || (latest.receipt?.entryId || undefined)!==(append || undefined) ||
          (append&&family.enabled&&(latest.receipt?.entryVersion!==row.receipt?.entryVersion||
            latest.stayLocked!==row.stayLocked||!latest.participants?.length||
            latest.participants.some(p=>p.pendingStay||p.state==='append_pending'||p.subjectId===party[1]?.profile.subjectId)))||
          !canRefresh(policy.types,guestPolicy(latest).types,party,latest.participants??[])) {
          if (append && latest?.receipt?.entryId === append) {
            consent(false);
            setJointChoice('');setHelpers({});
            refresh();
          }
          setNotice(t.groupChanged);
          return;
        }
        allocationRow=latest;
      }
      if (directory && edits && !confirmedContact) {
        if (!applicant.independent && directory.passport && !sync && party[0]?.ticket === 'manual')
          throw Object.assign(Error(), {status: 412});
        writing = dirty;
        const fresh = await annualStep(signal, step => dirty
          ? saveProfile(row, directory, edits, auth, step)
          : profiles(row, auth, step));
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
            (index === 0 && !append && updated.missingFields?.some(field=>field!=='name')) ||
            (index !== 0 &&
              JSON.stringify(updated.missingFields) !== JSON.stringify(p.profile.missingFields)) ||
            ((!dirty || index !== 0) &&
              (updated.basicVersion !== p.profile.basicVersion ||
                updated.additionalVersion !== p.profile.additionalVersion)) ||
            (p.ticket === 'saved' && updated.travelVersion !== p.profile.travelVersion) ||
            (index === 0 && confirmPassport && p.ticket === 'saved' &&
              passportKeys.some((key) => fresh.passport?.[key] !== directory.passport?.[key])) ||
            (index === 0 &&
              !p.independent && p.ticket === 'manual' &&
              (fresh.passportSync?.version !== sync?.version ||
                fresh.passportSync?.photoVersion !== sync?.photoVersion ||
                fresh.passportSync?.photoUpload !== sync?.photoUpload))
          )
            throw Object.assign(Error(), {status: 412});
          return {...p, profile: updated};
        });
        setParty(people);
        setDirectory(fresh);
        setFields({...asInput(fresh.editable),registrationName:fields?.registrationName ?? edits.registrationName});
      }
      people = await annualStep(signal, step => allocateGuests(allocationRow, people, auth, step));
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
      // Account validates the confirmed applicant data with the current
      // Operations intent. The legacy preflight reads member profile fields.
      if (!confirmedContact) {
        reviewing = true;
        const review = await annualStep(signal, step => api.review(request, step));
        reviewing = false;
        signal.throwIfAborted();
        if (review.mode !== submission.mode || review.operationId !== operationId || review.state !== 'pending')
          throw Error();
      }
      const attachments = new Map<number, string>();
      if (eventPhotos) {
        const stagedIndices: number[] = [];
        for (let index = append ? 1 : 0; index < people.length; index++) {
          const imageBase64 = selectedPhoto(index);
          const source = index === 0 && reusablePhoto ? sourcePhoto : undefined;
          if (imageBase64 || source) stagedIndices.push(index);
        }
        for (let step = 0; step < stagedIndices.length; step++) {
          const index = stagedIndices[step];
          if (stagedIndices.length > 1) {
            setPhotoProgress({current: step + 1, total: stagedIndices.length});
          }
          const imageBase64 = selectedPhoto(index);
          const source = index===0 && reusablePhoto ? sourcePhoto : undefined;
          const p = people[index];
          staging = index;
          const attachment = await account({
            action: 'annual_photo_stage', submission, kind: p.profile.kind, subjectId: p.profile.subjectId,
            ...(source ? {sourcePhotoVersion:source} : {imageBase64}), dataUseConsent,
            ...(p.ticket === 'saved' ? {travelVersion: p.profile.travelVersion} :
              p.ticket === 'manual' ? {passport: passportWire(p.passport)} : {}),
          }) as {attachmentVersion?: string};
          if (!validId(attachment.attachmentVersion)) throw Error();
          attachments.set(index, attachment.attachmentVersion!);
          staging = undefined;
        }
        if (stagedIndices.length > 1) setPhotoProgress(undefined);
      }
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
              ...approval(index===0&&edits?{...p,registrationName:edits.registrationName}:p),
              ...(index>0 && canHelp(p) && helpersAvailable.some(l=>l.linkId===helpers[helperKey(p)]) ?
                {helperLinkId:helpers[helperKey(p)],jointConsent:true}:{}),
              ...(index === 1 && shareAppend ? {jointScopeId: joint?.jointScopeId, jointConsent: true} : {}),
              ...(attachments.has(index) ? {attachmentVersion: attachments.get(index)} : {}),
              ...(index === 0 && confirmedContact ? {
                confirmedContact: {
                  mobile: confirmedContact.mobile.trim(),
                  gender: confirmedContact.gender,
                  birthDate: confirmedContact.birthDate,
                },
                ...(dirty ? {syncProfile: true} : {}),
              } : {}),
              ...(index === 0 && confirmPassport ? {passportConfirmed: true} : {}),
              ...(index === 0 && syncTravel && directory?.passportSync
                ? {updatePassport: true, passportProfileVersion: directory.passportSync.version}
                : {}),
            },
      );
      const result = (await account({
        submission,
        dataUseConsent,
        participants: guestsReviewed ? participants.map((p,i) => i===0 ? {...p,guestsReviewed:true} : p) : participants,
        ...(syncTravel ? {photoVersion: sync?.photoVersion ?? null} : {}),
        ...(!eventPhotos && photo && syncTravel
          ? {action: 'annual_authorize_photo', imageBase64: photo}
          : {action: 'annual_authorize'}),
      }).catch((error) => {
        signal.throwIfAborted();
        if (error?.status && error.status < 500) throw error;
        // A lost response may already have sealed the mandate. Read it by
        // identity and operation, never send a passport twice.
        return account({
          action: 'annual_resume',
          submission,
          participants: participants.map(({subjectId, kind, choice}) => ({subjectId, kind, choice})),
        });
      })) as {operationId: string; expiresAt: number};
      if(result&&'checkGuests' in result&&result.checkGuests===true){
        setReviewedGuests(guestKey);
        setNotice((saved?t.profileSaved+' ':'')+t.co.verifyGuest);
        return;
      }
      checkAnnualAuthorization(result,operationId);
      authorizedTravel = syncTravel;
      signal.throwIfAborted();
      submitted = {operationId, subjectId: people[0].profile.subjectId, added, checkSync: !!confirmedContact, lease: confirmedContact ? result.expiresAt : undefined};
      setLastAttempt(submitted);
      if (confirmedContact) {
        authorizedUntil = result.expiresAt;
        rememberSubmission(pendingKey, operationId + '/' + authorizedUntil);
      }
      sending = true;
      const receipt = await annualStep(signal, step => api.submit(request, step));
      if (receipt.mode !== submission.mode || !receipt.entryId || (append && receipt.entryId !== append))
        throw Error();
      if (!signal.aborted) {
        if (confirmedContact) forgetSubmission();
        recovery.discard();
        done(receipt, added, confirmedContact && (dirty || syncTravel) ? 'pending' : undefined);
      }
    } catch (cause) {
      if (signal.aborted) return;
      const failure = cause as {status?: number; code?: string; saved?: boolean};
      const conflict = failure?.status === 409 && failure.code === 'registration_conflict';
      if (reviewing && conflict && showStay && stay.choice === 'friends' && stay.checked) {
        prepareRetry((saved ? t.profileSaved + ' ' : '') + t.stayChanged);
        return;
      }
      // A whole-entry room request changes the stay revision, not the receipt.
      // Only re-read it on rejection. Keep the normal append path unchanged.
      if (append && row.stayEnabled && !sending && !saved && !failure?.saved &&
          (failure?.status === 409 || failure?.status === 403)) {
        const status = await annualStep(signal, step =>
          api.stay({eventId, entryId: append, stay: {action: 'status'}}, step)).catch(() => undefined);
        if (signal.aborted) return;
        if (status?.pending) {
          setNotice(t.familyAdd.stayPending);
          return;
        }
      }
      if (staging !== undefined && !saved) {
        setNotice(nameOf(party[staging], staging) + ' · ' + t.photoStageFailed);
        focusPerson(staging);
        return;
      }
      if (!sending && !saved && !authorizedTravel && !failure?.saved &&
          (failure?.status === 400 || (append && failure?.status === 422))) {
        setNotice(append ? t.checkGuest : t.checkProfile);
        return;
      }
      if (photo && !eventPhotos && (sending || authorizedTravel || saved || failure?.saved)) {
        clearPhoto();
        setParty((current) =>
          current.map((person, i) => (i === 0 ? {...person, ticket: 'manual', passport: undefined} : person)),
        );
      }
      if (sending) {
        try {
          const {rows} = await query();
          const found = rows.find(
            (r) => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion && r.receipt?.mode === 'live',
          );
          if (signal.aborted) return;
          if (!append && !found && conflict &&
              rows.some(r => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion && !r.receipt)) {
            if (authorizedUntil) setRetryAt(annualRetryAt(authorizedUntil));
            prepareRetry();
            if (showStay) await annualStep(signal, step => familyUI.changedBeforeSubmit(step));
            return;
          }
          if (found?.receipt && submitted) {
            await acceptReceipt(found, submitted, signal);
            return;
          }
        } catch {
          /* Keep the manual lookup available. */
        }
        if (!signal.aborted) setError('submit');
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
      window.clearTimeout(slow);
      pending.current = null;
      if (!signal.aborted) {
        setPhotoProgress(undefined);
        setSlowSubmit(false);
        setBusy(false);
      }
    }
  }
  if(family.enabled&&!append&&family.data?.registered)return <p role="alert" className="reg-callout reg-callout--info">{t.co.registered} <button className={link} onClick={records}>{t.mine}</button></p>;
  if (!valid) return <p role="alert" className="reg-callout reg-callout--danger">{t.failed}</p>;
  const lookupControl = lastAttempt && <>
    <button type="button" className={link} disabled={busy || rechecking || leaving} onClick={checkSubmission}>
      {busy ? t.loading : t.checkSubmission}
    </button>
    {lookupMessage && <span role="status" className="block">{lookupMessage}</span>}
  </>;
  if (error === 'submit' || error === 'checkParty' || error === 'syncUnknown')
    return (
      <div role="alert" className="reg-callout reg-callout--warning">
        {error === 'syncUnknown' ? receiptFound[locale] + ' ' + t.profileSyncPending :
          error === 'submit' ? (lastAttempt ? t.submissionUnknown : t.checkRecords) : t[error]}{' '}
        {lookupControl}{' '}
        <button type="button" className={link} disabled={busy || leaving} onClick={records}>{t.mine}</button>
      </div>
    );
  // Keep the editors mounted during retries so the scanner can still distinguish
  // its suggestions from manual changes when the user replaces a photo.
  const retryAlert = (error || (familyRetry && !rechecking)) && (
    <div role="alert">
      {error ? (error === 'profile' ? t.profileFailed : t[error]) : t.familyAdd.failed}{' '}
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
  if (!party.length || !directory) return retryAlert || <p role="status">{t.loading}</p>;
  const basicDeadline = row.basicUntil && (
    <SectionDeadline labels={t} locale={locale} until={row.basicUntil} signup />
  );
  const nameOf = (p: Person, index: number) =>
    index === 0 ? fields?.registrationName.trim() || t.applicant
      : guestName(p) || t.party.familyMember + ' ' + index;
  const available = availableFamily(directory.family, choices, row, party);
  const primary = row.participants?.find(p=>p.position===1);
  const currentStay = primary?.stay?.choice ?? appendStay?.choice;
  const external = primary?.familyLocked || appendStay?.familyLocked;
  const syncFields = dirty && edits
    ? (['mobile','gender','birthDate'] as const).filter(key=>edits[key]!==directory.editable[key])
      .map(key=>t.profileFields[key==='mobile'?'phone':key==='birthDate'?'birthday':'gender'])
    : [];
  const createGuest = () => addPerson(newGuest(choices));
  const pendingInvites = family.data?.items.filter(item => item.direction === 'sent' && item.state === 'pending') ?? [];
  const reviewing = family.enabled && missingPerson === -1 && !stayBlocked;
  const sourceContact = !append && party.length > 1 ? emergencyValue(party[0].emergencyContact) : undefined;
  const recipients = sourceContact ? party.flatMap((p, i) => i && emptyContact(p.emergencyContact)
    ? [{id: p.profile.subjectId, name: nameOf(p, i), position: i + 1}] : []) : [];
  function applyContact(ids: string[]) {
    if (busy || document.hidden) return;
    beginFilling();
    setParty(current => {
      const contact = emergencyValue(current[0]?.emergencyContact);
      if (!contact) return current;
      return current.map(p => ids.includes(p.profile.subjectId) && emptyContact(p.emergencyContact)
        ? {...p, emergencyContact: contact} : p);
    });
  }
  const selectedFamily = familyUI.relatives.map((member, i) =>
    member.checked ? member.name || `${t.party.familyMember} ${i + 1}` : undefined).filter(Boolean);
  const preference = !showStay ? undefined : stay.choice === 'family' && !familyUI.inherited
    ? [t.party.family, ...selectedFamily].join(' · ')
    : stay.choice !== 'friends' ? t.party[stay.choice]
    : stay.create ? t.party.create : stay.checked ? t.signupReview.join : stay.code!==undefined ? t.party.joinFirst : t.party.later;
  const stayPrompt = stayBlocked && !familyUI.loading && (
    <button type="button" disabled={busy} className={link}
      onClick={() => showRoom(familyUI.unavailable ? '[role="alert"] button' : 'input[autocapitalize="characters"]')}>
      {t.party.stay} · {familyUI.unavailable ? t.retry : t.party.joinFirst}
    </button>
  );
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
            {f.registrationName || guestLabel(choices.find(t=>t.typeId===f.kind)!,locale,f.kind==='elder'?t.party.elder:t.party.child)}
          </button>
        ))}
        {canAdd && (!family.enabled||append) && (
          <button
            className={pill}
            type="button"
            disabled={busy}
            onClick={createGuest}
          >
            ＋ {append ? (dynamic ? t.party.newDynamic : t.party.newGuest) : t.party.guest}
          </button>
        )}
      </div>
  );
  const content = (
    <form
      ref={form}
      inert={leaving}
      hidden={hideForm}
      className="min-w-0 wrap-anywhere [&_input]:scroll-mt-24 [&_textarea]:scroll-mt-24"
      onKeyDown={event => {
        if (selected === 'stay' && event.key === 'Enter' && event.target instanceof HTMLInputElement)
          event.preventDefault();
      }}
      onInvalidCapture={event => {
        const input = event.target as HTMLElement;
        const card = input.closest<HTMLElement>('[data-annual-person]');
        if (stayRef.current?.contains(input)) {
          event.preventDefault();
          selectPanel('stay');
          requestAnimationFrame(()=>jumpTo(input));
        } else if (card?.hidden) activate(Number(card.dataset.annualPerson), () => jumpTo(input));
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (selected !== 'stay') void submit();
      }}
    >
      <div {...panelProps('mine',selected)} className={(family.enabled || selected) && !append ?
        'grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-7' : 'space-y-5'}>
      {recovery.restored && (
        <div role="status" className="reg-callout reg-callout--info col-span-full flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
          <span className="font-medium text-ink">{t.drafts.restored}</span>
          <button
            type="button"
            disabled={busy}
            className="reg-btn-outline min-h-9 text-xs"
            onClick={discardRestoredDraft}
          >
            {t.drafts.discard}
          </button>
        </div>
      )}
      <div className={family.enabled && !append ? "flex min-w-0 flex-col gap-4" : "min-w-0 space-y-4"}>
      {family.enabled && !append && <div className="contents flex-wrap items-center justify-between gap-3 lg:flex">
        <div className="min-w-0 lg:flex-1 lg:basis-40">
          <h2 className="text-lg font-bold">{t.applicant}{party.length > 1 && ` · ${party.length} ${t.party.count}`}</h2>
          {reviewing && <button type="button" className={link} disabled={busy} onClick={() => jumpTo(reviewRef.current)}>
            {t.signupReview.jump} <ArrowRight size={16} aria-hidden="true" className="inline" />
          </button>}
          {party.length === 1 && missingPerson === 0 && (
            <button type="button" onClick={() => focusPerson(0)}
              className="flex min-h-11 cursor-pointer items-center gap-2 text-start text-sm font-semibold text-primary hover:underline">
              {progressLabel(0)} <ArrowRight size={16} aria-hidden="true" className="shrink-0" />
            </button>
          )}
        </div>
        <div className="order-last lg:order-none" onMouseDown={e => {
          // In WebKit, blurring an international number collapses its hint under the pointer before click.
          if (e.button === 0 && (e.target as Element).closest('button') &&
              document.activeElement?.matches('[data-international="true"] input[type="tel"]')) e.preventDefault();
        }}>
          <AddFamily key={resume} family={family} labels={t} closed={intakeClosed}
            blocked={party.length >= 100 ? t.party.unavailable : undefined} disabled={busy}>
            {close => directory.familyUnavailable ? <p role="alert">{t.party.familyError}{' '}
              <button className={link} type="button" onClick={() => {close(); retry(n => n + 1);}}>{t.retry}</button></p> :
              <FamilyChoices labels={t} locale={locale} available={available} choices={choices} manual={!!canAdd}
                choose={mode => {
                  close();
                  if (mode === 'manual') createGuest();
                  else {
                    const selected = available.find(p => p.subjectId === mode.subjectId);
                    if (selected) addPerson(person(selected));
                  }
                }}/>}
          </AddFamily>
        </div>
      </div>}
      {append && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold">{t.party.append}</h2>
            {family.enabled && <span className="reg-code-badge">#{append.slice(0, 8).toUpperCase()}</span>}
          </div>
          {party.length === 1 && appendMode ? (
            <p role="alert" className="reg-callout reg-callout--danger">{directory.familyUnavailable?t.familyAdd.failed:t.familyAdd.reselect}</p>
          ) : party.length === 1 && (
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
      {sourceContact && recipients.length > 1 && (
        <EmergencyBatch source={sourceContact} labels={t} disabled={busy} targets={recipients}
          apply={async ids => applyContact(ids)} />
      )}
      {!append && party.length > 1 && (
        <nav aria-label={t.applicant} className="reg-card p-3">
          <div className="reg-scrollbar-none relative flex items-stretch gap-2 overflow-x-auto pb-0.5">
            {party.map((p, i) => {
              const isCurrent = switching && activePerson === i;
              const isMissing = !!missingFields[i];
              return (
                <button type="button" key={p.profile.subjectId} onClick={() => focusPerson(i)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={'flex min-h-14 min-w-[10.5rem] max-w-[16rem] shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ' +
                    (isCurrent ? 'border-primary bg-primary-soft' : 'border-line bg-paper hover:bg-primary-soft/50')}>
                  <MemberMark name={nameOf(p,i)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-ink">{i + 1} · {nameOf(p, i)}<span className="sr-only"> · </span></span>
                    <span className={'block truncate text-xs font-semibold ' + (isMissing ? 'text-primary' : 'text-muted')}>
                      {isMissing ? progressLabel(i) : p.ticket === 'pending' ? t.passportLater : t.signupReview.ready}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
      {switching && activePerson !== 0 && showStay && (
        <div className="reg-callout reg-callout--primary flex flex-wrap items-center justify-between gap-2">
          <p>{stayClosed ? t.stayClosed : familyUI.locked ? t.party.familyLocked : t.familyAdd.firstStay}</p>
          <button type="button" className="reg-btn-outline min-h-11 text-sm" onClick={() => showRoom()}>
            {t.party.stay} · {t.party[stay.choice]}
          </button>
        </div>
      )}
      {party.map((p, index) => {
        if (append && index === 0) return null;
        const update = (patch: Partial<Person>) => {
          beginFilling();
          if ('passport' in patch || 'ticket' in patch) patch = {...patch, photoConfirmed: false};
          if ('ticket' in patch && patch.ticket !== 'manual') patch.photoReview = undefined;
          setParty((current) => current.map((v, i) => (i === index ? {...v, ...patch} : v)));
        };
        const updateGuest = (patch: Partial<Person>, replacingIdentity = false) => {
          if (replacingIdentity) {
            // A deferred guest photo is still held even when selectedPhoto hides it.
            const subject = p.profile.subjectId;
            if ((guestPhotos[subject] || Object.values(p.passport ?? {}).some(Boolean)) &&
                !window.confirm(t.discardPassport)) return;
            clearGuestPhoto(subject);
            patch = {...patch, passport: undefined, photoReview: undefined};
          }
          update(patch);
        };
        const assisted = p.ticket !== 'unselected' && !p.independent;
        // A new guest's client-side ID is not an authorized subject yet.
        const scanScope = {
          auth, subjectId: p.local ? party[0].profile.subjectId : p.profile.subjectId,
          request: {kind: p.profile.kind, eventId, eventVersion, programRevision, surfaceRevision,
            ...(p.local && {draft: true as const})},
        };
        const nextMissing = missingFields.findIndex((field, i) => i > index && field !== undefined);
        const nextPerson = nextMissing < 0 ? missingPerson : nextMissing;
        const original = index === 0 ? directory.passport : undefined;
        const documentFields = p.passport ?? original;
        const savedWithoutValues = index > 0 && p.ticket === 'saved' && !documentFields;
        const image = selectedPhoto(index);
        const differences = photoChecks[index]?.differences ?? [];
        const deferPhoto = p.ticket === 'pending' && !cutoffPassed(p);
        const sourceSelected = index === 0 && reusablePhoto;
        const memberPhotoVersion = index === 0 && savedPhotoDocument && validId(sync?.photoVersion) &&
          validId(p.profile.travelVersion) ? sync.photoVersion : undefined;
        return (
          <fieldset
            disabled={busy}
            key={p.profile.subjectId}
            data-annual-person={index}
            hidden={switching && activePerson !== index}
            tabIndex={-1}
            className={participantCardClass + ' scroll-mt-24'}
          >
            <ParticipantForm
              identityOnly={index > 0 && awaitingChoice(p, policy.types)}
              labels={t}
              identity={
                <>
                  {index===0 && fields && family.enabled && !editProfile && !applicantIssue && !dirty ? (
                    <div className="reg-inset flex items-start gap-3 p-3.5 sm:p-4">
                      <MemberMark name={nameOf(p,0)} />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="min-w-0 flex-1 basis-20 text-lg font-bold">{nameOf(p,0)}</h3>
                          <button type="button" className="reg-btn-outline min-h-9 text-xs" onClick={()=>showProfile(true)}>{t.party.edit} · {t.basicTitle}</button>
                        </div>
                        {basicDeadline}
                        <p className="text-sm text-muted tabular-nums">{fields.mobile} · <span className="inline-block">{fields.birthDate}</span></p>
                      </div>
                    </div>
                  ) : index === 0 && fields && (
                    <ApplicantFields
                      signupDeadline={basicDeadline}
                      onCollapse={family.enabled && editProfile && !applicantIssue && !dirty && !nameEdited ? () => showProfile(false) : undefined}
                      collapseLabel={t.collapse}
                      disabled={busy}
                      labels={t}
                      verifiedEmail={verifiedEmail}
                      value={fields}
                      originalGender={directory.editable.gender}
                      change={value => {
                        beginFilling();
                        showProfile(true);
                        setFields(value);
                      }}
                    />
                  )}
                  {index > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="min-w-0 text-lg font-bold wrap-anywhere">{nameOf(p, index)}</h3>
                        <button type="button" className={link} onClick={() => requestRemoval(index)}>
                          {t.removePerson}
                        </button>
                      </div>
                      {basicDeadline}
                    </div>
                  )}
                  {index > 0 && (
                    <GuestFields
                      family={family.enabled ? family : undefined}
                      remove={() => removePerson(index)}
                      types={optionsFor(index)}
                      locale={locale}
                      disabled={busy}
                      value={p}
                      change={updateGuest}
                      labels={t}
                    />
                  )}
                </>
              }
              emergencyAction={recipients.length === 1 && recipients[0].id === p.profile.subjectId && (
                <button type="button" className="reg-btn-soft text-start" disabled={busy}
                  onClick={() => applyContact([p.profile.subjectId])}>
                  {t.applyApplicantEmergency.replace('{recipient}', () => recipients[0].position + ' · ' + recipients[0].name)}
                </button>
              )}
              emergency={{
                disabled: busy,
                value: p.emergencyContact,
                change: (emergencyContact) => update({emergencyContact}),
              }}
              flight={{
                title: t.party.flight,
                deadline: basicDeadline,
                disabled:index===0 && (scanning || picking),
                items: [
                  {id: 'assisted', label: t.assisted},
                  ...options.map((id) => ({id, label: t[id]})),
                ],
                value: p.ticket === 'unselected' ? undefined : p.independent ?? 'assisted',
                change: (id) => {
                  if (index === 0 && (scanning || picking)) return;
                  const independent = id === 'assisted' ? undefined : id as IndependentFlight;
                  const mustFill = independent ? otherClosed : basicClosed;
                  update({independent, ...(p.ticket==='unselected' && {ticket:person(p.profile).ticket}), ...(mustFill && p.ticket==='pending' && {ticket:'manual',passport:{}})});
                },
              }}
              activity={
                <fieldset data-survey-person={index} className="min-w-0 space-y-3 border-t border-line pt-5">
                  <legend className="flex items-center gap-2.5 pe-3 text-base font-bold sm:text-lg">
                    <span className="reg-sec-icon"><CalendarDays size={16} aria-hidden="true" /></span>
                    <span>{t.activityDetails}</span><span className="sr-only"> · {nameOf(p, index)}</span>
                  </legend>
                  <SectionDeadline labels={t} locale={locale} until={row.activityUntil} signup />
                  <Choices question={{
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
                p.ticket !== 'unselected' && (
                  <fieldset className="min-w-0 space-y-3 border-t border-line pt-4">
                    {cutoffPassed(p) ? <p>{t.passportTitle} · {t.passportClosed}</p> :
                      <Choices question={{
                        title:t.passportTitle,
                        deadline:p.independent ? <SectionDeadline labels={t} locale={locale} until={eventPassportDeadline(row)} signup /> : basicDeadline,
                        disabled:busy||scanning||picking||guestScans.includes('scan-'+p.profile.subjectId),
                        items:[{id:'fill',label:t.fillPassport},{id:'later',label:eventPhotos ? photoLabels.defer : t.deferPassport}],
                        value:p.ticket==='pending'?'later':'fill',
                        change:id=>{
                          if(id==='fill') {
                            const next=person(p.profile).ticket;
                            update({ticket:next,passport:undefined});
                          }
                          else {
                            const warning = eventPhotos ? photoLabels.discard : t.discardPassport;
                            if ((p.passport || (!eventPhotos && index===0 && photo)) && !window.confirm(warning)) return;
                            if (index === 0) {
                              if (eventPhotos) recognized.current = {};
                              else clearPhoto();
                            }
                            update({ticket:'pending',passport:undefined});
                          }
                        },
                      }}/>}
                    {eventPhotos && deferPhoto ? (
                      <p role="status" className="text-sm text-muted">
                        {localImage(index) ? photoLabels.photoHeld : index === 0 ? photoLabels.deferred : photoLabels.familyDeferred}
                      </p>
                    ) : p.ticket === 'pending' && !image && directory.eventPhotoRequired && (
                      <p role="status" className="text-sm text-muted">{photoLabels.deferred}</p>
                    )}
                    {photoRequired(p) && !eventPhotos && <p role="alert">{cutoffPassed(p) ? t.profileFailed : t.photoUnavailable}</p>}
                    {eventPhotos && !deferPhoto && (
                      <PassportScan scope={scanScope} onBehalf={index > 0} scanConsent={dataUseConsent}
                        key={index === 0 ? scanKey : p.profile.subjectId+":"+String(guestScanKeys[p.profile.subjectId]??0)}
                        eventPhoto
                        hidden={hideForm}
                        locale={locale}
                        value={documentFields}
                        replaceable={original}
                        memberUpload={{
                          required: photoRequired(p),
                          disabled: busy,
                          selected: image ? 'file' : sourceSelected ? 'member' : undefined,
                          removeMemberPhoto: () => setSourcePhoto(undefined),
                          actions: !hideForm && (
                            image ? <PhotoPreview locale={locale} subjectLabel={party.length > 1 ? `${index + 1} · ${nameOf(p, index)}` : undefined} imageBase64={image} textButton /> :
                              memberPhotoVersion && <PhotoPreview key={memberPhotoVersion} locale={locale} subjectLabel={party.length > 1 ? `${index + 1} · ${nameOf(p, index)}` : undefined} auth={auth} autoFocus={sourceSelected}
                                version={memberPhotoVersion} request={{
                                  action:'annual_photo_source_preview',subjectId:p.profile.subjectId,eventId,eventVersion,programRevision,surfaceRevision,
                                  version:memberPhotoVersion,travelVersion:p.profile.travelVersion,fields:[],
                                }} textButton onUsePhoto={sourceSelected ? undefined : () => {
                                  beginFilling();
                                  clearPhoto();
                                  setSourcePhoto(memberPhotoVersion);
                                }} />
                          ),
                        }}
                        onSelected={() => !busy}
                        onPicking={index === 0 ? onPicking : (busy) => guestBusy('pick-' + p.profile.subjectId, busy)}
                        onBusy={index === 0 ? setScanning : (busy) => guestBusy('scan-' + p.profile.subjectId, busy)}
                        onRemoveFields={index > 0 && p.ticket !== 'pending' ? passport => update({passport}) : undefined}
                        onRead={index === 0 ? undefined : values => {
                          keepScannedName(values);
                          // A fast scan and the new file can arrive in the same React batch.
                          setParty(current => current.map(person => {
                            if (person.profile.subjectId !== p.profile.subjectId || !person.photoReview) return person;
                            const differs = passportInputKeys.some(key => values[key] && person.passport?.[key] &&
                              person.passport[key] !== values[key]);
                            if (differs) return {...person, photoReview: values, photoConfirmed: false};
                            return values.passportNumber ? {...person, photoReview: undefined} : person;
                          }));
                        }}
                        onPhoto={(image, recognized) => {
                          if (index === 0) {
                            update({photoConfirmed: false});
                            setSourcePhoto(undefined);
                            if (p.ticket === 'pending') setPhoto(image);
                            else scanned(image, recognized);
                          } else {
                            setGuestPhotos(files => ({...files, [p.profile.subjectId]: image}));
                            // A restored draft has text but no evidence of which photo supplied it.
                            if (!recognized) update({photoConfirmed: false, photoReview: image && p.ticket === 'manual' &&
                              Object.values(documentFields ?? {}).some(Boolean) ? {} : undefined});
                            else if (p.ticket !== 'pending' && Object.keys(recognized).length)
                              update({ticket: 'manual', passport: {...documentFields, ...recognized}});
                          }
                        }}
                      />
                    )}
                    {differences.length > 0 && !p.photoConfirmed ? (
                      <div data-passport-check>
                        <PassportScanReview title={t.scanCompare} applyLabel={t.applyScan} skipLabel={t.confirmKeepScan}
                          isDisabled={busy}
                          rows={differences.map(key => ({label: t[key], before: documentFields?.[key], value: p.photoReview?.[key]}))}
                          onApply={() => {
                            const passport = {...documentFields};
                            for (const key of differences) passport[key] = p.photoReview?.[key];
                            if (passport.passportFamilyName && passport.passportGivenName) delete passport.passportNameBlank;
                            update({passport, photoReview: undefined});
                          }}
                          onSkip={() => update({photoReview: undefined})}
                        />
                      </div>
                    ) : photoChecks[index] && (
                      <label data-passport-check className="flex min-h-11 items-center gap-3 font-semibold">
                        <Checkbox required checked={!!p.photoConfirmed} disabled={busy}
                          className="size-5 shrink-0 accent-primary-solid"
                          onChange={e => update({photoConfirmed: e.target.checked})} />
                        {photoCopy[locale][5]}
                      </label>
                    )}
                    {p.independent && <p className="text-sm text-muted">{t.eventPassportConsent}</p>}
                    {p.ticket === 'manual' && !p.passport && original && !p.profile.travelVersion && <p role="alert">{t.passportNotUsed}</p>}
                    {p.ticket !== 'pending' || cutoffPassed(p) ? <>
                    {savedWithoutValues ? (
                      <>
                         <p className="text-sm text-muted">{t.familyPassportPrivate}</p>
                        <button type="button" className={link} onClick={() => update({ticket: 'manual', passport: {}})}>
                          {t.amendPassport}
                        </button>
                      </>
                    ) : <PassportFields minimumExpiry={minimumExpiry}
                      disabled={busy}
                      locale={locale}
                      labels={t}
                      value={documentFields ?? {}}
                      optional={false}
                      change={(passport) =>
                        update(
                          passportEdit(passport, original, !!p.profile.travelVersion, index === 0 && !!photo),
                        )
                      }
                    />}
                    {!eventPhotos && index === 0 && syncableName && sync?.photoUpload && (
                      <div hidden={!assisted}><PassportScan scope={scanScope} scanConsent={dataUseConsent} hidden={!assisted}
                        key={scanKey}
                        locale={locale}
                        value={documentFields}
                        replaceable={original}
                        onPicking={onPicking}
                        onBusy={setScanning}
                        disabled={busy}
                        onPhoto={scanned}
                        onSelected={() => assisted}
                      /></div>
                    )}
                    {!eventPhotos && index > 0 && (
                      <PassportScan scope={scanScope} onBehalf scanConsent={dataUseConsent}
                        key={category(p)+':'+String(guestScanKeys[p.profile.subjectId]??0)}
                        disabled={busy}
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
                      {p.ticket !== 'saved' && p.profile.travelVersion && (
                        <button
                          className={link}
                          type="button"
                          disabled={index > 0 && guestScans.includes('scan-' + p.profile.subjectId)}
                          onClick={() => {
                            if (index === 0) clearPhoto();
                            else clearGuestPhoto(p.profile.subjectId);
                            update({ticket: 'saved', passport: undefined});
                          }}
                        >
                          {t.usePassport}
                        </button>
                      )}
                      {p.ticket === 'manual' && p.passport && !completePassportInput(p.passport) && (
                        <p role="alert">{t.party.incomplete}</p>
                      )}
                      {index === 0 && confirmPassport ? (
                        <p className="text-muted">{t.confirmPassportHint}</p>
                      ) : (
                        p.ticket === 'manual' &&
                         completePassportInput(p.passport) && !passportNeedsRenewal(p.passport, minimumExpiry) && <span className="text-muted">{t.confirmTravel}</span>
                      )}
                    </div>
                    </> : null}
                  </fieldset>
                )
              }
            />
            {family.enabled && !append && party.length > 1 && !missingFields[index] && (
              <div className="reg-card-footer -mx-4 -mb-4 mt-2 justify-end sm:-mx-6 sm:-mb-6">
                {nextPerson >= 0 ? (
                  <button type="button" className="reg-btn-soft" onClick={() => focusPerson(nextPerson)}>
                    {t.signupReview.next} · {nextPerson + 1} · {nameOf(party[nextPerson], nextPerson)}
                  </button>
                ) : index < party.length - 1 && (stayPrompt || (reviewing &&
                  <button type="button" className="reg-btn-soft" onClick={() => jumpTo(reviewRef.current)}>{t.signupReview.jump}</button>))}
              </div>
            )}
          </fieldset>
        );
      })}
      {(!family.enabled||append)&&(!append || (!appendMode&&party.length === 1)) && party.length < 100 && (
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
                onClick={createGuest}
              >
                ＋ {append ? (dynamic ? t.party.newDynamic : t.party.newGuest) : t.party.guest}
              </button>
            )
          )}
        </>
      )}
      </div>
      <div className={(family.enabled || selected) && !append ? 'reg-card min-w-0 space-y-4 p-4 sm:p-5' : 'space-y-4 empty:hidden'}>
      {stay.leaveFamily && <p className="reg-callout reg-callout--warning">{t.room.leave}</p>}
      {showStay && !reviewing && !(switching && activePerson !== 0) &&
        <button type="button" className="reg-btn-outline min-h-11" onClick={()=>showRoom()}>
          {t.room.view} · {preference}
        </button>}
      {intakeClosed && row.mode==='live' && <p role="status" className="reg-callout reg-callout--info">{t.closed}</p>}
      {!append && row.stayEnabled && locked && <p className="reg-callout reg-callout--info">{t.party.locked}</p>}
      {(!append || party.length > 1) && (
        <div ref={reviewRef} tabIndex={-1} className="scroll-mt-24 space-y-3">
          {append&&party[1]&&family.enabled&&<section className="reg-callout reg-callout--primary space-y-2">
            <h3 className="font-bold">{t.familyAdd.confirm} · {nameOf(party[1],1)}</h3>
            <p className="tabular-nums">{t.familyAdd.original} · <span className="font-mono font-semibold">{append.slice(0,8).toUpperCase()}</span></p>
            {row.stayEnabled && <p>{locked || appendStay?.locked ? t.familyAdd.locked : stayClosed ? t.familyAdd.stayClosed :
              <>{t.familyAdd.inherit}{currentStay && <> · {t.party[currentStay]}</>}</>}</p>}
            <details className="group text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 [&::-webkit-details-marker]:hidden">
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180" />{t.familyAdd.details}
              </summary>
              {row.stayEnabled && !locked && !appendStay?.locked && !stayClosed &&
                <p>{external ? t.party.familyLocked : t.familyAdd.firstStay}</p>}
              <p>{t.familyAdd.unaffected}</p>
            </details>
          </section>}
          {family.enabled && (!append || pendingInvites.length > 0) && <div className="space-y-1">
            {!append && <p className="font-semibold">{t.signupReview.sent} · {party.length}</p>}
            {pendingInvites.length > 0 && <p className="text-sm text-muted">
              {t.signupReview.invited} · {pendingInvites.length} · {t.co.pending} · {pendingInvites.map(p => p.name).join('、')}
            </p>}
          </div>}
          {reviewing && <SignupReview labels={t} busy={busy} preference={preference}
            revisitStay={familyUI.locked ? undefined : () => showRoom('input:checked')}
            rows={party.slice(append ? 1 : 0).map((p, i) => {
              const personIndex = append ? i + 1 : i;
              const hasPhoto = eventPhotos
                ? !!(selectedPhoto(personIndex) || (personIndex === 0 && reusablePhoto))
                : personIndex === 0 && !!photo;
              const hasPassport = p.ticket !== 'pending' && p.ticket !== 'unselected' && !incompletePassport(p);
              return {
                name: nameOf(p, personIndex),
                ticket: p.ticket,
                heldPhoto: eventPhotos && !!localImage(personIndex),
                independent: p.independent,
                firstTime: initial?.Options?.find(option => option.ID === p.firstTime)?.Label,
                blankNameField: p.ticket === 'manual' ? p.passport?.passportNameBlank : undefined,
                statusTags: [
                  hasPassport ? t.passportProvided : '',
                  hasPhoto ? photoCopy[locale][8] : '',
                ].filter(Boolean),
              };
            })}
            revisit={i => revisit(append ? i + 1 : i)} />}
          {syncFields.length>0&&<p className="text-sm text-muted">{t.familyAdd.sync} · {syncFields.join('、')}</p>}
          {helpersAvailable.length>0 && party.slice(1).map((guest,index)=>{
            if(!canHelp(guest))return null;
            const key=helperKey(guest);
            const name=nameOf(guest,index+1);
            const select=(id:string)=>setHelpers(old=>({...old,[key]:id}));
            return <fieldset key={key} disabled={busy} className="reg-callout">
              <legend className="font-semibold">{t.party.helperQuestion.replace('{guest}',name)}</legend>
              <label className="flex min-h-11 items-center gap-3">
                <input type="radio" name={'helper-'+index} checked={!helpers[key]} onChange={()=>select('')}/>{t.party.helperSelf}
              </label>
              {helpersAvailable.map(link=><label className="flex min-h-11 items-center gap-3" key={link.linkId}>
                <input type="radio" name={'helper-'+index} checked={helpers[key]===link.linkId} onChange={()=>select(link.linkId)}/>
                {t.party.helperPeer.replace('{peer}',link.displayName??'')}
              </label>)}
              {helpers[key]&&<p className="text-sm">{t.co.directScope} {t.co.binding}</p>}
            </fieldset>;
          })}
          {joint && addedGuest && (
            <fieldset disabled={busy} className="reg-callout">
              <legend className="font-semibold">{t.party.helperQuestion.replace('{guest}',nameOf(addedGuest,1))}</legend>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name="jointConsent" checked={!shareAppend} onChange={()=>setJointChoice('')}/>
                {t.party.helperSelf}
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name="jointConsent" checked={shareAppend} aria-describedby="helper-consent" onChange={()=>setJointChoice(jointKey)}/>
                {t.party.helperPeer.replace('{peer}',joint.jointName ?? '')}
              </label>
              <p id="helper-consent" className="text-sm text-muted">{t.party.jointAppend.replace('{peer}',joint.jointName ?? '').replace('{guest}',nameOf(addedGuest,1))}</p>
            </fieldset>
          )}
          <p id="annual-data-use" className="text-sm leading-relaxed text-muted">
            {t.party.dataUse.replace('{assisted}', t.assisted)}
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
            {(() => {
              const match = t.party.dataConfirm.match(/^(.*?)([（(][^）)]+[）)])$/);
              return match ? (
                <span>
                  {match[1]}
                  <span className="whitespace-nowrap">{match[2]}</span>
                </span>
              ) : (
                t.party.dataConfirm
              );
            })()}
          </label>
        </div>
      )}
      {selected!=='stay' && (appendIssue || notice) && <p role="alert" className="reg-callout reg-callout--danger">{appendIssue || notice}</p>}
      {waiting && retryAt && (
        <p role="status" className="reg-callout reg-callout--info">
          {t.retrySubmission.replace('{time}', new Date(retryAt).toLocaleTimeString(locale))}{' '}
          {lookupControl}
        </p>
      )}
      {missingPerson < 0 && (familyUI.loading ? <p role="status">{t.loading}</p> : stayPrompt)}
      {missingPerson >= 0 && (
        <button className="reg-callout reg-callout--warning flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-start font-semibold text-ink hover:opacity-90" type="button" onClick={() => focusPerson(missingPerson)}>
          <span>
            {typeof firstMissing === 'string' && t.completeFirst + ' · '}
            {!append && party.length > 1 && (missingPerson + 1) + ' · '}
            {nameOf(party[missingPerson], missingPerson)} ·{' '}
            {typeof firstMissing === 'string' ? firstMissing : firstMissing?.prompt}
          </span>
          <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-primary" />
        </button>
      )}
      {busy && slowSubmit && (
        <p role="status" className="reg-callout reg-callout--info flex items-center gap-2 font-semibold text-ink">
          <Loader2 size={15} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none text-primary" />
          {t.saveWaiting}
        </p>
      )}
      {(!append || party.length > 1) && (
        <Button
          type="submit"
          isDisabled={busy || !ready}
          className="min-h-12 w-full rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground disabled:opacity-50"
        >
          {busy ? (
            <>
              <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              {photoProgress
                ? `${t.registrationSending.replace(/[.…]+$/, '')} (${photoProgress.current}/${photoProgress.total})…`
                : t.registrationSending}
            </>
          ) : append ? (
            t.party.append
          ) : dirty || syncTravel ? (
            t.syncAndRegister
          ) : (
            t.confirmRegistration
          )}
        </Button>
      )}
      </div>
      </div>
      {showStay && <div {...panelProps('stay',selected)} className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-7">
        <div ref={stayRef} inert={busy || waiting} tabIndex={-1} onChangeCapture={beginFilling} className="reg-card min-w-0 scroll-mt-24 space-y-3 p-4 sm:p-5">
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
        </div>
        <aside className="reg-card min-w-0 space-y-3 p-4 sm:p-5">
          {selected==='stay' && notice && <p role="alert" className="reg-callout reg-callout--warning">{notice}</p>}
          <h3 className="font-bold">{t.party.applicant} · {nameOf(party[0],0)}</h3>
          <p>{preference}</p>
          {party.length>1 && <p>{stayClosed ? t.stayClosed : familyUI.locked ? t.party.familyLocked : t.familyAdd.firstStay}</p>}
          {(party.length===1 || stayClosed || familyUI.locked) && <p className="text-sm text-muted">{t.room.preference}</p>}
          <button type="button" className="reg-btn-outline min-h-11" onClick={()=>{
            selectPanel('mine');
            document.getElementById('annual-tab-mine')?.focus({preventScroll:true});
          }}>{t.room.back}</button>
        </aside>
        {delegatedRoomTarget && <div ref={delegatedRoomTarget} className="col-span-full min-w-0 space-y-4 empty:hidden"/>}
      </div>}
    </form>
  );
  return (
    <>
      {retryAlert || (rechecking && <p role="status">{t.loading}</p>)}
      {content}
    </>
  );
}

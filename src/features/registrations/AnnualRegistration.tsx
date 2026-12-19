import type {Locale} from '@/i18n/locales';
import {ApplicantFields, asInput, asProfile, changed} from './ApplicantFields';
import {PassportScan} from './PassportScan';
import {Check} from 'lucide-react';
import {GuestFields, guestName, newGuest} from './GuestFields';
import {useStaySelection, StayFields, stayRequest} from './Stay';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {
  createRegistrationWindowsClient,
  RegistrationWindowMember,
  RegistrationWindowReceipt,
} from '@hallelujahhomechurch/operations-client';
import {
  answers,
  allocateGuests,
  guestReady,
  approval,
  complete,
  first,
  flight,
  office,
  independent,
  person,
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
  append?: string;
  locale: Locale;
  resume: number;
  row: RegistrationWindowMember;
  owner: string;
  auth: Auth;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  labels: Labels;
  done: (r: RegistrationWindowReceipt, create?: boolean) => void;
  records: () => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
};
const link = 'min-h-11 text-left font-semibold text-primary underline';
const pill =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-[0.9375rem] accent-primary-solid has-checked:border-primary has-checked:bg-primary-soft';

export function AnnualRegistration({
  locale,
  append,
  resume,
  row,
  owner,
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
  const showStay = !append && row.mode === 'live' && !!row.stayEnabled && !locked;
  const trial = row.mode === 'trial';
  const [directory, setDirectory] = useState<Awaited<ReturnType<typeof profiles>>>();
  const [party, setParty] = useState<Person[]>(() =>
    trial
      ? [person({subjectId: owner, kind: 'self', name: '', basicVersion: '', additionalVersion: ''})]
      : [],
  );
  const {stay, changeStay, needsSelection, familyUI} = useStaySelection(
    api,
    eventId,
    showStay,
    party.slice(1).map((p) => ({
      subjectId: p.profile.subjectId,
      name: guestName(p),
      required: p.profile.kind === 'child',
    })),
    resume,
  );
  const [fields, setFields] = useState<Editable>();
  const [error, setError] = useState<
    'groupChanged' | 'profile' | 'submit' | 'staleProfile' | 'profileSaved' | 'noUpdate' | 'checkProfile'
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
  const syncTravel = !!sync && (!sync.photoVersion || !!photo) && party[0]?.ticket === 'manual';
  const clearPhoto = () => {
    recognized.current = {};
    setPhoto(undefined);
    setScanning(false);
    resetScan((n) => n + 1);
    onPicking(false);
  };
  function selectPhoto() {
    const fields = party[0]?.passport;
    if (
      fields &&
      Object.entries(fields).some(([k, v]) => v.trim() && v !== recognized.current[k as keyof Passport]) &&
      !window.confirm(t.replaceFields)
    )
      return false;
    setParty((current) =>
      current.map((person, i) => (i === 0 ? {...person, passport: undefined, ticket: 'manual'} : person)),
    );
    return true;
  }
  function scanned(image: string | undefined, values?: Passport) {
    const previous = recognized.current;
    recognized.current = values ?? {};
    setPhoto(image);
    setParty((current) =>
      current.map((person, i) => {
        if (i !== 0 || person.ticket === 'independent') return person;
        if (!image) {
          const passport = {...person.passport};
          for (const key of Object.keys(previous) as (keyof Passport)[]) {
            if (passport[key] === previous[key]) delete passport[key];
          }
          return {
            ...person,
            passport,
            ticket: Object.values(passport).some((v) => v.trim()) ? 'manual' : 'pending',
          };
        }
        return {...person, ticket: 'manual', passport: {...person.passport, ...values}};
      }),
    );
  }
  const [attempt, retry] = useState(0);
  const pending = useRef<AbortController | null>(null);

  const enabled = trial || (row.mode === 'live' && 'annualConsent' in row && row.annualConsent === true);
  const questions = row.form?.Pages.flatMap((p) => p.Questions) ?? [];
  const initial = questions.find((q) => q.ID === first);
  const travel = questions.find((q) => q.ID === flight);
  const valid =
    enabled &&
    initial?.Options?.length === 2 &&
    [office, independent].every((id) => travel?.Options?.some((o) => o.ID === id));
  const [verifiedResume, verified] = useState(resume);
  const [checkedAttempt, setCheckedAttempt] = useState(0);
  const accept = useEffectEvent((data: Awaited<ReturnType<typeof profiles>>) => {
    if (party.length === 0) {
      const applicant = person(data.family[0]);
      setParty([
        append ? {...applicant, ticket: 'independent', firstTime: initial?.Options?.[1].ID} : applicant,
      ]);
      setFields(asInput(data.editable));
    } else {
      let changed = false;
      const next = party.flatMap((p, index): Person[] => {
        if (p.local && data.guestEnabled) return [p];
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
              ...(p.ticket === 'independent' ? {ticket: 'independent' as const} : {}),
            },
          ];
        }
        return [{...p, profile}];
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
    if (!valid || trial) return;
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
  }, [eventId, eventVersion, programRevision, surfaceRevision, trial, valid, auth, attempt, resume]);
  useEffect(() => () => pending.current?.abort(), []);
  const verifiedEmail = !!edits?.email && !party[0]?.profile.missingFields?.includes('email');
  const ready =
    dataUseConsent &&
    !picking &&
    !scanning &&
    guestScans.length === 0 &&
    (!append || party.length === 2) &&
    (!showStay || (!needsSelection && (!stay.code || stay.checked))) &&
    (!photo || (syncTravel && sync?.photoUpload)) &&
    party.length > 0 &&
    party.every(
      (p, index) =>
        (trial || (index === 0 ? append || verifiedEmail : guestReady(p))) &&
        p.firstTime &&
        (p.ticket !== 'manual' || complete(p.passport)),
    );
  async function submit() {
    if (
      document.hidden ||
      !ready ||
      pending.current ||
      !valid ||
      error ||
      (!trial && (resume !== verifiedResume || attempt !== checkedAttempt))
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
      const operationId = crypto.randomUUID();
      let people = party;
      if (!trial && directory && edits) {
        writing = dirty;
        const fresh = dirty
          ? await saveProfile(row, directory, edits, auth, signal)
          : await profiles(row, auth, signal);
        signal.throwIfAborted();
        saved = dirty;
        writing = false;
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
      people = await allocateGuests(row, people, auth, signal);
      added = append ? people[1]?.profile.subjectId : undefined;
      const submission = {
        eventId,
        eventVersion,
        operationId,
        ...(append ? {entryId: append} : {}),
        mode: trial ? ('trial' as const) : ('live' as const),
        subjects: people.map((p) => p.profile.subjectId),
        application: {programRevision, surfaceRevision, common: [], people: people.map(answers)},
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
      if (!trial) {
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
            ...(photo
              ? {
                  action: 'annual_authorize_photo',
                  imageBase64: photo,
                  photoVersion: sync?.photoVersion ?? null,
                }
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
        if (result.operationId !== operationId || !(result.expiresAt * 1000 > Date.now())) throw Error();
        authorizedTravel = syncTravel;
      }
      signal.throwIfAborted();
      sending = true;
      const receipt = await api.submit(request, signal);
      if (receipt.mode !== submission.mode || !receipt.entryId || (append && receipt.entryId !== append))
        throw Error();
      if (!signal.aborted) done(receipt, !!showStay && stay.create);
    } catch (cause) {
      if (signal.aborted) return;
      const failure = cause as {status?: number; saved?: boolean};
      if (!sending && !trial && !saved && !authorizedTravel && !failure?.saved && failure?.status === 400) {
        setNotice(t.checkProfile);
        return;
      }
      if (photo && (sending || authorizedTravel || saved || failure?.saved)) {
        clearPhoto();
        setParty((current) =>
          current.map((person, i) => (i === 0 ? {...person, ticket: 'manual', passport: undefined} : person)),
        );
      }
      if (sending || trial) {
        try {
          const {rows} = await api.query({}, signal);
          const found = rows.find(
            (r) => r.eventId === eventId && r.eventVersion === eventVersion && r.receipt?.mode === row.mode,
          );
          if (
            found?.receipt &&
            !signal.aborted &&
            (!append ||
              (found.receipt.entryId === append && found.participants?.some((p) => p.subjectId === added)))
          ) {
            done(found.receipt);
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
  if (!valid) return <p role="alert">{t.failed}</p>;
  if (error === 'submit')
    return (
      <div role="alert">
        {t.checkRecords}{' '}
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
  if (!party.length || (!trial && !directory)) return <p role="status">{t.loading}</p>;
  const available =
    directory?.family.filter(
      (f) =>
        !party.some((p) => p.profile.subjectId === f.subjectId) &&
        !row.participants?.some((p) => p.subjectId === f.subjectId),
    ) ?? [];
  return (
    <form
      hidden={!trial && (resume !== verifiedResume || attempt !== checkedAttempt)}
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {party.map((p, index) => {
        if (append && index === 0) return null;
        const update = (patch: Partial<Person>) =>
          setParty((current) => current.map((v, i) => (i === index ? {...v, ...patch} : v)));
        const assisted = p.ticket !== 'independent';
        return (
          <fieldset
            disabled={busy}
            key={p.profile.subjectId}
            className="min-w-0 space-y-3 rounded-2xl border border-line bg-paper px-4 py-4 sm:space-y-4 sm:px-7 sm:py-6"
          >
            {!trial && index === 0 && fields && (
              <>
                <ApplicantFields labels={t} verifiedEmail={verifiedEmail} value={fields} change={setFields} />
                <hr className="border-line" />
              </>
            )}
            {index > 0 && (
              <div className="flex items-center justify-between gap-3">
                <strong>{p.profile.name}</strong>
                <button type="button" className={link} onClick={() => setParty(party.filter((v) => v !== p))}>
                  {t.removePerson}
                </button>
              </div>
            )}
            {index > 0 && !trial && <GuestFields value={p} change={update} labels={t} />}
            <fieldset>
              <legend className="pb-2 font-semibold">{initial?.Label}</legend>
              <div className="grid grid-cols-2 gap-2 [&>label]:justify-center">
                {initial?.Options?.map((o) => (
                  <label key={o.ID} className={pill}>
                    <input
                      type="radio"
                      required
                      name={'first-' + index}
                      checked={p.firstTime === o.ID}
                      onChange={() => update({firstTime: o.ID})}
                    />
                    {o.Label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="pb-2 font-semibold">{travel?.Label}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className={pill}>
                  <input
                    type="radio"
                    name={'ticket-' + index}
                    checked={assisted}
                    onChange={() => update({ticket: p.profile.travelVersion ? 'saved' : 'pending'})}
                  />
                  {t.assisted}
                </label>
                <label className={pill}>
                  <input
                    type="radio"
                    name={'ticket-' + index}
                    checked={!assisted}
                    onChange={() => {
                      if (index === 0) clearPhoto();
                      update({ticket: 'independent', passport: undefined});
                    }}
                  />
                  {t.independent}
                </label>
              </div>
            </fieldset>
            {assisted && !trial && <p className="text-sm text-muted">{t.party.delegate}</p>}
            {assisted && (
              <fieldset className="min-w-0 space-y-3 border-t border-line pt-4" disabled={trial}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{t.passportTitle}</strong>
                  {trial ? (
                    <span className="text-sm text-muted">{t.trialNoPassport}</span>
                  ) : p.ticket === 'saved' ? (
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
                {!trial && index === 0 && sync?.photoUpload && (
                  <PassportScan
                    key={scanKey}
                    locale={locale}
                    value={p.passport}
                    onPicking={onPicking}
                    onBusy={setScanning}
                    onPhoto={scanned}
                    onSelected={selectPhoto}
                  />
                )}
                {!trial && index > 0 && (
                  <PassportScan
                    local={t.party}
                    locale={locale}
                    value={p.passport}
                    onPicking={(busy) => guestBusy('pick-' + p.profile.subjectId, busy)}
                    onBusy={(busy) => guestBusy('scan-' + p.profile.subjectId, busy)}
                    onFields={(fields) => update({ticket: 'manual', passport: {...p.passport, ...fields}})}
                  />
                )}
                <PassportFields
                  labels={t}
                  value={p.passport ?? {}}
                  saved={p.ticket === 'saved'}
                  optional={p.ticket !== 'manual'}
                  change={(passport) =>
                    update({
                      passport,
                      ticket:
                        (index === 0 && photo) || Object.values(passport).some((v) => v.trim())
                          ? 'manual'
                          : 'pending',
                    })
                  }
                />
                {!trial && (
                  <div className="flex flex-wrap items-center gap-x-4 text-sm">
                    {p.ticket !== 'pending' && (
                      <button
                        className={link}
                        type="button"
                        disabled={index > 0 && guestScans.includes('scan-' + p.profile.subjectId)}
                        onClick={() => {
                          if (index === 0) clearPhoto();
                          update({ticket: 'pending', passport: undefined});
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
                    {complete(p.passport) && <span className="text-muted">{t.confirmTravel}</span>}
                  </div>
                )}
              </fieldset>
            )}
          </fieldset>
        );
      })}
      {!trial && (!append || party.length === 1) && party.length < 100 && (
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
            <details>
              <summary className={link + ' cursor-pointer'}>＋ {t.party.guest}</summary>
              <div className="flex flex-wrap gap-2">
                {available.map((f) => (
                  <button
                    type="button"
                    key={f.subjectId}
                    disabled={busy}
                    className={pill}
                    onClick={() => setParty([...party, person(f)])}
                  >
                    {f.name || t.party[f.kind === 'elder' ? 'elder' : 'child']}
                  </button>
                ))}
                {directory?.guestEnabled && (
                  <button
                    className={pill}
                    type="button"
                    disabled={busy}
                    onClick={() => setParty([...party, newGuest()])}
                  >
                    ＋ {t.party.guest}
                  </button>
                )}
              </div>
            </details>
          ) : (
            directory?.guestEnabled && (
              <button
                className={link}
                type="button"
                disabled={busy}
                onClick={() => setParty([...party, newGuest()])}
              >
                ＋ {t.party.guest}
              </button>
            )
          )}
        </>
      )}
      {showStay && (
        <fieldset className="min-w-0" disabled={busy}>
          <StayFields
            eventId={eventId}
            api={api}
            labels={t}
            value={stay}
            change={changeStay}
            familyUI={familyUI}
            names={party.map((p, i) =>
              i === 0 ? [fields?.familyName, fields?.givenName].filter(Boolean).join(' ') : guestName(p),
            )}
          />
        </fieldset>
      )}
      {!trial && (
        <fieldset className="min-w-0 space-y-3" disabled={busy}>
          {party.map((p, i) => {
            if (append && i === 0) return null;
            const name = i === 0 ? [fields?.familyName, fields?.givenName].join(' ') : guestName(p);
            return (
              <div key={p.profile.subjectId}>
                <p className="text-sm font-semibold">
                  {name} · {p.ticket === 'independent' ? t.party.noTicket : t.assisted}
                </p>
                {directory?.needsEnabled && (
                  <label className="grid gap-1 text-sm text-muted">
                    {t.party.needs}
                    <input
                      aria-label={name + ' ' + t.party.needs}
                      className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base text-ink"
                      autoComplete="off"
                      maxLength={500}
                      value={p.needs ?? ''}
                      onChange={(e) =>
                        setParty(party.map((v) => (v === p ? {...v, needs: e.target.value} : v)))
                      }
                    />
                  </label>
                )}
              </div>
            );
          })}
        </fieldset>
      )}
      {!trial && !append && row.stayEnabled && locked && <p>{t.party.locked}</p>}
      <div className="space-y-2 border-t border-line pt-4">
        {!trial && (
          <p id="annual-data-use" className="text-sm leading-relaxed text-muted">
            {t.party.dataUse}
          </p>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
          <input
            type="checkbox"
            name="dataUseConsent"
            required
            checked={dataUseConsent}
            disabled={busy}
            className="size-5 shrink-0 accent-primary-solid"
            aria-describedby={trial ? undefined : 'annual-data-use'}
            onChange={(e) => consent(e.target.checked)}
          />
          {trial ? t.party.trialConfirm : t.party.dataConfirm}
        </label>
      </div>
      {notice && <p role="alert">{notice}</p>}
      <button
        type="submit"
        disabled={busy || !ready}
        className="min-h-12 w-full rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground disabled:opacity-50"
      >
        {busy
          ? t.registrationSending
          : append
            ? t.party.append
            : dirty || syncTravel
              ? t.syncAndRegister
              : t.confirmRegistration}
      </button>
    </form>
  );
}

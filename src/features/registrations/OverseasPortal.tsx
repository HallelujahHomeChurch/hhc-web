'use client';

import {useReleaseHold} from '@/lib/use-release-hold';
import {useCallback, useEffect, useRef, useState} from 'react';
import {Button, Field, type PhoneDraft} from '@hallelujahhomechurch/ui';
import type {Locale} from '@/i18n/locales';
import {validId} from './registrationId';
import {AnnualTransportError, overseasRequest} from './annualTransport';
import {RegistrationDate} from './RegistrationControls';
import {RegistrationPhone} from './RegistrationPhone';
import {useStayDeadline} from './stayDeadline';
import {SectionDeadline} from './SectionDeadline';
import {Choices} from './ParticipantForm';
import {PassportScan} from './PassportScan';
import {photoCopy} from './annualPhotoCopy';
import {PassportFields, type Labels} from './PassportFields';
import {NameFields} from './NameFields';
import {validRegistrationName} from './registrationName';
import {complete, passportWire, type Passport} from './annual';
import {overseasCopy} from './overseasCopy';
import {fullName, minor, roomNumbers, partition, type Page, type Person} from './overseas';
type Props = {locale: Locale; labels: Labels};
const card = 'grid min-w-0 gap-4 rounded-2xl border border-line bg-paper p-5 sm:p-7';
const select = 'block w-full rounded-lg border border-line bg-paper p-3';
function PassportStatus({person, until, labels: t}: {person?: Person | null; until: string; labels: Labels}) {
  const closed = useStayDeadline(until);
  return person?.Provided ? t.passportProvided : closed && person ? t.passportOverdue : t.passportPending;
}

function PersonEdit({person, page, busy, open, labels}: {
  person: Person; page: Page; busy: boolean; open: () => void; labels: Labels;
}) {
  const basicClosed = useStayDeadline(page.BasicUntil);
  const activityClosed = useStayDeadline(page.ActivityUntil);
  const passportClosed = useStayDeadline(person.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil);
  const allowed = (page.EditBasic && !basicClosed) || (page.EditActivity && !activityClosed) ||
    (person.EditPassport && !passportClosed);
  if (!allowed || person.IdentityLocked) return null;
  return <Button variant="ghost" isDisabled={busy} onPress={open}>{labels.editPerson}</Button>;
}

export function OverseasPortal({locale, labels: t}: Props) {
  const c = overseasCopy(locale);
  const [page, setPage] = useState<Page>();
  const [edit, setEdit] = useState<Person | null>();
  const [rooms, setRooms] = useState(false);
  const [busy, setBusy] = useState(false);
  useReleaseHold(busy || edit != null || rooms);
  const [search, query] = useState('');
  const [missing, filter] = useState(false);
  const [notice, tell] = useState('');
  const active = useRef<AbortController | null>(null);
  const staged = useRef(new Map<string, string>());
  const until = useRef(0);
  const [refreshOnly, refresh] = useState(false);
  const dismiss = useCallback(() => {
    setEdit(undefined);
    setRooms(false);
  }, []);
  const clear = useCallback(() => {
    staged.current.clear();
    query('');
    filter(false);
    refresh(false);
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setPage(undefined);
    dismiss();
    tell('');
  }, [dismiss]);
  useEffect(() => {
    const leave = () => {
      clear();
      location.reload();
    };
    const interval = setInterval(() => {
      if (until.current && until.current <= Date.now()) {
        until.current = 0;
        clear();
      }
    }, 1000);
    window.addEventListener('hashchange', leave);
    window.addEventListener('pagehide', clear);
    return () => {
      active.current?.abort();
      clearInterval(interval);
      window.removeEventListener('hashchange', leave);
      window.removeEventListener('pagehide', clear);
    };
  }, [clear]);
  async function run(Action: string, details?: object, again = false, image?: string) {
    if (active.current) return;
    if (Action === 'logout') clear();
    let saved = false;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    tell('');
    const Group = location.hash.slice(1);
    const call = <T,>(action: string, data?: object) =>
      overseasRequest<T>({Action: action, Group, ...data}, request.signal);
    try {
      if (!validId(Group)) throw new AnnualTransportError(403);
      let attachment: string | undefined;
      if (image && (Action === 'add' || Action === 'edit')) {
        const data = details as {Operation: string; Entry?: string; Passport?: object; Consent: boolean};
        attachment = staged.current.get(data.Operation);
        if (!attachment) {
          const result = await overseasRequest<{attachmentVersion: string}>({
            Action, Group, Expected: page?.Revision, Operation: data.Operation, Entry: data.Entry,
            Passport: data.Passport, Consent: data.Consent, ImageBase64: image,
          }, request.signal, true);
          if (!validId(result.attachmentVersion)) throw new AnnualTransportError();
          attachment = result.attachmentVersion;
          staged.current.set(data.Operation, attachment);
        }
      }
      if (Action !== 'list') await call(Action, {
        Expected: page?.Revision, ...details, ...(attachment ? {AttachmentVersion: attachment} : {}),
      });
      if (attachment) staged.current.clear();
      if (request.signal.aborted) return;
      if (Action === 'logout') {
        clear();
        return;
      }
      if (Action === 'login') until.current = Date.now() + 29 * 60000;
      if (Action !== 'list') {
        dismiss();
        saved = Action !== 'login';
      }
      const next = await call<Page>('list');
      if (request.signal.aborted) return;
      until.current = Math.min(until.current, Date.parse(next.Expires));
      refresh(false);
      setPage(next);
      dismiss();
      if (saved) {
        filter(false);
        query('');
        if (again && next.Create) setEdit(null);
      }
      if (Action !== 'login' && Action !== 'list') tell(c.saved);
    } catch (e) {
      if (request.signal.aborted) return;
      if (Action === 'logout') {
        tell(c.logoutError);
        return;
      }
      if (e instanceof AnnualTransportError && (e.status === 403 || e.status === 401)) {
        clear();
        tell(saved ? c.saved + ' · ' + c.denied : c.denied);
        return;
      }
      if (saved) {
        refresh(true);
        tell(c.saved + ' · ' + c.refresh);
        return;
      }
      if(e instanceof AnnualTransportError && e.status===409 && image && details && "Operation" in details && typeof details.Operation==="string")
        staged.current.delete(details.Operation);
      tell(c.error);
    } finally {
      if (active.current === request) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  const normalize = (v: string) => v.replace(/\s/g, '').normalize('NFKC').toLowerCase();
  const shown =
    page?.People.filter(
      (p) => (!missing || !p.Provided) && normalize(fullName(p)).includes(normalize(search)),
    ) ?? [];
  const numbers = roomNumbers(page?.People ?? []);
  const stayClosed = useStayDeadline(page?.ActivityUntil);
  const idle = edit === undefined && !rooms;
  return (
    <main
      className="sentry-block mx-auto grid w-full max-w-3xl gap-5 px-4 py-10"
      data-sentry-block=""
      aria-busy={busy}
    >
      <h1 className="text-3xl font-bold">{c.title}</h1>
      {notice && (
        <p role="status" className="font-semibold">
          {notice}
        </p>
      )}
      {!page ? (
        <form
          className={card}
          onSubmit={(e) => {
            e.preventDefault();
            const Password = new FormData(e.currentTarget).get('password');
            e.currentTarget.reset();
            void run('login', {Password});
          }}
        >
          <label>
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
            {c.login}
          </Button>
        </form>
      ) : (
        <>
          <header className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">
                {page.Label} · {page.People.length}
              </h2>
              <Button variant="ghost" isDisabled={busy} onPress={() => void run('logout')}>
                {c.logout}
              </Button>
            </div>
            <p>{c.info}</p>
            <p>
              {c.missing} · {page.People.filter((p) => !p.Provided).length}
            </p>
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
          </header>
          {refreshOnly && (
            <Button isDisabled={busy} onPress={() => void run('list')}>
              {c.refresh}
            </Button>
          )}
          {idle && !refreshOnly && (
            <>
              <div className="flex flex-wrap gap-3">
                {page.Create && (
                  <Button
                    isDisabled={busy}
                    onPress={() => {
                      tell('');
                      setEdit(null);
                    }}
                  >
                    ＋ {c.add}
                  </Button>
                )}
                {page.EditStay && !stayClosed && page.People.some((p) => !p.Locked) && (
                  <Button
                    isDisabled={busy}
                    onPress={() => {
                      tell('');
                      setRooms(true);
                    }}
                  >
                    {c.rooms}
                  </Button>
                )}
                <Button variant="ghost" isDisabled={busy} onPress={() => void run('list')}>
                  {c.refresh}
                </Button>
              </div>
              {page.People.length > 0 && (
                <div className="flex flex-wrap items-center gap-4">
                  <Field label={c.search} value={search} onChange={query} autoComplete="off" />
                  <label>
                    <input type="checkbox" checked={missing} onChange={(e) => filter(e.target.checked)} />{' '}
                    {c.missing} · {shown.length}/{page.People.length}
                  </label>
                </div>
              )}
              {shown.map((p) => (
                <article key={p.Entry} className={card}>
                  <h2 className="text-lg font-semibold">{fullName(p)}</h2>
                  <p>
                    <PassportStatus person={p} until={p.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil} labels={t} /> ·{' '}
                    {numbers[p.Entry] ? c.group + ' ' + numbers[p.Entry] : c.office} {p.Locked && c.locked}
                  </p>
                  {p.PassportUntil && p.PassportUntil !== page.PassportUntil && (
                    <SectionDeadline labels={t} locale={locale} until={p.PassportUntil} label={t.due} closedLabel={t.passportClosed} />
                  )}
                  <PersonEdit person={p} page={page} busy={busy} labels={t} open={() => {
                    tell('');
                    setEdit(p);
                  }} />
                </article>
              ))}
            </>
          )}
          {rooms && stayClosed && <div role="status">{t.stayClosed} <Button onPress={dismiss}>{t.cancelEdit}</Button></div>}
          {rooms && !stayClosed && (
            <Rooms
              page={page}
              locale={locale}
              labels={t}
              busy={busy}
              cancel={dismiss}
              save={(Rooms) => void run('rooms', {Rooms})}
            />
          )}
          {edit !== undefined && (
            <Editor
              page={page}
              person={edit}
              locale={locale}
              labels={t}
              busy={busy}
              cancel={dismiss}
              key={page.Revision}
              save={(data, again, image) => void run(edit ? 'edit' : 'add', data, again, image)}
            />
          )}
        </>
      )}
    </main>
  );
}
type FormProps = Props & {
  page: Page;
  busy: boolean;
  cancel: () => void;
  save: (data: object, again?: boolean, image?: string) => void;
};
function Rooms({page, locale, labels: t, busy, cancel, save}: FormProps) {
  const c = overseasCopy(locale);
  const [choices, change] = useState(() => roomNumbers(page.People));
  const groups = partition(page.People, choices);
  const names = (ids: string[]) =>
    page.People.filter((p) => ids.includes(p.Entry))
      .map(fullName)
      .join('、');
  const before = roomNumbers(page.People);
  const blocked = new Set(page.People.filter((p) => p.Locked && validId(p.Room)).map((p) => before[p.Entry]));
  const options = Array.from({length: page.People.length + 1}, (_, n) => n).filter((n) => !blocked.has(n));
  const [confirmed, confirm] = useState(false);
  return (
    <section className={card}>
      <h2>{c.rooms}</h2>
      <p>{c.hint}</p>
      {page.People.filter((p) => !p.Locked && p.Adult).map((p) => (
        <label key={p.Entry}>
          {names([p.Entry, ...page.People.filter((x) => x.Guardian === p.Entry).map((x) => x.Entry)])}·{' '}
          {before[p.Entry] ? c.group + ' ' + before[p.Entry] : c.office} →{' '}
          <select
            className={select}
            disabled={busy}
            value={choices[p.Entry]}
            onChange={(e) => {
              confirm(false);
              change({...choices, [p.Entry]: Number(e.target.value)});
            }}
          >
            {options.map((n) => (
              <option value={n} key={n}>
                {n ? c.group + ' ' + n : c.office}
              </option>
            ))}
          </select>
        </label>
      ))}
      <h3>{c.preview}</h3>
      {groups.map(
        (ids, n) =>
          ids.length > 0 && (
            <p key={ids[0]}>
              {n
                ? c.group +
                  ' ' +
                  choices[ids.find((id) => page.People.some((p) => p.Entry === id && p.Adult)) ?? ids[0]]
                : c.office}{' '}
              · {names(ids)} ({ids.length})
            </p>
          ),
      )}
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => confirm(e.target.checked)}
        />{' '}
        {c.preview} · {c.hint}
      </label>
      <Button isDisabled={busy || !confirmed} onPress={() => save(groups)}>
        {t.saveChanges}
      </Button>
      <Button variant="ghost" isDisabled={busy} onPress={cancel}>
        {t.cancelEdit}
      </Button>
    </section>
  );
}
function Editor({
  page,
  person: p,
  locale,
  labels: t,
  busy,
  cancel,
  save,
}: FormProps & {person: Person | null}) {
  const c = overseasCopy(locale);
  const [b, update] = useState(
    p?.Basic ?? {registrationName: '', gender: '', mobile: '', birthDate: '', needs: ''},
  );
  const [emergency, contact] = useState(p?.Emergency ?? {name: '', phone: ''});
  const [mobile, phone] = useState<PhoneDraft>();
  const [other, change] = useState<PhoneDraft>();
  const [first, setFirst] = useState(p ? String(p.First) : '');
  const [guardian, care] = useState(p?.Guardian ?? '');
  const until = p?.PassportUntil ?? page.PassportUntil ?? page.ActivityUntil;
  const closed = useStayDeadline(until);
  const canEditPassport = !closed && (p?.EditPassport ?? page.EditPassport ?? page.EditActivity);
  const [optionalPassport, toggle] = useState(!p);
  const expiredEdit = !!p && optionalPassport && !canEditPassport;
  const provide = optionalPassport || (!p && !canEditPassport);
  const [doc, passport] = useState<Passport>({});
  const [image, photo] = useState<string>();
  const [picking, pick] = useState(false);
  const [scanning, scan] = useState(false);
  const imageRequired = page.PhotoRequired && (!p || provide && p.PhotoProvided);
  const [consent, agree] = useState(false);
  const operation = useRef<{key: string; id: string} | null>(null);
  const basicClosed = useStayDeadline(page.BasicUntil);
  const activityClosed = useStayDeadline(page.ActivityUntil);
  const locked = busy || (!!p && (!page.EditBasic || basicClosed));
  const activity = busy || (!!p && (!page.EditActivity || activityClosed));
  const changedBasic = p && (emergency.name !== p.Emergency.name || emergency.phone !== p.Emergency.phone ||
    b.registrationName !== p.Basic.registrationName || b.mobile !== p.Basic.mobile ||
    b.gender !== p.Basic.gender || b.birthDate !== p.Basic.birthDate);
  const changedActivity = p && (first !== String(p.First) || b.needs !== p.Basic.needs);
  const staleBasic = basicClosed && changedBasic;
  const staleActivity = activityClosed && changedActivity;
  const child = p ? !p.Adult : minor(b.birthDate);
  const [distinct, verify] = useState('');
  const same = page.People.find(
    (x) =>
      x.Entry !== p?.Entry &&
      b.birthDate &&
      x.Basic.birthDate === b.birthDate &&
      fullName(x).normalize('NFKC').toLowerCase() ===
        b.registrationName.trim().normalize('NFKC').toLowerCase(),
  );
  const valid =
    (!p || changedBasic || changedActivity || provide) &&
    !staleBasic && !staleActivity && !expiredEdit &&
    (!same || distinct === same.Entry) &&
    validRegistrationName(b.registrationName, p?.Basic.registrationName) &&
    b.birthDate &&
    b.mobile &&
    b.gender &&
    first &&
    emergency.name.trim() &&
    emergency.phone &&
    (!child || validId(guardian)) &&
    (!provide || complete(doc)) &&
    (!imageRequired || !!image) && !picking && !scanning &&
    consent;
  function submit(again: boolean) {
    if (!valid) return;
    const travel = provide ? passportWire(doc) : undefined;
    const data = {
      Entry: p?.Entry,
      Basic: b,
      Emergency: emergency,
      Consent: consent,
      First: first === 'true',
      Guardian: child ? guardian : undefined,
      Passport: travel
        ? {
            ...(travel.passportName ? {PassportName: travel.passportName} : {}),
            ...(travel.passportNameBlank ? {NameBlank: travel.passportNameBlank} : {}),
            ...(travel.passportUnsplitName ? {UnsplitName: travel.passportUnsplitName} : {}),
            Family: travel.passportFamilyName,
            Given: travel.passportGivenName,
            Nationality: travel.nationality,
            IssuingCountry: travel.issuingCountry,
            Number: travel.passportNumber,
            Expiry: travel.passportExpiry,
          }
        : undefined,
    };
    const key = JSON.stringify({data, image});
    if (operation.current?.key !== key) operation.current = {key, id: crypto.randomUUID()};
    save({...data, Operation: operation.current.id}, again, !p || provide ? image : undefined);
  }
  return (
    <section className={card}>
      <h2 className="text-xl font-semibold">{p ? fullName(p) : c.add}</h2>
      {!p && (basicClosed || activityClosed || !page.EditBasic || !page.EditActivity || !canEditPassport) && <p>{c.late}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <NameFields labels={t} disabled={locked} original={p?.Basic.registrationName}
          value={b.registrationName} change={(registrationName) => update({...b, registrationName})} />
        <RegistrationDate
          labels={t}
          label={t.profileFields.birthday}
          value={b.birthDate}
          disabled={locked}
          onChange={(birthDate) => update({...b, birthDate})}
        />
        <label>
          {t.profileFields.gender}
          <select
            className={select}
            value={b.gender}
            disabled={locked}
            onChange={(e) => update({...b, gender: e.target.value})}
          >
            <option value="">{c.choose}</option>
            <option value="prefer_not_to_say">{t.privateGender}</option>
            <option value="male">{t.male}</option>
            <option value="female">{t.female}</option>
            <option value="other">{t.otherGender}</option>
          </select>
        </label>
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
        {child && (
          <label>
            {c.guardian}
            {!p && !page.People.some((x) => x.Adult && !x.Locked && !validId(x.Room)) && (
              <strong className="block">{c.cancelGuardian}</strong>
            )}
            <select
              className={select}
              value={guardian}
              disabled={busy || !!p}
              onChange={(e) => care(e.target.value)}
            >
              <option value="">{c.choose}</option>
              {page.People.filter(
                (x) => x.Adult && (x.Entry === guardian || (!x.Locked && !validId(x.Room))),
              ).map((x) => (
                <option key={x.Entry} value={x.Entry}>
                  {fullName(x)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <h3>{t.emergency.title}</h3>
      {!p && !emergency.name && !emergency.phone && !other?.raw && page.People.length > 0 && (
        <label>
          {c.copy}
          <select
            className={select}
            disabled={busy}
            value=""
            onChange={(e) => {
              const from = page.People.find((x) => x.Entry === e.target.value);
              if (from) {
                change(undefined);
                contact({...from.Emergency});
              }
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
      <Field
        isRequired
        isDisabled={locked}
        label={t.emergency.name}
        value={emergency.name}
        onChange={(name) => contact({...emergency, name})}
      />
      <RegistrationPhone
        emergency
        labels={t}
        draft={other}
        disabled={locked}
        value={emergency.phone}
        change={(d, phone) => {
          change(d);
          contact({...emergency, phone});
        }}
      />
      <label>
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
      <h3><PassportStatus person={p} until={until} labels={t} /></h3>
      {canEditPassport && <SectionDeadline labels={t} locale={locale} until={until} label={t.due} />}
      {staleBasic && <p role="alert">{t.expiredBasic}</p>}
      {staleActivity && <p role="alert">{t.annualDates.survey} · {t.closed}</p>}
      {expiredEdit && <p role="alert">{t.passportClosed}</p>}
      {!p && canEditPassport && <Choices compact question={{
        title:t.passportTitle,disabled:busy,value:provide?'fill':'later',
        items:[{id:'fill',label:t.fillPassport},{id:'later',label:t.deferPassport}],
        change:id=>{
          if(id==='later' && Object.keys(doc).length && !window.confirm(t.discardPassport))return;
          toggle(id==='fill');
          passport({});
        },
      }}/>}
      {p && (canEditPassport || expiredEdit) && (
        <label>
          <input
            type="checkbox"
            disabled={busy}
            checked={provide}
            onChange={(e) => {
              toggle(e.target.checked);
              passport({});
            }}
          />{' '}
          {c.passport}
        </label>
      )}
      {provide && <PassportFields labels={t} locale={locale} value={doc} change={passport} disabled={busy || expiredEdit} />}
      {page.PhotoEnabled && (!p || provide) && (
        <div>
          {imageRequired && !image && <p role="status">{photoCopy[locale][3]}</p>}
          <PassportScan locale={locale} eventPhoto value={doc} onSelected={() => !busy}
            onPicking={pick} onBusy={scan} onPhoto={(data, recognized) => {
              photo(data);
              if (provide && recognized) passport(current => ({...current, ...recognized}));
            }} />
        </div>
      )}
      <p>{t.eventPassportConsent}</p>
      <label>
        <input type="checkbox" disabled={busy} checked={consent} onChange={(e) => agree(e.target.checked)} />{' '}
        {c.consent}
      </label>
      {same && (
        <label>
          {c.duplicate}
          <input
            type="checkbox"
            checked={distinct === same.Entry}
            onChange={(e) => verify(e.target.checked ? same.Entry : '')}
          />{' '}
          {c.distinct}
        </label>
      )}
      <Button isDisabled={busy || !valid} onPress={() => submit(false)}>
        {t.saveChanges}
      </Button>
      {!p && (
        <Button isDisabled={busy || !valid} onPress={() => submit(true)}>
          {c.again}
        </Button>
      )}
      <Button variant="ghost" isDisabled={busy} onPress={cancel}>
        {t.cancelEdit}
      </Button>
    </section>
  );
}

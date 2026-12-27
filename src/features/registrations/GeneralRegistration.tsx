import {Loader2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {useReleaseHold} from '@/lib/use-release-hold';
import {useBeforeUnload} from './useBeforeUnload';
import type {
  createRegistrationWindowsClient,
  RegistrationWindowMember,
  RegistrationWindowReceipt,
  RegistrationWindowSubmission,
} from '@hallelujahhomechurch/operations-client';
import type {Locale} from '@/i18n/locales';
import type {getMessages} from '@/i18n/messages';
import {annualForm, currentWindow, self, validId, type Auth} from './annual';
import {annualRequest} from './annualTransport';
import {GuestQuestions} from './GuestQuestions';
import {visiblePages, type Answers, type Application, type Question} from './guest';

const copy = {
  'zh-Hant': ['送出時只查驗以下會員資料是否齊全，不會更新會員檔案。', '（必填）'],
  'zh-Hans': ['提交时只核对以下会员资料是否完整，不会更新会员档案。', '（必填）'],
  en: ['We only check whether the following details are complete. Your profile stays unchanged.', ' (required)'],
  ja: ['次の会員情報が揃っているかだけを確認します。会員情報は更新されません。', '（必須）'],
  ko: ['다음 회원 정보의 입력 여부만 확인합니다. 회원 정보는 변경되지 않습니다.', ' (필수)'],
};

type Props = {
  locale: Locale;
  labels: ReturnType<typeof getMessages>['registrations'];
  row: RegistrationWindowMember;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  auth: Auth;
  busy: boolean;
  setBusy: (value: boolean) => void;
  done: (receipt: RegistrationWindowReceipt) => void;
  records: () => void;
};

const before = (deadline: number) => Date.now() < deadline;
const fields = ['birthday', 'name', 'nationality', 'phone'] as const;
type Field = (typeof fields)[number];
const profileField = (value?: string): value is Field => fields.some((field) => field === value);

// The grant includes every member question. Only visible questions influence
// required validation, and no profile value may enter the application.
function schedule(row: RegistrationWindowMember) {
  const {form, mode, eventId, eventVersion, programRevision, surfaceRevision, endsAt} = row;
  if (
    !form?.Pages?.length || form.ID === annualForm || 'annualConsent' in row || row.stayEnabled ||
    row.receipt || row.delegations?.length || row.participants?.length ||
    ![eventId, eventVersion, programRevision, surfaceRevision, form.ID].every(validId) ||
    mode !== 'live' || row.phase !== 'open'
  ) return;
  const requested = new Set<Field>();
  const seen = new Map<string, Question>();
  for (const page of form.Pages) {
    if (!page.Questions?.length) return;
    for (const q of page.Questions) {
      if (!validId(q.ID) || seen.has(q.ID) ||
        q.When?.some((c) => !seen.get(c.Parent)?.Options?.some((o) => o.ID === c.Option))) return;
      if (q.Kind === 'member') {
        if (!q.Individual || !profileField(q.Field)) return;
        requested.add(q.Field);
      } else if (
        q.Field || !['single', 'multi', 'dropdown'].includes(q.Kind) ||
        !q.Options?.length || q.Options.some((o) => !validId(o.ID))
      ) return;
      seen.set(q.ID, q);
    }
  }
  if (!requested.size) return;
  const application: Application = {
    eventId, eventVersion, programRevision, surfaceRevision, endsAt, visibleUntil: row.closesAt, form, submissionEnabled: false,
  };
  const choices = {...application, form: {...form, Pages: form.Pages.map((page) => ({
    ...page, Questions: page.Questions.filter((q) => q.Kind !== 'member'),
  }))}};
  return {application, choices, mode: 'live' as const, requested: fields.filter((field) => requested.has(field))};
}

export function GeneralRegistration({row, api, auth, locale, labels: t, busy, setBusy, done, records}: Props) {
  const [answers, setAnswers] = useState<Answers>({});
  const [consent, agree] = useState(false);
  const [notice, tell] = useState('');
  const [missingProfile, setMissingProfile] = useState(false);
  const [uncertain, markUncertain] = useState(false);
  useReleaseHold(busy || uncertain || consent || Object.keys(answers).length > 0);
  useBeforeUnload(!busy && !uncertain && (consent || Object.keys(answers).length > 0));
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => {
    if (request.current) {
      request.current.abort();
      setBusy(false);
    }
  }, [setBusy]);
  const current = schedule(row);
  if (!current) return <p role="alert">{t.failed}</p>;
  if (uncertain) return (
    <div role="alert" className="reg-callout reg-callout--warning">
      {t.checkRecords}{' '}
      <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={records}>{t.mine}</button>
    </div>
  );
  const {application, choices, mode, requested} = current;
  const [usage, required] = copy[locale];
  const label = (field: Field) => field === 'nationality' ? t.nationality : t.profileFields[field];
  const visible = visiblePages(application, answers).flatMap((page) => page.Questions);
  const missing = visible.find((q) => q.Kind !== 'member' && q.Required && !answers[q.ID]?.length);
  const ready = consent && !missing;
  const {eventId, eventVersion, programRevision, surfaceRevision} = row;

  async function submit() {
    if (!ready || busy || request.current || document.hidden) return;
    const controller = new AbortController();
    const {signal} = controller;
    request.current = controller;
    setBusy(true);
    tell('');
    setMissingProfile(false);
    let writing = false;
    try {
      let deadline = Math.min(Date.parse(application.visibleUntil), Date.parse(application.endsAt));
      if (!before(deadline)) return tell(t.closed);
      const subjectId = await self(auth, signal);
      signal.throwIfAborted();
      if (!validId(subjectId)) throw Error();
      const grant = await annualRequest({
        action: 'general_review', mode, dataUseConsent: consent, subjectId, eventId, eventVersion,
        programRevision, surfaceRevision, fields: requested,
      }, auth, signal) as {available: string[]; expiresAt: number};
      signal.throwIfAborted();
      if (!Number.isSafeInteger(grant?.expiresAt) || !Array.isArray(grant.available) ||
        grant.available.some((field) => !profileField(field) || !requested.includes(field))) throw Error();
      deadline = Math.min(deadline, grant.expiresAt * 1000);
      const missing = visible.flatMap((q) =>
        q.Kind === 'member' && q.Required && profileField(q.Field) && !grant.available.includes(q.Field)
          ? [label(q.Field)] : [],
      );
      if (missing.length) {
        setMissingProfile(true);
        return tell(t.profileFields.fill + ' · ' + missing.join('、'));
      }
      const common: RegistrationWindowSubmission['application']['common'] = [];
      const individual: typeof common = [];
      for (const q of visible) {
        if (q.Kind === 'member' || !answers[q.ID]?.length) continue;
        (q.Individual ? individual : common).push({question: q.ID, values: answers[q.ID]});
      }
      const operationId = crypto.randomUUID();
      const body = {
        mode, eventId, eventVersion, subjects: [subjectId], operationId,
        application: {programRevision, surfaceRevision, common, people: [individual]},
      };
      const valid = () => !document.hidden && before(deadline);
      if (!valid() || new TextEncoder().encode(JSON.stringify(body)).length > 65536) throw Error();
      const preview = await api.review(body, signal);
      signal.throwIfAborted();
      if (!valid() || preview.mode !== mode || preview.operationId !== operationId || preview.state !== 'pending')
        throw Error();
      writing = true;
      const receipt = await api.submit(body, signal);
      signal.throwIfAborted();
      if (receipt.mode !== mode || !validId(receipt.entryId) || receipt.state !== 'pending') throw Error();
      done(receipt);
    } catch {
      if (signal.aborted) return;
      if (!writing) return tell(t.checkProfile);
      try {
        const {rows} = await api.query({}, signal);
        const match = rows.find((r) => currentWindow(r) && r.eventId === eventId && r.eventVersion === eventVersion);
        if (!signal.aborted && match?.receipt?.mode === mode && validId(match.receipt.entryId))
          return done(match.receipt);
      } catch {
        // Do not automatically repeat a write after an uncertain response.
      }
      if (!signal.aborted) markUncertain(true);
    } finally {
      request.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <fieldset disabled={busy} className="reg-card grid min-w-0 gap-4 p-4 sm:p-6">
        <GuestQuestions application={choices} answers={answers} onChange={setAnswers}
          labels={{required, select: t.chooseGender, number: ''}} />
        <p id="general-usage" className="text-sm leading-relaxed text-muted">
          {usage} {requested.map(label).join(' · ')}
        </p>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
          <input type="checkbox" name="dataUseConsent" required checked={consent}
            className="size-5 shrink-0 accent-primary-solid" aria-describedby="general-usage"
            onChange={(e) => agree(e.target.checked)} />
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
      </fieldset>
      {notice && (
        <p role="alert" className="reg-callout reg-callout--danger flex flex-wrap items-center justify-between gap-2">
          <span>{notice}</span>
          {missingProfile && (
            <a
              href={accountSiteUrlForBrowser() + '/profile'}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-primary underline"
            >
              {t.profileFields.fill} →
            </a>
          )}
        </p>
      )}
      {!ready && !busy && (
        <button type="button" className="min-h-11 text-start font-semibold text-primary underline underline-offset-4"
          onClick={(e) => {
            const selector = missing
              ? `[data-question="${missing.ID}"] :is(input,select)`
              : 'input[name="dataUseConsent"]';
            const target = e.currentTarget.form?.querySelector<HTMLElement>(selector);
            target?.focus({preventScroll: true});
            target?.scrollIntoView?.({block: 'center'});
          }}>
          {t.missingAnswer} · {missing?.Label ?? t.party.dataConfirm}
        </button>
      )}
      <button type="submit" disabled={busy || !ready}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground disabled:opacity-50">
        {busy ? (
          <>
            <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {t.registrationSending}
          </>
        ) : (
          t.confirmRegistration
        )}
      </button>
    </form>
  );
}

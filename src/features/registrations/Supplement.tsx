import {Check, Loader2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {useReleaseHold} from '@/lib/use-release-hold';
import {useBeforeUnload} from './useBeforeUnload';
import type {Locale} from '@/i18n/locales';
import type {getMessages} from '@/i18n/messages';
import {visiblePages, type Application, type Answers} from './guest';
import {validId} from './registrationId';
import {QuestionField} from './GuestQuestions';
import {useEditor} from './RegistrationField';

const copy = {
  'zh-Hant': ['活動補充資料', '填寫', '送出後無法修改，請先確認內容。', '送出補充資料', '已送出', '參加者', '（必填）', '請選擇', '尚未確認送出結果，請重新查詢。'],
  'zh-Hans': ['活动补充资料', '填写', '提交后无法修改，请先确认内容。', '提交补充资料', '已提交', '参加者', '（必填）', '请选择', '尚未确认提交结果，请重新查询。'],
  en: ['Additional event details', 'Fill in', 'Check your answers. You cannot edit them after submission.', 'Submit details', 'Submitted', 'Participant', ' (required)', 'Select', 'Submission unconfirmed. Check again.'],
  ja: ['追加情報', '入力', '送信後は変更できません。内容をご確認ください。', '追加情報を送信', '送信済み', '参加者', '（必須）', '選択', '送信結果を再確認してください。'],
  ko: ['추가 정보', '작성', '제출 후 수정할 수 없습니다. 내용을 확인하세요.', '추가 정보 제출', '제출 완료', '참가자', ' (필수)', '선택', '제출 결과를 다시 확인하세요.'],
};

type Pending = {form: Application['form']; positions: number[]; version: string};
type Props = {
  api: object;
  eventId: string;
  entryId: string;
  locale: Locale;
  labels: ReturnType<typeof getMessages>['registrations'];
  name: (position: number) => string | undefined;
};

// Clients predating supplemental forms must never fall back to the registration submit route.
export function Supplement(props: Props) {
  const {api} = props;
  if (!('submitRegistrationWindowFormStudio' in api) || typeof api.submitRegistrationWindowFormStudio !== 'function') return null;
  return <Details key={props.eventId + props.entryId} {...props} request={api.submitRegistrationWindowFormStudio as RequestStudio} />;
}

type RequestStudio = (body: object, signal: AbortSignal) => Promise<Partial<Pending> & {
  entryId: string;
  status: 'none' | 'pending' | 'submitted';
}>;

function Details({eventId, entryId, request, locale, labels: t, name}: Props & {request: RequestStudio}) {
  const [title, edit, hint, send, done, participant, required, select, unknown] = copy[locale];
  const [state, update] = useState<'none' | 'failed' | 'submitted' | Pending>('none');
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [attempt, retry] = useState(0);
  const [open, show] = useState(false);
  const [busy, submit] = useState(false);
  const [draft, change] = useState<Record<number, Answers>>({});
  useReleaseHold(busy || (unconfirmed && typeof state === 'object') || (open && Object.keys(draft).length > 0));
  useBeforeUnload(!busy && open && Object.keys(draft).length > 0);
  const scope = useRef('');
  const writing = useRef<AbortController | null>(null);
  const {trigger, start, back, change: markChanged} = useEditor(open, busy, t.party.discard, () => {show(false); change({});}, Object.keys(draft).length > 0);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    async function query() {
      try {
        const result = await request({eventId, entryId, action: 'query'}, signal);
        signal.throwIfAborted();
        if (result.entryId !== entryId) throw Error();
        const {status, version, form, positions} = result;
        if (status === 'submitted' || status === 'none') {
          show(false);
          setUnconfirmed(false);
          change({});
          return update(status);
        }
        if (status !== 'pending' || !validId(version) || !form?.Pages?.length || !positions?.length ||
          positions.some(p => !Number.isSafeInteger(p) || p < 1) || new Set(positions).size !== positions.length ||
          form.Pages.some(page => !page.Questions?.length || page.Questions.some(q =>
            !validId(q.ID) || q.Field || !['short','long','number','single','multi','dropdown','date'].includes(q.Kind)))) throw Error();
        // A lost response may be retried only after reading the current version.
        const key = [version, ...positions].join('/');
        if (scope.current !== key) {show(false); change({});}
        setUnconfirmed(false);
        scope.current = key;
        update({version, form, positions});
      } catch {
        if (!signal.aborted) {
          update(previous => typeof previous === 'object' ? previous : 'failed');
          setUnconfirmed(true);
        }
      } finally {
        if (!signal.aborted) setChecking(false);
      }
    }
    void query();
    return () => {controller.abort(); writing.current?.abort();};
  }, [attempt, eventId, entryId, request]);

  if (state === 'none') return null;
  if (state === 'submitted') return (
    <p role="status" className="reg-pill reg-pill--success w-fit">
      <Check size={13} aria-hidden="true" />
      <span>{title} · {done}</span>
    </p>
  );
  const warning = <p role="alert" className="reg-callout reg-callout--warning">{title} · {typeof state === 'object' ? unknown : t.failed}
    <button type="button" className="min-h-11 px-3 font-semibold text-primary underline" disabled={checking} onClick={() => {setChecking(true); retry(n => n + 1);}}>{checking ? t.loading : t.retry}</button>
  </p>;
  if (typeof state === 'string') return warning;
  const heading = <button type="button" aria-expanded={open} disabled={busy} className="reg-btn-soft min-h-11 text-sm font-semibold"
    ref={trigger} onClick={() => {if (open) back(); else if (start()) show(true);}}>{edit} · {title}</button>;
  if (!open) return unconfirmed ? warning : heading;

  const {form, positions, version} = state;
  // Index zero is entry-wide. Keep each participant's answers isolated, while
  // allowing their conditions to reference shared choices.
  const sections = [0, ...positions].map(position => {
    const answers = {...draft[0], ...draft[position]};
    const pages = visiblePages({form}, answers).map(page => ({
      ...page, Questions: page.Questions.filter(q => !!q.Individual === !!position),
    })).filter(page => page.Questions.length);
    const values = pages.flatMap(page => page.Questions.flatMap(({ID}) =>
      answers[ID]?.length ? [{Question: ID, Values: answers[ID]}] : []));
    return {position, pages, answers, values};
  });

  async function save() {
    if (unconfirmed || writing.current || document.hidden) return;
    const controller = new AbortController();
    writing.current = controller;
    submit(true);
    try {
      const result = await request({action: 'submit', eventId, entryId, version, positions,
        common: sections[0].values, people: sections.slice(1).map(section => section.values)}, controller.signal);
      if (result.entryId !== entryId || result.status !== 'submitted' || result.version !== version) throw Error();
      if (!controller.signal.aborted) {show(false); change({}); update('submitted');}
    } catch {
      if (!controller.signal.aborted) setUnconfirmed(true);
    } finally {
      writing.current = null;
      if (!controller.signal.aborted) submit(false);
    }
  }

  // Reserve the validation line so blur after a correction cannot move Submit out from under the pointer.
  return <div className="space-y-3">{heading}<form className="reg-card grid gap-4 p-4 sm:p-5 [&_.hhc-field]:grid-rows-[auto_auto_minmax(1lh,auto)]" onSubmit={e => {e.preventDefault(); void save();}}>
    {sections.map(({position, pages, answers}) => pages.length > 0 &&
      <fieldset key={position} disabled={busy || unconfirmed} className="grid min-w-0 gap-4">
        {position > 0 && <legend className="font-semibold">{participant} {position} {name(position)}</legend>}
        {pages.map(page => <fieldset key={page.ID} className="grid min-w-0 gap-3">
          <legend className="mb-2">{page.Title}</legend>
          {page.Questions.map(q => <QuestionField key={q.ID} q={q} values={answers[q.ID] ?? []}
            labels={{required, select, number: ''}} set={values => {
              markChanged();
              change(current => ({...current, [position]: {...current[position], [q.ID]: values}}));
            }} />)}
        </fieldset>)}
      </fieldset>)}
    {unconfirmed ? warning : <p className="text-sm text-muted">{hint}</p>}
    <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-3">
      <button type="button" className="reg-btn-outline min-h-11 px-4 text-sm" disabled={busy} onClick={() => back()}>{t.party.back}</button>
      <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary-solid px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy || unconfirmed}>
        {busy ? (
          <>
            <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {t.registrationSending}
          </>
        ) : (
          send
        )}
      </button>
    </div>
  </form></div>;
}

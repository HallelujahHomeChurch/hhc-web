import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, CalendarDays, MapPin} from 'lucide-react';
import type {createRegistrationWindowsClient, RegistrationWindowMember, RegistrationWindowReceipt} from '@hallelujahhomechurch/operations-client';
import type {getMessages} from '@/i18n/messages';

type Props = {
  row: RegistrationWindowMember;
  owner: string;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  labels: ReturnType<typeof getMessages>['registrations'];
  back: () => void;
  records: () => void;
};
type Answers = Record<string,string>;

function trialQuestions(row: RegistrationWindowMember, answers: Answers) {
  if (row.mode !== 'trial' || row.form?.ID !== '3d487a41-0ad0-4264-84cc-634274037b16') return [];
  const questions = row.form.Pages.flatMap(page => page.Questions).filter(q => q.Kind !== 'member');
  if (questions.some(q => q.Kind !== 'single' || !q.Individual || !q.Options?.length)) return [];
  return questions.filter(q => !q.When?.length || q.When.every(rule => answers[rule.Parent] === rule.Option));
}

export function EventRegistration({row, api, owner, labels: t, back, records}: Props) {
  const [answers, setAnswers] = useState<Answers>({});
  const [receipt, setReceipt] = useState<RegistrationWindowReceipt>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const [operationId] = useState(() => crypto.randomUUID());
  useEffect(() => () => pending.current?.abort(), []);
  const saved = receipt ?? row.receipt;
  const questions = trialQuestions(row, answers);
  const ready = questions.length > 0 && questions.every(q => !q.Required || answers[q.ID]);
  function change(id: string, value: string) {
    const next = {...answers, [id]: value};
    const visible = trialQuestions(row, next);
    setAnswers(Object.fromEntries(visible.filter(q => next[q.ID]).map(q => [q.ID, next[q.ID]])));
  }
  async function submit() {
    if (!ready || pending.current || saved || row.mode !== 'trial' || error) return;
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    const {eventId, eventVersion, programRevision, surfaceRevision} = row;
    const person = questions.filter(q => answers[q.ID]).map(q => ({question:q.ID, values:[answers[q.ID]]}));
    const body = {eventId, eventVersion, operationId, mode:'trial' as const, subjects:[owner],
      application:{programRevision, surfaceRevision, common:[], people:[person]}};
    try {
      const review = await api.review(body, signal);
      if (signal.aborted) return;
      if (review.mode !== 'trial' || review.operationId !== operationId || review.state !== 'pending') throw Error();
      const result = await api.submit(body, signal);
      if (result.mode !== 'trial' || !result.entryId) throw Error();
      if (!signal.aborted) setReceipt(result);
    } catch {
      if (!signal.aborted) setError(t.checkRecords);
    } finally {
      if (!signal.aborted) setBusy(false);
      pending.current = null;
    }
  }
  return <main className="shell max-w-3xl space-y-5 py-7 [overflow-wrap:anywhere]">
    <button className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary" disabled={busy} onClick={back}>
      <ArrowLeft size={18} aria-hidden="true"/>{t.list}
    </button>
    <header className="space-y-3">
      <h1 className="text-2xl font-bold text-ink sm:text-3xl">{row.title}</h1>
      {row.layout.filter(b => b.Kind === 'schedule' || b.Kind === 'location').map(({Kind,Text}, i) => {
        const Icon = Kind === 'schedule' ? CalendarDays : MapPin;
        return <p key={i} className="flex items-start gap-2 text-muted"><Icon className="mt-1 shrink-0" size={17} aria-hidden="true"/>{Text}</p>;
      })}
      {row.layout.some(b => b.Kind === 'paragraph') && <details>
        <summary className="cursor-pointer py-2 font-semibold text-primary">{t.eventDetails}</summary>
        {row.layout.filter(b => b.Kind === 'paragraph').map((b,i) => <p key={i} className="whitespace-pre-wrap py-1">{b.Text}</p>)}
      </details>}
    </header>
    {(saved?.mode ?? row.mode) === 'trial' && <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm">{t.trialHint}</p>}
    {saved ? <section className="space-y-3" role="status">
      <h2 className="text-xl font-bold">{saved.mode === 'trial' ? t.trialSent : t[saved.state]}</h2>
      <p>{t.number} · {saved.entryId.slice(0,8).toUpperCase()}</p>
      <button className="min-h-11 font-semibold underline" onClick={records}>{t.mine}</button>
    </section> : error ? <div role="alert"><p>{error}</p><button className="min-h-11 underline" onClick={records}>{t.mine}</button></div> :
    questions.length ? <form className="space-y-6 rounded-2xl border border-line bg-paper p-5 sm:p-7" onSubmit={e => {e.preventDefault(); void submit();}}>
      {questions.map(q => <fieldset key={q.ID} disabled={busy} className="grid min-w-0 gap-2">
        <legend className="pb-3 font-semibold">{q.Label}</legend>
        <div className="flex flex-wrap gap-2">{q.Options?.map(o => <label key={o.ID} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-4 py-2 has-checked:border-primary has-checked:bg-primary-soft">
          <input type="radio" name={q.ID} checked={answers[q.ID] === o.ID} required={q.Required} onChange={() => change(q.ID,o.ID)}/>{o.Label}
        </label>)}</div>
      </fieldset>)}
      <button type="submit" disabled={busy || !ready} className="min-h-12 w-full rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground disabled:opacity-50">{busy ? t.registrationSending : t.confirmRegistration}</button>
    </form> : <p role="status">{t.failed}</p>}
  </main>;
}

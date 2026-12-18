import {Button, Field, Form} from '@hallelujahhomechurch/ui';
import {useEffect, useRef, useState} from 'react';
import {SectionCard} from '@/components/ui/SectionCard';
import {publicClient} from './client';
import {challenge, token, validId, type Answers, type GuestCommand, type GuestView} from './guest';
import {GuestQuestions} from './GuestQuestions';
import {guestLabels} from './guestLabels';

// The rehearsal accepts only the non-routable mailbox subset used by the test inbox.
const testMailbox = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+test$/;

type Stage =
  | {step: 'edit'}
  | {step: 'verify'; draft: GuestCommand; challengeId: string; expires: number}
  | {step: 'receipt'; receiptId: string; receipt: string; expires: number}
  | {step: 'confirmed' | 'revoked' | 'unknown'};
type Props = {guest: GuestView; locale: keyof typeof guestLabels; masked: boolean};

export function GuestVerification({guest, locale, masked}: Props) {
  const labels = guestLabels[locale];
  const [stage, setStage] = useState<Stage>({step: 'edit'});
  const [email, setEmail] = useState('');
  const [answers, setAnswers] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const code = useRef<HTMLInputElement>(null);
  const expires = 'expires' in stage ? stage.expires : undefined;

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!expires) return;
    const timer = window.setTimeout(() => {
      request.current?.abort();
      request.current = null;
      setBusy(false);
      setStage({step: 'edit'});
      setError(labels.expired);
    }, Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expires, labels]);

  useEffect(() => {
    if (stage.step === 'verify') code.current?.focus();
    else if (stage.step !== 'edit' || error) heading.current?.focus();
  }, [stage, error]);

  async function send(body: GuestCommand) {
    if (request.current || masked || document.hidden || (expires && expires <= Date.now())) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    const consume = body.action === 'query' || body.action === 'revoke';
    try {
      const result = await publicClient().guest(body, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
      if (controller.signal.aborted) return;
      if (result.submissionEnabled !== false) throw new Error();
      if (consume) {
        if (result.state !== (body.action === 'query' ? 'verified' : 'revoked')) throw new Error();
        setStage({step: body.action === 'query' ? 'confirmed' : 'revoked'});
        return;
      }
      const until = Date.parse(result.expiresAt ?? '');
      if (!(until > Date.now())) throw new Error();
      if (body.action === 'challenge' && result.state === 'challenged' && validId(result.challengeId)) {
        setStage({step: 'verify', draft: body, challengeId: result.challengeId, expires: until});
      } else if (body.action === 'verify' && result.state === 'verified' && validId(result.receiptId)
          && result.receipt && token.test(result.receipt)) {
        setEmail('');
        setAnswers({});
        setStage({step: 'receipt', receiptId: result.receiptId, receipt: result.receipt, expires: until});
      } else throw new Error();
    } catch (reason) {
      if (controller.signal.aborted) return;
      // A lost response can still consume the single-use receipt. Never replay it.
      if (consume) setStage({step: 'unknown'});
      else {
        const status = reason && typeof reason === 'object' && 'status' in reason ? reason.status : null;
        setError(status === 429 ? labels.limited : body.action === 'verify' && (status === 403 || status === 400)
          ? labels.invalid : labels.retry);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  if (masked) return null;
  if (typeof guest === 'string') return <p role="status" className="shell">{labels[guest]}</p>;
  const {link, application} = guest;
  return (
    <div className="shell">
      <SectionCard ariaLabel={labels.title} className="mx-auto max-w-2xl space-y-4 p-4 [overflow-wrap:anywhere] sm:p-7 [&_button]:whitespace-normal! [&_input]:min-w-0">
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{labels.title}</h2>
        <p role="status">{busy ? labels.sending : stage.step === 'edit' ? labels.intro : stage.step === 'verify'
          ? labels.instructions : stage.step === 'receipt' ? labels.verified : labels[stage.step]}</p>
        {expires && <p>{labels.until} <time dateTime={new Date(expires).toISOString()}>{new Date(expires).toLocaleString(locale)}</time></p>}
        {error && <p role="alert" className="text-[var(--hhc-danger)]">{error}</p>}
        {stage.step === 'edit' && (
          <Form autoComplete="off" className="grid gap-5" onSubmit={e => {
            e.preventDefault();
            const mailbox = email.trim().toLowerCase();
            if (!testMailbox.test(mailbox) || mailbox.indexOf('@') > 64) {
              setError(labels.hint);
              return;
            }
            void send(challenge(link, application, mailbox, answers));
          }}>
            <fieldset disabled={busy} className="grid min-w-0 gap-5">
              <GuestQuestions application={application} answers={answers} onChange={setAnswers} labels={labels}/>
              <Field type="email" label={labels.email} description={labels.hint} value={email} onChange={setEmail}
                isRequired maxLength={254} autoComplete="off"/>
              <Button size="lg" isDisabled={busy} type="submit">{labels.request}</Button>
            </fieldset>
          </Form>
        )}
        {stage.step === 'verify' && (
          <Form autoComplete="off" className="grid grid-cols-1 gap-4" onSubmit={e => {
            e.preventDefault();
            const input = code.current;
            const proof = input?.value.trim() ?? '';
            if (input) input.value = '';
            if (!token.test(proof)) return setError(labels.invalid);
            void send({...stage.draft, action: 'verify', challengeId: stage.challengeId, proof});
          }}>
            <label className="grid grid-cols-1 gap-2">{labels.code}
              <input ref={code} type="password" required autoComplete="off" disabled={busy} spellCheck={false}
                className="min-h-11 w-full rounded-lg border border-[var(--hhc-control-border)] bg-[var(--hhc-surface-raised)] px-3"/>
            </label>
            <Button size="lg" isDisabled={busy} type="submit">{labels.verify}</Button>
            <Button size="lg" variant="secondary" isDisabled={busy} type="button" onPress={() => {
              setStage({step: 'edit'});
              setError('');
            }}>{labels.edit}</Button>
          </Form>
        )}
        {stage.step === 'receipt' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['query', 'revoke'] as const).map(action => (
              <Button key={action} size="lg" variant={action === 'query' ? 'primary' : 'secondary'} isDisabled={busy}
                onPress={() => void send({action, link, receiptId: stage.receiptId, receipt: stage.receipt})}>
                {labels[action]}
              </Button>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

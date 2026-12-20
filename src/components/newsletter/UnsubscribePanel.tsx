'use client';

import Link from 'next/link';
import {useState} from 'react';
import {captureHandledError} from '@/lib/observability';

type Labels = {
  title: string;
  description: string;
  confirm: string;
  pending: string;
  successTitle: string;
  successBody: string;
  invalid: string;
  error: string;
  home: string;
};

type UnsubscribePanelProps = {
  homeHref: string;
  labels: Labels;
  token: string;
};

export function UnsubscribePanel(props: UnsubscribePanelProps) {
  return <UnsubscribeForm key={props.token} {...props}/>;
}

function UnsubscribeForm({homeHref, labels, token}: UnsubscribePanelProps) {
  const [state, setState] = useState<'idle' | 'pending' | 'success' | 'error' | 'invalid'>(token ? 'idle' : 'invalid');
  const [message, setMessage] = useState(token ? '' : labels.invalid);

  async function unsubscribe() {
    setState('pending');
    let response: Response | null = null;
    try {
      response = await fetch('/api/engagement/v1/newsletter/unsubscribe', {
        body: JSON.stringify({token}),
        headers: {'Content-Type': 'application/json'},
        method: 'POST'
      });
    } catch (error) {
      captureHandledError(error, {operation: 'newsletter.unsubscribe'});
    }

    if (!response?.ok) {
      if (response && response.status !== 400) captureHandledError(new Error('Newsletter unsubscribe failed'), {operation: 'newsletter.unsubscribe', tags: {status: response.status}});
      setMessage(response?.status === 400 ? labels.invalid : labels.error);
      setState(response?.status === 400 ? 'invalid' : 'error');
      return;
    }

    setState('success');
  }

  if (state === 'success') {
    return (
      <section className="newsletter-unsubscribe" aria-labelledby="unsubscribe-success-title">
        <span className="newsletter-unsubscribe__mark" aria-hidden="true">✓</span>
        <h1 id="unsubscribe-success-title" tabIndex={-1} ref={node => {node?.focus();}}>{labels.successTitle}</h1>
        <p>{labels.successBody}</p>
        <Link className="newsletter-unsubscribe__secondary" href={homeHref}>{labels.home}</Link>
      </section>
    );
  }

  return (
    <section className="newsletter-unsubscribe" aria-labelledby="unsubscribe-title">
      <h1 id="unsubscribe-title">{labels.title}</h1>
      <p>{labels.description}</p>
      {message && <p className="newsletter-unsubscribe__error" role="alert">{message}</p>}
      {state !== 'invalid' && (
        <button
          className="newsletter-unsubscribe__primary"
          disabled={state === 'pending'}
          onClick={unsubscribe}
          type="button"
        >
          {state === 'pending' ? labels.pending : labels.confirm}
        </button>
      )}
      {state === 'invalid' && <Link className="newsletter-unsubscribe__secondary" href={homeHref}>{labels.home}</Link>}
    </section>
  );
}

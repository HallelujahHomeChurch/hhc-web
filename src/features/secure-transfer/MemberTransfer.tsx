'use client';

import {useMemo} from 'react';
import {passwordMemberTransfers} from '@hallelujahhomechurch/operations-client/secure-transfer';
import {useAccountAuth, useAccountAuthorization, useAccountSignIn, useMemberAccessRetry, useTransferAccess} from '@/components/layout/AccountControl';
import type {Locale} from '@/i18n/locales';
import {MemberPanel} from './MemberPanel';
import {labels, receipts} from './labels';
import {readSent} from './sent';
import {transferPost} from './post';

export function MemberTransfer({locale}: {locale:Locale}) {
  const copy = labels[locale];
  const auth = useAccountAuth();
  const access = useTransferAccess();
  return <div className="mx-auto max-w-[748px] py-6 md:py-10">
    {auth.status === 'authenticated' && (access === 'allowed' || access === 'refreshing') && <div className="mb-5 flex items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-wide md:text-[32px]">{copy.title}</h1>
        <p className="mt-1 text-sm text-muted md:text-base">{copy.intro}</p>
      </div>
      <svg aria-hidden="true" viewBox="0 0 210 80" className="hidden w-44 shrink-0 md:block">
        <path d="M4 63 Q59 78 81 45 C100 14 49 28 81 54 Q101 71 143 40" fill="none" stroke="currentColor" className="text-teal" strokeWidth="2" strokeDasharray="5 5"/>
        <path d="M121 29L202 4 174 65 154 43 145 57 144 38Z" fill="#e78b75"/>
        <path d="M121 29L202 4 144 38Z" fill="#f4b69a"/>
        <path d="M144 38L202 4 154 43 145 57Z" fill="#ac4338"/>
      </svg>
    </div>}
    <TransferContent locale={locale}/>
  </div>;
}

function TransferContent({locale}: {locale:Locale}) {
  const auth = useAccountAuth();
  const retry = useMemberAccessRetry();
  const signIn = useAccountSignIn();
  const access = useTransferAccess();
  const {getAccessToken} = useAccountAuthorization();
  const signer = process.env.NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK?.trim();
  const post = useMemo(() => transferPost(getAccessToken), [getAccessToken]);
  const api = useMemo(() => signer ? {...passwordMemberTransfers(post, signer),sent:readSent(post)} : null, [post, signer]);
  const copy = receipts[locale];
  if (auth.status === 'anonymous') return <button className="rounded-xl bg-primary-solid p-4 text-primary-foreground" onClick={() => void signIn?.()}>{copy.login}</button>;
  if (auth.status === 'checking') return <p role="status">{copy.checking}</p>;
  if (access === 'denied') return <p role="alert">{copy.denied}</p>;
  if (!api || auth.status !== 'authenticated' || access === 'unavailable') return <>
    <p role="alert">{copy.accessFailed}</p>
    {api && retry && <button type="button" className="mt-4 rounded-xl border border-line px-5 py-3 font-semibold" onClick={retry}>{copy.retry}</button>}
  </>;
  return <MemberPanel checking={access === 'loading'} refreshing={access === 'refreshing'} key={auth.session.user.id} binding={auth.session.user.id} api={api} locale={locale}/>;
}

'use client';

import {useMemo} from 'react';
import {passwordMemberTransfers} from '@hallelujahhomechurch/operations-client/secure-transfer';
import {useAccountAuth, useAccountAuthorization, useAccountSignIn, useTransferAccess} from '@/components/layout/AccountControl';
import type {Locale} from '@/i18n/locales';
import {MemberPanel} from './MemberPanel';
import {labels, receipts} from './labels';
import {transferPost} from './post';

export function MemberTransfer({locale}: {locale:Locale}) {
  const auth = useAccountAuth();
  const signIn = useAccountSignIn();
  const access = useTransferAccess();
  const {getAccessToken} = useAccountAuthorization();
  const signer = process.env.NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK?.trim();
  const api = useMemo(() => signer ? passwordMemberTransfers(transferPost(getAccessToken), signer) : null, [getAccessToken, signer]);
  const copy = receipts[locale];
  if (auth.status === 'anonymous') return <button className="rounded-xl bg-primary-solid p-4 text-primary-foreground" onClick={() => void signIn?.()}>{copy.login}</button>;
  if (auth.status === 'checking') return <p role="status">{copy.loading}</p>;
  if (!api || auth.status !== 'authenticated' || access === 'denied' || access === 'unavailable') return <p role="alert">{access === 'denied' ? copy.denied : labels[locale].unavailable}</p>;
  return <MemberPanel checking={access === 'loading'} key={auth.session.user.id} binding={auth.session.user.id} api={api} locale={locale}/>;
}

'use client';

import {useAccountAuth, useMemberAccessRetry} from './AccountControl';
import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {Button} from '@/components/ui/Button';

type Props = {signIn: string; labels: {checking: string; retrySession: string; manageAccount: string}};

export function AccountHelpAction({signIn, labels}: Props) {
  const auth = useAccountAuth();
  const retry = useMemberAccessRetry();
  if (auth.status === 'checking') return <p role="status" className="mt-5 flex min-h-11 items-center">{labels.checking}</p>;
  if (auth.status === 'unavailable') return (
    <button type="button" className="mt-5 min-h-11 text-primary underline" onClick={retry}>{labels.retrySession}</button>
  );
  const member = auth.status === 'authenticated';
  return <Button className="mt-5" href={accountSiteUrlForBrowser() + (member ? '/profile' : '/login')}>
    {member ? labels.manageAccount : signIn}
  </Button>;
}

import {Loader2} from 'lucide-react';
import {useState} from 'react';
import type {RegistrationStayResult} from '@hallelujahhomechurch/operations-client';
import type {Labels} from './PassportFields';

type Props = {
  canInvite?: boolean; canRevoke?: boolean;
  current: RegistrationStayResult;
  eventId: string;
  labels: Labels;
  busyAction?: 'invite' | 'revoke' | 'change';
  submit?: (action: 'invite' | 'revoke') => Promise<void>;
};

const action = 'min-h-11 font-semibold underline text-primary';
const primary = 'min-h-11 min-w-0 rounded-full bg-primary-solid px-4 py-2 font-semibold text-primary-foreground';

export function StayInvitation({current, labels, eventId, busyAction, submit,canInvite=true,canRevoke=true}: Props) {
  const t = labels.party;
  const [confirm, setConfirm] = useState<'invite' | 'revoke'>();
  const [notice, setNotice] = useState('');
  const code = current.code;
  // An invitation created before redisplay was supported may still be active.
  const unavailable = 'inviteUnavailable' in current && current.inviteUnavailable === true;
  const hasInvite = !!code || unavailable;
  async function copy(kind: 'link' | 'code' | 'share') {
    if (!code || document.hidden) return;
    const url = new URL(location.pathname, location.origin);
    url.hash = 'event-' + eventId + '/' + code;
    setNotice('');
    try {
      if (kind === 'share') {
        await navigator.share({title: t.code, url: url.href});
      } else {
        await navigator.clipboard.writeText(kind === 'code' ? code : url.href);
        setNotice(t.copied);
      }
    } catch (error) {
      if (kind !== 'share') setNotice(t.copyManually);
      else if (!(error instanceof Error && error.name === 'AbortError')) setNotice(labels.failed);
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      {code ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">{t.code}</p>
          <code dir="ltr" className="block select-all wrap-anywhere text-lg font-bold">{code}</code>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" className={primary} onClick={() => void copy('link')}>{t.copy}</button>
            <button type="button" className={action} onClick={() => void copy('code')}>{t.copyCode}</button>
            {typeof navigator.share === 'function' && (
              <button type="button" className={action} onClick={() => void copy('share')}>{t.share}</button>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
        </div>
      ) : unavailable ? <p className="text-sm">{t.inviteUnavailable}</p> : null}
      {!submit ? null : confirm ? (
        <div className="space-y-1 border-t border-line pt-3">
          <p role="alert">{t.replaceWarning}</p>
          <div className="flex flex-wrap gap-x-4">
            <button type="button" className={action} onClick={() => setConfirm(undefined)}>{t.back}</button>
            <button type="button" className={action + ' inline-flex items-center gap-1.5'} onClick={() => void submit(confirm)}>
              {busyAction === confirm ? (
                <>
                  <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                  {labels.submittingRequest}
                </>
              ) : confirm === 'invite' ? (
                t.confirmInvite
              ) : (
                t.confirmRevoke
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 text-sm">
          {canInvite && <button
            type="button"
            className={action + ' inline-flex items-center gap-1.5'}
            onClick={() => hasInvite ? setConfirm('invite') : void submit('invite')}
          >
            {!hasInvite && busyAction === 'invite' ? (
              <>
                <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                {labels.submittingRequest}
              </>
            ) : (
              t.invite
            )}
          </button>}
          {hasInvite && canRevoke && (
            <button type="button" className={action} onClick={() => setConfirm('revoke')}>{t.revoke}</button>
          )}
        </div>
      )}
    </div>
  );
}

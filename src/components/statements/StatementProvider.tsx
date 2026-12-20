'use client';
import {createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {createHhcWebClient, type ActiveStatement, type PublicContentItem} from '@hallelujahhomechurch/hhc-web-client';
import {readAnonymousStatementDismissal, writeAnonymousStatementDismissal, statementRefKey} from '@hallelujahhomechurch/preferences';
import {useAccountAuth, useBulletinAuthorization} from '@/components/layout/AccountControl';
import type {Locale} from '@/i18n/locales';
import {isStatementSuppressedPath, statementIsActive} from '@/features/statements/visibility';
import {StatementDialog, type StatementLabels} from './StatementDialog';
import {whenPromptIdle} from '@/components/layout/prompt-idle';
import {captureHandledError} from '@/lib/observability';

// Document lifetime survives SPA route and locale-layout remounts, but not reloads.
const prompted = new Set<string>();
const Context = createContext<{statement: PublicContentItem | null; labels: StatementLabels} | null>(null);
export const useStatement = () => useContext(Context);

export function StatementProvider({children, locale, labels}: {children: ReactNode; locale: Locale; labels: StatementLabels}) {
  const auth = useAccountAuth();
  const authorization = useBulletinAuthorization();
  const subject = auth.status === 'authenticated' ? auth.session.user.id : auth.status === 'anonymous' ? 'anonymous' : null;
  const pathname = usePathname();
  const statementsSuppressed = isStatementSuppressedPath(pathname ?? '');
  const [active, setActive] = useState<ActiveStatement | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [preference, setPreference] = useState<{key: string; hidden: boolean} | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const scope = useRef<{controller: AbortController; client: ReturnType<typeof createHhcWebClient>; subject: string | null; key?: string | null; refreshing: boolean} | null>(null);
  const [reevaluate, setReevaluate] = useState(0);
  const offset = useRef(0);
  useEffect(() => {
    if (statementsSuppressed) return;
    const controller = new AbortController();
    const baseUrl = `${window.location.origin}/api`;
    const publicClient = createHhcWebClient({baseUrl, getAccessToken: () => null});
    const client = createHhcWebClient({baseUrl, ...authorization});
    const current = {controller, client, subject, refreshing: false, key: scope.current?.subject === subject ? scope.current.key : null};
    scope.current = current;
    let refreshDue = false;
    let boundaryTimer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      if (current.refreshing || controller.signal.aborted) return;
      current.refreshing = true;
      try {
        const result = await publicClient.getActiveStatement(locale, controller.signal);
        if (controller.signal.aborted) return;
        offset.current = Date.parse(result.serverNow) - Date.now();
        const item = result.statement && statementIsActive(result.statement, Date.parse(result.serverNow)) ? result.statement : null;
        setActive({...result, statement: item});
        // The publication boundary must still apply while the account preference is loading.
        clearTimeout(boundaryTimer);
        const boundary = result.nextChangeAt ?? item?.popupEndsAt;
        if (boundary) boundaryTimer = setTimeout(() => {
          setActive(null);
          if (current.refreshing) refreshDue = true;
          else void refresh();
        }, Math.min(2_147_483_647, Math.max(0, Date.parse(boundary) - Date.parse(result.serverNow))));
        if (subject && item) {
          const ref = {statementId: item.id, publishedVersion: item.publishedVersion ?? 0};
          const key = `${subject}:${statementRefKey(ref)}`;
          try {
            const hidden = subject === 'anonymous' ? readAnonymousStatementDismissal(ref) : (await client.getStatementDismissal(ref, controller.signal)).dismissed;
            if (!controller.signal.aborted) setPreference({key, hidden});
          } catch (error) {
            if (!controller.signal.aborted) {
              captureHandledError(error, {operation: 'statement.dismissal.read', tags: {locale}});
              setPreference({key, hidden: true});
            }
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          captureHandledError(error, {operation: 'statement.active', tags: {locale}});
          setActive(null);
        }
      } finally {
        current.refreshing = false;
        if (refreshDue) {
          refreshDue = false;
          void refresh();
        }
      }
    }
    const visibleRefresh = () => {if (document.visibilityState === 'visible') void refresh();};
    const recheck = () => setReevaluate((value) => value + 1);
    visibleRefresh();
    window.addEventListener('online', visibleRefresh);
    const interval = setInterval(visibleRefresh, 60_000);
    window.addEventListener('focus', visibleRefresh);
    document.addEventListener('visibilitychange', visibleRefresh);
    window.addEventListener('storage', recheck);
    return () => {
      controller.abort(); clearInterval(interval); clearTimeout(boundaryTimer);
      window.removeEventListener('online', visibleRefresh);
      window.removeEventListener('focus', visibleRefresh);
      document.removeEventListener('visibilitychange', visibleRefresh);
      window.removeEventListener('storage', recheck);
    };
  }, [locale, statementsSuppressed, subject, authorization]);
  const statement = statementsSuppressed ? null : active?.statement ?? null;
  const ref = useMemo(() => statement ? {statementId: statement.id, publishedVersion: statement.publishedVersion ?? 0} : null, [statement]);
  const key = subject && ref && Number.isSafeInteger(ref.publishedVersion) && ref.publishedVersion > 0 ? `${subject}:${statementRefKey(ref)}` : null;
  const saving = savingKey === key && key !== null;
  useEffect(() => {if (scope.current) scope.current.key = key}, [key]);
  /* eslint-disable react-hooks/set-state-in-effect -- Synchronize document prompt state with external preferences and route entry. */
  useEffect(() => {
    if (!statement || !key || preference?.key !== key || preference.hidden || !statementIsActive(statement, Date.now() + offset.current)) {setOpenKey(null); return;}
    const articlePath = (value?: string | null) => value?.replace(/^\/[^/]+/, '').replace(/\/$/, '');
    if (articlePath(pathname) === articlePath(statement.href)) {prompted.add(key); setOpenKey(null); return;}
    if (subject === 'anonymous' && ref && readAnonymousStatementDismissal(ref)) {setOpenKey(null); return;}
    if (prompted.has(key)) return;
    return whenPromptIdle(() => {
      const current = scope.current;
      if (!current || current.refreshing || current.controller.signal.aborted || current.subject !== subject || current.key !== key) return;
      if (!statementIsActive(statement, Date.now() + offset.current)) return;
      if (subject === 'anonymous' && ref && readAnonymousStatementDismissal(ref)) return;
      prompted.add(key);
      setOpenKey(key);
    });
  }, [statement, key, preference, pathname, reevaluate, subject, ref]);
  /* eslint-enable react-hooks/set-state-in-effect */
  async function close(hide: boolean) {
    if (!ref || !key) return;
    if (saving) {
      setOpenKey(null);
      return;
    }
    const current = scope.current;
    setErrorKey(null);
    if (hide) {
      setSavingKey(key);
      try {
        if (subject === 'anonymous') {
          if (!writeAnonymousStatementDismissal(ref)) throw new Error('Statement preference storage unavailable');
        } else {
          if (!current || current.subject !== subject) return;
          await current.client.dismissStatement(ref, current.controller.signal);
        }
      } catch (error) {
        if (current?.controller.signal.aborted || scope.current !== current || current?.key !== key) return;
        captureHandledError(error, {operation: 'statement.dismissal.write', tags: {locale}});
        setErrorKey(key);
      } finally {
        setSavingKey(value => value === key ? null : value);
      }
    }
    if (!current?.controller.signal.aborted && scope.current === current && current?.key === key) setOpenKey(null);
  }
  return <Context.Provider value={{statement, labels}}>{children}{errorKey === key && key ? <div role="status" className="fixed inset-x-4 top-[calc(var(--site-top-chrome-height,0px)+12px)] z-40 mx-auto flex max-w-lg items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-2 text-ink shadow-warm">
    {labels.syncError}
    <button type="button" className="min-h-11 min-w-11 shrink-0" aria-label={labels.close} onClick={() => setErrorKey(null)}>×</button>
  </div> : null}{openKey === key && key && statement ? <StatementDialog key={key} statement={statement} labels={labels} saving={saving} onClose={close} /> : null}</Context.Provider>;
}

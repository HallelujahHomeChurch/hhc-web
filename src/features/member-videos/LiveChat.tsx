'use client';

import {useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {ArrowDown, MessageCircle, MoreVertical, SendHorizontal, Smile, UserRound, X} from 'lucide-react';
import type {createMemberVideoApi} from './api';
import styles from './LiveChat.module.css';
import {chatLabels} from './chat-labels';
import {CommentAvatar} from './CommentAvatar';

type Api = Pick<ReturnType<typeof createMemberVideoApi>, 'chatEvents' | 'postChat'>;
type Message = {authorKind?: 'member' | 'official'; id: string; text: string; displayName?: string; avatarUrl?: string; createdAt?: string};
async function consume(response: Response, apply: (cursor: string, msg: Message) => void) {
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream'))
    throw Error('Invalid stream');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) return;
      buffer = (buffer + value).replaceAll('\r\n', '\n');
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end).split('\n');
        buffer = buffer.slice(end + 2);
        const id = frame
          .find((line) => line.startsWith('id:'))
          ?.slice(3)
          .trim();
        const data = frame
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (id && data) {
          const msg = JSON.parse(data);
          if (typeof msg.id !== 'string' || typeof msg.text !== 'string') throw Error('Invalid chat message');
          apply(id, msg);
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const desktopQuery = '(min-width:1000px)';
const desktopDefault = () => window.matchMedia?.(desktopQuery).matches ?? false;
const serverDefault = () => null;
const isVisible = () => document.visibilityState !== 'hidden';
function listenVisibility(fn: () => void) {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
}
function listenSize(fn: () => void) {
  const query = window.matchMedia?.(desktopQuery);
  query?.addEventListener?.('change', fn);
  return () => query?.removeEventListener?.('change', fn);
}

export function LiveChat({api, room, locale}: {api: Api; room: string; locale: string}) {
  const t = chatLabels(locale);
  const defaultOpen = useSyncExternalStore(listenSize, desktopDefault, serverDefault);
  const [override, setOpen] = useState<boolean | null>(null);
  const open = override ?? defaultOpen;
  const visible = useSyncExternalStore(listenVisibility, isVisible, () => false);
  const [available, setAvailable] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [frozen, setFrozen] = useState<Message[] | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<'options' | 'emoji' | null>(null);
  const [times, setTimes] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const cursor = useRef('');
  const following = useRef(true);
  const dragStart = useRef<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = panel.current;
    if (!open || !available || !element || !viewport) return;
    // Safari can pan the visual viewport and zoom inputs while its candidate
    // bar is open. Keep the composer within that viewport, even when only a
    // narrow strip of the player and the keyboard fit on screen together.
    const measure = () => {
      const focused = element.contains(document.activeElement);
      const keyboard =
        (focused || element.hasAttribute('data-keyboard')) && window.innerHeight - viewport.height > 100;
      element.toggleAttribute('data-keyboard', keyboard);
      if (keyboard) {
        element.style.setProperty('--chat-viewport-top', viewport.offsetTop + 'px');
        element.style.setProperty('--chat-viewport-left', viewport.offsetLeft + 'px');
        element.style.setProperty('--chat-viewport-height', viewport.height + 'px');
        element.style.setProperty('--chat-viewport-width', viewport.width + 'px');
      }
    };
    measure();
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, [open, available]);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const sendController = useRef<AbortController | null>(null);
  const lastAttempt = useRef<{text: string; key: string} | null>(null);
  const probeDone = useRef(false);
  const toggled = useRef(false);
  useEffect(() => () => sendController.current?.abort(), []);
  useEffect(() => {
    if (!visible || open === null || terminal || (!open && probeDone.current)) return;
    const controller = new AbortController();
    const {signal} = controller;
    let timer = 0,
      failures = 0;
    async function connect() {
      try {
        const res = await api.chatEvents(room, cursor.current, signal);
        if (signal.aborted) return;
        if ([401, 403, 404, 410, 428].includes(res.status)) {
          setAvailable(false);
          // Staff can reopen this room while a viewer remains on the watch page.
          if (res.status === 404) {
            probeDone.current = false;
            cursor.current = '';
            following.current = true;
            timer = window.setTimeout(connect, 25000);
          } else setTerminal(true);
          setMessages([]);
          setFrozen(null);
          setDraft('');
          return;
        }
        if (res.status === 409 && cursor.current) {
          cursor.current = '';
          setMessages([]);
          setFrozen(null);
          following.current = true;
        } else {
          if (!res.ok) throw Error('Chat unavailable');
          probeDone.current = true;
          setAvailable(true);
          setRetrying(false);
          if (!open) {
            await res.body?.cancel();
            return;
          }
          await consume(res, (id, msg) => {
            if (signal.aborted || !id.startsWith(room + ':')) return;
            failures = 0;
            cursor.current = id;
            setMessages((old) => (old.some((item) => item.id === msg.id) ? old : [...old.slice(-299), msg]));
          });
        }
      } catch {
        if (signal.aborted) return;
      }
      if (!signal.aborted) {
        setRetrying(true);
        timer = window.setTimeout(connect, Math.min(10000, 400 * 2 ** Math.min(failures++, 5)));
      }
    }
    void connect();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, room, open, terminal, visible]);
  useLayoutEffect(() => {
    if (open && following.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, messages, frozen, times]);
  useEffect(() => {
    if (toggled.current) (open ? closer : opener).current?.focus({preventScroll: true});
  }, [open]);
  function toggle(next: boolean) {
    setMenu(null);
    toggled.current = true;
    following.current = true;
    setFrozen(null);
    setOpen(next);
  }
  function jump() {
    following.current = true;
    setFrozen(null);
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }
  async function send() {
    const text = draft.trim();
    if (!text || [...text].length > 200 || sendController.current) return;
    const attempt =
      lastAttempt.current?.text === text ? lastAttempt.current : {text, key: crypto.randomUUID()};
    lastAttempt.current = attempt;
    const ctrl = new AbortController();
    sendController.current = ctrl;
    setSending(true);
    setError('');
    try {
      const res = await api.postChat(room, text, attempt.key, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (res.ok) {
        setDraft('');
        lastAttempt.current = null;
      } else setError(res.status === 429 ? t.limited : res.status === 403 ? t.muted : t.failed);
    } catch {
      if (!ctrl.signal.aborted) setError(t.failed);
    } finally {
      sendController.current = null;
      if (!ctrl.signal.aborted) setSending(false);
    }
  }
  if (!available || terminal) return null;
  return (
    <aside data-live-chat data-open={open ? 'true' : 'false'} aria-label={t.title} className={styles.chat}>
      {!open ? (
        <button
          ref={opener}
          type="button"
          className={styles.opener}
          onClick={() => toggle(true)}
          aria-expanded={false}
          aria-label={t.open}
        >
          <MessageCircle size={20} />
          <strong>{t.title}</strong>
          <span>{t.placeholder}</span>
        </button>
      ) : (
        <div
          ref={panel}
          className={styles.panel}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              e.stopPropagation();
              if (menu) setMenu(null);
              else toggle(false);
            }
          }}
        >
          <div
            className={styles.grip}
            aria-hidden="true"
            onPointerDown={(e) => {
              dragStart.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              if (dragStart.current !== null && e.clientY - dragStart.current > 48) toggle(false);
              dragStart.current = null;
            }}
            onPointerCancel={() => {
              dragStart.current = null;
            }}
          >
            <div className={styles.handle} />
          </div>
          <header>
            <strong>{t.title}</strong>
            <button
              type="button"
              aria-label={t.options}
              aria-expanded={menu === 'options'}
              onClick={() => setMenu(menu === 'options' ? null : 'options')}
            >
              <MoreVertical size={18} />
            </button>
            <button ref={closer} aria-label={t.close} onClick={() => toggle(false)}>
              <X size={21} />
            </button>
          </header>
          {menu === 'options' && (
            <div className={styles.options}>
              <label>
                <input
                  type="checkbox"
                  checked={times}
                  onChange={(e) => {
                    setTimes(e.target.checked);
                    setMenu(null);
                  }}
                />
                {t.times}
              </label>
            </div>
          )}
          <div
            ref={list}
            className={styles.list}
            role="log"
            aria-live={frozen ? 'off' : 'polite'}
            aria-label={t.title}
            tabIndex={0}
            onScroll={(e) => {
              const el = e.currentTarget,
                atEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 12;
              if (following.current && !atEnd) {
                following.current = false;
                setFrozen(messages);
              } else if (!following.current && atEnd) jump();
            }}
          >
            {(frozen ?? messages).map((msg) => (
              <div className={styles.row} key={msg.id} data-chat-id={msg.id}>
                <span className={styles.portrait}>
                  <CommentAvatar
                    size="preview"
                    comment={{displayName: msg.displayName || t.member, avatarUrl: msg.avatarUrl}}
                  />
                </span>
                <p>
                  {times && msg.createdAt && (
                    <time>
                      {new Date(msg.createdAt).toLocaleTimeString(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  )}
                  <b className={msg.authorKind === 'official' ? styles.officialAuthor : undefined}>
                    {msg.displayName || t.member}
                  </b>
                  {msg.text}
                </p>
              </div>
            ))}
          </div>
          {frozen && (
            <button className={styles.jump} onClick={jump}>
              <ArrowDown size={16} />
              {t.latest}
            </button>
          )}
          {[...draft.trim()].length > 200 && (
            <div role="status" className={styles.status}>
              {[...draft.trim()].length} / 200
            </div>
          )}
          {(retrying || error) && (
            <div role="status" className={styles.status}>
              {error || t.reconnect}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <span className={styles.avatar}>
              <UserRound size={17} />
            </span>
            <input
              ref={input}
              aria-label={t.placeholder}
              placeholder={t.placeholder}
              value={draft}
              readOnly={sending}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229))
                  e.preventDefault();
              }}
            />
            <button
              type="button"
              aria-label={t.emoji}
              aria-expanded={menu === 'emoji'}
              onClick={() => setMenu(menu === 'emoji' ? null : 'emoji')}
            >
              <Smile size={20} />
            </button>
            {menu === 'emoji' && (
              <div className={styles.emoji}>
                {['😀', '😊', '❤️', '🙏', '👏', '👍', '🎉', '🙌'].map((symbol) => (
                  <button
                    type="button"
                    key={symbol}
                    onClick={() => {
                      setDraft((d) => d + symbol);
                      setMenu(null);
                      input.current?.focus();
                    }}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            )}
            <button
              aria-label={sending ? t.pending : t.send}
              disabled={sending || !draft.trim() || [...draft.trim()].length > 200}
            >
              <SendHorizontal size={19} />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}

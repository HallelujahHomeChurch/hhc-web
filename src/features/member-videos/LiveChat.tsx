'use client';

import {useContext,useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {LiveChatFrame, LiveChatMessageRow} from '@hallelujahhomechurch/ui/player';
import '@hallelujahhomechurch/ui/player.css';
import type {createMemberVideoApi} from './api';
import styles from './LiveChat.module.css';
import {chatLabels} from './chat-labels';
import {DiscussionSession,useDraft} from './discussion-session';
import {useDiscussionViewport} from './use-discussion-viewport';
import {CommentAvatar} from './CommentAvatar';

type Api = Pick<ReturnType<typeof createMemberVideoApi>, 'chatEvents' | 'postChat'>;
type Message = {
  authorKind?: 'member' | 'official';
  id: string;
  text: string;
  displayName?: string;
  avatarUrl?: string;
  createdAt?: string;
};

async function consume(response: Response, apply: (cursor: string, msg: Message) => void) {
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    throw Error('Invalid stream');
  }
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

const subscribeNoop = () => () => {};
const clientDefaultOpen = () => true;
const serverDefaultOpen = () => null;
const isVisible = () => document.visibilityState !== 'hidden';
function listenVisibility(fn: () => void) {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
}

export function LiveChat({
  api,
  room,
  locale,
  viewerCount,
}: {
  api: Api;
  room: string;
  locale: string;
  viewerCount?: number | null;
}) {
  const t = chatLabels(locale);
  // Both desktop and mobile live watch views open LiveChat by default after hydration.
  const defaultOpen = useSyncExternalStore(subscribeNoop, clientDefaultOpen, serverDefaultOpen);
  const [override, setOpen] = useState<boolean | null>(null);
  const open = override ?? defaultOpen;
  const visible = useSyncExternalStore(listenVisibility, isVisible, () => false);
  const [available, setAvailable] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [frozen, setFrozen] = useState<Message[] | null>(null);
  const session=useContext(DiscussionSession);
  const [draft,setDraft]=useDraft('live:'+room);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [times, setTimes] = useState(false);
  const cursor = useRef('');
  const following = useRef(true);
  const list = useRef<HTMLDivElement>(null);
  const sendController = useRef<AbortController | null>(null);
  const lastAttempt = useRef<{text: string; key: string} | null>(session?.attempts.get('live:'+room)??null);
  const probeDone = useRef(false);

  useEffect(() => () => sendController.current?.abort(), []);

  useEffect(() => {
    if (!visible || open === null || terminal || (!open && probeDone.current) || typeof api.chatEvents !== 'function') {
      return;
    }
    const controller = new AbortController();
    const {signal} = controller;
    let timer = 0;
    let failures = 0;
    async function connect() {
      try {
        const res = await api.chatEvents(room, cursor.current, signal);
        if (signal.aborted) return;
        if ([401, 403, 404, 410, 428].includes(res.status)) {
          setAvailable(false);
          setRetrying(false);
          // Staff can reopen this room while a viewer remains on the watch page.
          if (res.status === 404) {
            probeDone.current = false;
            cursor.current = '';
            following.current = true;
            timer = window.setTimeout(connect, 25000);
          } else {
            setTerminal(true);
          }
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
            if (signal.aborted || !id.startsWith(`${room}:`)) return;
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
  }, [api, room, open, terminal, visible,setDraft]);

  useLayoutEffect(() => {
    if (open && following.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, messages, frozen, times]);

  useLayoutEffect(() => {
    const element = list.current;
    if (!open || !element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (following.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, available, terminal]);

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
    session?.attempts.set('live:'+room,attempt);
    const ctrl = new AbortController();
    sendController.current = ctrl;
    setSending(true);
    setError('');
    try {
      const res = await api.postChat(room, text, attempt.key, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (res.ok) {
        setDraft('');
        session?.attempts.delete('live:'+room);
        lastAttempt.current = null;
      } else {
        setError(res.status === 429 ? t.limited : res.status === 403 ? t.muted : t.failed);
      }
    } catch {
      if (!ctrl.signal.aborted) setError(t.failed);
    } finally {
      sendController.current = null;
      if (!ctrl.signal.aborted) setSending(false);
    }
  }

  useDiscussionViewport(list, Boolean(open && available && !terminal),mini=>{
    if(mini&&!following.current)session?.panels.set('live:'+room,{scroll:list.current?.scrollTop??0,anchor:frozen?.at(-1)?.id});
    setOpen(false);
  });
  useLayoutEffect(()=>{
    const saved=session?.panels.get('live:'+room);
    if(!saved||!list.current||!messages.length)return;
    if(saved.anchor && !messages.some(message=>message.id===saved.anchor) && messages.length<300)return;
    session?.panels.delete('live:'+room);
    following.current=false;
    list.current.scrollTop=saved.scroll;
  },[room,session,messages]);
  if (!available || terminal) {
    return retrying && !terminal ? <p role="status" className="px-3 text-sm text-muted">{t.title} · {t.reconnect}</p> : null;
  }

  const latestMessage = messages.at(-1);
  const viewerCountLabel =
    typeof viewerCount === 'number' ? new Intl.NumberFormat(locale).format(viewerCount) : null;

  return (
    <LiveChatFrame
      open={Boolean(open)}
      onOpenChange={(next) => {
        following.current = true;
        setFrozen(null);
        setOpen(next);
      }}
      labels={t}
      viewerCountLabel={viewerCountLabel}
      showTimestamps={times}
      onShowTimestampsChange={setTimes}
      isFrozen={frozen !== null}
      onScrollStateChange={(atEnd) => {
        if (following.current && !atEnd) {
          following.current = false;
          setFrozen(messages);
        } else if (!following.current && atEnd) {
          jump();
        }
      }}
      onJumpToLatest={jump}
      listRef={list}
      draft={draft}
      onDraftChange={setDraft}
      sending={sending}
      onSubmit={() => {
        void send();
      }}
      statusMessage={error || (retrying ? t.reconnect : undefined)}
      collapsedPreview={
        latestMessage
          ? {
              avatar: (
                <CommentAvatar
                  size="preview"
                  comment={{displayName: latestMessage.displayName || t.member, avatarUrl: latestMessage.avatarUrl}}
                />
              ),
              text: `${latestMessage.displayName || t.member}: ${latestMessage.text}`,
            }
          : undefined
      }
      className={styles.chat}
    >
      {(frozen ?? messages).map((msg) => (
        <LiveChatMessageRow
          key={msg.id}
          id={msg.id}
          authorKind={msg.authorKind}
          authorName={msg.displayName || t.member}
          timestamp={
            times && msg.createdAt
              ? new Date(msg.createdAt).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : null
          }
          avatar={
            <CommentAvatar
              size="preview"
              comment={{displayName: msg.displayName || t.member, avatarUrl: msg.avatarUrl}}
            />
          }
          text={msg.text}
        />
      ))}
    </LiveChatFrame>
  );
}

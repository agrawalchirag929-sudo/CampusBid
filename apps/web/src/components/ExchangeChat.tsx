import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import type { ChatAction } from '@campusbid/shared';
import { chat, getAccessToken, unreadThreads } from '../lib/api';

export function useInbox(uid?: string) {
  const client = useQueryClient();
  const inbox = useQuery({
    queryKey: ['inbox', uid],
    queryFn: unreadThreads,
    enabled: !!uid,
    refetchInterval: 15000,
    gcTime: 0,
  });
  useEffect(() => {
    if (!uid) return;
    const socket = io(
      import.meta.env.VITE_SOCKET_URL ||
        (import.meta.env.DEV
          ? 'http://localhost:3000'
          : window.location.origin),
      { auth: (cb) => cb({ accessToken: getAccessToken() ?? '' }) },
    );
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ['inbox', uid] });
    };
    socket.on('exchange.changed', refresh);
    socket.on('connect', refresh);
    return () => {
      socket.disconnect();
    };
  }, [uid, client]);
  return inbox.data ?? [];
}

export function ExchangeChat({
  uid,
  id,
  party,
  unread,
}: {
  uid: string;
  id: string;
  party: string;
  unread: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const nonce = useRef('');
  const client = useQueryClient();
  const key = ['inbox', uid, id];
  const messages = useQuery({
    queryKey: key,
    queryFn: () => chat(id),
    enabled: open,
    gcTime: 0,
    refetchInterval: 8000,
  });
  const end = useRef<HTMLDivElement>(null);
  const update = useMutation({
    mutationFn: (body: ChatAction) => chat(id, body),
    onSuccess: (_, body) => {
      if (body.action === 'send') {
        setDraft('');
        nonce.current = '';
      }
      void client.invalidateQueries({ queryKey: ['inbox', uid] });
    },
  });
  const rows = messages.data;
  const read = useMutation({
    mutationFn: (ids: string[]) => chat(id, { action: 'read', ids }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['inbox', uid] });
    },
  });
  const mark = read.mutate;
  useEffect(() => {
    if (!open || !rows) return;
    const ids = rows.filter((r) => r.unread).map((r) => r.id);
    const seen = () => {
      if (!document.hidden && ids.length) mark(ids);
    };
    seen();
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [open, rows, mark]);
  useEffect(() => {
    if (open && end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [open, rows?.length]);
  return (
    <div className="exchangeChat">
      <button
        className="similar"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Close chat' : 'Message ' + party}
        {unread ? ' · New messages' : ''}
      </button>
      {open && (
        <div className="thread">
          <small>
            Arrange pickup in a public place. Share the collection code only in
            person.
          </small>
          <div ref={end} role="log" aria-label={'Chat with ' + party}>
            {messages.isLoading
              ? 'Loading…'
              : messages.isError
                ? 'Unable to load messages. Retrying…'
                : !rows?.length
                  ? 'Start a conversation about pickup.'
                  : null}
            {rows?.map((m) => (
              <article key={m.id} className={m.mine ? 'mine' : ''}>
                <small>
                  {m.mine ? 'You' : party} ·{' '}
                  {new Date(m.sentAt).toLocaleString('en-IN', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </small>
                <div>{m.text}</div>
                {!m.mine &&
                  (m.reported ? (
                    <small>Reported</small>
                  ) : (
                    <button
                      disabled={update.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Flag this message for moderator review?',
                          )
                        )
                          update.mutate({ action: 'report', id: m.id });
                      }}
                    >
                      Report
                    </button>
                  ))}
              </article>
            ))}
          </div>
          {rows?.length === 200 ? (
            <small>Conversation limit reached.</small>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim() || update.isPending) return;
                nonce.current ||= crypto.randomUUID();
                update.mutate({
                  action: 'send',
                  text: draft.trim(),
                  id: nonce.current,
                });
              }}
            >
              <input
                maxLength={500}
                aria-label={'Message to ' + party}
                placeholder="Suggest a time and place…"
                value={draft}
                disabled={update.isPending}
                onChange={(e) => {
                  setDraft(e.target.value);
                  nonce.current = '';
                }}
              />
              <button
                className="dcta"
                disabled={!draft.trim() || update.isPending}
              >
                Send
              </button>
            </form>
          )}
          {update.isError && (
            <p role="alert">Couldn’t confirm that action. Please retry.</p>
          )}
        </div>
      )}
    </div>
  );
}

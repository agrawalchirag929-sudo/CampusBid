import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { reports, members, resolveReport, changeStatus } from '../lib/api';

export function Moderation({ uid }: { uid: string }) {
  const [page, setPage] = useState(1);
  const [directory, setDirectory] = useState(false);
  const [notice, setNotice] = useState('');
  const client = useQueryClient();
  const key = ['moderation', uid];
  const flags = useQuery({
    queryKey: [...key, 'reports'],
    queryFn: reports,
    gcTime: 0,
    refetchInterval: 30000,
  });
  const people = useQuery({
    queryKey: [...key, 'members', page],
    queryFn: () => members(page),
    enabled: directory,
    gcTime: 0,
  });
  const action = useMutation({
    mutationFn: async (run: () => Promise<unknown>) => {
      await run();
    },
    onMutate: () => setNotice(''),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
      await client.invalidateQueries({ queryKey: ['seller-profile'] });
      setNotice('Changes saved.');
    },
    onError: () => setNotice('Could not save changes. Refresh and retry.'),
  });
  function control(id: string, name: string, suspended: boolean) {
    const verb = suspended ? 'Restore' : 'Suspend';
    return (
      <button
        className="similar"
        disabled={action.isPending}
        onClick={() => {
          if (window.confirm(verb + ' access for ' + name + '?'))
            action.mutate(() => changeStatus(id, !suspended));
        }}
      >
        {verb} access
      </button>
    );
  }
  return (
    <section className="moderation">
      <div className="dhead">
        <h2>{directory ? 'Campus members' : 'Reported messages'}</h2>
        <button
          className="similar"
          onClick={() => {
            setDirectory(!directory);
            setNotice('');
          }}
        >
          {directory ? 'View reports' : 'Manage members'}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {directory ? (
        <>
          {people.isPending ? (
            'Loading…'
          ) : people.isError ? (
            <button onClick={() => void people.refetch()}>
              Retry loading members
            </button>
          ) : (
            people.data.users.map((u) => (
              <article key={u.id}>
                <strong>{u.name}</strong>
                <small>
                  {u.email} · {u.status}
                </small>
                {u.roles.includes('ADMIN') ? (
                  <small>Administrator</small>
                ) : (
                  control(u.id, u.name, u.status === 'banned')
                )}
              </article>
            ))
          )}
          <div className="dhead">
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              ← Previous
            </button>
            Page {page}
            <button
              disabled={
                !people.data || page * people.data.pageSize >= people.data.total
              }
              onClick={() => setPage(page + 1)}
            >
              Next →
            </button>
          </div>
        </>
      ) : flags.isPending ? (
        'Loading…'
      ) : flags.isError ? (
        <button onClick={() => void flags.refetch()}>
          Retry loading reports
        </button>
      ) : flags.data.length === 0 ? (
        <p>No messages awaiting review.</p>
      ) : (
        <>
          <p>
            Showing up to 50 pending reports. Reviewing a report leaves account
            access unchanged.
          </p>
          {flags.data.map((f) => (
            <article key={f.auction + f.id}>
              <strong>{f.name}</strong>
              <small>
                {new Date(f.sentAt).toLocaleString('en-IN')} · Auction{' '}
                {f.auction.slice(-6)}
              </small>
              <blockquote>{f.text}</blockquote>
              <div className="dhead">
                {!f.protectedAccount && control(f.sender, f.name, f.suspended)}
                <button
                  className="dcta"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate(() => resolveReport(f.auction, f.id))
                  }
                >
                  Mark reviewed
                </button>
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  );
}

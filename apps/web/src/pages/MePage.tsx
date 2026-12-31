import { Moderation } from '../components/Moderation';
import { ExchangeChat, useInbox } from '../components/ExchangeChat';
import { Market } from './HomePage';
import { useSearchParams } from 'react-router';
import { bestBids, bidStatus, searches } from '../lib/dashboard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { handoverInputSchema, type MyAuction } from '@campusbid/shared';
import { useAuth } from '../auth/AuthContext';
import {
  ApiClientError,
  confirmHandover,
  getMyAuctions,
  getMyBids,
  exchangeRating,
} from '../lib/api';
import { formatPaise } from '../lib/money';

function ExchangeRating({
  id,
  uid,
  party,
}: {
  id: string;
  uid: string;
  party: 'buyer' | 'seller';
}) {
  const client = useQueryClient();
  const key = ['exchange-rating', uid, id];
  const [score, setScore] = useState('');
  const rating = useQuery({
    queryKey: key,
    queryFn: () => exchangeRating(id),
    refetchInterval: (q) =>
      q.state.data?.given && !q.state.data.received ? 30000 : false,
  });
  const send = useMutation({
    mutationFn: (value: number) => exchangeRating(id, value),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  if (rating.data?.given)
    return (
      <p role="status">
        You rated the {party} {rating.data.given}/5.{' '}
        {rating.data.received
          ? 'They rated you ' + rating.data.received + '/5.'
          : 'Their rating will appear after they submit.'}
      </p>
    );
  if (rating.isError)
    return (
      <button className="similar" onClick={() => void rating.refetch()}>
        Retry loading rating
      </button>
    );
  if (!rating.data) return <p>Loading rating…</p>;
  return (
    <form
      className="exchangeRating"
      onSubmit={(e) => {
        e.preventDefault();
        if (score && !send.isPending) send.mutate(Number(score));
      }}
    >
      <label>
        Rate the {party}{' '}
        <select
          required
          value={score}
          disabled={send.isPending}
          onChange={(e) => setScore(e.target.value)}
        >
          <option value="">Select stars</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} / 5
            </option>
          ))}
        </select>
      </label>
      <button className="similar" disabled={!score || send.isPending}>
        {send.isPending ? 'Submitting…' : 'Submit rating'}
      </button>
      <small>
        Ratings are final and visible to both of you once you both submit.
      </small>
      {send.isError && (
        <span role="alert">Could not confirm your rating. Please retry.</span>
      )}
    </form>
  );
}

function ConfirmHandoverForm({ auction }: { auction: MyAuction }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    setSuccess(false);
    const parsed = handoverInputSchema.safeParse({ code });
    if (!parsed.success) {
      setMessage('Enter the six-digit code provided by the winning buyer.');
      return;
    }
    setSaving(true);
    try {
      await confirmHandover(auction.id, parsed.data);
      setSuccess(true);
      setCode('');
      setMessage('Handover confirmed. This auction is now marked paid.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me', 'auctions'] }),
        queryClient.invalidateQueries({ queryKey: ['me', 'bids'] }),
      ]);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 400) {
        setMessage(
          'That code did not match. Check it with the buyer and try again.',
        );
      } else if (
        error instanceof ApiClientError &&
        error.status === 409 &&
        error.message.toLowerCase().includes('attempt limit')
      ) {
        setMessage(
          'The five code attempts have been used. Contact CampusBid support.',
        );
      } else if (error instanceof ApiClientError && error.status === 404) {
        setMessage('This auction is not available in your college account.');
      } else if (error instanceof ApiClientError && error.status === 409) {
        setMessage('This auction is not waiting for handover confirmation.');
      } else {
        setMessage(
          'We could not confirm handover. Check your connection and try again.',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="mt-5 rounded-2xl border border-ink/10 bg-paper/60 p-4 dark:border-paper/15 dark:bg-ink/20"
      onSubmit={(event) => void submit(event)}
    >
      <h3 className="font-display text-xl font-bold">Confirm handover</h3>
      <p className="mt-1 text-sm leading-6 opacity-70">
        Ask the winning buyer for their six-digit code when you meet.
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor={`handover-code-${auction.id}`}>
          Six-digit handover code
        </label>
        <input
          autoComplete="one-time-code"
          className="form-input sm:max-w-xs"
          id={`handover-code-${auction.id}`}
          inputMode="numeric"
          maxLength={6}
          onChange={(event) =>
            setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
          }
          pattern="[0-9]{6}"
          placeholder="000000"
          value={code}
        />
        <button
          className="rounded-full bg-ink px-5 py-3 text-sm font-bold text-paper hover:bg-moss disabled:opacity-50 dark:bg-paper dark:text-ink"
          disabled={saving || code.length !== 6}
          type="submit"
        >
          {saving ? 'Confirming…' : 'Confirm handover'}
        </button>
      </div>
      {message && (
        <p
          className={`mt-3 text-sm ${success ? 'text-moss dark:text-[#f0cd83]' : 'text-clay'}`}
          role={success ? 'status' : 'alert'}
        >
          {message}
        </p>
      )}
    </form>
  );
}

export function MePage() {
  const { user, roles } = useAuth();
  const unread = useInbox(user?.id);
  const ownsAuctions = roles.includes('SELLER');
  const canBid = roles.includes('BUYER');
  const myAuctions = useQuery({
    queryKey: ['me', 'auctions', user?.id],
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: getMyAuctions,
    enabled: ownsAuctions,
  });
  const myBids = useQuery({
    queryKey: ['me', 'bids', user?.id],
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) =>
      query.state.data?.some((b) => b.handoverCode) ? 5000 : 30000,
    queryFn: getMyBids,
    enabled: canBid,
  });

  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState('');
  const [compact, setCompact] = useState(false);
  const [revision, refresh] = useState(0);
  const [warning, setWarning] = useState('');
  if (!user) return null;
  const bids = bestBids(myBids.data ?? []);
  const listings = myAuctions.data ?? [];
  const buying = bids.filter((b) => b.auction.status === 'active');
  const selling = listings.filter((a) => a.status === 'active');
  const pickup = bids.filter((b) => b.handoverCode);
  const handovers = listings.filter((a) => a.status === 'ended');
  const sales = listings.filter((a) => a.status === 'paid');
  const bought = bids.filter((b) => bidStatus(b) === 'Collected');
  const total = (values: number[]) =>
    formatPaise(values.reduce((a, b) => a + b, 0)).replace(/\.00$/, '');
  const pending = pickup.length + handovers.length;
  const menu = [
    'Overview',
    ...(canBid ? ['My bids'] : []),
    ...(ownsAuctions ? ['My listings'] : []),
    'Exchanges',
    'Searches',
    'Insights',
    'Profile',
    ...(roles.includes('ADMIN') ? ['Moderation'] : []),
  ];
  const tab = menu.find((t) => t === params.get('view')) ?? 'Overview';
  const overview = tab === 'Overview';
  const exchange = tab === 'Exchanges';
  const matches = (title: string) =>
    title.toLowerCase().includes(term.trim().toLowerCase());
  const buyerRows = (
    overview ? buying : exchange ? [...pickup, ...bought] : bids
  ).filter((b) => matches(b.auction.listing.title));
  const sellerRows = (
    overview ? selling : exchange ? [...handovers, ...sales] : listings
  ).filter((a) => matches(a.listing.title));
  const store = searches(user.id);
  const saved = store.read();
  const navigate = (view: string) => {
    setTerm('');
    setParams({ view });
  };
  const trouble =
    (canBid && myBids.isError) || (ownsAuctions && myAuctions.isError);
  const busy =
    (canBid && myBids.isPending) || (ownsAuctions && myAuctions.isPending);
  function row(
    a: Pick<MyAuction, 'id' | 'listing' | 'currentPricePaise' | 'endsAt'>,
    label: string,
    detail: string,
  ) {
    const picture = a.listing.photos[0];
    return (
      <Link className="drow" to={'/auctions/' + a.id}>
        {picture ? (
          <img src={picture.url} alt="" />
        ) : (
          <span className="monogram">
            {a.listing.category[0]?.toUpperCase()}
          </span>
        )}
        <div>
          <strong>{a.listing.title}</strong>
          <small>{detail}</small>
        </div>
        <div>
          <b>{formatPaise(a.currentPricePaise).replace(/\.00$/, '')}</b>
          <small className={label === 'Outbid' ? 'urgent' : ''}>{label}</small>
        </div>
      </Link>
    );
  }
  const when = (a: { endsAt: string }) =>
    new Date(a.endsAt).toLocaleString('en-IN', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  return (
    <section className={'dashboard' + (compact ? ' compact' : '')}>
      <aside>
        <button
          className="collapseNav"
          aria-expanded={!compact}
          onClick={() => setCompact(!compact)}
        >
          {compact ? '☰' : 'Dashboard  ‹'}
        </button>
        <nav aria-label="Dashboard">
          {menu.map((t) => (
            <button
              key={t}
              aria-current={t === tab ? 'page' : undefined}
              onClick={() => navigate(t)}
            >
              {t}
              {t === 'Exchanges' && pending ? ' (' + pending + ')' : ''}
              {t === 'Exchanges' && unread.length > 0 ? ' · New messages' : ''}
            </button>
          ))}
          <Link to="/?saved=1">Saved items</Link>
          <Link to="/auctions">Marketplace</Link>
        </nav>
      </aside>
      <div className="dmain">
        {overview && (
          <div className="finds">
            <Market embedded uid={user.id} loading={false} />
          </div>
        )}
        <div className="dhead">
          <div>
            <small>{user.email.split('@')[1]} · Verified account</small>
            <h1>{overview ? 'Hello, ' + user.name.split(' ')[0] : tab}</h1>
          </div>
          {ownsAuctions && (
            <Link className="dcta" to="/auctions/new">
              + Sell an item
            </Link>
          )}
        </div>
        {trouble ? (
          <p role="alert">
            Some activity is unavailable.{' '}
            <button
              onClick={() => {
                if (canBid) void myBids.refetch();
                if (ownsAuctions) void myAuctions.refetch();
              }}
            >
              Retry
            </button>
          </p>
        ) : busy ? (
          <p role="status">Loading activity…</p>
        ) : (
          <>
            {overview && (
              <>
                <div className="dmetrics">
                  {[
                    [buying.length, 'Active bids', 'My bids'],
                    [selling.length, 'Live listings', 'My listings'],
                    [pending, 'To exchange', 'Exchanges'],
                    [
                      total(sales.map((a) => a.currentPricePaise)),
                      'Sales value',
                      'Insights',
                    ],
                  ].map(
                    ([n, label, target]) =>
                      menu.includes(String(target)) && (
                        <button
                          key={label}
                          onClick={() => navigate(String(target))}
                        >
                          <small>{label}</small>
                          <strong>{n}</strong>
                        </button>
                      ),
                  )}
                </div>
                {pending > 0 && (
                  <button
                    className="attention"
                    onClick={() => navigate('Exchanges')}
                  >
                    {pickup.length} to collect · {handovers.length} to hand over{' '}
                    <b>Review exchanges →</b>
                  </button>
                )}
                {buying
                  .filter((b) => bidStatus(b) === 'Outbid')
                  .slice(0, 2)
                  .map((b) => (
                    <Link
                      key={b.auction.id}
                      className="attention"
                      to={'/auctions/' + b.auction.id}
                    >
                      Outbid on {b.auction.listing.title}
                      <b>Review bid →</b>
                    </Link>
                  ))}
              </>
            )}
            {['My bids', 'My listings'].includes(tab) && (
              <input
                aria-label="Filter activity"
                placeholder="Filter by item name"
                className="form-input"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            )}
            {canBid && (overview || exchange || tab === 'My bids') && (
              <section>
                <div className="dhead">
                  <h2>{exchange ? 'Collecting' : 'Buying'}</h2>
                  {overview && (
                    <button onClick={() => navigate('My bids')}>
                      All bids →
                    </button>
                  )}
                </div>
                {!buyerRows.length && (
                  <p>
                    No matching purchases or bids.{' '}
                    <Link to="/auctions">Browse auctions →</Link>
                  </p>
                )}
                {(overview ? buyerRows.slice(0, 4) : buyerRows).map((b) => (
                  <div key={b.auction.id}>
                    {row(
                      b.auction,
                      bidStatus(b),
                      'Your best bid ' + formatPaise(b.amountPaise),
                    )}
                    {exchange && (
                      <ExchangeChat
                        uid={user.id}
                        id={b.auction.id}
                        party="seller"
                        unread={unread.includes(b.auction.id)}
                      />
                    )}
                    {exchange && bidStatus(b) === 'Collected' && (
                      <ExchangeRating
                        uid={user.id}
                        id={b.auction.id}
                        party="seller"
                      />
                    )}
                    {b.handoverCode && (
                      <details className="dcode">
                        <summary>Reveal collection code</summary>
                        <strong>{b.handoverCode}</strong> · Share only when you
                        collect the item.
                      </details>
                    )}
                  </div>
                ))}
              </section>
            )}
            {ownsAuctions &&
              (overview || exchange || tab === 'My listings') && (
                <section>
                  <div className="dhead">
                    <h2>{exchange ? 'Handing over' : 'Selling'}</h2>
                    {overview && (
                      <button onClick={() => navigate('My listings')}>
                        All listings →
                      </button>
                    )}
                  </div>
                  {!sellerRows.length && <p>No matching listings.</p>}
                  {(overview ? sellerRows.slice(0, 4) : sellerRows).map((a) => (
                    <div key={a.id}>
                      {row(
                        a,
                        a.status === 'paid'
                          ? 'Handed over'
                          : a.status === 'ended'
                            ? 'Awaiting pickup'
                            : a.status,
                        'Closing time · ' + when(a),
                      )}
                      {exchange && (
                        <ExchangeChat
                          uid={user.id}
                          id={a.id}
                          party="buyer"
                          unread={unread.includes(a.id)}
                        />
                      )}
                      {exchange && a.status === 'paid' && (
                        <ExchangeRating uid={user.id} id={a.id} party="buyer" />
                      )}
                      {tab === 'My listings' && (
                        <Link
                          className="similar"
                          state={{ template: a }}
                          to="/auctions/new"
                        >
                          List similar →
                        </Link>
                      )}
                      {a.status === 'ended' && (
                        <ConfirmHandoverForm auction={a} />
                      )}
                    </div>
                  ))}
                </section>
              )}
            {tab === 'Insights' && (
              <section>
                <h2>Exchange history</h2>
                <p>
                  {bought.length} collected ·{' '}
                  {total(bought.map((b) => b.amountPaise))} in purchases
                </p>
                <p>
                  {sales.length} handed over ·{' '}
                  {total(sales.map((a) => a.currentPricePaise))} in sales
                </p>
                <p>
                  Currently leading ·{' '}
                  {total(
                    buying
                      .filter((b) => bidStatus(b) === 'Leading')
                      .map((b) => b.amountPaise),
                  )}
                </p>
                <small>
                  Completed values use winning bids after handover. Payments
                  happen in person.
                </small>
              </section>
            )}
            {tab === 'Moderation' && roles.includes('ADMIN') && (
              <Moderation uid={user.id} />
            )}
            {tab === 'Profile' && (
              <section id="roles">
                <h2>{user.name}</h2>
                <p>{user.email}</p>
                <p>{roles.join(' · ')}</p>
                {user.emailVerifiedAt && (
                  <strong className="verifiedCampus">
                    ✓ Campus email verified
                  </strong>
                )}
                <h3>Confirmed exchanges</h3>
                <p>
                  {bought.length} collected as a buyer · {sales.length} handed
                  over as a seller
                </p>
                <p>
                  Member since {new Date(user.createdAt).toLocaleDateString()}
                </p>
              </section>
            )}
            {tab === 'Searches' && (
              <section key={revision}>
                <h2>Saved searches</h2>
                <p>
                  Save up to 20 searches in this browser from the marketplace.
                </p>
                {saved.map((v) => (
                  <div className="attention" key={v}>
                    <Link to={'/auctions?' + v}>
                      {[...new URLSearchParams(v)]
                        .map(([k, x]) => k + ' · ' + x)
                        .join(' / ')}
                    </Link>
                    <button
                      onClick={() => {
                        try {
                          store.toggle(v);
                          refresh(revision + 1);
                        } catch {
                          setWarning('Storage unavailable');
                        }
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                {warning}
                <Link to="/auctions">Browse marketplace →</Link>
              </section>
            )}
          </>
        )}
      </div>
    </section>
  );
}

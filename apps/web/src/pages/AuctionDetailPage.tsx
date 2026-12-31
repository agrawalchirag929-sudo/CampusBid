import { sellerProfile } from '../lib/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import '../room.css';
import { countdownMilliseconds } from '../realtime/auction-reducer';
import {
  bidErrorMessage,
  getMyAuctions,
  getMyBids,
  getAuction,
  placeBid,
} from '../lib/api';
import { formatPaise, parseRupeesToPaise } from '../lib/money';
import { useAuctionRealtime } from '../realtime/use-auction-realtime';

export function AuctionDetailPage() {
  const { id = '' } = useParams();
  return <Room key={id} id={id} />;
}
function Room({ id }: { id: string }) {
  const { roles, user } = useAuth();
  const [photo, setPhoto] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [accepted, setAccepted] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const queryClient = useQueryClient();
  const auction = useQuery({
    queryKey: ['auction', id, user?.id],
    queryFn: () => getAuction(id),
    enabled: /^[\da-f]{24}$/i.test(id),
  });
  const realtime = useAuctionRealtime(id, auction.data);
  const [amountRupees, setAmountRupees] = useState('');
  const [bidError, setBidError] = useState('');
  const [bidNotice, setBidNotice] = useState('');
  const [bidding, setBidding] = useState(false);
  const [ownBidIds, setOwnBidIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const pendingRequest = useRef<{ amountPaise: number; key: string } | null>(
    null,
  );

  const currentRealtimeState =
    realtime.state?.snapshot.id === id ? realtime.state : null;
  const snapshot = currentRealtimeState?.snapshot;
  const profile = useQuery({
    queryKey: ['seller-profile', user?.id, id],
    queryFn: () => sellerProfile(id),
    enabled: !!snapshot && !!user,
  });
  const selling = roles.includes('SELLER');
  const inventory = useQuery({
    queryKey: ['me', 'auctions', user?.id],
    queryFn: getMyAuctions,
    enabled: selling,
  });
  const own = selling && inventory.data?.some((a) => a.id === id);
  const mine = useQuery({
    queryKey: ['me', 'bids', user?.id, id, snapshot?.status],
    queryFn: getMyBids,
    enabled: !!snapshot && roles.includes('BUYER'),
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) =>
      query.state.data?.some((b) => b.auction.id === id && b.handoverCode)
        ? 5000
        : false,
  });
  const hasBids =
    (snapshot?.bids.length ?? 0) > 0 ||
    (currentRealtimeState?.liveBids.length ?? 0) > 0;
  const minBidPaise = snapshot
    ? hasBids
      ? snapshot.currentPricePaise + snapshot.minIncrementPaise
      : snapshot.startPricePaise
    : 0;

  const submitBid = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBidError('');
    setBidNotice('');
    if (!snapshot || !id) return;
    const amountPaise = parseRupeesToPaise(amountRupees);
    if (amountPaise === null || amountPaise < minBidPaise) {
      setBidError(
        `Enter at least ${formatPaise(minBidPaise)}. The server checks every bid when it arrives.`,
      );
      return;
    }

    const key =
      pendingRequest.current?.amountPaise === amountPaise
        ? pendingRequest.current.key
        : window.crypto.randomUUID();
    pendingRequest.current = { amountPaise, key };
    setBidding(true);
    try {
      const result = await placeBid(id, { amountPaise }, key);
      if (!result.ok) {
        setBidError(
          'The bid was not accepted. Review the latest price and try again.',
        );
        return;
      }
      pendingRequest.current = null;
      setAccepted(result.bid.amountPaise);
      void queryClient.invalidateQueries({ queryKey: ['me', 'bids'] });
      for (const section of ['home', 'new', 'bookmark', 'auctions'])
        void queryClient.invalidateQueries({ queryKey: [section] });
      setAmountRupees('');
      setOwnBidIds((current) => new Set([...current, result.bid._id]));
      setBidNotice(
        `Your bid of ${formatPaise(result.bid.amountPaise)} was accepted.`,
      );
      await queryClient.invalidateQueries({ queryKey: ['auction', id] });
    } catch (error) {
      setBidError(bidErrorMessage(error));
    } finally {
      setBidding(false);
    }
  };

  if (!/^[\da-f]{24}$/i.test(id)) {
    return (
      <section className="campus-card mx-auto max-w-xl rounded-3xl p-8 text-center">
        <h1 className="font-display text-3xl font-bold">Auction not found</h1>
        <Link className="mt-4 inline-block underline" to="/auctions">
          Back to auctions
        </Link>
      </section>
    );
  }
  if (auction.isPending || (auction.data && !currentRealtimeState)) {
    return (
      <p className="py-16 text-center" role="status">
        Loading auction…
      </p>
    );
  }
  if (auction.isError || !snapshot || !currentRealtimeState) {
    return (
      <section className="campus-card mx-auto max-w-xl rounded-3xl p-8 text-center">
        <h1 className="font-display text-3xl font-bold">Auction unavailable</h1>
        <p className="mt-3 text-sm opacity-70">
          It may have ended, moved or been removed from your college.
        </p>
        <div className="mt-5 flex justify-center gap-4">
          <button
            className="font-semibold underline"
            onClick={() => void auction.refetch()}
            type="button"
          >
            Try again
          </button>
          <Link className="font-semibold underline" to="/auctions">
            Browse auctions
          </Link>
        </div>
      </section>
    );
  }

  const liveAmounts = new Set(
    currentRealtimeState.liveBids.map((bid) => bid.amountPaise),
  );
  const bidRows = [
    ...snapshot.bids
      .filter((bid) => !liveAmounts.has(bid.amountPaise))
      .map((bid) => ({
        key: bid.amountPaise + '-' + bid.createdAt,
        amountPaise: bid.amountPaise,
        bidderLabel: bid.bidderLabel,
        timestamp: bid.createdAt,
      })),
    ...currentRealtimeState.liveBids.map((bid) => ({
      key: bid.bidId,
      amountPaise: bid.amountPaise,
      bidderLabel: ownBidIds.has(bid.bidId) ? 'You' : bid.bidderLabel,
      timestamp: bid.serverTime,
    })),
  ].sort((left, right) => left.amountPaise - right.amountPaise);

  const { listing, status, currentPricePaise: price } = snapshot;
  const active = status === 'active';
  const scheduled = status === 'scheduled';
  const live =
    realtime.status === 'connected' && !currentRealtimeState.replayError;
  const deadline = scheduled ? snapshot.startsAt : snapshot.endsAt;
  const seconds = Math.ceil(
    countdownMilliseconds(deadline, now, currentRealtimeState.clockOffsetMs) /
      1000,
  );
  const clock = [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
  const myBids = mine.data?.filter((b) => b.auction.id === id) ?? [];
  const amounts = new Set(myBids.map((b) => b.amountPaise));
  if (accepted) amounts.add(accepted);
  const leading = hasBids && amounts.has(price);
  const winner = myBids.some((b) => b.handoverCode);
  const position =
    status === 'ended' && winner
      ? 'You won'
      : active && live && seconds > 0 && hasBids
        ? leading
          ? 'You’re leading'
          : amounts.size && Math.max(...amounts) < price
            ? 'You’ve been outbid'
            : ''
        : '';
  const recent = bidRows.slice(-20);
  const first = recent[0]?.amountPaise ?? price;
  const points = recent.map((r, i) => [
    4 + (392 * i) / Math.max(1, recent.length - 1),
    78 - (70 * (r.amountPaise - first)) / Math.max(1, price - first),
  ]);
  const disabled = !live || seconds === 0 || bidding;
  const selected = parseRupeesToPaise(amountRupees);
  return (
    <section className="room">
      <div className="roomline">
        <Link to="/auctions">← All auctions</Link>
        <span role="status" className={live ? 'signal' : ''}>
          {live
            ? 'Live updates'
            : realtime.status === 'error'
              ? 'Updates unavailable'
              : 'Connecting…'}
          {live && currentRealtimeState.viewers !== undefined
            ? ' · ' + currentRealtimeState.viewers + ' viewing'
            : ''}
        </span>
      </div>
      <div className="roomgrid">
        <article className="item">
          <div className="eyebrow">
            {listing.category.replaceAll('-', ' ')} ·{' '}
            {listing.condition.replaceAll('-', ' ')}
          </div>
          <h1>{listing.title}</h1>
          {listing.photos.length ? (
            <>
              <img
                className="mainphoto"
                src={listing.photos[photo]?.url}
                alt={listing.title}
              />
              {listing.photos.length > 1 && (
                <div className="thumbs">
                  {listing.photos.map((pic, i) => (
                    <button
                      key={pic.publicId}
                      aria-label={'Show photo ' + (i + 1)}
                      aria-pressed={i === photo}
                      onClick={() => setPhoto(i)}
                    >
                      <img alt="" src={pic.url} />
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="nophoto">No photo provided</p>
          )}
          <p className="seller">
            Listed by <strong>{snapshot.sellerName}</strong>
          </p>
          {profile.data && (
            <details className="sellerHistory">
              <summary>
                Seller profile · {profile.data.sales} confirmed{' '}
                {profile.data.sales === 1 ? 'sale' : 'sales'}
              </summary>
              {profile.data.verified && (
                <strong className="verifiedCampus">
                  ✓ Campus email verified
                </strong>
              )}
              <p>
                Member since{' '}
                {new Date(profile.data.joined).toLocaleDateString('en-IN', {
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
              <small>
                Only confirmed handovers count. Ratings stay private.
              </small>
            </details>
          )}
          <p className="description">{listing.description}</p>
        </article>
        <div className="desk">
          <section className="offer">
            <div className="roomline">
              <div>
                <small>{hasBids ? 'Current bid' : 'Starting price'}</small>
                <strong aria-live="polite" key={price} className="price">
                  {formatPaise(price)}
                </strong>
              </div>
              <div className="timing">
                <small>
                  {scheduled ? 'Opens in' : active ? 'Time left' : 'Status'}
                </small>
                <time className={active && seconds <= 60 ? 'urgent' : ''}>
                  {active || scheduled
                    ? seconds
                      ? clock
                      : scheduled
                        ? 'Opening…'
                        : 'Closing…'
                    : status}
                </time>
              </div>
            </div>
            <p className="when">
              {scheduled ? 'Starts' : active ? 'Ends' : 'Scheduled end'}{' '}
              {new Date(deadline).toLocaleString('en-IN', {
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </p>
            <div aria-live="polite">
              {position && (
                <p className={leading ? 'positive' : 'urgent'}>
                  {position}
                  {winner && status === 'ended' && (
                    <Link to="/me"> · Get handover code →</Link>
                  )}
                </p>
              )}
            </div>
            {currentRealtimeState.replayError && (
              <p role="alert">{currentRealtimeState.replayError}</p>
            )}
            {own ? (
              <p>
                Your listing ·{' '}
                <Link to="/me?view=My+listings">Manage in dashboard →</Link>
              </p>
            ) : active && selling && inventory.isPending ? (
              <p>Checking listing…</p>
            ) : active && roles.includes('BUYER') ? (
              <form
                onSubmit={(e) => {
                  if (disabled) {
                    e.preventDefault();
                    return;
                  }
                  void submitBid(e);
                }}
              >
                <label htmlFor="offer">Your bid (₹)</label>
                <div className="quick">
                  {[0, 1, 2]
                    .map((n) => minBidPaise + n * snapshot.minIncrementPaise)
                    .filter(Number.isSafeInteger)
                    .map((value) => (
                      <button
                        type="button"
                        key={value}
                        disabled={disabled}
                        aria-pressed={selected === value}
                        onClick={() => {
                          setAmountRupees((value / 100).toFixed(2));
                          setBidError('');
                          setBidNotice('');
                        }}
                      >
                        {formatPaise(value).replace(/\.00$/, '')}
                      </button>
                    ))}
                </div>
                <div className="submitrow">
                  <input
                    id="offer"
                    required
                    inputMode="decimal"
                    disabled={bidding}
                    value={amountRupees}
                    placeholder={(minBidPaise / 100).toFixed(2)}
                    onChange={(e) => {
                      setAmountRupees(e.target.value);
                      setBidError('');
                      setBidNotice('');
                    }}
                  />
                  <button disabled={disabled}>
                    {bidding ? 'Sending…' : 'Place bid'}
                  </button>
                </div>
                <p className="hint">
                  Minimum {formatPaise(minBidPaise)} · Accepted bids are final.
                </p>
                {bidError && (
                  <p className="urgent" role="alert">
                    {bidError}
                  </p>
                )}
                {bidNotice && accepted === price && (
                  <p role="status" className="hint">
                    {bidNotice}
                  </p>
                )}
              </form>
            ) : (
              <p>
                {scheduled
                  ? 'Bidding opens soon'
                  : active
                    ? 'A verified buyer account is required to bid.'
                    : 'Bidding is closed.'}
              </p>
            )}
          </section>
          <section className="history">
            <h2>Bid history</h2>
            {recent.length === 0 ? (
              <p>No bids yet.</p>
            ) : (
              <>
                {points.length > 1 && (
                  <figure>
                    <svg
                      viewBox="0 0 400 86"
                      role="img"
                      aria-label={
                        'Recent bids in order, from ' +
                        formatPaise(first) +
                        ' to ' +
                        formatPaise(price)
                      }
                    >
                      {[8, 43, 78].map((y) => (
                        <path
                          key={y}
                          d={'M4 ' + y + 'h392'}
                          stroke="var(--border)"
                          strokeDasharray="4 5"
                        />
                      ))}
                      <polyline
                        points={points.map((p) => p.join(',')).join(' ')}
                        stroke="currentColor"
                        strokeWidth="2.5"
                        fill="none"
                      />
                      {points.map(([x, y]) => (
                        <circle
                          key={x}
                          cx={x}
                          cy={y}
                          r="3.6"
                          fill="currentColor"
                        />
                      ))}
                    </svg>
                    <figcaption className="roomline">
                      {formatPaise(first)}
                      <span>Last {recent.length} bids</span>
                      {formatPaise(price)}
                    </figcaption>
                  </figure>
                )}
                <ol>
                  {bidRows
                    .slice()
                    .reverse()
                    .map((row) => (
                      <li key={row.key}>
                        <strong>
                          {amounts.has(row.amountPaise)
                            ? 'You'
                            : row.bidderLabel}
                        </strong>
                        <time>
                          {new Date(row.timestamp).toLocaleTimeString('en-IN')}
                        </time>
                        <b>{formatPaise(row.amountPaise)}</b>
                      </li>
                    ))}
                </ol>
              </>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}

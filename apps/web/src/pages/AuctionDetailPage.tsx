import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { Countdown } from '../components/Countdown';
import { bidErrorMessage, getAuction, placeBid } from '../lib/api';
import { formatPaise, parseRupeesToPaise } from '../lib/money';
import { useAuctionRealtime } from '../realtime/use-auction-realtime';

export function AuctionDetailPage() {
  const { id = '' } = useParams();
  const { roles } = useAuth();
  const queryClient = useQueryClient();
  const auction = useQuery({
    queryKey: ['auction', id],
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
  ].sort(
    (left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp),
  );

  const canBid = roles.includes('BUYER') && snapshot.status === 'active';

  return (
    <section className="space-y-6">
      <Link
        className="inline-flex rounded-full border border-ink/20 px-4 py-2 text-sm font-semibold hover:bg-ink/5 dark:border-paper/20 dark:hover:bg-paper/10"
        to="/auctions"
      >
        ← All auctions
      </Link>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <article className="campus-card overflow-hidden rounded-[2rem]">
          {snapshot.listing.photos[0] ? (
            <img
              alt={snapshot.listing.title}
              className="max-h-[28rem] w-full object-cover"
              src={snapshot.listing.photos[0].url}
            />
          ) : (
            <div
              aria-hidden="true"
              className="grid h-56 place-items-center bg-moss/10 font-display text-7xl text-moss dark:bg-paper/5 dark:text-[#f0cd83]"
            >
              {snapshot.listing.category.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="p-6 sm:p-9">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-saffron/25 px-3 py-1 text-xs font-bold capitalize text-clay">
                {snapshot.listing.category.replaceAll('-', ' ')}
              </span>
              <span className="rounded-full bg-moss/10 px-3 py-1 text-xs font-bold capitalize text-moss dark:bg-paper/10 dark:text-[#f0cd83]">
                {snapshot.listing.condition.replaceAll('-', ' ')}
              </span>
            </div>
            <h1 className="mt-4 font-display text-4xl font-bold sm:text-5xl">
              {snapshot.listing.title}
            </h1>
            <p className="mt-4 whitespace-pre-wrap leading-7 opacity-75">
              {snapshot.listing.description}
            </p>
            {snapshot.listing.photos.length > 1 && (
              <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-5">
                {snapshot.listing.photos.slice(1).map((photo, index) => (
                  <img
                    alt={`${snapshot.listing.title}, photo ${String(index + 2)}`}
                    className="aspect-square w-full rounded-2xl object-cover"
                    key={photo.publicId}
                    loading="lazy"
                    src={photo.url}
                  />
                ))}
              </div>
            )}
          </div>
        </article>

        <aside className="space-y-5">
          <div className="campus-card rounded-[2rem] p-6 sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] opacity-55">
                  Current bid
                </p>
                <p
                  aria-live="polite"
                  className="mt-2 font-display text-4xl font-bold"
                >
                  {formatPaise(snapshot.currentPricePaise)}
                </p>
              </div>
              <span className="rounded-full bg-ink/5 px-3 py-1 text-xs font-bold capitalize dark:bg-paper/10">
                {snapshot.status}
              </span>
            </div>
            <div className="mt-6 flex items-end justify-between border-t border-ink/10 pt-5 dark:border-paper/15">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] opacity-55">
                  Time remaining
                </p>
                <Countdown
                  clockOffsetMs={currentRealtimeState.clockOffsetMs}
                  endsAt={snapshot.endsAt}
                />
              </div>
              <p className="text-right text-xs leading-5 opacity-60">
                Server clock
                <br />
                {new Date(snapshot.serverTime).toLocaleTimeString()}
              </p>
            </div>
            <div
              aria-live="polite"
              className="mt-5 flex items-center gap-2 text-sm"
              role="status"
            >
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${realtime.status === 'connected' ? 'bg-moss' : 'animate-pulse bg-clay'}`}
              />
              {realtime.status === 'connected'
                ? 'Live updates connected'
                : realtime.status === 'error'
                  ? 'Live updates unavailable'
                  : realtime.status === 'connecting'
                    ? 'Connecting to live auction…'
                    : 'Reconnecting to live auction…'}
            </div>
            {currentRealtimeState.replayError && (
              <p className="mt-2 text-sm text-clay" role="alert">
                {currentRealtimeState.replayError}
              </p>
            )}
            <p className="mt-5 text-sm opacity-65">
              Seller: {snapshot.sellerName}
            </p>
          </div>

          {canBid && (
            <form
              className="campus-card rounded-[2rem] p-6 sm:p-8"
              onSubmit={(event) => void submitBid(event)}
            >
              <h2 className="font-display text-2xl font-bold">Place a bid</h2>
              <p className="mt-2 text-sm leading-6 opacity-70">
                Minimum next bid: {formatPaise(minBidPaise)}. Enter a total bid
                in rupees; the server confirms the final amount.
              </p>
              <label
                className="mt-5 block text-sm font-semibold"
                htmlFor="bid-amount"
              >
                Your bid (₹)
                <input
                  aria-describedby="bid-help"
                  className="form-input mt-2"
                  id="bid-amount"
                  inputMode="decimal"
                  onChange={(event) => setAmountRupees(event.target.value)}
                  placeholder={(minBidPaise / 100).toFixed(2)}
                  required
                  value={amountRupees}
                />
              </label>
              <p className="mt-2 text-xs opacity-60" id="bid-help">
                Bids are final once accepted.
              </p>
              {bidError && (
                <p
                  className="mt-4 rounded-xl bg-clay/10 p-3 text-sm text-clay"
                  role="alert"
                >
                  {bidError}
                </p>
              )}
              {bidNotice && (
                <p
                  className="mt-4 rounded-xl bg-moss/10 p-3 text-sm text-moss dark:text-[#f0cd83]"
                  role="status"
                >
                  {bidNotice}
                </p>
              )}
              <button
                className="mt-5 w-full rounded-full bg-ink px-5 py-3 font-bold text-paper hover:bg-moss disabled:cursor-not-allowed disabled:opacity-50 dark:bg-paper dark:text-ink"
                disabled={bidding}
                type="submit"
              >
                {bidding ? 'Sending bid…' : 'Place bid'}
              </button>
            </form>
          )}
          {!canBid && (
            <div className="campus-card rounded-[2rem] p-6 sm:p-8">
              <h2 className="font-display text-2xl font-bold">
                {snapshot.status === 'scheduled'
                  ? 'Bidding opens soon'
                  : snapshot.status === 'active'
                    ? 'Buyer role required'
                    : 'Bidding is closed'}
              </h2>
              <p className="mt-2 text-sm leading-6 opacity-70">
                {snapshot.status === 'scheduled'
                  ? `Starts ${new Date(snapshot.startsAt).toLocaleString()}`
                  : snapshot.status === 'active'
                    ? 'Verified campus buyers can place a bid.'
                    : 'This auction is no longer accepting bids.'}
              </p>
            </div>
          )}
        </aside>
      </div>

      <section
        aria-labelledby="bid-feed-title"
        className="campus-card rounded-[2rem] p-6 sm:p-8"
      >
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-clay">
              Live activity
            </p>
            <h2
              className="mt-2 font-display text-3xl font-bold"
              id="bid-feed-title"
            >
              Bid history
            </h2>
          </div>
          <span className="text-sm opacity-60">
            {String(bidRows.length)} recent bids
          </span>
        </div>
        {bidRows.length === 0 ? (
          <p className="mt-6 rounded-2xl bg-ink/5 p-5 text-sm opacity-70 dark:bg-paper/5">
            No bids yet. Be the first to make an offer.
          </p>
        ) : (
          <ol
            aria-atomic="false"
            aria-live="polite"
            aria-relevant="additions"
            className="mt-5 divide-y divide-ink/10 dark:divide-paper/10"
          >
            {[...bidRows].reverse().map((bid) => (
              <li
                className="flex items-center justify-between gap-4 py-4"
                key={bid.key}
              >
                <div>
                  <p className="font-semibold">{bid.bidderLabel}</p>
                  <time
                    className="mt-1 block text-xs opacity-60"
                    dateTime={bid.timestamp}
                  >
                    {new Date(bid.timestamp).toLocaleString()}
                  </time>
                </div>
                <p className="text-lg font-bold tabular-nums">
                  {formatPaise(bid.amountPaise)}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  );
}

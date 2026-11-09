import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  handoverInputSchema,
  type MyAuction,
  type MyBid,
} from '@campusbid/shared';
import { useAuth } from '../auth/AuthContext';
import {
  ApiClientError,
  confirmHandover,
  getMyAuctions,
  getMyBids,
} from '../lib/api';
import { formatPaise } from '../lib/money';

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

function AuctionRow({ auction }: { auction: MyAuction }) {
  return (
    <article className="rounded-2xl border border-ink/10 p-4 dark:border-paper/15 sm:p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider opacity-55">
            {auction.status}
          </span>
          <h3 className="mt-1 font-display text-xl font-bold">
            <Link
              className="underline decoration-transparent hover:decoration-current"
              to={`/auctions/${auction.id}`}
            >
              {auction.listing.title}
            </Link>
          </h3>
          <p className="mt-1 text-sm opacity-65">
            Ends {new Date(auction.endsAt).toLocaleString()}
          </p>
        </div>
        <p className="text-lg font-bold tabular-nums">
          {formatPaise(auction.currentPricePaise)}
        </p>
      </div>
      {auction.status === 'paid' && (
        <p
          className="mt-4 rounded-xl bg-moss/10 p-3 text-sm text-moss dark:text-[#f0cd83]"
          role="status"
        >
          Handover confirmed. This auction is marked paid.
        </p>
      )}
      {auction.status === 'ended' && <ConfirmHandoverForm auction={auction} />}
    </article>
  );
}

function BidRow({ bid }: { bid: MyBid }) {
  return (
    <article className="rounded-2xl border border-ink/10 p-4 dark:border-paper/15 sm:p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider opacity-55">
            {bid.auction.status}
          </span>
          <h3 className="mt-1 font-display text-xl font-bold">
            <Link
              className="underline decoration-transparent hover:decoration-current"
              to={`/auctions/${bid.auction.id}`}
            >
              {bid.auction.listing.title}
            </Link>
          </h3>
          <p className="mt-1 text-sm opacity-65">
            Your bid: {formatPaise(bid.amountPaise)} · Current:{' '}
            {formatPaise(bid.auction.currentPricePaise)}
          </p>
        </div>
        <time className="text-sm opacity-60" dateTime={bid.createdAt}>
          {new Date(bid.createdAt).toLocaleDateString()}
        </time>
      </div>
      {bid.handoverCode && (
        <div className="mt-4 rounded-2xl bg-saffron/15 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-clay">
            You won · Handover code
          </p>
          <p
            className="mt-2 font-mono text-3xl font-bold tracking-[0.25em]"
            aria-label={`Your handover code is ${bid.handoverCode}`}
          >
            {bid.handoverCode}
          </p>
          <p className="mt-2 text-sm opacity-70">
            Share this code with the seller when you collect your item.
          </p>
        </div>
      )}
    </article>
  );
}

export function MePage() {
  const { user, roles } = useAuth();
  const ownsAuctions = roles.includes('SELLER');
  const canBid = roles.includes('BUYER');
  const myAuctions = useQuery({
    queryKey: ['me', 'auctions'],
    queryFn: getMyAuctions,
    enabled: ownsAuctions,
  });
  const myBids = useQuery({
    queryKey: ['me', 'bids'],
    queryFn: getMyBids,
    enabled: canBid,
  });

  if (!user) return null;

  return (
    <section className="mx-auto max-w-5xl space-y-7">
      <div className="campus-card overflow-hidden rounded-[2rem]">
        <div className="bg-ink px-6 py-8 text-paper dark:bg-[#203a32] sm:px-10">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#f0cd83]">
            Your campus pass
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold sm:text-5xl">
            Good to see you, {user.name}.
          </h1>
          <p className="mt-3 text-sm text-paper/70">
            Your account is verified and ready for campus.
          </p>
        </div>

        <div className="grid gap-8 px-6 py-8 sm:grid-cols-2 sm:px-10">
          <div>
            <h2 className="font-display text-2xl font-bold">Account details</h2>
            <dl className="mt-5 space-y-4 text-sm">
              <div>
                <dt className="text-xs font-bold uppercase tracking-wider opacity-55">
                  Email
                </dt>
                <dd className="mt-1 font-semibold">{user.email}</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wider opacity-55">
                  Account
                </dt>
                <dd className="mt-1 font-semibold">Verified campus member</dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wider opacity-55">
                  Member since
                </dt>
                <dd className="mt-1">
                  {new Date(user.createdAt).toLocaleDateString()}
                </dd>
              </div>
            </dl>
          </div>
          <div id="roles">
            <h2 className="font-display text-2xl font-bold">Your roles</h2>
            <ul className="mt-5 flex flex-wrap gap-2">
              {roles.map((role) => (
                <li
                  className="rounded-full bg-moss/10 px-3 py-2 text-xs font-bold uppercase tracking-wider text-moss dark:bg-paper/10 dark:text-[#f0cd83]"
                  key={role}
                >
                  {role}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {ownsAuctions && (
        <section
          aria-labelledby="my-auctions-heading"
          className="campus-card space-y-5 rounded-[2rem] p-5 sm:p-8"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-clay">
                Seller desk
              </p>
              <h2
                className="mt-2 font-display text-3xl font-bold"
                id="my-auctions-heading"
              >
                My auctions
              </h2>
            </div>
            <Link
              className="rounded-full bg-ink px-4 py-2 text-sm font-bold text-paper hover:bg-moss dark:bg-paper dark:text-ink"
              to="/auctions/new"
            >
              Create auction
            </Link>
          </div>
          {myAuctions.isPending && <p role="status">Loading your auctions…</p>}
          {myAuctions.isError && (
            <p className="text-sm text-clay" role="alert">
              We could not load your auctions. Refresh to try again.
            </p>
          )}
          {myAuctions.data?.length === 0 && (
            <p className="text-sm opacity-70">
              You have not listed anything yet.
            </p>
          )}
          {myAuctions.data && myAuctions.data.length > 0 && (
            <div className="space-y-3">
              {myAuctions.data.map((auction) => (
                <AuctionRow auction={auction} key={auction.id} />
              ))}
            </div>
          )}
        </section>
      )}

      {canBid && (
        <section
          aria-labelledby="my-bids-heading"
          className="campus-card space-y-5 rounded-[2rem] p-5 sm:p-8"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-clay">
              Buyer desk
            </p>
            <h2
              className="mt-2 font-display text-3xl font-bold"
              id="my-bids-heading"
            >
              My bids
            </h2>
          </div>
          {myBids.isPending && <p role="status">Loading your bids…</p>}
          {myBids.isError && (
            <p className="text-sm text-clay" role="alert">
              We could not load your bids. Refresh to try again.
            </p>
          )}
          {myBids.data?.length === 0 && (
            <p className="text-sm opacity-70">
              Your bids will appear here when you join an auction.
            </p>
          )}
          {myBids.data && myBids.data.length > 0 && (
            <div className="space-y-3">
              {myBids.data.map((bid) => (
                <BidRow
                  bid={bid}
                  key={`${bid.auction.id}-${bid.createdAt}-${String(bid.amountPaise)}`}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}

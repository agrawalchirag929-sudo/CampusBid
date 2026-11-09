import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  AUCTION_STATUSES,
  LISTING_CATEGORIES,
  auctionListFiltersSchema,
  type AuctionListFilters,
  type AuctionStatus,
  type ListingCategory,
} from '@campusbid/shared';
import { listAuctions } from '../lib/api';
import { formatPaise, parseRupeesToPaise } from '../lib/money';

interface BrowseForm {
  category?: ListingCategory;
  status?: AuctionStatus;
  q: string;
  minPriceRupees: string;
  maxPriceRupees: string;
  sort: NonNullable<AuctionListFilters['sort']>;
}

const initialForm: BrowseForm = {
  q: '',
  minPriceRupees: '',
  maxPriceRupees: '',
  sort: 'endingSoon',
};

function paiseFromInput(value: string): number | undefined {
  if (value.trim() === '') return undefined;
  return parseRupeesToPaise(value) ?? Number.NaN;
}

export function AuctionBrowsePage() {
  const [form, setForm] = useState<BrowseForm>(initialForm);
  const [filters, setFilters] = useState<AuctionListFilters>({
    sort: 'endingSoon',
  });
  const [validationError, setValidationError] = useState('');
  const auctions = useInfiniteQuery({
    queryKey: ['auctions', filters],
    queryFn: ({ pageParam }) =>
      listAuctions({
        ...filters,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (page) =>
      page.pageInfo.hasMore
        ? (page.pageInfo.nextCursor ?? undefined)
        : undefined,
  });

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError('');
    const parsed = auctionListFiltersSchema.safeParse({
      ...(form.category ? { category: form.category } : {}),
      ...(form.status ? { status: form.status } : {}),
      ...(form.q.trim() ? { q: form.q.trim() } : {}),
      ...(form.minPriceRupees
        ? { minPricePaise: paiseFromInput(form.minPriceRupees) }
        : {}),
      ...(form.maxPriceRupees
        ? { maxPricePaise: paiseFromInput(form.maxPriceRupees) }
        : {}),
      sort: form.sort,
    });
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues[0]?.message ?? 'Check the filters and try again.',
      );
      return;
    }
    setFilters(parsed.data);
  };

  return (
    <section className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-clay">
            Your campus, your marketplace
          </p>
          <h1 className="mt-2 font-display text-4xl font-bold sm:text-5xl">
            Find your next good thing
          </h1>
        </div>
        <p className="max-w-md text-sm leading-6 opacity-70">
          Prices and auction times are shared across your college. Every bid is
          checked by CampusBid when it reaches the server.
        </p>
      </div>

      <form
        className="campus-card grid gap-4 rounded-3xl p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4"
        onSubmit={applyFilters}
      >
        <label className="text-sm font-semibold" htmlFor="auction-search">
          Search
          <input
            className="form-input mt-2"
            id="auction-search"
            maxLength={100}
            onChange={(event) => setForm({ ...form, q: event.target.value })}
            placeholder="Books, cycles, calculators..."
            value={form.q}
          />
        </label>
        <label className="text-sm font-semibold" htmlFor="auction-category">
          Category
          <select
            className="form-input mt-2"
            id="auction-category"
            onChange={(event) => {
              const category = LISTING_CATEGORIES.find(
                (item) => item === event.target.value,
              );
              setForm((current) => {
                const next = { ...current };
                if (category) next.category = category;
                else delete next.category;
                return next;
              });
            }}
            value={form.category ?? ''}
          >
            <option value="">All categories</option>
            {LISTING_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category.replaceAll('-', ' ')}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold" htmlFor="auction-status">
          Status
          <select
            className="form-input mt-2"
            id="auction-status"
            onChange={(event) => {
              const status = AUCTION_STATUSES.find(
                (item) => item === event.target.value,
              );
              setForm((current) => {
                const next = { ...current };
                if (status) next.status = status;
                else delete next.status;
                return next;
              });
            }}
            value={form.status ?? ''}
          >
            <option value="">Active and upcoming</option>
            {AUCTION_STATUSES.filter((status) =>
              ['active', 'scheduled', 'ended', 'unsold'].includes(status),
            ).map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold" htmlFor="auction-sort">
          Sort by
          <select
            className="form-input mt-2"
            id="auction-sort"
            onChange={(event) =>
              setForm({
                ...form,
                sort: event.target.value as BrowseForm['sort'],
              })
            }
            value={form.sort}
          >
            <option value="endingSoon">Ending soon</option>
            <option value="newest">Newest</option>
            <option value="priceLow">Price: low to high</option>
            <option value="priceHigh">Price: high to low</option>
          </select>
        </label>
        <label className="text-sm font-semibold" htmlFor="min-price">
          Minimum price (₹)
          <input
            className="form-input mt-2"
            id="min-price"
            inputMode="decimal"
            onChange={(event) =>
              setForm({ ...form, minPriceRupees: event.target.value })
            }
            placeholder="0.00"
            value={form.minPriceRupees}
          />
        </label>
        <label className="text-sm font-semibold" htmlFor="max-price">
          Maximum price (₹)
          <input
            className="form-input mt-2"
            id="max-price"
            inputMode="decimal"
            onChange={(event) =>
              setForm({ ...form, maxPriceRupees: event.target.value })
            }
            placeholder="Any"
            value={form.maxPriceRupees}
          />
        </label>
        <div className="flex items-end sm:col-span-2">
          <button
            className="w-full rounded-full bg-ink px-5 py-3 font-bold text-paper transition hover:bg-moss dark:bg-paper dark:text-ink"
            type="submit"
          >
            Apply filters
          </button>
        </div>
        {validationError && (
          <p className="text-sm text-clay sm:col-span-4" role="alert">
            {validationError}
          </p>
        )}
      </form>

      {auctions.isPending && (
        <p className="py-8 text-center" role="status">
          Loading auctions…
        </p>
      )}
      {auctions.isError && (
        <div className="campus-card rounded-3xl p-6 text-center" role="alert">
          <p>We could not load auctions just now.</p>
          <button
            className="mt-3 font-semibold underline"
            onClick={() => void auctions.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      )}
      {auctions.data && (
        <>
          {auctions.data.pages.every((page) => page.items.length === 0) ? (
            <p className="campus-card rounded-3xl p-8 text-center opacity-75">
              No auctions match those filters yet. Try a broader search.
            </p>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {auctions.data.pages.flatMap((page) =>
                page.items.map((auction) => (
                  <article
                    className="campus-card overflow-hidden rounded-3xl"
                    key={auction.id}
                  >
                    {auction.listing.photos[0] ? (
                      <img
                        alt={auction.listing.title}
                        className="h-48 w-full object-cover"
                        loading="lazy"
                        src={auction.listing.photos[0].url}
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="grid h-40 place-items-center bg-moss/10 font-display text-5xl text-moss dark:bg-paper/5 dark:text-[#f0cd83]"
                      >
                        {auction.listing.category.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="p-5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="rounded-full bg-saffron/25 px-3 py-1 text-xs font-bold capitalize text-clay">
                          {auction.listing.category.replaceAll('-', ' ')}
                        </span>
                        <span className="text-xs font-semibold capitalize opacity-60">
                          {auction.status}
                        </span>
                      </div>
                      <h2 className="mt-4 line-clamp-2 font-display text-2xl font-bold">
                        {auction.listing.title}
                      </h2>
                      <p className="mt-2 line-clamp-2 text-sm leading-6 opacity-70">
                        {auction.listing.description}
                      </p>
                      <div className="mt-5 flex items-end justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider opacity-55">
                            Current price
                          </p>
                          <p className="mt-1 text-xl font-bold">
                            {formatPaise(auction.currentPricePaise)}
                          </p>
                        </div>
                        <Link
                          className="rounded-full border border-ink/20 px-4 py-2 text-sm font-bold hover:bg-ink/5 dark:border-paper/20 dark:hover:bg-paper/10"
                          to={`/auctions/${auction.id}`}
                        >
                          View auction
                        </Link>
                      </div>
                    </div>
                  </article>
                )),
              )}
            </div>
          )}
          {auctions.hasNextPage && (
            <div className="text-center">
              <button
                className="rounded-full border border-ink/20 px-6 py-3 font-bold hover:bg-ink/5 disabled:opacity-60 dark:border-paper/20 dark:hover:bg-paper/10"
                disabled={auctions.isFetchingNextPage}
                onClick={() => void auctions.fetchNextPage()}
                type="button"
              >
                {auctions.isFetchingNextPage
                  ? 'Loading…'
                  : 'Load more auctions'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

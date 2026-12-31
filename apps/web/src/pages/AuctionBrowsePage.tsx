import { searches } from '../lib/dashboard';
import { useInfiniteQuery } from '@tanstack/react-query';
import { LISTING_CATEGORIES } from '@campusbid/shared';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { useListingCards } from '../components/ListingCards';
import { listAuctions } from '../lib/api';
import { marketFilters, sorts, states } from '../lib/marketFilters';
import '../browse.css';

export function AuctionBrowsePage() {
  const { user } = useAuth();
  const store = searches(user?.id ?? '');
  const [saved, setSaved] = useState(store.read);
  const [warning, setWarning] = useState('');
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState('');
  const sheet = useRef<HTMLDialogElement>(null);
  const { card, notice } = useListingCards(user?.id);
  const parsed = marketFilters(params);
  const filters = parsed.filters;
  const query = useInfiniteQuery({
    queryKey: ['auctions', user?.id, filters],
    enabled: !!filters && !!user,
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      listAuctions({
        ...filters,
        limit: 12,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (page) =>
      page.pageInfo.hasMore
        ? (page.pageInfo.nextCursor ?? undefined)
        : undefined,
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
  const results = [
    ...new Map(
      query.data?.pages.flatMap((page) =>
        page.items.map((item) => [item.id, item] as const),
      ),
    ).values(),
  ];
  const fields = ['q', 'category', 'status', 'min', 'max'];
  const canonical = new URLSearchParams(params);
  canonical.sort();
  const value = canonical.toString();
  const chips = fields.filter((k) => params.get(k));
  function commit(next: URLSearchParams) {
    setError('');
    setParams(next);
    sheet.current?.close();
  }
  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    commit(next);
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams(params);
    const data = new FormData(event.currentTarget);
    for (const name of ['q', 'min', 'max', 'status']) {
      const value = String(data.get(name) || '').trim();
      if (value) next.set(name, value);
      else next.delete(name);
    }
    const checked = marketFilters(next);
    if (checked.error) {
      setError(checked.error);
      return;
    }
    commit(next);
  }
  function form() {
    return (
      <form key={params.toString()} onSubmit={apply}>
        <label>
          Search listings
          <input
            type="search"
            name="q"
            maxLength={100}
            placeholder="Books, cycles, lab kits…"
            defaultValue={params.get('q') ?? ''}
          />
        </label>
        <fieldset>
          <legend>Price range (₹)</legend>
          <div className="range">
            <input
              name="min"
              aria-label="Minimum price"
              inputMode="decimal"
              defaultValue={params.get('min') ?? ''}
              placeholder="Min"
            />
            <input
              name="max"
              aria-label="Maximum price"
              inputMode="decimal"
              defaultValue={params.get('max') ?? ''}
              placeholder="Max"
            />
          </div>
        </fieldset>
        <fieldset>
          <legend>Auction status</legend>
          {[['', 'Active & upcoming'], ...Object.entries(states)].map(
            ([value, name]) => (
              <label key={value} className="choice">
                <input
                  name="status"
                  type="radio"
                  value={value}
                  defaultChecked={value === (filters?.status ?? '')}
                />
                {name}
              </label>
            ),
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button className="apply">Apply filters</button>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.form?.reset();
            commit(new URLSearchParams());
          }}
        >
          Reset all
        </button>
      </form>
    );
  }
  return (
    <section className="browse">
      <div className="browsehead">
        <h1>Campus marketplace</h1>
        <Link to="/?saved=1">Saved</Link>
      </div>
      <nav aria-label="Categories" className="cats">
        {['', ...LISTING_CATEGORIES].map((c) => (
          <button
            key={c}
            aria-pressed={c === (filters?.category ?? '')}
            onClick={() => update('category', c)}
          >
            {c.replaceAll('-', ' ') || 'All'}
          </button>
        ))}
      </nav>
      <div className="layout">
        <aside>
          <h2>Filters</h2>
          {form()}
        </aside>
        <div className="matches">
          <div className="tools">
            <button
              className="openfilters"
              onClick={() => {
                setError('');
                sheet.current?.showModal();
              }}
            >
              Filters{chips.length ? ' (' + chips.length + ')' : ''}
            </button>
            <span aria-live="polite">
              {query.isFetching
                ? 'Updating…'
                : results.length +
                  (query.hasNextPage ? '+' : '') +
                  (results.length === 1 ? ' auction' : ' auctions')}
            </span>
            <select
              aria-label="Sort by"
              value={filters?.sort ?? 'endingSoon'}
              onChange={(e) => update('sort', e.target.value)}
            >
              {Object.entries(sorts).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          {value && filters && (
            <button
              className="savequery"
              onClick={() => {
                try {
                  setSaved(store.toggle(value));
                  setWarning('');
                } catch {
                  setWarning('Browser storage unavailable.');
                }
              }}
            >
              {saved.includes(value)
                ? 'Remove saved search'
                : '+ Save this search'}
            </button>
          )}
          {warning && <p role="status">{warning}</p>}
          {chips.length > 0 && (
            <div className="chips">
              {chips.map((k) => (
                <button key={k} onClick={() => update(k, '')}>
                  {k === 'min' ? 'From ₹' : k === 'max' ? 'Up to ₹' : ''}
                  {params.get(k)?.replaceAll('-', ' ')} ×
                </button>
              ))}
              <button onClick={() => commit(new URLSearchParams())}>
                Clear all
              </button>
            </div>
          )}
          {notice && <p role="status">{notice}</p>}
          {parsed.error ? (
            <p role="alert">{parsed.error}</p>
          ) : query.isPending ? (
            <p role="status">Loading listings…</p>
          ) : (
            <>
              {query.isError && (
                <p role="alert">
                  Couldn’t update listings.{' '}
                  <button
                    className="underline"
                    onClick={() =>
                      void (query.isFetchNextPageError
                        ? query.fetchNextPage()
                        : query.refetch())
                    }
                  >
                    Try again
                  </button>
                </p>
              )}
              {!results.length && !query.isError && (
                <div className="empty">
                  <h2>No matching auctions</h2>
                  <p>Try a wider price range or another category.</p>
                  <button onClick={() => commit(new URLSearchParams())}>
                    Clear filters →
                  </button>
                </div>
              )}
              <div className="lots">{results.map(card)}</div>
              {query.hasNextPage && (
                <button
                  className="more"
                  disabled={query.isFetching}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <dialog
        ref={sheet}
        aria-label="Marketplace filters"
        onClose={() => {
          sheet.current?.querySelector('form')?.reset();
          setError('');
        }}
      >
        <div className="browsehead">
          <h2>Filters</h2>
          <button
            aria-label="Close filters"
            onClick={() => sheet.current?.close()}
          >
            Close ×
          </button>
        </div>
        {form()}
      </dialog>
    </section>
  );
}

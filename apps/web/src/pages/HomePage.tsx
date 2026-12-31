import { useListingCards } from '../components/ListingCards';
import { Link, useSearchParams } from 'react-router';
import { useQuery, useQueries } from '@tanstack/react-query';
import { LISTING_CATEGORIES } from '@campusbid/shared';
import { useAuth } from '../auth/AuthContext';

import { getAuction, listAuctions } from '../lib/api';

const samples = [
  {
    title: 'Casio fx-991ES Plus',
    category: 'calculators',
    price: 650,
    bids: 6,
    time: '12m',
  },
  {
    title: 'Arduino starter kit',
    category: 'lab-equipment',
    price: 850,
    bids: 4,
    time: '26m',
  },
  {
    title: 'Engineering maths books',
    category: 'textbooks',
    price: 320,
    bids: 3,
    time: '41m',
  },
  {
    title: 'Study lamp',
    category: 'electronics',
    price: 350,
    bids: 2,
    time: '55m',
  },
].map((item, index) => ({
  ...item,
  id: 'demo' + index,
  position: ['left top', 'right top', 'left bottom', 'right bottom'][index],
}));

export function HomePage() {
  const { user, status } = useAuth();
  return (
    <Market
      key={user?.id || 'guest'}
      uid={user?.id}
      loading={status === 'loading'}
    />
  );
}

export function Market({
  embedded = false,
  uid,
  loading,
}: {
  embedded?: boolean;
  uid: string | undefined;
  loading: boolean;
}) {
  const [routeParams] = useSearchParams();
  const params = embedded ? new URLSearchParams() : routeParams;
  const category = LISTING_CATEGORIES.find((c) => c === params.get('category'));
  const q = params.get('q')?.trim().slice(0, 100) || '';
  const onlySaved = params.has('saved');
  const { card, notice, saved } = useListingCards(uid);
  const filtered = !!category || !!q || onlySaved;
  const ending = useQuery({
    queryKey: ['home', uid, category, q],
    enabled: !!uid && !onlySaved,
    queryFn: () =>
      listAuctions({
        status: 'active',
        sort: 'endingSoon',
        limit: filtered ? 50 : 4,
        ...(category ? { category } : {}),
        ...(q ? { q } : {}),
      }),
    refetchInterval: 30000,
  });
  const fresh = useQuery({
    queryKey: ['new', uid],
    enabled: !embedded && !!uid && !filtered,
    queryFn: () => listAuctions({ sort: 'newest', limit: 8 }),
    refetchInterval: 60000,
  });
  const bookmarks = useQueries({
    queries:
      onlySaved && uid
        ? saved
            .filter((id) => id.length === 24)
            .map((id) => ({
              queryKey: ['bookmark', uid, id],
              queryFn: () => getAuction(id),
            }))
        : [],
  });
  const items = onlySaved
    ? bookmarks.flatMap((r) => (r.data ? [r.data] : []))
    : ending.data?.items || [];
  const recent =
    fresh.data?.items
      .filter((i) => !items.some((a) => a.id === i.id))
      .slice(0, 4) || [];
  const preview = samples.filter(
    (i) =>
      (!onlySaved || saved.includes(i.id)) &&
      (!category || category === i.category) &&
      i.title.toLowerCase().includes(q.toLowerCase()),
  );
  const busy =
    loading ||
    (!!uid &&
      (onlySaved ? bookmarks.some((r) => r.isPending) : ending.isPending));
  const failed =
    !!uid && (onlySaved ? bookmarks.some((r) => r.isError) : ending.isError);
  return (
    <>
      {!embedded && (
        <nav className="wrap cats" aria-label="Categories">
          <Link aria-current={!filtered ? 'page' : undefined} to="/">
            All
          </Link>
          {LISTING_CATEGORIES.map((c) => (
            <Link
              key={c}
              to={(uid ? '/auctions' : '/') + '?category=' + c}
              aria-current={category === c ? 'page' : undefined}
            >
              {c.replaceAll('-', ' ')}
            </Link>
          ))}
        </nav>
      )}
      {!filtered && (
        <section className="banner">
          <div className="wrap">
            {embedded ? <h2>Campus finds</h2> : <h1>Campus finds</h1>}
            <Link to="/auctions">Browse auctions →</Link>
          </div>
        </section>
      )}
      <section className="wrap shelf">
        <div className="shelfhead">
          <h2>
            {onlySaved
              ? 'Saved auctions'
              : q
                ? 'Results for “' + q + '”'
                : category
                  ? category.replaceAll('-', ' ')
                  : 'Ending soon'}
          </h2>
          <Link to={filtered ? '/' : '/auctions'}>
            {filtered ? 'Clear' : 'View all'} →
          </Link>
        </div>
        {!uid && !loading && (
          <p className="hint">
            Sample listings ·{' '}
            <Link to="/login">Sign in for live campus auctions</Link>
          </p>
        )}
        {onlySaved && <p className="hint">Saved on this browser.</p>}
        {notice && <p role="status">{notice}</p>}
        {failed && (
          <p role="alert">
            Some auctions couldn’t load.{' '}
            <button
              className="underline"
              onClick={() => {
                if (onlySaved) bookmarks.forEach((r) => void r.refetch());
                else void ending.refetch();
              }}
            >
              Try again
            </button>
          </p>
        )}
        {busy ? (
          <p role="status">Loading auctions…</p>
        ) : (
          <div className="lots">
            {uid ? items.map(card) : preview.map(card)}
          </div>
        )}
        {!busy && !failed && !(uid ? items : preview).length && (
          <p>
            {onlySaved
              ? 'Tap the heart on an auction to save it.'
              : uid
                ? 'No active auctions here yet.'
                : 'No sample matches. Sign in to search campus listings.'}
          </p>
        )}
        {filtered && !onlySaved && ending.data?.pageInfo.hasMore && (
          <Link to={'/auctions?' + params.toString()}>
            Browse more auctions →
          </Link>
        )}
      </section>
      {!embedded && !!uid && !filtered && recent.length > 0 && (
        <section className="wrap shelf">
          <h2>Just listed</h2>
          <div className="lots">{recent.map(card)}</div>
        </section>
      )}
    </>
  );
}

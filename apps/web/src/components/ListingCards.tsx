import { useState, useEffect } from 'react';
import { Link } from 'react-router';
import type { AuctionListItem } from '@campusbid/shared';
import { Icon } from './MarketIcon';
import { formatPaise } from '../lib/money';
type Example = {
  id: string;
  title: string;
  price: number;
  bids: number;
  time: string;
  position: string | undefined;
};
function readSaved(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(ids)
      ? ids.filter(
          (id): id is string =>
            typeof id === 'string' && /^(demo[0-3]|[a-f0-9]{24})$/.test(id),
        )
      : [];
  } catch {
    return [];
  }
}
function remaining(item: AuctionListItem, now: number) {
  if (item.status !== 'active') return item.status;
  const m = Math.ceil((Date.parse(item.endsAt) - now) / 60000);
  if (m <= 0) return 'Closing';
  return (
    (m >= 1440
      ? Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h'
      : m >= 60
        ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm'
        : m + 'm') + ' left'
  );
}

export function useListingCards(uid: string | undefined) {
  const key = 'campusbid:saved:' + (uid || 'preview');
  const [saved, setSaved] = useState(() => readSaved(key));
  const [now, setNow] = useState(Date.now);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  function toggle(id: string) {
    const next = saved.includes(id)
      ? saved.filter((x) => x !== id)
      : [id, ...saved];
    setSaved(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setNotice('Saved for this visit only.');
    }
  }
  function card(item: AuctionListItem | Example) {
    const demo = 'position' in item;
    const title = demo ? item.title : item.listing.title;
    const photo = !demo && item.listing.photos[0]?.url;
    const liked = saved.includes(item.id);
    return (
      <article className="lot" key={item.id}>
        <Link to={demo ? '/login' : '/auctions/' + item.id}>
          {demo ? (
            <div
              className="example"
              style={{ backgroundPosition: item.position }}
            />
          ) : photo ? (
            <img src={photo} alt="" loading="lazy" />
          ) : (
            <div className="missing">
              {item.listing.category.replaceAll('-', ' ')}
              <small>Photo unavailable</small>
            </div>
          )}
          <h3>{title}</h3>
          <strong>
            {demo
              ? '₹' + item.price
              : formatPaise(item.currentPricePaise).replace(/\.00$/, '')}
          </strong>
          <div className="meta">
            {demo
              ? item.bids + ' bids · '
              : item.listing.condition.replaceAll('-', ' ') + ' · '}
            <span>{demo ? item.time + ' left' : remaining(item, now)}</span>
          </div>
        </Link>
        <button
          className="save"
          aria-label={'Save ' + title}
          aria-pressed={liked}
          onClick={() => toggle(item.id)}
        >
          <Icon name="heart" filled={liked} />
        </button>
      </article>
    );
  }
  return { notice, card, saved };
}

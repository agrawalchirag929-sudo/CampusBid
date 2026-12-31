import type { MyBid } from '@campusbid/shared';
export function bestBids(bids: MyBid[]) {
  const best = new Map<string, MyBid>();
  for (const bid of bids) {
    const old = best.get(bid.auction.id);
    if (!old || bid.amountPaise > old.amountPaise)
      best.set(bid.auction.id, bid);
  }
  return [...best.values()];
}
export function bidStatus(b: MyBid) {
  const top = b.amountPaise === b.auction.currentPricePaise;
  switch (b.auction.status) {
    case 'active':
      return top ? 'Leading' : 'Outbid';
    case 'ended':
      return b.handoverCode ? 'Collect item' : top ? 'Ended' : 'Not won';
    case 'paid':
      return top ? 'Collected' : 'Not won';
    default:
      return b.auction.status;
  }
}
export function searches(uid: string) {
  const key = 'cb-search:' + uid;
  function read(): string[] {
    try {
      const values: unknown = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(values)
        ? values.filter((v): v is string => typeof v === 'string').slice(0, 20)
        : [];
    } catch {
      return [];
    }
  }
  function toggle(value: string) {
    const current = read();
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [value, ...current].slice(0, 20);
    localStorage.setItem(key, JSON.stringify(next));
    return next;
  }
  return { read, toggle };
}

import {
  auctionListFiltersSchema,
  LISTING_CATEGORIES,
  type AuctionListFilters,
} from '@campusbid/shared';
import { parseRupeesToPaise } from './money';

export const sorts = {
  endingSoon: 'Ending soon',
  newest: 'Newest first',
  priceLow: 'Price: low to high',
  priceHigh: 'Price: high to low',
};
export const states = {
  active: 'Active',
  scheduled: 'Upcoming',
  ended: 'Ended',
  unsold: 'Unsold',
} as const;
export function marketFilters(params: URLSearchParams) {
  const q = params.get('q')?.trim();
  const category = LISTING_CATEGORIES.find((c) => c === params.get('category'));
  const status = params.get('status');
  const sort = params.get('sort');
  const filters: AuctionListFilters = {
    sort:
      sort && Object.hasOwn(sorts, sort)
        ? (sort as keyof typeof sorts)
        : 'endingSoon',
  };
  if (q) filters.q = q;
  if (category) filters.category = category;
  if (status && Object.hasOwn(states, status))
    filters.status = status as keyof typeof states;
  for (const [key, field] of [
    ['min', 'minPricePaise'],
    ['max', 'maxPricePaise'],
  ] as const) {
    const value = params.get(key)?.trim();
    if (!value) continue;
    const amount = parseRupeesToPaise(value);
    if (amount === null)
      return {
        error:
          'Enter a non-negative rupee amount with up to two decimal places.',
      } as const;
    filters[field] = amount;
  }
  if (!auctionListFiltersSchema.safeParse(filters).success)
    return {
      error:
        q && q.length > 100
          ? 'Search must be 100 characters or fewer.'
          : 'Minimum price must not exceed maximum price.',
    } as const;
  return { filters } as const;
}

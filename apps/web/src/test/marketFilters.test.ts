import { expect, it } from 'vitest';
import { marketFilters } from '../lib/marketFilters';
const parse = (query: string) => marketFilters(new URLSearchParams(query));
it('keeps paise precision and zero for filtered links', () => {
  expect(
    parse(
      'min=0&max=399.95&category=lab-equipment&status=active&sort=priceHigh&q=+kit+',
    ).filters,
  ).toEqual({
    minPricePaise: 0,
    maxPricePaise: 39995,
    category: 'lab-equipment',
    status: 'active',
    sort: 'priceHigh',
    q: 'kit',
  });
});
it.each(['min=80&max=79.99', 'min=-1', 'max=5.000', 'max=abc'])(
  'rejects malformed or reversed price ranges %s',
  (q) => expect(parse(q).error).toBeTruthy(),
);
it('ignores unknown sort and nonpublic states', () =>
  expect(
    parse('status=draft&sort=constructor&category=unknown').filters,
  ).toEqual({ sort: 'endingSoon' }));

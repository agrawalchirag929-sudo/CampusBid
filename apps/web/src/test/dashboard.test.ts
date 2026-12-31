import { it, expect } from 'vitest';
import type { MyBid } from '@campusbid/shared';
import { bestBids, bidStatus, searches } from '../lib/dashboard';
const make = (amountPaise: number, status = 'active') =>
  ({
    amountPaise,
    auction: { id: 'one', status, currentPricePaise: 500 },
  }) as MyBid;
it('groups repeat bids without counting a losing purchase', () => {
  expect(bestBids([make(500), make(400)])).toEqual([make(500)]);
  expect(bidStatus(make(400, 'paid'))).toBe('Not won');
  expect(bidStatus(make(500, 'paid'))).toBe('Collected');
  expect(bidStatus(make(400))).toBe('Outbid');
  expect(bidStatus(make(500))).toBe('Leading');
});
it('separates searches between accounts on a shared browser', () => {
  searches('a').toggle('q=book');
  expect(searches('a').read()).toEqual(['q=book']);
  expect(searches('b').read()).toEqual([]);
  searches('a').toggle('q=book');
});

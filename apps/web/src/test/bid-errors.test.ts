import { describe, expect, it } from 'vitest';
import { ApiClientError, bidErrorMessage } from '../lib/api';

describe('bid error messages', () => {
  it.each([
    [
      'OUTBID',
      'Another bid came in first. Review the current price and try again.',
    ],
    ['TOO_LOW', 'Your bid is below the minimum next bid.'],
    ['ENDED', 'This auction has ended.'],
    ['NOT_ACTIVE', 'This auction is not accepting bids yet.'],
    ['SELF_BID', 'You cannot bid on your own auction.'],
    [
      'IDEMPOTENCY_CONFLICT',
      'This bid request was already used for a different amount. Change the amount and submit again.',
    ],
  ])('explains the %s rejection', (code, expected) => {
    const error = new ApiClientError(409, 'Request failed.', {
      ok: false,
      code,
      currentPricePaise: 15_000,
      version: 4,
    });

    expect(bidErrorMessage(error)).toBe(expected);
  });

  it('does not reveal a missing or cross-college auction', () => {
    expect(bidErrorMessage(new ApiClientError(404, 'Not found.'))).toBe(
      'This auction is no longer available.',
    );
  });
});

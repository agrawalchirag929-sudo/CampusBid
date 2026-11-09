import type { AuctionDetail, BidPlacedEvent } from '@campusbid/shared';
import { describe, expect, it } from 'vitest';
import {
  applyAuctionReplay,
  auctionRealtimeReducer,
  countdownMilliseconds,
  createAuctionRealtimeState,
  serverClockOffset,
} from '../realtime/auction-reducer';

const baseTime = '2026-11-07T10:00:00.000Z';

function auction(version = 1): AuctionDetail {
  return {
    id: '64a000000000000000000001',
    status: 'active',
    startPricePaise: 10_000,
    currentPricePaise: 10_000,
    minIncrementPaise: 500,
    startsAt: '2026-11-07T09:55:00.000Z',
    endsAt: '2026-11-07T10:10:00.000Z',
    version,
    serverTime: baseTime,
    sellerName: 'Campus Seller',
    listing: {
      title: 'Engineering textbook',
      description: 'A well-kept engineering textbook.',
      category: 'textbooks',
      condition: 'good',
      photos: [],
      createdAt: '2026-11-07T09:00:00.000Z',
    },
    bids: [],
  };
}

function bid(version: number, bidId: string): BidPlacedEvent {
  return {
    type: 'bid.placed',
    auctionId: auction().id,
    bidId,
    amountPaise: 10_000 + version * 500,
    bidderLabel: 'Bidder ' + String(version),
    version,
    endsAt: '2026-11-07T10:10:00.000Z',
    bidCount: version,
    extended: false,
    serverTime: baseTime,
  };
}

describe('auction realtime reducer', () => {
  it('ignores stale versions', () => {
    const initial = createAuctionRealtimeState(
      auction(4),
      Date.parse(baseTime),
    );
    const next = auctionRealtimeReducer(initial, {
      type: 'event',
      event: bid(3, '64a000000000000000000003'),
      receivedAt: Date.parse(baseTime),
    });

    expect(next).toBe(initial);
    expect(next.snapshot.version).toBe(4);
  });

  it('deduplicates repeated bids by bid id', () => {
    const initial = createAuctionRealtimeState(auction(), Date.parse(baseTime));
    const placed = bid(2, '64a000000000000000000002');
    const once = auctionRealtimeReducer(initial, {
      type: 'event',
      event: placed,
      receivedAt: Date.parse(baseTime),
    });
    const twice = auctionRealtimeReducer(once, {
      type: 'event',
      event: placed,
      receivedAt: Date.parse(baseTime),
    });

    expect(once.liveBids).toHaveLength(1);
    expect(twice).toBe(once);
  });

  it('marks resync and applies the bounded replay before clearing the flag', () => {
    const initial = createAuctionRealtimeState(auction(), Date.parse(baseTime));
    const waiting = auctionRealtimeReducer(initial, {
      type: 'event',
      event: {
        type: 'auction.resync',
        auctionId: initial.snapshot.id,
        version: 4,
        serverTime: baseTime,
      },
      receivedAt: Date.parse(baseTime),
    });
    const replayed = applyAuctionReplay(
      waiting,
      {
        ok: true,
        mode: 'events',
        events: [bid(2, '64a000000000000000000002')],
      },
      Date.parse(baseTime),
    );

    expect(waiting.replayRequested).toBe(true);
    expect(replayed.replayRequested).toBe(false);
    expect(replayed.snapshot.version).toBe(2);
    expect(replayed.liveBids).toHaveLength(1);
  });
});

describe('server-clock countdown correction', () => {
  it('uses the offset between serverTime and the local clock', () => {
    const localNow = Date.parse(baseTime);
    const offset = serverClockOffset('2026-11-07T10:00:10.000Z', localNow);

    expect(offset).toBe(10_000);
    expect(
      countdownMilliseconds('2026-11-07T10:01:00.000Z', localNow, offset),
    ).toBe(50_000);
  });
});

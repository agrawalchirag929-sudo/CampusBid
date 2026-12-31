import type {
  AuctionDetail,
  AuctionReplayAck,
  AuctionStateEvent,
  BidPlacedEvent,
  RealtimeServerEvent,
} from '@campusbid/shared';

const MAX_LIVE_BIDS = 100;

export interface AuctionRealtimeState {
  snapshot: AuctionDetail;
  viewers?: number;
  liveBids: BidPlacedEvent[];
  clockOffsetMs: number;
  replayRequested: boolean;
  replayError: string | null;
}

export type AuctionRealtimeAction =
  | { type: 'event'; event: RealtimeServerEvent; receivedAt?: number }
  | { type: 'replay-started' }
  | { type: 'replay-completed' }
  | { type: 'replay-failed'; message: string };

export function serverClockOffset(
  serverTime: string,
  localNow: number,
): number {
  const serverNow = Date.parse(serverTime);
  return Number.isFinite(serverNow) ? serverNow - localNow : 0;
}

export function countdownMilliseconds(
  endsAt: string,
  localNow: number,
  clockOffsetMs: number,
): number {
  const endTime = Date.parse(endsAt);
  if (!Number.isFinite(endTime)) return 0;
  return Math.max(0, endTime - (localNow + clockOffsetMs));
}

export function createAuctionRealtimeState(
  snapshot: AuctionDetail,
  localNow = Date.now(),
): AuctionRealtimeState {
  return {
    snapshot,
    liveBids: [],
    clockOffsetMs: serverClockOffset(snapshot.serverTime, localNow),
    replayRequested: false,
    replayError: null,
  };
}

function applySnapshot(
  state: AuctionRealtimeState,
  event: AuctionStateEvent,
  receivedAt: number,
): AuctionRealtimeState {
  if (event.version < state.snapshot.version) return state;
  return {
    ...state,
    snapshot: event.snapshot,
    clockOffsetMs: serverClockOffset(event.serverTime, receivedAt),
  };
}

function applyEvent(
  state: AuctionRealtimeState,
  event: RealtimeServerEvent,
  receivedAt: number,
): AuctionRealtimeState {
  if (event.type === 'room.viewers') {
    return {
      viewers: event.viewers,
      ...state,
      clockOffsetMs: serverClockOffset(event.serverTime, receivedAt),
    };
  }
  if (event.type === 'auction.resync') {
    return {
      ...state,
      replayRequested: true,
      replayError: null,
      clockOffsetMs: serverClockOffset(event.serverTime, receivedAt),
    };
  }
  if (event.type === 'auction.state') {
    return applySnapshot(state, event, receivedAt);
  }

  const currentVersion = state.snapshot.version;
  if (event.version <= currentVersion) return state;

  if (event.type === 'bid.placed') {
    if (state.liveBids.some((bid) => bid.bidId === event.bidId)) return state;
    const liveBids = [...state.liveBids, event]
      .sort((left, right) => left.version - right.version)
      .slice(-MAX_LIVE_BIDS);
    return {
      ...state,
      snapshot: {
        ...state.snapshot,
        currentPricePaise: event.amountPaise,
        endsAt: event.endsAt,
        version: event.version,
        serverTime: event.serverTime,
      },
      liveBids,
      clockOffsetMs: serverClockOffset(event.serverTime, receivedAt),
    };
  }

  const status =
    event.type === 'auction.activated'
      ? 'active'
      : event.type === 'auction.ended'
        ? 'ended'
        : event.type === 'auction.unsold'
          ? 'unsold'
          : 'cancelled';
  return {
    ...state,
    snapshot: {
      ...state.snapshot,
      status,
      version: event.version,
      serverTime: event.serverTime,
    },
    clockOffsetMs: serverClockOffset(event.serverTime, receivedAt),
  };
}

export function applyAuctionReplay(
  state: AuctionRealtimeState,
  result: AuctionReplayAck,
  receivedAt = Date.now(),
): AuctionRealtimeState {
  if (!result.ok) {
    return {
      ...state,
      replayRequested: false,
      replayError: 'We could not catch up with this auction. Reconnecting…',
    };
  }
  let next = state;
  if (result.mode === 'state') {
    next = applySnapshot(next, result.state, receivedAt);
  } else {
    for (const event of result.events) {
      next = applyEvent(next, event, receivedAt);
    }
  }
  return { ...next, replayRequested: false, replayError: null };
}

export function auctionRealtimeReducer(
  state: AuctionRealtimeState,
  action: AuctionRealtimeAction,
): AuctionRealtimeState {
  if (action.type === 'replay-started') {
    return { ...state, replayRequested: true, replayError: null };
  }
  if (action.type === 'replay-completed') {
    return { ...state, replayRequested: false, replayError: null };
  }
  if (action.type === 'replay-failed') {
    return {
      ...state,
      replayRequested: false,
      replayError: action.message,
    };
  }
  return applyEvent(state, action.event, action.receivedAt ?? Date.now());
}

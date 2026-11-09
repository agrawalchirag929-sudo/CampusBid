import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AuctionDetail,
  AuctionReplayAck,
  AuctionRoomAck,
  RealtimeClientToServerEvents,
  RealtimeServerEvent,
  RealtimeServerToClientEvents,
} from '@campusbid/shared';
import {
  clearAccessToken,
  getAccessToken,
  refreshAccessToken,
} from '../lib/api';
import {
  applyAuctionReplay,
  auctionRealtimeReducer,
  createAuctionRealtimeState,
  type AuctionRealtimeAction,
  type AuctionRealtimeState,
} from './auction-reducer';

export type AuctionConnectionStatus =
  'connecting' | 'connected' | 'reconnecting' | 'error';

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.DEV ? 'http://localhost:3000' : '');

type AuctionSocket = Socket<
  RealtimeServerToClientEvents,
  RealtimeClientToServerEvents
>;

export function useAuctionRealtime(
  auctionId: string,
  initialAuction: AuctionDetail | undefined,
): {
  state: AuctionRealtimeState | null;
  status: AuctionConnectionStatus;
} {
  const [state, setState] = useState<AuctionRealtimeState | null>(() =>
    initialAuction ? createAuctionRealtimeState(initialAuction) : null,
  );
  const stateRef = useRef(state);
  const [status, setStatus] = useState<AuctionConnectionStatus>('connecting');
  const readyForRoom = initialAuction?.id === auctionId;

  const dispatch = useCallback((action: AuctionRealtimeAction) => {
    const current = stateRef.current;
    if (!current) return;
    const next = auctionRealtimeReducer(current, action);
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (!initialAuction) return;
    if (
      !stateRef.current ||
      stateRef.current.snapshot.id !== initialAuction.id
    ) {
      const next = createAuctionRealtimeState(initialAuction);
      stateRef.current = next;
      setState(next);
      return;
    }
    dispatch({
      type: 'event',
      event: {
        type: 'auction.state',
        auctionId: initialAuction.id,
        version: initialAuction.version,
        serverTime: initialAuction.serverTime,
        snapshot: initialAuction,
      },
    });
  }, [dispatch, initialAuction]);

  useEffect(() => {
    if (!readyForRoom || !auctionId) return;
    if (!SOCKET_URL) {
      setStatus('error');
      return;
    }

    let disposed = false;
    let connectedBefore = false;
    let replayInFlight = false;
    let replayAgain = false;
    let refreshing = false;
    let bufferedEvents: RealtimeServerEvent[] = [];
    const socket: AuctionSocket = io(SOCKET_URL, {
      autoConnect: false,
      auth: (callback) => {
        callback({ accessToken: getAccessToken() ?? '' });
      },
    }) as AuctionSocket;

    const applyIncoming = (event: RealtimeServerEvent): void => {
      if (disposed) return;
      if (replayInFlight) {
        bufferedEvents = [...bufferedEvents, event];
        return;
      }
      dispatch({ type: 'event', event });
      if (event.type === 'auction.resync') void replayFromCurrentVersion();
    };

    const finishReplay = (ack: AuctionReplayAck): void => {
      if (disposed) return;
      const current = stateRef.current;
      if (current) {
        const next = applyAuctionReplay(current, ack);
        stateRef.current = next;
        setState(next);
      }
      replayInFlight = false;
      const queued = bufferedEvents;
      bufferedEvents = [];
      for (const event of queued) applyIncoming(event);
      if (replayAgain) {
        replayAgain = false;
        void replayFromCurrentVersion();
      } else if (ack.ok) {
        setStatus('connected');
      } else {
        setStatus('reconnecting');
      }
    };

    const requestReplay = (
      lastSeenVersion: number,
      onComplete: (ack: AuctionReplayAck) => void,
    ): void => {
      socket.emit('auction.replay', { auctionId, lastSeenVersion }, onComplete);
    };

    const replayFromCurrentVersion = (): void => {
      if (disposed || !socket.connected) return;
      if (replayInFlight) {
        replayAgain = true;
        return;
      }
      replayInFlight = true;
      setStatus('reconnecting');
      dispatch({ type: 'replay-started' });
      const lastSeenVersion = stateRef.current?.snapshot.version ?? 0;
      requestReplay(lastSeenVersion, finishReplay);
    };

    const joinAndReplay = (): void => {
      const lastSeenVersion = stateRef.current?.snapshot.version ?? 0;
      replayInFlight = true;
      setStatus(connectedBefore ? 'reconnecting' : 'connecting');
      // The shared protocol carries lastSeenVersion on auction.replay after joining.
      socket.emit('auction.join', { auctionId }, (joinAck: AuctionRoomAck) => {
        if (disposed) return;
        if (!joinAck.ok) {
          replayInFlight = false;
          setStatus('error');
          return;
        }
        requestReplay(lastSeenVersion, (replayAck) => {
          if (disposed) return;
          const baseline = stateRef.current;
          let next = baseline
            ? applyAuctionReplay(baseline, replayAck)
            : createAuctionRealtimeState(joinAck.state.snapshot);
          next = auctionRealtimeReducer(next, {
            type: 'event',
            event: joinAck.state,
          });
          stateRef.current = next;
          setState(next);
          replayInFlight = false;
          const queued = bufferedEvents;
          bufferedEvents = [];
          for (const event of queued) applyIncoming(event);
          if (replayAgain) {
            replayAgain = false;
            void replayFromCurrentVersion();
          } else if (replayAck.ok) {
            setStatus('connected');
          } else {
            setStatus('reconnecting');
          }
        });
      });
    };

    const reconnectWithFreshToken = async (): Promise<void> => {
      if (disposed || refreshing) return;
      refreshing = true;
      setStatus('reconnecting');
      try {
        const token = await refreshAccessToken();
        if (disposed) return;
        if (!token) {
          clearAccessToken();
          setStatus('error');
          return;
        }
        socket.connect();
      } catch {
        if (!disposed) setStatus('reconnecting');
      } finally {
        refreshing = false;
      }
    };

    socket.on('connect', () => {
      joinAndReplay();
      connectedBefore = true;
    });
    socket.on('connect_error', (error: Error) => {
      if (disposed) return;
      setStatus('reconnecting');
      if (error.message.toLowerCase().includes('unauthorized')) {
        void reconnectWithFreshToken();
      }
    });
    socket.on('disconnect', (reason) => {
      if (disposed) return;
      setStatus('reconnecting');
      if (reason === 'io server disconnect') void reconnectWithFreshToken();
    });
    socket.on('auction.state', (event) => applyIncoming(event));
    socket.on('bid.placed', (event) => applyIncoming(event));
    socket.on('auction.activated', (event) => applyIncoming(event));
    socket.on('auction.ended', (event) => applyIncoming(event));
    socket.on('auction.unsold', (event) => applyIncoming(event));
    socket.on('auction.cancelled', (event) => applyIncoming(event));
    socket.on('room.viewers', (event) => applyIncoming(event));
    socket.on('auction.resync', (event) => applyIncoming(event));

    const openSocket = async (): Promise<void> => {
      try {
        const token = getAccessToken() ?? (await refreshAccessToken());
        if (disposed) return;
        if (!token) {
          setStatus('error');
          return;
        }
        socket.connect();
      } catch {
        if (!disposed) setStatus('error');
      }
    };
    void openSocket();

    return () => {
      disposed = true;
      socket.disconnect();
      socket.removeAllListeners();
    };
  }, [auctionId, dispatch, readyForRoom]);

  return { state, status };
}

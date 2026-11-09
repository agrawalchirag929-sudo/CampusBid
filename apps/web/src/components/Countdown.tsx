import { useEffect, useState } from 'react';
import { countdownMilliseconds } from '../realtime/auction-reducer';

interface CountdownProps {
  endsAt: string;
  clockOffsetMs: number;
}

function formatCountdown(milliseconds: number): string {
  const totalSeconds = Math.ceil(milliseconds / 1_000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const clock = [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  return days > 0 ? `${String(days)}d ${clock}` : clock;
}

export function Countdown({ endsAt, clockOffsetMs }: CountdownProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const remainingMs = countdownMilliseconds(endsAt, now, clockOffsetMs);
  return (
    <time
      aria-label={remainingMs === 0 ? 'Auction time ended' : 'Time remaining'}
      className="font-mono text-2xl font-bold tabular-nums"
      dateTime={endsAt}
    >
      {remainingMs === 0 ? 'Ended' : formatCountdown(remainingMs)}
    </time>
  );
}

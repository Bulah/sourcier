import { useCallback, useEffect, useState } from "react";

export const SPEEDS = [0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

/** Delay between two events at speed 1×. */
const STEP_MS = 700;

export interface Replay {
  /** Number of events applied: 0 shows nothing, `total` shows the whole run. */
  cursor: number;
  total: number;
  playing: boolean;
  speed: Speed;
  play: () => void;
  pause: () => void;
  seek: (cursor: number) => void;
  setSpeed: (speed: Speed) => void;
}

export function clampCursor(cursor: number, total: number): number {
  return Math.min(Math.max(Math.round(cursor), 0), total);
}

/** Replay position over an event log. Starts at the end, with the whole run shown. */
export function useReplay(total: number): Replay {
  const [cursor, setCursor] = useState(total);
  const [wantsToPlay, setWantsToPlay] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const playing = wantsToPlay && cursor < total;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setCursor((c) => clampCursor(c + 1, total)), STEP_MS / speed);
    return () => clearInterval(timer);
  }, [playing, speed, total]);

  const play = useCallback(() => {
    // Playing from the end starts the run over.
    setCursor((c) => (c >= total ? 0 : c));
    setWantsToPlay(true);
  }, [total]);

  const pause = useCallback(() => setWantsToPlay(false), []);

  const seek = useCallback(
    (next: number) => {
      setWantsToPlay(false);
      setCursor(clampCursor(next, total));
    },
    [total],
  );

  return { cursor, total, playing, speed, play, pause, seek, setSpeed };
}

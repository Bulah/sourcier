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

/**
 * A replay position is either a number of events, or `null` for "the end".
 * At the end the view follows the log: when a live run receives an event, the
 * cursor moves with it. Seeking to the last event is the same as following.
 */
export type Position = number | null;

export function toPosition(cursor: number, total: number): Position {
  const clamped = clampCursor(cursor, total);
  return clamped >= total ? null : clamped;
}

export function cursorOf(position: Position, total: number): number {
  return position === null ? total : clampCursor(position, total);
}

/** Replay position over an event log that may still be growing. Starts at the end. */
export function useReplay(total: number): Replay {
  const [position, setPosition] = useState<Position>(null);
  const [wantsToPlay, setWantsToPlay] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const cursor = cursorOf(position, total);
  const playing = wantsToPlay && position !== null;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setPosition((p) => (p === null ? null : toPosition(p + 1, total))),
      STEP_MS / speed,
    );
    return () => clearInterval(timer);
  }, [playing, speed, total]);

  const play = useCallback(() => {
    // Playing from the end starts the run over.
    setPosition((p) => (p === null ? 0 : p));
    setWantsToPlay(true);
  }, []);

  const pause = useCallback(() => setWantsToPlay(false), []);

  const seek = useCallback(
    (next: number) => {
      setWantsToPlay(false);
      setPosition(toPosition(next, total));
    },
    [total],
  );

  return { cursor, total, playing, speed, play, pause, seek, setSpeed };
}

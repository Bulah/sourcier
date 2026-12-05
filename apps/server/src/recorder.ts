import { KnownEvent, SCHEMA_VERSION } from "@sourcier/schema";
import type { EventOf, EventType, RunEvent, Snapshot } from "@sourcier/schema";
import type { Store } from "./store.ts";

/** What a subscriber of a run receives, in order. */
export type RunMessage =
  { kind: "snapshot"; id: string; snapshot: Snapshot } | { kind: "event"; event: RunEvent };

type Listener = (message: RunMessage) => void;

/**
 * Fan-out of run messages to live subscribers (SSE connections). Everything
 * here is synchronous, so a subscriber that reads the stored backlog and then
 * subscribes in the same tick misses nothing and sees nothing twice.
 */
export class RunHub {
  private readonly listeners = new Map<string, Set<Listener>>();

  subscribe(runId: string, listener: Listener): () => void {
    const set = this.listeners.get(runId) ?? new Set();
    this.listeners.set(runId, set);
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(runId);
    };
  }

  publish(runId: string, message: RunMessage): void {
    for (const listener of this.listeners.get(runId) ?? []) listener(message);
  }
}

/**
 * Writes the event log of one run. It is the only writer: it numbers the
 * events, stamps them, checks them against the schema, stores them, then
 * tells subscribers. An event that reaches a subscriber is already on disk.
 */
export class RunRecorder {
  private seq: number;
  readonly runId: string;
  private readonly store: Store;
  private readonly hub: RunHub;
  private readonly now: () => Date;

  constructor(runId: string, store: Store, hub: RunHub, now: () => Date = () => new Date()) {
    this.runId = runId;
    this.store = store;
    this.hub = hub;
    this.now = now;
    this.seq = store.lastSeq(runId) + 1;
  }

  timestamp(): string {
    return this.now().toISOString();
  }

  emit<T extends EventType>(type: T, payload: EventOf<T>["payload"]): EventOf<T> {
    const event = KnownEvent.parse({
      v: SCHEMA_VERSION,
      run_id: this.runId,
      seq: this.seq,
      ts: this.timestamp(),
      type,
      payload,
    }) as EventOf<T>;
    this.store.appendEvent(event);
    this.seq += 1;
    this.hub.publish(this.runId, { kind: "event", event });
    return event;
  }

  /** Must be called before the `source.opened` event that references the snapshot. */
  addSnapshot(id: string, snapshot: Snapshot): void {
    this.store.putSnapshot(this.runId, id, snapshot);
    this.hub.publish(this.runId, { kind: "snapshot", id, snapshot });
  }
}

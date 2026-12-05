import { randomBytes } from "node:crypto";
import { runQuestion } from "./agent/run.ts";
import type { Limits } from "./agent/run.ts";
import type { LlmAdapter } from "./llm/adapter.ts";
import type { PageReader } from "./reader/reader.ts";
import { RunHub, RunRecorder } from "./recorder.ts";
import type { SearchProvider } from "./search/search.ts";
import type { Store } from "./store.ts";

export interface RunManagerDeps {
  store: Store;
  hub: RunHub;
  adapter: LlmAdapter;
  search: SearchProvider;
  reader: PageReader;
  limits: Limits;
  describeError?: (error: unknown) => string | undefined;
  now?: () => Date;
}

/** Starts runs, keeps track of the ones in flight, and can abort them. */
export class RunManager {
  private readonly active = new Map<string, { abort: AbortController; done: Promise<void> }>();
  private readonly deps: RunManagerDeps;

  constructor(deps: RunManagerDeps) {
    this.deps = deps;
    // A run with no end in the log was cut off by a crash or a restart. The log
    // is append-only, so it is closed with one more event instead of repaired.
    for (const runId of deps.store.unfinishedRunIds()) {
      new RunRecorder(runId, deps.store, deps.hub, deps.now).emit("run.completed", {
        status: "aborted",
        error: "The server stopped before this run finished.",
      });
    }
  }

  /** Starts a run in the background and returns its id at once. */
  start(question: string): string {
    const { store, hub, adapter, now } = this.deps;
    const runId = `run_${Date.now().toString(36)}${randomBytes(4).toString("hex")}`;
    store.createRun({
      run_id: runId,
      question,
      provider: adapter.provider,
      model: adapter.model,
      created_at: (now?.() ?? new Date()).toISOString(),
    });
    const abort = new AbortController();
    const recorder = new RunRecorder(runId, store, hub, now);
    const done = runQuestion(
      question,
      {
        recorder,
        adapter,
        search: this.deps.search,
        reader: this.deps.reader,
        limits: this.deps.limits,
        ...(this.deps.describeError ? { describeError: this.deps.describeError } : {}),
      },
      abort.signal,
    )
      .catch((error: unknown) => {
        // runQuestion reports its own failures; this is a failure to write the log itself.
        console.error(`Run ${runId} could not be recorded:`, error);
      })
      .finally(() => this.active.delete(runId));
    this.active.set(runId, { abort, done });
    return runId;
  }

  isActive(runId: string): boolean {
    return this.active.has(runId);
  }

  /** Returns `false` if the run is not in flight. */
  abort(runId: string): boolean {
    const run = this.active.get(runId);
    if (!run) return false;
    run.abort.abort(new Error("Aborted by the user"));
    return true;
  }

  /** Resolves when the run has written its last event. For tests and shutdown. */
  async settled(runId: string): Promise<void> {
    await this.active.get(runId)?.done;
  }

  async shutdown(): Promise<void> {
    const runs = [...this.active.values()];
    for (const run of runs) run.abort.abort(new Error("Server shutting down"));
    await Promise.all(runs.map((run) => run.done));
  }
}

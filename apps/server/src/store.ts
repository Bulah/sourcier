import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RUN_FILE_FORMAT, SCHEMA_VERSION } from "@sourcier/schema";
import type { RunEvent, RunFile, Snapshot } from "@sourcier/schema";

export interface RunSummary {
  run_id: string;
  question: string;
  provider: string;
  model: string;
  created_at: string;
  /** `running` until a `run.completed` event is stored. */
  status: "running" | "ok" | "error" | "aborted";
}

/**
 * SQLite persistence. The event table is append-only: there is no update and
 * no delete statement in this file, and none should be added.
 */
export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS runs (
        run_id     TEXT PRIMARY KEY,
        question   TEXT NOT NULL,
        provider   TEXT NOT NULL,
        model      TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        run_id TEXT NOT NULL REFERENCES runs(run_id),
        seq    INTEGER NOT NULL,
        type   TEXT NOT NULL,
        json   TEXT NOT NULL,
        PRIMARY KEY (run_id, seq)
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        run_id      TEXT NOT NULL REFERENCES runs(run_id),
        snapshot_id TEXT NOT NULL,
        json        TEXT NOT NULL,
        PRIMARY KEY (run_id, snapshot_id)
      );
    `);
  }

  createRun(run: Omit<RunSummary, "status">): void {
    this.db
      .prepare(
        "INSERT INTO runs (run_id, question, provider, model, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(run.run_id, run.question, run.provider, run.model, run.created_at);
  }

  /** Fails if `seq` is already taken for this run: the log cannot be rewritten. */
  appendEvent(event: RunEvent): void {
    this.db
      .prepare("INSERT INTO events (run_id, seq, type, json) VALUES (?, ?, ?, ?)")
      .run(event.run_id, event.seq, event.type, JSON.stringify(event));
  }

  putSnapshot(runId: string, snapshotId: string, snapshot: Snapshot): void {
    this.db
      .prepare("INSERT INTO snapshots (run_id, snapshot_id, json) VALUES (?, ?, ?)")
      .run(runId, snapshotId, JSON.stringify(snapshot));
  }

  hasRun(runId: string): boolean {
    return this.db.prepare("SELECT 1 FROM runs WHERE run_id = ?").get(runId) !== undefined;
  }

  /** Events of a run with `seq > afterSeq`, in order. */
  events(runId: string, afterSeq = -1): RunEvent[] {
    const rows = this.db
      .prepare("SELECT json FROM events WHERE run_id = ? AND seq > ? ORDER BY seq")
      .all(runId, afterSeq);
    return rows.map((row) => JSON.parse(String(row.json)) as RunEvent);
  }

  snapshots(runId: string): Record<string, Snapshot> {
    const rows = this.db
      .prepare("SELECT snapshot_id, json FROM snapshots WHERE run_id = ? ORDER BY rowid")
      .all(runId);
    return Object.fromEntries(
      rows.map((row) => [String(row.snapshot_id), JSON.parse(String(row.json)) as Snapshot]),
    );
  }

  /** The run as an exportable file, or `undefined` if it does not exist. */
  runFile(runId: string): RunFile | undefined {
    if (!this.hasRun(runId)) return undefined;
    return {
      format: RUN_FILE_FORMAT,
      v: SCHEMA_VERSION,
      events: this.events(runId),
      snapshots: this.snapshots(runId),
    };
  }

  /** Most recent first. */
  listRuns(limit = 50): RunSummary[] {
    const rows = this.db
      .prepare(
        `SELECT r.run_id, r.question, r.provider, r.model, r.created_at,
                (SELECT json FROM events e
                  WHERE e.run_id = r.run_id AND e.type = 'run.completed') AS completed
           FROM runs r ORDER BY r.created_at DESC, r.rowid DESC LIMIT ?`,
      )
      .all(limit);
    return rows.map((row) => {
      const completed = row.completed
        ? (JSON.parse(String(row.completed)) as { payload: { status: RunSummary["status"] } })
        : undefined;
      return {
        run_id: String(row.run_id),
        question: String(row.question),
        provider: String(row.provider),
        model: String(row.model),
        created_at: String(row.created_at),
        status: completed?.payload.status ?? "running",
      };
    });
  }

  /** Runs with no `run.completed` event: still going, or cut off by a crash. */
  unfinishedRunIds(): string[] {
    return this.listRuns(10_000)
      .filter((run) => run.status === "running")
      .map((run) => run.run_id);
  }

  lastSeq(runId: string): number {
    const row = this.db.prepare("SELECT MAX(seq) AS seq FROM events WHERE run_id = ?").get(runId);
    return typeof row?.seq === "number" ? row.seq : -1;
  }

  close(): void {
    this.db.close();
  }
}

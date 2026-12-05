import { useEffect, useState } from "react";
import { RUN_FILE_FORMAT, RunEventSchema, SCHEMA_VERSION, Snapshot } from "@sourcier/schema";
import type { RunFile } from "@sourcier/schema";

// The server is optional. The published demo is a static page with no server
// behind it; every path here is relative so the same build works in both cases.
const API = "api";

export interface ServerInfo {
  provider: string;
  model: string;
}

export interface RunSummary {
  run_id: string;
  question: string;
  created_at: string;
  status: "running" | "ok" | "error" | "aborted";
}

async function getJson(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${API}/${path}`, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body
        ? String((body as { error: unknown }).error)
        : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return body;
}

/** Resolves to `null` when there is no Sourcier server behind this page. */
export async function findServer(): Promise<ServerInfo | null> {
  try {
    const body = (await getJson("health")) as Partial<ServerInfo> & { ok?: boolean };
    if (body?.ok !== true || typeof body.provider !== "string" || typeof body.model !== "string") {
      return null;
    }
    return { provider: body.provider, model: body.model };
  } catch {
    return null;
  }
}

export async function listRuns(): Promise<RunSummary[]> {
  const body = (await getJson("runs")) as { runs?: RunSummary[] };
  return Array.isArray(body.runs) ? body.runs : [];
}

export async function startRun(question: string): Promise<string> {
  const body = (await getJson("runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question }),
  })) as { run_id: string };
  return body.run_id;
}

export async function abortRun(runId: string): Promise<void> {
  await getJson(`runs/${runId}/abort`, { method: "POST" });
}

export const exportUrl = (runId: string) => `${API}/runs/${runId}/export`;

export type LiveState =
  /** Waiting for the stream, or reconnecting to it. */
  | "connecting"
  | "streaming"
  /** The server closed the stream after the last event of the run. */
  | "ended"
  | "lost";

const emptyRun: RunFile = { format: RUN_FILE_FORMAT, v: SCHEMA_VERSION, events: [], snapshots: {} };

/**
 * Appends an event to a run if it is the next one. The stream resumes from the
 * last event received after a reconnection, so repeats are not expected; the
 * check keeps the log gapless and duplicate-free whatever the transport does.
 */
export function appendEvent(run: RunFile, data: unknown): RunFile {
  const parsed = RunEventSchema.safeParse(data);
  if (!parsed.success || parsed.data.seq !== run.events.length) return run;
  return { ...run, events: [...run.events, parsed.data] };
}

export function addSnapshot(run: RunFile, data: unknown): RunFile {
  if (typeof data !== "object" || data === null) return run;
  const { id, snapshot } = data as { id?: unknown; snapshot?: unknown };
  const parsed = Snapshot.safeParse(snapshot);
  if (typeof id !== "string" || !parsed.success) return run;
  return { ...run, snapshots: { ...run.snapshots, [id]: parsed.data } };
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * Follows a run on the server. The stream carries exactly what a run file
 * holds, events and snapshots, so what comes out is a run file that grows.
 */
export function useLiveRun(runId: string): { run: RunFile; state: LiveState } {
  const [run, setRun] = useState<RunFile>(emptyRun);
  const [state, setState] = useState<LiveState>("connecting");

  useEffect(() => {
    const source = new EventSource(`${API}/runs/${runId}/events`);
    source.onopen = () => setState("streaming");
    source.onmessage = (message) => setRun((current) => appendEvent(current, parse(message.data)));
    source.addEventListener("snapshot", (message) =>
      setRun((current) => addSnapshot(current, parse((message as MessageEvent<string>).data))),
    );
    source.addEventListener("end", () => {
      source.close();
      setState("ended");
    });
    // The browser reconnects by itself and resumes after the last event id.
    source.onerror = () =>
      setState(source.readyState === EventSource.CLOSED ? "lost" : "connecting");
    return () => source.close();
  }, [runId]);

  return { run, state };
}

import { loadRun } from "@sourcier/schema";
import type { RunError, RunFile } from "@sourcier/schema";

export type LoadResult =
  | { ok: true; run: RunFile }
  | { ok: false; reason: "json"; message: string }
  | { ok: false; reason: "invalid"; errors: RunError[] };

/** Turns the text of a file into a run, or says why it cannot be one. */
export function loadRunText(text: string): LoadResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { ok: false, reason: "json", message: error instanceof Error ? error.message : "" };
  }
  const result = loadRun(json);
  return result.ok ? result : { ok: false, reason: "invalid", errors: result.errors };
}

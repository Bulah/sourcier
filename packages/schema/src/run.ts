import { ID_PREFIX, RunFile, isKnownEvent } from "./events.ts";
import type { IdKind, LinkRelation } from "./events.ts";
import type { RunError, RunErrorCode } from "./errors.ts";

export type ParseResult = { ok: true; run: RunFile } | { ok: false; errors: RunError[] };

/**
 * Validates the shape of a run file. It does not check the invariants that
 * span several events: use `validateRun` for those.
 */
export function parseRun(json: unknown): ParseResult {
  const result = RunFile.safeParse(json);
  if (result.success) return { ok: true, run: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => {
      const path = issue.path.map(String).join(".");
      return {
        code: "file.malformed",
        message: path ? `${path}: ${issue.message}` : issue.message,
        path,
      };
    }),
  };
}

type NodeKind = Exclude<IdKind, "run" | "link">;

/** Which (from, to) kinds each relation may join. See docs/event-schema.md. */
const LINK_ENDPOINTS: Record<LinkRelation, ReadonlyArray<readonly [NodeKind, NodeKind]>> = {
  derived_from: [
    ["query", "question"],
    ["query", "query"],
    ["source", "query"],
    ["passage", "source"],
  ],
  supports: [["passage", "claim"]],
  contradicts: [["passage", "claim"]],
};

/**
 * Checks the invariants of a parsed run and returns every violation found.
 * An empty list means the run is valid. Events of unknown type only take part
 * in the envelope checks (seq, run_id, position).
 */
export function validateRun(run: RunFile): RunError[] {
  const errors: RunError[] = [];
  const seen = new Map<string, IdKind>();
  const snapshotOfSource = new Map<string, string>();
  const first = run.events[0];
  const runId = first?.run_id;

  if (first === undefined) {
    errors.push({ code: "run.started_not_first", message: "The run has no events." });
  }

  run.events.forEach((event, position) => {
    const seq = event.seq;
    const fail = (code: RunErrorCode, message: string) => errors.push({ code, message, seq });

    /** Registers an identifier introduced by this event. */
    const define = (id: string, kind: IdKind) => {
      if (seen.has(id)) fail("id.duplicate", `${event.type} introduces "${id}" a second time.`);
      else seen.set(id, kind);
    };
    /** Checks that an identifier was introduced by an earlier event, with the right kind. */
    const refer = (id: string, kind: IdKind): boolean => {
      if (seen.get(id) === kind) return true;
      fail("ref.unknown", `${event.type} references ${kind} "${id}" before it appeared.`);
      return false;
    };

    // Compared with the previous event, so that one gap is reported once.
    const expectedSeq = position === 0 ? 0 : (run.events[position - 1]?.seq ?? 0) + 1;
    if (seq !== expectedSeq) {
      fail("seq.not_contiguous", `Expected seq ${expectedSeq}, found ${seq}.`);
    }
    if (event.run_id !== runId) {
      fail("run.id_mismatch", `Event belongs to "${event.run_id}", the run is "${runId}".`);
    }
    if ((event.type === "run.started") !== (position === 0)) {
      fail(
        "run.started_not_first",
        position === 0
          ? `The first event is ${event.type}, not run.started.`
          : "run.started appears after the first event.",
      );
    }
    if (event.type === "run.completed" && position !== run.events.length - 1) {
      fail("run.completed_not_last", "run.completed is followed by other events.");
    }

    if (!isKnownEvent(event)) return;

    switch (event.type) {
      case "run.started":
        define(event.payload.question_id, "question");
        break;

      case "query.issued":
        define(event.payload.query_id, "query");
        break;

      case "source.listed":
        define(event.payload.source_id, "source");
        break;

      case "source.opened": {
        const { source_id, snapshot_id, content_hash, char_count } = event.payload;
        if (seen.get(source_id) !== "source") {
          fail("source.not_listed", `source.opened targets "${source_id}", which was not listed.`);
        }
        define(snapshot_id, "snapshot");
        snapshotOfSource.set(source_id, snapshot_id);
        const snapshot = run.snapshots[snapshot_id];
        if (snapshot === undefined) {
          fail("snapshot.missing", `Snapshot "${snapshot_id}" is not in the file.`);
        } else if (snapshot.source_id !== source_id) {
          fail(
            "snapshot.missing",
            `Snapshot "${snapshot_id}" belongs to "${snapshot.source_id}", not "${source_id}".`,
          );
        } else if (snapshot.content_hash !== content_hash) {
          fail("snapshot.mismatch", `content_hash differs from snapshot "${snapshot_id}".`);
        } else if (snapshot.text.length !== char_count) {
          fail(
            "snapshot.mismatch",
            `char_count is ${char_count}, snapshot "${snapshot_id}" has ${snapshot.text.length} characters.`,
          );
        }
        break;
      }

      case "source.failed":
        if (seen.get(event.payload.source_id) !== "source") {
          fail(
            "source.not_listed",
            `source.failed targets "${event.payload.source_id}", which was not listed.`,
          );
        }
        break;

      case "passage.retained": {
        const { passage_id, source_id, snapshot_id, start, end, text } = event.payload;
        define(passage_id, "passage");
        const sourceKnown = refer(source_id, "source");
        const snapshotKnown = refer(snapshot_id, "snapshot");
        if (!sourceKnown || !snapshotKnown) break;
        if (snapshotOfSource.get(source_id) !== snapshot_id) {
          fail(
            "passage.snapshot_mismatch",
            `Snapshot "${snapshot_id}" is not the one opened for "${source_id}".`,
          );
          break;
        }
        const snapshot = run.snapshots[snapshot_id];
        if (snapshot === undefined) break; // already reported by source.opened
        if (start >= end || end > snapshot.text.length) {
          fail(
            "passage.range_invalid",
            `Range [${start}, ${end}) does not fit snapshot "${snapshot_id}" (${snapshot.text.length} characters).`,
          );
        } else if (snapshot.text.slice(start, end) !== text) {
          fail(
            "passage.text_mismatch",
            `Passage "${passage_id}" does not match snapshot "${snapshot_id}" at [${start}, ${end}).`,
          );
        }
        break;
      }

      case "claim.emitted":
        define(event.payload.claim_id, "claim");
        break;

      case "link.created": {
        const { link_id, from, to, relation } = event.payload;
        define(link_id, "link");
        const fromKind = seen.get(from);
        const toKind = seen.get(to);
        for (const [end, kind] of [
          [from, fromKind],
          [to, toKind],
        ] as const) {
          if (kind === undefined) {
            fail("ref.unknown", `link.created references "${end}" before it appeared.`);
          }
        }
        if (fromKind === undefined || toKind === undefined) break;
        const allowed = LINK_ENDPOINTS[relation].some(([a, b]) => a === fromKind && b === toKind);
        if (!allowed) {
          fail(
            "link.invalid_endpoints",
            `A ${relation} link cannot go from a ${fromKind} to a ${toKind}.`,
          );
        }
        break;
      }

      case "run.completed":
        break;
    }
  });

  return errors;
}

/** Parses then validates: the one call a client needs before trusting a file. */
export function loadRun(json: unknown): ParseResult {
  const parsed = parseRun(json);
  if (!parsed.ok) return parsed;
  const errors = validateRun(parsed.run);
  return errors.length === 0 ? parsed : { ok: false, errors };
}

/** Kind of thing an identifier names, read from its prefix. */
export function kindOfId(id: string): IdKind | undefined {
  // Longest prefix first: "qst_" and "q_" must not be confused.
  const kinds = (Object.keys(ID_PREFIX) as IdKind[]).sort(
    (a, b) => ID_PREFIX[b].length - ID_PREFIX[a].length,
  );
  return kinds.find((kind) => id.startsWith(ID_PREFIX[kind]));
}

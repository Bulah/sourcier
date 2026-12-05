/** Every way a run can be rejected. Codes are stable; messages are for humans. */
export type RunErrorCode =
  /** The file is not a well-formed `sourcier.run` document. */
  | "file.malformed"
  /** Invariant 1: `seq` starts at 0 and increases by 1. */
  | "seq.not_contiguous"
  /** Invariant 2: the first event is `run.started`, and there is only one. */
  | "run.started_not_first"
  /** Invariant 2: `run.completed`, when present, is the last event. */
  | "run.completed_not_last"
  /** Every event of a run carries the same `run_id`. */
  | "run.id_mismatch"
  /** Invariant 3: an event only references identifiers that already appeared. */
  | "ref.unknown"
  /** An identifier is introduced twice (e.g. a source listed twice). */
  | "id.duplicate"
  /** A link joins two things its relation cannot join. */
  | "link.invalid_endpoints"
  /** Invariant 5: `source.opened` / `source.failed` target a listed source. */
  | "source.not_listed"
  /** `source.opened` points to a snapshot the file does not contain, or to another source's. */
  | "snapshot.missing"
  /** `source.opened` disagrees with its snapshot (hash or length). */
  | "snapshot.mismatch"
  /** A passage range is empty, reversed or outside its snapshot. */
  | "passage.range_invalid"
  /** A passage names a snapshot that is not the one opened for its source. */
  | "passage.snapshot_mismatch"
  /** Invariant 4: `text === snapshot.text.slice(start, end)`. */
  | "passage.text_mismatch";

export interface RunError {
  code: RunErrorCode;
  message: string;
  /** `seq` of the offending event, when the error is tied to one. */
  seq?: number;
  /** Location in the JSON document, for `file.malformed`. */
  path?: string;
}

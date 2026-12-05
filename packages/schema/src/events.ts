import { z } from "zod";

/** Version of the event schema described in docs/event-schema.md. */
export const SCHEMA_VERSION = 1;

/** Identifier prefixes, by kind of thing identified. Ids are otherwise opaque. */
export const ID_PREFIX = {
  run: "run_",
  question: "qst_",
  query: "q_",
  source: "src_",
  snapshot: "snap_",
  passage: "p_",
  claim: "c_",
  link: "l_",
} as const;

export type IdKind = keyof typeof ID_PREFIX;

const id = (kind: IdKind) =>
  z
    .string()
    .startsWith(ID_PREFIX[kind])
    .min(ID_PREFIX[kind].length + 1);

const anyId = z.string().min(1);
const timestamp = z.iso.datetime(); // ISO 8601, UTC ("Z")
const offset = z.number().int().nonnegative();

const envelopeBase = z.object({
  v: z.literal(SCHEMA_VERSION),
  run_id: id("run"),
  seq: z.number().int().nonnegative(),
  ts: timestamp,
});

const event = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  envelopeBase.extend({ type: z.literal(type), payload });

// --- Nodes -----------------------------------------------------------------

export const RunStartedEvent = event(
  "run.started",
  z.object({
    question_id: id("question"),
    question: z.string(),
    provider: z.string(),
    model: z.string(),
  }),
);

export const QueryIssuedEvent = event(
  "query.issued",
  z.object({ query_id: id("query"), text: z.string() }),
);

/** Emitted once per source: the same normalised URL keeps the same source_id. */
export const SourceListedEvent = event(
  "source.listed",
  z.object({
    source_id: id("source"),
    url: z.string(),
    title: z.string(),
    snippet: z.string(),
  }),
);

export const SourceOpenedEvent = event(
  "source.opened",
  z.object({
    source_id: id("source"),
    snapshot_id: id("snapshot"),
    /** sha256 of the snapshot text, lowercase hex. */
    content_hash: z.string(),
    fetched_at: timestamp,
    http_status: z.number().int(),
    char_count: offset,
  }),
);

/** A read was attempted and failed. */
export const SourceFailedEvent = event(
  "source.failed",
  z.object({ source_id: id("source"), reason: z.string() }),
);

export const PassageRetainedEvent = event(
  "passage.retained",
  z.object({
    passage_id: id("passage"),
    source_id: id("source"),
    snapshot_id: id("snapshot"),
    /** Character offsets into the snapshot text; `end` is exclusive. */
    start: offset,
    end: offset,
    text: z.string(),
  }),
);

export const ClaimEmittedEvent = event(
  "claim.emitted",
  z.object({
    claim_id: id("claim"),
    /** Rank of the sentence in the answer, starting at 0. */
    index: offset,
    text: z.string(),
  }),
);

// --- Edges -----------------------------------------------------------------

export const LinkRelation = z.enum(["derived_from", "supports", "contradicts"]);
export type LinkRelation = z.infer<typeof LinkRelation>;

/** `verifier` is reserved for V2: no v1 producer emits it. */
export const LinkOrigin = z.enum(["pipeline", "model", "verifier"]);
export type LinkOrigin = z.infer<typeof LinkOrigin>;

export const LinkCreatedEvent = event(
  "link.created",
  z.object({
    link_id: id("link"),
    from: anyId,
    to: anyId,
    relation: LinkRelation,
    origin: LinkOrigin,
    meta: z.object({ rank: z.number().int().positive().optional() }).optional(),
  }),
);

// --- End of run --------------------------------------------------------------

export const RunCompletedEvent = event(
  "run.completed",
  z.object({
    status: z.enum(["ok", "error", "aborted"]),
    usage: z.object({ input_tokens: offset, output_tokens: offset }).optional(),
    error: z.string().optional(),
  }),
);

// --- Unions ------------------------------------------------------------------

export const KnownEvent = z.discriminatedUnion("type", [
  RunStartedEvent,
  QueryIssuedEvent,
  SourceListedEvent,
  SourceOpenedEvent,
  SourceFailedEvent,
  PassageRetainedEvent,
  ClaimEmittedEvent,
  LinkCreatedEvent,
  RunCompletedEvent,
]);
export type KnownEvent = z.infer<typeof KnownEvent>;
export type EventType = KnownEvent["type"];

export const EVENT_TYPES = [
  "run.started",
  "query.issued",
  "source.listed",
  "source.opened",
  "source.failed",
  "passage.retained",
  "claim.emitted",
  "link.created",
  "run.completed",
] as const satisfies readonly EventType[];

/**
 * An event whose type this version of the schema does not know. Clients keep
 * it in the log and skip it rather than fail (invariant 6).
 */
export const UnknownEvent = envelopeBase.extend({ type: z.string().min(1), payload: z.unknown() });
export type UnknownEvent = z.infer<typeof UnknownEvent>;

export type RunEvent = KnownEvent | UnknownEvent;

export type EventOf<T extends EventType> = Extract<KnownEvent, { type: T }>;

const knownTypes: ReadonlySet<string> = new Set(EVENT_TYPES);

export function isKnownEvent(event: RunEvent): event is KnownEvent {
  return knownTypes.has(event.type);
}

/** Schema for one event of the log: strict for known types, lenient for the others. */
export const RunEventSchema: z.ZodType<RunEvent> = UnknownEvent.transform((value, ctx) => {
  if (!knownTypes.has(value.type)) return value;
  const parsed = KnownEvent.safeParse(value);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) {
    ctx.addIssue({ code: "custom", message: issue.message, path: [...issue.path] });
  }
  return z.NEVER;
});

// --- Run file ----------------------------------------------------------------

export const Snapshot = z.object({
  source_id: id("source"),
  url: z.string(),
  title: z.string(),
  fetched_at: timestamp,
  content_hash: z.string(),
  text: z.string(),
});
export type Snapshot = z.infer<typeof Snapshot>;

export const RUN_FILE_FORMAT = "sourcier.run";

export const RunFile = z.object({
  format: z.literal(RUN_FILE_FORMAT),
  v: z.literal(SCHEMA_VERSION),
  events: z.array(RunEventSchema),
  snapshots: z.record(id("snapshot"), Snapshot),
});
export type RunFile = z.infer<typeof RunFile>;

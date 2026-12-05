# Event schema (v1)

A Sourcier run is an append-only log of events. This document is the contract between whatever
produces a run and whatever displays it. The reference implementation is `packages/schema`: Zod
schemas, `parseRun`, `validateRun` and the `reduce` function that turns events into a graph.

## Envelope

Every event has the same envelope.

```ts
interface Envelope<T extends string, P> {
  v: 1; // schema version
  run_id: string;
  seq: number; // integer, starts at 0, strictly increasing, no gap
  ts: string; // ISO 8601, UTC
  type: T;
  payload: P;
}
```

Identifiers are opaque strings with a prefix that says what they name:

| Prefix  | Names                  |
| ------- | ---------------------- |
| `run_`  | a run                  |
| `qst_`  | the question           |
| `q_`    | a search query         |
| `src_`  | a source               |
| `snap_` | a snapshot of a source |
| `p_`    | a passage              |
| `c_`    | a claim                |
| `l_`    | a link                 |

## Node events

```ts
"run.started"      { question_id, question: string, provider: string, model: string }

"query.issued"     { query_id, text: string }

"source.listed"    { source_id, url: string, title: string, snippet: string }
                   // emitted once per source: the same normalised URL keeps the same source_id

"source.opened"    { source_id, snapshot_id, content_hash: string,   // sha256 of the text
                     fetched_at: string, http_status: number, char_count: number }

"source.failed"    { source_id, reason: string }    // a read was attempted and failed

"passage.retained" { passage_id, source_id, snapshot_id,
                     start: number, end: number,    // characters, end excluded
                     text: string }

"claim.emitted"    { claim_id, index: number, text: string }
                   // index = rank of the sentence in the answer, from 0
```

A claim is one sentence of the answer.

A source has three states, and a client must show them apart:

| State  | Meaning                                              | Set by          |
| ------ | ---------------------------------------------------- | --------------- |
| listed | It appeared in search results. Nobody read it.       | `source.listed` |
| opened | It was read, and the text read is kept as a snapshot | `source.opened` |
| failed | A read was attempted and failed                      | `source.failed` |

## Link events

Every relation of the graph goes through one event type.

```ts
"link.created" { link_id, from: Id, to: Id,
                 relation: "derived_from" | "supports" | "contradicts",
                 origin: "pipeline" | "model" | "verifier",
                 meta?: { rank?: number } }
```

| Relation       | `from` → `to`                                                              | `origin` in v1 producers |
| -------------- | -------------------------------------------------------------------------- | ------------------------ |
| `derived_from` | query → question, query → previous query, source → query, passage → source | `pipeline`               |
| `supports`     | passage → claim                                                            | `model`                  |
| `contradicts`  | passage → claim                                                            | `model`                  |

`origin` says who vouches for the link. `pipeline` links are facts recorded by the application.
`model` links are declared by the model about its own answer: nothing has checked them, and a
client must never present them as verified. `verifier` is reserved for a later version.

`meta.rank` carries the rank of a source in the results of a query, starting at 1. A source listed
by several queries has one `source.listed` event and one `derived_from` link per query.

## End of run

```ts
"run.completed" { status: "ok" | "error" | "aborted",
                  usage?: { input_tokens: number, output_tokens: number },
                  error?: string }
```

## Invariants

1. `seq` starts at 0 and increases by 1 with each event.
2. The first event is `run.started`. `run.completed`, if present, is the last one.
3. An event only references identifiers that already appeared, so the graph can be built as the
   events arrive.
4. For every passage: `text === snapshot.text.slice(start, end)`. Offsets always point into the
   snapshot recorded at read time, never into the live page.
5. `source.opened` and `source.failed` target a source that was already listed.
6. A client ignores an event type it does not know instead of failing.

`validateRun` checks invariants 1 to 5 and returns every violation with a stable code:

| Code                        | Meaning                                                                    |
| --------------------------- | -------------------------------------------------------------------------- |
| `seq.not_contiguous`        | Invariant 1                                                                |
| `run.started_not_first`     | Invariant 2: the log does not open with its only `run.started`             |
| `run.completed_not_last`    | Invariant 2: something follows `run.completed`                             |
| `ref.unknown`               | Invariant 3                                                                |
| `passage.text_mismatch`     | Invariant 4                                                                |
| `source.not_listed`         | Invariant 5                                                                |
| `run.id_mismatch`           | An event carries another `run_id` than the first event                     |
| `id.duplicate`              | An identifier is introduced twice, e.g. a source listed twice              |
| `link.invalid_endpoints`    | A link joins two kinds its relation cannot join (see the table above)      |
| `snapshot.missing`          | `source.opened` names a snapshot absent from the file, or another source's |
| `snapshot.mismatch`         | `content_hash` or `char_count` disagree with the snapshot                  |
| `passage.range_invalid`     | A passage range is empty, reversed or outside its snapshot                 |
| `passage.snapshot_mismatch` | A passage names a snapshot that is not the one opened for its source       |
| `file.malformed`            | Returned by `parseRun`: the document is not shaped like a run file         |

Invariant 6 is a rule for clients. `parseRun` keeps events of unknown type in the log, validating
only their envelope, and `reduce` skips them.

## Run file

A run is exported as one JSON document: the events, and the snapshots they point to.

```jsonc
{
  "format": "sourcier.run",
  "v": 1,
  "events": [/* envelopes, in seq order */],
  "snapshots": {
    "snap_…": {
      "source_id": "src_…",
      "url": "…",
      "title": "…",
      "fetched_at": "…",
      "content_hash": "…",
      "text": "…",
    },
  },
}
```

Note that a run file holds the full text of every page that was opened. Sharing one publicly
republishes that text; a reduced export is an open question for milestone 2.

## Live transport

The server streams a run as Server-Sent Events at `GET /api/runs/{run_id}/events`. The stream
carries exactly what a run file holds, in two kinds of message:

| SSE message       | `id`  | `data`                                  |
| ----------------- | ----- | --------------------------------------- |
| unnamed           | `seq` | one event envelope                      |
| `event: snapshot` | none  | `{ "id": "snap_…", "snapshot": { … } }` |
| `event: end`      | none  | `{}`, then the server closes the stream |

A snapshot is always sent before the `source.opened` event that refers to it. Events are sent in
`seq` order, stored ones first. A client that reconnects with `Last-Event-ID` receives the events
after that `seq`. A client builds a run file by appending what it receives, and `GET
/api/runs/{run_id}/export` returns the same file.

## Compatibility

Adding an event type is a compatible change, thanks to invariant 6. Adding an optional field to a
payload is compatible too: parsers drop fields they do not know. Changing or removing an existing
field is not, and requires a new value of `v`.

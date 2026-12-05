# Architecture

## Principles

These hold for every part of the project.

1. **Honesty.** The interface shows what the model searched for and read, not its internal
   reasoning, and says so in a notice that is always visible.
2. **No implied verification.** In the MVP a "supports" link is declared by the model itself. The
   interface never presents it as verified.
3. **The event log is the only source of truth.** It is append-only. The interface replays it and
   has no other data channel.
4. **Offsets point into the snapshot.** A passage is a range of characters in the text recorded
   when the page was read, never in the live page.
5. **"Seen" is not "read".** A source that appeared in search results is not a source that was
   opened. Both states are visible.
6. **Provider independence.** Nothing in the schema or the interface depends on a given LLM
   provider. The adapter is the only place that knows one.

## Components

| Component         | Role                                                                    | Milestone |
| ----------------- | ----------------------------------------------------------------------- | --------- |
| `packages/schema` | Zod schemas of the events, run validation, events-to-graph reducer      | 1         |
| `apps/viewer`     | React interface: graph, answer panel, source inspector, replay of a run | 1         |
| `fixtures/`       | Hand-written runs, used as tests and as the demo                        | 1         |
| `apps/server`     | Orchestrator: agent loop, `search` and `open_page` tools, SSE, SQLite   | 2         |
| LLM adapter       | Minimal interface: streaming, tool calls, structured output             | 2         |
| SearXNG           | Search service, started by Docker Compose                               | 2         |

The viewer of milestone 1 and the viewer of milestone 2 are the same code. In milestone 1 it reads
a file; in milestone 2 it also reads an SSE stream that carries the same events.

## The server (milestone 2)

`apps/server` is a local Node process bound to the loopback interface. It answers only requests
whose `Host` and `Origin` are local, since it spends the user's API credits and reads the web on
request.

| Module             | Role                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| `recorder.ts`      | The only writer of the event log: numbers, validates, stores, then publishes           |
| `store.ts`         | SQLite (Node's built-in `node:sqlite`). Insert-only for events                         |
| `agent/run.ts`     | The research loop and its four tools                                                   |
| `llm/adapter.ts`   | The provider-neutral interface: a conversation that takes input and returns tool calls |
| `llm/anthropic.ts` | The Anthropic implementation, and the only file that imports the SDK                   |
| `search/search.ts` | SearXNG client                                                                         |
| `reader/`          | Page fetching with address checks, and HTML-to-text extraction                         |
| `http/server.ts`   | REST routes, the SSE stream, static files of the built viewer                          |
| `demo/world.ts`    | Offline stand-ins for model, search and web, built from a run file                     |

### How the model cites

The model works with four tools:

| Tool             | Effect on the log                                                            |
| ---------------- | ---------------------------------------------------------------------------- |
| `search`         | `query.issued`, then `source.listed` for new sources and one link per result |
| `open_page`      | The snapshot is stored, then `source.opened`; or `source.failed`             |
| `retain_passage` | `passage.retained` and its link to the source                                |
| `submit_answer`  | `claim.emitted` for each sentence, with its `supports` / `contradicts` links |

To retain a passage the model sends a source id and a quote. The server looks the quote up in the
snapshot: exactly, or ignoring whitespace layout and typographic variants (curly quotes, dashes).
A quote that is absent or that occurs twice is refused and the model is told why. The passage
recorded is always the snapshot's own characters at the range found, so `text ===
snapshot.text.slice(start, end)` holds by construction, whatever the model typed.

This guarantees that a passage exists in the page as read. It does not check that the passage
supports the sentence it is attached to: that link stays `origin: "model"`.

The answer is submitted whole. If it cites a passage id that does not exist, nothing is recorded
and the model is asked to correct it.

### Limits and endings

A run has caps on model turns, searches and pages opened. Whatever happens, including a refusal, a
provider error, an abort or a server restart, the log ends with `run.completed`, with status
`error` or `aborted` and a reason.

### Page reading

Only `http(s)` URLs that resolve to public addresses are fetched, each redirect is checked again,
and responses are capped at 5 MB. Page text given to the model is marked as untrusted content.
Pages that need JavaScript to render, PDFs and other non-text formats are reported as failed reads.

### What has been run, and what has not

Every part is exercised by tests through stand-ins: the research loop, the tools, the store, the
HTTP API and the stream. `pnpm dev:demo` runs the same code in the browser with the scripted
model. The Anthropic adapter type-checks against the SDK, and the SearXNG client follows its
documented JSON API, but neither had been run against the real service when this was written.

## Data flow

```
events (run file, or SSE stream)
   │  parseRun + validateRun        packages/schema
   ▼
RunFile ──► buildGraph(events, cursor) = events.slice(0, cursor).reduce(reduce)
                     │
                     ▼
              Graph { nodes, edges, status }
                     │
        ┌────────────┼──────────────┐
        ▼            ▼              ▼
   graph view   answer panel   source inspector ◄── snapshots (text as read)
```

`reduce(graph, event)` is a pure function. The replay position is a single number, the count of
events applied, and the whole screen is a function of the run and that number. Stepping backwards
is replaying a shorter prefix; there is no undo logic.

## The viewer

- **Layout** (`src/graph/layout.ts`). One column per kind of node, in the order of the evidence
  path: question, queries, sources, passages, answer. Nodes stack in order of appearance. A node's
  position depends only on the nodes of its kind that came before it, so nothing moves while the
  graph grows, whether during a replay or, later, a live run.
- **Selection** (`src/model/selection.ts`). Selecting a sentence highlights it, the passages it
  cites and their sources, and opens the source of the first passage. When a sentence cites
  several sources the inspector lists them, with the relation the model declared for each.
- **Inspector** (`src/components/SourceInspector.tsx`). Shows the snapshot text, with every
  retained passage marked and the selected ones emphasised and scrolled into view. A source that
  was only listed shows its search snippet and says it was never opened.
- **"No source cited".** A sentence gets this label once it can no longer receive links, that is
  when the next sentence has been emitted or the run has ended. Before that the label would be
  premature, since links follow their sentence in the log.
- **Text** (`src/i18n/strings.ts`). All interface text, in English and French.

### What the drawing means

| Element  | State or kind                 | Drawing                                                 |
| -------- | ----------------------------- | ------------------------------------------------------- |
| Source   | listed only                   | hollow card, dashed outline, "Listed only"              |
| Source   | opened                        | solid card, "Opened"                                    |
| Source   | failed                        | dashed red outline, struck-through title, "Read failed" |
| Sentence | cites at least one passage    | solid card, passage count                               |
| Sentence | cites nothing                 | dashed outline, "No source cited"                       |
| Link     | `derived_from`, from pipeline | thin grey line                                          |
| Link     | `supports`, from model        | dashed green line                                       |
| Link     | `contradicts`, from model     | dotted red line, always labelled                        |

A link whose origin is `model` is never drawn solid. A solid coloured line is reserved for the
`verifier` origin of V2. No state relies on colour alone: each also has a label or a line pattern.

## Deployment

The viewer builds to static files with a relative base path, so it can be served from any
directory. `.github/workflows/pages.yml` builds it and publishes it to GitHub Pages on every push
to `main`. The demo run is bundled; the published page makes no network call of its own.

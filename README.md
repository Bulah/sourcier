# Sourcier

An evidence board for LLM answers. While a model researches a question, Sourcier draws what
happened as a graph: the question, the queries it ran, the sources it saw and the ones it opened,
the passages it kept, and the sentences of its answer. Click a sentence and the source opens with
the exact passage highlighted.

![The Sourcier viewer: a sentence of the answer is selected, its passage is highlighted in the graph and in the text of the source](docs/screenshot.png)

**[Live demo](https://bulah.github.io/sourcier/)**: the viewer replaying a hand-written run, with no API key.

## The problem

Assistants show their sources, and almost nobody checks them: clicking through, reading and
cross-checking costs too much effort. Sourcier makes that path visible and nearly free to walk.

## What Sourcier does not claim

> Sourcier shows what the model searched for and read, not its internal reasoning. Links between a
> sentence and a passage are declared by the model itself and have not been independently checked.

This notice is always on screen in the viewer. In practice:

- A "supports" or "contradicts" link is the model's own statement. It is drawn dashed. A solid
  coloured line is reserved for links checked by a second pass, which does not exist yet.
- A source that only appeared in search results is shown differently from one that was opened.
- A highlighted passage is a range of characters in the text recorded when the page was read, not
  in the live page, which may have changed since.
- A sentence with no cited passage is labelled "No source cited".

## Quick start

Requires Node 24 or later and pnpm 12 (`corepack enable` provides it).

```sh
git clone https://github.com/Bulah/sourcier.git
cd sourcier
pnpm install
pnpm dev
```

Open the address Vite prints. The demo run loads by itself: no API key, no network call. To look
at another run, drop a `.json` run file on the page, for instance one from
[`fixtures/valid/`](fixtures/valid/).

Other commands:

| Command                | What it does                                         |
| ---------------------- | ---------------------------------------------------- |
| `pnpm test`            | Runs the tests of the schema and of the viewer       |
| `pnpm check`           | Lint, formatting, types, tests and build, as CI does |
| `pnpm validate <file>` | Checks one or more run files and lists what is wrong |
| `pnpm build`           | Builds the static viewer into `apps/viewer/dist`     |

## How it fits together

A run is an append-only log of events. The log is the only source of truth: the viewer replays it
and has no other data channel.

| Path              | Role                                                                       |
| ----------------- | -------------------------------------------------------------------------- |
| `packages/schema` | Zod schemas of the events, run validation, the events-to-graph reducer     |
| `apps/viewer`     | React interface: graph, answer panel, source inspector, replay controls    |
| `fixtures/`       | Hand-written runs, used as tests and as the demo                           |
| `docs/`           | [Event schema](docs/event-schema.md), [architecture](docs/architecture.md) |

## Roadmap

| Milestone       | Contents                                                                                                                          | Status      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1. The contract | Event schema, fixtures, a viewer that replays a run file                                                                          | In progress |
| 2. Live         | Local server, Anthropic adapter behind a provider-neutral interface, SearXNG search, page reading, SSE stream, SQLite, run export | Planned     |
| V2              | Verification pass by a second model, triangulation view, observer mode, a second provider                                         | Later       |

Milestone 1 makes no LLM call at all. The MVP is reached at the end of milestone 2: a real
question builds the graph live, then the run is exported and replayed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The quickest useful contribution is a new fixture.

## License

[MIT](LICENSE)

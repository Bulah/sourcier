# Contributing to Sourcier

## Setup

You need Node 24 or later and pnpm 12. `corepack enable` installs the pnpm version pinned in
`package.json`.

```sh
pnpm install
pnpm dev      # viewer with the demo run
pnpm check    # lint, formatting, types, tests, build: what CI runs
```

Tests never need an API key, Docker or a network connection: the server's tests replace the
model, the search engine and the web with stand-ins (`apps/server/test/helpers.ts`, and
`apps/server/src/demo/world.ts` for a whole recorded run). `pnpm dev:demo` runs the live pipeline
the same way. To work against the real services, see "Asking your own questions" in the README.

## Layout

| Path              | Contents                                                        |
| ----------------- | --------------------------------------------------------------- |
| `packages/schema` | Event schemas, `parseRun`, `validateRun`, `reduce`              |
| `apps/viewer`     | The React viewer                                                |
| `apps/server`     | The local server: research loop, SSE, SQLite                    |
| `fixtures/`       | Run files: `valid/` and `invalid/`                              |
| `docs/`           | `event-schema.md` is the contract; `architecture.md` the design |

## Adding a fixture

Fixtures are run files written by hand. They are the test suite of the contract and the demo of
the viewer, so a new one is a real contribution.

1. Copy `fixtures/valid/minimal.run.json` and edit it. The format is described in
   [docs/event-schema.md](docs/event-schema.md).
2. Write the snapshot texts yourself. Do not paste text from real websites, and use a reserved
   domain such as `.example` for URLs.
3. For each passage, `start` and `end` are character offsets into the snapshot text (`end`
   excluded), and `text` must be exactly that slice. `content_hash` is the sha256 of the snapshot
   text, in lowercase hex, and `char_count` its length.
4. Check the file:

   ```sh
   pnpm validate fixtures/valid/my-run.run.json
   ```

   The validator names each broken invariant and the `seq` of the event at fault.

5. Run `pnpm test`.

A **valid** fixture goes in `fixtures/valid/`. Every file there must pass validation, and the test
suite checks it without further registration.

An **invalid** fixture goes in `fixtures/invalid/`, and gets an entry in
`fixtures/invalid/manifest.json` with the error codes it must produce, in order, and a sentence
saying what is wrong with it. Keep such a run minimal and break one thing only: a fixture that
trips three errors tests none of them well. The error codes are listed in
`packages/schema/src/errors.ts`.

To see a fixture in the viewer, run `pnpm dev` and drop the file on the page.

## Conventions

- **Language.** Code, comments, commit messages, README and docs are in English. The interface is
  in English and French: every user-facing string lives in `apps/viewer/src/i18n/strings.ts`, in
  both languages. A test fails if a key or a placeholder is missing in one of them.
- **Schema changes.** `docs/event-schema.md` and `packages/schema` change together, with fixtures
  that exercise the change. A client must ignore event types it does not know, so adding an event
  type is compatible; changing an existing payload is not, and needs a new schema version.
- **The six principles** in [docs/architecture.md](docs/architecture.md) are not negotiable in a
  pull request. In particular: nothing in the interface may present a model-declared link as
  verified, and nothing in the schema or the viewer may depend on a specific LLM provider.
- **Adding a provider.** Implement `LlmAdapter` from `apps/server/src/llm/adapter.ts` in its own
  file. No other file may import a provider SDK.
- **Style.** TypeScript is strict. ESLint and Prettier decide the rest: run `pnpm format` before
  committing.
- **Tests.** Logic lives in pure functions with tests (`reduce`, `validateRun`, layout, selection,
  text segmentation). Components stay thin.

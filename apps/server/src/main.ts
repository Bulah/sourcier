import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadRun } from "@sourcier/schema";
import { DEFAULT_LIMITS } from "./agent/run.ts";
import { createDemoWorld } from "./demo/world.ts";
import { createHttpServer } from "./http/server.ts";
import { createAnthropicAdapter, describeAnthropicError } from "./llm/anthropic.ts";
import { createWebReader } from "./reader/reader.ts";
import { RunHub } from "./recorder.ts";
import { RunManager } from "./runs.ts";
import { createSearxngSearch } from "./search/search.ts";
import { Store } from "./store.ts";

const env = process.env;
const root = new URL("../../../", import.meta.url);
const fromRoot = (path: string) => fileURLToPath(new URL(path, root));

const port = Number(env.SOURCIER_PORT ?? 8787);
const demo = env.SOURCIER_DEMO === "1" || process.argv.includes("--demo");
// Demo runs are kept apart from real ones.
const dbPath = env.SOURCIER_DB ?? fromRoot(demo ? "data/demo.db" : "data/sourcier.db");
const effort = env.SOURCIER_EFFORT ?? "medium";
if (!["low", "medium", "high", "xhigh", "max"].includes(effort)) {
  throw new Error(`SOURCIER_EFFORT must be low, medium, high, xhigh or max (got "${effort}")`);
}

const store = new Store(dbPath);
const hub = new RunHub();

let world;
if (demo) {
  // Offline: the model, the search engine and the web are replayed from the reference run.
  const file = loadRun(
    JSON.parse(readFileSync(fromRoot("fixtures/valid/reference.run.json"), "utf8")),
  );
  if (!file.ok) throw new Error("The reference run is invalid.");
  world = { ...createDemoWorld(file.run, 600), describeError: undefined };
} else {
  world = {
    adapter: createAnthropicAdapter({
      model: env.SOURCIER_MODEL ?? "claude-opus-5-5",
      effort: effort as "low" | "medium" | "high" | "xhigh" | "max",
    }),
    search: createSearxngSearch(env.SEARXNG_URL ?? "http://127.0.0.1:8080", 6),
    reader: createWebReader(200_000),
    describeError: describeAnthropicError,
  };
}

const runs = new RunManager({
  store,
  hub,
  adapter: world.adapter,
  search: world.search,
  reader: world.reader,
  limits: DEFAULT_LIMITS,
  ...(world.describeError ? { describeError: world.describeError } : {}),
});

const server = createHttpServer({
  store,
  hub,
  runs,
  provider: world.adapter.provider,
  model: world.adapter.model,
  staticDir: fromRoot("apps/viewer/dist"),
});

// Loopback only: this server is a personal tool, not a network service.
server.listen(port, "127.0.0.1", () => {
  console.log(`Sourcier server on http://localhost:${port}`);
  console.log(
    demo
      ? "Demo mode: no model, search engine or network is used. Any question replays the reference run."
      : `Model: ${world.adapter.model} (${world.adapter.provider}), effort ${effort}`,
  );
});

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void runs.shutdown().finally(() => {
      server.close();
      server.closeAllConnections();
      store.close();
      process.exit(0);
    });
  });
}

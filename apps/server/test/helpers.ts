import { readFileSync } from "node:fs";
import { loadRun } from "@sourcier/schema";
import type { RunFile } from "@sourcier/schema";
import { DEFAULT_LIMITS, runQuestion } from "../src/agent/run.ts";
import type { Limits } from "../src/agent/run.ts";
import type { LlmAdapter, ToolCall, Turn, TurnInput } from "../src/llm/adapter.ts";
import { ReadError } from "../src/reader/reader.ts";
import type { PageReader } from "../src/reader/reader.ts";
import { RunHub, RunRecorder } from "../src/recorder.ts";
import type { SearchProvider, SearchResult } from "../src/search/search.ts";
import { Store } from "../src/store.ts";

export function referenceRun(): RunFile {
  const path = new URL("../../../fixtures/valid/reference.run.json", import.meta.url);
  const result = loadRun(JSON.parse(readFileSync(path, "utf8")));
  if (!result.ok) throw new Error("reference run is invalid");
  return result.run;
}

const usage = { input_tokens: 10, output_tokens: 5 };

export const calls = (...toolCalls: Array<[name: string, input: unknown]>): Turn => ({
  text: "",
  toolCalls: toolCalls.map(([name, input], index): ToolCall => ({
    id: `call_${name}_${index}`,
    name,
    input,
  })),
  stop: "tool_calls",
  usage,
});

export const says = (text: string): Turn => ({ text, toolCalls: [], stop: "end", usage });

export interface Script {
  adapter: LlmAdapter;
  /** Every input the "model" received, in order. */
  inputs: TurnInput[];
}

/** A model that plays fixed turns. A function turn can look at what it just received. */
export function scripted(turns: Array<Turn | ((input: TurnInput) => Turn)>): Script {
  const inputs: TurnInput[] = [];
  return {
    inputs,
    adapter: {
      provider: "test",
      model: "scripted",
      start: () => ({
        send(input) {
          inputs.push(input);
          const turn = turns[inputs.length - 1];
          if (!turn) return Promise.resolve(says("(script exhausted)"));
          return Promise.resolve(typeof turn === "function" ? turn(input) : turn);
        },
      }),
    },
  };
}

export const PAGE_TEXT =
  "The lighthouse at Cape Orrin was first lit in 1851. Its lamp burned whale oil until 1884.\n\n" +
  "The keeper’s house was rebuilt in 1902 — after a fire — and still stands today.";

export const RESULTS: SearchResult[] = [
  { url: "https://lights.example/cape-orrin/", title: "Cape Orrin light", snippet: "First lit…" },
  { url: "https://broken.example/page", title: "Broken page", snippet: "Never loads" },
];

export const fakeSearch = (results: SearchResult[] = RESULTS): SearchProvider => ({
  search: () => Promise.resolve(results),
});

export const fakeReader = (): PageReader => ({
  read(url) {
    if (url.includes("broken")) return Promise.reject(new ReadError("HTTP 500 Server Error"));
    return Promise.resolve({ url, title: "Cape Orrin light", text: PAGE_TEXT, httpStatus: 200 });
  },
});

export interface Harness {
  store: Store;
  hub: RunHub;
  file: () => RunFile;
  types: () => string[];
}

/** Runs one question through the real loop with the given stand-ins, in memory. */
export async function run(
  script: Script,
  options: {
    search?: SearchProvider;
    reader?: PageReader;
    limits?: Partial<Limits>;
    signal?: AbortSignal;
    describeError?: (error: unknown) => string | undefined;
  } = {},
): Promise<Harness> {
  const store = new Store(":memory:");
  const hub = new RunHub();
  const runId = "run_test";
  store.createRun({
    run_id: runId,
    question: "When was the Cape Orrin lighthouse first lit?",
    provider: script.adapter.provider,
    model: script.adapter.model,
    created_at: "2026-12-05T10:00:00.000Z",
  });
  let tick = 0;
  const recorder = new RunRecorder(
    runId,
    store,
    hub,
    () => new Date(Date.UTC(2026, 11, 5, 10, 0, (tick += 1))),
  );
  await runQuestion(
    "When was the Cape Orrin lighthouse first lit?",
    {
      recorder,
      adapter: script.adapter,
      search: options.search ?? fakeSearch(),
      reader: options.reader ?? fakeReader(),
      limits: { ...DEFAULT_LIMITS, ...options.limits },
      ...(options.describeError ? { describeError: options.describeError } : {}),
    },
    options.signal ?? new AbortController().signal,
  );
  const file = () => store.runFile(runId)!;
  return { store, hub, file, types: () => file().events.map((event) => event.type) };
}

/** Text of the tool results the model received at a given input. */
export function resultsAt(script: Script, index: number): { content: string; isError: boolean }[] {
  const input = script.inputs[index];
  if (input?.kind !== "tool_results") throw new Error(`input ${index} is not tool results`);
  return input.results.map((r) => ({ content: r.content, isError: r.isError === true }));
}

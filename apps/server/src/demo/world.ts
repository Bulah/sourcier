// An offline stand-in for the model, the search engine and the web, built from
// a run file. It replays the research recorded in that file through the real
// agent loop: same tools, same recorder, same event log. It lets the whole
// pipeline run without an API key, Docker or a network, in tests and with
// SOURCIER_DEMO=1. The run it produces says so: provider "demo".

import { isKnownEvent } from "@sourcier/schema";
import type { KnownEvent, RunFile } from "@sourcier/schema";
import type { Conversation, LlmAdapter, ToolCall, Turn, TurnInput } from "../llm/adapter.ts";
import { ReadError } from "../reader/reader.ts";
import type { PageReader } from "../reader/reader.ts";
import type { SearchProvider, SearchResult } from "../search/search.ts";

type Step =
  | { tool: "search"; queryId: string; text: string; refines?: string }
  | { tool: "open_page"; sourceId: string }
  | { tool: "retain_passage"; passageId: string; sourceId: string; quote: string }
  | { tool: "submit_answer" };

export interface DemoWorld {
  question: string;
  adapter: LlmAdapter;
  search: SearchProvider;
  reader: PageReader;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    });
  });

/** `delayMs` is the pause before each scripted turn, so that a person can watch the run build up. */
export function createDemoWorld(file: RunFile, delayMs = 0): DemoWorld {
  const events = file.events.filter(isKnownEvent);
  const of = <T extends KnownEvent["type"]>(type: T) =>
    events.filter((event): event is Extract<KnownEvent, { type: T }> => event.type === type);
  const links = of("link.created").map((event) => event.payload);

  const started = of("run.started")[0];
  if (!started) throw new Error("The demo run file has no run.started event.");
  const sources = new Map(of("source.listed").map((e) => [e.payload.source_id, e.payload]));
  const queryIds = new Set(of("query.issued").map((event) => event.payload.query_id));
  const failures = new Map(of("source.failed").map((e) => [e.payload.source_id, e.payload.reason]));

  // --- Search engine and web, as recorded ------------------------------------

  const resultsByQuery = new Map<string, SearchResult[]>();
  for (const query of of("query.issued")) {
    const ranked = links
      .filter((l) => l.to === query.payload.query_id && sources.has(l.from))
      .sort((a, b) => (a.meta?.rank ?? 0) - (b.meta?.rank ?? 0));
    resultsByQuery.set(
      query.payload.text,
      ranked.map((l) => {
        const source = sources.get(l.from)!;
        return { url: source.url, title: source.title, snippet: source.snippet };
      }),
    );
  }

  const pageByUrl = new Map<string, { title: string; text: string } | { failure: string }>();
  for (const [id, source] of sources) {
    const snapshot = Object.values(file.snapshots).find((s) => s.source_id === id);
    if (snapshot) pageByUrl.set(source.url, { title: snapshot.title, text: snapshot.text });
    else if (failures.has(id)) pageByUrl.set(source.url, { failure: failures.get(id)! });
  }

  const search: SearchProvider = {
    search: (query) => Promise.resolve(resultsByQuery.get(query) ?? []),
  };

  const reader: PageReader = {
    read(url) {
      const page = pageByUrl.get(url);
      if (!page) return Promise.reject(new ReadError("HTTP 404 Not Found"));
      if ("failure" in page) return Promise.reject(new ReadError(page.failure));
      return Promise.resolve({ url, title: page.title, text: page.text, httpStatus: 200 });
    },
  };

  // --- The scripted "model" --------------------------------------------------

  const steps: Step[] = [];
  for (const event of events) {
    if (event.type === "query.issued") {
      const parent = links.find((l) => l.from === event.payload.query_id && queryIds.has(l.to));
      steps.push({
        tool: "search",
        queryId: event.payload.query_id,
        text: event.payload.text,
        ...(parent ? { refines: parent.to } : {}),
      });
    } else if (event.type === "source.opened" || event.type === "source.failed") {
      steps.push({ tool: "open_page", sourceId: event.payload.source_id });
    } else if (event.type === "passage.retained") {
      const { passage_id, source_id, text } = event.payload;
      steps.push({
        tool: "retain_passage",
        passageId: passage_id,
        sourceId: source_id,
        quote: text,
      });
    }
  }
  steps.push({ tool: "submit_answer" });
  const claims = of("claim.emitted").sort((a, b) => a.payload.index - b.payload.index);

  const start = (): Conversation => {
    // Ids of the recorded run, mapped to the ids the live run hands out.
    const ids = new Map<string, string>();
    const urlToRecorded = new Map([...sources].map(([id, source]) => [source.url, id]));
    let position = 0;
    let pending: Step | undefined;

    const learn = (input: TurnInput) => {
      if (input.kind !== "tool_results" || !pending) return;
      const result = input.results[0];
      if (!result || result.isError) return;
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(result.content) as Record<string, unknown>;
      } catch {
        return; // open_page returns page text, which carries no id
      }
      if (pending.tool === "search") {
        if (typeof data.query_id === "string") ids.set(pending.queryId, data.query_id);
        for (const item of Array.isArray(data.results) ? data.results : []) {
          const { url, source_id } = item as { url?: string; source_id?: string };
          // The live run normalises URLs; the recorded ones are matched loosely.
          const recorded = [...urlToRecorded].find(
            ([known]) => url !== undefined && (known === url || known.replace(/\/$/, "") === url),
          )?.[1];
          if (recorded && source_id) ids.set(recorded, source_id);
        }
      } else if (pending.tool === "retain_passage" && typeof data.passage_id === "string") {
        ids.set(pending.passageId, data.passage_id);
      }
    };

    const callFor = (step: Step, callId: string): ToolCall => {
      const live = (id: string) => ids.get(id) ?? id;
      switch (step.tool) {
        case "search":
          return {
            id: callId,
            name: "search",
            input: { query: step.text, ...(step.refines ? { refines: live(step.refines) } : {}) },
          };
        case "open_page":
          return { id: callId, name: "open_page", input: { source_id: live(step.sourceId) } };
        case "retain_passage":
          return {
            id: callId,
            name: "retain_passage",
            input: { source_id: live(step.sourceId), quote: step.quote },
          };
        case "submit_answer":
          return {
            id: callId,
            name: "submit_answer",
            input: {
              sentences: claims.map((claim) => {
                const cited = (relation: string) =>
                  links
                    .filter((l) => l.to === claim.payload.claim_id && l.relation === relation)
                    .map((l) => live(l.from));
                return {
                  text: claim.payload.text,
                  supports: cited("supports"),
                  contradicts: cited("contradicts"),
                };
              }),
            },
          };
      }
    };

    return {
      async send(input, signal): Promise<Turn> {
        learn(input);
        if (delayMs > 0) await sleep(delayMs, signal);
        const usage = { input_tokens: 0, output_tokens: 0 };
        pending = steps[position];
        if (!pending) return { text: "", toolCalls: [], stop: "end", usage };
        position += 1;
        return {
          text: "",
          toolCalls: [callFor(pending, `call_${position}`)],
          stop: "tool_calls",
          usage,
        };
      },
    };
  };

  return {
    question: started.payload.question,
    adapter: { provider: "demo", model: "scripted replay", start },
    search,
    reader,
  };
}

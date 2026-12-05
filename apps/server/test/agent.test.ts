import { describe, expect, it } from "vitest";
import { buildGraph, isKnownEvent, validateRun } from "@sourcier/schema";
import type { Graph, RunFile } from "@sourcier/schema";
import { TOOLS, runQuestion } from "../src/agent/run.ts";
import { createDemoWorld } from "../src/demo/world.ts";
import { RunHub, RunRecorder } from "../src/recorder.ts";
import { Store } from "../src/store.ts";
import { PAGE_TEXT, calls, referenceRun, resultsAt, run, says, scripted } from "./helpers.ts";

const completed = (file: RunFile) => {
  const last = file.events.at(-1);
  if (!last || !isKnownEvent(last) || last.type !== "run.completed")
    throw new Error("not completed");
  return last.payload;
};

/** A graph with ids replaced by what they name, so that two runs can be compared. */
function shape(graph: Graph) {
  const label = new Map(
    graph.nodes.map((node) => [node.id, node.kind === "source" ? node.url : node.text]),
  );
  return {
    nodes: graph.nodes
      .map(
        (node) => `${node.kind}|${label.get(node.id)}|${node.kind === "source" ? node.state : ""}`,
      )
      .sort(),
    edges: graph.edges
      .map(
        (e) =>
          `${label.get(e.from)} -${e.relation}/${e.origin}/${e.rank ?? ""}-> ${label.get(e.to)}`,
      )
      .sort(),
    status: graph.status,
  };
}

const FIRST_LIT = "The lighthouse at Cape Orrin was first lit in 1851.";
const search = calls(["search", { query: "Cape Orrin lighthouse first lit" }]);
const open = calls(["open_page", { source_id: "src_1" }]);
const retain = calls(["retain_passage", { source_id: "src_1", quote: FIRST_LIT }]);
const answer = (supports: string[] = ["p_1"]) =>
  calls([
    "submit_answer",
    { sentences: [{ text: "It was first lit in 1851.", supports, contradicts: [] }] },
  ]);

describe("a complete run", () => {
  it("replays the reference research through the real loop and yields the same graph", async () => {
    const reference = referenceRun();
    const world = createDemoWorld(reference);
    const store = new Store(":memory:");
    store.createRun({
      run_id: "run_demo",
      question: world.question,
      provider: "demo",
      model: "scripted replay",
      created_at: "2026-12-05T10:00:00.000Z",
    });
    await runQuestion(
      world.question,
      {
        recorder: new RunRecorder("run_demo", store, new RunHub()),
        adapter: world.adapter,
        search: world.search,
        reader: world.reader,
        limits: { maxTurns: 40, maxSearches: 8, maxPages: 10, pageCharsForModel: 40_000 },
      },
      new AbortController().signal,
    );
    const file = store.runFile("run_demo")!;

    expect(validateRun(file)).toEqual([]);
    expect(shape(buildGraph(file.events))).toEqual(shape(buildGraph(reference.events)));
    // Snapshots hold the text as read, and passages point into it.
    expect(
      Object.values(file.snapshots)
        .map((s) => s.text)
        .sort(),
    ).toEqual(
      Object.values(reference.snapshots)
        .map((s) => s.text)
        .sort(),
    );
  });

  it("writes a valid log for a minimal search, read, quote, answer sequence", async () => {
    const script = scripted([search, open, retain, answer()]);
    const { file, types } = await run(script);

    expect(validateRun(file())).toEqual([]);
    expect(types()).toEqual([
      "run.started",
      "query.issued",
      "link.created", // query → question
      "source.listed",
      "link.created", // source → query, rank 1
      "source.listed",
      "link.created", // source → query, rank 2
      "source.opened",
      "passage.retained",
      "link.created", // passage → source
      "claim.emitted",
      "link.created", // passage supports claim
      "run.completed",
    ]);
    expect(completed(file())).toEqual({
      status: "ok",
      usage: { input_tokens: 40, output_tokens: 20 },
    });
  });

  it("declares citation links as coming from the model, never as verified", async () => {
    const { file } = await run(scripted([search, open, retain, answer()]));
    const links = file().events.flatMap((e) =>
      isKnownEvent(e) && e.type === "link.created" ? [e.payload] : [],
    );
    expect(links.filter((l) => l.relation !== "derived_from").map((l) => l.origin)).toEqual([
      "model",
    ]);
    expect(links.some((l) => l.origin === "verifier")).toBe(false);
  });

  it("gives the model the tools with JSON schemas", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual([
      "search",
      "open_page",
      "retain_passage",
      "submit_answer",
    ]);
    for (const tool of TOOLS) {
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    }
  });
});

describe("search", () => {
  it("lists a source once, however many queries find it, and links it to each query", async () => {
    const script = scripted([
      search,
      calls(["search", { query: "Cape Orrin history", refines: "q_1" }]),
      answer([]),
    ]);
    const { file } = await run(script);
    const graph = buildGraph(file().events);

    expect(graph.nodes.filter((n) => n.kind === "source")).toHaveLength(2);
    expect(graph.edges.filter((e) => e.from === "src_1").map((e) => [e.to, e.rank])).toEqual([
      ["q_1", 1],
      ["q_2", 1],
    ]);
    // The second query refines the first; the first derives from the question.
    expect(graph.edges.filter((e) => e.from.startsWith("q_")).map((e) => [e.from, e.to])).toEqual([
      ["q_1", "qst_1"],
      ["q_2", "q_1"],
    ]);
    expect(validateRun(file())).toEqual([]);
  });

  it("normalises URLs before deciding two results are the same source", async () => {
    const script = scripted([search, answer([])]);
    const { file } = await run(script, {
      search: {
        search: () =>
          Promise.resolve([
            { url: "https://Lights.example/cape-orrin/?utm_source=x#top", title: "A", snippet: "" },
            { url: "https://lights.example/cape-orrin", title: "A again", snippet: "" },
            { url: "ftp://lights.example/file", title: "Not web", snippet: "" },
          ]),
      },
    });
    const sources = buildGraph(file().events).nodes.filter((n) => n.kind === "source");
    expect(sources.map((s) => s.kind === "source" && s.url)).toEqual([
      "https://lights.example/cape-orrin",
    ]);
  });

  it("reports a failing search service to the model and keeps going", async () => {
    const script = scripted([search, answer([])]);
    const { file } = await run(script, {
      search: { search: () => Promise.reject(new Error("The search service cannot be reached.")) },
    });
    expect(resultsAt(script, 1)).toEqual([
      { content: "The search service cannot be reached.", isError: true },
    ]);
    expect(completed(file()).status).toBe("ok");
    expect(validateRun(file())).toEqual([]);
  });

  it("stops searching at the limit", async () => {
    const script = scripted([search, search, answer([])]);
    const { types } = await run(script, { limits: { maxSearches: 1 } });
    expect(types().filter((type) => type === "query.issued")).toHaveLength(1);
    expect(resultsAt(script, 2)[0]).toMatchObject({ isError: true });
  });
});

describe("open_page", () => {
  it("records a failed read as source.failed, distinct from a source never opened", async () => {
    const script = scripted([search, calls(["open_page", { source_id: "src_2" }]), answer([])]);
    const { file } = await run(script);
    const states = buildGraph(file().events).nodes.flatMap((n) =>
      n.kind === "source" ? [[n.id, n.state, n.failure_reason]] : [],
    );
    expect(states).toEqual([
      ["src_1", "listed", undefined],
      ["src_2", "failed", "HTTP 500 Server Error"],
    ]);
    expect(resultsAt(script, 2)[0]?.isError).toBe(true);
  });

  it("stores the snapshot before the event that points to it, with hash and length", async () => {
    const { file, hub: _hub } = await run(scripted([search, open, answer([])]));
    const opened = file().events.find((e) => e.type === "source.opened")!;
    const payload = opened.payload as { snapshot_id: string; char_count: number };
    const snapshot = file().snapshots[payload.snapshot_id]!;
    expect(snapshot.text).toBe(PAGE_TEXT);
    expect(payload.char_count).toBe(PAGE_TEXT.length);
    expect(validateRun(file())).toEqual([]);
  });

  it("does not read a page twice", async () => {
    let reads = 0;
    const script = scripted([search, open, open, answer([])]);
    const { types } = await run(script, {
      reader: {
        read: (url) => {
          reads += 1;
          return Promise.resolve({ url, title: "", text: PAGE_TEXT, httpStatus: 200 });
        },
      },
    });
    expect(reads).toBe(1);
    expect(types().filter((type) => type === "source.opened")).toHaveLength(1);
  });

  it("tells the model when it only sees the beginning of a long page", async () => {
    const script = scripted([search, open, answer([])]);
    await run(script, { limits: { pageCharsForModel: 30 } });
    const shown = resultsAt(script, 2)[0]!.content;
    expect(shown).toContain(PAGE_TEXT.slice(0, 30));
    expect(shown).not.toContain("whale oil");
    expect(shown).toContain(`${PAGE_TEXT.length - 30} more characters`);
  });

  it("rejects an unknown source and enforces the page limit", async () => {
    const script = scripted([
      search,
      calls(["open_page", { source_id: "src_99" }]),
      open,
      answer([]),
    ]);
    const { types } = await run(script, { limits: { maxPages: 0 } });
    expect(resultsAt(script, 2)[0]?.isError).toBe(true);
    expect(resultsAt(script, 3)[0]?.isError).toBe(true);
    expect(types()).not.toContain("source.opened");
  });
});

describe("retain_passage", () => {
  it("refuses a quote that is not in the page, and records nothing", async () => {
    const script = scripted([
      search,
      open,
      calls(["retain_passage", { source_id: "src_1", quote: "The lighthouse was lit in 1850." }]),
      answer([]),
    ]);
    const { types } = await run(script);
    expect(resultsAt(script, 3)[0]?.isError).toBe(true);
    expect(types()).not.toContain("passage.retained");
  });

  it("records the page's own characters when the model flattened the typography", async () => {
    const typed = "The keeper's house was rebuilt in 1902 - after a fire - and still stands today.";
    const script = scripted([
      search,
      open,
      calls(["retain_passage", { source_id: "src_1", quote: typed }]),
      answer(),
    ]);
    const { file } = await run(script);
    const passage = file().events.find((e) => e.type === "passage.retained")!.payload as {
      text: string;
      start: number;
      end: number;
    };
    expect(passage.text).toBe(PAGE_TEXT.slice(passage.start, passage.end));
    expect(passage.text).toContain("keeper’s house");
    expect(validateRun(file())).toEqual([]);
  });

  it("refuses a source that was not opened", async () => {
    const script = scripted([search, retain, answer([])]);
    const { types } = await run(script);
    expect(resultsAt(script, 2)[0]).toMatchObject({ isError: true });
    expect(types()).not.toContain("passage.retained");
  });

  it("returns the existing passage when the same range is retained again", async () => {
    const script = scripted([search, open, retain, retain, answer()]);
    const { types } = await run(script);
    expect(types().filter((type) => type === "passage.retained")).toHaveLength(1);
    expect(JSON.parse(resultsAt(script, 4)[0]!.content)).toMatchObject({ passage_id: "p_1" });
  });
});

describe("submit_answer", () => {
  it("rejects the whole answer when it cites an unknown passage, then accepts the corrected one", async () => {
    const script = scripted([search, open, retain, answer(["p_1", "p_7"]), answer(["p_1"])]);
    const { file, types } = await run(script);
    expect(resultsAt(script, 4)[0]).toMatchObject({ isError: true });
    expect(resultsAt(script, 4)[0]!.content).toContain("p_7");
    expect(types().filter((type) => type === "claim.emitted")).toHaveLength(1);
    expect(validateRun(file())).toEqual([]);
  });

  it("keeps sentence order, allows unsourced sentences and records contradictions", async () => {
    const script = scripted([
      search,
      open,
      retain,
      calls([
        "submit_answer",
        {
          sentences: [
            { text: "It was first lit in 1851.", supports: ["p_1", "p_1"], contradicts: [] },
            { text: "Some say 1850.", supports: [], contradicts: ["p_1"] },
            { text: "I found nothing on its height.", supports: [], contradicts: [] },
          ],
        },
      ]),
    ]);
    const { file } = await run(script);
    const graph = buildGraph(file().events);
    expect(graph.nodes.flatMap((n) => (n.kind === "claim" ? [[n.index, n.text]] : []))).toEqual([
      [0, "It was first lit in 1851."],
      [1, "Some say 1850."],
      [2, "I found nothing on its height."],
    ]);
    expect(
      graph.edges.filter((e) => e.relation !== "derived_from").map((e) => [e.to, e.relation]),
    ).toEqual([
      ["c_1", "supports"],
      ["c_2", "contradicts"],
    ]);
    expect(validateRun(file())).toEqual([]);
  });

  it("returns a schema error to the model for a malformed input", async () => {
    const script = scripted([calls(["submit_answer", { sentences: "one sentence" }]), answer([])]);
    const { file } = await run(script);
    expect(resultsAt(script, 1)[0]).toMatchObject({ isError: true });
    expect(completed(file()).status).toBe("ok");
  });
});

describe("how a run ends", () => {
  it("asks again when the model stops without answering, then gives up", async () => {
    const script = scripted([says("It was 1851."), says("As I said, 1851."), says("1851.")]);
    const { file } = await run(script);
    expect(script.inputs).toHaveLength(3);
    expect(script.inputs[1]).toMatchObject({ kind: "user" });
    expect(completed(file())).toMatchObject({
      status: "error",
      error: "The model stopped without submitting an answer.",
    });
    expect(validateRun(file())).toEqual([]);
  });

  it("ends in error on a refusal, without running the turn's tools", async () => {
    const script = scripted([{ ...search, stop: "refusal", detail: "Declined." }]);
    const { file, types } = await run(script);
    expect(types()).toEqual(["run.started", "run.completed"]);
    expect(completed(file())).toMatchObject({ status: "error" });
  });

  it("ends in error when the output limit cut a turn short", async () => {
    const { types, file } = await run(scripted([{ ...search, stop: "max_tokens" }]));
    expect(types()).toEqual(["run.started", "run.completed"]);
    expect(completed(file()).status).toBe("error");
  });

  it("stops at the step limit, after warning the model", async () => {
    const script = scripted(Array.from({ length: 10 }, () => open));
    const { file } = await run(script, { limits: { maxTurns: 5 } });
    expect(completed(file())).toMatchObject({
      status: "error",
      error: "Stopped after 5 steps without an answer.",
    });
    expect(script.inputs.some((i) => i.kind === "tool_results" && i.note !== undefined)).toBe(true);
  });

  it("ends as aborted when the user cancels", async () => {
    const abort = new AbortController();
    const script = scripted([
      search,
      () => {
        abort.abort(new Error("Aborted by the user"));
        throw abort.signal.reason;
      },
    ]);
    const { file } = await run(script, { signal: abort.signal });
    expect(completed(file()).status).toBe("aborted");
    expect(validateRun(file())).toEqual([]);
  });

  it("ends in error, with the provider's explanation, when the model call fails", async () => {
    const script = scripted([
      () => {
        throw new Error("401");
      },
    ]);
    const { file } = await run(script, { describeError: () => "Set ANTHROPIC_API_KEY." });
    expect(completed(file())).toEqual({ status: "error", error: "Set ANTHROPIC_API_KEY." });
  });

  it("ignores tool calls that follow the answer in the same turn", async () => {
    const script = scripted([
      calls(
        ["submit_answer", { sentences: [{ text: "Unknown.", supports: [], contradicts: [] }] }],
        ["search", { query: "one more" }],
      ),
    ]);
    const { types } = await run(script);
    expect(types()).toEqual(["run.started", "claim.emitted", "run.completed"]);
  });
});

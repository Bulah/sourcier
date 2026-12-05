import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildGraph } from "@sourcier/schema";
import { COLUMNS, columnX, layout, layoutBounds } from "../src/graph/layout.ts";
import { LOCALES, detectLocale, strings, translate, translatePlural } from "../src/i18n/strings.ts";
import { loadRunText } from "../src/model/loadFile.ts";
import { clampCursor } from "../src/model/replay.ts";
import { segmentText } from "../src/model/segments.ts";
import {
  citationsOf,
  highlightFor,
  isSettled,
  resolve,
  selectCitationSource,
  selectClaim,
  selectNode,
} from "../src/model/selection.ts";

const fixture = (path: string) =>
  readFileSync(new URL(`../../../fixtures/${path}`, import.meta.url), "utf8");

const loaded = loadRunText(fixture("valid/reference.run.json"));
if (!loaded.ok) throw new Error("reference run is invalid");
const run = loaded.run;
const full = buildGraph(run.events);
const seqOf = (type: string, nth = 0) => run.events.filter((e) => e.type === type)[nth]!.seq;

describe("loading a file", () => {
  it("accepts the reference run", () => {
    expect(run.events).toHaveLength(41);
  });

  it("reports text that is not JSON", () => {
    expect(loadRunText("{ nope")).toMatchObject({ ok: false, reason: "json" });
  });

  it("reports a run that breaks an invariant, with the error codes", () => {
    const result = loadRunText(fixture("invalid/passage-text-mismatch.run.json"));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    if (!result.ok && result.reason === "invalid") {
      expect(result.errors.map((error) => error.code)).toEqual(["passage.text_mismatch"]);
    }
  });
});

describe("layout", () => {
  it("puts each kind in its own column, in the order of the evidence path", () => {
    const positions = layout(full);
    for (const node of full.nodes) expect(positions.get(node.id)?.x).toBe(columnX(node.kind));
    expect(COLUMNS.map(columnX)).toEqual([...COLUMNS.map(columnX)].sort((a, b) => a - b));
  });

  it("stacks nodes of a column in order of appearance, without overlap", () => {
    const positions = layout(full);
    for (const kind of COLUMNS) {
      const ys = full.nodes.filter((n) => n.kind === kind).map((n) => positions.get(n.id)!.y);
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
      expect(new Set(ys).size).toBe(ys.length);
    }
  });

  it("never moves a node while the graph grows", () => {
    const final = layout(full);
    for (let cursor = 0; cursor <= run.events.length; cursor += 1) {
      for (const [id, point] of layout(buildGraph(run.events, cursor))) {
        expect(point).toEqual(final.get(id));
      }
    }
  });

  it("is deterministic", () => {
    expect([...layout(full)]).toEqual([...layout(buildGraph(run.events))]);
  });

  it("bounds contain every node, and are not empty for an empty graph", () => {
    const bounds = layoutBounds(full);
    for (const point of layout(full).values()) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.x);
      expect(point.y).toBeLessThan(bounds.y + bounds.height);
    }
    expect(layoutBounds(buildGraph([])).height).toBeGreaterThan(0);
  });
});

describe("replay", () => {
  it("shows nodes in seq order as the cursor advances", () => {
    let previous: string[] = [];
    for (let cursor = 0; cursor <= run.events.length; cursor += 1) {
      const graph = buildGraph(run.events, cursor);
      const ids = graph.nodes.map((node) => node.id);
      expect(ids.slice(0, previous.length)).toEqual(previous);
      expect(ids.length - previous.length).toBeLessThanOrEqual(1);
      for (const node of graph.nodes) expect(node.seq).toBeLessThan(cursor);
      previous = ids;
    }
    expect(previous).toHaveLength(full.nodes.length);
  });

  it("keeps the cursor inside the log", () => {
    expect(clampCursor(-3, 10)).toBe(0);
    expect(clampCursor(99, 10)).toBe(10);
    expect(clampCursor(4, 10)).toBe(4);
  });
});

describe("selection", () => {
  it("selecting a sentence opens the source of its first passage, focused on it", () => {
    expect(selectClaim(full, "c_flood")).toEqual({
      claimId: "c_flood",
      sourceId: "src_trust",
      passageIds: ["p_flood_1931"],
    });
  });

  it("highlights the sentence, its passages and their sources", () => {
    const selection = selectClaim(full, "c_built");
    expect([...highlightFor(full, selection)!].sort()).toEqual(
      ["c_built", "p_built_1687", "p_erected_1712", "src_gazetteer", "src_trust"].sort(),
    );
  });

  it("lists supporting and contradicting passages, and can switch to the other source", () => {
    expect(citationsOf(full, "c_built").map((c) => [c.passage.id, c.edge.relation])).toEqual([
      ["p_built_1687", "supports"],
      ["p_erected_1712", "contradicts"],
    ]);
    expect(selectCitationSource(full, "c_built", "src_gazetteer")).toEqual({
      claimId: "c_built",
      sourceId: "src_gazetteer",
      passageIds: ["p_erected_1712"],
    });
  });

  it("a sentence without citation selects no source", () => {
    const selection = selectClaim(full, "c_oldest");
    expect(selection).toEqual({ claimId: "c_oldest", passageIds: [] });
    expect([...highlightFor(full, selection)!]).toEqual(["c_oldest"]);
  });

  it("clicking a passage or a source in the graph inspects that source", () => {
    expect(selectNode(full, "p_reopened_2009")).toEqual({
      sourceId: "src_courier",
      passageIds: ["p_reopened_2009"],
    });
    expect(selectNode(full, "src_blog")).toEqual({ sourceId: "src_blog", passageIds: [] });
    expect(selectNode(full, "q_built")).toBeUndefined();
    expect(highlightFor(full, { passageIds: [] })).toBeNull();
  });

  it("forgets what the replay cursor has not reached yet", () => {
    const selection = selectClaim(full, "c_flood");
    expect(resolve(buildGraph(run.events, 3), selection)).toEqual({ passageIds: [] });
    expect(resolve(full, selection)).toEqual(selection);
  });

  it("does not call a sentence unsourced before its links could arrive", () => {
    const claim = (graph: typeof full, id: string) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (node?.kind !== "claim") throw new Error(id);
      return node;
    };
    // Right after the first sentence is emitted, its links are still to come.
    const justEmitted = buildGraph(run.events, seqOf("claim.emitted", 0) + 1);
    expect(isSettled(justEmitted, claim(justEmitted, "c_built"))).toBe(false);
    // Once the next sentence exists, the previous one is settled.
    const next = buildGraph(run.events, seqOf("claim.emitted", 1) + 1);
    expect(isSettled(next, claim(next, "c_built"))).toBe(true);
    // The last sentence settles when the run completes.
    const beforeEnd = buildGraph(run.events, run.events.length - 1);
    expect(isSettled(beforeEnd, claim(beforeEnd, "c_oldest"))).toBe(false);
    expect(isSettled(full, claim(full, "c_oldest"))).toBe(true);
  });
});

describe("segmentText", () => {
  const text = "0123456789";

  it("returns the whole text when there is no range", () => {
    expect(segmentText(text, [])).toEqual([{ start: 0, end: 10, text, ids: [] }]);
  });

  it("cuts around a range and keeps every character", () => {
    const segments = segmentText(text, [{ id: "a", start: 2, end: 5 }]);
    expect(segments.map((s) => [s.text, s.ids])).toEqual([
      ["01", []],
      ["234", ["a"]],
      ["56789", []],
    ]);
    expect(segments.map((s) => s.text).join("")).toBe(text);
  });

  it("handles overlapping ranges", () => {
    const segments = segmentText(text, [
      { id: "a", start: 1, end: 6 },
      { id: "b", start: 4, end: 8 },
    ]);
    expect(segments.map((s) => [s.text, s.ids])).toEqual([
      ["0", []],
      ["123", ["a"]],
      ["45", ["a", "b"]],
      ["67", ["b"]],
      ["89", []],
    ]);
  });

  it("clips ranges to the text and drops empty ones", () => {
    const segments = segmentText(text, [
      { id: "a", start: 8, end: 50 },
      { id: "b", start: 3, end: 3 },
    ]);
    expect(segments.map((s) => [s.text, s.ids])).toEqual([
      ["01234567", []],
      ["89", ["a"]],
    ]);
  });

  it("highlights exactly the retained passage in the snapshot of the reference run", () => {
    const passage = full.nodes.find((node) => node.id === "p_flood_1931");
    if (passage?.kind !== "passage") throw new Error("missing passage");
    const snapshot = run.snapshots[passage.snapshot_id]!;
    const marked = segmentText(snapshot.text, [passage]).filter((s) => s.ids.length > 0);
    expect(marked.map((s) => s.text)).toEqual([passage.text]);
  });
});

describe("interface text", () => {
  it("has the same keys in every language, none empty", () => {
    const keys = Object.keys(strings.en).sort();
    for (const locale of LOCALES) {
      expect(Object.keys(strings[locale]).sort()).toEqual(keys);
      for (const value of Object.values(strings[locale])) expect(value.trim()).not.toBe("");
    }
  });

  it("uses the same placeholders in every language", () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, value] of Object.entries(strings.en)) {
      expect(placeholders(strings.fr[key as keyof typeof strings.fr]), key).toEqual(
        placeholders(value),
      );
    }
  });

  it("carries the honesty banner word for word", () => {
    expect(translate("en", "banner.text")).toBe(
      "Sourcier shows what the model searched for and read, not its internal reasoning. Links between a sentence and a passage are declared by the model itself and have not been independently checked.",
    );
    expect(translate("fr", "banner.text")).toBe(
      "Sourcier montre ce que le modèle a cherché et lu, pas son raisonnement interne. Les liens entre une phrase et un passage sont déclarés par le modèle lui-même et n'ont pas été contrôlés indépendamment.",
    );
  });

  it("fills placeholders and picks plural forms", () => {
    expect(translate("en", "replay.counter", { current: 3, total: 41 })).toBe("Event 3 of 41");
    expect(translatePlural("en", "answer.cites", 1)).toBe("1 passage");
    expect(translatePlural("en", "answer.cites", 2)).toBe("2 passages");
    expect(translatePlural("fr", "inspector.passages", 2)).toBe("2 passages retenus");
  });

  it("picks the interface language from the browser's", () => {
    expect(detectLocale(["fr-CA", "en"])).toBe("fr");
    expect(detectLocale(["de", "en-GB"])).toBe("en");
    expect(detectLocale(["de"])).toBe("en");
  });
});

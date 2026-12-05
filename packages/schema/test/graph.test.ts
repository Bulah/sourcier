import { describe, expect, it } from "vitest";
import { buildGraph, emptyGraph, parseRun, reduce } from "../src/index.ts";
import type { Graph, RunFile } from "../src/index.ts";
import { readFixture } from "./fixtures.ts";

function run(relativePath: string): RunFile {
  const result = parseRun(readFixture(relativePath));
  if (!result.ok) throw new Error(relativePath);
  return result.run;
}

describe("reduce", () => {
  const reference = run("valid/reference.run.json");
  const graph = buildGraph(reference.events);
  const ids = (kind: string) => graph.nodes.filter((n) => n.kind === kind).map((n) => n.id);

  it("produces the expected graph for the reference run", () => {
    expect(ids("question")).toEqual(["qst_mill"]);
    expect(ids("query")).toEqual(["q_built", "q_working", "q_flood"]);
    expect(ids("source")).toEqual([
      "src_trust",
      "src_gazetteer",
      "src_blog",
      "src_courier",
      "src_archive",
    ]);
    expect(ids("passage")).toEqual([
      "p_built_1687",
      "p_erected_1712",
      "p_flood_1931",
      "p_reopened_2009",
    ]);
    expect(ids("claim")).toEqual(["c_built", "c_flood", "c_reopened", "c_today", "c_oldest"]);
    expect(graph.status).toBe("ok");
    expect(graph.edges).toHaveLength(
      reference.events.filter((event) => event.type === "link.created").length,
    );
  });

  it("keeps listed, opened and failed sources apart", () => {
    const state = Object.fromEntries(
      graph.nodes.flatMap((node) => (node.kind === "source" ? [[node.id, node.state]] : [])),
    );
    expect(state).toEqual({
      src_trust: "opened",
      src_gazetteer: "opened",
      src_blog: "listed",
      src_courier: "opened",
      src_archive: "failed",
    });
    const trust = graph.nodes.find((node) => node.id === "src_trust");
    expect(trust).toMatchObject({ snapshot_id: "snap_trust", http_status: 200 });
    const archive = graph.nodes.find((node) => node.id === "src_archive");
    expect(archive).toMatchObject({ failure_reason: "HTTP 403 Forbidden" });
  });

  it("records relation, origin and rank on edges", () => {
    const cited = graph.edges.filter((edge) => edge.to === "c_built");
    expect(cited.map((edge) => [edge.from, edge.relation, edge.origin])).toEqual([
      ["p_built_1687", "supports", "model"],
      ["p_erected_1712", "contradicts", "model"],
    ]);
    const ranked = graph.edges.find((e) => e.from === "src_gazetteer" && e.to === "q_built");
    expect(ranked?.rank).toBe(2);
    // One source listed once, yet reached by two queries.
    expect(graph.edges.filter((edge) => edge.from === "src_trust").map((edge) => edge.to)).toEqual([
      "q_built",
      "q_working",
    ]);
  });

  it("grows one event at a time, in seq order, without removing anything", () => {
    let previous: Graph = emptyGraph;
    for (const event of reference.events) {
      const next = reduce(previous, event);
      expect(next.nodes.length).toBeGreaterThanOrEqual(previous.nodes.length);
      expect(next.edges.length).toBeGreaterThanOrEqual(previous.edges.length);
      expect(next.nodes.slice(0, previous.nodes.length).map((n) => n.id)).toEqual(
        previous.nodes.map((n) => n.id),
      );
      for (const node of next.nodes) expect(node.seq).toBeLessThanOrEqual(event.seq);
      for (const edge of next.edges) {
        // Invariant 3 makes this hold: both ends exist when the edge appears.
        expect(next.nodes.some((node) => node.id === edge.from)).toBe(true);
        expect(next.nodes.some((node) => node.id === edge.to)).toBe(true);
      }
      previous = next;
    }
    expect(previous).toEqual(graph);
  });

  it("replays a prefix of the log", () => {
    expect(buildGraph(reference.events, 0)).toEqual(emptyGraph);
    const partial = buildGraph(reference.events, 4);
    expect(partial.nodes.map((node) => node.id)).toEqual(["qst_mill", "q_built", "src_trust"]);
    expect(partial.status).toBe("running");
  });

  it("is pure", () => {
    const before = buildGraph(reference.events, 10);
    const frozen = structuredClone(before);
    reduce(before, reference.events[10]!);
    expect(before).toEqual(frozen);
  });

  it("ignores events of unknown type", () => {
    const withUnknown = run("valid/unknown-event-type.run.json");
    const without = run("valid/minimal.run.json");
    const strip = (g: Graph) => ({
      nodes: g.nodes.map(({ seq: _seq, ...node }) => node),
      edges: g.edges.map(({ seq: _seq, ...edge }) => edge),
      status: g.status,
    });
    expect(strip(buildGraph(withUnknown.events))).toEqual(strip(buildGraph(without.events)));
  });

  it("leaves the graph unchanged when an event targets a missing source", () => {
    const opened = reference.events.find((event) => event.type === "source.opened")!;
    expect(reduce(emptyGraph, opened)).toBe(emptyGraph);
  });
});

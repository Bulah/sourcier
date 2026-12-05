import { isKnownEvent } from "./events.ts";
import type { LinkOrigin, LinkRelation, RunEvent } from "./events.ts";

interface NodeBase {
  id: string;
  /** `seq` of the event that created the node. */
  seq: number;
}

export interface QuestionNode extends NodeBase {
  kind: "question";
  text: string;
}

export interface QueryNode extends NodeBase {
  kind: "query";
  text: string;
}

/**
 * `listed`: seen in search results only. `opened`: read, with a snapshot.
 * `failed`: a read was attempted and failed.
 */
export type SourceState = "listed" | "opened" | "failed";

export interface SourceNode extends NodeBase {
  kind: "source";
  url: string;
  title: string;
  snippet: string;
  state: SourceState;
  snapshot_id?: string;
  fetched_at?: string;
  http_status?: number;
  failure_reason?: string;
}

export interface PassageNode extends NodeBase {
  kind: "passage";
  source_id: string;
  snapshot_id: string;
  start: number;
  end: number;
  text: string;
}

export interface ClaimNode extends NodeBase {
  kind: "claim";
  index: number;
  text: string;
}

export type GraphNode = QuestionNode | QueryNode | SourceNode | PassageNode | ClaimNode;
export type NodeKind = GraphNode["kind"];

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  relation: LinkRelation;
  origin: LinkOrigin;
  /** Rank of a source in the results of a query. */
  rank?: number;
  seq: number;
}

export type RunStatus = "running" | "ok" | "error" | "aborted";

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  status: RunStatus;
}

export const emptyGraph: Graph = { nodes: [], edges: [], status: "running" };

/**
 * Applies one event to the graph and returns the new graph. Pure: the input
 * graph is never mutated. Events of unknown type, and events that target a
 * node the graph does not have, leave the graph unchanged.
 */
export function reduce(graph: Graph, event: RunEvent): Graph {
  if (!isKnownEvent(event)) return graph;
  const { seq } = event;
  const add = (node: GraphNode): Graph => ({ ...graph, nodes: [...graph.nodes, node] });
  const updateSource = (id: string, change: (node: SourceNode) => SourceNode): Graph => {
    if (!graph.nodes.some((node) => node.id === id && node.kind === "source")) return graph;
    return {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === id && node.kind === "source" ? change(node) : node,
      ),
    };
  };

  switch (event.type) {
    case "run.started":
      return add({
        kind: "question",
        id: event.payload.question_id,
        text: event.payload.question,
        seq,
      });

    case "query.issued":
      return add({ kind: "query", id: event.payload.query_id, text: event.payload.text, seq });

    case "source.listed": {
      const { source_id, url, title, snippet } = event.payload;
      return add({ kind: "source", id: source_id, url, title, snippet, state: "listed", seq });
    }

    case "source.opened": {
      const { source_id, snapshot_id, fetched_at, http_status } = event.payload;
      return updateSource(source_id, (node) => ({
        ...node,
        state: "opened",
        snapshot_id,
        fetched_at,
        http_status,
      }));
    }

    case "source.failed":
      return updateSource(event.payload.source_id, (node) => ({
        ...node,
        state: "failed",
        failure_reason: event.payload.reason,
      }));

    case "passage.retained": {
      const { passage_id, source_id, snapshot_id, start, end, text } = event.payload;
      return add({
        kind: "passage",
        id: passage_id,
        source_id,
        snapshot_id,
        start,
        end,
        text,
        seq,
      });
    }

    case "claim.emitted": {
      const { claim_id, index, text } = event.payload;
      return add({ kind: "claim", id: claim_id, index, text, seq });
    }

    case "link.created": {
      const { link_id, from, to, relation, origin, meta } = event.payload;
      const edge: GraphEdge = { id: link_id, from, to, relation, origin, seq };
      if (meta?.rank !== undefined) edge.rank = meta.rank;
      return { ...graph, edges: [...graph.edges, edge] };
    }

    case "run.completed":
      return { ...graph, status: event.payload.status };
  }
}

/** Replays the first `count` events of a log (all of them by default). */
export function buildGraph(events: readonly RunEvent[], count = events.length): Graph {
  return events.slice(0, Math.max(0, count)).reduce(reduce, emptyGraph);
}

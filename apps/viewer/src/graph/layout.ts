import type { Graph, NodeKind } from "@sourcier/schema";

/** Columns, left to right: the path from the question to the answer. */
export const COLUMNS = [
  "question",
  "query",
  "source",
  "passage",
  "claim",
] as const satisfies readonly NodeKind[];

export const NODE_WIDTH = 250;
export const NODE_HEIGHT = 96;
export const COLUMN_GAP = 120;
export const ROW_GAP = 22;
/** Vertical room kept above the nodes for the column titles. */
export const HEADER_HEIGHT = 44;

export interface Point {
  x: number;
  y: number;
}

export function columnX(kind: NodeKind): number {
  return COLUMNS.indexOf(kind) * (NODE_WIDTH + COLUMN_GAP);
}

/**
 * Deterministic layout: one column per kind, nodes stacked in order of
 * appearance. A node's position depends only on the nodes of its kind that
 * came before it, so nothing moves while the graph grows.
 */
export function layout(graph: Graph): Map<string, Point> {
  const rows = new Map<NodeKind, number>();
  const positions = new Map<string, Point>();
  for (const node of graph.nodes) {
    const row = rows.get(node.kind) ?? 0;
    rows.set(node.kind, row + 1);
    positions.set(node.id, {
      x: columnX(node.kind),
      y: HEADER_HEIGHT + row * (NODE_HEIGHT + ROW_GAP),
    });
  }
  return positions;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Area covered by a graph's layout, column titles included. Never empty. */
export function layoutBounds(graph: Graph): Bounds {
  let bottom = HEADER_HEIGHT + NODE_HEIGHT;
  for (const point of layout(graph).values()) bottom = Math.max(bottom, point.y + NODE_HEIGHT);
  return {
    x: 0,
    y: 0,
    width: columnX(COLUMNS[COLUMNS.length - 1]!) + NODE_WIDTH,
    height: bottom,
  };
}

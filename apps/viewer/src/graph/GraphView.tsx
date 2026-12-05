import { Controls, Handle, Position, ReactFlow } from "@xyflow/react";
import type { Edge, Node, NodeProps, ReactFlowInstance } from "@xyflow/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Graph, GraphNode, NodeKind } from "@sourcier/schema";
import { useI18n } from "../i18n/I18n.tsx";
import { isSettled } from "../model/selection.ts";
import { COLUMNS, NODE_HEIGHT, NODE_WIDTH, columnX, layout } from "./layout.ts";
import type { Bounds } from "./layout.ts";

type Emphasis = "none" | "highlighted" | "dimmed";

type EvidenceNodeType = Node<
  { node: GraphNode; emphasis: Emphasis; unsourced: boolean; isNew: boolean },
  "evidence"
>;
type ColumnNodeType = Node<{ kind: NodeKind }, "column">;
type FlowNode = EvidenceNodeType | ColumnNodeType;

function nodeText(node: GraphNode): string {
  return node.kind === "source" ? node.title : node.text;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const EvidenceNode = memo(function EvidenceNode({ data }: NodeProps<EvidenceNodeType>) {
  const { t } = useI18n();
  const { node, emphasis, unsourced, isNew } = data;
  const classes = ["evidence-node", `kind-${node.kind}`, `emphasis-${emphasis}`];
  if (node.kind === "source") classes.push(`state-${node.state}`);
  if (unsourced) classes.push("is-unsourced");
  if (isNew) classes.push("is-new");
  const clickable = node.kind === "claim" || node.kind === "passage" || node.kind === "source";
  if (clickable) classes.push("is-clickable");

  return (
    <div className={classes.join(" ")} style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}>
      <Handle type="target" position={Position.Left} id="left" isConnectable={false} />
      <Handle type="target" position={Position.Top} id="top" isConnectable={false} />
      <div className="evidence-node__meta">
        <span className="evidence-node__kind">
          {node.kind === "claim"
            ? t("graph.kind.claim", { n: node.index + 1 })
            : t(`graph.kind.${node.kind}`)}
        </span>
        {node.kind === "source" && (
          <span className={`badge badge-${node.state}`}>{t(`source.state.${node.state}`)}</span>
        )}
        {unsourced && <span className="badge badge-unsourced">{t("answer.unsourced")}</span>}
      </div>
      <div className="evidence-node__text">{nodeText(node)}</div>
      {node.kind === "source" && <div className="evidence-node__host">{hostOf(node.url)}</div>}
      <Handle type="source" position={Position.Right} id="right" isConnectable={false} />
      <Handle type="source" position={Position.Bottom} id="bottom" isConnectable={false} />
    </div>
  );
});

const ColumnNode = memo(function ColumnNode({ data }: NodeProps<ColumnNodeType>) {
  const { t } = useI18n();
  return (
    <div className="column-title" style={{ width: NODE_WIDTH }}>
      {t(`graph.column.${data.kind}`)}
    </div>
  );
});

const nodeTypes = { evidence: EvidenceNode, column: ColumnNode };

interface GraphViewProps {
  graph: Graph;
  /** Area of the complete run, so that the view is framed once and does not jump during replay. */
  bounds: Bounds;
  highlight: Set<string> | null;
  /** `seq` of the last applied event: the node it created is animated in. */
  latestSeq: number | undefined;
  onSelectNode: (nodeId: string) => void;
}

export function GraphView({ graph, bounds, highlight, latestSeq, onSelectNode }: GraphViewProps) {
  const { t } = useI18n();
  const wrapper = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<FlowNode, Edge> | null>(null);

  // Frame the complete run, now and whenever the canvas changes size.
  useEffect(() => {
    const element = wrapper.current;
    if (!flow || !element) return;
    // A little air around the layout, so that outlines and shadows are not clipped.
    const framed = { ...bounds, y: bounds.y - 12, height: bounds.height + 36 };
    const fit = () => void flow.fitBounds(framed, { padding: 0.04 });
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [flow, bounds]);

  const nodes = useMemo<FlowNode[]>(() => {
    const positions = layout(graph);
    const cited = new Set(
      graph.edges.filter((edge) => edge.relation !== "derived_from").map((edge) => edge.to),
    );
    const columns: FlowNode[] = COLUMNS.map((kind) => ({
      id: `column:${kind}`,
      type: "column",
      position: { x: columnX(kind), y: 0 },
      data: { kind },
      draggable: false,
      selectable: false,
      focusable: false,
    }));
    const evidence: FlowNode[] = graph.nodes.map((node) => ({
      id: node.id,
      type: "evidence",
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data: {
        node,
        emphasis: highlight === null ? "none" : highlight.has(node.id) ? "highlighted" : "dimmed",
        unsourced: node.kind === "claim" && !cited.has(node.id) && isSettled(graph, node),
        isNew: node.seq === latestSeq,
      },
      draggable: false,
      ariaLabel: nodeText(node),
    }));
    return [...columns, ...evidence];
  }, [graph, highlight, latestSeq]);

  const edges = useMemo<Edge[]>(() => {
    const kindOf = new Map(graph.nodes.map((node) => [node.id, node.kind]));
    return graph.edges.map((edge) => {
      const derived = edge.relation === "derived_from";
      // The schema points from the derived thing to its origin. On screen every
      // edge is drawn left to right, from the earlier column to the later one.
      const source = derived ? edge.to : edge.from;
      const target = derived ? edge.from : edge.to;
      const sameColumn = kindOf.get(source) === kindOf.get(target);
      const emphasis: Emphasis =
        highlight === null
          ? "none"
          : highlight.has(edge.from) && highlight.has(edge.to)
            ? "highlighted"
            : "dimmed";
      const labelled =
        edge.relation === "contradicts" ||
        (edge.relation === "supports" && emphasis === "highlighted");
      const flowEdge: Edge = {
        id: edge.id,
        source,
        target,
        sourceHandle: sameColumn ? "bottom" : "right",
        targetHandle: sameColumn ? "top" : "left",
        className: `edge relation-${edge.relation} origin-${edge.origin} emphasis-${emphasis}`,
        focusable: false,
        selectable: false,
      };
      if (labelled) flowEdge.label = t(`relation.${edge.relation}`);
      return flowEdge;
    });
  }, [graph, highlight, t]);

  return (
    <div className="graph-view" ref={wrapper}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={setFlow}
        onNodeClick={(_event, node) => {
          if (node.type === "evidence") onSelectNode(node.id);
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        minZoom={0.2}
        maxZoom={1.6}
        aria-label={t("graph.title")}
      >
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

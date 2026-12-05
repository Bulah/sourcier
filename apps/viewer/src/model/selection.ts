import type { ClaimNode, Graph, GraphEdge, PassageNode, SourceNode } from "@sourcier/schema";

/** A passage the model cited for a sentence, and how. */
export interface Citation {
  edge: GraphEdge;
  passage: PassageNode;
  source: SourceNode | undefined;
}

/** What the user is looking at. Ids may point past the replay cursor: see `resolve`. */
export interface Selection {
  claimId?: string;
  sourceId?: string;
  passageIds: string[];
}

export const noSelection: Selection = { passageIds: [] };

function findSource(graph: Graph, id: string): SourceNode | undefined {
  const node = graph.nodes.find((candidate) => candidate.id === id);
  return node?.kind === "source" ? node : undefined;
}

/** Passages linked to a sentence by `supports` or `contradicts`, in the order declared. */
export function citationsOf(graph: Graph, claimId: string): Citation[] {
  return graph.edges.flatMap((edge) => {
    if (edge.to !== claimId || edge.relation === "derived_from") return [];
    const passage = graph.nodes.find((node) => node.id === edge.from);
    if (passage?.kind !== "passage") return [];
    return [{ edge, passage, source: findSource(graph, passage.source_id) }];
  });
}

/**
 * Whether a sentence can no longer receive citations. Links follow their
 * sentence in the log, so a sentence is settled once the next one has been
 * emitted or the run has ended. Before that, "no source cited" would be premature.
 */
export function isSettled(graph: Graph, claim: ClaimNode): boolean {
  if (graph.status !== "running") return true;
  return graph.nodes.some((node) => node.kind === "claim" && node.seq > claim.seq);
}

/** Selecting a sentence opens the source of its first cited passage. */
export function selectClaim(graph: Graph, claimId: string): Selection {
  const first = citationsOf(graph, claimId)[0];
  if (!first) return { claimId, passageIds: [] };
  return selectCitationSource(graph, claimId, first.passage.source_id);
}

/** Shows one of the sources cited for a sentence, focused on the passages cited from it. */
export function selectCitationSource(graph: Graph, claimId: string, sourceId: string): Selection {
  const passageIds = citationsOf(graph, claimId)
    .filter((citation) => citation.passage.source_id === sourceId)
    .map((citation) => citation.passage.id);
  return { claimId, sourceId, passageIds };
}

export function selectNode(graph: Graph, nodeId: string): Selection | undefined {
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  switch (node?.kind) {
    case "claim":
      return selectClaim(graph, node.id);
    case "passage":
      return { sourceId: node.source_id, passageIds: [node.id] };
    case "source":
      return { sourceId: node.id, passageIds: [] };
    default:
      return undefined;
  }
}

/** Drops whatever the selection names that the graph does not (yet) contain. */
export function resolve(graph: Graph, selection: Selection): Selection {
  const has = (id: string | undefined) => graph.nodes.some((node) => node.id === id);
  const resolved: Selection = { passageIds: selection.passageIds.filter(has) };
  if (has(selection.claimId)) resolved.claimId = selection.claimId!;
  if (has(selection.sourceId)) resolved.sourceId = selection.sourceId!;
  return resolved;
}

/**
 * Nodes to emphasise in the graph. For a sentence: itself, every passage it
 * cites and their sources. Otherwise the inspected source and passages.
 * `null` means nothing is selected and nothing should be dimmed.
 */
export function highlightFor(graph: Graph, selection: Selection): Set<string> | null {
  if (selection.claimId !== undefined) {
    const ids = new Set([selection.claimId]);
    for (const { passage } of citationsOf(graph, selection.claimId)) {
      ids.add(passage.id).add(passage.source_id);
    }
    return ids;
  }
  if (selection.sourceId !== undefined) {
    return new Set([selection.sourceId, ...selection.passageIds]);
  }
  return null;
}

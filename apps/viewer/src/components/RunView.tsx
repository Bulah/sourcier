import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { buildGraph, isKnownEvent } from "@sourcier/schema";
import type { EventOf, EventType, RunFile } from "@sourcier/schema";
import { GraphView } from "../graph/GraphView.tsx";
import { layoutBounds } from "../graph/layout.ts";
import { useI18n } from "../i18n/I18n.tsx";
import { useReplay } from "../model/replay.ts";
import {
  highlightFor,
  noSelection,
  resolve,
  selectCitationSource,
  selectClaim,
  selectNode,
} from "../model/selection.ts";
import type { Selection } from "../model/selection.ts";
import { AnswerPanel } from "./AnswerPanel.tsx";
import { Legend } from "./Legend.tsx";
import { ReplayControls } from "./ReplayControls.tsx";
import { SourceInspector } from "./SourceInspector.tsx";

function findEvent<T extends EventType>(run: RunFile, type: T): EventOf<T> | undefined {
  for (const event of run.events) {
    if (isKnownEvent(event) && event.type === type) return event as EventOf<T>;
  }
  return undefined;
}

/** One run on screen. The event log is its only input: everything shown is replayed from it. */
interface RunViewProps {
  run: RunFile;
  label: string;
  /** The log is still growing: new nodes are animated in as they arrive. */
  live?: boolean;
  /** Extra controls for this run, shown next to its description. */
  actions?: ReactNode;
}

export function RunView({ run, label, live = false, actions }: RunViewProps) {
  const { t, formatNumber } = useI18n();
  const replay = useReplay(run.events.length);
  const [selection, setSelection] = useState<Selection>(noSelection);

  const graph = useMemo(() => buildGraph(run.events, replay.cursor), [run, replay.cursor]);
  const bounds = useMemo(() => layoutBounds(buildGraph(run.events)), [run]);
  const visible = useMemo(() => resolve(graph, selection), [graph, selection]);
  const highlight = useMemo(() => highlightFor(graph, visible), [graph, visible]);

  const current = replay.cursor > 0 ? run.events[replay.cursor - 1] : undefined;
  const meta = findEvent(run, "run.started")?.payload;
  const completed = graph.status === "running" ? undefined : findEvent(run, "run.completed");
  const usage = completed?.payload.usage;
  const failure = completed?.payload.error;

  return (
    <main className="run">
      <section className="graph-area" aria-labelledby="graph-title">
        <div className="graph-area__bar">
          <h2 id="graph-title">{t("graph.title")}</h2>
          <p className="run__meta">
            <span>{label}</span>
            {meta && <span>{t("run.model", { provider: meta.provider, model: meta.model })}</span>}
            <span className={`run__status status-${graph.status}`}>
              {t(`run.status.${graph.status}`)}
            </span>
            {usage && (
              <span>
                {t("run.usage", {
                  input: formatNumber(usage.input_tokens),
                  output: formatNumber(usage.output_tokens),
                })}
              </span>
            )}
            {actions}
          </p>
        </div>
        {failure !== undefined && (
          <p className="run__error" role="status">
            {t("run.error", { message: failure })}
          </p>
        )}
        <ReplayControls replay={replay} current={current} />
        <div className="graph-area__canvas">
          <GraphView
            graph={graph}
            bounds={bounds}
            highlight={highlight}
            latestSeq={replay.playing || live ? current?.seq : undefined}
            onSelectNode={(nodeId) => {
              const next = selectNode(graph, nodeId);
              if (next) setSelection(next);
            }}
          />
          <Legend />
        </div>
      </section>

      <AnswerPanel
        graph={graph}
        selectedClaimId={visible.claimId}
        onSelectClaim={(claimId) => setSelection(selectClaim(graph, claimId))}
      />
      <SourceInspector
        graph={graph}
        snapshots={run.snapshots}
        selection={visible}
        onSelectCitationSource={(claimId, sourceId) =>
          setSelection(selectCitationSource(graph, claimId, sourceId))
        }
      />
    </main>
  );
}

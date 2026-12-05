import { useEffect, useMemo, useRef } from "react";
import type { Graph, PassageNode, RunFile, SourceNode } from "@sourcier/schema";
import { useI18n } from "../i18n/I18n.tsx";
import { segmentText } from "../model/segments.ts";
import { citationsOf } from "../model/selection.ts";
import type { Selection } from "../model/selection.ts";

interface Props {
  graph: Graph;
  snapshots: RunFile["snapshots"];
  selection: Selection;
  onSelectCitationSource: (claimId: string, sourceId: string) => void;
}

export function SourceInspector({ graph, snapshots, selection, onSelectCitationSource }: Props) {
  const { t } = useI18n();
  const claim = graph.nodes.find((node) => node.id === selection.claimId);
  const source = graph.nodes.find((node) => node.id === selection.sourceId);
  const citations = claim?.kind === "claim" ? citationsOf(graph, claim.id) : [];

  return (
    <section className="panel inspector" aria-labelledby="inspector-title">
      <h2 id="inspector-title">{t("inspector.title")}</h2>

      {claim?.kind === "claim" && (
        <div className="inspector__claim">
          <p className="inspector__claim-text">
            {t("inspector.claim.label", { text: claim.text })}
          </p>
          {citations.length === 0 ? (
            <p className="notice notice-unsourced">{t("inspector.claim.unsourced")}</p>
          ) : (
            <ul className="citations">
              {citations.map(({ edge, passage, source: cited }) => (
                <li key={edge.id}>
                  <button
                    type="button"
                    className={`citation relation-${edge.relation}`}
                    aria-pressed={selection.passageIds.includes(passage.id)}
                    onClick={() => onSelectCitationSource(claim.id, passage.source_id)}
                  >
                    {t("inspector.citation", {
                      relation: t(`relation.${edge.relation}`),
                      title: cited?.title ?? passage.source_id,
                    })}
                  </button>
                </li>
              ))}
              <li className="citations__note">{t("inspector.declared")}</li>
            </ul>
          )}
        </div>
      )}

      {source?.kind === "source" ? (
        <SourceDetails
          key={source.id}
          graph={graph}
          source={source}
          snapshots={snapshots}
          focusIds={selection.passageIds}
          contradictingIds={citations
            .filter((citation) => citation.edge.relation === "contradicts")
            .map((citation) => citation.passage.id)}
        />
      ) : (
        claim === undefined && <p className="panel__empty">{t("inspector.empty")}</p>
      )}
    </section>
  );
}

interface DetailsProps {
  graph: Graph;
  source: SourceNode;
  snapshots: RunFile["snapshots"];
  focusIds: string[];
  contradictingIds: string[];
}

function SourceDetails({ graph, source, snapshots, focusIds, contradictingIds }: DetailsProps) {
  const { t, tn, formatDateTime, formatNumber } = useI18n();
  const snapshot = source.snapshot_id === undefined ? undefined : snapshots[source.snapshot_id];
  const passages = useMemo(
    () =>
      graph.nodes.filter(
        (node): node is PassageNode => node.kind === "passage" && node.source_id === source.id,
      ),
    [graph, source.id],
  );

  return (
    <div className="source">
      <h3 className="source__title">
        {source.title}
        <span className={`badge badge-${source.state}`}>{t(`source.state.${source.state}`)}</span>
      </h3>
      <dl className="source__facts">
        <div>
          <dt>{t("inspector.url")}</dt>
          <dd>
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              {source.url}
            </a>
          </dd>
        </div>
        {source.fetched_at !== undefined && (
          <div>
            <dt>{t("inspector.read")}</dt>
            <dd>
              <time dateTime={source.fetched_at}>{formatDateTime(source.fetched_at)}</time>
            </dd>
          </div>
        )}
        {source.http_status !== undefined && (
          <div>
            <dt>{t("inspector.http")}</dt>
            <dd>{source.http_status}</dd>
          </div>
        )}
        {snapshot && (
          <div>
            <dt>{t("inspector.length")}</dt>
            <dd>{t("inspector.chars", { count: formatNumber(snapshot.text.length) })}</dd>
          </div>
        )}
      </dl>

      {source.state === "listed" && (
        <p className="notice notice-listed">{t("inspector.listed.note")}</p>
      )}
      {source.state === "failed" && (
        <p className="notice notice-failed">
          {t("inspector.failed.note", { reason: source.failure_reason ?? "" })}
        </p>
      )}

      {source.state === "opened" ? (
        snapshot ? (
          <>
            <p className="source__note">
              {passages.length === 0
                ? t("inspector.passages.none")
                : tn("inspector.passages", passages.length)}
              {" · "}
              {t("inspector.snapshot.note")}
            </p>
            <SnapshotText
              text={snapshot.text}
              passages={passages}
              focusIds={focusIds}
              contradictingIds={contradictingIds}
            />
          </>
        ) : (
          <p className="notice notice-failed">{t("inspector.snapshot.missing")}</p>
        )
      ) : (
        <figure className="snippet">
          <figcaption>{t("inspector.snippet")}</figcaption>
          <blockquote>{source.snippet}</blockquote>
        </figure>
      )}
    </div>
  );
}

interface SnapshotTextProps {
  text: string;
  passages: PassageNode[];
  focusIds: string[];
  contradictingIds: string[];
}

function SnapshotText({ text, passages, focusIds, contradictingIds }: SnapshotTextProps) {
  const container = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => segmentText(text, passages), [text, passages]);
  const focusKey = focusIds.join(" ");

  // Bring the first focused passage into view, scrolling the text box only.
  useEffect(() => {
    const box = container.current;
    if (!box) return;
    const mark = box.querySelector<HTMLElement>("mark.is-focus");
    if (!mark) {
      box.scrollTop = 0;
      return;
    }
    const offset = mark.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop = Math.max(0, box.scrollTop + offset - box.clientHeight / 3);
  }, [focusKey, text]);

  return (
    <div className="snapshot" ref={container} tabIndex={0}>
      {segments.map((segment) => {
        if (segment.ids.length === 0) return <span key={segment.start}>{segment.text}</span>;
        const focused = segment.ids.some((id) => focusIds.includes(id));
        const contradicting = focused && segment.ids.some((id) => contradictingIds.includes(id));
        const classes = ["passage"];
        if (focused) classes.push("is-focus");
        if (contradicting) classes.push("is-contradicting");
        return (
          <mark
            key={segment.start}
            className={classes.join(" ")}
            data-passages={segment.ids.join(" ")}
          >
            {segment.text}
          </mark>
        );
      })}
    </div>
  );
}

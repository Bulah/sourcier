import type { Graph } from "@sourcier/schema";
import { useI18n } from "../i18n/I18n.tsx";
import { citationsOf, isSettled } from "../model/selection.ts";

interface Props {
  graph: Graph;
  selectedClaimId: string | undefined;
  onSelectClaim: (claimId: string) => void;
}

export function AnswerPanel({ graph, selectedClaimId, onSelectClaim }: Props) {
  const { t, tn } = useI18n();
  const question = graph.nodes.find((node) => node.kind === "question");
  const claims = graph.nodes
    .filter((node) => node.kind === "claim")
    .sort((a, b) => a.index - b.index);

  return (
    <section className="panel answer" aria-labelledby="answer-title">
      <h2 id="answer-title">{t("answer.title")}</h2>
      {question && (
        <p className="answer__question">
          <span className="answer__question-label">{t("answer.question")}</span>
          {question.text}
        </p>
      )}
      {claims.length === 0 ? (
        <p className="panel__empty">{t("answer.empty")}</p>
      ) : (
        <>
          <p className="panel__hint">{t("answer.hint")}</p>
          <ol className="answer__claims">
            {claims.map((claim) => {
              const citations = citationsOf(graph, claim.id);
              const contradicting = citations.filter(
                (citation) => citation.edge.relation === "contradicts",
              ).length;
              const unsourced = citations.length === 0 && isSettled(graph, claim);
              return (
                <li key={claim.id}>
                  <button
                    type="button"
                    className={`claim${unsourced ? " is-unsourced" : ""}`}
                    aria-pressed={claim.id === selectedClaimId}
                    onClick={() => onSelectClaim(claim.id)}
                  >
                    <span className="claim__text">{claim.text}</span>
                    <span className="claim__badges">
                      {unsourced && (
                        <span className="badge badge-unsourced">{t("answer.unsourced")}</span>
                      )}
                      {citations.length > 0 && (
                        <span className="badge badge-cited">
                          {tn("answer.cites", citations.length)}
                        </span>
                      )}
                      {contradicting > 0 && (
                        <span className="badge badge-contradicts">
                          {tn("answer.contradicted", contradicting)}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

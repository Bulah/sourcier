import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n/I18n.tsx";
import { listRuns, startRun } from "../model/live.ts";
import type { RunSummary, ServerInfo } from "../model/live.ts";

interface Props {
  server: ServerInfo;
  /** The run on screen, if it is one of the server's. */
  currentRunId: string | null;
  onOpenRun: (runId: string) => void;
}

/** Shown only when a Sourcier server is behind the page: ask a question, or reopen a run. */
export function AskBar({ server, currentRunId, onOpenRun }: Props) {
  const { t, formatDateTime } = useI18n();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);

  const refresh = useCallback(() => {
    listRuns()
      .then(setRuns)
      .catch(() => setRuns([]));
  }, []);
  useEffect(refresh, [refresh, currentRunId]);

  const submit = async () => {
    const text = question.trim();
    if (text === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      onOpenRun(await startRun(text));
      setQuestion("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ask">
      <form
        className="ask__form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="visually-hidden" htmlFor="ask-question">
          {t("ask.label")}
        </label>
        <input
          id="ask-question"
          type="text"
          value={question}
          maxLength={2000}
          placeholder={t("ask.placeholder")}
          onChange={(event) => setQuestion(event.target.value)}
          autoComplete="off"
        />
        <button type="submit" className="primary" disabled={busy || question.trim() === ""}>
          {t("ask.submit")}
        </button>
        {runs.length > 0 && (
          <select
            aria-label={t("runs.label")}
            value={currentRunId ?? ""}
            onChange={(event) => {
              if (event.target.value) onOpenRun(event.target.value);
            }}
          >
            <option value="">{t("runs.choose")}</option>
            {runs.map((run) => (
              <option key={run.run_id} value={run.run_id}>
                {formatDateTime(run.created_at)} — {run.question.slice(0, 80)}
              </option>
            ))}
          </select>
        )}
      </form>
      <p className="ask__note">
        {error === null ? (
          t("ask.server", { provider: server.provider, model: server.model })
        ) : (
          <span className="ask__error" role="alert">
            {t("ask.failed", { message: error })}
          </span>
        )}
      </p>
    </div>
  );
}

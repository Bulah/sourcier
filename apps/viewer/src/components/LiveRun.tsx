import { useI18n } from "../i18n/I18n.tsx";
import { abortRun, exportUrl, useLiveRun } from "../model/live.ts";
import { RunView } from "./RunView.tsx";

/** A run followed on the server: the same view as a file, fed by the event stream. */
export function LiveRun({ runId }: { runId: string }) {
  const { t } = useI18n();
  const { run, state } = useLiveRun(runId);
  const finished = run.events.at(-1)?.type === "run.completed";

  return (
    <RunView
      run={run}
      label={t("live.label")}
      live={!finished}
      actions={
        <>
          {!finished && (
            <span className={`live-state state-${state}`} role="status">
              {t(
                state === "lost"
                  ? "live.lost"
                  : state === "streaming"
                    ? "live.streaming"
                    : "live.connecting",
              )}
            </span>
          )}
          {!finished && state !== "lost" && (
            <button type="button" className="small" onClick={() => void abortRun(runId)}>
              {t("live.stop")}
            </button>
          )}
          {finished && (
            <a
              className="button small"
              href={exportUrl(runId)}
              title={t("live.export.note")}
              download
            >
              {t("live.export")}
            </a>
          )}
        </>
      }
    />
  );
}

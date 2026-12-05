import { useCallback, useEffect, useRef, useState } from "react";
import type { RunError, RunFile } from "@sourcier/schema";
import demoText from "../../../fixtures/valid/reference.run.json?raw";
import { AskBar } from "./components/AskBar.tsx";
import { LiveRun } from "./components/LiveRun.tsx";
import { RunView } from "./components/RunView.tsx";
import { useI18n } from "./i18n/I18n.tsx";
import { LOCALES } from "./i18n/strings.ts";
import { findServer } from "./model/live.ts";
import type { ServerInfo } from "./model/live.ts";
import { loadRunText } from "./model/loadFile.ts";

// The demo goes through the same parsing and validation as any dropped file.
const demo = loadRunText(demoText);
if (!demo.ok) throw new Error("The embedded demo run is invalid.");
const demoRun: RunFile = demo.run;

/** What is on screen: a run read from a file, or one followed on the server. */
type Loaded = {
  /** Changes on every load, so that a new run starts from a clean state. */
  key: number;
} & (
  | { kind: "file"; run: RunFile; /** `null` for the embedded demo. */ name: string | null }
  | { kind: "live"; runId: string }
);

type LoadFailure =
  | { name: string; reason: "json"; message: string }
  | { name: string; reason: "invalid"; errors: RunError[] };

const MAX_ERRORS_SHOWN = 8;

export function App() {
  const { t, locale, setLocale } = useI18n();
  const [loaded, setLoaded] = useState<Loaded>({ kind: "file", run: demoRun, name: null, key: 0 });
  const [server, setServer] = useState<ServerInfo | null>(null);
  const [failure, setFailure] = useState<LoadFailure | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const openFile = useCallback(async (file: File) => {
    const result = loadRunText(await file.text());
    if (result.ok) {
      setFailure(null);
      setLoaded((previous) => ({
        kind: "file",
        run: result.run,
        name: file.name,
        key: previous.key + 1,
      }));
    } else if (result.reason === "json") {
      setFailure({ name: file.name, reason: "json", message: result.message });
    } else {
      setFailure({ name: file.name, reason: "invalid", errors: result.errors });
    }
  }, []);

  // The published demo has no server; a local install does.
  useEffect(() => {
    let cancelled = false;
    void findServer().then((info) => {
      if (!cancelled) setServer(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const openRun = useCallback((runId: string) => {
    setFailure(null);
    setLoaded((previous) => ({ kind: "live", runId, key: previous.key + 1 }));
  }, []);

  const isDemo = loaded.kind === "file" && loaded.name === null;

  // A file can be dropped anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const file = event.dataTransfer?.files[0];
      if (file) void openFile(file);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [openFile]);

  return (
    <div className="app">
      <header className="app__header">
        <h1>
          Sourcier <span className="app__tagline">{t("app.tagline")}</span>
        </h1>
        <div className="app__actions">
          {!isDemo && (
            <button
              type="button"
              onClick={() => {
                setFailure(null);
                setLoaded((previous) => ({
                  kind: "file",
                  run: demoRun,
                  name: null,
                  key: previous.key + 1,
                }));
              }}
            >
              {t("app.demo")}
            </button>
          )}
          <button type="button" onClick={() => fileInput.current?.click()}>
            {t("app.open")}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void openFile(file);
              event.target.value = "";
            }}
          />
          <div className="locale" role="group" aria-label={t("app.language")}>
            {LOCALES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={code === locale}
                onClick={() => setLocale(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </header>

      <p className="banner" role="note">
        {t("banner.text")}
      </p>

      {failure && (
        <div className="load-error" role="alert">
          <div>
            <strong>{t("load.error.title", { name: failure.name })}</strong>
            {failure.reason === "json" ? (
              <p>{t("load.error.json", { message: failure.message })}</p>
            ) : (
              <ul>
                {failure.errors.slice(0, MAX_ERRORS_SHOWN).map((error, index) => (
                  <li key={index}>
                    <code>{error.code}</code>
                    {error.seq !== undefined && ` (${t("load.error.seq", { seq: error.seq })})`}
                    {" — "}
                    {error.message}
                  </li>
                ))}
                {failure.errors.length > MAX_ERRORS_SHOWN && (
                  <li>
                    {t("load.error.more", { count: failure.errors.length - MAX_ERRORS_SHOWN })}
                  </li>
                )}
              </ul>
            )}
          </div>
          <button type="button" onClick={() => setFailure(null)}>
            {t("load.error.dismiss")}
          </button>
        </div>
      )}

      {server && (
        <AskBar
          server={server}
          currentRunId={loaded.kind === "live" ? loaded.runId : null}
          onOpenRun={openRun}
        />
      )}

      {loaded.kind === "live" ? (
        <LiveRun key={loaded.key} runId={loaded.runId} />
      ) : (
        <RunView
          key={loaded.key}
          run={loaded.run}
          label={
            loaded.name === null
              ? t("app.source.demo")
              : t("app.source.file", { name: loaded.name })
          }
        />
      )}

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <p>{t("app.drop")}</p>
        </div>
      )}
    </div>
  );
}

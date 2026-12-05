import type { RunEvent } from "@sourcier/schema";
import { useI18n } from "../i18n/I18n.tsx";
import { SPEEDS } from "../model/replay.ts";
import type { Replay, Speed } from "../model/replay.ts";

interface Props {
  replay: Replay;
  /** The last event applied at the current position, if any. */
  current: RunEvent | undefined;
}

export function ReplayControls({ replay, current }: Props) {
  const { t } = useI18n();
  const { cursor, total, playing, speed } = replay;
  const atStart = cursor === 0;
  const atEnd = cursor >= total;

  return (
    <div className="replay" role="group" aria-label={t("replay.title")}>
      <div className="replay__buttons">
        <button
          type="button"
          onClick={() => replay.seek(0)}
          disabled={atStart}
          title={t("replay.restart")}
        >
          <span aria-hidden="true">⏮</span>
          <span className="visually-hidden">{t("replay.restart")}</span>
        </button>
        <button
          type="button"
          onClick={() => replay.seek(cursor - 1)}
          disabled={atStart}
          title={t("replay.back")}
        >
          <span aria-hidden="true">◀</span>
          <span className="visually-hidden">{t("replay.back")}</span>
        </button>
        <button
          type="button"
          className="replay__play"
          onClick={playing ? replay.pause : replay.play}
        >
          {playing ? t("replay.pause") : atEnd ? t("replay.replay") : t("replay.play")}
        </button>
        <button
          type="button"
          onClick={() => replay.seek(cursor + 1)}
          disabled={atEnd}
          title={t("replay.forward")}
        >
          <span aria-hidden="true">▶</span>
          <span className="visually-hidden">{t("replay.forward")}</span>
        </button>
        <button
          type="button"
          onClick={() => replay.seek(total)}
          disabled={atEnd}
          title={t("replay.end")}
        >
          <span aria-hidden="true">⏭</span>
          <span className="visually-hidden">{t("replay.end")}</span>
        </button>
      </div>

      <input
        className="replay__slider"
        type="range"
        min={0}
        max={total}
        step={1}
        value={cursor}
        onChange={(event) => replay.seek(Number(event.target.value))}
        aria-label={t("replay.position")}
        aria-valuetext={t("replay.counter", { current: cursor, total })}
      />

      <div className="replay__status">
        <span className="replay__counter">{t("replay.counter", { current: cursor, total })}</span>
        <code className="replay__event">
          {current ? `seq ${current.seq} · ${current.type}` : t("replay.none")}
        </code>
      </div>

      <label className="replay__speed">
        <span>{t("replay.speed")}</span>
        <select
          value={speed}
          onChange={(event) => replay.setSpeed(Number(event.target.value) as Speed)}
        >
          {SPEEDS.map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

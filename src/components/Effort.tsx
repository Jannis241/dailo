import { Clock, Gauge } from "lucide-react";
import { useEffect, useState } from "react";
import { useSaveOnLeave } from "../lib/store";

/** Schwierigkeit in 5 Stufen */
export const DIFFICULTY_LABELS = ["sehr leicht", "leicht", "mittel", "schwer", "sehr schwer"];
export function difficultyLabel(n: number): string {
  return DIFFICULTY_LABELS[Math.min(5, Math.max(1, n)) - 1];
}

/** „30 min“, „1 h“, „1 h 30“ */
export function formatDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

const DURATIONS = [5, 10, 15, 30, 45, 60, 90, 120, 180];

/** Kleine Kennzeichnung in der Aufgabenzeile. */
export function EffortMeta({ difficulty, durationMin }: { difficulty: number | null; durationMin: number | null }) {
  return (
    <>
      {durationMin !== null && (
        <span className="tabular inline-flex items-center gap-1" title="Geschätzte Dauer">
          <Clock size={12} />
          {formatDuration(durationMin)}
        </span>
      )}
      {difficulty !== null && (
        <span className="tabular inline-flex items-center gap-1" title={`Schwierigkeit ${difficulty} von 5 (${difficultyLabel(difficulty)})`}>
          <Gauge size={12} />
          {difficulty}
        </span>
      )}
    </>
  );
}

interface Props {
  difficulty: number | null;
  durationMin: number | null;
  onDifficulty: (v: number | null) => void;
  onDuration: (v: number | null) => void;
}

/** Schwierigkeit (1–5) und geschätzte Dauer – beides optional. */
export function EffortFields({ difficulty, durationMin, onDifficulty, onDuration }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? difficulty;
  const custom = durationMin !== null && !DURATIONS.includes(durationMin);
  const [customText, setCustomText] = useState(custom ? String(durationMin) : "");
  useEffect(() => {
    if (durationMin !== null && !DURATIONS.includes(durationMin)) setCustomText(String(durationMin));
  }, [durationMin]);

  const customSave = useSaveOnLeave(() => {
    const v = Math.round(Number(customText.replace(",", ".")));
    if (!customText.trim()) return;
    if (Number.isFinite(v) && v >= 1 && v <= 1440) onDuration(v);
    else setCustomText(durationMin ? String(durationMin) : "");
  });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="w-[86px] shrink-0 text-[12px] text-ink-2">Schwierigkeit</span>
        <div className="flex items-center gap-[3px]" role="radiogroup" aria-label="Schwierigkeit 1 bis 5" onMouseLeave={() => setHover(null)}>
          {[1, 2, 3, 4, 5].map((n) => {
            const on = shown !== null && n <= shown;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={difficulty === n}
                aria-label={`Schwierigkeit ${n}`}
                title={difficulty === n ? "Zum Entfernen erneut klicken" : `${n} – ${difficultyLabel(n)}`}
                onMouseEnter={() => setHover(n)}
                onClick={() => onDifficulty(difficulty === n ? null : n)}
                className={`tabular grid h-6 w-[30px] place-items-center rounded-[5px] text-[11px] font-medium transition-colors duration-100 ${
                  on ? "text-white" : "bg-surface-2 text-ink-3 hover:text-ink-2"
                }`}
                style={on ? { background: `color-mix(in srgb, var(--accent) ${45 + n * 11}%, var(--surface-2))` } : undefined}
              >
                {n}
              </button>
            );
          })}
        </div>
        <span className="min-w-[90px] text-[12px] text-ink-3">{shown !== null ? `${shown} · ${difficultyLabel(shown)}` : "nicht festgelegt"}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="w-[86px] shrink-0 text-[12px] text-ink-2">Dauer (ca.)</span>
        <div className="flex flex-wrap items-center gap-1">
          {DURATIONS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={durationMin === m}
              title={durationMin === m ? "Zum Entfernen erneut klicken" : undefined}
              onClick={() => {
                setCustomText("");
                onDuration(durationMin === m ? null : m);
              }}
              className={`tabular h-6 rounded-full px-2 text-[11.5px] transition-colors ${
                durationMin === m ? "bg-accent font-medium text-white" : "bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink"
              }`}
            >
              {formatDuration(m)}
            </button>
          ))}
          <label className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] ${custom ? "bg-accent-soft text-ink" : "bg-surface-2 text-ink-3"}`}>
            <input
              value={customText}
              onChange={(e) => {
                setCustomText(e.target.value.replace(/[^\d]/g, "").slice(0, 4));
                customSave.changed();
              }}
              onBlur={customSave.commit}
              onKeyDown={(e) => {
                if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              inputMode="numeric"
              placeholder="eigene"
              aria-label="Eigene Dauer in Minuten"
              className="tabular w-[42px] bg-transparent text-right outline-none placeholder:text-ink-3"
            />
            min
          </label>
        </div>
      </div>
    </div>
  );
}

import { Pause, Play } from "lucide-react";
import { startWork, pauseWork } from "../lib/actions";
import type { Task } from "../lib/types";
import { formatClock, formatWorked, liveSeconds, useNow } from "../lib/work";

/** Kann an der Aufgabe gearbeitet werden? (offen, nicht übersprungen) */
export const canWork = (task: Task) => !task.done && !task.skipped;

/** ▶ in der Zeile; während der Arbeit: laufende Zeit + Pause/Weiter. */
export function WorkControl({ task, checked }: { task: Task; checked: boolean }) {
  const running = task.runningSince !== null;
  const now = useNow(running && task.inProgress);
  if (checked || !canWork(task)) return null;
  if (!task.inProgress) {
    return (
      <button
        type="button"
        aria-label={`An „${task.title}“ arbeiten`}
        title="Starten – an dieser Aufgabe arbeiten"
        onClick={() => startWork(task)}
        className="grid size-7 place-items-center rounded-lg text-ink-3 opacity-0 transition hover:bg-accent-soft hover:text-accent-text focus-visible:opacity-100 group-hover/row:opacity-100"
      >
        <Play size={14} strokeWidth={2.2} />
      </button>
    );
  }
  const sec = liveSeconds(task, now);
  const est = task.durationMin ? task.durationMin * 60 : null;
  return (
    <div className="mr-0.5 flex items-center gap-1" data-testid="work-control">
      <span
        className={`tabular inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium ${
          running ? "bg-accent-soft text-accent-text" : "bg-surface-2 text-ink-2"
        }`}
        title={est ? `${formatWorked(sec)} von ${formatWorked(est)} geschätzt` : "Gearbeitete Zeit"}
        data-testid="work-clock"
      >
        {running ? (
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex size-1.5 rounded-full bg-accent" />
          </span>
        ) : (
          <Pause size={11} strokeWidth={2.4} />
        )}
        {formatClock(sec)}
        {est && <span className="font-normal opacity-70">/ {formatWorked(est)}</span>}
      </span>
      <button
        type="button"
        aria-label={running ? "Pausieren" : "Weiter"}
        title={running ? "Pause – Zeit anhalten" : "Weiter – Zeit läuft wieder"}
        onClick={() => (running ? pauseWork(task) : startWork(task))}
        className="grid size-7 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        {running ? <Pause size={14} strokeWidth={2.2} /> : <Play size={14} strokeWidth={2.2} />}
      </button>
    </div>
  );
}

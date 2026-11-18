import { motion } from "motion/react";

/**
 * Fortschritt eines Tages. Übersprungenes füllt den Ring grau auf: Es ist
 * nichts mehr offen, aber eben auch nicht erledigt.
 */
export function ProgressRing({
  done, skipped = 0, postponed = 0, total: tasks, size = 44,
}: { done: number; skipped?: number; postponed?: number; total: number; size?: number }) {
  // Verschobenes war für diesen Tag geplant und zählt wie Übersprungenes als nicht geschafft
  const total = tasks + postponed;
  skipped += postponed;
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const p = total ? done / total : 0;
  const ps = total ? (done + skipped) / total : 0;
  const allDone = total > 0 && done === total;
  const finished = total > 0 && done + skipped === total;
  return (
    <div className="flex items-center gap-3" data-testid="progress">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={4} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--text-3)"
          strokeOpacity={0.45}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - ps), opacity: skipped ? 1 : 0 }}
          transition={{ duration: 0.5, ease: [0.25, 0.8, 0.3, 1] }}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={finished ? "var(--success)" : "var(--accent)"}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - p), opacity: done ? 1 : 0 }}
          transition={{ duration: 0.5, ease: [0.25, 0.8, 0.3, 1] }}
        />
      </svg>
      <div className="leading-tight">
        <div className="tabular text-[15px] font-semibold text-ink">
          {done}
          <span className="font-normal text-ink-3"> / {total}</span>
        </div>
        <div className="text-[12px] text-ink-3">
          {allDone ? "Alles erledigt" : finished ? "Nichts mehr offen" : "erledigt"}
          {skipped - postponed > 0 && ` · ${skipped - postponed} übersprungen`}
          {postponed > 0 && ` · ${postponed} verschoben`}
        </div>
      </div>
    </div>
  );
}

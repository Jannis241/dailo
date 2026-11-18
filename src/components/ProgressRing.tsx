import { motion } from "motion/react";

/** Fortschritt der Hauptaufgaben eines Tages. */
export function ProgressRing({ done, total, size = 44 }: { done: number; total: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const p = total ? done / total : 0;
  const complete = total > 0 && done === total;
  return (
    <div className="flex items-center gap-3">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={4} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={complete ? "var(--success)" : "var(--accent)"}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - p) }}
          transition={{ duration: 0.5, ease: [0.25, 0.8, 0.3, 1] }}
        />
      </svg>
      <div className="leading-tight">
        <div className="tabular text-[15px] font-semibold text-ink">
          {done}
          <span className="font-normal text-ink-3"> / {total}</span>
        </div>
        <div className="text-[12px] text-ink-3">{complete ? "Alles erledigt" : "erledigt"}</div>
      </div>
    </div>
  );
}

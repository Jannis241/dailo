/** Bausteine der Statistik-Seite. */
import type { ReactNode } from "react";

export function MiniStat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <div className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
      <div className="text-[12px] text-ink-3">{label}</div>
    </div>
  );
}

export function SubTitle({ children }: { children: ReactNode }) {
  return <div className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">{children}</div>;
}

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-surface shadow-card ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, sub, icon }: { children: ReactNode; sub?: string; icon?: ReactNode }) {
  return (
    <div>
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        {icon && <span className="text-accent-text">{icon}</span>}
        {children}
      </h2>
      {sub && <p className="mt-0.5 text-[12px] text-ink-3">{sub}</p>}
    </div>
  );
}

export function Tile({
  label, value, sub, icon, hint, meter,
}: { label: string; value: ReactNode; sub?: string; icon?: ReactNode; hint?: string; meter?: number }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-[12px] text-ink-2" title={hint}>
        {icon && <span className="text-ink-3">{icon}</span>}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1.5 text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
      {meter !== undefined && (
        <div className="mt-2 h-1.5 rounded-full bg-surface-2">
          <div className="h-1.5 rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.round(meter * 100)}%` }} />
        </div>
      )}
      {sub && <div className="mt-1 truncate text-[11.5px] text-ink-3">{sub}</div>}
    </Card>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="grid min-h-[140px] place-items-center px-6 text-center text-[12.5px] text-ink-3">{children}</div>;
}

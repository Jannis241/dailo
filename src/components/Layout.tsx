import type { ReactNode } from "react";

export function ViewHeader({
  eyebrow, title, subtitle, right,
}: { eyebrow?: string; title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-accent-text">{eyebrow}</div>}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.015em] text-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-[560px] text-[13px] leading-relaxed text-ink-2">{subtitle}</p>}
      </div>
      {right}
    </header>
  );
}

export function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-3 grid size-11 place-items-center rounded-2xl bg-accent-softer text-accent-text">{icon}</div>
      <div className="text-[14px] font-medium text-ink-2">{title}</div>
      {text && <div className="mt-1 max-w-[340px] text-[13px] leading-relaxed text-ink-3">{text}</div>}
    </div>
  );
}

/** Zentrierte Inhaltsspalte einer Ansicht. */
export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={`mx-auto w-full px-6 pb-24 sm:px-10 ${wide ? "max-w-[860px]" : "max-w-[760px]"}`}>{children}</div>;
}

import { CalendarDays, ChartColumn, Inbox, Pause, Repeat, Settings2, Sun, Timer } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { api } from "../lib/api";
import { dayOfMonth } from "../lib/dates";
import { useLive, useStore, type View } from "../lib/store";
import type { Task } from "../lib/types";
import { formatClock, liveSeconds, useNow } from "../lib/work";

const ITEMS: { view: View; label: string; icon: ReactNode; key: string }[] = [
  { view: "today", label: "Heute", icon: <Sun size={17} />, key: "1" },
  { view: "week", label: "Wochenübersicht", icon: <CalendarDays size={17} />, key: "2" },
  { view: "general", label: "Allgemein", icon: <Inbox size={17} />, key: "3" },
  { view: "daily", label: "Daily Aufgaben", icon: <Repeat size={17} />, key: "4" },
  { view: "stats", label: "Statistik", icon: <ChartColumn size={17} />, key: "5" },
  { view: "settings", label: "Einstellungen", icon: <Settings2 size={17} />, key: "6" },
];

export function Sidebar({ compact }: { compact: boolean }) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const today = useStore((s) => s.today);
  const selectDate = useStore((s) => s.selectDate);
  const todays = useLive(() => api.daySummaries(today, today), [today]);
  const general = useLive(() => api.listGeneral(), []);
  // Übersprungenes ist für heute erledigt, auch wenn es nicht geschafft wurde
  const openToday = todays?.[0] ? todays[0].total - todays[0].done - todays[0].skipped : 0;
  const openGeneral = general?.filter((t) => !t.done).length ?? 0;
  const counts: Partial<Record<View, number>> = { today: openToday, general: openGeneral };

  return (
    <nav
      className={`flex h-full shrink-0 flex-col bg-bg transition-[width] duration-200 ${compact ? "w-[68px]" : "w-[212px]"}`}
      aria-label="Hauptnavigation"
    >
      <div data-tauri-drag-region className="h-[52px] shrink-0" />
      <div className={`mb-3 flex items-center gap-2 ${compact ? "justify-center" : "px-5"}`} data-tauri-drag-region>
        <Logo />
        {!compact && <span className="text-[15px] font-semibold tracking-[-0.01em]">Dailo</span>}
      </div>
      <ul className={`flex flex-col gap-0.5 ${compact ? "px-2.5" : "px-3"}`}>
        {ITEMS.map((item) => {
          const active = view === item.view;
          const count = counts[item.view];
          return (
            <li key={item.view} className={item.view === "stats" ? "mt-3" : ""}>
              <button
                type="button"
                onClick={() => {
                  if (item.view === "week" && view !== "week") selectDate(today);
                  setView(item.view);
                }}
                aria-current={active ? "page" : undefined}
                aria-label={item.label}
                title={compact ? `${item.label} (⌘${item.key})` : `⌘${item.key}`}
                className={`relative flex h-9 w-full items-center gap-3 rounded-lg text-[13px] transition-colors ${
                  compact ? "justify-center" : "px-3"
                } ${active ? "font-medium text-ink" : "text-ink-2 hover:bg-black/[0.035] hover:text-ink dark:hover:bg-white/[0.04]"}`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-active"
                    className="absolute inset-0 rounded-lg bg-surface shadow-card"
                    transition={{ duration: 0.22, ease: [0.25, 0.8, 0.3, 1] }}
                  />
                )}
                <span className={`relative ${active ? "text-accent" : ""}`}>
                  {item.view === "today" ? <TodayIcon day={today ? dayOfMonth(today) : 1} active={active} /> : item.icon}
                </span>
                {!compact && <span className="relative flex-1 truncate text-left">{item.label}</span>}
                {!compact && !!count && (
                  <span className="tabular relative text-[12px] font-normal text-ink-3">{count}</span>
                )}
                {compact && !!count && item.view === "today" && (
                  <span className="absolute right-2 top-1.5 size-1.5 rounded-full bg-accent" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <WorkIndicator compact={compact} />
      <div className="flex-1" data-tauri-drag-region />
    </nav>
  );
}

/** Was gerade in Arbeit ist – von überall mit einem Klick erreichbar. */
function WorkIndicator({ compact }: { compact: boolean }) {
  const active = useLive(() => api.activeWork(), []);
  if (!active) return null;
  return <WorkIndicatorCard task={active} compact={compact} />;
}

function WorkIndicatorCard({ task, compact }: { task: Task; compact: boolean }) {
  const today = useStore((s) => s.today);
  const setView = useStore((s) => s.setView);
  const selectDate = useStore((s) => s.selectDate);
  const running = task.runningSince !== null;
  const now = useNow(running);
  const clock = formatClock(liveSeconds(task, now));
  const go = () => {
    if (task.date === null) setView("general");
    else if (task.date === today) setView("today");
    else {
      selectDate(task.date);
      setView("week");
    }
  };
  const label = `In Arbeit: „${task.title}“ · ${clock}${running ? "" : " (pausiert)"}`;
  return (
    <div className={`mt-4 ${compact ? "px-2.5" : "px-3"}`}>
      <button
        type="button"
        onClick={go}
        aria-label={label}
        title={label}
        data-testid="work-indicator"
        className={`flex w-full items-center gap-2.5 rounded-lg border border-accent/30 bg-accent-softer text-left transition-colors hover:bg-accent-soft ${
          compact ? "h-9 justify-center" : "px-3 py-2"
        }`}
      >
        <span className={`grid shrink-0 place-items-center ${running ? "text-accent" : "text-ink-3"}`}>
          {running ? <Timer size={15} /> : <Pause size={15} />}
        </span>
        {!compact && (
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-medium text-accent-text">{running ? "In Arbeit" : "Pausiert"}</span>
            <span className="block truncate text-[12px] text-ink">{task.title}</span>
          </span>
        )}
        {!compact && <span className="tabular shrink-0 text-[12px] text-ink-2">{clock}</span>}
      </button>
    </div>
  );
}

/** Kalenderblatt-Symbol mit aktuellem Tag. */
function TodayIcon({ day, active }: { day: number; active: boolean }) {
  return (
    <span className="relative grid size-[17px] place-items-center">
      <svg viewBox="0 0 18 18" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
        <rect x="1.8" y="2.8" width="14.4" height="13.4" rx="3" />
        <path d="M1.8 6.6h14.4" />
      </svg>
      <span className={`tabular absolute top-[6.5px] text-[8px] font-bold leading-none ${active ? "" : ""}`}>{day}</span>
    </span>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path d="M9.5 16.5l4.2 4.2L22.5 11.8" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

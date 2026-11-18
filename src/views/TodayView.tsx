import { ArrowRight, ChevronDown, History } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { DragBoard } from "../components/DragBoard";
import { Page, ViewHeader } from "../components/Layout";
import { ProgressRing } from "../components/ProgressRing";
import { TaskItem } from "../components/TaskItem";
import { api } from "../lib/api";
import { formatLong } from "../lib/dates";
import { mutate, useLive, useStore } from "../lib/store";
import { DayPanel } from "./DayPanel";

export function TodayView() {
  const today = useStore((s) => s.today);
  const [d, m] = formatLong(today, today).split(", ");
  return (
    <DragBoard>
      <Page>
        <DayPanel
          date={today}
          header={(tasks) => (
            <ViewHeader
              eyebrow={d}
              title={m}
              right={tasks.length > 0 && <ProgressRing done={tasks.filter((t) => t.done).length} total={tasks.length} />}
            />
          )}
          between={<Overdue today={today} />}
        />
      </Page>
    </DragBoard>
  );
}

/** Unerledigte manuelle Aufgaben früherer Tage – dezent und einklappbar. */
function Overdue({ today }: { today: string }) {
  const overdue = useLive(() => api.listOverdue(today), [today]);
  const toast = useStore((s) => s.toast);
  const [open, setOpen] = useState(false);
  if (!overdue?.length) return null;

  const moveAll = async () => {
    const ids = overdue.map((t) => ({ id: t.id, date: t.date }));
    await mutate(async () => {
      for (const t of ids) await api.moveTask(t.id, today);
    });
    toast({
      message: `${ids.length} ${ids.length === 1 ? "Aufgabe" : "Aufgaben"} auf heute verschoben`,
      action: {
        label: "Rückgängig",
        run: () =>
          void mutate(async () => {
            for (const t of ids) await api.moveTask(t.id, t.date);
          }),
      },
    });
  };

  return (
    <section className="mb-5 rounded-xl border border-line bg-surface-2/60">
      <div className="flex items-center gap-2 py-1.5 pl-2 pr-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] text-ink-2 hover:text-ink"
        >
          <History size={15} className="shrink-0 text-ink-3" />
          <span className="truncate">Offen von früheren Tagen</span>
          <span className="tabular rounded-full bg-surface-3 px-1.5 text-[11px] leading-[18px]">{overdue.length}</span>
          <ChevronDown size={14} className={`shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        <button
          type="button"
          onClick={moveAll}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium text-accent-text hover:bg-accent-soft"
        >
          Alle auf heute <ArrowRight size={12} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-2 pb-1">
              <AnimatePresence initial={false}>
                {overdue.map((t) => (
                  <TaskItem key={t.id} task={t} context="overdue" />
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

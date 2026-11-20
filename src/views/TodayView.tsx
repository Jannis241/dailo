import { ArrowDown, ArrowRight, ChevronDown, History, NotebookPen, SkipForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { DayCloseButton } from "../components/DayClose";
import { DragBoard } from "../components/DragBoard";
import { Page, ViewHeader } from "../components/Layout";
import { ProgressRing } from "../components/ProgressRing";
import { TaskItem } from "../components/TaskItem";
import { skipTasks, undoMove } from "../lib/actions";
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
          header={(tasks, postponed) => (
            <ViewHeader
              eyebrow={d}
              title={m}
              right={
                <div className="flex items-center gap-4">
                  <DayCloseButton tasks={tasks} />
                  {tasks.length + postponed.length > 0 && (
                    <ProgressRing
                      done={tasks.filter((t) => t.done).length}
                      skipped={tasks.filter((t) => t.skipped).length}
                      postponed={postponed.length}
                      total={tasks.length}
                    />
                  )}
                </div>
              }
            />
          )}
          between={
            <>
              <NoteReminder today={today} />
              <Overdue today={today} />
            </>
          }
        />
      </Page>
    </DragBoard>
  );
}

/**
 * Wurde für heute schon im Voraus etwas notiert, weist eine dezente Zeile oben
 * darauf hin – die Notiz selbst steht unten.
 */
function NoteReminder({ today }: { today: string }) {
  const note = useLive(() => api.getDayNote(today), [today]);
  if (!note?.writtenAhead || !note.text.trim()) return null;
  const preview = note.text.trim().split("\n")[0];
  return (
    <button
      type="button"
      data-testid="note-reminder"
      onClick={() => {
        const el = document.getElementById("day-note");
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        window.setTimeout(() => el?.querySelector("textarea")?.focus({ preventScroll: true }), 350);
      }}
      className="mb-3 flex w-full items-center gap-2.5 rounded-xl border border-accent/25 bg-accent-softer px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-accent-soft"
    >
      <NotebookPen size={15} className="shrink-0 text-accent-text" />
      <span className="shrink-0 font-medium text-ink">Für heute notiert:</span>
      <span className="min-w-0 flex-1 truncate text-ink-2">{preview}</span>
      <ArrowDown size={14} className="shrink-0 text-ink-3" />
    </button>
  );
}

/** Unerledigte manuelle Aufgaben früherer Tage – dezent und einklappbar. */
function Overdue({ today }: { today: string }) {
  const overdue = useLive(() => api.listOverdue(today), [today]);
  const toast = useStore((s) => s.toast);
  const [open, setOpen] = useState(false);
  if (!overdue?.length) return null;

  // Daily Aufgaben (z. B. über Mitternacht in Arbeit) bleiben an ihrem Tag
  const movable = overdue.filter((t) => t.kind !== "daily");
  const moveAll = async () => {
    const ids = movable.map((t) => ({ ...t }));
    await mutate(async () => {
      for (const t of ids) await api.moveTask(t.id, today);
    });
    toast({
      message: `${ids.length} ${ids.length === 1 ? "Aufgabe" : "Aufgaben"} auf heute verschoben`,
      action: {
        label: "Rückgängig",
        run: () =>
          void mutate(async () => {
            for (const t of ids) await undoMove(t);
          }),
      },
    });
  };

  return (
    <section className="mb-4 rounded-xl border border-line bg-surface-2/60">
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
          onClick={() => skipTasks(overdue)}
          title="Alle als bewusst nicht gemacht markieren – sie bleiben für die Statistik erhalten"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium text-ink-2 hover:bg-surface-3/70 hover:text-ink"
        >
          Alle überspringen <SkipForward size={12} />
        </button>
        {movable.length > 0 && (
        <button
          type="button"
          onClick={moveAll}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium text-accent-text hover:bg-accent-soft"
        >
          Alle auf heute <ArrowRight size={12} />
        </button>
        )}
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
                  <TaskItem key={t.id} task={t} context="overdue" group={overdue} />
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DayStrip } from "../components/DayStrip";
import { DragBoard } from "../components/DragBoard";
import { Page, ViewHeader } from "../components/Layout";
import { ProgressRing } from "../components/ProgressRing";
import { copyTask, moveTask } from "../lib/actions";
import { api } from "../lib/api";
import { addDays, diffDays, formatLong, formatRelative, windowStartFor } from "../lib/dates";
import { useLive, useStore } from "../lib/store";
import { DayPanel } from "./DayPanel";

export function WeekView() {
  const today = useStore((s) => s.today);
  const selected = useStore((s) => s.selectedDate);
  const select = useStore((s) => s.selectDate);
  const setView = useStore((s) => s.setView);
  const [start, setStart] = useState(() => windowStartFor(selected, today));
  const prev = useRef(selected);
  const direction = selected >= prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = selected;
  }, [selected]);

  // Ausgewählter Tag immer sichtbar halten (z. B. nach Tastatur-Navigation oder Tageswechsel)
  useEffect(() => {
    const d = diffDays(start, selected);
    if (d < 0 || d > 6) setStart(windowStartFor(selected, today));
  }, [selected, start, today]);

  const end = addDays(start, 6);
  const summaries = useLive(() => api.daySummaries(start, end), [start, end]);
  const summaryMap = useMemo(() => new Map((summaries ?? []).map((s) => [s.date, s])), [summaries]);

  const shift = (n: number) => {
    const s = addDays(start, n);
    setStart(s);
    select(s === windowStartFor(today, today) ? today : s);
  };

  const rel = formatRelative(selected, today);
  const isNamed = ["Heute", "Morgen", "Gestern"].includes(rel);

  return (
    // Tag oder „Allgemein“: verschieben, mit ⌥ kopieren (Daily Aufgaben bleiben an ihrem Tag)
    <DragBoard onDrop={(task, date, copy) => (copy && task.kind !== "daily" ? copyTask(task, date) : moveTask(task, date))}>
      <Page>
        <ViewHeader eyebrow="Wochenübersicht" title="Deine nächsten Tage" />
        <div className="mb-7">
          <DayStrip
            start={start}
            today={today}
            selected={selected}
            summaries={summaryMap}
            onSelect={select}
            onShift={shift}
            onJump={select}
            dropHint="Auf einen Tag oder auf Allgemein ziehen, um die Aufgabe dorthin zu verschieben – mit Wahltaste als Kopie"
            onOpenGeneral={() => setView("general")}
          />
        </div>

        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={selected}
            custom={direction}
            variants={{
              enter: (dir: number) => ({ opacity: 0, x: 14 * dir }),
              center: { opacity: 1, x: 0 },
              exit: (dir: number) => ({ opacity: 0, x: -14 * dir }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.16, ease: "easeOut" }}
          >
            <DayPanel
              date={selected}
              header={(tasks, postponed) => (
                <div className="mb-4 flex items-end justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="truncate text-[19px] font-semibold tracking-[-0.01em]">{formatLong(selected, today)}</h2>
                    <div className="mt-0.5 text-[12px] text-ink-3">
                      {isNamed ? rel : diffDays(today, selected) > 0 ? `in ${diffDays(today, selected)} Tagen` : `vor ${-diffDays(today, selected)} Tagen`}
                    </div>
                  </div>
                  {tasks.length + postponed.length > 0 && (
                    <ProgressRing
                      done={tasks.filter((t) => t.done).length}
                      skipped={tasks.filter((t) => t.skipped).length}
                      postponed={postponed.length}
                      total={tasks.length}
                      size={36}
                    />
                  )}
                </div>
              )}
            />
          </motion.div>
        </AnimatePresence>
      </Page>
    </DragBoard>
  );
}

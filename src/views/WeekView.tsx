import { useDndContext, useDroppable } from "@dnd-kit/core";
import { ChevronLeft, ChevronRight, Clock, NotebookPen } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddTaskInput } from "../components/AddTaskInput";
import { DayStrip, useOverplanned } from "../components/DayStrip";
import { DAY_SECTION_PREFIX, DragBoard } from "../components/DragBoard";
import { Page, ViewHeader } from "../components/Layout";
import { ProgressRing } from "../components/ProgressRing";
import { TaskList } from "../components/TaskList";
import { copyTask, moveTask } from "../lib/actions";
import { api } from "../lib/api";
import { addDays, diffDays, formatLong, formatRelative, onWeekday, range, windowStartFor } from "../lib/dates";
import { formatMinutes } from "../lib/stats";
import { attempt, useLive, useStore } from "../lib/store";
import type { DaySummary, Task, Template } from "../lib/types";
import { DayPanel } from "./DayPanel";

/**
 * Wochenübersicht: die 7 Tage der Leiste untereinander. Ein Klick auf einen Tag
 * in der Leiste springt zu ihm, ein Klick auf den Tageskopf öffnet den Tag mit
 * allem (Notiz, Stimmung, „Nicht gemacht“) – „← Woche“ führt zurück.
 */
export function WeekView() {
  const today = useStore((s) => s.today);
  const selected = useStore((s) => s.selectedDate);
  const select = useStore((s) => s.selectDate);
  const setView = useStore((s) => s.setView);
  const [start, setStart] = useState(() => windowStartFor(selected, today));
  // einzelner Tag geöffnet (sonst die Liste aller 7 Tage)
  const [detail, setDetail] = useState(false);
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

  // In der Liste zum gewählten Tag scrollen (Klick in der Leiste, Pfeiltasten, Sprung von woanders)
  const first = useRef(true);
  useEffect(() => {
    if (detail) return;
    const el = document.getElementById(`week-day-${selected}`);
    const scroller = document.getElementById("main-scroll");
    if (!el || !scroller) return;
    const smooth = !first.current;
    first.current = false;
    // der erste Tag steht direkt unter der Leiste – dafür muss nicht gescrollt werden
    if (!smooth && selected === start) return;
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 112;
    scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  }, [selected, detail, start]);

  const end = addDays(start, 6);
  const summaries = useLive(() => api.daySummaries(start, end), [start, end]);
  const summaryMap = useMemo(() => new Map((summaries ?? []).map((s) => [s.date, s])), [summaries]);
  const overplanned = useOverplanned(summaryMap, today);
  const templates = useLive(() => api.listTemplates(), []);
  const active = (templates ?? []).filter((t) => t.active);

  const shift = (n: number) => {
    const s = addDays(start, n);
    setStart(s);
    select(s === windowStartFor(today, today) ? today : s);
  };

  return (
    // Tag oder „Allgemein“: verschieben, mit ⌥ kopieren (Daily Aufgaben bleiben an ihrem Tag)
    <DragBoard onDrop={(task, date, copy) => (copy && task.kind !== "daily" ? copyTask(task, date) : moveTask(task, date))}>
      <Page>
        <ViewHeader eyebrow="Wochenübersicht" title="Deine nächsten Tage" />
        <div className="sticky -top-10 z-20 -mx-2 mb-4 bg-canvas px-2 pb-2 pt-2">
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
            overplanned={overplanned}
          />
        </div>

        {detail ? (
          <DayDetail selected={selected} today={today} direction={direction} onBack={() => setDetail(false)} />
        ) : (
          <div className="space-y-7" data-testid="week-list">
            {range(start, 7).map((d) => (
              <DaySection
                key={d}
                date={d}
                today={today}
                selected={d === selected}
                summary={summaryMap.get(d)}
                previews={d > today ? active.filter((t) => onWeekday(t.weekdays, d)) : []}
                onOpen={() => {
                  select(d);
                  setDetail(true);
                  document.getElementById("main-scroll")?.scrollTo({ top: 0 });
                }}
              />
            ))}
          </div>
        )}
      </Page>
    </DragBoard>
  );
}

/** Ein Tag in der Wochenliste: Kopf (öffnet den Tag), offene Aufgaben, „+ Aufgabe“. */
function DaySection({
  date, today, selected, summary, previews, onOpen,
}: {
  date: string;
  today: string;
  selected: boolean;
  summary?: DaySummary;
  previews: Template[];
  onOpen: () => void;
}) {
  const tasks = useLive(() => api.listDay(date), [date]);
  const postponed = useLive(() => (date <= today ? api.listPostponed(date) : Promise.resolve([])), [date, date <= today]);
  // Aufgabe eines anderen Tages hierher ziehen = auf diesen Tag verschieben
  const { active } = useDndContext();
  const dragging = active?.data.current?.task as Task | undefined;
  const blocked = !dragging || dragging.date === date || dragging.kind === "daily";
  const { setNodeRef, isOver } = useDroppable({ id: DAY_SECTION_PREFIX + date, disabled: blocked });

  const open = (tasks ?? []).filter((t) => !t.done && !t.skipped);
  const minutes = open.reduce((s, t) => s + (t.durationMin ?? 0), 0);
  const isPast = date < today;
  const rel = formatRelative(date, today);
  const named = ["Heute", "Morgen", "Gestern"].includes(rel);

  return (
    <section
      ref={setNodeRef}
      id={`week-day-${date}`}
      data-testid="week-day"
      data-date={date}
      className={`-mx-2 rounded-2xl px-2 pb-1 transition-[background-color,box-shadow] duration-150 ${
        isOver ? "bg-accent-softer shadow-[0_0_0_2px_var(--accent-soft)]" : ""
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        title="Tag öffnen – mit Notiz, Stimmung und „Nicht gemacht“"
        className="group/head flex w-full items-baseline justify-between gap-4 rounded-lg px-1 pb-1.5 pt-1 text-left"
      >
        <span className="min-w-0 truncate">
          <span className={`text-[15px] font-semibold tracking-[-0.01em] ${date === today ? "text-accent-text" : "text-ink"}`}>
            {formatLong(date, today)}
          </span>
          <span className="ml-2 text-[12px] text-ink-3">
            {named ? rel : diffDays(today, date) > 0 ? `in ${diffDays(today, date)} Tagen` : `vor ${-diffDays(today, date)} Tagen`}
          </span>
          {summary?.hasNote && <NotebookPen size={12} className="ml-2 inline -translate-y-px text-ink-3" aria-label="mit Notiz" />}
        </span>
        <span className="tabular flex shrink-0 items-center gap-3 text-[12px] text-ink-3">
          {tasks &&
            (isPast ? (
              tasks.length > 0 && <span>{tasks.filter((t) => t.done).length} von {tasks.length + (postponed?.length ?? 0)} erledigt</span>
            ) : (
              <>
                {open.length > 0 && <span>{open.length} offen</span>}
                {minutes > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Clock size={12} /> ≈ {formatMinutes(minutes)}
                  </span>
                )}
              </>
            ))}
          <span className="inline-flex items-center gap-0.5 text-ink-3 opacity-0 transition-opacity group-hover/head:opacity-100">
            Öffnen <ChevronRight size={13} />
          </span>
        </span>
      </button>
      {tasks && postponed && (
        <TaskList
          tasks={tasks}
          context="day"
          compact
          previews={previews}
          postponed={postponed}
          doneKey="week"
          empty={null}
          after={
            !isPast && (
              <AddTaskInput
                compact
                placeholder={date === today ? "Aufgabe für heute" : `Aufgabe für ${rel === "Morgen" ? "morgen" : formatLong(date, today).split(",")[0]}`}
                onSubmit={(title, cat, effort) => attempt(() => api.createTask(title, date, cat, effort))}
                autoFocusSignal={selected}
                suggest
              />
            )
          }
        />
      )}
    </section>
  );
}

/** Ein einzelner Tag mit allem – wie früher die Wochenübersicht. */
function DayDetail({ selected, today, direction, onBack }: { selected: string; today: string; direction: number; onBack: () => void }) {
  const rel = formatRelative(selected, today);
  const isNamed = ["Heute", "Morgen", "Gestern"].includes(rel);
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="-ml-1.5 mb-2 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        <ChevronLeft size={14} /> Woche
      </button>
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
    </div>
  );
}

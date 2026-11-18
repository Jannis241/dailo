import { useDndMonitor } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy, type SortingStrategy } from "@dnd-kit/sortable";
import { ArrowUpDown, Check, ChevronDown, Repeat, Timer } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { SORT_OPTIONS, sortTasks } from "../lib/sort";
import { formatMinutes } from "../lib/stats";
import { attempt, useStore } from "../lib/store";
import type { Task, Template } from "../lib/types";
import { CategoryLabel } from "./CategoryPicker";
import { MenuLabel, Popover } from "./Popover";
import { SortableTaskItem, TaskItem, type TaskContext } from "./TaskItem";

interface Props {
  tasks: Task[];
  context: TaskContext;
  /** Vorschau der Daily Aufgaben für zukünftige Tage (noch nicht erzeugt) */
  previews?: Template[];
  /** Schlüssel, unter dem der Zustand „Erledigt aufgeklappt“ gespeichert wird */
  doneKey?: string;
  empty?: ReactNode;
}

function readOpen(key: string) {
  try {
    return localStorage.getItem(`dailo-done-${key}`) !== "0";
  } catch {
    return true;
  }
}

/** Sortierbare Aufgabenliste mit einklappbarem Bereich „Erledigt“. */
export function TaskList({ tasks, context, previews = [], doneKey = "day", empty }: Props) {
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const sortMode = useStore((s) => s.sortMode);
  const categories = useStore((s) => s.categories);
  const manual = sortMode === "manual";
  const [order, setOrder] = useState(open);
  const [showDone, setShowDone] = useState(() => readOpen(doneKey));
  useEffect(() => setOrder(tasks.filter((t) => !t.done)), [tasks]);
  const shown = useMemo(() => sortTasks(order, sortMode, categories), [order, sortMode, categories]);

  useDndMonitor({
    onDragEnd: ({ active, over }) => {
      // Bei automatischer Sortierung gibt es keine eigene Reihenfolge zu ändern
      if (!manual || !over || active.id === over.id) return;
      const from = order.findIndex((t) => t.id === active.id);
      const to = order.findIndex((t) => t.id === over.id);
      if (from < 0 || to < 0) return;
      const next = arrayMove(order, from, to);
      setOrder(next);
      attempt(() => api.reorderTasks([...next, ...done].map((t) => t.id)));
    },
  });

  const toggleDone = () => {
    setShowDone((s) => {
      try {
        localStorage.setItem(`dailo-done-${doneKey}`, s ? "0" : "1");
      } catch {
        /* nur Komfort */
      }
      return !s;
    });
  };

  if (!tasks.length && !previews.length) return <>{empty}</>;

  return (
    <div>
      {open.length > 0 && <ListToolbar open={open} />}
      {!tasks.length && previews.length > 0 && (
        <div className="mb-1 px-1 text-[13px] text-ink-3">Noch keine besonderen Aufgaben für diesen Tag.</div>
      )}
      <SortableContext items={shown.map((t) => t.id)} strategy={manual ? verticalListSortingStrategy : noShift}>
        <AnimatePresence initial={false}>
          {shown.map((t) => (
            <SortableTaskItem key={t.id} task={t} context={context} />
          ))}
        </AnimatePresence>
      </SortableContext>

      {/* Daily Aufgaben zukünftiger Tage: unten, damit die tagesspezifischen Aufgaben im Fokus stehen */}
      {previews.length > 0 && (
        <div className="mt-4" data-testid="daily-previews">
          <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[12px] font-medium text-ink-3">
            <Repeat size={12} strokeWidth={2.2} />
            Daily Aufgaben
            <span className="font-normal">· werden an diesem Tag automatisch erstellt</span>
          </div>
          {previews.map((p) => (
            <PreviewRow key={p.id} template={p} />
          ))}
        </div>
      )}

      {done.length > 0 && (
        <div className="mt-4">
          <button
            type="button"
            onClick={toggleDone}
            aria-expanded={showDone}
            className="mb-1.5 flex items-center gap-1.5 rounded-md px-1 py-1 text-[12px] font-medium text-ink-3 hover:text-ink-2"
          >
            <ChevronDown size={14} className={`transition-transform duration-200 ${showDone ? "" : "-rotate-90"}`} />
            Erledigt
            <span className="tabular rounded-full bg-surface-3 px-1.5 text-[11px] leading-[18px] text-ink-2">{done.length}</span>
          </button>
          <AnimatePresence initial={false}>
            {showDone && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <AnimatePresence initial={false}>
                  {done.map((t) => (
                    <TaskItem key={t.id} task={t} context={context} />
                  ))}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

/** Beim automatischen Sortieren weichen die anderen Aufgaben beim Ziehen nicht aus. */
const noShift: SortingStrategy = () => null;

/** Zeile über der Liste: offene Aufgaben, geschätzte Zeit, Sortierung. */
function ListToolbar({ open }: { open: Task[] }) {
  const sortMode = useStore((s) => s.sortMode);
  const setSortMode = useStore((s) => s.setSortMode);
  const [menu, setMenu] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const minutes = open.reduce((s, t) => s + (t.durationMin ?? 0), 0);
  const withDuration = open.filter((t) => t.durationMin !== null).length;
  const current = SORT_OPTIONS.find((o) => o.key === sortMode) ?? SORT_OPTIONS[0];
  return (
    <div className="-mt-1 mb-2 flex items-center justify-between gap-3 px-1 text-[12px] text-ink-3">
      <span className="flex min-w-0 items-center gap-3 truncate">
        <span className="tabular">{open.length} offen</span>
        {minutes > 0 && (
          <span
            className="tabular inline-flex items-center gap-1"
            title={withDuration < open.length ? `Summe der ${withDuration} Aufgaben mit geschätzter Dauer` : "Summe der geschätzten Dauer"}
          >
            <Timer size={12} /> ≈ {formatMinutes(minutes)}
            {withDuration < open.length && "+"}
          </span>
        )}
      </span>
      <button
        ref={anchor}
        type="button"
        onClick={() => setMenu((m) => !m)}
        aria-label={`Sortierung: ${current.short}`}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 transition-colors hover:bg-surface-2 hover:text-ink-2 ${
          sortMode !== "manual" ? "text-accent-text" : ""
        }`}
      >
        <ArrowUpDown size={13} />
        {current.short}
      </button>
      <Popover open={menu} onClose={() => setMenu(false)} anchor={anchor} width={236}>
        <MenuLabel>Sortieren</MenuLabel>
        {SORT_OPTIONS.map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={() => {
              setSortMode(o.key);
              setMenu(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] hover:bg-surface-2"
          >
            <span className="flex-1">{o.label}</span>
            {o.key === sortMode && <Check size={14} className="text-accent" />}
          </button>
        ))}
        <p className="px-2.5 pb-1 pt-1.5 text-[11px] leading-snug text-ink-3">
          Gilt für alle Listen. Aufgaben ohne Angabe stehen am Ende. Ziehen zum Umsortieren geht nur bei „Manuell“.
        </p>
      </Popover>
    </div>
  );
}

function PreviewRow({ template }: { template: Template }) {
  const categories = useStore((s) => s.categories);
  const category = categories.find((c) => c.id === template.categoryId);
  return (
    <div
      className="mb-1.5 flex min-h-[40px] items-center gap-3 rounded-xl border border-dashed border-line-strong py-1.5 pl-3.5 pr-3"
      title="Daily Aufgabe – wird an diesem Tag automatisch erstellt"
    >
      <span className="size-[18px] shrink-0 rounded-full border-[1.5px] border-dashed border-ink-3/70" />
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="truncate text-[13.5px] text-ink-2">{template.title}</span>
        {category && <CategoryLabel category={category} />}
      </div>
    </div>
  );
}

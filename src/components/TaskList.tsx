import { useDndMonitor } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy, type SortingStrategy } from "@dnd-kit/sortable";
import { ArrowRight, ArrowUpDown, Check, ChevronDown, Inbox, Repeat, Timer } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { SORT_OPTIONS, sortTasks } from "../lib/sort";
import { formatMinutes } from "../lib/stats";
import { attempt, useStore } from "../lib/store";
import { formatRelativeInline } from "../lib/dates";
import type { Postponed, Task, Template } from "../lib/types";
import { CategoryLabel } from "./CategoryPicker";
import { MenuLabel, Popover } from "./Popover";
import { SortableTaskItem, TaskItem, type TaskContext } from "./TaskItem";

interface Props {
  tasks: Task[];
  context: TaskContext;
  /** Vorschau der Daily Aufgaben für zukünftige Tage (noch nicht erzeugt) */
  previews?: Template[];
  /** von diesem Tag weg verschobene Aufgaben (zählen hier als nicht geschafft) */
  postponed?: Postponed[];
  /** Schlüssel, unter dem der Zustand „Erledigt aufgeklappt“ gespeichert wird */
  doneKey?: string;
  empty?: ReactNode;
}

const isOpen = (t: Task) => !t.done && !t.skipped;

/** Sortierbare Aufgabenliste mit einklappbaren Bereichen „Erledigt“ und „Übersprungen“. */
export function TaskList({ tasks, context, previews = [], postponed = [], doneKey = "day", empty }: Props) {
  const open = tasks.filter(isOpen);
  const done = tasks.filter((t) => t.done);
  const skipped = tasks.filter((t) => t.skipped && !t.done);
  const sortMode = useStore((s) => s.sortMode);
  const categories = useStore((s) => s.categories);
  const manual = sortMode === "manual";
  const [order, setOrder] = useState(open);
  useEffect(() => setOrder(tasks.filter(isOpen)), [tasks]);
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
      attempt(() => api.reorderTasks([...next, ...done, ...skipped].map((t) => t.id)));
    },
  });

  if (!tasks.length && !previews.length && !postponed.length) return <>{empty}</>;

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

      <Collapsible title="Erledigt" items={done} context={context} storageKey={`dailo-done-${doneKey}`} />
      <Collapsible
        title="Übersprungen"
        items={skipped}
        context={context}
        storageKey={`dailo-skipped-${doneKey}`}
        hint="Nicht gemacht – übersprungen oder auf später verschoben. Zählt in der Statistik als nicht geschafft."
        extra={postponed.map((p) => (
          <PostponedRow key={`p${p.taskId}`} item={p} />
        ))}
      />
    </div>
  );
}

function readOpen(key: string) {
  try {
    return localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}

/** Einklappbarer Bereich unter der Liste (Zustand wird pro Bereich gemerkt). */
function Collapsible({
  title, items, context, storageKey, hint, extra = [],
}: { title: string; items: Task[]; context: TaskContext; storageKey: string; hint?: string; extra?: ReactNode[] }) {
  const [show, setShow] = useState(() => readOpen(storageKey));
  if (!items.length && !extra.length) return null;
  const toggle = () =>
    setShow((s) => {
      try {
        localStorage.setItem(storageKey, s ? "0" : "1");
      } catch {
        /* nur Komfort */
      }
      return !s;
    });
  return (
    <div className="mt-4" data-testid={`section-${title.toLowerCase()}`}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={show}
        title={hint}
        className="mb-1.5 flex items-center gap-1.5 rounded-md px-1 py-1 text-[12px] font-medium text-ink-3 hover:text-ink-2"
      >
        <ChevronDown size={14} className={`transition-transform duration-200 ${show ? "" : "-rotate-90"}`} />
        {title}
        <span className="tabular rounded-full bg-surface-3 px-1.5 text-[11px] leading-[18px] text-ink-2">{items.length + extra.length}</span>
      </button>
      <AnimatePresence initial={false}>
        {show && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <AnimatePresence initial={false}>
              {items.map((t) => (
                <TaskItem key={t.id} task={t} context={context} />
              ))}
            </AnimatePresence>
            {extra}
          </motion.div>
        )}
      </AnimatePresence>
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

/** Eine von diesem Tag weg verschobene Aufgabe – ein Klick führt dorthin, wo sie jetzt steht. */
function PostponedRow({ item }: { item: Postponed }) {
  const today = useStore((s) => s.today);
  const categories = useStore((s) => s.categories);
  const setView = useStore((s) => s.setView);
  const selectDate = useStore((s) => s.selectDate);
  const category = categories.find((c) => c.id === item.categoryId);
  const where = item.toDate ? `Verschoben auf ${formatRelativeInline(item.toDate, today)}` : "In die allgemeinen Aufgaben verschoben";
  const go = () => {
    if (item.currentDate === null) setView("general");
    else if (item.currentDate === today) setView("today");
    else {
      selectDate(item.currentDate);
      setView("week");
    }
  };
  return (
    <div className="pb-1.5">
      <button
        type="button"
        onClick={go}
        data-postponed-title={item.title}
        title="Zur Aufgabe springen"
        className="group/pp flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-line bg-surface py-2 pl-3.5 pr-3 text-left shadow-card transition-colors hover:border-line-strong"
      >
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-ink-2">
          {item.toDate ? <ArrowRight size={11} strokeWidth={2.4} /> : <Inbox size={11} strokeWidth={2.2} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] text-ink-3">{item.title}</span>
          <span className="mt-0.5 flex items-center gap-3 truncate text-[12px] text-ink-3">
            <span className="text-ink-2">{where}</span>
            {item.done && <span className="text-success">dort erledigt</span>}
            {category && <CategoryLabel category={category} />}
          </span>
        </span>
        <ArrowRight size={14} className="shrink-0 text-ink-3 opacity-0 transition-opacity group-hover/pp:opacity-100" />
      </button>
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

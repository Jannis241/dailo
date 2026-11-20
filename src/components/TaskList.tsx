import { useDndContext, useDndMonitor, useDroppable } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ArrowDown, ArrowRight, ArrowUpDown, Check, CheckCheck, ChevronDown, Clock, Gauge, Inbox, Repeat, Timer, Undo2 } from "lucide-react";
import { doneTime, useNow } from "../lib/work";
import type { Capacity } from "../lib/analyses";
import { weekdayName } from "../lib/dates";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { SORT_OPTIONS, sortTasks } from "../lib/sort";
import { formatMinutes } from "../lib/stats";
import { attempt, useStore } from "../lib/store";
import { formatRelativeInline } from "../lib/dates";
import { releaseWork, restorePostponed } from "../lib/actions";
import type { EstimateFactor, FactWork, Postponed, Task, Template } from "../lib/types";
import { formatFactor, workOnDay } from "../lib/workStats";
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
  /** heute deutlich mehr geplant als sonst geschafft → dezenter Hinweis */
  capacity?: { plannedMin: number; capacity: Capacity };
  /** Tagesliste: Tag und Arbeitssitzungen dieses Tages (für „geschafft“) */
  day?: { date: string; work: FactWork[] };
  /** Wochenliste: ohne Kennzahlenzeile, „Erledigt“ und „Nicht gemacht“ zunächst eingeklappt */
  compact?: boolean;
  /** direkt unter den offenen Aufgaben (z. B. „+ Aufgabe“ in der Wochenliste) */
  after?: ReactNode;
  /** persönlicher Schätzfaktor – zeigt neben der geplanten Zeit die realistische */
  factor?: EstimateFactor | null;
}

/** offen und nicht gerade in Arbeit (die steht getrennt oben) */
const isOpen = (t: Task) => !t.done && !t.skipped && !t.inProgress;

/** Ablagezone über den offenen Aufgaben – für die Aufgabe „In Arbeit“. */
const OPEN_ZONE = "open-zone";

/** Sortierbare Aufgabenliste mit einklappbaren Bereichen „Erledigt“ und „Nicht gemacht“. */
export function TaskList({ tasks, context, previews = [], postponed = [], doneKey = "day", empty, capacity, day, compact = false, after, factor }: Props) {
  // gerade aus „In Arbeit“ gezogen: bis die neuen Daten da sind schon als offen zeigen (kein Zurückspringen)
  const [released, setReleased] = useState<number | null>(null);
  useEffect(() => setReleased(null), [tasks]);
  const open = tasks.filter((t) => isOpen(t) || (t.id === released && !t.done && !t.skipped));
  const working = tasks.filter((t) => t.inProgress && !t.done && !t.skipped && t.id !== released);
  const done = tasks.filter((t) => t.done);
  const skipped = tasks.filter((t) => t.skipped && !t.done);
  const sortMode = useStore((s) => s.sortMode);
  const categories = useStore((s) => s.categories);
  const freeze = useStore((s) => s.sortFreeze);
  const freezeSort = useStore((s) => s.freezeSort);
  const manual = sortMode === "manual";
  const [order, setOrder] = useState(open);
  useEffect(() => setOrder(tasks.filter(isOpen)), [tasks]);
  const shown = useMemo(() => sortTasks(order, sortMode, categories), [order, sortMode, categories]);

  // Sortierung wurde durch Ziehen auf „Manuell“ umgestellt: Die bisher
  // angezeigte Reihenfolge bleibt stehen (noch im selben Render, kein Springen).
  const [seenFreeze, setSeenFreeze] = useState(freeze.n);
  if (freeze.n !== seenFreeze) {
    setSeenFreeze(freeze.n);
    const byId = new Map(order.map((t) => [t.id, t]));
    const dragged = freeze.ids.length === order.length && freeze.ids.every((id) => byId.has(id));
    setOrder(dragged ? freeze.ids.map((id) => byId.get(id)!) : sortTasks(order, freeze.from, categories));
  }

  useDndMonitor({
    onDragEnd: ({ active, over }) => {
      if (!over || active.id === over.id) return;
      // Aufgabe aus „In Arbeit“ zu den offenen gezogen → nicht mehr in Arbeit (an dieser Stelle)
      const w = working.find((t) => t.id === active.id);
      if (w) {
        const at = over.id === OPEN_ZONE ? 0 : shown.findIndex((t) => t.id === over.id);
        if (at < 0) return;
        const next = [...shown];
        next.splice(at, 0, w);
        setReleased(w.id);
        setOrder(next);
        releaseWork(w, manual ? [...next, ...done, ...skipped].map((t) => t.id) : null);
        return;
      }
      const from = shown.findIndex((t) => t.id === active.id);
      // über der Aufgabe „In Arbeit“ losgelassen = ganz nach oben
      const to = working.some((t) => t.id === over.id) ? 0 : shown.findIndex((t) => t.id === over.id);
      if (from < 0 || to < 0) return;
      reorder(arrayMove(shown, from, to));
    },
  });

  /**
   * Neue eigene Reihenfolge (Ziehen oder ⌥↑/↓). Bei automatischer Sortierung wird
   * das gerade Sichtbare überall zur eigenen Reihenfolge, nur die bewegte Aufgabe wandert.
   */
  const reorder = (next: Task[]) => {
    const ids = [...next, ...working, ...done, ...skipped].map((t) => t.id);
    if (manual) {
      setOrder(next);
      attempt(() => api.reorderTasks(ids));
      return;
    }
    const mode = sortMode;
    freezeSort(next.map((t) => t.id));
    attempt(async () => {
      await api.freezeSort(mode);
      await api.reorderTasks(ids);
    });
  };
  /** ⌥↑/↓ auf einer offenen Aufgabe: eine Position weiter – der Fokus bleibt auf ihr */
  const shift = (task: Task, dir: -1 | 1) => {
    const from = shown.findIndex((t) => t.id === task.id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= shown.length) return;
    reorder(arrayMove(shown, from, to));
  };

  if (!tasks.length && !previews.length && !postponed.length) return <>{empty}{after}</>;

  return (
    <div>
      {working.length > 0 && (
        <div className="mb-4" data-testid="section-in-arbeit">
          <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[12px] font-medium text-accent-text">
            <Timer size={12} strokeWidth={2.2} />
            In Arbeit
          </div>
          <SortableContext items={working.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <AnimatePresence initial={false}>
              {working.map((t) => (
                <SortableTaskItem key={t.id} task={t} context={context} group={working} />
              ))}
            </AnimatePresence>
          </SortableContext>
        </div>
      )}
      {!compact && (open.length + working.length > 0 || (day && (day.work.length > 0 || tasks.some(hasDoneTime)))) && (
        <ListToolbar open={[...working, ...open]} all={day ? tasks : null} day={day} capacity={capacity} factor={factor} />
      )}
      {!compact && !tasks.length && previews.length > 0 && (
        <div className="mb-1 px-1 text-[13px] text-ink-3">Noch keine besonderen Aufgaben für diesen Tag.</div>
      )}
      <SortableContext items={shown.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <AnimatePresence initial={false}>
          {shown.map((t) => (
            <SortableTaskItem key={t.id} task={t} context={context} group={shown} onShift={shift} />
          ))}
        </AnimatePresence>
      </SortableContext>
      {after}

      {/* Daily Aufgaben zukünftiger Tage: unten, damit die tagesspezifischen Aufgaben im Fokus stehen */}
      {previews.length > 0 && <DailyPreviews previews={previews} />}

      <Collapsible title="Erledigt" testId="section-erledigt" items={done} context={context} storageKey={`dailo-done-${doneKey}`} defaultOpen={!compact} />
      <Collapsible
        title="Nicht gemacht"
        testId="section-nicht-gemacht"
        items={skipped}
        context={context}
        storageKey={`dailo-skipped-${doneKey}`}
        defaultOpen={!compact}
        hint="Übersprungen oder von diesem Tag weg verschoben. Zählt in der Statistik ehrlich als nicht geschafft."
        extra={postponed.map((p) => (
          <PostponedRow key={`p${p.taskId}`} item={p} />
        ))}
      />
    </div>
  );
}

function readOpen(key: string, fallback: boolean) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v !== "0";
  } catch {
    return fallback;
  }
}

/** Einklappbarer Bereich unter der Liste (Zustand wird pro Bereich gemerkt). */
function Collapsible({
  title, testId, items, context, storageKey, hint, extra = [], defaultOpen = true,
}: {
  title: string;
  testId: string;
  items: Task[];
  context: TaskContext;
  storageKey: string;
  hint?: string;
  extra?: ReactNode[];
  defaultOpen?: boolean;
}) {
  const [show, setShow] = useState(() => readOpen(storageKey, defaultOpen));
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
    <div className="mt-4" data-testid={testId}>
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
                <TaskItem key={t.id} task={t} context={context} group={items} />
              ))}
            </AnimatePresence>
            {extra}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Trägt die Aufgabe mit ihrer Schätzung zur geschafften Zeit bei? (abgehakt, nie gemessen) */
const hasDoneTime = (t: Task) => t.done && t.durationMin !== null;

/** Zeile über der Liste: offene Aufgaben, geschätzte Zeit, geschaffte Zeit, Sortierung. */
function ListToolbar({
  open, all, day, capacity, factor,
}: {
  open: Task[];
  all: Task[] | null;
  day?: Props["day"];
  capacity?: Props["capacity"];
  factor?: EstimateFactor | null;
}) {
  // geschaffte Zeit des Tages – läuft gerade eine Messung, zählt sie live mit
  const now = useNow(!!day?.work.some((w) => !w.manual && w.end === null), 15_000);
  const achieved = all && day ? doneTime(all, workOnDay(day.work, day.date, now)) : null;
  const today = useStore((s) => s.today);
  // Wird die Aufgabe „In Arbeit“ gezogen, wird diese Zeile zur Ablagezone (gleiche Höhe – nichts springt)
  const { active } = useDndContext();
  const releasing = !!(active?.data.current?.task as Task | undefined)?.inProgress;
  const { setNodeRef, isOver } = useDroppable({ id: OPEN_ZONE, disabled: !releasing });
  const sortMode = useStore((s) => s.sortMode);
  const setSortMode = useStore((s) => s.setSortMode);
  const [menu, setMenu] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const minutes = open.reduce((s, t) => s + (t.durationMin ?? 0), 0);
  const withDuration = open.filter((t) => t.durationMin !== null).length;
  const current = SORT_OPTIONS.find((o) => o.key === sortMode) ?? SORT_OPTIONS[0];
  if (releasing)
    return (
      <div
        ref={setNodeRef}
        data-testid="release-zone"
        className={`-mt-1 mb-2 flex h-7 items-center justify-center gap-1.5 rounded-lg border border-dashed text-[12px] font-medium transition-colors ${
          isOver ? "border-accent bg-accent-soft text-accent-text" : "border-line-strong text-ink-2"
        }`}
      >
        <ArrowDown size={13} /> Hier loslassen: nicht mehr in Arbeit
      </div>
    );
  return (
    <div className="-mt-1 mb-2 flex items-center justify-between gap-3 px-1 text-[12px] text-ink-3">
      <span className="flex min-w-0 items-center gap-3 truncate">
        <span className="tabular">{open.length} offen</span>
        {minutes > 0 && (
          <span
            className="tabular inline-flex items-center gap-1"
            title={withDuration < open.length ? `Summe der ${withDuration} Aufgaben mit geschätzter Dauer` : "Summe der geschätzten Dauer"}
          >
            <Clock size={12} /> ≈ {formatMinutes(minutes)}
            {withDuration < open.length && <span className="text-ink-3/80">· {open.length - withDuration} ohne Dauer</span>}
          </span>
        )}
        {minutes > 0 && factor && Math.abs(factor.factor - 1) >= 0.1 && (
          <span
            className="tabular inline-flex items-center text-ink-2"
            data-testid="realistic-time"
            title={`Du brauchst meist ${formatFactor(factor.factor)} so lange wie geschätzt (Median aus ${factor.n} gemessenen Aufgaben) – so viel Zeit stecken die geschätzten Aufgaben realistisch.`}
          >
            realistisch ≈ {formatMinutes(Math.round((minutes * factor.factor) / 5) * 5)}
          </span>
        )}
        {achieved && achieved.sec >= 60 && (
          <span
            className="tabular inline-flex items-center gap-1 text-ink-2"
            data-testid="done-time"
            title={`Geschafft: ${[
              achieved.measuredSec >= 60 && `${formatMinutes(achieved.measuredSec / 60)} gemessen`,
              achieved.estimatedSec >= 60 && `${formatMinutes(achieved.estimatedSec / 60)} geschätzt (abgehakt ohne Zeitmessung)`,
            ]
              .filter(Boolean)
              .join(" + ")}`}
          >
            <CheckCheck size={12} /> {formatMinutes(achieved.sec / 60)} geschafft
          </span>
        )}
        {capacity && (
          <span
            className="inline-flex items-center gap-1 text-ink-2"
            data-testid="capacity-hint"
            title={`Heute sind ≈ ${formatMinutes(capacity.plannedMin)} geplant. ${
              capacity.capacity.weekday
                ? `An deinen letzten ${capacity.capacity.samples} ${weekdayName(today)}en`
                : "In den letzten 4 Wochen"
            } hast du typischerweise Aufgaben mit zusammen ≈ ${formatMinutes(capacity.capacity.minutes)} erledigt (laut Schätzungen).`}
          >
            <Gauge size={12} /> mehr als sonst (meist ≈ {formatMinutes(capacity.capacity.minutes)})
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
          Gilt für alle Listen. Aufgaben ohne Angabe stehen am Ende. Ziehst du eine Aufgabe, wird die aktuelle Reihenfolge zu deiner eigenen („Manuell“).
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
    <div className="relative">
      <div aria-hidden className="pointer-events-none absolute bottom-0 left-[46px] right-2 h-px bg-line/80" />
      <div className="group/pp flex min-h-[44px] w-full items-center rounded-lg transition-colors hover:bg-surface/80">
        <button
          type="button"
          onClick={go}
          data-postponed-title={item.title}
          title="Zur Aufgabe springen"
          className="flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-lg py-1.5 pl-3.5 pr-2 text-left"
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
        {!item.done && (
          <button
            type="button"
            onClick={() => restorePostponed(item)}
            title={`Wieder als offene Aufgabe auf ${formatRelativeInline(item.fromDate, today)} holen`}
            className="mr-2 flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink"
          >
            <Undo2 size={13} strokeWidth={2.2} />
            Zurückholen
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Daily Aufgaben eines zukünftigen Tages – eine eingeklappte Zeile, damit die
 * Aufgaben dieses Tages im Vordergrund stehen. Ein Klick zeigt die Vorschau.
 */
function DailyPreviews({ previews }: { previews: Template[] }) {
  const [show, setShow] = useState(false);
  return (
    <div className="mt-3" data-testid="daily-previews">
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-expanded={show}
        title="Werden an diesem Tag automatisch erstellt"
        className="flex items-center gap-1.5 rounded-md px-1 py-1 text-[12px] font-medium text-ink-3 hover:text-ink-2"
      >
        <ChevronDown size={14} className={`transition-transform duration-200 ${show ? "" : "-rotate-90"}`} />
        <Repeat size={12} strokeWidth={2.2} />
        {previews.length} Daily {previews.length === 1 ? "Aufgabe" : "Aufgaben"}
        <span className="font-normal">· werden automatisch erstellt</span>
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
            {previews.map((p) => (
              <PreviewRow key={p.id} template={p} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PreviewRow({ template }: { template: Template }) {
  const categories = useStore((s) => s.categories);
  const category = categories.find((c) => c.id === template.categoryId);
  return (
    <div className="relative flex min-h-[38px] items-center gap-3 py-1.5 pl-3.5 pr-3" title="Daily Aufgabe – wird an diesem Tag automatisch erstellt">
      <div aria-hidden className="pointer-events-none absolute bottom-0 left-[46px] right-2 h-px bg-line/60" />
      <span className="size-[18px] shrink-0 rounded-full border-[1.5px] border-dashed border-ink-3/70" />
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="truncate text-[13.5px] text-ink-2">{template.title}</span>
        {category && <CategoryLabel category={category} />}
      </div>
    </div>
  );
}

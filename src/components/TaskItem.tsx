import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowRight, CalendarClock, CalendarDays, CalendarPlus, Check, ChevronDown, ChevronLeft, CopyPlus, Ellipsis, GripVertical,
  ListChecks, MessageSquareText, Pause, Play, Repeat, SkipForward, Square, Sun, TextAlignStart, Timer, Trash, Undo2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, memo, useEffect, useRef, useState, type HTMLAttributes } from "react";
import { completeToday, copyTask, deleteTask, moveTask, pauseWork, sendTo, skipTasks, startWork, stopWork, unskipTask } from "../lib/actions";
import { formatClock, formatWorked, liveSeconds, parseWorked, useNow, workedInput } from "../lib/work";
import { api } from "../lib/api";
import { addDays, formatRelative, formatShort } from "../lib/dates";
import { SKIP_REASONS, canSkip, reasonLabel } from "../lib/skip";
import { attempt, useSaveOnLeave, useStore, useTextSaver } from "../lib/store";
import type { SkipReason, Task } from "../lib/types";
import { CategoryChips, CategoryLabel } from "./CategoryPicker";
import { Checkbox } from "./Checkbox";
import { DestinationPicker } from "./DestinationPicker";
import { EffortFields, EffortMeta } from "./Effort";
import { MenuItem, MenuLabel, MenuSeparator, Popover } from "./Popover";
import { SubtaskList } from "./SubtaskList";

/** Wo die Aufgabe angezeigt wird – bestimmt die verfügbaren Aktionen. */
export type TaskContext = "day" | "general" | "overdue";

/** Zeit, in der man den Haken sieht, bevor die Aufgabe zu „Erledigt“ wandert. */
const DONE_DELAY = 420;

export function SortableTaskItem({ task, context, group }: { task: Task; context: TaskContext; group?: Task[] }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { task },
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "relative z-10 opacity-40" : "relative"}
    >
      <TaskItem task={task} context={context} group={group} dragProps={{ ...attributes, ...listeners }} />
    </div>
  );
}

interface Props {
  task: Task;
  context: TaskContext;
  dragProps?: HTMLAttributes<HTMLElement>;
  /** Liste, in der die Aufgabe steht – für ⇧-Klick (Bereich auswählen) */
  group?: Task[];
}

export const TaskItem = memo(function TaskItem({ task, context, dragProps, group }: Props) {
  const categories = useStore((s) => s.categories);
  const today = useStore((s) => s.today);
  const [expanded, setExpanded] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  useEffect(() => {
    if (!expanded) setEditingTitle(false);
  }, [expanded]);
  // Menü über „…“ (point = null) oder per Rechtsklick an der Mausposition
  const [menu, setMenu] = useState<{ point: { x: number; y: number } | null } | null>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const selected = useStore((s) => !!s.selection[task.id]);
  const selecting = useStore((s) => s.selectionAnchor !== null);
  // ausgewählte Aufgabe immer mit aktuellem Stand (für Aktionen und „Rückgängig“)
  useEffect(() => {
    if (selected) useStore.getState().refreshSelected(task);
  }, [task, selected]);
  const onTitle = (e: React.MouseEvent) => !!(e.target as HTMLElement).closest("[data-title-text]");
  /**
   * ⌘-Klick: einzeln auswählen · ⇧-Klick: Bereich. Sonst: auf-/zuklappen.
   * Ein Klick auf den Namen einer offenen Aufgabe schließt sie kurz verzögert –
   * kommt ein zweiter Klick (Doppelklick), wird stattdessen umbenannt.
   */
  const onRowClick = (e: React.MouseEvent) => {
    const s = useStore.getState();
    if (e.metaKey || e.shiftKey) {
      e.preventDefault();
      s.toggleSelect(task, context, group ?? [task], e.shiftKey);
      return;
    }
    if (e.detail > 1) return; // zweiter Klick eines Doppelklicks
    if (selecting) s.clearSelection();
    if (expanded && onTitle(e)) {
      closeTimer.current = window.setTimeout(() => setExpanded(false), 220);
      return;
    }
    setExpanded((x) => !x);
  };
  /** Doppelklick auf den Namen: umbenennen (eine zugeklappte Aufgabe klappt dabei auf). */
  const onRowDoubleClick = (e: React.MouseEvent) => {
    if (e.metaKey || e.shiftKey || !onTitle(e)) return;
    window.clearTimeout(closeTimer.current);
    setExpanded(true);
    setEditingTitle(true);
  };
  const onContextMenu = (e: React.MouseEvent) => {
    // in Eingabefeldern (z. B. beim Umbenennen) bleibt das normale Text-Menü
    const el = e.target as HTMLElement;
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return;
    e.preventDefault();
    window.clearTimeout(closeTimer.current);
    if (selecting) useStore.getState().clearSelection();
    setMenu({ point: { x: e.clientX, y: e.clientY } });
  };
  const [checked, setChecked] = useState(task.done);
  const timer = useRef<number | undefined>(undefined);

  const pending = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (timer.current === undefined) setChecked(task.done);
  }, [task.done]);
  // Verschwindet die Zeile, bevor der Haken gespeichert ist (z. B. Ansicht
  // gewechselt), wird sofort gespeichert – ein Haken geht nie verloren.
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      pending.current?.();
    },
    [],
  );

  // Aus „Offen von früheren Tagen“ oder an einem zukünftigen Tag abgehakt:
  // zählt heute (die Aufgabe kommt dabei auf heute).
  const countsToday = context === "overdue" || (task.date !== null && task.date > today);
  const toggle = (done: boolean) => {
    setChecked(done);
    window.clearTimeout(timer.current);
    pending.current = undefined;
    if (done === task.done) {
      timer.current = undefined;
      return;
    }
    const run = () => {
      timer.current = undefined;
      pending.current = undefined;
      if (done && countsToday) completeToday(task);
      else attempt(() => api.setTaskDone(task.id, done));
    };
    if (done) {
      pending.current = run;
      timer.current = window.setTimeout(run, DONE_DELAY);
    } else run();
  };

  const category = categories.find((c) => c.id === task.categoryId);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const allSubsDone = task.subtasks.length > 0 && subDone === task.subtasks.length;
  const nextPlanned = task.plannedDates.find((d) => d >= today);
  const skipped = task.skipped && !checked;
  const working = task.inProgress && !checked;
  const showWorked = !working && task.workedSec > 0;
  const hasMeta =
    skipped || task.kind === "daily" || category || task.subtasks.length > 0 || task.notes.trim() || nextPlanned || context === "overdue" ||
    task.difficulty !== null || task.durationMin !== null || showWorked;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.18 } }}
      transition={{ duration: 0.2, ease: [0.25, 0.8, 0.3, 1] }}
      className="overflow-visible"
    >
      <div className="pb-1.5">
        <div
          data-task-id={task.id}
          data-task-title={task.title}
          data-selected={selected || undefined}
          className={`group/row relative rounded-xl border bg-surface transition-[border-color,box-shadow,background-color] duration-150 ${
            selected
              ? "border-accent/60 bg-accent-softer ring-1 ring-accent/30"
              : working
              ? "border-accent/45 shadow-pop ring-1 ring-accent/20"
              : expanded
                ? "border-line-strong shadow-pop"
                : "border-line shadow-card hover:border-line-strong"
          }`}
        >
          {/* Kopfzeile: Klick klappt auf, Ziehen verschiebt */}
          <div
            {...(expanded ? {} : dragProps)}
            role="button"
            tabIndex={0}
            aria-expanded={expanded}
            aria-label={`Aufgabe „${task.title}“`}
            aria-selected={selecting ? selected : undefined}
            onClick={onRowClick}
            onDoubleClick={onRowDoubleClick}
            onContextMenu={onContextMenu}
            // ⇧-Klick und Doppelklick sollen keinen Text markieren
            onMouseDown={(e) => (e.shiftKey || e.detail > 1) && e.preventDefault()}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter") {
                e.preventDefault();
                setExpanded((x) => !x);
              } else dragProps?.onKeyDown?.(e as never);
            }}
            className="flex min-h-[46px] items-center gap-3 rounded-xl py-2 pl-3.5 pr-2 outline-offset-[-2px]"
          >
            {!expanded && dragProps && (
              <GripVertical
                size={14}
                className="absolute -left-[18px] top-1/2 -translate-y-1/2 text-ink-3 opacity-0 transition-opacity group-hover/row:opacity-70"
              />
            )}
            <Checkbox
              checked={checked}
              skipped={skipped}
              onChange={toggle}
              label={
                skipped
                  ? `„${task.title}“ übersprungen – doch als erledigt markieren`
                  : `„${task.title}“ als ${checked ? "unerledigt" : "erledigt"} markieren`
              }
            />
            <div className="min-w-0 flex-1">
              {expanded && editingTitle ? (
                <TitleInput task={task} onDone={() => setEditingTitle(false)} />
              ) : (
                <div
                  data-title-text
                  title={expanded ? "Doppelklick zum Umbenennen" : undefined}
                  tabIndex={expanded ? 0 : -1}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && expanded) {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingTitle(true);
                    }
                  }}
                  className={`truncate text-[14px] outline-offset-2 transition-colors duration-200 ${expanded ? "font-medium" : ""} ${
                    checked ? "text-ink-3 line-through decoration-ink-3/50" : skipped ? "text-ink-3" : "text-ink"
                  }`}
                >
                  {task.title}
                </div>
              )}
              {hasMeta && (
                <div className="mt-0.5 flex min-w-0 items-center gap-3 overflow-hidden text-[12px] text-ink-3">
                  {skipped && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-ink-2" title="Bewusst übersprungen">
                      <SkipForward size={11} strokeWidth={2.2} />
                      {reasonLabel(task.skipReason) ?? "Übersprungen"}
                    </span>
                  )}
                  {task.kind === "daily" &&
                    (task.templateId !== null && !task.templateDeleted ? (
                      // führt direkt zur Vorlage – dort ändert man die Routine für alle künftigen Tage
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          useStore.getState().openTemplate(task.templateId!);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        title="Daily Vorlage bearbeiten"
                        className="-mx-1 inline-flex items-center gap-1 rounded px-1 text-accent-text/80 hover:bg-accent-soft hover:text-accent-text"
                      >
                        <Repeat size={11} strokeWidth={2.2} />
                        Daily
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-accent-text/80" title="Daily Aufgabe – wiederholt sich jeden Tag">
                        <Repeat size={11} strokeWidth={2.2} />
                        Daily
                      </span>
                    ))}
                  {context === "overdue" && task.date && (
                    <span className="inline-flex items-center gap-1 text-ink-2">
                      <CalendarClock size={12} />
                      {formatRelative(task.date, today)}
                    </span>
                  )}
                  {category && <CategoryLabel category={category} />}
                  <EffortMeta difficulty={task.difficulty} durationMin={task.durationMin} />
                  {showWorked && (
                    <span className="tabular inline-flex shrink-0 items-center gap-1" title="Gearbeitete Zeit">
                      <Timer size={12} />
                      {formatWorked(task.workedSec)}
                    </span>
                  )}
                  {task.subtasks.length > 0 && (
                    <span className={`tabular inline-flex items-center gap-1 ${allSubsDone ? "text-success" : ""}`}>
                      <ListChecks size={12} />
                      {subDone}/{task.subtasks.length}
                    </span>
                  )}
                  {task.notes.trim() && !expanded && (
                    <span className="inline-flex items-center" title="Hat Notizen">
                      <TextAlignStart size={12} />
                    </span>
                  )}
                  {nextPlanned && (
                    <span className="inline-flex items-center gap-1 text-accent-text/90">
                      <CalendarPlus size={12} />
                      eingeplant: {formatRelative(nextPlanned, today)}
                      {task.plannedDates.filter((d) => d >= today).length > 1 && " …"}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
              {context === "overdue" && task.kind !== "daily" && (
                <button
                  type="button"
                  onClick={() => moveTask(task, today)}
                  className="mr-1 inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-accent-text hover:bg-accent-soft"
                >
                  Auf heute <ArrowRight size={12} />
                </button>
              )}
              <WorkControl task={task} checked={checked} />
              <TaskMenu
                task={task}
                context={context}
                visible={expanded}
                open={menu !== null}
                point={menu?.point ?? null}
                onOpen={() => setMenu({ point: null })}
                onClose={() => setMenu(null)}
              />
              <button
                type="button"
                aria-label={expanded ? "Zuklappen" : "Aufklappen"}
                onClick={() => setExpanded((e) => !e)}
                className="grid size-7 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink-2"
              >
                <ChevronDown size={16} className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {expanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.25, 0.8, 0.3, 1] }}
                className="overflow-hidden"
              >
                <TaskDetails task={task} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
});

/** Kann an der Aufgabe gearbeitet werden? (offen, nicht übersprungen) */
const canWork = (task: Task) => !task.done && !task.skipped;

/** ▶ in der Zeile; während der Arbeit: laufende Zeit + Pause/Weiter. */
function WorkControl({ task, checked }: { task: Task; checked: boolean }) {
  const running = task.runningSince !== null;
  const now = useNow(running && task.inProgress);
  if (checked || !canWork(task)) return null;
  if (!task.inProgress) {
    return (
      <button
        type="button"
        aria-label={`An „${task.title}“ arbeiten`}
        title="Starten – an dieser Aufgabe arbeiten"
        onClick={() => startWork(task)}
        className="grid size-7 place-items-center rounded-lg text-ink-3 opacity-0 transition hover:bg-accent-soft hover:text-accent-text focus-visible:opacity-100 group-hover/row:opacity-100"
      >
        <Play size={14} strokeWidth={2.2} />
      </button>
    );
  }
  const sec = liveSeconds(task, now);
  const est = task.durationMin ? task.durationMin * 60 : null;
  return (
    <div className="mr-0.5 flex items-center gap-1" data-testid="work-control">
      <span
        className={`tabular inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium ${
          running ? "bg-accent-soft text-accent-text" : "bg-surface-2 text-ink-2"
        }`}
        title={est ? `${formatWorked(sec)} von ${formatWorked(est)} geschätzt` : "Gearbeitete Zeit"}
        data-testid="work-clock"
      >
        {running ? (
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex size-1.5 rounded-full bg-accent" />
          </span>
        ) : (
          <Pause size={11} strokeWidth={2.4} />
        )}
        {formatClock(sec)}
        {est && <span className="font-normal opacity-70">/ {formatWorked(est)}</span>}
      </span>
      <button
        type="button"
        aria-label={running ? "Pausieren" : "Weiter"}
        title={running ? "Pause – Zeit anhalten" : "Weiter – Zeit läuft wieder"}
        onClick={() => (running ? pauseWork(task) : startWork(task))}
        className="grid size-7 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        {running ? <Pause size={14} strokeWidth={2.2} /> : <Play size={14} strokeWidth={2.2} />}
      </button>
    </div>
  );
}

/** Gearbeitete Zeit in den Details – nachtragen oder korrigieren. */
/** Gearbeitete Zeit in den Details – Doppelklick auf die Zeit zum Nachtragen oder Korrigieren. */
function WorkTimeField({ task }: { task: Task }) {
  const now = useNow(task.runningSince !== null);
  const sec = liveSeconds(task, now);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const est = task.durationMin ? task.durationMin * 60 : null;
  // gespeichert wird nur, was geändert wurde (unverändert bestätigt würde aus
  // Rundung sonst eine Korrektur entstehen); Esc bricht sicher ab
  const leave = useSaveOnLeave(() => {
    const s = parseWorked(value);
    if (s !== null) attempt(() => api.setWorkedTime(task.id, s));
  });
  const startEdit = () => {
    setValue(sec > 0 ? workedInput(sec) : "");
    setEditing(true);
  };
  return (
    <section>
      <SectionLabel>Gearbeitete Zeit</SectionLabel>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
        {editing ? (
          <input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              leave.changed();
            }}
            onBlur={() => {
              setEditing(false);
              leave.commit();
            }}
            onKeyDown={(e) => {
              if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                leave.cancel();
                setEditing(false);
              }
            }}
            aria-label="Gearbeitete Minuten"
            placeholder="z. B. 90 oder 1:30"
            className="tabular h-7 w-[150px] rounded-lg border border-line-strong bg-surface-2 px-2 text-[13px] outline-none focus:border-accent"
          />
        ) : (
          <span
            role="button"
            tabIndex={0}
            data-testid="worked-total"
            title={sec > 0 ? "Doppelklick zum Bearbeiten" : "Doppelklick zum Nachtragen"}
            aria-label={`Gearbeitete Zeit: ${sec > 0 ? formatWorked(sec) : "noch nichts gemessen"} – Enter zum Bearbeiten`}
            onDoubleClick={startEdit}
            onKeyDown={(e) => {
              if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
              if (e.key === "Enter") startEdit();
            }}
            className="tabular -mx-1.5 inline-flex h-7 cursor-text select-none items-center rounded-md px-1.5 font-medium text-ink transition-colors hover:bg-surface-2"
          >
            {sec > 0 ? (
              formatWorked(sec)
            ) : (
              <span className="font-normal text-ink-3">Noch nichts gemessen · Doppelklick zum Nachtragen</span>
            )}
          </span>
        )}
        {est && sec > 0 && !editing && (
          <span className="tabular text-ink-3">
            geschätzt {formatWorked(est)} · {Math.round((sec / est) * 100)} %
          </span>
        )}
        {editing && <span className="text-[12px] text-ink-3">Minuten oder Std:Min · Enter speichert · Esc bricht ab</span>}
      </div>
    </section>
  );
}

/** Umbenennen (nach Doppelklick): Enter oder Verlassen speichert, Esc bricht ab. */
function TitleInput({ task, onDone }: { task: Task; onDone: () => void }) {
  const [value, setValue] = useState(task.title);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  useEffect(() => {
    if (document.activeElement !== ref.current) setValue(task.title);
  }, [task.title]);
  const leave = useSaveOnLeave(() => {
    const v = value.trim();
    if (!v) setValue(task.title);
    else if (v !== task.title) attempt(() => api.updateTaskTitle(task.id, v));
  });
  return (
    <input
      ref={ref}
      value={value}
      aria-label="Titel"
      onChange={(e) => {
        setValue(e.target.value);
        leave.changed();
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => {
        leave.commit();
        onDone();
      }}
      onKeyDown={(e) => {
        if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
        if (e.key === "Enter") ref.current?.blur();
        if (e.key === "Escape") {
          leave.cancel();
          setValue(task.title);
          onDone();
        }
      }}
      className="-my-0.5 w-full bg-transparent py-0.5 text-[14px] font-medium text-ink outline-none"
    />
  );
}

function TaskDetails({ task }: { task: Task }) {
  return (
    <div className="space-y-4 border-t border-line px-4 pb-4 pt-3.5 pl-[46px]">
      {task.skipped && <SkipReasonField task={task} />}
      <NotesField
        value={task.notes}
        onSave={(notes) => api.updateTaskNotes(task.id, notes)}
      />
      <section>
        <SectionLabel>Unteraufgaben</SectionLabel>
        <div className="-ml-6">
          <SubtaskList
            items={task.subtasks}
            onAdd={(title) => attempt(() => api.addSubtask(task.id, title))}
            onRename={(id, title) => attempt(() => api.updateSubtaskTitle(id, title))}
            onToggle={(id, done) => attempt(() => api.setSubtaskDone(id, done))}
            onDelete={(id) => attempt(() => api.deleteSubtask(id))}
            onReorder={(ids) => attempt(() => api.reorderSubtasks(task.id, ids))}
          />
        </div>
      </section>
      {(task.workedSec > 0 || task.inProgress || !task.skipped) && <WorkTimeField task={task} />}
      <section>
        <SectionLabel>Aufwand</SectionLabel>
        <EffortFields
          difficulty={task.difficulty}
          durationMin={task.durationMin}
          onDifficulty={(v) => attempt(() => api.setTaskDifficulty(task.id, v))}
          onDuration={(v) => attempt(() => api.setTaskDuration(task.id, v))}
        />
      </section>
      <section>
        <SectionLabel>Kategorie</SectionLabel>
        <CategoryChips value={task.categoryId} onChange={(id) => attempt(() => api.setTaskCategory(task.id, id))} />
      </section>
    </div>
  );
}

/** Grund einer übersprungenen Aufgabe – jederzeit änderbar, nie Pflicht. */
function SkipReasonField({ task }: { task: Task }) {
  const set = (r: SkipReason | null) => attempt(() => api.setSkipReason(task.id, r));
  return (
    <section>
      <SectionLabel>Übersprungen – Grund (freiwillig)</SectionLabel>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Grund fürs Überspringen">
        {SKIP_REASONS.map((r) => {
          const active = task.skipReason === r.key;
          return (
            <button
              key={r.key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => set(active ? null : r.key)}
              className={`h-7 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                active ? "border-transparent bg-accent-soft text-accent-text" : "border-line-strong text-ink-2 hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {r.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => unskipTask(task)}
          className="ml-1 inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <Undo2 size={13} /> Wieder öffnen
        </button>
      </div>
    </section>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">{children}</div>;
}

/** Notizfeld – speichert automatisch während des Tippens. */
export function NotesField({ value, onSave }: { value: string; onSave: (v: string) => Promise<unknown> }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(value);
  // zuletzt getippter Text – beim Entfernen des Feldes ist es selbst nicht mehr lesbar
  const typed = useRef(value);
  const save = useTextSaver(onSave);
  useEffect(() => {
    if (document.activeElement !== ref.current) {
      setText(value);
      latest.current = value;
      typed.current = value;
    }
  }, [value]);
  /** beim Tippen still speichern, beim Verlassen (`final`) mit Aktualisierung aller Ansichten */
  const flush = (final: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const changed = typed.current !== latest.current ? typed.current : null;
    if (changed !== null) latest.current = changed;
    save(changed, final);
  };
  // Beim Zuklappen nichts verlieren
  useEffect(() => () => flush(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <textarea
      ref={ref}
      value={text}
      rows={1}
      placeholder="Notizen hinzufügen …"
      aria-label="Notizen"
      onChange={(e) => {
        setText(e.target.value);
        typed.current = e.target.value;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(false), 600);
      }}
      onBlur={() => flush(true)}
      onKeyDown={(e) => {
        if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
        if (e.key === "Escape") ref.current?.blur();
      }}
      className="block max-h-[40vh] min-h-[22px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-ink-2 outline-none placeholder:text-ink-3"
    />
  );
}

type MenuPage = "main" | "dest" | "reason";

/** Menü einer Aufgabe – über „…“ oder Rechtsklick (`point`). */
function TaskMenu({
  task, context, visible, open, point, onOpen, onClose,
}: {
  task: Task;
  context: TaskContext;
  visible: boolean;
  open: boolean;
  point: { x: number; y: number } | null;
  onOpen: () => void;
  onClose: () => void;
}) {
  const today = useStore((s) => s.today);
  const [page, setPage] = useState<MenuPage>("main");
  const anchor = useRef<HTMLButtonElement>(null);
  const close = () => {
    onClose();
    setTimeout(() => setPage("main"), 150);
  };
  const run = (action: () => unknown) => () => {
    close();
    action();
  };
  const tomorrow = addDays(today, 1);
  const isGeneral = context === "general";
  const isDaily = task.kind === "daily";
  const skippable = canSkip(task, today);
  const movable = !isDaily && !task.skipped;

  const groups = [
    task.skipped && (
      <Fragment key="skipped">
        <MenuLabel>Übersprungen</MenuLabel>
        <MenuItem icon={<Undo2 size={15} />} onClick={run(() => unskipTask(task))}>
          Wieder öffnen
        </MenuItem>
        <MenuItem icon={<MessageSquareText size={15} />} onClick={() => setPage("reason")} hint={reasonLabel(task.skipReason) ?? undefined}>
          Grund …
        </MenuItem>
      </Fragment>
    ),
    // Starten/Pausieren gibt es direkt in der Zeile (▶/⏸)
    task.inProgress && canWork(task) && (
      <MenuItem key="work" icon={<Square size={14} />} onClick={run(() => stopWork(task))}>
        Nicht mehr in Arbeit
      </MenuItem>
    ),
    movable &&
      (isGeneral ? (
        // allgemeine Aufgaben werden eingeplant: Kopie auf dem Tag, das Original bleibt
        <Fragment key="plan">
          <MenuItem icon={<Sun size={15} />} onClick={run(() => copyTask(task, today))}>
            Für heute
          </MenuItem>
          <MenuItem icon={<ArrowRight size={15} />} onClick={run(() => copyTask(task, tomorrow))}>
            Für morgen
          </MenuItem>
          <MenuItem icon={<CalendarDays size={15} />} onClick={() => setPage("dest")}>
            Woanders hin …
          </MenuItem>
        </Fragment>
      ) : (
        <Fragment key="move">
          {task.date !== today && (
            <MenuItem icon={<Sun size={15} />} onClick={run(() => moveTask(task, today))}>
              Auf heute
            </MenuItem>
          )}
          {task.date !== tomorrow && (
            <>
              <MenuItem icon={<ArrowRight size={15} />} onClick={run(() => moveTask(task, tomorrow))}>
                Auf morgen
              </MenuItem>
              <MenuItem icon={<CopyPlus size={15} />} onClick={run(() => copyTask(task, tomorrow))}>
                Auch morgen
              </MenuItem>
            </>
          )}
          <MenuItem icon={<CalendarDays size={15} />} onClick={() => setPage("dest")}>
            Woanders hin …
          </MenuItem>
        </Fragment>
      )),
    skippable && (
      <MenuItem key="skip" icon={<SkipForward size={15} />} onClick={run(() => skipTasks([task]))}>
        Überspringen
      </MenuItem>
    ),
    <MenuItem key="delete" danger icon={<Trash size={15} />} onClick={run(() => deleteTask(task))}>
      Löschen
    </MenuItem>,
  ].filter(Boolean);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label="Aktionen"
        title="Aktionen (auch per Rechtsklick)"
        onClick={() => (open ? close() : onOpen())}
        className={`grid size-7 place-items-center rounded-lg text-ink-3 transition hover:bg-surface-2 hover:text-ink-2 focus-visible:opacity-100 ${
          visible || open ? "opacity-100" : "opacity-0 group-hover/row:opacity-100"
        }`}
      >
        <Ellipsis size={16} />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} point={point} width={page === "dest" ? 264 : 220}>
        {page === "main" && (
          <div>
            {groups.map((group, i) => (
              <Fragment key={i}>
                {i > 0 && <MenuSeparator />}
                {group}
              </Fragment>
            ))}
          </div>
        )}
        {page === "dest" && (
          <div>
            <BackButton onClick={() => setPage("main")} label="Woanders hin" />
            <DestinationPicker
              today={today}
              current={task.date}
              defaultKeep={isGeneral}
              onPick={(date, keep) => {
                close();
                sendTo(task, date, keep);
              }}
            />
          </div>
        )}
        {page === "reason" && (
          <div>
            <BackButton onClick={() => setPage("main")} label="Grund fürs Überspringen" />
            {[...SKIP_REASONS, { key: null, label: "Ohne Grund" }].map((r) => (
              <MenuItem
                key={r.label}
                onClick={() => {
                  close();
                  attempt(() => api.setSkipReason(task.id, r.key));
                }}
                trailing={task.skipReason === r.key ? <Check size={14} className="text-accent" /> : undefined}
              >
                {r.label}
              </MenuItem>
            ))}
          </div>
        )}
      </Popover>
    </>
  );
}

function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-1 flex w-full items-center gap-1 rounded-lg px-1.5 py-1.5 text-[12px] font-medium text-ink-2 hover:bg-surface-2"
    >
      <ChevronLeft size={14} /> {label}
    </button>
  );
}

/** Darstellung beim Ziehen – mit „+ Kopie“, wenn beim Ablegen kopiert wird (⌥). */
export function TaskRowPreview({ task, copy = false }: { task: Task; copy?: boolean }) {
  return (
    <div className="relative flex min-h-[46px] cursor-grabbing items-center gap-3 rounded-xl border border-line-strong bg-surface py-2 pl-3.5 pr-4 shadow-pop">
      <span className="size-5 shrink-0 rounded-full border-[1.5px] border-ink-3" />
      <span className="truncate text-[14px]">{task.title}</span>
      {task.date && <span className="ml-auto shrink-0 text-[12px] text-ink-3">{formatShort(task.date)}</span>}
      {copy && (
        <span
          data-testid="drag-copy-badge"
          className="absolute -right-2 -top-2 inline-flex items-center gap-0.5 rounded-full bg-success px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-card"
        >
          + Kopie
        </span>
      )}
    </div>
  );
}

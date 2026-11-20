import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowRight, ChevronDown, GripVertical } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useRef, useState, type HTMLAttributes } from "react";
import { completeToday, copyTask, deleteTask, moveTask, offerDoneInGeneral, pauseWork, startWork } from "../lib/actions";
import { api } from "../lib/api";
import { addDays, formatShort } from "../lib/dates";
import { attempt, useSaveOnLeave, useStore } from "../lib/store";
import type { Task } from "../lib/types";
import { Checkbox } from "./Checkbox";
import { TaskDetails } from "./TaskDetails";
import { TaskMenu } from "./TaskMenu";
import { TaskMeta } from "./TaskMeta";
import { WorkControl, canWork } from "./TaskWork";

/** Wo die Aufgabe angezeigt wird – bestimmt die verfügbaren Aktionen. */
export type TaskContext = "day" | "general" | "overdue";

/** Zeit, in der man den Haken sieht, bevor die Aufgabe zu „Erledigt“ wandert. */
const DONE_DELAY = 420;

export function SortableTaskItem({
  task, context, group, onShift,
}: {
  task: Task;
  context: TaskContext;
  group?: Task[];
  onShift?: (task: Task, dir: -1 | 1) => void;
}) {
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
      <TaskItem task={task} context={context} group={group} dragProps={{ ...attributes, ...listeners }} onShift={onShift} />
    </div>
  );
}

interface Props {
  task: Task;
  context: TaskContext;
  dragProps?: HTMLAttributes<HTMLElement>;
  /** Liste, in der die Aufgabe steht – für ⇧-Klick (Bereich auswählen) */
  group?: Task[];
  /** ⌥↑/↓: eine Position nach oben/unten */
  onShift?: (task: Task, dir: -1 | 1) => void;
}

export const TaskItem = memo(function TaskItem({ task, context, dragProps, group, onShift }: Props) {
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
      else
        attempt(() => api.setTaskDone(task.id, done)).then((ok) => {
          if (ok && done) offerDoneInGeneral(task);
        });
    };
    if (done) {
      pending.current = run;
      timer.current = window.setTimeout(run, DONE_DELAY);
    } else run();
  };

  const skipped = task.skipped && !checked;
  const working = task.inProgress && !checked;
  const card = expanded || working;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.18 } }}
      transition={{ duration: 0.2, ease: [0.25, 0.8, 0.3, 1] }}
      className="overflow-visible"
    >
      {/* Flache Zeile mit feiner Trennlinie – als Karte nur aufgeklappt oder „In Arbeit“ */}
      <div className={card ? "py-1" : ""}>
        <div
          data-task-id={task.id}
          data-task-title={task.title}
          data-selected={selected || undefined}
          className={`group/row relative transition-[border-color,box-shadow,background-color] duration-150 ${
            card
              ? `rounded-xl border bg-surface ${
                  selected
                    ? "border-accent/60 bg-accent-softer ring-1 ring-accent/30"
                    : working
                      ? "border-accent/45 shadow-pop ring-1 ring-accent/20"
                      : "border-line-strong shadow-pop"
                }`
              : `rounded-lg ${selected ? "bg-accent-softer ring-1 ring-inset ring-accent/40" : "hover:bg-surface/80"}`
          }`}
        >
          {!card && <div aria-hidden className="pointer-events-none absolute bottom-0 left-[46px] right-2 h-px bg-line/80" />}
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
            data-task-row
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter") {
                e.preventDefault();
                setExpanded((x) => !x);
                return;
              }
              rowKey(e, { task, context, checked, toggle, onShift });
            }}
            className="flex min-h-[44px] items-center gap-3 rounded-xl py-1.5 pl-3.5 pr-2 outline-offset-[-2px]"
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
              <TaskMeta task={task} context={context} expanded={expanded} skipped={skipped} working={working} />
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
                className={`grid size-7 place-items-center rounded-lg text-ink-3 transition hover:bg-surface-2 hover:text-ink-2 focus-visible:opacity-100 ${
                  expanded ? "" : "opacity-0 group-hover/row:opacity-100"
                }`}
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

/** Alle Aufgabenzeilen der Ansicht in Bildschirm-Reihenfolge (für ↑/↓). */
export const taskRows = () => [...document.querySelectorAll<HTMLElement>("main [data-task-row]")];

/**
 * Tasten auf einer Aufgabe (ihre Zeile hat den Fokus): ↑/↓ wählen, Leertaste
 * abhaken, ⌘→ auf morgen, ⌫ löschen (mit Rückgängig), S starten/pausieren,
 * ⌥↑/↓ Reihenfolge. Enter (auf-/zuklappen) behandelt die Zeile selbst.
 */
function rowKey(
  e: React.KeyboardEvent<HTMLElement>,
  { task, context, checked, toggle, onShift }: {
    task: Task;
    context: TaskContext;
    checked: boolean;
    toggle: (done: boolean) => void;
    onShift?: (task: Task, dir: -1 | 1) => void;
  },
) {
  const rows = taskRows();
  const i = rows.indexOf(e.currentTarget);
  // danach weiter auf der nächsten Aufgabe (oder der vorigen, wenn es die letzte war)
  const after = rows[i + 1] ?? rows[i - 1];
  const plain = !e.metaKey && !e.altKey && !e.ctrlKey;
  const today = useStore.getState().today;
  const run = (action: () => void, focusNext = true) => {
    e.preventDefault();
    action();
    if (focusNext) after?.focus();
  };
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const dir = e.key === "ArrowDown" ? 1 : -1;
    if (e.altKey) return run(() => onShift?.(task, dir), false);
    if (plain) return run(() => rows[i + dir]?.focus(), false);
  }
  if (e.key === " " && plain) return run(() => toggle(!checked));
  if (e.key === "ArrowRight" && e.metaKey) {
    const tomorrow = addDays(today, 1);
    return run(() => (context === "general" ? copyTask(task, tomorrow) : moveTask(task, tomorrow)), context !== "general");
  }
  if ((e.key === "Backspace" || e.key === "Delete") && plain) return run(() => deleteTask(task));
  if ((e.key === "s" || e.key === "S") && plain && !checked && canWork(task)) {
    return run(() => (task.inProgress && task.runningSince !== null ? pauseWork(task) : startWork(task)), false);
  }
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

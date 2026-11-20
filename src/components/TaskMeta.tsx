import { CalendarClock, CalendarPlus, ListChecks, Repeat, SkipForward, TextAlignStart, Timer } from "lucide-react";
import { formatRelative } from "../lib/dates";
import { reasonLabel } from "../lib/skip";
import { useStore } from "../lib/store";
import type { Task } from "../lib/types";
import { formatWorked } from "../lib/work";
import { CategoryLabel } from "./CategoryPicker";
import { EffortMeta } from "./Effort";
import type { TaskContext } from "./TaskItem";

/** Zweite Zeile einer Aufgabe: Daily, Kategorie, Dauer, Zeit, Unteraufgaben, Notizen, eingeplant (die Schwierigkeit nur in den Details). */
export function TaskMeta({
  task, context, expanded, skipped, working,
}: {
  task: Task;
  context: TaskContext;
  expanded: boolean;
  skipped: boolean;
  working: boolean;
}) {
  const categories = useStore((s) => s.categories);
  const today = useStore((s) => s.today);
  const category = categories.find((c) => c.id === task.categoryId);
  const subDone = task.subtasks.filter((s) => s.done).length;
  const allSubsDone = task.subtasks.length > 0 && subDone === task.subtasks.length;
  const nextPlanned = task.plannedDates.find((d) => d >= today);
  const showWorked = !working && task.workedSec > 0;
  const hasMeta =
    skipped || task.kind === "daily" || category || task.subtasks.length > 0 || task.notes.trim() || nextPlanned || context === "overdue" ||
    task.durationMin !== null || showWorked;
  if (!hasMeta) return null;
  return (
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
              <span className="inline-flex items-center gap-1 text-accent-text/80" title="Daily Aufgabe – wiederholt sich regelmäßig">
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
          {/* Schwierigkeit steht nur in den Details */}
      <EffortMeta difficulty={null} durationMin={task.durationMin} />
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
  );
}

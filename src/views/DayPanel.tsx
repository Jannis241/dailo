import { CalendarCheck2, Coffee } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { capacityFor, overCapacity, type Capacity } from "../lib/analyses";
import { addDays, onWeekday } from "../lib/dates";
import { AddTaskInput } from "../components/AddTaskInput";
import { DayNote } from "../components/DayNote";
import { EmptyState } from "../components/Layout";
import { TaskList } from "../components/TaskList";
import { api } from "../lib/api";
import { attemptWith, useLive, useStore } from "../lib/store";
import type { Postponed, Task } from "../lib/types";

interface Props {
  date: string;
  /** Kopfbereich mit Zugriff auf die geladenen Aufgaben (z. B. Fortschritt) */
  header?: (tasks: Task[], postponed: Postponed[]) => ReactNode;
  between?: ReactNode;
}

/** Aufgabenliste eines Tages inklusive Schnelleingabe. */
export function DayPanel({ date, header, between }: Props) {
  const today = useStore((s) => s.today);
  const tasks = useLive(() => api.listDay(date), [date]);
  const postponed = useLive(() => api.listPostponed(date), [date]);
  // Für zukünftige Tage: Vorschau der Routinen, die dort automatisch entstehen
  const future = date > today;
  const templates = useLive(() => (future ? api.listTemplates() : Promise.resolve([])), [future]);
  const previews = future ? (templates ?? []).filter((t) => t.active && onWeekday(t.weekdays, date)) : [];
  const isPast = date < today;
  // gemessene Zeit dieses Tages (über alle Aufgaben) für „geschafft“ – zukünftige Tage haben keine
  const work = useLive(() => (date <= today ? api.workForDay(date) : Promise.resolve([])), [date, date <= today]);
  const capacity = useCapacity(date === today ? today : null);
  // persönlicher Schätzfaktor – für die realistische Zeit (heute und künftige Tage)
  const factor = useLive(() => (date >= today ? api.getEstimateFactor() : Promise.resolve(null)), [date >= today]);
  const plannedMin = (tasks ?? []).filter((t) => !t.skipped).reduce((s, t) => s + (t.durationMin ?? 0), 0);

  if (!tasks || !postponed) return <div className="min-h-[200px]" />;

  return (
    <div>
      {header?.(tasks, postponed)}
      {between}
      <AddTaskInput
        placeholder={date === today ? "Neue Aufgabe für heute" : "Neue Aufgabe für diesen Tag"}
        onSubmit={(title, cat, effort, place) => attemptWith(() => api.createTask(title, date, cat, effort, place))}
        suggest
        top
      />
      <TaskList
        tasks={tasks}
        context="day"
        previews={previews}
        postponed={postponed}
        doneKey="day"
        capacity={overCapacity(plannedMin, capacity) ? { plannedMin, capacity: capacity! } : undefined}
        day={{ date, work: work ?? [] }}
        factor={factor}
        empty={
          isPast ? (
            <EmptyState icon={<Coffee size={20} />} title="Keine Aufgaben an diesem Tag" />
          ) : (
            <EmptyState
              icon={<CalendarCheck2 size={20} />}
              title={date === today ? "Noch nichts geplant" : "Dieser Tag ist frei"}
              text="Tippe oben eine Aufgabe ein und drücke Enter."
            />
          )
        }
      />
      <DayNote key={date} date={date} />
    </div>
  );
}

/**
 * Wie viel du an diesem Wochentag typischerweise schaffst (nur für heute).
 * Einmal pro Tag geladen – vergangene Tage ändern sich kaum.
 */
function useCapacity(today: string | null): Capacity | null {
  const [cap, setCap] = useState<Capacity | null>(null);
  useEffect(() => {
    setCap(null);
    if (!today) return;
    let alive = true;
    api
      .doneMinutes(addDays(today, -84), addDays(today, -1))
      .then((rows) => alive && setCap(capacityFor(new Map(rows.map((r) => [r.date, r.minutes])), today, today)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [today]);
  return cap;
}

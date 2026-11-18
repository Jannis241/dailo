import { CalendarCheck2, Coffee } from "lucide-react";
import type { ReactNode } from "react";
import { AddTaskInput } from "../components/AddTaskInput";
import { DayNote } from "../components/DayNote";
import { EmptyState } from "../components/Layout";
import { TaskList } from "../components/TaskList";
import { api } from "../lib/api";
import { attempt, useLive, useStore } from "../lib/store";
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
  const templates = useLive(() => api.listTemplates(), []);
  // Für zukünftige Tage: Vorschau der Daily Aufgaben, die dort automatisch entstehen
  const previews = date > today ? (templates ?? []).filter((t) => t.active) : [];
  const isPast = date < today;

  if (!tasks || !postponed) return <div className="min-h-[200px]" />;

  return (
    <div>
      {header?.(tasks, postponed)}
      {between}
      <AddTaskInput
        placeholder={date === today ? "Neue Aufgabe für heute" : "Neue Aufgabe für diesen Tag"}
        onSubmit={(title, cat) => attempt(() => api.createTask(title, date, cat))}
      />
      <TaskList
        tasks={tasks}
        context="day"
        previews={previews}
        postponed={postponed}
        doneKey="day"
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

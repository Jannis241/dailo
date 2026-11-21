import { Inbox } from "lucide-react";
import { useMemo } from "react";
import { AddTaskInput } from "../components/AddTaskInput";
import { DayStrip, useOverplanned } from "../components/DayStrip";
import { DragBoard } from "../components/DragBoard";
import { EmptyState, Page, ViewHeader } from "../components/Layout";
import { TaskList } from "../components/TaskList";
import { copyTask } from "../lib/actions";
import { api } from "../lib/api";
import { addDays } from "../lib/dates";
import { attemptWith, useLive, useStore } from "../lib/store";

export function GeneralView() {
  const today = useStore((s) => s.today);
  const setView = useStore((s) => s.setView);
  const select = useStore((s) => s.selectDate);
  const tasks = useLive(() => api.listGeneral(), []);
  const summaries = useLive(() => api.daySummaries(today, addDays(today, 6)), [today]);
  const summaryMap = useMemo(() => new Map((summaries ?? []).map((s) => [s.date, s])), [summaries]);
  const overplanned = useOverplanned(summaryMap, today);

  return (
    // allgemeine Aufgaben werden eingeplant: Kopie auf dem Tag, das Original bleibt (auch mit ⌥)
    <DragBoard onDrop={(task, date) => date && copyTask(task, date)} copyByDefault>
      <Page>
        <ViewHeader
          eyebrow="Allgemeine Aufgaben"
          title="Irgendwann erledigen"
          subtitle="Aufgaben ohne festen Tag. Zieh eine Aufgabe auf einen Tag, um sie dort einzuplanen – sie wird kopiert und bleibt hier erhalten."
        />
        <div className="mb-6">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">Einplanen</div>
          <DayStrip
            compact
            start={today}
            today={today}
            summaries={summaryMap}
            onSelect={(d) => {
              select(d);
              setView("week");
            }}
            dropHint="Auf einen Tag ziehen, um eine Kopie dort einzuplanen"
            overplanned={overplanned}
          />
        </div>
        <AddTaskInput
          placeholder="Neue allgemeine Aufgabe"
          onSubmit={(title, cat, effort, place) => attemptWith(() => api.createTask(title, null, cat, effort, place))}
          suggest
          top
        />
        {tasks && (
          <TaskList
            tasks={tasks}
            context="general"
            doneKey="general"
            empty={
              <EmptyState
                icon={<Inbox size={20} />}
                title="Keine allgemeinen Aufgaben"
                text="Sammle hier alles, was du irgendwann erledigen möchtest – etwa „Fahrrad reparieren“."
              />
            }
          />
        )}
      </Page>
    </DragBoard>
  );
}

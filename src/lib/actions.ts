/** Aufgaben-Aktionen mit Rückmeldung und „Rückgängig“. */
import { api } from "./api";
import { formatRelativeInline } from "./dates";
import { attempt, mutate, useStore } from "./store";
import { SKIP_REASONS } from "./skip";
import type { Task } from "./types";

const toast = (...a: Parameters<ReturnType<typeof useStore.getState>["toast"]>) => useStore.getState().toast(...a);
const today = () => useStore.getState().today;
const quote = (t: string) => `„${t.length > 40 ? t.slice(0, 38) + "…" : t}“`;

export async function deleteTask(task: Task) {
  if (!(await attempt(() => api.deleteTask(task.id)))) return;
  toast({
    message: `${quote(task.title)} gelöscht`,
    action: { label: "Rückgängig", run: () => void mutate(() => api.restoreTask(task.id)) },
  });
}

/** Verschiebt die Aufgabe selbst (keine Kopie). `null` = in die allgemeinen Aufgaben. */
export async function moveTask(task: Task, date: string | null) {
  if (task.kind === "daily") {
    toast({ message: "Daily Aufgaben bleiben an ihrem Tag." });
    return;
  }
  if (task.date === date) return;
  const from = task.date;
  const moved = await mutate(() => api.moveTask(task.id, date));
  if (!moved) return;
  toast({
    message: date ? `Verschoben auf ${formatRelativeInline(date, today())}` : "In die allgemeinen Aufgaben verschoben",
    action: { label: "Rückgängig", run: () => void mutate(() => api.moveTask(task.id, from)) },
  });
}

/** Kopiert (z. B. eine allgemeine Aufgabe) auf einen Tag. Das Original bleibt bestehen. */
export async function copyToDay(task: Task, date: string) {
  const copy = await mutate(() => api.copyTaskToDay(task.id, date));
  if (!copy) return;
  toast({
    message: `Für ${formatRelativeInline(date, today())} eingeplant`,
    action: { label: "Rückgängig", run: () => void mutate(() => api.deleteTask(copy.id)) },
  });
}

/**
 * Überspringt Aufgaben (bewusst nicht gemacht). Die Meldung bietet
 * „Rückgängig“ und – freiwillig – die Wahl eines Grundes.
 */
export async function skipTasks(tasks: Task[]) {
  const ids = tasks.map((t) => t.id);
  if (!ids.length) return;
  if (!(await attempt(() => api.skipTasks(ids, null)))) return;
  toast({
    message: ids.length === 1 ? `${quote(tasks[0].title)} übersprungen` : `${ids.length} Aufgaben übersprungen`,
    action: { label: "Rückgängig", run: () => void mutate(() => api.unskipTasks(ids)) },
    choices: {
      prompt: "Grund (freiwillig)",
      options: SKIP_REASONS.map((r) => ({
        label: r.label,
        run: () => void attempt(() => api.skipTasks(ids, r.key)),
      })),
    },
  });
}

/** Holt eine übersprungene Aufgabe zurück in die offenen Aufgaben. */
export async function unskipTask(task: Task) {
  if (!(await attempt(() => api.unskipTasks([task.id])))) return;
  toast({
    message: `${quote(task.title)} ist wieder offen`,
    action: { label: "Rückgängig", run: () => void mutate(() => api.skipTasks([task.id], task.skipReason)) },
  });
}

/** Aufgaben-Aktionen mit Rückmeldung und „Rückgängig“. */
import { api } from "./api";
import { formatRelativeInline } from "./dates";
import { attempt, mutate, useStore, type Selected } from "./store";
import { SKIP_REASONS } from "./skip";
import type { Postponed, Task } from "./types";
import { confirmDialog } from "../components/Dialog";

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
  const moved = await mutate(() => api.moveTask(task.id, date));
  if (!moved) return;
  // Beim dritten Wegschieben von einem begonnenen Tag: einmalig nachfragen, ob bewusst überspringen besser passt
  const fromStarted = task.date !== null && task.date <= today();
  const third = fromStarted && task.skipped === false && (await api.postponeCount(task.id).catch(() => 0)) === POSTPONE_HINT_AT;
  toast({
    message: date ? `Verschoben auf ${formatRelativeInline(date, today())}` : "In die allgemeinen Aufgaben verschoben",
    action: { label: "Rückgängig", run: () => void mutate(() => undoMove(task)) },
    choices: third
      ? {
          prompt: `Schon ${POSTPONE_HINT_AT}× verschoben – lieber bewusst überspringen`,
          options: [
            {
              label: "Überspringen",
              // zurück an den alten Tag und dort überspringen – zählt dort ehrlich als nicht gemacht
              run: () =>
                void mutate(async () => {
                  await undoMove(task);
                  await api.skipTasks([task.id], null);
                }),
            },
          ],
        }
      : undefined,
  });
}

/** Ab wie vielen Verschiebungen einmal nachgefragt wird */
export const POSTPONE_HINT_AT = 3;

/**
 * Eingeplante Kopie einer allgemeinen Aufgabe erledigt: Steht das Original in
 * Allgemein noch offen, fragt eine Meldung, ob es dort auch abgehakt werden soll.
 */
export async function offerDoneInGeneral(task: Task) {
  if (task.sourceTaskId === null || task.date === null) return;
  const general = await api.listGeneral().catch(() => []);
  const original = general.find((t) => t.id === task.sourceTaskId && !t.done && !t.skipped);
  if (!original) return;
  toast({
    message: `Auch ${quote(original.title)} in Allgemein abhaken?`,
    action: { label: "Abhaken", run: () => void attempt(() => api.setTaskDone(original.id, true)) },
  });
}

/**
 * Setzt eine Aufgabe an ihren Platz vor dem Verschieben zurück – ohne dass das
 * Zurücksetzen selbst als Verschiebung zählt. War sie übersprungen, ist sie es wieder.
 */
export async function undoMove(task: Pick<Task, "id" | "date" | "position" | "skipped" | "skipReason">) {
  await api.undoMove(task.id, task.date, task.position);
  if (task.skipped) await api.skipTasks([task.id], task.skipReason);
}

/** „Zurückholen“: verschobene Aufgabe kommt als offene Aufgabe an ihren alten Tag zurück. */
export async function restorePostponed(item: Postponed) {
  const back = await mutate(() => api.restorePostponed(item.taskId, item.fromDate));
  if (!back) return;
  const target = item.currentDate;
  toast({
    message: `${quote(item.title)} ist zurück auf ${formatRelativeInline(item.fromDate, today())}`,
    action: { label: "Rückgängig", run: () => void mutate(() => api.moveTask(item.taskId, target)) },
  });
}

/** Zielname für Meldungen: „morgen“, „Fr 21.11.“ oder „Allgemein“. */
const destLabel = (date: string | null) => (date ? formatRelativeInline(date, today()) : "Allgemein");

/**
 * **Kopiert** eine Aufgabe auf einen Tag oder (`null`) nach Allgemein – das
 * Original bleibt, wo es ist (z. B. „Auch morgen“ oder eine allgemeine Aufgabe einplanen).
 */
export async function copyTask(task: Task, date: string | null) {
  const copy = await mutate(() => api.copyTask(task.id, date));
  if (!copy) return;
  toast({
    message:
      task.date === null && date
        ? `Für ${destLabel(date)} eingeplant`
        : `${quote(task.title)} ${date ? `auch für ${destLabel(date)} eingeplant` : "auch in Allgemein abgelegt"}`,
    action: { label: "Rückgängig", run: () => void mutate(() => api.deleteTask(copy.id)) },
  });
}

/** Woandershin: verschieben oder – mit „Auch hier behalten“ – kopieren. */
export function sendTo(task: Task, date: string | null, keep: boolean) {
  return keep ? copyTask(task, date) : moveTask(task, date);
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

/**
 * Startet „In Arbeit“ (oder setzt fort). Eine zukünftige Aufgabe wird nach
 * Rückfrage auf heute geholt; eine von einem früheren Tag kommt automatisch auf
 * heute (dort zählt sie dann als verschoben).
 */
export async function startWork(task: Task) {
  const t = today();
  if (task.date && task.date > t) {
    const ok = await confirmDialog({
      title: "Auf heute holen?",
      message: `${quote(task.title)} ist für ${formatRelativeInline(task.date, t)} geplant. Um daran zu arbeiten, holst du sie auf heute.`,
      confirmLabel: "Auf heute & starten",
    });
    if (!ok) return;
    if (!(await attempt(() => api.moveTask(task.id, t)))) return;
  }
  const started = await mutate(() => api.startWork(task.id));
  // Daily Aufgaben bleiben an ihrem Tag (z. B. über Mitternacht in Arbeit)
  if (started && task.kind !== "daily" && task.date && task.date < t) {
    toast({ message: `${quote(task.title)} ist jetzt auf heute (${formatRelativeInline(task.date, t)} zählt sie als verschoben)` });
  }
}

export const pauseWork = (task: Task) => attempt(() => api.pauseWork(task.id));

/**
 * Aufgabe aus „In Arbeit“ zurück zu den offenen gezogen: nicht mehr in Arbeit,
 * auf Wunsch an der neuen Stelle (`order` = neue Reihenfolge der Liste).
 */
export async function releaseWork(task: Task, order: number[] | null) {
  const running = task.runningSince !== null;
  const ok = await attempt(async () => {
    await api.stopWork(task.id);
    if (order) await api.reorderTasks(order);
  });
  if (!ok) return;
  toast({
    message: `${quote(task.title)} ist nicht mehr in Arbeit`,
    action: {
      label: "Rückgängig",
      run: () =>
        void mutate(async () => {
          await api.startWork(task.id);
          if (!running) await api.pauseWork(task.id);
        }),
    },
  });
}
export const stopWork = (task: Task) => attempt(() => api.stopWork(task.id));

/**
 * Abhaken, das heute zählt: für Aufgaben aus „Offen von früheren Tagen“ und
 * Aufgaben zukünftiger Tage. Sie kommen dabei auf heute.
 */
export async function completeToday(task: Task) {
  const done = await mutate(() => api.completeToday(task.id));
  if (!done) return;
  // Daily Aufgaben (z. B. über Mitternacht in Arbeit) zählen an ihrem eigenen Tag
  const daily = task.kind === "daily" && task.date !== null;
  toast({
    message: daily
      ? `${quote(task.title)} erledigt – zählt für ${formatRelativeInline(task.date!, today())}`
      : `${quote(task.title)} heute erledigt`,
    action: {
      label: "Rückgängig",
      run: () =>
        void mutate(async () => {
          await api.setTaskDone(task.id, false);
          if (!daily) await undoMove(task);
        }),
    },
  });
  if (!daily) await offerDoneInGeneral(task);
}

// ---------------------------------------------------------------------------
// Mehrere Aufgaben auf einmal (Mehrfachauswahl)
// ---------------------------------------------------------------------------

const count = (n: number) => (n === 1 ? "1 Aufgabe" : `${n} Aufgaben`);

/** Abhaken – wie einzeln: aus „Offen von früheren Tagen“ und an zukünftigen Tagen zählt es heute. */
export async function completeMany(items: Selected[]) {
  const t = today();
  const open = items.filter((i) => !i.task.done);
  if (!open.length) return;
  const viaToday = (i: Selected) => i.context === "overdue" || (i.task.date !== null && i.task.date > t);
  const ok = await attempt(async () => {
    for (const i of open) {
      if (viaToday(i)) await api.completeToday(i.task.id);
      else await api.setTaskDone(i.task.id, true);
    }
  });
  if (!ok) return;
  toast({
    message: `${count(open.length)} erledigt`,
    action: {
      label: "Rückgängig",
      run: () =>
        void mutate(async () => {
          for (const i of open) {
            await api.setTaskDone(i.task.id, false);
            if (viaToday(i) && i.task.kind !== "daily") await undoMove(i.task);
            else if (i.task.skipped) await api.skipTasks([i.task.id], i.task.skipReason);
          }
        }),
    },
  });
}

/**
 * Mehrere Aufgaben woandershin: verschieben oder (`keep`) kopieren. Daily
 * Aufgaben und Übersprungenes bleiben, ebenso Aufgaben, die schon dort stehen.
 */
export async function sendMany(items: Selected[], date: string | null, keep: boolean) {
  const all = items.map((i) => i.task).filter((x) => x.kind !== "daily" && !x.skipped);
  const tasks = all.filter((x) => x.date !== date);
  const kept = items.length - tasks.length;
  const rest = kept ? ` · ${kept} unverändert` : "";
  if (!tasks.length) {
    if (items.some((i) => i.task.kind === "daily")) toast({ message: "Daily Aufgaben bleiben an ihrem Tag." });
    return;
  }
  if (keep) {
    const copies: number[] = [];
    const ok = await attempt(async () => {
      for (const x of tasks) copies.push((await api.copyTask(x.id, date)).id);
    });
    if (!ok) return;
    toast({
      message: `${count(copies.length)} ${date ? `auch für ${destLabel(date)} eingeplant` : "auch in Allgemein abgelegt"}${rest}`,
      action: { label: "Rückgängig", run: () => void mutate(async () => { for (const id of copies) await api.deleteTask(id); }) },
    });
    return;
  }
  const ok = await attempt(async () => {
    for (const x of tasks) await api.moveTask(x.id, date);
  });
  if (!ok) return;
  toast({
    message: `${count(tasks.length)} ${date ? `auf ${destLabel(date)}` : "nach Allgemein"} verschoben${rest}`,
    action: { label: "Rückgängig", run: () => void mutate(async () => { for (const x of tasks) await undoMove(x); }) },
  });
}

export async function deleteMany(items: Selected[]) {
  const ids = items.map((i) => i.task.id);
  if (!ids.length) return;
  if (!(await attempt(async () => { for (const id of ids) await api.deleteTask(id); }))) return;
  toast({
    message: `${count(ids.length)} gelöscht`,
    action: { label: "Rückgängig", run: () => void mutate(async () => { for (const id of ids) await api.restoreTask(id); }) },
  });
}

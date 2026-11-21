import { invoke } from "@tauri-apps/api/core";
import type {
  EstimateFactor,
  BackupInfo, DayMinutes, FactWork, InsightData, Stats, Category, DataInfo, DaySummary, InitInfo, DayNote, Postponed, SkipReason, SortMode, Subtask, Task, TaskPreset, Template, TemplateSubtask,
} from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Im Browser (UI-Tests, Screenshots, `npm run dev:web`) läuft dasselbe
 * Rust-Backend als Test-Server (src-tauri/examples/test_server.rs) und wird
 * per HTTP angesprochen – gleiche Befehle, gleiche Antworten wie in der App.
 */
const testBackend = (): string | undefined =>
  (typeof window !== "undefined" ? (window as { __DAILO_BACKEND__?: string }).__DAILO_BACKEND__ : undefined) ??
  import.meta.env.VITE_DAILO_BACKEND;

/** Lesende Befehle: gleichzeitige gleiche Anfragen (z. B. zwei Ansichten nach einer Änderung) teilen sich eine Antwort. */
const READS = /^(list_|get_|day_summaries$|active_work$|open_counts$|task_presets$|done_minutes$|work_for_day$)/;
const inflight = new Map<string, Promise<unknown>>();

function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!READS.test(cmd)) {
    // nach einer Änderung nie eine vorher gestartete Antwort wiederverwenden
    inflight.clear();
    return send<T>(cmd, args);
  }
  const key = cmd + JSON.stringify(args);
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = send<T>(cmd, args).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function send<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  if (isTauri) return invoke<T>(cmd, args);
  const backend = testBackend();
  if (!backend) throw "Kein Backend: Dailo läuft hier im Browser. Starte die App oder die Browser-Vorschau mit „npm run dev:web“.";
  // Text statt JSON-Kopfzeile: einfache Anfrage ohne Vorab-Prüfung (CORS)
  const res = await fetch(`${backend}/invoke/${cmd}`, { method: "POST", body: JSON.stringify(args) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  // Fehler kommen wie bei `invoke` als Text (siehe errorMessage)
  if (!res.ok) throw data;
  return data as T;
}

/**
 * Wo eine neu eingetippte Aufgabe landet: `"end"` hinter den eigenen Aufgaben
 * (über den Routinen), `"top"` ganz oben, `{ after }` direkt hinter der zuvor getippten.
 */
export type NewTaskPlace = "end" | "top" | { after: number };

export const api = {
  appInit: () => call<InitInfo>("app_init"),
  ensureToday: () => call<string>("ensure_today"),

  listDay: (date: string) => call<Task[]>("list_day", { date }),
  listGeneral: () => call<Task[]>("list_general"),
  listOverdue: (today: string) => call<Task[]>("list_overdue", { today }),
  daySummaries: (from: string, to: string) => call<DaySummary[]>("day_summaries", { from, to }),
  /** Zähler der Seitenleiste: offen heute / offene allgemeine Aufgaben */
  openCounts: (today: string) => call<{ today: number; general: number }>("open_counts", { today }),

  createTask: (
    title: string,
    date: string | null,
    categoryId: number | null,
    effort: { difficulty: number | null; durationMin: number | null } = { difficulty: null, durationMin: null },
    place: NewTaskPlace = "end",
  ) =>
    call<Task>("create_task", {
      title, date, categoryId, difficulty: effort.difficulty, durationMin: effort.durationMin,
      top: place === "top", after: typeof place === "object" ? place.after : null,
    }),
  /** Werte früherer Aufgaben je Titel (neueste zuerst) – für Vorschläge beim Anlegen */
  taskPresets: () => call<TaskPreset[]>("task_presets"),
  /** persönlicher Schätzfaktor (gemessen ÷ geschätzt, ab 8 Messungen) */
  getEstimateFactor: () => call<EstimateFactor | null>("get_estimate_factor"),
  updateTaskTitle: (id: number, title: string) => call<void>("update_task_title", { id, title }),
  updateTaskNotes: (id: number, notes: string) => call<void>("update_task_notes", { id, notes }),
  setTaskCategory: (id: number, categoryId: number | null) => call<void>("set_task_category", { id, categoryId }),
  setTaskDone: (id: number, done: boolean) => call<void>("set_task_done", { id, done }),
  /** Bewusst nicht gemacht – bleibt für die Statistik erhalten. */
  skipTasks: (ids: number[], reason: SkipReason | null) => call<void>("skip_tasks", { ids, reason }),
  unskipTasks: (ids: number[]) => call<void>("unskip_tasks", { ids }),
  setSkipReason: (id: number, reason: SkipReason | null) => call<void>("set_skip_reason", { id, reason }),
  setTaskDifficulty: (id: number, difficulty: number | null) => call<void>("set_task_difficulty", { id, difficulty }),
  setTaskDuration: (id: number, durationMin: number | null) => call<void>("set_task_duration", { id, durationMin }),
  deleteTask: (id: number) => call<void>("delete_task", { id }),
  restoreTask: (id: number) => call<void>("restore_task", { id }),
  /** Verschiebt dieselbe Aufgabe (keine Kopie). `null` = in die allgemeinen Aufgaben. */
  moveTask: (id: number, date: string | null) => call<Task>("move_task", { id, date }),
  completeToday: (id: number) => call<Task>("complete_today", { id }),
  startWork: (id: number) => call<Task>("start_work", { id }),
  pauseWork: (id: number) => call<Task>("pause_work", { id }),
  stopWork: (id: number) => call<void>("stop_work", { id }),
  activeWork: () => call<Task | null>("active_work"),
  endWorkAt: (id: number, endedAt: string) => call<Task>("end_work_at", { id, endedAt }),
  setWorkedTime: (id: number, seconds: number) => call<Task>("set_worked_time", { id, seconds }),
  /** Sitzungen aller Aufgaben mit Zeit an diesem Tag (für „geschafft“) */
  workForDay: (date: string) => call<FactWork[]>("work_for_day", { date }),
  undoMove: (id: number, date: string | null, position: number) => call<Task>("undo_move", { id, date, position }),
  restorePostponed: (id: number, fromDate: string) => call<Task>("restore_postponed", { id, fromDate }),
  /** Aufgaben, die von diesem Tag weg verschoben wurden */
  listPostponed: (date: string) => call<Postponed[]>("list_postponed", { date }),
  /** von wie vielen Tagen die Aufgabe schon weggeschoben wurde */
  postponeCount: (id: number) => call<number>("postpone_count", { id }),
  getDayNote: (date: string) => call<DayNote | null>("get_day_note", { date }),
  setDayNoteText: (date: string, text: string) => call<void>("set_day_note_text", { date, text }),
  setDayMood: (date: string, mood: number | null) => call<void>("set_day_mood", { date, mood }),
  /** Erzeugt eine unabhängige Kopie auf dem Tag. */
  /** Kopie auf einen Tag oder (`null`) nach Allgemein – das Original bleibt */
  copyTask: (id: number, date: string | null) => call<Task>("copy_task", { id, date }),
  reorderTasks: (ids: number[]) => call<void>("reorder_tasks", { ids }),
  freezeSort: (mode: SortMode) => call<void>("freeze_sort", { mode }),

  addSubtask: (taskId: number, title: string) => call<Subtask>("add_subtask", { taskId, title }),
  updateSubtaskTitle: (id: number, title: string) => call<void>("update_subtask_title", { id, title }),
  setSubtaskDone: (id: number, done: boolean) => call<void>("set_subtask_done", { id, done }),
  deleteSubtask: (id: number) => call<void>("delete_subtask", { id }),
  reorderSubtasks: (taskId: number, ids: number[]) => call<void>("reorder_subtasks", { taskId, ids }),

  listTemplates: () => call<Template[]>("list_templates"),
  /** auch gelöschte Vorlagen – für Statistik und Erkenntnisse */
  listTemplateHistory: () => call<Template[]>("list_template_history"),
  createTemplate: (title: string, categoryId: number | null) => call<Template>("create_template", { title, categoryId }),
  updateTemplateTitle: (id: number, title: string) => call<void>("update_template_title", { id, title }),
  updateTemplateNotes: (id: number, notes: string) => call<void>("update_template_notes", { id, notes }),
  setTemplateCategory: (id: number, categoryId: number | null) => call<void>("set_template_category", { id, categoryId }),
  setTemplateActive: (id: number, active: boolean) => call<void>("set_template_active", { id, active }),
  /** Wochentage als Bitmaske: Bit 0 = Montag … Bit 6 = Sonntag (127 = jeden Tag) */
  setTemplateWeekdays: (id: number, weekdays: number) => call<void>("set_template_weekdays", { id, weekdays }),
  setTemplateDifficulty: (id: number, difficulty: number | null) =>
    call<void>("set_template_difficulty", { id, difficulty }),
  setTemplateDuration: (id: number, durationMin: number | null) =>
    call<void>("set_template_duration", { id, durationMin }),
  deleteTemplate: (id: number) => call<void>("delete_template", { id }),
  reorderTemplates: (ids: number[]) => call<void>("reorder_templates", { ids }),
  addTemplateSubtask: (templateId: number, title: string) =>
    call<TemplateSubtask>("add_template_subtask", { templateId, title }),
  updateTemplateSubtask: (id: number, title: string) => call<void>("update_template_subtask", { id, title }),
  deleteTemplateSubtask: (id: number) => call<void>("delete_template_subtask", { id }),
  reorderTemplateSubtasks: (templateId: number, ids: number[]) =>
    call<void>("reorder_template_subtasks", { templateId, ids }),

  listCategories: () => call<Category[]>("list_categories"),
  createCategory: (name: string, color: string) => call<Category>("create_category", { name, color }),
  updateCategory: (id: number, name: string, color: string) => call<void>("update_category", { id, name, color }),
  categoryUsage: (id: number) => call<number>("category_usage", { id }),
  deleteCategory: (id: number, reassignTo: number | null) => call<void>("delete_category", { id, reassignTo }),
  reorderCategories: (ids: number[]) => call<void>("reorder_categories", { ids }),

  setSetting: (key: string, value: string) => call<void>("set_setting", { key, value }),

  getStats: (from: string | null) => call<Stats>("get_stats", { from }),
  getInsightData: () => call<InsightData>("get_insight_data"),
  /** geschätzte Minuten erledigter Aufgaben je Tag */
  doneMinutes: (from: string, to: string) => call<DayMinutes[]>("done_minutes", { from, to }),
  retentionPreview: (days: number) => call<number>("retention_preview", { days }),
  setHistoryRetention: (value: string) => call<number>("set_history_retention", { value }),
  setBackupKeep: (value: string) => call<void>("set_backup_keep", { value }),
  deleteAllBackups: () => call<number>("delete_all_backups"),

  dataInfo: () => call<DataInfo>("data_info"),
  listBackups: () => call<BackupInfo[]>("list_backups"),
  exportBackup: (path: string) => call<void>("export_backup", { path }),
  restoreBackup: (path: string) => call<string>("restore_backup", { path }),
  revealInFinder: (backups: boolean) => call<void>("reveal_in_finder", { backups }),
};

export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Unbekannter Fehler";
}

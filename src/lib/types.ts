export interface Category {
  id: number;
  name: string;
  color: string;
  position: number;
}

export interface Subtask {
  id: number;
  taskId: number;
  title: string;
  done: boolean;
  position: number;
}

export type TaskKind = "manual" | "daily";

export interface Task {
  id: number;
  title: string;
  notes: string;
  categoryId: number | null;
  /** null = allgemeine Aufgabe */
  date: string | null;
  done: boolean;
  position: number;
  kind: TaskKind;
  templateId: number | null;
  sourceTaskId: number | null;
  subtasks: Subtask[];
  plannedDates: string[];
  /** Schwierigkeit 1–10 */
  difficulty: number | null;
  /** geschätzte Dauer in Minuten */
  durationMin: number | null;
  /** bewusst nicht gemacht („Übersprungen“) – schließt `done` aus */
  skipped: boolean;
  skipReason: SkipReason | null;
  /** gerade in Arbeit (läuft oder pausiert) – höchstens eine Aufgabe */
  inProgress: boolean;
  /** Beginn der laufenden Sitzung (UTC, ISO); null = Zeit steht */
  runningSince: string | null;
  /** gearbeitete Sekunden ohne die laufende Sitzung */
  workedSec: number;
  /** Daily Aufgabe, deren Vorlage gelöscht wurde */
  templateDeleted: boolean;
}

export type SkipReason = "time" | "obsolete" | "motivation" | "other";

/** Werte einer früheren gleichnamigen Aufgabe – zum Übernehmen beim Anlegen. */
export interface TaskPreset {
  title: string;
  categoryId: number | null;
  difficulty: number | null;
  durationMin: number | null;
  /** Tag der Quell-Aufgabe (allgemeine Aufgaben: Tag des Anlegens) */
  date: string | null;
  /** wie oft es Aufgaben mit diesem Titel gibt */
  uses: number;
}

export interface TemplateSubtask {
  id: number;
  templateId: number;
  title: string;
  position: number;
}

export interface Template {
  id: number;
  title: string;
  notes: string;
  categoryId: number | null;
  active: boolean;
  position: number;
  subtasks: TemplateSubtask[];
  difficulty: number | null;
  durationMin: number | null;
  /** gelöscht – nur noch in Statistik und Erkenntnissen */
  deleted: boolean;
}

export interface DaySummary {
  date: string;
  total: number;
  done: number;
  skipped: number;
  hasNote: boolean;
}

/** Eine Aufgabe, die von diesem Tag weg verschoben wurde – zählt dort als nicht geschafft. */
export interface Postponed {
  taskId: number;
  title: string;
  categoryId: number | null;
  fromDate: string;
  /** null = in die allgemeinen Aufgaben */
  toDate: string | null;
  /** wo die Aufgabe jetzt steht */
  currentDate: string | null;
  done: boolean;
}

export interface DayNote {
  date: string;
  text: string;
  /** 1 (schlecht) – 5 (sehr gut) */
  mood: number | null;
  /** vor diesem Tag geschrieben → Erinnerung */
  writtenAhead: boolean;
}

export interface BackupInfo {
  name: string;
  path: string;
  kind: "auto" | "safety";
  size: number;
  modified: string;
}

export interface DataInfo {
  dataDir: string;
  dbPath: string;
  backupDir: string;
}

export type Theme = "system" | "light" | "dark";
export type Accent = "violet" | "blue" | "teal" | "rose" | "amber" | "graphite";

export interface InitInfo {
  today: string;
  settings: Record<string, string>;
  version: string;
}

export type SortMode = "manual" | "duration_asc" | "duration_desc" | "difficulty_asc" | "difficulty_desc" | "category";

export interface DayStat {
  date: string;
  total: number;
  done: number;
  /** bewusst übersprungen – zählt als nicht geschafft */
  skipped: number;
  /** von diesem Tag weg verschoben – zählt als nicht geschafft */
  postponed: number;
  mood: number | null;
  dailyTotal: number;
  dailyDone: number;
  dailySkipped: number;
  missed: number;
  minutesPlanned: number;
  minutesDone: number;
}

export interface CategoryStat {
  categoryId: number | null;
  done: number;
  minutes: number;
}

export interface TemplateStat {
  templateId: number;
  title: string;
  active: boolean;
  /** gelöscht – der Verlauf bleibt in der Statistik */
  deleted: boolean;
  done: number;
  missed: number;
  /** bewusst ausgelassen (im Gegensatz zu verpasst) */
  skipped: number;
  currentStreak: number;
  bestStreak: number;
}

export interface SkipGroup {
  categoryId: number | null;
  title: string;
  skipped: number;
  postponed: number;
  /** wie oft insgesamt eingeplant */
  total: number;
}

export interface Stats {
  today: string;
  firstUse: string;
  days: DayStat[];
  categories: CategoryStat[];
  templates: TemplateStat[];
  hours: number[];
  difficulty: number[];
  generalDone: number;
  subtasksDone: number;
  /** Zeit, nicht mehr nötig, Lust, Anderes, ohne Grund */
  skipReasons: number[];
  skippedCategories: SkipGroup[];
  skippedTitles: SkipGroup[];
  postponedTotal: number;
  postponedLaterDone: number;
  postponedToGeneral: number;
  generalOpen: number;
  overdueOpen: number;
  activeTemplates: number;
}

export interface FactTask {
  id: number;
  date: string | null;
  daily: boolean;
  done: boolean;
  /** lokale Zeit „YYYY-MM-DD HH:MM“ */
  doneAt: string | null;
  skipped: boolean;
  /** lokale Zeit „YYYY-MM-DD HH:MM“ */
  skippedAt: string | null;
  skipReason: SkipReason | null;
  created: string;
  difficulty: number | null;
  duration: number | null;
  categoryId: number | null;
  templateId: number | null;
  title: string;
  subtasks: number;
  subtasksDone: number;
  notes: boolean;
  /** verpasste Daily mit gemessener Zeit (ausgeblendet, zählt als verpasst) */
  missed: boolean;
}

export interface DayMinutes {
  date: string;
  minutes: number;
}

export interface InsightData {
  today: string;
  firstUse: string;
  tasks: FactTask[];
  missed: { date: string; templateId: number | null }[];
  postponed: FactPostponed[];
  /** nur die Stimmung – der Notiztext wird nie ausgewertet */
  moods: { date: string; mood: number }[];
  work: FactWork[];
}

/** Arbeitssitzung in lokaler Zeit; Nachträge (`manual`) haben keine Uhrzeit-Spanne. */
export interface FactWork {
  taskId: number;
  /** lokale Zeit „YYYY-MM-DDTHH:MM:SS“ */
  start: string;
  /** null = läuft gerade */
  end: string | null;
  /** bei Nachträgen auch negativ (Korrektur) */
  seconds: number;
  manual: boolean;
  /** Nachträge/Korrekturen: Tag, an dem sie zählen (Tag der Aufgabe, nie in der Zukunft) */
  day?: string | null;
}

export interface FactPostponed {
  taskId: number;
  from: string;
  to: string | null;
  title: string;
  categoryId: number | null;
  difficulty: number | null;
  duration: number | null;
  created: string;
  done: boolean;
}

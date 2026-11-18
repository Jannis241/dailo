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
}

export interface DaySummary {
  date: string;
  total: number;
  done: number;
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
  dailyTotal: number;
  dailyDone: number;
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
  done: number;
  missed: number;
  currentStreak: number;
  bestStreak: number;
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
  generalOpen: number;
  overdueOpen: number;
  activeTemplates: number;
}

export interface FactTask {
  date: string | null;
  daily: boolean;
  done: boolean;
  /** lokale Zeit „YYYY-MM-DD HH:MM“ */
  doneAt: string | null;
  created: string;
  difficulty: number | null;
  duration: number | null;
  categoryId: number | null;
  templateId: number | null;
  title: string;
  subtasks: number;
  subtasksDone: number;
  notes: boolean;
}

export interface InsightData {
  today: string;
  firstUse: string;
  tasks: FactTask[];
  missed: { date: string; templateId: number | null }[];
}

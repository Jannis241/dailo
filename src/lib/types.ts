/**
 * Typen der Oberfläche.
 *
 * Alles, was zwischen Rust und Oberfläche ausgetauscht wird, ist in
 * `./generated` aus den Rust-Strukturen erzeugt (ts-rs) – nie von Hand ändern.
 * Neu erzeugen: `npm run test:rust` (die CI prüft, dass sie aktuell sind).
 * Hier stehen nur die Re-Exporte und Typen, die es allein in der Oberfläche gibt.
 */
export type { BackupInfo } from "./generated/BackupInfo";
export type { Category } from "./generated/Category";
export type { CategoryStat } from "./generated/CategoryStat";
export type { DataInfo } from "./generated/DataInfo";
export type { DayMinutes } from "./generated/DayMinutes";
export type { EstimateFactor } from "./generated/EstimateFactor";
export type { DayNote } from "./generated/DayNote";
export type { DayStat } from "./generated/DayStat";
export type { DaySummary } from "./generated/DaySummary";
export type { FactMissed } from "./generated/FactMissed";
export type { FactMood } from "./generated/FactMood";
export type { FactPostponed } from "./generated/FactPostponed";
export type { FactTask } from "./generated/FactTask";
export type { FactWork } from "./generated/FactWork";
export type { InitInfo } from "./generated/InitInfo";
export type { InsightData } from "./generated/InsightData";
export type { OpenCounts } from "./generated/OpenCounts";
export type { Postponed } from "./generated/Postponed";
export type { SkipGroup } from "./generated/SkipGroup";
export type { Stats } from "./generated/Stats";
export type { Subtask } from "./generated/Subtask";
export type { Task } from "./generated/Task";
export type { TaskPreset } from "./generated/TaskPreset";
export type { Template } from "./generated/Template";
export type { TemplateStat } from "./generated/TemplateStat";
export type { TemplateSubtask } from "./generated/TemplateSubtask";

import type { Task } from "./generated/Task";

/** „manual“ (selbst angelegt) oder „daily“ (aus einer Daily-Vorlage) */
export type TaskKind = Task["kind"];
/** Grund fürs Überspringen (freiwillig) */
export type SkipReason = NonNullable<Task["skipReason"]>;

// --- nur in der Oberfläche --------------------------------------------------

export type Theme = "system" | "light" | "dark";
export type Accent = "violet" | "blue" | "teal" | "rose" | "amber" | "graphite";
export type SortMode = "manual" | "duration_asc" | "duration_desc" | "difficulty_asc" | "difficulty_desc" | "category";

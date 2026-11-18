use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: i64,
    pub name: String,
    pub color: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Subtask {
    pub id: i64,
    pub task_id: i64,
    pub title: String,
    pub done: bool,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: i64,
    pub title: String,
    pub notes: String,
    pub category_id: Option<i64>,
    /// `None` = allgemeine Aufgabe (keinem Tag zugeordnet)
    pub date: Option<String>,
    pub done: bool,
    pub position: i64,
    /// "manual" oder "daily"
    pub kind: String,
    pub template_id: Option<i64>,
    pub source_task_id: Option<i64>,
    pub subtasks: Vec<Subtask>,
    /// Tage, auf die diese (allgemeine) Aufgabe kopiert wurde
    pub planned_dates: Vec<String>,
    /// Schwierigkeit 1–10 (optional)
    pub difficulty: Option<i64>,
    /// geschätzte Dauer in Minuten (optional)
    pub duration_min: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateSubtask {
    pub id: i64,
    pub template_id: i64,
    pub title: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    pub id: i64,
    pub title: String,
    pub notes: String,
    pub category_id: Option<i64>,
    pub active: bool,
    pub position: i64,
    pub subtasks: Vec<TemplateSubtask>,
    pub difficulty: Option<i64>,
    pub duration_min: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DaySummary {
    pub date: String,
    pub total: i64,
    pub done: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    /// "auto" oder "safety"
    pub kind: String,
    pub size: u64,
    pub modified: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataInfo {
    pub data_dir: String,
    pub db_path: String,
    pub backup_dir: String,
}

/// Kennzahlen eines Kalendertags (für Statistiken).
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct DayStat {
    pub date: String,
    /// Aufgaben an diesem Tag (inkl. Daily Aufgaben)
    pub total: i64,
    pub done: i64,
    pub daily_total: i64,
    pub daily_done: i64,
    /// verpasste (entfernte) Daily Aufgaben
    pub missed: i64,
    pub minutes_planned: i64,
    pub minutes_done: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CategoryStat {
    pub category_id: Option<i64>,
    pub done: i64,
    pub minutes: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateStat {
    pub template_id: i64,
    pub title: String,
    pub active: bool,
    pub done: i64,
    pub missed: i64,
    pub current_streak: i64,
    pub best_streak: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub today: String,
    pub first_use: String,
    /// alle Tage mit Aufgaben (gesamte Zeit, inkl. der nächsten 14 Tage)
    pub days: Vec<DayStat>,
    // --- ab hier: nur im gewählten Zeitraum ---
    pub categories: Vec<CategoryStat>,
    pub templates: Vec<TemplateStat>,
    /// erledigte Aufgaben je Uhrzeit (0–23 Uhr, Zeitpunkt des Abhakens)
    pub hours: Vec<i64>,
    /// erledigte Aufgaben je Schwierigkeit 1–10
    pub difficulty: Vec<i64>,
    pub general_done: i64,
    pub subtasks_done: i64,
    // --- aktueller Stand ---
    pub general_open: i64,
    pub overdue_open: i64,
    pub active_templates: i64,
}

/// Eine Aufgabe in kompakter Form – Grundlage der lokal berechneten Erkenntnisse.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FactTask {
    pub date: Option<String>,
    pub daily: bool,
    pub done: bool,
    /// lokale Zeit des Abhakens, "YYYY-MM-DD HH:MM"
    pub done_at: Option<String>,
    /// lokales Erstellungsdatum
    pub created: String,
    pub difficulty: Option<i64>,
    pub duration: Option<i64>,
    pub category_id: Option<i64>,
    pub template_id: Option<i64>,
    pub title: String,
    pub subtasks: i64,
    pub subtasks_done: i64,
    pub notes: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FactMissed {
    pub date: String,
    pub template_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InsightData {
    pub today: String,
    pub first_use: String,
    pub tasks: Vec<FactTask>,
    pub missed: Vec<FactMissed>,
}

use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

// Jede Struktur hier ist Teil der Schnittstelle zur Oberfläche. `ts(export)`
// erzeugt beim Testen die passenden TypeScript-Typen in src/lib/generated –
// so können Rust und TypeScript nicht auseinanderlaufen.

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct Category {
    pub id: i64,
    pub name: String,
    pub color: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct Subtask {
    pub id: i64,
    pub task_id: i64,
    pub title: String,
    pub done: bool,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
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
    #[cfg_attr(test, ts(type = "\"manual\" | \"daily\""))]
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
    /// bewusst nicht gemacht („Übersprungen“)
    pub skipped: bool,
    /// "time" | "obsolete" | "motivation" | "other"
    #[cfg_attr(test, ts(type = "\"time\" | \"obsolete\" | \"motivation\" | \"other\" | null"))]
    pub skip_reason: Option<String>,
    /// gerade in Arbeit (läuft oder pausiert) – höchstens eine Aufgabe
    pub in_progress: bool,
    /// Beginn der laufenden Sitzung (UTC), `None` = Zeit steht
    pub running_since: Option<String>,
    /// gearbeitete Sekunden ohne die laufende Sitzung
    pub worked_sec: i64,
    /// Daily Aufgabe, deren Vorlage gelöscht wurde
    pub template_deleted: bool,
}

/// Werte einer früheren Aufgabe, die beim Anlegen einer gleichnamigen
/// Aufgabe übernommen werden können.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct TaskPreset {
    /// Titel der Quell-Aufgabe (ohne Leerzeichen am Rand)
    pub title: String,
    pub category_id: Option<i64>,
    pub difficulty: Option<i64>,
    pub duration_min: Option<i64>,
    /// Tag der Quell-Aufgabe (bei allgemeinen Aufgaben: Tag des Anlegens)
    pub date: Option<String>,
    /// wie oft es Aufgaben mit diesem Titel gibt
    pub uses: i64,
    /// Ø gemessene Dauer der letzten (bis zu 5) erledigten Male mit Zeitmessung,
    /// auf 5 Minuten gerundet – erst ab 2 gemessenen Malen
    pub measured_min: Option<i64>,
    /// über wie viele gemessene Male gemittelt wurde
    pub measured_count: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct TemplateSubtask {
    pub id: i64,
    pub template_id: i64,
    pub title: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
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
    /// gelöscht – nur noch für Statistik und Erkenntnisse vorhanden
    pub deleted: bool,
    /// Wochentage als Bitmaske: Bit 0 = Montag … Bit 6 = Sonntag (127 = jeden Tag)
    pub weekdays: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct DaySummary {
    pub date: String,
    pub total: i64,
    pub done: i64,
    pub skipped: i64,
    /// Tagesnotiz oder Stimmung vorhanden
    pub has_note: bool,
    /// geschätzte Minuten der nicht übersprungenen Aufgaben (erledigt oder offen)
    pub minutes_planned: i64,
}

/// Eine Aufgabe, die von diesem Tag weg verschoben wurde (zählt dort als nicht geschafft).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct Postponed {
    pub task_id: i64,
    pub title: String,
    pub category_id: Option<i64>,
    pub from_date: String,
    /// wohin verschoben wurde (`None` = allgemeine Aufgaben)
    pub to_date: Option<String>,
    /// wo die Aufgabe jetzt steht und ob sie inzwischen erledigt ist
    pub current_date: Option<String>,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct DayNote {
    pub date: String,
    pub text: String,
    /// 1 (schlecht) – 5 (sehr gut)
    pub mood: Option<i64>,
    /// vor diesem Tag geschrieben (→ Erinnerung)
    pub written_ahead: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    /// "auto" oder "safety"
    #[cfg_attr(test, ts(type = "\"auto\" | \"safety\""))]
    pub kind: String,
    pub size: u64,
    pub modified: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct DataInfo {
    pub data_dir: String,
    pub db_path: String,
    pub backup_dir: String,
}

/// Kennzahlen eines Kalendertags (für Statistiken).
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct DayStat {
    pub date: String,
    /// Aufgaben an diesem Tag (inkl. Daily Aufgaben)
    pub total: i64,
    pub done: i64,
    /// bewusst übersprungen (zählt als nicht geschafft)
    pub skipped: i64,
    /// von diesem Tag weg verschoben (zählt als nicht geschafft)
    pub postponed: i64,
    /// Stimmung des Tages (1–5)
    pub mood: Option<i64>,
    pub daily_total: i64,
    pub daily_done: i64,
    pub daily_skipped: i64,
    /// verpasste (entfernte) Daily Aufgaben
    pub missed: i64,
    pub minutes_planned: i64,
    pub minutes_done: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct CategoryStat {
    pub category_id: Option<i64>,
    pub done: i64,
    pub minutes: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct TemplateStat {
    pub template_id: i64,
    pub title: String,
    pub active: bool,
    /// gelöscht (Verlauf bleibt in der Statistik)
    pub deleted: bool,
    pub done: i64,
    pub missed: i64,
    /// bewusst ausgelassen (im Gegensatz zu verpasst/vergessen)
    pub skipped: i64,
    pub current_streak: i64,
    pub best_streak: i64,
}

/// Anzahl übersprungener Aufgaben, gruppiert nach Kategorie oder Titel.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct SkipGroup {
    pub category_id: Option<i64>,
    pub title: String,
    pub skipped: i64,
    pub postponed: i64,
    /// wie oft insgesamt eingeplant (für die Quote)
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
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
    /// Gründe übersprungener Aufgaben: Zeit, nicht mehr nötig, Lust, Anderes, ohne Grund
    pub skip_reasons: Vec<i64>,
    /// übersprungen je Kategorie (nur Kategorie gesetzt, Titel leer)
    pub skipped_categories: Vec<SkipGroup>,
    /// am häufigsten übersprungene/verschobene Aufgaben (Titel)
    pub skipped_titles: Vec<SkipGroup>,
    /// Verschiebungen im Zeitraum, davon inzwischen erledigt / in „Allgemein“
    pub postponed_total: i64,
    pub postponed_later_done: i64,
    pub postponed_to_general: i64,
    // --- aktueller Stand ---
    pub general_open: i64,
    pub overdue_open: i64,
    pub active_templates: i64,
}

/// Eine Aufgabe in kompakter Form – Grundlage der lokal berechneten Erkenntnisse.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct FactTask {
    pub id: i64,
    pub date: Option<String>,
    pub daily: bool,
    pub done: bool,
    /// lokale Zeit des Abhakens, "YYYY-MM-DD HH:MM"
    pub done_at: Option<String>,
    pub skipped: bool,
    /// lokale Zeit des Überspringens, "YYYY-MM-DD HH:MM"
    pub skipped_at: Option<String>,
    #[cfg_attr(test, ts(type = "\"time\" | \"obsolete\" | \"motivation\" | \"other\" | null"))]
    pub skip_reason: Option<String>,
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
    /// verpasste Daily mit gemessener Zeit (ausgeblendet, zählt als verpasst)
    pub missed: bool,
}

/// Wie lange Aufgaben im Verhältnis zur Schätzung typischerweise dauern.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct EstimateFactor {
    /// Median aus gemessener Zeit ÷ geschätzter Dauer (1,3 = 30 % länger)
    pub factor: f64,
    /// aus wie vielen erledigten Aufgaben
    pub n: i64,
}

/// Zähler der Seitenleiste.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct OpenCounts {
    pub today: i64,
    pub general: i64,
}

/// Minuten an einem Tag.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct DayMinutes {
    pub date: String,
    pub minutes: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct FactMissed {
    pub date: String,
    pub template_id: Option<i64>,
}

/// Eine Verschiebung: die Aufgabe war an `from` geplant und wurde weggeschoben.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct FactPostponed {
    pub task_id: i64,
    pub from: String,
    pub to: Option<String>,
    pub title: String,
    pub category_id: Option<i64>,
    pub difficulty: Option<i64>,
    pub duration: Option<i64>,
    /// lokales Erstellungsdatum der Aufgabe
    pub created: String,
    /// inzwischen erledigt?
    pub done: bool,
}

/// Stimmung eines Tages (der Notiztext wird nie ausgewertet).
/// Eine Arbeitssitzung (lokale Zeit). Nachträge haben `manual = true` und
/// keine Uhrzeit-Spanne; `seconds` kann dort auch negativ sein (Korrektur).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct FactWork {
    pub task_id: i64,
    /// lokale Zeit `YYYY-MM-DDTHH:MM:SS` (bei Nachträgen: Zeitpunkt des Eintrags)
    pub start: String,
    pub end: Option<String>,
    pub seconds: i64,
    pub manual: bool,
    /// Nachträge/Korrekturen: der Tag, an dem sie zählen (sonst `None`)
    pub day: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct FactMood {
    pub date: String,
    pub mood: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(TS), ts(export))]
pub struct InsightData {
    pub today: String,
    pub first_use: String,
    pub tasks: Vec<FactTask>,
    pub missed: Vec<FactMissed>,
    pub postponed: Vec<FactPostponed>,
    pub moods: Vec<FactMood>,
    pub work: Vec<FactWork>,
}

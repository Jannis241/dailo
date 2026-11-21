//! Tauri-Befehle: dünne Schicht zwischen Oberfläche und `repo`.

use crate::backup::{self, Paths};
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::repo;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    pub db: Mutex<Option<Connection>>,
    pub paths: Option<Paths>,
    pub init_error: Option<String>,
    /// Datum, für das `ensure_day` zuletzt gelaufen ist
    pub prepared_day: Mutex<Option<String>>,
}

impl AppState {
    fn with<T>(&self, f: impl FnOnce(&mut Connection) -> AppResult<T>) -> AppResult<T> {
        let mut guard = self
            .db
            .lock()
            .map_err(|_| AppError::msg("Interner Fehler: Datenbank gesperrt."))?;
        let conn = guard
            .as_mut()
            .ok_or_else(|| AppError::msg(self.init_error.clone().unwrap_or_else(|| "Datenbank nicht verfügbar.".into())))?;
        f(conn)
    }

    fn paths(&self) -> AppResult<&Paths> {
        self.paths
            .as_ref()
            .ok_or_else(|| AppError::msg("Datenordner nicht verfügbar."))
    }

    /// Stellt sicher, dass der heutige Tag vorbereitet ist (Routinen,
    /// Tagessicherung). Läuft pro Kalendertag nur einmal wirklich.
    fn prepare_today(&self) -> AppResult<String> {
        let today = repo::local_today();
        let mut prepared = self
            .prepared_day
            .lock()
            .map_err(|_| AppError::msg("Interner Fehler."))?;
        if prepared.as_deref() != Some(today.as_str()) {
            self.with(|c| repo::ensure_day(c, &today))?;
            if let Ok(paths) = self.paths() {
                // Eine fehlgeschlagene Sicherung darf die Nutzung nicht verhindern
                let keep = self
                    .with(|c| repo::get_setting(c, "backup_keep"))
                    .ok()
                    .flatten()
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(backup::DEFAULT_AUTO_KEEP);
                if let Err(e) = self.with(|c| backup::auto_backup(c, paths, &today, keep)) {
                    eprintln!("Automatische Sicherung fehlgeschlagen: {e}");
                }
            }
            *prepared = Some(today.clone());
        }
        Ok(today)
    }
}

/// Startdaten für die Oberfläche (heutiges Datum, Einstellungen, Version).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct InitInfo {
    today: String,
    #[cfg_attr(test, ts(type = "Record<string, string>"))]
    settings: HashMap<String, String>,
    version: String,
}

#[tauri::command]
pub fn app_init<R: tauri::Runtime>(state: State<AppState>, app: tauri::AppHandle<R>) -> AppResult<InitInfo> {
    if let Some(err) = &state.init_error {
        return Err(AppError::msg(err.clone()));
    }
    let today = state.prepare_today()?;
    let settings = state.with(|c| repo::get_settings(c))?;
    Ok(InitInfo {
        today,
        settings,
        version: app.package_info().version.to_string(),
    })
}

/// Liefert das heutige lokale Datum und bereitet bei einem Tageswechsel den neuen Tag vor.
#[tauri::command]
pub fn ensure_today(state: State<AppState>) -> AppResult<String> {
    state.prepare_today()
}

// --- Aufgaben ---------------------------------------------------------------

#[tauri::command]
pub fn list_day(state: State<AppState>, date: String) -> AppResult<Vec<Task>> {
    state.with(|c| repo::list_day(c, &date))
}

#[tauri::command]
pub fn list_general(state: State<AppState>) -> AppResult<Vec<Task>> {
    state.with(|c| repo::list_general(c))
}

#[tauri::command]
pub fn list_overdue(state: State<AppState>, today: String) -> AppResult<Vec<Task>> {
    state.with(|c| repo::list_overdue(c, &today))
}

/// Zähler der Seitenleiste (offen heute / allgemein).
#[tauri::command]
pub fn open_counts(state: State<AppState>, today: String) -> AppResult<OpenCounts> {
    state.with(|c| repo::open_counts(c, &today))
}

#[tauri::command]
pub fn day_summaries(state: State<AppState>, from: String, to: String) -> AppResult<Vec<DaySummary>> {
    state.with(|c| repo::day_summaries(c, &from, &to))
}

/// Platz in der Liste: `after` = direkt hinter dieser Aufgabe, `top` = ganz oben,
/// sonst hinter die eigenen Aufgaben (über den Routinen).
#[tauri::command]
pub fn create_task(
    state: State<AppState>,
    title: String,
    date: Option<String>,
    category_id: Option<i64>,
    difficulty: Option<i64>,
    duration_min: Option<i64>,
    top: Option<bool>,
    after: Option<i64>,
) -> AppResult<Task> {
    let place = match (after, top) {
        (Some(id), _) => repo::Place::After(id),
        (None, Some(true)) => repo::Place::Top,
        _ => repo::Place::End,
    };
    state.with(|c| repo::create_task_with(c, &title, date.as_deref(), category_id, difficulty, duration_min, place))
}

/// Werte früherer Aufgaben je Titel – für Vorschläge beim Anlegen.
/// Persönlicher Schätzfaktor (ab 8 gemessenen Aufgaben), sonst `null`.
#[tauri::command]
pub fn get_estimate_factor(state: State<AppState>) -> AppResult<Option<EstimateFactor>> {
    state.with(|c| repo::estimate_factor(c))
}

#[tauri::command]
pub fn task_presets(state: State<AppState>) -> AppResult<Vec<TaskPreset>> {
    state.with(|c| repo::task_presets(c))
}

#[tauri::command]
pub fn update_task_title(state: State<AppState>, id: i64, title: String) -> AppResult<()> {
    state.with(|c| repo::update_task_title(c, id, &title))
}

#[tauri::command]
pub fn update_task_notes(state: State<AppState>, id: i64, notes: String) -> AppResult<()> {
    state.with(|c| repo::update_task_notes(c, id, &notes))
}

#[tauri::command]
pub fn set_task_category(state: State<AppState>, id: i64, category_id: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::set_task_category(c, id, category_id))
}

#[tauri::command]
pub fn set_task_done(state: State<AppState>, id: i64, done: bool) -> AppResult<()> {
    state.with(|c| repo::set_task_done(c, id, done))
}

/// Überspringt Aufgaben (bewusst nicht gemacht). `reason` ist optional.
#[tauri::command]
pub fn skip_tasks(state: State<AppState>, ids: Vec<i64>, reason: Option<String>) -> AppResult<()> {
    let today = state.prepare_today()?;
    state.with(|c| repo::skip_tasks(c, &ids, reason.as_deref(), &today))
}

#[tauri::command]
pub fn unskip_tasks(state: State<AppState>, ids: Vec<i64>) -> AppResult<()> {
    state.with(|c| repo::unskip_tasks(c, &ids))
}

#[tauri::command]
pub fn set_skip_reason(state: State<AppState>, id: i64, reason: Option<String>) -> AppResult<()> {
    state.with(|c| repo::set_skip_reason(c, id, reason.as_deref()))
}

#[tauri::command]
pub fn set_task_difficulty(state: State<AppState>, id: i64, difficulty: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::set_task_difficulty(c, id, difficulty))
}

#[tauri::command]
pub fn set_task_duration(state: State<AppState>, id: i64, duration_min: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::set_task_duration(c, id, duration_min))
}

#[tauri::command]
pub fn delete_task(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with(|c| repo::delete_task(c, id))
}

#[tauri::command]
pub fn restore_task(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with(|c| repo::restore_task(c, id))
}

#[tauri::command]
pub fn move_task(state: State<AppState>, id: i64, date: Option<String>) -> AppResult<Task> {
    let today = state.prepare_today()?;
    state.with(|c| repo::move_task(c, id, date.as_deref(), &today))
}

/// „Rückgängig“ nach dem Verschieben (zählt nicht als neue Verschiebung).
#[tauri::command]
pub fn undo_move(state: State<AppState>, id: i64, date: Option<String>, position: i64) -> AppResult<Task> {
    state.with(|c| repo::undo_move(c, id, date.as_deref(), position))
}

/// Abhaken, das heute zählt (aus „Offen von früheren Tagen“ oder ein zukünftiger Tag).
#[tauri::command]
pub fn complete_today(state: State<AppState>, id: i64) -> AppResult<Task> {
    let today = state.prepare_today()?;
    state.with(|c| repo::complete_today(c, id, &today))
}

/// Startet „In Arbeit“ (oder setzt nach einer Pause fort).
#[tauri::command]
pub fn start_work(state: State<AppState>, id: i64) -> AppResult<Task> {
    let today = state.prepare_today()?;
    state.with(|c| repo::start_work(c, id, &today))
}

#[tauri::command]
pub fn pause_work(state: State<AppState>, id: i64) -> AppResult<Task> {
    state.with(|c| repo::pause_work(c, id))
}

/// „Nicht mehr in Arbeit“: zurück in die offenen Aufgaben.
#[tauri::command]
pub fn stop_work(state: State<AppState>, id: i64) -> AppResult<()> {
    let today = state.prepare_today()?;
    state.with(|c| {
        repo::stop_work(c, id)?;
        // eine Routine von gestern, die nicht mehr in Arbeit ist, gilt als verpasst
        repo::retire_past_dailies(c, &today)
    })
}

#[tauri::command]
pub fn active_work(state: State<AppState>) -> AppResult<Option<Task>> {
    state.with(|c| repo::active_work(c))
}

/// Ende einer vergessenen, noch laufenden Sitzung nachträglich festlegen.
#[tauri::command]
pub fn end_work_at(state: State<AppState>, id: i64, ended_at: String) -> AppResult<Task> {
    state.with(|c| repo::end_work_at(c, id, &ended_at))
}

/// Gearbeitete Zeit von Hand nachtragen oder korrigieren.
#[tauri::command]
pub fn set_worked_time(state: State<AppState>, id: i64, seconds: i64) -> AppResult<Task> {
    let today = state.prepare_today()?;
    state.with(|c| repo::set_worked_time(c, id, seconds, &today))
}

/// Arbeitssitzungen der Aufgaben, die an diesem Tag Zeit haben („geschafft“).
#[tauri::command]
pub fn work_for_day(state: State<AppState>, date: String) -> AppResult<Vec<FactWork>> {
    state.with(|c| repo::work_for_day(c, &date))
}

/// Holt eine verschobene Aufgabe als offene Aufgabe an ihren alten Tag zurück.
#[tauri::command]
pub fn restore_postponed(state: State<AppState>, id: i64, from_date: String) -> AppResult<Task> {
    state.with(|c| repo::restore_postponed(c, id, &from_date))
}

/// Von wie vielen Tagen die Aufgabe schon weggeschoben wurde.
#[tauri::command]
pub fn postpone_count(state: State<AppState>, id: i64) -> AppResult<i64> {
    state.with(|c| repo::postpone_count(c, id))
}

/// Aufgaben, die von diesem Tag weg verschoben wurden.
#[tauri::command]
pub fn list_postponed(state: State<AppState>, date: String) -> AppResult<Vec<Postponed>> {
    state.with(|c| repo::list_postponed(c, &date))
}

// --- Tagesnotiz -------------------------------------------------------------

#[tauri::command]
pub fn get_day_note(state: State<AppState>, date: String) -> AppResult<Option<DayNote>> {
    state.with(|c| repo::get_day_note(c, &date))
}

#[tauri::command]
pub fn set_day_note_text(state: State<AppState>, date: String, text: String) -> AppResult<()> {
    state.with(|c| repo::set_day_note_text(c, &date, &text))
}

#[tauri::command]
pub fn set_day_mood(state: State<AppState>, date: String, mood: Option<i64>) -> AppResult<()> {
    let today = state.prepare_today()?;
    state.with(|c| repo::set_day_mood(c, &date, mood, &today))
}

#[tauri::command]
pub fn copy_task(state: State<AppState>, id: i64, date: Option<String>) -> AppResult<Task> {
    state.with(|c| repo::copy_task(c, id, date.as_deref()))
}

#[tauri::command]
pub fn reorder_tasks(state: State<AppState>, ids: Vec<i64>) -> AppResult<()> {
    state.with(|c| repo::reorder_tasks(c, &ids))
}

/// Übernimmt eine automatische Sortierung als eigene Reihenfolge (alle Listen).
#[tauri::command]
pub fn freeze_sort(state: State<AppState>, mode: String) -> AppResult<()> {
    state.with(|c| repo::freeze_sort(c, &mode))
}

// --- Unteraufgaben ----------------------------------------------------------

#[tauri::command]
pub fn add_subtask(state: State<AppState>, task_id: i64, title: String) -> AppResult<Subtask> {
    state.with(|c| repo::add_subtask(c, task_id, &title))
}

#[tauri::command]
pub fn update_subtask_title(state: State<AppState>, id: i64, title: String) -> AppResult<()> {
    state.with(|c| repo::update_subtask_title(c, id, &title))
}

#[tauri::command]
pub fn set_subtask_done(state: State<AppState>, id: i64, done: bool) -> AppResult<()> {
    state.with(|c| repo::set_subtask_done(c, id, done))
}

#[tauri::command]
pub fn delete_subtask(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with(|c| repo::delete_subtask(c, id))
}

#[tauri::command]
pub fn reorder_subtasks(state: State<AppState>, task_id: i64, ids: Vec<i64>) -> AppResult<()> {
    state.with(|c| repo::reorder_subtasks(c, task_id, &ids))
}

// --- Routinen ---------------------------------------------------------

#[tauri::command]
pub fn list_templates(state: State<AppState>) -> AppResult<Vec<Template>> {
    state.with(|c| repo::list_templates(c))
}

/// Auch gelöschte Vorlagen – für Statistik und Erkenntnisse.
#[tauri::command]
pub fn list_template_history(state: State<AppState>) -> AppResult<Vec<Template>> {
    state.with(|c| repo::list_template_history(c))
}

#[tauri::command]
pub fn create_template(state: State<AppState>, title: String, category_id: Option<i64>) -> AppResult<Template> {
    let today = state.prepare_today()?;
    state.with(|c| repo::create_template(c, &title, category_id, &today))
}

#[tauri::command]
pub fn set_template_weekdays(state: State<AppState>, id: i64, weekdays: i64) -> AppResult<()> {
    state.with(|c| repo::set_template_weekdays(c, id, weekdays))
}

#[tauri::command]
pub fn update_template_title(state: State<AppState>, id: i64, title: String) -> AppResult<()> {
    state.with(|c| repo::update_template_title(c, id, &title))
}

#[tauri::command]
pub fn update_template_notes(state: State<AppState>, id: i64, notes: String) -> AppResult<()> {
    state.with(|c| repo::update_template_notes(c, id, &notes))
}

#[tauri::command]
pub fn set_template_category(state: State<AppState>, id: i64, category_id: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::set_template_category(c, id, category_id))
}

#[tauri::command]
pub fn set_template_active(state: State<AppState>, id: i64, active: bool) -> AppResult<()> {
    let today = state.prepare_today()?;
    state.with(|c| repo::set_template_active(c, id, active, &today))
}

#[tauri::command]
pub fn set_template_difficulty(state: State<AppState>, id: i64, difficulty: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::set_template_difficulty(c, id, difficulty))
}

#[tauri::command]
pub fn set_template_duration(state: State<AppState>, id: i64, duration_min: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::set_template_duration(c, id, duration_min))
}

#[tauri::command]
pub fn delete_template(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with(|c| repo::delete_template(c, id))
}

#[tauri::command]
pub fn reorder_templates(state: State<AppState>, ids: Vec<i64>) -> AppResult<()> {
    state.with(|c| repo::reorder_templates(c, &ids))
}

#[tauri::command]
pub fn add_template_subtask(state: State<AppState>, template_id: i64, title: String) -> AppResult<TemplateSubtask> {
    state.with(|c| repo::add_template_subtask(c, template_id, &title))
}

#[tauri::command]
pub fn update_template_subtask(state: State<AppState>, id: i64, title: String) -> AppResult<()> {
    state.with(|c| repo::update_template_subtask(c, id, &title))
}

#[tauri::command]
pub fn delete_template_subtask(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with(|c| repo::delete_template_subtask(c, id))
}

#[tauri::command]
pub fn reorder_template_subtasks(state: State<AppState>, template_id: i64, ids: Vec<i64>) -> AppResult<()> {
    state.with(|c| repo::reorder_template_subtasks(c, template_id, &ids))
}

// --- Kategorien -------------------------------------------------------------

#[tauri::command]
pub fn list_categories(state: State<AppState>) -> AppResult<Vec<Category>> {
    state.with(|c| repo::list_categories(c))
}

#[tauri::command]
pub fn create_category(state: State<AppState>, name: String, color: String) -> AppResult<Category> {
    state.with(|c| repo::create_category(c, &name, &color))
}

#[tauri::command]
pub fn update_category(state: State<AppState>, id: i64, name: String, color: String) -> AppResult<()> {
    state.with(|c| repo::update_category(c, id, &name, &color))
}

#[tauri::command]
pub fn category_usage(state: State<AppState>, id: i64) -> AppResult<i64> {
    state.with(|c| repo::category_usage(c, id))
}

#[tauri::command]
pub fn delete_category(state: State<AppState>, id: i64, reassign_to: Option<i64>) -> AppResult<()> {
    state.with(|c| repo::delete_category(c, id, reassign_to))
}

#[tauri::command]
pub fn reorder_categories(state: State<AppState>, ids: Vec<i64>) -> AppResult<()> {
    state.with(|c| repo::reorder_categories(c, &ids))
}

// --- Einstellungen ----------------------------------------------------------

#[tauri::command]
pub fn set_setting(state: State<AppState>, key: String, value: String) -> AppResult<()> {
    state.with(|c| repo::set_setting(c, &key, &value))
}

// --- Statistiken & Aufbewahrung ---------------------------------------------

#[tauri::command]
pub fn get_stats(state: State<AppState>, from: Option<String>) -> AppResult<Stats> {
    let today = state.prepare_today()?;
    state.with(|c| repo::stats(c, &today, from.as_deref()))
}

/// Geschätzte Minuten erledigter Aufgaben je Tag.
#[tauri::command]
pub fn done_minutes(state: State<AppState>, from: String, to: String) -> AppResult<Vec<DayMinutes>> {
    state.with(|c| repo::done_minutes(c, &from, &to))
}

#[tauri::command]
pub fn get_insight_data(state: State<AppState>) -> AppResult<InsightData> {
    let today = state.prepare_today()?;
    state.with(|c| repo::insight_data(c, &today))
}

/// Anzahl der Einträge, die bei dieser Aufbewahrungsdauer gelöscht würden.
#[tauri::command]
pub fn retention_preview(state: State<AppState>, days: i64) -> AppResult<i64> {
    let today = state.prepare_today()?;
    state.with(|c| repo::retention_preview(c, &today, days))
}

/// Setzt die Aufbewahrungsdauer, wendet sie sofort an und verkleinert die Datei.
#[tauri::command]
pub fn set_history_retention(state: State<AppState>, value: String) -> AppResult<usize> {
    let today = state.prepare_today()?;
    state.with(|c| {
        repo::set_setting(c, "history_retention", &value)?;
        let removed = match value.parse::<i64>() {
            Ok(days) => repo::apply_retention(c, &today, days)?,
            Err(_) => 0,
        };
        if removed > 0 {
            c.execute_batch("VACUUM;")?;
        }
        Ok(removed)
    })
}

#[tauri::command]
pub fn set_backup_keep(state: State<AppState>, value: String) -> AppResult<()> {
    state.with(|c| repo::set_setting(c, "backup_keep", &value))?;
    backup::prune_auto(state.paths()?, value.parse().unwrap_or(backup::DEFAULT_AUTO_KEEP))
}

#[tauri::command]
pub fn delete_all_backups(state: State<AppState>) -> AppResult<usize> {
    backup::delete_all(state.paths()?)
}

// --- Daten & Sicherung ------------------------------------------------------

#[tauri::command]
pub fn data_info(state: State<AppState>) -> AppResult<DataInfo> {
    let p = state.paths()?;
    Ok(DataInfo {
        data_dir: p.data_dir.to_string_lossy().into_owned(),
        db_path: p.db_path.to_string_lossy().into_owned(),
        backup_dir: p.backup_dir.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn list_backups(state: State<AppState>) -> AppResult<Vec<BackupInfo>> {
    backup::list(state.paths()?)
}

#[tauri::command]
pub fn export_backup(state: State<AppState>, path: String) -> AppResult<()> {
    let dest = PathBuf::from(path);
    let paths = state.paths()?;
    if dest == paths.db_path {
        return Err(AppError::msg("Bitte wähle einen anderen Speicherort."));
    }
    state.with(|c| backup::write_copy(c, &dest))
}

/// Stellt eine Sicherung wieder her. Gibt den Namen der vorher angelegten
/// Sicherheitskopie des bisherigen Stands zurück.
#[tauri::command]
pub fn restore_backup(state: State<AppState>, path: String) -> AppResult<String> {
    let src = PathBuf::from(path);
    let paths = state.paths()?.clone();
    if src == paths.db_path {
        return Err(AppError::msg("Das ist die aktuell verwendete Datenbank."));
    }
    let safety = state.with(|c| backup::restore(c, &paths, &src))?;
    // Nach der Wiederherstellung den heutigen Tag neu vorbereiten
    if let Ok(mut p) = state.prepared_day.lock() {
        *p = None;
    }
    state.prepare_today()?;
    Ok(safety
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default())
}

#[tauri::command]
pub fn reveal_in_finder(state: State<AppState>, backups: bool) -> AppResult<()> {
    let p = state.paths()?;
    let dir = if backups { &p.backup_dir } else { &p.data_dir };
    std::fs::create_dir_all(dir)?;
    // im Test-Server nie echte Finder-Fenster öffnen
    if !cfg!(feature = "test-server") {
        std::process::Command::new("open").arg(dir).spawn()?;
    }
    Ok(())
}

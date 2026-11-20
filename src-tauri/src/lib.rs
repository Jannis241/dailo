mod backup;
mod commands;
mod db;
mod error;
mod models;
mod repo;
#[cfg(feature = "test-server")]
pub mod testing;

use backup::Paths;
use commands::AppState;
use std::sync::Mutex;
use tauri::Manager;

/// Öffnet die Datenbank, sichert sie vor einem Schema-Update und führt Migrationen aus.
fn open_database(paths: &Paths) -> error::AppResult<rusqlite::Connection> {
    // Daten der früheren App „Tagwerk“ einmalig übernehmen (Original bleibt erhalten)
    if let Some(parent) = paths.data_dir.parent() {
        if let Err(e) = backup::import_legacy(paths, &parent.join("app.tagwerk.desktop")) {
            return Err(error::AppError::msg(format!(
                "Die Daten der früheren Version konnten nicht übernommen werden: {e}"
            )));
        }
    }
    std::fs::create_dir_all(&paths.data_dir)?;
    let existed = paths.db_path.exists();
    let mut conn = db::open(&paths.db_path)?;
    let version = db::user_version(&conn)?;
    if existed && version > 0 && version < db::SCHEMA_VERSION {
        backup::safety_backup(&conn, paths, "vor-update")?;
    }
    db::migrate(&mut conn)?;
    // Was in der letzten Sitzung gelöscht wurde, ist jetzt endgültig weg
    repo::purge_deleted(&conn)?;
    Ok(conn)
}

/// Alle Befehle der Oberfläche. Die App und der Test-Server (siehe
/// `examples/test_server.rs`) verwenden genau diese Liste – so testen die
/// UI-Tests dieselben Befehle, die auch die App ausführt.
pub fn invoke_handler<R: tauri::Runtime>() -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
            commands::app_init,
            commands::ensure_today,
            commands::list_day,
            commands::list_general,
            commands::list_overdue,
            commands::day_summaries,
            commands::open_counts,
            commands::create_task,
            commands::task_presets,
        commands::get_estimate_factor,
            commands::update_task_title,
            commands::update_task_notes,
            commands::set_task_category,
            commands::set_task_done,
            commands::skip_tasks,
            commands::unskip_tasks,
            commands::set_skip_reason,
            commands::set_task_difficulty,
            commands::set_task_duration,
            commands::delete_task,
            commands::restore_task,
            commands::move_task,
            commands::list_postponed,
        commands::postpone_count,
            commands::undo_move,
            commands::complete_today,
            commands::start_work,
            commands::pause_work,
            commands::stop_work,
            commands::active_work,
            commands::end_work_at,
            commands::set_worked_time,
            commands::work_for_day,
            commands::restore_postponed,
            commands::get_day_note,
            commands::set_day_note_text,
            commands::set_day_mood,
            commands::copy_task,
            commands::reorder_tasks,
            commands::freeze_sort,
            commands::add_subtask,
            commands::update_subtask_title,
            commands::set_subtask_done,
            commands::delete_subtask,
            commands::reorder_subtasks,
            commands::list_templates,
            commands::list_template_history,
            commands::create_template,
            commands::update_template_title,
            commands::update_template_notes,
            commands::set_template_category,
            commands::set_template_active,
        commands::set_template_weekdays,
            commands::set_template_difficulty,
            commands::set_template_duration,
            commands::delete_template,
            commands::reorder_templates,
            commands::add_template_subtask,
            commands::update_template_subtask,
            commands::delete_template_subtask,
            commands::reorder_template_subtasks,
            commands::list_categories,
            commands::create_category,
            commands::update_category,
            commands::category_usage,
            commands::delete_category,
            commands::reorder_categories,
            commands::set_setting,
            commands::get_stats,
            commands::get_insight_data,
            commands::done_minutes,
            commands::retention_preview,
            commands::set_history_retention,
            commands::set_backup_keep,
            commands::delete_all_backups,
            commands::data_info,
            commands::list_backups,
            commands::export_backup,
            commands::restore_backup,
            commands::reveal_in_finder,
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let (conn, paths, init_error) = match app.path().app_data_dir() {
                Ok(dir) => {
                    let paths = Paths::new(dir);
                    match open_database(&paths) {
                        Ok(conn) => (Some(conn), Some(paths), None),
                        Err(e) => (None, Some(paths), Some(e.to_string())),
                    }
                }
                Err(e) => (None, None, Some(format!("Datenordner nicht gefunden: {e}"))),
            };
            app.manage(AppState {
                db: Mutex::new(conn),
                paths,
                init_error,
                prepared_day: Mutex::new(None),
            });
            Ok(())
        })
        .invoke_handler(invoke_handler())
        .build(tauri::generate_context!())
        .expect("Dailo konnte nicht gestartet werden")
        .run(|app, event| {
            // Beim Beenden das Write-Ahead-Log in die Datenbankdatei zurückschreiben,
            // damit alle Daten in einer einzigen Datei liegen.
            if let tauri::RunEvent::Exit = event {
                if let Ok(mut guard) = app.state::<AppState>().db.lock() {
                    if let Some(conn) = guard.take() {
                        let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
                        drop(conn);
                    }
                }
            }
        });
}

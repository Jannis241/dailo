//! Hilfen für den Test-Server (nur mit Feature `test-server`, nie in der App).
//!
//! Der Test-Server (`examples/test_server.rs`) führt die echten Befehle über
//! Tauris Test-Laufzeit aus – ohne Fenster, mit einer eigenen Datenbank in
//! einem Ordner, den er selbst wählt. Damit laufen UI-Tests und die
//! Browser-Vorschau gegen genau dieselbe Logik wie die App.

use crate::backup::Paths;
pub use crate::commands::AppState;
use crate::{open_database, repo};
use std::path::PathBuf;
use std::sync::Mutex;

/// App-Zustand mit einer Datenbank in `dir` (wird angelegt bzw. migriert).
pub fn app_state(dir: PathBuf) -> AppState {
    let paths = Paths::new(dir);
    let (conn, init_error) = match open_database(&paths) {
        Ok(c) => (Some(c), None),
        Err(e) => (None, Some(e.to_string())),
    };
    AppState { db: Mutex::new(conn), paths: Some(paths), init_error, prepared_day: Mutex::new(None) }
}

/// Alles zurücksetzen: frische, leere Datenbank wie nach der Installation, keine Sicherungen.
pub fn reset(state: &AppState) -> Result<(), String> {
    let paths = state.paths.as_ref().ok_or("Kein Datenordner.")?;
    let mut db = state.db.lock().map_err(|_| "Datenbank gesperrt.")?;
    *db = None; // schließt die alte Verbindung
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{}{suffix}", paths.db_path.display()));
    }
    let _ = std::fs::remove_dir_all(&paths.backup_dir);
    *db = Some(open_database(paths).map_err(|e| e.to_string())?);
    drop(db);
    forget_prepared_day(state);
    Ok(())
}

/// Festes „heute“ setzen (`None` = echtes Datum). Beim nächsten Befehl wird der Tag vorbereitet.
pub fn set_today(date: Option<String>) {
    repo::set_today_override(date);
}

/// SQL direkt ausführen – für Demo-Daten und Testfälle (z. B. vergessene Timer).
pub fn exec(state: &AppState, sql: &str) -> Result<(), String> {
    {
        let db = state.db.lock().map_err(|_| "Datenbank gesperrt.")?;
        db.as_ref().ok_or("Keine Datenbank.")?.execute_batch(sql).map_err(|e| e.to_string())?;
    }
    // neue Daten: den heutigen Tag (Daily Aufgaben usw.) neu vorbereiten
    forget_prepared_day(state);
    Ok(())
}

fn forget_prepared_day(state: &AppState) {
    if let Ok(mut p) = state.prepared_day.lock() {
        *p = None;
    }
}

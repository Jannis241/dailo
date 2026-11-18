//! Lokale Backups: automatische Tagessicherungen, manueller Export und
//! Wiederherstellung. Jede Wiederherstellung legt vorher eine Sicherung des
//! aktuellen Stands an, damit nichts versehentlich überschrieben wird.

use crate::db;
use crate::error::{AppError, AppResult};
use crate::models::BackupInfo;
use rusqlite::{backup::Backup, Connection, OpenFlags};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const AUTO_PREFIX: &str = "dailo-auto-";
pub const SAFETY_PREFIX: &str = "dailo-sicherung-";
pub const DEFAULT_AUTO_KEEP: usize = 14;
const SAFETY_KEEP: usize = 10;

#[derive(Debug, Clone)]
pub struct Paths {
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub backup_dir: PathBuf,
}

impl Paths {
    pub fn new(data_dir: PathBuf) -> Self {
        Paths {
            db_path: data_dir.join("dailo.sqlite"),
            backup_dir: data_dir.join("Backups"),
            data_dir,
        }
    }
}

/// Schreibt eine vollständige, in sich geschlossene Kopie der Datenbank nach `dest`.
pub fn write_copy(conn: &Connection, dest: &Path) -> AppResult<()> {
    let tmp = dest.with_extension("tmp-dailo");
    let _ = std::fs::remove_file(&tmp);
    {
        let mut dst = Connection::open(&tmp)?;
        {
            let backup = Backup::new(conn, &mut dst)?;
            backup.run_to_completion(256, Duration::from_millis(0), None)?;
        }
        // Als einzelne Datei ohne -wal/-shm speichern
        dst.query_row("PRAGMA journal_mode = DELETE", [], |_| Ok(()))?;
    }
    // Erst nach vollständigem Schreiben an den Zielort verschieben
    std::fs::rename(&tmp, dest)?;
    Ok(())
}

fn prune(dir: &Path, prefix: &str, keep: usize) -> AppResult<()> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with(prefix) && n.ends_with(".sqlite"))
                .unwrap_or(false)
        })
        .collect();
    // Dateinamen enthalten Datum/Zeit → lexikografisch = chronologisch
    files.sort();
    if files.len() > keep {
        for f in &files[..files.len() - keep] {
            let _ = std::fs::remove_file(f);
        }
    }
    Ok(())
}

/// Legt höchstens eine automatische Sicherung pro Tag an und behält die letzten `keep`.
pub fn auto_backup(conn: &Connection, paths: &Paths, today: &str, keep: usize) -> AppResult<Option<PathBuf>> {
    std::fs::create_dir_all(&paths.backup_dir)?;
    let file = paths.backup_dir.join(format!("{AUTO_PREFIX}{today}.sqlite"));
    if file.exists() {
        return Ok(None);
    }
    write_copy(conn, &file)?;
    prune(&paths.backup_dir, AUTO_PREFIX, keep)?;
    Ok(Some(file))
}

/// Sicherung vor riskanten Vorgängen (Wiederherstellung, Datenbank-Update).
pub fn safety_backup(conn: &Connection, paths: &Paths, reason: &str) -> AppResult<PathBuf> {
    std::fs::create_dir_all(&paths.backup_dir)?;
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
    let file = paths
        .backup_dir
        .join(format!("{SAFETY_PREFIX}{stamp}-{reason}.sqlite"));
    write_copy(conn, &file)?;
    prune(&paths.backup_dir, SAFETY_PREFIX, SAFETY_KEEP)?;
    Ok(file)
}

/// Prüft, ob eine Datei eine gültige, lesbare Dailo-Datenbank ist.
pub fn validate(path: &Path) -> AppResult<()> {
    let invalid = || AppError::msg("Die ausgewählte Datei ist keine gültige Dailo-Sicherung.");
    if !path.is_file() {
        return Err(AppError::msg("Die Datei wurde nicht gefunden."));
    }
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| invalid())?;
    let ok: String = conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(|_| invalid())?;
    if ok != "ok" {
        return Err(AppError::msg("Die Sicherung ist beschädigt und kann nicht verwendet werden."));
    }
    let version = db::user_version(&conn).map_err(|_| invalid())?;
    if version < 1 {
        return Err(invalid());
    }
    if version > db::SCHEMA_VERSION {
        return Err(AppError::msg(
            "Diese Sicherung stammt von einer neueren Dailo-Version.",
        ));
    }
    let tables: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table'
             AND name IN ('tasks', 'subtasks', 'categories', 'daily_templates', 'settings')",
            [],
            |r| r.get(0),
        )
        .map_err(|_| invalid())?;
    if tables != 5 {
        return Err(invalid());
    }
    Ok(())
}

/// Ersetzt den Inhalt der geöffneten Datenbank durch die Sicherung `src`.
/// Vorher wird automatisch eine Sicherung des aktuellen Stands angelegt.
/// Gibt den Pfad dieser Sicherheitskopie zurück.
pub fn restore(conn: &mut Connection, paths: &Paths, src: &Path) -> AppResult<PathBuf> {
    validate(src)?;
    let safety = safety_backup(conn, paths, "vor-wiederherstellung")?;
    let src_conn = Connection::open_with_flags(src, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    {
        let backup = Backup::new(&src_conn, conn)?;
        backup.run_to_completion(256, Duration::from_millis(0), None)?;
    }
    drop(src_conn);
    db::configure(conn)?;
    db::migrate(conn)?;
    Ok(safety)
}

/// Behält nur die neuesten `keep` automatischen Sicherungen.
pub fn prune_auto(paths: &Paths, keep: usize) -> AppResult<()> {
    if paths.backup_dir.exists() {
        prune(&paths.backup_dir, AUTO_PREFIX, keep)?;
    }
    Ok(())
}

/// Löscht alle Sicherungen (automatische und Sicherheitskopien). Gibt die Anzahl zurück.
pub fn delete_all(paths: &Paths) -> AppResult<usize> {
    let mut n = 0;
    for b in list(paths)? {
        std::fs::remove_file(&b.path)?;
        n += 1;
    }
    Ok(n)
}

/// Übernimmt einmalig die Daten der früheren App „Tagwerk“, falls Dailo noch
/// keine eigene Datenbank hat. Der alte Ordner bleibt unverändert erhalten.
pub fn import_legacy(paths: &Paths, legacy_dir: &Path) -> AppResult<bool> {
    let legacy_db = legacy_dir.join("tagwerk.sqlite");
    if paths.db_path.exists() || !legacy_db.is_file() {
        return Ok(false);
    }
    std::fs::create_dir_all(&paths.data_dir)?;
    let old = Connection::open_with_flags(&legacy_db, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    write_copy(&old, &paths.db_path)?;
    drop(old);
    let old_backups = legacy_dir.join("Backups");
    if old_backups.is_dir() {
        std::fs::create_dir_all(&paths.backup_dir)?;
        for entry in std::fs::read_dir(&old_backups)? {
            let path = entry?.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
            if let Some(rest) = name.strip_prefix("tagwerk-") {
                if name.ends_with(".sqlite") {
                    let _ = std::fs::copy(&path, paths.backup_dir.join(format!("dailo-{rest}")));
                }
            }
        }
    }
    Ok(true)
}

pub fn list(paths: &Paths) -> AppResult<Vec<BackupInfo>> {
    if !paths.backup_dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&paths.backup_dir)? {
        let entry = entry?;
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()).map(String::from) else {
            continue;
        };
        if !name.ends_with(".sqlite") {
            continue;
        }
        let kind = if name.starts_with(AUTO_PREFIX) {
            "auto"
        } else if name.starts_with(SAFETY_PREFIX) {
            "safety"
        } else {
            continue;
        };
        let meta = entry.metadata()?;
        let modified: chrono::DateTime<chrono::Local> = meta
            .modified()
            .map(Into::into)
            .unwrap_or_else(|_| chrono::Local::now());
        out.push(BackupInfo {
            name,
            path: path.to_string_lossy().into_owned(),
            kind: kind.into(),
            size: meta.len(),
            modified: modified.to_rfc3339(),
        });
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo;

    fn setup() -> (tempfile::TempDir, Paths, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let paths = Paths::new(dir.path().to_path_buf());
        let mut conn = db::open(&paths.db_path).unwrap();
        db::migrate(&mut conn).unwrap();
        (dir, paths, conn)
    }

    #[test]
    fn data_survives_restart() {
        let (_d, paths, mut conn) = setup();
        let t = repo::create_task(&conn, "Mathe", Some("2026-11-18"), None).unwrap();
        repo::add_subtask(&conn, t.id, "Kapitel 4").unwrap();
        repo::update_task_notes(&conn, t.id, "Notiz").unwrap();
        repo::create_template(&mut conn, "Sport", None, "2026-11-18").unwrap();
        drop(conn);

        let mut conn = db::open(&paths.db_path).unwrap();
        db::migrate(&mut conn).unwrap();
        repo::ensure_day(&mut conn, "2026-11-18").unwrap();
        let day = repo::list_day(&conn, "2026-11-18").unwrap();
        assert_eq!(day.len(), 2, "keine doppelte Daily Aufgabe nach Neustart");
        let m = day.iter().find(|t| t.title == "Mathe").unwrap();
        assert_eq!(m.notes, "Notiz");
        assert_eq!(m.subtasks[0].title, "Kapitel 4");
    }

    #[test]
    fn auto_backup_once_per_day_and_pruned() {
        let (_d, paths, conn) = setup();
        assert!(auto_backup(&conn, &paths, "2026-11-18", DEFAULT_AUTO_KEEP).unwrap().is_some());
        assert!(auto_backup(&conn, &paths, "2026-11-18", DEFAULT_AUTO_KEEP).unwrap().is_none());
        for day in 1..=20 {
            auto_backup(&conn, &paths, &format!("2026-10-{day:02}"), DEFAULT_AUTO_KEEP).unwrap();
        }
        let autos = list(&paths).unwrap().into_iter().filter(|b| b.kind == "auto").count();
        assert_eq!(autos, DEFAULT_AUTO_KEEP);
        // die neueste (18.11.) bleibt erhalten
        assert!(paths.backup_dir.join(format!("{AUTO_PREFIX}2026-11-18.sqlite")).exists());
        prune_auto(&paths, 7).unwrap();
        assert_eq!(list(&paths).unwrap().len(), 7);
        safety_backup(&conn, &paths, "test").unwrap();
        assert_eq!(delete_all(&paths).unwrap(), 8);
        assert!(list(&paths).unwrap().is_empty());
    }

    #[test]
    fn export_and_restore_roundtrip_with_safety_copy() {
        let (d, paths, mut conn) = setup();
        repo::create_task(&conn, "Vorher", None, None).unwrap();
        let export = d.path().join("export.sqlite");
        write_copy(&conn, &export).unwrap();
        validate(&export).unwrap();

        repo::create_task(&conn, "Danach", None, None).unwrap();
        let safety = restore(&mut conn, &paths, &export).unwrap();
        let general = repo::list_general(&conn).unwrap();
        assert_eq!(general.len(), 1);
        assert_eq!(general[0].title, "Vorher");

        // Die Sicherheitskopie enthält den Stand vor der Wiederherstellung
        let mut c2 = db::open(&safety).unwrap();
        db::migrate(&mut c2).unwrap();
        assert_eq!(repo::list_general(&c2).unwrap().len(), 2);

        // Weiterarbeiten nach Wiederherstellung funktioniert
        repo::create_task(&conn, "Neu", None, None).unwrap();
        assert_eq!(repo::list_general(&conn).unwrap().len(), 2);
    }

    #[test]
    fn rejects_invalid_files() {
        let (d, paths, mut conn) = setup();
        let junk = d.path().join("junk.sqlite");
        std::fs::write(&junk, b"das ist keine datenbank").unwrap();
        assert!(validate(&junk).is_err());
        let empty = d.path().join("empty.sqlite");
        Connection::open(&empty).unwrap().execute_batch("CREATE TABLE x(a);").unwrap();
        assert!(validate(&empty).is_err());
        repo::create_task(&conn, "Bleibt", None, None).unwrap();
        assert!(restore(&mut conn, &paths, &junk).is_err());
        assert_eq!(repo::list_general(&conn).unwrap().len(), 1, "Daten unverändert");
    }

    #[test]
    fn imports_legacy_tagwerk_data_once() {
        let dir = tempfile::tempdir().unwrap();
        let legacy = dir.path().join("app.tagwerk.desktop");
        std::fs::create_dir_all(legacy.join("Backups")).unwrap();
        // alte Datenbank im WAL-Modus mit Version 1 anlegen
        {
            let mut c = db::open(&legacy.join("tagwerk.sqlite")).unwrap();
            c.execute_batch(include_str!("../fixtures/schema_v1.sql")).unwrap();
            c.pragma_update(None, "user_version", 1).unwrap();
            c.execute("INSERT INTO categories (name, color, position, created_at) VALUES ('Schule','blue',0,'2026-11-01T10:00:00Z')", []).unwrap();
            c.execute("INSERT INTO tasks (title, date, done, position, kind, created_at, updated_at) VALUES ('Alte Aufgabe','2026-11-17',1,0,'manual','x','x')", []).unwrap();
            // App „hart“ beendet: Verbindung nie geschlossen → Daten stehen nur im WAL
            std::mem::forget(c);
        }
        let wal = legacy.join("tagwerk.sqlite-wal");
        assert!(std::fs::metadata(&wal).map(|m| m.len() > 0).unwrap_or(false), "Testaufbau: Daten liegen im WAL");
        std::fs::write(legacy.join("Backups/tagwerk-auto-2026-11-17.sqlite"), b"x").unwrap();
        let paths = Paths::new(dir.path().join("app.dailo.desktop"));
        assert!(import_legacy(&paths, &legacy).unwrap());
        assert!(!import_legacy(&paths, &legacy).unwrap(), "nur einmal");
        assert!(paths.backup_dir.join("dailo-auto-2026-11-17.sqlite").exists());
        assert!(legacy.join("tagwerk.sqlite").exists(), "Original bleibt");

        let mut conn = db::open(&paths.db_path).unwrap();
        db::migrate(&mut conn).unwrap();
        assert_eq!(db::user_version(&conn).unwrap(), db::SCHEMA_VERSION);
        let t = &repo::list_day(&conn, "2026-11-17").unwrap()[0];
        assert_eq!((t.title.as_str(), t.difficulty), ("Alte Aufgabe", None));
        assert!(t.done && !t.skipped && t.skip_reason.is_none(), "v1 → v3: Status bleibt, nichts übersprungen");
        let s = repo::get_settings(&conn).unwrap();
        assert_eq!(s["first_use"], "2026-11-01");
        assert_eq!(s["sort_mode"], "manual");
    }

    #[test]
    fn refuses_newer_schema() {
        let (_d, paths, conn) = setup();
        conn.pragma_update(None, "user_version", db::SCHEMA_VERSION + 1).unwrap();
        drop(conn);
        let mut conn = db::open(&paths.db_path).unwrap();
        assert!(db::migrate(&mut conn).is_err());
    }
}

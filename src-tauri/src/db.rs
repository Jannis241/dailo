//! Datenbankverbindung, Konfiguration und Migrationen.
//!
//! Das Schema wird über `PRAGMA user_version` versioniert. Jede Migration läuft
//! in einer eigenen Transaktion – schlägt sie fehl, bleibt die Datenbank im
//! vorherigen Zustand. Bestehende Daten werden niemals verworfen.

use crate::error::{AppError, AppResult};
use rusqlite::Connection;
use std::path::Path;

pub const SCHEMA_VERSION: i32 = 8;

const MIGRATION_V1: &str = r#"
CREATE TABLE categories (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    color       TEXT    NOT NULL,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL
);

CREATE TABLE daily_templates (
    id          INTEGER PRIMARY KEY,
    title       TEXT    NOT NULL,
    notes       TEXT    NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
);

CREATE TABLE template_subtasks (
    id          INTEGER PRIMARY KEY,
    template_id INTEGER NOT NULL REFERENCES daily_templates(id) ON DELETE CASCADE,
    title       TEXT    NOT NULL,
    position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_template_subtasks ON template_subtasks(template_id, position);

CREATE TABLE tasks (
    id             INTEGER PRIMARY KEY,
    title          TEXT    NOT NULL,
    notes          TEXT    NOT NULL DEFAULT '',
    category_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    date           TEXT,               -- 'YYYY-MM-DD' (lokales Datum) oder NULL = allgemeine Aufgabe
    done           INTEGER NOT NULL DEFAULT 0,
    done_at        TEXT,
    position       INTEGER NOT NULL DEFAULT 0,
    kind           TEXT    NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'daily')),
    template_id    INTEGER REFERENCES daily_templates(id) ON DELETE SET NULL,
    source_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    deleted_at     TEXT,               -- gesetzt = gelöscht (rückgängig machbar bis zum nächsten Start)
    created_at     TEXT    NOT NULL,
    updated_at     TEXT    NOT NULL
);
CREATE INDEX idx_tasks_date ON tasks(date, position);
CREATE INDEX idx_tasks_source ON tasks(source_task_id);
-- Pro Vorlage und Tag kann es höchstens eine Daily-Instanz geben.
CREATE UNIQUE INDEX idx_tasks_daily_unique ON tasks(template_id, date) WHERE template_id IS NOT NULL;

CREATE TABLE subtasks (
    id          INTEGER PRIMARY KEY,
    task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title       TEXT    NOT NULL,
    done        INTEGER NOT NULL DEFAULT 0,
    position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_subtasks_task ON subtasks(task_id, position);

-- Merkt sich, für welche Vorlage an welchem Tag bereits eine Instanz erzeugt wurde.
-- Dadurch erscheint eine Daily Aufgabe, die man an einem Tag gelöscht hat,
-- beim nächsten Start nicht erneut.
CREATE TABLE daily_generations (
    template_id INTEGER NOT NULL REFERENCES daily_templates(id) ON DELETE CASCADE,
    date        TEXT    NOT NULL,
    PRIMARY KEY (template_id, date)
);

CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"#;

/// Version 2: Schwierigkeit & geschätzte Dauer, Protokoll verpasster Daily
/// Aufgaben (für Statistiken) und neue Einstellungen.
const MIGRATION_V2: &str = r#"
ALTER TABLE tasks ADD COLUMN difficulty INTEGER CHECK (difficulty BETWEEN 1 AND 10);
ALTER TABLE tasks ADD COLUMN duration_min INTEGER CHECK (duration_min BETWEEN 1 AND 1440);
ALTER TABLE daily_templates ADD COLUMN difficulty INTEGER CHECK (difficulty BETWEEN 1 AND 10);
ALTER TABLE daily_templates ADD COLUMN duration_min INTEGER CHECK (duration_min BETWEEN 1 AND 1440);
CREATE INDEX idx_tasks_done_at ON tasks(done_at);
CREATE INDEX idx_tasks_template ON tasks(template_id, date);

-- Verpasste Daily Aufgaben werden aus der Tagesliste entfernt. Damit Statistiken
-- (Erfüllungsquote, Serien) trotzdem stimmen, wird hier nur festgehalten,
-- dass sie an diesem Tag geplant, aber nicht erledigt war.
CREATE TABLE missed_dailies (
    id          INTEGER PRIMARY KEY,
    date        TEXT    NOT NULL,
    template_id INTEGER REFERENCES daily_templates(id) ON DELETE SET NULL,
    title       TEXT    NOT NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL
);
CREATE INDEX idx_missed_date ON missed_dailies(date);
CREATE INDEX idx_missed_template ON missed_dailies(template_id, date);

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('sort_mode', 'manual'),
    ('history_retention', 'all'),
    ('backup_keep', '14');
INSERT OR IGNORE INTO settings (key, value)
    SELECT 'first_use', COALESCE(date(MIN(created_at), 'localtime'), date('now', 'localtime')) FROM categories;
"#;

/// Version 3: „Übersprungen“ – eine Aufgabe wurde bewusst nicht gemacht und
/// soll nicht mehr in der Liste stehen. Sie bleibt (für die Statistik) erhalten,
/// optional mit Grund. Erledigt und übersprungen schließen sich aus.
const MIGRATION_V3: &str = r#"
ALTER TABLE tasks ADD COLUMN skipped_at TEXT;
ALTER TABLE tasks ADD COLUMN skip_reason TEXT
    CHECK (skip_reason IN ('time', 'obsolete', 'motivation', 'other'));
"#;

/// Version 4: Verschieben protokollieren (eine Aufgabe, die von einem schon
/// begonnenen Tag weg verschoben wird, zählt dort als nicht geschafft) und eine
/// Notiz mit optionaler Stimmung pro Tag.
/// Version 5: „In Arbeit“ und Zeitmessung. Eine Sitzung ohne Ende läuft gerade.
/// Nachträge/Korrekturen von Hand sind Einträge mit `manual_sec` (auch negativ).
const MIGRATION_V5: &str = r#"
ALTER TABLE tasks ADD COLUMN in_progress_at TEXT;
CREATE TABLE work_sessions (
    id          INTEGER PRIMARY KEY,
    task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    started_at  TEXT    NOT NULL,
    ended_at    TEXT,
    manual_sec  INTEGER
);
CREATE INDEX idx_work_sessions_task ON work_sessions(task_id);
"#;

/// Version 6:
/// * Verpasste Daily Aufgaben mit gemessener Zeit werden nicht mehr gelöscht,
///   sondern nur ausgeblendet (`missed_at`) – so bleibt ihre Arbeitszeit erhalten.
/// * Daily-Vorlagen werden nur noch als gelöscht markiert, damit ihre Statistik
///   (Quote, Serien) erhalten bleibt.
/// * Teilindizes für offene Aufgaben und die Aufgabe in Arbeit (schnellere Listen).
const MIGRATION_V6: &str = r#"
ALTER TABLE tasks ADD COLUMN missed_at TEXT;
ALTER TABLE daily_templates ADD COLUMN deleted_at TEXT;
CREATE INDEX idx_tasks_open ON tasks(date) WHERE done = 0 AND skipped_at IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_tasks_in_progress ON tasks(in_progress_at) WHERE in_progress_at IS NOT NULL;
"#;

/// Version 7: Nachgetragene/korrigierte Zeit gehört zu einem festen Tag – dem
/// Tag der Aufgabe (nie in der Zukunft), bei allgemeinen Aufgaben dem Tag des
/// Eintragens. Er wird beim Eintragen gespeichert, damit späteres Verschieben
/// der Aufgabe die Zeit nicht mitnimmt. Bestehende Einträge nach derselben Regel.
const MIGRATION_V7: &str = r#"
ALTER TABLE work_sessions ADD COLUMN day TEXT;
"#;

/// Bestehende Nachträge: Tag der Aufgabe, wenn er vor dem Eintragen lag, sonst
/// der Tag des Eintragens (also nie in der Zukunft).
/// Version 8 (Dailo 1.5):
/// - Daily Aufgaben an festen Wochentagen: Bitmaske, Bit 0 = Montag … Bit 6 = Sonntag (127 = jeden Tag).
/// - Schwierigkeit in 5 statt 10 Stufen: aufgerundet halbiert (1–2 → 1, 3–4 → 2, 5–6 → 3, 7–8 → 4, 9–10 → 5).
const MIGRATION_V8: &str = r#"
ALTER TABLE daily_templates ADD COLUMN weekdays INTEGER NOT NULL DEFAULT 127;
UPDATE tasks SET difficulty = (difficulty + 1) / 2 WHERE difficulty IS NOT NULL;
UPDATE daily_templates SET difficulty = (difficulty + 1) / 2 WHERE difficulty IS NOT NULL;
"#;

pub const BACKFILL_V7: &str = r#"
UPDATE work_sessions SET day = COALESCE(
    (SELECT CASE WHEN t.date IS NOT NULL AND t.date < date(work_sessions.started_at, 'localtime')
                 THEN t.date ELSE NULL END
       FROM tasks t WHERE t.id = work_sessions.task_id),
    date(started_at, 'localtime'))
 WHERE manual_sec IS NOT NULL AND day IS NULL;
"#;

const MIGRATION_V4: &str = r#"
CREATE TABLE postponements (
    id         INTEGER PRIMARY KEY,
    task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    from_date  TEXT    NOT NULL,   -- Tag, an dem sie geplant war
    to_date    TEXT,               -- neuer Tag, NULL = in die allgemeinen Aufgaben
    created_at TEXT    NOT NULL,
    UNIQUE (task_id, from_date)
);
CREATE INDEX idx_postponements_from ON postponements(from_date);

CREATE TABLE day_notes (
    date       TEXT PRIMARY KEY,   -- 'YYYY-MM-DD'
    text       TEXT    NOT NULL DEFAULT '',
    mood       INTEGER CHECK (mood BETWEEN 1 AND 5),
    created_at TEXT    NOT NULL,
    updated_at TEXT    NOT NULL
);
"#;

/// Öffnet (oder erstellt) die Datenbankdatei und setzt sichere Pragmas.
pub fn open(path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(path)?;
    configure(&conn)?;
    Ok(conn)
}

/// Öffnet eine Datenbank im Arbeitsspeicher (für Tests).
#[cfg(test)]
pub fn open_in_memory() -> AppResult<Connection> {
    let mut conn = Connection::open_in_memory()?;
    configure(&conn)?;
    migrate(&mut conn)?;
    Ok(conn)
}

pub fn configure(conn: &Connection) -> AppResult<()> {
    // WAL + synchronous=FULL: absturzsicher, auch bei Stromausfall bleibt jede
    // bestätigte Änderung erhalten. secure_delete: gelöschte Inhalte werden in
    // der Datei überschrieben statt nur als frei markiert (Datenschutz).
    conn.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()))?;
    conn.execute_batch(
        "PRAGMA synchronous = FULL;
         PRAGMA foreign_keys = ON;
         PRAGMA secure_delete = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    // Häufige Abfragen (Listen, Zähler) werden nur einmal übersetzt und wiederverwendet
    conn.set_prepared_statement_cache_capacity(64);
    Ok(())
}

pub fn user_version(conn: &Connection) -> AppResult<i32> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

pub fn migrate(conn: &mut Connection) -> AppResult<()> {
    let version = user_version(conn)?;
    if version > SCHEMA_VERSION {
        return Err(AppError::msg(
            "Diese Datenbank wurde mit einer neueren Version von Dailo erstellt. \
             Bitte installiere die neueste Version, um deine Daten zu öffnen.",
        ));
    }
    if version == SCHEMA_VERSION {
        return Ok(());
    }

    let tx = conn.transaction()?;
    if version < 1 {
        tx.execute_batch(MIGRATION_V1)?;
        seed_defaults(&tx)?;
    }
    if version < 2 {
        tx.execute_batch(MIGRATION_V2)?;
    }
    if version < 3 {
        tx.execute_batch(MIGRATION_V3)?;
    }
    if version < 4 {
        tx.execute_batch(MIGRATION_V4)?;
    }
    if version < 5 {
        tx.execute_batch(MIGRATION_V5)?;
    }
    if version < 6 {
        tx.execute_batch(MIGRATION_V6)?;
        // früher gelöschte Vorlagen: Verlauf über den Namen wieder zuordnen
        crate::repo::recover_orphan_dailies(&tx)?;
    }
    if version < 7 {
        tx.execute_batch(MIGRATION_V7)?;
        tx.execute_batch(BACKFILL_V7)?;
    }
    if version < 8 {
        tx.execute_batch(MIGRATION_V8)?;
    }
    // Künftige Migrationen:  if version < 9 { tx.execute_batch(MIGRATION_V9)?; }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    tx.commit()?;
    Ok(())
}

fn seed_defaults(conn: &Connection) -> AppResult<()> {
    let now = crate::repo::now();
    let defaults = [
        ("Schule", "blue"),
        ("Privat", "green"),
        ("Sport", "orange"),
        ("Projekte", "violet"),
        ("Sonstiges", "slate"),
    ];
    for (i, (name, color)) in defaults.iter().enumerate() {
        conn.execute(
            "INSERT INTO categories (name, color, position, created_at) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![name, color, i as i64, now],
        )?;
    }
    conn.execute_batch(
        "INSERT INTO settings (key, value) VALUES ('theme', 'system'), ('accent', 'violet');",
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Version 7 → 8: Wochentage „jeden Tag“, Schwierigkeit aufgerundet halbiert – nichts geht verloren.
    #[test]
    fn migration_v8_weekdays_and_five_difficulty_levels() {
        let mut conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        for m in [MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4, MIGRATION_V5, MIGRATION_V6, MIGRATION_V7, BACKFILL_V7] {
            conn.execute_batch(m).unwrap();
        }
        conn.execute_batch(
            "INSERT INTO daily_templates (title, created_at, updated_at, difficulty) VALUES ('Sport', 'x', 'x', 7);
             INSERT INTO tasks (title, date, position, kind, created_at, updated_at, difficulty) VALUES
               ('a', '2026-11-18', 0, 'manual', 'x', 'x', 1), ('b', '2026-11-18', 1, 'manual', 'x', 'x', 2),
               ('c', '2026-11-18', 2, 'manual', 'x', 'x', 7), ('d', '2026-11-18', 3, 'manual', 'x', 'x', 10),
               ('e', '2026-11-18', 4, 'manual', 'x', 'x', NULL);",
        )
        .unwrap();
        conn.pragma_update(None, "user_version", 7).unwrap();
        migrate(&mut conn).unwrap();
        assert_eq!(user_version(&conn).unwrap(), SCHEMA_VERSION);
        let (weekdays, diff): (i64, i64) =
            conn.query_row("SELECT weekdays, difficulty FROM daily_templates", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((weekdays, diff), (127, 4));
        let mut stmt = conn.prepare("SELECT difficulty FROM tasks ORDER BY title").unwrap();
        let got: Vec<Option<i64>> = stmt.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect();
        assert_eq!(got, vec![Some(1), Some(1), Some(4), Some(5), None]);
    }
}

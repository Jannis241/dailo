//! Sämtliche Datenoperationen von Dailo.
//!
//! Wichtige Unterscheidungen:
//! * **Erstellen** (`create_task`) legt eine völlig neue Aufgabe an.
//! * **Verschieben** (`move_task`) ändert nur das Datum derselben Aufgabe –
//!   Titel, Notizen, Kategorie, Unteraufgaben und Erledigt-Status bleiben erhalten.
//! * **Kopieren** (`copy_task`) erzeugt eine neue, unabhängige Aufgabe (auf einem Tag oder in „Allgemein“);
//!   das Original bleibt unverändert bestehen.
//!
//! * **Überspringen** (`skip_tasks`) markiert eine Aufgabe als bewusst nicht
//!   gemacht. Sie verschwindet aus „offen“, bleibt aber für Statistiken erhalten
//!   und zählt dort ehrlich als nicht geschafft. Erledigt und übersprungen
//!   schließen sich gegenseitig aus.
//!
//! * Wird eine Aufgabe von einem schon begonnenen Tag (heute oder früher)
//!   **weg verschoben**, wird das in `postponements` festgehalten: an diesem Tag
//!   zählt sie als nicht geschafft, auch wenn sie später erledigt wird.
//!
//! Routinen (`daily_templates`) sind Vorlagen. Für jeden Tag wird aus jeder
//! aktiven Vorlage genau eine eigenständige Aufgabe (`kind = 'daily'`) erzeugt.

use crate::error::{AppError, AppResult};
use crate::models::*;
use chrono::NaiveDate;
use rusqlite::{params, Connection, ToSql};
use std::collections::HashMap;

pub const CATEGORY_COLORS: &[&str] = &[
    "red", "orange", "amber", "green", "teal", "sky", "blue", "indigo", "violet", "pink", "slate",
];

/// Die eine Uhr des Backends – alle Zeitstempel und „heute“ kommen von hier.
/// Im Test-Server lässt sie sich um ganze Tage verschieben (festes „heute“ für
/// UI-Tests, siehe `set_today_override`); in der App ist sie immer die echte Uhr.
pub fn utc_now() -> chrono::DateTime<chrono::Utc> {
    #[cfg(feature = "test-server")]
    return chrono::Utc::now() + chrono::Duration::days(DAY_OFFSET.load(std::sync::atomic::Ordering::Relaxed));
    #[cfg(not(feature = "test-server"))]
    chrono::Utc::now()
}

pub fn now() -> String {
    utc_now().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

#[cfg(feature = "test-server")]
static DAY_OFFSET: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

/// Nur im Test-Server: „heute“ auf ein festes Datum stellen (`None` = echtes
/// Datum). Die Uhr läuft normal weiter, nur um ganze Tage verschoben – so
/// passen Datum, Zeitstempel und laufende Zeiten zusammen.
#[cfg(feature = "test-server")]
pub fn set_today_override(date: Option<String>) {
    let real = chrono::Local::now().date_naive();
    let days = date
        .and_then(|d| NaiveDate::parse_from_str(&d, "%Y-%m-%d").ok())
        .map(|d| (d - real).num_days())
        .unwrap_or(0);
    DAY_OFFSET.store(days, std::sync::atomic::Ordering::Relaxed);
}

/// Das aktuelle *lokale* Datum (Zeitzone des Systems) als `YYYY-MM-DD`.
pub fn local_today() -> String {
    utc_now().with_timezone(&chrono::Local).date_naive().format("%Y-%m-%d").to_string()
}

fn check_date(date: &str) -> AppResult<()> {
    NaiveDate::parse_from_str(date, "%Y-%m-%d")
        .map(|_| ())
        .map_err(|_| AppError::msg(format!("Ungültiges Datum: {date}")))
}

fn clean_title(title: &str) -> AppResult<String> {
    let t = title.trim();
    if t.is_empty() {
        return Err(AppError::msg("Der Titel darf nicht leer sein."));
    }
    Ok(t.chars().take(500).collect())
}

fn check_category(conn: &Connection, category_id: Option<i64>) -> AppResult<()> {
    if let Some(id) = category_id {
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM categories WHERE id = ?1)",
            [id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(AppError::msg("Diese Kategorie existiert nicht mehr."));
        }
    }
    Ok(())
}

fn not_found() -> AppError {
    AppError::msg("Die Aufgabe wurde nicht gefunden.")
}

// ---------------------------------------------------------------------------
// Aufgaben lesen
// ---------------------------------------------------------------------------

/// Lädt Aufgaben inkl. Unteraufgaben und Einplanungen. `filter` ist ein
/// SQL-Ausdruck über den Alias `t` (nur feste Strings, Werte über Parameter).
fn query_tasks(conn: &Connection, filter: &str, p: &[&dyn ToSql]) -> AppResult<Vec<Task>> {
    let sql = format!(
        "SELECT t.id, t.title, t.notes, t.category_id, t.date, t.done, t.position, t.kind,
                t.template_id, t.source_task_id, t.difficulty, t.duration_min,
                t.skipped_at IS NOT NULL, t.skip_reason, t.in_progress_at IS NOT NULL,
                (SELECT w.started_at FROM work_sessions w
                  WHERE w.task_id = t.id AND w.ended_at IS NULL AND w.manual_sec IS NULL),
                (SELECT COALESCE(SUM(CASE WHEN w.manual_sec IS NOT NULL THEN w.manual_sec
                        ELSE CAST(ROUND((julianday(w.ended_at) - julianday(w.started_at)) * 86400) AS INTEGER) END), 0)
                   FROM work_sessions w WHERE w.task_id = t.id AND (w.ended_at IS NOT NULL OR w.manual_sec IS NOT NULL)),
                EXISTS(SELECT 1 FROM daily_templates d WHERE d.id = t.template_id AND d.deleted_at IS NOT NULL)
         FROM tasks t
         WHERE t.deleted_at IS NULL AND t.missed_at IS NULL AND ({filter})
         -- „+“: Sortieren darf die Wahl des Index nicht bestimmen (sonst würde für
         -- „offen“ / „in Arbeit“ die ganze Tabelle über den Datums-Index gelesen)
         ORDER BY +t.date, t.position, t.id"
    );
    let mut stmt = conn.prepare_cached(&sql)?;
    let mut tasks: Vec<Task> = stmt
        .query_map(p, |r| {
            Ok(Task {
                id: r.get(0)?,
                title: r.get(1)?,
                notes: r.get(2)?,
                category_id: r.get(3)?,
                date: r.get(4)?,
                done: r.get(5)?,
                position: r.get(6)?,
                kind: r.get(7)?,
                template_id: r.get(8)?,
                source_task_id: r.get(9)?,
                subtasks: Vec::new(),
                planned_dates: Vec::new(),
                difficulty: r.get(10)?,
                duration_min: r.get(11)?,
                skipped: r.get(12)?,
                skip_reason: r.get(13)?,
                in_progress: r.get(14)?,
                running_since: r.get(15)?,
                worked_sec: r.get(16)?,
                template_deleted: r.get(17)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    if tasks.is_empty() {
        return Ok(tasks);
    }

    let mut subs: HashMap<i64, Vec<Subtask>> = HashMap::new();
    let sql = format!(
        "SELECT s.id, s.task_id, s.title, s.done, s.position
         FROM subtasks s JOIN tasks t ON t.id = s.task_id
         WHERE t.deleted_at IS NULL AND t.missed_at IS NULL AND ({filter})
         ORDER BY s.position, s.id"
    );
    let mut stmt = conn.prepare_cached(&sql)?;
    let rows = stmt.query_map(p, |r| {
        Ok(Subtask {
            id: r.get(0)?,
            task_id: r.get(1)?,
            title: r.get(2)?,
            done: r.get(3)?,
            position: r.get(4)?,
        })
    })?;
    for s in rows {
        let s = s?;
        subs.entry(s.task_id).or_default().push(s);
    }

    let mut planned: HashMap<i64, Vec<String>> = HashMap::new();
    let sql = format!(
        "SELECT c.source_task_id, c.date
         FROM tasks c JOIN tasks t ON t.id = c.source_task_id
         WHERE c.deleted_at IS NULL AND c.date IS NOT NULL
           AND t.deleted_at IS NULL AND t.missed_at IS NULL AND ({filter})
         ORDER BY c.date"
    );
    let mut stmt = conn.prepare_cached(&sql)?;
    let rows = stmt.query_map(p, |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
    for row in rows {
        let (id, date) = row?;
        planned.entry(id).or_default().push(date);
    }

    for t in &mut tasks {
        t.subtasks = subs.remove(&t.id).unwrap_or_default();
        t.planned_dates = planned.remove(&t.id).unwrap_or_default();
    }
    Ok(tasks)
}

pub fn get_task(conn: &Connection, id: i64) -> AppResult<Task> {
    query_tasks(conn, "t.id = ?1", &[&id])?
        .pop()
        .ok_or_else(not_found)
}

pub fn list_day(conn: &Connection, date: &str) -> AppResult<Vec<Task>> {
    check_date(date)?;
    query_tasks(conn, "t.date = ?1", &[&date])
}

pub fn list_general(conn: &Connection) -> AppResult<Vec<Task>> {
    query_tasks(conn, "t.date IS NULL", &[])
}

/// Unerledigte (und nicht übersprungene) manuelle Aufgaben vergangener Tage –
/// dazu eine Routine von gestern, die noch in Arbeit ist (über Mitternacht).
pub fn list_overdue(conn: &Connection, today: &str) -> AppResult<Vec<Task>> {
    check_date(today)?;
    query_tasks(
        conn,
        "t.done = 0 AND t.skipped_at IS NULL AND t.date IS NOT NULL AND t.date < ?1
         AND (t.kind = 'manual' OR t.in_progress_at IS NOT NULL)",
        &[&today],
    )
}

/// Zähler der Seitenleiste: offene Aufgaben heute und offene allgemeine Aufgaben
/// (statt dafür ganze Listen zu laden).
pub fn open_counts(conn: &Connection, today: &str) -> AppResult<OpenCounts> {
    check_date(today)?;
    Ok(conn.query_row(
        "SELECT
            (SELECT COUNT(*) FROM tasks WHERE date = ?1 AND done = 0 AND skipped_at IS NULL AND deleted_at IS NULL AND missed_at IS NULL),
            (SELECT COUNT(*) FROM tasks WHERE date IS NULL AND done = 0 AND deleted_at IS NULL)",
        [today],
        |r| Ok(OpenCounts { today: r.get(0)?, general: r.get(1)? }),
    )?)
}

pub fn day_summaries(conn: &Connection, from: &str, to: &str) -> AppResult<Vec<DaySummary>> {
    check_date(from)?;
    check_date(to)?;
    let mut stmt = conn.prepare_cached(
        "SELECT d.date, COUNT(t.id), COALESCE(SUM(t.done), 0), COALESCE(SUM(t.skipped_at IS NOT NULL), 0),
                EXISTS(SELECT 1 FROM day_notes n WHERE n.date = d.date),
                COALESCE(SUM(CASE WHEN t.skipped_at IS NULL THEN t.duration_min END), 0)
         FROM (SELECT date FROM tasks WHERE deleted_at IS NULL AND missed_at IS NULL AND date BETWEEN ?1 AND ?2
               UNION SELECT date FROM day_notes WHERE date BETWEEN ?1 AND ?2) d
         LEFT JOIN tasks t ON t.date = d.date AND t.deleted_at IS NULL AND t.missed_at IS NULL
         GROUP BY d.date
         ORDER BY d.date",
    )?;
    let rows = stmt.query_map([from, to], |r| {
        Ok(DaySummary {
            date: r.get(0)?,
            total: r.get(1)?,
            done: r.get(2)?,
            skipped: r.get(3)?,
            has_note: r.get(4)?,
            minutes_planned: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

// ---------------------------------------------------------------------------
// Aufgaben schreiben
// ---------------------------------------------------------------------------

fn next_position(conn: &Connection, date: Option<&str>) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM tasks WHERE date IS ?1 AND deleted_at IS NULL",
        [date],
        |r| r.get(0),
    )?)
}

/// Wo eine neu eingetippte Aufgabe in ihrer Liste landet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    /// hinter der letzten eigenen Aufgabe (über den Routinen) – wie beim Verschieben
    End,
    /// ganz oben, direkt unter dem Eingabefeld
    Top,
    /// direkt hinter dieser Aufgabe – mehrere hintereinander getippte Aufgaben
    /// bleiben so in ihrer Reihenfolge. Steht sie nicht (mehr) in derselben
    /// Liste, gilt `Top`.
    After(i64),
}

/// Position für eine neue Aufgabe nach `place`.
fn place_position(conn: &Connection, date: Option<&str>, place: Place) -> AppResult<i64> {
    use rusqlite::OptionalExtension;
    let after = match place {
        Place::End => return insert_position(conn, date),
        Place::Top => None,
        Place::After(id) => conn
            .query_row(
                "SELECT position FROM tasks WHERE id = ?1 AND date IS ?2 AND deleted_at IS NULL",
                params![id, date],
                |r| r.get::<_, i64>(0),
            )
            .optional()?,
    };
    match after {
        Some(p) => {
            conn.execute(
                "UPDATE tasks SET position = position + 1 WHERE date IS ?1 AND position > ?2",
                params![date, p],
            )?;
            Ok(p + 1)
        }
        None => Ok(conn.query_row(
            "SELECT COALESCE(MIN(position), 1) - 1 FROM tasks WHERE date IS ?1 AND deleted_at IS NULL",
            [date],
            |r| r.get(0),
        )?),
    }
}

/// Position für eine manuelle Aufgabe, die neu auf einem Tag landet (verschoben,
/// eingeplant oder in der Wochenliste erstellt): direkt hinter der letzten
/// manuellen Aufgabe – also über den Routinen, die standardmäßig unten stehen.
fn insert_position(conn: &Connection, date: Option<&str>) -> AppResult<i64> {
    let Some(d) = date else {
        return next_position(conn, None);
    };
    let last_manual: Option<i64> = conn.query_row(
        "SELECT MAX(position) FROM tasks WHERE date = ?1 AND kind = 'manual' AND deleted_at IS NULL",
        [d],
        |r| r.get(0),
    )?;
    match last_manual {
        Some(p) => {
            // nachfolgende Aufgaben (z. B. die Routinen) eine Stelle nach unten rücken
            conn.execute(
                "UPDATE tasks SET position = position + 1 WHERE date = ?1 AND position > ?2",
                params![d, p],
            )?;
            Ok(p + 1)
        }
        // noch keine manuelle Aufgabe: ganz nach oben (vor die Routinen)
        None => Ok(conn.query_row(
            "SELECT COALESCE(MIN(position), 1) - 1 FROM tasks WHERE date = ?1 AND deleted_at IS NULL",
            [d],
            |r| r.get(0),
        )?),
    }
}

/// Erstellt eine neue manuelle Aufgabe. `date = None` → allgemeine Aufgabe.
#[cfg(test)]
pub fn create_task(
    conn: &Connection,
    title: &str,
    date: Option<&str>,
    category_id: Option<i64>,
) -> AppResult<Task> {
    create_task_with(conn, title, date, category_id, None, None, Place::End)
}

/// Wie `create_task`, aber gleich mit Schwierigkeit und geschätzter Dauer
/// (z. B. übernommen von einer früheren gleichnamigen Aufgabe) und Platz in der Liste.
pub fn create_task_with(
    conn: &Connection,
    title: &str,
    date: Option<&str>,
    category_id: Option<i64>,
    difficulty: Option<i64>,
    duration_min: Option<i64>,
    place: Place,
) -> AppResult<Task> {
    let title = clean_title(title)?;
    if let Some(d) = date {
        check_date(d)?;
    }
    check_category(conn, category_id)?;
    check_effort(difficulty, duration_min)?;
    let pos = place_position(conn, date, place)?;
    let now = now();
    conn.execute(
        "INSERT INTO tasks (title, category_id, date, position, kind, difficulty, duration_min, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'manual', ?5, ?6, ?7, ?7)",
        params![title, category_id, date, pos, difficulty, duration_min, now],
    )?;
    get_task(conn, conn.last_insert_rowid())
}

/// Höchstens so viele verschiedene Titel liefert `task_presets`.
const MAX_PRESETS: usize = 1000;

/// Vorschläge für die Schnelleingabe: je Titel (Groß-/Kleinschreibung und
/// Leerzeichen am Rand egal) die Werte der **zuletzt angelegten** Aufgabe, die
/// mindestens eine Kategorie, Schwierigkeit oder Dauer hat. Titel ganz ohne
/// solche Werte fehlen – dort gäbe es nichts zu übernehmen. Neueste zuerst.
pub fn task_presets(conn: &Connection) -> AppResult<Vec<TaskPreset>> {
    let mut stmt = conn.prepare_cached(
        "SELECT title, category_id, difficulty, duration_min, COALESCE(date, date(created_at, 'localtime'))
         FROM tasks WHERE deleted_at IS NULL AND missed_at IS NULL
         ORDER BY created_at DESC, id DESC",
    )?;
    type Row = (String, Option<i64>, Option<i64>, Option<i64>, Option<String>);
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
    // Normalisierung in Rust statt SQL: SQLites lower() kennt keine Umlaute
    let mut index: HashMap<String, usize> = HashMap::new();
    let mut groups: Vec<(Option<TaskPreset>, i64)> = Vec::new();
    for row in rows {
        let (title, category_id, difficulty, duration_min, date): Row = row?;
        let key = title.trim().to_lowercase();
        if key.is_empty() {
            continue;
        }
        let i = *index.entry(key).or_insert_with(|| {
            groups.push((None, 0));
            groups.len() - 1
        });
        let group = &mut groups[i];
        group.1 += 1;
        let has_values = category_id.is_some() || difficulty.is_some() || duration_min.is_some();
        if group.0.is_none() && has_values {
            group.0 = Some(TaskPreset {
                title: title.trim().to_string(),
                category_id,
                difficulty,
                duration_min,
                date,
                uses: 0,
                measured_min: None,
                measured_count: 0,
            });
        }
    }
    let measured = measured_durations(conn)?;
    Ok(groups
        .into_iter()
        .filter_map(|(preset, uses)| preset.map(|p| TaskPreset { uses, ..p }))
        .take(MAX_PRESETS)
        .map(|mut p| {
            if let Some(&(min, n)) = measured.get(&p.title.to_lowercase()) {
                p.measured_min = Some(min);
                p.measured_count = n;
            }
            p
        })
        .collect())
}

/// Ab wie vielen gemessenen Aufgaben der persönliche Schätzfaktor gilt (wie in den Erkenntnissen).
const FACTOR_MIN_SAMPLES: usize = 8;

/// Persönlicher Schätzfaktor: Median aus gemessener ÷ geschätzter Zeit über die
/// letzten 100 erledigten Aufgaben mit Schätzung und Messung (ab 1 Minute).
pub fn estimate_factor(conn: &Connection) -> AppResult<Option<EstimateFactor>> {
    let mut stmt = conn.prepare_cached(
        "SELECT t.duration_min,
                (SELECT COALESCE(SUM(CASE WHEN w.manual_sec IS NOT NULL THEN w.manual_sec
                        ELSE CAST(ROUND((julianday(w.ended_at) - julianday(w.started_at)) * 86400) AS INTEGER) END), 0)
                   FROM work_sessions w WHERE w.task_id = t.id AND (w.ended_at IS NOT NULL OR w.manual_sec IS NOT NULL)) AS sec
         FROM tasks t
         WHERE t.done = 1 AND t.deleted_at IS NULL AND t.duration_min IS NOT NULL
         ORDER BY t.done_at DESC, t.id DESC",
    )?;
    let mut ratios: Vec<f64> = Vec::new();
    for row in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (min, sec) = row?;
        if sec >= 60 && min > 0 {
            ratios.push(sec as f64 / (min as f64 * 60.0));
        }
        if ratios.len() >= 100 {
            break;
        }
    }
    if ratios.len() < FACTOR_MIN_SAMPLES {
        return Ok(None);
    }
    ratios.sort_by(|a, b| a.total_cmp(b));
    let m = ratios.len() / 2;
    let factor = if ratios.len() % 2 == 1 { ratios[m] } else { (ratios[m - 1] + ratios[m]) / 2.0 };
    Ok(Some(EstimateFactor { factor, n: ratios.len() as i64 }))
}

/// Wie viele der letzten erledigten Male mit Zeitmessung in den Durchschnitt eingehen.
const MEASURED_RECENT: usize = 5;

/// Ø gemessene Dauer je Titel (klein geschrieben): die letzten erledigten Male mit
/// gemessener Zeit, auf 5 Minuten gerundet – erst ab 2 Malen, sonst zu zufällig.
fn measured_durations(conn: &Connection) -> AppResult<HashMap<String, (i64, i64)>> {
    let mut stmt = conn.prepare_cached(
        "SELECT t.title,
                (SELECT COALESCE(SUM(CASE WHEN w.manual_sec IS NOT NULL THEN w.manual_sec
                        ELSE CAST(ROUND((julianday(w.ended_at) - julianday(w.started_at)) * 86400) AS INTEGER) END), 0)
                   FROM work_sessions w WHERE w.task_id = t.id AND (w.ended_at IS NOT NULL OR w.manual_sec IS NOT NULL)) AS sec
         FROM tasks t
         WHERE t.done = 1 AND t.deleted_at IS NULL
         ORDER BY t.done_at DESC, t.id DESC",
    )?;
    let mut by: HashMap<String, Vec<i64>> = HashMap::new();
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (title, sec) = row?;
        if sec < 60 {
            continue;
        }
        let v = by.entry(title.trim().to_lowercase()).or_default();
        if v.len() < MEASURED_RECENT {
            v.push(sec);
        }
    }
    Ok(by
        .into_iter()
        .filter(|(_, v)| v.len() >= 2)
        .map(|(k, v)| {
            let avg_min = v.iter().sum::<i64>() as f64 / v.len() as f64 / 60.0;
            let rounded = ((avg_min / 5.0).round() as i64 * 5).clamp(5, 1440);
            (k, (rounded, v.len() as i64))
        })
        .collect())
}

fn touch_task(conn: &Connection, sql: &str, p: &[&dyn ToSql]) -> AppResult<()> {
    let changed = conn.execute(sql, p)?;
    if changed == 0 {
        return Err(not_found());
    }
    Ok(())
}

pub fn update_task_title(conn: &Connection, id: i64, title: &str) -> AppResult<()> {
    let title = clean_title(title)?;
    touch_task(
        conn,
        "UPDATE tasks SET title = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&title, &now(), &id],
    )
}

pub fn update_task_notes(conn: &Connection, id: i64, notes: &str) -> AppResult<()> {
    touch_task(
        conn,
        "UPDATE tasks SET notes = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&notes, &now(), &id],
    )
}

pub fn set_task_category(conn: &Connection, id: i64, category_id: Option<i64>) -> AppResult<()> {
    check_category(conn, category_id)?;
    touch_task(
        conn,
        "UPDATE tasks SET category_id = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&category_id, &now(), &id],
    )
}

/// Abhaken (oder wieder öffnen). Eine übersprungene Aufgabe, die abgehakt
/// wird, gilt danach als erledigt – nicht mehr als übersprungen.
pub fn set_task_done(conn: &Connection, id: i64, done: bool) -> AppResult<()> {
    let now = now();
    let done_at: Option<&str> = if done { Some(&now) } else { None };
    touch_task(
        conn,
        "UPDATE tasks SET done = ?1, done_at = ?2, updated_at = ?3,
                skipped_at = CASE WHEN ?1 THEN NULL ELSE skipped_at END,
                skip_reason = CASE WHEN ?1 THEN NULL ELSE skip_reason END
         WHERE id = ?4 AND deleted_at IS NULL",
        &[&done, &done_at, &now, &id],
    )?;
    // Abhaken beendet „In Arbeit“ und hält die Zeit an
    if done {
        stop_work(conn, id)?;
    }
    Ok(())
}

/// **Abhaken mit Zählen heute:** Aufgaben aus „Offen von früheren Tagen“ und
/// Aufgaben zukünftiger Tage werden dabei auf heute geholt (ein früherer Tag
/// zählt dann als verschoben) und heute als erledigt gezählt.
pub fn complete_today(conn: &mut Connection, id: i64, today: &str) -> AppResult<Task> {
    check_date(today)?;
    let tx = conn.transaction()?;
    let task = get_task(&tx, id)?;
    // Routinen zählen immer an ihrem eigenen Tag
    if task.kind != "daily" && task.date.is_some() && task.date.as_deref() != Some(today) {
        move_task(&tx, id, Some(today), today)?;
    }
    set_task_done(&tx, id, true)?;
    tx.commit()?;
    get_task(conn, id)
}

pub const SKIP_REASONS: &[&str] = &["time", "obsolete", "motivation", "other"];

fn check_reason(reason: Option<&str>) -> AppResult<()> {
    match reason {
        Some(r) if !SKIP_REASONS.contains(&r) => Err(AppError::msg("Unbekannter Grund.")),
        _ => Ok(()),
    }
}

/// **Überspringt** Aufgaben: bewusst nicht gemacht, aber nicht gelöscht.
/// Erlaubt für Tagesaufgaben von heute und früheren Tagen (auch Routinen
/// von heute). Allgemeine Aufgaben und zukünftige Tage sind
/// ausgeschlossen. Alles oder nichts: bei einem Fehler bleibt alles unverändert.
pub fn skip_tasks(conn: &mut Connection, ids: &[i64], reason: Option<&str>, today: &str) -> AppResult<()> {
    check_date(today)?;
    check_reason(reason)?;
    let tx = conn.transaction()?;
    let now = now();
    for &id in ids {
        let task = get_task(&tx, id)?;
        match task.date.as_deref() {
            None => {
                return Err(AppError::msg(
                    "Allgemeine Aufgaben können nicht übersprungen werden – lösche sie, wenn du sie nicht mehr brauchst.",
                ))
            }
            Some(d) if d > today => {
                return Err(AppError::msg(
                    "Aufgaben an zukünftigen Tagen können nicht übersprungen werden – lösche oder verschiebe sie stattdessen.",
                ))
            }
            _ => {}
        }
        if task.skipped {
            // schon übersprungen: höchstens den Grund nachtragen
            if reason.is_some() {
                tx.execute("UPDATE tasks SET skip_reason = ?1 WHERE id = ?2", params![reason, id])?;
            }
            continue;
        }
        tx.execute(
            "UPDATE tasks SET done = 0, done_at = NULL, skipped_at = ?1, skip_reason = ?2, updated_at = ?1
             WHERE id = ?3",
            params![now, reason, id],
        )?;
        stop_work(&tx, id)?;
    }
    tx.commit()?;
    Ok(())
}

/// Macht das Überspringen rückgängig – die Aufgaben sind wieder offen.
pub fn unskip_tasks(conn: &mut Connection, ids: &[i64]) -> AppResult<()> {
    let tx = conn.transaction()?;
    let now = now();
    for &id in ids {
        get_task(&tx, id)?;
        tx.execute(
            "UPDATE tasks SET skipped_at = NULL, skip_reason = NULL, updated_at = ?1 WHERE id = ?2",
            params![now, id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Ändert (oder entfernt) den Grund einer übersprungenen Aufgabe.
pub fn set_skip_reason(conn: &Connection, id: i64, reason: Option<&str>) -> AppResult<()> {
    check_reason(reason)?;
    if conn.execute(
        "UPDATE tasks SET skip_reason = ?1 WHERE id = ?2 AND deleted_at IS NULL AND skipped_at IS NOT NULL",
        params![reason, id],
    )? == 0
    {
        return Err(AppError::msg("Diese Aufgabe ist nicht übersprungen."));
    }
    Ok(())
}

fn check_effort(difficulty: Option<i64>, duration_min: Option<i64>) -> AppResult<()> {
    if let Some(d) = difficulty {
        if !(1..=5).contains(&d) {
            return Err(AppError::msg("Die Schwierigkeit muss zwischen 1 und 5 liegen."));
        }
    }
    if let Some(m) = duration_min {
        if !(1..=1440).contains(&m) {
            return Err(AppError::msg("Die Dauer muss zwischen 1 Minute und 24 Stunden liegen."));
        }
    }
    Ok(())
}

pub fn set_task_difficulty(conn: &Connection, id: i64, difficulty: Option<i64>) -> AppResult<()> {
    check_effort(difficulty, None)?;
    touch_task(
        conn,
        "UPDATE tasks SET difficulty = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&difficulty, &now(), &id],
    )
}

pub fn set_task_duration(conn: &Connection, id: i64, duration_min: Option<i64>) -> AppResult<()> {
    check_effort(None, duration_min)?;
    touch_task(
        conn,
        "UPDATE tasks SET duration_min = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&duration_min, &now(), &id],
    )
}

/// Löscht eine Aufgabe (rückgängig machbar mit `restore_task`, endgültig beim nächsten Start).
pub fn delete_task(conn: &Connection, id: i64) -> AppResult<()> {
    touch_task(
        conn,
        "UPDATE tasks SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
        &[&now(), &id],
    )?;
    stop_work(conn, id)
}

pub fn restore_task(conn: &Connection, id: i64) -> AppResult<()> {
    touch_task(
        conn,
        "UPDATE tasks SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
        &[&id],
    )
}

/// Entfernt endgültig, was in einer früheren Sitzung gelöscht wurde.
pub fn purge_deleted(conn: &Connection) -> AppResult<usize> {
    Ok(conn.execute("DELETE FROM tasks WHERE deleted_at IS NOT NULL", [])?)
}

/// **Verschiebt** eine Aufgabe auf einen anderen Tag (oder mit `None` in die
/// allgemeinen Aufgaben). Es entsteht keine Kopie; alle Inhalte bleiben erhalten.
///
/// Wird eine offene Aufgabe von heute oder einem vergangenen Tag weg
/// verschoben, zählt sie dort als nicht geschafft (`postponements`). Wer
/// zukünftige Tage umplant, plant nur – das zählt nicht. Kommt eine Aufgabe auf
/// einen Tag zurück, von dem sie verschoben wurde (z. B. „Rückgängig“), wird
/// der Eintrag wieder entfernt.
pub fn move_task(conn: &Connection, id: i64, date: Option<&str>, today: &str) -> AppResult<Task> {
    check_date(today)?;
    if let Some(d) = date {
        check_date(d)?;
    }
    let task = get_task(conn, id)?;
    if task.kind == "daily" {
        return Err(AppError::msg(
            "Routinen bleiben an ihrem Tag und können nicht verschoben werden.",
        ));
    }
    if task.date.as_deref() == date {
        return Ok(task);
    }
    let pos = insert_position(conn, date)?;
    if let Some(from) = task.date.as_deref() {
        if from <= today && !task.done {
            conn.execute(
                "INSERT INTO postponements (task_id, from_date, to_date, created_at) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(task_id, from_date) DO UPDATE SET to_date = excluded.to_date",
                params![id, from, date, now()],
            )?;
        }
    }
    if let Some(to) = date {
        conn.execute("DELETE FROM postponements WHERE task_id = ?1 AND from_date = ?2", params![id, to])?;
    }
    // Wer eine übersprungene Aufgabe verschiebt, will sie doch machen → wieder offen
    conn.execute(
        "UPDATE tasks SET date = ?1, position = ?2, updated_at = ?3, skipped_at = NULL, skip_reason = NULL
         WHERE id = ?4",
        params![date, pos, now(), id],
    )?;
    // In Arbeit geht nur heute oder in den allgemeinen Aufgaben
    if task.in_progress && date.is_some_and(|d| d != today) {
        stop_work(conn, id)?;
    }
    get_task(conn, id)
}

// ---------------------------------------------------------------------------
// In Arbeit & Zeitmessung
// ---------------------------------------------------------------------------

/// Höchstens 1000 Stunden je Aufgabe (Schutz vor Tippfehlern).
const MAX_WORK_SEC: i64 = 1000 * 3600;

/// Hält die laufende Zeit an (`None` = jede laufende Sitzung).
fn end_running(conn: &Connection, task_id: Option<i64>) -> AppResult<()> {
    conn.execute(
        "UPDATE work_sessions SET ended_at = ?1
         WHERE ended_at IS NULL AND manual_sec IS NULL AND (?2 IS NULL OR task_id = ?2)",
        params![now(), task_id],
    )?;
    Ok(())
}

/// Beendet „In Arbeit“ für diese Aufgabe; die bisherige Zeit bleibt gespeichert.
pub fn stop_work(conn: &Connection, id: i64) -> AppResult<()> {
    end_running(conn, Some(id))?;
    conn.execute("UPDATE tasks SET in_progress_at = NULL WHERE id = ?1", [id])?;
    Ok(())
}

/// Startet (oder setzt fort): Die Aufgabe ist jetzt in Arbeit und die Zeit
/// läuft. Eine andere Aufgabe in Arbeit geht zurück in die offenen Aufgaben.
/// Eine Aufgabe von einem früheren Tag kommt dabei auf heute.
pub fn start_work(conn: &mut Connection, id: i64, today: &str) -> AppResult<Task> {
    check_date(today)?;
    let tx = conn.transaction()?;
    let task = get_task(&tx, id)?;
    if task.done {
        return Err(AppError::msg("Die Aufgabe ist schon erledigt."));
    }
    if task.skipped {
        return Err(AppError::msg("Die Aufgabe ist übersprungen – öffne sie zuerst wieder."));
    }
    match task.date.as_deref() {
        Some(d) if d > today => {
            return Err(AppError::msg("Hole die Aufgabe zuerst auf heute, um daran zu arbeiten."))
        }
        // eine Routine (z. B. über Mitternacht in Arbeit) bleibt an ihrem Tag
        Some(d) if d < today && task.kind != "daily" => {
            move_task(&tx, id, Some(today), today)?;
        }
        _ => {}
    }
    let now = now();
    tx.execute(
        "UPDATE work_sessions SET ended_at = ?1 WHERE ended_at IS NULL AND manual_sec IS NULL AND task_id <> ?2",
        params![now, id],
    )?;
    tx.execute(
        "UPDATE tasks SET in_progress_at = NULL WHERE in_progress_at IS NOT NULL AND id <> ?1",
        [id],
    )?;
    tx.execute(
        "UPDATE tasks SET in_progress_at = COALESCE(in_progress_at, ?1) WHERE id = ?2",
        params![now, id],
    )?;
    if task.running_since.is_none() {
        tx.execute(
            "INSERT INTO work_sessions (task_id, started_at) VALUES (?1, ?2)",
            params![id, now],
        )?;
    }
    // eine andere Routine von gestern ist jetzt nicht mehr in Arbeit → verpasst
    retire_past_dailies(&tx, today)?;
    tx.commit()?;
    get_task(conn, id)
}

/// Pause: Zeit anhalten, die Aufgabe bleibt in Arbeit.
pub fn pause_work(conn: &Connection, id: i64) -> AppResult<Task> {
    get_task(conn, id)?;
    end_running(conn, Some(id))?;
    get_task(conn, id)
}

/// Die Aufgabe, die gerade in Arbeit ist (läuft oder pausiert).
pub fn active_work(conn: &Connection) -> AppResult<Option<Task>> {
    Ok(query_tasks(conn, "t.in_progress_at IS NOT NULL", &[])?.pop())
}

fn parse_utc(s: &str) -> AppResult<chrono::DateTime<chrono::Utc>> {
    chrono::DateTime::parse_from_rfc3339(s)
        .map(|d| d.with_timezone(&chrono::Utc))
        .map_err(|_| AppError::msg("Ungültige Uhrzeit."))
}

/// Vergessen anzuhalten: setzt das Ende der laufenden Sitzung nachträglich.
/// Die Aufgabe bleibt in Arbeit (pausiert).
pub fn end_work_at(conn: &Connection, id: i64, ended_at: &str) -> AppResult<Task> {
    let task = get_task(conn, id)?;
    let Some(since) = task.running_since.as_deref() else {
        return Err(AppError::msg("Für diese Aufgabe läuft gerade keine Zeit."));
    };
    let start = parse_utc(since)?;
    let end = parse_utc(ended_at)?;
    if end <= start {
        return Err(AppError::msg("Das Ende muss nach dem Start liegen."));
    }
    if end > utc_now() + chrono::Duration::minutes(1) {
        return Err(AppError::msg("Das Ende kann nicht in der Zukunft liegen."));
    }
    conn.execute(
        "UPDATE work_sessions SET ended_at = ?1 WHERE task_id = ?2 AND ended_at IS NULL AND manual_sec IS NULL",
        params![end.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(), id],
    )?;
    get_task(conn, id)
}

/// Gearbeitete Zeit von Hand festlegen (nachtragen oder korrigieren). Gespeichert
/// wird nur die Differenz als eigener Eintrag – gemessene Sitzungen bleiben erhalten.
/// Der Eintrag zählt am Tag der Aufgabe (nie in der Zukunft), bei allgemeinen
/// Aufgaben heute.
pub fn set_worked_time(conn: &Connection, id: i64, total_sec: i64, today: &str) -> AppResult<Task> {
    check_date(today)?;
    if !(0..=MAX_WORK_SEC).contains(&total_sec) {
        return Err(AppError::msg("Die Zeit muss zwischen 0 und 1000 Stunden liegen."));
    }
    let task = get_task(conn, id)?;
    let running = match task.running_since.as_deref() {
        Some(s) => (utc_now() - parse_utc(s)?).num_seconds().max(0),
        None => 0,
    };
    let delta = total_sec - (task.worked_sec + running);
    if delta != 0 {
        let now = now();
        let day = match task.date.as_deref() {
            Some(d) if d < today => d,
            _ => today,
        };
        conn.execute(
            "INSERT INTO work_sessions (task_id, started_at, ended_at, manual_sec, day) VALUES (?1, ?2, ?2, ?3, ?4)",
            params![id, now, delta, day],
        )?;
    }
    get_task(conn, id)
}

/// Setzt eine Aufgabe an einen früheren Platz zurück, ohne dass dabei eine neue
/// Verschiebung entsteht. Der Verschiebe-Eintrag für `date` und alle danach
/// entstandenen Einträge dieser Aufgabe entfallen – als wäre nie verschoben worden.
fn return_task(conn: &Connection, task: &Task, date: Option<&str>, position: Option<i64>) -> AppResult<()> {
    use rusqlite::OptionalExtension;
    if task.kind == "daily" {
        return Err(AppError::msg(
            "Routinen bleiben an ihrem Tag und können nicht verschoben werden.",
        ));
    }
    if let Some(d) = date {
        let first: Option<i64> = conn
            .query_row(
                "SELECT id FROM postponements WHERE task_id = ?1 AND from_date = ?2",
                params![task.id, d],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(pid) = first {
            conn.execute(
                "DELETE FROM postponements WHERE task_id = ?1 AND id >= ?2",
                params![task.id, pid],
            )?;
        }
    }
    let pos = match position {
        Some(p) => p,
        None => insert_position(conn, date)?,
    };
    conn.execute(
        "UPDATE tasks SET date = ?1, position = ?2, updated_at = ?3, skipped_at = NULL, skip_reason = NULL
         WHERE id = ?4",
        params![date, pos, now(), task.id],
    )?;
    Ok(())
}

/// „Rückgängig“ nach dem Verschieben: zurück an den alten Tag und Platz.
pub fn undo_move(conn: &mut Connection, id: i64, date: Option<&str>, position: i64) -> AppResult<Task> {
    if let Some(d) = date {
        check_date(d)?;
    }
    let tx = conn.transaction()?;
    let task = get_task(&tx, id)?;
    return_task(&tx, &task, date, Some(position))?;
    tx.commit()?;
    get_task(conn, id)
}

/// „Zurückholen“: Eine von `from_date` weg verschobene Aufgabe kommt als offene
/// Aufgabe an diesen Tag zurück; die Verschiebung zählt nicht mehr.
pub fn restore_postponed(conn: &mut Connection, id: i64, from_date: &str) -> AppResult<Task> {
    check_date(from_date)?;
    let tx = conn.transaction()?;
    let task = get_task(&tx, id)?;
    let exists: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM postponements WHERE task_id = ?1 AND from_date = ?2)",
        params![id, from_date],
        |r| r.get(0),
    )?;
    if !exists {
        return Err(AppError::msg("Diese Verschiebung gibt es nicht mehr."));
    }
    if task.done {
        return Err(AppError::msg(
            "Die Aufgabe ist schon erledigt – sie bleibt an dem Tag, an dem du sie geschafft hast.",
        ));
    }
    return_task(&tx, &task, Some(from_date), None)?;
    tx.commit()?;
    get_task(conn, id)
}

/// Übernimmt eine automatische Sortierung als eigene Reihenfolge – in allen
/// Listen (jeder Tag und die allgemeinen Aufgaben). Offene Aufgaben werden wie
/// in der Anzeige sortiert: ohne Angabe ans Ende, bei Gleichstand bleibt die
/// bisherige Reihenfolge. Erledigte und übersprungene folgen unverändert.
pub fn freeze_sort(conn: &mut Connection, mode: &str) -> AppResult<()> {
    if mode == "manual" || !SORT_MODES.contains(&mode) {
        return Err(AppError::msg("Unbekannte Sortierung."));
    }
    let desc = mode.ends_with("_desc");
    let tx = conn.transaction()?;
    // (id, Liste, offen, Schlüssel, Position)
    let rows: Vec<(i64, Option<String>, bool, Option<i64>, i64)> = {
        let mut stmt = tx.prepare_cached(
            "SELECT t.id, t.date, t.done = 0 AND t.skipped_at IS NULL,
                    CASE ?1 WHEN 'category' THEN c.position
                            WHEN 'duration_asc' THEN t.duration_min WHEN 'duration_desc' THEN t.duration_min
                            ELSE t.difficulty END,
                    t.position
             FROM tasks t LEFT JOIN categories c ON c.id = t.category_id
             WHERE t.deleted_at IS NULL AND t.missed_at IS NULL
             ORDER BY t.date, t.position, t.id",
        )?;
        let rows = stmt.query_map([mode], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
        rows.collect::<Result<_, _>>()?
    };
    let mut start = 0;
    while start < rows.len() {
        let mut end = start;
        while end < rows.len() && rows[end].1 == rows[start].1 {
            end += 1;
        }
        let group = &rows[start..end];
        let mut open: Vec<_> = group.iter().filter(|r| r.2).collect();
        open.sort_by(|a, b| match (a.3, b.3) {
            (None, None) => std::cmp::Ordering::Equal,
            (None, _) => std::cmp::Ordering::Greater,
            (_, None) => std::cmp::Ordering::Less,
            (Some(x), Some(y)) if desc => y.cmp(&x),
            (Some(x), Some(y)) => x.cmp(&y),
        });
        let rest = group.iter().filter(|r| !r.2);
        let changed = open.iter().zip(group.iter().filter(|r| r.2)).any(|(a, b)| a.0 != b.0);
        if changed {
            for (i, r) in open.into_iter().chain(rest).enumerate() {
                tx.execute("UPDATE tasks SET position = ?1 WHERE id = ?2", params![i as i64, r.0])?;
            }
        }
        start = end;
    }
    tx.commit()?;
    Ok(())
}

/// Aufgaben, die von diesem Tag weg verschoben wurden.
/// Von wie vielen Tagen diese Aufgabe schon weggeschoben wurde (für den Hinweis beim dritten Mal).
pub fn postpone_count(conn: &Connection, id: i64) -> AppResult<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM postponements WHERE task_id = ?1", [id], |r| r.get(0))?)
}

pub fn list_postponed(conn: &Connection, date: &str) -> AppResult<Vec<Postponed>> {
    check_date(date)?;
    let mut stmt = conn.prepare_cached(
        "SELECT p.task_id, t.title, t.category_id, p.from_date, p.to_date, t.date, t.done
         FROM postponements p JOIN tasks t ON t.id = p.task_id
         WHERE p.from_date = ?1 AND t.deleted_at IS NULL
         ORDER BY p.created_at, p.id",
    )?;
    let rows = stmt.query_map([date], |r| {
        Ok(Postponed {
            task_id: r.get(0)?,
            title: r.get(1)?,
            category_id: r.get(2)?,
            from_date: r.get(3)?,
            to_date: r.get(4)?,
            current_date: r.get(5)?,
            done: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

// ---------------------------------------------------------------------------
// Tagesnotiz & Stimmung
// ---------------------------------------------------------------------------

pub fn get_day_note(conn: &Connection, date: &str) -> AppResult<Option<DayNote>> {
    use rusqlite::OptionalExtension;
    check_date(date)?;
    Ok(conn
        .query_row(
            "SELECT date, text, mood, date(created_at, 'localtime') < date FROM day_notes WHERE date = ?1",
            [date],
            |r| Ok(DayNote { date: r.get(0)?, text: r.get(1)?, mood: r.get(2)?, written_ahead: r.get(3)? }),
        )
        .optional()?)
}

/// Leere Notiz ohne Stimmung = kein Eintrag (nichts Unnötiges speichern).
fn upsert_day_note(conn: &Connection, date: &str, text: Option<&str>, mood: Option<Option<i64>>) -> AppResult<()> {
    let now = now();
    conn.execute(
        "INSERT INTO day_notes (date, text, mood, created_at, updated_at) VALUES (?1, COALESCE(?2, ''), ?3, ?4, ?4)
         ON CONFLICT(date) DO UPDATE SET
            text = COALESCE(?2, text),
            mood = CASE WHEN ?5 THEN ?3 ELSE mood END,
            updated_at = ?4",
        params![date, text, mood.flatten(), now, mood.is_some()],
    )?;
    conn.execute("DELETE FROM day_notes WHERE date = ?1 AND trim(text) = '' AND mood IS NULL", [date])?;
    Ok(())
}

pub fn set_day_note_text(conn: &Connection, date: &str, text: &str) -> AppResult<()> {
    check_date(date)?;
    if text.chars().count() > 100_000 {
        return Err(AppError::msg("Die Notiz ist zu lang."));
    }
    upsert_day_note(conn, date, Some(text), None)
}

/// Stimmung 1–5 (oder entfernen). Nur für heute und vergangene Tage.
pub fn set_day_mood(conn: &Connection, date: &str, mood: Option<i64>, today: &str) -> AppResult<()> {
    check_date(date)?;
    check_date(today)?;
    if date > today {
        return Err(AppError::msg("Die Stimmung kannst du erst an diesem Tag festhalten."));
    }
    if let Some(m) = mood {
        if !(1..=5).contains(&m) {
            return Err(AppError::msg("Ungültige Stimmung."));
        }
    }
    upsert_day_note(conn, date, None, Some(mood))
}

/// **Kopiert** eine Aufgabe auf einen Tag oder (`None`) in die allgemeinen
/// Aufgaben – z. B. eine allgemeine Aufgabe einplanen oder „Auch morgen“.
/// Die Kopie ist eine neue, unabhängige, offene Aufgabe mit eigenen
/// Unteraufgaben (alle unerledigt), ohne gemessene Zeit. Das Original bleibt
/// unverändert. Routinen werden als normale Aufgabe kopiert.
pub fn copy_task(conn: &mut Connection, id: i64, date: Option<&str>) -> AppResult<Task> {
    if let Some(d) = date {
        check_date(d)?;
    }
    let tx = conn.transaction()?;
    let src = get_task(&tx, id)?;
    if src.date.is_none() && date.is_none() {
        return Err(AppError::msg("Die Aufgabe steht schon in den allgemeinen Aufgaben."));
    }
    let pos = insert_position(&tx, date)?;
    let now = now();
    tx.execute(
        "INSERT INTO tasks (title, notes, category_id, date, position, kind, source_task_id,
                            difficulty, duration_min, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'manual', ?6, ?7, ?8, ?9, ?9)",
        params![src.title, src.notes, src.category_id, date, pos, src.id, src.difficulty, src.duration_min, now],
    )?;
    let new_id = tx.last_insert_rowid();
    for s in &src.subtasks {
        tx.execute(
            "INSERT INTO subtasks (task_id, title, done, position) VALUES (?1, ?2, 0, ?3)",
            params![new_id, s.title, s.position],
        )?;
    }
    let task = get_task(&tx, new_id)?;
    tx.commit()?;
    Ok(task)
}

/// Setzt die Reihenfolge: `ids[0]` steht oben.
pub fn reorder_tasks(conn: &mut Connection, ids: &[i64]) -> AppResult<()> {
    let tx = conn.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute("UPDATE tasks SET position = ?1 WHERE id = ?2", params![i as i64, id])?;
    }
    tx.commit()?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Unteraufgaben
// ---------------------------------------------------------------------------

pub fn add_subtask(conn: &Connection, task_id: i64, title: &str) -> AppResult<Subtask> {
    let title = clean_title(title)?;
    get_task(conn, task_id)?;
    let pos: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM subtasks WHERE task_id = ?1",
        [task_id],
        |r| r.get(0),
    )?;
    conn.execute(
        "INSERT INTO subtasks (task_id, title, position) VALUES (?1, ?2, ?3)",
        params![task_id, title, pos],
    )?;
    Ok(Subtask {
        id: conn.last_insert_rowid(),
        task_id,
        title,
        done: false,
        position: pos,
    })
}

fn touch_sub(conn: &Connection, sql: &str, p: &[&dyn ToSql]) -> AppResult<()> {
    if conn.execute(sql, p)? == 0 {
        return Err(AppError::msg("Die Unteraufgabe wurde nicht gefunden."));
    }
    Ok(())
}

pub fn update_subtask_title(conn: &Connection, id: i64, title: &str) -> AppResult<()> {
    let title = clean_title(title)?;
    touch_sub(conn, "UPDATE subtasks SET title = ?1 WHERE id = ?2", &[&title, &id])
}

pub fn set_subtask_done(conn: &Connection, id: i64, done: bool) -> AppResult<()> {
    touch_sub(conn, "UPDATE subtasks SET done = ?1 WHERE id = ?2", &[&done, &id])
}

pub fn delete_subtask(conn: &Connection, id: i64) -> AppResult<()> {
    touch_sub(conn, "DELETE FROM subtasks WHERE id = ?1", &[&id])
}

pub fn reorder_subtasks(conn: &mut Connection, task_id: i64, ids: &[i64]) -> AppResult<()> {
    let tx = conn.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE subtasks SET position = ?1 WHERE id = ?2 AND task_id = ?3",
            params![i as i64, id, task_id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Routinen
// ---------------------------------------------------------------------------

/// Alle (nicht gelöschten) Routinen.
pub fn list_templates(conn: &Connection) -> AppResult<Vec<Template>> {
    load_templates(conn, false)
}

/// Auch gelöschte Vorlagen – für Statistik und Erkenntnisse (ihr Verlauf bleibt).
pub fn list_template_history(conn: &Connection) -> AppResult<Vec<Template>> {
    load_templates(conn, true)
}

fn load_templates(conn: &Connection, include_deleted: bool) -> AppResult<Vec<Template>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, notes, category_id, active, position, difficulty, duration_min, deleted_at IS NOT NULL, weekdays
         FROM daily_templates WHERE ?1 OR deleted_at IS NULL ORDER BY position, id",
    )?;
    let mut templates: Vec<Template> = stmt
        .query_map([include_deleted], |r| {
            Ok(Template {
                id: r.get(0)?,
                title: r.get(1)?,
                notes: r.get(2)?,
                category_id: r.get(3)?,
                active: r.get(4)?,
                position: r.get(5)?,
                subtasks: Vec::new(),
                difficulty: r.get(6)?,
                duration_min: r.get(7)?,
                deleted: r.get(8)?,
                weekdays: r.get(9)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut stmt = conn.prepare_cached(
        "SELECT id, template_id, title, position FROM template_subtasks ORDER BY position, id",
    )?;
    let mut subs: HashMap<i64, Vec<TemplateSubtask>> = HashMap::new();
    for s in stmt.query_map([], |r| {
        Ok(TemplateSubtask {
            id: r.get(0)?,
            template_id: r.get(1)?,
            title: r.get(2)?,
            position: r.get(3)?,
        })
    })? {
        let s = s?;
        subs.entry(s.template_id).or_default().push(s);
    }
    for t in &mut templates {
        t.subtasks = subs.remove(&t.id).unwrap_or_default();
    }
    Ok(templates)
}

fn get_template(conn: &Connection, id: i64) -> AppResult<Template> {
    list_templates(conn)?
        .into_iter()
        .find(|t| t.id == id)
        .ok_or_else(|| AppError::msg("Die Routine wurde nicht gefunden."))
}

/// Legt eine neue Vorlage an und erzeugt sofort die Aufgabe für heute.
pub fn create_template(
    conn: &mut Connection,
    title: &str,
    category_id: Option<i64>,
    today: &str,
) -> AppResult<Template> {
    let title = clean_title(title)?;
    check_date(today)?;
    check_category(conn, category_id)?;
    let tx = conn.transaction()?;
    let pos: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM daily_templates",
        [],
        |r| r.get(0),
    )?;
    let now = now();
    tx.execute(
        "INSERT INTO daily_templates (title, category_id, position, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)",
        params![title, category_id, pos, now],
    )?;
    let id = tx.last_insert_rowid();
    generate_for_date(&tx, today, Some(id))?;
    let t = get_template(&tx, id)?;
    tx.commit()?;
    Ok(t)
}

fn touch_template(conn: &Connection, sql: &str, p: &[&dyn ToSql]) -> AppResult<()> {
    if conn.execute(sql, p)? == 0 {
        return Err(AppError::msg("Die Routine wurde nicht gefunden."));
    }
    Ok(())
}

// Änderungen an Vorlagen wirken sich nur auf künftig erzeugte Aufgaben aus.
// Bereits existierende Tagesaufgaben bleiben unangetastet.

pub fn update_template_title(conn: &Connection, id: i64, title: &str) -> AppResult<()> {
    let title = clean_title(title)?;
    touch_template(
        conn,
        "UPDATE daily_templates SET title = ?1, updated_at = ?2 WHERE id = ?3",
        &[&title, &now(), &id],
    )
}

pub fn update_template_notes(conn: &Connection, id: i64, notes: &str) -> AppResult<()> {
    touch_template(
        conn,
        "UPDATE daily_templates SET notes = ?1, updated_at = ?2 WHERE id = ?3",
        &[&notes, &now(), &id],
    )
}

pub fn set_template_category(conn: &Connection, id: i64, category_id: Option<i64>) -> AppResult<()> {
    check_category(conn, category_id)?;
    touch_template(
        conn,
        "UPDATE daily_templates SET category_id = ?1, updated_at = ?2 WHERE id = ?3",
        &[&category_id, &now(), &id],
    )
}

/// Aktiviert/deaktiviert eine Vorlage. Beim Aktivieren wird – falls heute noch
/// keine Instanz erzeugt wurde – sofort die heutige Aufgabe angelegt.
pub fn set_template_active(conn: &mut Connection, id: i64, active: bool, today: &str) -> AppResult<()> {
    check_date(today)?;
    let tx = conn.transaction()?;
    touch_template(
        &tx,
        "UPDATE daily_templates SET active = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&active, &now(), &id],
    )?;
    if active {
        generate_for_date(&tx, today, Some(id))?;
    }
    tx.commit()?;
    Ok(())
}

/// An welchen Wochentagen die Routine erstellt wird (Bit 0 = Montag … Bit 6 = Sonntag).
/// Gilt wie jede Änderung an einer Vorlage ab morgen – die heutige Aufgabe bleibt, wie sie ist.
pub fn set_template_weekdays(conn: &Connection, id: i64, weekdays: i64) -> AppResult<()> {
    if !(1..=127).contains(&weekdays) {
        return Err(AppError::msg("Wähle mindestens einen Wochentag."));
    }
    touch_template(
        conn,
        "UPDATE daily_templates SET weekdays = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        &[&weekdays, &now(), &id],
    )
}

pub fn set_template_difficulty(conn: &Connection, id: i64, difficulty: Option<i64>) -> AppResult<()> {
    check_effort(difficulty, None)?;
    touch_template(
        conn,
        "UPDATE daily_templates SET difficulty = ?1, updated_at = ?2 WHERE id = ?3",
        &[&difficulty, &now(), &id],
    )
}

pub fn set_template_duration(conn: &Connection, id: i64, duration_min: Option<i64>) -> AppResult<()> {
    check_effort(None, duration_min)?;
    touch_template(
        conn,
        "UPDATE daily_templates SET duration_min = ?1, updated_at = ?2 WHERE id = ?3",
        &[&duration_min, &now(), &id],
    )
}

/// Löscht eine Vorlage: Ab jetzt wird sie nicht mehr erzeugt und taucht nicht
/// mehr in der Liste auf. Bereits erzeugte Tagesaufgaben bleiben bestehen. Gibt
/// es schon Verlauf, bleibt sie (als gelöscht markiert) für die Statistik erhalten.
pub fn delete_template(conn: &Connection, id: i64) -> AppResult<()> {
    touch_template(
        conn,
        "UPDATE daily_templates SET deleted_at = ?1, active = 0, updated_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
        &[&now(), &id],
    )?;
    purge_unused_templates(conn)
}

/// Entfernt gelöschte Vorlagen endgültig, sobald nichts mehr auf sie verweist.
fn purge_unused_templates(conn: &Connection) -> AppResult<()> {
    conn.execute(
        "DELETE FROM daily_templates WHERE deleted_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.template_id = daily_templates.id)
           AND NOT EXISTS (SELECT 1 FROM missed_dailies m WHERE m.template_id = daily_templates.id)",
        [],
    )?;
    Ok(())
}

/// Einmalig (Migration): Routinen und verpasste Einträge, deren Vorlage
/// früher endgültig gelöscht wurde, werden über den Namen wieder einer Vorlage
/// zugeordnet – einer bestehenden gleichnamigen oder einer neuen, als gelöscht
/// markierten. So erscheint ihr Verlauf wieder in der Statistik.
pub fn recover_orphan_dailies(conn: &Connection) -> AppResult<()> {
    let key = |t: &str| t.trim().to_lowercase();
    let mut by_title: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare_cached("SELECT id, title FROM daily_templates ORDER BY id")?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))? {
            let (id, title) = row?;
            by_title.entry(key(&title)).or_insert(id);
        }
    }
    // (Quelle, id, Titel, Kategorie) – neueste zuerst, damit eine neue Vorlage deren Titel bekommt
    let mut orphans: Vec<(bool, i64, String, Option<i64>)> = Vec::new();
    {
        let mut stmt = conn.prepare_cached(
            "SELECT 1, id, title, category_id, date FROM tasks WHERE kind = 'daily' AND template_id IS NULL
             UNION ALL
             SELECT 0, id, title, category_id, date FROM missed_dailies WHERE template_id IS NULL
             ORDER BY 5 DESC",
        )?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, bool>(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))? {
            orphans.push(row?);
        }
    }
    let now = now();
    for (is_task, id, title, category_id) in orphans {
        let k = key(&title);
        if k.is_empty() {
            continue;
        }
        let tpl = match by_title.get(&k) {
            Some(&t) => t,
            None => {
                conn.execute(
                    "INSERT INTO daily_templates (title, category_id, active, position, created_at, updated_at, deleted_at)
                     VALUES (?1, ?2, 0, (SELECT COALESCE(MAX(position), -1) + 1 FROM daily_templates), ?3, ?3, ?3)",
                    params![title.trim(), category_id, now],
                )?;
                let t = conn.last_insert_rowid();
                by_title.insert(k, t);
                t
            }
        };
        if is_task {
            // höchstens eine Instanz je Vorlage und Tag – Doppelte bleiben ohne Zuordnung
            conn.execute("UPDATE OR IGNORE tasks SET template_id = ?1 WHERE id = ?2", params![tpl, id])?;
        } else {
            conn.execute("UPDATE missed_dailies SET template_id = ?1 WHERE id = ?2", params![tpl, id])?;
        }
    }
    Ok(())
}

pub fn reorder_templates(conn: &mut Connection, ids: &[i64]) -> AppResult<()> {
    let tx = conn.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE daily_templates SET position = ?1 WHERE id = ?2",
            params![i as i64, id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn add_template_subtask(conn: &Connection, template_id: i64, title: &str) -> AppResult<TemplateSubtask> {
    let title = clean_title(title)?;
    get_template(conn, template_id)?;
    let pos: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM template_subtasks WHERE template_id = ?1",
        [template_id],
        |r| r.get(0),
    )?;
    conn.execute(
        "INSERT INTO template_subtasks (template_id, title, position) VALUES (?1, ?2, ?3)",
        params![template_id, title, pos],
    )?;
    Ok(TemplateSubtask {
        id: conn.last_insert_rowid(),
        template_id,
        title,
        position: pos,
    })
}

pub fn update_template_subtask(conn: &Connection, id: i64, title: &str) -> AppResult<()> {
    let title = clean_title(title)?;
    touch_sub(conn, "UPDATE template_subtasks SET title = ?1 WHERE id = ?2", &[&title, &id])
}

pub fn delete_template_subtask(conn: &Connection, id: i64) -> AppResult<()> {
    touch_sub(conn, "DELETE FROM template_subtasks WHERE id = ?1", &[&id])
}

pub fn reorder_template_subtasks(conn: &mut Connection, template_id: i64, ids: &[i64]) -> AppResult<()> {
    let tx = conn.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE template_subtasks SET position = ?1 WHERE id = ?2 AND template_id = ?3",
            params![i as i64, id, template_id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Bit des Wochentags in der Wochentags-Maske einer Vorlage (Bit 0 = Montag … Bit 6 = Sonntag).
fn weekday_bit(date: &str) -> AppResult<i64> {
    use chrono::Datelike;
    let d = NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| AppError::msg("Ungültiges Datum."))?;
    Ok(1 << d.weekday().num_days_from_monday())
}

/// Erzeugt für `date` je aktiver Vorlage, die an diesem Wochentag dran ist, genau
/// eine Instanz – außer es wurde für diese Vorlage an diesem Tag bereits eine
/// erzeugt (auch wenn sie inzwischen gelöscht wurde). Neue Routinen werden
/// oben in die Tagesliste eingefügt.
fn generate_for_date(conn: &Connection, date: &str, only: Option<i64>) -> AppResult<usize> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, notes, category_id, difficulty, duration_min FROM daily_templates
         WHERE active = 1 AND deleted_at IS NULL AND (?2 IS NULL OR id = ?2)
           AND (weekdays & ?3) != 0
           AND id NOT IN (SELECT template_id FROM daily_generations WHERE date = ?1)
         ORDER BY position, id",
    )?;
    type Tpl = (i64, String, String, Option<i64>, Option<i64>, Option<i64>);
    let templates: Vec<Tpl> = stmt
        .query_map(params![date, only, weekday_bit(date)?], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
        })?
        .collect::<Result<_, _>>()?;
    if templates.is_empty() {
        return Ok(0);
    }
    // Routinen stehen standardmäßig unten in der Tagesliste.
    let first_pos = next_position(conn, Some(date))?;
    let now = now();
    let mut created = 0;
    for (i, (tid, title, notes, cat, difficulty, duration)) in templates.iter().enumerate() {
        let pos = first_pos + i as i64;
        let inserted = conn.execute(
            "INSERT OR IGNORE INTO tasks (title, notes, category_id, date, position, kind, template_id,
                                          difficulty, duration_min, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'daily', ?6, ?7, ?8, ?9, ?9)",
            params![title, notes, cat, date, pos, tid, difficulty, duration, now],
        )?;
        if inserted == 1 {
            let task_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO subtasks (task_id, title, position)
                 SELECT ?1, title, position FROM template_subtasks WHERE template_id = ?2",
                params![task_id, tid],
            )?;
            created += 1;
        }
        conn.execute(
            "INSERT OR IGNORE INTO daily_generations (template_id, date) VALUES (?1, ?2)",
            params![tid, date],
        )?;
    }
    Ok(created)
}

/// Räumt unerledigte Routinen vergangener Tage ab (idempotent):
/// * Für die Statistik wird festgehalten, dass sie verpasst wurden.
/// * Ohne gemessene Zeit werden sie gelöscht, mit gemessener Zeit nur
///   ausgeblendet (`missed_at`) – die Arbeitszeit bleibt so in der Statistik.
/// * Eine Routine **in Arbeit** bleibt bestehen (z. B. Zeit läuft über
///   Mitternacht), bis sie abgehakt oder nicht mehr in Arbeit ist.
///
/// Bewusst übersprungene Routinen sind nicht „verpasst“ – sie bleiben als solche erhalten.
pub fn retire_past_dailies(conn: &Connection, today: &str) -> AppResult<()> {
    const PAST_OPEN: &str = "kind = 'daily' AND done = 0 AND skipped_at IS NULL AND date < ?1
        AND missed_at IS NULL AND in_progress_at IS NULL";
    conn.execute(
        &format!(
            "INSERT INTO missed_dailies (date, template_id, title, category_id)
             SELECT date, template_id, title, category_id FROM tasks WHERE {PAST_OPEN} AND deleted_at IS NULL"
        ),
        [today],
    )?;
    conn.execute(
        &format!(
            "UPDATE tasks SET missed_at = ?2 WHERE {PAST_OPEN} AND deleted_at IS NULL
               AND EXISTS (SELECT 1 FROM work_sessions w WHERE w.task_id = tasks.id)"
        ),
        params![today, now()],
    )?;
    conn.execute(&format!("DELETE FROM tasks WHERE {PAST_OPEN}"), [today])?;
    Ok(())
}

/// Bereitet den heutigen Tag vor (idempotent, beliebig oft aufrufbar):
/// 1. Unerledigte Routinen vergangener Tage werden entfernt – verpasste
///    Routinen werden nicht nachgeholt.
/// 2. Für heute wird je aktiver Vorlage genau eine Aufgabe erzeugt.
///
/// Für verpasste Tage wird nie etwas nachträglich erzeugt.
pub fn ensure_day(conn: &mut Connection, today: &str) -> AppResult<usize> {
    check_date(today)?;
    let tx = conn.transaction()?;
    retire_past_dailies(&tx, today)?;
    let created = generate_for_date(&tx, today, None)?;
    if let Some(days) = retention_days(&tx)? {
        apply_retention(&tx, today, days)?;
    }
    tx.commit()?;
    Ok(created)
}

// ---------------------------------------------------------------------------
// Kategorien
// ---------------------------------------------------------------------------

fn check_color(color: &str) -> AppResult<()> {
    if CATEGORY_COLORS.contains(&color) {
        Ok(())
    } else {
        Err(AppError::msg("Unbekannte Farbe."))
    }
}

pub fn list_categories(conn: &Connection) -> AppResult<Vec<Category>> {
    let mut stmt = conn.prepare_cached("SELECT id, name, color, position FROM categories ORDER BY position, id")?;
    let rows = stmt.query_map([], |r| {
        Ok(Category {
            id: r.get(0)?,
            name: r.get(1)?,
            color: r.get(2)?,
            position: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn create_category(conn: &Connection, name: &str, color: &str) -> AppResult<Category> {
    let name = clean_title(name)?;
    check_color(color)?;
    let pos: i64 = conn.query_row("SELECT COALESCE(MAX(position), -1) + 1 FROM categories", [], |r| r.get(0))?;
    conn.execute(
        "INSERT INTO categories (name, color, position, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![name, color, pos, now()],
    )?;
    Ok(Category {
        id: conn.last_insert_rowid(),
        name,
        color: color.to_string(),
        position: pos,
    })
}

pub fn update_category(conn: &Connection, id: i64, name: &str, color: &str) -> AppResult<()> {
    let name = clean_title(name)?;
    check_color(color)?;
    if conn.execute(
        "UPDATE categories SET name = ?1, color = ?2 WHERE id = ?3",
        params![name, color, id],
    )? == 0
    {
        return Err(AppError::msg("Die Kategorie wurde nicht gefunden."));
    }
    Ok(())
}

/// Anzahl der Aufgaben und Vorlagen, die diese Kategorie verwenden.
pub fn category_usage(conn: &Connection, id: i64) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT (SELECT COUNT(*) FROM tasks WHERE category_id = ?1 AND deleted_at IS NULL)
              + (SELECT COUNT(*) FROM daily_templates WHERE category_id = ?1)",
        [id],
        |r| r.get(0),
    )?)
}

/// Löscht eine Kategorie. Aufgaben gehen dabei nie verloren: sie werden der
/// Kategorie `reassign_to` zugeordnet oder bleiben ohne Kategorie.
pub fn delete_category(conn: &mut Connection, id: i64, reassign_to: Option<i64>) -> AppResult<()> {
    if reassign_to == Some(id) {
        return Err(AppError::msg("Bitte wähle eine andere Kategorie."));
    }
    check_category(conn, reassign_to)?;
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE tasks SET category_id = ?1 WHERE category_id = ?2",
        params![reassign_to, id],
    )?;
    tx.execute(
        "UPDATE daily_templates SET category_id = ?1 WHERE category_id = ?2",
        params![reassign_to, id],
    )?;
    if tx.execute("DELETE FROM categories WHERE id = ?1", [id])? == 0 {
        return Err(AppError::msg("Die Kategorie wurde nicht gefunden."));
    }
    tx.commit()?;
    Ok(())
}

pub fn reorder_categories(conn: &mut Connection, ids: &[i64]) -> AppResult<()> {
    let tx = conn.transaction()?;
    for (i, id) in ids.iter().enumerate() {
        tx.execute("UPDATE categories SET position = ?1 WHERE id = ?2", params![i as i64, id])?;
    }
    tx.commit()?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

pub const SORT_MODES: &[&str] = &[
    "manual", "duration_asc", "duration_desc", "difficulty_asc", "difficulty_desc", "category",
];
pub const RETENTION_OPTIONS: &[&str] = &["all", "365", "180", "90"];
pub const BACKUP_KEEP_OPTIONS: &[&str] = &["7", "14", "30", "90"];

pub fn get_setting(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    use rusqlite::OptionalExtension;
    Ok(conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0))
        .optional()?)
}

pub fn get_settings(conn: &Connection) -> AppResult<HashMap<String, String>> {
    let mut stmt = conn.prepare_cached("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    let valid = match key {
        "theme" => ["system", "light", "dark"].contains(&value),
        "accent" => ["violet", "blue", "teal", "rose", "amber", "graphite"].contains(&value),
        "sort_mode" => SORT_MODES.contains(&value),
        "history_retention" => RETENTION_OPTIONS.contains(&value),
        "backup_keep" => BACKUP_KEEP_OPTIONS.contains(&value),
        // ab welcher vollen Stunde „Tag abschließen“ angeboten wird
        "day_close_hour" => value.parse::<u8>().is_ok_and(|h| h <= 23),
        _ => false,
    };
    if !valid {
        return Err(AppError::msg("Ungültige Einstellung."));
    }
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

#[cfg(test)]
pub fn task_exists_including_deleted(conn: &Connection, id: i64) -> AppResult<bool> {
    use rusqlite::OptionalExtension;
    Ok(conn
        .query_row("SELECT 1 FROM tasks WHERE id = ?1", [id], |_| Ok(()))
        .optional()?
        .is_some())
}

// ---------------------------------------------------------------------------
// Verlauf aufbewahren (Datensparsamkeit)
// ---------------------------------------------------------------------------

/// Eingestellte Aufbewahrungsdauer des Verlaufs in Tagen (`None` = für immer).
pub fn retention_days(conn: &Connection) -> AppResult<Option<i64>> {
    Ok(get_setting(conn, "history_retention")?.and_then(|v| v.parse().ok()))
}

fn retention_cutoff(today: &str, days: i64) -> AppResult<String> {
    let d = NaiveDate::parse_from_str(today, "%Y-%m-%d")
        .map_err(|_| AppError::msg("Ungültiges Datum."))?;
    Ok((d - chrono::Duration::days(days)).format("%Y-%m-%d").to_string())
}

/// Abgeschlossen = erledigt, übersprungen oder (ausgeblendet) verpasst.
const FINISHED: &str = "(done = 1 OR skipped_at IS NOT NULL OR missed_at IS NOT NULL)";

/// Wie viele Einträge würden bei dieser Aufbewahrungsdauer gelöscht?
/// Gelöscht wird nur Vergangenes, das erledigt oder übersprungen ist (offene Aufgaben nie).
pub fn retention_preview(conn: &Connection, today: &str, days: i64) -> AppResult<i64> {
    let cutoff = retention_cutoff(today, days)?;
    Ok(conn.query_row(
        &format!("SELECT (SELECT COUNT(*) FROM day_notes WHERE date < ?1)
              + (SELECT COUNT(*) FROM tasks WHERE {FINISHED} AND
                   COALESCE(date, date(done_at, 'localtime')) < ?1)
              + (SELECT COUNT(*) FROM missed_dailies WHERE date < ?1)"),
        [&cutoff],
        |r| r.get(0),
    )?)
}

/// Löscht erledigte und übersprungene Aufgaben, Statistik-Einträge und
/// Tagesnotizen, die älter als `days` Tage sind. Offene Aufgaben bleiben immer
/// erhalten, Notizen für zukünftige Tage ebenso.
pub fn apply_retention(conn: &Connection, today: &str, days: i64) -> AppResult<usize> {
    let cutoff = retention_cutoff(today, days)?;
    let mut n = conn.execute(
        &format!("DELETE FROM tasks WHERE {FINISHED} AND COALESCE(date, date(done_at, 'localtime')) < ?1"),
        [&cutoff],
    )?;
    n += conn.execute("DELETE FROM missed_dailies WHERE date < ?1", [&cutoff])?;
    n += conn.execute("DELETE FROM day_notes WHERE date < ?1", [&cutoff])?;
    conn.execute("DELETE FROM postponements WHERE from_date < ?1", [&cutoff])?;
    conn.execute("DELETE FROM daily_generations WHERE date < ?1", [&cutoff])?;
    purge_unused_templates(conn)?;
    Ok(n)
}

// ---------------------------------------------------------------------------
// Statistiken
// ---------------------------------------------------------------------------

/// Geschätzte Minuten der erledigten Aufgaben je Tag (nur Tage mit Schätzungen)
/// – Grundlage für „Wie viel schaffst du an einem Tag?“.
pub fn done_minutes(conn: &Connection, from: &str, to: &str) -> AppResult<Vec<DayMinutes>> {
    check_date(from)?;
    check_date(to)?;
    let mut stmt = conn.prepare_cached(
        "SELECT date, SUM(duration_min) FROM tasks
         WHERE done = 1 AND deleted_at IS NULL AND duration_min IS NOT NULL AND date BETWEEN ?1 AND ?2
         GROUP BY date ORDER BY date",
    )?;
    let rows = stmt.query_map([from, to], |r| Ok(DayMinutes { date: r.get(0)?, minutes: r.get(1)? }))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Serien einer Routine über ihre geplanten Tage (Wochentage, Pausen zählen nicht):
/// aktuelle Serie und Rekord. Ein heute noch offener Tag unterbricht die Serie nicht.
fn planned_streaks(
    planned: &std::collections::BTreeSet<NaiveDate>,
    done: &std::collections::BTreeSet<NaiveDate>,
    today: NaiveDate,
) -> (i64, i64) {
    let days: Vec<NaiveDate> = planned.iter().chain(done.iter()).copied().filter(|d| *d <= today).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    let mut current = 0;
    for (i, d) in days.iter().rev().enumerate() {
        if done.contains(d) {
            current += 1;
        } else if i == 0 && *d == today {
            continue;
        } else {
            break;
        }
    }
    let (mut best, mut run) = (0, 0);
    for d in &days {
        if done.contains(d) {
            run += 1;
            best = best.max(run);
        } else {
            run = 0;
        }
    }
    (current, best.max(current))
}

/// Alle Kennzahlen für die Statistik-Seite. `from` begrenzt die
/// Zeitraum-abhängigen Werte (Kategorien, Uhrzeiten, …); `days` enthält
/// immer die gesamte Zeit (für Serien und Verlauf).
pub fn stats(conn: &Connection, today: &str, from: Option<&str>) -> AppResult<Stats> {
    check_date(today)?;
    if let Some(f) = from {
        check_date(f)?;
    }
    let from = from.unwrap_or("0000-01-01");
    let horizon = {
        let d = NaiveDate::parse_from_str(today, "%Y-%m-%d").unwrap();
        (d + chrono::Duration::days(14)).format("%Y-%m-%d").to_string()
    };

    // Tage
    let mut days: std::collections::BTreeMap<String, DayStat> = std::collections::BTreeMap::new();
    let mut stmt = conn.prepare_cached(
        "SELECT date, COUNT(*), COALESCE(SUM(done), 0),
                COALESCE(SUM(kind = 'daily'), 0), COALESCE(SUM(kind = 'daily' AND done = 1), 0),
                COALESCE(SUM(duration_min), 0), COALESCE(SUM(CASE WHEN done = 1 THEN duration_min END), 0),
                COALESCE(SUM(skipped_at IS NOT NULL), 0), COALESCE(SUM(kind = 'daily' AND skipped_at IS NOT NULL), 0)
         FROM tasks WHERE deleted_at IS NULL AND missed_at IS NULL AND date IS NOT NULL AND date <= ?1
         GROUP BY date",
    )?;
    for row in stmt.query_map([&horizon], |r| {
        Ok(DayStat {
            date: r.get(0)?,
            total: r.get(1)?,
            done: r.get(2)?,
            skipped: r.get(7)?,
            postponed: 0,
            mood: None,
            daily_total: r.get(3)?,
            daily_done: r.get(4)?,
            daily_skipped: r.get(8)?,
            missed: 0,
            minutes_planned: r.get(5)?,
            minutes_done: r.get(6)?,
        })
    })? {
        let d = row?;
        days.insert(d.date.clone(), d);
    }
    let mut stmt = conn.prepare_cached("SELECT date, COUNT(*) FROM missed_dailies GROUP BY date")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (date, n) = row?;
        days.entry(date.clone())
            .or_insert_with(|| DayStat { date, ..Default::default() })
            .missed = n;
    }
    let mut stmt = conn.prepare_cached(
        "SELECT p.from_date, COUNT(*) FROM postponements p JOIN tasks t ON t.id = p.task_id
         WHERE t.deleted_at IS NULL GROUP BY p.from_date",
    )?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (date, n) = row?;
        days.entry(date.clone())
            .or_insert_with(|| DayStat { date, ..Default::default() })
            .postponed = n;
    }
    let mut stmt = conn.prepare_cached("SELECT date, mood FROM day_notes WHERE mood IS NOT NULL AND date <= ?1")?;
    for row in stmt.query_map([today], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (date, m) = row?;
        days.entry(date.clone())
            .or_insert_with(|| DayStat { date, ..Default::default() })
            .mood = Some(m);
    }

    // Erledigt im Zeitraum: Tagesaufgaben nach Tag, allgemeine nach Erledigt-Datum
    const DONE_IN_RANGE: &str = "deleted_at IS NULL AND done = 1
        AND COALESCE(date, date(done_at, 'localtime')) BETWEEN ?1 AND ?2";

    let mut stmt = conn.prepare_cached(&format!(
        "SELECT category_id, COUNT(*), COALESCE(SUM(duration_min), 0) FROM tasks
         WHERE {DONE_IN_RANGE} GROUP BY category_id ORDER BY COUNT(*) DESC"
    ))?;
    let categories = stmt
        .query_map([from, today], |r| {
            Ok(CategoryStat { category_id: r.get(0)?, done: r.get(1)?, minutes: r.get(2)? })
        })?
        .collect::<Result<_, _>>()?;

    let mut hours = vec![0i64; 24];
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT CAST(strftime('%H', done_at, 'localtime') AS INTEGER), COUNT(*) FROM tasks
         WHERE {DONE_IN_RANGE} AND done_at IS NOT NULL GROUP BY 1"
    ))?;
    for row in stmt.query_map([from, today], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (h, n) = row?;
        if (0..24).contains(&h) {
            hours[h as usize] = n;
        }
    }

    let mut difficulty = vec![0i64; 5];
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT difficulty, COUNT(*) FROM tasks WHERE {DONE_IN_RANGE} AND difficulty IS NOT NULL GROUP BY 1"
    ))?;
    for row in stmt.query_map([from, today], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (d, n) = row?;
        if (1..=5).contains(&d) {
            difficulty[(d - 1) as usize] = n;
        }
    }

    let general_done: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM tasks WHERE {DONE_IN_RANGE} AND date IS NULL"),
        [from, today],
        |r| r.get(0),
    )?;
    let subtasks_done: i64 = conn.query_row(
        &format!(
            "SELECT COUNT(*) FROM subtasks s JOIN tasks t ON t.id = s.task_id
             WHERE s.done = 1 AND t.deleted_at IS NULL
               AND COALESCE(t.date, date(t.done_at, 'localtime'), date(t.updated_at, 'localtime')) BETWEEN ?1 AND ?2"
        ),
        [from, today],
        |r| r.get(0),
    )?;
    // Übersprungen im Zeitraum (immer einem Tag zugeordnet)
    const SKIPPED_IN_RANGE: &str = "deleted_at IS NULL AND skipped_at IS NOT NULL AND date BETWEEN ?1 AND ?2";
    let mut skip_reasons = vec![0i64; SKIP_REASONS.len() + 1];
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT skip_reason, COUNT(*) FROM tasks WHERE {SKIPPED_IN_RANGE} GROUP BY 1"
    ))?;
    for row in stmt.query_map([from, today], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, i64>(1)?)))? {
        let (reason, n) = row?;
        let i = reason
            .and_then(|r| SKIP_REASONS.iter().position(|x| *x == r))
            .unwrap_or(SKIP_REASONS.len());
        skip_reasons[i] += n;
    }
    // Alles, was im Zeitraum für einen Tag geplant war: Tagesaufgaben + Verschiebungen
    const PLANNED: &str = "WITH planned AS (
            SELECT category_id AS cat, title, skipped_at IS NOT NULL AS sk, 0 AS pp
            FROM tasks WHERE deleted_at IS NULL AND missed_at IS NULL AND date BETWEEN ?1 AND ?2
            UNION ALL
            SELECT t.category_id, t.title, 0, 1
            FROM postponements p JOIN tasks t ON t.id = p.task_id
            WHERE t.deleted_at IS NULL AND p.from_date BETWEEN ?1 AND ?2)";
    // je Kategorie: übersprungen + verschoben / eingeplant
    let mut stmt = conn.prepare_cached(&format!(
        "{PLANNED} SELECT cat, SUM(sk), SUM(pp), COUNT(*) FROM planned
         GROUP BY cat HAVING SUM(sk) + SUM(pp) > 0 ORDER BY SUM(sk) + SUM(pp) DESC"
    ))?;
    let skipped_categories = stmt
        .query_map([from, today], |r| {
            Ok(SkipGroup { category_id: r.get(0)?, title: String::new(), skipped: r.get(1)?, postponed: r.get(2)?, total: r.get(3)? })
        })?
        .collect::<Result<_, _>>()?;
    // am häufigsten übersprungen/verschoben (gleicher Titel = gleiche Aufgabe).
    // Gruppiert wird in Rust: SQLites lower() kennt keine Umlaute („Übung“ = „übung“).
    let mut stmt = conn.prepare_cached(&format!("{PLANNED} SELECT title, sk, pp, cat FROM planned"))?;
    let mut groups: HashMap<String, SkipGroup> = HashMap::new();
    for row in stmt.query_map([from, today], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, Option<i64>>(3)?))
    })? {
        let (title, sk, pp, cat) = row?;
        let title = title.trim().to_string();
        let g = groups.entry(title.to_lowercase()).or_insert_with(|| SkipGroup {
            category_id: None, title: title.clone(), skipped: 0, postponed: 0, total: 0,
        });
        if title < g.title {
            g.title = title;
        }
        g.skipped += sk;
        g.postponed += pp;
        g.total += 1;
        g.category_id = g.category_id.max(cat);
    }
    let mut skipped_titles: Vec<SkipGroup> = groups.into_values().filter(|g| g.skipped + g.postponed > 0).collect();
    skipped_titles.sort_by(|a, b| {
        (b.skipped + b.postponed).cmp(&(a.skipped + a.postponed)).then(b.total.cmp(&a.total)).then(a.title.cmp(&b.title))
    });
    skipped_titles.truncate(5);
    let (postponed_total, postponed_later_done, postponed_to_general): (i64, i64, i64) = conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(t.done), 0), COALESCE(SUM(p.to_date IS NULL), 0)
         FROM postponements p JOIN tasks t ON t.id = p.task_id
         WHERE t.deleted_at IS NULL AND p.from_date BETWEEN ?1 AND ?2",
        [from, today],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;

    let general_open: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND date IS NULL AND done = 0",
        [],
        |r| r.get(0),
    )?;
    let overdue_open: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND kind = 'manual' AND done = 0
           AND skipped_at IS NULL AND date IS NOT NULL AND date < ?1",
        [today],
        |r| r.get(0),
    )?;

    // Routinen: Quote im Zeitraum + Serien (gesamt)
    let today_d = NaiveDate::parse_from_str(today, "%Y-%m-%d").unwrap();
    let mut templates = Vec::new();
    let mut active_templates = 0;
    for t in list_template_history(conn)? {
        if t.active && !t.deleted {
            active_templates += 1;
        }
        let mut stmt = conn.prepare_cached(
            "SELECT date FROM tasks WHERE template_id = ?1 AND done = 1 AND deleted_at IS NULL",
        )?;
        let done_dates: std::collections::BTreeSet<NaiveDate> = stmt
            .query_map([t.id], |r| r.get::<_, String>(0))?
            .filter_map(|d| d.ok().and_then(|d| NaiveDate::parse_from_str(&d, "%Y-%m-%d").ok()))
            .collect();
        // geplante Tage = Tage mit einer Instanz (erledigt, offen, übersprungen) oder einer verpassten
        let mut stmt = conn.prepare_cached(
            "SELECT date FROM tasks WHERE template_id = ?1 AND deleted_at IS NULL AND date IS NOT NULL
             UNION SELECT date FROM missed_dailies WHERE template_id = ?1",
        )?;
        let planned_dates: std::collections::BTreeSet<NaiveDate> = stmt
            .query_map([t.id], |r| r.get::<_, String>(0))?
            .filter_map(|d| d.ok().and_then(|d| NaiveDate::parse_from_str(&d, "%Y-%m-%d").ok()))
            .collect();
        let (current_streak, best_streak) = planned_streaks(&planned_dates, &done_dates, today_d);
        let done = done_dates
            .iter()
            .filter(|d| {
                let s = d.format("%Y-%m-%d").to_string();
                s.as_str() >= from && s.as_str() <= today
            })
            .count() as i64;
        let missed: i64 = conn.query_row(
            "SELECT COUNT(*) FROM missed_dailies WHERE template_id = ?1 AND date BETWEEN ?2 AND ?3",
            params![t.id, from, today],
            |r| r.get(0),
        )?;
        let skipped: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tasks WHERE template_id = ?1 AND skipped_at IS NOT NULL
               AND deleted_at IS NULL AND date BETWEEN ?2 AND ?3",
            params![t.id, from, today],
            |r| r.get(0),
        )?;
        // gelöschte Vorlagen nur, wenn sie im Zeitraum Verlauf haben
        if t.deleted && done + missed + skipped == 0 {
            continue;
        }
        templates.push(TemplateStat {
            template_id: t.id,
            title: t.title,
            active: t.active,
            deleted: t.deleted,
            done,
            missed,
            skipped,
            current_streak,
            best_streak,
        });
    }

    Ok(Stats {
        today: today.to_string(),
        first_use: get_setting(conn, "first_use")?.unwrap_or_else(|| today.to_string()),
        days: days.into_values().collect(),
        categories,
        templates,
        hours,
        difficulty,
        general_done,
        subtasks_done,
        skip_reasons,
        skipped_categories,
        skipped_titles,
        postponed_total,
        postponed_later_done,
        postponed_to_general,
        general_open,
        overdue_open,
        active_templates,
    })
}

/// Arbeitssitzungen in lokaler Zeit. `filter` ist ein SQL-Ausdruck über `w`
/// (nur feste Strings, Werte über Parameter ab `?2` – `?1` ist „jetzt“ für laufende Sitzungen).
fn load_work(conn: &Connection, filter: &str, p: &[&dyn ToSql]) -> AppResult<Vec<FactWork>> {
    let now = now();
    let params: Vec<&dyn ToSql> = std::iter::once(&now as &dyn ToSql).chain(p.iter().copied()).collect();
    let mut stmt = conn.prepare_cached(&format!(
        "SELECT w.task_id,
                strftime('%Y-%m-%dT%H:%M:%S', w.started_at, 'localtime'),
                strftime('%Y-%m-%dT%H:%M:%S', w.ended_at, 'localtime'),
                CASE WHEN w.manual_sec IS NOT NULL THEN w.manual_sec
                     ELSE CAST(ROUND((julianday(COALESCE(w.ended_at, ?1)) - julianday(w.started_at)) * 86400) AS INTEGER) END,
                w.manual_sec IS NOT NULL,
                CASE WHEN w.manual_sec IS NOT NULL THEN COALESCE(w.day, date(w.started_at, 'localtime')) END
         FROM work_sessions w JOIN tasks t ON t.id = w.task_id
         WHERE t.deleted_at IS NULL AND ({filter}) ORDER BY w.started_at, w.id"
    ))?;
    let rows = stmt.query_map(params.as_slice(), |r| {
        Ok(FactWork {
            task_id: r.get(0)?,
            start: r.get(1)?,
            end: r.get(2)?,
            seconds: r.get(3)?,
            manual: r.get(4)?,
            day: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Alle Arbeitssitzungen der Aufgaben, die an `date` Zeit haben (gemessen –
/// auch über Mitternacht oder gerade laufend – oder nachgetragen). Die ganze
/// Aufgabe wird geliefert, damit Korrekturen richtig auf die Tage verteilt
/// werden können; die Aufteilung selbst rechnet die Oberfläche.
pub fn work_for_day(conn: &Connection, date: &str) -> AppResult<Vec<FactWork>> {
    check_date(date)?;
    load_work(
        conn,
        "w.task_id IN (SELECT x.task_id FROM work_sessions x WHERE
            (x.manual_sec IS NULL AND date(x.started_at, 'localtime') <= ?2
               AND date(COALESCE(x.ended_at, ?1), 'localtime') >= ?2)
            OR (x.manual_sec IS NOT NULL AND COALESCE(x.day, date(x.started_at, 'localtime')) = ?2))",
        &[&date],
    )
}

/// Rohdaten für die Erkenntnisse. Es wird nichts zusätzlich gespeichert – nur
/// gelesen, was ohnehin in den Aufgaben steht. Die Auswertung passiert lokal
/// in der Oberfläche.
pub fn insight_data(conn: &Connection, today: &str) -> AppResult<InsightData> {
    check_date(today)?;
    let mut stmt = conn.prepare_cached(
        "SELECT t.id, t.date, t.kind = 'daily', t.done,
                strftime('%Y-%m-%d %H:%M', t.done_at, 'localtime'),
                COALESCE(date(t.created_at, 'localtime'), t.date, ?1),
                t.difficulty, t.duration_min, t.category_id, t.template_id, t.title,
                (SELECT COUNT(*) FROM subtasks s WHERE s.task_id = t.id),
                (SELECT COALESCE(SUM(s.done), 0) FROM subtasks s WHERE s.task_id = t.id),
                t.notes <> '',
                t.skipped_at IS NOT NULL,
                strftime('%Y-%m-%d %H:%M', t.skipped_at, 'localtime'),
                t.skip_reason,
                t.missed_at IS NOT NULL
         FROM tasks t WHERE t.deleted_at IS NULL",
    )?;
    let tasks = stmt
        .query_map([today], |r| {
            Ok(FactTask {
                id: r.get(0)?,
                date: r.get(1)?,
                daily: r.get(2)?,
                done: r.get(3)?,
                done_at: r.get(4)?,
                created: r.get(5)?,
                difficulty: r.get(6)?,
                duration: r.get(7)?,
                category_id: r.get(8)?,
                template_id: r.get(9)?,
                title: r.get(10)?,
                subtasks: r.get(11)?,
                subtasks_done: r.get(12)?,
                notes: r.get(13)?,
                skipped: r.get(14)?,
                skipped_at: r.get(15)?,
                skip_reason: r.get(16)?,
                missed: r.get(17)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut stmt = conn.prepare_cached("SELECT date, template_id FROM missed_dailies")?;
    let missed = stmt
        .query_map([], |r| Ok(FactMissed { date: r.get(0)?, template_id: r.get(1)? }))?
        .collect::<Result<_, _>>()?;
    let mut stmt = conn.prepare_cached(
        "SELECT p.task_id, p.from_date, p.to_date, t.title, t.category_id, t.difficulty, t.duration_min,
                COALESCE(date(t.created_at, 'localtime'), p.from_date), t.done
         FROM postponements p JOIN tasks t ON t.id = p.task_id
         WHERE t.deleted_at IS NULL ORDER BY p.from_date",
    )?;
    let postponed = stmt
        .query_map([], |r| {
            Ok(FactPostponed {
                task_id: r.get(0)?,
                from: r.get(1)?,
                to: r.get(2)?,
                title: r.get(3)?,
                category_id: r.get(4)?,
                difficulty: r.get(5)?,
                duration: r.get(6)?,
                created: r.get(7)?,
                done: r.get(8)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    // Nur die Stimmung – der Notiztext wird nie ausgewertet.
    let mut stmt = conn.prepare_cached("SELECT date, mood FROM day_notes WHERE mood IS NOT NULL AND date <= ?1 ORDER BY date")?;
    let moods = stmt
        .query_map([today], |r| Ok(FactMood { date: r.get(0)?, mood: r.get(1)? }))?
        .collect::<Result<_, _>>()?;
    let work = load_work(conn, "1", &[])?;
    Ok(InsightData {
        today: today.to_string(),
        first_use: get_setting(conn, "first_use")?.unwrap_or_else(|| today.to_string()),
        tasks,
        missed,
        postponed,
        moods,
        work,
    })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    const MON: &str = "2026-11-16";
    const TUE: &str = "2026-11-17";
    const WED: &str = "2026-11-18";
    const THU: &str = "2026-11-19";

    fn conn() -> Connection {
        db::open_in_memory().unwrap()
    }

    fn titles(tasks: &[Task]) -> Vec<&str> {
        tasks.iter().map(|t| t.title.as_str()).collect()
    }

    #[test]
    fn seeds_default_categories_and_settings() {
        let c = conn();
        let cats = list_categories(&c).unwrap();
        assert_eq!(
            cats.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(),
            ["Schule", "Privat", "Sport", "Projekte", "Sonstiges"]
        );
        let s = get_settings(&c).unwrap();
        assert_eq!(s["theme"], "system");
        assert_eq!(s["accent"], "violet");
    }

    #[test]
    fn create_edit_and_delete_tasks() {
        let c = conn();
        let t = create_task(&c, "  Mathe lernen  ", Some(WED), None).unwrap();
        assert_eq!(t.title, "Mathe lernen");
        assert_eq!(t.kind, "manual");
        assert!(create_task(&c, "   ", Some(WED), None).is_err());
        assert!(create_task(&c, "x", Some("2026-13-40"), None).is_err());

        update_task_title(&c, t.id, "Mathe üben").unwrap();
        update_task_notes(&c, t.id, "Quadratische Funktionen!").unwrap();
        let cat = list_categories(&c).unwrap()[0].id;
        set_task_category(&c, t.id, Some(cat)).unwrap();
        set_task_done(&c, t.id, true).unwrap();
        let t2 = get_task(&c, t.id).unwrap();
        assert_eq!(t2.title, "Mathe üben");
        assert_eq!(t2.notes, "Quadratische Funktionen!");
        assert_eq!(t2.category_id, Some(cat));
        assert!(t2.done);

        delete_task(&c, t.id).unwrap();
        assert!(list_day(&c, WED).unwrap().is_empty());
        restore_task(&c, t.id).unwrap();
        assert_eq!(list_day(&c, WED).unwrap().len(), 1);
        delete_task(&c, t.id).unwrap();
        assert_eq!(purge_deleted(&c).unwrap(), 1);
        assert!(!task_exists_including_deleted(&c, t.id).unwrap());
    }

    #[test]
    fn subtasks_crud_and_order() {
        let mut c = conn();
        let t = create_task(&c, "Mathe lernen", Some(WED), None).unwrap();
        let a = add_subtask(&c, t.id, "Kapitel 4 wiederholen").unwrap();
        let b = add_subtask(&c, t.id, "Aufgaben 1–10").unwrap();
        let d = add_subtask(&c, t.id, "Formeln").unwrap();
        set_subtask_done(&c, b.id, true).unwrap();
        update_subtask_title(&c, d.id, "Formeln auswendig lernen").unwrap();
        reorder_subtasks(&mut c, t.id, &[d.id, a.id, b.id]).unwrap();
        let subs = get_task(&c, t.id).unwrap().subtasks;
        assert_eq!(
            subs.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(),
            ["Formeln auswendig lernen", "Kapitel 4 wiederholen", "Aufgaben 1–10"]
        );
        assert!(subs[2].done && !subs[0].done);
        delete_subtask(&c, a.id).unwrap();
        assert_eq!(get_task(&c, t.id).unwrap().subtasks.len(), 2);
    }

    #[test]
    fn move_keeps_everything_and_creates_no_copy() {
        let c = conn();
        let cat = list_categories(&c).unwrap()[1].id;
        let t = create_task(&c, "Fahrrad", Some(WED), Some(cat)).unwrap();
        update_task_notes(&c, t.id, "Schlauch").unwrap();
        let s = add_subtask(&c, t.id, "Werkzeug holen").unwrap();
        set_subtask_done(&c, s.id, true).unwrap();
        set_task_done(&c, t.id, true).unwrap();

        let moved = move_task(&c, t.id, Some(THU), WED).unwrap();
        assert_eq!(moved.id, t.id);
        assert!(list_day(&c, WED).unwrap().is_empty());
        let thu = list_day(&c, THU).unwrap();
        assert_eq!(thu.len(), 1);
        let m = &thu[0];
        assert_eq!((m.title.as_str(), m.notes.as_str(), m.category_id, m.done), ("Fahrrad", "Schlauch", Some(cat), true));
        assert_eq!(m.subtasks.len(), 1);
        assert!(m.subtasks[0].done);
        let total: i64 = c.query_row("SELECT COUNT(*) FROM tasks", [], |r| r.get(0)).unwrap();
        assert_eq!(total, 1);

        // in die allgemeinen Aufgaben und zurück
        move_task(&c, t.id, None, WED).unwrap();
        assert_eq!(list_general(&c).unwrap().len(), 1);
        assert!(list_day(&c, THU).unwrap().is_empty());
    }

    #[test]
    fn moved_task_goes_to_end_of_target_day() {
        let c = conn();
        create_task(&c, "A", Some(THU), None).unwrap();
        create_task(&c, "B", Some(THU), None).unwrap();
        let x = create_task(&c, "X", Some(WED), None).unwrap();
        move_task(&c, x.id, Some(THU), WED).unwrap();
        assert_eq!(titles(&list_day(&c, THU).unwrap()), ["A", "B", "X"]);
    }

    #[test]
    fn copy_from_general_is_independent() {
        let mut c = conn();
        let g = create_task(&c, "Fahrrad reparieren", None, None).unwrap();
        update_task_notes(&c, g.id, "Kette ölen").unwrap();
        let s = add_subtask(&c, g.id, "Flickzeug").unwrap();
        set_subtask_done(&c, s.id, true).unwrap();

        let copy = copy_task(&mut c, g.id, Some(THU)).unwrap();
        assert_ne!(copy.id, g.id);
        assert_eq!(copy.date.as_deref(), Some(THU));
        assert_eq!(copy.notes, "Kette ölen");
        assert_eq!(copy.source_task_id, Some(g.id));
        assert_eq!(copy.subtasks.len(), 1);
        assert!(!copy.subtasks[0].done, "Kopie startet unerledigt");
        assert_ne!(copy.subtasks[0].id, s.id);

        // Erledigen der Kopie lässt das Original unberührt
        set_task_done(&c, copy.id, true).unwrap();
        set_subtask_done(&c, copy.subtasks[0].id, false).unwrap();
        update_task_title(&c, copy.id, "Fahrrad Freitag").unwrap();
        let orig = get_task(&c, g.id).unwrap();
        assert!(!orig.done);
        assert_eq!(orig.title, "Fahrrad reparieren");
        assert!(orig.subtasks[0].done);
        assert_eq!(orig.planned_dates, vec![THU.to_string()]);
        assert_eq!(list_general(&c).unwrap().len(), 1);

        // Löschen der Kopie entfernt die Einplanung, nicht das Original
        delete_task(&c, copy.id).unwrap();
        assert!(get_task(&c, g.id).unwrap().planned_dates.is_empty());
        // Löschen des Originals lässt die Kopie bestehen
        restore_task(&c, copy.id).unwrap();
        delete_task(&c, g.id).unwrap();
        purge_deleted(&c).unwrap();
        let copy = get_task(&c, copy.id).unwrap();
        assert_eq!(copy.source_task_id, None);
    }

    #[test]
    fn reorder_tasks_changes_order() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        let b = create_task(&c, "B", Some(WED), None).unwrap();
        let d = create_task(&c, "C", Some(WED), None).unwrap();
        reorder_tasks(&mut c, &[d.id, a.id, b.id]).unwrap();
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["C", "A", "B"]);
    }

    #[test]
    fn daily_instances_are_independent_per_day() {
        let mut c = conn();
        create_template(&mut c, "Sport machen", None, MON).unwrap();
        let mon = list_day(&c, MON).unwrap();
        assert_eq!(mon.len(), 1);
        assert_eq!(mon[0].kind, "daily");
        set_task_done(&c, mon[0].id, true).unwrap();

        ensure_day(&mut c, TUE).unwrap();
        let tue = list_day(&c, TUE).unwrap();
        assert_eq!(tue.len(), 1);
        assert!(!tue[0].done, "Dienstag bleibt unerledigt");
        assert!(list_day(&c, MON).unwrap()[0].done, "Montag bleibt erledigt");
    }

    #[test]
    fn postpone_count_counts_each_day_once() {
        let c = conn();
        let t = create_task(&c, "Bericht", Some(MON), None).unwrap();
        assert_eq!(postpone_count(&c, t.id).unwrap(), 0);
        // Mo → Di (heute Di) und Di → 25. (von heute weg): zwei Verschiebungen
        move_task(&c, t.id, Some(TUE), TUE).unwrap();
        move_task(&c, t.id, Some("2026-11-25"), TUE).unwrap();
        // Umplanen in der Zukunft zählt nicht
        move_task(&c, t.id, Some("2026-11-26"), TUE).unwrap();
        assert_eq!(postpone_count(&c, t.id).unwrap(), 2);
    }

    #[test]
    fn daily_only_on_chosen_weekdays() {
        let mut c = conn();
        // Mi 18.11. angelegt (jeden Tag) → heute sofort da
        let t = create_template(&mut c, "Sport", None, WED).unwrap();
        assert_eq!(t.weekdays, 127);
        assert_eq!(list_day(&c, WED).unwrap().len(), 1);
        // nur Mo + Fr (Bit 0 und 4): gilt ab morgen, heute bleibt
        set_template_weekdays(&c, t.id, 1 | 1 << 4).unwrap();
        assert_eq!(list_templates(&c).unwrap()[0].weekdays, 17);
        assert_eq!(list_day(&c, WED).unwrap().len(), 1, "heutige Aufgabe bleibt");
        ensure_day(&mut c, THU).unwrap();
        assert!(list_day(&c, THU).unwrap().is_empty(), "Donnerstag nicht gewählt");
        ensure_day(&mut c, "2026-11-20").unwrap();
        assert_eq!(list_day(&c, "2026-11-20").unwrap().len(), 1, "Freitag gewählt");
        // kein Tag gewählt geht nicht
        assert!(set_template_weekdays(&c, t.id, 0).is_err());
        assert!(set_template_weekdays(&c, t.id, 128).is_err());
        // Pausieren und an einem nicht gewählten Tag wieder aktivieren: heute keine Aufgabe
        set_template_active(&mut c, t.id, false, "2026-11-21").unwrap();
        set_template_active(&mut c, t.id, true, "2026-11-21").unwrap();
        assert!(list_day(&c, "2026-11-21").unwrap().is_empty(), "Samstag nicht gewählt");
    }

    #[test]
    fn daily_streak_counts_only_planned_days() {
        let mut c = conn();
        // Mo 16.11.: nur Mo/Mi/Fr geplant
        let t = create_template(&mut c, "Sport", None, MON).unwrap();
        set_template_weekdays(&c, t.id, 1 | 1 << 2 | 1 << 4).unwrap();
        let done_on = |c: &mut Connection, day: &str| {
            ensure_day(c, day).unwrap();
            let id = list_day(c, day).unwrap().iter().find(|x| x.template_id == Some(t.id)).unwrap().id;
            set_task_done(c, id, true).unwrap();
        };
        done_on(&mut c, MON);
        ensure_day(&mut c, TUE).unwrap();
        done_on(&mut c, WED);
        ensure_day(&mut c, THU).unwrap();
        done_on(&mut c, "2026-11-20");
        let st = stats(&c, "2026-11-21", None).unwrap();
        let s = st.templates.iter().find(|x| x.template_id == t.id).unwrap();
        assert_eq!((s.current_streak, s.best_streak), (3, 3), "Di und Do waren nicht geplant");
    }

    #[test]
    fn ensure_day_is_idempotent_no_duplicates() {
        let mut c = conn();
        create_template(&mut c, "Supplemente nehmen", None, WED).unwrap();
        create_template(&mut c, "Lesen", None, WED).unwrap();
        for _ in 0..5 {
            ensure_day(&mut c, WED).unwrap();
        }
        assert_eq!(list_day(&c, WED).unwrap().len(), 2);
    }

    #[test]
    fn deleted_daily_instance_is_not_recreated() {
        let mut c = conn();
        create_template(&mut c, "Lesen", None, WED).unwrap();
        let id = list_day(&c, WED).unwrap()[0].id;
        delete_task(&c, id).unwrap();
        purge_deleted(&c).unwrap(); // simulierter Neustart
        ensure_day(&mut c, WED).unwrap();
        assert!(list_day(&c, WED).unwrap().is_empty());
    }

    #[test]
    fn missed_dailies_are_removed_and_never_backfilled() {
        let mut c = conn();
        create_template(&mut c, "Supplemente nehmen", None, MON).unwrap();
        create_template(&mut c, "Sport", None, MON).unwrap();
        let mon = list_day(&c, MON).unwrap();
        assert_eq!(titles(&mon), ["Supplemente nehmen", "Sport"]);
        set_task_done(&c, mon[1].id, true).unwrap(); // Sport erledigt
        let manual = create_task(&c, "Brief schreiben", Some(MON), None).unwrap();

        // App erst am Donnerstag wieder geöffnet
        ensure_day(&mut c, THU).unwrap();
        let mon = list_day(&c, MON).unwrap();
        assert_eq!(titles(&mon), ["Brief schreiben", "Sport"], "nur erledigte Dailies bleiben, manuelle bleiben immer");
        assert!(list_day(&c, TUE).unwrap().is_empty(), "keine nachträglichen Dailies");
        assert!(list_day(&c, WED).unwrap().is_empty(), "keine nachträglichen Dailies");
        assert_eq!(list_day(&c, THU).unwrap().len(), 2);
        assert_eq!(list_overdue(&c, THU).unwrap()[0].id, manual.id);
    }

    #[test]
    fn daily_instances_stay_below_manual_tasks() {
        let mut c = conn();
        create_task(&c, "Geplant", Some(THU), None).unwrap();
        create_template(&mut c, "Lesen", None, WED).unwrap();
        create_template(&mut c, "Sport", None, WED).unwrap();
        ensure_day(&mut c, THU).unwrap();
        assert_eq!(titles(&list_day(&c, THU).unwrap()), ["Geplant", "Lesen", "Sport"]);
        // später hinzugefügt, verschoben oder eingeplant: landet über den Routinen
        create_task(&c, "Neu", Some(THU), None).unwrap();
        let m = create_task(&c, "Verschoben", Some(WED), None).unwrap();
        move_task(&c, m.id, Some(THU), WED).unwrap();
        let g = create_task(&c, "Allgemein", None, None).unwrap();
        copy_task(&mut c, g.id, Some(THU)).unwrap();
        assert_eq!(
            titles(&list_day(&c, THU).unwrap()),
            ["Geplant", "Neu", "Verschoben", "Allgemein", "Lesen", "Sport"]
        );
    }

    #[test]
    fn first_manual_task_goes_above_dailies() {
        let mut c = conn();
        create_template(&mut c, "Lesen", None, WED).unwrap();
        create_task(&c, "Erste", Some(WED), None).unwrap();
        create_task(&c, "Zweite", Some(WED), None).unwrap();
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["Erste", "Zweite", "Lesen"]);
    }

    #[test]
    fn manual_reordering_is_respected() {
        let mut c = conn();
        create_template(&mut c, "Daily", None, WED).unwrap();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        let d = list_day(&c, WED).unwrap().into_iter().find(|t| t.kind == "daily").unwrap();
        reorder_tasks(&mut c, &[d.id, a.id]).unwrap(); // Routine bewusst nach oben gezogen
        create_task(&c, "B", Some(WED), None).unwrap();
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["Daily", "A", "B"]);
    }

    #[test]
    fn typed_tasks_land_under_the_input_in_typed_order() {
        let mut c = conn();
        create_template(&mut c, "Lesen", None, WED).unwrap();
        create_task(&c, "Alt", Some(WED), None).unwrap();
        let typed = |c: &Connection, title: &str, place: Place| {
            create_task_with(c, title, Some(WED), None, None, None, place).unwrap()
        };
        // eine Serie: die erste ganz oben, jede weitere hinter die vorige
        let a = typed(&c, "A", Place::Top);
        let b = typed(&c, "B", Place::After(a.id));
        typed(&c, "C", Place::After(b.id));
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["A", "B", "C", "Alt", "Lesen"]);
        // neue Serie: wieder ganz oben
        typed(&c, "D", Place::Top);
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["D", "A", "B", "C", "Alt", "Lesen"]);
        // die vorige Aufgabe steht nicht mehr in dieser Liste → ganz oben statt irgendwo
        let other = create_task(&c, "Anderer Tag", Some(THU), None).unwrap();
        typed(&c, "E", Place::After(other.id));
        delete_task(&c, b.id).unwrap();
        typed(&c, "F", Place::After(b.id));
        assert_eq!(titles(&list_day(&c, WED).unwrap())[..2], ["F", "E"]);
        // Allgemein genauso
        create_task(&c, "Fahrrad", None, None).unwrap();
        let g = create_task_with(&c, "G", None, None, None, None, Place::Top).unwrap();
        create_task_with(&c, "H", None, None, None, None, Place::After(g.id)).unwrap();
        assert_eq!(titles(&list_general(&c).unwrap()), ["G", "H", "Fahrrad"]);
        // ohne Angabe wie bisher: hinter die eigenen Aufgaben (Wochenliste, Verschieben)
        typed(&c, "Ende", Place::End);
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["F", "E", "D", "A", "C", "Alt", "Ende", "Lesen"]);
    }

    #[test]
    fn new_template_mid_day_is_appended() {
        let mut c = conn();
        create_task(&c, "Manuell", Some(WED), None).unwrap();
        create_template(&mut c, "Neu", None, WED).unwrap();
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["Manuell", "Neu"]);
    }

    #[test]
    fn template_changes_do_not_overwrite_existing_instances() {
        let mut c = conn();
        let t = create_template(&mut c, "Lesen", None, WED).unwrap();
        add_template_subtask(&c, t.id, "10 Seiten").unwrap();
        // Unteraufgaben der Vorlage gelten erst für künftige Tage
        assert!(list_day(&c, WED).unwrap()[0].subtasks.is_empty());
        update_template_title(&c, t.id, "Lesen (30 min)").unwrap();
        update_template_notes(&c, t.id, "Sachbuch").unwrap();
        assert_eq!(list_day(&c, WED).unwrap()[0].title, "Lesen");
        // erledigt, damit sie beim Tageswechsel nicht als „verpasst“ entfernt wird
        set_task_done(&c, list_day(&c, WED).unwrap()[0].id, true).unwrap();

        ensure_day(&mut c, THU).unwrap();
        let thu = &list_day(&c, THU).unwrap()[0];
        assert_eq!(thu.title, "Lesen (30 min)");
        assert_eq!(thu.notes, "Sachbuch");
        assert_eq!(thu.subtasks.len(), 1);
        assert_eq!(list_day(&c, WED).unwrap()[0].title, "Lesen");
    }

    #[test]
    fn deactivate_reactivate_and_delete_templates() {
        let mut c = conn();
        let t = create_template(&mut c, "Sport", None, MON).unwrap();
        set_task_done(&c, list_day(&c, MON).unwrap()[0].id, true).unwrap();
        set_template_active(&mut c, t.id, false, MON).unwrap();
        assert_eq!(list_day(&c, MON).unwrap().len(), 1, "heutige Aufgabe bleibt");
        ensure_day(&mut c, TUE).unwrap();
        assert!(list_day(&c, TUE).unwrap().is_empty());

        set_template_active(&mut c, t.id, true, TUE).unwrap();
        assert_eq!(list_day(&c, TUE).unwrap().len(), 1, "Reaktivieren erzeugt heutige Aufgabe");
        set_template_active(&mut c, t.id, false, TUE).unwrap();
        set_template_active(&mut c, t.id, true, TUE).unwrap();
        assert_eq!(list_day(&c, TUE).unwrap().len(), 1, "kein Duplikat");

        delete_template(&c, t.id).unwrap();
        assert!(list_templates(&c).unwrap().is_empty());
        assert_eq!(list_day(&c, MON).unwrap().len(), 1, "Instanzen bleiben erhalten");
        assert_eq!(list_day(&c, TUE).unwrap().len(), 1);
        ensure_day(&mut c, WED).unwrap();
        assert!(list_day(&c, WED).unwrap().is_empty());
    }

    #[test]
    fn inactive_templates_are_not_generated() {
        let mut c = conn();
        let t = create_template(&mut c, "Sport", None, MON).unwrap();
        set_template_active(&mut c, t.id, false, MON).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        assert!(list_day(&c, TUE).unwrap().is_empty());
    }

    #[test]
    fn daily_instances_cannot_be_moved() {
        let mut c = conn();
        create_template(&mut c, "Sport", None, WED).unwrap();
        let id = list_day(&c, WED).unwrap()[0].id;
        assert!(move_task(&c, id, Some(THU), WED).is_err());
        assert_eq!(list_day(&c, WED).unwrap().len(), 1);
    }

    #[test]
    fn template_subtasks_and_order() {
        let mut c = conn();
        let a = create_template(&mut c, "A", None, WED).unwrap();
        let b = create_template(&mut c, "B", None, WED).unwrap();
        reorder_templates(&mut c, &[b.id, a.id]).unwrap();
        assert_eq!(list_templates(&c).unwrap()[0].id, b.id);
        let s1 = add_template_subtask(&c, a.id, "eins").unwrap();
        let s2 = add_template_subtask(&c, a.id, "zwei").unwrap();
        reorder_template_subtasks(&mut c, a.id, &[s2.id, s1.id]).unwrap();
        update_template_subtask(&c, s1.id, "EINS").unwrap();
        let a2 = list_templates(&c).unwrap().into_iter().find(|t| t.id == a.id).unwrap();
        assert_eq!(a2.subtasks.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), ["zwei", "EINS"]);
        delete_template_subtask(&c, s2.id).unwrap();
        ensure_day(&mut c, THU).unwrap();
        let thu = list_day(&c, THU).unwrap();
        assert_eq!(titles(&thu), ["B", "A"]);
        assert_eq!(thu[1].subtasks.len(), 1);
    }

    #[test]
    fn deleting_category_never_loses_tasks() {
        let mut c = conn();
        let cats = list_categories(&c).unwrap();
        let (school, private) = (cats[0].id, cats[1].id);
        let t1 = create_task(&c, "A", Some(WED), Some(school)).unwrap();
        let t2 = create_task(&c, "B", None, Some(school)).unwrap();
        let tpl = create_template(&mut c, "C", Some(school), WED).unwrap();
        assert_eq!(category_usage(&c, school).unwrap(), 4); // 2 Aufgaben + 1 Routine + 1 Vorlage

        delete_category(&mut c, school, Some(private)).unwrap();
        assert_eq!(get_task(&c, t1.id).unwrap().category_id, Some(private));
        assert_eq!(get_task(&c, t2.id).unwrap().category_id, Some(private));
        assert_eq!(list_templates(&c).unwrap()[0].category_id, Some(private));

        delete_category(&mut c, private, None).unwrap();
        assert_eq!(get_task(&c, t1.id).unwrap().category_id, None);
        assert_eq!(list_templates(&c).unwrap()[0].id, tpl.id);
        assert_eq!(list_day(&c, WED).unwrap().len(), 2);
        assert_eq!(list_categories(&c).unwrap().len(), 3);
    }

    #[test]
    fn category_crud_validation() {
        let mut c = conn();
        let k = create_category(&c, "Uni", "teal").unwrap();
        assert!(create_category(&c, "X", "neon").is_err());
        update_category(&c, k.id, "Universität", "sky").unwrap();
        let ids: Vec<i64> = list_categories(&c).unwrap().iter().rev().map(|c| c.id).collect();
        reorder_categories(&mut c, &ids).unwrap();
        let first = &list_categories(&c).unwrap()[0];
        assert_eq!((first.name.as_str(), first.color.as_str()), ("Universität", "sky"));
        assert!(delete_category(&mut c, k.id, Some(k.id)).is_err());
        assert!(create_task(&c, "x", None, Some(9999)).is_err());
    }

    #[test]
    fn summaries_and_overdue() {
        let c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        create_task(&c, "B", Some(WED), None).unwrap();
        create_task(&c, "C", Some(THU), None).unwrap();
        set_task_done(&c, a.id, true).unwrap();
        let s = day_summaries(&c, WED, THU).unwrap();
        assert_eq!(s[0], DaySummary { date: WED.into(), total: 2, done: 1, skipped: 0, has_note: false, minutes_planned: 0 });
        assert_eq!(s[1].total, 1);
        assert_eq!(titles(&list_overdue(&c, THU).unwrap()), ["B"]);
    }

    // --- Übersprungen -------------------------------------------------------

    #[test]
    fn skipping_hides_from_open_but_keeps_the_task() {
        let mut c = conn();
        let a = create_task(&c, "Wäsche", Some(TUE), None).unwrap();
        let b = create_task(&c, "Mails", Some(TUE), None).unwrap();
        assert_eq!(titles(&list_overdue(&c, WED).unwrap()), ["Wäsche", "Mails"]);
        skip_tasks(&mut c, &[a.id], Some("time"), WED).unwrap();
        let t = get_task(&c, a.id).unwrap();
        assert!(t.skipped && !t.done);
        assert_eq!(t.skip_reason.as_deref(), Some("time"));
        assert_eq!(titles(&list_overdue(&c, WED).unwrap()), ["Mails"], "nicht mehr bei „Offen von früheren Tagen“");
        assert_eq!(titles(&list_day(&c, TUE).unwrap()), ["Wäsche", "Mails"], "bleibt am Tag erhalten");
        let s = day_summaries(&c, TUE, TUE).unwrap();
        assert_eq!((s[0].total, s[0].done, s[0].skipped), (2, 0, 1));

        // Grund ändern / entfernen
        set_skip_reason(&c, a.id, Some("obsolete")).unwrap();
        assert_eq!(get_task(&c, a.id).unwrap().skip_reason.as_deref(), Some("obsolete"));
        set_skip_reason(&c, a.id, None).unwrap();
        assert_eq!(get_task(&c, a.id).unwrap().skip_reason, None);
        assert!(set_skip_reason(&c, a.id, Some("hack")).is_err());
        assert!(set_skip_reason(&c, b.id, Some("time")).is_err(), "nur übersprungene Aufgaben haben einen Grund");

        // rückgängig → wieder offen
        unskip_tasks(&mut c, &[a.id]).unwrap();
        let t = get_task(&c, a.id).unwrap();
        assert!(!t.skipped && !t.done && t.skip_reason.is_none());
        assert_eq!(list_overdue(&c, WED).unwrap().len(), 2);
    }

    #[test]
    fn done_and_skipped_are_exclusive() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        set_task_done(&c, a.id, true).unwrap();
        skip_tasks(&mut c, &[a.id], None, WED).unwrap();
        let t = get_task(&c, a.id).unwrap();
        assert!(t.skipped && !t.done, "Überspringen hebt „erledigt“ auf");
        set_task_done(&c, a.id, true).unwrap();
        let t = get_task(&c, a.id).unwrap();
        assert!(t.done && !t.skipped && t.skip_reason.is_none(), "Abhaken hebt „übersprungen“ auf");
        let done_at: Option<String> = c.query_row("SELECT done_at FROM tasks WHERE id = ?1", [a.id], |r| r.get(0)).unwrap();
        assert!(done_at.is_some());
        skip_tasks(&mut c, &[a.id], Some("other"), WED).unwrap();
        let done_at: Option<String> = c.query_row("SELECT done_at FROM tasks WHERE id = ?1", [a.id], |r| r.get(0)).unwrap();
        assert!(done_at.is_none(), "kein Erledigt-Zeitpunkt für übersprungene Aufgaben");
    }

    #[test]
    fn only_today_and_past_tasks_can_be_skipped() {
        let mut c = conn();
        let general = create_task(&c, "Allgemein", None, None).unwrap();
        let future = create_task(&c, "Morgen", Some(THU), None).unwrap();
        let today = create_task(&c, "Heute", Some(WED), None).unwrap();
        assert!(skip_tasks(&mut c, &[general.id], None, WED).is_err());
        assert!(skip_tasks(&mut c, &[future.id], None, WED).is_err());
        // alles oder nichts
        assert!(skip_tasks(&mut c, &[today.id, future.id], None, WED).is_err());
        assert!(!get_task(&c, today.id).unwrap().skipped, "nichts halb erledigt");
        assert!(skip_tasks(&mut c, &[today.id], Some("unbekannt"), WED).is_err());
        skip_tasks(&mut c, &[today.id], None, WED).unwrap();
        assert!(get_task(&c, today.id).unwrap().skipped);
        // erneut überspringen ist harmlos und kann einen Grund nachtragen
        skip_tasks(&mut c, &[today.id], Some("motivation"), WED).unwrap();
        assert_eq!(get_task(&c, today.id).unwrap().skip_reason.as_deref(), Some("motivation"));
    }

    #[test]
    fn moving_a_skipped_task_reopens_it() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(TUE), None).unwrap();
        skip_tasks(&mut c, &[a.id], Some("time"), WED).unwrap();
        let moved = move_task(&c, a.id, Some(THU), WED).unwrap();
        assert!(!moved.skipped && moved.skip_reason.is_none());
    }

    #[test]
    fn skipped_dailies_are_kept_and_not_counted_as_missed() {
        let mut c = conn();
        let sport = create_template(&mut c, "Sport", None, TUE).unwrap();
        create_template(&mut c, "Supplemente", None, TUE).unwrap();
        let tue = list_day(&c, TUE).unwrap();
        let sport_tue = tue.iter().find(|t| t.title == "Sport").unwrap().id;
        skip_tasks(&mut c, &[sport_tue], Some("time"), TUE).unwrap();
        ensure_day(&mut c, WED).unwrap();
        // übersprungene Routine bleibt (für die Statistik), die vergessene wird entfernt
        assert_eq!(titles(&list_day(&c, TUE).unwrap()), ["Sport"]);
        let st = stats(&c, WED, None).unwrap();
        let d = st.days.iter().find(|d| d.date == TUE).unwrap();
        assert_eq!((d.total, d.done, d.skipped, d.daily_skipped, d.missed), (1, 0, 1, 1, 1));
        let s = st.templates.iter().find(|t| t.template_id == sport.id).unwrap();
        assert_eq!((s.done, s.missed, s.skipped, s.current_streak), (0, 0, 1, 0));
        // kein erneutes Erzeugen, nichts doppelt
        ensure_day(&mut c, WED).unwrap();
        assert_eq!(list_day(&c, TUE).unwrap().len(), 1);
        // Routinen werden weiterhin nicht verschoben – auch nicht übersprungene
        assert!(move_task(&c, sport_tue, Some(WED), WED).is_err());
    }

    #[test]
    fn skipped_tasks_count_as_not_done_in_stats() {
        let mut c = conn();
        let cats = list_categories(&c).unwrap();
        let a = create_task(&c, "Wäsche", Some(MON), Some(cats[1].id)).unwrap();
        let b = create_task(&c, "wäsche ", Some(TUE), Some(cats[1].id)).unwrap();
        let x = create_task(&c, "Mathe", Some(TUE), Some(cats[0].id)).unwrap();
        create_task(&c, "Offen", Some(TUE), None).unwrap();
        set_task_done(&c, x.id, true).unwrap();
        skip_tasks(&mut c, &[a.id], Some("time"), WED).unwrap();
        skip_tasks(&mut c, &[b.id], None, WED).unwrap();
        let st = stats(&c, WED, None).unwrap();
        let tue = st.days.iter().find(|d| d.date == TUE).unwrap();
        assert_eq!((tue.total, tue.done, tue.skipped), (3, 1, 1));
        assert_eq!(st.skip_reasons, vec![1, 0, 0, 0, 1]);
        assert_eq!(st.skipped_categories.len(), 1);
        assert_eq!((st.skipped_categories[0].category_id, st.skipped_categories[0].skipped), (Some(cats[1].id), 2));
        assert_eq!(st.skipped_titles[0].skipped, 2, "gleicher Titel wird zusammengefasst");
        assert_eq!(st.skipped_titles[0].total, 2);
        assert_eq!(st.overdue_open, 1, "nur „Offen“ ist noch offen");
        // Zeitraum
        let st = stats(&c, WED, Some(TUE)).unwrap();
        assert_eq!(st.skip_reasons.iter().sum::<i64>(), 1);

        let data = insight_data(&c, WED).unwrap();
        let w = data.tasks.iter().find(|t| t.title == "Wäsche").unwrap();
        assert!(w.skipped && !w.done);
        assert_eq!(w.skip_reason.as_deref(), Some("time"));
        assert!(w.skipped_at.as_deref().is_some_and(|s| s.len() == 16));
    }

    #[test]
    fn retention_also_removes_old_skipped_tasks() {
        let mut c = conn();
        let a = create_task(&c, "Alt übersprungen", Some("2026-01-10"), None).unwrap();
        skip_tasks(&mut c, &[a.id], None, WED).unwrap();
        let open = create_task(&c, "Alt offen", Some("2026-01-10"), None).unwrap();
        assert_eq!(retention_preview(&c, WED, 90).unwrap(), 1);
        apply_retention(&c, WED, 90).unwrap();
        assert!(get_task(&c, a.id).is_err());
        assert!(get_task(&c, open.id).is_ok());
    }

    // --- Verschieben zählt als nicht geschafft ----------------------------------

    #[test]
    fn postponing_from_a_started_day_counts_as_not_done() {
        let c = conn();
        let a = create_task(&c, "Mathe", Some(WED), None).unwrap();
        // heute → morgen: zählt heute als nicht geschafft
        move_task(&c, a.id, Some(THU), WED).unwrap();
        let p = list_postponed(&c, WED).unwrap();
        assert_eq!(p.len(), 1);
        assert_eq!((p[0].to_date.as_deref(), p[0].current_date.as_deref(), p[0].done), (Some(THU), Some(THU), false));
        // am Zieltag erledigt → dort erledigt, am Ursprungstag weiterhin verschoben
        set_task_done(&c, a.id, true).unwrap();
        assert!(list_postponed(&c, WED).unwrap()[0].done);
        let st = stats(&c, THU, None).unwrap();
        let wed = st.days.iter().find(|d| d.date == WED).unwrap();
        assert_eq!((wed.total, wed.done, wed.postponed), (0, 0, 1));
        let thu = st.days.iter().find(|d| d.date == THU).unwrap();
        assert_eq!((thu.total, thu.done), (1, 1));
        assert_eq!((st.postponed_total, st.postponed_later_done, st.postponed_to_general), (1, 1, 0));
    }

    #[test]
    fn planning_future_days_does_not_count() {
        let c = conn();
        let a = create_task(&c, "Später", Some(THU), None).unwrap();
        move_task(&c, a.id, Some("2026-11-20"), WED).unwrap();
        assert!(list_postponed(&c, THU).unwrap().is_empty(), "Umplanen in der Zukunft ist nur Planung");
        // erledigte Aufgaben verschieben zählt nicht
        let b = create_task(&c, "Fertig", Some(WED), None).unwrap();
        set_task_done(&c, b.id, true).unwrap();
        move_task(&c, b.id, Some(THU), WED).unwrap();
        assert!(list_postponed(&c, WED).unwrap().is_empty());
    }

    #[test]
    fn overdue_to_today_and_to_general_count_on_the_original_day() {
        let c = conn();
        let a = create_task(&c, "Alt", Some(MON), None).unwrap();
        let b = create_task(&c, "Irgendwann", Some(TUE), None).unwrap();
        move_task(&c, a.id, Some(WED), WED).unwrap();
        move_task(&c, b.id, None, WED).unwrap();
        assert_eq!(list_postponed(&c, MON).unwrap()[0].to_date.as_deref(), Some(WED));
        let p = list_postponed(&c, TUE).unwrap();
        assert_eq!((p[0].to_date.as_deref(), p[0].current_date.as_deref()), (None, None));
        let st = stats(&c, WED, None).unwrap();
        assert_eq!(st.postponed_to_general, 1);
    }

    #[test]
    fn moving_back_removes_the_postponement() {
        let c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        move_task(&c, a.id, Some(THU), WED).unwrap();
        move_task(&c, a.id, Some(WED), WED).unwrap(); // „Rückgängig“
        assert!(list_postponed(&c, WED).unwrap().is_empty());
        assert!(list_postponed(&c, THU).unwrap().is_empty(), "Donnerstag liegt in der Zukunft");
        // mehrfach verschoben: jeder begonnene Tag zählt einzeln
        move_task(&c, a.id, Some(TUE), WED).unwrap();
        move_task(&c, a.id, Some(THU), WED).unwrap();
        assert_eq!(list_postponed(&c, WED).unwrap().len(), 1);
        assert_eq!(list_postponed(&c, TUE).unwrap().len(), 1);
        // erneut von WED weg: Ziel wird aktualisiert, kein Doppel
        move_task(&c, a.id, Some(WED), WED).unwrap();
        move_task(&c, a.id, None, WED).unwrap();
        assert_eq!(list_postponed(&c, WED).unwrap()[0].to_date, None);
    }

    /// Lässt die laufende Sitzung einer Aufgabe `secs` Sekunden früher beginnen.
    fn backdate_running(c: &Connection, id: i64, secs: i64) {
        let start = (chrono::Utc::now() - chrono::Duration::seconds(secs))
            .format("%Y-%m-%dT%H:%M:%S%.3fZ")
            .to_string();
        c.execute(
            "UPDATE work_sessions SET started_at = ?1 WHERE task_id = ?2 AND ended_at IS NULL",
            params![start, id],
        )
        .unwrap();
    }

    #[test]
    fn only_one_task_is_in_progress_and_time_adds_up() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        let b = create_task(&c, "B", None, None).unwrap();
        let started = start_work(&mut c, a.id, WED).unwrap();
        assert!(started.in_progress && started.running_since.is_some());
        backdate_running(&c, a.id, 600);
        // B starten: A geht zurück in die offenen Aufgaben, ihre Zeit bleibt
        start_work(&mut c, b.id, WED).unwrap();
        let a2 = get_task(&c, a.id).unwrap();
        assert!(!a2.in_progress && a2.running_since.is_none());
        assert!((599..=601).contains(&a2.worked_sec), "{}", a2.worked_sec);
        assert_eq!(active_work(&c).unwrap().unwrap().id, b.id);
        // Pause: bleibt in Arbeit, Zeit steht; Fortsetzen öffnet eine neue Sitzung
        backdate_running(&c, b.id, 120);
        let p = pause_work(&c, b.id).unwrap();
        assert!(p.in_progress && p.running_since.is_none());
        assert!((119..=121).contains(&p.worked_sec));
        start_work(&mut c, b.id, WED).unwrap();
        backdate_running(&c, b.id, 60);
        stop_work(&c, b.id).unwrap();
        let b2 = get_task(&c, b.id).unwrap();
        assert!(!b2.in_progress && (179..=181).contains(&b2.worked_sec));
        assert!(active_work(&c).unwrap().is_none());
        let running: i64 = c
            .query_row("SELECT COUNT(*) FROM work_sessions WHERE ended_at IS NULL", [], |r| r.get(0))
            .unwrap();
        assert_eq!(running, 0, "nie mehr als eine laufende Sitzung");
    }

    #[test]
    fn done_skip_delete_and_moving_away_stop_the_work() {
        let mut c = conn();
        let ids: Vec<i64> = ["Fertig", "Übersprungen", "Gelöscht", "Morgen"]
            .iter()
            .map(|t| create_task(&c, t, Some(WED), None).unwrap().id)
            .collect();
        start_work(&mut c, ids[0], WED).unwrap();
        set_task_done(&c, ids[0], true).unwrap();
        assert!(!get_task(&c, ids[0]).unwrap().in_progress);
        start_work(&mut c, ids[1], WED).unwrap();
        skip_tasks(&mut c, &[ids[1]], None, WED).unwrap();
        assert!(!get_task(&c, ids[1]).unwrap().in_progress);
        start_work(&mut c, ids[2], WED).unwrap();
        delete_task(&c, ids[2]).unwrap();
        assert!(active_work(&c).unwrap().is_none());
        start_work(&mut c, ids[3], WED).unwrap();
        move_task(&c, ids[3], None, WED).unwrap();
        assert!(get_task(&c, ids[3]).unwrap().in_progress, "allgemein darf weiterlaufen");
        move_task(&c, ids[3], Some(THU), WED).unwrap();
        assert!(!get_task(&c, ids[3]).unwrap().in_progress);
        // Erledigtes, Übersprungenes und Zukünftiges lässt sich nicht starten
        assert!(start_work(&mut c, ids[0], WED).is_err());
        assert!(start_work(&mut c, ids[1], WED).is_err());
        assert!(start_work(&mut c, ids[3], WED).is_err());
    }

    #[test]
    fn starting_an_overdue_task_brings_it_to_today() {
        let mut c = conn();
        let a = create_task(&c, "Alt", Some(MON), None).unwrap();
        let t = start_work(&mut c, a.id, WED).unwrap();
        assert_eq!(t.date.as_deref(), Some(WED));
        assert_eq!(list_postponed(&c, MON).unwrap().len(), 1, "Montag zählt als verschoben");
    }

    #[test]
    fn worked_time_can_be_corrected_and_forgotten_timers_ended() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        assert_eq!(set_worked_time(&c, a.id, 45 * 60, THU).unwrap().worked_sec, 2700);
        assert_eq!(set_worked_time(&c, a.id, 30 * 60, THU).unwrap().worked_sec, 1800, "auch nach unten");
        assert!(set_worked_time(&c, a.id, -1, THU).is_err());
        assert!(set_worked_time(&c, a.id, MAX_WORK_SEC + 1, THU).is_err());
        // vergessen: lief 9 Stunden, tatsächlich nur 1 Stunde gearbeitet
        start_work(&mut c, a.id, WED).unwrap();
        backdate_running(&c, a.id, 9 * 3600);
        let since = get_task(&c, a.id).unwrap().running_since.unwrap();
        let end = (parse_utc(&since).unwrap() + chrono::Duration::hours(1)).to_rfc3339();
        let t = end_work_at(&c, a.id, &end).unwrap();
        assert!(t.in_progress && t.running_since.is_none(), "bleibt pausiert in Arbeit");
        assert!((5399..=5401).contains(&t.worked_sec), "{}", t.worked_sec);
        assert!(end_work_at(&c, a.id, &end).is_err(), "läuft nicht mehr");
        start_work(&mut c, a.id, WED).unwrap();
        let future = (chrono::Utc::now() + chrono::Duration::hours(2)).to_rfc3339();
        assert!(end_work_at(&c, a.id, &future).is_err());
        assert!(end_work_at(&c, a.id, "2020-01-01T00:00:00Z").is_err(), "vor dem Start");
        // Korrektur während die Zeit läuft: Ziel gilt ab jetzt
        assert_eq!(set_worked_time(&c, a.id, 3600, THU).unwrap().worked_sec + 0, 3600);
        // Sitzungen erscheinen in den Einblick-Daten (ohne laufende Korrektur-Doppelung)
        let data = insight_data(&c, WED).unwrap();
        assert!(data.work.iter().any(|w| w.manual && w.seconds < 0));
        assert!(data.work.iter().any(|w| !w.manual && w.end.is_none()));
    }

    #[test]
    fn complete_today_counts_today() {
        let mut c = conn();
        let past = create_task(&c, "Nachgeholt", Some(MON), None).unwrap();
        let future = create_task(&c, "Vorgearbeitet", Some(THU), None).unwrap();
        let general = create_task(&c, "Allgemein", None, None).unwrap();
        let p = complete_today(&mut c, past.id, WED).unwrap();
        assert_eq!((p.date.as_deref(), p.done), (Some(WED), true));
        assert_eq!(list_postponed(&c, MON).unwrap().len(), 1, "Montag: nicht geschafft");
        let f = complete_today(&mut c, future.id, WED).unwrap();
        assert_eq!((f.date.as_deref(), f.done), (Some(WED), true));
        assert!(list_postponed(&c, THU).unwrap().is_empty(), "Zukunft umplanen zählt nicht");
        let g = complete_today(&mut c, general.id, WED).unwrap();
        assert_eq!((g.date, g.done), (None, true), "allgemeine bleiben allgemein");
        // Rückgängig: wieder offen am alten Tag, ohne Verschiebung
        set_task_done(&c, past.id, false).unwrap();
        undo_move(&mut c, past.id, Some(MON), past.position).unwrap();
        assert!(list_postponed(&c, MON).unwrap().is_empty());
    }

    #[test]
    fn undo_move_never_creates_a_postponement() {
        let mut c = conn();
        // von morgen / aus Allgemein auf heute geholt und wieder zurück: heute zählt nichts
        let a = create_task(&c, "Morgen", Some(THU), None).unwrap();
        let g = create_task(&c, "Allgemein", None, None).unwrap();
        move_task(&c, a.id, Some(WED), WED).unwrap();
        move_task(&c, g.id, Some(WED), WED).unwrap();
        undo_move(&mut c, a.id, Some(THU), a.position).unwrap();
        undo_move(&mut c, g.id, None, g.position).unwrap();
        assert!(list_postponed(&c, WED).unwrap().is_empty());
        assert_eq!(get_task(&c, a.id).unwrap().date.as_deref(), Some(THU));
        assert_eq!(get_task(&c, g.id).unwrap().date, None);
        // „Auf heute“ aus der Vergangenheit rückgängig: weder Di noch heute zählen
        let o = create_task(&c, "Alt", Some(TUE), None).unwrap();
        let moved = move_task(&c, o.id, Some(WED), WED).unwrap();
        assert_eq!(moved.date.as_deref(), Some(WED));
        assert_eq!(list_postponed(&c, TUE).unwrap().len(), 1);
        let back = undo_move(&mut c, o.id, Some(TUE), o.position).unwrap();
        assert_eq!((back.date.as_deref(), back.position), (Some(TUE), o.position));
        assert!(list_postponed(&c, TUE).unwrap().is_empty());
        assert!(list_postponed(&c, WED).unwrap().is_empty());
    }

    #[test]
    fn restore_postponed_brings_the_task_back_and_clears_the_chain() {
        let mut c = conn();
        let a = create_task(&c, "Kette", Some(MON), None).unwrap();
        move_task(&c, a.id, Some(TUE), WED).unwrap(); // Mo → Di
        move_task(&c, a.id, Some(THU), WED).unwrap(); // Di → Do
        skip_tasks(&mut c, &[a.id], Some("time"), WED).unwrap_err(); // Do liegt in der Zukunft
        let other = create_task(&c, "Schon da", Some(MON), None).unwrap();
        let back = restore_postponed(&mut c, a.id, MON).unwrap();
        assert_eq!(back.date.as_deref(), Some(MON));
        assert!(!back.done && !back.skipped);
        assert!(back.position > other.position, "kommt ans Ende der offenen Aufgaben");
        assert!(list_postponed(&c, MON).unwrap().is_empty());
        assert!(list_postponed(&c, TUE).unwrap().is_empty(), "spätere Verschiebungen fallen mit weg");
        // nur ein Glied der Kette zurückholen: der frühere Eintrag bleibt
        move_task(&c, a.id, Some(TUE), WED).unwrap();
        move_task(&c, a.id, Some(WED), WED).unwrap();
        restore_postponed(&mut c, a.id, TUE).unwrap();
        assert_eq!(list_postponed(&c, MON).unwrap().len(), 1);
        assert!(list_postponed(&c, TUE).unwrap().is_empty());
        // ohne Eintrag oder schon erledigt: kein Zurückholen
        assert!(restore_postponed(&mut c, a.id, TUE).is_err());
        let d = create_task(&c, "Erledigt", Some(WED), None).unwrap();
        move_task(&c, d.id, Some(THU), WED).unwrap();
        set_task_done(&c, d.id, true).unwrap();
        assert!(restore_postponed(&mut c, d.id, WED).is_err());
        assert_eq!(get_task(&c, d.id).unwrap().date.as_deref(), Some(THU));
    }

    #[test]
    fn restoring_a_skipped_postponed_task_reopens_it() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(TUE), None).unwrap();
        move_task(&c, a.id, Some(WED), WED).unwrap();
        skip_tasks(&mut c, &[a.id], None, WED).unwrap();
        let back = restore_postponed(&mut c, a.id, TUE).unwrap();
        assert!(!back.skipped);
    }

    #[test]
    fn freeze_sort_keeps_the_sorted_order_in_every_list() {
        let mut c = conn();
        let mk = |title: &str, date: Option<&str>, dur: Option<i64>| {
            let t = create_task(&c, title, date, None).unwrap();
            set_task_duration(&c, t.id, dur).unwrap();
            t.id
        };
        mk("Lang", Some(WED), Some(60));
        mk("Ohne", Some(WED), None);
        mk("Kurz", Some(WED), Some(5));
        mk("Mittel", Some(WED), Some(30));
        mk("Auch kurz", Some(WED), Some(5));
        let done = mk("Erledigt", Some(WED), Some(1));
        set_task_done(&c, done, true).unwrap();
        mk("G lang", None, Some(90));
        mk("G kurz", None, Some(10));
        mk("Morgen lang", Some(THU), Some(45));
        mk("Morgen kurz", Some(THU), Some(15));

        assert!(freeze_sort(&mut c, "unsinn").is_err());
        freeze_sort(&mut c, "duration_asc").unwrap();
        let open = |list: Vec<Task>| -> Vec<String> {
            list.into_iter().filter(|t| !t.done).map(|t| t.title).collect()
        };
        // Gleichstand: bisherige Reihenfolge; ohne Angabe ans Ende
        assert_eq!(open(list_day(&c, WED).unwrap()), ["Kurz", "Auch kurz", "Mittel", "Lang", "Ohne"]);
        assert_eq!(open(list_general(&c).unwrap()), ["G kurz", "G lang"]);
        assert_eq!(open(list_day(&c, THU).unwrap()), ["Morgen kurz", "Morgen lang"]);
        assert_eq!(list_day(&c, WED).unwrap().len(), 6, "erledigte bleiben erhalten");

        freeze_sort(&mut c, "duration_desc").unwrap();
        assert_eq!(open(list_day(&c, WED).unwrap()), ["Lang", "Mittel", "Kurz", "Auch kurz", "Ohne"]);

        // Kategorie: nach Position der Kategorie
        let cats = list_categories(&c).unwrap();
        let wed = list_day(&c, WED).unwrap();
        let id = |t: &str| wed.iter().find(|x| x.title == t).unwrap().id;
        set_task_category(&c, id("Ohne"), Some(cats[0].id)).unwrap();
        set_task_category(&c, id("Lang"), Some(cats[2].id)).unwrap();
        freeze_sort(&mut c, "category").unwrap();
        assert_eq!(open(list_day(&c, WED).unwrap())[..2], ["Ohne", "Lang"]);
    }

    #[test]
    fn deleted_tasks_take_their_postponements_with_them() {
        let c = conn();
        let a = create_task(&c, "Weg", Some(WED), None).unwrap();
        move_task(&c, a.id, Some(THU), WED).unwrap();
        delete_task(&c, a.id).unwrap();
        assert!(list_postponed(&c, WED).unwrap().is_empty(), "gelöscht = auch nicht mehr in der Statistik");
        restore_task(&c, a.id).unwrap();
        assert_eq!(list_postponed(&c, WED).unwrap().len(), 1, "Rückgängig bringt es zurück");
        delete_task(&c, a.id).unwrap();
        purge_deleted(&c).unwrap();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM postponements", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn postponed_and_skipped_feed_the_skip_groups() {
        let mut c = conn();
        let a = create_task(&c, "Wäsche", Some(TUE), None).unwrap();
        let b = create_task(&c, "Wäsche", Some(WED), None).unwrap();
        skip_tasks(&mut c, &[a.id], None, WED).unwrap();
        move_task(&c, b.id, Some(THU), WED).unwrap();
        let st = stats(&c, WED, None).unwrap();
        let w = &st.skipped_titles[0];
        assert_eq!((w.skipped, w.postponed, w.total), (1, 1, 2));
        let data = insight_data(&c, WED).unwrap();
        assert_eq!(data.postponed.len(), 1);
        assert_eq!(data.postponed[0].task_id, b.id);
        assert!(data.tasks.iter().any(|t| t.id == b.id));
    }

    // --- Tagesnotiz -----------------------------------------------------------

    #[test]
    fn day_notes_and_mood() {
        let c = conn();
        assert!(get_day_note(&c, WED).unwrap().is_none());
        set_day_note_text(&c, WED, "Guter Tag, viel geschafft.").unwrap();
        set_day_mood(&c, WED, Some(4), WED).unwrap();
        let n = get_day_note(&c, WED).unwrap().unwrap();
        assert_eq!((n.text.as_str(), n.mood), ("Guter Tag, viel geschafft.", Some(4)));
        // Text ändern lässt die Stimmung stehen und umgekehrt
        set_day_note_text(&c, WED, "Anders").unwrap();
        assert_eq!(get_day_note(&c, WED).unwrap().unwrap().mood, Some(4));
        set_day_mood(&c, WED, None, WED).unwrap();
        assert_eq!(get_day_note(&c, WED).unwrap().unwrap().text, "Anders");
        // leer + keine Stimmung = kein Eintrag
        set_day_note_text(&c, WED, "  ").unwrap();
        assert!(get_day_note(&c, WED).unwrap().is_none());
        // Zukunft: Notiz ja, Stimmung nein
        set_day_note_text(&c, "2026-11-25", "Geburtstag Oma!").unwrap();
        assert!(set_day_mood(&c, "2026-11-25", Some(3), WED).is_err());
        assert!(set_day_mood(&c, WED, Some(6), WED).is_err());
        assert!(set_day_mood(&c, WED, Some(0), WED).is_err());
        // Wochenleiste kennt Tage mit Notiz – auch ohne Aufgaben
        let s = day_summaries(&c, WED, "2026-11-25").unwrap();
        assert_eq!(s.len(), 1);
        assert!(s[0].has_note && s[0].total == 0);
    }

    #[test]
    fn notes_written_ahead_are_flagged() {
        let c = conn();
        let future = (chrono::Local::now().date_naive() + chrono::Duration::days(3)).format("%Y-%m-%d").to_string();
        let today = local_today();
        set_day_note_text(&c, &future, "Erinnerung").unwrap();
        set_day_note_text(&c, &today, "Heute").unwrap();
        assert!(get_day_note(&c, &future).unwrap().unwrap().written_ahead);
        assert!(!get_day_note(&c, &today).unwrap().unwrap().written_ahead);
    }

    #[test]
    fn mood_reaches_stats_and_insights_but_text_never_does() {
        let c = conn();
        set_day_note_text(&c, TUE, "geheim").unwrap();
        set_day_mood(&c, TUE, Some(2), WED).unwrap();
        let st = stats(&c, WED, None).unwrap();
        assert_eq!(st.days.iter().find(|d| d.date == TUE).unwrap().mood, Some(2));
        let data = insight_data(&c, WED).unwrap();
        assert_eq!(data.moods, vec![FactMood { date: TUE.into(), mood: 2 }]);
        assert!(!serde_json::to_string(&data).unwrap().contains("geheim"), "Notiztext wird nie ausgewertet");
    }

    #[test]
    fn retention_removes_old_notes_and_postponements_but_never_future_notes() {
        let c = conn();
        set_day_note_text(&c, "2026-01-10", "alt").unwrap();
        set_day_note_text(&c, "2027-01-10", "Zukunft").unwrap();
        let a = create_task(&c, "A", Some("2026-01-10"), None).unwrap();
        move_task(&c, a.id, Some(WED), WED).unwrap();
        assert_eq!(retention_preview(&c, WED, 90).unwrap(), 1);
        apply_retention(&c, WED, 90).unwrap();
        assert!(get_day_note(&c, "2026-01-10").unwrap().is_none());
        assert!(get_day_note(&c, "2027-01-10").unwrap().is_some());
        assert!(list_postponed(&c, "2026-01-10").unwrap().is_empty());
        assert!(get_task(&c, a.id).is_ok(), "die offene Aufgabe selbst bleibt");
    }

    #[test]
    fn settings_validation() {
        let c = conn();
        set_setting(&c, "theme", "dark").unwrap();
        assert_eq!(get_settings(&c).unwrap()["theme"], "dark");
        assert!(set_setting(&c, "theme", "pink").is_err());
        assert!(set_setting(&c, "hack", "x").is_err());
        set_setting(&c, "day_close_hour", "21").unwrap();
        assert!(set_setting(&c, "day_close_hour", "24").is_err());
        assert!(set_setting(&c, "day_close_hour", "abends").is_err());
    }

    #[test]
    fn effort_is_validated_and_carried_along() {
        let mut c = conn();
        let g = create_task(&c, "Fahrrad", None, None).unwrap();
        set_task_difficulty(&c, g.id, Some(4)).unwrap();
        set_task_duration(&c, g.id, Some(45)).unwrap();
        assert!(set_task_difficulty(&c, g.id, Some(6)).is_err());
        assert!(set_task_difficulty(&c, g.id, Some(0)).is_err());
        assert!(set_task_duration(&c, g.id, Some(0)).is_err());
        let copy = copy_task(&mut c, g.id, Some(WED)).unwrap();
        assert_eq!((copy.difficulty, copy.duration_min), (Some(4), Some(45)));
        let moved = move_task(&c, copy.id, Some(THU), WED).unwrap();
        assert_eq!((moved.difficulty, moved.duration_min), (Some(4), Some(45)));
        set_task_duration(&c, g.id, None).unwrap();
        assert_eq!(get_task(&c, g.id).unwrap().duration_min, None);

        let t = create_template(&mut c, "Sport", None, WED).unwrap();
        set_template_difficulty(&c, t.id, Some(4)).unwrap();
        set_template_duration(&c, t.id, Some(30)).unwrap();
        ensure_day(&mut c, THU).unwrap();
        let inst = list_day(&c, THU).unwrap().into_iter().find(|x| x.kind == "daily").unwrap();
        assert_eq!((inst.difficulty, inst.duration_min), (Some(4), Some(30)));
    }

    #[test]
    fn missed_dailies_are_logged_for_stats() {
        let mut c = conn();
        create_template(&mut c, "Supplemente", None, MON).unwrap();
        let s = create_template(&mut c, "Sport", None, MON).unwrap();
        set_task_done(&c, list_day(&c, MON).unwrap()[1].id, true).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        // am Dienstag eine Routine absichtlich gelöscht → zählt nicht als verpasst
        let tue = list_day(&c, TUE).unwrap();
        delete_task(&c, tue.iter().find(|t| t.title == "Sport").unwrap().id).unwrap();
        ensure_day(&mut c, WED).unwrap();
        let st = stats(&c, WED, None).unwrap();
        let mon = st.days.iter().find(|d| d.date == MON).unwrap();
        assert_eq!((mon.total, mon.done, mon.missed), (1, 1, 1));
        let tue = st.days.iter().find(|d| d.date == TUE).unwrap();
        assert_eq!(tue.missed, 1, "nur Supplemente verpasst, gelöschtes Sport nicht");
        let sport = st.templates.iter().find(|t| t.template_id == s.id).unwrap();
        assert_eq!((sport.done, sport.missed), (1, 0));
    }

    #[test]
    fn stats_are_correct() {
        let mut c = conn();
        let cats = list_categories(&c).unwrap();
        let t = create_template(&mut c, "Lesen", None, MON).unwrap();
        // Lesen am Mo, Di, Mi erledigt → Serie 3
        for (i, d) in [MON, TUE, WED].iter().enumerate() {
            if i > 0 {
                ensure_day(&mut c, d).unwrap();
            }
            let id = list_day(&c, d).unwrap()[0].id;
            set_task_done(&c, id, true).unwrap();
        }
        let a = create_task(&c, "A", Some(TUE), Some(cats[0].id)).unwrap();
        set_task_difficulty(&c, a.id, Some(4)).unwrap();
        set_task_duration(&c, a.id, Some(60)).unwrap();
        set_task_done(&c, a.id, true).unwrap();
        create_task(&c, "B", Some(TUE), Some(cats[0].id)).unwrap();
        let g = create_task(&c, "Allgemein", None, None).unwrap();
        set_task_done(&c, g.id, true).unwrap();
        // allgemeine Aufgaben zählen am Tag des Erledigens – unabhängig vom echten Datum machen
        c.execute("UPDATE tasks SET done_at = '2026-11-18T10:00:00.000Z' WHERE id = ?1", [g.id]).unwrap();
        create_task(&c, "Zukunft", Some("2026-11-25"), None).unwrap();
        create_task(&c, "Weit weg", Some("2027-05-01"), None).unwrap();

        let st = stats(&c, WED, None).unwrap();
        let tue = st.days.iter().find(|d| d.date == TUE).unwrap();
        assert_eq!((tue.total, tue.done, tue.daily_total, tue.daily_done), (3, 2, 1, 1));
        assert_eq!((tue.minutes_planned, tue.minutes_done), (60, 60));
        assert!(st.days.iter().any(|d| d.date == "2026-11-25"), "nächste 14 Tage enthalten");
        assert!(!st.days.iter().any(|d| d.date == "2027-05-01"), "weiter entfernte Zukunft nicht");
        let lesen = st.templates.iter().find(|x| x.template_id == t.id).unwrap();
        assert_eq!((lesen.current_streak, lesen.best_streak, lesen.done), (3, 3, 3));
        assert_eq!(st.difficulty[3], 1);
        assert_eq!(st.general_done, 1);
        let school = st.categories.iter().find(|x| x.category_id == Some(cats[0].id)).unwrap();
        assert_eq!((school.done, school.minutes), (1, 60));
        assert_eq!(st.hours.iter().sum::<i64>(), 5, "4 erledigte Tagesaufgaben + 1 allgemeine");
        assert_eq!(st.active_templates, 1);

        // Zeitraum: nur ab Mittwoch
        let st = stats(&c, WED, Some(WED)).unwrap();
        assert_eq!(st.templates[0].done, 1);
        assert!(st.categories.iter().all(|x| x.category_id != Some(cats[0].id)));
    }

    #[test]
    fn streak_logic() {
        use std::collections::BTreeSet;
        let d = |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
        let set = |xs: &[&str]| xs.iter().map(|s| d(s)).collect::<BTreeSet<NaiveDate>>();
        // jeden Tag geplant: 10.–12. und 16.–17. erledigt, 13.–15. verpasst
        let done = set(&["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-16", "2026-11-17"]);
        let mut planned = done.clone();
        planned.extend(set(&["2026-11-13", "2026-11-14", "2026-11-15", "2026-11-18"]));
        // heute (18.) noch offen → Serie zählt bis gestern
        assert_eq!(planned_streaks(&planned, &done, d("2026-11-18")), (2, 3));
        let mut done2 = done.clone();
        done2.insert(d("2026-11-18"));
        assert_eq!(planned_streaks(&planned, &done2, d("2026-11-18")), (3, 3));
        // ein verpasster geplanter Tag beendet die Serie
        let mut planned3 = planned.clone();
        planned3.insert(d("2026-11-19"));
        assert_eq!(planned_streaks(&planned3, &done2, d("2026-11-20")), (0, 3), "verpasst beendet die Serie");
        assert_eq!(planned_streaks(&BTreeSet::new(), &BTreeSet::new(), d("2026-11-20")), (0, 0));
        // nur Mo/Mi/Fr geplant: Tage dazwischen unterbrechen die Serie nicht
        let mwf = set(&["2026-11-09", "2026-11-11", "2026-11-13", "2026-11-16"]);
        assert_eq!(planned_streaks(&mwf, &mwf, d("2026-11-17")), (4, 4));
    }

    #[test]
    fn retention_deletes_only_old_completed_history() {
        let mut c = conn();
        let old_done = create_task(&c, "Alt erledigt", Some("2026-01-10"), None).unwrap();
        set_task_done(&c, old_done.id, true).unwrap();
        let old_open = create_task(&c, "Alt offen", Some("2026-01-10"), None).unwrap();
        let new_done = create_task(&c, "Neu erledigt", Some("2026-11-01"), None).unwrap();
        set_task_done(&c, new_done.id, true).unwrap();
        c.execute("INSERT INTO missed_dailies (date, title) VALUES ('2026-01-11', 'x')", []).unwrap();
        assert_eq!(retention_preview(&c, WED, 90).unwrap(), 2);
        assert_eq!(apply_retention(&c, WED, 90).unwrap(), 2);
        assert!(get_task(&c, old_done.id).is_err());
        assert!(get_task(&c, old_open.id).is_ok(), "offene Aufgaben bleiben immer");
        assert!(get_task(&c, new_done.id).is_ok());
        // Einstellung wirkt automatisch beim Tageswechsel
        set_setting(&c, "history_retention", "90").unwrap();
        let x = create_task(&c, "Mai", Some("2026-05-01"), None).unwrap();
        set_task_done(&c, x.id, true).unwrap();
        ensure_day(&mut c, THU).unwrap();
        assert!(get_task(&c, x.id).is_err());
        assert!(set_setting(&c, "history_retention", "5").is_err());
    }

    #[test]
    fn deleted_content_is_overwritten_on_disk() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.sqlite");
        let mut c = db::open(&path).unwrap();
        db::migrate(&mut c).unwrap();
        let t = create_task(&c, "GEHEIMNIS-XYZ-4711", None, None).unwrap();
        update_task_notes(&c, t.id, "GEHEIMNIS-XYZ-4711 Notiz").unwrap();
        delete_task(&c, t.id).unwrap();
        purge_deleted(&c).unwrap();
        c.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).unwrap();
        drop(c);
        let bytes = std::fs::read(&path).unwrap();
        let needle = b"GEHEIMNIS-XYZ-4711";
        assert!(!bytes.windows(needle.len()).any(|w| w == needle), "gelöschter Text noch in der Datei");
    }

    /// Größenmessung: `cargo test measure_size -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn measure_size() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("size.sqlite");
        let mut c = db::open(&path).unwrap();
        db::migrate(&mut c).unwrap();
        for i in 0..5 {
            create_template(&mut c, &format!("Routine {i}"), None, "2016-01-01").unwrap();
        }
        let start = NaiveDate::parse_from_str("2016-01-01", "%Y-%m-%d").unwrap();
        for year in 1..=10 {
            let tx = c.transaction().unwrap();
            for d in 0..365 {
                let day = (start + chrono::Duration::days((year - 1) * 365 + d)).format("%Y-%m-%d").to_string();
                generate_for_date(&tx, &day, None).unwrap();
                for k in 0..10 {
                    let t = create_task(&tx, &format!("Aufgabe Nummer {k} mit etwas längerem Titel"), Some(&day), Some(1)).unwrap();
                    update_task_notes(&tx, t.id, "Eine kurze Notiz zu dieser Aufgabe, wie man sie öfter schreibt.").unwrap();
                    set_task_duration(&tx, t.id, Some(30)).unwrap();
                    set_task_difficulty(&tx, t.id, Some(5)).unwrap();
                    for s in 0..3 {
                        add_subtask(&tx, t.id, &format!("Unteraufgabe {s}")).unwrap();
                    }
                    set_task_done(&tx, t.id, true).unwrap();
                }
            }
            tx.commit().unwrap();
            c.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())).unwrap();
            let size = std::fs::metadata(&path).unwrap().len();
            let tasks: i64 = c.query_row("SELECT COUNT(*) FROM tasks", [], |r| r.get(0)).unwrap();
            let start_t = std::time::Instant::now();
            stats(&c, &(start + chrono::Duration::days(year * 365)).format("%Y-%m-%d").to_string(), None).unwrap();
            println!("Jahr {year:2}: {tasks:6} Aufgaben, {:6.2} MB, Statistik in {:?}", size as f64 / 1e6, start_t.elapsed());
        }
    }

    #[test]
    fn insight_data_reads_local_times() {
        let mut c = conn();
        create_template(&mut c, "Sport", None, MON).unwrap();
        let t = create_task(&c, "Mathe", Some(MON), None).unwrap();
        set_task_difficulty(&c, t.id, Some(3)).unwrap();
        add_subtask(&c, t.id, "x").unwrap();
        update_task_notes(&c, t.id, "Notiz").unwrap();
        set_task_done(&c, t.id, true).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        let d = insight_data(&c, TUE).unwrap();
        let m = d.tasks.iter().find(|x| x.title == "Mathe").unwrap();
        assert!(m.done && m.notes && m.subtasks == 1 && m.difficulty == Some(3));
        let at = m.done_at.as_deref().unwrap();
        assert_eq!(at.len(), 16, "lokale Zeit im Format YYYY-MM-DD HH:MM: {at}");
        assert_eq!(m.created, local_today());
        assert_eq!(d.missed.len(), 1, "Sport am Montag verpasst");
        assert!(d.tasks.iter().any(|x| x.daily && x.date.as_deref() == Some(TUE)));
    }

    #[test]
    fn create_task_with_effort_is_validated() {
        let c = conn();
        let sport = list_categories(&c).unwrap()[2].id;
        let t = create_task_with(&c, "Gym", Some(WED), Some(sport), Some(3), Some(60), Place::End).unwrap();
        assert_eq!((t.category_id, t.difficulty, t.duration_min), (Some(sport), Some(3), Some(60)));
        assert!(create_task_with(&c, "Gym", Some(WED), None, Some(11), None, Place::End).is_err());
        assert!(create_task_with(&c, "Gym", Some(WED), None, None, Some(0), Place::End).is_err());
        assert!(create_task_with(&c, "Gym", None, Some(9999), None, None, Place::End).is_err());
        assert_eq!(list_day(&c, WED).unwrap().len(), 1, "fehlgeschlagene Versuche legen nichts an");
    }

    #[test]
    fn presets_offer_the_average_measured_duration() {
        let c = conn();
        let timed = |title: &str, day: &str, min: i64, done_at: &str| {
            let t = create_task_with(&c, title, Some(day), None, None, Some(60), Place::End).unwrap();
            set_task_done(&c, t.id, true).unwrap();
            c.execute("UPDATE tasks SET done_at = ?1 WHERE id = ?2", params![done_at, t.id]).unwrap();
            c.execute(
                "INSERT INTO work_sessions (task_id, started_at, ended_at, manual_sec, day) VALUES (?1, ?2, ?2, ?3, ?4)",
                params![t.id, done_at, min * 60, day],
            )
            .unwrap();
        };
        // eine Messung reicht nicht
        timed("Gym", MON, 80, "2026-11-16T10:00:00.000Z");
        let p = task_presets(&c).unwrap();
        assert_eq!((p[0].measured_min, p[0].measured_count), (None, 0));
        timed("gym", TUE, 100, "2026-11-17T10:00:00.000Z");
        let p = task_presets(&c).unwrap();
        assert_eq!((p[0].measured_min, p[0].measured_count), (Some(90), 2), "Ø 90 min, Schätzung bleibt 60");
        assert_eq!(p[0].duration_min, Some(60));
        // nur die letzten 5 zählen
        for (i, day) in ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"].iter().enumerate() {
            timed("Gym", day, 30, &format!("{day}T10:0{i}:00.000Z"));
        }
        let p = task_presets(&c).unwrap();
        assert_eq!((p[0].measured_min, p[0].measured_count), (Some(30), 5));
    }

    #[test]
    fn estimate_factor_needs_enough_measurements() {
        let c = conn();
        let timed = |i: usize, est: i64, worked_min: i64| {
            let t = create_task_with(&c, &format!("A{i}"), Some(MON), None, None, Some(est), Place::End).unwrap();
            set_task_done(&c, t.id, true).unwrap();
            c.execute(
                "INSERT INTO work_sessions (task_id, started_at, ended_at, manual_sec, day) VALUES (?1, 'x', 'x', ?2, ?3)",
                params![t.id, worked_min * 60, MON],
            )
            .unwrap();
        };
        for i in 0..7 {
            timed(i, 30, 39);
        }
        assert_eq!(estimate_factor(&c).unwrap(), None, "erst ab 8 Messungen");
        timed(7, 60, 78);
        let f = estimate_factor(&c).unwrap().unwrap();
        assert_eq!(f.n, 8);
        assert!((f.factor - 1.3).abs() < 1e-9, "{}", f.factor);
        // Tagesübersicht: geplante Minuten ohne Übersprungenes
        let s = day_summaries(&c, MON, MON).unwrap();
        assert_eq!(s[0].minutes_planned, 7 * 30 + 60);
    }

    #[test]
    fn presets_take_the_latest_task_with_values_per_title() {
        let c = conn();
        let cats = list_categories(&c).unwrap();
        let (sport, privat) = (cats[2].id, cats[1].id);
        create_task_with(&c, "Gym", Some(MON), Some(privat), Some(3), Some(30), Place::End).unwrap();
        create_task_with(&c, "gym ", Some(TUE), Some(sport), Some(3), Some(60), Place::End).unwrap();
        // jüngste „Gym“ ganz ohne Werte: liefert nichts, zählt aber mit
        create_task(&c, "GYM", Some(WED), None).unwrap();
        create_task(&c, "Einkaufen", Some(WED), None).unwrap();
        create_task_with(&c, "Übung", None, None, Some(4), None, Place::End).unwrap();
        create_task_with(&c, "übung", Some(WED), None, None, Some(15), Place::End).unwrap();
        let gone = create_task_with(&c, "Zahnarzt", Some(WED), None, None, Some(45), Place::End).unwrap();
        delete_task(&c, gone.id).unwrap();

        let p = task_presets(&c).unwrap();
        let titles: Vec<_> = p.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(titles, ["übung", "gym"], "neueste zuerst, ohne Werte und gelöscht fehlen");
        let gym = &p[1];
        assert_eq!((gym.category_id, gym.difficulty, gym.duration_min), (Some(sport), Some(3), Some(60)));
        assert_eq!(gym.date.as_deref(), Some(TUE));
        assert_eq!(gym.uses, 3);
        // Umlaute werden unabhängig von Groß-/Kleinschreibung zusammengefasst
        assert_eq!((p[0].difficulty, p[0].duration_min, p[0].uses), (None, Some(15), 2));
    }

    #[test]
    fn presets_include_daily_instances_and_general_tasks() {
        let mut c = conn();
        let tpl = create_template(&mut c, "Lesen", None, MON).unwrap();
        set_template_duration(&c, tpl.id, Some(20)).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        create_task_with(&c, "Fahrrad reparieren", None, None, Some(5), None, Place::End).unwrap();
        let p = task_presets(&c).unwrap();
        let lesen = p.iter().find(|p| p.title == "Lesen").expect("Routine liefert Werte");
        assert_eq!((lesen.duration_min, lesen.date.as_deref()), (Some(20), Some(TUE)));
        let rad = p.iter().find(|p| p.title == "Fahrrad reparieren").unwrap();
        assert_eq!(rad.difficulty, Some(5));
        assert!(rad.date.is_some(), "allgemeine Aufgabe: Tag des Anlegens");
    }

    #[test]
    fn missed_daily_with_measured_time_keeps_the_time() {
        let mut c = conn();
        let tpl = create_template(&mut c, "Gym", None, MON).unwrap();
        let gym = list_day(&c, MON).unwrap()[0].clone();
        set_worked_time(&c, gym.id, 45 * 60, THU).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        // aus den Listen verschwunden, als verpasst gezählt …
        assert!(list_day(&c, MON).unwrap().is_empty());
        let s = stats(&c, TUE, None).unwrap();
        assert!(s.days.iter().all(|d| d.date != MON || (d.total == 0 && d.missed == 1)));
        assert_eq!(s.templates.iter().find(|t| t.template_id == tpl.id).unwrap().missed, 1);
        // … aber die Zeit bleibt – mit Titel, für die Arbeitszeit-Statistik
        let data = insight_data(&c, TUE).unwrap();
        assert_eq!(data.work.iter().map(|w| w.seconds).sum::<i64>(), 45 * 60);
        let t = data.tasks.iter().find(|t| t.id == gym.id).unwrap();
        assert!(t.missed && !t.done);
        assert!(day_summaries(&c, MON, MON).unwrap().is_empty());
        // ohne Zeit wird wie bisher gelöscht; erneutes Vorbereiten zählt nichts doppelt
        ensure_day(&mut c, WED).unwrap();
        ensure_day(&mut c, WED).unwrap();
        assert_eq!(stats(&c, WED, None).unwrap().days.iter().map(|d| d.missed).sum::<i64>(), 2);
        // Aufbewahrung räumt ausgeblendete Routinen mit auf
        assert!(retention_preview(&c, "2027-06-01", 90).unwrap() >= 1);
    }

    #[test]
    fn daily_in_progress_over_midnight_stays_until_done() {
        let mut c = conn();
        create_template(&mut c, "Gym", None, MON).unwrap();
        let gym = list_day(&c, MON).unwrap()[0].clone();
        start_work(&mut c, gym.id, MON).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        // bleibt an ihrem Tag, in Arbeit, und erscheint bei „Offen von früheren Tagen“
        let still = get_task(&c, gym.id).unwrap();
        assert!(still.in_progress && still.date.as_deref() == Some(MON));
        assert_eq!(list_overdue(&c, TUE).unwrap().iter().map(|t| t.id).collect::<Vec<_>>(), [gym.id]);
        // Pausieren und Weitermachen geht – ohne Verschieben
        pause_work(&c, gym.id).unwrap();
        start_work(&mut c, gym.id, TUE).unwrap();
        assert_eq!(get_task(&c, gym.id).unwrap().date.as_deref(), Some(MON));
        // Abhaken zählt am eigenen Tag
        complete_today(&mut c, gym.id, TUE).unwrap();
        let done = get_task(&c, gym.id).unwrap();
        assert!(done.done && !done.in_progress && done.date.as_deref() == Some(MON));
        let s = stats(&c, TUE, None).unwrap();
        let mon = s.days.iter().find(|d| d.date == MON).unwrap();
        assert_eq!((mon.daily_done, mon.missed), (1, 0));
    }

    #[test]
    fn daily_left_in_progress_and_stopped_counts_as_missed() {
        let mut c = conn();
        create_template(&mut c, "Gym", None, MON).unwrap();
        let gym = list_day(&c, MON).unwrap()[0].clone();
        start_work(&mut c, gym.id, MON).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        stop_work(&c, gym.id).unwrap();
        retire_past_dailies(&c, TUE).unwrap();
        assert!(get_task(&c, gym.id).is_err(), "ausgeblendet");
        assert_eq!(stats(&c, TUE, None).unwrap().days.iter().find(|d| d.date == MON).unwrap().missed, 1);
        // eine andere Aufgabe zu starten beendet „In Arbeit“ der gestrigen Routine ebenso
        let tpl = create_template(&mut c, "Lesen", None, TUE).unwrap();
        let lesen = list_day(&c, TUE).unwrap().into_iter().find(|t| t.title == "Lesen").unwrap();
        start_work(&mut c, lesen.id, TUE).unwrap();
        ensure_day(&mut c, WED).unwrap();
        assert!(get_task(&c, lesen.id).is_ok(), "noch in Arbeit");
        let other = create_task(&c, "Mails", Some(WED), None).unwrap();
        start_work(&mut c, other.id, WED).unwrap();
        assert!(get_task(&c, lesen.id).is_err());
        let s = stats(&c, WED, None).unwrap();
        assert_eq!(s.templates.iter().find(|t| t.template_id == tpl.id).unwrap().missed, 1);
    }

    #[test]
    fn deleted_templates_keep_their_history() {
        let mut c = conn();
        let tpl = create_template(&mut c, "Gym", None, MON).unwrap();
        let gym = list_day(&c, MON).unwrap()[0].clone();
        set_task_done(&c, gym.id, true).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        let today_gym = list_day(&c, TUE).unwrap()[0].clone();
        assert!(!today_gym.template_deleted);
        delete_template(&c, tpl.id).unwrap();
        assert!(get_task(&c, today_gym.id).unwrap().template_deleted, "Instanz kennt die gelöschte Vorlage");
        assert!(list_templates(&c).unwrap().is_empty());
        assert!(list_template_history(&c).unwrap()[0].deleted);
        // wird nicht mehr erzeugt und lässt sich nicht wieder einschalten
        ensure_day(&mut c, WED).unwrap();
        assert!(list_day(&c, WED).unwrap().is_empty());
        assert!(set_template_active(&mut c, tpl.id, true, WED).is_err());
        let s = stats(&c, WED, None).unwrap();
        let t = s.templates.iter().find(|t| t.template_id == tpl.id).expect("Verlauf bleibt");
        assert!(t.deleted && t.done == 1 && t.missed == 1);
        assert_eq!(s.active_templates, 0);
        // im gewählten Zeitraum ohne Verlauf: nicht aufgeführt
        assert!(stats(&c, WED, Some(WED)).unwrap().templates.is_empty());
        // eine Vorlage ohne jeden Verlauf verschwindet ganz
        let fresh = create_template(&mut c, "Neu", None, WED).unwrap();
        let inst = list_day(&c, WED).unwrap()[0].clone();
        delete_task(&c, inst.id).unwrap();
        purge_deleted(&c).unwrap();
        delete_template(&c, fresh.id).unwrap();
        assert!(list_template_history(&c).unwrap().iter().all(|t| t.id != fresh.id));
    }

    #[test]
    fn orphaned_dailies_are_recovered_by_title() {
        let mut c = conn();
        let old = create_template(&mut c, "Gym", None, MON).unwrap();
        let gym = list_day(&c, MON).unwrap()[0].clone();
        set_task_done(&c, gym.id, true).unwrap();
        let lesen = create_template(&mut c, "Lesen", None, MON).unwrap();
        ensure_day(&mut c, TUE).unwrap(); // „Lesen“ am Montag verpasst
        // so hat Version 1.2 gelöscht: Verknüpfungen gehen verloren
        c.execute("DELETE FROM daily_templates WHERE id IN (?1, ?2)", params![old.id, lesen.id]).unwrap();
        // „gym“ wurde danach neu angelegt
        let again = create_template(&mut c, "gym", None, WED).unwrap();
        recover_orphan_dailies(&c).unwrap();
        assert_eq!(get_task(&c, gym.id).unwrap().template_id, Some(again.id), "gleichnamige Vorlage übernimmt");
        let hist = list_template_history(&c).unwrap();
        let rec = hist.iter().find(|t| t.title == "Lesen").expect("neue, gelöschte Vorlage");
        assert!(rec.deleted && !rec.active);
        let s = stats(&c, WED, None).unwrap();
        assert_eq!(s.templates.iter().find(|t| t.template_id == rec.id).unwrap().missed, 1);
        assert_eq!(s.templates.iter().find(|t| t.template_id == again.id).unwrap().done, 1);
    }

    #[test]
    fn skipped_titles_group_umlauts_case_insensitively() {
        let mut c = conn();
        for (t, d) in [("Übung", MON), ("übung ", TUE), ("Lesen", MON)] {
            let task = create_task(&c, t, Some(d), None).unwrap();
            skip_tasks(&mut c, &[task.id], None, WED).unwrap();
        }
        let s = stats(&c, WED, None).unwrap();
        assert_eq!(s.skipped_titles[0].title, "Übung");
        assert_eq!((s.skipped_titles[0].skipped, s.skipped_titles[0].total), (2, 2));
        assert_eq!(s.skipped_titles.len(), 2);
    }

    #[test]
    fn open_counts_match_the_lists() {
        let mut c = conn();
        let a = create_task(&c, "A", Some(WED), None).unwrap();
        let b = create_task(&c, "B", Some(WED), None).unwrap();
        create_task(&c, "C", Some(WED), None).unwrap();
        create_task(&c, "G1", None, None).unwrap();
        let g2 = create_task(&c, "G2", None, None).unwrap();
        set_task_done(&c, a.id, true).unwrap();
        skip_tasks(&mut c, &[b.id], None, WED).unwrap();
        set_task_done(&c, g2.id, true).unwrap();
        assert_eq!(open_counts(&c, WED).unwrap(), OpenCounts { today: 1, general: 1 });
    }

    #[test]
    fn done_minutes_per_day() {
        let c = conn();
        let a = create_task_with(&c, "A", Some(MON), None, None, Some(30), Place::End).unwrap();
        let b = create_task_with(&c, "B", Some(MON), None, None, Some(45), Place::End).unwrap();
        create_task_with(&c, "C", Some(TUE), None, None, Some(60), Place::End).unwrap();
        set_task_done(&c, a.id, true).unwrap();
        set_task_done(&c, b.id, true).unwrap();
        let m = done_minutes(&c, MON, WED).unwrap();
        assert_eq!(m, vec![DayMinutes { date: MON.into(), minutes: 75 }]);
    }

    #[test]
    fn manual_time_counts_on_the_day_of_the_task_never_in_the_future() {
        let c = conn();
        let past = create_task(&c, "Gestern", Some(TUE), None).unwrap();
        let future = create_task(&c, "Freitag", Some("2026-11-20"), None).unwrap();
        let general = create_task(&c, "Irgendwann", None, None).unwrap();
        set_worked_time(&c, past.id, 45 * 60, WED).unwrap();
        set_worked_time(&c, future.id, 10 * 60, WED).unwrap();
        set_worked_time(&c, general.id, 20 * 60, WED).unwrap();
        let day_of = |id: i64| {
            insight_data(&c, WED).unwrap().work.into_iter().find(|w| w.task_id == id).unwrap().day
        };
        assert_eq!(day_of(past.id).as_deref(), Some(TUE), "am Tag der Aufgabe");
        assert_eq!(day_of(future.id).as_deref(), Some(WED), "nie in der Zukunft");
        assert_eq!(day_of(general.id).as_deref(), Some(WED), "allgemein: Tag des Eintragens");
        // gemessene Sitzungen haben keinen festen Tag (sie werden nach Uhrzeit aufgeteilt)
        assert!(insight_data(&c, WED).unwrap().work.iter().all(|w| w.manual == w.day.is_some()));
    }

    #[test]
    fn old_manual_entries_get_their_day() {
        let c = conn();
        let past = create_task(&c, "Alt", Some("2026-11-10"), None).unwrap();
        let later = create_task(&c, "Später", Some("2026-12-01"), None).unwrap();
        for id in [past.id, later.id] {
            c.execute(
                "INSERT INTO work_sessions (task_id, started_at, ended_at, manual_sec) VALUES (?1, '2026-11-18T12:00:00.000Z', '2026-11-18T12:00:00.000Z', 600)",
                [id],
            )
            .unwrap();
        }
        c.execute_batch(crate::db::BACKFILL_V7).unwrap();
        let work = insight_data(&c, WED).unwrap().work;
        let day = |id: i64| work.iter().find(|w| w.task_id == id).unwrap().day.clone();
        assert_eq!(day(past.id).as_deref(), Some("2026-11-10"));
        assert_eq!(day(later.id).as_deref(), Some(WED), "Aufgabe lag in der Zukunft → Tag des Eintragens");
    }

    #[test]
    fn work_for_day_finds_every_task_with_time_on_that_day() {
        let c = conn();
        let ins = |id: i64, start: &str, end: Option<&str>| {
            c.execute(
                "INSERT INTO work_sessions (task_id, started_at, ended_at) VALUES (?1, ?2, ?3)",
                params![id, start, end],
            )
            .unwrap();
        };
        // lokale Zeiten: Testumgebung kann jede Zeitzone haben → mittags, weit weg von Mitternacht
        let to_utc = |local: &str| {
            let n = chrono::NaiveDateTime::parse_from_str(local, "%Y-%m-%d %H:%M").unwrap();
            n.and_local_timezone(chrono::Local).unwrap().with_timezone(&chrono::Utc).format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
        };
        let a = create_task(&c, "Mi gearbeitet", Some(WED), None).unwrap();
        let b = create_task(&c, "Di und Mi", Some(TUE), None).unwrap();
        let g = create_task(&c, "Allgemein", None, None).unwrap();
        let n = create_task(&c, "Über Nacht", Some(TUE), None).unwrap();
        let x = create_task(&c, "Nur Montag", Some(MON), None).unwrap();
        ins(a.id, &to_utc(&format!("{WED} 10:00")), Some(&to_utc(&format!("{WED} 11:00"))));
        ins(b.id, &to_utc(&format!("{TUE} 10:00")), Some(&to_utc(&format!("{TUE} 11:00"))));
        ins(b.id, &to_utc(&format!("{WED} 14:00")), Some(&to_utc(&format!("{WED} 14:30"))));
        ins(n.id, &to_utc(&format!("{TUE} 23:30")), Some(&to_utc(&format!("{WED} 00:30"))));
        ins(x.id, &to_utc(&format!("{MON} 10:00")), Some(&to_utc(&format!("{MON} 11:00"))));
        set_worked_time(&c, g.id, 20 * 60, WED).unwrap();
        let ids = |d: &str| {
            let mut v: Vec<i64> = work_for_day(&c, d).unwrap().iter().map(|w| w.task_id).collect();
            v.sort();
            v.dedup();
            v
        };
        let mut wed = vec![a.id, b.id, g.id, n.id];
        wed.sort();
        assert_eq!(ids(WED), wed, "inkl. allgemeiner Aufgabe, Nachtrag und Sitzung über Mitternacht");
        assert_eq!(work_for_day(&c, WED).unwrap().iter().filter(|w| w.task_id == b.id).count(), 2, "ganze Aufgabe");
        let mut tue = vec![b.id, n.id];
        tue.sort();
        assert_eq!(ids(TUE), tue);
        assert!(work_for_day(&c, "2026-13-01").is_err());
    }

    #[test]
    fn copy_to_another_day_or_to_general_keeps_the_original() {
        let mut c = conn();
        let sport = list_categories(&c).unwrap()[2].id;
        let t = create_task_with(&c, "Bewerbung", Some(WED), Some(sport), Some(4), Some(60), Place::End).unwrap();
        add_subtask(&c, t.id, "Anschreiben").unwrap();
        set_subtask_done(&c, get_task(&c, t.id).unwrap().subtasks[0].id, true).unwrap();
        set_worked_time(&c, t.id, 30 * 60, WED).unwrap();
        start_work(&mut c, t.id, WED).unwrap();
        // „Auch morgen“: Kopie offen, ohne Zeit, Unteraufgaben unerledigt; das Original bleibt in Arbeit
        let copy = copy_task(&mut c, t.id, Some(THU)).unwrap();
        assert_eq!((copy.date.as_deref(), copy.done, copy.in_progress, copy.worked_sec), (Some(THU), false, false, 0));
        assert_eq!((copy.category_id, copy.difficulty, copy.duration_min), (Some(sport), Some(4), Some(60)));
        assert!(!copy.subtasks[0].done);
        let orig = get_task(&c, t.id).unwrap();
        assert!(orig.in_progress && orig.date.as_deref() == Some(WED));
        assert_eq!(orig.planned_dates, vec![THU.to_string()], "Original zeigt „eingeplant: morgen“");
        // keine Verschiebung – heute zählt die Aufgabe weiter normal
        assert!(list_postponed(&c, WED).unwrap().is_empty());
        // nach Allgemein kopieren
        let g = copy_task(&mut c, t.id, None).unwrap();
        assert!(g.date.is_none());
        assert_eq!(list_general(&c).unwrap().len(), 1);
        assert!(copy_task(&mut c, g.id, None).is_err(), "allgemein → allgemein ist kein Kopieren");
        assert!(copy_task(&mut c, t.id, Some("2026-13-01")).is_err());
    }

    #[test]
    fn many_tasks_perform_well() {
        let mut c = conn();
        let tx = c.transaction().unwrap();
        for i in 0..20_000 {
            let date = format!("2026-{:02}-{:02}", 1 + (i % 12), 1 + (i % 28));
            create_task(&tx, &format!("Aufgabe {i}"), Some(&date), None).unwrap();
        }
        tx.commit().unwrap();
        let start = std::time::Instant::now();
        for _ in 0..100 {
            list_day(&c, WED).unwrap();
            day_summaries(&c, MON, "2026-11-24").unwrap();
            list_general(&c).unwrap();
        }
        // Debug-Build: 100 Ansichtswechsel mit 20 000 Aufgaben in der Datenbank
        assert!(start.elapsed().as_millis() < 1500, "zu langsam: {:?}", start.elapsed());

        // Vorschläge werden beim Fokussieren der Eingabe geladen
        let start = std::time::Instant::now();
        for _ in 0..10 {
            task_presets(&c).unwrap();
        }
        assert!(start.elapsed().as_millis() < 1500, "Vorschläge zu langsam: {:?}", start.elapsed());
    }
}

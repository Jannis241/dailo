//! Sämtliche Datenoperationen von Dailo.
//!
//! Wichtige Unterscheidungen:
//! * **Erstellen** (`create_task`) legt eine völlig neue Aufgabe an.
//! * **Verschieben** (`move_task`) ändert nur das Datum derselben Aufgabe –
//!   Titel, Notizen, Kategorie, Unteraufgaben und Erledigt-Status bleiben erhalten.
//! * **Kopieren** (`copy_task_to_day`) erzeugt eine neue, unabhängige Aufgabe;
//!   das Original bleibt unverändert bestehen.
//!
//! Daily-Vorlagen (`daily_templates`) sind Vorlagen. Für jeden Tag wird aus jeder
//! aktiven Vorlage genau eine eigenständige Aufgabe (`kind = 'daily'`) erzeugt.

use crate::error::{AppError, AppResult};
use crate::models::*;
use chrono::NaiveDate;
use rusqlite::{params, Connection, ToSql};
use std::collections::HashMap;

pub const CATEGORY_COLORS: &[&str] = &[
    "red", "orange", "amber", "green", "teal", "sky", "blue", "indigo", "violet", "pink", "slate",
];

pub fn now() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// Das aktuelle *lokale* Datum (Zeitzone des Systems) als `YYYY-MM-DD`.
pub fn local_today() -> String {
    chrono::Local::now().date_naive().format("%Y-%m-%d").to_string()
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
                t.template_id, t.source_task_id, t.difficulty, t.duration_min
         FROM tasks t
         WHERE t.deleted_at IS NULL AND ({filter})
         ORDER BY t.date, t.position, t.id"
    );
    let mut stmt = conn.prepare(&sql)?;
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
         WHERE t.deleted_at IS NULL AND ({filter})
         ORDER BY s.position, s.id"
    );
    let mut stmt = conn.prepare(&sql)?;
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
           AND t.deleted_at IS NULL AND ({filter})
         ORDER BY c.date"
    );
    let mut stmt = conn.prepare(&sql)?;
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

/// Unerledigte manuelle Aufgaben vergangener Tage.
pub fn list_overdue(conn: &Connection, today: &str) -> AppResult<Vec<Task>> {
    check_date(today)?;
    query_tasks(
        conn,
        "t.kind = 'manual' AND t.done = 0 AND t.date IS NOT NULL AND t.date < ?1",
        &[&today],
    )
}

pub fn day_summaries(conn: &Connection, from: &str, to: &str) -> AppResult<Vec<DaySummary>> {
    check_date(from)?;
    check_date(to)?;
    let mut stmt = conn.prepare(
        "SELECT date, COUNT(*), COALESCE(SUM(done), 0) FROM tasks
         WHERE deleted_at IS NULL AND date BETWEEN ?1 AND ?2
         GROUP BY date ORDER BY date",
    )?;
    let rows = stmt.query_map([from, to], |r| {
        Ok(DaySummary {
            date: r.get(0)?,
            total: r.get(1)?,
            done: r.get(2)?,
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

/// Position für eine manuelle Aufgabe, die neu auf einem Tag landet (erstellt,
/// verschoben oder eingeplant): direkt hinter der letzten manuellen Aufgabe –
/// also über den Daily Aufgaben, die standardmäßig unten stehen.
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
            // nachfolgende Aufgaben (z. B. die Dailys) eine Stelle nach unten rücken
            conn.execute(
                "UPDATE tasks SET position = position + 1 WHERE date = ?1 AND position > ?2",
                params![d, p],
            )?;
            Ok(p + 1)
        }
        // noch keine manuelle Aufgabe: ganz nach oben (vor die Dailys)
        None => Ok(conn.query_row(
            "SELECT COALESCE(MIN(position), 1) - 1 FROM tasks WHERE date = ?1 AND deleted_at IS NULL",
            [d],
            |r| r.get(0),
        )?),
    }
}

/// Erstellt eine neue manuelle Aufgabe. `date = None` → allgemeine Aufgabe.
pub fn create_task(
    conn: &Connection,
    title: &str,
    date: Option<&str>,
    category_id: Option<i64>,
) -> AppResult<Task> {
    let title = clean_title(title)?;
    if let Some(d) = date {
        check_date(d)?;
    }
    check_category(conn, category_id)?;
    let pos = insert_position(conn, date)?;
    let now = now();
    conn.execute(
        "INSERT INTO tasks (title, category_id, date, position, kind, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'manual', ?5, ?5)",
        params![title, category_id, date, pos, now],
    )?;
    get_task(conn, conn.last_insert_rowid())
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

pub fn set_task_done(conn: &Connection, id: i64, done: bool) -> AppResult<()> {
    let now = now();
    let done_at: Option<&str> = if done { Some(&now) } else { None };
    touch_task(
        conn,
        "UPDATE tasks SET done = ?1, done_at = ?2, updated_at = ?3 WHERE id = ?4 AND deleted_at IS NULL",
        &[&done, &done_at, &now, &id],
    )
}

fn check_effort(difficulty: Option<i64>, duration_min: Option<i64>) -> AppResult<()> {
    if let Some(d) = difficulty {
        if !(1..=10).contains(&d) {
            return Err(AppError::msg("Die Schwierigkeit muss zwischen 1 und 10 liegen."));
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
    )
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
pub fn move_task(conn: &Connection, id: i64, date: Option<&str>) -> AppResult<Task> {
    if let Some(d) = date {
        check_date(d)?;
    }
    let task = get_task(conn, id)?;
    if task.kind == "daily" {
        return Err(AppError::msg(
            "Daily Aufgaben bleiben an ihrem Tag und können nicht verschoben werden.",
        ));
    }
    if task.date.as_deref() == date {
        return Ok(task);
    }
    let pos = insert_position(conn, date)?;
    conn.execute(
        "UPDATE tasks SET date = ?1, position = ?2, updated_at = ?3 WHERE id = ?4",
        params![date, pos, now(), id],
    )?;
    get_task(conn, id)
}

/// **Kopiert** eine Aufgabe (z. B. eine allgemeine Aufgabe) auf einen Tag.
/// Die Kopie ist eine neue, unabhängige Aufgabe mit eigenen Unteraufgaben
/// (alle unerledigt). Das Original bleibt unverändert.
pub fn copy_task_to_day(conn: &mut Connection, id: i64, date: &str) -> AppResult<Task> {
    check_date(date)?;
    let tx = conn.transaction()?;
    let src = get_task(&tx, id)?;
    let pos = insert_position(&tx, Some(date))?;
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
// Daily-Vorlagen
// ---------------------------------------------------------------------------

pub fn list_templates(conn: &Connection) -> AppResult<Vec<Template>> {
    let mut stmt = conn.prepare(
        "SELECT id, title, notes, category_id, active, position, difficulty, duration_min
         FROM daily_templates ORDER BY position, id",
    )?;
    let mut templates: Vec<Template> = stmt
        .query_map([], |r| {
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
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut stmt = conn.prepare(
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
        .ok_or_else(|| AppError::msg("Die Daily Aufgabe wurde nicht gefunden."))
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
        return Err(AppError::msg("Die Daily Aufgabe wurde nicht gefunden."));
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
        "UPDATE daily_templates SET active = ?1, updated_at = ?2 WHERE id = ?3",
        &[&active, &now(), &id],
    )?;
    if active {
        generate_for_date(&tx, today, Some(id))?;
    }
    tx.commit()?;
    Ok(())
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

/// Löscht eine Vorlage. Bereits erzeugte Tagesaufgaben bleiben bestehen.
pub fn delete_template(conn: &Connection, id: i64) -> AppResult<()> {
    touch_template(conn, "DELETE FROM daily_templates WHERE id = ?1", &[&id])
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

/// Erzeugt für `date` je aktiver Vorlage genau eine Instanz – außer es wurde für
/// diese Vorlage an diesem Tag bereits eine erzeugt (auch wenn sie inzwischen
/// gelöscht wurde). Neue Daily Aufgaben werden oben in die Tagesliste eingefügt.
fn generate_for_date(conn: &Connection, date: &str, only: Option<i64>) -> AppResult<usize> {
    let mut stmt = conn.prepare(
        "SELECT id, title, notes, category_id, difficulty, duration_min FROM daily_templates
         WHERE active = 1 AND (?2 IS NULL OR id = ?2)
           AND id NOT IN (SELECT template_id FROM daily_generations WHERE date = ?1)
         ORDER BY position, id",
    )?;
    type Tpl = (i64, String, String, Option<i64>, Option<i64>, Option<i64>);
    let templates: Vec<Tpl> = stmt
        .query_map(params![date, only], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
        })?
        .collect::<Result<_, _>>()?;
    if templates.is_empty() {
        return Ok(0);
    }
    // Daily Aufgaben stehen standardmäßig unten in der Tagesliste.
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

/// Bereitet den heutigen Tag vor (idempotent, beliebig oft aufrufbar):
/// 1. Unerledigte Daily Aufgaben vergangener Tage werden entfernt – verpasste
///    Routinen werden nicht nachgeholt.
/// 2. Für heute wird je aktiver Vorlage genau eine Aufgabe erzeugt.
///
/// Für verpasste Tage wird nie etwas nachträglich erzeugt.
pub fn ensure_day(conn: &mut Connection, today: &str) -> AppResult<usize> {
    check_date(today)?;
    let tx = conn.transaction()?;
    // Für die Statistik festhalten, dass sie verpasst wurden (nur Titel/Kategorie)
    tx.execute(
        "INSERT INTO missed_dailies (date, template_id, title, category_id)
         SELECT date, template_id, title, category_id FROM tasks
         WHERE kind = 'daily' AND done = 0 AND date < ?1 AND deleted_at IS NULL",
        [today],
    )?;
    tx.execute(
        "DELETE FROM tasks WHERE kind = 'daily' AND done = 0 AND date < ?1",
        [today],
    )?;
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
    let mut stmt = conn.prepare("SELECT id, name, color, position FROM categories ORDER BY position, id")?;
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
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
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

/// Wie viele Einträge würden bei dieser Aufbewahrungsdauer gelöscht?
/// Gelöscht wird nur Vergangenes, das erledigt ist (offene Aufgaben nie).
pub fn retention_preview(conn: &Connection, today: &str, days: i64) -> AppResult<i64> {
    let cutoff = retention_cutoff(today, days)?;
    Ok(conn.query_row(
        "SELECT (SELECT COUNT(*) FROM tasks WHERE done = 1 AND
                   COALESCE(date, date(done_at, 'localtime')) < ?1)
              + (SELECT COUNT(*) FROM missed_dailies WHERE date < ?1)",
        [&cutoff],
        |r| r.get(0),
    )?)
}

/// Löscht erledigte Aufgaben und Statistik-Einträge, die älter als `days` Tage sind.
/// Offene Aufgaben bleiben immer erhalten.
pub fn apply_retention(conn: &Connection, today: &str, days: i64) -> AppResult<usize> {
    let cutoff = retention_cutoff(today, days)?;
    let mut n = conn.execute(
        "DELETE FROM tasks WHERE done = 1 AND COALESCE(date, date(done_at, 'localtime')) < ?1",
        [&cutoff],
    )?;
    n += conn.execute("DELETE FROM missed_dailies WHERE date < ?1", [&cutoff])?;
    conn.execute("DELETE FROM daily_generations WHERE date < ?1", [&cutoff])?;
    Ok(n)
}

// ---------------------------------------------------------------------------
// Statistiken
// ---------------------------------------------------------------------------

fn streaks(done_dates: &std::collections::BTreeSet<NaiveDate>, today: NaiveDate) -> (i64, i64) {
    // aktuelle Serie: heute zählt, wenn erledigt – sonst ab gestern rückwärts
    let mut current = 0;
    let mut day = if done_dates.contains(&today) { today } else { today - chrono::Duration::days(1) };
    while done_dates.contains(&day) {
        current += 1;
        day -= chrono::Duration::days(1);
    }
    let (mut best, mut run, mut prev): (i64, i64, Option<NaiveDate>) = (0, 0, None);
    for d in done_dates.iter().filter(|d| **d <= today) {
        run = match prev {
            Some(p) if *d - p == chrono::Duration::days(1) => run + 1,
            _ => 1,
        };
        best = best.max(run);
        prev = Some(*d);
    }
    (current, best)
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
    let mut stmt = conn.prepare(
        "SELECT date, COUNT(*), COALESCE(SUM(done), 0),
                COALESCE(SUM(kind = 'daily'), 0), COALESCE(SUM(kind = 'daily' AND done = 1), 0),
                COALESCE(SUM(duration_min), 0), COALESCE(SUM(CASE WHEN done = 1 THEN duration_min END), 0)
         FROM tasks WHERE deleted_at IS NULL AND date IS NOT NULL AND date <= ?1
         GROUP BY date",
    )?;
    for row in stmt.query_map([&horizon], |r| {
        Ok(DayStat {
            date: r.get(0)?,
            total: r.get(1)?,
            done: r.get(2)?,
            daily_total: r.get(3)?,
            daily_done: r.get(4)?,
            missed: 0,
            minutes_planned: r.get(5)?,
            minutes_done: r.get(6)?,
        })
    })? {
        let d = row?;
        days.insert(d.date.clone(), d);
    }
    let mut stmt = conn.prepare("SELECT date, COUNT(*) FROM missed_dailies GROUP BY date")?;
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? {
        let (date, n) = row?;
        days.entry(date.clone())
            .or_insert_with(|| DayStat { date, ..Default::default() })
            .missed = n;
    }

    // Erledigt im Zeitraum: Tagesaufgaben nach Tag, allgemeine nach Erledigt-Datum
    const DONE_IN_RANGE: &str = "deleted_at IS NULL AND done = 1
        AND COALESCE(date, date(done_at, 'localtime')) BETWEEN ?1 AND ?2";

    let mut stmt = conn.prepare(&format!(
        "SELECT category_id, COUNT(*), COALESCE(SUM(duration_min), 0) FROM tasks
         WHERE {DONE_IN_RANGE} GROUP BY category_id ORDER BY COUNT(*) DESC"
    ))?;
    let categories = stmt
        .query_map([from, today], |r| {
            Ok(CategoryStat { category_id: r.get(0)?, done: r.get(1)?, minutes: r.get(2)? })
        })?
        .collect::<Result<_, _>>()?;

    let mut hours = vec![0i64; 24];
    let mut stmt = conn.prepare(&format!(
        "SELECT CAST(strftime('%H', done_at, 'localtime') AS INTEGER), COUNT(*) FROM tasks
         WHERE {DONE_IN_RANGE} AND done_at IS NOT NULL GROUP BY 1"
    ))?;
    for row in stmt.query_map([from, today], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (h, n) = row?;
        if (0..24).contains(&h) {
            hours[h as usize] = n;
        }
    }

    let mut difficulty = vec![0i64; 10];
    let mut stmt = conn.prepare(&format!(
        "SELECT difficulty, COUNT(*) FROM tasks WHERE {DONE_IN_RANGE} AND difficulty IS NOT NULL GROUP BY 1"
    ))?;
    for row in stmt.query_map([from, today], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (d, n) = row?;
        if (1..=10).contains(&d) {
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
    let general_open: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND date IS NULL AND done = 0",
        [],
        |r| r.get(0),
    )?;
    let overdue_open: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND kind = 'manual' AND done = 0
           AND date IS NOT NULL AND date < ?1",
        [today],
        |r| r.get(0),
    )?;

    // Daily Aufgaben: Quote im Zeitraum + Serien (gesamt)
    let today_d = NaiveDate::parse_from_str(today, "%Y-%m-%d").unwrap();
    let mut templates = Vec::new();
    let mut active_templates = 0;
    for t in list_templates(conn)? {
        if t.active {
            active_templates += 1;
        }
        let mut stmt = conn.prepare(
            "SELECT date FROM tasks WHERE template_id = ?1 AND done = 1 AND deleted_at IS NULL",
        )?;
        let done_dates: std::collections::BTreeSet<NaiveDate> = stmt
            .query_map([t.id], |r| r.get::<_, String>(0))?
            .filter_map(|d| d.ok().and_then(|d| NaiveDate::parse_from_str(&d, "%Y-%m-%d").ok()))
            .collect();
        let (current_streak, best_streak) = streaks(&done_dates, today_d);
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
        templates.push(TemplateStat {
            template_id: t.id,
            title: t.title,
            active: t.active,
            done,
            missed,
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
        general_open,
        overdue_open,
        active_templates,
    })
}

/// Rohdaten für die Erkenntnisse. Es wird nichts zusätzlich gespeichert – nur
/// gelesen, was ohnehin in den Aufgaben steht. Die Auswertung passiert lokal
/// in der Oberfläche.
pub fn insight_data(conn: &Connection, today: &str) -> AppResult<InsightData> {
    check_date(today)?;
    let mut stmt = conn.prepare(
        "SELECT t.date, t.kind = 'daily', t.done,
                strftime('%Y-%m-%d %H:%M', t.done_at, 'localtime'),
                COALESCE(date(t.created_at, 'localtime'), t.date, ?1),
                t.difficulty, t.duration_min, t.category_id, t.template_id, t.title,
                (SELECT COUNT(*) FROM subtasks s WHERE s.task_id = t.id),
                (SELECT COALESCE(SUM(s.done), 0) FROM subtasks s WHERE s.task_id = t.id),
                t.notes <> ''
         FROM tasks t WHERE t.deleted_at IS NULL",
    )?;
    let tasks = stmt
        .query_map([today], |r| {
            Ok(FactTask {
                date: r.get(0)?,
                daily: r.get(1)?,
                done: r.get(2)?,
                done_at: r.get(3)?,
                created: r.get(4)?,
                difficulty: r.get(5)?,
                duration: r.get(6)?,
                category_id: r.get(7)?,
                template_id: r.get(8)?,
                title: r.get(9)?,
                subtasks: r.get(10)?,
                subtasks_done: r.get(11)?,
                notes: r.get(12)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut stmt = conn.prepare("SELECT date, template_id FROM missed_dailies")?;
    let missed = stmt
        .query_map([], |r| Ok(FactMissed { date: r.get(0)?, template_id: r.get(1)? }))?
        .collect::<Result<_, _>>()?;
    Ok(InsightData {
        today: today.to_string(),
        first_use: get_setting(conn, "first_use")?.unwrap_or_else(|| today.to_string()),
        tasks,
        missed,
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

        let moved = move_task(&c, t.id, Some(THU)).unwrap();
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
        move_task(&c, t.id, None).unwrap();
        assert_eq!(list_general(&c).unwrap().len(), 1);
        assert!(list_day(&c, THU).unwrap().is_empty());
    }

    #[test]
    fn moved_task_goes_to_end_of_target_day() {
        let c = conn();
        create_task(&c, "A", Some(THU), None).unwrap();
        create_task(&c, "B", Some(THU), None).unwrap();
        let x = create_task(&c, "X", Some(WED), None).unwrap();
        move_task(&c, x.id, Some(THU)).unwrap();
        assert_eq!(titles(&list_day(&c, THU).unwrap()), ["A", "B", "X"]);
    }

    #[test]
    fn copy_from_general_is_independent() {
        let mut c = conn();
        let g = create_task(&c, "Fahrrad reparieren", None, None).unwrap();
        update_task_notes(&c, g.id, "Kette ölen").unwrap();
        let s = add_subtask(&c, g.id, "Flickzeug").unwrap();
        set_subtask_done(&c, s.id, true).unwrap();

        let copy = copy_task_to_day(&mut c, g.id, THU).unwrap();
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
        // später hinzugefügt, verschoben oder eingeplant: landet über den Dailys
        create_task(&c, "Neu", Some(THU), None).unwrap();
        let m = create_task(&c, "Verschoben", Some(WED), None).unwrap();
        move_task(&c, m.id, Some(THU)).unwrap();
        let g = create_task(&c, "Allgemein", None, None).unwrap();
        copy_task_to_day(&mut c, g.id, THU).unwrap();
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
        reorder_tasks(&mut c, &[d.id, a.id]).unwrap(); // Daily bewusst nach oben gezogen
        create_task(&c, "B", Some(WED), None).unwrap();
        assert_eq!(titles(&list_day(&c, WED).unwrap()), ["Daily", "A", "B"]);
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
        assert!(move_task(&c, id, Some(THU)).is_err());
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
        assert_eq!(category_usage(&c, school).unwrap(), 4); // 2 Aufgaben + 1 Daily-Instanz + 1 Vorlage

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
        assert_eq!(s[0], DaySummary { date: WED.into(), total: 2, done: 1 });
        assert_eq!(s[1].total, 1);
        assert_eq!(titles(&list_overdue(&c, THU).unwrap()), ["B"]);
    }

    #[test]
    fn settings_validation() {
        let c = conn();
        set_setting(&c, "theme", "dark").unwrap();
        assert_eq!(get_settings(&c).unwrap()["theme"], "dark");
        assert!(set_setting(&c, "theme", "pink").is_err());
        assert!(set_setting(&c, "hack", "x").is_err());
    }

    #[test]
    fn effort_is_validated_and_carried_along() {
        let mut c = conn();
        let g = create_task(&c, "Fahrrad", None, None).unwrap();
        set_task_difficulty(&c, g.id, Some(7)).unwrap();
        set_task_duration(&c, g.id, Some(45)).unwrap();
        assert!(set_task_difficulty(&c, g.id, Some(11)).is_err());
        assert!(set_task_difficulty(&c, g.id, Some(0)).is_err());
        assert!(set_task_duration(&c, g.id, Some(0)).is_err());
        let copy = copy_task_to_day(&mut c, g.id, WED).unwrap();
        assert_eq!((copy.difficulty, copy.duration_min), (Some(7), Some(45)));
        let moved = move_task(&c, copy.id, Some(THU)).unwrap();
        assert_eq!((moved.difficulty, moved.duration_min), (Some(7), Some(45)));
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
        // am Dienstag eine Daily absichtlich gelöscht → zählt nicht als verpasst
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
        set_task_difficulty(&c, a.id, Some(8)).unwrap();
        set_task_duration(&c, a.id, Some(60)).unwrap();
        set_task_done(&c, a.id, true).unwrap();
        create_task(&c, "B", Some(TUE), Some(cats[0].id)).unwrap();
        let g = create_task(&c, "Allgemein", None, None).unwrap();
        set_task_done(&c, g.id, true).unwrap();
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
        assert_eq!(st.difficulty[7], 1);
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
        let set: BTreeSet<NaiveDate> = ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-16", "2026-11-17"]
            .iter().map(|s| d(s)).collect();
        // heute (18.) noch nicht erledigt → Serie zählt bis gestern
        assert_eq!(streaks(&set, d("2026-11-18")), (2, 3));
        let mut set2 = set.clone();
        set2.insert(d("2026-11-18"));
        assert_eq!(streaks(&set2, d("2026-11-18")), (3, 3));
        assert_eq!(streaks(&set, d("2026-11-20")), (0, 3), "Lücke beendet die Serie");
        assert_eq!(streaks(&BTreeSet::new(), d("2026-11-20")), (0, 0));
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
        set_task_difficulty(&c, t.id, Some(6)).unwrap();
        add_subtask(&c, t.id, "x").unwrap();
        update_task_notes(&c, t.id, "Notiz").unwrap();
        set_task_done(&c, t.id, true).unwrap();
        ensure_day(&mut c, TUE).unwrap();
        let d = insight_data(&c, TUE).unwrap();
        let m = d.tasks.iter().find(|x| x.title == "Mathe").unwrap();
        assert!(m.done && m.notes && m.subtasks == 1 && m.difficulty == Some(6));
        let at = m.done_at.as_deref().unwrap();
        assert_eq!(at.len(), 16, "lokale Zeit im Format YYYY-MM-DD HH:MM: {at}");
        assert_eq!(m.created, local_today());
        assert_eq!(d.missed.len(), 1, "Sport am Montag verpasst");
        assert!(d.tasks.iter().any(|x| x.daily && x.date.as_deref() == Some(TUE)));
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
    }
}

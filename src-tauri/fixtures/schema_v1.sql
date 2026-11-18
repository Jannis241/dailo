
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

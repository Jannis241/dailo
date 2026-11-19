/**
 * In-Memory-Backend für die Browser-Vorschau und automatisierte UI-Tests.
 * In der echten App (Tauri) wird es nie geladen – dort übernimmt das
 * Rust-Backend mit SQLite. Die Logik bildet die Rust-Seite vereinfacht nach.
 */
import { addDays, localToday } from "./dates";
import { SORT_OPTIONS, sortTasks } from "./sort";
import type { Category, DayStat, SkipGroup, SkipReason, SortMode, Stats, Subtask, Task, TaskPreset, Template, TemplateSubtask } from "./types";

interface Row extends Omit<Task, "subtasks" | "plannedDates" | "skipped" | "skipReason" | "inProgress" | "runningSince" | "workedSec" | "templateDeleted"> {
  deleted: boolean;
  doneAt?: string | null;
  createdAt?: string;
  skipped?: boolean;
  skipReason?: SkipReason | null;
  skippedAt?: string | null;
  inProgressAt?: string | null;
  /** verpasste Daily mit gemessener Zeit – ausgeblendet */
  missedAt?: string | null;
}
interface WorkRow {
  id: number;
  taskId: number;
  /** UTC ISO */
  start: string;
  end: string | null;
  manualSec: number | null;
  /** Nachträge: Tag, an dem sie zählen */
  day?: string | null;
}
interface Missed {
  date: string;
  templateId: number | null;
  title: string;
}
interface Postponement {
  taskId: number;
  from: string;
  to: string | null;
}
interface Note {
  text: string;
  mood: number | null;
  /** lokales Datum, an dem die Notiz angelegt wurde */
  created: string;
}
interface Db {
  work: WorkRow[];
  postponements: Postponement[];
  notes: Record<string, Note>;
  seq: number;
  categories: Category[];
  tasks: Row[];
  subtasks: Subtask[];
  templates: (Omit<Template, "subtasks" | "deleted"> & { deleted?: boolean })[];
  templateSubtasks: TemplateSubtask[];
  generations: string[];
  settings: Record<string, string>;
  missed: Missed[];
}

const KEY = "dailo-mock-db";
const diffDaysMock = (a: string, b: string) => Math.round((new Date(b + "T12:00").getTime() - new Date(a + "T12:00").getTime()) / 86400000);

/** Zurück an einen früheren Platz; dieser und alle späteren Verschiebe-Einträge entfallen. */
function returnTask(r: Row, date: string | null, position: number | null) {
  if (r.kind === "daily") fail("Daily Aufgaben bleiben an ihrem Tag und können nicht verschoben werden.");
  const first = db.postponements.findIndex((p) => p.taskId === r.id && p.from === date);
  if (first >= 0) db.postponements = db.postponements.filter((p, i) => !(p.taskId === r.id && i >= first));
  r.position = position ?? insertPos(date);
  r.date = date;
  Object.assign(r, { skipped: false, skipReason: null, skippedAt: null });
}

function fresh(): Db {
  const cats: [string, string][] = [
    ["Schule", "blue"], ["Privat", "green"], ["Sport", "orange"], ["Projekte", "violet"], ["Sonstiges", "slate"],
  ];
  return {
    work: [],
    postponements: [],
    notes: {},
    seq: 100,
    categories: cats.map(([name, color], i) => ({ id: i + 1, name, color, position: i })),
    tasks: [],
    subtasks: [],
    templates: [],
    templateSubtasks: [],
    generations: [],
    settings: {
      theme: "system", accent: "violet", sort_mode: "manual", history_retention: "all", backup_keep: "14",
      first_use: localToday(),
    },
    missed: [],
  };
}

function load(): Db {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignorieren */
  }
  return fresh();
}

let db = load();
db.postponements ??= [];
db.work ??= [];
db.notes ??= {};
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* ignorieren */
  }
};
const nextId = () => ++db.seq;
const today = () => (window as unknown as { __DAILO_TODAY__?: string }).__DAILO_TODAY__ ?? localToday();

function fail(msg: string): never {
  throw msg;
}

function title(t: unknown): string {
  const s = String(t ?? "").trim();
  if (!s) fail("Der Titel darf nicht leer sein.");
  return s;
}

const secs = (w: WorkRow) =>
  w.manualSec ?? Math.round((new Date(w.end ?? new Date().toISOString()).getTime() - new Date(w.start).getTime()) / 1000);
const runningOf = (taskId: number) => db.work.find((w) => w.taskId === taskId && w.end === null && w.manualSec === null);

/** wie stop_work: Zeit anhalten, nicht mehr in Arbeit */
function stopWork(r: Row) {
  const w = runningOf(r.id);
  if (w) w.end = new Date().toISOString();
  r.inProgressAt = null;
}

function view(r: Row): Task {
  const { deleted: _d, doneAt: _a, createdAt: _c, skippedAt: _s, inProgressAt: _p, missedAt: _m, ...rest } = r;
  return {
    ...rest,
    skipped: !!r.skipped,
    skipReason: r.skipReason ?? null,
    inProgress: !!r.inProgressAt,
    templateDeleted: r.templateId !== null && !!db.templates.find((t) => t.id === r.templateId)?.deleted,
    runningSince: runningOf(r.id)?.start ?? null,
    workedSec: db.work.filter((w) => w.taskId === r.id && (w.end !== null || w.manualSec !== null)).reduce((s, w) => s + secs(w), 0),
    subtasks: db.subtasks.filter((s) => s.taskId === r.id).sort((a, b) => a.position - b.position || a.id - b.id),
    plannedDates: db.tasks
      .filter((c) => !c.deleted && c.sourceTaskId === r.id && c.date)
      .map((c) => c.date!)
      .sort(),
  };
}

const visible = (r: Row) => !r.deleted && !r.missedAt;

function sorted(rows: Row[]): Task[] {
  return rows
    .filter(visible)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.position - b.position || a.id - b.id)
    .map(view);
}

function row(id: number): Row {
  return db.tasks.find((t) => t.id === id && visible(t)) ?? fail("Die Aufgabe wurde nicht gefunden.");
}

function nextPos(date: string | null) {
  const ps = db.tasks.filter((t) => !t.deleted && t.date === date).map((t) => t.position);
  return ps.length ? Math.max(...ps) + 1 : 0;
}

/** wie insert_position in Rust: hinter die letzte manuelle Aufgabe, über die Dailys */
function insertPos(date: string | null) {
  if (date === null) return nextPos(null);
  const live = db.tasks.filter((t) => !t.deleted && t.date === date);
  const manual = live.filter((t) => t.kind === "manual").map((t) => t.position);
  if (!manual.length) return live.length ? Math.min(...live.map((t) => t.position)) - 1 : 0;
  const p = Math.max(...manual);
  db.tasks.forEach((t) => { if (t.date === date && t.position > p) t.position++; });
  return p + 1;
}

function generate(date: string, only?: number) {
  db.missed ??= [];
  const tpls = db.templates
    .filter((t) => t.active && !t.deleted && (only === undefined || t.id === only) && !db.generations.includes(`${t.id}|${date}`))
    .sort((a, b) => a.position - b.position || a.id - b.id);
  if (!tpls.length) return;
  const first = nextPos(date); // Dailys standardmäßig unten
  tpls.forEach((tpl, i) => {
    if (!db.tasks.some((t) => t.templateId === tpl.id && t.date === date)) {
      const id = nextId();
      db.tasks.push({
        id, title: tpl.title, notes: tpl.notes, categoryId: tpl.categoryId, date, done: false,
        position: first + i, kind: "daily", templateId: tpl.id, sourceTaskId: null, deleted: false,
        difficulty: tpl.difficulty ?? null, durationMin: tpl.durationMin ?? null,
      });
      db.templateSubtasks
        .filter((s) => s.templateId === tpl.id)
        .forEach((s) => db.subtasks.push({ id: nextId(), taskId: id, title: s.title, done: false, position: s.position }));
    }
    db.generations.push(`${tpl.id}|${date}`);
  });
}

/** wie retire_past_dailies in Rust */
function retirePastDailies(d: string) {
  db.missed ??= [];
  const past = db.tasks.filter((t) => t.kind === "daily" && !t.done && !t.skipped && t.date! < d && !t.missedAt && !t.inProgressAt);
  past.filter((t) => !t.deleted).forEach((t) => db.missed.push({ date: t.date!, templateId: t.templateId, title: t.title }));
  // mit gemessener Zeit nur ausblenden, sonst löschen
  past.filter((t) => !t.deleted && db.work.some((w) => w.taskId === t.id)).forEach((t) => (t.missedAt = new Date().toISOString()));
  const removed = past.filter((t) => !t.missedAt).map((t) => t.id);
  db.tasks = db.tasks.filter((t) => !removed.includes(t.id));
  db.subtasks = db.subtasks.filter((s) => !removed.includes(s.taskId));
}

function ensureDay(d: string) {
  retirePastDailies(d);
  generate(d);
}

function templates(includeDeleted = false): Template[] {
  return [...db.templates]
    .filter((t) => includeDeleted || !t.deleted)
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((t) => ({
      ...t,
      deleted: !!t.deleted,
      subtasks: db.templateSubtasks.filter((s) => s.templateId === t.id).sort((a, b) => a.position - b.position),
    }));
}

function setNote(date: string, patch: Partial<Note>) {
  const n = db.notes[date] ?? { text: "", mood: null, created: today() };
  Object.assign(n, patch);
  if (!n.text.trim() && n.mood === null) delete db.notes[date];
  else db.notes[date] = n;
}

type Args = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const handlers: Record<string, (a: Args) => unknown> = {
  app_init: () => {
    db.tasks = db.tasks.filter((t) => !t.deleted);
    db.postponements = db.postponements.filter((p) => db.tasks.some((t) => t.id === p.taskId));
    db.work = db.work.filter((w) => db.tasks.some((t) => t.id === w.taskId));
    ensureDay(today());
    return { today: today(), settings: db.settings, version: "1.0.0 (Vorschau)" };
  },
  ensure_today: () => (ensureDay(today()), today()),
  list_day: ({ date }) => sorted(db.tasks.filter((t) => t.date === date)),
  list_general: () => sorted(db.tasks.filter((t) => t.date === null)),
  list_overdue: ({ today: d }) =>
    sorted(db.tasks.filter((t) => (t.kind === "manual" || t.inProgressAt) && !t.done && !t.skipped && t.date && t.date < d)),
  day_summaries: ({ from, to }) => {
    const m = new Map<string, { date: string; total: number; done: number; skipped: number; hasNote: boolean }>();
    const blank = (date: string) => ({ date, total: 0, done: 0, skipped: 0, hasNote: !!db.notes[date] });
    Object.keys(db.notes).filter((d) => d >= from && d <= to).forEach((d) => m.set(d, blank(d)));
    db.tasks
      .filter((t) => visible(t) && t.date && t.date >= from && t.date <= to)
      .forEach((t) => {
        const s = m.get(t.date!) ?? blank(t.date!);
        s.total++;
        if (t.done) s.done++;
        if (t.skipped) s.skipped++;
        m.set(t.date!, s);
      });
    return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
  },
  open_counts: ({ today: d }) => ({
    today: db.tasks.filter((t) => visible(t) && t.date === d && !t.done && !t.skipped).length,
    general: db.tasks.filter((t) => visible(t) && t.date === null && !t.done).length,
  }),
  list_postponed: ({ date }) =>
    db.postponements
      .filter((p) => p.from === date)
      .map((p) => ({ p, r: db.tasks.find((t) => t.id === p.taskId && !t.deleted) }))
      .filter((x) => x.r)
      .map(({ p, r }) => ({
        taskId: p.taskId, title: r!.title, categoryId: r!.categoryId, fromDate: p.from, toDate: p.to,
        currentDate: r!.date, done: r!.done,
      })),
  get_day_note: ({ date }) => {
    const n = db.notes[date];
    return n ? { date, text: n.text, mood: n.mood, writtenAhead: n.created < date } : null;
  },
  set_day_note_text: ({ date, text }) => setNote(date, { text }),
  set_day_mood: ({ date, mood }) => {
    if (date > today()) fail("Die Stimmung kannst du erst an diesem Tag festhalten.");
    if (mood !== null && (mood < 1 || mood > 5)) fail("Ungültige Stimmung.");
    setNote(date, { mood });
  },
  create_task: ({ title: t, date, categoryId, difficulty, durationMin }) => {
    const clean = title(t);
    if (difficulty != null && !(difficulty >= 1 && difficulty <= 10)) fail("Die Schwierigkeit muss zwischen 1 und 10 liegen.");
    if (durationMin != null && !(durationMin >= 1 && durationMin <= 1440)) fail("Die Dauer muss zwischen 1 Minute und 24 Stunden liegen.");
    if (categoryId != null && !db.categories.some((c) => c.id === categoryId)) fail("Diese Kategorie existiert nicht mehr.");
    const r: Row = {
      id: nextId(), title: clean, notes: "", categoryId: categoryId ?? null, date: date ?? null, done: false,
      position: insertPos(date ?? null), kind: "manual", templateId: null, sourceTaskId: null, deleted: false,
      difficulty: difficulty ?? null, durationMin: durationMin ?? null, createdAt: today(),
    };
    db.tasks.push(r);
    return view(r);
  },
  // wie task_presets in Rust: je Titel die jüngste Aufgabe mit Werten (IDs steigen mit dem Anlegen)
  task_presets: () => {
    const groups = new Map<string, { preset: TaskPreset | null; uses: number }>();
    for (const r of db.tasks.filter(visible).sort((a, b) => b.id - a.id)) {
      const key = r.title.trim().toLowerCase();
      if (!key) continue;
      const g = groups.get(key) ?? { preset: null, uses: 0 };
      g.uses++;
      if (!g.preset && (r.categoryId !== null || r.difficulty !== null || r.durationMin !== null)) {
        g.preset = {
          title: r.title.trim(), categoryId: r.categoryId, difficulty: r.difficulty, durationMin: r.durationMin,
          date: r.date ?? r.createdAt?.slice(0, 10) ?? today(), uses: 0,
        };
      }
      groups.set(key, g);
    }
    return [...groups.values()].filter((g) => g.preset).map((g) => ({ ...g.preset!, uses: g.uses })).slice(0, 1000);
  },
  set_task_difficulty: ({ id, difficulty }) => void (row(id).difficulty = difficulty),
  set_task_duration: ({ id, durationMin }) => void (row(id).durationMin = durationMin),
  update_task_title: ({ id, title: t }) => void (row(id).title = title(t)),
  update_task_notes: ({ id, notes }) => void (row(id).notes = notes),
  set_task_category: ({ id, categoryId }) => void (row(id).categoryId = categoryId),
  set_task_done: ({ id, done }) => {
    const r = row(id);
    r.done = done;
    r.doneAt = done ? new Date().toISOString() : null;
    if (done) {
      Object.assign(r, { skipped: false, skipReason: null, skippedAt: null });
      stopWork(r);
    }
  },
  complete_today: ({ id }) => {
    const r = row(id);
    if (r.kind !== "daily" && r.date !== null && r.date !== today()) handlers.move_task({ id, date: today() });
    handlers.set_task_done({ id, done: true });
    return view(r);
  },
  start_work: ({ id }) => {
    const r = row(id);
    if (r.done) fail("Die Aufgabe ist schon erledigt.");
    if (r.skipped) fail("Die Aufgabe ist übersprungen – öffne sie zuerst wieder.");
    if (r.date && r.date > today()) fail("Hole die Aufgabe zuerst auf heute, um daran zu arbeiten.");
    if (r.kind !== "daily" && r.date && r.date < today()) handlers.move_task({ id, date: today() });
    db.tasks.filter((t) => t.id !== id && (t.inProgressAt || runningOf(t.id))).forEach(stopWork);
    r.inProgressAt ??= new Date().toISOString();
    if (!runningOf(id)) db.work.push({ id: nextId(), taskId: id, start: new Date().toISOString(), end: null, manualSec: null });
    retirePastDailies(today());
    return view(r);
  },
  pause_work: ({ id }) => {
    const r = row(id);
    const w = runningOf(id);
    if (w) w.end = new Date().toISOString();
    return view(r);
  },
  stop_work: ({ id }) => {
    stopWork(row(id));
    retirePastDailies(today());
  },
  active_work: () => {
    const r = db.tasks.find((t) => !t.deleted && t.inProgressAt);
    return r ? view(r) : null;
  },
  end_work_at: ({ id, endedAt }) => {
    const r = row(id);
    const w = runningOf(id) ?? fail("Für diese Aufgabe läuft gerade keine Zeit.");
    const end = new Date(endedAt as string);
    if (isNaN(end.getTime())) fail("Ungültige Uhrzeit.");
    if (end <= new Date(w.start)) fail("Das Ende muss nach dem Start liegen.");
    if (end.getTime() > Date.now() + 60_000) fail("Das Ende kann nicht in der Zukunft liegen.");
    w.end = end.toISOString();
    return view(r);
  },
  set_worked_time: ({ id, seconds }) => {
    const r = row(id);
    const target = seconds as number;
    if (!(target >= 0 && target <= 1000 * 3600)) fail("Die Zeit muss zwischen 0 und 1000 Stunden liegen.");
    const current = db.work.filter((w) => w.taskId === id).reduce((s, w) => s + secs(w), 0);
    const delta = target - current;
    const now = new Date().toISOString();
    // zählt am Tag der Aufgabe, nie in der Zukunft (allgemeine Aufgaben: heute)
    const day = r.date && r.date < today() ? r.date : today();
    if (delta !== 0) db.work.push({ id: nextId(), taskId: id, start: now, end: now, manualSec: delta, day });
    return view(r);
  },
  skip_tasks: ({ ids, reason }) => {
    const rows = (ids as number[]).map(row);
    for (const r of rows) {
      if (r.date === null) fail("Allgemeine Aufgaben können nicht übersprungen werden – lösche sie, wenn du sie nicht mehr brauchst.");
      if (r.date > today()) fail("Aufgaben an zukünftigen Tagen können nicht übersprungen werden – lösche oder verschiebe sie stattdessen.");
    }
    for (const r of rows) {
      if (r.skipped) {
        if (reason) r.skipReason = reason;
        continue;
      }
      Object.assign(r, { done: false, doneAt: null, skipped: true, skipReason: reason ?? null, skippedAt: new Date().toISOString() });
      stopWork(r);
    }
  },
  unskip_tasks: ({ ids }) =>
    (ids as number[]).map(row).forEach((r) => Object.assign(r, { skipped: false, skipReason: null, skippedAt: null })),
  set_skip_reason: ({ id, reason }) => {
    const r = row(id);
    if (!r.skipped) fail("Diese Aufgabe ist nicht übersprungen.");
    r.skipReason = reason ?? null;
  },
  delete_task: ({ id }) => {
    const r = row(id);
    r.deleted = true;
    stopWork(r);
  },
  restore_task: ({ id }) => {
    const r = db.tasks.find((t) => t.id === id);
    if (r) r.deleted = false;
  },
  move_task: ({ id, date }) => {
    const r = row(id);
    if (r.kind === "daily") fail("Daily Aufgaben bleiben an ihrem Tag und können nicht verschoben werden.");
    if (r.date !== date) {
      // von einem begonnenen Tag weg = dort nicht geschafft; zurück auf diesen Tag = Eintrag weg
      if (r.date && r.date <= today() && !r.done) {
        // wie ON CONFLICT … DO UPDATE: vorhandener Eintrag behält seinen Platz in der Reihenfolge
        const existing = db.postponements.find((p) => p.taskId === id && p.from === r.date);
        if (existing) existing.to = date;
        else db.postponements.push({ taskId: id, from: r.date, to: date });
      }
      if (date) db.postponements = db.postponements.filter((p) => !(p.taskId === id && p.from === date));
      r.position = insertPos(date);
      r.date = date;
      Object.assign(r, { skipped: false, skipReason: null, skippedAt: null });
      if (r.inProgressAt && date !== null && date !== today()) stopWork(r);
    }
    return view(r);
  },
  undo_move: ({ id, date, position }) => {
    const r = row(id);
    returnTask(r, date, position);
    return view(r);
  },
  restore_postponed: ({ id, fromDate }) => {
    const r = row(id);
    if (!db.postponements.some((p) => p.taskId === id && p.from === fromDate)) fail("Diese Verschiebung gibt es nicht mehr.");
    if (r.done) fail("Die Aufgabe ist schon erledigt – sie bleibt an dem Tag, an dem du sie geschafft hast.");
    returnTask(r, fromDate, null);
    return view(r);
  },
  freeze_sort: ({ mode }) => {
    if (mode === "manual" || !SORT_OPTIONS.some((o) => o.key === mode)) fail("Unbekannte Sortierung.");
    const lists = new Map<string | null, Row[]>();
    for (const t of [...db.tasks].filter((t) => !t.deleted).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.position - b.position || a.id - b.id)) {
      lists.set(t.date, [...(lists.get(t.date) ?? []), t]);
    }
    for (const list of lists.values()) {
      const isOpen = (t: Row) => !t.done && !t.skipped;
      const open = sortTasks(list.filter(isOpen) as unknown as Task[], mode as SortMode, db.categories) as unknown as Row[];
      [...open, ...list.filter((t) => !isOpen(t))].forEach((t, i) => (t.position = i));
    }
  },
  copy_task_to_day: ({ id, date }) => {
    const src = row(id);
    const r: Row = {
      ...src, id: nextId(), date, done: false, position: insertPos(date), kind: "manual", templateId: null,
      sourceTaskId: src.id, deleted: false, skipped: false, skipReason: null, skippedAt: null,
    };
    db.tasks.push(r);
    db.subtasks
      .filter((s) => s.taskId === src.id)
      .forEach((s) => db.subtasks.push({ ...s, id: nextId(), taskId: r.id, done: false }));
    return view(r);
  },
  reorder_tasks: ({ ids }) => (ids as number[]).forEach((id, i) => { const r = db.tasks.find((t) => t.id === id); if (r) r.position = i; }),
  add_subtask: ({ taskId, title: t }) => {
    row(taskId);
    const ps = db.subtasks.filter((s) => s.taskId === taskId).map((s) => s.position);
    const s: Subtask = { id: nextId(), taskId, title: title(t), done: false, position: ps.length ? Math.max(...ps) + 1 : 0 };
    db.subtasks.push(s);
    return s;
  },
  update_subtask_title: ({ id, title: t }) => void (db.subtasks.find((s) => s.id === id)!.title = title(t)),
  set_subtask_done: ({ id, done }) => void (db.subtasks.find((s) => s.id === id)!.done = done),
  delete_subtask: ({ id }) => void (db.subtasks = db.subtasks.filter((s) => s.id !== id)),
  reorder_subtasks: ({ ids }) => (ids as number[]).forEach((id, i) => { const s = db.subtasks.find((x) => x.id === id); if (s) s.position = i; }),

  list_templates: () => templates(),
  list_template_history: () => templates(true),
  create_template: ({ title: t, categoryId }) => {
    const id = nextId();
    db.templates.push({
      id, title: title(t), notes: "", categoryId: categoryId ?? null, active: true, difficulty: null, durationMin: null,
      position: db.templates.length ? Math.max(...db.templates.map((x) => x.position)) + 1 : 0,
    });
    generate(today(), id);
    return templates().find((x) => x.id === id);
  },
  update_template_title: ({ id, title: t }) => void (db.templates.find((x) => x.id === id)!.title = title(t)),
  update_template_notes: ({ id, notes }) => void (db.templates.find((x) => x.id === id)!.notes = notes),
  set_template_category: ({ id, categoryId }) => void (db.templates.find((x) => x.id === id)!.categoryId = categoryId),
  set_template_active: ({ id, active }) => {
    (db.templates.find((x) => x.id === id && !x.deleted) ?? fail("Die Daily Aufgabe wurde nicht gefunden.")).active = active;
    if (active) generate(today(), id);
  },
  set_template_difficulty: ({ id, difficulty }) => void (db.templates.find((x) => x.id === id)!.difficulty = difficulty),
  set_template_duration: ({ id, durationMin }) => void (db.templates.find((x) => x.id === id)!.durationMin = durationMin),
  // nur als gelöscht markieren – der Verlauf bleibt für die Statistik
  delete_template: ({ id }) => {
    const tpl = db.templates.find((x) => x.id === id && !x.deleted) ?? fail("Die Daily Aufgabe wurde nicht gefunden.");
    Object.assign(tpl, { deleted: true, active: false });
    const used = db.tasks.some((t) => t.templateId === id) || (db.missed ?? []).some((m) => m.templateId === id);
    if (!used) db.templates = db.templates.filter((x) => x.id !== id);
  },
  reorder_templates: ({ ids }) => (ids as number[]).forEach((id, i) => { const t = db.templates.find((x) => x.id === id); if (t) t.position = i; }),
  add_template_subtask: ({ templateId, title: t }) => {
    const ps = db.templateSubtasks.filter((s) => s.templateId === templateId).map((s) => s.position);
    const s = { id: nextId(), templateId, title: title(t), position: ps.length ? Math.max(...ps) + 1 : 0 };
    db.templateSubtasks.push(s);
    return s;
  },
  update_template_subtask: ({ id, title: t }) => void (db.templateSubtasks.find((s) => s.id === id)!.title = title(t)),
  delete_template_subtask: ({ id }) => void (db.templateSubtasks = db.templateSubtasks.filter((s) => s.id !== id)),
  reorder_template_subtasks: ({ ids }) => (ids as number[]).forEach((id, i) => { const s = db.templateSubtasks.find((x) => x.id === id); if (s) s.position = i; }),

  list_categories: () => [...db.categories].sort((a, b) => a.position - b.position),
  create_category: ({ name, color }) => {
    const c = { id: nextId(), name: title(name), color, position: db.categories.length };
    db.categories.push(c);
    return c;
  },
  update_category: ({ id, name, color }) => {
    const c = db.categories.find((x) => x.id === id)!;
    c.name = title(name);
    c.color = color;
  },
  category_usage: ({ id }) =>
    db.tasks.filter((t) => !t.deleted && t.categoryId === id).length + db.templates.filter((t) => t.categoryId === id).length,
  delete_category: ({ id, reassignTo }) => {
    db.tasks.forEach((t) => { if (t.categoryId === id) t.categoryId = reassignTo ?? null; });
    db.templates.forEach((t) => { if (t.categoryId === id) t.categoryId = reassignTo ?? null; });
    db.categories = db.categories.filter((c) => c.id !== id);
  },
  reorder_categories: ({ ids }) => (ids as number[]).forEach((id, i) => { const c = db.categories.find((x) => x.id === id); if (c) c.position = i; }),
  set_setting: ({ key, value }) => void (db.settings[key] = value),
  get_stats: ({ from }) => mockStats(from ?? "0000-01-01"),
  // wie work_for_day in Rust: alle Sitzungen der Aufgaben mit Zeit an diesem Tag
  work_for_day: ({ date }) => {
    const all = factWork(db.work);
    const touched = new Set(
      all
        .filter((w) => (w.manual ? w.day === date : w.start.slice(0, 10) <= date && (w.end ?? localStamp(new Date().toISOString())).slice(0, 10) >= date))
        .map((w) => w.taskId),
    );
    return all.filter((w) => touched.has(w.taskId));
  },
  done_minutes: ({ from, to }) => {
    const m = new Map<string, number>();
    db.tasks
      .filter((r) => !r.deleted && r.done && r.durationMin !== null && r.date && r.date >= from && r.date <= to)
      .forEach((r) => m.set(r.date!, (m.get(r.date!) ?? 0) + r.durationMin!));
    return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([date, minutes]) => ({ date, minutes }));
  },
  get_insight_data: () => {
    const local = (iso: string) => {
      const d = new Date(iso);
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    return {
      today: today(),
      firstUse: db.settings.first_use ?? today(),
      tasks: db.tasks.filter((r) => !r.deleted).map((r) => {
        const subs = db.subtasks.filter((x) => x.taskId === r.id);
        return {
          id: r.id, date: r.date, daily: r.kind === "daily", done: r.done, doneAt: r.doneAt ? local(r.doneAt) : null,
          skipped: !!r.skipped, skippedAt: r.skippedAt ? local(r.skippedAt) : null, skipReason: r.skipReason ?? null,
          created: r.createdAt ?? r.date ?? today(), difficulty: r.difficulty, duration: r.durationMin,
          categoryId: r.categoryId, templateId: r.templateId, title: r.title,
          subtasks: subs.length, subtasksDone: subs.filter((x) => x.done).length, notes: r.notes.trim() !== "",
          missed: !!r.missedAt,
        };
      }),
      missed: (db.missed ?? []).map((m) => ({ date: m.date, templateId: m.templateId })),
      postponed: db.postponements.flatMap((p) => {
        const r = db.tasks.find((t) => t.id === p.taskId && !t.deleted);
        return r
          ? [{ taskId: r.id, from: p.from, to: p.to, title: r.title, categoryId: r.categoryId, difficulty: r.difficulty,
              duration: r.durationMin, created: r.createdAt ?? p.from, done: r.done }]
          : [];
      }),
      work: factWork(db.work),
      moods: Object.entries(db.notes)
        .filter(([d, n]) => n.mood !== null && d <= today())
        .map(([date, n]) => ({ date, mood: n.mood! }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    };
  },
  retention_preview: ({ days }) => {
    const cut = addDays(today(), -days);
    return db.tasks.filter((t) => (t.done || t.skipped) && (t.date ?? "9") < cut).length + (db.missed ?? []).filter((m) => m.date < cut).length
      + Object.keys(db.notes).filter((d) => d < cut).length;
  },
  set_history_retention: ({ value }) => {
    db.settings.history_retention = value;
    if (value === "all") return 0;
    const cut = addDays(today(), -Number(value));
    const before = db.tasks.length;
    db.tasks = db.tasks.filter((t) => !((t.done || t.skipped) && t.date && t.date < cut));
    db.missed = (db.missed ?? []).filter((m) => m.date >= cut);
    db.postponements = db.postponements.filter((p) => p.from >= cut);
    Object.keys(db.notes).filter((d) => d < cut).forEach((d) => delete db.notes[d]);
    return before - db.tasks.length;
  },
  set_backup_keep: ({ value }) => void (db.settings.backup_keep = value),
  delete_all_backups: () => 1,
  data_info: () => ({
    dataDir: "~/Library/Application Support/app.dailo.desktop",
    dbPath: "~/Library/Application Support/app.dailo.desktop/dailo.sqlite",
    backupDir: "~/Library/Application Support/app.dailo.desktop/Backups",
  }),
  list_backups: () => [
    { name: `dailo-auto-${today()}.sqlite`, path: "/mock", kind: "auto", size: 98304, modified: new Date().toISOString() },
  ],
  export_backup: () => undefined,
  restore_backup: () => "dailo-sicherung-vorschau.sqlite",
  reveal_in_finder: () => undefined,
};

export async function mockInvoke(cmd: string, args: Args): Promise<unknown> {
  const h = handlers[cmd];
  if (!h) throw `Unbekannter Befehl: ${cmd}`;
  const result = structuredClone(h(args));
  save();
  return result;
}

/** Für UI-Tests: laufende Zeit um `sec` Sekunden früher beginnen lassen (vergessener Timer). */
(window as unknown as { __dailoBackdateWork?: (sec: number) => void }).__dailoBackdateWork = (sec) => {
  db.work.filter((w) => w.end === null && w.manualSec === null).forEach((w) => (w.start = new Date(Date.now() - sec * 1000).toISOString()));
  save();
};

/** Für UI-Tests: Datenbank zurücksetzen. */
(window as unknown as { __dailoReset?: () => void }).__dailoReset = () => {
  db = fresh();
  save();
};

const localStamp = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/** Sitzungen wie in Rust (lokale Zeit, Nachträge mit ihrem Tag) */
function factWork(rows: WorkRow[]) {
  return rows
    .filter((w) => db.tasks.some((t) => t.id === w.taskId && !t.deleted))
    .map((w) => ({
      taskId: w.taskId, start: localStamp(w.start), end: w.end ? localStamp(w.end) : null, seconds: secs(w),
      manual: w.manualSec !== null, day: w.manualSec !== null ? (w.day ?? localStamp(w.start).slice(0, 10)) : null,
    }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

function mockStats(from: string): Stats {
  const t = today();
  const horizon = addDays(t, 14);
  const days = new Map<string, DayStat>();
  const blank = (date: string): DayStat => ({
    date, total: 0, done: 0, skipped: 0, postponed: 0, mood: null, dailyTotal: 0, dailyDone: 0, dailySkipped: 0, missed: 0, minutesPlanned: 0, minutesDone: 0,
  });
  const live = db.tasks.filter(visible);
  for (const r of live) {
    if (!r.date || r.date > horizon) continue;
    const d = days.get(r.date) ?? blank(r.date);
    d.total++;
    if (r.done) d.done++;
    if (r.skipped) d.skipped++;
    if (r.kind === "daily") {
      d.dailyTotal++;
      if (r.done) d.dailyDone++;
      if (r.skipped) d.dailySkipped++;
    }
    d.minutesPlanned += r.durationMin ?? 0;
    if (r.done) d.minutesDone += r.durationMin ?? 0;
    days.set(r.date, d);
  }
  for (const m of db.missed ?? []) {
    const d = days.get(m.date) ?? blank(m.date);
    d.missed++;
    days.set(m.date, d);
  }
  const livePost = db.postponements.filter((p) => live.some((r) => r.id === p.taskId));
  for (const p of livePost) {
    const d = days.get(p.from) ?? blank(p.from);
    d.postponed++;
    days.set(p.from, d);
  }
  for (const [date, n] of Object.entries(db.notes)) {
    if (n.mood === null || date > t) continue;
    const d = days.get(date) ?? blank(date);
    d.mood = n.mood;
    days.set(date, d);
  }
  const doneDate = (r: Row) => r.date ?? r.doneAt?.slice(0, 10) ?? "";
  const doneInRange = live.filter((r) => r.done && doneDate(r) >= from && doneDate(r) <= t);
  const catMap = new Map<number | null, { categoryId: number | null; done: number; minutes: number }>();
  for (const r of doneInRange) {
    const c = catMap.get(r.categoryId) ?? { categoryId: r.categoryId, done: 0, minutes: 0 };
    c.done++;
    c.minutes += r.durationMin ?? 0;
    catMap.set(r.categoryId, c);
  }
  const hours = Array(24).fill(0);
  doneInRange.forEach((r) => r.doneAt && hours[new Date(r.doneAt).getHours()]++);
  const difficulty = Array(10).fill(0);
  doneInRange.forEach((r) => r.difficulty && difficulty[r.difficulty - 1]++);
  const streak = (set: Set<string>) => {
    let cur = 0;
    let d = set.has(t) ? t : addDays(t, -1);
    while (set.has(d)) {
      cur++;
      d = addDays(d, -1);
    }
    let best = 0, run = 0, prev = "";
    [...set].filter((x) => x <= t).sort().forEach((x) => {
      run = prev && addDays(prev, 1) === x ? run + 1 : 1;
      best = Math.max(best, run);
      prev = x;
    });
    return [cur, best];
  };
  const templatesStats = db.templates.map((tpl) => {
    const set = new Set(live.filter((r) => r.templateId === tpl.id && r.done).map((r) => r.date!));
    const [currentStreak, bestStreak] = streak(set);
    return {
      templateId: tpl.id, title: tpl.title, active: tpl.active, deleted: !!tpl.deleted,
      done: [...set].filter((d) => d >= from && d <= t).length,
      missed: (db.missed ?? []).filter((m) => m.templateId === tpl.id && m.date >= from && m.date <= t).length,
      skipped: live.filter((r) => r.templateId === tpl.id && r.skipped && r.date! >= from && r.date! <= t).length,
      currentStreak, bestStreak,
    };
  }).filter((x) => !x.deleted || x.done + x.missed + x.skipped > 0);
  const dayInRange = live.filter((r) => r.date && r.date >= from && r.date <= t);
  const skippedInRange = dayInRange.filter((r) => r.skipped);
  const reasons = ["time", "obsolete", "motivation", "other"];
  const skipReasons = Array(5).fill(0);
  skippedInRange.forEach((r) => skipReasons[r.skipReason ? reasons.indexOf(r.skipReason) : 4]++);
  const postInRange = livePost.filter((p) => p.from >= from && p.from <= t);
  const planned = [
    ...dayInRange.map((r) => ({ r, pp: false })),
    ...postInRange.map((p) => ({ r: live.find((x) => x.id === p.taskId)!, pp: true })),
  ];
  const group = (key: (r: Row) => string) => {
    const m = new Map<string, SkipGroup>();
    for (const { r, pp } of planned) {
      const k = key(r);
      const g = m.get(k) ?? { categoryId: r.categoryId, title: r.title.trim(), skipped: 0, postponed: 0, total: 0 };
      g.total++;
      if (pp) g.postponed++;
      else if (r.skipped) g.skipped++;
      m.set(k, g);
    }
    const n = (g: SkipGroup) => g.skipped + g.postponed;
    return [...m.values()].filter((g) => n(g) > 0).sort((a, b) => n(b) - n(a) || b.total - a.total);
  };
  return {
    today: t,
    firstUse: db.settings.first_use ?? t,
    skipReasons,
    skippedCategories: group((r) => String(r.categoryId)).map((g) => ({ ...g, title: "" })),
    skippedTitles: group((r) => r.title.trim().toLowerCase()).slice(0, 5),
    postponedTotal: postInRange.length,
    postponedLaterDone: postInRange.filter((p) => live.find((x) => x.id === p.taskId)!.done).length,
    postponedToGeneral: postInRange.filter((p) => p.to === null).length,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    categories: [...catMap.values()].sort((a, b) => b.done - a.done),
    templates: templatesStats,
    hours,
    difficulty,
    generalDone: doneInRange.filter((r) => !r.date).length,
    subtasksDone: db.subtasks.filter((x) => x.done).length,
    generalOpen: live.filter((r) => !r.date && !r.done).length,
    overdueOpen: live.filter((r) => r.kind === "manual" && !r.done && !r.skipped && r.date && r.date < t).length,
    activeTemplates: db.templates.filter((x) => x.active && !x.deleted).length,
  };
}

/** Für Screenshots/UI-Tests: realistische Historie der letzten ~4 Monate erzeugen. */
(window as unknown as { __dailoSeedDemo?: (days?: number) => void }).__dailoSeedDemo = (span = 125) => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // eigener Zufall für „Übersprungen“, damit der übrige Verlauf unverändert bleibt
  let seed2 = 11;
  const rnd2 = () => ((seed2 = (seed2 * 16807) % 2147483647) / 2147483647);
  // … und für Verschieben/Stimmung
  let seed3 = 23;
  const rnd3 = () => ((seed3 = (seed3 * 16807) % 2147483647) / 2147483647);
  const skipStamp = (date: string) =>
    rnd2() < 0.6
      ? new Date(`${date}T${18 + Math.floor(rnd2() * 4)}:${String(Math.floor(rnd2() * 59)).padStart(2, "0")}:00`).toISOString()
      : new Date(`${addDays(date, 1 + Math.floor(rnd2() * 3))}T08:30:00`).toISOString();
  const t = today();
  db.settings.first_use = addDays(t, -span);
  const routines = ["Supplemente nehmen", "Sport machen", "Lesen", "Zimmer aufräumen"];
  const tplIds = routines.map((title, i) => {
    const id = nextId();
    db.templates.push({ id, title, notes: "", categoryId: [2, 3, 2, 2][i], active: true, position: i,
      difficulty: [1, 6, 3, 2][i], durationMin: [2, 45, 30, 15][i] });
    return id;
  });
  const titles = ["Mathe lernen", "Englisch Vokabeln", "Physik Protokoll", "Einkaufen", "Wäsche waschen", "Projekt planen",
    "Mails beantworten", "Bewerbung schreiben", "Fahrrad reparieren", "Präsentation vorbereiten", "Arzttermin", "Bericht schreiben"];
  for (let i = span; i >= 1; i--) {
    const date = addDays(t, -i);
    const wd = new Date(date + "T12:00").getDay();
    const busy = wd === 0 ? 0.35 : wd === 6 ? 0.55 : wd === 2 || wd === 3 ? 1.35 : 1;
    const diligence = 0.55 + 0.4 * Math.min(1, (span - i) / span + 0.3);
    let sportDone = false;
    const dayRows: Row[] = [];
    tplIds.forEach((tplId, k) => {
      const done = rnd() < [0.92, 0.62, 0.75, 0.5][k] * (wd === 0 ? 0.85 : 1);
      if (k === 1) sportDone = done;
      const tpl = db.templates.find((x) => x.id === tplId)!;
      if (done) {
        const h = [8, 18, 21, 19][k] + Math.floor(rnd() * 2);
        db.tasks.push({ id: nextId(), title: tpl.title, notes: "", categoryId: tpl.categoryId, date, done: true,
          doneAt: new Date(`${date}T${String(h).padStart(2, "0")}:${String(Math.floor(rnd() * 59)).padStart(2, "0")}:00`).toISOString(),
          position: k - 10, kind: "daily", templateId: tplId, sourceTaskId: null, deleted: false,
          difficulty: tpl.difficulty, durationMin: tpl.durationMin });
      } else if (rnd2() < [0, 0.5, 0.3, 0.15][k]) {
        // bewusst ausgelassen (z. B. Sport bei Krankheit) – nicht vergessen
        db.tasks.push({ id: nextId(), title: tpl.title, notes: "", categoryId: tpl.categoryId, date, done: false,
          position: k - 10, kind: "daily", templateId: tplId, sourceTaskId: null, deleted: false,
          difficulty: tpl.difficulty, durationMin: tpl.durationMin, skipped: true, skippedAt: skipStamp(date),
          skipReason: rnd2() < 0.75 ? (rnd2() < 0.6 ? "time" : "motivation") : null });
      } else db.missed.push({ date, templateId: tplId, title: tpl.title });
      db.generations.push(`${tplId}|${date}`);
    });
    const n = Math.round((2 + rnd() * 4) * busy);
    for (let k = 0; k < n; k++) {
      const difficulty = rnd() < 0.8 ? 1 + Math.floor(rnd() * 10) : null;
      const durationMin = rnd() < 0.8 ? [15, 30, 45, 60, 90, 120][Math.floor(rnd() * 6)] : null;
      // realistischer: viel geplant, schwer oder lang → seltener geschafft
      const load = n > 7 ? 0.8 : 1;
      const p = diligence * load * (difficulty && difficulty >= 8 ? 0.75 : 1) * (durationMin && durationMin >= 90 ? 0.85 : 1);
      const done = rnd() < p;
      const h = difficulty && difficulty >= 7 ? 9 + Math.floor(rnd() * 4) : 11 + Math.floor(rnd() * 10);
      const title = titles[Math.floor(rnd() * titles.length)];
      const ahead = rnd() < 0.45 ? 1 + Math.floor(rnd() * 4) : 0;
      const tid = nextId();
      if (rnd() < 0.25)
        for (let s = 0; s < 3; s++)
          db.subtasks.push({ id: nextId(), taskId: tid, title: `Schritt ${s + 1}`, done: done || rnd() < 0.3, position: s });
      const r: Row = { id: tid, title, notes: rnd() < 0.3 ? "Notiz" : "", categoryId: 1 + Math.floor(rnd() * 5), date, done,
        createdAt: addDays(date, -ahead),
        doneAt: done ? new Date(`${date}T${String(h).padStart(2, "0")}:${String(Math.floor(rnd() * 59)).padStart(2, "0")}:00`).toISOString() : null,
        position: k, kind: "manual", templateId: null, sourceTaskId: null, deleted: done ? false : rnd() < 0.96,
        difficulty, durationMin };
      // Nicht Geschafftes wird öfter bewusst übersprungen – lange/schwere Aufgaben und die Wäsche besonders
      const skipP = title === "Wäsche waschen" ? 0.85 : 0.35 + (durationMin && durationMin >= 90 ? 0.25 : 0) + (difficulty && difficulty >= 8 ? 0.15 : 0);
      if (!done && rnd2() < skipP) {
        const why = rnd2();
        Object.assign(r, {
          deleted: false, skipped: true, skippedAt: skipStamp(date),
          skipReason: durationMin && durationMin >= 90 && why < 0.7 ? "time"
            : difficulty && difficulty >= 8 && why < 0.6 ? "motivation"
            : why < 0.3 ? "time" : why < 0.55 ? "obsolete" : why < 0.75 ? "motivation" : why < 0.82 ? "other" : null,
        });
      } else if (!done && rnd3() < (title === "Bericht schreiben" ? 0.9 : 0.5) && i > 1) {
        // aufgeschoben: auf morgen (selten in „Allgemein“), später oft doch erledigt
        const toGeneral = rnd3() < 0.1;
        const to = toGeneral ? null : addDays(date, 1);
        const later = !toGeneral && rnd3() < 0.65;
        Object.assign(r, {
          deleted: false, date: to, done: later,
          doneAt: later ? new Date(`${to}T${String(10 + Math.floor(rnd3() * 8)).padStart(2, "0")}:15:00`).toISOString() : null,
        });
        if (!later && !toGeneral) r.deleted = rnd3() < 0.7;
        if (!r.deleted) db.postponements.push({ taskId: r.id, from: date, to });
      }
      db.tasks.push(r);
      if (r.date === date) dayRows.push(r);
    }
    // Stimmung an ~75 % der Tage: besser an erfolgreichen Tagen, mit Sport und am Wochenende, montags schlechter
    if (rnd3() < 0.75) {
      const rate = dayRows.length ? dayRows.filter((x) => x.done).length / dayRows.length : 0.6;
      const raw = 1.6 + rate * 2.2 + (sportDone ? 0.6 : 0) + (wd === 0 || wd === 6 ? 0.4 : 0) - (wd === 1 ? 0.6 : 0) + (rnd3() - 0.5) * 1.4;
      const mood = Math.max(1, Math.min(5, Math.round(raw)));
      db.notes[date] = { text: rnd3() < 0.3 ? "Notiz zum Tag" : "", mood, created: date };
    }
  }
  // ein paar allgemeine Aufgaben (offen und erledigt)
  ["Fahrrad reparieren", "Dokumente sortieren", "Neues Buch kaufen", "Steuererklärung"].forEach((title, i) => {
    const created = addDays(t, -(60 - i * 13));
    const done = i % 2 === 1;
    db.tasks.push({ id: nextId(), title, notes: "", categoryId: 2, date: null, done, createdAt: created,
      doneAt: done ? new Date(`${addDays(created, 9 + i)}T17:30:00`).toISOString() : null,
      position: i, kind: "manual", templateId: null, sourceTaskId: null, deleted: false, difficulty: null, durationMin: null });
  });
  for (let i = 0; i <= 14; i++) {
    const date = addDays(t, i);
    const n = i === 0 ? 0 : Math.floor(rnd() * (i < 7 ? 4 : 2));
    for (let k = 0; k < n; k++)
      db.tasks.push({ id: nextId(), title: titles[Math.floor(rnd() * titles.length)], notes: "", categoryId: 1 + Math.floor(rnd() * 5),
        date, done: false, position: k, kind: "manual", templateId: null, sourceTaskId: null, deleted: false,
        difficulty: 1 + Math.floor(rnd() * 10), durationMin: [30, 45, 60][Math.floor(rnd() * 3)] });
  }
  db.tasks = db.tasks.filter((r) => !r.deleted);
  db.postponements = db.postponements.filter((p) => db.tasks.some((r) => r.id === p.taskId));
  // gemessene Arbeitszeit: schwere Aufgaben und „Schule“ werden unterschätzt, Routinen gut eingeschätzt,
  // „Lesen“ wird mit der Zeit länger
  let seed4 = 23;
  const rnd4 = () => ((seed4 = (seed4 * 16807) % 2147483647) / 2147483647);
  for (const r of db.tasks) {
    if (!r.done || !r.doneAt || rnd4() > 0.72) continue;
    const base = r.durationMin ?? 15 + Math.floor(rnd4() * 75);
    const daily = r.kind === "daily";
    const age = r.date ? -diffDaysMock(t, r.date) / span : 0;
    const factor = daily
      ? (r.title === "Lesen" ? 0.8 + 0.6 * (1 - age) : 0.95) + (rnd4() - 0.5) * 0.3
      : 1.1 + ((r.difficulty ?? 5) - 5) * 0.08 + (r.categoryId === 1 ? 0.3 : 0) + (rnd4() - 0.5) * 0.6;
    let left = Math.max(2, Math.round(base * factor)) * 60;
    let end = new Date(r.doneAt).getTime();
    const parts = left > 50 * 60 && rnd4() < 0.7 ? 2 : 1;
    for (let k = 0; k < parts; k++) {
      const len = k === parts - 1 ? left : Math.round(left * (0.4 + rnd4() * 0.3));
      db.work.push({ id: nextId(), taskId: r.id, start: new Date(end - len * 1000).toISOString(), end: new Date(end).toISOString(), manualSec: null });
      left -= len;
      end -= (len + (10 + Math.floor(rnd4() * 40)) * 60) * 1000;
    }
  }
  // eine im Voraus geschriebene Notiz für übermorgen
  db.notes[addDays(t, 2)] = { text: "Geburtstag von Oma – Geschenk mitnehmen!", mood: null, created: addDays(t, -3) };
  generate(t);
  save();
};

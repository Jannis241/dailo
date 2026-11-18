/**
 * In-Memory-Backend für die Browser-Vorschau und automatisierte UI-Tests.
 * In der echten App (Tauri) wird es nie geladen – dort übernimmt das
 * Rust-Backend mit SQLite. Die Logik bildet die Rust-Seite vereinfacht nach.
 */
import { addDays, localToday } from "./dates";
import type { Category, DayStat, Stats, Subtask, Task, Template, TemplateSubtask } from "./types";

interface Row extends Omit<Task, "subtasks" | "plannedDates"> {
  deleted: boolean;
  doneAt?: string | null;
  createdAt?: string;
}
interface Missed {
  date: string;
  templateId: number | null;
  title: string;
}
interface Db {
  seq: number;
  categories: Category[];
  tasks: Row[];
  subtasks: Subtask[];
  templates: Omit<Template, "subtasks">[];
  templateSubtasks: TemplateSubtask[];
  generations: string[];
  settings: Record<string, string>;
  missed: Missed[];
}

const KEY = "dailo-mock-db";

function fresh(): Db {
  const cats: [string, string][] = [
    ["Schule", "blue"], ["Privat", "green"], ["Sport", "orange"], ["Projekte", "violet"], ["Sonstiges", "slate"],
  ];
  return {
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

function view(r: Row): Task {
  const { deleted: _d, doneAt: _a, createdAt: _c, ...rest } = r;
  return {
    ...rest,
    subtasks: db.subtasks.filter((s) => s.taskId === r.id).sort((a, b) => a.position - b.position || a.id - b.id),
    plannedDates: db.tasks
      .filter((c) => !c.deleted && c.sourceTaskId === r.id && c.date)
      .map((c) => c.date!)
      .sort(),
  };
}

function sorted(rows: Row[]): Task[] {
  return rows
    .filter((r) => !r.deleted)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.position - b.position || a.id - b.id)
    .map(view);
}

function row(id: number): Row {
  return db.tasks.find((t) => t.id === id && !t.deleted) ?? fail("Die Aufgabe wurde nicht gefunden.");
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
    .filter((t) => t.active && (only === undefined || t.id === only) && !db.generations.includes(`${t.id}|${date}`))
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

function ensureDay(d: string) {
  db.missed ??= [];
  db.tasks
    .filter((t) => t.kind === "daily" && !t.done && !t.deleted && t.date! < d)
    .forEach((t) => db.missed.push({ date: t.date!, templateId: t.templateId, title: t.title }));
  const removed = db.tasks.filter((t) => t.kind === "daily" && !t.done && t.date! < d).map((t) => t.id);
  db.tasks = db.tasks.filter((t) => !removed.includes(t.id));
  db.subtasks = db.subtasks.filter((s) => !removed.includes(s.taskId));
  generate(d);
}

function templates(): Template[] {
  return [...db.templates]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((t) => ({
      ...t,
      subtasks: db.templateSubtasks.filter((s) => s.templateId === t.id).sort((a, b) => a.position - b.position),
    }));
}

type Args = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const handlers: Record<string, (a: Args) => unknown> = {
  app_init: () => {
    db.tasks = db.tasks.filter((t) => !t.deleted);
    ensureDay(today());
    return { today: today(), settings: db.settings, version: "1.0.0 (Vorschau)" };
  },
  ensure_today: () => (ensureDay(today()), today()),
  list_day: ({ date }) => sorted(db.tasks.filter((t) => t.date === date)),
  list_general: () => sorted(db.tasks.filter((t) => t.date === null)),
  list_overdue: ({ today: d }) => sorted(db.tasks.filter((t) => t.kind === "manual" && !t.done && t.date && t.date < d)),
  day_summaries: ({ from, to }) => {
    const m = new Map<string, { date: string; total: number; done: number }>();
    db.tasks
      .filter((t) => !t.deleted && t.date && t.date >= from && t.date <= to)
      .forEach((t) => {
        const s = m.get(t.date!) ?? { date: t.date!, total: 0, done: 0 };
        s.total++;
        if (t.done) s.done++;
        m.set(t.date!, s);
      });
    return [...m.values()];
  },
  create_task: ({ title: t, date, categoryId }) => {
    const r: Row = {
      id: nextId(), title: title(t), notes: "", categoryId: categoryId ?? null, date: date ?? null, done: false,
      position: insertPos(date ?? null), kind: "manual", templateId: null, sourceTaskId: null, deleted: false,
      difficulty: null, durationMin: null,
    };
    db.tasks.push(r);
    return view(r);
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
  },
  delete_task: ({ id }) => void (row(id).deleted = true),
  restore_task: ({ id }) => {
    const r = db.tasks.find((t) => t.id === id);
    if (r) r.deleted = false;
  },
  move_task: ({ id, date }) => {
    const r = row(id);
    if (r.kind === "daily") fail("Daily Aufgaben bleiben an ihrem Tag und können nicht verschoben werden.");
    if (r.date !== date) {
      r.position = insertPos(date);
      r.date = date;
    }
    return view(r);
  },
  copy_task_to_day: ({ id, date }) => {
    const src = row(id);
    const r: Row = {
      ...src, id: nextId(), date, done: false, position: insertPos(date), kind: "manual", templateId: null,
      sourceTaskId: src.id, deleted: false,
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
    db.templates.find((x) => x.id === id)!.active = active;
    if (active) generate(today(), id);
  },
  set_template_difficulty: ({ id, difficulty }) => void (db.templates.find((x) => x.id === id)!.difficulty = difficulty),
  set_template_duration: ({ id, durationMin }) => void (db.templates.find((x) => x.id === id)!.durationMin = durationMin),
  delete_template: ({ id }) => {
    db.templates = db.templates.filter((x) => x.id !== id);
    db.templateSubtasks = db.templateSubtasks.filter((s) => s.templateId !== id);
    db.generations = db.generations.filter((g) => !g.startsWith(`${id}|`));
    db.tasks.forEach((t) => { if (t.templateId === id) t.templateId = null; });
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
          date: r.date, daily: r.kind === "daily", done: r.done, doneAt: r.doneAt ? local(r.doneAt) : null,
          created: r.createdAt ?? r.date ?? today(), difficulty: r.difficulty, duration: r.durationMin,
          categoryId: r.categoryId, templateId: r.templateId, title: r.title,
          subtasks: subs.length, subtasksDone: subs.filter((x) => x.done).length, notes: r.notes.trim() !== "",
        };
      }),
      missed: (db.missed ?? []).map((m) => ({ date: m.date, templateId: m.templateId })),
    };
  },
  retention_preview: ({ days }) => {
    const cut = addDays(today(), -days);
    return db.tasks.filter((t) => t.done && (t.date ?? "9") < cut).length + (db.missed ?? []).filter((m) => m.date < cut).length;
  },
  set_history_retention: ({ value }) => {
    db.settings.history_retention = value;
    if (value === "all") return 0;
    const cut = addDays(today(), -Number(value));
    const before = db.tasks.length;
    db.tasks = db.tasks.filter((t) => !(t.done && t.date && t.date < cut));
    db.missed = (db.missed ?? []).filter((m) => m.date >= cut);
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

/** Für UI-Tests: Datenbank zurücksetzen. */
(window as unknown as { __dailoReset?: () => void }).__dailoReset = () => {
  db = fresh();
  save();
};

function mockStats(from: string): Stats {
  const t = today();
  const horizon = addDays(t, 14);
  const days = new Map<string, DayStat>();
  const blank = (date: string): DayStat => ({
    date, total: 0, done: 0, dailyTotal: 0, dailyDone: 0, missed: 0, minutesPlanned: 0, minutesDone: 0,
  });
  const live = db.tasks.filter((r) => !r.deleted);
  for (const r of live) {
    if (!r.date || r.date > horizon) continue;
    const d = days.get(r.date) ?? blank(r.date);
    d.total++;
    if (r.done) d.done++;
    if (r.kind === "daily") {
      d.dailyTotal++;
      if (r.done) d.dailyDone++;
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
      templateId: tpl.id, title: tpl.title, active: tpl.active,
      done: [...set].filter((d) => d >= from && d <= t).length,
      missed: (db.missed ?? []).filter((m) => m.templateId === tpl.id && m.date >= from && m.date <= t).length,
      currentStreak, bestStreak,
    };
  });
  return {
    today: t,
    firstUse: db.settings.first_use ?? t,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    categories: [...catMap.values()].sort((a, b) => b.done - a.done),
    templates: templatesStats,
    hours,
    difficulty,
    generalDone: doneInRange.filter((r) => !r.date).length,
    subtasksDone: db.subtasks.filter((x) => x.done).length,
    generalOpen: live.filter((r) => !r.date && !r.done).length,
    overdueOpen: live.filter((r) => r.kind === "manual" && !r.done && r.date && r.date < t).length,
    activeTemplates: db.templates.filter((x) => x.active).length,
  };
}

/** Für Screenshots/UI-Tests: realistische Historie der letzten ~4 Monate erzeugen. */
(window as unknown as { __dailoSeedDemo?: (days?: number) => void }).__dailoSeedDemo = (span = 125) => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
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
    tplIds.forEach((tplId, k) => {
      const done = rnd() < [0.92, 0.62, 0.75, 0.5][k] * (wd === 0 ? 0.85 : 1);
      const tpl = db.templates.find((x) => x.id === tplId)!;
      if (done) {
        const h = [8, 18, 21, 19][k] + Math.floor(rnd() * 2);
        db.tasks.push({ id: nextId(), title: tpl.title, notes: "", categoryId: tpl.categoryId, date, done: true,
          doneAt: new Date(`${date}T${String(h).padStart(2, "0")}:${String(Math.floor(rnd() * 59)).padStart(2, "0")}:00`).toISOString(),
          position: k - 10, kind: "daily", templateId: tplId, sourceTaskId: null, deleted: false,
          difficulty: tpl.difficulty, durationMin: tpl.durationMin });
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
      db.tasks.push({ id: tid, title, notes: rnd() < 0.3 ? "Notiz" : "", categoryId: 1 + Math.floor(rnd() * 5), date, done,
        createdAt: addDays(date, -ahead),
        doneAt: done ? new Date(`${date}T${String(h).padStart(2, "0")}:${String(Math.floor(rnd() * 59)).padStart(2, "0")}:00`).toISOString() : null,
        position: k, kind: "manual", templateId: null, sourceTaskId: null, deleted: done ? false : rnd() < 0.96,
        difficulty, durationMin });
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
  generate(t);
  save();
};

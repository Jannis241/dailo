// Das echte Dailo-Backend für Skripte: startet den Test-Server
// (src-tauri/examples/test_server.rs) und bietet Hilfen für UI-Tests,
// Screenshots und die Browser-Vorschau – inklusive Demo-Daten.
import { spawn } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;

/**
 * Startet den Test-Server (beim ersten Mal wird er kompiliert – das kann ein
 * paar Minuten dauern) und wartet, bis er bereit ist.
 *
 * Ein festes „heute“ verschiebt die Uhr des Backends um ganze Tage; `clock()`
 * liefert dieselbe verschobene Zeit für die Browser-Uhr (Playwright `page.clock`),
 * damit Datum, Zeitstempel und laufende Zeiten überall zusammenpassen.
 */
export async function startBackend({ port = 4188, dir, today } = {}) {
  const args = ["run", "--quiet", "--manifest-path", "src-tauri/Cargo.toml", "--example", "test_server", "--features", "test-server", "--", "--port", String(port)];
  if (dir) args.push("--dir", dir);
  if (today) args.push("--today", today);
  const proc = spawn("cargo", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  proc.stderr.on("data", (d) => (log += d));
  let timer;
  await new Promise((resolve, reject) => {
    proc.stdout.on("data", (d) => String(d).includes("bereit") && resolve());
    proc.on("exit", (code) => reject(new Error(`Test-Server beendet (${code}):\n${log}`)));
    // beim ersten Mal wird kompiliert – großzügig warten
    timer = setTimeout(() => reject(new Error(`Test-Server startet nicht:\n${log}`)), 15 * 60_000);
  }).finally(() => clearTimeout(timer));
  const url = `http://127.0.0.1:${port}`;
  let fakeToday = today ?? null;
  /** Tage zwischen dem festen „heute“ und dem echten Datum */
  const offsetDays = () => (fakeToday ? diffDays(toIso(new Date()), fakeToday) : 0);
  const call = async (path, body = "") => {
    const res = await fetch(`${url}${path}`, { method: "POST", body });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`${path}: ${typeof data === "string" ? data : text}`);
    return data;
  };
  return {
    url,
    call,
    /** frische, leere Datenbank – optional mit festem „heute“ (vorher gesetzt, damit auch die Grunddaten dazu passen) */
    reset: async (date) => {
      if (date) {
        fakeToday = date;
        await call("/__today", date);
      }
      await call("/__reset");
    },
    /** festes „heute“ (null = echtes Datum) */
    today: async (date) => {
      fakeToday = date;
      await call("/__today", date ?? "");
    },
    /** Verschiebung der Backend-Uhr in Millisekunden – dieselbe bekommt die Browser-Uhr (siehe shiftBrowserClock) */
    offsetMs: () => offsetDays() * 86_400_000,
    exec: (sql) => call("/__exec", sql),
    /** die laufende Zeit beginnt `sec` Sekunden früher (z. B. ein vergessener Timer) */
    backdateWork: (sec) =>
      call(
        "/__exec",
        `UPDATE work_sessions SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '${offsetDays()} days', '-${Math.round(sec)} seconds')
         WHERE ended_at IS NULL AND manual_sec IS NULL;`,
      ),
    stop: () => proc.kill(),
  };
}

/**
 * Verschiebt `Date` im Browser um `offsetMs` (wie die Backend-Uhr) – Timer und
 * Animationen laufen dabei normal weiter. Gilt auch nach einem Neuladen;
 * `setBrowserClock` ändert die Verschiebung später.
 */
export async function shiftBrowserClock(context, offsetMs) {
  await context.addInitScript((initial) => {
    const RealDate = Date;
    const offset = () => {
      try {
        const v = sessionStorage.getItem("dailo-clock-offset");
        return v === null ? initial : Number(v);
      } catch {
        return initial;
      }
    };
    class ShiftedDate extends RealDate {
      constructor(...args) {
        if (args.length) super(...args);
        else super(RealDate.now() + offset());
      }
      static now() {
        return RealDate.now() + offset();
      }
    }
    window.Date = ShiftedDate;
  }, offsetMs);
}

/** Neue Verschiebung für die geöffnete Seite (und nach dem Neuladen). */
export const setBrowserClock = (page, offsetMs) =>
  page.evaluate((ms) => sessionStorage.setItem("dailo-clock-offset", String(ms)), offsetMs);

// ---------------------------------------------------------------------------
// Demo-Daten: realistischer Verlauf der letzten Monate (für Statistik-Tests und Screenshots)
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");
const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};
const addDays = (iso, n) => {
  const d = fromIso(iso);
  d.setDate(d.getDate() + n);
  return toIso(d);
};
const diffDays = (a, b) => Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / 86_400_000);
/** lokale Uhrzeit an einem Tag → UTC-Zeitstempel wie in der Datenbank */
const stamp = (date, time) => new Date(`${date}T${time}`).toISOString();
const sql = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : typeof v === "boolean" ? (v ? "1" : "0") : `'${String(v).replaceAll("'", "''")}'`);
const insert = (table, row) => `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(sql).join(", ")});`;

/**
 * SQL für einen Demo-Verlauf der letzten `span` Tage bis `today` – mit festen
 * Zufallszahlen, also immer gleich. Muster: Routinen mit unterschiedlicher
 * Quote, Übersprungenes mit Gründen, Verschobenes, Stimmung, gemessene Zeit,
 * allgemeine Aufgaben und ein Ausblick auf die nächsten 14 Tage.
 */
export function demoSql(today, span = 125) {
  const lcg = (start) => {
    let seed = start;
    return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  };
  const rnd = lcg(7);
  const rnd2 = lcg(11); // eigener Zufall fürs Überspringen
  const rnd3 = lcg(23); // … und für Verschieben/Stimmung
  let id = 1000;
  const nextId = () => ++id;
  const skipStamp = (date) =>
    rnd2() < 0.6
      ? stamp(date, `${18 + Math.floor(rnd2() * 4)}:${pad(Math.floor(rnd2() * 59))}:00`)
      : stamp(addDays(date, 1 + Math.floor(rnd2() * 3)), "08:30:00");
  const t = today;
  const firstUse = addDays(t, -span);
  const templates = [];
  const tasks = [];
  const subtasks = [];
  const missed = [];
  const generations = [];
  const postponements = [];
  const notes = new Map();

  const routines = ["Supplemente nehmen", "Sport machen", "Lesen", "Zimmer aufräumen"];
  const tplIds = routines.map((title, i) => {
    const tid = nextId();
    templates.push({ id: tid, title, categoryId: [2, 3, 2, 2][i], position: i, difficulty: [1, 6, 3, 2][i], durationMin: [2, 45, 30, 15][i] });
    return tid;
  });
  const titles = ["Mathe lernen", "Englisch Vokabeln", "Physik Protokoll", "Einkaufen", "Wäsche waschen", "Projekt planen",
    "Mails beantworten", "Bewerbung schreiben", "Fahrrad reparieren", "Präsentation vorbereiten", "Arzttermin", "Bericht schreiben"];

  for (let i = span; i >= 1; i--) {
    const date = addDays(t, -i);
    const wd = fromIso(date).getDay();
    const busy = wd === 0 ? 0.35 : wd === 6 ? 0.55 : wd === 2 || wd === 3 ? 1.35 : 1;
    const diligence = 0.55 + 0.4 * Math.min(1, (span - i) / span + 0.3);
    let sportDone = false;
    const dayRows = [];
    tplIds.forEach((tplId, k) => {
      const done = rnd() < [0.92, 0.62, 0.75, 0.5][k] * (wd === 0 ? 0.85 : 1);
      if (k === 1) sportDone = done;
      const tpl = templates.find((x) => x.id === tplId);
      const base = { title: tpl.title, notes: "", categoryId: tpl.categoryId, date, position: k - 10, kind: "daily", templateId: tplId, difficulty: tpl.difficulty, durationMin: tpl.durationMin };
      if (done) {
        const h = [8, 18, 21, 19][k] + Math.floor(rnd() * 2);
        tasks.push({ ...base, id: nextId(), done: true, doneAt: stamp(date, `${pad(h)}:${pad(Math.floor(rnd() * 59))}:00`) });
      } else if (rnd2() < [0, 0.5, 0.3, 0.15][k]) {
        // bewusst ausgelassen (z. B. Sport bei Krankheit) – nicht vergessen
        tasks.push({ ...base, id: nextId(), done: false, skippedAt: skipStamp(date), skipReason: rnd2() < 0.75 ? (rnd2() < 0.6 ? "time" : "motivation") : null });
      } else missed.push({ date, templateId: tplId, title: tpl.title, categoryId: tpl.categoryId });
      generations.push({ templateId: tplId, date });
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
      if (rnd() < 0.25) for (let s = 0; s < 3; s++) subtasks.push({ taskId: tid, title: `Schritt ${s + 1}`, done: done || rnd() < 0.3, position: s });
      const r = {
        id: tid, title, notes: rnd() < 0.3 ? "Notiz" : "", categoryId: 1 + Math.floor(rnd() * 5), date, done,
        created: addDays(date, -ahead),
        doneAt: done ? stamp(date, `${pad(h)}:${pad(Math.floor(rnd() * 59))}:00`) : null,
        position: k, kind: "manual", templateId: null, deleted: done ? false : rnd() < 0.96, difficulty, durationMin,
      };
      // Nicht Geschafftes wird öfter bewusst übersprungen – lange/schwere Aufgaben und die Wäsche besonders
      const skipP = title === "Wäsche waschen" ? 0.85 : 0.35 + (durationMin && durationMin >= 90 ? 0.25 : 0) + (difficulty && difficulty >= 8 ? 0.15 : 0);
      if (!done && rnd2() < skipP) {
        const why = rnd2();
        Object.assign(r, {
          deleted: false, skippedAt: skipStamp(date),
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
          doneAt: later ? stamp(to, `${pad(10 + Math.floor(rnd3() * 8))}:15:00`) : null,
        });
        if (!later && !toGeneral) r.deleted = rnd3() < 0.7;
        if (!r.deleted) postponements.push({ taskId: r.id, from: date, to });
      }
      tasks.push(r);
      if (r.date === date) dayRows.push(r);
    }
    // Stimmung an ~75 % der Tage: besser an erfolgreichen Tagen, mit Sport und am Wochenende, montags schlechter
    if (rnd3() < 0.75) {
      const rate = dayRows.length ? dayRows.filter((x) => x.done).length / dayRows.length : 0.6;
      const raw = 1.6 + rate * 2.2 + (sportDone ? 0.6 : 0) + (wd === 0 || wd === 6 ? 0.4 : 0) - (wd === 1 ? 0.6 : 0) + (rnd3() - 0.5) * 1.4;
      notes.set(date, { text: rnd3() < 0.3 ? "Notiz zum Tag" : "", mood: Math.max(1, Math.min(5, Math.round(raw))), created: date });
    }
  }
  // ein paar allgemeine Aufgaben (offen und erledigt)
  ["Fahrrad reparieren", "Dokumente sortieren", "Neues Buch kaufen", "Steuererklärung"].forEach((title, i) => {
    const created = addDays(t, -(60 - i * 13));
    const done = i % 2 === 1;
    tasks.push({ id: nextId(), title, notes: "", categoryId: 2, date: null, done, created, doneAt: done ? stamp(addDays(created, 9 + i), "17:30:00") : null,
      position: i, kind: "manual", templateId: null, difficulty: null, durationMin: null });
  });
  // Ausblick: geplante Aufgaben der nächsten 14 Tage
  for (let i = 0; i <= 14; i++) {
    const date = addDays(t, i);
    const n = i === 0 ? 0 : Math.floor(rnd() * (i < 7 ? 4 : 2));
    for (let k = 0; k < n; k++)
      tasks.push({ id: nextId(), title: titles[Math.floor(rnd() * titles.length)], notes: "", categoryId: 1 + Math.floor(rnd() * 5),
        date, done: false, position: k, kind: "manual", templateId: null, difficulty: 1 + Math.floor(rnd() * 10), durationMin: [30, 45, 60][Math.floor(rnd() * 3)] });
  }
  const live = tasks.filter((r) => !r.deleted);
  const liveIds = new Set(live.map((r) => r.id));
  // gemessene Arbeitszeit: schwere Aufgaben und „Schule“ werden unterschätzt, Routinen gut eingeschätzt,
  // „Lesen“ wird mit der Zeit länger
  const rnd4 = lcg(23);
  const work = [];
  for (const r of live) {
    if (!r.done || !r.doneAt || rnd4() > 0.72) continue;
    const base = r.durationMin ?? 15 + Math.floor(rnd4() * 75);
    const age = r.date ? -diffDays(t, r.date) / span : 0;
    const factor = r.kind === "daily"
      ? (r.title === "Lesen" ? 0.8 + 0.6 * (1 - age) : 0.95) + (rnd4() - 0.5) * 0.3
      : 1.1 + ((r.difficulty ?? 5) - 5) * 0.08 + (r.categoryId === 1 ? 0.3 : 0) + (rnd4() - 0.5) * 0.6;
    let left = Math.max(2, Math.round(base * factor)) * 60;
    let end = new Date(r.doneAt).getTime();
    const parts = left > 50 * 60 && rnd4() < 0.7 ? 2 : 1;
    for (let k = 0; k < parts; k++) {
      const len = k === parts - 1 ? left : Math.round(left * (0.4 + rnd4() * 0.3));
      work.push({ taskId: r.id, start: new Date(end - len * 1000).toISOString(), end: new Date(end).toISOString() });
      left -= len;
      end -= (len + (10 + Math.floor(rnd4() * 40)) * 60) * 1000;
    }
  }
  // eine im Voraus geschriebene Notiz für übermorgen
  notes.set(addDays(t, 2), { text: "Geburtstag von Oma – Geschenk mitnehmen!", mood: null, created: addDays(t, -3) });

  const out = [`INSERT OR REPLACE INTO settings (key, value) VALUES ('first_use', ${sql(firstUse)});`];
  const created0 = stamp(firstUse, "08:00:00");
  for (const tp of templates)
    out.push(insert("daily_templates", { id: tp.id, title: tp.title, notes: "", category_id: tp.categoryId, active: 1, position: tp.position,
      difficulty: tp.difficulty, duration_min: tp.durationMin, created_at: created0, updated_at: created0 }));
  for (const g of generations) out.push(insert("daily_generations", { template_id: g.templateId, date: g.date }));
  for (const r of live) {
    const created = stamp(r.created ?? r.date ?? t, "08:00:00");
    out.push(insert("tasks", {
      id: r.id, title: r.title, notes: r.notes, category_id: r.categoryId, date: r.date, done: r.done ? 1 : 0, done_at: r.doneAt ?? null,
      position: r.position, kind: r.kind, template_id: r.templateId, created_at: created, updated_at: created,
      difficulty: r.difficulty, duration_min: r.durationMin, skipped_at: r.skippedAt ?? null, skip_reason: r.skipReason ?? null,
    }));
  }
  for (const s of subtasks) if (liveIds.has(s.taskId)) out.push(insert("subtasks", { task_id: s.taskId, title: s.title, done: s.done ? 1 : 0, position: s.position }));
  for (const m of missed) out.push(insert("missed_dailies", { date: m.date, template_id: m.templateId, title: m.title, category_id: m.categoryId }));
  for (const p of postponements) out.push(insert("postponements", { task_id: p.taskId, from_date: p.from, to_date: p.to, created_at: stamp(p.from, "20:00:00") }));
  for (const [date, n] of notes) {
    const c = stamp(n.created, "21:00:00");
    out.push(insert("day_notes", { date, text: n.text, mood: n.mood, created_at: c, updated_at: c }));
  }
  for (const w of work) out.push(insert("work_sessions", { task_id: w.taskId, started_at: w.start, ended_at: w.end }));
  return `BEGIN;\n${out.join("\n")}\nCOMMIT;`;
}

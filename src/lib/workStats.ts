/**
 * Kennzahlen rund um die gemessene Arbeitszeit, Schätzungen, Liegezeiten,
 * Wochenvergleich und Rekorde. Reine Funktionen ohne React (gut testbar).
 */
import { addDays, diffDays, fromIso } from "./dates";
import type { DayStat, FactTask, FactWork, InsightData } from "./types";

/** Kürzere Sitzungen (z. B. versehentlich gestartet) zählen nicht als Fokus-Sitzung. */
export const MIN_SESSION_SEC = 60;

const dateOf = (local: string) => local.slice(0, 10);
const weekdayOf = (date: string) => (fromIso(date).getDay() + 6) % 7; // 0 = Montag

/** Verteilt eine Sitzung auf (Datum, Stunde) – auch über Stunden- und Tagesgrenzen. */
export function splitSession(w: FactWork, now = Date.now()): { date: string; hour: number; sec: number }[] {
  if (w.manual) return [];
  const start = new Date(w.start).getTime();
  const end = w.end ? new Date(w.end).getTime() : now;
  const out: { date: string; hour: number; sec: number }[] = [];
  let t = start;
  while (t < end) {
    const d = new Date(t);
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
    const stop = Math.min(next, end);
    const p = (n: number) => String(n).padStart(2, "0");
    out.push({ date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hour: d.getHours(), sec: (stop - t) / 1000 });
    t = stop;
  }
  return out;
}

/** Tag, an dem ein Nachtrag zählt (ältere Daten ohne gespeicherten Tag: Tag des Eintragens). */
const manualDay = (w: FactWork) => w.day ?? dateOf(w.start);

/**
 * Gearbeitete Sekunden je Aufgabe und Tag – die eine Stelle, an der Zeit Tagen
 * zugeordnet wird (für „geschafft“, Statistik und Erkenntnisse):
 * - gemessene Sitzungen nach Uhrzeit, über Mitternacht aufgeteilt (laufende bis `now`)
 * - Nachträge an ihrem Tag (Tag der Aufgabe, nie in der Zukunft)
 * - Korrekturen nach unten ziehen zuerst an ihrem Tag ab, dann vom jüngsten Tag
 *   rückwärts – nie unter 0. So ergibt die Summe aller Tage die Gesamtzeit.
 */
export function workByTaskDay(work: FactWork[], now = Date.now()): Map<number, Map<string, number>> {
  const out = new Map<number, Map<string, number>>();
  const of = (id: number) => {
    let m = out.get(id);
    if (!m) out.set(id, (m = new Map()));
    return m;
  };
  const add = (m: Map<string, number>, d: string, s: number) => m.set(d, (m.get(d) ?? 0) + s);
  const reductions: FactWork[] = [];
  for (const w of work) {
    if (!w.manual) for (const p of splitSession(w, now)) add(of(w.taskId), p.date, p.sec);
    else if (w.seconds >= 0) add(of(w.taskId), manualDay(w), w.seconds);
    else reductions.push(w);
  }
  for (const w of reductions) {
    const m = of(w.taskId);
    const own = manualDay(w);
    let rest = -w.seconds;
    for (const d of [own, ...[...m.keys()].filter((x) => x !== own).sort().reverse()]) {
      if (rest <= 0) break;
      const take = Math.min(m.get(d) ?? 0, rest);
      if (take > 0) {
        m.set(d, (m.get(d) ?? 0) - take);
        rest -= take;
      }
    }
  }
  for (const m of out.values()) for (const [d, s] of m) if (s <= 0) m.delete(d);
  return out;
}

/** Gearbeitete Sekunden je Tag (über alle Aufgaben). */
export function workByDay(work: FactWork[], now = Date.now()): Map<string, number> {
  const m = new Map<string, number>();
  for (const days of workByTaskDay(work, now).values()) for (const [d, s] of days) m.set(d, (m.get(d) ?? 0) + s);
  return m;
}

/** Gearbeitete Sekunden an einem Tag (über alle Aufgaben). */
export const workOnDay = (work: FactWork[], date: string, now = Date.now()) => workByDay(work, now).get(date) ?? 0;

/** Gesamte gearbeitete Zeit je Aufgabe (alle Sitzungen, inkl. Korrekturen). */
export function workByTask(work: FactWork[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const w of work) m.set(w.taskId, (m.get(w.taskId) ?? 0) + w.seconds);
  return m;
}

export interface WorkSummary {
  totalSec: number;
  workDays: number;
  avgPerWorkDay: number;
  sessions: number;
  avgSessionSec: number;
  longest: { sec: number; title: string; date: string } | null;
  /** Ø Sitzungen pro erledigter Aufgabe mit gemessener Zeit */
  sessionsPerTask: number | null;
  /** Sekunden je Stunde (0–23) */
  byHour: number[];
  /** Ø Sekunden je Wochentag (Mo–So) über die Kalendertage im Zeitraum */
  byWeekday: number[];
  byCategory: { categoryId: number | null; sec: number }[];
  /** Sekunden je Tag im Zeitraum */
  days: Map<string, number>;
}

/** Arbeitszeit im Zeitraum `from`–`to` (lokale Daten, inklusive). */
export function workSummary(data: InsightData, from: string, to: string, now = Date.now()): WorkSummary {
  const tasks = new Map(data.tasks.map((t) => [t.id, t]));
  const byHour = Array(24).fill(0);
  const wdSum = Array(7).fill(0);
  const days = new Map<string, number>();
  const cat = new Map<number | null, number>();
  const timed = data.work.filter((w) => !w.manual);
  let sessions = 0;
  let sessionSec = 0;
  let longest: WorkSummary["longest"] = null;
  const sessionsOfTask = new Map<number, number>();
  // Tage, Wochentage und Kategorien aus der gemeinsamen Zuordnung (inkl. Nachträgen)
  for (const [taskId, perDay] of workByTaskDay(data.work, now)) {
    let inRange = 0;
    for (const [d, sec] of perDay) {
      if (d < from || d > to) continue;
      inRange += sec;
      days.set(d, (days.get(d) ?? 0) + sec);
      wdSum[weekdayOf(d)] += sec;
    }
    if (inRange) {
      const c = tasks.get(taskId)?.categoryId ?? null;
      cat.set(c, (cat.get(c) ?? 0) + inRange);
    }
  }
  // Uhrzeiten nur aus gemessenen Sitzungen (Nachträge haben keine)
  for (const w of data.work) {
    if (w.manual) continue;
    for (const p of splitSession(w, now)) if (p.date >= from && p.date <= to) byHour[p.hour] += p.sec;
  }
  for (const w of timed) {
    const d = dateOf(w.start);
    if (d < from || d > to || w.seconds < MIN_SESSION_SEC) continue;
    sessions++;
    sessionSec += w.seconds;
    sessionsOfTask.set(w.taskId, (sessionsOfTask.get(w.taskId) ?? 0) + 1);
    if (!longest || w.seconds > longest.sec) longest = { sec: w.seconds, title: tasks.get(w.taskId)?.title ?? "", date: d };
  }
  for (const [d, s] of days) if (s <= 0) days.delete(d);
  const totalSec = [...days.values()].reduce((a, b) => a + b, 0);
  const doneWithSessions = [...sessionsOfTask].filter(([id]) => tasks.get(id)?.done);
  // Kalendertage je Wochentag im Zeitraum (für einen fairen Durchschnitt)
  const wdCount = Array(7).fill(0);
  for (let d = from; d <= to; d = addDays(d, 1)) wdCount[weekdayOf(d)]++;
  return {
    totalSec,
    workDays: days.size,
    avgPerWorkDay: days.size ? totalSec / days.size : 0,
    sessions,
    avgSessionSec: sessions ? sessionSec / sessions : 0,
    longest,
    sessionsPerTask: doneWithSessions.length ? doneWithSessions.reduce((s, [, n]) => s + n, 0) / doneWithSessions.length : null,
    byHour,
    byWeekday: wdSum.map((s, i) => (wdCount[i] ? s / wdCount[i] : 0)),
    byCategory: [...cat].filter(([, s]) => s > 0).map(([categoryId, sec]) => ({ categoryId, sec })).sort((a, b) => b.sec - a.sec),
    days,
  };
}

// ---------------------------------------------------------------------------
// Schätzung vs. Realität
// ---------------------------------------------------------------------------

export interface EstimateRow {
  task: FactTask;
  estimateSec: number;
  actualSec: number;
  /** tatsächlich ÷ geschätzt (1 = genau getroffen) */
  ratio: number;
}

/** Erledigte Aufgaben mit Schätzung und gemessener Zeit, erledigt im Zeitraum. */
export function estimateRows(data: InsightData, from: string, to: string): EstimateRow[] {
  const byTask = workByTask(data.work);
  return data.tasks.flatMap((t) => {
    const actual = byTask.get(t.id) ?? 0;
    const doneDate = t.doneAt?.slice(0, 10);
    if (!t.done || !t.duration || actual < MIN_SESSION_SEC || !doneDate || doneDate < from || doneDate > to) return [];
    const estimateSec = t.duration * 60;
    return [{ task: t, estimateSec, actualSec: actual, ratio: actual / estimateSec }];
  });
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Als „getroffen“ gilt eine Abweichung bis ±25 %. */
const HIT_LOW = 0.8;
const HIT_HIGH = 1.25;

export interface EstimateSummary {
  n: number;
  /** typischer Faktor (Median): 1,4 = du brauchst 1,4× so lange */
  factor: number | null;
  hitShare: number;
  underShare: number;
  overShare: number;
  byCategory: { categoryId: number | null; n: number; factor: number }[];
  byDifficulty: { label: string; n: number; factor: number | null }[];
  /** am stärksten unterschätzt (absolute Minuten) */
  outliers: EstimateRow[];
}

export function estimateSummary(rows: EstimateRow[]): EstimateSummary {
  const n = rows.length;
  const share = (f: (r: EstimateRow) => boolean) => (n ? rows.filter(f).length / n : 0);
  const cats = new Map<number | null, number[]>();
  for (const r of rows) cats.set(r.task.categoryId, [...(cats.get(r.task.categoryId) ?? []), r.ratio]);
  const band = (lo: number, hi: number) => rows.filter((r) => r.task.difficulty !== null && r.task.difficulty >= lo && r.task.difficulty <= hi);
  return {
    n,
    factor: median(rows.map((r) => r.ratio)),
    hitShare: share((r) => r.ratio >= HIT_LOW && r.ratio <= HIT_HIGH),
    underShare: share((r) => r.ratio > HIT_HIGH),
    overShare: share((r) => r.ratio < HIT_LOW),
    byCategory: [...cats]
      .filter(([, xs]) => xs.length >= 3)
      .map(([categoryId, xs]) => ({ categoryId, n: xs.length, factor: median(xs)! }))
      .sort((a, b) => b.factor - a.factor),
    byDifficulty: [
      { label: "Leicht (1–3)", rows: band(1, 3) },
      { label: "Mittel (4–6)", rows: band(4, 6) },
      { label: "Schwer (7–10)", rows: band(7, 10) },
    ].map((b) => ({ label: b.label, n: b.rows.length, factor: b.rows.length >= 3 ? median(b.rows.map((r) => r.ratio)) : null })),
    outliers: [...rows]
      .filter((r) => r.actualSec - r.estimateSec >= 15 * 60)
      .sort((a, b) => b.actualSec - b.estimateSec - (a.actualSec - a.estimateSec))
      .slice(0, 3),
  };
}

/** „1,4×“ bzw. „genau“ */
export function formatFactor(f: number): string {
  return `${f.toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}×`;
}

// ---------------------------------------------------------------------------
// Zeit je Daily
// ---------------------------------------------------------------------------

export interface DailyTime {
  templateId: number;
  n: number;
  avgSec: number;
  /** Veränderung der jüngeren gegenüber der älteren Hälfte (0,2 = 20 % länger); ab 6 Messungen */
  trend: number | null;
}

export function dailyTimes(data: InsightData, from: string, to: string): DailyTime[] {
  const byTask = workByTask(data.work);
  const per = new Map<number, { date: string; sec: number }[]>();
  for (const t of data.tasks) {
    if (!t.daily || t.templateId === null || !t.date || t.date < from || t.date > to) continue;
    const sec = byTask.get(t.id) ?? 0;
    if (sec < MIN_SESSION_SEC) continue;
    per.set(t.templateId, [...(per.get(t.templateId) ?? []), { date: t.date, sec }]);
  }
  return [...per].map(([templateId, xs]) => {
    xs.sort((a, b) => a.date.localeCompare(b.date));
    const avg = (ys: { sec: number }[]) => ys.reduce((s, y) => s + y.sec, 0) / ys.length;
    const half = Math.floor(xs.length / 2);
    const trend = xs.length >= 6 ? avg(xs.slice(xs.length - half)) / avg(xs.slice(0, half)) - 1 : null;
    return { templateId, n: xs.length, avgSec: avg(xs), trend };
  });
}

// ---------------------------------------------------------------------------
// Wochenvergleich
// ---------------------------------------------------------------------------

export interface WeekNumbers {
  done: number;
  planned: number;
  /** Quote über abgeschlossene Tage der Spanne; null ohne solche */
  rate: number | null;
  notDone: number;
  workSec: number;
}

export interface WeekCompare {
  /** Montag dieser Woche */
  start: string;
  /** Anzahl der verglichenen Tage (Mo bis heute) */
  span: number;
  current: WeekNumbers;
  previous: WeekNumbers;
}

/** Diese Woche (Mo bis heute) gegenüber denselben Tagen der Vorwoche. */
export function weekCompare(days: DayStat[], work: FactWork[], today: string, now = Date.now()): WeekCompare {
  const start = addDays(today, -weekdayOf(today));
  const span = diffDays(start, today) + 1;
  const map = new Map(days.map((d) => [d.date, d]));
  const wd = workByDay(work, now);
  const numbers = (first: string, closedUntil: string): WeekNumbers => {
    let done = 0, planned = 0, notDone = 0, workSec = 0, cDone = 0, cPlanned = 0;
    for (let i = 0; i < span; i++) {
      const date = addDays(first, i);
      const d = map.get(date);
      workSec += wd.get(date) ?? 0;
      if (!d) continue;
      const p = d.total + d.missed + d.postponed;
      done += d.done;
      planned += p;
      notDone += d.skipped + d.postponed + d.missed;
      if (date < closedUntil) {
        cDone += d.done;
        cPlanned += p;
      }
    }
    return { done, planned, rate: cPlanned ? cDone / cPlanned : null, notDone, workSec };
  };
  const prevStart = addDays(start, -7);
  return { start, span, current: numbers(start, today), previous: numbers(prevStart, addDays(today, -7)) };
}

// ---------------------------------------------------------------------------
// Liegezeit
// ---------------------------------------------------------------------------

export interface LeadTimes {
  n: number;
  /** Median in Tagen vom Anlegen bis zum Erledigen */
  median: number | null;
  sameDayShare: number;
  generalMedian: number | null;
  generalN: number;
  /** am längsten offen (allgemein oder von früheren Tagen) */
  waiting: { title: string; days: number; general: boolean }[];
}

export function leadTimes(data: InsightData, from: string, to: string): LeadTimes {
  const done = data.tasks.filter((t) => !t.daily && t.done && t.doneAt && t.doneAt.slice(0, 10) >= from && t.doneAt.slice(0, 10) <= to);
  const lead = (t: FactTask) => Math.max(0, diffDays(t.created, t.doneAt!.slice(0, 10)));
  const all = done.map(lead);
  const general = done.filter((t) => t.date === null).map(lead);
  const waiting = data.tasks
    .filter((t) => !t.daily && !t.done && !t.skipped && (t.date === null || t.date < data.today))
    .map((t) => ({ title: t.title, days: diffDays(t.created, data.today), general: t.date === null }))
    .filter((w) => w.days >= 7)
    .sort((a, b) => b.days - a.days)
    .slice(0, 3);
  return {
    n: all.length,
    median: median(all),
    sameDayShare: all.length ? all.filter((d) => d === 0).length / all.length : 0,
    generalMedian: median(general),
    generalN: general.length,
    waiting,
  };
}

// ---------------------------------------------------------------------------
// Persönliche Rekorde (gesamte Zeit)
// ---------------------------------------------------------------------------

export interface Records {
  mostDone: { date: string; n: number } | null;
  bestWeek: { start: string; n: number } | null;
  mostWorked: { date: string; sec: number } | null;
  longestSession: { date: string; sec: number; title: string } | null;
}

export function records(days: DayStat[], data: InsightData, today: string, now = Date.now()): Records {
  const past = days.filter((d) => d.date <= today);
  const mostDone = past.reduce<Records["mostDone"]>((b, d) => (d.done > (b?.n ?? 0) ? { date: d.date, n: d.done } : b), null);
  const weeks = new Map<string, number>();
  for (const d of past) {
    const s = addDays(d.date, -weekdayOf(d.date));
    weeks.set(s, (weeks.get(s) ?? 0) + d.done);
  }
  const bestWeek = [...weeks].reduce<Records["bestWeek"]>((b, [start, n]) => (n > (b?.n ?? 0) ? { start, n } : b), null);
  const wd = workByDay(data.work, now);
  const mostWorked = [...wd].reduce<Records["mostWorked"]>((b, [date, sec]) => (sec > (b?.sec ?? 0) ? { date, sec } : b), null);
  const titles = new Map(data.tasks.map((t) => [t.id, t.title]));
  const longestSession = data.work
    .filter((w) => !w.manual && w.seconds >= MIN_SESSION_SEC)
    .reduce<Records["longestSession"]>(
      (b, w) => (w.seconds > (b?.sec ?? 0) ? { date: dateOf(w.start), sec: w.seconds, title: titles.get(w.taskId) ?? "" } : b),
      null,
    );
  return { mostDone, bestWeek, mostWorked, longestSession };
}

// ---------------------------------------------------------------------------
// Planung vs. Arbeit
// ---------------------------------------------------------------------------

export interface PlanVsWork {
  /** abgeschlossene Tage mit Schätzungen und gemessener Zeit */
  n: number;
  avgPlannedMin: number;
  avgWorkedMin: number;
  /** Tage, an denen die geplante Zeit die gearbeitete deutlich überstieg (≥ 1,5× und ≥ 1 h mehr) */
  overplanned: number;
}

/** Vergleich nur an Tagen, an denen du Zeit gemessen hast – sonst wäre er unfair. */
export function planVsWork(days: DayStat[], work: FactWork[], from: string, today: string, now = Date.now()): PlanVsWork {
  const wd = workByDay(work, now);
  const rows = days
    .filter((d) => d.date >= from && d.date < today && d.minutesPlanned > 0 && (wd.get(d.date) ?? 0) >= 10 * 60)
    .map((d) => ({ planned: d.minutesPlanned, worked: (wd.get(d.date) ?? 0) / 60 }));
  const n = rows.length;
  return {
    n,
    avgPlannedMin: n ? rows.reduce((s, r) => s + r.planned, 0) / n : 0,
    avgWorkedMin: n ? rows.reduce((s, r) => s + r.worked, 0) / n : 0,
    overplanned: rows.filter((r) => r.planned >= r.worked * 1.5 && r.planned - r.worked >= 60).length,
  };
}

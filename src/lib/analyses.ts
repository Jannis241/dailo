/**
 * Weitere Auswertungen für Statistik und Erkenntnisse: wiederkehrende Aufgaben,
 * Tageskapazität, Zufluss vs. Erledigt, Kategorien im Verlauf, Alter offener
 * Aufgaben, Stimmungskalender und Rückblick. Reine Funktionen (gut testbar).
 */
import { addDays, diffDays, fromIso } from "./dates";
import { normalizeTitle } from "./presets";
import { bucketKey, isPerfect, weekStart, type Granularity } from "./stats";
import type { DayStat, FactTask, InsightData, Stats } from "./types";
import { MIN_SESSION_SEC, median, workByDay, workByTask } from "./workStats";

/** Wochentag (0 = Montag) – gemerkt, weil er für dieselben Tage oft gebraucht wird */
const wdCache = new Map<string, number>();
const wdIndex = (iso: string) => {
  let wd = wdCache.get(iso);
  if (wd === undefined) wdCache.set(iso, (wd = (fromIso(iso).getDay() + 6) % 7));
  return wd;
};
/** Tag, an dem eine erledigte Aufgabe zählt (Tagesaufgabe: ihr Tag, allgemeine: Tag des Abhakens). */
export const doneDay = (t: FactTask) => t.date ?? t.doneAt?.slice(0, 10) ?? null;
/** Aufgaben, die du selbst angelegt hast (ohne Daily Aufgaben und ausgeblendete verpasste). */
const ownTasks = (data: InsightData) => data.tasks.filter((t) => !t.daily && !t.missed);

// ---------------------------------------------------------------------------
// Wiederkehrende Aufgaben
// ---------------------------------------------------------------------------

export interface Recurring {
  key: string;
  title: string;
  categoryId: number | null;
  /** wie oft erledigt */
  count: number;
  /** typischer Abstand in Tagen (Median) */
  gap: number;
  last: string;
  daysSince: number;
  /** nächster eingeplanter Tag (heute oder später), falls vorhanden */
  planned: string | null;
  /** länger her als sonst und nicht eingeplant */
  due: boolean;
  /** typische Schätzung in Minuten */
  estimateMin: number | null;
  /** typische gemessene Zeit in Minuten (ab 2 Messungen) */
  measuredMin: number | null;
  measuredN: number;
}

const recurringCache = new WeakMap<InsightData, Recurring[]>();

/** Aufgaben (ohne Dailys), die du an mindestens 3 verschiedenen Tagen erledigt hast. */
export function recurringTasks(data: InsightData): Recurring[] {
  // mehrere Regeln und die Statistik-Karte fragen dieselben Daten ab
  const cached = recurringCache.get(data);
  if (cached) return cached;
  const result = computeRecurring(data);
  recurringCache.set(data, result);
  return result;
}

function computeRecurring(data: InsightData): Recurring[] {
  const today = data.today;
  const byTask = workByTask(data.work);
  const groups = new Map<string, FactTask[]>();
  for (const t of ownTasks(data)) {
    const k = normalizeTitle(t.title);
    if (k) groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: Recurring[] = [];
  for (const [key, tasks] of groups) {
    const done = tasks.filter((t) => t.done && doneDay(t) && doneDay(t)! <= today);
    const dates = [...new Set(done.map((t) => doneDay(t)!))].sort();
    if (dates.length < 3) continue;
    const gaps = dates.slice(1).map((d, i) => diffDays(dates[i], d));
    const gap = median(gaps) ?? 0;
    const last = dates[dates.length - 1];
    const daysSince = diffDays(last, today);
    const planned = tasks.filter((t) => !t.done && !t.skipped && t.date && t.date >= today).map((t) => t.date!).sort()[0] ?? null;
    const estimates = tasks.map((t) => t.duration).filter((d): d is number => d !== null);
    const measured = done.map((t) => byTask.get(t.id) ?? 0).filter((s) => s >= MIN_SESSION_SEC);
    // Titel & Kategorie wie zuletzt erledigt
    const latest = [...done].sort((a, b) => doneDay(b)!.localeCompare(doneDay(a)!) || b.id - a.id)[0];
    out.push({
      key,
      title: latest.title.trim(),
      categoryId: latest.categoryId,
      count: done.length,
      gap,
      last,
      daysSince,
      planned,
      due: !planned && gap > 0 && daysSince >= Math.max(2, Math.ceil(gap * 1.5)),
      estimateMin: median(estimates),
      measuredMin: measured.length >= 2 ? median(measured)! / 60 : null,
      measuredN: measured.length,
    });
  }
  return out.sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
}

// ---------------------------------------------------------------------------
// Tageskapazität
// ---------------------------------------------------------------------------

export interface Capacity {
  /** typische erledigte Minuten (laut Schätzungen) */
  minutes: number;
  /** aus demselben Wochentag berechnet (sonst aus allen Tagen) */
  weekday: boolean;
  samples: number;
}

/**
 * Wie viel (geschätzte Zeit) du an einem Tag typischerweise erledigst: Median
 * der letzten 12 gleichen Wochentage mit Erledigtem (ab 3), sonst der letzten
 * 28 Tage (ab 5). Nur vergangene Tage zählen.
 */
export function capacityFor(doneMinutes: Map<string, number>, date: string, today: string): Capacity | null {
  // Grenzen einmal berechnen, Wochentag nur für Tage im Fenster (wird für viele Tage aufgerufen)
  const from84 = addDays(today, -84);
  const from28 = addDays(today, -28);
  const wd = wdIndex(date);
  const same: number[] = [];
  const recent: number[] = [];
  for (const [d, m] of doneMinutes) {
    if (d >= today || d < from84 || m <= 0) continue;
    if (wdIndex(d) === wd) same.push(m);
    if (d >= from28) recent.push(m);
  }
  if (same.length >= 3) return { minutes: median(same)!, weekday: true, samples: same.length };
  if (recent.length >= 5) return { minutes: median(recent)!, weekday: false, samples: recent.length };
  return null;
}

/** Deutlich mehr geplant als sonst geschafft: mindestens 20 % und 30 Minuten darüber. */
export const overCapacity = (plannedMin: number, cap: Capacity | null) =>
  !!cap && plannedMin > cap.minutes * 1.2 && plannedMin - cap.minutes >= 30;

/** Geschätzte Minuten erledigter Aufgaben je Tag (aus den Erkenntnis-Daten). */
export function doneMinutesByDay(data: InsightData): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of data.tasks) {
    if (!t.done || !t.date || !t.duration) continue;
    m.set(t.date, (m.get(t.date) ?? 0) + t.duration);
  }
  return m;
}

/** Geplante Minuten je Tag (alles außer Übersprungenem, mit Schätzung). */
export function plannedMinutesByDay(data: InsightData): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of data.tasks) {
    if (t.skipped || !t.date || !t.duration) continue;
    m.set(t.date, (m.get(t.date) ?? 0) + t.duration);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Zufluss vs. Erledigt
// ---------------------------------------------------------------------------

export interface FlowBucket {
  key: string;
  created: number;
  done: number;
}

/** Selbst angelegte und erledigte Aufgaben (ohne Dailys) je Abschnitt. */
export function inflow(data: InsightData, from: string, to: string, gran: Granularity): Map<string, FlowBucket> {
  const out = new Map<string, FlowBucket>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const key = bucketKey(d, gran);
    if (!out.has(key)) out.set(key, { key, created: 0, done: 0 });
  }
  for (const t of ownTasks(data)) {
    if (t.created >= from && t.created <= to) out.get(bucketKey(t.created, gran))!.created++;
    const d = t.done ? doneDay(t) : null;
    if (d && d >= from && d <= to) out.get(bucketKey(d, gran))!.done++;
  }
  return out;
}

/**
 * Offene allgemeine Aufgaben am Ende eines Tages (angenähert: was heute ohne
 * Tag ist, angelegt bis dahin und noch nicht erledigt).
 */
export function generalOpenAt(data: InsightData, date: string): number {
  return ownTasks(data).filter(
    (t) => t.date === null && t.created <= date && !(t.done && t.doneAt && t.doneAt.slice(0, 10) <= date),
  ).length;
}

// ---------------------------------------------------------------------------
// Kategorien im Verlauf
// ---------------------------------------------------------------------------

export interface CategoryTimeline {
  /** Kategorien in fester Reihenfolge (meiste zuerst); `"other"` = alle übrigen */
  series: (number | null | "other")[];
  /** Abschnitt → Anzahl je Reihe (gleiche Reihenfolge wie `series`) */
  values: Map<string, number[]>;
}

/** Erledigte Aufgaben je Kategorie und Abschnitt: die 5 häufigsten, der Rest als „Andere“. */
export function categoryTimeline(data: InsightData, from: string, to: string, gran: Granularity, top = 5): CategoryTimeline {
  const done = data.tasks.filter((t) => t.done && !t.missed && doneDay(t) && doneDay(t)! >= from && doneDay(t)! <= to);
  const totals = new Map<number | null, number>();
  for (const t of done) totals.set(t.categoryId, (totals.get(t.categoryId) ?? 0) + 1);
  const ranked = [...totals].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const main = ranked.slice(0, top);
  const series: CategoryTimeline["series"] = ranked.length > top ? [...main, "other"] : main;
  const values = new Map<string, number[]>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const key = bucketKey(d, gran);
    if (!values.has(key)) values.set(key, series.map(() => 0));
  }
  for (const t of done) {
    const i = main.includes(t.categoryId) ? main.indexOf(t.categoryId) : series.length - 1;
    values.get(bucketKey(doneDay(t)!, gran))![i]++;
  }
  return { series, values };
}

// ---------------------------------------------------------------------------
// Alter offener Aufgaben
// ---------------------------------------------------------------------------

export const AGE_BUCKETS = [
  { label: "bis 1 Woche", max: 7 },
  { label: "1–4 Wochen", max: 28 },
  { label: "1–3 Monate", max: 91 },
  { label: "über 3 Monate", max: Infinity },
] as const;

export interface OpenAges {
  /** Anzahl je Altersstufe (wie `AGE_BUCKETS`) */
  counts: number[];
  total: number;
  /** Median-Alter in Tagen */
  median: number | null;
}

/**
 * Wie lange Offenes schon wartet: allgemeine Aufgaben seit dem Anlegen,
 * liegen gebliebene Tagesaufgaben seit ihrem Tag.
 */
export function openAges(data: InsightData): OpenAges {
  const today = data.today;
  const ages = ownTasks(data)
    .filter((t) => !t.done && !t.skipped && (t.date === null || t.date < today))
    .map((t) => Math.max(0, diffDays(t.date ?? t.created, today)));
  const counts = AGE_BUCKETS.map(() => 0);
  for (const a of ages) counts[AGE_BUCKETS.findIndex((b) => a <= b.max)]++;
  return { counts, total: ages.length, median: median(ages) };
}

// ---------------------------------------------------------------------------
// Stimmungskalender
// ---------------------------------------------------------------------------

export interface MoodCell {
  date: string;
  /** 1–5, 0 = keine Angabe */
  mood: number;
  future: boolean;
  beforeStart: boolean;
}

/** Stimmung je Tag als Kalender (Spalten = Wochen Mo–So), endet mit der aktuellen Woche. */
export function moodCalendar(days: DayStat[], today: string, firstUse: string, weeks = 53): MoodCell[][] {
  const map = new Map(days.map((d) => [d.date, d.mood ?? 0]));
  const start = addDays(weekStart(today), -(weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, r) => {
      const date = addDays(start, w * 7 + r);
      return { date, mood: date <= today ? (map.get(date) ?? 0) : 0, future: date > today, beforeStart: date < firstUse };
    }),
  );
}

// ---------------------------------------------------------------------------
// Rückblick
// ---------------------------------------------------------------------------

export type ReviewPeriod = "week" | "month";

export interface PeriodSummary {
  from: string;
  to: string;
  done: number;
  /** Quote über die Tage des Abschnitts; null ohne Geplantes */
  rate: number | null;
  workSec: number;
  perfectDays: number;
  avgMood: number | null;
  bestDay: { date: string; n: number } | null;
  topCategory: { id: number | null; n: number } | null;
}

export interface Review {
  current: PeriodSummary;
  previous: PeriodSummary;
}

/** Letzte abgeschlossene Woche (Mo–So) bzw. letzter abgeschlossener Monat. */
export function reviewPeriod(today: string, period: ReviewPeriod): { from: string; to: string; prevFrom: string; prevTo: string } {
  if (period === "week") {
    const to = addDays(weekStart(today), -1);
    const from = addDays(to, -6);
    return { from, to, prevFrom: addDays(from, -7), prevTo: addDays(from, -1) };
  }
  const first = `${today.slice(0, 7)}-01`;
  const to = addDays(first, -1);
  const from = `${to.slice(0, 7)}-01`;
  const prevTo = addDays(from, -1);
  return { from, to, prevFrom: `${prevTo.slice(0, 7)}-01`, prevTo };
}

function summarizePeriod(all: Stats, data: InsightData, from: string, to: string, work: Map<string, number>): PeriodSummary {
  const days = all.days.filter((d) => d.date >= from && d.date <= to);
  const planned = days.reduce((s, d) => s + d.total + d.missed + d.postponed, 0);
  const dayDone = days.reduce((s, d) => s + d.done, 0);
  const done = data.tasks.filter((t) => t.done && !t.missed && doneDay(t) && doneDay(t)! >= from && doneDay(t)! <= to);
  const moods = days.map((d) => d.mood).filter((m): m is number => !!m);
  const cats = new Map<number | null, number>();
  for (const t of done) cats.set(t.categoryId, (cats.get(t.categoryId) ?? 0) + 1);
  const top = [...cats].sort((a, b) => b[1] - a[1])[0];
  const best = days.reduce<PeriodSummary["bestDay"]>((b, d) => (d.done > (b?.n ?? 0) ? { date: d.date, n: d.done } : b), null);
  let workSec = 0;
  for (const [d, s] of work) if (d >= from && d <= to) workSec += s;
  return {
    from,
    to,
    done: done.length,
    rate: planned ? dayDone / planned : null,
    workSec,
    perfectDays: days.filter(isPerfect).length,
    avgMood: moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null,
    bestDay: best,
    topCategory: top ? { id: top[0], n: top[1] } : null,
  };
}

/** Rückblick auf den letzten abgeschlossenen Abschnitt; null, wenn Dailo da noch nicht genutzt wurde. */
export function review(all: Stats, data: InsightData, period: ReviewPeriod, now = Date.now()): Review | null {
  const p = reviewPeriod(all.today, period);
  if (p.to < all.firstUse) return null;
  const work = workByDay(data.work, now);
  return {
    current: summarizePeriod(all, data, p.from, p.to, work),
    previous: summarizePeriod(all, data, p.prevFrom, p.prevTo, work),
  };
}

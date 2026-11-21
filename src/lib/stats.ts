/** Reine Berechnungen für die Statistik-Seite (ohne React, gut testbar). */
import { addDays, diffDays, formatShort, fromIso, monthShort } from "./dates";
import type { DayStat, Stats } from "./types";

export type Range = "7" | "30" | "90" | "365" | "all";

export const RANGES: { key: Range; label: string }[] = [
  { key: "7", label: "7 Tage" },
  { key: "30", label: "30 Tage" },
  { key: "90", label: "3 Monate" },
  { key: "365", label: "1 Jahr" },
  { key: "all", label: "Gesamt" },
];

/** Erster Tag des Zeitraums (nie vor dem ersten Nutzungstag). */
export function rangeStart(range: Range, today: string, firstUse: string, days: DayStat[] = []): string {
  const earliest = [firstUse, ...days.map((d) => d.date)].filter((d) => d <= today).sort()[0] ?? today;
  if (range === "all") return earliest;
  const start = addDays(today, -(Number(range) - 1));
  return start < earliest ? earliest : start;
}

/** Geplant = Aufgaben am Tag + verpasste Routinen + von dort weg verschobene Aufgaben. */
const planned = (d: DayStat) => d.total + d.missed + d.postponed;

function byDate(days: DayStat[]) {
  return new Map(days.map((d) => [d.date, d]));
}

export interface Streak {
  current: number;
  best: number;
}

/**
 * Serie = aufeinanderfolgende Kalendertage, an denen die Bedingung erfüllt ist.
 * Heute zählt mit, sobald die Bedingung erfüllt ist – ein noch laufender Tag
 * unterbricht die Serie aber nicht.
 */
export function streak(days: DayStat[], today: string, ok: (d: DayStat) => boolean): Streak {
  const map = byDate(days);
  const hit = (date: string) => {
    const d = map.get(date);
    return !!d && ok(d);
  };
  let current = 0;
  let cursor = hit(today) ? today : addDays(today, -1);
  while (hit(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    if (d.date > today) break;
    if (!ok(d)) {
      run = 0;
      prev = d.date;
      continue;
    }
    run = prev !== null && addDays(prev, 1) === d.date && run > 0 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d.date;
  }
  return { current, best: Math.max(best, current) };
}

/**
 * Serie nur über die Tage, an denen `relevant` gilt (z. B. Tage mit geplanten
 * Routinen) – andere Tage unterbrechen sie nicht. Ein heute noch offener Tag auch nicht.
 */
export function streakOver(days: DayStat[], today: string, relevant: (d: DayStat) => boolean, ok: (d: DayStat) => boolean): Streak {
  const list = days.filter((d) => d.date <= today && relevant(d));
  let current = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    if (ok(list[i])) current++;
    else if (i === list.length - 1 && list[i].date === today) continue;
    else break;
  }
  let best = 0;
  let run = 0;
  for (const d of list) {
    run = ok(d) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current) };
}

/** An diesem Tag waren Routinen geplant */
export const hasDailies = (d: DayStat) => d.dailyTotal + d.missed > 0;

export const isActive = (d: DayStat) => d.done > 0;
/** Perfekt = alles Geplante erledigt. Übersprungenes zählt ehrlich als nicht geschafft. */
export const isPerfect = (d: DayStat) => planned(d) > 0 && d.done === d.total && d.missed === 0 && d.postponed === 0;
export const isDailyPerfect = (d: DayStat) => d.dailyTotal + d.missed > 0 && d.missed === 0 && d.dailyDone === d.dailyTotal;

export interface Summary {
  from: string;
  to: string;
  calendarDays: number;
  activeDays: number;
  perfectDays: number;
  done: number;
  planned: number;
  /** bewusst übersprungen im Zeitraum */
  skipped: number;
  /** von einem begonnenen Tag weg verschoben */
  postponed: number;
  /** Anteil übersprungen + verschoben am Geplanten (abgeschlossene Tage); null, wenn noch keine */
  skipRate: number | null;
  /** Ø Stimmung (1–5) im Zeitraum; null ohne Einträge */
  avgMood: number | null;
  moodDays: number;
  /** Quote über abgeschlossene Tage (bis gestern); null, wenn noch keine */
  rate: number | null;
  avgPerDay: number;
  avgPerActiveDay: number;
  minutesDone: number;
  bestDay: DayStat | null;
}

export function summarize(stats: Stats, from: string): Summary {
  const to = stats.today;
  const inRange = stats.days.filter((d) => d.date >= from && d.date <= to);
  const closed = inRange.filter((d) => d.date < to);
  const closedPlanned = closed.reduce((s, d) => s + planned(d), 0);
  const closedDone = closed.reduce((s, d) => s + d.done, 0);
  const done = inRange.reduce((s, d) => s + d.done, 0) + stats.generalDone;
  const calendarDays = Math.max(1, diffDays(from, to) + 1);
  const activeDays = inRange.filter(isActive).length;
  const bestDay = inRange.reduce<DayStat | null>((b, d) => (d.done > (b?.done ?? 0) ? d : b), null);
  const moods = inRange.map((d) => d.mood).filter((m): m is number => m !== null && m !== undefined);
  return {
    from,
    to,
    calendarDays,
    activeDays,
    perfectDays: inRange.filter(isPerfect).length,
    done,
    planned: inRange.reduce((s, d) => s + planned(d), 0),
    skipped: inRange.reduce((s, d) => s + d.skipped, 0),
    postponed: inRange.reduce((s, d) => s + d.postponed, 0),
    skipRate: closedPlanned ? closed.reduce((s, d) => s + d.skipped + d.postponed, 0) / closedPlanned : null,
    avgMood: moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null,
    moodDays: moods.length,
    rate: closedPlanned ? closedDone / closedPlanned : null,
    avgPerDay: done / calendarDays,
    avgPerActiveDay: activeDays ? inRange.reduce((s, d) => s + d.done, 0) / activeDays : 0,
    minutesDone: inRange.reduce((s, d) => s + d.minutesDone, 0),
    bestDay,
  };
}

export interface Bucket {
  key: string;
  label: string;
  /** ausführliche Bezeichnung für Tooltips */
  title: string;
  done: number;
  /** übersprungen + verschoben (nicht geschafft, aber entschieden) */
  skipped: number;
  postponed: number;
  /** offen geblieben (inkl. verpasster Routinen); heute: noch offen */
  open: number;
}

export type Granularity = "day" | "week" | "month";

export function granularityFor(from: string, to: string): Granularity {
  const span = diffDays(from, to) + 1;
  if (span <= 31) return "day";
  if (span <= 120) return "week";
  return "month";
}

/** Montag der Woche */
export function weekStart(iso: string): string {
  const wd = (fromIso(iso).getDay() + 6) % 7;
  return addDays(iso, -wd);
}

/** ISO-Kalenderwoche */
export function isoWeek(iso: string): number {
  const d = fromIso(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 3); // Donnerstag dieser Woche
  const first = new Date(d.getFullYear(), 0, 4, 12);
  first.setDate(first.getDate() - ((first.getDay() + 6) % 7) + 3); // Donnerstag der KW 1
  return 1 + Math.round((d.getTime() - first.getTime()) / (7 * 86_400_000));
}

/** Erledigt / offen-geblieben je Tag, Woche oder Monat (lückenlos). */
/** Schlüssel des Abschnitts (Tag, Woche oder Monat), in den ein Datum fällt – wie bei `buckets`. */
export function bucketKey(d: string, gran: Granularity): string {
  return gran === "day" ? d : gran === "week" ? weekStart(d) : d.slice(0, 7);
}

export function buckets(days: DayStat[], from: string, to: string, gran: Granularity): Bucket[] {
  const map = byDate(days);
  const out = new Map<string, Bucket>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    let key: string, label: string, title: string;
    if (gran === "day") {
      key = d;
      label = String(fromIso(d).getDate());
      title = formatShort(d);
    } else if (gran === "week") {
      key = weekStart(d);
      label = `KW ${isoWeek(key)}`;
      title = `Woche ab ${formatShort(key)}`;
    } else {
      key = d.slice(0, 7);
      label = monthShort(d);
      title = `${monthShort(d)} ${d.slice(0, 4)}`;
    }
    const b = out.get(key) ?? { key, label, title, done: 0, skipped: 0, postponed: 0, open: 0 };
    const s = map.get(d);
    if (s) {
      b.done += s.done;
      b.skipped += s.skipped + s.postponed;
      b.postponed += s.postponed;
      // Vergangenes Offenes = nicht geschafft; heute = noch offen
      b.open += s.total - s.done - s.skipped + s.missed;
    }
    out.set(key, b);
  }
  return [...out.values()];
}

export interface WeekdayProfile {
  /** 0 = Montag */
  index: number;
  label: string;
  name: string;
  avgDone: number;
  avgSkipped: number;
  avgOpen: number;
  avgMinutes: number;
}

/** Durchschnittliche Belastung je Wochentag (über alle Kalendertage im Zeitraum). */
export function weekdayProfile(days: DayStat[], from: string, to: string): WeekdayProfile[] {
  const map = byDate(days);
  const acc = Array.from({ length: 7 }, () => ({ n: 0, done: 0, skipped: 0, open: 0, min: 0 }));
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const i = (fromIso(d).getDay() + 6) % 7;
    const s = map.get(d);
    acc[i].n++;
    if (s) {
      acc[i].done += s.done;
      acc[i].skipped += s.skipped + s.postponed;
      acc[i].open += s.total - s.done - s.skipped + s.missed;
      acc[i].min += s.minutesPlanned;
    }
  }
  const labels = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const names = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  return acc.map((a, i) => ({
    index: i,
    label: labels[i],
    name: names[i],
    avgDone: a.n ? a.done / a.n : 0,
    avgSkipped: a.n ? a.skipped / a.n : 0,
    avgOpen: a.n ? a.open / a.n : 0,
    avgMinutes: a.n ? a.min / a.n : 0,
  }));
}

export interface HeatCell {
  date: string;
  done: number;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
  beforeStart: boolean;
}

/** Aktivitätskalender: `weeks` Spalten (Mo–So), endet mit der aktuellen Woche. */
export function heatmap(days: DayStat[], today: string, firstUse: string, weeks = 53): HeatCell[][] {
  const map = byDate(days);
  const start = addDays(weekStart(today), -(weeks - 1) * 7);
  // Stufen relativ zum 90. Perzentil, damit einzelne Ausreißer die Skala nicht plattdrücken
  const values = days.filter((d) => d.date <= today && d.done > 0).map((d) => d.done).sort((a, b) => a - b);
  const p90 = values[Math.min(values.length - 1, Math.floor(0.9 * values.length))] ?? 1;
  const cols: HeatCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: HeatCell[] = [];
    for (let r = 0; r < 7; r++) {
      const date = addDays(start, w * 7 + r);
      const done = date <= today ? (map.get(date)?.done ?? 0) : 0;
      const level = (done === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((4 * done) / p90)))) as HeatCell["level"];
      col.push({ date, done, level, future: date > today, beforeStart: date < firstUse });
    }
    cols.push(col);
  }
  return cols;
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatHours(min: number): string {
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  return `${h >= 100 ? Math.round(h) : h.toLocaleString("de-DE", { maximumFractionDigits: 1 })} h`;
}

export const pct = (x: number) => `${Math.round(x * 100)} %`;
export const num = (x: number, digits = 1) => x.toLocaleString("de-DE", { maximumFractionDigits: digits });

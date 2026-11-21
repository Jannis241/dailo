import { describe, expect, it } from "vitest";
import {
  AGE_BUCKETS, capacityFor, categoryTimeline, generalOpenAt, inflow, moodCalendar, openAges, overCapacity, recurringTasks,
  review, reviewPeriod,
} from "./analyses";
import { addDays } from "./dates";
import { generateInsights } from "./insights";
import type { DayStat, FactTask, InsightData, Stats } from "./types";

const TODAY = "2026-11-19"; // Donnerstag
let nextId = 1;
const task = (p: Partial<FactTask>): FactTask => ({
  id: nextId++, date: null, daily: false, done: false, doneAt: null, skipped: false, skippedAt: null, skipReason: null, created: TODAY,
  difficulty: null, duration: null, categoryId: null, templateId: null, title: "x", subtasks: 0, subtasksDone: 0, notes: false,
  missed: false, ...p,
});
const data = (tasks: FactTask[], extra: Partial<InsightData> = {}): InsightData => ({
  today: TODAY, firstUse: "2026-01-01", tasks, missed: [], postponed: [], moods: [], work: [], ...extra,
});
const gym = (date: string, p: Partial<FactTask> = {}) =>
  task({ title: "Gym", date, created: date, done: true, doneAt: `${date} 18:00`, duration: 60, categoryId: 3, ...p });

describe("Wiederkehrende Aufgaben", () => {
  it("erkennt Rhythmus, Fälligkeit und gemessene Dauer", () => {
    const tasks = [gym("2026-10-30"), gym("2026-11-02"), gym("2026-11-05"), gym("2026-11-08"), task({ title: "gym ", date: "2026-11-01", skipped: true })];
    const work = tasks.slice(0, 3).map((t) => ({ taskId: t.id, start: `${t.date}T18:00:00`, end: `${t.date}T19:12:00`, seconds: 72 * 60, manual: false }));
    const [r] = recurringTasks(data(tasks, { work }));
    expect(r).toMatchObject({ title: "Gym", count: 4, gap: 3, last: "2026-11-08", daysSince: 11, due: true, estimateMin: 60, measuredMin: 72, measuredN: 3 });
  });

  it("eingeplant = nicht fällig; zu selten = keine wiederkehrende Aufgabe; Routinen zählen nicht", () => {
    const tasks = [gym("2026-11-01"), gym("2026-11-03"), gym("2026-11-05"), gym("2026-11-21", { done: false, doneAt: null })];
    expect(recurringTasks(data(tasks))[0]).toMatchObject({ planned: "2026-11-21", due: false });
    expect(recurringTasks(data([gym("2026-11-01"), gym("2026-11-03")]))).toEqual([]);
    expect(recurringTasks(data(["2026-11-01", "2026-11-02", "2026-11-03"].map((d) => gym(d, { daily: true }))))).toEqual([]);
  });

  it("liefert die Erkenntnisse „ist wieder dran“ und „dauert gemessen …“", () => {
    const tasks = ["2026-10-20", "2026-10-23", "2026-10-26", "2026-10-29", "2026-11-01"].map((d) => gym(d));
    const work = tasks.map((t) => ({ taskId: t.id, start: `${t.date}T18:00:00`, end: `${t.date}T19:30:00`, seconds: 90 * 60, manual: false }));
    const ins = generateInsights(data(tasks, { work }), [], []);
    expect(ins.find((i) => i.id === "wiederkehrend.rhythmus")?.title).toBe("Gym ist wieder dran");
    expect(ins.find((i) => i.id === "wiederkehrend.dauer")?.title).toBe("Gym dauert gemessen 1,5 Stunden statt 1 Stunde");
  });
});

describe("Tageskapazität", () => {
  const thursdays = ["2026-10-29", "2026-11-05", "2026-11-12"];
  it("nimmt den Median derselben Wochentage, sonst der letzten 28 Tage", () => {
    const m = new Map([[thursdays[0], 120], [thursdays[1], 180], [thursdays[2], 240], ["2026-11-18", 30]]);
    expect(capacityFor(m, TODAY, TODAY)).toEqual({ minutes: 180, weekday: true, samples: 3 });
    const recent = new Map(["2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"].map((d, i) => [d, 60 + i * 30] as [string, number]));
    expect(capacityFor(recent, TODAY, TODAY)).toEqual({ minutes: 120, weekday: false, samples: 5 });
    expect(capacityFor(new Map([["2026-11-18", 60]]), TODAY, TODAY)).toBeNull();
    // heute selbst zählt nie mit
    expect(capacityFor(new Map(thursdays.slice(0, 2).map((d) => [d, 60] as [string, number]).concat([[TODAY, 60]])), TODAY, TODAY)).toBeNull();
  });

  it("warnt erst bei deutlich mehr (≥ 20 % und ≥ 30 Minuten)", () => {
    const cap = { minutes: 180, weekday: true, samples: 3 };
    expect(overCapacity(300, cap)).toBe(true);
    expect(overCapacity(210, cap)).toBe(false);
    expect(overCapacity(500, null)).toBe(false);
  });
});

describe("Zufluss, Kategorien, Alter", () => {
  const tasks = [
    task({ created: "2026-11-16", date: null }),
    task({ created: "2026-11-16", date: "2026-11-17", done: true, doneAt: "2026-11-17 09:00", categoryId: 1 }),
    task({ created: "2026-11-10", date: null, done: true, doneAt: "2026-11-18 10:00", categoryId: 2 }),
    task({ created: "2026-11-18", date: "2026-11-18", daily: true, done: true, doneAt: "2026-11-18 08:00", categoryId: 1 }),
    task({ created: "2026-08-01", date: null }),
    task({ created: "2026-11-01", date: "2026-11-02" }),
  ];

  it("zählt Angelegtes und Erledigtes ohne Routinen je Abschnitt", () => {
    const f = inflow(data(tasks), "2026-11-16", TODAY, "day");
    expect(f.get("2026-11-16")).toEqual({ key: "2026-11-16", created: 2, done: 0 });
    expect(f.get("2026-11-17")!.done).toBe(1);
    expect(f.get("2026-11-18")).toEqual({ key: "2026-11-18", created: 0, done: 1 });
    expect(generalOpenAt(data(tasks), "2026-11-17")).toBe(3);
    expect(generalOpenAt(data(tasks), TODAY)).toBe(2);
  });

  it("Kategorien im Verlauf: häufigste zuerst, Rest als „Andere“", () => {
    const tl = categoryTimeline(data(tasks), "2026-11-16", TODAY, "day", 1);
    expect(tl.series).toEqual([1, "other"]);
    expect(tl.values.get("2026-11-18")).toEqual([1, 1]);
  });

  it("Alter offener Aufgaben: allgemeine seit Anlegen, liegen gebliebene seit ihrem Tag", () => {
    const a = openAges(data(tasks));
    expect(a.total).toBe(3);
    expect(a.counts).toEqual([1, 1, 0, 1]);
    expect(a.counts.length).toBe(AGE_BUCKETS.length);
  });
});

describe("Stimmungskalender & Rückblick", () => {
  const day = (date: string, p: Partial<DayStat> = {}): DayStat => ({
    date, total: 0, done: 0, skipped: 0, postponed: 0, mood: null, dailyTotal: 0, dailyDone: 0, dailySkipped: 0, missed: 0,
    minutesPlanned: 0, minutesDone: 0, ...p,
  });

  it("Stimmung je Tag, Zukunft und Zeit vor dem Start markiert", () => {
    const cal = moodCalendar([day("2026-11-17", { mood: 4 })], TODAY, "2026-11-10", 2);
    const cells = cal.flat();
    expect(cells.find((c) => c.date === "2026-11-17")!.mood).toBe(4);
    expect(cells.find((c) => c.date === "2026-11-20")!.future).toBe(true);
    expect(cells.find((c) => c.date === "2026-11-09")!.beforeStart).toBe(true);
  });

  it("Rückblick: letzte volle Woche bzw. letzter Monat, mit Vorperiode", () => {
    expect(reviewPeriod(TODAY, "week")).toEqual({ from: "2026-11-09", to: "2026-11-15", prevFrom: "2026-11-02", prevTo: "2026-11-08" });
    expect(reviewPeriod(TODAY, "month")).toEqual({ from: "2026-10-01", to: "2026-10-31", prevFrom: "2026-09-01", prevTo: "2026-09-30" });
    const stats = {
      today: TODAY, firstUse: "2026-01-01",
      days: [day("2026-11-10", { total: 4, done: 3, mood: 5 }), day("2026-11-12", { total: 2, done: 2, mood: 3 }), day("2026-11-03", { total: 2, done: 1 })],
    } as unknown as Stats;
    const tasks = [
      ...Array.from({ length: 3 }, () => task({ date: "2026-11-10", done: true, categoryId: 2 })),
      ...Array.from({ length: 2 }, () => task({ date: "2026-11-12", done: true, categoryId: 1 })),
      task({ date: "2026-11-03", done: true }),
      task({ date: null, done: true, doneAt: "2026-11-14 12:00", categoryId: 2 }),
    ];
    const work = [{ taskId: 1, start: "2026-11-10T09:00:00", end: "2026-11-10T10:00:00", seconds: 3600, manual: false }];
    const r = review(stats, data(tasks, { work }), "week")!;
    expect(r.current).toMatchObject({ done: 6, rate: 5 / 6, workSec: 3600, perfectDays: 1, avgMood: 4, bestDay: { date: "2026-11-10", n: 3 }, topCategory: { id: 2, n: 4 } });
    expect(r.previous).toMatchObject({ done: 1, rate: 0.5, workSec: 0 });
    expect(review({ ...stats, firstUse: "2026-11-18" }, data([]), "week")).toBeNull();
  });
});

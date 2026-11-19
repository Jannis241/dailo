import { describe, expect, it } from "vitest";
import type { DayStat, FactTask, FactWork, InsightData } from "./types";
import {
  dailyTimes, estimateRows, estimateSummary, leadTimes, planVsWork, records, splitSession, weekCompare, workByDay, workSummary,
} from "./workStats";

const TODAY = "2026-11-19"; // Donnerstag
let id = 1;
const task = (p: Partial<FactTask>): FactTask => ({
  id: id++, date: null, daily: false, done: false, doneAt: null, skipped: false, skippedAt: null, skipReason: null, created: TODAY,
  difficulty: null, duration: null, categoryId: null, templateId: null, title: "x", subtasks: 0, subtasksDone: 0, notes: false, ...p,
});
const session = (taskId: number, start: string, min: number): FactWork => {
  const s = new Date(start).getTime();
  const e = new Date(s + min * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  const end = `${e.getFullYear()}-${p(e.getMonth() + 1)}-${p(e.getDate())}T${p(e.getHours())}:${p(e.getMinutes())}:${p(e.getSeconds())}`;
  return { taskId, start, end, seconds: min * 60, manual: false };
};
const data = (tasks: FactTask[], work: FactWork[]): InsightData => ({ today: TODAY, firstUse: "2026-10-01", tasks, missed: [], postponed: [], moods: [], work });
const day = (date: string, p: Partial<DayStat> = {}): DayStat => ({
  date, total: 0, done: 0, skipped: 0, postponed: 0, mood: null, dailyTotal: 0, dailyDone: 0, dailySkipped: 0, missed: 0,
  minutesPlanned: 0, minutesDone: 0, ...p,
});

describe("Arbeitszeit", () => {
  it("verteilt Sitzungen über Stunden- und Tagesgrenzen", () => {
    const parts = splitSession(session(1, "2026-11-18T23:30:00", 60));
    expect(parts.map((p) => [p.date, p.hour, p.sec])).toEqual([
      ["2026-11-18", 23, 1800],
      ["2026-11-19", 0, 1800],
    ]);
    const m = workByDay([session(1, "2026-11-18T23:30:00", 60), { taskId: 1, start: "2026-11-19T10:00:00", end: "2026-11-19T10:00:00", seconds: -600, manual: true }]);
    expect(m.get("2026-11-18")).toBe(1800);
    expect(m.get("2026-11-19")).toBe(1200);
  });

  it("fasst Sitzungen, Kernzeit-Stunden und Kategorien zusammen", () => {
    const a = task({ done: true, categoryId: 1 });
    const b = task({ done: true, categoryId: 2 });
    const s = workSummary(data([a, b], [session(a.id, "2026-11-18T09:00:00", 50), session(a.id, "2026-11-18T14:00:00", 10), session(b.id, "2026-11-19T09:10:00", 30), { ...session(b.id, "2026-11-19T12:00:00", 0.5) }]), "2026-11-18", TODAY);
    expect(s.totalSec).toBe(90 * 60 + 30);
    expect(s.sessions).toBe(3); // 30-Sekunden-Sitzung zählt nicht
    expect(s.longest?.sec).toBe(50 * 60);
    expect(s.byHour[9]).toBe(80 * 60);
    expect(s.byCategory[0]).toEqual({ categoryId: 1, sec: 3600 });
    expect(s.sessionsPerTask).toBe(1.5);
  });
});

describe("Schätzung vs. Realität", () => {
  it("vergleicht nur Erledigtes mit Schätzung und Messung", () => {
    const tasks = [
      task({ done: true, duration: 30, difficulty: 2, doneAt: "2026-11-18 10:00" }),
      task({ done: true, duration: 30, difficulty: 8, doneAt: "2026-11-18 11:00" }),
      task({ done: true, duration: 60, difficulty: 9, doneAt: "2026-11-18 12:00" }),
      task({ done: false, duration: 30 }),
      task({ done: true, doneAt: "2026-11-18 13:00" }),
    ];
    const work = [
      session(tasks[0].id, "2026-11-18T09:30:00", 30),
      session(tasks[1].id, "2026-11-18T10:00:00", 60),
      session(tasks[2].id, "2026-11-18T10:30:00", 90),
      session(tasks[3].id, "2026-11-18T13:00:00", 20),
      session(tasks[4].id, "2026-11-18T12:00:00", 20),
    ];
    const rows = estimateRows(data(tasks, work), "2026-11-01", TODAY);
    expect(rows.map((r) => r.ratio)).toEqual([1, 2, 1.5]);
    const s = estimateSummary(rows);
    expect(s.factor).toBe(1.5);
    expect(s.hitShare).toBeCloseTo(1 / 3);
    expect(s.byDifficulty[2]).toEqual({ label: "Schwer (7–10)", n: 2, factor: null });
    expect(s.outliers[0].task.id).toBe(tasks[1].id);
  });
});

describe("Wochenvergleich, Liegezeit, Rekorde, Planung", () => {
  it("vergleicht Mo–heute mit denselben Tagen der Vorwoche", () => {
    const days = [day("2026-11-16", { total: 4, done: 3 }), day("2026-11-17", { total: 2, done: 2 }), day("2026-11-09", { total: 4, done: 1, skipped: 2 })];
    const w = weekCompare(days, [session(1, "2026-11-17T10:00:00", 60), session(1, "2026-11-10T10:00:00", 30)], TODAY);
    expect(w.start).toBe("2026-11-16");
    expect(w.span).toBe(4);
    expect(w.current).toMatchObject({ done: 5, planned: 6, workSec: 3600, notDone: 0 });
    expect(w.current.rate).toBeCloseTo(5 / 6);
    expect(w.previous).toMatchObject({ done: 1, planned: 4, workSec: 1800, notDone: 2, rate: 0.25 });
  });

  it("Liegezeit und lange Wartende", () => {
    const d = data([
      task({ done: true, created: "2026-11-10", doneAt: "2026-11-12 10:00", date: "2026-11-12" }),
      task({ done: true, created: "2026-11-18", doneAt: "2026-11-18 10:00", date: "2026-11-18" }),
      task({ done: true, created: "2026-11-01", doneAt: "2026-11-15 10:00" }),
      task({ title: "Steuer", created: "2026-10-01" }),
    ], []);
    const l = leadTimes(d, "2026-11-01", TODAY);
    expect(l.median).toBe(2);
    expect(l.sameDayShare).toBeCloseTo(1 / 3);
    expect(l.generalMedian).toBe(14);
    expect(l.waiting[0]).toEqual({ title: "Steuer", days: 49, general: true });
  });

  it("Rekorde und Planung vs. Arbeit", () => {
    const days = [day("2026-11-16", { done: 7, minutesPlanned: 300 }), day("2026-11-17", { done: 3, minutesPlanned: 120 }), day("2026-11-18", { done: 2, minutesPlanned: 60 })];
    const work = [session(1, "2026-11-16T09:00:00", 120), session(1, "2026-11-17T09:00:00", 110), session(1, "2026-11-18T09:00:00", 50)];
    const r = records(days, data([task({ id: 1, title: "Mathe" })], work), TODAY);
    expect(r.mostDone).toEqual({ date: "2026-11-16", n: 7 });
    expect(r.bestWeek).toEqual({ start: "2026-11-16", n: 12 });
    expect(r.longestSession?.title).toBe("Mathe");
    const p = planVsWork(days, work, "2026-11-01", TODAY);
    expect(p).toMatchObject({ n: 3, overplanned: 1 });
  });

  it("Zeit je Daily mit Trend", () => {
    const tasks = Array.from({ length: 6 }, (_, i) => task({ daily: true, templateId: 7, date: `2026-11-1${i}`, done: true }));
    const work = tasks.map((t, i) => session(t.id, `${t.date}T08:00:00`, i < 3 ? 20 : 30));
    const [d] = dailyTimes(data(tasks, work), "2026-11-01", TODAY);
    expect(d.n).toBe(6);
    expect(d.trend).toBeCloseTo(0.5);
  });
});

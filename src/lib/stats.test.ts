import { describe, expect, it } from "vitest";
import { buckets, granularityFor, hasDailies, heatmap, isActive, isDailyPerfect, isPerfect, isoWeek, rangeStart, streak, streakOver, summarize, weekdayProfile } from "./stats";
import type { DayStat, Stats } from "./types";

const day = (date: string, p: Partial<DayStat> = {}): DayStat => ({
  date, total: 0, done: 0, skipped: 0, postponed: 0, mood: null, dailyTotal: 0, dailyDone: 0, dailySkipped: 0, missed: 0, minutesPlanned: 0, minutesDone: 0, ...p,
});

const TODAY = "2026-11-18"; // Mittwoch

function stats(days: DayStat[], extra: Partial<Stats> = {}): Stats {
  return {
    today: TODAY, firstUse: "2026-11-01", days, categories: [], templates: [], hours: Array(24).fill(0),
    difficulty: Array(10).fill(0), generalDone: 0, subtasksDone: 0, skipReasons: [0, 0, 0, 0, 0], skippedCategories: [],
    skippedTitles: [], postponedTotal: 0, postponedLaterDone: 0, postponedToGeneral: 0, generalOpen: 0, overdueOpen: 0, activeTemplates: 0, ...extra,
  };
}

describe("Serien", () => {
  const days = [
    day("2026-11-10", { total: 2, done: 2 }),
    day("2026-11-11", { total: 2, done: 1 }),
    day("2026-11-12", { total: 3, done: 3 }),
    // 13. fehlt komplett → Lücke
    day("2026-11-14", { total: 1, done: 1 }),
    day("2026-11-15", { total: 1, done: 1 }),
    day("2026-11-16", { total: 2, done: 2 }),
    day("2026-11-17", { total: 2, done: 2, missed: 1 }),
    day("2026-11-18", { total: 3, done: 0 }), // heute läuft noch
  ];

  it("aktive Serie: heute noch offen unterbricht nicht", () => {
    expect(streak(days, TODAY, isActive)).toEqual({ current: 4, best: 4 });
  });

  it("heute erledigt zählt mit", () => {
    const d2 = [...days.slice(0, -1), day(TODAY, { total: 1, done: 1 })];
    expect(streak(d2, TODAY, isActive).current).toBe(5);
  });

  it("perfekte Tage: verpasste Routine bricht die Serie", () => {
    expect(streak(days, TODAY, isPerfect)).toEqual({ current: 0, best: 3 });
  });

  it("Routinen-Serie nur über Tage mit Routinen", () => {
    const d = [
      day("2026-11-16", { total: 2, dailyTotal: 2, dailyDone: 2, done: 2 }),
      day("2026-11-17", { total: 2, dailyTotal: 2, dailyDone: 2, done: 2 }),
    ];
    expect(streak(d, TODAY, isDailyPerfect)).toEqual({ current: 2, best: 2 });
    expect(isDailyPerfect(day("x", { total: 3, done: 3 }))).toBe(false);
  });
});

describe("Zusammenfassung", () => {
  it("Quote nur über abgeschlossene Tage, Ø über Kalendertage", () => {
    const s = summarize(
      stats([
        day("2026-11-16", { total: 4, done: 3, missed: 1, minutesDone: 60 }),
        day("2026-11-17", { total: 5, done: 5 }),
        day("2026-11-18", { total: 4, done: 1 }),
      ], { generalDone: 2 }),
      "2026-11-16",
    );
    expect(s.rate).toBeCloseTo(8 / 10);
    expect(s.done).toBe(11);
    expect(s.calendarDays).toBe(3);
    expect(s.avgPerDay).toBeCloseTo(11 / 3);
    expect(s.perfectDays).toBe(1);
    expect(s.bestDay?.date).toBe("2026-11-17");
    expect(s.minutesDone).toBe(60);
  });

  it("Zeitraum beginnt nie vor dem ersten Nutzungstag", () => {
    expect(rangeStart("30", TODAY, "2026-11-10")).toBe("2026-11-10");
    expect(rangeStart("7", TODAY, "2026-01-01")).toBe("2026-11-12");
    expect(rangeStart("all", TODAY, "2026-11-10", [day("2026-11-02")])).toBe("2026-11-02");
  });
});

describe("Verlauf", () => {
  const days = [day("2026-11-16", { total: 3, done: 2, missed: 1 }), day("2026-11-18", { total: 1, done: 1 })];

  it("Tage lückenlos", () => {
    const b = buckets(days, "2026-11-16", "2026-11-18", "day");
    expect(b.map((x) => [x.done, x.open])).toEqual([[2, 2], [0, 0], [1, 0]]);
  });

  it("Übersprungenes ist ein eigener Teil – weder erledigt noch offen geblieben", () => {
    const d = [day("2026-11-16", { total: 4, done: 1, skipped: 2, missed: 1 })];
    const b = buckets(d, "2026-11-16", "2026-11-16", "day");
    expect([b[0].done, b[0].skipped, b[0].open]).toEqual([1, 2, 2]);
    expect(weekdayProfile(d, "2026-11-16", "2026-11-16")[0].avgSkipped).toBe(2);
  });

  it("Verschieben zählt am ursprünglichen Tag als nicht geschafft", () => {
    const d = [day("2026-11-16", { total: 1, done: 1, postponed: 1, mood: 4 }), day("2026-11-17", { total: 1, done: 1, mood: 2 })];
    const s = summarize(stats(d), "2026-11-16");
    expect(s.planned).toBe(3);
    expect(s.rate).toBeCloseTo(2 / 3);
    expect(s.skipRate).toBeCloseTo(1 / 3);
    expect(s.postponed).toBe(1);
    expect(s.perfectDays).toBe(1);
    expect(s.avgMood).toBe(3);
    const b = buckets(d, "2026-11-16", "2026-11-16", "day")[0];
    expect([b.done, b.skipped, b.postponed, b.open]).toEqual([1, 1, 1, 0]);
  });

  it("Übersprungen senkt die Quote und verhindert einen perfekten Tag", () => {
    const d = [day("2026-11-16", { total: 2, done: 1, skipped: 1 }), day("2026-11-17", { total: 2, done: 2 })];
    const s = summarize(stats(d), "2026-11-16");
    expect(s.rate).toBe(0.75);
    expect(s.skipped).toBe(1);
    expect(s.skipRate).toBe(0.25);
    expect(s.perfectDays).toBe(1);
    expect(isPerfect(d[0])).toBe(false);
    expect(isDailyPerfect(day("x", { dailyTotal: 1, dailyDone: 0, dailySkipped: 1 }))).toBe(false);
  });

  it("Wochen beginnen montags, Monate", () => {
    const w = buckets(days, "2026-11-08", "2026-11-18", "week");
    expect(w.map((x) => x.key)).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
    expect(w[2].done).toBe(3);
    expect(buckets(days, "2026-10-20", "2026-11-18", "month").map((x) => x.key)).toEqual(["2026-10", "2026-11"]);
    expect(isoWeek("2026-11-18")).toBe(47);
    expect(isoWeek("2027-01-01")).toBe(53);
    expect(granularityFor("2026-11-01", TODAY)).toBe("day");
    expect(granularityFor("2026-01-01", TODAY)).toBe("month");
  });

  it("Wochentagsprofil mittelt über alle Kalendertage", () => {
    const p = weekdayProfile([day("2026-11-16", { total: 4, done: 4 })], "2026-11-09", "2026-11-22");
    expect(p[0].avgDone).toBe(2); // zwei Montage, einer mit 4
    expect(p[2].avgDone).toBe(0);
  });

  it("Aktivitätskalender endet in der aktuellen Woche", () => {
    const h = heatmap([day("2026-11-17", { total: 2, done: 2 })], TODAY, "2026-11-01", 4);
    expect(h).toHaveLength(4);
    expect(h[3][0].date).toBe("2026-11-16");
    expect(h[3][1]).toMatchObject({ done: 2, level: 4 });
    expect(h[3][6].future).toBe(true);
    expect(h[0][0].beforeStart).toBe(true);
  });
});

describe("Serie über geplante Tage", () => {
  const d = (date: string, dailyTotal: number, dailyDone: number, missed = 0) => day(date, { total: dailyTotal, done: dailyDone, dailyTotal, dailyDone, missed });
  it("freie Tage unterbrechen die Routinen-Serie nicht", () => {
    const days = [d("2026-11-16", 1, 1), d("2026-11-17", 0, 0), d("2026-11-18", 1, 1), d("2026-11-19", 0, 0), d("2026-11-20", 1, 1)];
    expect(streakOver(days, "2026-11-21", hasDailies, isDailyPerfect)).toEqual({ current: 3, best: 3 });
  });
  it("ein verpasster geplanter Tag beendet sie, ein heute noch offener nicht", () => {
    const days = [d("2026-11-16", 1, 1), d("2026-11-18", 0, 0, 1), d("2026-11-20", 1, 1), d("2026-11-21", 1, 0)];
    expect(streakOver(days, "2026-11-21", hasDailies, isDailyPerfect)).toEqual({ current: 1, best: 1 });
  });
});

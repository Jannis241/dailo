import { describe, expect, it } from "vitest";
import { doneTime, parseWorked, workedInput } from "./work";

const t = (p: Partial<{ done: boolean; durationMin: number | null; workedSec: number; runningSince: string | null }>) => ({
  done: false, durationMin: null, workedSec: 0, runningSince: null, ...p,
});

describe("Geschaffte Zeit", () => {
  const now = Date.parse("2026-11-19T12:00:00Z");
  it("gemessene Zeit zählt vor der Schätzung, Abgehaktes ohne Messung mit Schätzung", () => {
    const r = doneTime(
      [
        t({ done: true, durationMin: 60, workedSec: 45 * 60 }), // gemessen: 45 min (nicht 60)
        t({ done: true, durationMin: 30 }), // ohne Messung: Schätzung 30 min
        t({ done: false, durationMin: 90 }), // offen, nicht gemessen: zählt nicht
        t({ done: false, workedSec: 10 * 60 }), // offen, schon 10 min gearbeitet: zählt
        t({ done: true }), // ohne Schätzung und Messung: nichts
      ],
      now,
    );
    expect(r).toEqual({ sec: 85 * 60, measuredSec: 55 * 60, estimatedSec: 30 * 60 });
  });

  it("die laufende Zeit zählt live mit", () => {
    const r = doneTime([t({ workedSec: 60, runningSince: "2026-11-19T11:50:00Z", durationMin: 30 })], now);
    expect(r.sec).toBe(60 + 600);
  });
});

describe("Gearbeitete Zeit eingeben", () => {
  it("versteht Minuten und Std:Min", () => {
    expect(parseWorked("90")).toBe(5400);
    expect(parseWorked(" 1:30 ")).toBe(5400);
    expect(parseWorked("1,5")).toBe(90);
    expect(parseWorked("2:")).toBe(7200);
    expect(parseWorked("")).toBeNull();
    expect(parseWorked("abc")).toBeNull();
    expect(parseWorked("-5")).toBeNull();
  });
  it("zeigt den Startwert lesbar an", () => {
    expect(workedInput(45 * 60)).toBe("45");
    expect(workedInput(105 * 60)).toBe("1:45");
    expect(workedInput(60 * 60)).toBe("1:00");
  });
});

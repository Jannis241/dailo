import { describe, expect, it } from "vitest";
import { doneTime, parseWorked, workedInput } from "./work";

const t = (p: Partial<{ done: boolean; durationMin: number | null; workedSec: number; runningSince: string | null }>) => ({
  done: false, durationMin: null, workedSec: 0, runningSince: null, ...p,
});

describe("Geschaffte Zeit", () => {
  it("gemessene Zeit des Tages + Schätzung abgehakter Aufgaben, die nie gemessen wurden", () => {
    const r = doneTime(
      [
        t({ done: true, durationMin: 60, workedSec: 45 * 60 }), // gemessen → Schätzung zählt nicht
        t({ done: true, durationMin: 30 }), // ohne Messung: Schätzung 30 min
        t({ done: false, durationMin: 90 }), // offen: zählt nicht
        t({ done: true, durationMin: 20, runningSince: "2026-11-19T11:50:00Z" }), // läuft gerade → gemessen
        t({ done: true }), // ohne Schätzung und Messung: nichts
      ],
      55 * 60, // an diesem Tag gemessen (über alle Aufgaben)
    );
    expect(r).toEqual({ sec: 85 * 60, measuredSec: 55 * 60, estimatedSec: 30 * 60 });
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

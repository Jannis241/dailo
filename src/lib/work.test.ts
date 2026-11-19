import { describe, expect, it } from "vitest";
import { doneTime } from "./work";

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

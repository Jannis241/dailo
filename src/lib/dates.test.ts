import { describe, expect, it } from "vitest";
import { addDays, diffDays, formatLong, formatRelative, formatRelativeInline, monthGrid, onWeekday, range, weekdayBit, weekdaysLabel, windowStartFor, weekdayName } from "./dates";

describe("dates", () => {
  it("addiert Tage über Monats- und Jahresgrenzen", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("bleibt über Sommerzeitwechsel stabil", () => {
    // Europa: 29.03.2026 und 25.10.2026
    expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
    expect(diffDays("2026-03-28", "2026-03-30")).toBe(2);
    expect(diffDays("2026-10-24", "2026-10-26")).toBe(2);
    expect(range("2026-10-23", 7)).toEqual([
      "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29",
    ]);
  });

  it("formatiert auf Deutsch", () => {
    expect(weekdayName("2026-11-18")).toBe("Mittwoch");
    expect(formatLong("2026-11-18", "2026-11-18")).toBe("Mittwoch, 18. November");
    expect(formatLong("2027-01-04", "2026-11-18")).toBe("Montag, 4. Januar 2027");
    expect(formatRelative("2026-11-19", "2026-11-18")).toBe("Morgen");
    expect(formatRelative("2026-11-20", "2026-11-18")).toBe("Fr 20.11.");
    expect(formatRelativeInline("2026-11-19", "2026-11-18")).toBe("morgen");
    expect(formatRelativeInline("2026-11-20", "2026-11-18")).toBe("Fr 20.11.");
  });

  it("richtet die Wochenleiste an heute aus", () => {
    const today = "2026-11-18";
    expect(windowStartFor(today, today)).toBe(today);
    expect(windowStartFor("2026-11-24", today)).toBe(today);
    expect(windowStartFor("2026-11-25", today)).toBe("2026-11-25");
    expect(windowStartFor("2026-11-17", today)).toBe("2026-11-11");
  });

  it("baut ein Monatsraster ab Montag", () => {
    const grid = monthGrid(2026, 10); // November 2026 beginnt an einem Sonntag
    expect(grid.slice(0, 7)).toEqual([null, null, null, null, null, null, "2026-11-01"]);
    expect(grid.length % 7).toBe(0);
  });
});

describe("Wochentage einer Vorlage", () => {
  it("Bit je Wochentag (Montag = Bit 0)", () => {
    expect(weekdayBit("2026-11-16")).toBe(1); // Montag
    expect(weekdayBit("2026-11-22")).toBe(64); // Sonntag
    expect(onWeekday(1 | 16, "2026-11-20")).toBe(true); // Freitag
    expect(onWeekday(1 | 16, "2026-11-19")).toBe(false); // Donnerstag
  });
  it("Beschriftung", () => {
    expect(weekdaysLabel(127)).toBe("jeden Tag");
    expect(weekdaysLabel(31)).toBe("Mo–Fr");
    expect(weekdaysLabel(96)).toBe("Sa + So");
    expect(weekdaysLabel(1 | 4 | 16)).toBe("Mo · Mi · Fr");
  });
});

import { describe, expect, it } from "vitest";
import { addDays, fromIso } from "./dates";
import { TOPICS, dailyOrder, generateInsights } from "./insights";
import type { Category, FactTask, InsightData, Template } from "./types";

const TODAY = "2026-11-18";
const cats: Category[] = [
  { id: 1, name: "Schule", color: "blue", position: 0 },
  { id: 2, name: "Privat", color: "green", position: 1 },
];
const tpls: Template[] = [
  { id: 10, title: "Supplemente nehmen", notes: "", categoryId: null, active: true, position: 0, subtasks: [], difficulty: null, durationMin: null },
  { id: 11, title: "Sport machen", notes: "", categoryId: null, active: true, position: 1, subtasks: [], difficulty: null, durationMin: null },
];

const base = (p: Partial<FactTask>): FactTask => ({
  date: null, daily: false, done: false, doneAt: null, created: TODAY, difficulty: null, duration: null,
  categoryId: null, templateId: null, title: "x", subtasks: 0, subtasksDone: 0, notes: false, ...p,
});

/** 120 Tage mit eingebauten Mustern. */
function demo(): InsightData {
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tasks: FactTask[] = [];
  const missed: InsightData["missed"] = [];
  const start = addDays(TODAY, -120);
  for (let d = start; d < TODAY; d = addDays(d, 1)) {
    const wd = (fromIso(d).getDay() + 6) % 7;
    // Supplemente: fast immer, morgens um 8
    if (rnd() < 0.95) tasks.push(base({ date: d, daily: true, done: true, doneAt: `${d} 08:0${Math.floor(rnd() * 9)}`, created: d, templateId: 10, title: "Supplemente nehmen" }));
    else missed.push({ date: d, templateId: 10 });
    // Sport: sonntags fällt er fast immer aus
    if (wd === 6 ? rnd() < 0.15 : rnd() < 0.8) tasks.push(base({ date: d, daily: true, done: true, doneAt: `${d} 18:30`, created: d, templateId: 11, title: "Sport machen" }));
    else missed.push({ date: d, templateId: 11 });
    // Dienstags viel zu tun; viel geplant → schlechtere Quote
    const n = wd === 1 ? 10 : wd >= 5 ? 2 : 4;
    for (let k = 0; k < n; k++) {
      const difficulty = 1 + Math.floor(rnd() * 10);
      const p = (n >= 10 ? 0.55 : 0.92) * (difficulty >= 8 ? 0.7 : 1);
      const done = rnd() < p;
      const hour = difficulty >= 7 ? "09" : "16";
      tasks.push(base({
        date: d, done, doneAt: done ? `${d} ${hour}:${String(10 + k).padStart(2, "0")}` : null,
        created: rnd() < 0.6 ? d : addDays(d, -2), difficulty, duration: [15, 30, 60, 90][k % 4],
        categoryId: wd === 1 ? 1 : 2, title: k === 0 ? "Einkaufen" : `Aufgabe ${k}`, subtasks: k === 1 ? 3 : 0, subtasksDone: k === 1 && done ? 3 : 0,
      }));
    }
  }
  tasks.push(base({ title: "Fahrrad reparieren", created: addDays(TODAY, -40) }));
  tasks.push(base({ title: "Buch kaufen", done: true, created: addDays(TODAY, -20), doneAt: `${addDays(TODAY, -12)} 17:00` }));
  tasks.push(base({ title: "Alte Aufgabe", date: addDays(TODAY, -9), created: addDays(TODAY, -9) }));
  return { today: TODAY, firstUse: start, tasks, missed };
}

describe("Erkenntnisse", () => {
  const insights = generateInsights(demo(), cats, tpls);
  const byId = (id: string) => insights.find((i) => i.id === id);

  it("erkennt eine breite Palette aus allen Themen", () => {
    expect(insights.length).toBeGreaterThanOrEqual(35);
    for (const t of TOPICS) expect(insights.some((i) => i.topic === t.key), t.key).toBe(true);
  });

  it("keine kaputten Texte, eindeutige IDs", () => {
    for (const i of insights) {
      expect(i.text).not.toMatch(/NaN|undefined|Infinity|null/);
      expect(i.title.length).toBeGreaterThan(3);
      expect(i.weight).toBeGreaterThanOrEqual(0);
      expect(i.weight).toBeLessThanOrEqual(1);
    }
    expect(new Set(insights.map((i) => i.id)).size).toBe(insights.length);
  });

  it("findet die eingebauten Muster", () => {
    expect(byId("rhythmus.vollster-tag")?.title).toContain("Dienstag");
    expect(byId("planung.sweet-spot")?.text).toMatch(/10 oder mehr/);
    expect(byId("routinen.ausfalltag.11")?.text).toContain("sonntags");
    expect(byId("routinen.uhrzeit.10")?.title).toMatch(/um 8:0\d Uhr/);
    expect(byId("routinen.zuverlaessigste")?.text).toContain("Supplemente");
    expect(byId("aufwand.schwierigkeit-quote")?.title).toContain("Schwere Aufgaben bleiben öfter liegen");
    expect(byId("aufwand.uhrzeit")?.title).toBe("Schweres zuerst");
    expect(byId("kategorien.wochentag.1")?.title).toContain("Dienstag");
    expect(byId("gewohnheiten.klassiker")?.title).toContain("Einkaufen");
    expect(byId("gewohnheiten.aelteste-allgemein")?.text).toContain("Fahrrad reparieren");
    expect(byId("gewohnheiten.liegengeblieben")).toBeTruthy();
    expect(byId("rhythmus.wochenende")?.title).toContain("Erholung");
  });

  it("bleibt bei wenig Daten still statt Unsinn zu behaupten", () => {
    const few = generateInsights({ today: TODAY, firstUse: TODAY, tasks: [base({ date: TODAY, title: "A" })], missed: [] }, cats, tpls);
    expect(few.length).toBeLessThanOrEqual(1);
    expect(generateInsights({ today: TODAY, firstUse: TODAY, tasks: [], missed: [] }, [], [])).toEqual([]);
  });
});

describe("Fakt des Tages", () => {
  const insights = generateInsights(demo(), cats, tpls);

  it("ist pro Tag stabil und wechselt zwischen Tagen", () => {
    const a = dailyOrder(insights, "2026-11-18", [])[0].id;
    expect(dailyOrder(insights, "2026-11-18", [])[0].id).toBe(a);
    const days = Array.from({ length: 14 }, (_, i) => dailyOrder(insights, addDays("2026-11-18", i), [])[0].id);
    expect(new Set(days).size).toBeGreaterThan(5);
  });

  it("zeigt kürzlich Gesehenes nicht erneut zuerst", () => {
    const order = dailyOrder(insights, "2026-11-18", []);
    const recent = order.slice(0, 5).map((i) => i.id);
    const next = dailyOrder(insights, "2026-11-18", recent);
    expect(recent).not.toContain(next[0].id);
    expect(next).toHaveLength(insights.length);
  });
});

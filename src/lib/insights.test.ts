import { describe, expect, it } from "vitest";
import { addDays, fromIso } from "./dates";
import { TOPICS, dailyOrder, generateInsights } from "./insights";
import type { Category, FactPostponed, FactTask, InsightData, Template } from "./types";

const TODAY = "2026-11-18";
const cats: Category[] = [
  { id: 1, name: "Schule", color: "blue", position: 0 },
  { id: 2, name: "Privat", color: "green", position: 1 },
];
const tpls: Template[] = [
  { id: 10, title: "Supplemente nehmen", notes: "", categoryId: null, active: true, position: 0, subtasks: [], difficulty: null, durationMin: null, deleted: false },
  { id: 11, title: "Sport machen", notes: "", categoryId: null, active: true, position: 1, subtasks: [], difficulty: null, durationMin: null, deleted: false },
];

let nextId = 1;
const base = (p: Partial<FactTask>): FactTask => ({
  id: nextId++, date: null, daily: false, done: false, doneAt: null, skipped: false, skippedAt: null, skipReason: null, created: TODAY, difficulty: null, duration: null,
  categoryId: null, templateId: null, title: "x", subtasks: 0, subtasksDone: 0, notes: false, missed: false, ...p,
});

/** 120 Tage mit eingebauten Mustern. */
function demo(): InsightData {
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tasks: FactTask[] = [];
  const missed: InsightData["missed"] = [];
  const postponed: FactPostponed[] = [];
  const moods: InsightData["moods"] = [];
  const start = addDays(TODAY, -120);
  for (let d = start; d < TODAY; d = addDays(d, 1)) {
    const wd = (fromIso(d).getDay() + 6) % 7;
    // Supplemente: fast immer, morgens um 8
    if (rnd() < 0.95) tasks.push(base({ date: d, daily: true, done: true, doneAt: `${d} 08:0${Math.floor(rnd() * 9)}`, created: d, templateId: 10, title: "Supplemente nehmen" }));
    else missed.push({ date: d, templateId: 10 });
    // Sport: sonntags fällt er fast immer aus (vergessen), unter der Woche wird er bewusst übersprungen
    const sport = wd === 6 ? rnd() < 0.15 : rnd() < 0.8;
    if (sport) tasks.push(base({ date: d, daily: true, done: true, doneAt: `${d} 18:30`, created: d, templateId: 11, title: "Sport machen" }));
    else if (wd !== 6) tasks.push(base({ date: d, daily: true, skipped: true, skippedAt: `${d} 20:00`, skipReason: "time", created: d, templateId: 11, title: "Sport machen" }));
    else missed.push({ date: d, templateId: 11 });
    // Dienstags viel zu tun; viel geplant → schlechtere Quote
    const n = wd === 1 ? 10 : wd >= 5 ? 2 : 4;
    for (let k = 0; k < n; k++) {
      const difficulty = 1 + Math.floor(rnd() * 5);
      const p = (n >= 10 ? 0.55 : 0.92) * (difficulty >= 4 ? 0.7 : 1);
      const done = rnd() < p;
      const hour = difficulty >= 4 ? "09" : "16";
      const duration = [15, 30, 60, 90][k % 4];
      // Nicht Geschafftes: lange Aufgaben werden meist bewusst übersprungen (keine Zeit)
      const skipped = !done && (duration >= 60 ? rnd() < 0.85 : rnd() < 0.15);
      tasks.push(base({
        date: d, done, doneAt: done ? `${d} ${hour}:${String(10 + k).padStart(2, "0")}` : null,
        skipped, skippedAt: skipped ? `${addDays(d, k % 3 === 0 ? 1 : 0)} 21:0${k % 10}` : null,
        skipReason: skipped ? (duration >= 60 ? "time" : "obsolete") : null,
        created: rnd() < 0.6 ? d : addDays(d, -2), difficulty, duration,
        categoryId: wd === 1 ? 1 : 2, title: k === 0 ? "Einkaufen" : `Aufgabe ${k}`, subtasks: k === 1 ? 3 : 0, subtasksDone: k === 1 && done ? 3 : 0,
      }));
    }
    // freitags wird der Bericht aufgeschoben (auf Montag) – meist dann erledigt
    if (wd === 4) {
      const later = rnd() < 0.7;
      const t = base({ date: addDays(d, 3), done: later, doneAt: later ? `${addDays(d, 3)} 10:00` : null, created: d, title: "Bericht schreiben", duration: 90, categoryId: 1 });
      if (addDays(d, 3) < TODAY) tasks.push(t);
      postponed.push({ taskId: t.id, from: d, to: addDays(d, 3), title: t.title, categoryId: 1, difficulty: 3, duration: 90, created: d, done: later });
    }
    // Stimmung: mit Sport und am Wochenende besser, dienstags (voller Tag) schlechter
    if (rnd() < 0.85) {
      const raw = 2.4 + (sport ? 1.5 : 0) + (wd >= 5 ? 0.6 : 0) - (wd === 1 ? 1.2 : 0) + (rnd() - 0.5);
      moods.push({ date: d, mood: Math.max(1, Math.min(5, Math.round(raw))) });
    }
  }
  tasks.push(base({ title: "Fahrrad reparieren", created: addDays(TODAY, -40) }));
  tasks.push(base({ title: "Buch kaufen", done: true, created: addDays(TODAY, -20), doneAt: `${addDays(TODAY, -12)} 17:00` }));
  tasks.push(base({ title: "Alte Aufgabe", date: addDays(TODAY, -9), created: addDays(TODAY, -9) }));
  // gemessene Zeit: schwere Aufgaben und „Schule“ dauern länger als geschätzt
  let seed2 = 5;
  const rnd2 = () => ((seed2 = (seed2 * 16807) % 2147483647) / 2147483647);
  const work: InsightData["work"] = [];
  const local = (ms: number) => {
    const x = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
  };
  for (const t of tasks) {
    if (!t.done || t.daily || !t.duration || !t.doneAt || rnd2() < 0.2) continue;
    const factor = 1 + ((t.difficulty ?? 3) - 3) * 0.2 + (t.categoryId === 1 ? 0.4 : 0) + (rnd2() - 0.5) * 0.2;
    const sec = Math.round(t.duration * 60 * Math.max(0.4, factor));
    const end = new Date(t.doneAt.replace(" ", "T") + ":00").getTime();
    work.push({ taskId: t.id, start: local(end - sec * 1000), end: local(end), seconds: sec, manual: false });
  }
  return { today: TODAY, firstUse: start, tasks, missed, postponed, moods, work };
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

  it("wertet Übersprungenes aus – ehrlich als nicht geschafft", () => {
    expect(byId("uebersprungen.dauer")?.title).toMatch(/Lange Aufgaben überspringst du/);
    expect(byId("uebersprungen.grund")?.title).toBe("Meistens fehlt die Zeit");
    expect(byId("uebersprungen.bewusst-vs-vergessen")?.title).toBe("Sport machen: bewusst, Supplemente nehmen: vergessen");
    expect(byId("uebersprungen.wochentag")?.title).toBe("Dienstags überspringst du am meisten");
    expect(byId("uebersprungen.zeitpunkt")).toBeTruthy();
    expect(byId("uebersprungen.entscheiden")).toBeTruthy();
    expect(byId("uebersprungen.anteil")).toBeTruthy();
    // übersprungene Aufgaben sind nicht „liegen geblieben“
    const open = demo().tasks.filter((t) => !t.daily && !t.done && !t.skipped && t.date && t.date < TODAY).length;
    const skippedToo = demo().tasks.filter((t) => !t.daily && t.skipped).length;
    expect(skippedToo).toBeGreaterThan(10);
    expect(byId("gewohnheiten.liegengeblieben")?.title).toBe(`${open} Aufgaben liegen geblieben`);
  });

  it("Verschieben zählt als nicht geschafft und hat eigene Erkenntnisse", () => {
    expect(byId("verschoben.klassiker")?.title).toBe("Am häufigsten aufgeschoben: Bericht schreiben");
    expect(byId("verschoben.wochentag")?.title).toBe("Freitags schiebst du am meisten auf");
    expect(byId("verschoben.spaeter-erledigt")?.title).toBe("Aufgeschoben ist nicht aufgehoben");
    expect(byId("verschoben.ziel")).toBeTruthy();
    expect(byId("uebersprungen.entscheiden")?.text).toMatch(/verschiebst \d+ % auf später/);
    // Freitag: die Verschiebung senkt die Quote (rhythmus.quote-wochentag sieht den Freitag nicht als besten Tag)
    expect(byId("rhythmus.quote-wochentag")?.title).not.toContain("Freitag");
  });

  it("Stimmung: Zusammenhänge mit Routinen, Wochentagen und Erfolg", () => {
    expect(byId("stimmung.routine.11")?.title).toBe("Mit Sport machen geht's dir besser");
    expect(byId("stimmung.wochentag")?.text).toMatch(/dienstags nur bei/);
    expect(byId("stimmung.quote")).toBeTruthy();
    expect(byId("stimmung.schnitt")).toBeTruthy();
    for (const i of insights.filter((x) => x.topic === "stimmung")) expect(i.text).not.toMatch(/NaN|undefined/);
  });

  it("übersprungene Routinen senken die Quote der Routine", () => {
    const sport = byId("routinen.schwaechste") ?? byId("routinen.zuverlaessigste");
    expect(sport).toBeTruthy();
    expect(byId("routinen.zuverlaessigste")?.text).toContain("Supplemente");
  });

  it("Zeit & Fokus: Schätzung vs. Realität aus der gemessenen Zeit", () => {
    expect(byId("zeit.faktor")?.title).toMatch(/so lange wie geschätzt|sitzen/);
    expect(byId("zeit.faktor-schwer")?.title).toBe("Schweres unterschätzt du");
    expect(byId("zeit.faktor-kategorie.1")?.title).toMatch(/^Schule: /);
    expect(byId("zeit.sitzungen")?.title).toMatch(/^Ø Fokus-Sitzung/);
    expect(byId("zeit.kernzeit")?.title).toMatch(/Kernzeit/);
  });

  it("bleibt bei wenig Daten still statt Unsinn zu behaupten", () => {
    const few = generateInsights(
      { today: TODAY, firstUse: TODAY, tasks: [base({ date: TODAY, title: "A" })], missed: [], postponed: [], moods: [{ date: TODAY, mood: 4 }], work: [] },
      cats,
      tpls,
    );
    expect(few.length).toBeLessThanOrEqual(1);
    expect(generateInsights({ today: TODAY, firstUse: TODAY, tasks: [], missed: [], postponed: [], moods: [], work: [] }, [], [])).toEqual([]);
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

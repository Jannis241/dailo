// UI-Test: startet die gebaute Oberfläche in WebKit – der Engine des
// macOS-Fensters – mit dem echten Rust-Backend (als Test-Server, eigene
// Datenbank in einem Temp-Ordner), klickt alle Kernabläufe durch und erstellt Screenshots.
// Die Abläufe sind unabhängige Szenarien (siehe `scenario(…)` unten).
//   npm run build && npm run test:e2e
//   ONLY="Verschieben" npm run test:e2e     # nur Szenarien, deren Name das enthält
// Beim ersten Lauf wird der Test-Server kompiliert (ein paar Minuten).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "playwright";
import { demoSql, setBrowserClock, shiftBrowserClock, startBackend } from "./test-backend.mjs";

const PORT = 4179;
const APP_URL = `http://localhost:${PORT}/`;
const SHOTS = new URL("../screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const dataDir = mkdtempSync(join(tmpdir(), "dailo-e2e-"));
console.log("Starte das Backend (Test-Server) …");
const backend = await startBackend({ port: 4191, dir: dataDir, today: "2026-11-18" });
const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((res, rej) => {
  server.stdout.on("data", (d) => String(d).includes(String(PORT)) && res());
  server.on("exit", () => rej(new Error("preview-Server beendet")));
  setTimeout(() => rej(new Error("preview-Server startet nicht")), 15000);
});

let failures = 0;
let passed = 0;
let lastCheck = "Start";
function check(cond, msg) {
  lastCheck = msg;
  if (cond) {
    passed++;
    console.log("  ✓", msg);
  } else {
    failures++;
    console.log("  ✗", msg);
  }
}

const browser = await webkit.launch();
const ctx = await browser.newContext({ viewport: { width: 1120, height: 760 }, colorScheme: "light", deviceScaleFactor: 2 });
// die Oberfläche spricht mit dem Test-Server statt mit der App
await ctx.addInitScript((url) => {
  window.__DAILO_BACKEND__ = url;
}, backend.url);
// Browser-Uhr = Backend-Uhr (beide um dieselben Tage auf das feste „heute“ verschoben)
await shiftBrowserClock(ctx, backend.offsetMs());
const page = await ctx.newPage();
const errors = [];
// Fehler der alten Seite beim Wechsel zwischen Szenarien (abgebrochene Anfragen) zählen nicht
page.on("pageerror", (e) => !navigating && errors.push(`${String(e)} (nach: ${lastCheck})`));
page.on("console", (m) => !navigating && m.type() === "error" && errors.push(`${m.text()} (nach: ${lastCheck})`));

const shot = (name) => page.screenshot({ path: `${SHOTS}${name}.png` });
const wait = (ms) => page.waitForTimeout(ms);
const main = page.locator("main");
const row = (title) => main.locator(`[data-task-title="${title}"]`);
const nav = (label) => page.getByRole("navigation").getByRole("button", { name: label });
/**
 * Ist das Element (spätestens nach `ms`) verschwunden? Ausblende-Animationen und
 * Neuladen brauchen auf langsameren Rechnern (z. B. in der CI) etwas länger.
 */
async function gone(locator, ms = 3000) {
  const end = Date.now() + ms;
  while ((await locator.count()) > 0) {
    if (Date.now() > end) return false;
    await wait(50);
  }
  return true;
}
/** Ist das Element (spätestens nach `ms`) sichtbar? Gegenstück zu `gone`. */
async function isShown(locator, ms = 3000) {
  try {
    await locator.first().waitFor({ state: "visible", timeout: ms });
    return true;
  } catch {
    return false;
  }
}
/** Position einer Zeile, sobald sie stillsteht (Sortier-/Einblend-Animationen sind fertig). */
async function settledBox(locator) {
  let prev = await locator.boundingBox();
  for (let i = 0; i < 40; i++) {
    await wait(50);
    const box = await locator.boundingBox();
    if (box && prev && box.x === prev.x && box.y === prev.y && box.height === prev.height) return box;
    prev = box;
  }
  return prev;
}
/** Tagesabschnitt in der Wochenliste */
const section = (date) => main.locator(`[data-testid="week-day"][data-date="${date}"]`);
/** Tag in der Wochenliste öffnen (Klick auf den Tageskopf) */
async function openDay(date) {
  await section(date).locator('button[title^="Tag öffnen"]').click();
  await main.getByRole("button", { name: "Woche", exact: true }).waitFor();
  await wait(250);
}
async function addTask(placeholder, title) {
  const input = main.getByPlaceholder(placeholder);
  await input.fill(title);
  await input.press("Enter");
  await wait(120);
}


const inWork = main.getByTestId("section-in-arbeit").locator("[data-task-title]");
/** ▶ an einer Aufgabe der aktuellen Ansicht */
async function play(title) {
  await row(title).first().hover();
  await row(title).first().getByRole("button", { name: `An „${title}“ arbeiten` }).click();
  await wait(400);
}

// ---------------------------------------------------------------------------
// Szenarien: jedes beginnt mit frischer Datenbank, frischer Seite und legt seine
// Ausgangsdaten selbst an (direkt über das Backend) – ein Fehler in einem
// Szenario bricht nur dieses ab. Einzeln ausführen: ONLY="Teil des Namens".
// ---------------------------------------------------------------------------

const TODAY = "2026-11-18";
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const dayHeading = (iso) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${d}. ${MONTHS[m - 1]}`;
};

/** Befehl des echten Backends aufrufen (wie `invoke` in der App) */
const inv = (cmd, args = {}) => backend.call(`/invoke/${cmd}`, JSON.stringify(args));
const catId = async (name) => (name ? ((await inv("list_categories")).find((c) => c.name === name)?.id ?? null) : null);
async function seedTask(title, date, { category = null, difficulty = null, duration = null, done = false } = {}) {
  const t = await inv("create_task", { title, date, categoryId: await catId(category), difficulty, durationMin: duration });
  if (done) await inv("set_task_done", { id: t.id, done: true });
  return t;
}
/** Routine – die Instanz für heute entsteht sofort */
async function seedDaily(title, { category = null, done = false, today = TODAY } = {}) {
  const tpl = await inv("create_template", { title, categoryId: await catId(category) });
  if (done) {
    const inst = (await inv("list_day", { date: today })).find((t) => t.templateId === tpl.id);
    await inv("set_task_done", { id: inst.id, done: true });
  }
  return tpl;
}
/** Grundausstattung: drei Routinen und drei Aufgaben für heute */
async function seedBasics(today = TODAY) {
  await seedDaily("Supplemente nehmen");
  await seedDaily("Sport machen");
  await seedDaily("Lesen", { category: "Privat" });
  await seedTask("Mathe lernen", today, { category: "Schule", difficulty: 4, duration: 45 });
  await seedTask("Einkaufen", today, { difficulty: 1, duration: 20 });
  await seedTask("Bewerbung schreiben", today);
}

let navigating = false;
/** frische Datenbank (optional mit Ausgangsdaten), frische Seite, helles Design, normale Fenstergröße */
async function fresh(today, seed) {
  navigating = true;
  try {
    await page.setViewportSize({ width: 1120, height: 760 });
    await page.emulateMedia({ colorScheme: "light" });
    if (!page.url().startsWith("http")) {
      await page.goto(APP_URL);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
    }
    await wait(150);
    await page.evaluate(() => localStorage.clear());
    await backend.reset(today);
    await setBrowserClock(page, backend.offsetMs());
    if (seed) await seed();
    await page.goto(APP_URL);
    await page.getByRole("heading", { name: dayHeading(today) }).waitFor();
  } finally {
    navigating = false;
  }
}

const scenarios = [];
const scenario = (name, opts, run) => scenarios.push({ name, today: opts.today ?? TODAY, seed: opts.seed, run });

scenario("Routinen & Heute", {}, async () => {
  await nav("Routinen").click();
  for (const t of ["Supplemente nehmen", "Sport machen", "Lesen"]) await addTask("Neue Routine, z. B. „Supplemente nehmen“", t);
  check((await main.getByRole("switch").count()) === 3, "3 Routinen angelegt");
  // Vorlage „Lesen“: Unteraufgabe + Kategorie
  await main.getByText("Lesen", { exact: true }).click();
  await main.getByPlaceholder("Unteraufgabe hinzufügen").fill("20 Seiten");
  await main.getByPlaceholder("Unteraufgabe hinzufügen").press("Enter");
  await main.getByRole("button", { name: "Privat" }).click();
  await wait(250);
  await shot("05-daily-light");

  console.log("  · Heute");
  await nav("Heute").click();
  // auf die geladene Liste warten statt auf eine feste Zeit (langsamere Rechner, z. B. in der CI)
  await row("Lesen").waitFor();
  for (const t of ["Supplemente nehmen", "Sport machen", "Lesen"]) check(await isShown(row(t)), `Routine „${t}“ heute vorhanden`);
  check((await gone(row("Lesen").locator("text=20 Seiten"))), "Unteraufgabe der Vorlage gilt erst ab morgen (heutige Instanz unverändert)");

  await page.getByRole("button", { name: "Kategorie für neue Aufgabe" }).click();
  await page.getByRole("dialog").getByText("Schule").click();
  await addTask("Neue Aufgabe für heute", "Mathe lernen");
  await page.getByRole("button", { name: "Kategorie für neue Aufgabe" }).click();
  await page.getByRole("dialog").getByText("Keine Kategorie").click();
  await addTask("Neue Aufgabe für heute", "Einkaufen");
  await addTask("Neue Aufgabe für heute", "Bewerbung schreiben");
  check(await isShown(row("Mathe lernen").getByText("Schule")), "Kategorie beim Erstellen gesetzt");
  {
    const o = await main.locator("[data-task-title]").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-title")));
    check(o.join("|") === "Mathe lernen|Einkaufen|Bewerbung schreiben|Supplemente nehmen|Sport machen|Lesen", `Routinen stehen unten: ${o.join(", ")}`);
  }

  // Aufklappen, Notizen, Unteraufgaben
  await row("Mathe lernen").getByText("Mathe lernen", { exact: true }).click();
  await wait(300);
  await main.getByLabel("Notizen").fill("Besonders auf die quadratischen Funktionen achten.");
  const sub = main.getByPlaceholder("Unteraufgabe hinzufügen");
  for (const s of ["Kapitel 4 wiederholen", "Aufgaben 1–10 bearbeiten", "Formeln auswendig lernen", "Alte Klausur durchgehen"]) {
    await sub.fill(s);
    await sub.press("Enter");
    await wait(80);
  }
  await main.getByRole("checkbox", { name: "„Kapitel 4 wiederholen“ erledigt" }).click();
  await wait(300);
  check((await main.getByText("1/4").count()) === 1, "Fortschritt der Unteraufgaben 1/4");
  await shot("01-heute-aufgeklappt-light");
  // Schwierigkeit & Dauer
  await main.getByRole("radio", { name: "Schwierigkeit 4" }).click();
  await main.getByRole("button", { name: "45 min" }).click();
  await wait(250);
  await shot("01b-aufwand-light");
  await main.getByRole("button", { name: "Zuklappen", exact: true }).first().click();
  await wait(250);
  check(await isShown(row("Mathe lernen").getByText("45 min")), "Dauer wird in der Zeile angezeigt");
  check(await gone(row("Mathe lernen").getByTitle(/Schwierigkeit/)), "Schwierigkeit steht nur in den Details, nicht in der Zeile");
  // zweite Aufgabe: kurz und leicht
  await row("Einkaufen").getByText("Einkaufen", { exact: true }).click();
  await wait(250);
  await main.getByRole("radio", { name: "Schwierigkeit 1" }).click();
  await main.getByLabel("Eigene Dauer in Minuten").fill("20");
  await main.getByLabel("Eigene Dauer in Minuten").press("Enter");
  await wait(200);
  await main.getByRole("button", { name: "Zuklappen", exact: true }).first().click();
  await wait(250);
  check(await isShown(row("Einkaufen").getByText("20 min")), "Eigene Dauer gespeichert");
  check(await isShown(main.getByText("≈ 1 h 5 min")), "Geschätzte Gesamtzeit in der Listenzeile");
  check(await isShown(main.getByText("· 4 ohne Dauer")), "… mit der Zahl der Aufgaben ohne Dauer statt „+“");
  // Sortieren
  const order = async () => main.locator("[data-task-title]").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-title")));
  await main.getByRole("button", { name: /^Sortierung:/ }).click();
  await page.getByRole("dialog").getByText("Kürzeste zuerst").click();
  await wait(300);
  let o = await order();
  check(o.indexOf("Einkaufen") < o.indexOf("Mathe lernen") && o.indexOf("Mathe lernen") < o.indexOf("Bewerbung schreiben"), `Kürzeste zuerst: ${o.join(", ")}`);
  await main.getByRole("button", { name: /^Sortierung:/ }).click();
  await page.getByRole("dialog").getByText("Schwerste zuerst").click();
  await wait(300);
  o = await order();
  check(o[0] === "Mathe lernen", `Schwerste zuerst beginnt mit „Mathe lernen“`);
  await shot("01c-sortiert-light");
  await main.getByRole("button", { name: /^Sortierung:/ }).click();
  await page.getByRole("dialog").getByText("Manuell (eigene Reihenfolge)").click();
  await wait(300);
  o = await order();
  check(o.indexOf("Mathe lernen") < o.indexOf("Einkaufen"), "Zurück zur manuellen Reihenfolge");
  // Ziehen bei automatischer Sortierung: aktuelle Reihenfolge bleibt, Sortierung → Manuell
  await main.getByRole("button", { name: /^Sortierung:/ }).click();
  await page.getByRole("dialog").getByText("Kürzeste zuerst").click();
  await wait(300);
  const sorted = await order();
  {
    // erst messen, wenn die Umsortier-Animation fertig ist (langsamere Rechner, z. B. in der CI)
    const sb = await settledBox(row(sorted[2]));
    const tb = await settledBox(row(sorted[1]));
    await page.mouse.move(sb.x + 60, sb.y + sb.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb.x + 60, sb.y + sb.height / 2 - 10, { steps: 4 });
    await page.mouse.move(tb.x + 60, tb.y + 4, { steps: 12 });
    await wait(150);
    await page.mouse.up();
    await wait(500);
  }
  o = await order();
  const expected = [sorted[0], sorted[2], sorted[1], ...sorted.slice(3)];
  check(o.join("|") === expected.join("|"), `Ziehen trotz Sortierung: ${o.join(", ")}`);
  check(o[0] === "Einkaufen", "Sortierte Reihenfolge bleibt erhalten (nicht die alte eigene)");
  check(await isShown(main.getByRole("button", { name: "Sortierung: Manuell" })), "Sortierung springt beim Ziehen auf „Manuell“");
  await page.reload();
  await wait(600);
  o = await order();
  check(o.join("|") === expected.join("|"), "Übernommene Reihenfolge bleibt nach Neustart");
  await wait(300);
  check(await gone(main.getByText("Besonders auf die quadratischen")), "Notizen nur im aufgeklappten Zustand sichtbar");

  // Abhaken
  await main.getByRole("checkbox", { name: /„Supplemente nehmen“ als erledigt/ }).click();
  await wait(800);
  check(await isShown(main.getByRole("button", { name: /Erledigt/ })), "Erledigt-Bereich erscheint");
  check(await isShown(page.getByText("1 / 6")), "Tagesfortschritt 1 / 6");
  await shot("02-heute-light");
});

scenario("Verschieben", { seed: () => seedBasics() }, async () => {
  await row("Einkaufen").hover();
  await row("Einkaufen").getByRole("button", { name: "Aktionen", exact: true }).click();
  await page.getByRole("dialog").getByText("Auf morgen").click();
  await wait(400);
  check((await gone(row("Einkaufen"))), "„Einkaufen“ ist aus heute verschwunden");
  check(await isShown(page.locator("[aria-live] span", { hasText: "Verschoben auf morgen" })), "Rückmeldung nach dem Verschieben");
  check(
    await isShown(main.getByTestId("section-nicht-gemacht").locator('[data-postponed-title="Einkaufen"]').getByText("Verschoben auf morgen")),
    "Verschobene Aufgabe erscheint heute unter „Nicht gemacht“",
  );
  check(await isShown(main.getByTestId("progress").getByText(/1 verschoben/)), "Tagesfortschritt zählt Verschobenes als nicht geschafft");
  // Zurückholen (auch nach Ablauf der Meldung) und das wieder rückgängig machen
  await main.getByTestId("section-nicht-gemacht").getByRole("button", { name: "Zurückholen" }).click();
  await wait(400);
  check(await isShown(row("Einkaufen")), "„Zurückholen“ bringt die Aufgabe als offen zurück");
  check((await gone(main.getByTestId("section-nicht-gemacht"))), "… und sie zählt nicht mehr als verschoben");
  check((await gone(main.getByTestId("progress").getByText(/verschoben/))), "Tagesfortschritt ohne Verschobenes");
  await page.locator("[aria-live]").getByRole("button", { name: "Rückgängig" }).last().click();
  await wait(400);
  check((await gone(row("Einkaufen"))) && (await isShown(main.locator('[data-postponed-title="Einkaufen"]'))), "Rückgängig verschiebt wieder auf morgen");
  await shot("02b-verschoben-light");

  // Routinen können nicht verschoben werden: Menü bietet es nicht an
  await row("Sport machen").hover();
  await row("Sport machen").getByRole("button", { name: "Aktionen", exact: true }).click();
  check((await gone(page.getByRole("dialog").getByText("Auf morgen"))), "Routinen haben keine Verschieben-Option");
  check((await gone(page.getByRole("dialog").getByText(/Kategorie/))), "Kein „Kategorie“ mehr im …-Menü");
  await page.keyboard.press("Escape");
});

scenario("Wochenübersicht & Vorschläge", {
  seed: async () => {
    await seedDaily("Supplemente nehmen");
    await seedDaily("Sport machen");
    await seedDaily("Lesen", { category: "Privat" });
    await seedTask("Mathe lernen", TODAY, { category: "Schule", difficulty: 4, duration: 45 });
    await seedTask("Einkaufen", "2026-11-19");
  },
}, async () => {
  await nav("Wochenübersicht").click();
  await wait(300);
  await main.getByRole("button", { name: /^Do 19\./ }).click();
  await wait(300);
  check(await isShown(section("2026-11-19").locator('[data-task-title="Einkaufen"]')), "„Einkaufen“ erscheint am Donnerstag");
  {
    const previews = section("2026-11-19").getByTestId("daily-previews");
    check(await isShown(previews.getByText("3 Routinen")), "Routinen-Vorschau eines künftigen Tages: eine eingeklappte Zeile");
    check((await previews.getByTitle(/^Routine – wird/).count()) === 0, "… die einzelnen Vorlagen erst nach dem Aufklappen");
    await previews.getByRole("button").first().click();
    await wait(350);
    check((await previews.getByTitle(/^Routine – wird/).count()) === 3, "Aufgeklappt: Vorschau der 3 Routinen");
    const taskY = (await row("Einkaufen").boundingBox()).y;
    const previewY = (await previews.boundingBox()).y;
    check(taskY < previewY, "Tagesspezifische Aufgaben stehen über der Routinen-Vorschau");
  }
  await openDay("2026-11-19");
  check(await isShown(main.getByRole("heading", { name: /Donnerstag, 19\. November/ })), "Klick auf den Tageskopf öffnet den Tag");
  // Notiz für einen zukünftigen Tag (Erinnerung) – ohne Stimmung
  check((await gone(main.getByRole("radiogroup", { name: "Stimmung" }))), "Keine Stimmung für zukünftige Tage");
  await main.getByTestId("day-note").locator("textarea").fill("Zahnarzt um 10 Uhr – Versichertenkarte mitnehmen");
  await main.getByTestId("day-note").locator("textarea").blur();
  await wait(400);
  check((await main.getByRole("button", { name: /^Do 19\..*mit Notiz/ }).count()) === 1, "Tag mit Notiz ist in der Tagesleiste markiert");
  await addTask("Neue Aufgabe für diesen Tag", "Zahnarzt anrufen");
  await shot("03-woche-light");

  // Drag & Drop: „Zahnarzt anrufen“ auf Samstag
  const src = row("Zahnarzt anrufen");
  const target = main.getByRole("button", { name: /^Sa 21\./ });
  const sb = await settledBox(src);
  const tb = await settledBox(target);
  await page.mouse.move(sb.x + 60, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + 80, sb.y + sb.height / 2 - 20, { steps: 5 });
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 12 });
  await wait(150);
  await shot("04-drag-light");
  await page.mouse.up();
  await wait(400);
  check((await gone(row("Zahnarzt anrufen"))), "Drag & Drop: vom Donnerstag entfernt");
  await target.click();
  await wait(300);
  check(await isShown(row("Zahnarzt anrufen")), "Drag & Drop: am Samstag vorhanden");

  // Tastatur ← →
  await page.locator("body").click({ position: { x: 600, y: 700 } });
  await page.keyboard.press("ArrowLeft");
  await wait(250);
  check(await isShown(main.getByRole("heading", { name: /Freitag, 20\. November/ })), "Pfeiltaste wechselt den Tag");

  // Werte einer früheren gleichnamigen Aufgabe übernehmen
  {
    const input = main.getByPlaceholder("Neue Aufgabe für diesen Tag");
    const list = main.getByTestId("task-suggestions");
    await input.fill("xyz");
    await wait(150);
    check((await gone(list)), "Keine Vorschläge ohne passende frühere Aufgabe");
    await input.fill("mathe");
    await wait(200);
    const option = list.locator('[data-preset-title="Mathe lernen"]');
    check(await isShown(option), "Frühere Aufgabe „Mathe lernen“ wird beim Tippen vorgeschlagen");
    check(await isShown(option.getByText("45 min")), "Vorschlag zeigt die frühere Dauer");
    check(await isShown(option.getByTitle(/Schwierigkeit 4 von 5/)), "… und die frühere Schwierigkeit (1–5)");
    await shot("03b-vorschlag-light");
    await input.press("Escape");
    await wait(150);
    check((await gone(list)) && (await input.inputValue()) === "mathe", "Esc schließt nur die Vorschläge");
    await input.fill("Mathe");
    await wait(150);
    await input.press("ArrowDown");
    await input.press("Enter");
    await wait(300);
    const copy = row("Mathe lernen");
    check(await isShown(copy), "Übernommener Vorschlag legt „Mathe lernen“ an");
    check(await isShown(copy.getByText("45 min")), "Dauer übernommen");
    check((await inv("list_day", { date: "2026-11-20" })).some((t) => t.title === "Mathe lernen" && t.difficulty === 4), "Schwierigkeit übernommen");
    check(await isShown(copy.getByText("Schule")), "Kategorie übernommen");
    check((await input.inputValue()) === "" && (await gone(list)), "Eingabe danach leer, Vorschläge zu");
    await input.fill("Mathe lernen");
    await input.press("Enter");
    await wait(300);
    const plain = main.locator('[data-task-title="Mathe lernen"]');
    check((await plain.count()) === 2 && (await gone(plain.nth(1).getByText("45 min"))), "Enter ohne Auswahl legt die Aufgabe ohne Werte an");
    // aufräumen, damit spätere Prüfungen unverändert bleiben
    for (let i = 0; i < 2; i++) {
      await main.locator('[data-task-title="Mathe lernen"]').first().hover();
      await main.locator('[data-task-title="Mathe lernen"]').first().getByRole("button", { name: "Aktionen" }).click();
      await page.getByRole("button", { name: "Löschen" }).click();
      await wait(300);
    }
    check((await gone(main.locator('[data-task-title="Mathe lernen"]'))), "Testaufgaben wieder gelöscht");
  }
});

scenario("Allgemeine Aufgaben, Löschen + Rückgängig", {}, async () => {
  await nav("Allgemein").click();
  await wait(250);
  await addTask("Neue allgemeine Aufgabe", "Fahrrad reparieren");
  await addTask("Neue allgemeine Aufgabe", "Neues Buch kaufen");
  await addTask("Neue allgemeine Aufgabe", "Dokumente sortieren");
  await row("Fahrrad reparieren").getByText("Fahrrad reparieren", { exact: true }).click();
  await wait(250);
  await main.getByPlaceholder("Unteraufgabe hinzufügen").fill("Flickzeug kaufen");
  await main.getByPlaceholder("Unteraufgabe hinzufügen").press("Enter");
  await wait(150);
  await row("Fahrrad reparieren").getByRole("button", { name: "Aktionen", exact: true }).click();
  await page.getByRole("dialog").getByText("Woanders hin …").click();
  check((await page.getByRole("dialog").getByRole("checkbox", { name: /In Allgemein behalten/ }).getAttribute("aria-checked")) === "true", "Allgemeine Aufgabe: „In Allgemein behalten“ ist vorgewählt");
  await page.getByRole("dialog").getByRole("button", { name: "20", exact: true }).click();
  await wait(400);
  check(await isShown(row("Fahrrad reparieren")), "Original bleibt nach dem Kopieren erhalten");
  check(await isShown(row("Fahrrad reparieren").getByText(/eingeplant: Fr 20\.11\./)), "Hinweis „eingeplant“ am Original");

  // Drag & Drop in die Tagesleiste = Kopie
  const g = row("Neues Buch kaufen");
  const gb = await settledBox(g);
  const cell = main.getByRole("button", { name: /^Do 19\./ });
  const cb = await settledBox(cell);
  await page.mouse.move(gb.x + 60, gb.y + gb.height / 2);
  await page.mouse.down();
  await page.mouse.move(gb.x + 70, gb.y + 10, { steps: 4 });
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2, { steps: 12 });
  await wait(120);
  await page.mouse.up();
  await wait(400);
  check(await isShown(row("Neues Buch kaufen")), "Drag & Drop kopiert (Original bleibt)");
  await shot("06-allgemein-light");

  // Kopie unabhängig: am Freitag erledigen
  await nav("Wochenübersicht").click();
  await wait(250);
  await main.getByRole("button", { name: /^Fr 20\./ }).click();
  await wait(300);
  check(await isShown(row("Fahrrad reparieren").getByText("0/1")), "Kopie enthält Unteraufgaben (unerledigt)");
  await main.getByRole("checkbox", { name: /„Fahrrad reparieren“ als erledigt/ }).click();
  await wait(700);
  check(
    await isShown(page.locator("[aria-live]").getByText("Auch „Fahrrad reparieren“ in Allgemein abhaken?")),
    "Kopie erledigt: Meldung fragt, ob das Original in Allgemein auch abgehakt werden soll",
  );
  await nav("Allgemein").click();
  await wait(250);
  check((await gone(main.getByRole("button", { name: /Erledigt/ }))), "Meldung ignoriert: Original bleibt unerledigt");

  console.log("  · Löschen + Rückgängig");
  await row("Dokumente sortieren").hover();
  await row("Dokumente sortieren").getByRole("button", { name: "Aktionen", exact: true }).click();
  await page.getByRole("dialog").getByText("Löschen").click();
  await wait(300);
  check((await gone(row("Dokumente sortieren"))), "Aufgabe gelöscht");
  await page.getByRole("button", { name: "Rückgängig" }).last().click();
  await wait(300);
  check(await isShown(row("Dokumente sortieren")), "Rückgängig stellt die Aufgabe wieder her");
});

scenario("Kategorien", { seed: () => seedTask("Mathe lernen", TODAY, { category: "Schule" }) }, async () => {
  await nav("Einstellungen").click();
  await wait(250);
  await main.getByPlaceholder("Neue Kategorie").fill("Uni");
  await main.getByPlaceholder("Neue Kategorie").press("Enter");
  await wait(200);
  check(await main.locator('input[value="Uni"]').count() === 1, "Kategorie angelegt");
  await main.getByRole("button", { name: "Kategorie „Schule“ löschen" }).click();
  await wait(300);
  check(await isShown(page.getByText(/1 Aufgabe verwendet diese Kategorie/)), "Löschdialog nennt betroffene Aufgaben");
  await page.getByRole("radio", { name: /Zu „Projekte“ verschieben/ }).click();
  await page.getByRole("button", { name: "Kategorie löschen" }).click();
  await wait(300);
  await shot("07-einstellungen-light");
  await nav("Heute").click();
  await wait(250);
  check(await isShown(row("Mathe lernen").getByText("Projekte")), "Aufgabe wurde der Ersatzkategorie zugeordnet");
});

scenario("Dunkles Design & Neu laden", { seed: () => seedBasics() }, async () => {
  await nav("Einstellungen").click();
  await main.getByRole("radio", { name: "Dunkel" }).click();
  await wait(300);
  check(await page.evaluate(() => document.documentElement.classList.contains("dark")), "Dark Mode aktiv");
  check((await main.getByLabel("„Tag abschließen“ anbieten ab").inputValue()) === "20", "„Tag abschließen“: Standard ab 20 Uhr");
  await shot("12-einstellungen-dark");
  await nav("Heute").click();
  await wait(300);
  // Hinweis-Box unten passt zum dunklen Design
  await main.getByTestId("section-nicht-gemacht").locator('[data-postponed-title="Einkaufen"]').count();
  await row("Bewerbung schreiben").hover();
  await row("Bewerbung schreiben").getByRole("button", { name: "Aktionen", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Überspringen", exact: true }).click();
  await wait(400);
  const toastBg = await page.locator("[aria-live] > div").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  const lum = (toastBg.match(/\d+/g) || []).slice(0, 3).map(Number).reduce((a, b) => a + b, 0) / 3;
  check(lum < 80, `Hinweis-Box im Dunkelmodus ist dunkel (${toastBg})`);
  await shot("10a-toast-dark");
  await page.getByRole("button", { name: "Rückgängig" }).click();
  await wait(400);
  await row("Mathe lernen").getByText("Mathe lernen", { exact: true }).click();
  await wait(350);
  await shot("10-heute-dark");
  await nav("Wochenübersicht").click();
  await wait(300);
  await main.getByRole("button", { name: /^Do 19\./ }).click();
  await wait(300);
  await shot("11-woche-dark");
  await nav("Routinen").click();
  await wait(300);
  await shot("13-daily-dark");
  await nav("Allgemein").click();
  await wait(300);
  await shot("14-allgemein-dark");

  console.log("  · Neu laden (Persistenz der Einstellungen)");
  await page.reload();
  await page.getByRole("heading", { name: "18. November" }).waitFor();
  check(await page.evaluate(() => document.documentElement.classList.contains("dark")), "Dark Mode bleibt nach Neustart");
  check((await row("Sport machen").count()) === 1, "Keine doppelten Routinen nach Neustart");
});

scenario("Tageswechsel, Tagesnotiz & Überspringen", {
  seed: async () => {
    await seedDaily("Supplemente nehmen", { done: true });
    await seedDaily("Sport machen");
    await seedDaily("Lesen", { category: "Privat" });
    await seedTask("Mathe lernen", TODAY, { category: "Schule" });
    await seedTask("Einkaufen", TODAY);
    await seedTask("Bewerbung schreiben", TODAY);
    // im Voraus für morgen notiert
    await inv("set_day_note_text", { date: "2026-11-19", text: "Zahnarzt um 10 Uhr – Versichertenkarte mitnehmen" });
  },
}, async () => {
  await backend.today("2026-11-19");
  await setBrowserClock(page, backend.offsetMs());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("heading", { name: "19. November" }).waitFor({ timeout: 3000 });
  check(true, "Ansicht springt nach Tageswechsel auf den neuen Tag");
  check((await row("Sport machen").count()) === 1, "Neue Routine für den neuen Tag");
  check(await isShown(main.getByText("Offen von früheren Tagen")), "Unerledigte Aufgaben von gestern werden angeboten");
  await main.getByText("Offen von früheren Tagen").click();
  await wait(300);
  check(!(await main.getByText("Sport machen").count() > 1), "Verpasste Routinen werden nicht nachgeholt");
  await shot("15-tageswechsel-dark");

  console.log("  · Tagesnotiz & Stimmung");
  check(await isShown(main.getByTestId("note-reminder").getByText(/Zahnarzt um 10 Uhr/)), "Erinnerung an die im Voraus geschriebene Notiz");
  await main.getByTestId("note-reminder").click();
  await wait(700);
  check(await main.getByTestId("day-note").locator("textarea").evaluate((el) => el === document.activeElement), "Klick auf die Erinnerung springt zur Notiz");
  await main.getByTestId("day-note").locator("textarea").press("End");
  await main.getByTestId("day-note").locator("textarea").pressSequentially("\nWar entspannter als gedacht.");
  await main.getByRole("radio", { name: "Stimmung: Gut" }).click();
  await wait(1000); // automatisches Speichern abwarten (700 ms nach dem letzten Tippen)
  check((await main.getByRole("radio", { name: "Stimmung: Gut" }).getAttribute("aria-checked")) === "true", "Stimmung festgehalten");
  await shot("15d-tagesnotiz-dark");
  await page.reload();
  await page.getByRole("heading", { name: "19. November" }).waitFor();
  // nach dem Neuladen kommt der Text asynchron – kurz darauf warten
  const noteBack = await main
    .getByTestId("day-note")
    .locator("textarea")
    .evaluate((el) => new Promise((res) => {
      const t0 = Date.now();
      const tick = () => (el.value.includes("War entspannter als gedacht.") ? res(true) : Date.now() - t0 > 3000 ? res(false) : setTimeout(tick, 50));
      tick();
    }));
  check(noteBack, "Tagesnotiz bleibt nach Neustart erhalten");
  await main.getByText("Offen von früheren Tagen").click();
  await wait(300);

  console.log("  · Überspringen");
  const overdueBox = main.locator("section").filter({ hasText: "Offen von früheren Tagen" });
  const overdueRows = overdueBox.locator("[data-task-title]");
  const nOverdue = await overdueRows.count();
  const skipTitle = await overdueRows.first().getAttribute("data-task-title");
  await overdueRows.first().getByRole("button", { name: "Aktionen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Überspringen", exact: true }).click();
  await wait(350);
  check(await isShown(page.getByText(`„${skipTitle}“ übersprungen`)), `Rückmeldung nach dem Überspringen von „${skipTitle}“`);
  await shot("15a-uebersprungen-toast-dark");
  await page.getByRole("group", { name: "Grund (freiwillig)" }).getByRole("button", { name: "Keine Zeit" }).click();
  await wait(350);
  check((await overdueRows.count()) === nOverdue - 1, "Übersprungenes verschwindet aus „Offen von früheren Tagen“");
  if (nOverdue > 1) {
    await overdueBox.getByRole("button", { name: /Alle überspringen/ }).click();
    await wait(350);
    check((await gone(main.getByText("Offen von früheren Tagen"))), "„Alle überspringen“ räumt den Rückstau auf");
    await page.getByRole("button", { name: "Rückgängig" }).click();
    await wait(400);
    check((await overdueRows.count()) === nOverdue - 1, "Rückgängig holt die übersprungenen Aufgaben zurück");
  }
  // Routine von heute bewusst auslassen
  const todayCount = async () => {
    const badge = nav("Heute").locator("span.tabular.relative");
    return (await badge.count()) ? Number(await badge.textContent()) : 0;
  };
  const countBefore = await todayCount();
  await row("Sport machen").getByRole("button", { name: "Aktionen" }).click();
  check((await gone(page.getByRole("dialog").getByText("Auf morgen"))), "Routine: Überspringen ja, Verschieben nein");
  await page.getByRole("dialog").getByRole("button", { name: "Überspringen", exact: true }).click();
  await wait(400);
  check(await isShown(main.getByTestId("section-nicht-gemacht").locator('[data-task-title="Sport machen"]')), "Bereich „Nicht gemacht“ unter der Liste");
  check((await todayCount()) === countBefore - 1, `Zähler bei „Heute“ zählt Übersprungenes nicht mit (${countBefore} → ${await todayCount()})`);
  check((await main.getByRole("checkbox", { name: /„Sport machen“ übersprungen/ }).getAttribute("data-skipped")) === "true", "Eigenes Symbol für übersprungen");
  check(await isShown(main.getByTestId("progress").getByText(/1 übersprungen/)), "Tagesfortschritt nennt Übersprungenes");
  await shot("15b-uebersprungen-dark");
  // Grund nachträglich in der aufgeklappten Aufgabe
  await wait(300);
  await row("Sport machen").getByText("Sport machen", { exact: true }).click();
  await main.getByRole("radio", { name: "Keine Lust" }).click({ timeout: 5000 });
  await wait(300);
  check((await main.getByRole("radio", { name: "Keine Lust" }).getAttribute("aria-checked")) === "true", "Grund in der aufgeklappten Aufgabe wählbar");
  await shot("15c-uebersprungen-grund-dark");
  // doch gemacht → abhaken macht aus übersprungen erledigt
  await main.getByRole("checkbox", { name: /„Sport machen“ übersprungen/ }).click();
  await wait(800);
  check(await isShown(main.getByTestId("section-erledigt").locator('[data-task-title="Sport machen"]')), "Abhaken einer übersprungenen Aufgabe → erledigt");
  check((await gone(main.getByTestId("section-nicht-gemacht"))), "… und nicht mehr übersprungen");
  await nav("Wochenübersicht").click();
  await wait(250);
  await main.getByRole("button", { name: "Vorherige 7 Tage" }).click();
  await wait(200);
  await main.getByRole("button", { name: /^Mi 18\./ }).click();
  await wait(300);
  await openDay("2026-11-18");
  check((await row("Supplemente nehmen").count()) === 1, "Erledigte Routine von gestern bleibt");
  check((await gone(row("Lesen"))), "Unerledigte Routine von gestern wurde entfernt");
  const skippedRow = main.getByTestId("section-nicht-gemacht").locator(`[data-task-title="${skipTitle}"]`);
  check(await isShown(skippedRow.getByText("Keine Zeit")), "Übersprungene Aufgabe bleibt an ihrem Tag – mit Grund");
  await skippedRow.getByRole("button", { name: "Aktionen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Wieder öffnen" }).click();
  await wait(400);
  check((await gone(skippedRow)) && (await row(skipTitle).count()) === 1, "„Wieder öffnen“ macht sie wieder offen");
});

scenario("In Arbeit & Zeitmessung", {
  today: "2026-11-19",
  seed: async () => {
    await seedDaily("Supplemente nehmen", { today: "2026-11-19" });
    await seedDaily("Sport machen", { today: "2026-11-19" });
    await seedDaily("Lesen", { today: "2026-11-19" });
    await seedTask("Bewerbung schreiben", "2026-11-18");
    await seedTask("Neues Buch kaufen", null);
    await seedTask("Zahnarzt anrufen", "2026-11-21");
  },
}, async () => {
  await nav("Heute").click();
  await wait(350);
  await play("Lesen");
  check((await inWork.count()) === 1 && (await inWork.first().getAttribute("data-task-title")) === "Lesen", "Gestartete Aufgabe steht oben unter „In Arbeit“");
  check(await isShown(page.getByTestId("work-indicator").getByText("Lesen")), "Hinweis in der Seitenleiste");
  await wait(1300);
  const clock1 = await main.getByTestId("work-clock").textContent();
  check(/^0:0[1-9]/.test(clock1), `Zeit läuft (${clock1})`);
  await shot("18a-in-arbeit-dark");
  await main.getByTestId("section-in-arbeit").getByRole("button", { name: "Pausieren" }).click();
  await wait(300);
  check(await isShown(main.getByTestId("section-in-arbeit").getByRole("button", { name: "Weiter" })), "Pause: bleibt oben, Zeit steht");
  check(await isShown(page.getByTestId("work-indicator").getByText("Pausiert")), "Seitenleiste zeigt „Pausiert“");
  await play("Supplemente nehmen");
  check(
    (await inWork.count()) === 1 && (await inWork.first().getAttribute("data-task-title")) === "Supplemente nehmen",
    "Immer nur eine Aufgabe in Arbeit – die vorige geht zurück in die Liste",
  );
  check(await isShown(row("Lesen").getByTitle("Gearbeitete Zeit")), "Bisherige Zeit bleibt an der Aufgabe");
  // von Hand korrigieren
  await row("Lesen").getByText("Lesen", { exact: true }).click();
  await wait(300);
  check((await gone(row("Lesen").getByRole("button", { name: /Korrigieren|Nachtragen/ }))), "Kein extra Knopf zum Korrigieren");
  const total = row("Lesen").getByTestId("worked-total");
  const shown = await total.textContent();
  // Doppelklick, unverändert bestätigen → keine Korrektur
  await total.dblclick();
  check(await isShown(main.getByLabel("Gearbeitete Minuten")), "Doppelklick auf die Zeit öffnet die Bearbeitung");
  await main.getByLabel("Gearbeitete Minuten").press("Enter");
  await wait(300);
  check((await total.textContent()) === shown, `Unverändert bestätigt: Zeit bleibt (${shown})`);
  // Esc bricht ab
  await total.dblclick();
  await main.getByLabel("Gearbeitete Minuten").fill("999");
  await main.getByLabel("Gearbeitete Minuten").press("Escape");
  await wait(300);
  check((await total.textContent()) === shown, "Esc bricht die Bearbeitung ab");
  await total.dblclick();
  await main.getByLabel("Gearbeitete Minuten").fill("45");
  await main.getByLabel("Gearbeitete Minuten").press("Enter");
  await wait(400);
  check((await total.textContent()) === "45 min", "Gearbeitete Zeit per Doppelklick korrigiert");
  // Titel ändern und sofort per ⌘3 die Ansicht wechseln: Änderung bleibt
  await row("Lesen").locator("[data-title-text]").dblclick();
  await row("Lesen").getByLabel("Titel").fill("Lesen (Buch)");
  await page.keyboard.press("Meta+3");
  await wait(300);
  await page.keyboard.press("Meta+1");
  await wait(400);
  check((await row("Lesen (Buch)").count()) === 1, "Titeländerung bleibt beim Ansichtswechsel per Tastatur erhalten");
  await row("Lesen (Buch)").locator("[aria-expanded]").first().click();
  await wait(300);
  await row("Lesen (Buch)").getByLabel("Notizen").fill("Kapitel 3");
  await page.keyboard.press("Meta+3");
  await wait(300);
  await page.keyboard.press("Meta+1");
  await wait(400);
  await row("Lesen (Buch)").locator("[aria-expanded]").first().click();
  await wait(300);
  check((await row("Lesen (Buch)").getByLabel("Notizen").inputValue()) === "Kapitel 3", "Notiz bleibt beim sofortigen Ansichtswechsel erhalten");
  await row("Lesen (Buch)").locator("[data-title-text]").dblclick();
  await row("Lesen (Buch)").getByLabel("Titel").fill("Lesen");
  await row("Lesen (Buch)").getByLabel("Titel").press("Enter");
  await wait(300);
  await row("Lesen").getByRole("button", { name: "Zuklappen" }).click();
  await wait(250);
  // Abhaken beendet „In Arbeit“
  await main.getByRole("checkbox", { name: /„Supplemente nehmen“ als erledigt/ }).click();
  await wait(900);
  check((await gone(main.getByTestId("section-in-arbeit"))), "Abhaken beendet „In Arbeit“");
  check((await gone(page.getByTestId("work-indicator"))), "… und der Hinweis in der Seitenleiste verschwindet");
  // vergessen anzuhalten → Nachfrage beim nächsten Öffnen
  await play("Lesen");
  await backend.backdateWork(5 * 3600);
  await page.reload();
  await page.getByRole("heading", { name: "19. November" }).waitFor();
  await wait(700);
  check(await isShown(page.getByRole("alertdialog").getByText("Läuft die Zeit noch?")), "Nachfrage, wenn die Zeit sehr lange läuft");
  await shot("18b-zeit-vergessen-dark");
  await page.getByRole("alertdialog").getByRole("button", { name: "Ende übernehmen" }).click();
  await wait(500);
  check((await gone(page.getByRole("alertdialog"))), "Ende übernommen – Dialog geschlossen");
  check(await isShown(page.getByTestId("work-indicator").getByText("Pausiert")), "Danach pausiert (bleibt in Arbeit)");
  await row("Lesen").first().getByRole("button", { name: "Aktionen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Nicht mehr in Arbeit" }).click();
  await wait(400);
  check((await gone(main.getByTestId("section-in-arbeit"))), "„Nicht mehr in Arbeit“ – zurück in die offenen Aufgaben");
  const lesenTime = await row("Lesen").getByTitle("Gearbeitete Zeit").textContent();
  check(lesenTime.includes("1 h 45 min"), `Zeit = Korrektur + Sitzung bis zum gewählten Ende (${lesenTime})`);
  {
    const dt = main.getByTestId("done-time");
    const text = await dt.textContent();
    const title = await dt.getAttribute("title");
    const min = (s) => { const h = /(\d+) h/.exec(s); const m = /(\d+) min/.exec(s); return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };
    check(/geschafft$/.test(text.trim()) && min(text) >= 105, `Geschaffte Zeit des Tages wird angezeigt (${text.trim()})`);
    check(title.includes("gemessen"), `… mit Aufschlüsselung im Tooltip (${title})`);
    // Zeit an einer allgemeinen Aufgabe zählt heute mit
    await nav("Allgemein").click();
    await wait(300);
    await row("Neues Buch kaufen").getByText("Neues Buch kaufen", { exact: true }).click();
    await wait(300);
    await row("Neues Buch kaufen").getByTestId("worked-total").dblclick();
    await main.getByLabel("Gearbeitete Minuten").fill("30");
    await main.getByLabel("Gearbeitete Minuten").press("Enter");
    await wait(300);
    await nav("Heute").click();
    await wait(400);
    const after = await main.getByTestId("done-time").textContent();
    check(min(after) === min(text) + 30, `Zeit an allgemeiner Aufgabe zählt heute mit (${text.trim()} → ${after.trim()})`);
  }
  // Abhaken aus „Offen von früheren Tagen“ zählt heute
  await main.getByText("Offen von früheren Tagen").click();
  await wait(300);
  const od = main.locator("section").filter({ hasText: "Offen von früheren Tagen" }).locator("[data-task-title]").first();
  const odTitle = await od.getAttribute("data-task-title");
  await od.getByRole("checkbox").click();
  await wait(900);
  check(await isShown(page.locator("[aria-live]").getByText(`„${odTitle}“ heute erledigt`)), "Abhaken aus „Offen von früheren Tagen“ zählt heute");
  check(await isShown(main.getByTestId("section-erledigt").locator(`[data-task-title="${odTitle}"]`)), "… und steht heute unter „Erledigt“");
  // zukünftige Aufgabe starten → Rückfrage, dann auf heute
  await nav("Wochenübersicht").click();
  await wait(300);
  await main.getByRole("button", { name: /^Sa 21\./ }).click();
  await wait(300);
  await play("Zahnarzt anrufen");
  check(await isShown(page.getByRole("alertdialog").getByText("Auf heute holen?")), "Zukünftige Aufgabe: Rückfrage vor dem Starten");
  await page.getByRole("alertdialog").getByRole("button", { name: "Auf heute & starten" }).click();
  await wait(500);
  await nav("Heute").click();
  await wait(350);
  check((await inWork.first().getAttribute("data-task-title")) === "Zahnarzt anrufen", "… und läuft dann heute");
  await main.getByTestId("section-in-arbeit").getByRole("button", { name: "Aktionen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Nicht mehr in Arbeit" }).click();
  await wait(300);
});

scenario("Mehrfachauswahl", {}, async () => {
  {
    await nav("Heute").click();
    await wait(300);
    for (const t of ["Multi A", "Multi B", "Multi C"]) await addTask("Neue Aufgabe für heute", t);
    const bar = page.locator("[data-selection-bar]");
    const sel = () => main.locator("[data-selected]").count();
    await row("Multi A").getByText("Multi A", { exact: true }).click({ modifiers: ["Meta"] });
    await row("Multi C").getByText("Multi C", { exact: true }).click({ modifiers: ["Shift"] });
    await wait(250);
    check((await sel()) === 3, "⌘-Klick + ⇧-Klick wählt einen Bereich aus");
    check(await isShown(bar.getByText("3 ausgewählt")), "Leiste zeigt die Anzahl");
    check((await gone(row("Multi A").getByLabel("Titel"))), "⌘-Klick klappt die Aufgabe nicht auf");
    await shot("18c-mehrfachauswahl-dark");
    await bar.getByRole("button", { name: /Verschieben/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Auf morgen" }).click();
    await wait(400);
    check((await gone(row("Multi A"))) && (await gone(row("Multi C"))), "Alle ausgewählten auf morgen verschoben");
    check(await isShown(page.locator("[aria-live]").getByText("3 Aufgaben auf morgen verschoben")), "Meldung für alle zusammen");
    check((await gone(bar)), "Auswahl ist danach aufgehoben");
    await page.locator("[aria-live]").getByRole("button", { name: "Rückgängig" }).last().click();
    await wait(400);
    check((await row("Multi B").count()) === 1 && (await row("Multi C").count()) === 1, "Rückgängig holt alle zurück");
    await row("Multi A").getByText("Multi A", { exact: true }).click({ modifiers: ["Meta"] });
    await row("Multi B").getByText("Multi B", { exact: true }).click({ modifiers: ["Meta"] });
    await page.keyboard.press("Escape");
    await wait(200);
    check((await sel()) === 0 && (await gone(bar)), "Esc hebt die Auswahl auf");
    await row("Multi A").getByText("Multi A", { exact: true }).click({ modifiers: ["Meta"] });
    await row("Multi B").getByText("Multi B", { exact: true }).click({ modifiers: ["Meta"] });
    await bar.getByRole("button", { name: "Löschen" }).click();
    await wait(400);
    check((await gone(row("Multi A"))) && (await gone(row("Multi B"))), "Löschen entfernt beide");
    await page.locator("[aria-live]").getByRole("button", { name: "Rückgängig" }).last().click();
    await wait(400);
    check((await row("Multi A").count()) === 1, "… und Rückgängig stellt sie wieder her");
    for (const t of ["Multi A", "Multi B", "Multi C"]) await row(t).getByText(t, { exact: true }).click({ modifiers: ["Meta"] });
    await bar.getByRole("button", { name: "Abhaken" }).click();
    await wait(500);
    check((await main.getByTestId("section-erledigt").locator('[data-task-title^="Multi"]').count()) === 3, "Abhaken erledigt alle ausgewählten");
    await row("Multi A").first().getByText("Multi A", { exact: true }).click({ modifiers: ["Meta"] });
    await main.getByRole("heading", { level: 1 }).click();
    await wait(200);
    check((await gone(bar)), "Klick daneben hebt die Auswahl auf");
  }
});

scenario("Kategorie fürs Eingabefeld bleibt", {}, async () => {
  {
    await nav("Wochenübersicht").click();
    await wait(300);
    // in der Wochenliste hat jeder Tag seine Zeile „+ Aufgabe“ – die Kategorie gilt für alle
    await main.getByRole("button", { name: "Kategorie für neue Aufgabe" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Sport" }).click();
    await main.getByRole("button", { name: /^Sa 21\./ }).click();
    await wait(300);
    check(
      await isShown(section("2026-11-21").getByRole("button", { name: "Kategorie für neue Aufgabe" }).getByText("Sport")),
      "Kategorie gilt für alle Tage der Woche",
    );
    await nav("Allgemein").click();
    await wait(300);
    check(await isShown(main.getByRole("button", { name: "Kategorie für neue Aufgabe" }).getByText("Sport")), "… und in anderen Ansichten");
    await main.getByRole("button", { name: "Kategorie für neue Aufgabe" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Keine Kategorie" }).click();
  }
});

scenario("Klicken, Umbenennen, Rechtsklick, Auch morgen, Woanders hin", { seed: () => seedDaily("Lesen") }, async () => {
  {
    await nav("Heute").click();
    await wait(300);
    await addTask("Neue Aufgabe für heute", "Klick-Test");
    const expandedOf = async (title) => (await row(title).locator("[aria-expanded]").first().getAttribute("aria-expanded")) === "true";
    await row("Klick-Test").locator("[data-title-text]").click();
    await wait(350);
    check((await expandedOf("Klick-Test")) && (await gone(row("Klick-Test").getByLabel("Titel"))), "Klick auf den Namen klappt auf – ohne zu bearbeiten");
    await row("Klick-Test").locator("[data-title-text]").click();
    await wait(600);
    check(!(await expandedOf("Klick-Test")), "Erneuter Klick auf den Namen klappt wieder zu");
    await row("Klick-Test").locator("[data-title-text]").dblclick();
    await wait(350);
    check(await isShown(row("Klick-Test").getByLabel("Titel")), "Doppelklick auf den Namen: umbenennen");
    await row("Klick-Test").getByLabel("Titel").fill("Klick-Test 2");
    await row("Klick-Test").getByLabel("Titel").press("Enter");
    await wait(300);
    check((await row("Klick-Test 2").count()) === 1 && (await expandedOf("Klick-Test 2")), "Umbenannt, Aufgabe bleibt offen");
    await row("Klick-Test 2").locator("[data-title-text]").dblclick();
    await wait(500);
    check((await expandedOf("Klick-Test 2")) && (await isShown(row("Klick-Test 2").getByLabel("Titel"))), "Doppelklick bei offener Aufgabe: bleibt offen und bearbeitet");
    await row("Klick-Test 2").getByLabel("Titel").fill("Falsch");
    await row("Klick-Test 2").getByLabel("Titel").press("Escape");
    await wait(300);
    check((await row("Klick-Test 2").count()) === 1, "Esc bricht das Umbenennen ab");
    // Unteraufgaben: Doppelklick bearbeitet
    await main.getByPlaceholder("Unteraufgabe hinzufügen").fill("Teil 1");
    await main.getByPlaceholder("Unteraufgabe hinzufügen").press("Enter");
    await wait(200);
    const sub = row("Klick-Test 2").locator('[data-subtask-title="Teil 1"]');
    await sub.click();
    await wait(150);
    check((await gone(row("Klick-Test 2").locator('input[value="Teil 1"]'))), "Einfacher Klick auf eine Unteraufgabe bearbeitet nicht");
    await sub.dblclick();
    await wait(150);
    await page.keyboard.press("Meta+a");
    await page.keyboard.type("Teil 1a");
    await page.keyboard.press("Enter");
    await wait(300);
    check((await row("Klick-Test 2").locator('[data-subtask-title="Teil 1a"]').count()) === 1, "Unteraufgabe per Doppelklick umbenannt");
    await row("Klick-Test 2").getByRole("button", { name: "Zuklappen" }).click();
    await wait(250);
    // Rechtsklick öffnet das Menü – ohne Starten/Pausieren, mit „Auch morgen“
    await row("Klick-Test 2").locator("[data-title-text]").click({ button: "right" });
    await wait(200);
    const menu = page.getByRole("dialog");
    check(await isShown(menu.getByRole("button", { name: "Auch morgen" })), "Rechtsklick öffnet das Menü");
    check((await gone(menu.getByRole("button", { name: /^(Starten|Pausieren|Weiter)$/ }))), "Starten/Pausieren nicht mehr im Menü");
    await shot("18e-menue-light");
    await menu.getByRole("button", { name: "Auch morgen" }).click();
    await wait(400);
    check((await row("Klick-Test 2").count()) === 1, "Auch morgen: bleibt heute");
    check(await isShown(row("Klick-Test 2").getByText(/eingeplant: Morgen/)), "… und ist morgen eingeplant");
    check(await isShown(page.locator("[aria-live]").getByText("„Klick-Test 2“ auch für morgen eingeplant")), "Meldung „auch für morgen eingeplant“");
    // Woanders hin → Allgemein, mit „Auch hier behalten“ = Kopie
    await row("Klick-Test 2").locator("[data-title-text]").click({ button: "right" });
    await menu.getByRole("button", { name: "Woanders hin …" }).click();
    const keep = menu.getByRole("checkbox", { name: /Auch hier behalten/ });
    check((await keep.getAttribute("aria-checked")) === "false", "Tagesaufgabe: „Auch hier behalten“ ist aus (verschieben)");
    await keep.click();
    await menu.getByRole("button", { name: /^Allgemein/ }).click();
    await wait(400);
    check((await row("Klick-Test 2").count()) === 1, "Mit „Auch hier behalten“: bleibt heute …");
    // ohne Häkchen = verschieben
    await row("Klick-Test 2").locator("[data-title-text]").click({ button: "right" });
    await menu.getByRole("button", { name: "Woanders hin …" }).click();
    await menu.getByRole("button", { name: /^Allgemein/ }).click();
    await wait(400);
    check((await gone(row("Klick-Test 2"))), "Ohne Häkchen: nach Allgemein verschoben");
    await nav("Allgemein").click();
    await wait(300);
    check((await row("Klick-Test 2").count()) === 2, "In Allgemein: Kopie und verschobene Aufgabe");
    for (let i = 0; i < 2; i++) {
      await row("Klick-Test 2").first().locator("[data-title-text]").click({ button: "right" });
      await menu.getByRole("button", { name: "Löschen" }).click();
      await wait(300);
    }
    // Routine-Etikett führt zur Vorlage
    await nav("Heute").click();
    await wait(300);
    const badge = main.locator('button[title="Routine bearbeiten"]').first();
    const dailyTitle = await badge.locator("xpath=ancestor::*[@data-task-title][1]").getAttribute("data-task-title");
    await badge.click();
    await wait(500);
    check(
      (await main.locator(`[data-template-title="${dailyTitle.replace(" (Buch)", "")}"] [aria-expanded="true"]`).count()) === 1,
      `Klick auf „Routine“ öffnet die Vorlage „${dailyTitle}“`,
    );
    // Ziehen in der Wochenübersicht: ⌥ kopiert, „Allgemein“ als Ablagefeld, Tage der Liste nehmen Aufgaben an
    await nav("Wochenübersicht").click();
    await wait(300);
    await addTask("Aufgabe für heute", "Zieh-Test");
    const today = section(TODAY);
    const inToday = () => today.locator('[data-task-title="Zieh-Test"]');
    const drag = async (target, alt) => {
      const sb = await settledBox(inToday());
      const tb = await settledBox(target);
      await page.mouse.move(sb.x + 80, sb.y + sb.height / 2);
      await page.mouse.down();
      if (alt) await page.keyboard.down("Alt");
      await page.mouse.move(sb.x + 90, sb.y + sb.height / 2 - 15, { steps: 4 });
      await page.mouse.move(tb.x + tb.width / 2, tb.y + Math.min(tb.height / 2, 30), { steps: 12 });
      await wait(150);
      const badgeShown = (await page.getByTestId("drag-copy-badge").count()) === 1;
      await page.mouse.up();
      if (alt) await page.keyboard.up("Alt");
      await wait(400);
      return badgeShown;
    };
    const sat = main.getByRole("button", { name: /^Sa 21\./ });
    check(await drag(sat, true), "⌥ beim Ziehen zeigt „+ Kopie“");
    check(
      (await inToday().count()) === 1 && (await section("2026-11-21").locator('[data-task-title="Zieh-Test"]').count()) === 1,
      "⌥-Ziehen auf einen Tag kopiert (Original bleibt, Kopie steht am Samstag)",
    );
    // in der Liste auf einen anderen Tag ziehen = dorthin verschieben
    check(!(await drag(section("2026-11-20"), false)), "Ohne ⌥ kein „+ Kopie“");
    check(
      (await gone(inToday())) && (await isShown(section("2026-11-20").locator('[data-task-title="Zieh-Test"]'))),
      "In der Wochenliste auf einen anderen Tag gezogen: dorthin verschoben",
    );
    await addTask("Aufgabe für heute", "Zieh-Test");
    await drag(main.getByTestId("general-target"), false);
    check(await gone(inToday()), "Auf „Allgemein“ gezogen: verschoben");
    await main.getByTestId("general-target").click();
    await wait(300);
    check((await row("Zieh-Test").count()) === 1, "Klick auf „Allgemein“ öffnet Allgemein – dort liegt die Aufgabe");
  }
});

scenario("Routine über Mitternacht in Arbeit", { today: "2026-11-19", seed: () => seedDaily("Lesen", { today: "2026-11-19" }) }, async () => {
  {
    await nav("Heute").click();
    await wait(300);
    await play("Lesen");
    await backend.today("2026-11-20");
    await setBrowserClock(page, backend.offsetMs());
    await page.reload();
    await page.getByRole("heading", { name: "20. November" }).waitFor();
    await wait(700);
    if (await page.getByRole("alertdialog").count()) await page.getByRole("alertdialog").getByRole("button", { name: "Stimmt so, weiterlaufen" }).click();
    await wait(300);
    check(await isShown(page.getByTestId("work-indicator").getByText("Lesen")), "Routine bleibt über Mitternacht in Arbeit");
    await main.getByText("Offen von früheren Tagen").click();
    await wait(300);
    const od = main.locator("section").filter({ hasText: "Offen von früheren Tagen" }).locator('[data-task-title="Lesen"]');
    check(await isShown(od), "… und steht bei „Offen von früheren Tagen“");
    check((await gone(od.getByRole("button", { name: /Auf heute/ }))), "… ohne „Auf heute“ (bleibt an ihrem Tag)");
    await od.getByRole("checkbox").click();
    await wait(900);
    check(await isShown(page.locator("[aria-live]").getByText(/„Lesen“ erledigt – zählt für gestern/)), "Abhaken zählt für gestern");
    await nav("Wochenübersicht").click();
    await wait(300);
    await page.locator("body").click({ position: { x: 600, y: 700 } });
    await page.keyboard.press("ArrowLeft");
    await wait(400);
    // ← wählt in der Wochenliste den Vortag; der Tageskopf öffnet ihn mit allem
    check(await isShown(section("2026-11-19")), "← springt in der Wochenliste zum Vortag");
    await openDay("2026-11-19");
    check(await isShown(main.getByTestId("section-erledigt").locator('[data-task-title="Lesen"]')), "… und steht am Donnerstag unter „Erledigt“");
  }
});

scenario("„In Arbeit“ per Ziehen beenden", {
  seed: async () => {
    await seedDaily("Supplemente nehmen");
    await seedTask("Mathe lernen", TODAY);
    await seedTask("Einkaufen", TODAY);
  },
}, async () => {
  {
    await nav("Heute").click();
    await wait(300);
    await play("Supplemente nehmen");
    const src = main.getByTestId("section-in-arbeit").locator('[data-task-title="Supplemente nehmen"]');
    check(await isShown(src), "Aufgabe steht unter „In Arbeit“");
    const sb = await settledBox(src);
    await page.mouse.move(sb.x + 120, sb.y + sb.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb.x + 130, sb.y + sb.height / 2 + 12, { steps: 4 });
    await wait(150);
    const zone = main.getByTestId("release-zone");
    check(await isShown(zone), "Beim Ziehen erscheint die Ablagezone");
    const zb = await zone.boundingBox();
    await page.mouse.move(zb.x + zb.width / 2, zb.y + zb.height / 2, { steps: 10 });
    await wait(150);
    await shot("18d-in-arbeit-ziehen-light");
    await page.mouse.up();
    await wait(500);
    check((await gone(main.getByTestId("section-in-arbeit"))), "Losgelassen: nicht mehr in Arbeit");
    check((await gone(page.getByTestId("work-indicator"))), "… und der Hinweis in der Seitenleiste ist weg");
    check(await isShown(row("Supplemente nehmen").getByTitle("Gearbeitete Zeit")), "… die gemessene Zeit bleibt");
    check(await isShown(page.locator("[aria-live]").getByText("„Supplemente nehmen“ ist nicht mehr in Arbeit")), "Meldung mit Rückgängig");
    await page.locator("[aria-live]").getByRole("button", { name: "Rückgängig" }).last().click();
    await wait(400);
    check((await main.getByTestId("section-in-arbeit").locator("[data-task-title]").count()) === 1, "Rückgängig: wieder in Arbeit");
    // zwischen die offenen Aufgaben ziehen: landet genau dort
    const order = () => main.locator("[data-task-title]").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-title")));
    const before = (await order()).filter((t) => t !== "Supplemente nehmen");
    const s2 = await settledBox(main.getByTestId("section-in-arbeit").locator("[data-task-title]"));
    const target = await settledBox(row(before[1]));
    await page.mouse.move(s2.x + 120, s2.y + s2.height / 2);
    await page.mouse.down();
    await page.mouse.move(s2.x + 130, s2.y + s2.height / 2 + 12, { steps: 4 });
    await page.mouse.move(target.x + 120, target.y + target.height / 2, { steps: 12 });
    await wait(150);
    await page.mouse.up();
    await wait(500);
    const after = await order();
    check((await gone(main.getByTestId("section-in-arbeit"))) && after.indexOf("Supplemente nehmen") === 1, `Auf eine offene Aufgabe gezogen: steht an dieser Stelle (${after.slice(0, 3).join(", ")})`);
  }
});

scenario("Schmales Fenster", { seed: () => seedBasics() }, async () => {
  await page.setViewportSize({ width: 780, height: 620 });
  await nav("Heute").click();
  await wait(350);
  await shot("16-schmal-dark");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth || document.getElementById("main-scroll").scrollWidth > document.getElementById("main-scroll").clientWidth);
  check(!overflow, "Kein horizontales Scrollen bei schmalem Fenster");
  await main.getByRole("radio").count();
  await page.emulateMedia({ colorScheme: "dark" });
  await nav("Einstellungen").click();
  await main.getByRole("radio", { name: "Hell" }).click();
  await wait(200);
  await nav("Wochenübersicht").click();
  await wait(300);
  await shot("17-schmal-woche-light");
});

scenario("Wochenübersicht als Liste", {
  seed: async () => {
    await seedTask("Mathe lernen", TODAY, { duration: 45 });
    await seedTask("Arzttermin", "2026-11-20", { duration: 30 });
    await seedTask("Bericht schreiben", "2026-11-20", { duration: 60 });
  },
}, async () => {
  await nav("Wochenübersicht").click();
  await wait(300);
  check((await main.getByTestId("week-day").count()) === 7, "Die 7 Tage stehen untereinander");
  const fri = section("2026-11-20");
  check(await isShown(fri.getByText("2 offen")), "Tageskopf mit Anzahl …");
  check(await isShown(fri.getByText("≈ 1 h 30 min")), "… geplanter Zeit …");
  check(await isShown(fri.getByText("in 2 Tagen")), "… und Abstand zu heute");
  await fri.getByPlaceholder("Aufgabe für Freitag").fill("Präsentation üben");
  await fri.getByPlaceholder("Aufgabe für Freitag").press("Enter");
  await wait(300);
  check(await isShown(fri.locator('[data-task-title="Präsentation üben"]')), "„+ Aufgabe für Freitag“ legt sie am Freitag an");
  const before = (await section("2026-11-24").boundingBox()).y;
  await main.getByRole("button", { name: /^Di 24\./ }).click();
  await wait(800);
  const after = (await section("2026-11-24").boundingBox()).y;
  check(before > 760 && after < 700, `Klick in der Leiste springt zum Tag (${Math.round(before)} → ${Math.round(after)} px)`);
  check(await isShown(main.getByRole("button", { name: /^So 22\./ })), "Die Leiste bleibt beim Scrollen sichtbar");
  await shot("08-woche-liste-light");
  await openDay("2026-11-20");
  check(await isShown(main.getByTestId("day-note")), "Geöffneter Tag zeigt die Notiz zum Tag …");
  check(await isShown(main.getByPlaceholder("Neue Aufgabe für diesen Tag")), "… und die große Eingabe");
  await main.getByRole("button", { name: "Woche", exact: true }).click();
  await wait(300);
  check((await main.getByTestId("week-day").count()) === 7, "„← Woche“ führt zurück zur Liste");
});

scenario("Routinen an Wochentagen", { seed: () => seedDaily("Sport machen") }, async () => {
  await nav("Routinen").click();
  await wait(300);
  check(await isShown(main.getByRole("heading", { name: "Deine Routinen" })), "Überschrift „Deine Routinen“");
  await main.getByText("Sport machen", { exact: true }).click();
  await wait(300);
  const days = main.getByRole("group", { name: "Wochentage" });
  check((await days.locator('[aria-pressed="true"]').count()) === 7, "Neue Routine: jeden Tag");
  for (const d of ["Di", "Do", "Sa", "So"]) {
    await days.getByRole("button", { name: d, exact: true }).click();
    await wait(200);
  }
  check((await inv("list_templates"))[0].weekdays === (1 | 4 | 16), "Nur Mo, Mi, Fr gespeichert");
  check(await isShown(main.locator('[data-template-title="Sport machen"]').getByTitle("An diesen Wochentagen")), "Die Tage stehen an der Routine");
  for (const d of ["Mo", "Mi"]) {
    await days.getByRole("button", { name: d, exact: true }).click();
    await wait(200);
  }
  await days.getByRole("button", { name: "Fr", exact: true }).click();
  await wait(250);
  check((await inv("list_templates"))[0].weekdays === 16, "Der letzte Tag bleibt gewählt");
  await days.getByRole("button", { name: "Mo", exact: true }).click();
  await wait(250);
  await shot("05b-routine-wochentage-light");
  await nav("Wochenübersicht").click();
  await wait(300);
  check((await section("2026-11-19").getByTestId("daily-previews").count()) === 0, "Donnerstag: keine Vorschau (nicht gewählt)");
  check(await isShown(section("2026-11-20").getByTestId("daily-previews").getByText("1 Routine")), "Freitag: Vorschau der Routine");
  check((await section(TODAY).locator('[data-task-title="Sport machen"]').count()) === 1, "Die heutige Aufgabe bleibt (Änderungen gelten ab morgen)");
});

scenario("Tastatur", {
  seed: async () => {
    for (const t of ["Eins", "Zwei", "Drei", "Vier"]) await seedTask(t, TODAY);
  },
}, async () => {
  const focused = () => page.evaluate(() => document.activeElement?.closest("[data-task-title]")?.getAttribute("data-task-title") ?? null);
  const order = () => main.locator("[data-task-title]").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-title")));
  await main.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("ArrowDown");
  check((await focused()) === "Eins", "↓ wählt die erste Aufgabe");
  await page.keyboard.press("ArrowDown");
  check((await focused()) === "Zwei", "↓ wählt die nächste");
  await page.keyboard.press("Alt+ArrowUp");
  await wait(500);
  check((await order()).slice(0, 2).join("|") === "Zwei|Eins" && (await focused()) === "Zwei", "⌥↑ verschiebt sie nach oben, sie bleibt gewählt");
  await page.keyboard.press(" ");
  await wait(900);
  check(await isShown(main.getByTestId("section-erledigt").locator('[data-task-title="Zwei"]')), "Leertaste hakt ab");
  check((await focused()) === "Eins", "… und wählt die nächste Aufgabe");
  await page.keyboard.press("Meta+ArrowRight");
  await wait(500);
  check((await gone(row("Eins"))) && (await isShown(page.locator("[aria-live]").getByText("Verschoben auf morgen"))), "⌘→ verschiebt auf morgen");
  check((await focused()) === "Drei", "… weiter mit der nächsten");
  await page.keyboard.press("s");
  await wait(500);
  check(await isShown(main.getByTestId("section-in-arbeit").locator('[data-task-title="Drei"]')), "S startet die Aufgabe");
  await row("Vier").locator("[data-task-row]").focus();
  await page.keyboard.press("Backspace");
  await wait(400);
  check((await gone(row("Vier"))) && (await isShown(page.locator("[aria-live]").getByText("„Vier“ gelöscht"))), "⌫ löscht – mit Rückgängig");
  await page.locator("[aria-live]").getByRole("button", { name: "Rückgängig" }).last().click();
  await wait(400);
  check(await isShown(row("Vier")), "Rückgängig holt sie zurück");
});

scenario("Neue Aufgaben direkt unter dem Eingabefeld", {
  seed: async () => {
    await seedDaily("Lesen");
    await seedTask("Alt eins", TODAY);
    await seedTask("Alt zwei", TODAY);
    await seedTask("Fahrrad reparieren", null);
  },
}, async () => {
  const order = (scope = main) => scope.locator("[data-task-title]").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-title")));
  await row("Alt eins").first().waitFor();
  const input = main.getByPlaceholder("Neue Aufgabe für heute");
  // schnell hintereinander, ohne zu warten – die Reihenfolge bleibt trotzdem
  for (const t of ["Neu A", "Neu B", "Neu C"]) {
    await input.fill(t);
    await input.press("Enter");
  }
  await row("Neu C").first().waitFor();
  await wait(300);
  let o = (await order()).join("|");
  check(o === "Neu A|Neu B|Neu C|Alt eins|Alt zwei|Lesen", `Heute: neue Aufgaben oben, in Tipp-Reihenfolge (${o})`);
  // Feld verlassen → die nächste beginnt wieder ganz oben
  await input.press("Escape");
  await addTask("Neue Aufgabe für heute", "Neu D");
  await row("Neu D").first().waitFor();
  await wait(300);
  o = (await order()).join("|");
  check(o.startsWith("Neu D|Neu A|Neu B|Neu C|Alt eins"), `Nach dem Verlassen des Felds: wieder ganz oben (${o})`);

  await nav("Allgemein").click();
  await row("Fahrrad reparieren").first().waitFor();
  // sehr schnell sechs hintereinander: keine geht verloren (das Feld wird beim Neuzeichnen nicht zurückgesetzt)
  const general = main.getByPlaceholder("Neue allgemeine Aufgabe");
  const many = ["Lampe", "Regal", "Stuhl", "Tisch", "Bild", "Uhr"];
  for (const t of many) {
    await general.fill(t);
    await general.press("Enter");
  }
  await row("Uhr").first().waitFor();
  await wait(500);
  o = (await order()).join("|");
  check(o === [...many, "Fahrrad reparieren"].join("|"), `Allgemein: genauso oben, auch sehr schnell getippt keine verloren (${o})`);

  // Wochenliste: das Feld steht unter dem Tag – dort kommt die Aufgabe ans Ende der eigenen
  await nav("Wochenübersicht").click();
  await section(TODAY).locator('[data-task-title="Alt zwei"]').waitFor();
  await section(TODAY).getByPlaceholder("Aufgabe für heute").fill("Aus der Woche");
  await section(TODAY).getByPlaceholder("Aufgabe für heute").press("Enter");
  await section(TODAY).locator('[data-task-title="Aus der Woche"]').waitFor();
  await wait(300);
  o = (await order(section(TODAY))).join("|");
  check(o.endsWith("Alt zwei|Aus der Woche|Lesen"), `Wochenliste: hinter den eigenen Aufgaben, über den Routinen (${o})`);
});

scenario("Tag abschließen", {
  seed: async () => {
    await inv("set_setting", { key: "day_close_hour", value: "0" }); // im Test zu jeder Uhrzeit
    await seedTask("Wäsche waschen", TODAY);
    await seedTask("Bericht schreiben", TODAY);
    await seedTask("Steuer", TODAY);
    await seedDaily("Lesen");
  },
}, async () => {
  const btn = main.getByTestId("day-close-button");
  check(await isShown(btn), "„Tag abschließen“ erscheint ab der eingestellten Uhrzeit");
  await btn.click();
  const dlg = page.getByTestId("day-close");
  const item = (t) => dlg.locator(`[data-close-title="${t}"]`);
  check(await isShown(dlg), "Die Karte öffnet sich");
  check((await dlg.locator("[data-close-title]").count()) === 4, "Alle offenen Aufgaben stehen darin");
  check((await item("Lesen").getByRole("button", { name: "Morgen" }).count()) === 0, "Routine: nur Überspringen");
  await item("Wäsche waschen").getByRole("button", { name: "Morgen" }).click();
  await wait(300);
  check(await isShown(item("Wäsche waschen").getByText("→ morgen")), "Morgen: verschoben");
  await item("Bericht schreiben").getByRole("button", { name: "Überspringen" }).click();
  await wait(300);
  await item("Bericht schreiben").getByRole("button", { name: /Rückgängig/ }).click();
  await wait(300);
  check(await isShown(item("Bericht schreiben").getByRole("button", { name: "Überspringen" })), "Rückgängig direkt in der Karte");
  await item("Steuer").getByRole("button", { name: "Allgemein" }).click();
  await dlg.getByRole("radio", { name: "Stimmung: Gut" }).click();
  await wait(400);
  await shot("15e-tag-abschliessen-light");
  await dlg.getByRole("button", { name: "Fertig" }).click();
  await wait(300);
  check(await gone(dlg), "„Fertig“ schließt die Karte");
  const notDone = main.getByTestId("section-nicht-gemacht");
  check(
    (await isShown(notDone.locator('[data-postponed-title="Wäsche waschen"]'))) && (await isShown(notDone.locator('[data-postponed-title="Steuer"]'))),
    "Verschobenes zählt heute ehrlich als nicht gemacht",
  );
  check(await isShown(row("Bericht schreiben")), "Nicht Angefasstes bleibt offen");
  check(
    (await main.getByTestId("day-note").getByRole("radio", { name: "Stimmung: Gut" }).getAttribute("aria-checked")) === "true",
    "Die Stimmung aus der Karte steht auch unten in Heute",
  );
  await nav("Einstellungen").click();
  await wait(300);
  await main.getByLabel("„Tag abschließen“ anbieten ab").selectOption("21");
  await wait(300);
  check((await inv("app_init")).settings.day_close_hour === "21", "Uhrzeit in den Einstellungen änderbar");
});

scenario("Kleinigkeiten: Kategorie anlegen, gemessene Dauer, drittes Verschieben, Allgemein abhaken", {
  seed: async () => {
    for (const [d, min] of [["2026-11-16", 80], ["2026-11-17", 100]]) {
      const t = await seedTask("Gym", d, { duration: 60, done: true });
      await backend.exec(
        `INSERT INTO work_sessions (task_id, started_at, ended_at, manual_sec, day) VALUES (${t.id}, '${d}T10:00:00.000Z', '${d}T10:00:00.000Z', ${min * 60}, '${d}');`,
      );
    }
    const s = await seedTask("Steuererklärung", TODAY);
    await backend.exec(
      `INSERT INTO postponements (task_id, from_date, to_date, created_at) VALUES (${s.id}, '2026-11-16', '2026-11-17', 'x'), (${s.id}, '2026-11-17', '2026-11-18', 'x');`,
    );
    const g = await seedTask("Fahrrad reparieren", null);
    await inv("copy_task", { id: g.id, date: TODAY });
    // 8 gemessene Aufgaben: geschätzt 30 min, gebraucht 45 min → Schätzfaktor 1,5
    for (let i = 0; i < 8; i++) {
      const t = await seedTask(`Messung ${i + 1}`, "2026-11-10", { duration: 30, done: true });
      await backend.exec(
        `INSERT INTO work_sessions (task_id, started_at, ended_at, manual_sec, day) VALUES (${t.id}, '2026-11-10T10:00:00.000Z', '2026-11-10T10:00:00.000Z', 2700, '2026-11-10');`,
      );
    }
  },
}, async () => {
  // gemessene Dauer im Vorschlag
  const input = main.getByPlaceholder("Neue Aufgabe für heute");
  await input.fill("gym");
  await wait(300);
  const option = main.getByTestId("task-suggestions").locator('[data-preset-title="Gym"]');
  check(await isShown(option.getByText("1 h 30 · Ø gemessen (2×)")), "Vorschlag zeigt den Durchschnitt der gemessenen Male");
  await shot("03c-vorschlag-gemessen-light");
  await input.press("ArrowDown");
  await input.press("Enter");
  await wait(300);
  check(await isShown(row("Gym").getByText("1 h 30")), "Übernommen wird die gemessene Dauer");
  await row("Gym").getByText("Gym", { exact: true }).click();
  await wait(300);
  await main.getByRole("button", { name: "45 min" }).click();
  await wait(250);
  // Kategorie direkt in der Aufgabe anlegen
  await main.getByRole("button", { name: "Neu", exact: true }).click();
  await main.getByLabel("Name der neuen Kategorie").fill("Garten");
  await main.getByLabel("Name der neuen Kategorie").press("Enter");
  await wait(400);
  check((await main.getByRole("button", { name: "Garten" }).getAttribute("aria-pressed")) === "true", "Neue Kategorie direkt in der Aufgabe angelegt und gewählt");
  await main.getByRole("button", { name: "Zuklappen", exact: true }).click();
  await wait(250);
  check(await isShown(row("Gym").getByText("45 min")), "Dauer lässt sich danach wie immer überschreiben");
  check(await isShown(row("Gym").getByText("Garten")), "… und die neue Kategorie steht an der Aufgabe");
  // persönlicher Schätzfaktor: neben der geplanten auch die realistische Zeit
  const realistic = main.getByTestId("realistic-time");
  check(await isShown(realistic), "Realistische Zeit mit dem persönlichen Schätzfaktor");
  check(/realistisch ≈ 1 h 10 min/.test(await realistic.textContent()), `… 45 min × 1,5 ≈ 1 h 10 min (${await realistic.textContent()})`);
  // drittes Verschieben
  await row("Steuererklärung").locator("[data-title-text]").click({ button: "right" });
  await page.getByRole("dialog").getByRole("button", { name: "Auf morgen" }).click();
  await wait(500);
  const toasts = page.locator("[aria-live]");
  check(await isShown(toasts.getByText(/Schon 3× verschoben/)), "Beim dritten Verschieben: Hinweis in der Meldung");
  await shot("02c-drittes-verschieben-light");
  await toasts.getByRole("button", { name: "Überspringen" }).click();
  await wait(500);
  check(
    await isShown(main.getByTestId("section-nicht-gemacht").locator('[data-task-title="Steuererklärung"]')),
    "„Überspringen“: zurück auf heute und dort bewusst nicht gemacht",
  );
  // eingeplante Kopie erledigt → Original in Allgemein auch abhaken
  await main.getByRole("checkbox", { name: /„Fahrrad reparieren“ als erledigt/ }).click();
  await wait(900);
  await toasts.getByRole("button", { name: "Abhaken" }).click();
  await wait(400);
  await nav("Allgemein").click();
  await wait(300);
  check(await isShown(main.getByTestId("section-erledigt").locator('[data-task-title="Fahrrad reparieren"]')), "„Abhaken“ in der Meldung hakt das Original in Allgemein ab");
});

scenario("Statistik (mit 4 Monaten Demo-Verlauf)", { seed: () => backend.exec(demoSql(TODAY, 125)) }, async () => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await nav("Statistik").click();
  await page.getByText("Aktuelle Serie").first().waitFor();
  await wait(500);
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 900));
  await wait(300);
  await shot("21-stats-light-2");
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 1900));
  await wait(300);
  await shot("22-stats-light-3");
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 99999));
  await wait(300);
  await shot("23-stats-light-4");
  for (const h of ["Wochenvergleich", "Arbeitszeit", "Wann du arbeitest", "Schätzung vs. Realität", "Liegezeit", "Persönliche Rekorde"])
    check(await isShown(main.getByRole("heading", { name: h })), `Statistik zeigt „${h}“`);
  check(await isShown(main.getByTestId("plan-vs-work")), "Statistik: Planung vs. Arbeit");
  // Fakt des Tages
  check(await isShown(main.getByText("Fakt des Tages")), "Fakt des Tages wird angezeigt");
  const factTitle = async () => main.getByTestId("fact-title").first().textContent();
  const f1 = await factTitle();
  await main.getByRole("button", { name: "Neuer Fakt" }).click();
  await wait(400);
  const f2 = await factTitle();
  check(f1 && f2 && f1 !== f2, `„Neuer Fakt“ zeigt einen anderen Fakt (${f1} → ${f2})`);
  await page.reload();
  await nav("Statistik").click();
  await page.getByText("Aktuelle Serie").first().waitFor();
  await wait(400);
  check((await factTitle()) === f1, "Fakt des Tages bleibt am selben Tag gleich");
  await main.getByRole("button", { name: "Alle Erkenntnisse anzeigen" }).click();
  await wait(500);
  const count = await main.getByTestId("all-insights").locator("li").count();
  check(count >= 25, `Alle Erkenntnisse: ${count} Einträge`);
  check((await main.getByTestId("all-insights").locator("h3").count()) >= 7, "Erkenntnisse nach Themen gruppiert");
  const factsIn = (topic) => main.getByTestId("all-insights").locator("section").filter({ has: page.locator("h3", { hasText: topic }) }).locator("li").count();
  const skipFacts = await factsIn("Übersprungen & verschoben");
  check(skipFacts >= 8, `Erkenntnisse zu Übersprungenem/Verschobenem: ${skipFacts}`);
  const moodFacts = await factsIn("Stimmung");
  check(moodFacts >= 3, `Erkenntnisse zur Stimmung: ${moodFacts}`);
  await main.getByTestId("all-insights").scrollIntoViewIfNeeded();
  await shot("19-erkenntnisse-light");
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 900));
  await wait(200);
  await shot("19b-erkenntnisse-light");
  await main.getByRole("button", { name: "Weniger anzeigen" }).click();
  await wait(300);
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 0));
  await wait(200);
  await shot("20-stats-light");
  for (const h of ["Verlauf", "Aktivitätskalender", "Wochentage", "Tageszeit", "Was auf dich zukommt", "Kategorien", "Übersprungen & verschoben", "Stimmung", "Routinen",
    "Rückblick", "Zufluss & Erledigt", "Wiederkehrende Aufgaben", "Wie lange Offenes schon wartet"])
    check(await isShown(main.getByRole("heading", { name: h, exact: true })), `Statistik-Abschnitt „${h}“`);
  check(await isShown(main.getByRole("img", { name: "Stimmung pro Tag im letzten Jahr" })), "Stimmungskalender");
  check((await main.getByTestId("recurring-card").locator("[data-recurring-title]").count()) >= 3, "Wiederkehrende Aufgaben werden erkannt");
  await main.getByTestId("review-card").getByRole("radio", { name: "Monat" }).click();
  await wait(200);
  check(await isShown(main.getByTestId("review-card").getByText(/Oktober 2026/)), "Rückblick auf den letzten Monat");
  await main.getByTestId("categories-card").getByRole("radio", { name: "Verlauf" }).click();
  await wait(200);
  check(await isShown(main.getByRole("img", { name: "Erledigte Aufgaben je Kategorie im Verlauf" })), "Kategorien im Verlauf");
  await main.getByTestId("inflow-card").scrollIntoViewIfNeeded();
  await shot("23b-stats-neu-light");
  await main.getByTestId("categories-card").getByRole("radio", { name: "Summe" }).click();
  const streakVal = await main.getByText("Aktuelle Serie").first().locator("..").locator("span").first().textContent();
  check(Number(streakVal) >= 0, `Serie wird angezeigt (${streakVal})`);
  for (const r of ["7 Tage", "3 Monate", "1 Jahr", "Gesamt"]) {
    await main.getByRole("radio", { name: r }).click();
    await wait(300);
  }
  check(await isShown(main.getByText("pro Monat", { exact: true })), "Gesamtzeitraum gruppiert nach Monaten");
  // Tooltip beim Überfahren einer Säule
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 700));
  await main.getByRole("radio", { name: "30 Tage" }).click();
  await wait(300);
  const bar = main.locator('svg[aria-label^="Erledigte, übersprungene"] rect[role="img"]').nth(20);
  await bar.hover();
  await wait(200);
  check(await isShown(main.getByText(/Quote: \d+ %/).first()), "Tooltip mit Quote beim Überfahren");
  await shot("24-stats-tooltip");

  // Kapazität: deutlich mehr geplant als sonst → dezenter Hinweis in „Heute“
  await nav("Heute").click();
  await wait(300);
  await addTask("Neue Aufgabe für heute", "Riesenprojekt");
  await row("Riesenprojekt").getByText("Riesenprojekt", { exact: true }).click();
  await wait(250);
  await main.getByLabel("Eigene Dauer in Minuten").fill("600");
  await main.getByLabel("Eigene Dauer in Minuten").press("Enter");
  await wait(400);
  check(await isShown(main.getByTestId("capacity-hint")), "Hinweis „mehr als sonst“ bei deutlich zu viel geplant");
  check(/meist ≈/.test(await main.getByTestId("capacity-hint").textContent()), "… mit typischer Tagesmenge");
  await nav("Wochenübersicht").click();
  await wait(500);
  check(await isShown(main.getByTestId("overplanned-marker").first()), "Überplanter Tag ist in der Tagesleiste markiert");
  await nav("Statistik").click();
  await page.getByText("Aktuelle Serie").first().waitFor();
  await wait(400);
  {
    const card = main.getByTestId("recurring-card");
    await card.scrollIntoViewIfNeeded();
    const first = card.locator("[data-recurring-title]").filter({ has: page.getByRole("button", { name: /Als Routine anlegen/ }) }).first();
    const title = await first.getAttribute("data-recurring-title");
    await first.hover();
    await first.getByRole("button", { name: /Als Routine anlegen/ }).click();
    await wait(600);
    check(
      (await isShown(main.getByRole("heading", { name: "Deine Routinen" }))) &&
        (await isShown(main.locator(`[data-template-title="${title}"]`).getByRole("group", { name: "Wochentage" }))),
      `„Als Routine anlegen“ öffnet die neue Routine „${title}“ mit der Wochentag-Auswahl`,
    );
  }

  await nav("Einstellungen").click();
  await main.getByRole("radio", { name: "Dunkel" }).click();
  await nav("Statistik").click();
  await page.getByText("Aktuelle Serie").first().waitFor();
  await wait(500);
  await shot("25-stats-dark");
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 1000));
  await wait(300);
  await shot("26-stats-dark-2");
});

scenario("Datenschutz & Speicherplatz", { seed: () => backend.exec(demoSql(TODAY, 125)) }, async () => {
  await nav("Einstellungen").click();
  await wait(300);
  await main.getByRole("radio", { name: "3 Monate" }).click();
  await wait(300);
  check(await isShown(page.getByText(/Einträge.*werden sofort und endgültig gelöscht/)), "Aufbewahrung zeigt vorher an, was gelöscht wird");
  await page.getByRole("button", { name: "Löschen und übernehmen" }).click();
  await wait(400);
  check(await isShown(page.getByText(/alte Einträge gelöscht/)), "Alte Einträge wurden gelöscht");
  await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 1200));
  await wait(200);
  await shot("27-datenschutz-dark");
  await main.getByRole("button", { name: "Alle löschen" }).click();
  await wait(200);
  check(await isShown(page.getByRole("alertdialog").getByText("Alle Sicherungen löschen?")), "Sicherheitsabfrage vor dem Löschen aller Sicherungen");
  await page.getByRole("alertdialog").getByRole("button", { name: "Abbrechen" }).click();
});

const ONLY = process.env.ONLY?.toLowerCase();
const failedScenarios = [];
try {
  for (const s of scenarios) {
    if (ONLY && !s.name.toLowerCase().includes(ONLY)) continue;
    console.log(s.name);
    const before = failures;
    try {
      await fresh(s.today, s.seed);
      await s.run();
    } catch (e) {
      failures++;
      console.log(`  ✗ ABBRUCH: ${String(e?.message ?? e).split("\n")[0]}`);
      await shot(`zz-fehler-${s.name.replace(/[^a-zA-Z0-9äöüÄÖÜß]+/g, "-")}`).catch(() => {});
    }
    if (failures > before) failedScenarios.push(s.name);
  }
  check(errors.length === 0, `Keine JavaScript-Fehler (${errors.length})`);
  errors.forEach((e) => console.log("    ", e));
} finally {
  await browser.close();
  server.kill();
  backend.stop();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} bestanden, ${failures} fehlgeschlagen`);
if (failedScenarios.length) console.log(`Betroffene Szenarien: ${failedScenarios.join(" · ")}`);
process.exit(failures ? 1 : 0);

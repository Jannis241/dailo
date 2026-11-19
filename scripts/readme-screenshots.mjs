// Erzeugt die Screenshots für das README aus Demo-Daten (nie aus echten Daten).
//   npm run build && node scripts/readme-screenshots.mjs
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { webkit } from "playwright";

const PORT = 4183;
const OUT = new URL("../docs/screenshots/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
  stdio: "pipe",
  cwd: new URL("..", import.meta.url).pathname,
});
await new Promise((r) => {
  server.stdout.on("data", (d) => String(d).includes(String(PORT)) && r());
  setTimeout(r, 5000);
});

const browser = await webkit.launch();
try {
  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 780 }, deviceScaleFactor: 2, colorScheme: scheme });
    await ctx.addInitScript(() => (window.__DAILO_TODAY__ = "2026-11-18"));
    const page = await ctx.newPage();
    const main = page.locator("main");
    const nav = (l) => page.getByRole("navigation").getByRole("button", { name: l });
    const shot = async (name) => {
      await page.mouse.move(5, 770);
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${OUT}${name}-${scheme}.png` });
    };

    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      localStorage.clear();
      window.__dailoReset?.();
      window.__dailoSeedDemo?.(125);
    });
    await page.reload();
    await page.getByRole("heading", { name: "18. November" }).waitFor();

    // Heute mit ein paar Aufgaben
    const add = async (t) => {
      const i = main.getByPlaceholder("Neue Aufgabe für heute");
      await i.fill(t);
      await i.press("Enter");
      await page.waitForTimeout(120);
    };
    for (const t of ["Mathe lernen", "Präsentation vorbereiten", "Wäsche waschen", "Mails beantworten"]) await add(t);
    await main.locator('[data-task-title="Mathe lernen"]').getByText("Mathe lernen", { exact: true }).click();
    await page.waitForTimeout(250);
    await main.getByLabel("Notizen").fill("Besonders auf die quadratischen Funktionen achten.");
    for (const s of ["Kapitel 4 wiederholen", "Aufgaben 1–10 bearbeiten", "Alte Klausur durchgehen"]) {
      await main.getByPlaceholder("Unteraufgabe hinzufügen").fill(s);
      await main.getByPlaceholder("Unteraufgabe hinzufügen").press("Enter");
      await page.waitForTimeout(80);
    }
    await main.getByRole("checkbox", { name: "„Kapitel 4 wiederholen“ erledigt" }).click();
    await main.getByRole("radio", { name: "Schwierigkeit 7" }).click();
    await main.getByRole("button", { name: "1 h", exact: true }).click();
    await main.getByRole("button", { name: "Schule" }).click();
    await page.waitForTimeout(250);
    await main.getByRole("button", { name: "Zuklappen", exact: true }).click();
    await page.waitForTimeout(300);
    await main.getByRole("checkbox", { name: /„Supplemente nehmen“ als erledigt/ }).click();
    await main.getByRole("checkbox", { name: /„Mails beantworten“ als erledigt/ }).click();
    await page.waitForTimeout(900);
    // „In Arbeit“: seit 25 Minuten an der Präsentation
    await main.locator('[data-task-title="Präsentation vorbereiten"]').hover();
    await main.getByRole("button", { name: "An „Präsentation vorbereiten“ arbeiten" }).click();
    await page.evaluate(() => window.__dailoBackdateWork?.(25 * 60 + 12));
    await page.reload();
    await page.getByRole("heading", { name: "18. November" }).waitFor();
    await page.waitForTimeout(700);
    await shot("heute");

    await main.locator('[data-task-title="Mathe lernen"]').getByText("Mathe lernen", { exact: true }).click();
    await page.waitForTimeout(400);
    await shot("aufgabe");
    await main.getByRole("button", { name: "Zuklappen", exact: true }).click();

    await nav("Wochenübersicht").click();
    await page.waitForTimeout(300);
    await main.getByRole("button", { name: /^Fr 20\./ }).click();
    await page.waitForTimeout(400);
    await shot("woche");

    await nav("Statistik").click();
    await page.getByText("Aktuelle Serie").first().waitFor();
    await page.waitForTimeout(600);
    await shot("statistik");
    await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 1080));
    await page.waitForTimeout(400);
    await shot("diagramme");
    await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 0));
    await main.getByRole("button", { name: "Alle Erkenntnisse anzeigen" }).click();
    await page.waitForTimeout(500);
    await page.locator("#main-scroll").evaluate((el) => el.scrollTo(0, 190));
    await page.waitForTimeout(300);
    await shot("erkenntnisse");
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log("Screenshots gespeichert in docs/screenshots/");

// Rendert assets/icon.svg als 1024×1024-PNG (für `tauri icon`).
import { readFileSync } from "node:fs";
import { webkit } from "playwright";
const svg = readFileSync(new URL("../assets/icon.svg", import.meta.url), "utf8");
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await p.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
await p.locator("svg").screenshot({ path: new URL("../assets/icon.png", import.meta.url).pathname, omitBackground: true });
await b.close();

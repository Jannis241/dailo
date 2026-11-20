/**
 * Prüft, dass jeder Aufruf in api.ts zu einem Rust-Befehl passt:
 * gleicher Name, gleiche Parameter (Tauri wandelt snake_case → camelCase)
 * und dass jeder Befehl in lib.rs registriert ist.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function rustCommands() {
  const src = read("src-tauri/src/commands.rs");
  const out = new Map<string, string[]>();
  // auch generische Befehle wie `app_init<R: Runtime>(…)`
  const re = /#\[tauri::command\]\s*pub fn (\w+)\s*(?:<[^>]*>)?\s*\(([\s\S]*?)\)\s*->/g;
  for (const m of src.matchAll(re)) {
    const params = m[2]
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => p.split(":")[0].trim())
      .filter((n) => n !== "state" && n !== "app")
      .map(camel);
    out.set(m[1], params.sort());
  }
  return out;
}

function frontendCalls() {
  const src = read("src/lib/api.ts");
  const out = new Map<string, string[]>();
  const re = /call<[^>]*>\("(\w+)"(?:,\s*\{([^}]*)\})?\)/g;
  for (const m of src.matchAll(re)) {
    const keys = (m[2] ?? "").split(",").map((k) => k.trim().split(":")[0].trim()).filter(Boolean);
    out.set(m[1], keys.sort());
  }
  return out;
}

describe("Schnittstelle Oberfläche ↔ Rust", () => {
  const rust = rustCommands();
  const ui = frontendCalls();

  it("findet alle Befehle", () => {
    expect(rust.size).toBeGreaterThan(40);
    expect(ui.size).toBe(rust.size);
  });

  it("jeder Aufruf hat einen passenden Rust-Befehl mit identischen Parametern", () => {
    for (const [cmd, keys] of ui) {
      expect(rust.has(cmd), `Rust-Befehl fehlt: ${cmd}`).toBe(true);
      expect(keys, `Parameter von ${cmd}`).toEqual(rust.get(cmd));
    }
  });

  it("jeder Befehl ist registriert", () => {
    const lib = read("src-tauri/src/lib.rs");
    for (const cmd of rust.keys()) expect(lib, `nicht registriert: ${cmd}`).toContain(`commands::${cmd},`);
  });

  it("App und Test-Server verwenden dieselbe Befehlsliste", () => {
    const lib = read("src-tauri/src/lib.rs");
    const server = read("src-tauri/examples/test_server.rs");
    expect(lib).toMatch(/\.invoke_handler\(invoke_handler\(\)\)/);
    expect(server).toMatch(/\.invoke_handler\(dailo_lib::invoke_handler\(\)\)/);
  });
});

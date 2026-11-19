import { describe, expect, it } from "vitest";
import { matchPresets, normalizeTitle, presetCategory } from "./presets";
import type { TaskPreset } from "./types";

const p = (title: string, extra: Partial<TaskPreset> = {}): TaskPreset => ({
  title, categoryId: null, difficulty: null, durationMin: 30, date: "2026-11-16", uses: 1, ...extra,
});

describe("Vorschläge beim Anlegen", () => {
  const presets = [p("Gymnastik"), p("Einkaufen"), p("Gym"), p("Übung"), p("Großeltern anrufen")];

  it("findet Titel, die mit dem Getippten beginnen – Groß/klein egal", () => {
    expect(matchPresets(presets, "gy").map((x) => x.title)).toEqual(["Gymnastik", "Gym"]);
    expect(matchPresets(presets, "  GROSS").map((x) => x.title)).toEqual([]);
    expect(matchPresets(presets, "groß").map((x) => x.title)).toEqual(["Großeltern anrufen"]);
    expect(matchPresets(presets, "üb").map((x) => x.title)).toEqual(["Übung"]);
  });

  it("enthält-Treffer zählen nicht", () => {
    expect(matchPresets(presets, "kauf")).toEqual([]);
  });

  it("ein exakt gleicher Titel steht oben", () => {
    expect(matchPresets(presets, "gym ").map((x) => x.title)).toEqual(["Gym", "Gymnastik"]);
  });

  it("leere Eingabe zeigt nichts, die Anzahl ist begrenzt", () => {
    expect(matchPresets(presets, "   ")).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => p(`Lesen ${i}`));
    expect(matchPresets(many, "lesen")).toHaveLength(5);
  });

  it("normalisiert Leerzeichen am Rand und Großbuchstaben", () => {
    expect(normalizeTitle("  Gym ")).toBe("gym");
    expect(normalizeTitle("ÜBUNG")).toBe("übung");
  });

  it("Kategorie: die des Vorschlags, sonst die im Feld gewählte", () => {
    expect(presetCategory(p("Gym", { categoryId: 3 }), 1)).toBe(3);
    expect(presetCategory(p("Gym"), 1)).toBe(1);
    expect(presetCategory(p("Gym"), null)).toBe(null);
  });
});

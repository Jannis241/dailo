/**
 * Vorschläge beim Anlegen: frühere Aufgaben mit gleichem Namen, deren Dauer,
 * Kategorie und Schwierigkeit übernommen werden können.
 */
import type { TaskPreset } from "./types";

/** Groß-/Kleinschreibung und Leerzeichen am Rand spielen keine Rolle. */
export const normalizeTitle = (t: string) => t.trim().toLowerCase();

/** Höchstens so viele Vorschläge stehen unter dem Eingabefeld. */
export const MAX_SUGGESTIONS = 5;

/**
 * Passende Vorschläge zum Getippten: Titel, die damit beginnen. Ein exakt
 * gleicher Titel steht immer oben, sonst bleibt die Reihenfolge erhalten
 * (zuletzt verwendet zuerst).
 */
export function matchPresets(presets: TaskPreset[], query: string, limit = MAX_SUGGESTIONS): TaskPreset[] {
  const q = normalizeTitle(query);
  if (!q) return [];
  const hits = presets.filter((p) => normalizeTitle(p.title).startsWith(q));
  const exact = hits.findIndex((p) => normalizeTitle(p.title) === q);
  if (exact > 0) hits.unshift(...hits.splice(exact, 1));
  return hits.slice(0, limit);
}

/**
 * Kategorie für die neue Aufgabe: die des Vorschlags – hatte die frühere
 * Aufgabe keine, bleibt die im Eingabefeld gewählte.
 */
export const presetCategory = (preset: TaskPreset, chosen: number | null) => preset.categoryId ?? chosen;

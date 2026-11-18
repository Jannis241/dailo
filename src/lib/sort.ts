import type { Category, SortMode, Task } from "./types";

export const SORT_OPTIONS: { key: SortMode; label: string; short: string }[] = [
  { key: "manual", label: "Manuell (eigene Reihenfolge)", short: "Manuell" },
  { key: "duration_asc", label: "Kürzeste zuerst", short: "Kürzeste zuerst" },
  { key: "duration_desc", label: "Längste zuerst", short: "Längste zuerst" },
  { key: "difficulty_asc", label: "Leichteste zuerst", short: "Leichteste zuerst" },
  { key: "difficulty_desc", label: "Schwerste zuerst", short: "Schwerste zuerst" },
  { key: "category", label: "Nach Kategorie", short: "Kategorie" },
];

/**
 * Sortiert eine Aufgabenliste für die Anzeige. Aufgaben ohne Wert stehen immer
 * am Ende; bei Gleichstand gilt die eigene (manuelle) Reihenfolge.
 */
export function sortTasks(tasks: Task[], mode: SortMode, categories: Category[]): Task[] {
  if (mode === "manual") return tasks;
  const catPos = new Map(categories.map((c) => [c.id, c.position]));
  const key = (t: Task): number | null => {
    switch (mode) {
      case "duration_asc":
      case "duration_desc":
        return t.durationMin;
      case "difficulty_asc":
      case "difficulty_desc":
        return t.difficulty;
      case "category":
        return t.categoryId !== null ? (catPos.get(t.categoryId) ?? null) : null;
    }
  };
  const dir = mode.endsWith("_desc") ? -1 : 1;
  return tasks
    .map((t, i) => ({ t, i, k: key(t) }))
    .sort((a, b) => {
      if (a.k === null && b.k === null) return a.i - b.i;
      if (a.k === null) return 1;
      if (b.k === null) return -1;
      return (a.k - b.k) * dir || a.i - b.i;
    })
    .map((x) => x.t);
}

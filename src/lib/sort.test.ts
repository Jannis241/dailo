import { describe, expect, it } from "vitest";
import { sortTasks } from "./sort";
import type { Category, Task } from "./types";

const task = (id: number, p: Partial<Task> = {}): Task => ({
  id, title: `T${id}`, notes: "", categoryId: null, date: "2026-11-18", done: false, position: id, kind: "manual",
  templateId: null, sourceTaskId: null, subtasks: [], plannedDates: [], difficulty: null, durationMin: null, ...p,
});
const cats: Category[] = [
  { id: 10, name: "B", color: "blue", position: 1 },
  { id: 11, name: "A", color: "red", position: 0 },
];
const list = [
  task(1, { durationMin: 60, difficulty: 3, categoryId: 10 }),
  task(2),
  task(3, { durationMin: 15, difficulty: 9, categoryId: 11 }),
  task(4, { durationMin: 60, difficulty: 3 }),
];
const ids = (t: Task[]) => t.map((x) => x.id);

describe("Sortierung", () => {
  it("manuell lässt die Reihenfolge unverändert", () => expect(ids(sortTasks(list, "manual", cats))).toEqual([1, 2, 3, 4]));
  it("Dauer in beide Richtungen, ohne Wert am Ende, Gleichstand stabil", () => {
    expect(ids(sortTasks(list, "duration_asc", cats))).toEqual([3, 1, 4, 2]);
    expect(ids(sortTasks(list, "duration_desc", cats))).toEqual([1, 4, 3, 2]);
  });
  it("Schwierigkeit in beide Richtungen", () => {
    expect(ids(sortTasks(list, "difficulty_asc", cats))).toEqual([1, 4, 3, 2]);
    expect(ids(sortTasks(list, "difficulty_desc", cats))).toEqual([3, 1, 4, 2]);
  });
  it("Kategorie nach Kategorie-Reihenfolge", () => expect(ids(sortTasks(list, "category", cats))).toEqual([3, 1, 2, 4]));
});

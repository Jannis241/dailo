/** „Übersprungen“: bewusst nicht gemacht. Gründe sind freiwillig. */
import type { SkipReason, Task } from "./types";

export const SKIP_REASONS: { key: SkipReason; label: string }[] = [
  { key: "time", label: "Keine Zeit" },
  { key: "obsolete", label: "Nicht mehr nötig" },
  { key: "motivation", label: "Keine Lust" },
  { key: "other", label: "Anderes" },
];

export const reasonLabel = (r: SkipReason | null | undefined) => SKIP_REASONS.find((x) => x.key === r)?.label ?? null;

/**
 * Überspringen geht nur bei offenen Tagesaufgaben von heute oder früher –
 * nicht bei allgemeinen Aufgaben und nicht bei zukünftigen Tagen.
 */
export const canSkip = (task: Task, today: string) => !task.done && !task.skipped && task.date !== null && task.date <= today;

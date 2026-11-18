/** Stimmung eines Tages – freiwillig, 5 Stufen. */
export const MOODS = [
  { value: 1, emoji: "😞", label: "Schlecht" },
  { value: 2, emoji: "🙁", label: "Eher schlecht" },
  { value: 3, emoji: "😐", label: "Okay" },
  { value: 4, emoji: "🙂", label: "Gut" },
  { value: 5, emoji: "😄", label: "Sehr gut" },
] as const;

export const moodOf = (v: number | null | undefined) => MOODS.find((m) => m.value === v) ?? null;

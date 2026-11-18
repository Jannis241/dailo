import type { Accent } from "./types";

/** Kategorie-Farben: je ein ruhiger Ton für Hell und Dunkel. */
export const CATEGORY_COLORS: Record<string, { label: string; light: string; dark: string }> = {
  red: { label: "Rot", light: "#d9534f", dark: "#f07b77" },
  orange: { label: "Orange", light: "#e07b39", dark: "#f29a5e" },
  amber: { label: "Gelb", light: "#c9940a", dark: "#e8b73e" },
  green: { label: "Grün", light: "#3f9d5c", dark: "#62c283" },
  teal: { label: "Petrol", light: "#14918a", dark: "#3cc0b5" },
  sky: { label: "Himmelblau", light: "#2b93c9", dark: "#5cb8e6" },
  blue: { label: "Blau", light: "#3b6fd8", dark: "#6e98f0" },
  indigo: { label: "Indigo", light: "#5a5fcf", dark: "#8a8ef0" },
  violet: { label: "Violett", light: "#8a55d4", dark: "#b18af0" },
  pink: { label: "Pink", light: "#d34f93", dark: "#ef7fb6" },
  slate: { label: "Grau", light: "#6b7280", dark: "#9aa1ad" },
};

export const COLOR_KEYS = Object.keys(CATEGORY_COLORS);

/** CSS-Wert, der automatisch zwischen Hell/Dunkel wechselt. */
export function categoryColor(key: string | undefined): string {
  return `var(--cat-${key && CATEGORY_COLORS[key] ? key : "slate"})`;
}

export function installCategoryColorVars() {
  const light = Object.entries(CATEGORY_COLORS).map(([k, v]) => `--cat-${k}: ${v.light};`).join("");
  const dark = Object.entries(CATEGORY_COLORS).map(([k, v]) => `--cat-${k}: ${v.dark};`).join("");
  const style = document.createElement("style");
  style.textContent = `:root{${light}} .dark{${dark}}`;
  document.head.appendChild(style);
}

export const ACCENTS: { key: Accent; label: string; swatch: string }[] = [
  { key: "violet", label: "Violett", swatch: "#6c5ce7" },
  { key: "blue", label: "Blau", swatch: "#2f6fed" },
  { key: "teal", label: "Petrol", swatch: "#0f9488" },
  { key: "rose", label: "Rosé", swatch: "#e0445f" },
  { key: "amber", label: "Bernstein", swatch: "#d97a0b" },
  { key: "graphite", label: "Graphit", swatch: "#4a4a52" },
];

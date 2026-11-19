/** „In Arbeit“ & Zeitmessung: Formatierung und Live-Zeit. */
import { useEffect, useState } from "react";
import type { Task } from "./types";

/** Aktuelle Zeit, die sich im angegebenen Takt aktualisiert (nur solange `active`). */
export function useNow(active: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
  return now;
}

/** Gearbeitete Sekunden inkl. der gerade laufenden Sitzung. */
export function liveSeconds(task: Pick<Task, "workedSec" | "runningSince">, now: number): number {
  const running = task.runningSince ? Math.max(0, Math.round((now - Date.parse(task.runningSince)) / 1000)) : 0;
  return Math.max(0, task.workedSec + running);
}

/** Stoppuhr-Anzeige: „4:05“ bzw. „1:04:05“. */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}

/** Dauer lesbar: „45 min“, „1 h 20 min“, „unter 1 min“. */
export function formatWorked(sec: number): string {
  const min = Math.round(sec / 60);
  if (sec > 0 && min === 0) return "unter 1 min";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Ab wann eine laufende Zeit als „vielleicht vergessen“ gilt. */
export const FORGOTTEN_AFTER_SEC = 3 * 3600;

/** Lokales Datum (YYYY-MM-DD) eines Zeitpunkts. */
export function localDateOf(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Wert für `<input type="datetime-local">` in lokaler Zeit. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${localDateOf(ms)}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Geschaffte Zeit einer Liste (z. B. heute): gemessene Zeit, wo gemessen wurde
 * (inkl. der gerade laufenden) – bei abgehakten Aufgaben ohne Messung die
 * geschätzte Dauer. Liefert Sekunden und wie viel davon gemessen ist.
 */
export function doneTime(
  tasks: Pick<Task, "done" | "durationMin" | "workedSec" | "runningSince">[],
  now: number,
): { sec: number; measuredSec: number; estimatedSec: number } {
  let measuredSec = 0;
  let estimatedSec = 0;
  for (const t of tasks) {
    const worked = liveSeconds(t, now);
    if (worked > 0) measuredSec += worked;
    else if (t.done && t.durationMin) estimatedSec += t.durationMin * 60;
  }
  return { sec: measuredSec + estimatedSec, measuredSec, estimatedSec };
}

/** „90“ = Minuten, „1:30“ = Stunden:Minuten → Sekunden (null = ungültig) */
export function parseWorked(input: string): number | null {
  const v = input.trim().replace(",", ".");
  if (!v) return null;
  const m = v.includes(":")
    ? v.split(":").reduce((acc, x, i) => (i === 0 ? Number(x || 0) * 60 : acc + Number(x || 0)), 0)
    : Number(v);
  return Number.isFinite(m) && m >= 0 ? Math.round(m * 60) : null;
}

/** Sekunden als Eingabewert: „45“ bzw. „1:30“ */
export const workedInput = (sec: number) => {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` : String(m);
};

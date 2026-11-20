import { NotebookPen } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { MOODS } from "../lib/mood";
import { attempt, useLive, useStore, useTextSaver } from "../lib/store";

/**
 * Eine Notiz für den ganzen Tag – zum Journaln, für Gedanken oder als
 * Erinnerung für einen zukünftigen Tag. Speichert automatisch beim Tippen.
 * Die Stimmung lässt sich nur für heute und vergangene Tage festhalten.
 */
export function DayNote({ date, embedded = false }: { date: string; embedded?: boolean }) {
  const today = useStore((s) => s.today);
  const note = useLive(() => api.getDayNote(date), [date]);
  const loaded = note !== undefined;
  const serverText = note?.text ?? "";
  const mood = note?.mood ?? null;
  const future = date > today;

  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef("");
  // zuletzt getippter Text – beim Entfernen des Feldes ist es selbst nicht mehr lesbar
  const typed = useRef("");
  const save = useTextSaver((v) => api.setDayNoteText(date, v));

  // Stand vom Server übernehmen – aber nie, während hier getippt wird
  useEffect(() => {
    if (!loaded || document.activeElement === ref.current) return;
    setText(serverText);
    latest.current = serverText;
    typed.current = serverText;
  }, [loaded, serverText]);

  // Feld wächst mit dem Text
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  /** beim Tippen still speichern, beim Verlassen (`final`) mit Aktualisierung (z. B. Notiz-Markierung im Wochenstreifen) */
  const flush = (final: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const changed = typed.current !== latest.current ? typed.current : null;
    if (changed !== null) latest.current = changed;
    save(changed, final);
  };
  // Beim Tageswechsel/Verlassen nichts verlieren
  useEffect(() => () => flush(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  const setMood = (v: number) => attempt(() => api.setDayMood(date, mood === v ? null : v));

  return (
    <section
      id={embedded ? undefined : "day-note"}
      data-testid={embedded ? "day-close-note" : "day-note"}
      className={embedded ? "rounded-xl border border-line px-4 pb-3 pt-3" : "mt-6 rounded-xl border border-line bg-surface px-4 pb-3 pt-3 shadow-card"}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <label htmlFor={`day-note-${date}${embedded ? "-close" : ""}`} className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
          <NotebookPen size={15} className="text-ink-3" />
          Notiz zum Tag
        </label>
        {!future && (
          <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Stimmung">
            {MOODS.map((m) => {
              const active = mood === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`Stimmung: ${m.label}`}
                  title={m.label}
                  onClick={() => setMood(m.value)}
                  className={`grid size-8 place-items-center rounded-lg text-[17px] leading-none transition-[background-color,filter,opacity,transform] duration-150 ${
                    active
                      ? "bg-accent-soft opacity-100 ring-1 ring-accent/40"
                      : mood === null
                        ? "opacity-55 grayscale hover:bg-surface-2 hover:opacity-100 hover:grayscale-0"
                        : "opacity-35 grayscale hover:bg-surface-2 hover:opacity-100 hover:grayscale-0"
                  }`}
                >
                  <span aria-hidden className={active ? "scale-110" : ""}>{m.emoji}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <textarea
        id={`day-note-${date}${embedded ? "-close" : ""}`}
        ref={ref}
        value={text}
        rows={3}
        placeholder={
          future
            ? "Woran möchtest du an diesem Tag denken?"
            : date === today
              ? "Wie war dein Tag? Gedanken, Erlebnisse, was dich beschäftigt …"
              : "Was war an diesem Tag los?"
        }
        onChange={(e) => {
          setText(e.target.value);
          typed.current = e.target.value;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => flush(false), 700);
        }}
        onBlur={() => flush(true)}
        onKeyDown={(e) => {
          if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
          if (e.key === "Escape") ref.current?.blur();
        }}
        className="mt-2 block min-h-[72px] w-full resize-none overflow-hidden bg-transparent text-[14px] leading-relaxed text-ink outline-none placeholder:text-ink-3"
      />
    </section>
  );
}

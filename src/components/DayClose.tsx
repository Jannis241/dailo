import { ArrowRight, Inbox, Moon, Repeat, SkipForward, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { undoMove } from "../lib/actions";
import { api } from "../lib/api";
import { addDays, formatLong } from "../lib/dates";
import { formatMinutes } from "../lib/stats";
import { attempt, useLive, useStore } from "../lib/store";
import type { Task } from "../lib/types";
import { doneTime, useNow } from "../lib/work";
import { workOnDay } from "../lib/workStats";
import { DayNote } from "./DayNote";
import { Button, Modal } from "./Dialog";

/** Ab dieser vollen Stunde wird „Tag abschließen“ angeboten (änderbar in den Einstellungen). */
export const DEFAULT_CLOSE_HOUR = 20;

export function useCloseHour(): number {
  const v = useStore((s) => s.settings.day_close_hour);
  const n = Number(v);
  return v !== undefined && Number.isInteger(n) && n >= 0 && n <= 23 ? n : DEFAULT_CLOSE_HOUR;
}

/**
 * Knopf „Tag abschließen“ im Kopf von Heute – ab der eingestellten Uhrzeit,
 * solange noch etwas offen ist oder die Stimmung fehlt. Stimmung und Notiz
 * lassen sich jederzeit auch unten in Heute eintragen.
 */
export function DayCloseButton({ tasks }: { tasks: Task[] }) {
  const today = useStore((s) => s.today);
  const hour = useCloseHour();
  const now = useNow(true, 60_000);
  const note = useLive(() => api.getDayNote(today), [today]);
  const [open, setOpen] = useState(false);
  const openCount = tasks.filter((t) => !t.done && !t.skipped).length;
  const visible = new Date(now).getHours() >= hour && note !== undefined && (openCount > 0 || (note?.mood ?? null) === null);
  return (
    <>
      {visible && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="day-close-button"
          title="Offenes entscheiden, Stimmung und Notiz – an einer Stelle"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent-soft px-3 text-[12.5px] font-medium text-accent-text transition-colors hover:bg-accent-soft/70"
        >
          <Moon size={14} /> Tag abschließen
        </button>
      )}
      <DayCloseDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

type Kind = "tomorrow" | "general" | "skip";
const OUTCOME: Record<Kind, string> = { tomorrow: "→ morgen", general: "→ Allgemein", skip: "übersprungen" };

/**
 * Die Karte: jede offene Aufgabe mit *Morgen · Überspringen · Allgemein* (dieselben
 * Aktionen wie im Menü, sie zählen auch genauso), Stimmung und Notiz zum Tag.
 * Was du nicht anfasst, bleibt offen. Es wird nichts zusätzlich gespeichert.
 */
function DayCloseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const today = useStore((s) => s.today);
  const tasks = useLive(() => (open ? api.listDay(today) : Promise.resolve(null)), [today, open]);
  const work = useLive(() => (open ? api.workForDay(today) : Promise.resolve(null)), [today, open]);
  // Verschobenes zählt wie im Fortschrittsring mit („0 / 4 erledigt“)
  const postponed = useLive(() => (open ? api.listPostponed(today) : Promise.resolve(null)), [today, open]);
  const now = useNow(open, 30_000);
  // die beim Öffnen offenen Aufgaben bleiben stehen – mit Ergebnis und „Rückgängig“
  const [snapshot, setSnapshot] = useState<Task[] | null>(null);
  const [outcomes, setOutcomes] = useState<Record<number, Kind>>({});
  useEffect(() => {
    if (!open) {
      setSnapshot(null);
      setOutcomes({});
    } else if (tasks) setSnapshot((prev) => prev ?? tasks.filter((t) => !t.done && !t.skipped));
  }, [open, tasks]);

  const tomorrow = addDays(today, 1);
  const act = async (t: Task, kind: Kind) => {
    const ok = await attempt(() => (kind === "skip" ? api.skipTasks([t.id], null) : api.moveTask(t.id, kind === "tomorrow" ? tomorrow : null)));
    if (ok) setOutcomes((o) => ({ ...o, [t.id]: kind }));
  };
  const undo = async (t: Task) => {
    const kind = outcomes[t.id];
    const ok = await attempt(() => (kind === "skip" ? api.unskipTasks([t.id]) : undoMove(t)));
    if (ok)
      setOutcomes((o) => {
        const next = { ...o };
        delete next[t.id];
        return next;
      });
  };
  const pending = (snapshot ?? []).filter((t) => !outcomes[t.id]);
  const movable = pending.filter((t) => t.kind !== "daily");
  const allTomorrow = async () => {
    for (const t of movable) await act(t, "tomorrow");
  };

  const all = tasks ?? [];
  const done = all.filter((t) => t.done).length;
  const achieved = work ? doneTime(all, workOnDay(work, today, now)) : null;

  return (
    <Modal open={open} onClose={onClose} wide label="Tag abschließen">
      <div data-testid="day-close">
        <h2 className="flex items-center gap-2 text-[16px] font-semibold">
          <Moon size={16} className="text-accent-text" /> Tag abschließen
        </h2>
        <div className="mt-0.5 text-[12.5px] text-ink-3">
          {formatLong(today, today)} · {done} von {all.length + (postponed?.length ?? 0)} erledigt
          {achieved && achieved.sec >= 60 && ` · ${formatMinutes(achieved.sec / 60)} geschafft`}
        </div>

        {snapshot && snapshot.length > 0 ? (
          <section className="mt-4">
            <div className="mb-1 flex items-center justify-between gap-3">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">Noch offen ({pending.length})</span>
              {movable.length > 1 && (
                <button type="button" onClick={allTomorrow} className="rounded-md px-1.5 py-0.5 text-[12px] font-medium text-accent-text hover:bg-accent-soft">
                  Alle auf morgen
                </button>
              )}
            </div>
            <ul className="divide-y divide-line">
              {snapshot.map((t) => {
                const outcome = outcomes[t.id];
                const daily = t.kind === "daily";
                return (
                  <li key={t.id} className="flex min-h-[40px] items-center gap-3 py-1.5" data-close-title={t.title}>
                    <span className={`min-w-0 flex-1 truncate text-[13.5px] ${outcome ? "text-ink-3" : "text-ink"}`}>
                      {t.title}
                      {daily && (
                        <span className="ml-2 inline-flex items-center gap-1 text-[11.5px] text-ink-3" title="Bleibt sie offen, gilt sie um Mitternacht als verpasst">
                          <Repeat size={11} /> Routine
                        </span>
                      )}
                    </span>
                    {outcome ? (
                      <span className="flex shrink-0 items-center gap-2 text-[12px]">
                        <span className="text-ink-2">{OUTCOME[outcome]}</span>
                        <button type="button" onClick={() => undo(t)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-ink-3 hover:bg-surface-2 hover:text-ink">
                          <Undo2 size={12} /> Rückgängig
                        </button>
                      </span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-1">
                        {!daily && <Choice icon={<ArrowRight size={12} />} label="Morgen" onClick={() => act(t, "tomorrow")} />}
                        <Choice icon={<SkipForward size={12} />} label="Überspringen" onClick={() => act(t, "skip")} />
                        {!daily && <Choice icon={<Inbox size={12} />} label="Allgemein" onClick={() => act(t, "general")} />}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-1.5 text-[11.5px] leading-snug text-ink-3">
              Morgen und Allgemein zählen heute als verschoben, Überspringen als bewusst nicht gemacht. Was du nicht anfasst, bleibt offen.
            </p>
          </section>
        ) : (
          snapshot && <p className="mt-4 text-[13px] text-ink-2">Heute ist nichts mehr offen.</p>
        )}

        <div className="mt-4">{open && <DayNote date={today} embedded />}</div>

        <div className="mt-4 flex justify-end">
          <Button variant="primary" onClick={onClose}>
            Fertig
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Choice({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[12px] text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
    >
      {icon}
      {label}
    </button>
  );
}

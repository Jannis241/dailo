import { useDndContext, useDroppable } from "@dnd-kit/core";
import { CalendarDays, ChevronLeft, ChevronRight, Gauge, Inbox, NotebookPen } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { capacityFor, overCapacity } from "../lib/analyses";
import { api } from "../lib/api";
import { addDays, dayOfMonth, monthShort, range, weekdayShort } from "../lib/dates";
import type { DaySummary, Task } from "../lib/types";
import { DatePicker } from "./DatePicker";
import { DAY_PREFIX, GENERAL_TARGET } from "./DragBoard";
import { Popover } from "./Popover";

interface Props {
  start: string;
  today: string;
  selected?: string;
  summaries: Map<string, DaySummary>;
  onSelect: (date: string) => void;
  onShift?: (days: number) => void;
  onJump?: (date: string) => void;
  /** Hinweistext beim Ziehen */
  dropHint?: string;
  compact?: boolean;
  /** Feld „Allgemein“ hinter den Tagen (Klick öffnet Allgemein, Ablegen legt dort ab) */
  onOpenGeneral?: () => void;
  /** Tage, für die deutlich mehr geplant ist als sonst geschafft (kleine Markierung) */
  overplanned?: Set<string>;
}

/**
 * Heute und künftige Tage, an denen deutlich mehr geplant ist, als du an diesem
 * Wochentag typischerweise schaffst (laut deinen Schätzungen – wie „mehr als sonst“).
 * Die erledigten Minuten der letzten 12 Wochen werden einmal pro Tag geladen.
 */
export function useOverplanned(summaries: Map<string, DaySummary>, today: string): Set<string> {
  const [done, setDone] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .doneMinutes(addDays(today, -84), addDays(today, -1))
      .then((rows) => alive && setDone(new Map(rows.map((r) => [r.date, r.minutes]))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [today]);
  return useMemo(() => {
    const out = new Set<string>();
    if (!done) return out;
    for (const [d, s] of summaries) if (d >= today && overCapacity(s.minutesPlanned, capacityFor(done, d, today))) out.add(d);
    return out;
  }, [done, summaries, today]);
}

/** Horizontale Leiste mit 7 Tagen. Jede Zelle nimmt per Drag & Drop Aufgaben an. */
export function DayStrip({ start, today, selected, summaries, onSelect, onShift, onJump, dropHint, compact, onOpenGeneral, overplanned }: Props) {
  const days = range(start, 7);
  const [pickOpen, setPickOpen] = useState(false);
  const pickBtn = useRef<HTMLButtonElement>(null);
  const { active } = useDndContext();
  const dragging = active?.data.current?.task as Task | undefined;

  return (
    <div className="flex items-stretch gap-1.5">
      {onShift && (
        <div className="flex flex-col">
          <NavButton label="Vorherige 7 Tage" onClick={() => onShift(-7)}>
            <ChevronLeft size={17} />
          </NavButton>
        </div>
      )}
      <div className="grid min-w-0 flex-1 grid-cols-7 gap-1.5">
        {days.map((d, i) => (
          <DayCell
            key={d}
            date={d}
            showMonth={i === 0 || dayOfMonth(d) === 1}
            today={today}
            selected={d === selected}
            summary={summaries.get(d)}
            onSelect={onSelect}
            dragging={dragging}
            compact={compact}
            overplanned={!!overplanned?.has(d)}
          />
        ))}
      </div>
      {onOpenGeneral && <GeneralCell dragging={dragging} onOpen={onOpenGeneral} compact={compact} />}
      {onShift && (
        <div className="flex flex-col gap-1.5">
          <NavButton label="Nächste 7 Tage" onClick={() => onShift(7)}>
            <ChevronRight size={17} />
          </NavButton>
          {onJump && (
            <>
              <button
                ref={pickBtn}
                type="button"
                aria-label="Datum wählen"
                title="Datum wählen"
                onClick={() => setPickOpen((o) => !o)}
                className="grid w-8 flex-1 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink-2"
              >
                <CalendarDays size={15} />
              </button>
              <Popover open={pickOpen} onClose={() => setPickOpen(false)} anchor={pickBtn} width={264}>
                <DatePicker
                  today={today}
                  value={selected}
                  onSelect={(d) => {
                    setPickOpen(false);
                    onJump(d);
                  }}
                />
              </Popover>
            </>
          )}
        </div>
      )}
      {dragging && dropHint && (
        <span className="sr-only" aria-live="polite">
          {dropHint}
        </span>
      )}
    </div>
  );
}

function NavButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid w-8 flex-1 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink-2"
    >
      {children}
    </button>
  );
}

/** „Allgemein“ als Ablagefeld: eine Aufgabe hierher ziehen = ohne Tag ablegen (mit ⌥: Kopie). */
function GeneralCell({ dragging, onOpen, compact }: { dragging?: Task; onOpen: () => void; compact?: boolean }) {
  const blocked = !!dragging && (dragging.kind === "daily" || dragging.date === null);
  const { setNodeRef, isOver } = useDroppable({ id: GENERAL_TARGET, disabled: blocked });
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onOpen}
      aria-label="Allgemein"
      title="Allgemeine Aufgaben – eine Aufgabe hierher ziehen, um sie ohne Tag abzulegen (mit ⌥ als Kopie)"
      data-testid="general-target"
      className={`flex w-[58px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border text-ink-3 transition-[background-color,border-color,transform,box-shadow] duration-150 ${
        compact ? "h-[62px]" : "h-[74px]"
      } ${
        isOver && !blocked
          ? "scale-[1.03] border-accent bg-accent-soft text-accent-text shadow-[0_0_0_3px_var(--accent-softer)]"
          : dragging && !blocked
            ? "border-dashed border-line-strong bg-surface/50 text-ink-2"
            : "border-transparent hover:bg-surface/70 hover:text-ink-2"
      }`}
    >
      <Inbox size={17} />
      <span className="text-[10.5px] font-medium uppercase tracking-wide">Allg.</span>
    </button>
  );
}

function DayCell({
  date, today, selected, summary, onSelect, dragging, compact, showMonth, overplanned,
}: {
  overplanned: boolean;
  date: string;
  showMonth: boolean;
  today: string;
  selected: boolean;
  summary?: DaySummary;
  onSelect: (d: string) => void;
  dragging?: Task;
  compact?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: DAY_PREFIX + date });
  const isToday = date === today;
  const isPast = date < today;
  const blocked = dragging && (dragging.kind === "daily" || dragging.date === date);
  const total = summary?.total ?? 0;
  const done = summary?.done ?? 0;
  // übersprungen = nichts mehr offen (aber nicht erledigt)
  const open = total - done - (summary?.skipped ?? 0);

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={() => onSelect(date)}
      aria-pressed={selected}
      aria-label={`${weekdayShort(date)} ${dayOfMonth(date)}. ${monthShort(date)}${total ? `, ${open} offen` : ""}${summary?.hasNote ? ", mit Notiz" : ""}${overplanned ? ", mehr geplant als sonst" : ""}`}
      className={`relative flex min-w-0 flex-col items-center justify-center rounded-xl border transition-[background-color,border-color,transform,box-shadow] duration-150 ${
        compact ? "h-[62px]" : "h-[74px]"
      } ${
        isOver && !blocked
          ? "scale-[1.03] border-accent bg-accent-soft shadow-[0_0_0_3px_var(--accent-softer)]"
          : selected
            ? "border-transparent bg-surface shadow-card"
            : dragging && !blocked
              ? "border-dashed border-line-strong bg-surface/50"
              : "border-transparent hover:bg-surface/70"
      } ${isPast && !selected ? "opacity-60" : ""}`}
    >
      {selected && (
        <motion.span
          layoutId={compact ? undefined : "day-selected"}
          className="absolute inset-0 rounded-xl ring-1 ring-accent/35"
          transition={{ duration: 0.22, ease: [0.25, 0.8, 0.3, 1] }}
        />
      )}
      {overplanned && (
        <span title="Mehr geplant, als du an diesem Wochentag sonst schaffst" className="absolute left-1.5 top-1.5" data-testid="overplanned-marker">
          <Gauge size={compact ? 9 : 10} strokeWidth={2.2} aria-hidden style={{ color: "var(--cat-orange)" }} />
        </span>
      )}
      {summary?.hasNote && (
        <NotebookPen
          size={compact ? 9 : 10}
          strokeWidth={2.2}
          aria-hidden
          data-testid="note-marker"
          className={`absolute right-1.5 top-1.5 ${selected ? "text-accent-text" : "text-ink-3"}`}
        />
      )}
      <span className={`text-[11px] font-medium uppercase tracking-wide ${isToday ? "text-accent-text" : "text-ink-3"}`}>
        {isToday ? "Heute" : weekdayShort(date)}
      </span>
      <span className={`tabular leading-tight ${compact ? "text-[17px]" : "text-[20px]"} font-semibold ${selected ? "text-ink" : isToday ? "text-accent-text" : "text-ink-2"}`}>
        {dayOfMonth(date)}
      </span>
      <span className="flex h-3 items-center gap-[3px]">
        {total > 0 ? (
          open <= 0 ? (
            <span className="text-[10px] font-medium text-success">✓ {done}</span>
          ) : (
            Array.from({ length: Math.min(open, 4) }, (_, i) => (
              <span key={i} className={`size-[5px] rounded-full ${isToday || selected ? "bg-accent" : "bg-ink-3"}`} />
            ))
          )
        ) : (
          !compact && showMonth && <span className="text-[10px] text-ink-3">{monthShort(date)}</span>
        )}
      </span>
    </button>
  );
}

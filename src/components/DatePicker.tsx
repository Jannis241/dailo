import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { WEEKDAY_HEADERS, dayOfMonth, fromIso, monthGrid, monthName } from "../lib/dates";

interface Props {
  today: string;
  value?: string | null;
  /** frühestes wählbares Datum */
  min?: string;
  onSelect: (iso: string) => void;
}

/** Kompakte Datumsauswahl – nur zum Auswählen, kein Kalender. */
export function DatePicker({ today, value, min, onSelect }: Props) {
  const start = fromIso(value ?? today);
  const [ym, setYm] = useState({ y: start.getFullYear(), m: start.getMonth() });
  const cells = monthGrid(ym.y, ym.m);
  const shift = (n: number) =>
    setYm(({ y, m }) => {
      const d = new Date(y, m + n, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  return (
    <div className="p-1">
      <div className="mb-1.5 flex items-center justify-between px-1">
        <button type="button" aria-label="Vorheriger Monat" onClick={() => shift(-1)} className="grid size-7 place-items-center rounded-md text-ink-2 hover:bg-surface-2">
          <ChevronLeft size={16} />
        </button>
        <span className="text-[13px] font-semibold">
          {monthName(ym.m)} {ym.y}
        </span>
        <button type="button" aria-label="Nächster Monat" onClick={() => shift(1)} className="grid size-7 place-items-center rounded-md text-ink-2 hover:bg-surface-2">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAY_HEADERS.map((w) => (
          <span key={w} className="py-1 text-[11px] font-medium text-ink-3">
            {w}
          </span>
        ))}
        {cells.map((iso, i) =>
          iso ? (
            <button
              key={iso}
              type="button"
              disabled={!!min && iso < min}
              onClick={() => onSelect(iso)}
              className={`tabular grid h-8 place-items-center rounded-md text-[13px] transition-colors disabled:text-ink-3/50 ${
                iso === value
                  ? "bg-accent font-semibold text-white"
                  : iso === today
                    ? "font-semibold text-accent-text hover:bg-accent-soft"
                    : "hover:bg-surface-2 disabled:hover:bg-transparent"
              }`}
            >
              {dayOfMonth(iso)}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
    </div>
  );
}

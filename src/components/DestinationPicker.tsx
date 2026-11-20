import { ArrowRight, Check, Inbox, Sun } from "lucide-react";
import { useState } from "react";
import { addDays } from "../lib/dates";
import { DatePicker } from "./DatePicker";

interface Props {
  today: string;
  /** wo die Aufgabe(n) gerade stehen (`null` = Allgemein, `undefined` = verschieden) */
  current?: string | null;
  /** Vorgabe für „Auch hier behalten“: allgemeine Aufgaben ja (einplanen), Tagesaufgaben nein (verschieben) */
  defaultKeep: boolean;
  onPick: (date: string | null, keep: boolean) => void;
}

/**
 * „Woanders hin …“: ein Ziel für alles – ein Tag oder Allgemein. Das Häkchen
 * „Auch hier behalten“ entscheidet, ob verschoben oder kopiert wird.
 */
export function DestinationPicker({ today, current, defaultKeep, onPick }: Props) {
  const [keep, setKeep] = useState(defaultKeep);
  const tomorrow = addDays(today, 1);
  const pick = (date: string | null) => {
    if (date === current) return;
    onPick(date, keep);
  };
  const chip = (date: string, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      disabled={date === current}
      onClick={() => pick(date)}
      className="inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[12px] font-medium text-ink hover:bg-surface-3 disabled:pointer-events-none disabled:opacity-40"
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div data-testid="destination-picker">
      <div className="flex gap-1.5 px-1 pb-1">
        {chip(today, "Heute", <Sun size={13} />)}
        {chip(tomorrow, "Morgen", <ArrowRight size={13} />)}
      </div>
      <DatePicker today={today} value={current ?? null} min={today} onSelect={(d) => pick(d)} />
      <button
        type="button"
        disabled={current === null}
        onClick={() => pick(null)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-ink hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-40"
      >
        <Inbox size={15} className="text-ink-2" />
        <span className="flex-1">Allgemein</span>
        <span className="text-[11.5px] text-ink-3">ohne Tag</span>
      </button>
      <div className="mx-2 my-1 h-px bg-line" />
      <button
        type="button"
        role="checkbox"
        aria-checked={keep}
        onClick={() => setKeep((k) => !k)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-ink hover:bg-surface-2"
      >
        <span
          className={`grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors ${
            keep ? "border-accent bg-accent text-white" : "border-line-strong"
          }`}
        >
          {keep && <Check size={11} strokeWidth={3} />}
        </span>
        <span className="flex-1">{current === null ? "In Allgemein behalten" : "Auch hier behalten"}</span>
        <span className="text-[11.5px] text-ink-3">{keep ? "kopieren" : "verschieben"}</span>
      </button>
    </div>
  );
}

import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatShort } from "../lib/dates";
import { attempt, useLive, useStore } from "../lib/store";
import { FORGOTTEN_AFTER_SEC, formatWorked, localDateOf, toLocalInput } from "../lib/work";
import { Button, Modal } from "./Dialog";

const ackKey = (since: string) => `dailo-work-ok-${since}`;

function acknowledged(since: string) {
  try {
    return localStorage.getItem(ackKey(since)) === "1";
  } catch {
    return false;
  }
}

/**
 * Läuft die Zeit sehr lange (über 3 Stunden) oder über Mitternacht, fragt
 * Dailo nach, ob sie vergessen wurde – beim Öffnen und beim Zurückkehren.
 */
export function ForgottenTimer() {
  const today = useStore((s) => s.today);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setTick((t) => t + 1);
    document.addEventListener("visibilitychange", onVisible);
    const id = window.setInterval(() => setTick((t) => t + 1), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(id);
    };
  }, []);
  const active = useLive(() => api.activeWork(), [today]);
  // `tick` sorgt jede Minute und beim Zurückkehren für eine neue Prüfung
  const now = tick >= 0 ? Date.now() : 0;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [end, setEnd] = useState("");
  // genauer Vorschlag (das Eingabefeld kennt nur Minuten)
  const [suggested, setSuggested] = useState<{ text: string; ms: number } | null>(null);

  const since = active?.runningSince ?? null;
  const start = since ? Date.parse(since) : 0;
  const long = since !== null && (now - start) / 1000 > FORGOTTEN_AFTER_SEC;
  const overnight = since !== null && localDateOf(start) < localDateOf(now);
  const open = !!active && since !== null && (long || overnight) && dismissed !== since && !acknowledged(since);

  useEffect(() => {
    if (!open || !active || !since) return;
    // Vorschlag fürs Ende: Start + geschätzte Dauer (oder 1 Stunde), nie später als jetzt
    const ms = Math.min(start + (active.durationMin ?? 60) * 60_000, Date.now());
    setEnd(toLocalInput(ms));
    setSuggested({ text: toLocalInput(ms), ms });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, since]);

  if (!active || !since) return null;
  const keep = () => {
    try {
      localStorage.setItem(ackKey(since), "1");
    } catch {
      /* dann fragt Dailo eben noch einmal */
    }
    setDismissed(since);
  };
  const fix = async () => {
    const ms = suggested && end === suggested.text ? suggested.ms : new Date(end).getTime();
    if (!Number.isFinite(ms)) return;
    if (await attempt(() => api.endWorkAt(active.id, new Date(ms).toISOString()))) setDismissed(since);
  };
  const startDate = localDateOf(start);
  const startTime = new Date(start).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  return (
    <Modal open={open} onClose={() => setDismissed(since)}>
      <h2 className="text-[15px] font-semibold">Läuft die Zeit noch?</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
        Für „{active.title}“ läuft die Zeit seit {startDate === localDateOf(now) ? "" : `${formatShort(startDate)}, `}
        {startTime} Uhr – das sind {formatWorked((now - start) / 1000)}. Hast du vergessen, sie anzuhalten?
      </p>
      <label className="mt-4 block text-[12px] font-medium text-ink-2" htmlFor="forgotten-end">
        Tatsächlich aufgehört um
      </label>
      <input
        id="forgotten-end"
        type="datetime-local"
        value={end}
        min={toLocalInput(start)}
        max={toLocalInput(now)}
        onChange={(e) => setEnd(e.target.value)}
        className="tabular mt-1 h-8 w-full rounded-lg border border-line-strong bg-surface-2 px-2 text-[13px] text-ink outline-none focus:border-accent"
      />
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button onClick={keep}>Stimmt so, weiterlaufen</Button>
        <Button variant="primary" onClick={fix} autoFocus>
          Ende übernehmen
        </Button>
      </div>
    </Modal>
  );
}

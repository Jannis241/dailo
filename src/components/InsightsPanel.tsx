import {
  CalendarRange, ChevronDown, Clock, Gauge, Lightbulb, Repeat, RotateCw, ShieldCheck, SkipForward, Smile, Sparkles, Tag, Timer, TrendingUp, Trophy,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addDays } from "../lib/dates";
import { TOPICS, dailyOrder, type Insight, type InsightTopic } from "../lib/insights";

const ICONS: Record<InsightTopic, ReactNode> = {
  rhythmus: <Clock size={14} />,
  planung: <CalendarRange size={14} />,
  routinen: <Repeat size={14} />,
  fortschritt: <TrendingUp size={14} />,
  aufwand: <Gauge size={14} />,
  kategorien: <Tag size={14} />,
  rekorde: <Trophy size={14} />,
  gewohnheiten: <Sparkles size={14} />,
  uebersprungen: <SkipForward size={14} />,
  stimmung: <Smile size={14} />,
  zeit: <Timer size={14} />,
};

/**
 * Nur Kennungen (z. B. „rhythmus.chronotyp“) werden im lokalen Speicher der
 * App gemerkt – damit der Tagesfakt wechselt und Neues markiert werden kann.
 * Keine Inhalte, nichts verlässt den Mac.
 */
const KEY = "dailo-insights";
interface Memory {
  seen: string[];
  shown: { date: string; id: string }[];
}
function readMemory(): Memory {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "");
    if (Array.isArray(m.seen) && Array.isArray(m.shown)) return m;
  } catch {
    /* leer oder nicht verfügbar */
  }
  return { seen: [], shown: [] };
}
function writeMemory(m: Memory) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ seen: m.seen.slice(-500), shown: m.shown.slice(-120) }));
  } catch {
    /* nur Komfort */
  }
}

export function InsightsPanel({ insights, today }: { insights: Insight[]; today: string }) {
  const [memory] = useState(readMemory);
  const newIds = useMemo(() => new Set(insights.filter((i) => !memory.seen.includes(i.id)).map((i) => i.id)), [insights, memory]);
  const order = useMemo(() => {
    const recent = memory.shown.filter((s) => s.date !== today && s.date >= addDays(today, -14)).map((s) => s.id);
    const o = dailyOrder(insights, today, recent);
    // der heutige Fakt bleibt den ganzen Tag derselbe
    const todays = memory.shown.find((s) => s.date === today);
    const idx = todays ? o.findIndex((i) => i.id === todays.id) : -1;
    if (idx > 0) o.unshift(...o.splice(idx, 1));
    return o;
  }, [insights, today, memory]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [dir, setDir] = useState(1);
  const current = order[index % Math.max(1, order.length)];
  const listRef = useRef<HTMLDivElement>(null);

  // gezeigten Fakt merken (damit morgen ein anderer kommt)
  useEffect(() => {
    if (!current) return;
    const m = readMemory();
    if (!m.shown.some((s) => s.date === today && s.id === current.id)) m.shown.push({ date: today, id: current.id });
    if (!m.seen.includes(current.id)) m.seen.push(current.id);
    writeMemory(m);
  }, [current, today]);

  // beim Aufklappen alles als gesehen markieren (die „Neu“-Marken bleiben in dieser Ansicht sichtbar)
  useEffect(() => {
    if (!open) return;
    const m = readMemory();
    m.seen = [...new Set([...m.seen, ...insights.map((i) => i.id)])];
    writeMemory(m);
  }, [open, insights]);

  if (!insights.length)
    return (
      <Shell>
        <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <Lightbulb size={15} className="text-accent-text" /> Fakt des Tages
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          Sobald ein paar Tage zusammengekommen sind, entdeckt Dailo hier Muster in deinem Alltag – zum Beispiel deinen vollsten Wochentag oder wann du am produktivsten bist.
        </p>
      </Shell>
    );

  const topicLabel = TOPICS.find((t) => t.key === current.topic)?.label;
  const groups = TOPICS.map((t) => ({ ...t, items: insights.filter((i) => i.topic === t.key) })).filter((g) => g.items.length);

  return (
    <Shell>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink">
          <Lightbulb size={15} className="shrink-0 text-accent-text" />
          {index === 0 ? "Fakt des Tages" : "Noch ein Fakt"}
          <span className="hidden items-center gap-1 truncate rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-2 sm:inline-flex">
            {ICONS[current.topic]}
            {topicLabel}
          </span>
          {newIds.has(current.id) && <NewBadge />}
        </div>
        <button
          type="button"
          onClick={() => {
            setDir(1);
            setIndex((i) => (i + 1) % order.length);
          }}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
          title="Einen anderen Fakt zeigen"
        >
          <RotateCw size={13} /> Neuer Fakt
        </button>
      </div>

      <div className="relative mt-3 min-h-[68px] overflow-hidden">
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 10 * dir }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 * dir }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <div data-testid="fact-title" className="text-[18px] font-semibold leading-snug tracking-[-0.01em] text-ink">{current.title}</div>
            <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{current.text}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-[12px] text-ink-3">
          {insights.length} Erkenntnisse erkannt{newIds.size > 0 && ` · ${newIds.size} neu`}
        </span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-accent-text hover:bg-accent-soft"
        >
          {open ? "Weniger anzeigen" : "Alle Erkenntnisse anzeigen"}
          <ChevronDown size={14} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            ref={listRef}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.25, 0.8, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-6 pt-4" data-testid="all-insights">
              {groups.map((g) => (
                <section key={g.key}>
                  <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                    <span className="text-accent-text">{ICONS[g.key]}</span>
                    {g.label}
                    <span className="font-normal normal-case tracking-normal">· {g.items.length}</span>
                  </h3>
                  <ul className="space-y-1">
                    {g.items.map((i) => (
                      <li key={i.id} className="rounded-lg px-3 py-2 transition-colors hover:bg-surface-2/70">
                        <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                          {i.title}
                          {newIds.has(i.id) && <NewBadge />}
                        </div>
                        <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">{i.text}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-3">
                <ShieldCheck size={13} className="mt-0.5 shrink-0" />
                Alle Erkenntnisse werden direkt auf deinem Mac mit festen Rechenregeln aus deinen Aufgaben ermittelt – ohne KI, ohne Internet. Je länger du Dailo nutzt, desto mehr Muster werden erkannt.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-line bg-surface p-5 shadow-card">{children}</div>;
}

function NewBadge() {
  return <span className="rounded-full bg-accent px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white">Neu</span>;
}

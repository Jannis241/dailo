/** Statistik: Rückblick, wiederkehrende Aufgaben, Zufluss, Kategorien im Verlauf, Alter offener Aufgaben. */
import { CalendarCheck, Hourglass, Inbox, Repeat, RotateCw } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { BarList, CHART, ColumnChart, Legend, Sparkline, type Column } from "../components/charts";
import { formatDuration } from "../components/Effort";
import { Card, Empty, MiniStat, SectionTitle } from "../components/StatsParts";
import {
  AGE_BUCKETS, categoryTimeline, generalOpenAt, inflow, openAges, recurringTasks, review, type ReviewPeriod,
} from "../lib/analyses";
import { addDays, formatRelativeInline, formatShort, monthName } from "../lib/dates";
import { MOODS } from "../lib/mood";
import { buckets, granularityFor, num, pct } from "../lib/stats";
import { api } from "../lib/api";
import { attempt, useLive, useStore } from "../lib/store";
import type { InsightData, Stats } from "../lib/types";
import type { Recurring } from "../lib/analyses";
import { Delta, hoursFmt, useCatName } from "./StatsWork";

/** Kleine Umschaltung (z. B. Woche/Monat), Auswahl wird gemerkt. */
function useStored<T extends string>(key: string, options: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const v = localStorage.getItem(key) as T | null;
      return v && options.includes(v) ? v : fallback;
    } catch {
      return fallback;
    }
  });
  const set = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      /* nur Komfort */
    }
  };
  return [value, set] as const;
}

function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { key: T; label: string }[]; label: string }) {
  return (
    <div className="flex shrink-0 rounded-lg bg-surface-2 p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={`h-6 rounded-md px-2.5 text-[11.5px] font-medium transition-all ${
            value === o.key ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rückblick
// ---------------------------------------------------------------------------

const PERIODS = ["week", "month"] as const;

export function ReviewCard({ all, data }: { all: Stats; data: InsightData }) {
  const [period, setPeriod] = useStored<ReviewPeriod>("dailo-review-period", PERIODS, "week");
  const cat = useCatName();
  const r = useMemo(() => review(all, data, period), [all, data, period]);
  if (!r) return null;
  const { current: c, previous: p } = r;
  if (!c.done && c.rate === null && !c.workSec) return null;
  const sub =
    period === "week"
      ? `Letzte Woche · ${formatShort(c.from)} – ${formatShort(c.to)}`
      : `${monthName(Number(c.from.slice(5, 7)) - 1)} ${c.from.slice(0, 4)}`;
  const item = (label: string, value: ReactNode, delta?: ReactNode) => (
    <div className="min-w-0">
      <div className="text-[12px] text-ink-2">{label}</div>
      <div className="mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
      {delta && <div className="tabular mt-0.5 truncate text-[11.5px]">{delta}</div>}
    </div>
  );
  const mood = c.avgMood !== null ? MOODS[Math.round(c.avgMood) - 1] : null;
  return (
    <Card className="p-5" data-testid="review-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle icon={<CalendarCheck size={15} />} sub={`${sub} – im Vergleich zum Abschnitt davor`}>
          Rückblick
        </SectionTitle>
        <Segmented
          label="Rückblick auf"
          value={period}
          onChange={setPeriod}
          options={[
            { key: "week", label: "Woche" },
            { key: "month", label: "Monat" },
          ]}
        />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
        {item("Erledigt", c.done, <Delta now={c.done} before={p.done} format={(v) => String(v)} />)}
        {item(
          "Erfüllungsquote",
          c.rate === null ? "–" : pct(c.rate),
          c.rate !== null && p.rate !== null ? (
            <Delta now={c.rate * 100} before={p.rate * 100} format={(v) => `${Math.round(v)} %`} diffFormat={(v) => `${Math.round(v)} Pkt.`} />
          ) : undefined,
        )}
        {item("Arbeitszeit", c.workSec ? hoursFmt(c.workSec) : "–", c.workSec || p.workSec ? <Delta now={c.workSec} before={p.workSec} format={hoursFmt} /> : undefined)}
        {item("Perfekte Tage", c.perfectDays, <Delta now={c.perfectDays} before={p.perfectDays} format={(v) => String(v)} />)}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-ink-2">
        {c.bestDay && (
          <span>
            Bester Tag: <span className="text-ink">{formatShort(c.bestDay.date)}</span> ({c.bestDay.n} erledigt)
          </span>
        )}
        {c.topCategory && (
          <span>
            Meiste Aufgaben: <span className="text-ink">{cat.name(c.topCategory.id)}</span> ({c.topCategory.n})
          </span>
        )}
        {mood && (
          <span>
            Stimmung: <span className="text-ink">{mood.emoji} Ø {num(c.avgMood!)}</span>
          </span>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Wiederkehrende Aufgaben
// ---------------------------------------------------------------------------

export function RecurringCard({ data }: { data: InsightData }) {
  const today = useStore((s) => s.today);
  const cat = useCatName();
  const rows = useMemo(() => recurringTasks(data).slice(0, 8), [data]);
  // Titel, für die es schon eine Daily Aufgabe gibt
  const templates = useLive(() => api.listTemplates(), []);
  const routine = new Set((templates ?? []).map((t) => t.title.trim().toLowerCase()));
  if (!rows.length) return null;
  return (
    <Card className="p-5" data-testid="recurring-card">
      <SectionTitle icon={<RotateCw size={15} />} sub="Aufgaben (ohne Daily Aufgaben), die du immer wieder erledigst – seit Beginn">
        Wiederkehrende Aufgaben
      </SectionTitle>
      <div className="mt-3 divide-y divide-line">
        {rows.map((r) => {
          const off = r.estimateMin && r.measuredMin ? r.measuredMin / r.estimateMin - 1 : null;
          return (
            <div key={r.key} className="group/rec grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 py-2.5" data-recurring-title={r.title}>
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2 text-[13px] text-ink">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: cat.color(r.categoryId) }} />
                  <span className="truncate">{r.title}</span>
                </div>
                <div className="text-[11.5px] text-ink-3">
                  {r.count}× erledigt · {r.gap <= 1 ? "fast täglich" : `etwa alle ${num(r.gap)} Tage`}
                  {r.estimateMin !== null && ` · geschätzt ${formatDuration(Math.round(r.estimateMin))}`}
                  {r.measuredMin !== null && (
                    <span title={`Median aus ${r.measuredN} Messungen`}>
                      {` · gemessen ${formatDuration(Math.round(r.measuredMin))}`}
                      {off !== null && Math.abs(off) >= 0.2 && ` (${off > 0 ? "+" : "−"}${pct(Math.abs(off))})`}
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right text-[12px]">
                {r.planned ? (
                  <span className="text-accent-text">eingeplant: {formatRelativeInline(r.planned, today)}</span>
                ) : (
                  <span className={r.due ? "font-medium text-ink" : "text-ink-3"} title={r.due ? "Länger her als sonst" : undefined}>
                    {r.daysSince === 0 ? "heute erledigt" : `vor ${r.daysSince} ${r.daysSince === 1 ? "Tag" : "Tagen"}`}
                    {r.due && " · wieder dran"}
                  </span>
                )}
                {templates && !routine.has(r.title.trim().toLowerCase()) && (
                  <div>
                    <button
                      type="button"
                      onClick={() => makeRoutine(r)}
                      title="Legt eine Daily Aufgabe mit Titel, Kategorie und Dauer an – die Wochentage wählst du danach selbst"
                      className="mt-0.5 inline-flex items-center gap-1 rounded-md px-1 text-[11.5px] text-ink-3 opacity-0 transition hover:bg-surface-2 hover:text-accent-text focus-visible:opacity-100 group-hover/rec:opacity-100"
                    >
                      <Repeat size={11} /> Als Daily anlegen
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Wiederkehrende Aufgabe als Daily anlegen und die neue Vorlage öffnen (Wochentage wählt man dort). */
async function makeRoutine(r: Recurring) {
  let id: number | null = null;
  const ok = await attempt(async () => {
    const tpl = await api.createTemplate(r.title, r.categoryId);
    id = tpl.id;
    // gemessen schlägt geschätzt, auf 5 Minuten gerundet
    const min = r.measuredMin ?? r.estimateMin;
    if (min !== null) await api.setTemplateDuration(tpl.id, Math.max(5, Math.round(min / 5) * 5));
  });
  if (ok && id !== null) useStore.getState().openTemplate(id);
}

// ---------------------------------------------------------------------------
// Zufluss vs. Erledigt
// ---------------------------------------------------------------------------

export function InflowCard({ stats, data, from }: { stats: Stats; data: InsightData; from: string }) {
  const today = stats.today;
  const gran = granularityFor(from, today);
  const flow = useMemo(() => inflow(data, from, today, gran), [data, from, today, gran]);
  const series = [
    { label: "Angelegt", color: CHART.open },
    { label: "Erledigt", color: CHART.done },
  ];
  const cols: Column[] = buckets(stats.days, from, today, gran).map((b) => {
    const f = flow.get(b.key) ?? { created: 0, done: 0 };
    return { key: b.key, label: b.label, title: b.title, values: [f.created, f.done] };
  });
  const created = [...flow.values()].reduce((s, f) => s + f.created, 0);
  const done = [...flow.values()].reduce((s, f) => s + f.done, 0);
  // offene allgemeine Aufgaben: ~12 Punkte über den Zeitraum
  const spark = useMemo(() => {
    const span = Math.max(1, Math.round((new Date(today).getTime() - new Date(from).getTime()) / 86_400_000));
    const step = Math.max(1, Math.round(span / 12));
    const pts: { label: string; value: number }[] = [];
    for (let d = from; d < today; d = addDays(d, step)) pts.push({ label: formatShort(d), value: generalOpenAt(data, d) });
    pts.push({ label: "Heute", value: generalOpenAt(data, today) });
    return pts;
  }, [data, from, today]);
  if (!created && !done) return null;
  const diff = created - done;
  return (
    <Card className="p-5" data-testid="inflow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle icon={<Inbox size={15} />} sub="Neu angelegte gegenüber erledigten Aufgaben (ohne Daily Aufgaben)">
          Zufluss & Erledigt
        </SectionTitle>
        <Legend series={series} />
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_220px]">
        <ColumnChart grouped ariaLabel="Angelegte und erledigte Aufgaben im Verlauf" columns={cols} series={series} height={180} />
        <div className="space-y-4">
          <div className="flex gap-6">
            <MiniStat value={created} label="angelegt" />
            <MiniStat value={done} label="erledigt" />
          </div>
          <div className="text-[12.5px] text-ink-2">
            {diff > 0 ? (
              <>Deine Liste ist um <span className="font-medium text-ink">{diff}</span> gewachsen.</>
            ) : diff < 0 ? (
              <>Du hast <span className="font-medium text-ink">{-diff}</span> mehr erledigt als angelegt.</>
            ) : (
              "Angelegt und erledigt halten sich die Waage."
            )}
          </div>
          <div>
            <div className="mb-1 text-[12px] text-ink-2">
              Allgemeine Aufgaben offen: <span className="tabular font-medium text-ink">{spark[spark.length - 1].value}</span>
            </div>
            <Sparkline points={spark} ariaLabel="Offene allgemeine Aufgaben im Verlauf" />
          </div>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Kategorien (Anteil oder Verlauf)
// ---------------------------------------------------------------------------

const CAT_VIEWS = ["share", "timeline"] as const;

export function CategoriesCard({ stats, data, from }: { stats: Stats; data: InsightData; from: string }) {
  const [view, setView] = useStored<(typeof CAT_VIEWS)[number]>("dailo-categories-view", CAT_VIEWS, "share");
  const cat = useCatName();
  const today = stats.today;
  const gran = granularityFor(from, today);
  const tl = useMemo(() => categoryTimeline(data, from, today, gran), [data, from, today, gran]);
  const series = tl.series.map((s) => ({
    label: s === "other" ? "Andere" : cat.name(s),
    color: s === "other" ? "var(--text-3)" : cat.color(s),
  }));
  const cols: Column[] = buckets(stats.days, from, today, gran).map((b) => ({
    key: b.key, label: b.label, title: b.title, values: tl.values.get(b.key) ?? series.map(() => 0),
  }));
  return (
    <Card className="p-5" data-testid="categories-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle sub={view === "share" ? "Erledigte Aufgaben im Zeitraum" : "Erledigte Aufgaben je Kategorie im Verlauf"}>Kategorien</SectionTitle>
        <Segmented
          label="Kategorien anzeigen als"
          value={view}
          onChange={setView}
          options={[
            { key: "share", label: "Summe" },
            { key: "timeline", label: "Verlauf" },
          ]}
        />
      </div>
      <div className="mt-4">
        {!stats.categories.length ? (
          <Empty>Keine erledigten Aufgaben im Zeitraum.</Empty>
        ) : view === "share" ? (
          <BarList
            rows={stats.categories.slice(0, 8).map((c) => ({
              key: String(c.categoryId),
              label: cat.name(c.categoryId),
              value: c.done,
              color: cat.color(c.categoryId),
              sub: c.minutes ? hoursFmt(c.minutes * 60) : undefined,
            }))}
          />
        ) : (
          <>
            <Legend series={series} />
            <div className="mt-3">
              <ColumnChart ariaLabel="Erledigte Aufgaben je Kategorie im Verlauf" columns={cols} series={series} height={190} />
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Alter offener Aufgaben
// ---------------------------------------------------------------------------

export function OpenAgeCard({ data }: { data: InsightData }) {
  const a = useMemo(() => openAges(data), [data]);
  if (!a.total) return null;
  return (
    <Card className="p-5" data-testid="open-age-card">
      <SectionTitle icon={<Hourglass size={15} />} sub="Allgemeine Aufgaben seit dem Anlegen, liegen gebliebene seit ihrem Tag">
        Wie lange Offenes schon wartet
      </SectionTitle>
      <div className="mt-4 grid gap-6 md:grid-cols-[160px_minmax(0,1fr)]">
        <div className="flex gap-6 md:flex-col md:gap-3">
          <MiniStat value={a.total} label="offen" />
          <MiniStat value={a.median === null ? "–" : `${Math.round(a.median)} ${Math.round(a.median) === 1 ? "Tag" : "Tage"}`} label="typisches Alter" />
        </div>
        <BarList
          rows={AGE_BUCKETS.map((b, i) => ({
            key: b.label,
            label: b.label,
            value: a.counts[i],
            color: CHART.done,
            sub: a.counts[i] ? pct(a.counts[i] / a.total) : undefined,
          }))}
        />
      </div>
    </Card>
  );
}

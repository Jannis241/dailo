import { CalendarRange, CheckCheck, Flame, Repeat, ShieldCheck, Sparkles, Target, Timer, Trophy } from "lucide-react";
import { generateInsights } from "../lib/insights";
import { useMemo, useState, type ReactNode } from "react";
import { BarList, CHART, ColumnChart, Heatmap, Legend, type Column } from "../components/charts";
import { formatDuration } from "../components/Effort";
import { InsightsPanel } from "../components/InsightsPanel";
import { EmptyState, Page, ViewHeader } from "../components/Layout";
import { api } from "../lib/api";
import { categoryColor } from "../lib/colors";
import { addDays, diffDays, formatLong, formatShort, fromIso, range as dateRange, weekdayShort } from "../lib/dates";
import {
  RANGES, buckets, formatHours, granularityFor, heatmap, isActive, isDailyPerfect, isPerfect, num, pct,
  rangeStart, streak, summarize, weekdayProfile, type Range,
} from "../lib/stats";
import { useLive, useStore } from "../lib/store";
import type { Stats } from "../lib/types";

function readRange(): Range {
  try {
    const r = localStorage.getItem("dailo-stats-range");
    if (r && RANGES.some((x) => x.key === r)) return r as Range;
  } catch {
    /* nur Komfort */
  }
  return "30";
}

export function StatsView() {
  const today = useStore((s) => s.today);
  const [range, setRange] = useState<Range>(readRange);
  // Zeitraumbeginn braucht firstUse → erst Gesamtdaten laden, dann den Zeitraum
  const base = useLive(() => api.getStats(null), [today]);
  const from = base ? rangeStart(range, today, base.firstUse, base.days) : null;
  const ranged = useLive(() => (from ? api.getStats(from) : Promise.resolve(null)), [from]);
  const stats = range === "all" ? base : ranged ?? undefined;

  const choose = (r: Range) => {
    setRange(r);
    try {
      localStorage.setItem("dailo-stats-range", r);
    } catch {
      /* nur Komfort */
    }
  };

  const daysWith = base ? diffDays(base.firstUse, today) + 1 : 0;
  const categories = useStore((s) => s.categories);
  const insightData = useLive(() => api.getInsightData(), [today]);
  const templates = useLive(() => api.listTemplates(), []);
  const allInsights = useMemo(
    () => (insightData && templates ? generateInsights(insightData, categories, templates) : null),
    [insightData, templates, categories],
  );

  return (
    <Page wide>
      <ViewHeader
        eyebrow="Statistik"
        title="Dein Fortschritt"
        subtitle={base ? `Seit ${formatLong(base.firstUse, today)} · ${daysWith} ${daysWith === 1 ? "Tag" : "Tage"} mit Dailo` : undefined}
      />
      {allInsights && (
        <div className="mb-6">
          <InsightsPanel insights={allInsights} today={today} />
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg bg-surface-2 p-0.5" role="radiogroup" aria-label="Zeitraum">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              role="radio"
              aria-checked={range === r.key}
              onClick={() => choose(r.key)}
              className={`h-7 rounded-md px-3 text-[12px] font-medium transition-all ${
                range === r.key ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        {from && <span className="text-[12px] text-ink-3">{formatShort(from)} – heute</span>}
      </div>
      {base && stats && from ? <StatsBody all={base} stats={stats} from={from} /> : <div className="min-h-[400px]" />}
    </Page>
  );
}

function StatsBody({ all, stats, from }: { all: Stats; stats: Stats; from: string }) {
  const categories = useStore((s) => s.categories);
  const today = stats.today;
  const catName = (id: number | null) => categories.find((c) => c.id === id)?.name ?? "Ohne Kategorie";
  const sum = useMemo(() => summarize(stats, from), [stats, from]);
  const active = streak(all.days, today, isActive);
  const perfect = streak(all.days, today, isPerfect);
  const daily = streak(all.days, today, isDailyPerfect);
  const hasDailies = all.days.some((d) => d.dailyTotal + d.missed > 0);

  const anything = all.days.some((d) => d.date <= today && d.total + d.missed > 0) || all.generalDone > 0;
  if (!anything)
    return (
      <EmptyState
        icon={<Sparkles size={20} />}
        title="Noch keine Daten"
        text="Sobald du Aufgaben erledigst, erscheinen hier deine Serien, Quoten und Diagramme."
      />
    );

  const diffTotal = stats.difficulty.reduce((a, b) => a + b, 0);
  const avgDifficulty = diffTotal ? stats.difficulty.reduce((a, n, i) => a + n * (i + 1), 0) / diffTotal : null;

  return (
    <div className="space-y-5">
      {/* Serien */}
      <div className="grid gap-3 md:grid-cols-[1.25fr_1fr]">
        <Card className="flex items-center gap-5 p-5">
          <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-text">
            <Flame size={26} />
          </div>
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-ink-2">Aktuelle Serie</div>
            <div className="flex items-baseline gap-2">
              <span className="text-[48px] font-semibold leading-none tracking-[-0.03em] text-ink">{active.current}</span>
              <span className="text-[14px] text-ink-2">{active.current === 1 ? "Tag" : "Tage"} in Folge</span>
            </div>
            <div className="mt-1 text-[12px] text-ink-3">
              mit mindestens einer erledigten Aufgabe · Rekord: {active.best} {active.best === 1 ? "Tag" : "Tage"}
            </div>
          </div>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          <Tile icon={<Target size={14} />} label="Perfekte Serie" value={perfect.current} sub={`Rekord: ${perfect.best}`} hint="Tage in Folge, an denen alles Geplante erledigt wurde" />
          <Tile
            icon={<Repeat size={14} />}
            label="Daily-Serie"
            value={hasDailies ? daily.current : "–"}
            sub={hasDailies ? `Rekord: ${daily.best}` : "noch keine Daily Aufgaben"}
          />
        </div>
      </div>

      {/* Kennzahlen im Zeitraum */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon={<CheckCheck size={14} />} label="Erledigt" value={sum.done.toLocaleString("de-DE")} sub={`von ${sum.planned.toLocaleString("de-DE")} geplanten`} />
        <Tile
          icon={<Target size={14} />}
          label="Erfüllungsquote"
          value={sum.rate === null ? "–" : pct(sum.rate)}
          sub="abgeschlossene Tage"
          meter={sum.rate ?? undefined}
        />
        <Tile icon={<Sparkles size={14} />} label="Ø pro Tag" value={num(sum.avgPerDay)} sub={`${num(sum.avgPerActiveDay)} an aktiven Tagen`} />
        <Tile icon={<CalendarRange size={14} />} label="Aktive Tage" value={sum.activeDays} sub={`von ${sum.calendarDays} Tagen`} />
        <Tile icon={<Timer size={14} />} label="Erledigte Zeit" value={sum.minutesDone ? formatHours(sum.minutesDone) : "–"} sub="laut Schätzungen" />
        <Tile icon={<Trophy size={14} />} label="Perfekte Tage" value={sum.perfectDays} sub="alles geschafft" />
        <Tile icon={<Flame size={14} />} label="Ø Schwierigkeit" value={avgDifficulty ? num(avgDifficulty) : "–"} sub="erledigter Aufgaben" />
        <Tile icon={<CheckCheck size={14} />} label="Unteraufgaben" value={stats.subtasksDone.toLocaleString("de-DE")} sub="abgehakt" />
      </div>

      <History stats={stats} from={from} />

      <Card className="p-5">
        <SectionTitle sub="Wie viel du an jedem Tag der letzten 12 Monate erledigt hast">Aktivitätskalender</SectionTitle>
        <div className="mt-4">
          <Heatmap weeks={heatmap(all.days, today, all.firstUse)} today={today} />
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Weekdays stats={stats} from={from} />
        <Hours stats={stats} />
      </div>

      <Upcoming all={all} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle sub="Erledigte Aufgaben im Zeitraum">Kategorien</SectionTitle>
          <div className="mt-4">
            {stats.categories.length ? (
              <BarList
                rows={stats.categories.slice(0, 8).map((c) => ({
                  key: String(c.categoryId),
                  label: catName(c.categoryId),
                  value: c.done,
                  color: c.categoryId === null ? "var(--text-3)" : categoryColor(categories.find((x) => x.id === c.categoryId)?.color),
                  sub: c.minutes ? formatHours(c.minutes) : undefined,
                }))}
              />
            ) : (
              <Empty>Keine erledigten Aufgaben im Zeitraum.</Empty>
            )}
          </div>
        </Card>
        <Card className="p-5">
          <SectionTitle sub="Erledigte Aufgaben nach Schwierigkeit">Schwierigkeit</SectionTitle>
          <div className="mt-4">
            {diffTotal ? (
              <ColumnChart
                ariaLabel="Erledigte Aufgaben nach Schwierigkeit"
                height={170}
                series={[{ label: "Erledigt", color: CHART.done }]}
                columns={stats.difficulty.map((n, i) => ({
                  key: String(i + 1),
                  label: String(i + 1),
                  title: `Schwierigkeit ${i + 1}`,
                  values: [n],
                }))}
              />
            ) : (
              <Empty>Vergib bei Aufgaben eine Schwierigkeit (1–10), um hier deine Verteilung zu sehen.</Empty>
            )}
          </div>
        </Card>
      </div>

      {stats.templates.length > 0 && <Dailies stats={stats} />}

      <div className="grid grid-cols-3 gap-3">
        <Tile label="Allgemeine Aufgaben offen" value={all.generalOpen} sub={`${stats.generalDone} im Zeitraum erledigt`} />
        <Tile label="Offen von früheren Tagen" value={all.overdueOpen} sub="noch nicht erledigt" />
        <Tile label="Aktive Daily Aufgaben" value={all.activeTemplates} sub="pro Tag" />
      </div>

      <p className="flex items-start gap-2 pt-2 text-[12px] leading-relaxed text-ink-3">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" />
        Alle Statistiken werden ausschließlich lokal aus deinen Aufgaben berechnet. Was du löschst, verschwindet auch hier. Wie lange der Verlauf aufbewahrt wird, legst du in den Einstellungen fest.
      </p>
    </div>
  );
}

function History({ stats, from }: { stats: Stats; from: string }) {
  const gran = granularityFor(from, stats.today);
  const series = [
    { label: "Erledigt", color: CHART.done },
    { label: "Offen geblieben", color: CHART.open },
  ];
  const cols: Column[] = buckets(stats.days, from, stats.today, gran).map((b) => ({
    key: b.key,
    label: b.label,
    title: b.title,
    values: [b.done, b.open],
    note:
      b.key === stats.today
        ? "Heute – der Tag läuft noch"
        : b.done + b.open
          ? `Quote: ${pct(b.done / (b.done + b.open))}`
          : undefined,
  }));
  const todayKey = gran === "day" ? stats.today : undefined;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle sub={gran === "day" ? "pro Tag" : gran === "week" ? "pro Woche" : "pro Monat"}>Verlauf</SectionTitle>
        <Legend series={series} />
      </div>
      <div className="mt-4">
        <ColumnChart ariaLabel="Erledigte und offen gebliebene Aufgaben im Verlauf" columns={cols} series={series} height={210} highlight={todayKey} />
      </div>
    </Card>
  );
}

function Weekdays({ stats, from }: { stats: Stats; from: string }) {
  const profile = weekdayProfile(stats.days, from, stats.today);
  const series = [
    { label: "Ø erledigt", color: CHART.done },
    { label: "Ø offen geblieben", color: CHART.open },
  ];
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <SectionTitle sub="Wann du am meisten zu tun hast">Wochentage</SectionTitle>
      </div>
      <div className="mt-2">
        <Legend series={series} />
      </div>
      <div className="mt-3">
        <ColumnChart
          ariaLabel="Durchschnittliche Aufgaben je Wochentag"
          height={170}
          series={series}
          columns={profile.map((p) => ({
            key: p.label,
            label: p.label,
            title: p.name,
            values: [p.avgDone, p.avgOpen],
            note: p.avgMinutes ? `Ø geplante Zeit: ${formatDuration(Math.round(p.avgMinutes))}` : undefined,
          }))}
        />
      </div>
    </Card>
  );
}

function Hours({ stats }: { stats: Stats }) {
  const total = stats.hours.reduce((a, b) => a + b, 0);
  return (
    <Card className="p-5">
      <SectionTitle sub="Uhrzeit, zu der du Aufgaben abhakst">Tageszeit</SectionTitle>
      <div className="mt-4">
        {total ? (
          <ColumnChart
            ariaLabel="Erledigte Aufgaben nach Uhrzeit"
            height={198}
            series={[{ label: "Erledigt", color: CHART.done }]}
            columns={stats.hours.map((n, h) => ({ key: String(h), label: h % 3 === 0 ? String(h) : "", title: `${h}–${h + 1} Uhr`, values: [n] }))}
          />
        ) : (
          <Empty>Noch keine erledigten Aufgaben im Zeitraum.</Empty>
        )}
      </div>
    </Card>
  );
}

/** Ausblick: geplante Aufgaben und erwartete Dailys der nächsten 14 Tage. */
function Upcoming({ all }: { all: Stats }) {
  const map = new Map(all.days.map((d) => [d.date, d]));
  const days = dateRange(addDays(all.today, 1), 14);
  const series = [
    { label: "Geplante Aufgaben", color: CHART.done },
    { label: "Daily Aufgaben (erwartet)", color: CHART.open },
  ];
  const cols: Column[] = days.map((d) => {
    const s = map.get(d);
    return {
      key: d,
      label: fromIso(d).getDay() === 1 || d === days[0] ? `${weekdayShort(d)} ${fromIso(d).getDate()}.` : weekdayShort(d),
      title: formatShort(d),
      values: [s?.total ?? 0, all.activeTemplates],
      note: s?.minutesPlanned ? `Geschätzt: ${formatDuration(s.minutesPlanned)}` : undefined,
    };
  });
  const planned = days.reduce((a, d) => a + (map.get(d)?.total ?? 0), 0);
  const minutes = days.reduce((a, d) => a + (map.get(d)?.minutesPlanned ?? 0), 0);
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle sub={`${planned} geplante Aufgaben${minutes ? ` · ≈ ${formatHours(minutes)}` : ""} in den nächsten 14 Tagen`}>
          Was auf dich zukommt
        </SectionTitle>
        <Legend series={series} />
      </div>
      <div className="mt-4">
        <ColumnChart ariaLabel="Geplante Aufgaben der nächsten 14 Tage" columns={cols} series={series} height={170} />
      </div>
    </Card>
  );
}

function Dailies({ stats }: { stats: Stats }) {
  const rows = [...stats.templates].sort((a, b) => Number(b.active) - Number(a.active) || b.currentStreak - a.currentStreak);
  return (
    <Card className="p-5">
      <SectionTitle sub="Quote im Zeitraum · Serien insgesamt">Daily Aufgaben</SectionTitle>
      <div className="mt-3 divide-y divide-line">
        {rows.map((t) => {
          const total = t.done + t.missed;
          const q = total ? t.done / total : null;
          return (
            <div key={t.templateId} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_160px_auto] ${t.active ? "" : "opacity-55"}`}>
              <div className="min-w-0">
                <div className="truncate text-[13px] text-ink">{t.title}</div>
                <div className="text-[11.5px] text-ink-3">
                  {t.done} von {total} Tagen{!t.active && " · pausiert"}
                </div>
              </div>
              <div className="col-span-2 flex items-center gap-2.5 sm:col-span-1">
                <div className="h-1.5 flex-1 rounded-full bg-surface-2">
                  <div className="h-1.5 rounded-full bg-[var(--chart-1)]" style={{ width: `${(q ?? 0) * 100}%` }} />
                </div>
                <span className="tabular w-10 text-right text-[12px] text-ink-2">{q === null ? "–" : pct(q)}</span>
              </div>
              <div className="row-start-1 flex items-center gap-1 text-[12px] text-ink-2 sm:col-start-3" title={`Rekord: ${t.bestStreak} Tage`}>
                <Flame size={13} className={t.currentStreak ? "text-accent-text" : "text-ink-3"} />
                <span className="tabular font-medium text-ink">{t.currentStreak}</span>
                <span className="text-ink-3">/ {t.bestStreak}</span>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11.5px] text-ink-3">Flamme: aktuelle Serie / Rekord in Tagen.</p>
    </Card>
  );
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-surface shadow-card ${className}`}>{children}</div>;
}

function SectionTitle({ children, sub, icon }: { children: ReactNode; sub?: string; icon?: ReactNode }) {
  return (
    <div>
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        {icon && <span className="text-accent-text">{icon}</span>}
        {children}
      </h2>
      {sub && <p className="mt-0.5 text-[12px] text-ink-3">{sub}</p>}
    </div>
  );
}

function Tile({
  label, value, sub, icon, hint, meter,
}: { label: string; value: ReactNode; sub?: string; icon?: ReactNode; hint?: string; meter?: number }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-[12px] text-ink-2" title={hint}>
        {icon && <span className="text-ink-3">{icon}</span>}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1.5 text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
      {meter !== undefined && (
        <div className="mt-2 h-1.5 rounded-full bg-surface-2">
          <div className="h-1.5 rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.round(meter * 100)}%` }} />
        </div>
      )}
      {sub && <div className="mt-1 truncate text-[11.5px] text-ink-3">{sub}</div>}
    </Card>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="grid min-h-[140px] place-items-center px-6 text-center text-[12.5px] text-ink-3">{children}</div>;
}

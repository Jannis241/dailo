/** Statistik: Arbeitszeit, Schätzung vs. Realität, Wochenvergleich, Liegezeit, Rekorde. */
import { ArrowDownRight, ArrowUpRight, CalendarClock, Gauge, Hourglass, Medal, Minus, Play, Timer } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { BarList, CHART, ColumnChart, type Column } from "../components/charts";
import { Card, Empty, MiniStat, SectionTitle, SubTitle } from "../components/StatsParts";
import { categoryColor } from "../lib/colors";
import { formatShort } from "../lib/dates";
import { bucketKey, buckets, granularityFor, num, pct } from "../lib/stats";
import { useStore } from "../lib/store";
import type { InsightData, Stats } from "../lib/types";
import { formatWorked } from "../lib/work";
import {
  estimateRows, estimateSummary, formatFactor, leadTimes, planVsWork, records, weekCompare, workSummary,
} from "../lib/workStats";

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WEEKDAY_NAMES = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
/** Stunden mit einer Nachkommastelle für Achsen und Tooltips */
/** Minuten-Werte für Achsen: ab 1 h in Stunden */
const minFmt = (min: number) => (min >= 60 ? `${(min / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })} h` : `${Math.round(min)} min`);
export const hoursFmt = (sec: number) => (sec >= 3600 ? `${(sec / 3600).toLocaleString("de-DE", { maximumFractionDigits: 1 })} h` : `${Math.round(sec / 60)} min`);

export function useCatName() {
  const categories = useStore((s) => s.categories);
  return {
    name: (id: number | null) => categories.find((c) => c.id === id)?.name ?? "Ohne Kategorie",
    color: (id: number | null) => (id === null ? "var(--text-3)" : categoryColor(categories.find((c) => c.id === id)?.color)),
  };
}

// ---------------------------------------------------------------------------
// Wochenvergleich
// ---------------------------------------------------------------------------

export function Delta({
  now, before, better = "up", format, diffFormat = format,
}: { now: number; before: number; better?: "up" | "down"; format: (v: number) => string; diffFormat?: (v: number) => string }) {
  const diff = now - before;
  if (!before && !now) return <span className="text-ink-3">–</span>;
  const same = Math.abs(diff) < 1e-9;
  const good = same ? null : (diff > 0) === (better === "up");
  const Icon = same ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 ${good === null ? "text-ink-3" : good ? "text-success" : "text-ink-2"}`}>
      <Icon size={13} />
      {same ? "gleich" : `${diff > 0 ? "+" : "−"}${diffFormat(Math.abs(diff))}`}
      <span className="text-ink-3">&nbsp;vs. {format(before)}</span>
    </span>
  );
}

export function WeekCompareCard({ all, data }: { all: Stats; data: InsightData }) {
  const w = useMemo(() => weekCompare(all.days, data.work, all.today), [all, data]);
  const { current: c, previous: p } = w;
  if (!c.planned && !p.planned && !c.workSec && !p.workSec) return null;
  const span = w.span === 1 ? "heute" : `Mo – ${WEEKDAYS[w.span - 1]}`;
  const row = (label: string, value: ReactNode, delta: ReactNode) => (
    <div className="min-w-0">
      <div className="text-[12px] text-ink-2">{label}</div>
      <div className="mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
      <div className="tabular mt-0.5 truncate text-[11.5px]">{delta}</div>
    </div>
  );
  return (
    <Card className="p-5" data-testid="week-compare">
      <SectionTitle icon={<CalendarClock size={15} />} sub={`Diese Woche (${span}) gegenüber denselben Tagen der Vorwoche`}>
        Wochenvergleich
      </SectionTitle>
      <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
        {row("Erledigt", c.done, <Delta now={c.done} before={p.done} format={(v) => String(v)} />)}
        {row(
          "Erfüllungsquote",
          c.rate === null ? "–" : pct(c.rate),
          c.rate === null || p.rate === null ? <span className="text-ink-3">{w.span === 1 ? "ab morgen" : "–"}</span> : <Delta now={c.rate * 100} before={p.rate * 100} format={(v) => `${Math.round(v)} %`} diffFormat={(v) => `${Math.round(v)} Pkt.`} />,
        )}
        {row("Arbeitszeit", c.workSec ? hoursFmt(c.workSec) : "–", <Delta now={c.workSec} before={p.workSec} format={hoursFmt} />)}
        {row("Nicht geschafft", c.notDone, <Delta now={c.notDone} before={p.notDone} better="down" format={(v) => String(v)} />)}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Arbeitszeit
// ---------------------------------------------------------------------------

export function WorkSection({ stats, data, from }: { stats: Stats; data: InsightData; from: string }) {
  const today = stats.today;
  const cat = useCatName();
  const sum = useMemo(() => workSummary(data, from, today), [data, from, today]);
  const est = useMemo(() => estimateSummary(estimateRows(data, from, today)), [data, from, today]);
  const plan = useMemo(() => planVsWork(stats.days, data.work, from, today), [stats, data, from, today]);

  if (!data.work.length)
    return (
      <Card className="p-5" data-testid="work-card">
        <SectionTitle icon={<Timer size={15} />}>Arbeitszeit</SectionTitle>
        <p className="mt-2 flex items-center gap-1.5 text-[12.5px] leading-relaxed text-ink-3">
          Starte eine Aufgabe mit <Play size={12} className="inline text-accent-text" /> – dann siehst du hier, wie lange du wirklich arbeitest,
          wann du am konzentriertesten bist und wie gut deine Schätzungen sind.
        </p>
      </Card>
    );

  const gran = granularityFor(from, today);
  const perBucket = new Map<string, number>();
  for (const [d, sec] of sum.days) perBucket.set(bucketKey(d, gran), (perBucket.get(bucketKey(d, gran)) ?? 0) + sec);
  const cols: Column[] = buckets(stats.days, from, today, gran).map((b) => ({
    key: b.key,
    label: b.label,
    title: b.title,
    values: [(perBucket.get(b.key) ?? 0) / 3600],
  }));

  return (
    <>
      <Card className="p-5" data-testid="work-card">
        <SectionTitle icon={<Timer size={15} />} sub={`Gemessene Zeit ${gran === "day" ? "pro Tag" : gran === "week" ? "pro Woche" : "pro Monat"} – so lange arbeitest du wirklich`}>
          Arbeitszeit
        </SectionTitle>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <MiniStat value={sum.totalSec ? hoursFmt(sum.totalSec) : "–"} label="gearbeitet im Zeitraum" />
          <MiniStat value={sum.workDays ? hoursFmt(sum.avgPerWorkDay) : "–"} label={`Ø an ${sum.workDays} Arbeitstagen`} />
          <MiniStat value={sum.sessions} label={`Sitzungen · Ø ${sum.sessions ? formatWorked(sum.avgSessionSec) : "–"}`} />
          <MiniStat value={sum.longest ? formatWorked(sum.longest.sec) : "–"} label="längste Sitzung" />
        </div>
        <div className="mt-5">
          <ColumnChart
            ariaLabel="Gearbeitete Stunden im Verlauf"
            height={170}
            series={[{ label: "Gearbeitet", color: CHART.done }]}
            columns={cols}
            format={(v) => (v >= 1 ? `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} h` : `${Math.round(v * 60)} min`)}
            highlight={gran === "day" ? today : undefined}
          />
        </div>
        {sum.byCategory.length > 0 && (
          <div className="mt-5">
            <SubTitle>Nach Kategorie</SubTitle>
            <BarList
              format={hoursFmt}
              rows={sum.byCategory.slice(0, 6).map((c) => ({
                key: String(c.categoryId),
                label: cat.name(c.categoryId),
                value: c.sec,
                color: cat.color(c.categoryId),
                sub: pct(c.sec / sum.totalSec),
              }))}
            />
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5" data-testid="work-when">
          <SectionTitle sub="Gemessene Arbeitszeit nach Uhrzeit">Wann du arbeitest</SectionTitle>
          <div className="mt-4">
            <ColumnChart
              ariaLabel="Arbeitszeit nach Uhrzeit"
              height={170}
              series={[{ label: "Gearbeitet", color: CHART.done }]}
              format={minFmt}
              columns={sum.byHour.map((sec, h) => ({ key: String(h), label: h % 3 === 0 ? String(h) : "", title: `${h}–${h + 1} Uhr`, values: [sec / 60] }))}
            />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <MiniStat value={peakHours(sum.byHour)} label="deine Kernzeit" />
            <MiniStat
              value={sum.sessionsPerTask === null ? "–" : num(sum.sessionsPerTask)}
              label="Sitzungen pro erledigter Aufgabe"
            />
          </div>
        </Card>
        <Card className="p-5">
          <SectionTitle sub="Ø gearbeitete Zeit je Wochentag">Arbeit je Wochentag</SectionTitle>
          <div className="mt-4">
            <ColumnChart
              ariaLabel="Durchschnittliche Arbeitszeit je Wochentag"
              height={198}
              series={[{ label: "Ø gearbeitet", color: CHART.done }]}
              format={minFmt}
              columns={sum.byWeekday.map((sec, i) => ({ key: WEEKDAYS[i], label: WEEKDAYS[i], title: WEEKDAY_NAMES[i], values: [sec / 60] }))}
            />
          </div>
        </Card>
      </div>

      <Card className="p-5" data-testid="estimate-card">
        <SectionTitle icon={<Gauge size={15} />} sub="Erledigte Aufgaben mit Schätzung und gemessener Zeit">
          Schätzung vs. Realität
        </SectionTitle>
        {est.n < 3 ? (
          <Empty>
            Sobald du ein paar Aufgaben mit geschätzter Dauer gemessen und erledigt hast, siehst du hier, wie gut deine Schätzungen sind
            {est.n ? ` (bisher ${est.n})` : ""}.
          </Empty>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <MiniStat value={formatFactor(est.factor!)} label={est.factor! >= 1 ? "so lange wie geschätzt (typisch)" : "der geschätzten Zeit (typisch)"} />
              <MiniStat value={pct(est.hitShare)} label="gut geschätzt (±25 %)" />
              <MiniStat value={pct(est.underShare)} label="länger gebraucht" />
              <MiniStat value={pct(est.overShare)} label="schneller fertig" />
            </div>
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div>
                <SubTitle>Nach Schwierigkeit</SubTitle>
                <div className="space-y-1.5">
                  {est.byDifficulty.map((d) => (
                    <div key={d.label} className="flex items-baseline justify-between text-[13px]">
                      <span className="text-ink-2">{d.label}</span>
                      <span className="tabular text-ink">
                        {d.factor === null ? <span className="text-ink-3">zu wenig Daten</span> : formatFactor(d.factor)}
                        <span className="ml-2 inline-block w-9 text-right text-[11.5px] text-ink-3">{d.n}×</span>
                      </span>
                    </div>
                  ))}
                </div>
                {est.byCategory.length > 0 && (
                  <>
                    <div className="mt-4" />
                    <SubTitle>Nach Kategorie</SubTitle>
                    <div className="space-y-1.5">
                      {est.byCategory.slice(0, 5).map((c) => (
                        <div key={String(c.categoryId)} className="flex items-baseline justify-between text-[13px]">
                          <span className="inline-flex items-center gap-2 text-ink-2">
                            <span className="size-2 rounded-full" style={{ background: cat.color(c.categoryId) }} />
                            {cat.name(c.categoryId)}
                          </span>
                          <span className="tabular text-ink">
                            {formatFactor(c.factor)}
                            <span className="ml-2 inline-block w-9 text-right text-[11.5px] text-ink-3">{c.n}×</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div>
                <SubTitle>Am stärksten unterschätzt</SubTitle>
                {est.outliers.length ? (
                  <div className="space-y-2">
                    {est.outliers.map((o) => (
                      <div key={o.task.id} className="text-[13px]">
                        <div className="truncate text-ink">{o.task.title}</div>
                        <div className="tabular text-[11.5px] text-ink-3">
                          {formatWorked(o.estimateSec)} geschätzt · {formatWorked(o.actualSec)} gebraucht
                          {o.task.doneAt && ` · ${formatShort(o.task.doneAt.slice(0, 10))}`}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12.5px] text-ink-3">Nichts deutlich unterschätzt – stark!</p>
                )}
              </div>
            </div>
          </>
        )}
        {plan.n >= 3 && (
          <div className="mt-5 border-t border-line pt-4" data-testid="plan-vs-work">
            <SubTitle>Planung vs. Arbeit</SubTitle>
            <p className="text-[13px] leading-relaxed text-ink-2">
              An Tagen mit gemessener Zeit hast du dir im Schnitt <b className="font-semibold text-ink">{hoursFmt(plan.avgPlannedMin * 60)}</b> vorgenommen
              und <b className="font-semibold text-ink">{hoursFmt(plan.avgWorkedMin * 60)}</b> gearbeitet.{" "}
              {plan.overplanned
                ? `An ${plan.overplanned} von ${plan.n} Tagen war deutlich mehr geplant, als du gearbeitet hast.`
                : "Deine Tagesplanung passt gut zu deiner Arbeitszeit."}
            </p>
          </div>
        )}
      </Card>
    </>
  );
}

/** „9–12 Uhr“: das zusammenhängende 3-Stunden-Fenster mit der meisten Arbeit. */
function peakHours(byHour: number[]): string {
  let best = -1;
  let at = 0;
  for (let h = 0; h <= 21; h++) {
    const s = byHour[h] + byHour[h + 1] + byHour[h + 2];
    if (s > best) {
      best = s;
      at = h;
    }
  }
  return best > 0 ? `${at}–${at + 3} Uhr` : "–";
}

// ---------------------------------------------------------------------------
// Liegezeit & Rekorde
// ---------------------------------------------------------------------------

const days = (n: number) => (n === 0 ? "am selben Tag" : n === 1 ? "1 Tag" : `${num(n)} Tage`);

export function LeadAndRecords({ all, data, from }: { all: Stats; data: InsightData; from: string }) {
  const today = all.today;
  const lead = useMemo(() => leadTimes(data, from, today), [data, from, today]);
  const rec = useMemo(() => records(all.days, data, today), [all, data, today]);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5" data-testid="lead-card">
        <SectionTitle icon={<Hourglass size={15} />} sub="Vom Anlegen bis zum Erledigen (ohne Routinen)">
          Liegezeit
        </SectionTitle>
        {lead.n ? (
          <>
            <div className="mt-4 grid grid-cols-3 gap-4">
              <MiniStat value={lead.median === null ? "–" : days(lead.median)} label="typisch (Median)" />
              <MiniStat value={pct(lead.sameDayShare)} label="am selben Tag erledigt" />
              <MiniStat value={lead.generalMedian === null ? "–" : days(lead.generalMedian)} label={`allgemeine Aufgaben (${lead.generalN})`} />
            </div>
            {lead.waiting.length > 0 && (
              <div className="mt-5">
                <SubTitle>Wartet am längsten</SubTitle>
                <div className="space-y-1.5">
                  {lead.waiting.map((w) => (
                    <div key={w.title + w.days} className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="truncate text-ink">{w.title}</span>
                      <span className="tabular shrink-0 text-[12px] text-ink-3">
                        seit {days(w.days)}
                        {w.general ? " · allgemein" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <Empty>Noch keine erledigten Aufgaben im Zeitraum.</Empty>
        )}
      </Card>
      <Card className="p-5" data-testid="records-card">
        <SectionTitle icon={<Medal size={15} />} sub="Deine Bestwerte seit Beginn">
          Persönliche Rekorde
        </SectionTitle>
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5">
          <Record value={rec.mostDone ? `${rec.mostDone.n} Aufgaben` : "–"} label="an einem Tag" when={rec.mostDone && formatShort(rec.mostDone.date)} />
          <Record value={rec.bestWeek ? `${rec.bestWeek.n} Aufgaben` : "–"} label="in einer Woche" when={rec.bestWeek && `Woche ab ${formatShort(rec.bestWeek.start)}`} />
          <Record value={rec.mostWorked ? hoursFmt(rec.mostWorked.sec) : "–"} label="gearbeitet an einem Tag" when={rec.mostWorked && formatShort(rec.mostWorked.date)} />
          <Record
            value={rec.longestSession ? formatWorked(rec.longestSession.sec) : "–"}
            label="längste Fokus-Sitzung"
            when={rec.longestSession && `${rec.longestSession.title} · ${formatShort(rec.longestSession.date)}`}
          />
        </div>
      </Card>
    </div>
  );
}

function Record({ value, label, when }: { value: string; label: string; when: string | null | false }) {
  return (
    <div className="min-w-0">
      <div className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink">{value}</div>
      <div className="text-[12px] text-ink-2">{label}</div>
      {when && <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{when}</div>}
    </div>
  );
}

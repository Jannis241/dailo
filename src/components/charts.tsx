/**
 * Schlanke SVG-Diagramme ohne Bibliothek – passend zu Hell/Dunkel.
 * Regeln: dünne Säulen (≤ 24 px) mit 4 px gerundetem Ende, 2 px Abstand
 * zwischen gestapelten Teilen, feine durchgezogene Gitterlinien, Tooltip bei
 * Hover und Tastaturfokus, Legende ab zwei Reihen, Texte nie in Datenfarbe.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatShort, weekdayShort } from "../lib/dates";
import type { HeatCell } from "../lib/stats";

/** Feste Reihenfolge beim Stapeln: erledigt · übersprungen · offen geblieben. */
export const CHART = {
  done: "var(--chart-1)",
  open: "var(--chart-2)",
  skipped: "var(--chart-3)",
};

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    setWidth(Math.floor(ref.current.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceMax(v: number): number {
  if (v <= 4) return Math.max(2, 2 * Math.ceil(v / 2));
  const pow = 10 ** Math.floor(Math.log10(v));
  // nur Werte, deren Hälfte eine ganze Zahl ist (Achse 0 / Mitte / Max)
  for (const m of [1, 2, 4, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toLocaleString("de-DE", { maximumFractionDigits: 1 }));

/** Rechteck mit gerundeten oberen Ecken, eckig an der Grundlinie. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export interface Series {
  label: string;
  color: string;
}

export interface Column {
  key: string;
  label: string;
  title: string;
  values: number[];
  /** Zusatzzeile im Tooltip */
  note?: string;
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-2">
      {series.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

interface ColumnChartProps {
  columns: Column[];
  series: Series[];
  height?: number;
  ariaLabel: string;
  format?: (v: number) => string;
  /** Spalte, die hervorgehoben wird (z. B. heute) */
  highlight?: string;
}

/** Gestapeltes Säulendiagramm (oder einfaches, bei einer Reihe). */
export function ColumnChart({ columns, series, height = 180, ariaLabel, format = fmt, highlight }: ColumnChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const left = 30;
  const bottom = 22;
  const top = 18;
  const plotW = Math.max(0, width - left);
  const plotH = height - bottom - top;
  const n = Math.max(1, columns.length);
  const slot = plotW / n;
  const barW = Math.max(3, Math.min(24, slot * 0.62));
  const totals = columns.map((c) => c.values.reduce((a, b) => a + b, 0));
  const max = niceMax(Math.max(0, ...totals));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const longest = Math.max(1, ...columns.map((c) => c.label.length));
  const every = Math.max(1, Math.ceil(n / Math.max(1, plotW / (longest * 6.5 + 12))));
  const peak = totals.indexOf(Math.max(...totals));

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} className="overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={width} y1={y(t)} y2={y(t)} stroke="var(--line-strong)" strokeWidth={1} shapeRendering="crispEdges" />
              <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tabular fill-[var(--text-3)] text-[10.5px]">
                {format(t)}
              </text>
            </g>
          ))}
          {columns.map((c, i) => {
            const cx = left + slot * i + slot / 2;
            const x = cx - barW / 2;
            let acc = 0;
            const segs = c.values.map((v, si) => {
              const y0 = y(acc);
              acc += v;
              return { v, si, y1: y(acc), y0 };
            });
            const topIdx = segs.map((s) => s.v > 0).lastIndexOf(true);
            const dim = hover !== null && hover !== i;
            return (
              <g key={c.key} opacity={dim ? 0.45 : 1} style={{ transition: "opacity 120ms" }}>
                {(hover === i || highlight === c.key) && (
                  <rect x={left + slot * i + 1} y={top - 6} width={slot - 2} height={plotH + 6} rx={6} fill="var(--surface-2)" />
                )}
                {segs.map(({ v, si, y0, y1 }) => {
                  if (v <= 0) return null;
                  // 2 px Abstand zum darunterliegenden Teil
                  const gap = si > 0 && segs.slice(0, si).some((s) => s.v > 0) ? 2 : 0;
                  const h = Math.max(1, y0 - y1 - gap);
                  return si === topIdx ? (
                    <path key={si} d={topRounded(x, y1, barW, h, 4)} fill={series[si].color} />
                  ) : (
                    <rect key={si} x={x} y={y1} width={barW} height={h} fill={series[si].color} />
                  );
                })}
                {i === peak && totals[i] > 0 && hover === null && (
                  <text x={cx} y={y(totals[i]) - 6} textAnchor="middle" className="tabular fill-[var(--text-2)] text-[10.5px] font-medium">
                    {format(totals[i])}
                  </text>
                )}
                {i % every === 0 && (
                  <text x={cx} y={height - 6} textAnchor="middle" className={`text-[10.5px] ${highlight === c.key ? "fill-[var(--text)] font-semibold" : "fill-[var(--text-3)]"}`}>
                    {c.label}
                  </text>
                )}
                {/* Trefferfläche: ganze Spalte, auch per Tastatur */}
                <rect
                  x={left + slot * i}
                  y={top - 6}
                  width={slot}
                  height={plotH + 6}
                  fill="transparent"
                  tabIndex={0}
                  role="img"
                  aria-label={`${c.title}: ${series.map((s, si) => `${s.label} ${format(c.values[si] ?? 0)}`).join(", ")}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && columns[hover] && (
        <Tooltip
          x={left + slot * hover + slot / 2}
          y={y(totals[hover])}
          containerWidth={width}
        >
          <div className="mb-1 font-medium text-ink">{columns[hover].title}</div>
          {series.map((s, si) => (
            <div key={s.label} className="flex items-center gap-2 text-ink-2">
              <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
              <span className="flex-1">{s.label}</span>
              <span className="tabular font-medium text-ink">{format(columns[hover].values[si] ?? 0)}</span>
            </div>
          ))}
          {columns[hover].note && <div className="mt-1 text-ink-3">{columns[hover].note}</div>}
        </Tooltip>
      )}
    </div>
  );
}

function Tooltip({ x, y, containerWidth, children }: { x: number; y: number; containerWidth: number; children: ReactNode }) {
  const w = 190;
  const leftPos = Math.max(0, Math.min(containerWidth - w, x - w / 2));
  return (
    <div
      className="pointer-events-none absolute z-20 rounded-lg border border-line-strong bg-surface px-3 py-2 text-[12px] shadow-pop"
      style={{ left: leftPos, bottom: `calc(100% - ${y}px + 10px)`, width: w }}
    >
      {children}
    </div>
  );
}

/** Aktivitätskalender (eine Farbe, hell → dunkel). */
export function Heatmap({ weeks, today }: { weeks: HeatCell[][]; today: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<HeatCell | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const left = 24;
  const top = 16;
  const gap = 3;
  const maxCols = weeks.length;
  const cell = Math.max(8, Math.min(14, Math.floor((width - left) / maxCols) - gap));
  const cols = Math.min(maxCols, Math.floor((width - left) / (cell + gap)));
  const shown = weeks.slice(maxCols - cols);
  const h = top + 7 * (cell + gap);
  const fill = (c: HeatCell) =>
    c.future || c.beforeStart ? "transparent" : c.level === 0 ? "var(--heat-0)" : `var(--heat-${c.level})`;

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={width} height={h} role="img" aria-label="Erledigte Aufgaben pro Tag im letzten Jahr">
          {["Mo", "Mi", "Fr"].map((d, i) => (
            <text key={d} x={0} y={top + (i * 2) * (cell + gap) + cell / 2} dy="0.32em" className="fill-[var(--text-3)] text-[10px]">
              {d}
            </text>
          ))}
          {shown.map((col, ci) => {
            const first = col[0].date;
            const showMonth = ci === 0 ? false : first.slice(8) <= "07";
            return (
              <g key={first}>
                {showMonth && (
                  <text x={left + ci * (cell + gap)} y={10} className="fill-[var(--text-3)] text-[10px]">
                    {new Date(first + "T12:00").toLocaleString("de-DE", { month: "short" })}
                  </text>
                )}
                {col.map((c, ri) => (
                  <rect
                    key={c.date}
                    x={left + ci * (cell + gap)}
                    y={top + ri * (cell + gap)}
                    width={cell}
                    height={cell}
                    rx={2.5}
                    fill={fill(c)}
                    stroke={c.date === today ? "var(--text-2)" : c.future || c.beforeStart ? "var(--line)" : "none"}
                    strokeWidth={c.date === today ? 1.5 : 1}
                    onMouseEnter={() => {
                      setHover(c);
                      setPos({ x: left + ci * (cell + gap) + cell / 2, y: top + ri * (cell + gap) });
                    }}
                    onMouseLeave={() => setHover(null)}
                  />
                ))}
              </g>
            );
          })}
        </svg>
      )}
      <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-ink-3">
        weniger
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className="size-[10px] rounded-[2.5px]" style={{ background: `var(--heat-${l})` }} />
        ))}
        mehr
      </div>
      {hover && !hover.future && (
        <Tooltip x={pos.x} y={pos.y} containerWidth={width}>
          <div className="font-medium text-ink">
            {weekdayShort(hover.date)}, {formatShort(hover.date).split(" ")[1]}
            {hover.date.slice(0, 4)}
          </div>
          <div className="text-ink-2">
            {hover.beforeStart ? "vor deinem Start" : `${hover.done} ${hover.done === 1 ? "Aufgabe" : "Aufgaben"} erledigt`}
          </div>
        </Tooltip>
      )}
    </div>
  );
}

/** Rangliste mit dünnen Balken (Farbe = Identität, z. B. Kategorie). */
export function BarList({ rows, format = fmt }: { rows: { key: string; label: ReactNode; value: number; color: string; sub?: string }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="flex min-w-0 items-center gap-2 truncate text-ink-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />
              <span className="truncate">{r.label}</span>
            </span>
            <span className="tabular shrink-0 text-ink">
              {format(r.value)}
              {r.sub && <span className="ml-1.5 text-[11.5px] text-ink-3">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-surface-2">
            <div className="h-2 rounded-full" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: r.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Erkenntnisse über dich – vollständig lokal berechnet.
 *
 * Keine KI, kein Internet: Jede Erkenntnis ist eine feste Regel, die aus
 * deinen Aufgaben Zahlen berechnet und daraus einen Satz bildet. Eine Regel
 * meldet sich nur, wenn genug Daten vorliegen und der Effekt deutlich ist.
 */
import { addDays, diffDays, formatShort, fromIso, monthName, weekdayName } from "./dates";
import type { Category, FactTask, InsightData, Template } from "./types";

export type InsightTopic = "rhythmus" | "planung" | "routinen" | "fortschritt" | "aufwand" | "kategorien" | "rekorde" | "gewohnheiten";

export const TOPICS: { key: InsightTopic; label: string }[] = [
  { key: "rhythmus", label: "Dein Rhythmus" },
  { key: "planung", label: "Planung" },
  { key: "routinen", label: "Routinen" },
  { key: "fortschritt", label: "Entwicklung" },
  { key: "aufwand", label: "Aufwand" },
  { key: "kategorien", label: "Kategorien" },
  { key: "rekorde", label: "Rekorde & Meilensteine" },
  { key: "gewohnheiten", label: "Gewohnheiten" },
];

export interface Insight {
  /** stabil – damit „schon gesehen“ und „Fakt des Tages“ funktionieren */
  id: string;
  topic: InsightTopic;
  title: string;
  text: string;
  /** wie bemerkenswert (0–1), beeinflusst die Auswahl des Tagesfakts */
  weight: number;
}

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------

const WD = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const WD_PL = ["montags", "dienstags", "mittwochs", "donnerstags", "freitags", "samstags", "sonntags"];
const wdIndex = (iso: string) => (fromIso(iso).getDay() + 6) % 7;
const pct = (x: number) => `${Math.round(x * 100)} %`;
const num = (x: number, d = 1) => x.toLocaleString("de-DE", { maximumFractionDigits: d });
const int = (x: number) => Math.round(x).toLocaleString("de-DE");
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const q = (t: string) => `„${t.length > 38 ? t.slice(0, 36) + "…" : t}“`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const clock = (minutes: number) => {
  const m = Math.round(minutes) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};
const hours = (min: number) => (min < 60 ? `${Math.round(min)} Minuten` : `${num(min / 60)} Stunden`);
const dayLabel = (iso: string) => `${weekdayName(iso)}, ${formatShort(iso).split(" ")[1]}`;
const plural = (n: number, one: string, many: string) => `${int(n)} ${n === 1 ? one : many}`;

/** Minuten seit Mitternacht aus „YYYY-MM-DD HH:MM“ */
const minuteOf = (doneAt: string) => {
  const m = /(\d{1,2}):(\d{2})\s*$/.exec(doneAt);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

interface Planned {
  done: boolean;
  task?: FactTask;
}

interface Ctx {
  today: string;
  firstUse: string;
  start: string;
  tasks: FactTask[];
  /** Tagesaufgaben + verpasste Dailys an abgeschlossenen Tagen (vor heute) */
  closedDays: Map<string, Planned[]>;
  /** abgeschlossene Kalendertage seit Start */
  calendar: string[];
  done: FactTask[];
  timed: (FactTask & { minute: number; doneDate: string })[];
  categories: Category[];
  templates: Template[];
  missedByTpl: Map<number, string[]>;
}

function context(data: InsightData, categories: Category[], templates: Template[]): Ctx {
  const today = data.today;
  const dates = data.tasks.map((t) => t.date).filter((d): d is string => !!d && d < today);
  const start = [data.firstUse, ...dates, ...data.missed.map((m) => m.date)].sort()[0] ?? today;
  const closedDays = new Map<string, Planned[]>();
  for (const t of data.tasks) {
    if (!t.date || t.date >= today) continue;
    const list = closedDays.get(t.date) ?? [];
    list.push({ done: t.done, task: t });
    closedDays.set(t.date, list);
  }
  const missedByTpl = new Map<number, string[]>();
  for (const m of data.missed) {
    if (m.date >= today) continue;
    const list = closedDays.get(m.date) ?? [];
    list.push({ done: false });
    closedDays.set(m.date, list);
    if (m.templateId !== null) missedByTpl.set(m.templateId, [...(missedByTpl.get(m.templateId) ?? []), m.date]);
  }
  const calendar: string[] = [];
  for (let d = start; d < today; d = addDays(d, 1)) calendar.push(d);
  const done = data.tasks.filter((t) => t.done);
  const timed = done
    .filter((t) => t.doneAt)
    .map((t) => ({ ...t, minute: minuteOf(t.doneAt!), doneDate: t.doneAt!.slice(0, 10) }))
    .filter((t) => Number.isFinite(t.minute));
  return { today, firstUse: data.firstUse, start, tasks: data.tasks, closedDays, calendar, done, timed, categories, templates, missedByTpl };
}

const rate = (items: Planned[]) => (items.length ? items.filter((i) => i.done).length / items.length : 0);
const doneOn = (c: Ctx, d: string) => (c.closedDays.get(d) ?? []).filter((p) => p.done).length;
const plannedOn = (c: Ctx, d: string) => (c.closedDays.get(d) ?? []).length;

type Rule = (c: Ctx) => Insight | Insight[] | null;

// ---------------------------------------------------------------------------
// Rhythmus
// ---------------------------------------------------------------------------

const busiestWeekday: Rule = (c) => {
  if (c.calendar.length < 14) return null;
  const load = Array.from({ length: 7 }, () => [] as number[]);
  c.calendar.forEach((d) => load[wdIndex(d)].push(plannedOn(c, d)));
  const avg = load.map(mean);
  const overall = mean(avg);
  if (!overall) return null;
  const max = avg.indexOf(Math.max(...avg));
  const min = avg.indexOf(Math.min(...avg));
  const diff = avg[max] / overall - 1;
  if (diff < 0.12) return null;
  return {
    id: "rhythmus.vollster-tag",
    topic: "rhythmus",
    title: `${WD[max]} ist dein vollster Tag`,
    text: `${WD_PL[max][0].toUpperCase() + WD_PL[max].slice(1)} stehen im Schnitt ${num(avg[max])} Aufgaben an – ${pct(diff)} mehr als an einem durchschnittlichen Tag. Am ruhigsten ist der ${WD[min]} mit ${num(avg[min])}.`,
    weight: clamp(0.4 + diff),
  };
};

const weekdayRate: Rule = (c) => {
  const by = Array.from({ length: 7 }, () => [] as Planned[]);
  c.closedDays.forEach((items, d) => by[wdIndex(d)].push(...items));
  const rates = by.map((items) => (items.length >= 10 ? rate(items) : null));
  const valid = rates.map((r, i) => ({ r, i })).filter((x): x is { r: number; i: number } => x.r !== null);
  if (valid.length < 5) return null;
  valid.sort((a, b) => b.r - a.r);
  const best = valid[0];
  const worst = valid[valid.length - 1];
  if (best.r - worst.r < 0.08) return null;
  return {
    id: "rhythmus.quote-wochentag",
    topic: "rhythmus",
    title: `${WD[best.i]}: deine stärkste Quote`,
    text: `${WD_PL[best.i][0].toUpperCase() + WD_PL[best.i].slice(1)} schaffst du ${pct(best.r)} von dem, was du dir vornimmst. Am schwersten fällt es dir ${WD_PL[worst.i]} mit ${pct(worst.r)}.`,
    weight: clamp(0.35 + (best.r - worst.r) * 2),
  };
};

const chronotype: Rule = (c) => {
  if (c.timed.length < 20) return null;
  const share = (a: number, b: number) => c.timed.filter((t) => t.minute >= a * 60 && t.minute < b * 60).length / c.timed.length;
  const morning = share(5, 12);
  const evening = share(18, 24);
  if (morning >= 0.4)
    return { id: "rhythmus.chronotyp", topic: "rhythmus", title: "Du bist ein Morgenmensch", text: `${pct(morning)} deiner Aufgaben hakst du vor 12 Uhr ab. Der Vormittag ist eindeutig deine produktivste Zeit.`, weight: clamp(morning) };
  if (evening >= 0.4)
    return { id: "rhythmus.chronotyp", topic: "rhythmus", title: "Du bist ein Abendmensch", text: `${pct(evening)} deiner Aufgaben erledigst du nach 18 Uhr. Wenn andere Feierabend machen, legst du richtig los.`, weight: clamp(evening) };
  return { id: "rhythmus.chronotyp", topic: "rhythmus", title: "Über den Tag verteilt", text: `Du erledigst Aufgaben recht gleichmäßig über den Tag: ${pct(morning)} vormittags, ${pct(1 - morning - evening)} nachmittags und ${pct(evening)} abends.`, weight: 0.3 };
};

const peakHour: Rule = (c) => {
  if (c.timed.length < 20) return null;
  const h = Array(24).fill(0);
  c.timed.forEach((t) => h[Math.floor(t.minute / 60)]++);
  let best = 0;
  for (let i = 0; i < 23; i++) if (h[i] + h[i + 1] > h[best] + h[best + 1]) best = i;
  const share = (h[best] + h[best + 1]) / c.timed.length;
  return {
    id: "rhythmus.spitzenzeit",
    topic: "rhythmus",
    title: `Deine Spitzenzeit: ${best}–${best + 2} Uhr`,
    text: `In diesen zwei Stunden hakst du ${pct(share)} aller Aufgaben ab – so viel wie in keinem anderen Zeitfenster.`,
    weight: clamp(share * 2.5),
  };
};

function firstLastByDay(c: Ctx) {
  const byDay = new Map<string, number[]>();
  c.timed.forEach((t) => byDay.set(t.doneDate, [...(byDay.get(t.doneDate) ?? []), t.minute]));
  return [...byDay.entries()].filter(([, m]) => m.length >= 2);
}

const dayStart: Rule = (c) => {
  const days = firstLastByDay(c);
  if (days.length < 10) return null;
  const firsts = days.map(([d, m]) => ({ we: wdIndex(d) >= 5, v: Math.min(...m) }));
  const all = median(firsts.map((f) => f.v));
  const we = firsts.filter((f) => f.we).map((f) => f.v);
  const wk = firsts.filter((f) => !f.we).map((f) => f.v);
  const extra = we.length >= 4 && wk.length >= 6 && median(we) - median(wk) >= 45
    ? ` Am Wochenende lässt du es ruhiger angehen: dann erst gegen ${clock(median(we))} Uhr.`
    : "";
  return { id: "rhythmus.start", topic: "rhythmus", title: `Start in den Tag: ${clock(all)} Uhr`, text: `Deine erste Aufgabe hakst du typischerweise um ${clock(all)} Uhr ab.${extra}`, weight: extra ? 0.55 : 0.35 };
};

const dayEnd: Rule = (c) => {
  const days = firstLastByDay(c);
  if (days.length < 10) return null;
  const lasts = days.map(([, m]) => Math.max(...m));
  const span = median(days.map(([, m]) => Math.max(...m) - Math.min(...m)));
  return {
    id: "rhythmus.feierabend",
    topic: "rhythmus",
    title: `Feierabend gegen ${clock(median(lasts))} Uhr`,
    text: `Die letzte Aufgabe des Tages erledigst du meist um ${clock(median(lasts))} Uhr. Zwischen erster und letzter liegen typischerweise ${hours(span)}.`,
    weight: 0.35,
  };
};

const weekendVsWeekday: Rule = (c) => {
  if (c.calendar.length < 21) return null;
  const wk = c.calendar.filter((d) => wdIndex(d) < 5).map((d) => doneOn(c, d));
  const we = c.calendar.filter((d) => wdIndex(d) >= 5).map((d) => doneOn(c, d));
  if (we.length < 4) return null;
  const a = mean(wk);
  const b = mean(we);
  if (!a) return null;
  if (b < a * 0.65)
    return { id: "rhythmus.wochenende", topic: "rhythmus", title: "Das Wochenende gehört der Erholung", text: `Unter der Woche erledigst du im Schnitt ${num(a)} Aufgaben pro Tag, am Wochenende ${num(b)} – ${pct(1 - b / a)} weniger. Pausen sind wichtig!`, weight: clamp(0.3 + (1 - b / a) / 2) };
  if (b > a * 1.15)
    return { id: "rhythmus.wochenende", topic: "rhythmus", title: "Wochenend-Macher", text: `Am Wochenende erledigst du sogar mehr als unter der Woche: ${num(b)} statt ${num(a)} Aufgaben pro Tag.`, weight: 0.6 };
  return { id: "rhythmus.wochenende", topic: "rhythmus", title: "Gleichmäßig durch die Woche", text: `Ob Wochentag oder Wochenende – du erledigst etwa gleich viel (${num(a)} bzw. ${num(b)} Aufgaben pro Tag).`, weight: 0.3 };
};

const lunchDip: Rule = (c) => {
  if (c.timed.length < 40) return null;
  const h = Array(24).fill(0);
  c.timed.forEach((t) => h[Math.floor(t.minute / 60)]++);
  const day = mean(h.slice(8, 20));
  const lunch = mean(h.slice(12, 14));
  if (!day || lunch > day * 0.6) return null;
  return {
    id: "rhythmus.mittagstief",
    topic: "rhythmus",
    title: "Das Mittagstief ist echt",
    text: lunch < day * 0.1
      ? "Zwischen 12 und 14 Uhr hakst du so gut wie nichts ab – die Mittagspause ist dir heilig."
      : `Zwischen 12 und 14 Uhr hakst du deutlich weniger ab als im Rest des Tages (${pct(1 - lunch / day)} unter dem Schnitt).`,
    weight: 0.45,
  };
};

const nightOwl: Rule = (c) => {
  if (c.timed.length < 20) return null;
  const late = c.timed.filter((t) => t.minute >= 22 * 60 || t.minute < 4 * 60).length / c.timed.length;
  if (late < 0.08) return null;
  return { id: "rhythmus.nachteule", topic: "rhythmus", title: "Nachteule", text: `${pct(late)} deiner Aufgaben erledigst du nach 22 Uhr. Die Nacht ist für dich offenbar noch lange nicht vorbei.`, weight: clamp(0.3 + late * 2) };
};

const mondayFriday: Rule = (c) => {
  const mo: Planned[] = [];
  const fr: Planned[] = [];
  c.closedDays.forEach((items, d) => (wdIndex(d) === 0 ? mo.push(...items) : wdIndex(d) === 4 ? fr.push(...items) : null));
  if (mo.length < 10 || fr.length < 10) return null;
  const a = rate(mo);
  const b = rate(fr);
  if (Math.abs(a - b) < 0.08) return null;
  return a > b
    ? { id: "rhythmus.montag-freitag", topic: "rhythmus", title: "Starker Wochenstart", text: `Montags schaffst du ${pct(a)}, freitags nur noch ${pct(b)}. Zum Wochenende hin lässt die Energie nach.`, weight: 0.5 }
    : { id: "rhythmus.montag-freitag", topic: "rhythmus", title: "Langsamer Wochenstart", text: `Montags schaffst du ${pct(a)}, freitags ${pct(b)}. Du kommst im Laufe der Woche richtig in Fahrt.`, weight: 0.5 };
};

// ---------------------------------------------------------------------------
// Planung
// ---------------------------------------------------------------------------

const sweetSpot: Rule = (c) => {
  const buckets = [
    { label: "1–3", min: 1, max: 3 },
    { label: "4–6", min: 4, max: 6 },
    { label: "7–9", min: 7, max: 9 },
    { label: "10 oder mehr", min: 10, max: Infinity },
  ].map((b) => ({ ...b, items: [] as Planned[], days: 0 }));
  c.closedDays.forEach((items) => {
    const b = buckets.find((x) => items.length >= x.min && items.length <= x.max);
    if (b) {
      b.items.push(...items);
      b.days++;
    }
  });
  const valid = buckets.filter((b) => b.days >= 4);
  if (valid.length < 2) return null;
  const best = [...valid].sort((a, b) => rate(b.items) - rate(a.items))[0];
  const heaviest = valid[valid.length - 1];
  const diff = rate(best.items) - rate(heaviest.items);
  if (best === heaviest || diff < 0.08) return null;
  return {
    id: "planung.sweet-spot",
    topic: "planung",
    title: `Dein Sweet Spot: ${best.label} Aufgaben`,
    text: `An Tagen mit ${best.label} Aufgaben schaffst du ${pct(rate(best.items))}. Bei ${heaviest.label} sind es nur noch ${pct(rate(heaviest.items))} – weniger einplanen bringt dir mehr Erfolgserlebnisse.`,
    weight: clamp(0.5 + diff * 2),
  };
};

const overloadMinutes: Rule = (c) => {
  const days = [...c.closedDays.entries()]
    .map(([, items]) => ({ min: sum(items.map((i) => i.task?.duration ?? 0)), items }))
    .filter((d) => d.min > 0);
  if (days.length < 10) return null;
  const light = days.filter((d) => d.min <= 180).flatMap((d) => d.items);
  const heavy = days.filter((d) => d.min > 240).flatMap((d) => d.items);
  if (light.length < 10 || heavy.length < 10) return null;
  const diff = rate(light) - rate(heavy);
  if (diff < 0.08) return null;
  return {
    id: "planung.ueberlastung",
    topic: "planung",
    title: "Mehr als 4 Stunden sind zu viel",
    text: `An Tagen mit bis zu 3 Stunden geschätzter Arbeit schaffst du ${pct(rate(light))}, bei mehr als 4 Stunden nur ${pct(rate(heavy))}.`,
    weight: clamp(0.45 + diff * 2),
  };
};

const planningHorizon: Rule = (c) => {
  const manual = c.tasks.filter((t) => !t.daily && t.date && t.created);
  if (manual.length < 15) return null;
  const ahead = manual.map((t) => diffDays(t.created, t.date!)).filter((d) => d >= 0);
  const sameDay = ahead.filter((d) => d === 0).length / ahead.length;
  const planned = ahead.filter((d) => d > 0);
  return sameDay >= 0.5
    ? { id: "planung.horizont", topic: "planung", title: "Spontan-Planer", text: `${pct(sameDay)} deiner Aufgaben legst du am selben Tag an, an dem du sie erledigen willst. Wenn du vorausplanst, dann im Schnitt ${num(mean(planned) || 0)} Tage im Voraus.`, weight: 0.45 }
    : { id: "planung.horizont", topic: "planung", title: "Vorausplaner", text: `${pct(1 - sameDay)} deiner Aufgaben planst du im Voraus – im Schnitt ${num(mean(planned))} Tage vorher.`, weight: 0.45 };
};

const aheadVsSpontaneous: Rule = (c) => {
  const manual = c.tasks.filter((t) => !t.daily && t.date && t.date < c.today);
  const same = manual.filter((t) => t.created >= t.date!).map((t) => ({ done: t.done }));
  const ahead = manual.filter((t) => t.created < t.date!).map((t) => ({ done: t.done }));
  if (same.length < 10 || ahead.length < 10) return null;
  const diff = rate(same) - rate(ahead);
  if (Math.abs(diff) < 0.07) return null;
  return diff > 0
    ? { id: "planung.spontan-vs-geplant", topic: "planung", title: "Spontanes klappt besser", text: `Aufgaben, die du am selben Tag anlegst, erledigst du zu ${pct(rate(same))}. Vorausgeplante nur zu ${pct(rate(ahead))} – vielleicht planst du manchmal zu optimistisch.`, weight: clamp(0.45 + Math.abs(diff)) }
    : { id: "planung.spontan-vs-geplant", topic: "planung", title: "Planung zahlt sich aus", text: `Vorausgeplante Aufgaben erledigst du zu ${pct(rate(ahead))}, spontan angelegte nur zu ${pct(rate(same))}.`, weight: clamp(0.45 + Math.abs(diff)) };
};

const plannedPerDay: Rule = (c) => {
  if (c.calendar.length < 7) return null;
  const counts = c.calendar.map((d) => plannedOn(c, d));
  const daily = c.calendar.map((d) => (c.closedDays.get(d) ?? []).filter((p) => !p.task || p.task.daily).length);
  return {
    id: "planung.pro-tag",
    topic: "planung",
    title: `${num(mean(counts))} Aufgaben pro Tag`,
    text: `So viel nimmst du dir im Schnitt pro Tag vor – davon ${num(mean(daily))} Daily Aufgaben und ${num(mean(counts) - mean(daily))} besondere Aufgaben.`,
    weight: 0.25,
  };
};

const estimates: Rule = (c) => {
  const manual = c.tasks.filter((t) => !t.daily);
  if (manual.length < 15) return null;
  const withEst = manual.filter((t) => t.duration);
  const share = withEst.length / manual.length;
  if (!withEst.length)
    return { id: "planung.schaetzungen", topic: "planung", title: "Noch keine Zeitschätzungen", text: "Wenn du bei Aufgaben eine geschätzte Dauer angibst, kann Dailo dir zeigen, ab wie viel geplanter Zeit dein Tag zu voll wird.", weight: 0.15 };
  return {
    id: "planung.schaetzungen",
    topic: "planung",
    title: `Ø ${Math.round(mean(withEst.map((t) => t.duration!)))} Minuten pro Aufgabe`,
    text: `Bei ${pct(share)} deiner Aufgaben schätzt du die Dauer. Im Schnitt planst du ${Math.round(mean(withEst.map((t) => t.duration!)))} Minuten ein; die längste geschätzte Aufgabe dauerte ${hours(Math.max(...withEst.map((t) => t.duration!)))}.`,
    weight: 0.25,
  };
};

// ---------------------------------------------------------------------------
// Routinen (Daily Aufgaben)
// ---------------------------------------------------------------------------

function dailyRecords(c: Ctx) {
  return c.templates.map((tpl) => {
    const doneDates = c.tasks.filter((t) => t.templateId === tpl.id && t.done && t.date && t.date < c.today).map((t) => t.date!);
    const missed = c.missedByTpl.get(tpl.id) ?? [];
    return { tpl, doneDates, missed, total: doneDates.length + missed.length };
  });
}

const dailyBestWorst: Rule = (c) => {
  const recs = dailyRecords(c).filter((r) => r.total >= 7);
  if (recs.length < 2) return null;
  const r = (x: (typeof recs)[number]) => x.doneDates.length / x.total;
  recs.sort((a, b) => r(b) - r(a));
  const out: Insight[] = [
    { id: "routinen.zuverlaessigste", topic: "routinen", title: "Deine zuverlässigste Routine", text: `${q(recs[0].tpl.title)} schaffst du an ${pct(r(recs[0]))} der Tage – ${recs[0].doneDates.length} von ${recs[0].total} Mal.`, weight: clamp(r(recs[0])) },
  ];
  const w = recs[recs.length - 1];
  if (r(w) < 0.75)
    out.push({ id: "routinen.schwaechste", topic: "routinen", title: "Die Routine mit Luft nach oben", text: `${q(w.tpl.title)} klappt an ${pct(r(w))} der Tage. Vielleicht passt sie besser an bestimmten Tagen oder in kleinerer Form?`, weight: clamp(0.4 + (0.75 - r(w))) });
  return out;
};

const dailyMissedWeekday: Rule = (c) => {
  const out: Insight[] = [];
  for (const rec of dailyRecords(c)) {
    if (rec.missed.length < 5 || rec.total < 14) continue;
    const miss = Array(7).fill(0);
    const tot = Array(7).fill(0);
    rec.missed.forEach((d) => {
      miss[wdIndex(d)]++;
      tot[wdIndex(d)]++;
    });
    rec.doneDates.forEach((d) => tot[wdIndex(d)]++);
    const rates = miss.map((m, i) => (tot[i] >= 2 ? m / tot[i] : 0));
    const i = rates.indexOf(Math.max(...rates));
    const overall = rec.missed.length / rec.total;
    if (rates[i] < overall + 0.15) continue;
    out.push({
      id: `routinen.ausfalltag.${rec.tpl.id}`,
      topic: "routinen",
      title: `${rec.tpl.title}: ${WD_PL[i]} schwierig`,
      text: `${q(rec.tpl.title)} fällt ${WD_PL[i]} am häufigsten aus (${miss[i]} von ${tot[i]} Mal). Über alle Wochentage hinweg sind es ${pct(overall)}.`,
      weight: clamp(0.45 + rates[i] - overall),
    });
  }
  return out;
};

const dailyTime: Rule = (c) => {
  const out: Insight[] = [];
  for (const tpl of c.templates) {
    const mins = c.timed.filter((t) => t.templateId === tpl.id).map((t) => t.minute);
    if (mins.length < 7) continue;
    const med = median(mins);
    const spread = median(mins.map((m) => Math.abs(m - med)));
    out.push({
      id: `routinen.uhrzeit.${tpl.id}`,
      topic: "routinen",
      title: `${tpl.title} um ${clock(med)} Uhr`,
      text: spread <= 45
        ? `${q(tpl.title)} erledigst du sehr regelmäßig gegen ${clock(med)} Uhr – meist nur ±${Math.max(5, Math.round(spread))} Minuten Abweichung.`
        : `${q(tpl.title)} erledigst du typischerweise gegen ${clock(med)} Uhr, die Uhrzeit schwankt aber um rund ${hours(spread)}.`,
      weight: spread <= 45 ? 0.45 : 0.3,
    });
  }
  return out;
};

const dailyOverall: Rule = (c) => {
  const recs = dailyRecords(c);
  const done = sum(recs.map((r) => r.doneDates.length));
  const total = sum(recs.map((r) => r.total));
  if (total < 14) return null;
  const perfectDays = [...c.closedDays.values()].filter((items) => {
    const d = items.filter((p) => !p.task || p.task.daily);
    return d.length > 0 && d.every((p) => p.done);
  }).length;
  return {
    id: "routinen.gesamt",
    topic: "routinen",
    title: `${pct(done / total)} deiner Routinen geschafft`,
    text: `Insgesamt hast du ${plural(done, "Daily Aufgabe", "Daily Aufgaben")} erledigt. An ${plural(perfectDays, "Tag", "Tagen")} hast du alle Routinen geschafft.`,
    weight: 0.35,
  };
};

function longestRun(dates: string[]) {
  const s = [...new Set(dates)].sort();
  let best = { len: 0, from: "", to: "" };
  let run = 0;
  let from = "";
  s.forEach((d, i) => {
    if (i > 0 && addDays(s[i - 1], 1) === d) run++;
    else {
      run = 1;
      from = d;
    }
    if (run > best.len) best = { len: run, from, to: d };
  });
  return best;
}

const dailyLongestStreak: Rule = (c) => {
  const recs = dailyRecords(c).map((r) => ({ ...r, run: longestRun(r.doneDates) })).filter((r) => r.run.len >= 5);
  if (!recs.length) return null;
  const top = recs.sort((a, b) => b.run.len - a.run.len)[0];
  return {
    id: "routinen.laengste-serie",
    topic: "routinen",
    title: `${top.run.len} Tage am Stück: ${top.tpl.title}`,
    text: `Deine längste Routine-Serie: ${q(top.tpl.title)} jeden Tag vom ${dayLabel(top.run.from)} bis ${dayLabel(top.run.to)}.`,
    weight: clamp(0.3 + top.run.len / 40),
  };
};

// ---------------------------------------------------------------------------
// Entwicklung
// ---------------------------------------------------------------------------

function doneBetween(c: Ctx, from: string, to: string) {
  return c.done.filter((t) => {
    const d = t.date ?? t.doneAt?.slice(0, 10);
    return d && d >= from && d <= to;
  }).length;
}

const weekTrend: Rule = (c) => {
  if (diffDays(c.start, c.today) < 14) return null;
  const y = addDays(c.today, -1);
  const a = doneBetween(c, addDays(y, -6), y);
  const b = doneBetween(c, addDays(y, -13), addDays(y, -7));
  if (b < 5) return null;
  const ch = (a - b) / b;
  if (Math.abs(ch) < 0.1)
    return { id: "fortschritt.woche", topic: "fortschritt", title: "Konstante Woche", text: `In den letzten 7 Tagen hast du ${a} Aufgaben erledigt – fast genauso viele wie in der Woche davor (${b}).`, weight: 0.3 };
  return ch > 0
    ? { id: "fortschritt.woche", topic: "fortschritt", title: `+${pct(ch)} im Vergleich zur Vorwoche`, text: `In den letzten 7 Tagen hast du ${a} Aufgaben erledigt, in der Woche davor ${b}. Starker Lauf!`, weight: clamp(0.4 + ch) }
    : { id: "fortschritt.woche", topic: "fortschritt", title: `−${pct(-ch)} im Vergleich zur Vorwoche`, text: `In den letzten 7 Tagen hast du ${a} Aufgaben erledigt, in der Woche davor ${b}. Ruhigere Phasen gehören dazu.`, weight: clamp(0.3 - ch / 2) };
};

const monthTrend: Rule = (c) => {
  const t = fromIso(c.today);
  const thisStart = `${c.today.slice(0, 8)}01`;
  const prevDate = new Date(t.getFullYear(), t.getMonth() - 1, 1, 12);
  const prevStart = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}-01`;
  const prevEnd = addDays(thisStart, -1);
  if (c.start > prevStart || t.getDate() < 7) return null;
  const elapsed = diffDays(thisStart, c.today);
  if (elapsed < 6) return null;
  const a = doneBetween(c, thisStart, addDays(c.today, -1)) / elapsed;
  const b = doneBetween(c, prevStart, prevEnd) / (diffDays(prevStart, prevEnd) + 1);
  if (!b) return null;
  const ch = a / b - 1;
  return {
    id: "fortschritt.monat",
    topic: "fortschritt",
    title: `${monthName(t.getMonth())} vs. ${monthName(prevDate.getMonth())}`,
    text: Math.abs(ch) < 0.08
      ? `Im ${monthName(t.getMonth())} erledigst du bisher etwa so viel pro Tag wie im ${monthName(prevDate.getMonth())} (${num(a)} vs. ${num(b)}).`
      : `Im ${monthName(t.getMonth())} erledigst du bisher ${num(a)} Aufgaben pro Tag – ${pct(Math.abs(ch))} ${ch > 0 ? "mehr" : "weniger"} als im ${monthName(prevDate.getMonth())} (${num(b)}).`,
    weight: clamp(0.3 + Math.abs(ch)),
  };
};

const sinceStart: Rule = (c) => {
  if (c.calendar.length < 75) return null;
  const first = c.calendar.slice(0, 30);
  const last = c.calendar.slice(-30);
  const a = mean(first.map((d) => doneOn(c, d)));
  const b = mean(last.map((d) => doneOn(c, d)));
  const ra = rate(first.flatMap((d) => c.closedDays.get(d) ?? []));
  const rb = rate(last.flatMap((d) => c.closedDays.get(d) ?? []));
  if (!a) return null;
  const ch = b / a - 1;
  return {
    id: "fortschritt.seit-start",
    topic: "fortschritt",
    title: ch >= 0 ? "Du bist besser geworden" : "Etwas ruhiger als am Anfang",
    text: `In deinen ersten 30 Tagen hast du ${num(a)} Aufgaben pro Tag erledigt (Quote ${pct(ra)}), in den letzten 30 Tagen ${num(b)} (Quote ${pct(rb)}).`,
    weight: clamp(0.45 + Math.abs(ch)),
  };
};

const bestWeek: Rule = (c) => {
  if (c.calendar.length < 21) return null;
  const weeks = new Map<string, number>();
  c.calendar.forEach((d) => {
    const ws = addDays(d, -wdIndex(d));
    weeks.set(ws, (weeks.get(ws) ?? 0) + doneOn(c, d));
  });
  const [ws, n] = [...weeks.entries()].sort((a, b) => b[1] - a[1])[0];
  if (n < 10) return null;
  return { id: "rekorde.beste-woche", topic: "rekorde", title: `Beste Woche: ${n} Aufgaben`, text: `Deine produktivste Woche begann am ${dayLabel(ws)} – ${n} erledigte Aufgaben in sieben Tagen.`, weight: 0.4 };
};

const bestMonth: Rule = (c) => {
  if (c.calendar.length < 60) return null;
  const months = new Map<string, number>();
  c.calendar.forEach((d) => months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) ?? 0) + doneOn(c, d)));
  const [m, n] = [...months.entries()].sort((a, b) => b[1] - a[1])[0];
  return { id: "rekorde.bester-monat", topic: "rekorde", title: `Bester Monat: ${monthName(Number(m.slice(5)) - 1)}`, text: `Im ${monthName(Number(m.slice(5)) - 1)} ${m.slice(0, 4)} hast du ${int(n)} Aufgaben erledigt – mehr als in jedem anderen Monat.`, weight: 0.4 };
};

const consistency: Rule = (c) => {
  const active = c.calendar.map((d) => doneOn(c, d)).filter((n) => n > 0);
  if (active.length < 14) return null;
  const m = mean(active);
  const sd = Math.sqrt(mean(active.map((x) => (x - m) ** 2)));
  const cv = sd / m;
  if (cv < 0.35)
    return { id: "fortschritt.gleichmaessigkeit", topic: "fortschritt", title: "Bemerkenswert gleichmäßig", text: `Dein Pensum schwankt kaum: An aktiven Tagen erledigst du fast immer zwischen ${Math.max(0, Math.round(m - sd))} und ${Math.round(m + sd)} Aufgaben.`, weight: 0.45 };
  if (cv > 0.7)
    return { id: "fortschritt.gleichmaessigkeit", topic: "fortschritt", title: "Phasenarbeiter", text: `Dein Pensum schwankt stark – mal ${Math.max(...active)} Aufgaben an einem Tag, mal nur eine. Du arbeitest eher in Schüben.`, weight: 0.45 };
  return null;
};

const comeback: Rule = (c) => {
  const zero = c.calendar.filter((d, i) => i < c.calendar.length - 1 && doneOn(c, d) === 0 && plannedOn(c, d) > 0);
  if (zero.length < 3) return null;
  const after = mean(zero.map((d) => doneOn(c, addDays(d, 1))));
  const avg = mean(c.calendar.map((d) => doneOn(c, d)));
  if (after < avg * 1.05) return null;
  return { id: "fortschritt.comeback", topic: "fortschritt", title: "Starke Comebacks", text: `Nach einem Tag ohne erledigte Aufgabe legst du richtig los: Am Tag danach schaffst du im Schnitt ${num(after)} – mehr als an einem normalen Tag (${num(avg)}).`, weight: 0.5 };
};

// ---------------------------------------------------------------------------
// Aufwand
// ---------------------------------------------------------------------------

const difficultyRate: Rule = (c) => {
  const closed = c.tasks.filter((t) => t.date && t.date < c.today && t.difficulty);
  const easy = closed.filter((t) => t.difficulty! <= 3);
  const hard = closed.filter((t) => t.difficulty! >= 8);
  if (easy.length < 6 || hard.length < 6) return null;
  const a = rate(easy);
  const b = rate(hard);
  if (Math.abs(a - b) < 0.07)
    return { id: "aufwand.schwierigkeit-quote", topic: "aufwand", title: "Schwierigkeit schreckt dich nicht ab", text: `Leichte Aufgaben erledigst du zu ${pct(a)}, schwere (8–10) zu ${pct(b)} – fast kein Unterschied.`, weight: 0.5 };
  return a > b
    ? { id: "aufwand.schwierigkeit-quote", topic: "aufwand", title: "Schwere Aufgaben bleiben öfter liegen", text: `Leichte Aufgaben (1–3) erledigst du zu ${pct(a)}, schwere (8–10) nur zu ${pct(b)}. Große Brocken in Unteraufgaben zu teilen kann helfen.`, weight: clamp(0.45 + (a - b)) }
    : { id: "aufwand.schwierigkeit-quote", topic: "aufwand", title: "Du wächst an Herausforderungen", text: `Schwere Aufgaben (8–10) erledigst du sogar häufiger (${pct(b)}) als leichte (${pct(a)}).`, weight: 0.6 };
};

const hardTime: Rule = (c) => {
  const hard = c.timed.filter((t) => (t.difficulty ?? 0) >= 7);
  const easy = c.timed.filter((t) => t.difficulty !== null && t.difficulty <= 4);
  if (hard.length < 8 || easy.length < 8) return null;
  const a = median(hard.map((t) => t.minute));
  const b = median(easy.map((t) => t.minute));
  if (Math.abs(a - b) < 60) return null;
  return a < b
    ? { id: "aufwand.uhrzeit", topic: "aufwand", title: "Schweres zuerst", text: `Anspruchsvolle Aufgaben erledigst du typischerweise schon gegen ${clock(a)} Uhr, leichte eher gegen ${clock(b)} Uhr. Du nimmst dir die harten Brocken vor, solange die Energie da ist.`, weight: 0.55 }
    : { id: "aufwand.uhrzeit", topic: "aufwand", title: "Erst warm werden", text: `Leichte Aufgaben erledigst du meist gegen ${clock(b)} Uhr, schwere erst gegen ${clock(a)} Uhr.`, weight: 0.5 };
};

const hardestWeekday: Rule = (c) => {
  const by = Array.from({ length: 7 }, () => [] as number[]);
  c.tasks.forEach((t) => t.date && t.difficulty && by[wdIndex(t.date)].push(t.difficulty));
  if (by.some((x) => x.length < 4)) return null;
  const avg = by.map(mean);
  const i = avg.indexOf(Math.max(...avg));
  const j = avg.indexOf(Math.min(...avg));
  if (avg[i] - avg[j] < 0.8) return null;
  return { id: "aufwand.schwerster-tag", topic: "aufwand", title: `${WD[i]}: die schwersten Aufgaben`, text: `${WD_PL[i][0].toUpperCase() + WD_PL[i].slice(1)} planst du die anspruchsvollsten Aufgaben ein (Ø Schwierigkeit ${num(avg[i])}), ${WD_PL[j]} die leichtesten (Ø ${num(avg[j])}).`, weight: 0.4 };
};

const durationRate: Rule = (c) => {
  const closed = c.tasks.filter((t) => t.date && t.date < c.today && t.duration && !t.daily);
  const short = closed.filter((t) => t.duration! <= 15);
  const long = closed.filter((t) => t.duration! >= 60);
  if (short.length < 6 || long.length < 6) return null;
  const a = rate(short);
  const b = rate(long);
  if (Math.abs(a - b) < 0.07) return null;
  return {
    id: "aufwand.dauer-quote",
    topic: "aufwand",
    title: a > b ? "Kurzes geht leichter von der Hand" : "Lange Aufgaben ziehst du durch",
    text: `Kurze Aufgaben (bis 15 Minuten) schaffst du zu ${pct(a)}, lange (ab 1 Stunde) zu ${pct(b)}.`,
    weight: clamp(0.4 + Math.abs(a - b)),
  };
};

const totalTime: Rule = (c) => {
  const min = sum(c.done.map((t) => t.duration ?? 0));
  if (min < 600) return null;
  const days = min / 60 / 8;
  return {
    id: "aufwand.gesamtzeit",
    topic: "aufwand",
    title: `${num(min / 60, 0)} Stunden erledigt`,
    text: `Laut deinen Schätzungen hast du ${num(min / 60, 0)} Stunden an Aufgaben erledigt – das entspricht ${num(days)} vollen Arbeitstagen à 8 Stunden.`,
    weight: 0.4,
  };
};

const avgDifficulty: Rule = (c) => {
  const d = c.done.filter((t) => t.difficulty).map((t) => t.difficulty!);
  if (d.length < 15) return null;
  const counts = Array(10).fill(0);
  d.forEach((x) => counts[x - 1]++);
  const mode = counts.indexOf(Math.max(...counts)) + 1;
  return { id: "aufwand.schnitt", topic: "aufwand", title: `Ø Schwierigkeit ${num(mean(d))}`, text: `Deine erledigten Aufgaben haben im Schnitt die Schwierigkeit ${num(mean(d))}. Am häufigsten vergibst du eine ${mode}.`, weight: 0.25 };
};

// ---------------------------------------------------------------------------
// Kategorien
// ---------------------------------------------------------------------------

const catName = (c: Ctx, id: number | null) => c.categories.find((x) => x.id === id)?.name;

const topCategory: Rule = (c) => {
  const done = c.done.filter((t) => t.categoryId !== null && catName(c, t.categoryId));
  if (done.length < 15) return null;
  const counts = new Map<number, number>();
  done.forEach((t) => counts.set(t.categoryId!, (counts.get(t.categoryId!) ?? 0) + 1));
  const [id, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return { id: "kategorien.top", topic: "kategorien", title: `${catName(c, id)} dominiert`, text: `${pct(n / done.length)} deiner erledigten Aufgaben mit Kategorie gehören zu ${q(catName(c, id)!)} – ${int(n)} insgesamt.`, weight: 0.35 };
};

const categoryRates: Rule = (c) => {
  const closed = c.tasks.filter((t) => t.date && t.date < c.today && t.categoryId !== null && catName(c, t.categoryId));
  const by = new Map<number, FactTask[]>();
  closed.forEach((t) => by.set(t.categoryId!, [...(by.get(t.categoryId!) ?? []), t]));
  const valid = [...by.entries()].filter(([, l]) => l.length >= 8).map(([id, l]) => ({ id, r: rate(l) }));
  if (valid.length < 2) return null;
  valid.sort((a, b) => b.r - a.r);
  const best = valid[0];
  const worst = valid[valid.length - 1];
  if (best.r - worst.r < 0.08) return null;
  return {
    id: "kategorien.quote",
    topic: "kategorien",
    title: `${catName(c, best.id)} läuft am besten`,
    text: `Aufgaben aus ${q(catName(c, best.id)!)} erledigst du zu ${pct(best.r)}, aus ${q(catName(c, worst.id)!)} nur zu ${pct(worst.r)}.`,
    weight: clamp(0.4 + best.r - worst.r),
  };
};

const categoryWeekday: Rule = (c) => {
  const out: Insight[] = [];
  const by = new Map<number, number[]>();
  c.tasks.forEach((t) => {
    if (!t.date || t.daily || t.categoryId === null || !catName(c, t.categoryId)) return;
    const arr = by.get(t.categoryId) ?? Array(7).fill(0);
    arr[wdIndex(t.date)]++;
    by.set(t.categoryId, arr);
  });
  for (const [id, arr] of by) {
    const total = sum(arr);
    if (total < 12) continue;
    const i = arr.indexOf(Math.max(...arr));
    const share = arr[i] / total;
    if (share < 0.27) continue;
    out.push({ id: `kategorien.wochentag.${id}`, topic: "kategorien", title: `${catName(c, id)} ist ${WD[i]}-Sache`, text: `${pct(share)} deiner ${q(catName(c, id)!)}-Aufgaben landen auf einem ${WD[i]}.`, weight: clamp(0.3 + share) });
  }
  return out;
};

const categoryTrend: Rule = (c) => {
  if (c.calendar.length < 60) return null;
  const cut = addDays(c.today, -30);
  const recent = c.tasks.filter((t) => !t.daily && t.date && t.date >= cut && t.date < c.today && t.categoryId !== null);
  const before = c.tasks.filter((t) => !t.daily && t.date && t.date < cut && t.categoryId !== null);
  if (recent.length < 15 || before.length < 15) return null;
  let best: { id: number; ch: number; a: number; b: number } | null = null;
  for (const cat of c.categories) {
    const a = recent.filter((t) => t.categoryId === cat.id).length / recent.length;
    const b = before.filter((t) => t.categoryId === cat.id).length / before.length;
    if (!best || Math.abs(a - b) > Math.abs(best.ch)) best = { id: cat.id, ch: a - b, a, b };
  }
  if (!best || Math.abs(best.ch) < 0.08) return null;
  return {
    id: "kategorien.trend",
    topic: "kategorien",
    title: `${catName(c, best.id)} ${best.ch > 0 ? "nimmt zu" : "tritt in den Hintergrund"}`,
    text: `In den letzten 30 Tagen gehörten ${pct(best.a)} deiner Aufgaben zu ${q(catName(c, best.id)!)} – davor waren es ${pct(best.b)}.`,
    weight: clamp(0.35 + Math.abs(best.ch)),
  };
};

// ---------------------------------------------------------------------------
// Rekorde & Meilensteine
// ---------------------------------------------------------------------------

const recordDay: Rule = (c) => {
  let best = { d: "", n: 0 };
  c.calendar.forEach((d) => {
    const n = doneOn(c, d);
    if (n > best.n) best = { d, n };
  });
  if (best.n < 4) return null;
  return { id: "rekorde.tag", topic: "rekorde", title: `Rekordtag: ${best.n} Aufgaben`, text: `Am ${dayLabel(best.d)} hast du ${best.n} Aufgaben erledigt – dein bisher produktivster Tag.`, weight: 0.45 };
};

const longestStreak: Rule = (c) => {
  const active = c.calendar.filter((d) => doneOn(c, d) > 0);
  const run = longestRun(active);
  if (run.len < 5) return null;
  return { id: "rekorde.serie", topic: "rekorde", title: `Längste Serie: ${run.len} Tage`, text: `Vom ${dayLabel(run.from)} bis ${dayLabel(run.to)} hast du jeden einzelnen Tag mindestens eine Aufgabe erledigt.`, weight: clamp(0.35 + run.len / 60) };
};

const MILESTONES = [50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 5000, 7500, 10000, 20000];
const milestone: Rule = (c) => {
  const n = c.done.length;
  if (n < 20) return null;
  const reached = [...MILESTONES].reverse().find((m) => n >= m);
  const next = MILESTONES.find((m) => m > n);
  const perDay = c.calendar.length ? doneBetween(c, addDays(c.today, -30), addDays(c.today, -1)) / 30 : 0;
  const eta = next && perDay > 0 ? Math.ceil((next - n) / perDay) : null;
  return {
    id: "rekorde.meilenstein",
    topic: "rekorde",
    title: `${int(n)} Aufgaben erledigt`,
    text: `${reached ? `Du hast die ${int(reached)}er-Marke geknackt. ` : ""}${next ? `Noch ${int(next - n)} bis zur ${int(next)}${eta ? ` – bei deinem aktuellen Tempo in etwa ${plural(eta, "Tag", "Tagen")}` : ""}.` : ""}`,
    weight: next && next - n <= 25 ? 0.8 : 0.4,
  };
};

const daysWithDailo: Rule = (c) => {
  const n = diffDays(c.firstUse, c.today) + 1;
  if (n < 7) return null;
  const active = c.calendar.filter((d) => doneOn(c, d) > 0).length;
  const round = [30, 50, 100, 150, 200, 250, 300, 365, 500, 730, 1000].find((r) => r === n);
  return {
    id: "rekorde.tage",
    topic: "rekorde",
    title: round ? `Jubiläum: ${n} Tage Dailo!` : `Tag ${int(n)} mit Dailo`,
    text: `Seit dem ${dayLabel(c.firstUse)} planst du mit Dailo. An ${plural(active, "Tag", "Tagen")} davon hast du etwas erledigt – das sind ${pct(active / Math.max(1, c.calendar.length))}.`,
    weight: round ? 0.9 : 0.25,
  };
};

const perfectDays: Rule = (c) => {
  const perfect = [...c.closedDays.entries()].filter(([, items]) => items.length > 0 && items.every((p) => p.done));
  if (perfect.length < 3) return null;
  const by = Array(7).fill(0);
  perfect.forEach(([d]) => by[wdIndex(d)]++);
  const i = by.indexOf(Math.max(...by));
  return { id: "rekorde.perfekt", topic: "rekorde", title: `${perfect.length} perfekte Tage`, text: `${plural(perfect.length, "Tag", "Tage")}, an denen du wirklich alles geschafft hast – die meisten davon an einem ${WD[i]}.`, weight: 0.4 };
};

// ---------------------------------------------------------------------------
// Gewohnheiten
// ---------------------------------------------------------------------------

const classicTask: Rule = (c) => {
  const counts = new Map<string, { title: string; n: number; done: number }>();
  c.tasks.filter((t) => !t.daily && t.date).forEach((t) => {
    const key = t.title.trim().toLowerCase();
    const e = counts.get(key) ?? { title: t.title.trim(), n: 0, done: 0 };
    e.n++;
    if (t.done) e.done++;
    counts.set(key, e);
  });
  const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  if (!top || top.n < 4) return null;
  return { id: "gewohnheiten.klassiker", topic: "gewohnheiten", title: `Dein Klassiker: ${top.title}`, text: `${q(top.title)} hast du schon ${top.n}-mal eingeplant und ${top.done}-mal erledigt. Vielleicht ein Kandidat für eine feste Routine?`, weight: 0.45 };
};

const subtasksEffect: Rule = (c) => {
  const closed = c.tasks.filter((t) => t.date && t.date < c.today && !t.daily);
  const withSub = closed.filter((t) => t.subtasks > 0);
  const without = closed.filter((t) => t.subtasks === 0);
  if (withSub.length < 6 || without.length < 6) return null;
  const a = rate(withSub);
  const b = rate(without);
  const subsDone = sum(c.tasks.map((t) => t.subtasksDone));
  if (Math.abs(a - b) < 0.07)
    return { id: "gewohnheiten.unteraufgaben", topic: "gewohnheiten", title: `${int(subsDone)} Unteraufgaben abgehakt`, text: `Aufgaben mit Unteraufgaben erledigst du etwa genauso oft wie ohne (${pct(a)} vs. ${pct(b)}).`, weight: 0.25 };
  return {
    id: "gewohnheiten.unteraufgaben",
    topic: "gewohnheiten",
    title: a > b ? "Kleine Schritte wirken" : "Große Pläne, weniger Erfolg",
    text: a > b
      ? `Aufgaben, die du in Unteraufgaben zerlegst, erledigst du zu ${pct(a)} – ohne Unteraufgaben nur zu ${pct(b)}.`
      : `Aufgaben mit Unteraufgaben erledigst du zu ${pct(a)}, einfache zu ${pct(b)}. Vielleicht sind die zerlegten Aufgaben einfach die größeren Projekte.`,
    weight: clamp(0.45 + Math.abs(a - b)),
  };
};

const notesUsage: Rule = (c) => {
  const manual = c.tasks.filter((t) => !t.daily);
  if (manual.length < 20) return null;
  const share = manual.filter((t) => t.notes).length / manual.length;
  if (share < 0.05)
    return { id: "gewohnheiten.notizen", topic: "gewohnheiten", title: "Kurz und knapp", text: "Notizen brauchst du kaum – deine Aufgabentitel sprechen offenbar für sich.", weight: 0.2 };
  return { id: "gewohnheiten.notizen", topic: "gewohnheiten", title: share >= 0.3 ? "Gründlicher Notierer" : "Notizen bei Bedarf", text: `Zu ${pct(share)} deiner Aufgaben schreibst du dir Notizen auf.`, weight: 0.2 };
};

const generalWait: Rule = (c) => {
  const general = c.done.filter((t) => !t.date && t.doneAt);
  if (general.length < 2) return null;
  const waits = general.map((t) => Math.max(0, diffDays(t.created, t.doneAt!.slice(0, 10))));
  return { id: "gewohnheiten.allgemein-wartezeit", topic: "gewohnheiten", title: `Allgemeine Aufgaben: ${Math.round(median(waits))} Tage Wartezeit`, text: `Aufgaben ohne festen Tag erledigst du typischerweise ${plural(Math.round(median(waits)), "Tag", "Tage")} nachdem du sie notiert hast.`, weight: 0.35 };
};

const oldestGeneral: Rule = (c) => {
  const open = c.tasks.filter((t) => !t.date && !t.done).sort((a, b) => a.created.localeCompare(b.created));
  if (!open.length) return null;
  const age = diffDays(open[0].created, c.today);
  if (age < 14) return null;
  return { id: "gewohnheiten.aelteste-allgemein", topic: "gewohnheiten", title: `Wartet seit ${age} Tagen`, text: `${q(open[0].title)} steht schon seit ${age} Tagen in deinen allgemeinen Aufgaben. Vielleicht ist heute ein guter Tag dafür?`, weight: clamp(0.35 + age / 120) };
};

const oldestOverdue: Rule = (c) => {
  const open = c.tasks.filter((t) => !t.daily && !t.done && t.date && t.date < c.today).sort((a, b) => a.date!.localeCompare(b.date!));
  if (open.length < 1) return null;
  const age = diffDays(open[0].date!, c.today);
  if (age < 3) return null;
  return { id: "gewohnheiten.liegengeblieben", topic: "gewohnheiten", title: `${plural(open.length, "Aufgabe", "Aufgaben")} liegen geblieben`, text: `Von früheren Tagen ${open.length === 1 ? "ist noch eine Aufgabe" : `sind noch ${open.length} Aufgaben`} offen – die älteste, ${q(open[0].title)}, seit ${age} Tagen. Erledigen, neu einplanen oder loslassen?`, weight: clamp(0.3 + open.length / 20) };
};

// ---------------------------------------------------------------------------

const RULES: Rule[] = [
  busiestWeekday, weekdayRate, chronotype, peakHour, dayStart, dayEnd, weekendVsWeekday, lunchDip, nightOwl, mondayFriday,
  sweetSpot, overloadMinutes, planningHorizon, aheadVsSpontaneous, plannedPerDay, estimates,
  dailyBestWorst, dailyMissedWeekday, dailyTime, dailyOverall, dailyLongestStreak,
  weekTrend, monthTrend, sinceStart, consistency, comeback,
  difficultyRate, hardTime, hardestWeekday, durationRate, totalTime, avgDifficulty,
  topCategory, categoryRates, categoryWeekday, categoryTrend,
  recordDay, longestStreak, bestWeek, bestMonth, milestone, daysWithDailo, perfectDays,
  classicTask, subtasksEffect, notesUsage, generalWait, oldestGeneral, oldestOverdue,
];

/** Alle Erkenntnisse, die sich aus den vorhandenen Daten ableiten lassen. */
export function generateInsights(data: InsightData, categories: Category[], templates: Template[]): Insight[] {
  const c = context(data, categories, templates);
  const out: Insight[] = [];
  for (const rule of RULES) {
    try {
      const r = rule(c);
      if (Array.isArray(r)) out.push(...r);
      else if (r) out.push(r);
    } catch {
      // eine fehlerhafte Regel darf die anderen nie verhindern
    }
  }
  return out
    .map((i) => ({ ...i, text: i.text.replace(/\.\.(?=\s|$)/g, ".") }))
    .filter((i) => i.text && !/NaN|undefined|Infinity/.test(i.text + i.title));
}

// ---------------------------------------------------------------------------
// Fakt des Tages
// ---------------------------------------------------------------------------

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Reihenfolge für „Fakt des Tages“ und „Neuer Fakt“: pro Tag stabil gemischt,
 * bemerkenswerte Erkenntnisse bevorzugt, kürzlich gezeigte ans Ende.
 */
export function dailyOrder(insights: Insight[], today: string, recentlyShown: string[]): Insight[] {
  const recent = new Set(recentlyShown);
  const score = (i: Insight) => {
    const r = (hash(`${today}|${i.id}`) % 1000) / 1000;
    return r * (0.5 + i.weight) - (recent.has(i.id) ? 10 : 0);
  };
  return [...insights].sort((a, b) => score(b) - score(a));
}

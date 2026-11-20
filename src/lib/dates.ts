/** Alle Datumswerte sind lokale Kalendertage im Format YYYY-MM-DD. */

const pad = (n: number) => String(n).padStart(2, "0");

export function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parst YYYY-MM-DD als lokales Datum (12:00 Uhr, damit Sommerzeit-Wechsel nie den Tag verschieben). */
export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function localToday(): string {
  return toIso(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = fromIso(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}

/** Differenz in ganzen Kalendertagen (b - a). */
export function diffDays(a: string, b: string): number {
  return Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / 86_400_000);
}

export function range(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

const WEEKDAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const WEEKDAYS_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];
const MONTHS_SHORT = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];

export const weekdayName = (iso: string) => WEEKDAYS[fromIso(iso).getDay()];
export const weekdayShort = (iso: string) => WEEKDAYS_SHORT[fromIso(iso).getDay()];
export const monthName = (month0: number) => MONTHS[month0];
export const monthShort = (iso: string) => MONTHS_SHORT[fromIso(iso).getMonth()];
export const dayOfMonth = (iso: string) => fromIso(iso).getDate();
export const WEEKDAY_HEADERS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** „Mittwoch, 18. November“ (+ Jahr, wenn nicht das aktuelle) */
export function formatLong(iso: string, today: string): string {
  const d = fromIso(iso);
  const sameYear = d.getFullYear() === fromIso(today).getFullYear();
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}${sameYear ? "" : " " + d.getFullYear()}`;
}

/** „Fr 22.11.“ */
export function formatShort(iso: string): string {
  const d = fromIso(iso);
  return `${WEEKDAYS_SHORT[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}

/** „Heute“, „Morgen“, „Gestern“ oder „Fr 22.11.“ */
export function formatRelative(iso: string, today: string): string {
  const diff = diffDays(today, iso);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Morgen";
  if (diff === -1) return "Gestern";
  return formatShort(iso);
}

/**
 * Fensterbeginn der rollierenden 7-Tage-Leiste, die `iso` enthält.
 * Die Fenster sind an „heute“ ausgerichtet: heute, heute+7, heute-7 …
 */
export function windowStartFor(iso: string, today: string): string {
  const diff = diffDays(today, iso);
  const offset = Math.floor(diff / 7) * 7;
  return addDays(today, offset);
}

/** Tage eines Monats für ein Kalenderraster (Wochen beginnen Montag). `null` = Leerfeld. */
export function monthGrid(year: number, month0: number): (string | null)[] {
  const first = new Date(year, month0, 1, 12);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month0 + 1, 0, 12).getDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(toIso(new Date(year, month0, d, 12)));
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** Wie `formatRelative`, aber kleingeschrieben für den Satzinneren Gebrauch: „auf morgen“. */
export function formatRelativeInline(iso: string, today: string): string {
  const r = formatRelative(iso, today);
  return ["Heute", "Morgen", "Gestern"].includes(r) ? r.toLowerCase() : r;
}

// ---------------------------------------------------------------------------
// Wochentage einer Daily-Vorlage: Bitmaske, Bit 0 = Montag … Bit 6 = Sonntag
// ---------------------------------------------------------------------------

export const ALL_WEEKDAYS = 127;
export const WEEKDAY_LETTERS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** Bit des Wochentags eines Datums (Montag = 1, Sonntag = 64) */
export const weekdayBit = (iso: string) => 1 << ((fromIso(iso).getDay() + 6) % 7);

/** Ist die Vorlage an diesem Tag dran? */
export const onWeekday = (weekdays: number, iso: string) => (weekdays & weekdayBit(iso)) !== 0;

/** „jeden Tag“, „Mo–Fr“, „Sa + So“ oder „Mo · Mi · Fr“ */
export function weekdaysLabel(weekdays: number): string {
  if ((weekdays & ALL_WEEKDAYS) === ALL_WEEKDAYS) return "jeden Tag";
  if (weekdays === 31) return "Mo–Fr";
  if (weekdays === 96) return "Sa + So";
  return WEEKDAY_LETTERS.filter((_, i) => weekdays & (1 << i)).join(" · ");
}

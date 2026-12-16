/**
 * Kalender der Welt: reine Daten und Rechnung.
 *
 * Weltzeit = ganze Minuten seit Beginn des absoluten Jahres 1, Tag 1, 00:00. Ein Tag hat 24 Stunden.
 * Die Rechnung entspricht Wayfarer 1, damit übernommene Daten dieselben Tage ergeben.
 */

export const MINUTES_PER_DAY = 1440;

export interface MonthDef {
  name: string;
  days: number;
  /** Zusätzliche Tage in Schaltjahren. */
  leapDays: number;
}

export interface EraDef {
  id: string;
  /** Kürzel hinter der Jahreszahl, z. B. „n. Gr.“. */
  label: string;
  /** Angezeigtes Jahr = absolutes Jahr − offset. */
  offset: number;
}

export interface MoonDef {
  id: string;
  name: string;
  /** Umlaufzeit in Minuten. */
  period: number;
  /** Ein Zeitpunkt, an dem Neumond war. */
  anchor: number;
  color: string;
}

export type LeapRule = 'none' | 'gregorian';

export interface CalendarDef {
  name: string;
  months: MonthDef[];
  weekdays: string[];
  /** „gregorian“: Schaltjahr, wenn das Jahr durch 4, aber nicht durch 100 (außer 400) teilbar ist. */
  leapRule: LeapRule;
  /** Ein bekannter Tag (Tage seit Beginn) und sein Wochentag. */
  weekdayAnchor: { day: number; weekday: number };
  /** Zeitrechnungen; die erste ist die Hauptanzeige. */
  eras: EraDef[];
  moons: MoonDef[];
}

/** Kalender und „heute“ der Welt, gespeichert in der Projektdatei. */
export interface World {
  calendar: CalendarDef | null;
  /** Jetzt in der Welt (Weltzeit in Minuten). */
  now: number;
  /** Zeit vor dem letzten Zeitsprung – zum Zurücknehmen. */
  previousNow: number | null;
  /** Aufenthaltsort der Gruppe (eine Seite). */
  placeId: string | null;
}

export const EMPTY_WORLD: World = { calendar: null, now: 0, previousNow: null, placeId: null };

export interface DateParts {
  year: number;
  /** 0-basiert. */
  month: number;
  /** 1-basiert. */
  day: number;
}

export interface DateInfo extends DateParts {
  weekday: number;
  dayIndex: number;
  hour: number;
  minute: number;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export function isLeapYear(cal: CalendarDef, year: number): boolean {
  if (cal.leapRule === 'none') return false;
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function monthLength(cal: CalendarDef, year: number, month: number): number {
  const def = cal.months[month];
  if (!def) return 0;
  return def.days + (isLeapYear(cal, year) ? def.leapDays : 0);
}

const commonYearLength = (cal: CalendarDef) => cal.months.reduce((n, m) => n + m.days, 0);
const leapExtra = (cal: CalendarDef) => cal.months.reduce((n, m) => n + m.leapDays, 0);

export function yearLength(cal: CalendarDef, year: number): number {
  return commonYearLength(cal) + (isLeapYear(cal, year) ? leapExtra(cal) : 0);
}

/** Tage vor dem 1. Tag des absoluten Jahres. */
export function daysBeforeYear(cal: CalendarDef, year: number): number {
  const y = year - 1;
  const leaps = cal.leapRule === 'gregorian' ? Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) : 0;
  return commonYearLength(cal) * y + leapExtra(cal) * leaps;
}

/** Tagesnummer (seit Beginn) eines Datums. */
export function dayIndexOfDate(cal: CalendarDef, p: DateParts): number {
  let days = daysBeforeYear(cal, p.year);
  for (let m = 0; m < p.month; m++) days += monthLength(cal, p.year, m);
  return days + p.day - 1;
}

export function weekdayOfDay(cal: CalendarDef, dayIndex: number): number {
  const n = cal.weekdays.length;
  if (n === 0) return 0;
  return mod(dayIndex - cal.weekdayAnchor.day + cal.weekdayAnchor.weekday, n);
}

export const dayIndexOf = (time: number) => Math.floor(time / MINUTES_PER_DAY);

export function fromDayIndex(cal: CalendarDef, dayIndex: number): DateInfo {
  const day0 = Math.max(0, dayIndex);
  const common = commonYearLength(cal);
  const average = common + (cal.leapRule === 'gregorian' ? leapExtra(cal) * 0.2425 : 0);
  let year = Math.max(1, Math.floor(day0 / Math.max(1, average)) + 1);
  while (year > 1 && daysBeforeYear(cal, year) > day0) year--;
  while (daysBeforeYear(cal, year + 1) <= day0) year++;
  let rest = day0 - daysBeforeYear(cal, year);
  let month = 0;
  while (month < cal.months.length - 1 && rest >= monthLength(cal, year, month)) {
    rest -= monthLength(cal, year, month);
    month++;
  }
  return { year, month, day: rest + 1, weekday: weekdayOfDay(cal, day0), dayIndex: day0, hour: 0, minute: 0 };
}

export function fromTime(cal: CalendarDef, time: number): DateInfo {
  const t = Math.max(0, Math.floor(time));
  const d = fromDayIndex(cal, dayIndexOf(t));
  const minuteOfDay = t - d.dayIndex * MINUTES_PER_DAY;
  return { ...d, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60 };
}

/** Monat, der `offset` Monate von year/month entfernt liegt. Nie vor Jahr 1. */
export function shiftMonth(cal: CalendarDef, year: number, month: number, offset: number): { year: number; month: number } {
  const n = cal.months.length;
  const total = Math.max(0, (year - 1) * n + month + offset);
  return { year: Math.floor(total / n) + 1, month: total % n };
}

// ── Anzeige ────────────────────────────────────────────────────────────────

export function primaryEra(cal: CalendarDef): EraDef {
  return cal.eras[0] ?? { id: 'abs', label: '', offset: 0 };
}

export function formatYear(cal: CalendarDef, year: number, era: EraDef = primaryEra(cal)): string {
  const shown = year - era.offset;
  return `${shown}${era.label ? ` ${era.label}` : ''}`;
}

/**
 * Das Jahr hinter einem Monatsnamen ohne Tag („Tauwind 701 AD“). Ohne Kürzel der Zeitrechnung „im Jahr 701“ – sonst
 * stünde „Monat 1 1“ da, und man wüsste nicht, ob die Zahl ein Tag oder ein Jahr ist (dieselbe Regel wie in der Zeitleiste).
 */
export function formatYearAfterMonth(cal: CalendarDef, year: number, era: EraDef = primaryEra(cal)): string {
  return era.label ? formatYear(cal, year, era) : `im Jahr ${formatYear(cal, year, era)}`;
}

/** „17. Tauwind 701 AD“ */
export function formatDate(cal: CalendarDef, d: DateParts, era?: EraDef): string {
  return `${d.day}. ${cal.months[d.month]?.name ?? ''} ${formatYear(cal, d.year, era)}`;
}

/** „Windtag, 17. Tauwind 701 AD“ */
export function formatLongDate(cal: CalendarDef, dayIndex: number): string {
  const d = fromDayIndex(cal, dayIndex);
  const wd = cal.weekdays[d.weekday];
  return `${wd ? `${wd}, ` : ''}${formatDate(cal, d)}`;
}

// ── Monatsraster ───────────────────────────────────────────────────────────

export interface DayCell {
  dayIndex: number;
  day: number;
  inMonth: boolean;
}

export interface MonthGrid {
  year: number;
  month: number;
  weeks: (DayCell | null)[][];
}

/** Wochen eines Monats; Tage davor und danach füllen die erste und letzte Woche auf. */
export function monthGrid(cal: CalendarDef, year: number, month: number): MonthGrid {
  const width = Math.max(1, cal.weekdays.length);
  const first = dayIndexOfDate(cal, { year, month, day: 1 });
  const length = monthLength(cal, year, month);
  const lead = weekdayOfDay(cal, first);
  const rows = Math.max(1, Math.ceil((lead + length) / width));
  const start = first - lead;
  const weeks: (DayCell | null)[][] = [];
  for (let row = 0; row < rows; row++) {
    const week: (DayCell | null)[] = [];
    for (let col = 0; col < width; col++) {
      const dayIndex = start + row * width + col;
      if (dayIndex < 0) {
        week.push(null);
        continue;
      }
      const inMonth = dayIndex >= first && dayIndex < first + length;
      week.push({ dayIndex, inMonth, day: inMonth ? dayIndex - first + 1 : fromDayIndex(cal, dayIndex).day });
    }
    weeks.push(week);
  }
  return { year, month, weeks };
}

// ── Monde ──────────────────────────────────────────────────────────────────

export const MOON_PHASES = [
  'Neumond',
  'Zunehmende Sichel',
  'Erstes Viertel',
  'Zunehmender Mond',
  'Vollmond',
  'Abnehmender Mond',
  'Letztes Viertel',
  'Abnehmende Sichel',
] as const;

/** Phase als Anteil des Umlaufs: 0 = Neumond, 0,5 = Vollmond. */
export function moonFraction(moon: MoonDef, time: number): number {
  return mod(time - moon.anchor, moon.period) / moon.period;
}

export function moonPhaseIndex(moon: MoonDef, time: number): number {
  return Math.floor(moonFraction(moon, time) * 8 + 0.5) % 8;
}

/** Fällt Voll- oder Neumond in diesen Tag? */
export function moonEventOnDay(moon: MoonDef, dayIndex: number): 'full' | 'new' | null {
  const start = dayIndex * MINUTES_PER_DAY;
  const f0 = moonFraction(moon, start);
  const span = MINUTES_PER_DAY / moon.period;
  const hits = (target: number) => mod(target - f0, 1) < span;
  if (hits(0.5)) return 'full';
  if (hits(0)) return 'new';
  return null;
}

/** Anker so wählen, dass der Mond zum Zeitpunkt `time` in Phase `index` (0–7) steht. */
export function moonAnchorForPhase(moon: MoonDef, time: number, index: number): number {
  return Math.round(time - (mod(index, 8) / 8) * moon.period);
}

// ── Bearbeiten ─────────────────────────────────────────────────────────────

/** Ein neuer Kalender: nur Gerüst, die Namen gibt der Spielleiter. */
export function newCalendar(): CalendarDef {
  return {
    name: 'Kalender',
    months: Array.from({ length: 12 }, (_, i) => ({ name: `Monat ${i + 1}`, days: 30, leapDays: 0 })),
    weekdays: Array.from({ length: 7 }, (_, i) => `Tag ${i + 1}`),
    leapRule: 'none',
    weekdayAnchor: { day: 0, weekday: 0 },
    eras: [],
    moons: [],
  };
}

/** Den Wochentag eines Tages festlegen; alle anderen Tage folgen daraus. */
export function withWeekdayOn(cal: CalendarDef, dayIndex: number, weekday: number): CalendarDef {
  return { ...cal, weekdayAnchor: { day: dayIndex, weekday: mod(weekday, Math.max(1, cal.weekdays.length)) } };
}

/** Wie `offset` sein muss, damit das absolute Jahr `absYear` als `shown` angezeigt wird. */
export function eraOffsetFor(absYear: number, shown: number): number {
  return absYear - shown;
}

/** Das gleiche Datum nach einer Änderung am Kalender: Jahr, Monat und Tag bleiben, so weit es geht. */
export function keepDate(before: CalendarDef, after: CalendarDef, time: number): number {
  const d = fromTime(before, time);
  const month = Math.min(d.month, after.months.length - 1);
  const day = Math.min(d.day, Math.max(1, monthLength(after, d.year, month)));
  return dayIndexOfDate(after, { year: d.year, month, day }) * MINUTES_PER_DAY + d.hour * 60 + d.minute;
}

// ── Einlesen ───────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, fallback: number, min = -Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.round(v)) : fallback;
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);

/** Kalender aus gespeicherten Daten lesen; Unbrauchbares wird zu Vorgaben, nie zu einem Fehler. */
export function reviveCalendar(raw: unknown): CalendarDef | null {
  if (!isRecord(raw)) return null;
  const months = Array.isArray(raw.months)
    ? raw.months.filter(isRecord).map((m, i) => ({
        name: str(m.name, `Monat ${i + 1}`),
        days: int(m.days, 30, 1),
        leapDays: int(m.leapDays, 0, 0),
      }))
    : [];
  if (months.length === 0) return null;
  const weekdays = Array.isArray(raw.weekdays) ? raw.weekdays.filter((w): w is string => typeof w === 'string') : [];
  const anchor = isRecord(raw.weekdayAnchor) ? raw.weekdayAnchor : {};
  return {
    name: str(raw.name, 'Kalender'),
    months,
    weekdays: weekdays.length > 0 ? weekdays : ['Tag'],
    leapRule: raw.leapRule === 'gregorian' ? 'gregorian' : 'none',
    weekdayAnchor: { day: int(anchor.day, 0), weekday: int(anchor.weekday, 0, 0) },
    eras: Array.isArray(raw.eras)
      ? raw.eras.filter(isRecord).map((e, i) => ({ id: str(e.id, `era-${i}`), label: str(e.label, ''), offset: int(e.offset, 0) }))
      : [],
    moons: Array.isArray(raw.moons)
      ? raw.moons.filter(isRecord).map((m, i) => ({
          id: str(m.id, `moon-${i}`),
          name: str(m.name, 'Mond'),
          period: int(m.period, 28 * MINUTES_PER_DAY, 60),
          anchor: int(m.anchor, 0),
          color: str(m.color, '#d8d2c4'),
        }))
      : [],
  };
}

export function reviveWorld(raw: unknown): World {
  if (!isRecord(raw)) return EMPTY_WORLD;
  return {
    calendar: reviveCalendar(raw.calendar),
    now: int(raw.now, 0, 0),
    previousNow: typeof raw.previousNow === 'number' && Number.isFinite(raw.previousNow) ? Math.max(0, Math.round(raw.previousNow)) : null,
    placeId: typeof raw.placeId === 'string' && raw.placeId !== '' ? raw.placeId : null,
  };
}

// ── Zeit vergehen lassen ───────────────────────────────────────────────────

/** Zeit auf `to` stellen; der alte Stand bleibt zum Zurücknehmen. */
export function advanceTo(world: World, to: number): World {
  const now = Math.max(0, Math.round(to));
  return now === world.now ? world : { ...world, now, previousNow: world.now };
}

/** Den letzten Zeitsprung zurücknehmen (nur einen). */
export function undoAdvance(world: World): World {
  return world.previousNow === null ? world : { ...world, now: world.previousNow, previousNow: null };
}

/** Nächster Zeitpunkt mit dieser Uhrzeit – heute, wenn sie noch kommt, sonst morgen. */
export function nextTimeOfDay(time: number, hour: number, minute = 0): number {
  const target = Math.floor(time / MINUTES_PER_DAY) * MINUTES_PER_DAY + hour * 60 + minute;
  return target > time ? target : target + MINUTES_PER_DAY;
}

/** „13:05“ */
export function formatClock(time: number): string {
  const m = mod(time, MINUTES_PER_DAY);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Kalender aus Wayfarer 1: eine Sicherung (…json mit `campaign` und `state`), die `campaign.json`
 * oder die `state.json` aus dem Kampagnenordner. Gibt zurück, was die Datei enthält.
 */
export function readWayfarer1(raw: unknown): { calendar: CalendarDef | null; now: number | null } {
  if (!isRecord(raw)) return { calendar: null, now: null };
  const campaign = isRecord(raw.campaign) ? raw.campaign : raw;
  const state = isRecord(raw.state) ? raw.state : raw;
  const calendar = reviveCalendar(campaign.calendar);
  const now = typeof state.now === 'number' && Number.isFinite(state.now) && state.now >= 0 ? Math.round(state.now) : null;
  return { calendar, now };
}

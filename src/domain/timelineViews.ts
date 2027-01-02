/**
 * Rechnung für die drei Ansichten einer Zeitleiste wie in LegendKeeper: Zeitstrahl (zweistufiges Lineal, Maßstab,
 * Karten in Zeilen), Liste (Abstände „50 Jahre später“, Dauer) und Kalender (Monatsraster mit Leisten über mehrere
 * Tage). Reine Funktionen; die Komponenten zeichnen nur.
 */
import { MINUTES_PER_DAY, moonFraction, monthLength, primaryEra, weekdayOfDay, yearLength, type CalendarDef, type MoonDef } from './calendar';
import {
  addYears, compareRank, dateAt, EARTH_MOON, fitView, formatHistoryDate, itemEnd, laneOf, packRows, rowFinder, shownYear, sortedItems, timeAtDate, withYear,
  type HistoryDate, type LaneSize, type PageTimeline, type TimelineItem, type TimelinePrecision, type TimeView,
} from './timelineTab';

/** Ereignisse der sichtbaren Gruppen. Ausblenden versteckt nur die Anzeige; Zeitalter bleiben immer sichtbar. */
export function visibleItems(t: PageTimeline, hidden: ReadonlySet<string>): TimelineItem[] {
  if (hidden.size === 0) return t.items;
  return t.items.filter((i) => i.era || !hidden.has(laneOf(t, i) ?? ''));
}

const two = (n: number) => String(n).padStart(2, '0');
const averageYearDays = (cal: CalendarDef) =>
  Math.max(1, yearLength(cal, 1) + (cal.leapRule === 'gregorian' ? (yearLength(cal, 4) - yearLength(cal, 1)) * 0.2425 : 0));

const abbreviate = (name: string): string => {
  const n = name.replace(/\s+/g, ' ').trim();
  // Eine Zahl am Ende bleibt („Monat 9“ → „Mon 9“) – sonst hießen alle zwölf Monate eines neuen Kalenders „Mon“.
  const numbered = /^(.*\D)\s*(\d+)$/.exec(n);
  if (numbered) {
    const head = (numbered[1] as string).trim();
    return `${head.length <= 3 ? head : head.slice(0, 3)} ${numbered[2] as string}`;
  }
  return n.length <= 3 ? n : n.slice(0, 3);
};

/**
 * Kurzform eines Monatsnamens („Januar“ → „Jan“, „Monat 9“ → „Mon 9“). Mit `all` (allen Monatsnamen des Kalenders)
 * bleibt ein Name ganz, wenn seine Kurzform mit der eines anderen Monats zusammenfiele („Juni“/„Juli“ → „Jun“/„Jul“
 * bleibt, „Tauwind“/„Taunacht“ → beide ganz).
 */
export function shortMonth(name: string, all: readonly string[] = []): string {
  const short = abbreviate(name);
  const clash = all.some((other) => other !== name && abbreviate(other) === short);
  return clash ? name.replace(/\s+/g, ' ').trim() : short;
}

// ── Lineal ─────────────────────────────────────────────────────────────────

export type RulerKind = 'year' | 'month' | 'day' | 'hour' | 'minute';
export interface RulerUnit {
  kind: RulerKind;
  n: number;
}

export interface RulerTick {
  time: number;
  /** Beginn des nächsten Abschnitts – die Beschriftung darf bis dorthin reichen. */
  end: number;
  label: string;
}

export interface Ruler {
  /** Obere Stufe: die große Einheit (weiß, Beschriftung klebt links). */
  upper: RulerTick[];
  /** Untere Stufe: die kleine Einheit (gedämpft); bei Jahren nur Zwischenlinien ohne Text. */
  lower: RulerTick[];
  lowerLabelled: boolean;
  /** Einheit der unteren Stufe – auf sie rastet das Ziehen. */
  unit: RulerUnit;
  scale: TimelineScale;
}

const YEAR_STEPS = (() => {
  const out: number[] = [];
  for (let p = 1; p <= 1e10; p *= 10) out.push(p, 2 * p, 5 * p);
  return out;
})();

/** Ungefähre Länge einer Einheit in Minuten (zum Abschätzen der Breite). */
export function unitMinutes(cal: CalendarDef, u: RulerUnit): number {
  const year = averageYearDays(cal) * MINUTES_PER_DAY;
  switch (u.kind) {
    case 'year':
      return year * u.n;
    case 'month':
      return (year / Math.max(1, cal.months.length)) * u.n;
    case 'day':
      return MINUTES_PER_DAY * u.n;
    case 'hour':
      return 60 * u.n;
    case 'minute':
      return u.n;
  }
}

/** Kleine Einheiten von fein nach grob, mit der Breite, die ihre Beschriftung mindestens braucht. */
const LOWER_LADDER: { unit: RulerUnit; min: number }[] = [
  { unit: { kind: 'minute', n: 1 }, min: 48 },
  { unit: { kind: 'minute', n: 5 }, min: 48 },
  { unit: { kind: 'minute', n: 15 }, min: 48 },
  { unit: { kind: 'minute', n: 30 }, min: 48 },
  { unit: { kind: 'hour', n: 1 }, min: 48 },
  { unit: { kind: 'hour', n: 3 }, min: 48 },
  { unit: { kind: 'hour', n: 6 }, min: 48 },
  { unit: { kind: 'day', n: 1 }, min: 30 },
  { unit: { kind: 'day', n: 2 }, min: 56 },
  { unit: { kind: 'day', n: 5 }, min: 56 },
  { unit: { kind: 'month', n: 1 }, min: 84 },
  { unit: { kind: 'month', n: 3 }, min: 76 },
  { unit: { kind: 'month', n: 6 }, min: 76 },
];

const UPPER_MIN = 110;
const LINE_MIN = 22;

/** Abstand in Pixeln, den eine Einheit bei diesem Ausschnitt einnimmt. */
const pxOf = (cal: CalendarDef, v: TimeView, width: number, u: RulerUnit) => (unitMinutes(cal, u) / Math.max(1, v.to - v.from)) * width;

/** Welche Einheiten das Lineal bei diesem Ausschnitt nimmt. */
export function rulerUnits(cal: CalendarDef, v: TimeView, width: number): { upper: RulerUnit; lower: RulerUnit; lowerLabelled: boolean } {
  const fit = LOWER_LADDER.find((s) => pxOf(cal, v, width, s.unit) >= s.min);
  if (fit) {
    const k = fit.unit.kind;
    const upper: RulerUnit = k === 'minute' ? { kind: 'hour', n: 1 } : k === 'hour' ? { kind: 'day', n: 1 } : k === 'day' ? { kind: 'month', n: 1 } : { kind: 'year', n: 1 };
    return { upper, lower: fit.unit, lowerLabelled: true };
  }
  const upperN = YEAR_STEPS.find((n) => pxOf(cal, v, width, { kind: 'year', n }) >= UPPER_MIN) ?? (YEAR_STEPS[YEAR_STEPS.length - 1] as number);
  const lowerN = [upperN / 10, upperN / 5, upperN / 4, upperN / 2]
    .filter((n) => Number.isInteger(n) && n >= 1)
    .find((n) => pxOf(cal, v, width, { kind: 'year', n }) >= LINE_MIN);
  return { upper: { kind: 'year', n: upperN }, lower: { kind: 'year', n: lowerN ?? upperN }, lowerLabelled: false };
}

/** Zeitpunkt des Abschnittsbeginns einer Einheit, in dem `time` liegt. */
function floorTo(cal: CalendarDef, time: number, u: RulerUnit): number {
  if (u.kind === 'minute' || u.kind === 'hour') {
    const step = u.kind === 'minute' ? u.n : u.n * 60;
    const day = Math.floor(time / MINUTES_PER_DAY) * MINUTES_PER_DAY;
    return day + Math.floor((time - day) / step) * step;
  }
  const d = dateAt(cal, time);
  if (u.kind === 'day') {
    const day = Math.floor((d.day - 1) / u.n) * u.n + 1;
    return timeAtDate(cal, { year: d.year, month: d.month, day }) ?? Math.floor(time / MINUTES_PER_DAY) * MINUTES_PER_DAY;
  }
  if (u.kind === 'month') return timeAtDate(cal, { year: d.year, month: Math.floor(d.month / u.n) * u.n, day: 1 }) ?? time;
  const offset = primaryEra(cal).offset;
  const shown = Math.floor((d.year - offset) / u.n) * u.n;
  return timeAtDate(cal, { year: shown + offset, month: 0, day: 1 }) ?? time;
}

/** Beginn des nächsten Abschnitts. Tage und Monate fangen in jedem Monat bzw. Jahr neu an zu zählen. */
function nextOf(cal: CalendarDef, time: number, u: RulerUnit): number {
  if (u.kind === 'minute') return time + u.n;
  if (u.kind === 'hour') {
    const next = time + u.n * 60;
    const dayEnd = (Math.floor(time / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY;
    return Math.min(next, dayEnd);
  }
  const d = dateAt(cal, time);
  if (u.kind === 'day') {
    const len = monthLength(cal, d.year, d.month);
    const nextDay = d.day + u.n;
    // Ein kurzer Rest am Monatsende wird dem letzten Abschnitt zugeschlagen.
    if (nextDay > len || len - nextDay + 1 < Math.ceil(u.n / 2)) {
      return d.month + 1 < cal.months.length ? (timeAtDate(cal, { year: d.year, month: d.month + 1, day: 1 }) ?? time + MINUTES_PER_DAY) : (timeAtDate(cal, { year: d.year + 1, month: 0, day: 1 }) ?? time + MINUTES_PER_DAY);
    }
    return timeAtDate(cal, { year: d.year, month: d.month, day: nextDay }) ?? time + MINUTES_PER_DAY;
  }
  if (u.kind === 'month') {
    const m = d.month + u.n;
    return m < cal.months.length ? (timeAtDate(cal, { year: d.year, month: m, day: 1 }) ?? time + 1) : (timeAtDate(cal, { year: d.year + 1, month: 0, day: 1 }) ?? time + 1);
  }
  return timeAtDate(cal, { year: d.year + u.n, month: 0, day: 1 }) ?? time + 1;
}

function tickLabel(cal: CalendarDef, time: number, end: number, u: RulerUnit, tier: 'upper' | 'lower'): string {
  const d = dateAt(cal, time);
  const month = cal.months[d.month]?.name ?? '';
  const names = cal.months.map((m) => m.name);
  const short = (name: string) => shortMonth(name, names);
  if (u.kind === 'year') return shownYear(cal, d.year);
  if (u.kind === 'month') {
    if (tier === 'upper') return withYear(cal, month, d.year);
    if (u.n === 1) return month;
    // Wie LegendKeeper: der letzte Abschnitt eines Jahres endet mit dem letzten Monat („Okt – Dez“), nicht mit Januar.
    const endMonth = dateAt(cal, end).month;
    const next = (endMonth > d.month ? cal.months[endMonth] : cal.months[cal.months.length - 1])?.name ?? '';
    return `${short(month)} – ${short(next)}`;
  }
  if (u.kind === 'day') {
    if (tier === 'upper') return withYear(cal, `${d.day}. ${month}`, d.year);
    if (u.n === 1) return String(d.day);
    const last = dateAt(cal, end - MINUTES_PER_DAY).day;
    return last === d.day ? String(d.day) : `${d.day} – ${last}`;
  }
  if (tier === 'upper') return `${withYear(cal, `${d.day}. ${short(month)}`, d.year)}, ${two(d.hour)}:00`;
  return `${two(d.hour)}:${two(d.minute)}`;
}

function ticksOf(cal: CalendarDef, v: TimeView, u: RulerUnit, tier: 'upper' | 'lower', labelled: boolean): RulerTick[] {
  const out: RulerTick[] = [];
  let t = floorTo(cal, v.from, u);
  for (let guard = 0; guard < 800 && t <= v.to; guard++) {
    const end = nextOf(cal, t, u);
    if (!(end > t)) break;
    out.push({ time: t, end, label: labelled ? tickLabel(cal, t, end, u, tier) : '' });
    t = end;
  }
  return out;
}

/**
 * Das zweistufige Lineal wie in LegendKeeper: oben die große Einheit (Jahr, Monat, Tag, Stunde), unten die kleine
 * (Halbjahre, Quartale, Monate, Tagesspannen, Stunden, Minuten). Weit herausgezoomt stehen oben runde Jahreszahlen,
 * unten nur Zwischenlinien. Der erste obere Abschnitt beginnt links vom Rand – seine Beschriftung klebt dort.
 */
export function rulerTiers(cal: CalendarDef, v: TimeView, width: number): Ruler {
  const units = rulerUnits(cal, v, width);
  const upper = ticksOf(cal, v, units.upper, 'upper', true);
  const lower = units.lower.kind === units.upper.kind && units.lower.n === units.upper.n ? [] : ticksOf(cal, v, units.lower, 'lower', units.lowerLabelled);
  return { upper, lower, lowerLabelled: units.lowerLabelled, unit: units.lower, scale: scaleOfUnits(units.upper, units.lower) };
}

// ── Maßstab ────────────────────────────────────────────────────────────────

export type TimelineScale = 'centuries' | 'decades' | 'years' | 'months' | 'days' | 'hours' | 'minutes';

/** Maßstäbe wie in LegendKeepers Auswahl, mit der Spanne, auf die eine Wahl zoomt (in Jahren bzw. Minuten). */
export const TIMELINE_SCALES: readonly { id: TimelineScale; label: string; span: { years: number } | { minutes: number } }[] = [
  { id: 'centuries', label: 'Jahrhunderte', span: { years: 1000 } },
  { id: 'decades', label: 'Jahrzehnte', span: { years: 120 } },
  { id: 'years', label: 'Jahre', span: { years: 15 } },
  { id: 'months', label: 'Monate', span: { years: 3 } },
  { id: 'days', label: 'Tage', span: { minutes: 90 * MINUTES_PER_DAY } },
  { id: 'hours', label: 'Stunden', span: { minutes: 3 * MINUTES_PER_DAY } },
  { id: 'minutes', label: 'Minuten', span: { minutes: 4 * 60 } },
];

function scaleOfUnits(upper: RulerUnit, lower: RulerUnit): TimelineScale {
  if (lower.kind === 'minute') return 'minutes';
  if (lower.kind === 'hour') return 'hours';
  if (lower.kind === 'day') return 'days';
  if (lower.kind === 'month') return 'months';
  return upper.n >= 100 ? 'centuries' : upper.n >= 10 ? 'decades' : 'years';
}

/** Der Maßstab, der beim Ausschnitt gerade gilt. */
export const scaleOfView = (cal: CalendarDef, v: TimeView, width: number): TimelineScale => {
  const u = rulerUnits(cal, v, width);
  return scaleOfUnits(u.upper, u.lower);
};

/**
 * Zoomt auf die Spanne eines Maßstabs; die Mitte bleibt. Die Spanne passt sich der Breite an: was gewählt wurde,
 * ist auch das, was das Lineal danach zeigt – auch in einer schmalen Fläche (etwa bei offener Seitenleiste).
 */
export function viewForScale(cal: CalendarDef, v: TimeView, scale: TimelineScale, width = 1200): TimeView {
  const def = TIMELINE_SCALES.find((s) => s.id === scale);
  if (!def) return v;
  const wanted = TIMELINE_SCALES.indexOf(def);
  let span = 'years' in def.span ? def.span.years * averageYearDays(cal) * MINUTES_PER_DAY : def.span.minutes;
  const mid = (v.from + v.to) / 2;
  const around = (s: number): TimeView => ({ from: mid - s / 2, to: mid + s / 2 });
  // Von der Vorgabe aus in kleinen Schritten, bis der Maßstab stimmt: zu grob → enger, zu fein → weiter.
  for (let guard = 0; guard < 200; guard++) {
    const got = TIMELINE_SCALES.findIndex((s) => s.id === scaleOfView(cal, around(span), width));
    if (got === wanted) break;
    span *= got < wanted ? 0.9 : 1 / 0.9;
  }
  return around(span);
}

/**
 * Ausschnitt beim ersten Öffnen und bei „An Inhalt anpassen“: alle Ereignisse; ohne Ereignisse ein Jahr ab dem Monat
 * des Heute der Welt (wenn sie eine Uhr hat), sonst ab dem Beginn des Jahres 1 – nie „Juli 0“.
 */
export function initialView(cal: CalendarDef, times: readonly number[], now: number | null): TimeView {
  const finite = times.filter((t) => Number.isFinite(t));
  if (finite.length > 0) return fitView(finite, now ?? 0);
  const anchor = now ?? 0;
  const d = dateAt(cal, anchor);
  const from = timeAtDate(cal, { year: d.year, month: d.month, day: 1 }) ?? anchor;
  return { from, to: from + averageYearDays(cal) * MINUTES_PER_DAY };
}

/**
 * Die Zeitpunkte, die ein Ereignis beim Einpassen belegt: Beginn und Ende, jeweils bis zum Ende seiner Genauigkeit
 * („Jahr −50“ belegt das ganze Jahr, „März 1201“ den ganzen März). So zeigt „An Inhalt anpassen“ ein einzelnes
 * Jahres-Ereignis im Maßstab Monate statt Stunden.
 */
export function contentTimes(cal: CalendarDef, items: readonly (Pick<TimelineItem, 'start' | 'end'> & { precision?: TimelinePrecision })[]): number[] {
  const unit: Record<TimelinePrecision, RulerKind | null> = { year: 'year', month: 'month', day: 'day', time: null };
  return items.flatMap((i) => {
    const last = itemEnd(i);
    const kind = unit[i.precision ?? 'day'];
    if (!kind) return [i.start, last];
    const u: RulerUnit = { kind, n: 1 };
    return [floorTo(cal, i.start, u), Math.max(last, nextOf(cal, floorTo(cal, last, u), u))];
  });
}

/** Springt zu einem Datum: es wird der linke Rand, der Zoom bleibt. */
export function jumpView(v: TimeView, time: number): TimeView {
  return { from: time, to: time + (v.to - v.from) };
}

/** Rastet einen Zeitpunkt auf den nächstgelegenen Beginn einer Einheit (beim Ziehen und Anlegen). */
export function snapTime(cal: CalendarDef, time: number, u: RulerUnit): number {
  const unit: RulerUnit = u.kind === 'year' ? { kind: 'year', n: 1 } : u.kind === 'month' ? { kind: 'month', n: 1 } : u.kind === 'day' ? { kind: 'day', n: 1 } : u;
  const a = floorTo(cal, time, unit);
  const b = nextOf(cal, a, unit);
  return time - a <= b - time ? a : b;
}

/** Ein Zeitpunkt `steps` Einheiten weiter – Jahre und Monate im Kalender (der Tag bleibt), sonst in Minuten. */
export function shiftByUnits(cal: CalendarDef, time: number, u: RulerUnit, steps: number): number {
  if (steps === 0) return time;
  if (u.kind === 'year') return addYears(cal, time, steps);
  if (u.kind === 'month') {
    const d = dateAt(cal, time);
    const to = shiftCalendarMonth(cal, d.year, d.month, steps);
    const day = Math.min(d.day, Math.max(1, monthLength(cal, to.year, to.month)));
    return timeAtDate(cal, { year: to.year, month: to.month, day }, d.hour * 60 + d.minute) ?? time;
  }
  return time + steps * unitMinutes(cal, u.kind === 'day' ? { kind: 'day', n: 1 } : u);
}

/**
 * Neuer Beginn einer gezogenen Karte: um ganze Einheiten des Lineals verschoben, so dass Tag und Uhrzeit innerhalb
 * der Einheit bleiben (3. März 1200 wird beim Ziehen um ein Jahr zum 3. März 1201, nie zum 1. Januar). Ohne
 * nennenswerte Bewegung bleibt der Beginn, wie er ist.
 */
export function draggedStart(cal: CalendarDef, start: number, wantedDelta: number, u: RulerUnit): number {
  const unit: RulerUnit = u.kind === 'year' ? { kind: 'year', n: 1 } : u.kind === 'month' ? { kind: 'month', n: 1 } : u.kind === 'day' ? { kind: 'day', n: 1 } : u;
  const steps = Math.round(wantedDelta / unitMinutes(cal, unit));
  return shiftByUnits(cal, start, unit, steps);
}

/** Genauigkeit, die zu einer Einheit passt (für Ereignisse, die mit dem Werkzeug angelegt werden). */
export function precisionOfUnit(u: RulerUnit): TimelinePrecision {
  return u.kind === 'year' ? 'year' : u.kind === 'month' ? 'month' : u.kind === 'day' ? 'day' : 'time';
}

// ── Karten im Zeitstrahl ───────────────────────────────────────────────────

/** Maße wie in LegendKeeper: Karte 40 (groß 88) hoch, 10 Abstand, oben 8, unten 18. */
export const CARD = { small: 40, large: 88 } as const;
export const ROW_GAP = 10;
export const LANE_PAD_TOP = 8;
export const LANE_PAD_BOTTOM = 18;
export const COLLAPSED_LANE = 30;

export const rowPitch = (size: LaneSize) => CARD[size] + ROW_GAP;

export function laneHeight(rows: number, size: LaneSize, collapsed: boolean): number {
  if (collapsed) return COLLAPSED_LANE;
  return LANE_PAD_TOP + Math.max(1, rows) * rowPitch(size) - ROW_GAP + LANE_PAD_BOTTOM;
}

/** So weit darf der Strich eines Zeitpunkts links außerhalb stehen, bevor die Karte verschwindet. */
export const POINT_SLACK = 4;

export interface LaneEntry {
  id: string;
  /** Linke und rechte Kante in Pixeln (Zeitpunkt: gleich). */
  left: number;
  right: number;
  /** Breite von Symbol und Text (vom UI gemessen). */
  labelWidth: number;
  /** Platz in der Reihenfolge (`itemRanks`): entscheidet, was bei gleicher Kante oben steht. */
  rank?: number;
}

/**
 * Zeilen einer Spur: das früheste Ereignis zuerst, jedes in die oberste freie Zeile. Belegt ist bis zum Ende des
 * Balkens oder des Textes – je nachdem, was weiter reicht. Beginnt ein Balken links außerhalb, klebt sein Text am
 * Rand (x = 0) und belegt von dort aus. Was ganz außerhalb liegt (ein Zeitraum, der vor dem Rand endet, ein
 * Zeitpunkt, dessen Strich links außerhalb steht – von ihm bliebe nur ein Rest Text –, alles, was erst rechts von `viewWidth` beginnt), bekommt keine
 * Zeile – so bleibt keine leere Zeile stehen, und die Gruppe springt beim Verschieben nicht.
 */
export function laneRows(entries: readonly LaneEntry[], gap = 8, viewWidth = Infinity): { rows: Map<string, number>; count: number } {
  const shown = entries.filter((e) => e.left <= viewWidth && (e.right > e.left ? e.right >= 0 : e.left >= -POINT_SLACK));
  const rows = packRows(shown.map((e) => ({ id: e.id, a: e.left, b: Math.max(e.right, Math.max(e.left, 0) + e.labelWidth) + gap, ...(e.rank !== undefined ? { rank: e.rank } : {}) })));
  let count = 1;
  for (const row of rows.values()) count = Math.max(count, row + 1);
  return { rows, count };
}

export interface CardBox {
  /** Linke Kante und Breite der gezeichneten Karte (auf den sichtbaren Bereich mit etwas Rand gekürzt). */
  left: number;
  width: number;
  /** Um so viel rückt der Inhalt nach rechts, damit Symbol und Titel am linken Rand kleben. */
  stick: number;
  /** Das Ende liegt rechts außerhalb – die Füllung blendet dort aus. */
  fadeRight: boolean;
}

/**
 * Wo eine Zeitraum-Karte gezeichnet wird, wenn sie über den Rand reicht. Rechts endet sie genau am Rand, damit
 * das Ausblenden dort sichtbar bleibt.
 */
export function cardBox(left: number, right: number, viewWidth: number): CardBox {
  const margin = 60;
  const l = Math.max(left, -margin);
  const r = Math.min(Math.max(right, left + 4), Math.max(viewWidth, l + 4));
  return { left: l, width: Math.max(4, r - l), stick: left < 0 ? -l : 0, fadeRight: right > viewWidth };
}

/** Text einer Karte beginnt 40px nach ihrem Rand (Symbol bei 10, 20 breit, 10 Abstand). */
export const CARD_TEXT_INSET = 40;
/** So weit steht das Symbol vor dem Text (20 breit, 10 Abstand). */
export const CARD_ICON_SPAN = 30;
/** Das Bild einer Karte: in kleinen Gruppen an Stelle des Symbols, in großen über dem Text, wenn die Fläche fehlt. */
export const CARD_PICTURE = { small: { w: 66, h: 30 }, large: { w: 132, h: 44 } } as const;

/** Was das Bild einer Karte an Platz braucht: `span` vor dem Text, `beside` als Mindestbreite neben der Fläche. */
export function pictureSpace(size: LaneSize, hasPicture: boolean): { span: number; beside: number } {
  if (!hasPicture) return { span: CARD_ICON_SPAN, beside: 0 };
  return size === 'small' ? { span: CARD_PICTURE.small.w + 10, beside: 0 } : { span: CARD_ICON_SPAN, beside: CARD_PICTURE.large.w };
}

/** Breite eines Zeitpunkts samt Strich, Symbol oder Bild und Text. */
export const pointWidth = (textWidth: number, space = pictureSpace('small', false)): number => 14 + Math.max(space.span + textWidth, space.beside);

/**
 * Wo Symbol und Text einer Zeitraum-Karte stehen – nie halb in der Farbfläche und halb daneben, in kleinen wie in
 * großen Gruppen gleich. `left`: Beginn des Textes ab der linken Kante von `box`; das Symbol steht `CARD_ICON_SPAN`
 * davor (`iconLeft`). `outside`: Symbol und Text stehen rechts neben der Fläche (sie ist schmaler als Symbol und
 * Text). `clipped`: der Text steht in der Fläche und wird mit „…“ gekürzt – nur, wenn die Karte rechts aus dem Bild
 * läuft und daneben kein Platz bliebe. `span`: Platz vor dem Text (Symbol oder Bild, `pictureSpace`).
 */
export function cardTextLeft(box: CardBox, textWidth: number, span = CARD_ICON_SPAN): { left: number; iconLeft: number; outside: boolean; clipped: boolean } {
  const inside = box.stick + CARD_TEXT_INSET - CARD_ICON_SPAN + span;
  if (inside + textWidth + 4 <= box.width) return { left: inside, iconLeft: inside - span, outside: false, clipped: false };
  if (box.fadeRight) return { left: inside, iconLeft: inside - span, outside: false, clipped: true };
  const left = Math.max(inside, box.width + 8 + span);
  return { left, iconLeft: left - span, outside: true, clipped: false };
}

/** So viel vom Titel soll neben dem Bild mindestens zu lesen sein; sonst weicht es dem Symbol. */
const CARD_TITLE_MIN = 60;

/**
 * Text und Bild einer Zeitraum-Karte. In vollen Gruppen (`dense`) ist nur so viel Platz belegt, wie die ganze Karte
 * (`fullWidth`) braucht: Der klebende Text wird dort gekürzt, statt rechts neben die Karte (auf die nächste) zu rücken.
 * `picture`: Das kleine Bild steht davor – ragt nur ein schmaler Rest der Karte herein, bleibt es weg, damit der Titel
 * zu erkennen ist.
 */
export function rangeText(box: CardBox, textWidth: number, size: LaneSize, hasPicture: boolean, dense: boolean, fullWidth: number): ReturnType<typeof cardTextLeft> & { picture: boolean } {
  const place = (span: number) => {
    const text = cardTextLeft(box, textWidth, span);
    if (!dense || !text.outside || box.stick <= 0 || textWidth + span + 14 > fullWidth) return text;
    return { left: box.stick + span + 10, iconLeft: box.stick + 10, outside: false, clipped: true };
  };
  const text = place(pictureSpace(size, hasPicture).span);
  if (size === 'large' || !hasPicture || !text.clipped || box.width - text.left >= CARD_TITLE_MIN) return { ...text, picture: hasPicture };
  return { ...place(CARD_ICON_SPAN), picture: false };
}

/** Wie weit eine Zeitraum-Karte samt Text ab `max(left, 0)` Platz in ihrer Zeile belegt (für `laneRows`). */
export function cardFootprint(left: number, right: number, viewWidth: number, textWidth: number, space = pictureSpace('small', false)): number {
  const box = cardBox(left, right, viewWidth);
  const t = cardTextLeft(box, textWidth, space.span);
  return box.left + (t.outside ? t.iconLeft + Math.max(space.span + textWidth, space.beside) + 4 : box.width) - Math.max(left, 0);
}

/** Schrift auf farbigen Karten: immer hell wie in LegendKeeper – die Füllung wird dafür nötigenfalls dunkler. */
export const CARD_TEXT = '#fafafa';
/**
 * Hellste Füllung (relative Leuchtdichte); dazu hat die helle Schrift gut 3 : 1 Kontrast, mit dem leichten Schatten
 * der Schrift gut lesbar. Darunter bleibt eine Farbe, wie sie ist; darüber wird sie gestaucht, nicht abgeschnitten –
 * so bleiben Weiß, Hellgrau und Mittelgrau auch als Füllung unterscheidbar.
 */
const MAX_FILL_LUMINANCE = 0.3;
const FILL_KNEE = 0.1;
/** Im Hellen nähert sich eine Karte mit weniger Deckkraft diesem ruhigen Grau (Leuchtdichte 0,21) – blasser, nie tiefer. */
const LIGHT_NEUTRAL: Rgb = [124, 127, 133];

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb | null => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1] as string, 16), parseInt(m[2] as string, 16), parseInt(m[3] as string, 16)] : null;
};
const hexOf = (c: Rgb) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const mixRgb = (a: Rgb, b: Rgb, p: number): Rgb => [a[0] * p + b[0] * (1 - p), a[1] * p + b[1] * (1 - p), a[2] * p + b[2] * (1 - p)];
const scaleRgb = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Relative Leuchtdichte einer Farbe (0 = schwarz, 1 = weiß). */
export function luminance(hex: string): number {
  const c = rgbOf(hex);
  if (!c) return 0;
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** Staucht eine Leuchtdichte unter die Grenze, ohne die Reihenfolge zu ändern (dunkle Farben bleiben unverändert). */
const compressed = (l: number) => (l <= FILL_KNEE ? l : FILL_KNEE + ((Math.min(1, l) - FILL_KNEE) * (MAX_FILL_LUMINANCE - FILL_KNEE)) / (1 - FILL_KNEE));

/** Die Farbe so weit abgedunkelt, dass sie – mit Deckkraft `opacity` über `base` gelegt – die gestauchte Helligkeit hat. */
function darkenedFor(c: Rgb, opacity: number, base: Rgb): Rgb {
  const shown = (k: number) => luminance(hexOf(mixRgb(scaleRgb(c, k), base, opacity)));
  const target = compressed(shown(1));
  if (shown(1) <= target + 1e-6) return c;
  let lo = 0;
  let hi = 1;
  for (let n = 0; n < 24; n++) {
    const mid = (lo + hi) / 2;
    if (shown(mid) <= target) lo = mid;
    else hi = mid;
  }
  return scaleRgb(c, lo);
}

/**
 * Füllfarben einer Karte für beide Fassungen; die gespeicherte Farbe bleibt, wie sie ist. `dark`: die Farbe, die im
 * Dunkeln mit der Deckkraft durchscheinend über dem Hintergrund liegt. `shown`: wie diese Füllung über dem
 * Hintergrund tatsächlich aussieht (für Farbfelder und Rauten, die nicht durchscheinen). `light`: im Hellen eine
 * deckende Füllung – weniger Deckkraft heißt dort blasser (näher an einem ruhigen Grau), damit die helle Schrift auch
 * auf hellem Grund trägt. Helle Farben werden in beiden Fassungen nur so weit dunkler, wie die Schrift es braucht,
 * und bleiben untereinander unterscheidbar.
 */
export function cardFill(color: string, opacity: number, darkBg = '#16171a'): { dark: string; shown: string; light: string } {
  const c: Rgb = rgbOf(color) ?? [111, 143, 174];
  const bg: Rgb = rgbOf(darkBg) ?? [22, 23, 26];
  const p = Math.min(1, Math.max(0, opacity));
  const dark = darkenedFor(c, p, bg);
  const own = darkenedFor(c, 1, [0, 0, 0]);
  // Beide Enden tragen helle Schrift, also auch jede Mischung dazwischen.
  const light = mixRgb(own, LIGHT_NEUTRAL, p);
  return { dark: hexOf(dark), shown: hexOf(mixRgb(dark, bg, p)), light: hexOf(light) };
}

// ── Liste ──────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

/** Ganze Kalenderjahre von `a` bis `b` (a ≤ b). */
export function yearsBetween(cal: CalendarDef, a: number, b: number): number {
  if (b <= a) return 0;
  const da = dateAt(cal, a);
  const db = dateAt(cal, b);
  let years = db.year - da.year;
  if (years > 0 && addYears(cal, a, years) > b) years--;
  return Math.max(0, years);
}

/** Eine Zeitspanne in Worten: Jahre ab einem Jahr, sonst Tage, sonst Stunden oder Minuten. */
export function spanText(cal: CalendarDef, a: number, b: number): string {
  const years = yearsBetween(cal, a, b);
  if (years >= 1) return plural(years, 'Jahr', 'Jahre');
  const minutes = Math.max(0, Math.round(b - a));
  if (minutes >= MINUTES_PER_DAY) return plural(Math.floor(minutes / MINUTES_PER_DAY), 'Tag', 'Tage');
  if (minutes >= 60) return plural(Math.floor(minutes / 60), 'Stunde', 'Stunden');
  return plural(minutes, 'Minute', 'Minuten');
}

/** Dauer eines Zeitraums in Klammern („(2 Jahre)“, „(53 Tage)“); leer bei einem Zeitpunkt. */
export function durationText(cal: CalendarDef, item: Pick<TimelineItem, 'start' | 'end'>): string {
  return item.end === null ? '' : `(${spanText(cal, item.start, item.end)})`;
}

/**
 * Abstand zum vorigen Eintrag der Liste: „50 Jahre später“ (gezählt ab dessen Ende); beginnt der Eintrag, während
 * der vorige noch läuft, „Beginnt 1 Tag später“. Gleicher Beginn: „Zur selben Zeit“.
 */
export function gapText(cal: CalendarDef, prev: Pick<TimelineItem, 'start' | 'end'>, item: Pick<TimelineItem, 'start'>): string {
  const prevEnd = itemEnd(prev);
  if (item.start >= prevEnd && item.start > prev.start) return `${spanText(cal, prevEnd, item.start)} später`;
  if (item.start <= prev.start) return 'Zur selben Zeit';
  return `Beginnt ${spanText(cal, prev.start, item.start)} später`;
}

/** Sind zwei Zeitpunkte in dieser Genauigkeit gleich (dann lässt die Liste die Datumszeile weg)? */
export function sameAtPrecision(cal: CalendarDef, a: number, b: number, precision: TimelinePrecision): boolean {
  const x = dateAt(cal, a);
  const y = dateAt(cal, b);
  if (x.year !== y.year) return false;
  if (precision === 'year') return true;
  if (x.month !== y.month) return false;
  if (precision === 'month') return true;
  if (x.day !== y.day) return false;
  return precision === 'day' || (x.hour === y.hour && x.minute === y.minute);
}

export interface ListEntry {
  item: TimelineItem;
  /** Datum in der Genauigkeit des Eintrags; null, wenn es dem vorigen gleicht. */
  date: string | null;
  /** Abstand zum vorigen Eintrag; leer beim ersten. */
  gap: string;
}

/** Einträge der Liste: chronologisch (im selben Jahr nach `order`, siehe `sortedItems`), mit Datum und Abstand zum vorigen. */
export function listEntries(cal: CalendarDef, items: readonly TimelineItem[]): ListEntry[] {
  const sorted = sortedItems(items, cal);
  return sorted.map((item, n) => listEntry(cal, item, sorted[n - 1]));
}

/** Ein Eintrag der Liste nach `prev` – für lange Listen, die nur das Sichtbare zeichnen. */
export function listEntry(cal: CalendarDef, item: TimelineItem, prev: TimelineItem | undefined): ListEntry {
  const same = prev !== undefined && sameAtPrecision(cal, prev.start, item.start, item.precision);
  return { item, date: same ? null : formatHistoryDate(cal, item.start, item.precision), gap: prev ? gapText(cal, prev, item) : '' };
}

// ── Kalender ───────────────────────────────────────────────────────────────

export interface CalendarDayCell {
  dayIndex: number;
  /** Tag im Monat (auch für Tage des Nachbarmonats). */
  day: number;
  inMonth: boolean;
}

export interface CalendarSegment {
  id: string;
  /** Zeile innerhalb der Woche. */
  row: number;
  /** Erste und letzte Spalte (einschließlich). */
  from: number;
  to: number;
  continuesLeft: boolean;
  continuesRight: boolean;
}

export interface CalendarWeek {
  days: CalendarDayCell[];
  segments: CalendarSegment[];
  rows: number;
}

/** Erster und letzter Tag (Tagesnummer, einschließlich), die ein Ereignis im Kalender belegt. */
export function itemDays(item: Pick<TimelineItem, 'start' | 'end'>): { first: number; last: number } {
  const first = Math.floor(item.start / MINUTES_PER_DAY);
  const last = item.end === null ? first : Math.max(first, Math.floor(item.end / MINUTES_PER_DAY));
  return { first, last };
}

/**
 * Ein Monat als Wochenraster (auch vor dem Jahr 1) mit den Ereignisstücken je Woche: mehrtägige Ereignisse laufen
 * über die Zellen und setzen sich in der nächsten Woche fort. Nichts wird versteckt – volle Wochen wachsen.
 */
export function calendarMonth(cal: CalendarDef, year: number, month: number, items: readonly (Pick<TimelineItem, 'id' | 'start' | 'end' | 'title'> & { order?: number })[]): CalendarWeek[] {
  const width = Math.max(1, cal.weekdays.length || 7);
  const firstTime = timeAtDate(cal, { year, month, day: 1 });
  if (firstTime === null) return [];
  const first = Math.floor(firstTime / MINUTES_PER_DAY);
  const length = monthLength(cal, year, month);
  const lead = cal.weekdays.length > 0 ? weekdayOfDay(cal, first) : 0;
  const rows = Math.max(1, Math.ceil((lead + length) / width));
  const start = first - lead;
  const end = start + rows * width - 1;
  // Erst aussortieren, was nicht in den Monat reicht, dann ordnen.
  const spans = items.map((i) => ({ id: i.id, title: i.title, order: i.order, ...itemDays(i) })).filter((s) => s.last >= start && s.first <= end).sort((a, b) => a.first - b.first || compareRank(a.order, b.order) || b.last - a.last || a.title.localeCompare(b.title, 'de'));
  const weeks: CalendarWeek[] = [];
  for (let r = 0; r < rows; r++) {
    const ws = start + r * width;
    const we = ws + width - 1;
    const days: CalendarDayCell[] = [];
    for (let c = 0; c < width; c++) {
      const dayIndex = ws + c;
      const inMonth = dayIndex >= first && dayIndex < first + length;
      days.push({ dayIndex, inMonth, day: inMonth ? dayIndex - first + 1 : dateAt(cal, dayIndex * MINUTES_PER_DAY).day });
    }
    const place = rowFinder(spans.length);
    let used = 0;
    const segments: CalendarSegment[] = [];
    for (const s of spans) {
      if (s.last < ws || s.first > we) continue;
      const from = Math.max(s.first, ws) - ws;
      const to = Math.min(s.last, we) - ws;
      const row = place(from, to + 1);
      used = Math.max(used, row + 1);
      segments.push({ id: s.id, row, from, to, continuesLeft: s.first < ws, continuesRight: s.last > we });
    }
    weeks.push({ days, segments, rows: used });
  }
  return weeks;
}

/** Zeitalter, die in einen Monat hineinreichen – sie stehen im Kalender über dem Raster, nicht in jeder Woche. */
export function erasInMonth<T extends Pick<TimelineItem, 'start' | 'end' | 'era'>>(cal: CalendarDef, year: number, month: number, items: readonly T[]): T[] {
  const from = timeAtDate(cal, { year, month, day: 1 });
  if (from === null) return [];
  const to = from + monthLength(cal, year, month) * MINUTES_PER_DAY;
  return items.filter((i) => i.era && i.start < to && itemEnd(i) >= from);
}

/** Monat `delta` Monate weiter – auch über das Jahr 1 hinaus in die Vergangenheit. */
export function shiftCalendarMonth(cal: CalendarDef, year: number, month: number, delta: number): { year: number; month: number } {
  const n = Math.max(1, cal.months.length);
  const total = year * n + month + delta;
  return { year: Math.floor(total / n), month: ((total % n) + n) % n };
}

/** „Juni 1205 NZ“, ohne Kürzel „Juni im Jahr 1205“. */
export function monthTitle(cal: CalendarDef, year: number, month: number): string {
  return withYear(cal, cal.months[month]?.name ?? '', year);
}

/** Julianisches Datum des 1. Januar 1 um 0 Uhr (gregorianisch) – Beginn der Weltzeit im Ersatzkalender. */
const JD_YEAR_ONE = 1721425.5;
const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Wann ein Hauptabschnitt des Erdmonds genau eintritt (Neumond, erstes Viertel, Vollmond, letztes Viertel), nach den
 * Hauptgliedern der Rechnung von Jean Meeus („Astronomical Algorithms“, Kap. 49) – auf wenige Minuten genau.
 * `k`: Umläufe seit dem Neumond vom 6. Januar 2000, in Vierteln (…, 0, 0,25, 0,5, …). Ergebnis in Weltzeit.
 */
export function earthPhaseTime(k: number): number {
  const quarter = ((Math.round(k * 4) % 4) + 4) % 4;
  const m = rad(2.5534 + 29.1053567 * k);
  const mp = rad(201.5643 + 385.81693528 * k);
  const f = rad(160.7108 + 390.67050284 * k);
  let jde = 2451550.09766 + 29.530588861 * k;
  if (quarter === 0 || quarter === 2) {
    const full = quarter === 2;
    jde += (full ? -0.40614 : -0.4072) * Math.sin(mp) + (full ? 0.17302 : 0.17241) * Math.sin(m) + (full ? 0.01614 : 0.01608) * Math.sin(2 * mp)
      + (full ? 0.01043 : 0.01039) * Math.sin(2 * f) + (full ? 0.00734 : 0.00739) * Math.sin(mp - m) - (full ? 0.00515 : 0.00514) * Math.sin(mp + m);
  } else {
    jde += -0.62801 * Math.sin(mp) + 0.17172 * Math.sin(m) - 0.01183 * Math.sin(mp + m) + 0.00862 * Math.sin(2 * mp) + 0.00804 * Math.sin(2 * f) + 0.00454 * Math.sin(mp - m);
    const w = 0.00306 - 0.00038 * Math.cos(m) + 0.00026 * Math.cos(mp) - 0.00002 * Math.cos(mp - m) + 0.00002 * Math.cos(mp + m) + 0.00002 * Math.cos(2 * f);
    jde += quarter === 1 ? w : -w;
  }
  return (jde - JD_YEAR_ONE) * MINUTES_PER_DAY;
}

/** Die acht Abschnitte des Erdmonds rund um einen Zeitpunkt; Sicheln und Dreiviertel liegen zwischen den Hauptabschnitten. */
function earthPhases(time: number): { phase: number; time: number }[] {
  const k = Math.floor((time / MINUTES_PER_DAY + JD_YEAR_ONE - 2451550.09766) / 29.530588861);
  const main: { phase: number; time: number }[] = [];
  for (let q = (k - 1) * 4; q <= (k + 2) * 4; q++) main.push({ phase: (((q % 4) + 4) % 4) * 2, time: earthPhaseTime(q / 4) });
  const out: { phase: number; time: number }[] = [];
  main.forEach((x, i) => {
    out.push(x);
    const next = main[i + 1];
    if (next) out.push({ phase: x.phase + 1, time: (x.time + next.time) / 2 });
  });
  return out;
}

/**
 * Farbe eines Mondes im Kalender der Zeitleiste: die Farbe, die der Spielleiter ihm gegeben hat (die Ansicht mischt
 * sie ruhig mit dem Grau der Schrift) – so sind zwei Monde unterscheidbar. Rote und goldene Töne (Rot heißt Gefahr, Gold heißt gewählt) und
 * Unlesbares ergeben null: dann zeichnet die Ansicht den Mond im ruhigen Grau der Schrift.
 */
export function quietMoonTone(color: string): string | null {
  const c = rgbOf(color);
  if (!c) return null;
  const [r, g, b] = c.map((v) => v / 255) as Rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  if (sat > 0.25 && max - min > 0.08) {
    const d = max - min;
    const hue = max === r ? (((g - b) / d) % 6) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
    const h = (hue + 360) % 360;
    // Rot, Orange, Gold und Gelb: nicht für Monde.
    if (h < 70 || h > 330) return null;
  }
  return hexOf(c);
}

export interface MoonMark {
  moon: MoonDef;
  /** Phase 0–7 (0 = Neumond, 4 = Vollmond), die an diesem Tag eintritt. */
  phase: number;
  /** Zeitpunkt, an dem sie genau eintritt (für das Bild). */
  time: number;
}

/**
 * Mondphasen eines Kalendertags wie in LegendKeeper: ein Zeichen an dem Tag, an dem einer der acht Abschnitte
 * (Neumond, zunehmende Sichel, erstes Viertel …) genau eintritt – nicht an jedem Tag. Ohne Monde nichts.
 */
export function moonMarksOnDay(moons: readonly MoonDef[], dayIndex: number): MoonMark[] {
  const start = dayIndex * MINUTES_PER_DAY;
  const out: MoonMark[] = [];
  for (const moon of moons) {
    if (moon === EARTH_MOON) {
      const hit = earthPhases(start).find((x) => x.time >= start && x.time < start + MINUTES_PER_DAY);
      if (hit) out.push({ moon, ...hit });
      continue;
    }
    if (!(moon.period > 0)) continue;
    const f0 = moonFraction(moon, start);
    const span = MINUTES_PER_DAY / moon.period;
    for (let phase = 0; phase < 8; phase++) {
      const ahead = (((phase / 8 - f0) % 1) + 1) % 1;
      if (ahead < span) {
        out.push({ moon, phase, time: start + ahead * moon.period });
        break;
      }
    }
  }
  return out;
}

// ── Datum eintippen ────────────────────────────────────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fold = (s: string) => s.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\.$/, '');

function monthByName(cal: CalendarDef, text: string): number | null {
  const t = fold(text.trim());
  if (t === '') return null;
  const exact = cal.months.findIndex((m) => fold(m.name) === t);
  if (exact >= 0) return exact;
  if (t.length < 3) return null;
  const hits = cal.months.map((m, i) => (fold(m.name).startsWith(t) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? (hits[0] as number) : null;
}

/**
 * Liest ein eingetipptes Datum: „1200“, „März 1201“, „3. März 1201“, „3.3.1201“, jeweils auch mit Zeitrechnung
 * („1200 NZ“) und Uhrzeit („3. März 1201, 08:30“). Die Genauigkeit folgt der Eingabe – nur ein Jahr ergibt die Stufe
 * Jahr. null, wenn es das Datum nicht gibt.
 */
export function parseHistoryDate(cal: CalendarDef, input: string): { time: number; precision: TimelinePrecision } | null {
  // Echtes Minus und Tausenderpunkte im Jahr („−1.000.000“) so lesen, wie sie angezeigt werden.
  let text = input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\u2212/g, '-')
    .replace(/(^|\s)(-?\d{1,3}(?:\.\d{3})+)(?=$|\s|,)/, (_m, pre: string, year: string) => `${pre}${year.replace(/\./g, '')}`);
  if (text === '') return null;
  let minuteOfDay: number | null = null;
  const clock = /,?\s*(\d{1,2}):(\d{2})(?:\s*uhr)?$/i.exec(text);
  if (clock) {
    const h = Number(clock[1]);
    const m = Number(clock[2]);
    if (h > 23 || m > 59) return null;
    minuteOfDay = h * 60 + m;
    text = text.slice(0, clock.index).trim();
  }
  const era = primaryEra(cal).label.trim();
  if (era) text = text.replace(new RegExp(`\\s*${escapeRe(era)}$`, 'i'), '').trim();
  // So, wie es ohne Kürzel angezeigt wird: „Jahr 1205“, „Februar im Jahr 1205“.
  text = text.replace(/,?\s+im\s+Jahr\s+(?=-?\d)/i, ' ').replace(/^Jahr\s+(?=-?\d)/i, '').trim();
  const offset = primaryEra(cal).offset;
  const at = (d: Pick<HistoryDate, 'year' | 'month' | 'day'>, precision: TimelinePrecision) => {
    const time = timeAtDate(cal, { year: d.year + offset, month: d.month, day: d.day }, minuteOfDay ?? 0);
    return time === null ? null : { time, precision: minuteOfDay !== null ? 'time' as const : precision };
  };
  let m = /^(-?\d+)$/.exec(text);
  if (m) return minuteOfDay !== null ? null : at({ year: Number(m[1]), month: 0, day: 1 }, 'year');
  m = /^(\d{1,3})\.\s*(\d{1,2})\.\s*(-?\d+)$/.exec(text);
  if (m) return at({ year: Number(m[3]), month: Number(m[2]) - 1, day: Number(m[1]) }, 'day');
  m = /^(\d{1,3})\.?\s+(.+?)\s+(-?\d+)$/.exec(text);
  if (m) {
    const month = monthByName(cal, m[2] as string);
    return month === null ? null : at({ year: Number(m[3]), month, day: Number(m[1]) }, 'day');
  }
  m = /^(.+?)\s+(-?\d+)$/.exec(text);
  if (m) {
    const month = monthByName(cal, m[1] as string);
    return month === null || minuteOfDay !== null ? null : at({ year: Number(m[2]), month, day: 1 }, 'month');
  }
  return null;
}

/** Spalte eines Tages in der Woche (für die Kopfzeile des Kalenders). */
export const weekdayNames = (cal: CalendarDef): string[] => (cal.weekdays.length > 0 ? cal.weekdays : ['', '', '', '', '', '', '']);

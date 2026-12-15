/**
 * Zeitleisten wie in LegendKeeper: ein Reiter einer Seite mit Spuren und Ereignissen. Ein Ereignis hat einen
 * Zeitpunkt oder einen Zeitraum, auf Wunsch eine Farbe und einen Verweis auf eine Seite. Ein Ereignis lässt sich
 * als Zeitalter kennzeichnen – es liegt dann als Band hinter allen Spuren. Reine Daten und Rechnung.
 *
 * Zeit ist Weltzeit (Minuten seit Beginn des absoluten Jahres 1, siehe domain/calendar). Anders als im
 * Kalender darf sie hier negativ sein: Geschichte reicht weit vor das Jahr 1 zurück. LegendKeeper zählt genauso,
 * deshalb kommen übernommene Zeitpunkte unverändert an.
 */
import { daysBeforeYear, MINUTES_PER_DAY, monthLength, primaryEra, weekdayOfDay, yearLength, type CalendarDef } from './calendar';
import type { SessionLog } from './sessionLog';
import { sessionLabel, sessionSpans } from './sessions';
import type { Page } from './types';

export interface TimelineLane {
  id: string;
  name: string;
}

export interface TimelineItem {
  id: string;
  title: string;
  /** Beginn in Weltzeit (darf negativ sein). */
  start: number;
  /** Ende in Weltzeit; null = ein Zeitpunkt. */
  end: number | null;
  /** Spur; null oder unbekannt = die erste Spur. */
  laneId: string | null;
  color: string;
  /** Seite zum Ereignis. */
  pageId: string | null;
  note: string;
  /** Zeitalter: liegt als Band hinter allen Spuren. */
  era: boolean;
  /** Herkunft (Kennung des Ereignisses in LegendKeeper) – damit erneutes Übernehmen nichts doppelt anlegt. */
  sourceId: string | null;
}

export interface PageTimeline {
  lanes: TimelineLane[];
  items: TimelineItem[];
  /** Herkunft (Kennung der Zeitleiste in LegendKeeper). */
  sourceId: string | null;
  /** Die Sessions aus der Chronik als eigene Spur zeigen (abgeleitet, nichts wird kopiert). */
  showSessions: boolean;
}

/** Ruhige Farben; Rot bleibt der Gefahr vorbehalten, Gold dem Gewählten. */
export const TIMELINE_COLORS = ['#6f8fae', '#7d9a78', '#a88a6e', '#9480ad', '#8d9298', '#5f9e9a'] as const;
export const DEFAULT_TIMELINE_COLOR = TIMELINE_COLORS[0];
const HEX = /^#[0-9a-f]{6}$/i;

export const EMPTY_TIMELINE: PageTimeline = { lanes: [], items: [], sourceId: null, showSessions: false };

// ── Reiter ─────────────────────────────────────────────────────────────────

export function addTimelineTab(page: Page, id: string, name: string, laneId: string): Page {
  const timeline: PageTimeline = { ...EMPTY_TIMELINE, lanes: [{ id: laneId, name: '' }] };
  return { ...page, tabs: [...page.tabs, { id, name, content: { type: 'doc', content: [{ type: 'paragraph' }] }, timeline }] };
}

/** Zeitleiste eines Reiters ändern; andere Reiter bleiben unberührt. */
export function updateTimeline(page: Page, tabId: string, change: (t: PageTimeline) => PageTimeline): Page {
  return { ...page, tabs: page.tabs.map((t) => (t.id === tabId && t.timeline ? { ...t, timeline: change(t.timeline) } : t)) };
}

/** Steht auf der Zeitleiste etwas, das beim Löschen des Reiters verloren ginge? */
export function isTimelineUsed(t: PageTimeline): boolean {
  return t.items.length > 0 || t.lanes.some((l) => l.name.trim() !== '');
}

/** „12 Ereignisse, 2 Zeitalter“ – leer, wenn nichts. */
export function timelineInventory(t: PageTimeline): string {
  const eras = t.items.filter((i) => i.era).length;
  const events = t.items.length - eras;
  const parts: string[] = [];
  if (events > 0) parts.push(events === 1 ? '1 Ereignis' : `${events} Ereignisse`);
  if (eras > 0) parts.push(`${eras} Zeitalter`);
  return parts.join(', ');
}

// ── Ereignisse und Spuren ──────────────────────────────────────────────────

/** Bringt ein Ereignis in gültige Form: ganze Minuten, Ende nach dem Beginn (sonst getauscht), gleiches Ende = Zeitpunkt. */
export function cleanItem(i: TimelineItem): TimelineItem {
  const start = Number.isFinite(i.start) ? Math.round(i.start) : 0;
  let end = i.end !== null && Number.isFinite(i.end) ? Math.round(i.end) : null;
  let from = start;
  if (end !== null && end < from) [from, end] = [end, from];
  if (end === from) end = null;
  return { ...i, start: from, end, color: HEX.test(i.color) ? i.color : DEFAULT_TIMELINE_COLOR };
}

export function newItem(id: string, start: number, patch: Partial<Omit<TimelineItem, 'id'>> = {}): TimelineItem {
  return cleanItem({ id, title: '', start, end: null, laneId: null, color: DEFAULT_TIMELINE_COLOR, pageId: null, note: '', era: false, sourceId: null, ...patch });
}

export function addItem(t: PageTimeline, item: TimelineItem): PageTimeline {
  return { ...t, items: [...t.items, cleanItem(item)] };
}

export function changeItem(t: PageTimeline, id: string, patch: Partial<Omit<TimelineItem, 'id'>>): PageTimeline {
  return { ...t, items: t.items.map((i) => (i.id === id ? cleanItem({ ...i, ...patch }) : i)) };
}

export function removeItem(t: PageTimeline, id: string): PageTimeline {
  return { ...t, items: t.items.filter((i) => i.id !== id) };
}

export function addLane(t: PageTimeline, lane: TimelineLane): PageTimeline {
  return { ...t, lanes: [...t.lanes, lane] };
}

export function renameLane(t: PageTimeline, id: string, name: string): PageTimeline {
  return { ...t, lanes: t.lanes.map((l) => (l.id === id ? { ...l, name } : l)) };
}

/** Entfernt eine Spur; ihre Ereignisse bleiben und rücken in die erste Spur. Die letzte Spur bleibt immer. */
export function removeLane(t: PageTimeline, id: string): PageTimeline {
  const lanes = t.lanes.filter((l) => l.id !== id);
  if (lanes.length === 0 || lanes.length === t.lanes.length) return t;
  return { ...t, lanes, items: t.items.map((i) => (i.laneId === id ? { ...i, laneId: null } : i)) };
}

/** Die Spur, in der ein Ereignis steht: seine eigene, sonst die erste. */
export function laneOf(t: PageTimeline, item: TimelineItem): string | null {
  return t.lanes.some((l) => l.id === item.laneId) ? item.laneId : (t.lanes[0]?.id ?? null);
}

export const itemEnd = (i: Pick<TimelineItem, 'start' | 'end'>): number => i.end ?? i.start;

/** Nach Beginn, bei gleichem Beginn das längere zuerst, dann nach Titel. */
export function sortedItems<T extends Pick<TimelineItem, 'start' | 'end' | 'title'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.start - b.start || itemEnd(b) - itemEnd(a) || a.title.localeCompare(b.title, 'de'));
}

/** Seiten, auf die Ereignisse dieser Zeitleiste verweisen. */
export function timelinePageIds(t: PageTimeline): string[] {
  return [...new Set(t.items.map((i) => i.pageId).filter((x): x is string => x !== null))];
}

// ── Laden ──────────────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function reviveTimeline(raw: unknown): PageTimeline {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const lanes: TimelineLane[] = [];
  const seen = new Set<string>();
  for (const l of Array.isArray(r['lanes']) ? r['lanes'] : []) {
    if (typeof l !== 'object' || l === null) continue;
    const q = l as Record<string, unknown>;
    if (typeof q['id'] !== 'string' || seen.has(q['id'])) continue;
    seen.add(q['id']);
    lanes.push({ id: q['id'], name: str(q['name']) });
  }
  const items: TimelineItem[] = [];
  for (const it of Array.isArray(r['items']) ? r['items'] : []) {
    if (typeof it !== 'object' || it === null) continue;
    const q = it as Record<string, unknown>;
    const start = num(q['start']);
    if (typeof q['id'] !== 'string' || start === null) continue;
    items.push(
      cleanItem({
        id: q['id'],
        title: str(q['title']),
        start,
        end: num(q['end']),
        laneId: typeof q['laneId'] === 'string' ? q['laneId'] : null,
        color: str(q['color']),
        pageId: typeof q['pageId'] === 'string' && q['pageId'] !== '' ? q['pageId'] : null,
        note: str(q['note']),
        era: q['era'] === true,
        sourceId: typeof q['sourceId'] === 'string' ? q['sourceId'] : null,
      }),
    );
  }
  return { lanes, items, sourceId: typeof r['sourceId'] === 'string' ? r['sourceId'] : null, showSessions: r['showSessions'] === true };
}

// ── Kalender ───────────────────────────────────────────────────────────────

const GREGORIAN_MONTHS: [string, number, number][] = [
  ['Januar', 31, 0], ['Februar', 28, 1], ['März', 31, 0], ['April', 30, 0], ['Mai', 31, 0], ['Juni', 30, 0],
  ['Juli', 31, 0], ['August', 31, 0], ['September', 30, 0], ['Oktober', 31, 0], ['November', 30, 0], ['Dezember', 31, 0],
];

/**
 * Ohne eigenen Kalender rechnet die Zeitleiste wie LegendKeepers Grundeinstellung (gregorianisch) – so stimmen
 * übernommene Daten. Nur zum Anzeigen; gespeichert wird nichts davon.
 */
export const FALLBACK_CALENDAR: CalendarDef = {
  name: 'Gregorianisch',
  months: GREGORIAN_MONTHS.map(([name, days, leapDays]) => ({ name, days, leapDays })),
  weekdays: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
  leapRule: 'gregorian',
  weekdayAnchor: { day: 0, weekday: 0 },
  eras: [],
  moons: [],
};

export const timelineCalendar = (cal: CalendarDef | null): CalendarDef => (cal && cal.months.length > 0 ? cal : FALLBACK_CALENDAR);

export interface HistoryDate {
  /** Absolutes Jahr (darf 0 oder negativ sein). */
  year: number;
  /** 0-basiert. */
  month: number;
  /** 1-basiert. */
  day: number;
  hour: number;
  minute: number;
}

const averageYear = (cal: CalendarDef) => Math.max(1, yearLength(cal, 1) + (cal.leapRule === 'gregorian' ? (yearLength(cal, 4) - yearLength(cal, 1)) * 0.2425 : 0));

/** Jahr, in dem ein Tag liegt – auch vor dem Jahr 1. */
function yearOfDay(cal: CalendarDef, dayIndex: number): number {
  let year = Math.floor(dayIndex / averageYear(cal)) + 1;
  while (daysBeforeYear(cal, year) > dayIndex) year--;
  while (daysBeforeYear(cal, year + 1) <= dayIndex) year++;
  return year;
}

/** Datum eines Zeitpunkts; anders als `fromTime` auch vor dem Jahr 1. */
export function dateAt(cal: CalendarDef, time: number): HistoryDate {
  const t = Math.floor(time);
  const dayIndex = Math.floor(t / MINUTES_PER_DAY);
  const year = yearOfDay(cal, dayIndex);
  let rest = dayIndex - daysBeforeYear(cal, year);
  let month = 0;
  while (month < cal.months.length - 1 && rest >= monthLength(cal, year, month)) {
    rest -= monthLength(cal, year, month);
    month++;
  }
  const minuteOfDay = t - dayIndex * MINUTES_PER_DAY;
  return { year, month, day: rest + 1, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60 };
}

/** Zeitpunkt eines Datums (Beginn des Tages plus `minuteOfDay`); null, wenn es den Tag nicht gibt. */
export function timeAtDate(cal: CalendarDef, d: { year: number; month: number; day: number }, minuteOfDay = 0): number | null {
  if (!Number.isInteger(d.year) || d.month < 0 || d.month >= cal.months.length || d.day < 1 || d.day > monthLength(cal, d.year, d.month)) return null;
  let days = daysBeforeYear(cal, d.year);
  for (let m = 0; m < d.month; m++) days += monthLength(cal, d.year, m);
  return (days + d.day - 1) * MINUTES_PER_DAY + minuteOfDay;
}

/** Derselbe Tag `years` Jahre später (am Monatsende so nah wie möglich); die Uhrzeit bleibt. */
export function addYears(cal: CalendarDef, time: number, years: number): number {
  const d = dateAt(cal, time);
  const year = d.year + years;
  const day = Math.min(d.day, Math.max(1, monthLength(cal, year, d.month)));
  return timeAtDate(cal, { year, month: d.month, day }, d.hour * 60 + d.minute) ?? time;
}

/** Angezeigtes Jahr in der Hauptzeitrechnung: „-340 NZ“. */
export function shownYear(cal: CalendarDef, year: number): string {
  const era = primaryEra(cal);
  return `${year - era.offset}${era.label ? ` ${era.label}` : ''}`;
}

export type DatePrecision = 'year' | 'month' | 'day';

/** „12. Tauwind 701 NZ“, „Tauwind 701 NZ“ oder „701 NZ“. */
export function formatHistoryDate(cal: CalendarDef, time: number, precision: DatePrecision = 'day'): string {
  const d = dateAt(cal, time);
  const month = cal.months[d.month]?.name ?? '';
  if (precision === 'year') return shownYear(cal, d.year);
  if (precision === 'month') return `${month} ${shownYear(cal, d.year)}`.trim();
  return `${d.day}. ${month} ${shownYear(cal, d.year)}`.replace(/\s+/g, ' ').trim();
}

/** Zeitpunkt oder Zeitraum eines Ereignisses in Worten: „3. Laub 12 – 20. Laub 14 NZ“. */
export function formatItemWhen(cal: CalendarDef, item: Pick<TimelineItem, 'start' | 'end'>): string {
  const from = formatHistoryDate(cal, item.start);
  if (item.end === null) return from;
  const to = formatHistoryDate(cal, item.end);
  return from === to ? from : `${from} – ${to}`;
}

/** Wochentag eines Zeitpunkts (auch vor dem Jahr 1); leer ohne Wochentage. */
export function weekdayAt(cal: CalendarDef, time: number): string {
  return cal.weekdays[weekdayOfDay(cal, Math.floor(time / MINUTES_PER_DAY))] ?? '';
}

// ── Datum eingeben ─────────────────────────────────────────────────────────

/** Ein Datum, wie es in den Eingabefeldern steht; das Jahr in der Hauptzeitrechnung. */
export interface DateDraft {
  day: string;
  month: number;
  year: string;
}

export function dateDraftOf(cal: CalendarDef, time: number): DateDraft {
  const d = dateAt(cal, time);
  return { day: String(d.day), month: d.month, year: String(d.year - primaryEra(cal).offset) };
}

const whole = (text: string): number | null => (/^\s*-?\d+\s*$/.test(text) ? Number(text) : null);

/**
 * Zeitpunkt der Eingabe; null, wenn es den Tag nicht gibt. Die Uhrzeit von `keep` bleibt erhalten, damit ein
 * übernommener Zeitpunkt beim Bearbeiten nicht ungefragt auf Mitternacht springt.
 */
export function timeOfDateDraft(cal: CalendarDef, draft: DateDraft, keep: number | null = null): number | null {
  const day = whole(draft.day);
  const shown = whole(draft.year);
  if (day === null || shown === null) return null;
  const minuteOfDay = keep === null ? 0 : keep - Math.floor(keep / MINUTES_PER_DAY) * MINUTES_PER_DAY;
  return timeAtDate(cal, { year: shown + primaryEra(cal).offset, month: draft.month, day }, minuteOfDay);
}

// ── Ansicht: Ausschnitt, Zoom, Achse ───────────────────────────────────────

export interface TimeView {
  from: number;
  to: number;
}

/** Kleinster Ausschnitt: ein Tag. Größter: etwa 20 Milliarden Jahre. */
export const MIN_SPAN = MINUTES_PER_DAY;
export const MAX_SPAN = 1e16;
const YEAR_GUESS = 365.2425 * MINUTES_PER_DAY;

const clampSpan = (span: number) => Math.min(MAX_SPAN, Math.max(MIN_SPAN, span));

/**
 * Ausschnitt, in dem alle Zeiten Platz haben, mit etwas Rand – rechts mehr, denn dort stehen die Beschriftungen.
 * Ohne Zeiten ein Jahr um `around`.
 */
export function fitView(times: readonly number[], around: number): TimeView {
  const finite = times.filter((t) => Number.isFinite(t));
  if (finite.length === 0) return { from: around - YEAR_GUESS / 2, to: around + YEAR_GUESS / 2 };
  const lo = Math.min(...finite);
  const hi = Math.max(...finite);
  const inner = Math.max(hi - lo, MIN_SPAN / 1.3);
  const span = clampSpan(inner * 1.3);
  const from = lo - (span - (hi - lo)) / 6;
  return { from, to: from + span };
}

/** Zoomt um einen Punkt (Anteil 0–1 der Breite), der dabei unter dem Zeiger bleibt. `factor` < 1 = hinein. */
export function zoomView(v: TimeView, at: number, factor: number): TimeView {
  const span = v.to - v.from;
  const next = clampSpan(span * factor);
  const pivot = v.from + span * Math.min(1, Math.max(0, at));
  const from = pivot - (pivot - v.from) * (next / span);
  return { from, to: from + next };
}

/** Verschiebt um einen Anteil der Breite (positiv = später). */
export function panView(v: TimeView, by: number): TimeView {
  const d = (v.to - v.from) * by;
  return { from: v.from + d, to: v.to + d };
}

/** Bringt einen Zeitpunkt in die Mitte, ohne den Zoom zu ändern. */
export function centerView(v: TimeView, at: number): TimeView {
  const half = (v.to - v.from) / 2;
  return { from: at - half, to: at + half };
}

export interface AxisTick {
  time: number;
  label: string;
}

const YEAR_STEPS = (() => {
  const out: number[] = [];
  for (let p = 1; p <= 1e10; p *= 10) out.push(p, 2 * p, 5 * p);
  return out;
})();

/**
 * Teilstriche der Zeitachse für `width` Pixel: Jahre (in runden Schritten der Hauptzeitrechnung), bei
 * kleinerem Ausschnitt Monate, dann Tage. Etwa ein Strich je `gap` Pixel.
 */
export function axisTicks(cal: CalendarDef, v: TimeView, width: number, gap = 110): { ticks: AxisTick[]; unit: DatePrecision } {
  const span = v.to - v.from;
  if (!(span > 0) || width <= 0) return { ticks: [], unit: 'year' };
  const wanted = Math.max(1, width / gap);
  const yearLen = averageYear(cal) * MINUTES_PER_DAY;
  const ticks: AxisTick[] = [];
  const years = span / yearLen;
  if (years / wanted >= 1) {
    const step = YEAR_STEPS.find((s) => s >= years / wanted) ?? (YEAR_STEPS[YEAR_STEPS.length - 1] as number);
    const offset = primaryEra(cal).offset;
    const first = Math.ceil((dateAt(cal, v.from).year - offset) / step) * step;
    for (let shown = first; ticks.length < 400; shown += step) {
      const time = timeAtDate(cal, { year: shown + offset, month: 0, day: 1 });
      if (time === null || time > v.to) break;
      if (time >= v.from) ticks.push({ time, label: shownYear(cal, shown + offset) });
    }
    return { ticks, unit: 'year' };
  }
  const monthLen = yearLen / Math.max(1, cal.months.length);
  const months = span / monthLen;
  if (months / wanted >= 1) {
    const step = [1, 2, 3, 6].find((s) => s >= months / wanted) ?? 6;
    let { year, month } = dateAt(cal, v.from);
    month = Math.floor(month / step) * step;
    for (let guard = 0; guard < 400; guard++) {
      const time = timeAtDate(cal, { year, month, day: 1 });
      if (time === null || time > v.to) break;
      if (time >= v.from) ticks.push({ time, label: month === 0 ? `${cal.months[0]?.name ?? ''} ${shownYear(cal, year)}` : (cal.months[month]?.name ?? '') });
      month += step;
      if (month >= cal.months.length) {
        month = 0;
        year++;
      }
    }
    return { ticks, unit: 'month' };
  }
  const days = span / MINUTES_PER_DAY;
  const step = [1, 2, 5, 10].find((s) => s >= days / wanted) ?? 10;
  const firstDay = Math.ceil(v.from / MINUTES_PER_DAY);
  for (let day = firstDay; ticks.length < 400; day++) {
    const time = day * MINUTES_PER_DAY;
    if (time > v.to) break;
    const d = dateAt(cal, time);
    if ((d.day - 1) % step !== 0) continue;
    ticks.push({ time, label: d.day === 1 ? `1. ${cal.months[d.month]?.name ?? ''}` : `${d.day}.` });
  }
  return { ticks, unit: 'day' };
}

/**
 * Verteilt Abschnitte [a, b] auf Zeilen, sodass sich in keiner Zeile zwei überlappen (früheste zuerst,
 * jeweils in die oberste freie Zeile). Gibt je Kennung die Zeile zurück.
 */
export function packRows(spans: readonly { id: string; a: number; b: number }[]): Map<string, number> {
  const rows: number[] = [];
  const out = new Map<string, number>();
  for (const s of [...spans].sort((x, y) => x.a - y.a || y.b - x.b)) {
    let row = rows.findIndex((end) => end <= s.a);
    if (row < 0) row = rows.length;
    rows[row] = Math.max(s.b, s.a);
    out.set(s.id, row);
  }
  return out;
}

// ── Sessions aus der Chronik ───────────────────────────────────────────────

export interface SessionBar {
  id: string;
  title: string;
  start: number;
  end: number;
}

/** Die Sessions der Chronik als Balken in Weltzeit – abgeleitet, nichts wird kopiert. Eine laufende reicht bis jetzt. */
export function sessionBars(log: SessionLog, now: number): SessionBar[] {
  return sessionSpans(log).map((s) => ({ id: s.session.id, title: sessionLabel(s.session), start: s.from, end: s.to ?? Math.max(now, s.from) }));
}

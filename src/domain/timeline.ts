/**
 * Chronik beim Vorbereiten – aufgebaut wie in Wayfarer 1: der Verlauf aller Zeilen als Zeitstrahl (Tage,
 * Session-Grenzen, Filter) und die Sessions mit Zeitraum, echtem Datum und Zusammenfassung. Alles wird aus den
 * gespeicherten Zeilen abgeleitet; nichts wird eigens gepflegt. Reine Rechnung.
 */
import {
  dayIndexOf, dayIndexOfDate, formatClock, formatDate, formatLongDate, formatYear, fromTime, MINUTES_PER_DAY, monthLength, primaryEra, type CalendarDef,
} from './calendar';
import { filterKey, type FilterKey } from './chronicle';
import { entryHeadline, entryKindLabel, entryPlainLine } from './logLine';
import { entryNamesPage, entryPageIds, type LogEntry, type Session, type SessionLog } from './sessionLog';
import { sessionLabel, sessionSpans, sessionTitle, spanDuration, type SessionSpan } from './sessions';
import { normalize } from './search';
import { formatDuration } from './travel';

// ── Reihenfolge ────────────────────────────────────────────────────────────

/** Alle Zeilen nach Weltzeit, bei gleicher Zeit in der Reihenfolge, in der sie festgehalten wurden. */
export function chronicleSorted(log: SessionLog): LogEntry[] {
  return log.entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.time - b.entry.time || a.index - b.index)
    .map((x) => x.entry);
}

// ── Filter ─────────────────────────────────────────────────────────────────

export interface ChronicleFilter {
  /** Leer = alle Arten. */
  keys: FilterKey[];
  /** 'all' = jede Session, 'none' = Zeilen ohne Session, sonst die Kennung einer Session. */
  session: string;
  /** Nur Zeilen, die diese Seite nennen. */
  pageId: string | null;
  /** Nur was an diesem Ort oder einem Ort darunter geschah. */
  placeId: string | null;
  query: string;
  /** Vorwahl „Nur offene Abmachungen“. */
  openPromisesOnly: boolean;
}

export const EMPTY_FILTER: ChronicleFilter = { keys: [], session: 'all', pageId: null, placeId: null, query: '', openPromisesOnly: false };

export function isFilterActive(f: ChronicleFilter): boolean {
  return f.keys.length > 0 || f.session !== 'all' || f.pageId !== null || f.placeId !== null || f.query.trim() !== '' || f.openPromisesOnly;
}

/** Nimmt Filter zurück, deren Session oder Seite es nicht mehr gibt. */
export function sanitizeFilter(log: SessionLog, f: ChronicleFilter, pageExists: (id: string) => boolean): ChronicleFilter {
  const session = f.session === 'all' || f.session === 'none' || log.sessions.some((s) => s.id === f.session) ? f.session : 'all';
  const pageId = f.pageId !== null && !pageExists(f.pageId) ? null : f.pageId;
  const placeId = f.placeId !== null && !pageExists(f.placeId) ? null : f.placeId;
  return session === f.session && pageId === f.pageId && placeId === f.placeId ? f : { ...f, session, pageId, placeId };
}

export interface FilterContext {
  /** Suchtext einer Zeile (`lineHaystack`), einmal berechnet. */
  haystackOf: (entry: LogEntry) => string;
  /** Der gewählte Ort mit allen Seiten darunter; null ohne Ortsfilter. */
  placeIds: ReadonlySet<string> | null;
}

/** Wendet den Filter an. Die Reihenfolge der Zeilen bleibt erhalten. */
export function filterEntries(entries: readonly LogEntry[], f: ChronicleFilter, ctx: FilterContext): LogEntry[] {
  if (!isFilterActive(f)) return [...entries];
  const keys = f.keys.length > 0 ? new Set<FilterKey>(f.keys) : null;
  const words = normalize(f.query).split(/\s+/).filter(Boolean);
  const places = f.placeId !== null ? ctx.placeIds ?? new Set([f.placeId]) : null;
  return entries.filter((e) => {
    if (keys && !keys.has(filterKey(e))) return false;
    if (f.openPromisesOnly && !(e.mark === 'promise' && e.status === 'open' && !e.undone)) return false;
    if (f.session === 'none' ? e.sessionId !== null : f.session !== 'all' && e.sessionId !== f.session) return false;
    if (f.pageId !== null && !entryNamesPage(e, f.pageId)) return false;
    if (places && !((e.placeId !== null && places.has(e.placeId)) || entryPageIds(e).some((id) => places.has(id)))) return false;
    if (words.length > 0) {
      const text = ctx.haystackOf(e);
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

/** Welche Seiten in diesen Zeilen am häufigsten genannt sind. */
export function mentionCounts(entries: readonly LogEntry[], limit = 10): { id: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of entries) for (const id of entryPageIds(e)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, Math.max(0, limit));
}

// ── Zeitstrahl ─────────────────────────────────────────────────────────────

export interface SessionMarker {
  session: Session;
  edge: 'start' | 'end';
  /** Weltzeit der Grenze. */
  at: number;
}

export type TimelineRow =
  | { type: 'day'; day: number; count: number }
  | { type: 'entry'; entry: LogEntry }
  /** `dated`: die Grenze steht nicht bei Zeilen ihres eigenen Tages und braucht deshalb ein Datum. */
  | ({ type: 'marker'; dated: boolean } & SessionMarker);

/** Grenzen der Sessions für den Zeitstrahl. Mit `only` nur für Sessions, von denen überhaupt etwas zu sehen ist. */
export function sessionMarkers(spans: readonly SessionSpan[], only?: ReadonlySet<string>): SessionMarker[] {
  const markers: SessionMarker[] = [];
  for (const span of spans) {
    if (only && !only.has(span.session.id)) continue;
    markers.push({ session: span.session, edge: 'start', at: span.from });
    if (span.to !== null) markers.push({ session: span.session, edge: 'end', at: span.to });
  }
  return markers;
}

/**
 * Baut die Zeilen des Zeitstrahls: Tagesüberschriften, Einträge und Session-Grenzen. `entries` sind nach
 * Weltzeit aufsteigend sortiert (`chronicleSorted`). Eine Session beginnt vor und endet nach den Zeilen
 * desselben Zeitpunkts – jede Session umschließt ihre eigenen Zeilen.
 */
export function timelineRows(entries: readonly LogEntry[], markers: readonly SessionMarker[], newestFirst: boolean): TimelineRow[] {
  interface Item { at: number; group: number; rank: number; seq: number; row: TimelineRow }
  const numberOf = new Map(markers.map((m) => [m.session.id, m.session.number]));
  const firstStartAt = new Map<number, number>();
  for (const m of markers) if (m.edge === 'start') firstStartAt.set(m.at, Math.min(firstStartAt.get(m.at) ?? Infinity, m.session.number));
  const items: Item[] = [];
  entries.forEach((entry, seq) => {
    const number = entry.sessionId !== null ? numberOf.get(entry.sessionId) : undefined;
    // Zeilen ohne Session stehen am selben Zeitpunkt vor dem Beginn der Session.
    const group = number ?? (firstStartAt.has(entry.time) ? (firstStartAt.get(entry.time) as number) - 0.5 : Infinity);
    items.push({ at: entry.time, group, rank: 1, seq, row: { type: 'entry', entry } });
  });
  markers.forEach((marker, seq) => items.push({ at: marker.at, group: marker.session.number, rank: marker.edge === 'start' ? 0 : 2, seq, row: { type: 'marker', dated: false, ...marker } }));
  items.sort((a, b) => a.at - b.at || a.group - b.group || a.rank - b.rank || a.seq - b.seq);
  if (newestFirst) items.reverse();

  const perDay = new Map<number, number>();
  for (const e of entries) perDay.set(dayIndexOf(e.time), (perDay.get(dayIndexOf(e.time)) ?? 0) + 1);
  const neighbourDay = (from: number, step: 1 | -1): number | null => {
    for (let i = from + step; i >= 0 && i < items.length; i += step) {
      const row = (items[i] as Item).row;
      if (row.type === 'entry') return dayIndexOf(row.entry.time);
    }
    return null;
  };
  items.forEach((item, i) => {
    if (item.row.type !== 'marker') return;
    const day = dayIndexOf(item.row.at);
    item.row.dated = neighbourDay(i, -1) !== day && neighbourDay(i, 1) !== day;
  });

  const rows: TimelineRow[] = [];
  let currentDay: number | null = null;
  for (const item of items) {
    if (item.row.type === 'entry') {
      const day = dayIndexOf(item.row.entry.time);
      if (day !== currentDay) {
        rows.push({ type: 'day', day, count: perDay.get(day) ?? 0 });
        currentDay = day;
      }
    }
    rows.push(item.row);
  }
  return rows;
}

/** Wie viele Zeilen des Zeitstrahls nötig sind, damit dieser Eintrag dabei ist; 0, wenn er nicht vorkommt. */
export function rowsUntil(rows: readonly TimelineRow[], entryId: string): number {
  const i = rows.findIndex((r) => r.type === 'entry' && r.entry.id === entryId);
  return i < 0 ? 0 : i + 1;
}

/** „heute“, „gestern“, „vorgestern“, „vor 3 Tagen“, „in 2 Tagen“ – auf ganze Welttage bezogen. */
export function relativeDay(today: number, day: number): string {
  const diff = day - today;
  if (diff === 0) return 'heute';
  if (diff === -1) return 'gestern';
  if (diff === 1) return 'morgen';
  if (diff === -2) return 'vorgestern';
  return diff < 0 ? `vor ${-diff} Tagen` : `in ${diff} Tagen`;
}

// ── Weltzeit in Worten ─────────────────────────────────────────────────────

/** „17. Tauwind 701 AD“ – ohne Kalender „Tag 12“. */
export function worldDate(cal: CalendarDef | null, time: number): string {
  return cal ? formatDate(cal, fromTime(cal, time)) : `Tag ${dayIndexOf(Math.max(0, time)) + 1}`;
}

/** „17. Tauwind“ – ohne Kalender „Tag 12“. */
export function worldDayMonth(cal: CalendarDef | null, time: number): string {
  if (!cal) return worldDate(cal, time);
  const d = fromTime(cal, time);
  return `${d.day}. ${cal.months[d.month]?.name ?? ''}`.trim();
}

/** „17. Tauwind 701 AD, 13:05“. */
export const worldDateTime = (cal: CalendarDef | null, time: number): string => `${worldDate(cal, time)}, ${formatClock(time)}`;

/** „Windtag, 17. Tauwind 701 AD“ – ohne Kalender „Tag 12“. */
export const worldLongDate = (cal: CalendarDef | null, time: number): string => (cal ? formatLongDate(cal, dayIndexOf(Math.max(0, time))) : worldDate(cal, time));

/** Zeitraum in Weltzeit, so knapp wie möglich: „8.–17. Tauwind 701 AD“. */
export function formatWorldRange(cal: CalendarDef | null, from: number, to: number): string {
  if (from === to) return worldDateTime(cal, from);
  if (dayIndexOf(from) === dayIndexOf(to)) return `${worldDate(cal, from)}, ${formatClock(from)}–${formatClock(to)}`;
  if (!cal) return `${worldDate(cal, from)} – ${worldDate(cal, to)}`;
  const a = fromTime(cal, from);
  const b = fromTime(cal, to);
  if (a.year === b.year && a.month === b.month) return `${a.day}.–${b.day}. ${cal.months[a.month]?.name ?? ''} ${formatYear(cal, a.year)}`;
  if (a.year === b.year) return `${worldDayMonth(cal, from)} – ${worldDate(cal, to)}`;
  return `${worldDate(cal, from)} – ${worldDate(cal, to)}`;
}

/** Weltzeit einer Session: „seit …“, solange sie läuft, sonst ihr Zeitraum. */
export function spanRange(cal: CalendarDef | null, span: SessionSpan): string {
  return span.to === null ? `seit ${worldDateTime(cal, span.from)}` : formatWorldRange(cal, span.from, span.to);
}

// ── Echtes Datum ───────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Echtes Datum eines Spielabends (JJJJ-MM-TT) in Worten: „Di., 3. November 2026“. */
export function formatRealDate(iso: string, weekday: 'short' | 'long' = 'short'): string {
  const m = ISO_DATE.exec(iso.trim());
  if (!m) return iso.trim();
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(date.getTime())) return iso.trim();
  return new Intl.DateTimeFormat('de-DE', { weekday, day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** Echtes Datum für das Eingabefeld: „03.11.2026“. */
export function realDateInput(iso: string): string {
  const m = ISO_DATE.exec(iso.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso.trim();
}

/** Liest ein echtes Datum, wie man es tippt: „3.11.2026“, „03.11.26“ oder „2026-11-03“. Leer ergibt '', Unlesbares null. */
export function parseRealDate(input: string): string | null {
  const text = input.trim();
  if (text === '') return '';
  const german = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{2}|\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  let year: number;
  let month: number;
  let day: number;
  if (german) {
    day = Number(german[1]);
    month = Number(german[2]);
    year = Number(german[3]) + ((german[3] as string).length === 2 ? 2000 : 0);
  } else if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

// ── Zeitpunkt eingeben ─────────────────────────────────────────────────────

/** Ein Zeitpunkt der Welt, wie er in den Eingabefeldern steht. Ohne Kalender zählt nur `day` („Tag 12“). */
export interface TimeDraft {
  day: string;
  /** 0-basiert. */
  month: number;
  /** Jahr in der Hauptzeitrechnung. */
  year: string;
  hour: string;
  minute: string;
}

export function timeDraftOf(cal: CalendarDef | null, time: number): TimeDraft {
  const t = Math.max(0, Math.round(time));
  const minuteOfDay = t - dayIndexOf(t) * MINUTES_PER_DAY;
  const clock = { hour: String(Math.floor(minuteOfDay / 60)).padStart(2, '0'), minute: String(minuteOfDay % 60).padStart(2, '0') };
  if (!cal) return { day: String(dayIndexOf(t) + 1), month: 0, year: '', ...clock };
  const d = fromTime(cal, t);
  return { day: String(d.day), month: d.month, year: String(d.year - primaryEra(cal).offset), ...clock };
}

const whole = (text: string): number | null => (/^\s*-?\d+\s*$/.test(text) ? Number(text) : null);

/** Weltzeit der Eingabe; null, wenn es dieses Datum (im Kalender) nicht gibt. */
export function timeOfDraft(cal: CalendarDef | null, draft: TimeDraft): number | null {
  const day = whole(draft.day);
  const hour = whole(draft.hour);
  const minute = whole(draft.minute);
  if (day === null || hour === null || minute === null) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || day < 1) return null;
  if (!cal) return (day - 1) * MINUTES_PER_DAY + hour * 60 + minute;
  const shown = whole(draft.year);
  if (shown === null) return null;
  const year = shown + primaryEra(cal).offset;
  if (year < 1 || draft.month < 0 || draft.month >= cal.months.length || day > monthLength(cal, year, draft.month)) return null;
  return dayIndexOfDate(cal, { year, month: draft.month, day }) * MINUTES_PER_DAY + hour * 60 + minute;
}

/** Was gegen den Zeitpunkt eines nachgetragenen Eintrags spricht; leer, wenn alles in Ordnung ist. */
export function backfillTimeProblem(at: number | null, now: number): string {
  if (at === null) return 'Dieses Datum gibt es im Kalender nicht.';
  if (at > now) return 'Der Zeitpunkt liegt in der Zukunft. Was noch bevorsteht, gehört in den Kalender.';
  return '';
}

// ── Sessions ───────────────────────────────────────────────────────────────

/** Die Session, in deren Weltzeit ein Zeitpunkt fällt – bei Überschneidung die spätere. */
export function sessionAt(log: SessionLog, at: number, now: number): Session | null {
  const hit = sessionSpans(log)
    .filter((span) => span.from <= at && at <= (span.to ?? Math.max(now, span.from)))
    .sort((a, b) => b.from - a.from || b.session.number - a.session.number)[0];
  return hit?.session ?? null;
}

/** Die Session für einen Eintrag zur Zeit `at`: jetzt die laufende (oder keine), früher die, in deren Weltzeit `at` fällt. */
export function sessionForTime(log: SessionLog, at: number, now: number): string | null {
  if (at === now) return log.sessions.some((s) => s.id === log.runningId) ? log.runningId : null;
  return sessionAt(log, at, now)?.id ?? null;
}

/** Zeitpunkt, der beim Nachtragen zu einer Session vorgeschlagen wird: ihr Ende, bei der laufenden jetzt. */
export function sessionBackfillTime(log: SessionLog, sessionId: string, now: number): number {
  const span = sessionSpans(log).find((s) => s.session.id === sessionId);
  return Math.min(span?.to ?? now, now);
}

export const entryCountText = (n: number): string => (n === 1 ? '1 Eintrag' : `${n.toLocaleString('de-DE')} Einträge`);

export interface SummaryContext {
  cal: CalendarDef | null;
  /** Weltzeit von jetzt. */
  now: number;
  /** Titel einer Seite; null, wenn es sie nicht mehr gibt. */
  titleOf: (pageId: string) => string | null;
}

/**
 * Die Mitschrift einer Session als reiner Text für die Zwischenablage: Name, Spielabend, Weltzeit, dann Tag für
 * Tag die Zeilen mit Uhrzeit, am Ende die offenen Abmachungen. Nur was festgehalten wurde – kein neuer Text.
 */
export function sessionSummaryText(log: SessionLog, sessionId: string, ctx: SummaryContext): string {
  const span = sessionSpans(log).find((s) => s.session.id === sessionId);
  if (!span) return '';
  const { cal } = ctx;
  const { session } = span;
  const lines: string[] = [sessionLabel(session)];
  if (session.realDate !== '') lines.push(`Spielabend: ${formatRealDate(session.realDate, 'long')}`);
  const duration = spanDuration(span, ctx.now);
  lines.push(
    span.to === null
      ? `Weltzeit: seit ${worldDateTime(cal, span.from)} (läuft noch, bisher ${formatDuration(duration)})`
      : duration > 0
        ? `Weltzeit: ${formatWorldRange(cal, span.from, span.to)} (${formatDuration(duration)})`
        : `Weltzeit: ${worldDateTime(cal, span.from)}`,
  );
  const entries = chronicleSorted(log).filter((e) => e.sessionId === sessionId && !e.undone);
  let day: number | null = null;
  for (const e of entries) {
    const d = dayIndexOf(e.time);
    if (d !== day) {
      lines.push('', worldLongDate(cal, e.time));
      day = d;
    }
    // Die Art steht davor, wenn die Zeile keine eigene Kopfzeile hat, die sie schon nennt („Begegnung mit …“).
    const kind = e.kind === 'note' && entryHeadline(e, (id) => ctx.titleOf(id) !== null) === null ? entryKindLabel(e) : '';
    const state = e.mark === 'promise' && e.status !== null ? ` (${e.status === 'yes' ? 'erledigt' : e.status === 'no' ? 'gescheitert' : e.due !== null ? `offen, Frist: ${worldDate(cal, e.due)}` : 'offen'})` : e.mark === 'rumor' && e.status !== null && e.status !== 'open' ? ` (${e.status === 'yes' ? 'stimmt' : 'falsch'})` : '';
    const [first = '', ...rest] = `${kind !== '' ? `${kind}: ` : ''}${entryPlainLine(e, ctx.titleOf)}${state}`.split('\n');
    lines.push(`${formatClock(e.time)}  ${first}`, ...rest.map((l) => `       ${l}`));
  }
  if (entries.length === 0) lines.push('', 'In dieser Session wurde nichts festgehalten.');
  const open = entries.filter((e) => e.mark === 'promise' && e.status === 'open');
  if (open.length > 0) {
    lines.push('', 'Offene Abmachungen');
    for (const e of open) lines.push(`- ${e.text.trim()}${e.due !== null ? ` (Frist: ${worldDate(cal, e.due)})` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Name einer Session in der Liste: Titel, sonst das echte Datum, sonst leer („Ohne Titel“). */
export function sessionListTitle(session: Session): { title: string; real: string } {
  return { title: sessionTitle(session), real: session.realDate !== '' ? formatRealDate(session.realDate) : '' };
}

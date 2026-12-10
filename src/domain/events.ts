/**
 * Ereignisse im Kalender der Welt: reine Daten und Rechnung.
 *
 * Ein Ereignis ist ein Eintrag mit Titel und Tag, auf Wunsch mit Uhrzeit, Dauer in Tagen, Wiederholung,
 * Ort (eine Seite) und Verweis auf eine Seite. Im Kalender und auf den Seiten ist es derselbe Eintrag.
 * Am Spieltisch zählt der Ort: ein Ereignis mit Ort erscheint nur, wenn die Gruppe dort oder darunter ist.
 */
import {
  MINUTES_PER_DAY,
  dayIndexOf,
  dayIndexOfDate,
  formatClock,
  formatDate,
  fromDayIndex,
  keepDate,
  monthLength,
  yearLength,
  type CalendarDef,
  type DateParts,
} from './calendar';

export type EventRepeat = 'none' | 'week' | 'month' | 'year';

export interface WorldEvent {
  id: string;
  title: string;
  /** Erster Tag (Tage seit Beginn der Zeitrechnung). */
  day: number;
  /** Uhrzeit als Minute des Tages; null = ganztägig. */
  minute: number | null;
  /** Dauer in Tagen, mindestens 1. */
  days: number;
  repeat: EventRepeat;
  /** Letzter Tag, an dem eine Wiederholung noch beginnen darf; null = ohne Ende. */
  until: number | null;
  /** Ort des Ereignisses (eine Seite). */
  placeId: string | null;
  /** Seite zum Ereignis – die eigene oder eine, um die es geht. */
  pageId: string | null;
  note: string;
}

export const EMPTY_EVENTS: WorldEvent[] = [];

/** Ein einzelnes Eintreten eines Ereignisses. */
export interface Occurrence {
  event: WorldEvent;
  /** Erster Tag. */
  start: number;
  /** Letzter Tag (bei einem Tag Dauer gleich `start`). */
  end: number;
}

export const REPEAT_LABELS: Record<EventRepeat, string> = {
  none: 'Einmalig',
  week: 'Jede Woche',
  month: 'Jeden Monat',
  year: 'Jedes Jahr',
};

const REPEATS: readonly EventRepeat[] = ['none', 'week', 'month', 'year'];

/** Obergrenze je Ereignis und Abfrage – schützt vor Endlosschleifen bei unbrauchbaren Daten. */
const MAX_STEPS = 20000;

// ── Anlegen und Ändern ─────────────────────────────────────────────────────

const whole = (v: number, min: number, max = Number.MAX_SAFE_INTEGER) => Math.min(max, Math.max(min, Math.round(v)));

/** Bringt ein Ereignis in gültige Form: ganze Zahlen, Dauer ab 1, Ende nie vor dem ersten Tag. */
export function cleanEvent(e: WorldEvent): WorldEvent {
  const day = Number.isFinite(e.day) ? whole(e.day, 0) : 0;
  const minute = e.minute !== null && Number.isFinite(e.minute) ? whole(e.minute, 0, MINUTES_PER_DAY - 1) : null;
  const days = Number.isFinite(e.days) ? whole(e.days, 1) : 1;
  const until = e.until !== null && Number.isFinite(e.until) ? Math.max(day, whole(e.until, 0)) : null;
  return { ...e, day, minute, days, until };
}

export function newEvent(id: string, day: number, patch: Partial<Omit<WorldEvent, 'id'>> = {}): WorldEvent {
  return cleanEvent({ id, title: '', day, minute: null, days: 1, repeat: 'none', until: null, placeId: null, pageId: null, note: '', ...patch });
}

export function getEvent(events: readonly WorldEvent[], id: string): WorldEvent | undefined {
  return events.find((e) => e.id === id);
}

/** Fügt ein Ereignis an; gibt es die Kennung schon, wird es ersetzt. */
export function addEvent(events: readonly WorldEvent[], event: WorldEvent): WorldEvent[] {
  const next = cleanEvent(event);
  return events.some((e) => e.id === next.id) ? events.map((e) => (e.id === next.id ? next : e)) : [...events, next];
}

export function changeEvent(events: WorldEvent[], id: string, patch: Partial<Omit<WorldEvent, 'id'>>): WorldEvent[] {
  if (!events.some((e) => e.id === id)) return events;
  return events.map((e) => (e.id === id ? cleanEvent({ ...e, ...patch }) : e));
}

export function removeEvent(events: WorldEvent[], id: string): WorldEvent[] {
  return events.some((e) => e.id === id) ? events.filter((e) => e.id !== id) : events;
}

/** Ein gelöschtes Ereignis an seine alte Stelle zurücklegen. */
export function restoreEvent(events: readonly WorldEvent[], event: WorldEvent, index: number): WorldEvent[] {
  if (events.some((e) => e.id === event.id)) return [...events];
  const next = [...events];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, event);
  return next;
}



export function eventTitle(e: WorldEvent): string {
  return e.title.trim() || 'Ohne Titel';
}

/** Womit die eigene Seite eines Ereignisses angelegt wird: gleicher Titel, unter dem Ort (wenn es einen gibt). */
export function eventPageDraft(e: WorldEvent): { title: string; parentId: string | null } {
  return { title: e.title.trim(), parentId: e.placeId };
}

/** Die Seite mit dem Ereignis verbinden (oder mit null lösen). */
export function linkEventPage(events: WorldEvent[], id: string, pageId: string | null): WorldEvent[] {
  return changeEvent(events, id, { pageId });
}

/**
 * Endgültig gelöschte Seiten: das Ereignis bleibt, der Verweis auf seine Seite fällt weg. Der Ort bleibt
 * eingetragen, auch wenn es seine Seite nicht mehr gibt – ohne Ort gälte das Ereignis am Spieltisch plötzlich
 * überall. So steht es weiter im Kalender, zeigt dort „Seite fehlt“ und wartet auf einen neuen Ort.
 */
export function pruneEventRefs(events: WorldEvent[], purgedIds: readonly string[]): WorldEvent[] {
  const gone = new Set(purgedIds);
  if (!events.some((e) => e.pageId !== null && gone.has(e.pageId))) return events;
  return events.map((e) => (e.pageId !== null && gone.has(e.pageId) ? { ...e, pageId: null } : e));
}

/** Wie viele Ereignisse finden an diesen Seiten statt? Für den Hinweis, bevor sie endgültig gelöscht werden. */
export function eventsAtPlaces(events: readonly WorldEvent[], pageIds: readonly string[]): number {
  const ids = new Set(pageIds);
  return events.filter((e) => e.placeId !== null && ids.has(e.placeId)).length;
}

/** Nach einer Änderung am Kalender: jedes Ereignis behält Jahr, Monat und Tag, so weit es geht. */
export function keepEventDates(events: WorldEvent[], before: CalendarDef, after: CalendarDef): WorldEvent[] {
  const move = (day: number) => dayIndexOf(keepDate(before, after, day * MINUTES_PER_DAY));
  let changed = false;
  const next = events.map((e) => {
    const day = move(e.day);
    const until = e.until === null ? null : Math.max(day, move(e.until));
    if (day === e.day && until === e.until) return e;
    changed = true;
    return { ...e, day, until };
  });
  return changed ? next : events;
}

// ── Einlesen ───────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const ref = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

/** Ereignisse aus gespeicherten Daten lesen; Fehlendes wird zu Vorgaben, nie zu einem Fehler. */
export function reviveEvents(raw: unknown): WorldEvent[] {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.events) ? raw.events : [];
  const seen = new Set<string>();
  const out: WorldEvent[] = [];
  for (const item of list) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '' || seen.has(item.id)) continue;
    if (typeof item.day !== 'number' || !Number.isFinite(item.day)) continue;
    seen.add(item.id);
    out.push(
      cleanEvent({
        id: item.id,
        title: text(item.title),
        day: item.day,
        minute: typeof item.minute === 'number' && Number.isFinite(item.minute) ? item.minute : null,
        days: num(item.days, 1),
        repeat: REPEATS.find((r) => r === item.repeat) ?? 'none',
        until: typeof item.until === 'number' && Number.isFinite(item.until) ? item.until : null,
        placeId: ref(item.placeId),
        pageId: ref(item.pageId),
        note: text(item.note),
      }),
    );
  }
  return out;
}

// ── Wann tritt es ein ──────────────────────────────────────────────────────

/** Tage, an denen das Ereignis zwischen `from` und `to` (beide eingeschlossen) beginnt. */
function startsBetween(cal: CalendarDef, e: WorldEvent, from: number, to: number): number[] {
  if (e.repeat === 'none') return e.day >= from && e.day <= to ? [e.day] : [];
  const lo = Math.max(from, e.day);
  const hi = e.until === null ? to : Math.min(to, Math.max(e.until, e.day));
  if (lo > hi) return [];
  const out: number[] = [];
  if (e.repeat === 'week') {
    // Eine Woche ist so lang wie die Woche des Kalenders (üblich: sieben Tage).
    const week = Math.max(1, cal.weekdays.length);
    let s = e.day + Math.ceil((lo - e.day) / week) * week;
    for (let n = 0; s <= hi && n < MAX_STEPS; n++, s += week) out.push(s);
    return out;
  }
  const first = fromDayIndex(cal, e.day);
  const begin = fromDayIndex(cal, lo);
  if (e.repeat === 'month') {
    const count = Math.max(1, cal.months.length);
    let index = Math.max((first.year - 1) * count + first.month, (begin.year - 1) * count + begin.month);
    for (let n = 0; n < MAX_STEPS; n++, index++) {
      const year = Math.floor(index / count) + 1;
      const month = index % count;
      const length = monthLength(cal, year, month);
      if (length < 1) continue;
      // Gibt es den Tag in diesem Monat nicht, gilt der letzte Tag des Monats.
      const s = dayIndexOfDate(cal, { year, month, day: Math.min(first.day, length) });
      if (s > hi) break;
      if (s >= lo) out.push(s);
    }
    return out;
  }
  for (let year = Math.max(first.year, begin.year), n = 0; n < MAX_STEPS; n++, year++) {
    const length = Math.max(1, monthLength(cal, year, first.month));
    const s = dayIndexOfDate(cal, { year, month: first.month, day: Math.min(first.day, length) });
    if (s > hi) break;
    if (s >= lo) out.push(s);
  }
  return out;
}

/** Jedes Eintreten eines Ereignisses, das die Tage `fromDay` bis `toDay` berührt – auch wenn es früher begann. */
export function occurrences(cal: CalendarDef, event: WorldEvent, fromDay: number, toDay: number): Occurrence[] {
  if (toDay < fromDay) return [];
  const span = Math.max(1, event.days) - 1;
  return startsBetween(cal, event, fromDay - span, toDay).map((start) => ({ event, start, end: start + span }));
}

/** Beginn eines Eintretens als Weltzeit; ganztägige beginnen um Mitternacht. */
export function occurrenceStart(o: Occurrence): number {
  return o.start * MINUTES_PER_DAY + (o.event.minute ?? 0);
}

/** Ende eines Eintretens als Weltzeit: Mitternacht nach dem letzten Tag. */
export function occurrenceEnd(o: Occurrence): number {
  return (o.end + 1) * MINUTES_PER_DAY;
}

function compareOccurrences(a: Occurrence, b: Occurrence): number {
  return (
    a.start - b.start ||
    (a.event.minute ?? -1) - (b.event.minute ?? -1) ||
    a.event.title.localeCompare(b.event.title, 'de') ||
    a.event.id.localeCompare(b.event.id)
  );
}

/** Alles, was die Tage `fromDay` bis `toDay` berührt: früher Begonnenes zuerst, dann nach Uhrzeit (ganztägig vorn). */
export function occurrencesInRange(cal: CalendarDef, events: readonly WorldEvent[], fromDay: number, toDay: number): Occurrence[] {
  return events.flatMap((e) => occurrences(cal, e, fromDay, toDay)).sort(compareOccurrences);
}

/** Was an diesem Tag ansteht oder läuft. */
export function eventsOnDay(cal: CalendarDef, events: readonly WorldEvent[], day: number): Occurrence[] {
  return occurrencesInRange(cal, events, day, day);
}

/** Das nächste Eintreten, das an `fromDay` läuft oder danach beginnt; null, wenn nichts mehr kommt. */
export function nextOccurrence(cal: CalendarDef, event: WorldEvent, fromDay: number): Occurrence | null {
  // Zwischen zwei Wiederholungen liegt höchstens ein Jahr; zwei Jahre voraus genügen sicher.
  const year = fromDayIndex(cal, Math.max(fromDay, event.day)).year;
  const reach = yearLength(cal, year) + yearLength(cal, year + 1) + 1;
  return occurrences(cal, event, fromDay, Math.max(fromDay, event.day) + reach)[0] ?? null;
}

/** Das erste Eintreten – auch wenn es längst vorbei ist. */
export function firstOccurrence(event: WorldEvent): Occurrence {
  return { event, start: event.day, end: event.day + Math.max(1, event.days) - 1 };
}

/** Für Listen: das nächste Eintreten ab `today` – oder das erste, wenn alles vorbei ist (`past`). */
export function eventWhen(cal: CalendarDef, event: WorldEvent, today: number): { occurrence: Occurrence; past: boolean } {
  const next = nextOccurrence(cal, event, today);
  return next ? { occurrence: next, past: false } : { occurrence: firstOccurrence(event), past: true };
}

// ── Monatsansicht ──────────────────────────────────────────────────────────

/** Ein Ereignis in einem Tagesfeld. Mehrtägige behalten über alle Tage dieselbe Zeile. */
export interface DayMark {
  occurrence: Occurrence;
  /** Zeile im Tagesfeld (0 = oberste). */
  lane: number;
  /** Erster Tag dieses Eintretens. */
  first: boolean;
  /** Letzter Tag dieses Eintretens. */
  last: boolean;
}

/** Ereignisse je Tag für die Tage `fromDay` bis `toDay`, nach Zeile sortiert. */
export function dayMarks(cal: CalendarDef, events: readonly WorldEvent[], fromDay: number, toDay: number): Map<number, DayMark[]> {
  const list = occurrencesInRange(cal, events, fromDay, toDay).sort((a, b) => a.start - b.start || b.end - a.end || compareOccurrences(a, b));
  /** Je Zeile der letzte belegte Tag. */
  const laneEnd: number[] = [];
  const out = new Map<number, DayMark[]>();
  for (const occurrence of list) {
    let lane = laneEnd.findIndex((end) => end < occurrence.start);
    if (lane < 0) lane = laneEnd.length;
    laneEnd[lane] = occurrence.end;
    for (let day = Math.max(fromDay, occurrence.start); day <= Math.min(toDay, occurrence.end); day++) {
      const mark: DayMark = { occurrence, lane, first: day === occurrence.start, last: day === occurrence.end };
      const marks = out.get(day);
      if (marks) marks.push(mark);
      else out.set(day, [mark]);
    }
  }
  for (const marks of out.values()) marks.sort((a, b) => a.lane - b.lane);
  return out;
}

// ── Ort ────────────────────────────────────────────────────────────────────

/** Liegt `placeId` an oder unter `ancestorId` im Baum? */
export type IsWithin = (placeId: string, ancestorId: string) => boolean;

/**
 * Zählt das Ereignis am Aufenthaltsort der Gruppe? Ohne Ort immer. Mit Ort nur, wenn die Gruppe an diesem Ort
 * oder an einem Ort darunter ist.
 */
export function eventAtPlace(event: WorldEvent, placeId: string | null, isWithin: IsWithin): boolean {
  if (event.placeId === null) return true;
  return placeId !== null && (placeId === event.placeId || isWithin(placeId, event.placeId));
}

export interface Upcoming {
  /** Hat begonnen und ist noch nicht vorbei (auch: findet heute statt und die Uhrzeit ist erreicht). */
  running: Occurrence[];
  /** Beginnt innerhalb der Vorschau. */
  upcoming: Occurrence[];
  /** So viele weitere gäbe es in dieser Zeit an anderen Orten – nur als Hinweis. */
  elsewhere: number;
}

/**
 * Anstehendes für den Spieltisch: was jetzt läuft und was in den nächsten `horizonDays` Tagen beginnt
 * (0 = nur heute), am Aufenthaltsort der Gruppe.
 */
export function upcomingEvents(
  cal: CalendarDef,
  events: readonly WorldEvent[],
  now: number,
  horizonDays: number,
  placeId: string | null,
  isWithin: IsWithin,
): Upcoming {
  const today = dayIndexOf(now);
  const reach = Number.isFinite(horizonDays) ? Math.max(0, Math.round(horizonDays)) : 0;
  const result: Upcoming = { running: [], upcoming: [], elsewhere: 0 };
  for (const o of occurrencesInRange(cal, events, today, today + reach)) {
    if (!eventAtPlace(o.event, placeId, isWithin)) result.elsewhere++;
    else if (occurrenceStart(o) <= now) result.running.push(o);
    else result.upcoming.push(o);
  }
  const byStart = (a: Occurrence, b: Occurrence) => occurrenceStart(a) - occurrenceStart(b) || compareOccurrences(a, b);
  result.running.sort(byStart);
  result.upcoming.sort(byStart);
  return result;
}

/** „heute“, „morgen“, „in 3 Tagen“ – für Tage ab heute. */
export function relativeDay(diff: number): string {
  return diff <= 0 ? 'heute' : diff === 1 ? 'morgen' : `in ${diff} Tagen`;
}

/** Eine Zeile der Fläche „Anstehende Ereignisse“. */
export interface AgendaItem {
  occurrence: Occurrence;
  /** Zählt am Ort der Gruppe. Falsch nur bei Ereignissen anderer Orte, die auf Wunsch mit gezeigt werden. */
  here: boolean;
  /** Uhrzeit des Beginns bei Anstehendem; leer bei ganztägigen und bei Laufendem. */
  clock: string;
  /** „Tag 2 von 3“, „seit 14:00“, „3 Tage, bis 19. Tauwind 701“ – oder leer. */
  detail: string;
}

export interface AgendaDay {
  day: number;
  /** „heute“, „morgen“, „in 3 Tagen“. */
  label: string;
  items: AgendaItem[];
}

export interface Agenda {
  /** Läuft gerade. */
  running: AgendaItem[];
  /** Beginnt innerhalb der Vorschau, nach Tagen. */
  days: AgendaDay[];
  /** So viele weitere gäbe es in dieser Zeit an anderen Orten (immer 0, wenn sie mit gezeigt werden). */
  hidden: number;
}

function runningDetail(o: Occurrence, today: number): string {
  const parts: string[] = [];
  if (o.event.minute !== null && o.start === today) parts.push(`seit ${formatClock(o.event.minute)}`);
  if (o.end > o.start) parts.push(`Tag ${Math.min(o.end, Math.max(o.start, today)) - o.start + 1} von ${o.end - o.start + 1}`);
  return parts.join(' · ') || 'heute';
}

function upcomingDetail(cal: CalendarDef, o: Occurrence): string {
  return o.end > o.start ? `${o.end - o.start + 1} Tage, bis ${formatDate(cal, fromDayIndex(cal, o.end))}` : '';
}

/**
 * Die Fläche „Anstehende Ereignisse“ fertig gerechnet: was läuft und was in den nächsten `horizonDays` Tagen
 * beginnt, nach Tagen geordnet. `elsewhere`: Ereignisse anderer Orte stehen mit dabei (`here` ist dann falsch) –
 * sonst werden sie nur gezählt.
 */
export function agenda(
  cal: CalendarDef,
  events: readonly WorldEvent[],
  now: number,
  horizonDays: number,
  placeId: string | null,
  isWithin: IsWithin,
  elsewhere = false,
): Agenda {
  const today = dayIndexOf(now);
  const reach = Number.isFinite(horizonDays) ? Math.max(0, Math.round(horizonDays)) : 0;
  const result: Agenda = { running: [], days: [], hidden: 0 };
  const list = occurrencesInRange(cal, events, today, today + reach).sort((a, b) => occurrenceStart(a) - occurrenceStart(b) || compareOccurrences(a, b));
  for (const o of list) {
    const here = eventAtPlace(o.event, placeId, isWithin);
    if (!here && !elsewhere) {
      result.hidden++;
      continue;
    }
    if (occurrenceStart(o) <= now) {
      result.running.push({ occurrence: o, here, clock: '', detail: runningDetail(o, today) });
      continue;
    }
    const item: AgendaItem = { occurrence: o, here, clock: o.event.minute === null ? '' : formatClock(o.event.minute), detail: upcomingDetail(cal, o) };
    const last = result.days[result.days.length - 1];
    if (last && last.day === o.start) last.items.push(item);
    else result.days.push({ day: o.start, label: relativeDay(o.start - today), items: [item] });
  }
  return result;
}

/** Die Fläche zeigt höchstens so viele Zeilen auf einmal; der Rest kommt auf Wunsch. */
export const AGENDA_ROWS = 200;

/**
 * Die Fläche auf `max` Zeilen kürzen – die frühesten zuerst: erst was läuft, dann Tag für Tag. `left` sagt, wie
 * viele Zeilen dadurch fehlen (0 = alles ist da, dann kommt dieselbe Liste zurück). Gerechnet bleibt alles; gekürzt
 * wird nur, was gezeichnet wird – eine lange Vorschau mit vielen Wiederholungen bremst sonst den ganzen Tisch.
 */
export function limitAgenda(full: Agenda, max: number): { agenda: Agenda; left: number } {
  const total = full.running.length + full.days.reduce((n, d) => n + d.items.length, 0);
  const room = Number.isFinite(max) ? Math.max(0, Math.round(max)) : total;
  if (total <= room) return { agenda: full, left: 0 };
  const running = full.running.slice(0, room);
  let free = room - running.length;
  const days: AgendaDay[] = [];
  for (const d of full.days) {
    if (free <= 0) break;
    const items = d.items.slice(0, free);
    free -= items.length;
    days.push(items.length === d.items.length ? d : { ...d, items });
  }
  return { agenda: { running, days, hidden: full.hidden }, left: total - room };
}

/**
 * Was beginnt, während die Weltzeit von `from` nach `to` läuft (Beginn nach `from`, spätestens `to`), am Ort der
 * Gruppe? Je Ereignis höchstens einmal – bei Wiederholungen das jüngste Eintreten –, nach Beginn geordnet.
 */
export function startedEvents(
  cal: CalendarDef,
  events: readonly WorldEvent[],
  from: number,
  to: number,
  placeId: string | null,
  isWithin: IsWithin,
): Occurrence[] {
  if (!(to > from)) return [];
  const out: Occurrence[] = [];
  for (const e of events) {
    if (!eventAtPlace(e, placeId, isWithin)) continue;
    const started = startsBetween(cal, e, dayIndexOf(from), dayIndexOf(to))
      .map((start): Occurrence => ({ event: e, start, end: start + Math.max(1, e.days) - 1 }))
      .filter((o) => occurrenceStart(o) > from && occurrenceStart(o) <= to);
    const last = started[started.length - 1];
    if (last) out.push(last);
  }
  return out.sort((a, b) => occurrenceStart(a) - occurrenceStart(b) || compareOccurrences(a, b));
}

// ── Seiten ─────────────────────────────────────────────────────────────────

/** Ereignisse einer Seite: die dort stattfinden oder auf sie verweisen, in der Reihenfolge ihres ersten Tages. */
export function eventsOfPage(events: readonly WorldEvent[], pageId: string): WorldEvent[] {
  return events
    .filter((e) => e.placeId === pageId || e.pageId === pageId)
    .sort((a, b) => a.day - b.day || (a.minute ?? -1) - (b.minute ?? -1) || a.title.localeCompare(b.title, 'de'));
}

// ── Anzeige ────────────────────────────────────────────────────────────────

/** „17. Tauwind 701“, „17. Tauwind 701, 18:00“ oder „17.–19. Tauwind 701“. */
export function occurrenceText(cal: CalendarDef, o: Occurrence): string {
  const a = fromDayIndex(cal, o.start);
  const clock = o.event.minute === null ? '' : `, ${formatClock(o.event.minute)}`;
  if (o.end <= o.start) return `${formatDate(cal, a)}${clock}`;
  const b = fromDayIndex(cal, o.end);
  const from = a.year === b.year && a.month === b.month ? `${a.day}.` : a.year === b.year ? `${a.day}. ${cal.months[a.month]?.name ?? ''}` : formatDate(cal, a);
  return `${from} – ${formatDate(cal, b)}${clock}`;
}

/** „Jede Woche“, „Jedes Jahr bis 3. Tauwind 705“ – leer bei einmaligen Ereignissen. */
export function repeatText(cal: CalendarDef, e: WorldEvent): string {
  if (e.repeat === 'none') return '';
  return e.until === null ? REPEAT_LABELS[e.repeat] : `${REPEAT_LABELS[e.repeat]} bis ${formatDate(cal, fromDayIndex(cal, e.until))}`;
}

/** Was an einem bestimmten Tag dazu zu sagen ist: „18:00“, „Tag 2 von 3“ oder beides; leer bei ganztägig und eintägig. */
export function occurrenceDayText(o: Occurrence, day: number): string {
  const parts: string[] = [];
  if (o.event.minute !== null && day === o.start) parts.push(formatClock(o.event.minute));
  if (o.end > o.start) parts.push(`Tag ${Math.min(o.end, Math.max(o.start, day)) - o.start + 1} von ${o.end - o.start + 1}`);
  return parts.join(' · ');
}

// ── Eingabe ────────────────────────────────────────────────────────────────

/** Tagesnummer eines eingegebenen Datums; Jahr, Monat und Tag werden auf das Mögliche begrenzt. */
export function dayOfDate(cal: CalendarDef, p: DateParts): number {
  const year = Math.max(1, Math.round(p.year));
  const month = Math.min(Math.max(0, Math.round(p.month)), Math.max(0, cal.months.length - 1));
  const day = Math.min(Math.max(1, Math.round(p.day)), Math.max(1, monthLength(cal, year, month)));
  return dayIndexOfDate(cal, { year, month, day });
}

/** Dasselbe Datum ein Jahr später – Vorschlag für das Ende einer Wiederholung. */
export function sameDateNextYear(cal: CalendarDef, day: number): number {
  const d = fromDayIndex(cal, day);
  return dayOfDate(cal, { year: d.year + 1, month: d.month, day: d.day });
}

/** „18:05“ → Minute des Tages; leer oder unlesbar → null (ganztägig). */
export function clockToMinute(value: string): number | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(value);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}

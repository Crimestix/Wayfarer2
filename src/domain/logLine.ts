/**
 * Wie eine Zeile der Mitschrift gezeigt wird – überall gleich: Name der Art, Kopfzeile, Text darunter, Stand einer
 * Abmachung. Alles wird aus der Zeile gelesen; eine Art bleibt eine Marke an der Zeile. Reine Rechnung.
 */
import { markLabel } from './logMarks';
import { entryPageIds, type LogEntry } from './sessionLog';
import { travelText } from './sessionLog';

/** Name der Art in der Kopfangabe einer Zeile; leer bei einer Notiz. */
export function entryKindLabel(e: Pick<LogEntry, 'kind' | 'mark'>): string {
  switch (e.kind) {
    case 'note':
      return e.mark === null ? '' : markLabel(e.mark);
    case 'time':
      return 'Zeit';
    case 'travel':
    case 'place':
      return 'Ortswechsel';
    case 'clock':
      return 'Uhr';
    case 'event':
      return 'Ereignis';
  }
}

export interface Headline {
  /** Worte vor den Seiten („Begegnung mit“, „Ankunft:“). */
  before: string;
  /** Seiten, die die Kopfzeile nennt – sie stehen dann nicht noch einmal unter der Zeile. */
  pageIds: string[];
  /** Worte nach den Seiten („sagte“, „erfährt“). */
  after: string;
  /** Ein begonnenes Ereignis des Kalenders – es steht in eigener Farbe. */
  event: boolean;
}

const head = (before: string, pageIds: string[] = [], after = ''): Headline => ({ before, pageIds, after, event: false });

const EVENT_PREFIX = 'Ereignis beginnt: ';

/**
 * Kopfzeile einer Zeile, wenn ihre Art eine hat: „Begegnung mit …“, „Kampf gegen …“, „… sagte“, „Ankunft: …“.
 * Die Namen kommen von den Seiten, die die Zeile nennt (`alive`: gibt es die Seite noch?). Ohne passende Seite
 * gibt es keine Kopfzeile – dann spricht der Text allein.
 */
export function entryHeadline(e: LogEntry, alive: (pageId: string) => boolean): Headline | null {
  if (e.undone) return null;
  if (e.kind === 'travel' || e.kind === 'place') return e.pageId !== null && alive(e.pageId) ? head('Ankunft:', [e.pageId]) : null;
  if (e.kind === 'event') return !e.edited && e.text.startsWith(EVENT_PREFIX) ? { ...head(e.text.slice(EVENT_PREFIX.length)), event: true } : null;
  if (e.kind !== 'note' || e.mark === null) return null;
  const pages = entryPageIds(e).filter(alive);
  const first = pages.slice(0, 1);
  switch (e.mark) {
    case 'meeting':
      return pages.length > 0 ? head('Begegnung mit', pages) : null;
    case 'fight':
      return pages.length > 0 ? head('Kampf gegen', pages) : head('Kampf');
    case 'quote':
      return first.length > 0 ? head('', first, 'sagte') : null;
    case 'wish':
      return first.length > 0 ? head('Wunsch von', first) : null;
    case 'knowledge':
      return first.length > 0 ? head('', first, 'erfährt') : null;
    case 'discovery':
      return first.length > 0 ? head('Entdeckt:', first) : null;
    default:
      return null;
  }
}

const QUOTED = /^\s*[„“"»«]/;

/**
 * Der Text unter der Kopfzeile. Sagt die Kopfzeile schon alles (Ankunft an einem Ort, ein begonnenes Ereignis),
 * bleibt er leer; eine Reise nennt nur noch ihre Dauer. Was der Spielleiter selbst geschrieben oder geändert hat,
 * steht immer so da, wie er es schrieb – ein Zitat in Anführungszeichen.
 */
export function entryBody(e: LogEntry, headline: Headline | null): string {
  if (headline !== null && !e.edited) {
    if (e.kind === 'travel') return travelText(e.minutes ?? 0);
    if (e.kind === 'place' || e.kind === 'event') return '';
  }
  if (e.kind === 'note' && e.mark === 'quote' && !QUOTED.test(e.text)) return `„${e.text}“`;
  return e.text;
}

/** Seiten, die unter der Zeile als Marken stehen: alle genannten, ohne die der Kopfzeile. */
export function entryChipIds(e: LogEntry, headline: Headline | null): string[] {
  const taken = headline?.pageIds ?? [];
  return entryPageIds(e).filter((id) => !taken.includes(id));
}

/** „heute“, „morgen“, „in 3 Tagen“, „gestern“, „vor 2 Tagen“ – Abstand einer Frist in Welttagen. */
export function relativeDue(diff: number): string {
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff === -1) return 'gestern';
  return diff > 0 ? `in ${diff} Tagen` : `vor ${-diff} Tagen`;
}

export interface PromiseState {
  /** „Offen, ohne Frist“, „Frist: …“, „Erledigt“, „Gescheitert“. */
  text: string;
  /** Offen und die Frist ist vorbei. */
  overdue: boolean;
}

/** Stand einer Abmachung in Worten. `dateOf` schreibt den Tag der Frist aus. */
export function promiseState(e: Pick<LogEntry, 'status' | 'due'>, now: number, dateOf: (time: number) => string): PromiseState {
  if (e.status === 'yes') return { text: 'Erledigt', overdue: false };
  if (e.status === 'no') return { text: 'Gescheitert', overdue: false };
  if (e.due === null) return { text: 'Offen, ohne Frist', overdue: false };
  const diff = Math.floor(e.due / 1440) - Math.floor(now / 1440);
  return { text: `Frist: ${dateOf(e.due)} (${relativeDue(diff)})`, overdue: e.due < now };
}

/**
 * Eine Zeile in einem Satz, für den Rückblick und die Zusammenfassung: Kopfzeile (mit den Titeln der Seiten) und
 * Text, wie sie geschrieben wurden. `titleOf` gibt null für eine Seite, die es nicht mehr gibt.
 */
export function entryPlainLine(e: LogEntry, titleOf: (pageId: string) => string | null): string {
  const headline = entryHeadline(e, (id) => titleOf(id) !== null);
  const body = entryBody(e, headline).trim();
  if (headline === null) return body;
  const names = headline.pageIds.map((id) => titleOf(id) ?? '').filter((t) => t !== '').join(', ');
  const top = [headline.before, names, headline.after].filter((t) => t !== '').join(' ');
  return body === '' ? top : `${top} · ${body}`;
}

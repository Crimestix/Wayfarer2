/**
 * Mitschrift: ein einziges Buch, in dem alles steht, was am Tisch festgehalten wird. Reine Daten und Rechnung.
 *
 * Dazu gehören die Sessions (Spielabende): jede hat Nummer, Titel, echtes Datum, Beginn und Ende in Weltzeit.
 * Läuft eine Session, trägt jede neue Zeile ihre Kennung; ohne laufende Session lässt sich trotzdem alles
 * festhalten. Die Handgriffe für Sessions stehen in `sessions.ts`.
 *
 * Zeilen entstehen von selbst, wenn am Tisch Zeit vergeht, die Gruppe reist, ihr Ort wechselt oder
 * eine Uhr voll wird – dazu schreibt der Spielleiter eigene. Jede Zeile trägt die Weltzeit, zu der
 * sie entstand. Gespeichert wird die Mitschrift in der Kampagne.
 */
import type { World } from './calendar';
import type { IdMaker } from './pages';
import { isLogMark, statusFor, type LogMark, type LogStatus } from './logMarks';
import { formatDuration } from './travel';

export type LogKind = 'note' | 'time' | 'travel' | 'place' | 'clock' | 'event';

/** Eine Seite, die in einer Zeile mit „@“ genannt ist – unter dem Namen, der im Text steht. */
export interface LogRef {
  pageId: string;
  label: string;
}

export interface LogEntry {
  id: string;
  kind: LogKind;
  text: string;
  /** Weltzeit der Zeile (Minuten); bei Zeit und Reise der Stand *nach* dem Sprung. */
  time: number;
  /** Echte Zeit des Eintrags (Millisekunden). */
  at: number;
  /** Seite, die die Zeile nennt – ein Klick öffnet sie. */
  pageId: string | null;
  /** Vergangene Minuten (Zeit, Reise), sonst null. */
  minutes: number | null;
  /** Uhr, die voll wurde. */
  clockId: string | null;
  /** Ereignis des Kalenders, das begonnen hat. */
  eventId: string | null;
  /** Die Zeile entstand, weil Zeit verging – nimmt man den Zeitsprung zurück, geht sie mit. */
  auto: boolean;
  /** Vom Spielleiter nachträglich geändert; solche Zeilen werden nie von selbst entfernt. */
  edited: boolean;
  /** Der Zeitsprung dieser Zeile wurde zurückgenommen (nur bei geänderten Zeilen – andere verschwinden). */
  undone: boolean;
  /** Art einer eigenen Zeile („Begegnung“, „Abmachung“ …); null = Notiz. */
  mark: LogMark | null;
  /** Stand, wenn die Art einen kennt (Abmachung offen/gehalten/gebrochen), sonst null. */
  status: LogStatus | null;
  /** Mit „@“ genannte Seiten; ihr Name steht im Text. */
  refs: LogRef[];
  /** Weitere Seiten, die die Zeile als Marke trägt, ohne dass ihr Name im Text steht. */
  pages: string[];
  /** Session, in der die Zeile entstand; null = ohne Session. */
  sessionId: string | null;
  /** Ort der Gruppe, als die Zeile entstand (nur ein Vermerk an der Zeile); null = unbekannt oder kein Ort. */
  placeId: string | null;
  /** Frist einer Abmachung in Weltzeit (Minuten); null = ohne Frist. */
  due: number | null;
}

/** Eine Session: ein Spielabend. */
export interface Session {
  id: string;
  number: number;
  title: string;
  /** Echtes Datum des Spielabends (JJJJ-MM-TT) oder leer. */
  realDate: string;
  /** Beginn in Weltzeit (Minuten). */
  startAt: number;
  /** Ende in Weltzeit; null, solange sie nie beendet wurde. */
  endAt: number | null;
}

export interface SessionLog {
  entries: LogEntry[];
  sessions: Session[];
  /** Die laufende Session; null, wenn keine läuft. */
  runningId: string | null;
  /** Session, für die „Letztes Mal“ ausgeblendet wurde. */
  recapHidden: string | null;
}

export const EMPTY_LOG: SessionLog = { entries: [], sessions: [], runningId: null, recapHidden: null };

const entry = (input: Pick<LogEntry, 'id' | 'kind' | 'text' | 'time' | 'at'> & Partial<LogEntry>): LogEntry => ({
  pageId: null,
  minutes: null,
  clockId: null,
  eventId: null,
  auto: false,
  edited: false,
  undone: false,
  mark: null,
  status: null,
  refs: [],
  pages: [],
  sessionId: null,
  due: null,
  ...input,
  placeId: input.placeId ?? null,
});

/** Neue Zeilen kommen ans Ende und tragen die laufende Session. */
const append = (log: SessionLog, ...entries: LogEntry[]): SessionLog =>
  entries.length === 0 ? log : { ...log, entries: [...log.entries, ...entries.map((e) => (e.sessionId === null && log.runningId !== null ? { ...e, sessionId: log.runningId } : e))] };

/** Wann und von wem eine Zeile kommt. */
export interface LogStamp {
  id: string;
  /** Weltzeit. */
  time: number;
  /** Echte Zeit. */
  at: number;
  /** Ort der Gruppe in diesem Augenblick. */
  placeId?: string | null;
}

// ── Texte ──────────────────────────────────────────────────────────────────

/** „20 Min. vergangen“, mit Anlass „Lange Rast, 8 Std. vergangen“. */
export function timeText(minutes: number, label = ''): string {
  const passed = `${formatDuration(minutes)} vergangen`;
  return label.trim() ? `${label.trim()}, ${passed}` : passed;
}

/** „Reise nach Dreibrück, 2 Std.“ – ohne Ziel „Reise, 2 Std.“. */
export function travelText(minutes: number, destination = ''): string {
  return `${destination.trim() ? `Reise nach ${destination.trim()}` : 'Reise'}, ${formatDuration(minutes)}`;
}

export const placeText = (title: string | null): string => (title !== null && title.trim() ? `Ort der Gruppe: ${title.trim()}` : 'Aufenthaltsort offen');
export const clockText = (name: string): string => `Uhr „${name.trim() || 'Uhr'}“ ist voll`;

export const eventStartText = (title: string): string => `Ereignis beginnt: ${title.trim() || 'Ohne Titel'}`;

/** Text der früheren Trennzeile „Neuer Abend“ – nur noch gebraucht, um alte Spielstände zu lesen. */
function eveningText(at: number): string {
  return `Abend vom ${new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

// ── Zeilen schreiben ───────────────────────────────────────────────────────

const WORD_CHAR = /^[\p{L}\p{N}]$/u;
const wordBefore = (text: string, i: number): boolean => {
  if (i <= 0) return false;
  const low = text.charCodeAt(i - 1);
  const from = low >= 0xdc00 && low <= 0xdfff && i >= 2 ? i - 2 : i - 1;
  return WORD_CHAR.test(String.fromCodePoint(text.codePointAt(from) ?? 0));
};
const wordAt = (text: string, i: number): boolean => i < text.length && WORD_CHAR.test(String.fromCodePoint(text.codePointAt(i) ?? 0));

/** Steht der Name an dieser Stelle als eigenes Wort – nicht als Stück eines längeren („Ost“ in „Osten“)? */
function labelAt(text: string, label: string, i: number): boolean {
  if (label === '' || !text.startsWith(label, i)) return false;
  const end = i + label.length;
  // Eine Grenze zählt nur dort, wo der Name selbst mit Buchstabe oder Ziffer anfängt oder aufhört.
  if (wordAt(label, 0) && wordBefore(text, i)) return false;
  if (wordBefore(label, label.length) && wordAt(text, end)) return false;
  return true;
}

/**
 * Wo steht der Name einer Seite im Text? Die erste Stelle ab `from`, an der er als eigenes Wort steht –
 * mitten in einem längeren Wort zählt er nicht. -1, wenn er nirgends so steht.
 */
export function findLabel(text: string, label: string, from = 0): number {
  if (label === '') return -1;
  for (let i = text.indexOf(label, Math.max(0, from)); i >= 0; i = text.indexOf(label, i + 1)) if (labelAt(text, label, i)) return i;
  return -1;
}

/** Von den genannten Seiten bleiben die, deren Name (noch) als eigenes Wort im Text steht – jede Seite und jeder Name einmal. */
export function keepRefs(text: string, refs: readonly LogRef[]): LogRef[] {
  const out: LogRef[] = [];
  for (const r of refs) {
    const label = r.label.trim();
    if (label === '' || findLabel(text, label) < 0) continue;
    if (out.some((o) => o.label === label || o.pageId === r.pageId)) continue;
    out.push({ pageId: r.pageId, label });
  }
  return out;
}

/** Eigene Zeile des Spielleiters; leerer Text schreibt nichts. `more`: Art der Zeile und mit „@“ genannte Seiten. */
export function addNote(
  log: SessionLog,
  stamp: LogStamp,
  text: string,
  pageId: string | null = null,
  more: { mark?: LogMark | null; refs?: readonly LogRef[] } = {},
): SessionLog {
  const clean = text.trim();
  if (!clean) return log;
  const mark = more.mark ?? null;
  return append(log, entry({ ...stamp, kind: 'note', text: clean, pageId, mark, status: statusFor(mark, null), refs: keepRefs(clean, more.refs ?? []) }));
}

/**
 * Etwas Vergangenes nachtragen: eine eigene Zeile mit frei gewählter Weltzeit (`stamp.time`). Sie steht im Buch
 * hinter der letzten Zeile, die nicht später liegt – so bleibt die Reihenfolge die der Welt. `sessionId` nennt die
 * Session ausdrücklich (null = keine); die laufende wird hier nie von selbst gestempelt.
 */
export function addPastNote(log: SessionLog, stamp: LogStamp, text: string, more: { mark?: LogMark | null; refs?: readonly LogRef[]; sessionId: string | null }): SessionLog {
  const clean = text.trim();
  if (!clean || log.entries.some((e) => e.id === stamp.id)) return log;
  const mark = more.mark ?? null;
  const sessionId = more.sessionId !== null && log.sessions.some((s) => s.id === more.sessionId) ? more.sessionId : null;
  const time = Math.max(0, Math.round(stamp.time));
  const line = entry({ ...stamp, time, kind: 'note', text: clean, mark, status: statusFor(mark, null), refs: keepRefs(clean, more.refs ?? []), sessionId });
  let at = 0;
  for (let i = log.entries.length - 1; i >= 0; i--) {
    if ((log.entries[i] as LogEntry).time <= time) {
      at = i + 1;
      break;
    }
  }
  return { ...log, entries: [...log.entries.slice(0, at), line, ...log.entries.slice(at)] };
}

/** Zeit ist vergangen (`stamp.time`: die Weltzeit danach). */
export function addTime(log: SessionLog, stamp: LogStamp, minutes: number, label = ''): SessionLog {
  return minutes > 0 ? append(log, entry({ ...stamp, kind: 'time', text: timeText(minutes, label), minutes, auto: true })) : log;
}

/** Die Gruppe ist gereist (`stamp.time`: die Weltzeit bei der Ankunft). */
export function addTravel(log: SessionLog, stamp: LogStamp, minutes: number, destination: { pageId: string; title: string } | null): SessionLog {
  return append(
    log,
    entry({ ...stamp, kind: 'travel', text: travelText(minutes, destination?.title ?? ''), minutes: Math.max(0, minutes), pageId: destination?.pageId ?? null, auto: true }),
  );
}

/** Der Ort der Gruppe hat gewechselt (null = kein Ort mehr). */
export function addPlace(log: SessionLog, stamp: LogStamp, place: { pageId: string; title: string } | null): SessionLog {
  return append(log, entry({ ...stamp, kind: 'place', text: placeText(place?.title ?? null), pageId: place?.pageId ?? null }));
}

/** Eine Uhr ist voll. `auto`: sie hat sich mit der Weltzeit gefüllt (und leert sich beim Zurücknehmen wieder). */
export function addClockFull(log: SessionLog, stamp: LogStamp, clock: { id: string; name: string }, auto: boolean): SessionLog {
  return append(log, entry({ ...stamp, kind: 'clock', text: clockText(clock.name), clockId: clock.id, auto }));
}

/** Ein Ereignis des Kalenders, das begonnen hat, während Zeit verging. */
export interface StartedEvent {
  eventId: string;
  title: string;
  /** Weltzeit des Beginns. */
  time: number;
  /** Seite des Ereignisses, wenn es eine hat. */
  pageId: string | null;
}

/**
 * Ein Ereignis hat begonnen, während am Tisch Zeit verging. Die Zeile trägt die Weltzeit des Beginns
 * (`stamp.time`) und geht mit, wenn die Zeit wieder vor diesen Beginn zurückgenommen wird.
 */
export function addEventStart(log: SessionLog, stamp: LogStamp, event: { id: string; title: string; pageId: string | null }): SessionLog {
  return append(log, entry({ ...stamp, kind: 'event', text: eventStartText(event.title), eventId: event.id, pageId: event.pageId, auto: true }));
}

/**
 * Die Weltzeit stand auf `from` und steht wieder auf `to`: von selbst geschriebene Zeilen über Ereignisse, die
 * in dieser zurückgenommenen Spanne beginnen (nach `to`, spätestens `from`), verschwinden. Eine umgeschriebene
 * bleibt stehen und gilt als „zurückgenommen“. Zeilen außerhalb der Spanne bleiben immer – etwa die früherer
 * Abende, wenn die Weltzeit inzwischen im Kalender zurückgestellt wurde.
 */
export function takeBackEvents(log: SessionLog, from: number, to: number): SessionLog {
  if (!(to < from)) return log;
  const hit = (e: LogEntry) => e.kind === 'event' && e.auto && !e.undone && e.time > to && e.time <= from;
  if (!log.entries.some(hit)) return log;
  return { ...log, entries: log.entries.flatMap((e) => (hit(e) ? (e.edited ? [{ ...e, undone: true }] : []) : [e])) };
}

// ── Zeilen ändern ──────────────────────────────────────────────────────────

/** Text einer Zeile ändern; leerer Text lässt sie, wie sie ist (gelöscht wird nur ausdrücklich). */
export function editEntry(log: SessionLog, id: string, text: string): SessionLog {
  const clean = text.trim();
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || !clean || cur.text === clean) return log;
  return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, text: clean, edited: true, refs: keepRefs(clean, e.refs) } : e)) };
}

/** Art einer eigenen Zeile setzen oder nehmen (null = Notiz). Zeilen, die von selbst entstanden sind, haben keine Art. */
export function setEntryMark(log: SessionLog, id: string, mark: LogMark | null): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || cur.kind !== 'note' || cur.mark === mark) return log;
  return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, mark, status: statusFor(mark, e.status), due: mark === 'promise' ? e.due : null } : e)) };
}

/** Stand einer Zeile setzen (Abmachung gehalten, Gerücht stimmt …); ohne passende Art bleibt alles, wie es ist. */
export function setEntryStatus(log: SessionLog, id: string, status: LogStatus): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || cur.status === null || cur.status === status) return log;
  return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, status } : e)) };
}

/**
 * Eine weitere Seite an einer Zeile nennen: steht ihr Name (als eigenes Wort) im Text, wird er zum Verweis, sonst
 * trägt die Zeile die Seite als Marke. Was die Zeile schon nennt, bleibt – die neue Seite kommt dazu. Die erste
 * Marke einer eigenen Zeile steht in `pageId`; bei Zeilen, die von selbst entstanden sind, gehört `pageId` dem
 * Ziel der Reise, dem Ort oder dem Ereignis und wird nie überschrieben.
 */
export function linkEntryPage(log: SessionLog, id: string, page: { pageId: string; names: readonly string[] }): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || entryPageIds(cur).includes(page.pageId)) return log;
  const label = page.names.map((n) => n.trim()).find((n) => n !== '' && findLabel(cur.text, n) >= 0);
  if (label !== undefined && !cur.refs.some((r) => r.label === label))
    return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, refs: [...e.refs, { pageId: page.pageId, label }] } : e)) };
  if (cur.kind === 'note' && cur.pageId === null) return setEntryPage(log, id, page.pageId);
  return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, pages: [...e.pages, page.pageId] } : e)) };
}

/** Den Verweis auf eine Seite aus einer Zeile lösen – der Text bleibt, wie er ist. */
export function unlinkEntryPage(log: SessionLog, id: string, pageId: string): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || !entryPageIds(cur).includes(pageId)) return log;
  return {
    ...log,
    entries: log.entries.map((e) =>
      e.id === id ? { ...e, pageId: e.pageId === pageId ? null : e.pageId, refs: e.refs.filter((r) => r.pageId !== pageId), pages: e.pages.filter((p) => p !== pageId) } : e,
    ),
  };
}

/** Alle Seiten, die eine Zeile nennt – jede einmal. */
export function entryPageIds(e: Pick<LogEntry, 'pageId' | 'refs' | 'pages'>): string[] {
  const out: string[] = e.pageId !== null ? [e.pageId] : [];
  for (const p of e.pages) if (!out.includes(p)) out.push(p);
  for (const r of e.refs) if (!out.includes(r.pageId)) out.push(r.pageId);
  return out;
}

/** Nennt die Zeile diese Seite – als Marke oder als Verweis im Text? */
export const entryNamesPage = (e: Pick<LogEntry, 'pageId' | 'refs' | 'pages'>, pageId: string): boolean =>
  e.pageId === pageId || e.pages.includes(pageId) || e.refs.some((r) => r.pageId === pageId);

/** Zeilen, die eine Seite nennen – neueste zuerst. */
export function linesOfPage(log: SessionLog, pageId: string): LogEntry[] {
  const out: LogEntry[] = [];
  for (let i = log.entries.length - 1; i >= 0; i--) {
    const e = log.entries[i] as LogEntry;
    if (entryNamesPage(e, pageId)) out.push(e);
  }
  return out;
}

export interface TextPart {
  text: string;
  /** Seite, auf die dieses Stück verweist; null = gewöhnlicher Text. */
  pageId: string | null;
}

/** Den Text einer Zeile in Stücke teilen: die Namen genannter Seiten werden zu Verweisen (längster Name zuerst, nur als eigenes Wort). */
export function textParts(text: string, refs: readonly LogRef[]): TextPart[] {
  const known = refs.filter((r) => r.label !== '').sort((a, b) => b.label.length - a.label.length);
  if (known.length === 0) return text === '' ? [] : [{ text, pageId: null }];
  const parts: TextPart[] = [];
  let plain = '';
  let i = 0;
  while (i < text.length) {
    const hit = known.find((r) => labelAt(text, r.label, i));
    if (hit) {
      if (plain !== '') parts.push({ text: plain, pageId: null });
      plain = '';
      parts.push({ text: hit.label, pageId: hit.pageId });
      i += hit.label.length;
    } else {
      plain += text[i];
      i++;
    }
  }
  if (plain !== '') parts.push({ text: plain, pageId: null });
  return parts;
}

/** Frist einer Abmachung setzen oder nehmen (null). Andere Zeilen haben keine Frist. */
export function setEntryDue(log: SessionLog, id: string, due: number | null): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  const next = due === null || !Number.isFinite(due) ? null : Math.max(0, Math.round(due));
  if (!cur || cur.mark !== 'promise' || cur.due === next) return log;
  return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, due: next } : e)) };
}

/** Seite einer Zeile setzen oder lösen (null). */
export function setEntryPage(log: SessionLog, id: string, pageId: string | null): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || cur.pageId === pageId) return log;
  return { ...log, entries: log.entries.map((e) => (e.id === id ? { ...e, pageId } : e)) };
}

/** Ergebnis einer Änderung, die eine eigene Zeile ersetzt: was ging (zum Zurückholen) und ob eine neue kam. */
export interface LogChange {
  log: SessionLog;
  removed: { entry: LogEntry; index: number } | null;
  added: boolean;
}

/**
 * Für Zeilen, die Weltwerk selbst schreibt (Antwort einer Frage, „Gespielt“): Die jüngste Zeile der laufenden
 * Session, auf die `old` passt, geht – nur wenn sie nie umgeschrieben wurde. Dann kommt `text` als neue Zeile
 * dazu, außer dieselbe Zeile steht in dieser Session schon da. Ohne laufende Session bleibt alles, wie es ist.
 */
export function replaceOwnLine(
  log: SessionLog,
  stamp: LogStamp,
  old: ((e: LogEntry) => boolean) | null,
  text: string | null,
  pageId: string | null,
): LogChange {
  const running = log.runningId;
  if (running === null) return { log, removed: null, added: false };
  let next = log;
  let removed: LogChange['removed'] = null;
  if (old) {
    for (let i = log.entries.length - 1; i >= 0; i--) {
      const e = log.entries[i] as LogEntry;
      if (e.sessionId !== running || e.kind !== 'note' || !old(e)) continue;
      if (!e.edited) {
        removed = { entry: e, index: i };
        next = removeEntry(log, e.id);
      }
      break;
    }
  }
  const clean = text?.trim() ?? '';
  if (clean === '' || next.entries.some((e) => e.sessionId === running && e.kind === 'note' && e.text === clean)) return { log: next, removed, added: false };
  return { log: addNote(next, stamp, clean, pageId), removed, added: true };
}

export function removeEntry(log: SessionLog, id: string): SessionLog {
  return log.entries.some((e) => e.id === id) ? { ...log, entries: log.entries.filter((e) => e.id !== id) } : log;
}

/**
 * Eine eben gelöschte Zeile zurückholen – an ihre alte Stelle (oder ans Ende, wenn die Liste kürzer wurde).
 * Gibt es ihre Session inzwischen nicht mehr, kommt sie ohne Session zurück.
 */
export function restoreEntry(log: SessionLog, removed: LogEntry, index: number): SessionLog {
  if (log.entries.some((e) => e.id === removed.id)) return log;
  const at = Math.min(log.entries.length, Math.max(0, Math.round(index)));
  const entry = removed.sessionId !== null && !log.sessions.some((s) => s.id === removed.sessionId) ? { ...removed, sessionId: null } : removed;
  return { ...log, entries: [...log.entries.slice(0, at), entry, ...log.entries.slice(at)] };
}

export interface TakeBackOptions {
  /**
   * Zurückgenommen wurde eine Reise (an der Karte), nicht der letzte Zeitsprung: ihre Zeile wird auch
   * dann gefunden, wenn seither mehr Zeit verging, als sie dauerte.
   */
  journey?: boolean;
  /** Ziel der zurückgenommenen Reise (der Ort, von dem die Gruppe dabei zurückkehrt) – ihre Zeile nennt diese Seite. */
  placeId?: string | null;
  /** Uhren, die durch das Zurücknehmen nicht mehr voll sind: ihre von selbst geschriebene „voll“-Zeile geht mit. */
  emptied?: readonly string[];
  /**
   * Zählt dieses Ereignis an dem Ort, an dem die Gruppe nach dem Zurücknehmen der Reise wieder steht? Die Zeilen
   * „Ereignis beginnt“, die die Reise schrieb, galten ihrem Ziel; bleiben dürfen nur die, die auch hier zählen.
   * Ohne Angabe gehen alle Ereigniszeilen der Reise mit.
   */
  eventCounts?: (eventId: string) => boolean;
}

/**
 * Ein Zeitsprung wurde zurückgenommen – die Weltzeit steht wieder auf `to`, vorher stand sie auf `from`.
 * Zeilen, die durch die zurückgenommene Zeit entstanden sind (Zeit, Reise, von selbst gefüllte Uhr),
 * verschwinden. Hat der Spielleiter eine solche Zeile umgeschrieben, bleibt sie stehen und gilt als
 * „zurückgenommen“. Eigene Zeilen bleiben immer.
 *
 * Wurde nicht der letzte Sprung zurückgenommen, sondern ein früherer von genau dieser Dauer (eine Reise,
 * nach der schon weitere Zeit verging), geht nur dessen Zeile; alles danach rückt um die Dauer zurück.
 * Gesucht wird der Sprung so: bei einer Reise zuerst die Reisezeile zu ihrem Ziel, dann der jüngste Sprung
 * dieser Dauer innerhalb der zurückgenommenen Spanne, bei einer Reise zuletzt der jüngste überhaupt.
 * Findet sich keiner, gehen alle von selbst entstandenen Zeilen der Spanne.
 *
 * Mit einer zurückgenommenen Reise gehen auch die Zeilen „Ereignis beginnt“, die sie schrieb (sie stehen direkt
 * vor der Reisezeile und galten dem Ziel) – auch wenn die Weltzeit danach noch hinter ihrem Beginn steht. Bleiben
 * dürfen die Ereignisse, die auch dort zählen, wohin die Gruppe zurückkehrt (`opts.eventCounts`).
 */
export function takeBackTime(log: SessionLog, from: number, to: number, opts: TakeBackOptions = {}): SessionLog {
  if (!(to < from)) return log;
  const delta = from - to;
  const live = (e: LogEntry) => e.auto && !e.undone;
  const isJump = (e: LogEntry) => live(e) && (e.kind === 'time' || e.kind === 'travel') && e.minutes === delta && e.time <= from;
  const lastWhere = (ok: (e: LogEntry) => boolean): number => {
    for (let i = log.entries.length - 1; i >= 0; i--) if (ok(log.entries[i] as LogEntry)) return i;
    return -1;
  };
  let jump = -1;
  const placeId = opts.placeId ?? null;
  if (opts.journey && placeId !== null) jump = lastWhere((e) => isJump(e) && e.kind === 'travel' && e.pageId === placeId);
  if (jump < 0) jump = lastWhere((e) => isJump(e) && e.time > to);
  if (jump < 0 && opts.journey) jump = lastWhere(isJump);
  const end = jump >= 0 ? (log.entries[jump] as LogEntry).time : from;
  // Uhren, die wieder leerer sind: ihre jüngste „voll“-Zeile seit Beginn des zurückgenommenen Sprungs.
  const emptied = new Set<number>();
  for (const clockId of opts.emptied ?? []) {
    const i = lastWhere((e) => live(e) && e.kind === 'clock' && e.clockId === clockId && e.time > end - delta && e.time <= from);
    if (i >= 0) emptied.add(i);
  }
  // Ereigniszeilen, die eine zurückgenommene Reise schrieb: die lückenlose Reihe direkt vor ihrer Zeile.
  const arrived = new Set<number>();
  if (opts.journey && jump >= 0 && (log.entries[jump] as LogEntry).kind === 'travel') {
    for (let i = jump - 1; i >= 0; i--) {
      const e = log.entries[i] as LogEntry;
      if (!(e.kind === 'event' && live(e) && e.time > end - delta && e.time <= end)) break;
      if (!(e.eventId !== null && opts.eventCounts?.(e.eventId) === true)) arrived.add(i);
    }
  }
  const hit = (e: LogEntry, i: number) => emptied.has(i) || arrived.has(i) || (live(e) && i >= jump && e.time > end - delta && e.time <= end);
  // Zeilen über Ereignisse tragen die Zeit ihres Beginns im Kalender – die rückt nicht mit.
  const later = (e: LogEntry, i: number) => jump >= 0 && i > jump && e.kind !== 'event' && e.time >= end && e.time <= from;
  if (!log.entries.some((e, i) => hit(e, i) || later(e, i))) return log;
  const entries: LogEntry[] = [];
  log.entries.forEach((e, i) => {
    const moved = later(e, i) ? { ...e, time: e.time - delta } : e;
    if (hit(e, i)) {
      if (e.edited) entries.push({ ...moved, undone: true });
    } else entries.push(moved);
  });
  return { ...log, entries };
}

/**
 * Eine Reise, bei der keine Zeit verging, wurde zurückgenommen: die Ortszeile, die sie schrieb, geht mit
 * (eine umgeschriebene bleibt als „zurückgenommen“ stehen). Nennt die jüngste Ortszeile einen anderen Ort,
 * bleibt die Mitschrift, wie sie ist.
 */
export function takeBackPlace(log: SessionLog, placeId: string | null): SessionLog {
  if (placeId === null) return log;
  for (let i = log.entries.length - 1; i >= 0; i--) {
    const e = log.entries[i] as LogEntry;
    if (e.kind !== 'place' || e.undone) continue;
    if (e.pageId !== placeId) return log;
    return { ...log, entries: e.edited ? log.entries.map((x) => (x === e ? { ...e, undone: true } : x)) : log.entries.filter((x) => x !== e) };
  }
  return log;
}

// ── Die Welt hat sich geändert ─────────────────────────────────────────────

export interface WorldChangeContext {
  makeId: IdMaker;
  /** Echte Zeit. */
  at: number;
  /** Titel einer Seite für den Text der Zeile; null, wenn es sie nicht (mehr) gibt. */
  titleOf: (pageId: string) => string | null;
  /** Anlass eines Zeitsprungs, z. B. „Lange Rast“. */
  label?: string;
  /** Die Änderung nimmt eine Reise zurück (Karte) – auch dann, wenn dabei keine Zeit zurückgeht. */
  takeBack?: boolean;
  /** Uhren, die nach einem zurückgenommenen Zeitsprung nicht mehr voll sind. */
  emptied?: readonly string[];
  /** Ereignisse des Kalenders, die in der vergangenen Zeit am Ort der Gruppe begonnen haben. */
  started?: readonly StartedEvent[];
  /** Zählt ein Ereignis am Ort der Gruppe nach der Änderung? Gebraucht, wenn eine Reise zurückgenommen wird (`TakeBackOptions.eventCounts`). */
  eventCounts?: (eventId: string) => boolean;
}

/**
 * Schreibt mit, was sich zwischen zwei Ständen der Welt getan hat – die eine Stelle für Kopfleiste und Karte:
 * - Zeit vergangen: „20 Min. vergangen“.
 * - Zeit vergangen *und* neuer Ort (Reise antreten): „Reise nach X, 2 Std.“.
 * - nur der Ort gewechselt: „Ort der Gruppe: X“.
 * - Zeit zurückgenommen: die zugehörigen Zeilen gehen mit (`takeBackTime`); ein dabei zurückgesetzter Ort
 *   schreibt keine neue Zeile. Geht so die Zeile einer Reise, an deren Ziel die Gruppe aber bleibt
 *   (Pfeil der Kopfleiste), hält eine Ortszeile fest, wo sie steht.
 * - Reise ohne vergangene Zeit zurückgenommen: ihre Ortszeile geht mit (`takeBackPlace`).
 * - Ereignisse, die in der vergangenen Zeit begonnen haben (`ctx.started`): je eine Zeile „Ereignis beginnt: X“
 *   mit der Zeit des Beginns, vor der Zeile des Zeitsprungs – je Beginn nur einmal, auch wenn die Zeit ein zweites
 *   Mal darüber läuft. Geht die Zeit vor den Beginn zurück, geht die Zeile mit; wird die Reise zurückgenommen, die
 *   sie schrieb, ebenso (außer das Ereignis zählt auch am alten Ort).
 * Ändert sich nichts davon (z. B. nur der Kalender), kommt dieselbe Mitschrift zurück.
 */
export function logWorldChange(current: SessionLog, before: World, after: World, ctx: WorldChangeContext): SessionLog {
  let log = current;
  if (after.now < before.now) log = takeBackEvents(log, before.now, after.now);
  else if (after.now > before.now)
    for (const s of ctx.started ?? []) {
      // Steht dieser Beginn schon da (die Weltzeit wurde außerhalb des Leitens zurückgestellt), kommt keine zweite Zeile.
      if (log.entries.some((e) => e.kind === 'event' && e.auto && !e.undone && e.eventId === s.eventId && e.time === s.time)) continue;
      log = addEventStart(log, { id: ctx.makeId(), time: s.time, at: ctx.at }, { id: s.eventId, title: s.title, pageId: s.pageId });
    }
  const moved = after.placeId !== before.placeId;
  const title = after.placeId !== null ? ctx.titleOf(after.placeId) : null;
  const place = after.placeId !== null && title !== null ? { pageId: after.placeId, title } : null;
  if (after.now < before.now) {
    const journey = ctx.takeBack === true || moved;
    const next = takeBackTime(log, before.now, after.now, {
      journey,
      placeId: moved ? before.placeId : null,
      ...(ctx.emptied ? { emptied: ctx.emptied } : {}),
      ...(ctx.eventCounts ? { eventCounts: ctx.eventCounts } : {}),
    });
    if (moved || place === null || next === log) return next;
    // Die Zeit ist zurück, die Gruppe steht aber weiter am Ziel der Reise, deren Zeile eben ging.
    const gone = log.entries.some(
      (e) => e.kind === 'travel' && e.auto && !e.undone && e.pageId === place.pageId && !next.entries.some((n) => n.id === e.id && !n.undone),
    );
    return gone ? addPlace(next, { id: ctx.makeId(), time: after.now, at: ctx.at }, place) : next;
  }
  const stamp: LogStamp = { id: ctx.makeId(), time: after.now, at: ctx.at };
  const minutes = after.now - before.now;
  if (ctx.takeBack === true && minutes === 0 && moved) {
    const next = takeBackPlace(log, before.placeId);
    if (next !== log) return next;
  }
  if (minutes > 0 && moved && after.placeId !== null) return addTravel(log, stamp, minutes, place);
  if (minutes > 0) {
    const next = addTime(log, stamp, minutes, ctx.label);
    return moved ? addPlace(next, { ...stamp, id: ctx.makeId() }, place) : next;
  }
  return moved ? addPlace(log, stamp, place) : log;
}

// ── Gespeichertes lesen ────────────────────────────────────────────────────

const KINDS: readonly LogKind[] = ['note', 'time', 'travel', 'place', 'clock', 'event'];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function revivePages(raw: unknown, pageId: string | null): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const r of raw) {
    const id = str(r);
    if (id !== null && id !== pageId && !out.includes(id)) out.push(id);
  }
  return out;
}

function reviveRefs(raw: unknown): LogRef[] {
  if (!Array.isArray(raw)) return [];
  const out: LogRef[] = [];
  for (const r of raw) {
    if (!isRecord(r)) continue;
    const pageId = str(r.pageId);
    const label = str(r.label);
    if (pageId !== null && label !== null) out.push({ pageId, label });
  }
  return out;
}

/** Echtes Datum aus einem Zeitstempel: „2031-03-05“ (Ortszeit); leer ohne Zeitstempel. */
export function realDateOf(at: number): string {
  if (!(at > 0)) return '';
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const REAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

function reviveSessions(raw: unknown): Session[] {
  if (!Array.isArray(raw)) return [];
  const out: Session[] = [];
  for (const r of raw) {
    if (!isRecord(r)) continue;
    const id = str(r.id);
    const number = num(r.number);
    if (id === null || number === null || out.some((s) => s.id === id)) continue;
    const startAt = Math.max(0, Math.round(num(r.startAt) ?? 0));
    const endAt = num(r.endAt);
    out.push({
      id,
      number: Math.max(0, Math.round(number)),
      title: typeof r.title === 'string' ? r.title : '',
      realDate: typeof r.realDate === 'string' && REAL_DATE.test(r.realDate) ? r.realDate : '',
      startAt,
      endAt: endAt === null ? null : Math.max(startAt, Math.round(endAt)),
    });
  }
  return out;
}

/**
 * Mitschrift aus gespeicherten Daten lesen; Unlesbares fällt weg, nie scheitert das Öffnen.
 *
 * Spielstände der früheren Fassung kannten statt Sessions die Trennzeile „Neuer Abend“. Jede solche Trennzeile
 * wird hier zu einer beendeten Session (Nummer fortlaufend, Titel und echtes Datum der Trennzeile, Beginn ihre
 * Weltzeit, Ende die Weltzeit ihrer letzten Zeile); die Zeilen danach gehören ihr. Zeilen vor der ersten
 * Trennzeile bleiben ohne Session. Keine Zeile geht dabei verloren.
 */
export function reviveLog(raw: unknown): SessionLog {
  const list = isRecord(raw) && Array.isArray(raw.entries) ? raw.entries : Array.isArray(raw) ? raw : null;
  if (!list) return EMPTY_LOG;
  const sessions = isRecord(raw) ? reviveSessions(raw.sessions) : [];
  const known = new Set(sessions.map((s) => s.id));
  let nextNumber = Math.max(0, ...sessions.map((s) => s.number)) + 1;
  /** Session aus einer alten Trennzeile, der die folgenden Zeilen gehören. */
  let converted: Session | null = null;
  const seen = new Set<string>();
  const entries: LogEntry[] = [];
  for (const r of list) {
    if (!isRecord(r)) continue;
    const id = str(r.id);
    if (id === null || seen.has(id) || typeof r.text !== 'string') continue;
    seen.add(id);
    const time = Math.max(0, Math.round(num(r.time) ?? 0));
    const at = num(r.at) ?? 0;
    if (r.kind === 'evening') {
      if (known.has(id)) continue;
      const title = r.edited === true && r.text !== eveningText(at) ? r.text.trim().replace(/\s+/g, ' ') : '';
      converted = { id, number: nextNumber++, title, realDate: realDateOf(at), startAt: time, endAt: time };
      sessions.push(converted);
      known.add(id);
      continue;
    }
    const kind = KINDS.find((k) => k === r.kind) ?? 'note';
    const minutes = num(r.minutes);
    const mark = kind === 'note' && isLogMark(r.mark) ? r.mark : null;
    const stored = str(r.sessionId);
    const sessionId: string | null = stored !== null && known.has(stored) ? stored : converted !== null && !('sessionId' in r) ? converted.id : null;
    if (converted !== null && sessionId === converted.id) {
      converted.startAt = Math.min(converted.startAt, time);
      converted.endAt = Math.max(converted.endAt ?? time, time);
    }
    const due = num(r.due);
    entries.push({
      id,
      kind,
      text: r.text,
      time,
      at,
      pageId: str(r.pageId),
      minutes: minutes === null ? null : Math.max(0, Math.round(minutes)),
      clockId: str(r.clockId),
      eventId: str(r.eventId),
      auto: typeof r.auto === 'boolean' ? r.auto : kind === 'time' || kind === 'travel' || kind === 'event',
      edited: r.edited === true,
      undone: r.undone === true,
      mark,
      status: statusFor(mark, r.status),
      refs: keepRefs(r.text, reviveRefs(r.refs)),
      pages: revivePages(r.pages, str(r.pageId)),
      sessionId,
      placeId: str(r.placeId),
      due: mark === 'promise' && due !== null ? Math.max(0, Math.round(due)) : null,
    });
  }
  if (entries.length === 0 && sessions.length === 0) return EMPTY_LOG;
  const running = isRecord(raw) ? str(raw.runningId) : null;
  const hidden = isRecord(raw) ? str(raw.recapHidden) : null;
  return {
    entries,
    sessions,
    runningId: running !== null && known.has(running) ? running : null,
    recapHidden: hidden !== null && known.has(hidden) ? hidden : null,
  };
}

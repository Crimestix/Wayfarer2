/**
 * Mitschrift: die fortlaufende Liste eines Spielabends. Reine Daten und Rechnung.
 *
 * Zeilen entstehen von selbst, wenn am Tisch Zeit vergeht, die Gruppe reist, ihr Ort wechselt oder
 * eine Uhr voll wird – dazu schreibt der Spielleiter eigene. Jede Zeile trägt die Weltzeit, zu der
 * sie entstand. Gespeichert wird die Mitschrift in der Kampagne.
 */
import type { World } from './calendar';
import type { IdMaker } from './pages';
import { formatDuration } from './travel';

export type LogKind = 'note' | 'time' | 'travel' | 'place' | 'clock' | 'evening';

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
  /** Die Zeile entstand, weil Zeit verging – nimmt man den Zeitsprung zurück, geht sie mit. */
  auto: boolean;
  /** Vom Spielleiter nachträglich geändert; solche Zeilen werden nie von selbst entfernt. */
  edited: boolean;
  /** Der Zeitsprung dieser Zeile wurde zurückgenommen (nur bei geänderten Zeilen – andere verschwinden). */
  undone: boolean;
}

export interface SessionLog {
  entries: LogEntry[];
}

export const EMPTY_LOG: SessionLog = { entries: [] };

const entry = (input: Pick<LogEntry, 'id' | 'kind' | 'text' | 'time' | 'at'> & Partial<LogEntry>): LogEntry => ({
  pageId: null,
  minutes: null,
  clockId: null,
  auto: false,
  edited: false,
  undone: false,
  ...input,
});

const append = (log: SessionLog, ...entries: LogEntry[]): SessionLog => (entries.length === 0 ? log : { entries: [...log.entries, ...entries] });

/** Wann und von wem eine Zeile kommt. */
export interface LogStamp {
  id: string;
  /** Weltzeit. */
  time: number;
  /** Echte Zeit. */
  at: number;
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

/** Trennzeile eines neuen Abends mit dem echten Datum: „Abend vom 5. März 2031“. */
export function eveningText(at: number): string {
  return `Abend vom ${new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

// ── Zeilen schreiben ───────────────────────────────────────────────────────

/** Eigene Zeile des Spielleiters; leerer Text schreibt nichts. */
export function addNote(log: SessionLog, stamp: LogStamp, text: string, pageId: string | null = null): SessionLog {
  const clean = text.trim();
  return clean ? append(log, entry({ ...stamp, kind: 'note', text: clean, pageId })) : log;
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

/** „Neuer Abend“: Trennzeile mit dem echten Datum. */
export function newEvening(log: SessionLog, stamp: LogStamp): SessionLog {
  return append(log, entry({ ...stamp, kind: 'evening', text: eveningText(stamp.at) }));
}

// ── Zeilen ändern ──────────────────────────────────────────────────────────

/** Text einer Zeile ändern; leerer Text lässt sie, wie sie ist (gelöscht wird nur ausdrücklich). */
export function editEntry(log: SessionLog, id: string, text: string): SessionLog {
  const clean = text.trim();
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || !clean || cur.text === clean) return log;
  return { entries: log.entries.map((e) => (e.id === id ? { ...e, text: clean, edited: true } : e)) };
}

/** Seite einer Zeile setzen oder lösen (null). */
export function setEntryPage(log: SessionLog, id: string, pageId: string | null): SessionLog {
  const cur = log.entries.find((e) => e.id === id);
  if (!cur || cur.pageId === pageId) return log;
  return { entries: log.entries.map((e) => (e.id === id ? { ...e, pageId } : e)) };
}

export function removeEntry(log: SessionLog, id: string): SessionLog {
  return log.entries.some((e) => e.id === id) ? { entries: log.entries.filter((e) => e.id !== id) } : log;
}

/** Eine eben gelöschte Zeile zurückholen – an ihre alte Stelle (oder ans Ende, wenn die Liste kürzer wurde). */
export function restoreEntry(log: SessionLog, removed: LogEntry, index: number): SessionLog {
  if (log.entries.some((e) => e.id === removed.id)) return log;
  const at = Math.min(log.entries.length, Math.max(0, Math.round(index)));
  return { entries: [...log.entries.slice(0, at), removed, ...log.entries.slice(at)] };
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
  const hit = (e: LogEntry, i: number) => emptied.has(i) || (live(e) && i >= jump && e.time > end - delta && e.time <= end);
  const later = (e: LogEntry, i: number) => jump >= 0 && i > jump && e.time >= end && e.time <= from;
  if (!log.entries.some((e, i) => hit(e, i) || later(e, i))) return log;
  const entries: LogEntry[] = [];
  log.entries.forEach((e, i) => {
    const moved = later(e, i) ? { ...e, time: e.time - delta } : e;
    if (hit(e, i)) {
      if (e.edited) entries.push({ ...moved, undone: true });
    } else entries.push(moved);
  });
  return { entries };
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
    return { entries: e.edited ? log.entries.map((x) => (x === e ? { ...e, undone: true } : x)) : log.entries.filter((x) => x !== e) };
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
 * Ändert sich nichts davon (z. B. nur der Kalender), kommt dieselbe Mitschrift zurück.
 */
export function logWorldChange(log: SessionLog, before: World, after: World, ctx: WorldChangeContext): SessionLog {
  const moved = after.placeId !== before.placeId;
  const title = after.placeId !== null ? ctx.titleOf(after.placeId) : null;
  const place = after.placeId !== null && title !== null ? { pageId: after.placeId, title } : null;
  if (after.now < before.now) {
    const journey = ctx.takeBack === true || moved;
    const next = takeBackTime(log, before.now, after.now, { journey, placeId: moved ? before.placeId : null, ...(ctx.emptied ? { emptied: ctx.emptied } : {}) });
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

// ── Nachsehen ──────────────────────────────────────────────────────────────

/** Die Zeilen des laufenden Abends: alles seit der letzten Trennzeile (diese eingeschlossen). */
export function currentEvening(log: SessionLog): LogEntry[] {
  for (let i = log.entries.length - 1; i >= 0; i--) if ((log.entries[i] as LogEntry).kind === 'evening') return log.entries.slice(i);
  return log.entries;
}

export interface Evening {
  /** Trennzeile des Abends; null für Zeilen vor dem ersten „Neuer Abend“. */
  head: LogEntry | null;
  entries: LogEntry[];
}

/** Die Mitschrift nach Abenden, ältester zuerst. */
export function evenings(log: SessionLog): Evening[] {
  const out: Evening[] = [];
  for (const e of log.entries) {
    if (e.kind === 'evening') out.push({ head: e, entries: [] });
    else {
      if (out.length === 0) out.push({ head: null, entries: [] });
      (out[out.length - 1] as Evening).entries.push(e);
    }
  }
  return out;
}

// ── Gespeichertes lesen ────────────────────────────────────────────────────

const KINDS: readonly LogKind[] = ['note', 'time', 'travel', 'place', 'clock', 'evening'];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Mitschrift aus gespeicherten Daten lesen; Unlesbares fällt weg, nie scheitert das Öffnen. */
export function reviveLog(raw: unknown): SessionLog {
  const list = isRecord(raw) && Array.isArray(raw.entries) ? raw.entries : Array.isArray(raw) ? raw : null;
  if (!list) return EMPTY_LOG;
  const seen = new Set<string>();
  const entries: LogEntry[] = [];
  for (const r of list) {
    if (!isRecord(r)) continue;
    const id = str(r.id);
    if (id === null || seen.has(id) || typeof r.text !== 'string') continue;
    seen.add(id);
    const kind = KINDS.find((k) => k === r.kind) ?? 'note';
    const minutes = num(r.minutes);
    entries.push({
      id,
      kind,
      text: r.text,
      time: Math.max(0, Math.round(num(r.time) ?? 0)),
      at: num(r.at) ?? 0,
      pageId: str(r.pageId),
      minutes: minutes === null ? null : Math.max(0, Math.round(minutes)),
      clockId: str(r.clockId),
      auto: typeof r.auto === 'boolean' ? r.auto : kind === 'time' || kind === 'travel',
      edited: r.edited === true,
      undone: r.undone === true,
    });
  }
  return entries.length === 0 ? EMPTY_LOG : { entries };
}

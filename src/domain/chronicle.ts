/**
 * Chronik: die Mitschrift, Session für Session gelesen. Alles hier wird aus den gespeicherten Zeilen abgeleitet –
 * Rückblick, offene Abmachungen, was die Mitschrift über eine Seite weiß. Nichts wird eigens gepflegt,
 * nichts erfunden. Reine Rechnung.
 */
import { markDef, markLabel, MARKS, type LogMark } from './logMarks';
import { normalize } from './search';
import { entryNamesPage, entryPageIds, type LogEntry, type Session, type SessionLog } from './sessionLog';
import { runningSession, sessionBefore, sessionLabel, sessionsSorted } from './sessions';

/** Kennung des Abschnitts „Ohne Session“. */
export const NO_SESSION = 'ohne';

export interface SessionInfo {
  /** Kennung der Session, sonst `NO_SESSION`. */
  id: string;
  /** null für die Zeilen ohne Session. */
  session: Session | null;
  running: boolean;
  /** Die Zeilen in der Reihenfolge, in der sie festgehalten wurden. */
  lines: LogEntry[];
  /** Früheste und späteste Weltzeit der Zeilen; null ohne Zeilen. */
  start: number | null;
  end: number | null;
  /** Eigene Zeilen des Spielleiters. */
  own: number;
}

/** Hat der Spielleiter die Zeile selbst geschrieben? (Alles andere entstand von selbst.) */
export const isOwnLine = (e: LogEntry): boolean => e.kind === 'note';

/**
 * Die Mitschrift nach Sessions, älteste zuerst; davor „Ohne Session“, wenn es solche Zeilen gibt.
 * Ein Durchgang – auch bei Tausenden Zeilen schnell.
 */
export function sessionInfos(log: SessionLog): SessionInfo[] {
  const make = (id: string, session: Session | null): SessionInfo => ({ id, session, running: session !== null && log.runningId === session.id, lines: [], start: null, end: null, own: 0 });
  const none = make(NO_SESSION, null);
  const byId = new Map<string, SessionInfo>();
  const out = sessionsSorted(log).map((s) => {
    const info = make(s.id, s);
    byId.set(s.id, info);
    return info;
  });
  for (const e of log.entries) {
    const info = (e.sessionId !== null ? byId.get(e.sessionId) : undefined) ?? none;
    info.lines.push(e);
    info.start = info.start === null ? e.time : Math.min(info.start, e.time);
    info.end = info.end === null ? e.time : Math.max(info.end, e.time);
    if (isOwnLine(e)) info.own++;
  }
  return none.lines.length > 0 ? [none, ...out] : out;
}

/** „Session 3“, „Session 3 – Titel“; die Zeilen ohne Session heißen „Ohne Session“. */
export const infoName = (info: Pick<SessionInfo, 'session'>): string => (info.session ? sessionLabel(info.session) : 'Ohne Session');

/** In welchem Abschnitt steht die Zeile? */
export function infoOfEntry(infos: readonly SessionInfo[], entryId: string): SessionInfo | null {
  return infos.find((v) => v.lines.some((e) => e.id === entryId)) ?? null;
}

// ── Rückblick ──────────────────────────────────────────────────────────────

/** Gewicht einer Zeile für den Rückblick; 0 = kommt dort nicht vor. */
export function lineWeight(e: LogEntry): number {
  if (e.undone || e.text.trim() === '') return 0;
  if (e.kind === 'note') return e.mark === null ? 3 : markDef(e.mark).weight;
  if (e.kind === 'travel') return 4;
  if (e.kind === 'place') return 2;
  return 0;
}

export interface Recap {
  /** Die Session, auf die zurückgeblickt wird. */
  session: Session;
  /** Die gewichtigsten Zeilen, in ihrer Reihenfolge. */
  lines: LogEntry[];
  /** So viele weitere Zeilen der Session stehen nur in der Chronik. */
  more: number;
}

/** So viele Zeilen stehen am Spieltisch höchstens im Rückblick. */
export const RECAP_TABLE_LINES = 5;

/**
 * Die gewichtigsten Zeilen einer Session (bei gleichem Gewicht gewinnt die spätere), gezeigt in ihrer Reihenfolge.
 * Alltag (Zeit, Uhren, Rast) und Zurückgenommenes fällt weg. Nur Ausgewähltes – kein neuer Text.
 */
export function recapLines(log: SessionLog, sessionId: string, limit = 8): { lines: LogEntry[]; more: number } {
  const all = log.entries
    .map((entry, index) => ({ entry, index, weight: entry.sessionId === sessionId ? lineWeight(entry) : 0 }))
    .filter((x) => x.weight > 0);
  const chosen = [...all]
    .sort((a, b) => b.weight - a.weight || b.index - a.index)
    .slice(0, Math.max(0, limit))
    .sort((a, b) => a.index - b.index);
  return { lines: chosen.map((x) => x.entry), more: all.length - chosen.length };
}

/** Hat der Spielleiter in dieser Session schon selbst etwas festgehalten? Von selbst Entstandenes zählt nicht. */
export function hasOwnLine(log: SessionLog, sessionId: string): boolean {
  return log.entries.some((e) => e.sessionId === sessionId && isOwnLine(e));
}

/** Der Rückblick auf die Session vor der mit dieser Nummer; null ohne frühere Session. */
export function recap(log: SessionLog, number: number, limit = 8): Recap | null {
  const session = sessionBefore(log, number);
  if (!session) return null;
  return { session, ...recapLines(log, session.id, limit) };
}

/**
 * „Letztes Mal“ am Spieltisch: nur, solange eine Session läuft, der Spielleiter in ihr noch nichts selbst
 * festgehalten hat und den Rückblick für sie nicht ausgeblendet hat.
 */
export function tableRecap(log: SessionLog, limit = RECAP_TABLE_LINES): Recap | null {
  const session = runningSession(log);
  if (!session || log.recapHidden === session.id) return null;
  if (hasOwnLine(log, session.id)) return null;
  return recap(log, session.number, limit);
}

/** Abmachungen, die noch offen sind – älteste zuerst. */
export function openPromises(log: SessionLog): LogEntry[] {
  return log.entries.filter((e) => e.mark === 'promise' && e.status === 'open' && !e.undone);
}

// ── Was die Mitschrift über eine Seite weiß ────────────────────────────────

export interface PageMemory {
  /** Jüngste Zeile, die die Seite nennt. */
  last: LogEntry | null;
  /** Wie viele Sessions das her ist (0 = in der laufenden); null ohne Zeile oder wenn die Zeile zu keiner Session gehört. */
  sessionsAgo: number | null;
  /** Offene Abmachungen, die die Seite nennen. */
  open: number;
  /** Jüngste Zeile der Art „Schicksal“, die die Seite nennt. */
  fate: LogEntry | null;
}

const names = entryNamesPage;

/** Gedächtnis beim Tippen: was aus den Zeilen über eine Seite hervorgeht. */
export function pageMemory(log: SessionLog, pageId: string): PageMemory {
  const mem: PageMemory = { last: null, sessionsAgo: null, open: 0, fate: null };
  for (let i = log.entries.length - 1; i >= 0; i--) {
    const e = log.entries[i] as LogEntry;
    if (e.undone || !names(e, pageId)) continue;
    if (mem.last === null) mem.last = e;
    if (e.mark === 'promise' && e.status === 'open') mem.open++;
    if (mem.fate === null && e.mark === 'fate') mem.fate = e;
  }
  const last = mem.last;
  if (last !== null && last.sessionId !== null) {
    const order = sessionsSorted(log);
    const at = order.findIndex((s) => s.id === last.sessionId);
    const running = order.findIndex((s) => s.id === log.runningId);
    // Läuft keine Session, zählt die nächste als „jetzt“ – die jüngste liegt dann eine zurück.
    if (at >= 0) mem.sessionsAgo = Math.max(0, (running >= 0 ? running : order.length) - at);
  }
  return mem;
}

const cut = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

/** Das Gedächtnis in kurzen Stücken – höchstens drei; leer, wenn die Mitschrift nichts über die Seite sagt. */
export function memoryFacts(mem: PageMemory): string[] {
  const out: string[] = [];
  if (mem.fate) out.push(`Schicksal: ${cut(mem.fate.text, 60)}`);
  if (mem.sessionsAgo !== null) out.push(mem.sessionsAgo === 0 ? 'in dieser Session schon genannt' : mem.sessionsAgo === 1 ? 'zuletzt in der vorigen Session' : `zuletzt vor ${mem.sessionsAgo} Sessions`);
  if (mem.open > 0) out.push(mem.open === 1 ? '1 offene Abmachung' : `${mem.open} offene Abmachungen`);
  if (mem.last && mem.last !== mem.fate && out.length < 3) out.push(`„${cut(mem.last.text, 60)}“`);
  return out.slice(0, 3);
}

// ── Suchen und Filtern ─────────────────────────────────────────────────────

/** Wonach sich Zeilen in der Chronik ordnen lassen: eine Art, „Notiz“ (ohne Art) oder was von selbst entsteht. */
export type FilterKey = LogMark | 'note' | 'time' | 'move' | 'clock' | 'event';

export function filterKey(e: Pick<LogEntry, 'kind' | 'mark'>): FilterKey {
  if (e.kind === 'note') return e.mark ?? 'note';
  return e.kind === 'travel' || e.kind === 'place' ? 'move' : e.kind;
}

const AUTO_LABELS: Record<'time' | 'move' | 'clock' | 'event', string> = { time: 'Zeit', move: 'Ortswechsel', clock: 'Uhr', event: 'Ereignis' };

export const filterLabel = (key: FilterKey): string => (key === 'note' ? 'Notiz' : key === 'time' || key === 'move' || key === 'clock' || key === 'event' ? AUTO_LABELS[key] : markLabel(key));

/** Alle Arten in der Reihenfolge, in der die Chronik sie als Marken zeigt. */
export const FILTER_ORDER: readonly FilterKey[] = ['note', ...MARKS.map((m) => m.id), 'move', 'time', 'clock', 'event'];

/** Arten, deren Marke immer im Filter steht – die übrigen kommen dazu, sobald es eine Zeile dieser Art gibt. */
export const FILTER_ALWAYS: readonly FilterKey[] = ['note', 'meeting', 'change', 'promise', 'move', 'event'];

/** Die Marken des Filters: die festen, was in den Zeilen vorkommt und was gerade gewählt ist. */
export function shownFilterKeys(entries: readonly Pick<LogEntry, 'kind' | 'mark'>[], chosen: readonly FilterKey[] = []): FilterKey[] {
  const keys = new Set<FilterKey>([...FILTER_ALWAYS, ...chosen]);
  for (const e of entries) keys.add(filterKey(e));
  return FILTER_ORDER.filter((k) => keys.has(k));
}

/** Suchtext einer Zeile: Text, Art, Stand und die Titel der genannten Seiten – klein, ohne Akzente. */
export function lineHaystack(e: LogEntry, titleOf: (pageId: string) => string | null): string {
  const ids = e.placeId !== null && !entryPageIds(e).includes(e.placeId) ? [...entryPageIds(e), e.placeId] : entryPageIds(e);
  const pages = ids.map((id) => titleOf(id)).filter((t): t is string => t !== null);
  const status = e.mark !== null && e.status !== null ? markDef(e.mark).status?.[e.status] ?? '' : '';
  return normalize([e.text, filterLabel(filterKey(e)), status, e.undone ? 'zurückgenommen' : '', ...pages].join(' '));
}

export const searchWords = (query: string): string[] => normalize(query).trim().split(/\s+/).filter(Boolean);

/**
 * Chronik: die Mitschrift, Abend für Abend gelesen. Alles hier wird aus den gespeicherten Zeilen abgeleitet –
 * Abende, Rückblick, offene Abmachungen, was die Mitschrift über eine Seite weiß. Nichts wird eigens gepflegt,
 * nichts erfunden. Reine Rechnung.
 */
import { markDef, markLabel, type LogMark } from './logMarks';
import { normalize } from './search';
import { entryNamesPage, entryPageIds, eveningText, eveningTitle, type LogEntry, type SessionLog } from './sessionLog';

/** Kennung des Abschnitts vor dem ersten „Neuer Abend“. */
export const BEFORE_FIRST = 'start';

export interface EveningInfo {
  /** Kennung: die der Trennzeile, sonst `BEFORE_FIRST`. */
  id: string;
  /** Trennzeile; null für die Zeilen vor dem ersten „Neuer Abend“. */
  head: LogEntry | null;
  /** Laufende Nummer (1 = erster Abend); 0 für die Zeilen vor dem ersten. */
  number: number;
  title: string;
  /** Echtes Datum des Abends (Millisekunden); null, wenn keines gespeichert ist. */
  realAt: number | null;
  /** Die Zeilen des Abends stehen in `log.entries` von `from` (einschließlich) bis `to` (ausschließlich). */
  from: number;
  to: number;
  /** Früheste und späteste Weltzeit der Zeilen; null ohne Zeilen. */
  start: number | null;
  end: number | null;
  /** Eigene Zeilen des Spielleiters. */
  own: number;
}

/** Hat der Spielleiter die Zeile selbst geschrieben? (Alles andere entstand von selbst.) */
export const isOwnLine = (e: LogEntry): boolean => e.kind === 'note';

/** Die Abende der Mitschrift, ältester zuerst. Ein Durchgang – auch bei Tausenden Zeilen schnell. */
export function eveningInfos(log: SessionLog): EveningInfo[] {
  const out: EveningInfo[] = [];
  let cur: EveningInfo | null = null;
  let number = 0;
  log.entries.forEach((e, i) => {
    if (e.kind === 'evening') {
      if (cur) cur.to = i;
      number++;
      cur = { id: e.id, head: e, number, title: eveningTitle(e), realAt: e.at > 0 ? e.at : null, from: i + 1, to: i + 1, start: null, end: null, own: 0 };
      out.push(cur);
      return;
    }
    if (!cur) {
      cur = { id: BEFORE_FIRST, head: null, number: 0, title: '', realAt: e.at > 0 ? e.at : null, from: 0, to: 0, start: null, end: null, own: 0 };
      out.push(cur);
    }
    cur.to = i + 1;
    cur.start = cur.start === null ? e.time : Math.min(cur.start, e.time);
    cur.end = cur.end === null ? e.time : Math.max(cur.end, e.time);
    if (isOwnLine(e)) cur.own++;
  });
  return out;
}

export const eveningLines = (log: SessionLog, evening: EveningInfo): LogEntry[] => log.entries.slice(evening.from, evening.to);

/** „Abend 3“, „Abend 3 – Titel“; die Zeilen vor dem ersten Abend heißen „Vor dem ersten Abend“. */
export function eveningName(evening: Pick<EveningInfo, 'number' | 'title'>): string {
  if (evening.number === 0) return 'Vor dem ersten Abend';
  return evening.title ? `Abend ${evening.number} – ${evening.title}` : `Abend ${evening.number}`;
}

/** Echtes Datum eines Abends, kurz: „5. 3. 2031“; leer, wenn keines gespeichert ist. */
export function realDateText(at: number | null): string {
  if (at === null || !(at > 0)) return '';
  const d = new Date(at);
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`;
}

/** In welchem Abend steht die Zeile? */
export function eveningOfEntry(infos: readonly EveningInfo[], log: SessionLog, entryId: string): EveningInfo | null {
  const i = log.entries.findIndex((e) => e.id === entryId);
  if (i < 0) return null;
  return infos.find((v) => v.head?.id === entryId || (i >= v.from && i < v.to)) ?? null;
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

export interface LookBack {
  /** Der Abend, auf den zurückgeblickt wird. */
  evening: EveningInfo;
  /** Die gewichtigsten Zeilen, in der Reihenfolge des Abends. */
  lines: LogEntry[];
  /** So viele weitere Zeilen hat der Abend. */
  more: number;
  /** Der laufende Abend hat noch keine eigene Zeile – der Rückblick drängt sich von selbst auf. */
  due: boolean;
}

/**
 * „Letztes Mal“: der jüngste Abend mit Zeilen vor dem laufenden, mit seinen gewichtigsten Zeilen (bei gleichem
 * Gewicht gewinnt die spätere). Null, wenn es noch keinen früheren Abend gibt. Nur Ausgewähltes – kein neuer Text.
 */
export function lookBack(log: SessionLog, limit = 5, infos: readonly EveningInfo[] = eveningInfos(log)): LookBack | null {
  const current = infos[infos.length - 1];
  if (!current) return null;
  let previous: EveningInfo | null = null;
  for (let i = infos.length - 2; i >= 0; i--) {
    const v = infos[i] as EveningInfo;
    if (v.to > v.from) {
      previous = v;
      break;
    }
  }
  if (!previous) return null;
  const all = eveningLines(log, previous);
  const ranked = all
    .map((entry, index) => ({ entry, index, weight: lineWeight(entry) }))
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight || b.index - a.index)
    .slice(0, Math.max(0, limit))
    .sort((a, b) => a.index - b.index);
  return { evening: previous, lines: ranked.map((x) => x.entry), more: all.length - ranked.length, due: current.own === 0 };
}

/** Abmachungen, die noch offen sind – älteste zuerst. */
export function openPromises(log: SessionLog): LogEntry[] {
  return log.entries.filter((e) => e.mark === 'promise' && e.status === 'open' && !e.undone);
}

/** Liegt die letzte Zeile so lange zurück (echte Zeit), dass wohl ein neuer Abend beginnt? Nur ein Hinweis. */
export function eveningIsStale(log: SessionLog, nowAt: number, hours = 8): boolean {
  const last = log.entries[log.entries.length - 1];
  if (!last || last.kind === 'evening' || !(last.at > 0)) return false;
  return nowAt - last.at > hours * 3_600_000;
}

// ── Was die Mitschrift über eine Seite weiß ────────────────────────────────

export interface PageMemory {
  /** Jüngste Zeile, die die Seite nennt. */
  last: LogEntry | null;
  /** Wie viele Abende das her ist (0 = am laufenden Abend); null ohne Zeile. */
  eveningsAgo: number | null;
  /** Offene Abmachungen, die die Seite nennen. */
  open: number;
  /** Jüngste Zeile der Art „Schicksal“, die die Seite nennt. */
  fate: LogEntry | null;
}

const names = entryNamesPage;

/** Gedächtnis beim Tippen: was aus den Zeilen über eine Seite hervorgeht. */
export function pageMemory(log: SessionLog, pageId: string): PageMemory {
  const mem: PageMemory = { last: null, eveningsAgo: null, open: 0, fate: null };
  let evenings = 0;
  for (let i = log.entries.length - 1; i >= 0; i--) {
    const e = log.entries[i] as LogEntry;
    if (e.kind === 'evening') {
      evenings++;
      continue;
    }
    if (e.undone || !names(e, pageId)) continue;
    if (mem.last === null) {
      mem.last = e;
      mem.eveningsAgo = evenings;
    }
    if (e.mark === 'promise' && e.status === 'open') mem.open++;
    if (mem.fate === null && e.mark === 'fate') mem.fate = e;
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
  if (mem.eveningsAgo !== null) out.push(mem.eveningsAgo === 0 ? 'heute Abend schon genannt' : mem.eveningsAgo === 1 ? 'zuletzt am vorigen Abend' : `zuletzt vor ${mem.eveningsAgo} Abenden`);
  if (mem.open > 0) out.push(mem.open === 1 ? '1 offene Abmachung' : `${mem.open} offene Abmachungen`);
  if (mem.last && mem.last !== mem.fate && out.length < 3) out.push(`„${cut(mem.last.text, 60)}“`);
  return out.slice(0, 3);
}

// ── Suchen und Filtern ─────────────────────────────────────────────────────

/** Wonach sich Zeilen in der Chronik ordnen lassen: eine Art, „Notiz“ (ohne Art) oder „von selbst“ entstanden. */
export type FilterKey = LogMark | 'note' | 'auto';

export const filterKey = (e: LogEntry): FilterKey => (e.kind !== 'note' ? 'auto' : e.mark ?? 'note');
export const filterLabel = (key: FilterKey): string => (key === 'auto' ? 'Von selbst' : key === 'note' ? 'Notiz' : markLabel(key));

/** Die Arten, die in den Zeilen vorkommen, mit ihrer Zahl – häufigste zuerst. */
export function filterCounts(entries: readonly LogEntry[]): { key: FilterKey; count: number }[] {
  const counts = new Map<FilterKey, number>();
  for (const e of entries) if (e.kind !== 'evening') counts.set(filterKey(e), (counts.get(filterKey(e)) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || filterLabel(a.key).localeCompare(filterLabel(b.key), 'de'));
}

/** Suchtext einer Zeile: Text, Art, Stand und die Titel der genannten Seiten – klein, ohne Akzente. */
export function lineHaystack(e: LogEntry, titleOf: (pageId: string) => string | null): string {
  const pages = entryPageIds(e).map((id) => titleOf(id)).filter((t): t is string => t !== null);
  const status = e.mark !== null && e.status !== null ? markDef(e.mark).status?.[e.status] ?? '' : '';
  return normalize([e.kind === 'evening' ? eveningText(e.at) : '', e.text, e.kind === 'note' ? markLabel(e.mark) : '', status, e.undone ? 'zurückgenommen' : '', ...pages].join(' '));
}

export interface LogFilter {
  /** Suchwörter, schon mit `searchWords` vorbereitet; alle müssen vorkommen. */
  words: readonly string[];
  /** Gewählte Arten; leer = alle. */
  keys: ReadonlySet<FilterKey>;
}

export const searchWords = (query: string): string[] => normalize(query).trim().split(/\s+/).filter(Boolean);
export const filterActive = (f: LogFilter): boolean => f.words.length > 0 || f.keys.size > 0;

/** Trifft der Filter die Zeile? `haystack` kommt aus `lineHaystack`. */
export function lineMatches(e: LogEntry, haystack: string, f: LogFilter): boolean {
  if (e.kind === 'evening') return false;
  if (f.keys.size > 0 && !f.keys.has(filterKey(e))) return false;
  return f.words.every((w) => haystack.includes(w));
}

// ── Am Spieltisch ──────────────────────────────────────────────────────────

/**
 * Ab welcher Zeile der Spieltisch die Mitschrift zeigt: der laufende Abend (mit seiner Trennzeile), höchstens
 * `max` Zeilen – so bleibt die Liste auch nach vielen Abenden flüssig. `extra` holt frühere Zeilen dazu.
 */
export function tableWindow(log: SessionLog, max = 200, extra = 0): number {
  const n = log.entries.length;
  let start = 0;
  for (let i = n - 1; i >= 0; i--) {
    if ((log.entries[i] as LogEntry).kind === 'evening') {
      start = i;
      break;
    }
  }
  return Math.max(0, Math.max(start, n - Math.max(1, max)) - Math.max(0, extra));
}

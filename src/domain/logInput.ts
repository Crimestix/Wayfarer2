/**
 * Tippen in der Mitschrift: „/“ wählt die Art, „@“ nennt eine Seite. Reine Rechnung am Text des Eingabefelds.
 */
import { markForWord, type LogMark } from './logMarks';
import type { TreeIndex } from './tree';
import type { Page } from './types';

export interface MentionQuery {
  /** Stelle des „@“ im Text. */
  from: number;
  /** Getipptes nach dem „@“ bis zur Schreibmarke. */
  query: string;
}

const MENTION_MAX_CHARS = 40;
const MENTION_MAX_WORDS = 4;

/**
 * Wird an der Schreibmarke gerade eine Seite gesucht? „@“ zählt nur am Wortanfang (Zeilenanfang, nach Leerraum
 * oder Satzzeichen), nie mitten im Wort. Die Suche endet mit einem Leerzeichen am Ende, einem Zeilenumbruch,
 * nach 40 Zeichen oder 4 Wörtern.
 */
export function mentionAt(text: string, caret: number): MentionQuery | null {
  const end = Math.min(Math.max(0, caret), text.length);
  const from = text.lastIndexOf('@', end - 1);
  if (from < 0) return null;
  if (from > 0 && /[\p{L}\p{N}_@]/u.test(text[from - 1] as string)) return null;
  const query = text.slice(from + 1, end);
  if (query.length > MENTION_MAX_CHARS || query.includes('\n') || query.includes('@')) return null;
  if (query !== query.trimStart() || query !== query.trimEnd()) return null;
  if (query.split(/\s+/).filter(Boolean).length > MENTION_MAX_WORDS) return null;
  return { from, query };
}

/**
 * Das Getippte „@suche“ (von `from` bis `caret`) durch den Namen der Seite ersetzen. Im Text bleibt nur der Name;
 * danach steht ein Leerzeichen, außer es folgt schon Leerraum oder ein Satzzeichen.
 */
export function insertMention(text: string, from: number, caret: number, label: string): { text: string; caret: number } {
  const after = text.slice(caret);
  const gap = after === '' || !/^[\s.,;:!?)»“"]/.test(after) ? ' ' : '';
  const head = `${text.slice(0, from)}${label}${gap}`;
  return { text: `${head}${after}`, caret: head.length };
}

/** Steht am Zeilenanfang „/wort“ (noch ohne Leerzeichen)? Dann wird die Art gesucht. */
export function slashQuery(text: string): string | null {
  return /^\/[^\s/]*$/.test(text) ? text.slice(1) : null;
}

/**
 * Schneller Weg ohne Auswahl: „/gerücht Der Müller …“ – meint das Kürzel genau eine Art, gilt sie als gewählt
 * und der Rest ist der Text. Sonst null (die Zeile bleibt, wie sie getippt ist).
 */
export function parseSlash(text: string): { mark: LogMark; text: string } | null {
  const m = /^\/([^\s/]+)\s+([\s\S]*)$/.exec(text);
  if (!m) return null;
  const mark = markForWord(m[1] as string);
  return mark === null ? null : { mark, text: (m[2] as string).trim() };
}

/** Vorschläge für ein leeres „@“: der Ort der Gruppe, dann die Seiten darunter – was hier am Ort liegt. */
export function pagesAtPlace(tree: TreeIndex, placeId: string | null, limit = 7): Page[] {
  const place = placeId === null ? undefined : tree.get(placeId);
  if (!place) return [];
  return [place, ...tree.children(place.id, 'world')].slice(0, limit);
}

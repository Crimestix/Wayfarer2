/**
 * Tippen in der Mitschrift: „/“ wählt die Art, „@“ nennt eine Seite. Reine Rechnung am Text des Eingabefelds.
 */
import { markForWord, type LogMark } from './logMarks';
import { displayTitle } from './pages';
import { normalize } from './search';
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

/** Kürzel für den Ortswechsel der Gruppe – wie in Wayfarer 1. */
const PLACE_WORDS: readonly string[] = ['ort', 'ortswechsel', 'reise', 'weiter', 'gehen'];

/**
 * „/ort Name“ (auch „/reise“, „/weiter“, „/gehen“): die Gruppe ist jetzt woanders. Gibt den Namen zurück (leer,
 * wenn noch keiner dasteht); null, wenn die Zeile kein solches Kürzel ist. Daraus wird nie eine Zeile mit „/“.
 */
export function parsePlaceCommand(text: string): string | null {
  const m = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!m || !PLACE_WORDS.includes((m[1] as string).toLocaleLowerCase('de'))) return null;
  return (m[2] ?? '').replace(/\s+/g, ' ').trim();
}

/** Passt das nach „/“ Getippte zum Ortswechsel? Dann steht er in der Auswahl. */
export function matchesPlaceCommand(query: string): boolean {
  const q = query.trim().toLocaleLowerCase('de');
  return q !== '' && PLACE_WORDS.some((w) => w.startsWith(q));
}

/** Seiten, die genau so heißen (Titel oder Zweitname) – ohne Vorlagen und Gelöschtes. */
export function pagesNamed(pages: readonly Page[], name: string): Page[] {
  const q = normalize(name.trim());
  if (q === '') return [];
  return pages.filter((p) => p.deletedAt === null && !p.isTemplate && (normalize(displayTitle(p)) === q || p.aliases.some((a) => normalize(a) === q)));
}

/** Vorschläge für ein leeres „@“: der Ort der Gruppe, dann die Seiten darunter – was hier am Ort liegt. */
export function pagesAtPlace(tree: TreeIndex, placeId: string | null, limit = 7): Page[] {
  const place = placeId === null ? undefined : tree.get(placeId);
  if (!place) return [];
  return [place, ...tree.children(place.id, 'world')].slice(0, limit);
}

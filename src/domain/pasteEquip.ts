/**
 * Startausrüstung aus gedrucktem Text („Choose A or B: (A) …, 9 GP; or (B) 50 GP“ / „Wähle A oder B aus: (A) … und
 * 8 GM oder (B) 50 GM“) → Möglichkeiten A, B … mit Gegenständen und Gold, wie sie der Regelbaustein speichert.
 *
 * Rein: der Text und eine Suchfunktion für Gegenstände (`find`, Titel oder Zweitname der Gegenstandsseiten) – so gilt
 * dieselbe Erkennung beim Einfügen (Seiten der Kampagne) und beim Packen des Regelpakets (Seiten des Verzeichnisses).
 * Unbekanntes wird nie verworfen: ein Gegenstand ohne Seite bleibt mit seinem Namen und wird in `unsure` genannt.
 */
import type { EquipItem, EquipOption } from './ruleBlocks';

// Kleine Helfer wie in pasteRules (hier eigen, damit das Regelpaket und die Spieler-App die Erkennung nicht mitladen).

/** Vergleichsschlüssel für Namen (wie pasteRules.nameKey): klein, Leerraum geglättet, Apostrophe weg. */
export const equipKey = (s: string): string =>
  s.trim().toLocaleLowerCase('de').replace(/[’'`]/g, '').replace(/\s+/g, ' ').replace(/[.:;,]+$/, '').trim();
const nameKey = equipKey;

const COUNT_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20,
  ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, zwanzig: 20,
};

function parseNumberWord(raw: string): number | null {
  const t = raw.trim().toLocaleLowerCase('de');
  if (/^\d+$/.test(t)) return Number(t);
  return COUNT_WORDS[t] ?? null;
}

/** „A, B, and C“ / „A, B und C“ → [A, B, C]; Kommas in Klammern zählen nicht (wie pasteRules.splitList). */
function splitList(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ',' || ch === ';')) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts
    .flatMap((p) => p.split(/\s+(?:and|or|und|oder|sowie)\s+(?![^(]*\))/i))
    .map((p) => p.replace(/^(?:and|or|und|oder)\s+/i, '').trim())
    .filter(Boolean);
}

/** Gegenstandsseite zu einem Namen (eindeutig) oder null. */
export type ItemFinder = (name: string) => { id: string; title: string } | null;

export interface EquipFromText {
  options: EquipOption[];
  /** Gedruckte Namen ohne passende Gegenstandsseite (nur Name übernommen). */
  unsure: string[];
  /** true = die Möglichkeiten waren ausdrücklich als (A), (B) … markiert. */
  marked: boolean;
}

/** „(same as above)“, „(wie oben)“, „(any)“, „(beliebig)“ – Rückverweis auf eine Wahl oder beliebige Art. */
export const SAME_AS_ABOVE = /\(\s*(?:same as above|wie oben|any|beliebig|beliebige[rsn]?|nach wahl)\s*\)/i;

/** Gold: „9 GP“, „50 GM“, „12 Goldmünzen“, „15 gp“. */
const GOLD = /^(\d+(?:[.,]\d{3})*)\s*(?:GP|GM|gp|gm|Gold(?:münzen|stücke)?|gold pieces?)\.?$/i;

/** Menge in Klammern: „(3 flasks)“, „(12 sheets)“, „(10 Blätter)“, „(Flasche mit 3)“ nicht. */
const PAREN_QTY = /\(\s*(\d+|[\p{L}]+)\s+[\p{L}]+\s*\)/u;

/** Einzahl-Versuche eines englischen oder deutschen Namens in der Mehrzahl (letztes Wort). */
function singulars(name: string): string[] {
  const words = name.split(' ');
  const last = words[words.length - 1] ?? '';
  const head = words.slice(0, -1).join(' ');
  const join = (w: string) => (head ? `${head} ${w}` : w);
  const out: string[] = [];
  if (/ies$/i.test(last)) out.push(join(last.replace(/ies$/i, 'y')));
  if (/s$/i.test(last)) out.push(join(last.replace(/s$/i, '')));
  if (/es$/i.test(last)) out.push(join(last.replace(/es$/i, '')));
  if (/(?:en|n|e)$/.test(last)) out.push(join(last.replace(/(?:en|n|e)$/, '')));
  return out.filter((x) => x !== name && x.trim() !== '');
}

/** „Traveler's Clothes“ → „Clothes, Traveler's“ (Schreibweise der SRD-Gegenstände). */
function inverted(name: string): string | null {
  const words = name.split(' ');
  if (words.length < 2) return null;
  return `${words[words.length - 1]}, ${words.slice(0, -1).join(' ')}`;
}

/** Ein Teil der Liste → Gegenstand (oder null, wenn es Gold ist; das Gold kommt über `gold`). */
function itemOf(raw: string, find: ItemFinder, lang: 'en' | 'de'): { item: EquipItem; sure: boolean } | { gold: number } | null {
  const text = raw.replace(/\s+/g, ' ').replace(/[.;]+$/, '').trim();
  if (!text) return null;
  const g = GOLD.exec(text);
  if (g?.[1]) return { gold: Number(g[1].replace(/[.,]/g, '')) };
  let qty = 1;
  let name = text;
  // Führende Menge: „2 Pouches“, „two Daggers“, „Zwei Dolche“, „a Lamp“.
  const lead = /^(\d+|[\p{L}]+)\s+(.+)$/u.exec(name);
  if (lead?.[1] && lead[2]) {
    const n = parseNumberWord(lead[1]);
    if (n !== null && Number.isInteger(n) && n >= 1) {
      qty = n;
      name = lead[2];
    }
  }
  // Menge in Klammern: „Oil (3 flasks)“, „Pergament (10 Blätter)“.
  const pq = PAREN_QTY.exec(name);
  if (pq?.[1]) {
    const n = parseNumberWord(pq[1]);
    if (n !== null && Number.isInteger(n) && n >= 1) {
      qty = n;
      name = name.replace(pq[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }
  const same = SAME_AS_ABOVE.test(name);
  const bare = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  /** Zusatz in Klammern, der zum Namen gehört („Book (philosophy)“ → „Buch (philosophy)“). */
  const extra = same ? '' : (/\(([^)]*)\)/.exec(name)?.[0] ?? '');
  /** „2 flasks of Oil“ → „Oil“. */
  const contained = /^[\p{L}]+ (?:of|mit) (.+)$/u.exec(bare)?.[1];
  const tries = [name, bare, ...(contained ? [contained] : []), ...(qty > 1 ? [...singulars(bare)] : []), ...[bare, ...(qty > 1 ? singulars(bare) : [])].flatMap((x) => inverted(x) ?? [])];
  for (const t of tries) {
    const hit = find(t);
    if (!hit) continue;
    // Englischer Text: deutscher Seitentitel; deutscher Text: der gedruckte Name (Einzahl wie die Seite, wenn gefunden).
    const base = lang === 'en' ? hit.title : nameKey(t) === nameKey(name) || nameKey(t) === nameKey(bare) ? bare : hit.title;
    const label = extra && nameKey(t) !== nameKey(name) ? `${base} ${extra}` : base;
    return { item: { page: hit.id, name: label, qty }, sure: true };
  }
  return { item: { name: same ? name : (contained ?? bare) + (extra ? ` ${extra}` : ''), qty }, sure: false };
}

/**
 * Text der Startausrüstung → Möglichkeiten. Mit Markierungen „(A) … (B) …“ je eine Möglichkeit (Kennung = Buchstabe);
 * ohne Markierung eine Möglichkeit A, wenn sich Gegenstände oder Gold lesen lassen. Leerer oder unlesbarer Text → [].
 */
export function equipOptionsFromText(text: string, find: ItemFinder): EquipFromText {
  const clean = text.replace(/\s+/g, ' ').trim();
  const lang: 'en' | 'de' = /(?<![\p{L}])(?:wähle|oder|und|GM)(?![\p{L}])/iu.test(clean) && !/\b(?:choose|or|and|GP)\b/i.test(clean) ? 'de' : 'en';
  const marks = [...clean.matchAll(/\(([A-Z])\)\s*/g)];
  const parts: { id: string; body: string }[] = [];
  if (marks.length) {
    marks.forEach((m, i) => {
      const start = (m.index ?? 0) + m[0].length;
      const end = marks[i + 1]?.index ?? clean.length;
      const body = clean
        .slice(start, end)
        .replace(/[\s,;]*(?:\bor\b|\boder\b)?[\s,;]*$/i, '')
        .trim();
      parts.push({ id: m[1]!, body });
    });
  } else {
    const body = clean.replace(/^(?:choose|wähle)[^:]*:\s*/i, '').trim();
    if (body) parts.push({ id: 'A', body });
  }
  const options: EquipOption[] = [];
  const unsure: string[] = [];
  for (const part of parts) {
    if (options.some((o) => o.id === part.id)) continue;
    const items: EquipItem[] = [];
    let gold = 0;
    let read = false;
    for (const piece of splitList(part.body)) {
      const r = itemOf(piece, find, lang);
      if (!r) continue;
      read = true;
      if ('gold' in r) gold += r.gold;
      else {
        items.push(r.item);
        if (!r.sure && !unsure.includes(r.item.name)) unsure.push(r.item.name);
      }
    }
    if (read) options.push({ id: part.id, items, gold });
  }
  return { options, unsure, marked: marks.length > 0 };
}

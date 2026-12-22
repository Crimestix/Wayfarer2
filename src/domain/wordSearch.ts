/**
 * Wortsuche über Namen (Inventar, Nachschlagen in der Spieler-App): jedes Wort der Eingabe muss vorkommen, in beliebiger
 * Reihenfolge; Bindestrich und Leerzeichen sind gleich, Füllwörter zählen nicht. Findet sich nichts genau, gilt eine
 * lockere Suche: zusammengesetzte Wörter in beiden Richtungen („Schutzring“ → „Ring des Schutzes“, „Trank der Heilung“ →
 * „Heiltrank“). Rein.
 */
import { normalize } from './search';

const FILLER: ReadonlySet<string> = new Set(['der', 'die', 'das', 'des', 'dem', 'den', 'von', 'vom', 'fur', 'und', 'oder', 'ein', 'eine', 'of', 'the', 'and', 'or']);

/** Name zum Vergleichen: klein, ohne Akzente, Bindestriche und Satzzeichen als Leerzeichen („+1“ bleibt). */
export const plainName = (s: string): string =>
  normalize(s)
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();

/** Wörter einer Eingabe; Füllwörter fallen weg, außer es bliebe nichts übrig. */
export function searchWords(query: string): string[] {
  const all = plainName(query).split(' ').filter(Boolean);
  const words = all.filter((w) => !FILLER.has(w));
  return words.length ? words : all;
}

/** Wortstamm für die lockere Suche („heilung“ → „heil“, „schutzes“ → „schutz“). */
const stem = (w: string): string => {
  const s = w.replace(/(ungen|ung|es|en|er|e|s|n)$/, '');
  return s.length >= 4 ? s : w;
};

/** Steckt das Wort locker im Namen: als Stamm oder in zwei Teilen (je mindestens 3 Buchstaben, beide im Namen)? */
function looseHit(name: string, word: string): boolean {
  if (name.includes(stem(word))) return true;
  for (let i = 3; i <= word.length - 3; i++) if (name.includes(word.slice(0, i)) && name.includes(stem(word.slice(i)))) return true;
  return false;
}

/**
 * Wie gut die Eingabe zu den Namen passt: 5 = genau einer davon, 4 = beginnt damit, 3 = jedes Wort beginnt ein Wort,
 * 2 = jedes Wort kommt vor, 1 = nur locker, 0 = gar nicht.
 */
export function nameScore(names: readonly string[], words: readonly string[]): number {
  if (!words.length) return 0;
  let best = 0;
  for (const raw of names) {
    const name = plainName(raw);
    if (!name) continue;
    const bare = searchWords(raw).join(' ');
    const q = words.join(' ');
    const parts = name.split(' ');
    const score =
      bare === q || bare.replace(/ /g, '') === q.replace(/ /g, '')
        ? 5
        : bare.startsWith(q)
          ? 4
          : words.every((w) => parts.some((p) => p.startsWith(w)))
            ? 3
            : words.every((w) => name.includes(w))
              ? 2
              : words.every((w) => name.includes(w) || (w.length >= 5 && looseHit(name, w)))
                ? 1
                : 0;
    if (score > best) best = score;
  }
  return best;
}

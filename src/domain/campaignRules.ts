/**
 * Regelwerk der eigenen Kampagne für die Ableitung in Weltwerk (Bogen einer Figur, Vorschau): dasselbe Verzeichnis,
 * das die Spieler-App bekommt (buildRulesPackage ohne Texte) – also dieselbe Rechnung wie auf dem Handy.
 *
 * Gemerkt wird je Stand der Regelseiten: Seiten sind unveränderliche Objekte; solange keine Seite der Bereiche
 * Regelwerk, Zauber und Gegenstände eine neue Fassung hat, bleibt das Verzeichnis dasselbe (ein Tastendruck auf einer
 * Figurenseite baut nichts neu).
 */
import { buildView } from './build';
import type { CharEntries } from './charDoc';
import { deriveCharacter, sheetDerived, type SheetDerived } from './character';
import { buildRulesPackage, RULES_AREAS, rulesLookup, type RulesLookup } from './rulesPackage';
import type { StatField } from './stats';
import type { Page } from './types';

const relevant = (p: Page): boolean => p.area !== null && RULES_AREAS.includes(p.area);

/** Ein Merker: gibt für gleiche Regelseiten dasselbe Verzeichnis zurück. */
export function campaignRulesMemo(): (pages: readonly Page[]) => RulesLookup {
  let last: Page[] | null = null;
  let lookup: RulesLookup | null = null;
  return (pages) => {
    const now = pages.filter(relevant);
    if (lookup && last && last.length === now.length && last.every((p, i) => p === now[i])) return lookup;
    last = now;
    lookup = rulesLookup(buildRulesPackage(now, { now: 0, texts: false }).index.pages);
    return lookup;
  };
}

/** Hat das Regelwerk Bausteine für den Charakterbau (mindestens eine Klasse)? */
export const hasCharacterRules = (rules: RulesLookup): boolean => rules.withVariant('class').length > 0;

/** Hat die Figur Wahlen des Charakterbaus (Klasse, Spezies, Hintergrund oder ein Verfahren für die Attribute)? */
export function usesBuild(e: CharEntries): boolean {
  const v = buildView(e);
  return v.levels.length > 0 || v.species !== null || v.background !== null || v.method !== null;
}

/**
 * Was der Charakterbau zum Bogen beiträgt – null für eine Figur ohne Wahlen (Bogen von Hand: dann rechnet nichts
 * dazwischen, und es erscheint nirgends „Regel: 10“).
 */
export function characterDerived(rules: RulesLookup, fields: readonly StatField[], e: CharEntries): SheetDerived | null {
  if (!usesBuild(e)) return null;
  return sheetDerived(fields, deriveCharacter(rules, e), rules);
}

/**
 * Grundgegenstand einer magischen oder eigenen Waffe, Rüstung bzw. eines Schilds: was laut Kategorie der Seite passt
 * („Rüstung (Plattenpanzer oder Ritterrüstung)“, „Waffe (beliebige Nahkampfwaffe)“), welcher bis zur Wahl angenommen
 * wird, der eigene Bonus am Exemplar und der gezeigte Name. Rein; nichts sperrt – Unpassendes steht nur weiter unten.
 */
import type { ItemBaseKind } from './ruleBlocks';
import type { RulesLookup, RulesPage } from './rulesPackage';
import { normalize } from './search';

/** Als was eine Seite zählt: Waffe, Schild, Körperrüstung; null = nichts davon. */
export function itemBaseKindOf(p: RulesPage | undefined): ItemBaseKind | null {
  if (p?.item?.weapon) return 'weapon';
  if (p?.item?.armor) return p.item.armor.type === 'shield' ? 'shield' : 'armor';
  return null;
}

const innerOf = (category: string): string => /\(([^()]*)\)/.exec(category)?.[1]?.trim() ?? '';

/** Ist der magische Gegenstand ein Geschoss (Kategorie „Waffe (beliebiges Geschoss)“)? Ältere Pakete ohne Kategorie: über die Seite. */
export const isAmmo = (category: string, pageId = ''): boolean => /geschoss|munition|\bammunition/i.test(innerOf(category)) || /-magicItems-ammunition(?:-|$)/.test(pageId);

/** Namen, die eine Kategorie aufzählt („Kurzbogen oder Langbogen“); [] bei „beliebige …“ und ohne Klammer. */
function listedNames(category: string): string[] {
  const inner = innerOf(category);
  if (inner === '' || /^(?:beliebig|any\b)/i.test(inner)) return [];
  return inner.split(/\s*,\s*(?:(?:oder|or)\s+)?|\s+(?:oder|or)\s+/i).map((x) => normalize(x.trim())).filter((x) => x !== '');
}

const isNamed = (p: RulesPage, name: string): boolean => normalize(p.title) === name || (p.aliases ?? []).some((a) => normalize(a) === name);

/** Passt die Seite zu „beliebige …“? Angaben, die sich nicht lesen lassen, schließen nichts aus. */
function fitsAny(p: RulesPage, inner: string): boolean {
  const [text = '', except = ''] = inner.split(/\b(?:außer|except|but not)\b/i);
  if (except.trim() !== '' && isNamed(p, normalize(except.trim()))) return false;
  const w = p.item?.weapon;
  if (w) {
    const melee = /nahkampf|\bmelee/i.test(text);
    const ranged = /fernkampf|\branged/i.test(text);
    if (melee !== ranged && w.ranged !== ranged) return false;
    const simple = /\beinfache|\bsimple/i.test(text);
    const martial = /kriegswaffe|\bmartial/i.test(text);
    if (simple !== martial && (w.category === 'martial') !== martial) return false;
    const kind = /(schwert|axt|bogen|hammer|armbrust)\b/i.exec(text)?.[1]?.toLowerCase();
    return !kind || p.title.toLowerCase().includes(kind);
  }
  const a = p.item?.armor;
  if (!a || a.type === 'shield') return true;
  const types = [/\bleichte?|\blight/i.test(text) ? 'light' : '', /mittelschwer|\bmedium/i.test(text) ? 'medium' : '', /\bschwer|\bheavy/i.test(text) ? 'heavy' : ''].filter((x) => x !== '');
  return !types.length || types.includes(a.type);
}

export interface ItemBaseOption {
  id: string;
  title: string;
  /** Passt zur Kategorie des Gegenstands (steht oben); ohne Kategorie passt alles. */
  fits: boolean;
}

/**
 * Seiten, die als Grundgegenstand in Frage kommen: die laut Kategorie passenden zuerst (Aufzählung in ihrer Reihenfolge,
 * sonst nach Titel), der Rest dahinter mit `fits: false` („andere“). Findet sich nichts Passendes, passt alles.
 */
export function itemBaseOptions(rules: RulesLookup | null, kind: ItemBaseKind, category = ''): ItemBaseOption[] {
  const pages = (rules?.all() ?? []).filter((p) => itemBaseKindOf(p) === kind);
  const names = listedNames(category);
  const inner = innerOf(category);
  const rankOf = (p: RulesPage): number => (names.length ? names.findIndex((n) => isNamed(p, n)) : inner === '' || fitsAny(p, inner) ? 0 : -1);
  const ranked = pages.map((p) => ({ id: p.id, title: p.title, rank: rankOf(p) }));
  const none = ranked.every((x) => x.rank < 0);
  return ranked
    .map((x) => ({ ...x, fits: none || x.rank >= 0 }))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || (a.fits && !none ? a.rank - b.rank : 0) || a.title.localeCompare(b.title, 'de'))
    .map(({ id, title, fits }) => ({ id, title, fits }));
}

/**
 * Angenommener Grundgegenstand, bis einer gewählt ist – nur, wenn die Kategorie bestimmte Stücke aufzählt: der im Namen
 * genannte („Zwergische Ritterrüstung“ → Ritterrüstung), sonst der erste. null = nicht zu sagen.
 */
export function assumedBase(rules: RulesLookup, kind: ItemBaseKind, category: string, itemName: string): string | null {
  const names = listedNames(category);
  if (!names.length) return null;
  const hits = itemBaseOptions(rules, kind, category).filter((x) => x.fits);
  const listed = hits.filter((x) => {
    const p = rules.page(x.id);
    return p !== undefined && names.some((n) => isNamed(p, n));
  });
  const name = normalize(itemName);
  return (listed.find((x) => name.includes(normalize(x.title))) ?? listed[0])?.id ?? null;
}

/** Kennung der Wahl „Bonus“ am Exemplar (`inv/<id>/o-bonus`) – dieselbe wie bei Waffe, Rüstung und Schild +1 bis +3. */
export const BONUS_PICK = 'bonus';

/** Gewählter Bonus eines Exemplars (0–3). */
export function pickedBonus(picks: Readonly<Record<string, readonly string[]>> | undefined): number {
  const m = /^p(?:lus)?([1-3])$/.exec(picks?.[BONUS_PICK]?.[0] ?? '');
  return m ? Number(m[1]) : 0;
}

const ANY_BONUS = /\+1,?\s*\+2,?\s*(?:oder|or)\s*\+3/i;

/**
 * Name am Bogen: solange der Gegenstand noch heißt wie seine Seite („Waffe +1, +2 oder +3“), nach der Wahl
 * „Langschwert +2“; ohne Grundgegenstand „Waffe +2“. Ein eigener Name bleibt immer.
 */
export function itemShownName(name: string, pageTitle: string, baseTitle: string | null, bonus: number): string {
  const own = name.trim();
  if (own !== '' && normalize(own) !== normalize(pageTitle)) return own;
  if (bonus === 0 || !ANY_BONUS.test(pageTitle)) return own || pageTitle;
  const plain = pageTitle.replace(ANY_BONUS, '').replace(/[\s,]+$/, '');
  return `${baseTitle && /^(?:waffe|rüstung|schild|weapon|armou?r|shield)$/i.test(plain) ? baseTitle : plain} +${bonus}`;
}

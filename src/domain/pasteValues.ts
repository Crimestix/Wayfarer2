/**
 * Einfüge-Import: Werte, die ein Merkmal am Bogen zeigt, ohne selbst zu rechnen –
 * - Rettungswurf-SG („DC equals 8 plus your Wisdom modifier and Proficiency Bonus“, „against your spell save DC“,
 *   „SG 8 plus dein Stärkemodifikator plus dein Übungsbonus“, „gegen deinen Zauberrettungswurf-SG“) → Wirkung 'saveDc';
 * - Wert aus der Klassentabelle („the amount shown in the Rage Damage column“, „your Rage Damage bonus“, „your Martial
 *   Arts die“, „laut Spalte „Kampfkünste““) → Wirkung 'columnValue'. Die Spalte wird über die Stufen-Blöcke der
 *   Klassen in der Kampagne bzw. die Tabelle des Eintrags aufgelöst; ohne Treffer ein Hinweis.
 * Rein; nur kurze Regelformeln werden gelesen, kein Buchtext übernommen.
 */
import type { AbilityKey, Effect } from './ruleBlocks';
import { srdColumnId, srdNameSlug } from './srdFormat';

const ABILITY_WORDS: readonly [RegExp, AbilityKey][] = [
  [/^(?:strength|stärke)/i, 'str'],
  [/^(?:dexterity|geschicklichkeit)/i, 'dex'],
  [/^(?:constitution|konstitution)/i, 'con'],
  [/^(?:intelligence|intelligenz)/i, 'int'],
  [/^(?:wisdom|weisheit)/i, 'wis'],
  [/^(?:charisma)/i, 'cha'],
];
const abilityWord = (w: string | undefined): AbilityKey | null => (w ? ABILITY_WORDS.find(([re]) => re.test(w.trim()))?.[1] ?? null : null);

const AB_EN = '(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)';
const AB_DE = '(Stärke|Geschicklichkeits?|Konstitutions?|Intelligenz|Weisheits?|Charisma)';

const DC_EN = new RegExp(String.raw`\bDC (?:equals |is |of |equal to )?8 (?:plus|\+) your ${AB_EN}(?: or ${AB_EN})? modifier(?: \(your choice\))? (?:and|plus|\+) (?:your )?Proficiency Bonus`, 'i');
const DC_EN_FEAT = /\bDC (?:equals |is |of )?8 (?:plus|\+) the (?:ability )?modifier of the (?:ability|score|ability score)[^.()]*?increased by this feat/i;
const DC_EN_SPELL = /\b(?:against|equals|equal to|uses?|use) your (?:[A-Z][\w’'-]* )?spell save DC\b/i;
const DC_DE = new RegExp(String.raw`\bSG(?:\s+(?:entspricht|von|beträgt|gleich|ist|in Höhe von))?\s+8\s*(?:\+|plus)\s*(?:dein(?:e[mn]?)?\s+)?${AB_DE}-?modifikator\s*(?:\+|plus|und)\s*(?:dein(?:e[mn]?)?\s+)?Übungsbonus`, 'i');
const DC_DE_FEAT = /\bSG\s+8\s*(?:\+|plus)\s*(?:den |dem )?Modifikator (?:des|deines) (?:durch|mit) diese[sm]? Talent erhöhten Attributs/i;
/** „gegen deinen Zauberrettungswurf-SG“ – nicht „Der Zauberrettungswurf-SG … wird um 1 erhöht“ (ein Bonus, kein SG des Merkmals). */
const DC_DE_SPELL = /\bZauberrettungswurf-SG\b(?![^.]{0,60}\b(?:erhöht|steigt|um \d))/i;
const SAVE_EN = new RegExp(String.raw`\b${AB_EN} sav(?:ing throw|e)s?\b`, 'gi');
const SAVE_DE = new RegExp(String.raw`\b${AB_DE}-?(?:rettungswurf|rettungswürfe|RW)\b`, 'gi');

export interface SaveDcFound {
  effect: Extract<Effect, { t: 'saveDc' }>;
  /** Das Attribut kommt aus der Attributs-Wahl des Talents („… increased by this feat“) – der Aufrufer setzt die Wahl. */
  fromChoice: boolean;
  /** Zweites Attribut zur Wahl („Strength or Dexterity modifier (your choice)“) – nur ein Hinweis. */
  alt: AbilityKey | null;
  quote: string;
}

/** Rettungswurf des Ziels: der letzte genannte Rettungswurf vor `at` im selben Satz, sonst der erste danach. */
function saveNear(text: string, at: number, lang: 'en' | 'de'): AbilityKey | null {
  const re = new RegExp(lang === 'en' ? SAVE_EN.source : SAVE_DE.source, 'gi');
  const start = Math.max(text.lastIndexOf('.', at) + 1, 0);
  const endDot = text.indexOf('.', at);
  const end = endDot < 0 ? text.length : endDot;
  let before: AbilityKey | null = null;
  let after: AbilityKey | null = null;
  for (const m of text.matchAll(re)) {
    if (m.index < start || m.index > end) continue;
    const k = abilityWord(m[1]);
    if (!k) continue;
    if (m.index < at) before = k;
    else if (after === null) after = k;
  }
  return before ?? after;
}

const quoteOf = (text: string, at: number, len: number): string => text.slice(Math.max(0, at), Math.min(text.length, at + Math.max(len, 20))).replace(/\s+/g, ' ').trim().slice(0, 120);

/** Rettungswurf-SG im Text eines Merkmals; null = keiner. Der erste Treffer zählt. */
export function parseSaveDc(raw: string): SaveDcFound | null {
  const text = raw.replace(/\s+/g, ' ');
  const hits: { at: number; len: number; lang: 'en' | 'de'; ability?: AbilityKey | 'spell'; alt?: AbilityKey | null; fromChoice?: true }[] = [];
  const en = DC_EN.exec(text);
  if (en) hits.push({ at: en.index, len: en[0].length, lang: 'en', ability: abilityWord(en[1]) ?? undefined, alt: abilityWord(en[2]) });
  const enFeat = DC_EN_FEAT.exec(text);
  if (enFeat) hits.push({ at: enFeat.index, len: enFeat[0].length, lang: 'en', fromChoice: true });
  const enSpell = DC_EN_SPELL.exec(text);
  if (enSpell) hits.push({ at: enSpell.index, len: enSpell[0].length, lang: 'en', ability: 'spell' });
  const de = DC_DE.exec(text);
  if (de) hits.push({ at: de.index, len: de[0].length, lang: 'de', ability: abilityWord(de[1]) ?? undefined });
  const deFeat = DC_DE_FEAT.exec(text);
  if (deFeat) hits.push({ at: deFeat.index, len: deFeat[0].length, lang: 'de', fromChoice: true });
  const deSpell = DC_DE_SPELL.exec(text);
  if (deSpell) hits.push({ at: deSpell.index, len: deSpell[0].length, lang: 'de', ability: 'spell' });
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const h = hits[0]!;
  const effect: Extract<Effect, { t: 'saveDc' }> = { t: 'saveDc' };
  if (h.ability) effect.ability = h.ability;
  const save = saveNear(text, h.at, h.lang);
  if (save) effect.save = save;
  return { effect, fromChoice: h.fromChoice === true, alt: h.alt ?? null, quote: quoteOf(text, h.at, h.len) };
}

// ---------------------------------------------------------------- Werte aus der Klassentabelle

/** Spalten der Klassen im SRD unter englischem und deutschem Namen (Kennung `srd521-c-<key>`, Name wie im SRD). */
const SRD_VALUE_COLUMNS: readonly { key: string; name: string; names: readonly string[] }[] = [
  { key: 'rage-damage', name: 'Kampfrausch-Schaden', names: ['rage damage', 'kampfrausch-schaden', 'kampfrausch schaden', 'kampfrausch-schadensbonus'] },
  { key: 'martial-arts', name: 'Kampfkünste', names: ['martial arts', 'kampfkünste', 'kampfkunst', 'kampfkünste-würfel', 'kampfkunst-würfel'] },
  { key: 'sneak-attack', name: 'Hinterhältiger Angriff', names: ['sneak attack', 'hinterhältiger angriff'] },
  { key: 'bardic-die', name: 'Bardenwürfel', names: ['bardic inspiration', 'bardic die', 'bardenwürfel', 'bardische inspiration', 'bardische-inspiration-würfel'] },
  { key: 'unarmored-movement', name: 'Ungerüstete Bewegung', names: ['unarmored movement', 'ungerüstete bewegung'] },
];

/** Spalten, die Anzahlen zählen (Wahlen, Plätze, Nutzungen) – nie ein Wert auf der Karte. */
const COUNT_COLUMN = /prepared|cantrip|spell slots?|slot level|invocations|spells known|zaubertricks|vorbereitete|zauberplätze|grad der plätze|anrufungen|bekannte|übungsbonus|proficiency bonus|features|merkmale/i;

const norm = (s: string): string => s.toLocaleLowerCase('de').replace(/[’'`]/g, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

export interface KnownColumn {
  id: string;
  name: string;
}

/** Spalte zu einem gedruckten Namen: Name einer bekannten Spalte, sonst ein SRD-Name; null = keine. */
export function resolveColumn(name: string, known: readonly KnownColumn[]): KnownColumn | null {
  const n = norm(name);
  const exact = known.find((c) => norm(c.name) === n);
  if (exact) return exact;
  const srd = SRD_VALUE_COLUMNS.find((c) => c.names.some((x) => norm(x) === n));
  if (!srd) return null;
  // Eine bekannte Spalte gleicher Bedeutung (SRD-Kennung oder eingefügte mit demselben Kern) geht vor.
  const same = known.find((c) => c.id === srdColumnId(srd.key) || c.id.replace(/^(?:srd521|paste)-c-/, '') === srd.key);
  return same ?? { id: srdColumnId(srd.key), name: srd.name };
}

/** Eigene Spalte einer eingefügten Tabelle (wie pastePages: `paste-c-<Slug>`). */
export const pastedColumn = (name: string): KnownColumn => ({ id: `paste-c-${srdNameSlug(name) || 'spalte'}`, name });

export interface ColumnRef {
  name: string;
  /** „column“ ausdrücklich genannt (ohne Treffer ein Hinweis); sonst nur über „your X die/bonus“ (ohne Treffer still). */
  explicit: boolean;
  /** „a number of d6s equal to your Rage Damage bonus“ → 6. */
  die?: number;
  quote: string;
}

const COLUMN_EN = /\b(?:shown|listed|given|noted|indicated) in the ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){0,4}) column\b/g;
const YOUR_EN = /\byour ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){0,3}) (?:die|dice|bonus|damage bonus)\b/g;
const COLUMN_DE = /\bSpalte [„"“]([^“”"]{2,40})[“”"]/g;
const LAUT_DE = /\blaut (?:der )?Spalte ([A-ZÄÖÜ][\wäöüß-]*(?: [A-ZÄÖÜ][\wäöüß-]*){0,3})/g;
const YOUR_DE = /\bdeine[mns]? ((?:[A-ZÄÖÜ][\wäöüß]*-)+(?:Würfels?|Schadensbonus))\b/g;
const DICE_OF = /\b(?:a number of [dD](\d+)s? equal to|eine[rn]? Anzahl (?:von )?[WD](\d+) in Höhe)/i;

/** Verweise auf Spalten der Klassentabelle im Text eines Merkmals (Reihenfolge des Textes, ohne Doppel). */
export function columnRefs(raw: string): ColumnRef[] {
  const text = raw.replace(/\s+/g, ' ');
  const out: ColumnRef[] = [];
  const push = (name: string, explicit: boolean, at: number, len: number) => {
    const n = name.trim();
    if (!n || COUNT_COLUMN.test(n) || out.some((x) => norm(x.name) === norm(n))) return;
    const ref: ColumnRef = { name: n, explicit, quote: quoteOf(text, at, len) };
    const sentence = text.slice(Math.max(0, text.lastIndexOf('.', at) + 1), at + len);
    const dice = DICE_OF.exec(sentence);
    const die = dice?.[1] ?? dice?.[2];
    if (die) ref.die = Number(die);
    out.push(ref);
  };
  for (const m of text.matchAll(COLUMN_EN)) push(m[1]!, true, m.index, m[0].length);
  for (const m of text.matchAll(COLUMN_DE)) push(m[1]!, true, m.index, m[0].length);
  for (const m of text.matchAll(LAUT_DE)) push(m[1]!, true, m.index, m[0].length);
  for (const m of text.matchAll(YOUR_EN)) push(m[1]!, false, m.index, m[0].length);
  for (const m of text.matchAll(YOUR_DE)) push(m[1]!.replace(/Würfels$/, 'Würfel'), false, m.index, m[0].length);
  return out;
}

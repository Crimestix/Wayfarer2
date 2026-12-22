/**
 * Einfüge-Import, Regel-Erkennung (KERN-B). Vertrag: docs/einfuege-import.md § 4.
 *
 * `inferRules(entry)`: aus dem gedruckten Text Regelbausteine (ruleBlocks.ts) und Werte (Feldlisten-Schlüssel des
 * SRD). Nur sichere Muster werden `sure`; Mehrdeutiges wird `unsure` mit Hinweis; nicht Gefundenes bleibt auf der
 * Vorgabe von `emptyRule` mit Hinweis `field-missing`. Nie erfunden: keine Wirkung ohne gedruckten Satz dazu.
 * Englisch und Deutsch (entry.lang). Vorbild: scripts/srd/regelbausteine*.mjs, srdRules.ts.
 *
 * Ein optionaler zweiter Wert (`pages`) erlaubt, gedruckte Namen mit vorhandenen Seiten zu verbinden (immer
 * vorbereitete Zauber, Talent eines Hintergrunds). Ohne ihn bleibt es bei Hinweisen – nichts wird geraten.
 */
import { ABILITIES, SKILLS } from './sheet';
import { looseSpellLevel } from './pastePlain';
import { SPELL_UPGRADE_HEAD } from './spellUpgrade';
import { slotGradeOfName } from './multiclass';
import { blockSources } from './blocks';
import { reviveLevels } from './levels';
import { damageEffectsOf, type DamageReaders } from './pasteDamage';
import { PROF_OR_EXPERTISE, rollEffectsOf } from './pasteRolls';
import { columnRefs, parseSaveDc, pastedColumn, resolveColumn, type KnownColumn } from './pasteValues';
import { CHOICE_PLACEHOLDER, foreignPoolOf, gainEffect, parseGain, type GainFound } from './pasteGain';
import { convertTable, DESCRIBED_BELOW, foreignCostOf, labelCost, parseOnInitiative, parseOptionCost, parsePoolRestore, parsePoolToSlot, parseRefill, parseSlotRecovery, poolIdOf, refillEffect, type OwnPool } from './pasteResources';
import { effectText } from './ruleForm';
import { equipOptionsFromText } from './pasteEquip';
import { itemBaseOf, itemEffectsFromText, itemNeedsOf, itemRule, telepathyMetersOf, type ItemSentence } from './itemText';
import {
  CONDITION_TYPES, DAMAGE_TYPES, EFFECT_NAMES, emptyRule, LANGUAGES, reviveRuleBlockData, TOOLS,
  type AbilityKey, type Activation, type ArmorKey, type BackgroundRule, type Choice, type ChoiceOption, type ClassRule, type ConditionKey, type DamageType, type Effect, type HealSpec, type PoolCost,
  type FeatCategory, type FeatRule, type FeatureRule, type RestKind, type RuleBlock, type SenseKey, type SizeKey, type SpeciesRule,
  type SpeedMode, type SubclassRule, type CountScale, type UsesCount, type WeaponCategory,
} from './ruleBlocks';
import type {
  Confidence, InferredField, InferredPart, InferredRule, PasteBlock, PasteEntry, PasteHint, PasteInference, PasteInline, PasteLang,
  PastePart, PasteSpellExtra, PasteValue, PasteValueKey, Outdated } from './pasteTypes';
import type { Page, ShelfArea } from './types';

// ---------------------------------------------------------------- Text

/** Text eines Laufs von Stücken, Leerraum geglättet. */
export const inlineText = (c: readonly PasteInline[]): string => c.map((x) => x.text).join('').replace(/\s+/g, ' ').trim();

/** Sätze eines Bausteins (Absatz, Überschrift, Listenpunkte); Tabellen liefern ihre Zellen als eigene Zeilen. */
export function blockTexts(b: PasteBlock): string[] {
  switch (b.type) {
    case 'p':
    case 'h':
      return [inlineText(b.c)];
    case 'ul':
    case 'ol':
      return b.items.flatMap((it) => it.flatMap(blockTexts));
    case 'table':
      return [];
  }
}

/** Sätze trennen: nach . ! ? vor einem Großbuchstaben, einer Ziffer oder einem Anführungszeichen. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+(?=[„"“(\[]?[A-ZÄÖÜ0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const quoteOf = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 120 ? `${t.slice(0, 119)}…` : t;
};

/** Vergleichsschlüssel für Namen: klein, Leerraum geglättet, Apostrophe weg. */
export const nameKey = (s: string): string =>
  s.trim().toLocaleLowerCase('de').replace(/[’'`\uFFFD]/g, '').replace(/\s+/g, ' ').replace(/[.:;,]+$/, '').trim();

// ---------------------------------------------------------------- Zahlen und Längen

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60,
  ein: 1, eine: 1, einen: 1, einem: 1, eins: 1, einmal: 1, zwei: 2, zweimal: 2, drei: 3, dreimal: 3, vier: 4, viermal: 4, fünf: 5, fünfmal: 5,
  sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, fünfzehn: 15, achtzehn: 18, zwanzig: 20, dreißig: 30, sechsunddreißig: 36,
};

/** „30“, „4,5“, „neun“ → Zahl; sonst null. */
export function parseNumberWord(raw: string): number | null {
  const t = raw.trim().toLocaleLowerCase('de');
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  return NUMBER_WORDS[t] ?? null;
}

/** Fuß → Meter wie im Vertrag (ft / 5 × 1,5), auf eine Nachkommastelle. */
export const feetToMeters = (ft: number): number => Math.round((ft / 5) * 1.5 * 10) / 10;

/** Zahlwörter vor einer Länge („neun Meter“) – fest aufgezählt, damit „einem“ nie als „eine“ + „m“ gilt. */
const LENGTH_WORDS = Object.keys(NUMBER_WORDS)
  .filter((w) => !/mal$|^(?:a|an|once|twice)$/.test(w))
  .sort((x, y) => y.length - x.length)
  .join('|');
const NUM = String.raw`(\d+(?:[.,]\d+)?|${LENGTH_WORDS})`;

/** Länge aus „60 feet“ / „60-foot“ / „18 Metern“ / „18 m“ / „neun Meter“ → Meter; null = keine Länge. */
function lengthIn(text: string): { meters: number; raw: string } | null {
  const ft = /\b(\d+(?:,\d{3})*)[ -](?:feet|foot|ft\.?)(?![\p{L}])/iu.exec(text);
  if (ft?.[1]) return { meters: feetToMeters(Number(ft[1].replace(/,/g, ''))), raw: ft[0] };
  // „m“ nur direkt nach Ziffern; Zahlwörter nur als ganzes Wort mit Leerzeichen vor „Meter/Metern“.
  const re = new RegExp(String.raw`(?:^|[\s(])(?:(\d+(?:[.,]\d+)?)\s*(?:Metern|Meter|m)|(${LENGTH_WORDS})\s+(?:Metern|Meter))(?![\p{L}])`, 'giu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const word = m[1] ?? m[2];
    const n = word ? parseNumberWord(word) : null;
    if (n !== null) return { meters: n, raw: m[0].trim() };
  }
  return null;
}

// ---------------------------------------------------------------- Namen → Kennungen

const ABILITY_EN: Record<AbilityKey, string> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };

/** Attribut aus „Wisdom“, „Weisheit“, „Wis“, „Wei“; null = keins. */
export function abilityOf(raw: string): AbilityKey | null {
  const k = nameKey(raw).replace(/[-\s]+$/, '');
  for (const a of ABILITIES) {
    if (k === ABILITY_EN[a.key] || k === a.key || k === nameKey(a.label) || k === nameKey(a.short)) return a.key;
  }
  return null;
}

/** Alle Attribute, die in einem Text genannt sind (auch in Zusammensetzungen wie „Geschicklichkeitsrettungswürfe“), in Reihenfolge. */
export function abilitiesIn(text: string): AbilityKey[] {
  const t = text.toLocaleLowerCase('de');
  const hits: { at: number; key: AbilityKey }[] = [];
  for (const a of ABILITIES) {
    for (const name of [ABILITY_EN[a.key], a.label.toLocaleLowerCase('de')]) {
      const re = new RegExp(name, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(t))) hits.push({ at: m.index, key: a.key });
    }
  }
  hits.sort((x, y) => x.at - y.at);
  const out: AbilityKey[] = [];
  for (const h of hits) if (!out.includes(h.key)) out.push(h.key);
  return out;
}

/** Besteht der Text nur aus Attributsnamen (mit „and/or“, „und/oder“, „score“, „-wert“)? */
export function onlyAbilityNames(text: string): boolean {
  let t = text.toLocaleLowerCase('de');
  for (const a of ABILITIES) for (const name of [ABILITY_EN[a.key], a.label.toLocaleLowerCase('de')]) t = t.split(name).join(' ');
  t = t.replace(/\b(?:and|or|either|und|oder|entweder|scores?|werte?|s?werte?|s|your|deine[nmrs]?|dein)\b/g, ' ').replace(/[\s,/-]+/g, '');
  return t === '' && abilitiesIn(text).length > 0;
}

const SKILL_EN: Record<string, string> = {
  acrobatics: 'acrobatics', 'animal handling': 'animal-handling', arcana: 'arcana', athletics: 'athletics', deception: 'deception',
  history: 'history', insight: 'insight', intimidation: 'intimidation', investigation: 'investigation', medicine: 'medicine',
  nature: 'nature', perception: 'perception', performance: 'performance', persuasion: 'persuasion', religion: 'religion',
  'sleight of hand': 'sleight-of-hand', stealth: 'stealth', survival: 'survival',
};
const SKILL_BY_NAME = new Map<string, string>([...Object.entries(SKILL_EN), ...SKILLS.map((s) => [nameKey(s.name), s.key] as [string, string])]);

/** Fertigkeit aus englischem oder deutschem Namen. */
export const skillOf = (raw: string): string | null =>
  SKILL_BY_NAME.get(nameKey(raw.replace(/^(?:the|der|die|den)\s+/i, '').replace(/\s+(?:skills?|fertigkeit(?:en)?)$/i, ''))) ?? null;

/** Alle Fertigkeiten, die im Text genannt sind (Reihenfolge des Textes). */
export function skillsIn(text: string): string[] {
  const t = ` ${text.toLocaleLowerCase('de')} `;
  const hits: { at: number; key: string }[] = [];
  for (const [name, key] of SKILL_BY_NAME) {
    const re = new RegExp(String.raw`(?<![\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\p{L}])`, 'gu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) hits.push({ at: m.index, key });
  }
  hits.sort((a, b) => a.at - b.at);
  const out: string[] = [];
  for (const h of hits) if (!out.includes(h.key)) out.push(h.key);
  return out;
}

const DAMAGE_EN: Record<string, DamageType> = {
  acid: 'acid', bludgeoning: 'bludgeoning', cold: 'cold', fire: 'fire', force: 'force', lightning: 'lightning', necrotic: 'necrotic',
  piercing: 'piercing', poison: 'poison', psychic: 'psychic', radiant: 'radiant', slashing: 'slashing', thunder: 'thunder',
};
const DAMAGE_DE: [string, DamageType][] = [
  ['säure', 'acid'], ['wucht', 'bludgeoning'], ['kälte', 'cold'], ['feuer', 'fire'], ['energie', 'force'], ['blitz', 'lightning'],
  ['nekrot', 'necrotic'], ['stich', 'piercing'], ['gift', 'poison'], ['psych', 'psychic'], ['gleißend', 'radiant'], ['hieb', 'slashing'],
  ['schall', 'thunder'], ['donner', 'thunder'],
];

/** Schadensarten in einem Stück Text (englische Wörter oder deutsche Stämme). */
export function damageIn(text: string, lang: PasteLang): DamageType[] {
  const t = text.toLocaleLowerCase('de');
  const out: DamageType[] = [];
  if (lang === 'en') {
    for (const w of t.split(/[^a-z]+/)) {
      const d = DAMAGE_EN[w];
      if (d && !out.includes(d)) out.push(d);
    }
  } else {
    for (const w of t.split(/[^a-zäöüß]+/)) {
      const hit = DAMAGE_DE.find(([stem]) => w.startsWith(stem));
      if (hit && !out.includes(hit[1])) out.push(hit[1]);
    }
  }
  void DAMAGE_TYPES;
  return out;
}

const LANGUAGE_EN: Record<string, string> = {
  common: 'common', 'common sign language': 'common-sign', draconic: 'draconic', dwarvish: 'dwarvish', elvish: 'elvish', giant: 'giant',
  gnomish: 'gnomish', goblin: 'goblin', halfling: 'halfling', orc: 'orc', abyssal: 'abyssal', celestial: 'celestial',
  'deep speech': 'deep-speech', druidic: 'druidic', infernal: 'infernal', primordial: 'primordial', sylvan: 'sylvan',
  'thieves cant': 'thieves-cant', undercommon: 'undercommon',
};
const LANGUAGE_BY_NAME = new Map<string, string>([
  ...Object.entries(LANGUAGE_EN),
  ...LANGUAGES.map((l) => [nameKey(l.label), l.key] as [string, string]),
  ['diebessprache', 'thieves-cant'],
]);

/** Sprache aus Namen; Unbekanntes bleibt wie geschrieben (eigene Sprache „Elarisch“). */
export const languageOf = (raw: string): string => {
  const clean = raw.replace(/^(?:the|die|der|das)\s+/i, '').trim();
  return LANGUAGE_BY_NAME.get(nameKey(clean)) ?? clean;
};

const TOOL_BY_NAME = new Map<string, string>([
  ...TOOLS.map((t) => [nameKey(t.label), t.key] as [string, string]),
  ...TOOLS.map((t) => [t.key.replace(/-/g, ' '), t.key] as [string, string]),
]);

/** Werkzeug aus englischem („Tinker's Tools“) oder deutschem Namen; Unbekanntes wie geschrieben. */
export function toolOf(raw: string): { id: string; known: boolean } {
  const clean = raw
    .replace(/\s*,?\s*(?:if you don['’\uFFFD]?t already have (?:it|them|proficiency(?: with (?:it|them))?)|if you (?:already )?lack (?:it|them)|(?:falls|wenn) du (?:darin |damit )?(?:noch )?(?:nicht|keine Übung)\b.*)$/i, '')
    // Satzreste: „this Gaming Set“, „the Poisoner's Kit“, „dieses Spielset“ – der Name steht dahinter.
    .replace(/^(?:one type of|one kind of|this|that|these|those|such|the|a|an|dieses|diese[nmr]?|eine?n?|die|das|den|der)\s+/i, '')
    .trim();
  const k = nameKey(clean).replace(/-/g, ' ');
  const hit = TOOL_BY_NAME.get(k);
  return hit ? { id: hit, known: true } : { id: clean, known: false };
}

/** „A, B, and C“ / „A, B oder C“ → [A, B, C]; Kommas in Klammern zählen nicht. */
export function splitList(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '„') depth++;
    if (ch === ')' || ch === '“') depth = Math.max(0, depth - 1);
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

const SIZE_WORDS: [RegExp, SizeKey][] = [
  [/(?<![\p{L}])(?:tiny|winzig)(?![\p{L}])/iu, 'tiny'],
  [/(?<![\p{L}])(?:small|klein)(?![\p{L}])/iu, 'small'],
  [/(?<![\p{L}])(?:medium|mittelgroß|mittelgross)(?![\p{L}])/iu, 'medium'],
  [/(?<![\p{L}])(?:large|groß|gross)(?![\p{L}])/iu, 'large'],
  [/(?<![\p{L}])(?:huge|riesig)(?![\p{L}])/iu, 'huge'],
  [/(?<![\p{L}])(?:gargantuan|gigantisch)(?![\p{L}])/iu, 'gargantuan'],
];

/** Größen in Reihenfolge des Textes (Klammern wie „(etwa 90–120 cm)“ zählen nicht). */
export function sizesIn(text: string): SizeKey[] {
  const t = text.replace(/\([^)]*\)/g, ' ');
  const hits: { at: number; key: SizeKey }[] = [];
  for (const [re, key] of SIZE_WORDS) {
    const m = re.exec(t);
    if (m) hits.push({ at: m.index, key });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.key);
}

// ---------------------------------------------------------------- Kopfzeilen

/** „**Casting Time:** Action“ → {label, value}. Ohne Fettdruck nur, wenn das Etikett bekannt ist. */
export function headerOf(b: PasteBlock, known?: ReadonlySet<string>): { label: string; value: string } | null {
  if (b.type !== 'p' || !b.c.length) return null;
  const first = b.c[0];
  if (first?.b && /:\s*$/.test(first.text)) {
    const label = first.text.replace(/:\s*$/, '').trim();
    return label ? { label, value: inlineText(b.c.slice(1)) } : null;
  }
  // „Fett:“ über mehrere Stücke (fett + fett-kursiv) oder ohne Fett mit bekanntem Etikett.
  const plain = inlineText(b.c);
  const m = /^([^:]{2,40}):\s*(.*)$/.exec(plain);
  if (m?.[1] && known?.has(nameKey(m[1]))) return { label: m[1].trim(), value: (m[2] ?? '').trim() };
  return null;
}

type LabelSet = Partial<Record<PasteValueKey | 'feat', readonly string[]>>;

const SPELL_LABELS: LabelSet = {
  'casting-time': ['casting time', 'zeitaufwand', 'zeitaufwand zum wirken', 'wirkungszeit'],
  range: ['range', 'reichweite'],
  components: ['components', 'komponenten'],
  duration: ['duration', 'wirkungsdauer', 'dauer'],
};
const ITEM_LABELS: LabelSet = { weight: ['weight', 'gewicht'], price: ['cost', 'price', 'preis', 'kosten'] };
const SPECIES_LABELS: LabelSet = {
  'creature-type': ['creature type', 'kreaturtyp', 'kreaturentyp', 'typ'],
  size: ['size', 'größe'],
  speed: ['speed', 'bewegungsrate', 'geschwindigkeit'],
};
const BACKGROUND_LABELS: LabelSet = {
  'ability-scores': ['ability scores', 'attributswerte', 'attribute'],
  feat: ['feat', 'talent'],
  'background-skills': ['skill proficiencies', 'skill proficiency', 'fertigkeitsübungen', 'fertigkeiten', 'fertigkeitskompetenzen', 'geübte fertigkeiten'],
  tools: ['tool proficiency', 'tool proficiencies', 'werkzeugübung', 'werkzeugübungen', 'werkzeug', 'werkzeugkompetenz'],
  'starting-equipment': ['equipment', 'starting equipment', 'ausrüstung', 'startausrüstung'],
};
const CLASS_LABELS: LabelSet = {
  'primary-ability': ['primary ability', 'hauptattribut', 'primärattribut', 'hauptattribute'],
  'hit-die': ['hit point die', 'hit die', 'hit dice', 'trefferpunktwürfel', 'trefferpunktewürfel', 'trefferwürfel'],
  saves: ['saving throw proficiencies', 'saving throws', 'saving throw proficiency', 'rettungswurfübungen', 'rettungswürfe', 'übung in rettungswürfen', 'geübte rettungswürfe'],
  'class-skills': ['skill proficiencies', 'skills', 'fertigkeitsübungen', 'fertigkeiten', 'geübte fertigkeiten'],
  weapons: ['weapon proficiencies', 'weapons', 'waffenübungen', 'waffen', 'waffenübung', 'geübte waffen'],
  'armor-training': ['armor training', 'armor', 'rüstungsausbildung', 'rüstungsausbildungen', 'rüstungsübung', 'rüstungsübungen', 'rüstungstraining', 'rüstung', 'umgang mit rüstungen', 'rüstungen'],
  tools: ['tool proficiencies', 'tools', 'werkzeugübungen', 'werkzeug', 'werkzeuge'],
  'starting-equipment': ['starting equipment', 'equipment', 'startausrüstung', 'anfangsausrüstung', 'ausrüstung'],
  'spellcasting-ability': ['spellcasting ability', 'zauberattribut', 'zauberwirken-attribut'],
};

const labelKeys = (set: LabelSet): Set<string> => new Set(Object.values(set).flatMap((l) => [...(l ?? [])]));

function keyForLabel(set: LabelSet, label: string): PasteValueKey | 'feat' | null {
  const k = nameKey(label);
  for (const [key, names] of Object.entries(set) as [PasteValueKey | 'feat', readonly string[]][]) if (names.includes(k)) return key;
  return null;
}

interface Header {
  index: number;
  key: PasteValueKey | 'feat';
  label: string;
  value: string;
  /**
   * Darf der Baustein aus dem Text fallen (der Wert steht dann in der Seitenleiste)? Ja für einen Absatz „Etikett:
   * Wert“ und für eine Tabelle, deren Zeilen ALLE ein erkanntes Etikett haben (zwei Spalten, ohne Beschriftung).
   * Sonst bleibt die Tabelle im Text – nichts, was nicht erkannt ist, geht verloren.
   */
  whole: boolean;
}

const CORE_TRAITS = /^core\s+.+\s+traits$|^grundmerkmale\b/iu;

/** Kopfzeilen eines Eintrags (Absätze „Etikett: Wert“) und zweispaltige Tabellen „Core … Traits“. */
function headersIn(blocks: readonly PasteBlock[], set: LabelSet): Header[] {
  const known = labelKeys(set);
  const out: Header[] = [];
  blocks.forEach((b, index) => {
    const h = headerOf(b, known);
    if (h) {
      const key = keyForLabel(set, h.label);
      if (key && !out.some((o) => o.key === key)) out.push({ index, key, label: h.label, value: h.value, whole: true });
      return;
    }
    if (b.type === 'table') {
      const filled = (r: readonly PasteInline[][]): number => r.filter((c) => inlineText(c) !== '').length;
      const keyOf = (r: readonly PasteInline[][]): PasteValueKey | 'feat' | null => keyForLabel(set, inlineText(r[0] ?? []));
      const twoCol = (r: readonly PasteInline[][]): boolean => r.length >= 2 && filled(r) <= 2;
      // Kopfzeile nur als Wertzeile, wenn die ganze Tabelle aus Etiketten besteht („Cost | Seed“ über einer Würfeltabelle ist keine).
      // Beschriftung „Core Fighter Traits“ / „Grundmerkmale …“ (D&D Beyond: H2 in der Beschriftung) ist der Klassenkopf selbst.
      const coreCaption = b.caption !== undefined && CORE_TRAITS.test(b.caption.trim());
      const whole = (!b.caption || coreCaption) && b.rows.length > 0 && b.rows.every((r) => twoCol(r) && keyOf(r) !== null)
        && (b.head === null || (twoCol(b.head) && keyOf(b.head) !== null));
      const rows = whole && b.head ? [b.head, ...b.rows] : b.rows;
      for (const r of rows) {
        if (!twoCol(r)) continue;
        const key = keyOf(r);
        if (!key || out.some((o) => o.key === key)) continue;
        const label = inlineText(r[0] ?? []);
        const value = r.slice(1).map((c) => inlineText(c)).filter(Boolean).join(' ');
        out.push({ index, key, label, value, whole });
      }
    }
  });
  return out;
}

/** Indizes der Bausteine, die als Kopfzeilen ganz in der Seitenleiste stehen (siehe `Header.whole`). */
function consumedBy(hs: readonly Header[]): number[] {
  const partial = new Set(hs.filter((h) => !h.whole).map((h) => h.index));
  return [...new Set(hs.filter((h) => h.whole && !partial.has(h.index)).map((h) => h.index))].sort((x, y) => x - y);
}

// ---------------------------------------------------------------- Nutzungen und Aktionsart

/**
 * Nutzungen aus einem Satz: „once per Long Rest“ → {count: 1, rest: 'long'}; „a number of times equal to your
 * Proficiency Bonus … Long Rest“ → {count: {pb: true}, rest: 'long'}; „equal to your Wisdom modifier (minimum of
 * once)“ → {count: {ability: 'wis'}}; „Short or Long Rest“ → rest 'short'; „einmal pro Langer Rast“, „Anzahl gleich
 * deinem Übungsbonus“, „Kurze oder Lange Rast“ ebenso. null = kein Muster. `duration`: der Satz nennt nur „… bis zur
 * nächsten Rast“ – das ist fast immer die Wirkungsdauer; Merkmale (partRule) zählen das nicht als Nutzung.
 */
export function parseUses(sentence: string, lang: PasteLang): { count: UsesCount; rest: RestKind; sure: Confidence; quote: string; duration?: true; was?: UsesCount } | null {
  const s = sentence.replace(/\s+/g, ' ').trim();
  const t = s.toLocaleLowerCase('de');
  const quote = quoteOf(s);
  // Rast
  let rest: RestKind | null = null;
  let loose = false;
  if (lang === 'en' || /\brest\b/.test(t)) {
    if (/\bshort (?:or|and) long rests?\b|\bshort rests?\b/.test(t)) rest = 'short';
    else if (/\blong rests?\b/.test(t)) rest = 'long';
    else if (/\b(?:next )?dawn\b|\bper day\b|\beach day\b|\bdaily\b|\bonce a day\b/.test(t)) {
      rest = 'long';
      loose = true;
    }
  }
  if (rest === null) {
    if (/kurze[nrm]? (?:oder|und) lange[nrm]? rast|kurze[nrm]? rast/.test(t)) rest = 'short';
    else if (/lange[nrm]? rast/.test(t)) rest = 'long';
    else if (/morgengrauen|sonnenaufgang|\bpro tag\b|\bje tag\b|\bjeden tag\b|\btäglich\b|\bam tag\b/.test(t)) {
      rest = 'long';
      loose = true;
    }
  }
  if (rest === null) return null;
  // Anzahl
  let count: UsesCount | null = null;
  let vague = false;
  // Der Ausdruck, der die Anzahl nennt; Vielfaches und Zuschlag gelten nur, wenn sie direkt an ihm stehen („zweimal dein
  // Übungsbonus“, „1 + Weisheitsmodifikator“) – nicht die eines anderen Satzteils („half your Speed“).
  const exprs = countExprs(t);
  const exact = exprs.find((e) => e.exact && !e.joined);
  const ability = exprs.find((e) => 'ability' in e.of && !e.measure);
  if (exact) count = exact.of;
  else if (/proficiency bonus/.test(t) && /(number of times|times equal|equal to your proficiency bonus|uses? equal)/.test(t) && exprs.some((e) => 'pb' in e.of && !e.measure)) count = { pb: true };
  else if (/übungsbonus/.test(t) && /(so oft|anzahl|häufigkeit|entspricht|gleich|in höhe)/.test(t) && exprs.some((e) => 'pb' in e.of && !e.measure)) count = { pb: true };
  else if (ability && /(number of times|equal to|so oft|anzahl|häufigkeit|entspricht|gleich|in höhe|minimum of once|mindestens einmal)/.test(t)) count = ability.of;
  const plain = count;
  // „a number of these dice equal to twice your Proficiency Bonus“: nur mit Vielfachem oder Zuschlag als Anzahl gelesen.
  const scaled = count === null ? exprs.find((e) => e.by && e.dice && !e.measure) : (exact ?? exprOf(exprs, count, t));
  if (count === null && scaled) count = scaled.of;
  if (count !== null && scaled) {
    if (scaled.by) count = { ...scaled.of, ...scaled.by };
    // Zwei Werte zusammen oder aufgerundet kann der Baustein nicht rechnen.
    vague = scaled.joined || (scaled.by?.times === 0.5 && /round(?:ed)? up|aufgerundet/.test(t));
  }
  if (count === null) {
    const n = /\b(once|twice|three times|four times|five times|(\d+) times)\b(?! your\b)/.exec(t) ?? /\b(einmal|zweimal|dreimal|viermal|fünfmal|(\d+)[- ]?mal)\b(?! (?:dein|den |dem ))/.exec(t);
    if (n?.[2]) count = Number(n[2]);
    else if (n?.[1]) count = parseNumberWord(n[1].replace(/ times$/, '')) ?? 1;
  }
  if (count === null) {
    // „can't use it again until …“ / „erst (wieder) nach … erneut“ → einmal.
    if (/(can[’']?t|cannot|can not) (?:use|do|be used|activate|cast)[^.]*?(?:again )?until/.test(t) || /\bonce used\b/.test(t)) count = 1;
    // „… must finish a Long Rest before you can cast it … again“ / „musst eine Lange Rast beenden, bevor du ihn erneut … wirken kannst“
    else if (/\bmust finish an? (?:short or long|long|short) rest before you can (?:cast|use|do) (?:it|that spell|this|them)\b[^.]*?\bagain\b/.test(t)) count = 1;
    else if (/\bmusst (?:eine|zuerst eine) (?:kurze oder lange|lange|kurze) rast beenden,? bevor du[^.]*?(?:erneut|wieder)/.test(t)) count = 1;
    else if (/erst (?:wieder )?nach (?:einer|einem)|erst nach beginn|nicht (?:erneut|wieder)[^.]*bis du|bis du[^.]*(?:beendest|abschließt)[^.]*nicht (?:erneut|wieder)|erneut verwenden|wieder verwenden|erneut nutzen|wieder nutzen|wieder einsetzen|erneut einsetzen/.test(t)) count = 1;
    else if (/regain (?:all )?(?:expended|of )?(?:uses|use)|expended uses|verbrauchten? anwendungen|anwendungen zurück/.test(t)) {
      // „Du erhältst alle Anwendungen nach einer Langen Rast zurück“ ohne Zahl: Rast sicher, Anzahl offen.
      return null;
    } else if (/\buntil (?:you finish|the next)\b|\bbis du (?:eine|deine)[^.]*rast beendest|\bbis zum nächsten (?:morgengrauen|sonnenaufgang)/.test(t)) {
      // Nur „… bis zur Rast“: vermutlich einmal – unsicher.
      return { count: 1, rest, sure: 'unsure', quote, duration: true };
    }
  }
  if (count === null) return null;
  const was: UsesCount | null = !scaled?.by || (scaled.word === null && plain === null) ? null : plain ?? scaled.word;
  return { count, rest, sure: loose || vague ? 'unsure' : 'sure', quote, ...(was !== null && was !== count ? { was } : {}) };
}

/** Vielfache vor einem Wert: [Wort, Faktor, was frühere Fassungen als Anzahl lasen]. */
const TIMES: readonly [RegExp, number, number | null][] = [
  [/^(?:twice|two times|double|zweimal|doppelte|zweifache)/, 2, 2],
  [/^(?:three times|triple|dreimal|dreifache)/, 3, 3],
  [/^four times/, 4, 4],
  [/^five times/, 5, 5],
  [/^(?:half|halbe|hälfte)/, 0.5, null],
];

/** Übungsbonus oder Attributsmodifikator im Satz, mit dem, was direkt daran steht. */
interface CountExpr {
  of: { pb: true } | { ability: AbilityKey };
  at: number;
  /** Vielfaches und Zuschlag direkt am Wert. */
  by: CountScale | null;
  /** Vielfaches, wie frühere Fassungen es als Anzahl lasen. */
  word: number | null;
  /** „a number of times equal to …“, „so oft …, wie …“: sicher die Anzahl. */
  exact: boolean;
  /** „a number of these dice equal to …“, „Die Anzahl entspricht …“. */
  dice: boolean;
  /** „damage equal to …“, „Trefferpunkte in Höhe …“: eine andere Größe, nie die Anzahl. */
  measure: boolean;
  /** Mit einem zweiten Wert zusammengezählt („Proficiency Bonus plus your Wisdom modifier“). */
  joined: boolean;
}

const COUNT_STAT = String.raw`(?:proficiency bonus|(?:strength|dexterity|constitution|intelligence|wisdom|charisma) modifier|übungsbonus|(?:stärke|geschicklichkeits?|konstitutions?|intelligenz|weisheits?|charisma)[-\s]?modifikator)`;
const COUNT_NUM = String.raw`(\d+|one|two|three|four|five|eins?|zwei|drei|vier|fünf)`;
const COUNT_TIMES = String.raw`((?:two|three|four|five) times|twice|double|triple|half|zweimal|dreimal|(?:doppelte|zweifache|dreifache|halbe)[nmrs]?|hälfte)`;
const YOUR = String.raw`(?:(?:your|the|dein(?:e[nmrs]?)?|de[rmns]|das|die) )`;
const COUNT_EXPR = new RegExp(String.raw`(?<![\p{L}\d.,+-])(?:${COUNT_NUM} (?:plus|\+) )?${YOUR}?(?:${COUNT_TIMES} (?:of )?)?${YOUR}?(${COUNT_STAT})s?(?![\p{L}])(?: ?(?:plus|\+) ?${COUNT_NUM}(?![\p{L}\d]))?`, 'gu');
const EXACT_BEFORE = /\b(?:number of times|times|uses?)(?: is| that is)? (?:equal to|equals?) $|\bso oft\b[^.;]*?,? wie (?:es )?$|\b(?:häufigkeit|anzahl)(?: der (?:anwendungen|nutzungen|einsätze))? (?:entspricht|ist gleich|gleich|in höhe(?: von)?) $/;
const DICE_BEFORE = /\bnumber of [^.;,]*?(?:equal to|equals?) $|\banzahl [^.;,]*?(?:entspricht|gleich|in höhe(?: von)?|von) $/;
const MEASURE_BEFORE = /(?:\b(?:damage|hit points?|speed|feet|distance|bonus|penalty|healing|abzug|heilung)|(?:schaden|schadens|trefferpunkten?|bewegungsrate|metern?))(?: \([^)]*\))?(?: (?:to|on|auf) [^.;,]{1,40}?)? (?:(?:is|that is|which is|ist) )?(?:equal to|equals?|of|gleich|entspricht|in höhe(?: von)?|von) $|\bnumber of [^.;,]*?\b(?:feet|creatures|targets|allies|rounds|minutes|hours)\b[^.;,]*? (?:equal to|equals?) $|\banzahl (?:von |der |an )?(?:\p{L}+ )?(?:kreaturen|zielen?|verbündeten?|runden|minuten|stunden|metern?) [^.;,]*?$/u;
const PLUS_AFTER = new RegExp(String.raw`^ ?(?:plus|and|und|\+) ?${YOUR}?(?:${COUNT_TIMES} )?${YOUR}?${COUNT_STAT}`, 'u');
const PLUS_BEFORE = new RegExp(String.raw`${COUNT_STAT}s? ?(?:plus|and|und|\+) ?$`, 'u');

/** Alle Werte des Satzes (`t` klein geschrieben), aus denen eine Anzahl werden kann. */
function countExprs(t: string): CountExpr[] {
  return [...t.matchAll(COUNT_EXPR)].flatMap((m): CountExpr[] => {
    const stat = m[3]!;
    const key = /bonus$/.test(stat) ? null : abilityOf(stat.replace(/[-\s]?(?:modifier|modifikator)$/, '').replace(/s$/, ''));
    if (!key && !/bonus$/.test(stat)) return [];
    const times = m[2] ? TIMES.find(([re]) => re.test(m[2]!)) : undefined;
    const num = m[1] ?? m[4];
    const plus = num ? parseNumberWord(num) : null;
    const before = t.slice(0, m.index);
    return [{
      of: key ? { ability: key } : { pb: true },
      at: m.index,
      by: times || plus ? { ...(times ? { times: times[1] } : {}), ...(plus ? { plus } : {}) } : null,
      word: times?.[2] ?? null,
      exact: EXACT_BEFORE.test(before),
      dice: DICE_BEFORE.test(before),
      measure: MEASURE_BEFORE.test(before),
      joined: PLUS_AFTER.test(t.slice(m.index + m[0].length)) || PLUS_BEFORE.test(before),
    }];
  });
}

/** Der Ausdruck zur gelesenen Anzahl: der erste seiner Art hinter „number of times“, „so oft“, „Anzahl“, sonst der erste. */
function exprOf(exprs: readonly CountExpr[], count: UsesCount, t: string): CountExpr | undefined {
  const same = exprs.filter((e) => !e.measure && JSON.stringify(e.of) === JSON.stringify(count));
  const cue = t.search(/number of times|times equal|uses? equal|so oft|häufigkeit|anzahl/);
  return same.find((e) => e.at > cue) ?? same[0];
}

/** Gefundene Heilwirkung eines Merkmals (parseHeal); `count`/`rest` = Größe und Rast des Vorrats, wenn genannt. */
export interface HealFound {
  heal: HealSpec;
  count?: UsesCount;
  rest?: RestKind;
  sure: Confidence;
  quote: string;
}

const MULTIPLE_DE: Record<string, number> = { doppelte: 2, zweifache: 2, dreifache: 3, vierfache: 4, fünffache: 5, sechsfache: 6, zehnfache: 10 };
const ABILITY_WORD_EN = '(strength|dexterity|constitution|intelligence|wisdom|charisma)';
const ABILITY_WORD_DE = '(stärke|geschicklichkeits?|konstitutions?|intelligenz|weisheits?|charisma)';
const abilityFrom = (w: string | undefined): AbilityKey | null => (w ? abilityOf(w.replace(/s$/, '')) : null);

/**
 * Heilwirkung aus dem ganzen Text eines Merkmals (englisch und deutsch), drei Formen:
 * - Vorrat aus Würfeln: „pool of d8s … number of dice … equals 2 plus your Ranger level … at once equals your Wisdom
 *   modifier … regains all expended dice … Long Rest“ / „Vorrat aus W8 … entspricht 2 plus deiner Waldläuferstufe …“.
 * - Vorrat an TP: „pool … equal to five times your Paladin level“ / „das Fünffache deiner Paladinstufe“, dazu „expend 5
 *   Hit Points from the pool … remove the Poisoned condition“ / „5 Trefferpunkte aus dem Vorrat … Zustand Vergiftet“.
 * - Würfeln: „regain Hit Points equal to 1d10 plus your Fighter level“ / „Trefferpunkte in Höhe von 1W10 plus deiner
 *   Kämpferstufe“ (auch „plus your Wisdom modifier“).
 * Unsicher (Hinweis), wenn die Stufe nicht die einer Klasse ist („character level“).
 */
export function parseHeal(text: string, lang: PasteLang): HealFound | null {
  const s = text.replace(/\s+/g, ' ').trim();
  const t = s.toLocaleLowerCase('de');
  void lang;
  const restOf = (re: RegExp): RestKind | undefined => {
    const m = re.exec(t);
    if (!m) return undefined;
    return /short|kurz/.test(m[0]) ? 'short' : 'long';
  };
  // 1. Vorrat aus Würfeln.
  const dicePool = /\bpool of (?:(\w+) )?d(\d{1,3})s?\b/.exec(t) ?? /\bvorrat (?:aus|von|an) (?:([a-zäöüß0-9]+) )?w(\d{1,3})\b/.exec(t);
  if (dicePool?.[2]) {
    const heal: HealSpec = { mode: 'dice', sides: Number(dicePool[2]) };
    let sure: Confidence = 'sure';
    let count: UsesCount | undefined;
    const plus = new RegExp(String.raw`(?:number of dice|dice in (?:the|your) pool|anzahl der würfel)[^.]*?(?:equals?|entspricht|gleich)\s+(\w+) (?:plus|\+) (?:your|deine[mrn]?) ([a-zäöüß]+?)(?: level|stufe)\b`).exec(t);
    const per = /(?:number of dice|dice in (?:the|your) pool|anzahl der würfel)[^.]*?(?:equals?|entspricht|gleich) (?:your|deine[mrn]?) ([a-zäöüß]+?)(?: level|stufe)\b/.exec(t);
    if (plus?.[1]) {
      const n = parseNumberWord(plus[1]);
      if (n !== null) count = { perLevel: 1, plus: n };
      if (plus[2] === 'character' || plus[2] === 'charakter') sure = 'unsure';
    } else if (per?.[1]) {
      count = { perLevel: 1 };
      if (per[1] === 'character' || per[1] === 'charakter') sure = 'unsure';
    } else if (dicePool[1]) {
      const n = parseNumberWord(dicePool[1]);
      if (n !== null) count = n;
    }
    const at = new RegExp(String.raw`(?:at once|at a time|je einsatz|auf einmal|gleichzeitig)[^.]*?(?:equals?|entspricht|gleich|in höhe)[^.]*?(?:${ABILITY_WORD_EN} modifier|${ABILITY_WORD_DE}[-\s]?modifikator)`).exec(t)
      ?? new RegExp(String.raw`(?:equals?|entspricht)[^.]*?(?:${ABILITY_WORD_EN} modifier|${ABILITY_WORD_DE}[-\s]?modifikator)[^.]*?(?:at once|at a time|je einsatz|auf einmal)`).exec(t);
    const ab = abilityFrom(at?.[1] ?? at?.[2]);
    if (ab) heal.perUse = { ability: ab };
    const rest = restOf(/regains? all (?:of )?(?:the )?expended dice[^.]*?(?:short|long) rest|(?:alle )?verbrauchten würfel[^.]*?(?:kurze|lange)[nrm]? rast|(?:kurze|lange)[nrm]? rast[^.]*?(?:alle )?verbrauchten würfel/);
    const out: HealFound = { heal, sure, quote: quoteOf(dicePool[0]) };
    if (count !== undefined) out.count = count;
    if (rest) out.rest = rest;
    return out;
  }
  // 2. Vorrat an TP („pool of healing power“, „Vorrat an Heilkraft“) mit „n × Klassenstufe“.
  const timesEn = /\bpool\b[^.]*?\b(?:equal to|equals?)\s+(\w+) times your (\w+) level\b/.exec(t) ?? /\bpool\b[^.]*?\b(\w+) times your (\w+) level\b/.exec(t);
  const timesDe = /\bvorrat\b[^.]*?\b(?:das|dem) (doppelte|zweifache|dreifache|vierfache|fünffache|sechsfache|zehnfache)n? (?:deiner|der) ([a-zäöüß]+?)stufe/.exec(t);
  const times = timesEn ? { n: parseNumberWord(timesEn[1] ?? ''), cls: timesEn[2] ?? '', q: timesEn[0] } : timesDe ? { n: MULTIPLE_DE[timesDe[1] ?? ''] ?? null, cls: timesDe[2] ?? '', q: timesDe[0] } : null;
  if (times?.n && /hit points|trefferpunkte/.test(t)) {
    const heal: HealSpec = { mode: 'points' };
    const cureEn = /\bexpend (\w+) hit points? from the pool[^.]*?\b(?:remove|end)s? the (\w+) condition/.exec(t);
    const cureDe = /\b(\w+) trefferpunkte aus dem vorrat[^.]*?\bzustand ([a-zäöüß]+)/.exec(t);
    const cure = cureEn ?? cureDe;
    const cost = cure?.[1] ? parseNumberWord(cure[1]) : null;
    const cond = cure?.[2] ? conditionOf(cure[2]) : null;
    if (cost !== null && cost >= 1 && cond) heal.cure = { conditions: [cond], cost };
    const out: HealFound = { heal, count: { perLevel: times.n }, sure: times.cls === 'character' || times.cls === 'charakter' ? 'unsure' : 'sure', quote: quoteOf(times.q) };
    const rest = restOf(/(?:replenish|regain|restore)[^.]*?(?:short|long) rest|(?:short|long) rest[^.]*?(?:replenish|regain)|(?:kurze|lange)[nrm]? rast[^.]*?aufgefüllt|aufgefüllt[^.]*?(?:kurze|lange)[nrm]? rast|nach einer (?:kurze|lange)n rast/);
    if (rest) out.rest = rest;
    return out;
  }
  // 3. Würfeln: „Hit Points equal to 1d10 plus your Fighter level“ (temporäre TP sind keine Heilung).
  const rollEn = new RegExp(String.raw`(?<!temporary )\bhit points? equal to (?:a roll of )?(\d{0,2})d(\d{1,3})(?: (?:plus|\+) your (?:(\w+) level|${ABILITY_WORD_EN} modifier))?`).exec(t);
  const rollDe = new RegExp(String.raw`(?<!temporäre |temporären )\btrefferpunkte in höhe von (\d{0,2})w(\d{1,3})(?: (?:plus|\+) (?:deine[mrn]? |dein )?(?:([a-zäöüß]+?)stufe|${ABILITY_WORD_DE}[-\s]?modifikator))?`).exec(t);
  const roll = rollEn ?? rollDe;
  if (roll?.[2] && Number(roll[2]) >= 2) {
    const heal: HealSpec = { mode: 'roll', dice: `${roll[1] ? Number(roll[1]) : 1}W${Number(roll[2])}` };
    let sure: Confidence = 'sure';
    if (roll[3]) {
      heal.bonus = { classLevel: true };
      if (roll[3] === 'character' || roll[3] === 'charakter') sure = 'unsure';
    } else if (roll[4]) {
      const ab = abilityFrom(roll[4]);
      if (ab) heal.bonus = { ability: ab };
    }
    return { heal, sure, quote: quoteOf(roll[0]) };
  }
  return null;
}

/** Zustand aus „Poisoned“ bzw. „Vergiftet“. */
function conditionOf(raw: string): ConditionKey | null {
  const k = raw.trim().toLocaleLowerCase('de');
  return CONDITION_TYPES.find((c) => c.key === k || c.label.toLocaleLowerCase('de') === k)?.key ?? null;
}

/** Leser für pasteDamage in der Sprache des Eintrags. */
const damageReaders = (lang: PasteLang): DamageReaders => ({
  damageIn: (t) => (damageIn(t, lang).length ? damageIn(t, lang) : damageIn(t, lang === 'de' ? 'en' : 'de')),
  abilitiesIn,
  conditionsIn: (t) => splitList(t).flatMap((x) => CONDITION_TYPES.find((c) => c.key === conditionOf(x))?.label ?? []),
  schoolName,
});

/** Aktionsart: „As a Bonus Action“ / „als Bonusaktion“ → 'bonus'; „Reaction“/„Reaktion“ → 'reaction'; „Magic action“/„als Aktion“ → 'action'. */
export function parseActivation(sentence: string, lang: PasteLang): { activation: Activation; sure: Confidence; quote: string } | null {
  const s = sentence.replace(/\s+/g, ' ').trim();
  const quote = quoteOf(s);
  const hits: { at: number; activation: Activation; sure: Confidence }[] = [];
  const find = (re: RegExp, activation: Activation, sure: Confidence) => {
    const m = re.exec(s);
    if (m) hits.push({ at: m.index, activation, sure });
  };
  void lang;
  // Englisch
  find(/\b(?:as|take|use|using|spend|expend) (?:a|your|one) Bonus Action\b/i, 'bonus', 'sure');
  find(/\b(?:as|take|use|using|spend|expend) (?:a|your|one) Reaction\b/i, 'reaction', 'sure');
  find(/\b(?:as|take|use|using) (?:a|an) (?:Magic |Utilize )?action\b/i, 'action', 'sure');
  // Deutsch
  find(/\bals Bonusaktion\b|\b(?:eine|deine) Bonusaktion (?:ausführen|nutzen|verwenden|einsetzen)\b/i, 'bonus', 'sure');
  find(/\bals Reaktion\b|\b(?:eine|deine) Reaktion (?:ausführen|nutzen|verwenden|einsetzen)\b/i, 'reaction', 'sure');
  find(/\bals (?:magische |Magie-)?Aktion\b|\b(?:eine|die) (?:magische |Magie-)?Aktion (?:ausführen|nutzen|verwenden)\b|\bAktion „Magie“/i, 'action', 'sure');
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const h = hits[0]!;
  return { activation: h.activation, sure: h.sure, quote };
}

// ---------------------------------------------------------------- Wirkungen aus Sätzen

interface Found {
  effect?: Effect;
  /** Folgesatz („thereafter … an additional 2“, „danach … um weitere 2“): bestätigt eine frühere Wirkung derselben Art. */
  followUp?: boolean;
  choice?: Omit<Choice, 'id'> & { idBase: string };
  label: string;
  sure: Confidence;
  quote: string;
  hint?: PasteHint;
  /** Werkzeugwahl „aus der Tabelle X“ (featHead schränkt auf deren Werkzeuge ein). */
  table?: string;
  /** Satzmuster, das frühere Fassungen nicht lasen – das Nachbessern darf es an alten Seiten ergänzen. */
  recent?: true;
  /** So schrieb eine frühere Fassung diese Wirkung (falsch) – das Nachbessern nimmt sie zurück. */
  was?: Effect;
}

const ARMOR_WORDS: [RegExp, ArmorKey][] = [
  [/\blight armor\b|\bleichte[nr]? rüstung/i, 'light'],
  [/\bmedium armor\b|\bmittelschwere[nr]? rüstung/i, 'medium'],
  [/\bheavy armor\b|(?:^|[\s,])schwere[nr]? rüstung/i, 'heavy'],
  [/\bshields?\b|\bschilde?\b|\bschilden\b/i, 'shield'],
];
function armorIn(text: string): ArmorKey[] {
  const t = text.replace(/\b(?:all|alle) (?:armor|rüstungen)\b/i, 'light armor medium armor heavy armor');
  const out: ArmorKey[] = [];
  for (const [re, key] of ARMOR_WORDS) if (re.test(t)) out.push(key);
  return out;
}
function weaponCats(text: string): WeaponCategory[] {
  const out: WeaponCategory[] = [];
  if (/\bsimple weapons?\b|\beinfache[nr]? waffen\b|\beinfachen waffen\b/i.test(text)) out.push('simple');
  if (/\bmartial weapons?\b|\bkriegswaffen\b/i.test(text)) out.push('martial');
  return out;
}

const COUNT_WORD = String.raw`(one|two|three|four|a|an|ein(?:e|er|en)?|zwei|drei|vier|\d+)`;

/** Handwerkszeuge (die ersten 17 Werkzeuge des SRD) und Familien für „… of your choice“. */
const ARTISAN_TOOLS = TOOLS.slice(0, TOOLS.findIndex((t) => t.key === 'woodcarvers-tools') + 1).map((t) => t.key);
const familyOf = (prefix: string): string[] => TOOLS.filter((t) => t.key.startsWith(prefix)).map((t) => t.key);

/** Werkzeuge der genannten Art („one kind of Musical Instrument“, „Handwerkerwerkzeug“); leer = keine Art genannt. */
export function toolFamilyOf(text: string): string[] {
  if (/spielset|gaming set/i.test(text)) return familyOf('gaming-set-');
  if (/musikinstrument|musical instrument/i.test(text)) return familyOf('musical-instrument');
  if (/artisan[’']?s[’']? tools?|handwerk(?:er|s)?(?:werk)?zeug/i.test(text)) return [...ARTISAN_TOOLS];
  return [];
}

/**
 * Werkzeugwahl aus dem Rest eines „proficiency with …“-Satzes: „three different Artisan’s Tools of your choice (from
 * the X table)“, „two Musical Instruments of your choice“, „drei verschiedenen Handwerkerwerkzeugen deiner Wahl“.
 * `table` = Name der genannten Tabelle (der Aufrufer schränkt damit auf ihre Werkzeuge ein). null = keine Wahl.
 */
function toolChoiceOf(clause: string): { count: number; only: string[]; table?: string } | null {
  const en = /^(?:the )?(one|two|three|four|five|a|an|\d+) (?:different |other |additional )?(?:kinds? of |types? of )?(Artisan['’]?s? Tools?|Musical Instruments?|Gaming Sets?|tools?)(?: or (?:Musical Instruments?|Gaming Sets?))? of your choice\b(?:[^.]*?\bfrom the (.+?) table)?/i.exec(clause.trim());
  const de = /^(einem|einer|eine[nm]?|zwei|drei|vier|fünf|\d+) (?:verschiedenen |unterschiedlichen |weiteren )?(Handwerk(?:er|s)?(?:werk)?zeug\w*|Handwerkszeug\w*|Musikinstrument\w*|Spielsets?|Werkzeug\w*)(?: deiner Wahl| nach Wahl)\b(?:[^.]*?\b(?:aus der Tabelle|der Tabelle) „?([^“.]+?)“?(?:[ ,.]|$))?/i.exec(clause.trim());
  const m = en ?? de;
  if (!m?.[1] || !m[2]) return null;
  const n = parseNumberWord(m[1].replace(/^(?:einem|einer|einen)$/i, 'eine')) ?? 1;
  const kind = m[2].toLocaleLowerCase('de');
  const only = /artisan|handwerk/.test(kind) ? ARTISAN_TOOLS : /musical|musik/.test(kind) ? familyOf('musical-instrument') : /gaming|spielset/.test(kind) ? familyOf('gaming-set') : [];
  const out: { count: number; only: string[]; table?: string } = { count: n, only };
  if (m[3]) out.table = m[3].trim();
  return out;
}

/** Resistenz eines Ziels, die übergangen wird („ignores Resistance …“, „übergeht Resistenz …“). */
const IGNORES = /\b(?:ignor\p{L}*|bypass\p{L}*|übergeh\p{L}*|umgeh\p{L}*)\b[^.;,]*$/iu;
const IGNORED_AFTER = /^[^.;,]*\b(?:ignorier\p{L}*|übergeh\p{L}*|umgeh\p{L}*)\b/iu;

/** Erster Treffer, der die eigene Resistenz meint; null = keiner (oder nur übergangene). */
function ownResistance(re: RegExp, s: string): RegExpExecArray | null {
  for (const m of s.matchAll(re)) if (!IGNORES.test(s.slice(0, m.index)) && !IGNORED_AFTER.test(s.slice(m.index + m[0].length))) return m;
  return null;
}

/** Werkzeuge, auf die sich „… and you have proficiency with them“ im selben Satz bezieht (nur bekannte Namen). */
function toolsBefore(s: string, at: number): string[] {
  const names = splitList(s.slice(0, at)).map((x) => toolOf(x.replace(/^.*?\b(?:gain|have|get|receive|erhältst|bekommst|hast)\s+(?:du\s+)?/i, '')));
  return [...new Set(names.filter((x) => x.known).map((x) => x.id))];
}

/** Was die Figur selbst trägt; sagt der Satz es nur über Verbündete, gehört es nicht auf ihren Bogen. */
const SELF_TYPES = new Set<Effect['t']>(['resist', 'conditionImmune', 'acBonus', 'acBonusUnarmored', 'speed', 'speedEqual', 'sense', 'senseAdd', 'saveBonus', 'saveBonusAbility', 'checkBonus', 'advantage', 'initiative', 'prof']);
const ALLIES_SUBJECT = /^(?:[^,.]*,\s+)?(?:(?:each|every|any|all|your|an|one|other|chosen|friendly|jede[rs]?|alle|deine|ein|andere|befreundete)\s+)*(?:ally|allies|companions?|friendly creatures?|verbündete[rn]?|gefährten?|befreundete kreaturen?)(?![\p{L}])/iu;
/** Meint der Satz nur Verbündete („Allies within 10 feet of you have …“), nicht auch die Figur selbst? */
const forAllies = (s: string): boolean => ALLIES_SUBJECT.test(s) && !/(?<!\b(?:of|to|near|with) )\byou (?:and|also|gain|have|get)\b|\band you\b|(?<![\p{L}])(?:du und|und du|(?:erhältst|hast|bekommst) (?:auch )?du)(?![\p{L}])/iu.test(s);

/** Alle erkannten Wirkungen eines Satzes (Reihenfolge des Textes; Nutzungen und Aktionsart macht der Aufrufer). */
function effectsOfSentence(s: string, lang: PasteLang, next?: string): Found[] {
  const all = readSentence(s, lang, next);
  return forAllies(s) ? all.filter((f) => !f.effect || !SELF_TYPES.has(f.effect.t)) : all;
}

function readSentence(s: string, lang: PasteLang, next?: string): Found[] {
  const out: Found[] = [];
  const quote = quoteOf(s);
  const t = s.toLocaleLowerCase('de');
  const add = (f: Omit<Found, 'quote'>) => out.push({ ...f, quote });

  // Übung in Fertigkeiten
  // Werkzeug zur Wahl und zwei Fertigkeiten aus einer Liste im selben Satz („proficiency with one type of Artisan’s Tools …
  // and in two of the following skills …: A, B“).
  const andIn = /\bproficiency with [^.]*?\band in ((?:one|two|three|four) of the following skills(?: of your choice)?\s*:\s*[^.]+)/i.exec(s);
  const profEn = /\bproficiency in (?:the )?(.+?)(?: skills?)?(?:[.;]|,? and you\b|$)/i.exec(s);
  const profDe = /(?<![\p{L}])Übung in (?:der Fertigkeit |den Fertigkeiten |einer der Fertigkeiten )?(.+?)(?:[.;]|,? und du\b|$)/iu.exec(s);
  const geuebt = /\bbist (?:du )?in (?:der Fertigkeit |den Fertigkeiten |einer der Fertigkeiten |einer Fertigkeit |zwei Fertigkeiten )?(.+?) geübt/i.exec(s);
  const skillClause = profEn?.[1] ?? andIn?.[1] ?? profDe?.[1] ?? geuebt?.[1] ?? null;
  if (skillClause !== null && /saving throws?|rettungswürf/i.test(skillClause)) {
    const abil = abilitiesIn(skillClause);
    if (abil.length) add({ effect: { t: 'prof', what: 'save', ids: abil }, label: 'Übung (Rettungswurf)', sure: 'sure' });
  } else if (skillClause !== null) {
    const choose = /(?:of your choice|choose|deiner wahl|wähle|einer der|one of the following|einer fertigkeit|zwei fertigkeiten|(?:two|three|four|zwei|drei|vier) (?:of the|der) (?:following|folgenden))/i.test(s) ? true : false;
    const skills = skillsIn(skillClause);
    if (choose) {
      const n = new RegExp(String.raw`\b${COUNT_WORD}\b(?: (?:skills?|of the following skills|fertigkeit(?:en)?|der (?:folgenden )?fertigkeiten))`, 'i').exec(s)
        ?? /\bin (einer|zwei|drei) (?:der )?fertigkeit/i.exec(s);
      const count = n?.[1] ? parseNumberWord(n[1]) ?? 1 : 1;
      const from: Choice['from'] = skills.length ? { from: 'skills', only: skills } : { from: 'skills' };
      if (/skill|fertigkeit|geübt/i.test(s)) add({ choice: { idBase: 'skills', label: lang === 'de' ? 'Fertigkeiten' : 'Fertigkeiten', count, from }, label: 'Fertigkeitenwahl', sure: skills.length || /deiner wahl|of your choice/i.test(s) ? 'sure' : 'unsure' });
    } else if (skills.length) {
      add({ effect: { t: 'prof', what: 'skill', ids: skills }, label: 'Übung (Fertigkeit)', sure: 'sure' });
    }
  }
  // „Übung im Umgang mit drei Fertigkeiten deiner Wahl“ / „proficiency in three skills of your choice“
  const anySkills = new RegExp(String.raw`(?:Übung (?:im Umgang mit|in)|proficiency in) ${COUNT_WORD} (?:weitere[nr]? |additional |other )?(?:Fertigkeit(?:en)?|skills?) (?:deiner Wahl|of your choice)`, 'i').exec(s);
  if (anySkills?.[1] && !out.some((f) => f.choice?.idBase === 'skills')) {
    add({ choice: { idBase: 'skills', label: 'Fertigkeiten', count: parseNumberWord(anySkills[1]) ?? 1, from: { from: 'skills' } }, label: 'Fertigkeitenwahl', sure: 'sure' });
  }
  // Übung mit Werkzeug, Rüstung, Waffen
  const withEn = /\b(?:proficiency|training) with (.+?)(?:[.;]|,? and you\b|$)/i.exec(s);
  const withDe = /(?<![\p{L}])(?:Übung (?:im Umgang )?mit|Umgang mit) (.+?)(?:[.;]|,? und du\b|$)/iu.exec(s);
  const gains = /\b(?:gain|gains|have|has|learn|erhältst|hast|bekommst|erlernst|erlangst|beherrschst)\b/i.test(s);
  const rawWith = (withEn?.[1] ?? withDe?.[1] ?? null)?.replace(/\s+and in (?:one|two|three|four) of the following skills\b.*$/i, '') ?? null;
  const withClause = gains && !anySkills && rawWith !== null && !/\b(?:nutzt|verwendest|einsetzt|uses?|fertigkeit(?:en)?|skills?)\b/i.test(rawWith) ? rawWith : null;
  if (withClause !== null) {
    const armor = armorIn(withClause);
    const weapons = weaponCats(withClause);
    if (armor.length) add({ effect: { t: 'prof', what: 'armor', ids: armor }, label: 'Übung (Rüstung)', sure: 'sure' });
    if (weapons.length) add({ effect: { t: 'prof', what: 'weapon', ids: weapons }, label: 'Übung (Waffen)', sure: 'sure' });
    const toolPick = !armor.length && !weapons.length ? toolChoiceOf(withClause) : null;
    if (toolPick && toolPick.only.length > 0 && toolPick.only.length < toolPick.count) {
      // Nur eine allgemeine Kennung (Musikinstrument): Übung darin statt einer Wahl, die nie voll würde.
      add({ effect: { t: 'prof', what: 'tool', ids: toolPick.only }, label: 'Übung (Werkzeug)', sure: 'unsure', hint: { code: 'field-unsure', text: `Werkzeugwahl („${toolPick.count} deiner Wahl“) als allgemeine Übung eingetragen – bitte prüfen.` } });
    } else if (toolPick) add({ choice: { idBase: 'tools', label: 'Werkzeuge', count: toolPick.count, from: toolPick.only.length ? { from: 'tools', only: toolPick.only } : { from: 'tools' } }, label: 'Werkzeugwahl', sure: 'sure', ...(toolPick.table ? { table: toolPick.table } : {}) });
    else if (!armor.length && !weapons.length) {
      const tools = splitList(withClause).map(toolOf);
      const toolish = (x: string) => /tools?|kit|supplies|utensils|instrument|set\b|werkzeug|ausrüstung|utensilien|zubehör|spielset/i.test(x);
      // Ein bloßes „tools“ (aus „those tools“) ist kein Werkzeug, sondern ein Rückbezug.
      const ids = tools.filter((x) => x.known || (toolish(x.id) && !/^(?:tools?|kits?|sets?|instruments?|werkzeuge?)$/i.test(x.id))).map((x) => x.id);
      if (ids.length) add({ effect: { t: 'prof', what: 'tool', ids }, label: 'Übung (Werkzeug)', sure: tools.every((x) => x.known) ? 'sure' : 'unsure' });
    }
  }
  const withThem = /\b(?:have|gain) proficiency with (?:them|both|it)\b|\b(?:hast|bist) (?:du )?(?:mit ihnen|damit|mit beiden) (?:geübt|Übung)\b/i.exec(s);
  if (withThem) {
    const ids = toolsBefore(s, withThem.index);
    if (ids.length) add({ effect: { t: 'prof', what: 'tool', ids }, label: 'Übung (Werkzeug)', sure: 'sure', recent: true });
  }
  // „You gain Expertise with X and Y“ (Werkzeuge): Übung, dazu ein Hinweis – Expertise kennt der Baustein nur für Fertigkeiten.
  const toolExp = /\b(?:have|gain) Expertise with ([^.;]+?)(?:,? and you[’']?\w*\b.*)?$/i.exec(s.replace(/[.]$/, ''));
  if (toolExp?.[1]) {
    const tools = splitList(toolExp[1]).map(toolOf);
    if (tools.length && tools.every((x) => x.known)) {
      add({ effect: { t: 'prof', what: 'tool', ids: tools.map((x) => x.id) }, label: 'Übung (Werkzeug)', sure: 'sure', recent: true });
      add({ effect: { t: 'note', text: `Expertise (doppelter Übungsbonus) mit: ${tools.map((x) => TOOLS.find((y) => y.key === x.id)?.label ?? x.id).join(', ')}.` }, label: 'Expertise (Hinweis)', sure: 'sure', recent: true });
    }
  }
  // Sprachen: mit „speak, read, and write“ / „sprechen, lesen und schreiben“ auch eigene Sprachen, sonst nur bekannte.
  const explicitEn = /\bspeak, read,? and write (?:the )?([A-Z][\w'’ -]*?(?:,? (?:and|or) [A-Z][\w'’-]*)?)(?=[.;,]| languages?\b|$)/.exec(s);
  const explicitDe = /(?:^|\s)([A-ZÄÖÜ][\wäöüß-]+(?:,? (?:und|oder) [A-ZÄÖÜ][\wäöüß-]+)?) (?:sprechen, lesen und schreiben|lesen, sprechen und schreiben)/.exec(s);
  const looseLang = /\b(?:learn|know|speak|understand)s? (?:the )?([A-Z][\w'’ -]*?(?:,? (?:and|or) [A-Z][\w'’-]*)?)(?=[.;,]| languages?\b|$)/.exec(s)
    ?? /\b(?:beherrschst|sprichst|verstehst|lernst) (?:auch )?(?:die |das )?([A-ZÄÖÜ][\wäöüß-]+(?:,? (?:und|oder) (?:die |das )?[A-ZÄÖÜ][\wäöüß-]+)?)/.exec(s);
  const explicit = explicitEn ?? explicitDe;
  const langClause = explicit?.[1] ?? looseLang?.[1] ?? null;
  if (langClause !== null) {
    const names = splitList(langClause).map((n) => n.replace(/^(?:the|die|der|das)\s+/i, '')).filter((n) => !/^(?:one|another|a|eine|einer|andere)\b/i.test(n));
    const known = names.filter((n) => LANGUAGE_BY_NAME.has(nameKey(n)));
    const ids = (explicit ? names : known).map(languageOf).filter((x) => x !== '');
    if (ids.length) add({ effect: { t: 'prof', what: 'language', ids }, label: 'Sprache', sure: known.length === names.length ? 'sure' : 'unsure' });
  }
  const langChoice = /\b(one|two|three|another|eine[rn]?|zwei|drei) (?:other |additional |andere[nr]? |weitere[nr]? )?(?:languages?|Sprachen?) (?:of your choice|deiner Wahl)/i.exec(s);
  if (langChoice?.[1]) {
    const count = /^another$/i.test(langChoice[1]) ? 1 : parseNumberWord(langChoice[1]) ?? 1;
    add({ choice: { idBase: 'languages', label: 'Sprache', count, from: { from: 'languages' } }, label: 'Sprachenwahl', sure: 'sure' });
  }

  // Resistenz „gegen alle Schadensarten außer A und B“ = alle 13 Arten ohne die genannten.
  const except = /\bResistance to all damage(?: types)? except (.+?)(?: damage)?(?=[.;]|$)/i.exec(s)
    ?? /\bResistenz gegen alle Schadensarten (?:außer|mit Ausnahme von) (.+?)(?=[.;]|$)/i.exec(s)
    ?? /\bgegen alle Schadensarten (?:außer|mit Ausnahme von) (.+?) resistent\b/i.exec(s);
  const exceptKinds = except?.[1] ? damageIn(except[1], /\bResistenz|resistent/.test(except[0]) ? 'de' : 'en') : [];
  // Resistenz gegen eine Art zur Wahl: „Resistance to one of the following damage types of your choice: A, B, or C“.
  const resPick = /\bResistance to one (?:of the following damage types|damage type)(?: of your choice)?(?: from the following)?\s*:\s*([^.]+)/i.exec(s)
    ?? /\bResistenz gegen eine (?:der folgenden Schadensarten|Schadensart)(?: deiner Wahl| nach Wahl)?(?: aus)?\s*:\s*([^.]+)/i.exec(s);
  const pickKinds = resPick?.[1] ? damageIn(resPick[1], /\bResistenz\b/.test(resPick[0]) ? 'de' : 'en') : [];
  if (except && exceptKinds.length) {
    add({ effect: { t: 'resist', damage: DAMAGE_TYPES.map((d) => d.key).filter((d) => !exceptKinds.includes(d)) }, label: 'Resistenz', sure: 'sure' });
  } else if (resPick && pickKinds.length >= 2) {
    const options = pickKinds.map((k) => ({ id: k, label: DAMAGE_TYPES.find((d) => d.key === k)?.label ?? k, effects: [{ t: 'resist', damage: [k] } as Effect] }));
    add({ choice: { idBase: 'resistance', label: 'Resistenz', count: 1, from: { from: 'list', options } }, label: 'Resistenz zur Wahl', sure: 'sure' });
  }
  // Resistenz / Immunität
  // „ignores Resistance to Poison damage“ / „ignoriert Resistenz gegen Giftschaden“ meint das Ziel, nicht die Figur.
  const resEn = except || resPick ? null : ownResistance(/\bResistance to (.+?) damage\b/gi, s) ?? /\bresistant to (.+?) damage\b/i.exec(s);
  const resDe = except || resPick ? null : ownResistance(/\bResistenz gegen (.+?schaden)\b/gi, s) ?? /\bgegen (.+?schaden|alle schadensarten[^.]*?) resistent\b/i.exec(s);
  const resClause = (lang === 'en' ? resEn?.[1] : (resDe?.[1] ?? resEn?.[1])) ?? null;
  if (resClause !== null) {
    const damage = damageIn(resClause, /schaden|resistent/i.test(resClause) || lang === 'de' ? 'de' : 'en');
    const dmg = damage.length ? damage : damageIn(resClause, 'en');
    if (dmg.length && !/schadensarten|damage types|außer|except/i.test(resClause)) add({ effect: { t: 'resist', damage: dmg }, label: 'Resistenz', sure: 'sure' });
    else add({ effect: { t: 'note', text: quote }, label: 'Resistenz (Hinweis)', sure: 'unsure', hint: { code: 'field-unsure', text: 'Resistenz nicht sicher gedeutet – als Hinweis eingetragen.' } });
  }
  const immEn = /\bImmunity to ((?:(?!conditions?\b).)+?) damage\b/i.exec(s);
  const immDe = /\bImmunität gegen (.+?schaden)\b/i.exec(s) ?? /\bgegen (.+?schaden) immun\b/i.exec(s);
  const immClause = (lang === 'en' ? immEn?.[1] : (immDe?.[1] ?? immEn?.[1])) ?? null;
  if (immClause !== null) {
    const dmg = damageIn(immClause, lang === 'en' ? 'en' : 'de');
    if (dmg.length) add({ effect: { t: 'resist', damage: dmg, immune: true }, label: 'Immunität', sure: 'sure' });
  }
  // Zustandsimmunität: „immune to the Charmed and Frightened conditions“ / „immun gegen die Zustände Bezaubert und
  // Verängstigt“. Erschöpfung hat Stufen und ist kein Zustand der Liste – nur ein Hinweis.
  const condImm = /\b(?:immune to|Immunity to) (?:the )?([A-Z][\w'’ ,-]*?) conditions?\b/i.exec(s)
    ?? /\b(?:immun|Immunität) gegen (?:die Zustände|den Zustand) ([\p{L} ,-]+?)(?=[.;]|$|,? (?:und|sowie) (?:du|kannst|hast|bist)\b|,? solange\b)/iu.exec(s)
    ?? /\bgegen (?:die Zustände|den Zustand) ([\p{L} ,-]+?) immun\b/iu.exec(s);
  if (condImm?.[1]) {
    const names = splitList(condImm[1]).map((n) => n.replace(/^(?:the|die|den|der)\s+/i, ''));
    const conditions = [...new Set(names.map(conditionOf).filter((c): c is ConditionKey => c !== null))];
    const exhaustion = names.some((n) => /^(?:exhaustion|erschöpfung|erschöpft)$/i.test(n.trim()));
    if (conditions.length) add({ effect: { t: 'conditionImmune', conditions }, label: 'Zustandsimmunität', sure: conditions.length + (exhaustion ? 1 : 0) === names.length ? 'sure' : 'unsure' });
    if (exhaustion) add({ effect: { t: 'note', text: 'Immun gegen Erschöpfung.' }, label: 'Zustandsimmunität (Hinweis)', sure: 'sure' });
  }

  // Sinne
  const SENSE_RE: [RegExp, SenseKey][] = [
    [/\bDarkvision\b|\bDunkelsicht\b/i, 'darkvision'],
    [/\bBlindsight\b|\bBlindsicht\b/i, 'blindsight'],
    [/\bTremorsense\b|\bErschütterungssinn\b/i, 'tremorsense'],
    [/\bTruesight\b|\bWahrer Blick\b|\bWahre Sicht\b/i, 'truesight'],
  ];
  for (const [re, sense] of SENSE_RE) {
    const m = re.exec(s);
    if (!m) continue;
    const after = s.slice(m.index, m.index + 90);
    // „… gains Darkvision … or increases the range of its Darkvision by 60 feet“: zusätzlich der Zuwachs.
    const grow = /\bor increases? the range of (?:its|your) \w+ (by .+)$/i.exec(s);
    const plus = grow ? lengthIn(grow[1]!) : null;
    if (plus) add({ effect: { t: 'senseAdd', sense, meters: plus.meters }, label: 'Sinn', sure: 'sure' });
    // „Hast du schon Dunkelsicht, erhöht sich ihre Reichweite um …“: Zuwachs zum Sinn aus anderer Quelle.
    if (/increases? by|erhöht sich(?: \p{L}+)* um|steigt(?: \p{L}+)* um/iu.test(after)) {
      const more = lengthIn(after);
      if (more) add({ effect: { t: 'senseAdd', sense, meters: more.meters }, label: 'Sinn', sure: 'sure' });
      continue;
    }
    if (!/(range|reichweite|radius|out to|within|von \d|of \d|\d+ (?:feet|ft|meter|metern))/i.test(after)) continue;
    const len = lengthIn(after);
    if (len) add({ effect: { t: 'sense', sense, meters: len.meters }, label: 'Sinn', sure: 'sure' });
  }

  // Telepathie: „You can speak telepathically to any creature … within 60 feet“, „You have telepathy with a range of
  // 30 feet“ / „telepathisch … im Umkreis von 18 m“, „Telepathie mit einer Reichweite von 9 m“ – wie bei Gegenständen.
  const teleMeters = telepathyMetersOf(s);
  if (teleMeters) add({ effect: { t: 'sense', sense: 'telepathy', meters: teleMeters }, label: 'Telepathie', sure: 'sure' });

  // Bewegung
  const spAdd = /\b(?:your )?(?:walking )?Speed increases by (\d+) feet/i.exec(s)
    ?? new RegExp(String.raw`Bewegungsrate (?:steigt|erhöht sich|wird) um ${NUM} Meter`, 'i').exec(s);
  if (spAdd?.[1]) {
    const n = parseNumberWord(spAdd[1]);
    if (n !== null) add({ effect: { t: 'speed', mode: 'walk', meters: lang === 'en' && /feet/i.test(spAdd[0]) ? feetToMeters(n) : n, op: 'add' }, label: 'Bewegung', sure: 'sure' });
  }
  // Gestaffelt: „It increases by another 5 feet when you reach Bard levels 6 and 14“ / „Ab Stufe 6 und 14 steigt sie
  // um je weitere 1,5 Meter“ – je Stufe eine Wirkung mit `level` (Klammern wie „(insgesamt …)“ zählen nicht).
  const bare = s.replace(/\s*\([^)]*\)/g, '');
  const moreEn = new RegExp(String.raw`\b(?:increases? )?by (?:another|an additional|a further) (\d+) feet (?:when you reach|at) (?:[A-Z][\w’'-]* )?levels? (${LEVEL_LIST})`, 'i').exec(bare);
  const moreDeA = new RegExp(String.raw`\b(?:ab|auf|mit) (?:den )?(?:[\p{L}-]*?)Stufen? (${LEVEL_LIST})\b[^.]*?\bum (?:je )?(?:weitere|zusätzliche) ${NUM} (?:Meter|Metern|m)\b`, 'iu').exec(bare);
  const moreDeB = moreDeA ? null : new RegExp(String.raw`\bum (?:je )?(?:weitere|zusätzliche) ${NUM} (?:Meter|Metern|m)\b[^.]*?\b(?:ab|auf|mit) (?:den )?(?:[\p{L}-]*?)Stufen? (${LEVEL_LIST})`, 'iu').exec(bare);
  const moreLevels = moreEn?.[2] ?? moreDeA?.[1] ?? moreDeB?.[2];
  const moreAmount = moreEn?.[1] ? feetToMeters(Number(moreEn[1])) : parseNumberWord(moreDeA?.[2] ?? moreDeB?.[1] ?? '');
  if (moreLevels && moreAmount) {
    for (const level of levelListOf(moreLevels)) add({ effect: { t: 'speed', mode: 'walk', meters: moreAmount, op: 'add', level }, label: 'Bewegung (ab Stufe)', sure: 'sure' });
  }
  const MODES: [RegExp, RegExp, SpeedMode][] = [
    [/\bFly Speed\b/i, /\bFlug(?:bewegungs)?rate\b|\bFlugbewegungsrate\b/i, 'fly'],
    [/\bSwim Speed\b/i, /\bSchwimm(?:bewegungs)?rate\b/i, 'swim'],
    [/\bClimb Speed\b/i, /\bKletter(?:bewegungs)?rate\b/i, 'climb'],
    [/\bBurrow Speed\b/i, /\bGrab(?:bewegungs)?rate\b/i, 'burrow'],
  ];
  for (const [en, de, mode] of MODES) {
    const m = en.exec(s) ?? de.exec(s);
    if (!m) continue;
    const after = s.slice(m.index, m.index + 60);
    // „… equal to (twice) your Speed“ / „in Höhe deiner (doppelten) Bewegungsrate“ – nur, wenn davor keine Länge steht.
    const eq = /equal to (twice )?your (?:walking )?Speed\b|(?:in Höhe|gleich) deiner (doppelten )?(?:Geh)?(?:Bewegungsrate|Geschwindigkeit|Gehbewegung)\b|entspricht deiner (doppelten )?(?:Geh)?(?:Bewegungsrate|Gehbewegung)\b/i.exec(after);
    const len = lengthIn(after);
    const lenAt = len ? after.indexOf(len.raw) : -1;
    if (eq && (lenAt < 0 || eq.index < lenAt)) {
      if (mode === 'fly' || mode === 'swim' || mode === 'climb') add({ effect: { t: 'speedEqual', mode, factor: eq[1] ?? eq[2] ?? eq[3] ? 2 : 1 }, label: 'Bewegung gleich Gehen', sure: 'sure' });
      continue;
    }
    if (len) add({ effect: { t: 'speed', mode, meters: len.meters, op: 'set' }, label: 'Bewegung', sure: 'sure' });
  }

  // Würfe: Vorteil, Wurf-Boni, Mindestwurf, Rettungswürfe + Attribut (pasteRolls).
  const rolls = rollEffectsOf(s, next, { abilitiesIn, skillsIn });
  for (const r of rolls) add({ effect: r.effect, label: r.label, sure: r.sure });
  const saveByAbility = rolls.some((r) => r.effect.t === 'saveBonusAbility');

  // Rettungswürfe (Todesrettungswürfe sind ein Vorteil-Zeichen, kein Hinweis für alle Rettungswürfe)
  const saveEn = /\bAdvantage on (?:([A-Za-z, ]+?) )?saving throws?\b/i.exec(s);
  const saveDe = /\bVorteil (?:bei|auf) (?:([\wäöüß-]+?)[- ]?)?Rettungswürf/i.exec(s) ?? /\bbei ([\wäöüß, -]*?)Rettungswürf\w*[^.]*?im Vorteil\b/i.exec(s);
  const saveRaw = lang === 'en' ? saveEn : (saveDe ?? saveEn);
  const saveM = saveRaw && !/\bdeath\b|\bTodes/i.test(saveRaw[0]) ? saveRaw : null;
  if (saveM) {
    const abil = abilitiesIn(saveM[1] ?? '');
    add({ effect: { t: 'saveNote', abilities: abil.length ? abil : 'all', text: quote }, label: 'Rettungswurf-Hinweis', sure: 'sure' });
  }

  // Entrinnen: Geschicklichkeitsrettungswurf, um den Schaden zu halbieren
  if (!saveM) {
    const evasion = /\b(Geschicklichkeits|Dexterity)[^.]*?(?:rettungswurf|saving throw)[^.]*?(?:halbieren|half damage|only half)/i.exec(s);
    const bonus = /\bBonus\b[^.]*?\bauf (?:alle |deine )?Rettungswürfe\b|\bbonus to (?:all |your )?saving throws\b/i.exec(s);
    if (evasion) add({ effect: { t: 'saveNote', abilities: ['dex'], text: quote }, label: 'Rettungswurf-Hinweis', sure: 'unsure' });
    else if (bonus && !saveByAbility) add({ effect: { t: 'saveNote', abilities: 'all', text: quote }, label: 'Rettungswurf-Hinweis', sure: 'unsure' });
  }

  // Attribute
  const choiceAsi = /\bIncrease (?:one|an|your) ability score of your choice by (\d+)|\bein Attributswert deiner Wahl (?:wird )?um (\d+)|\berhöhe einen Attributswert deiner Wahl um (\d+)/i.exec(s);
  const max = /\bmaximum of (\d+)|\bhöchstens (?:auf )?(\d+)|\bmaximal (\d+)|\bWert von (\d+) (?:nicht )?überschreiten|\bcan't (?:be increased above|exceed) (\d+)/i.exec(s);
  const maxVal = max ? Number(max[1] ?? max[2] ?? max[3] ?? max[4] ?? max[5]) : undefined;
  // „um 2 Punkte oder zwei Attributswerte deiner Wahl um je 1“ / „by 2, or … two ability scores of your choice by 1“
  const asiPair = /\b(?:um 2(?: Punkte)? oder zwei Attributswerte[^.]*?um je 1|by 2,? or increase two ability scores[^.]*?by 1)/i.test(s);
  if (choiceAsi && asiPair) {
    const from: Choice['from'] = { from: 'abilities', amount: 1, maxPer: 2 };
    if (maxVal !== undefined) from.max = maxVal;
    add({ choice: { idBase: 'asi', label: 'Attributswerte (+2 oder +1/+1)', count: 2, from }, label: 'Attributswahl', sure: 'sure' });
  } else if (choiceAsi) {
    const amount = Number(choiceAsi[1] ?? choiceAsi[2] ?? choiceAsi[3]);
    const from: Choice['from'] = { from: 'abilities', amount };
    if (maxVal !== undefined) from.max = maxVal;
    add({ choice: { idBase: 'ability', label: 'Attributswert', count: 1, from }, label: 'Attributswahl', sure: 'sure' });
  } else {
    // „score“ darf fehlen („Increase your Strength or Dexterity by 1“) – dann zählen nur Attributsnamen.
    // Die Gruppe darf kein weiteres „your“ und kein Satzzeichen überspringen („a bonus to your AC equal to your Wisdom
    // modifier, and your Speed increases by 10 feet“ ist keine Erhöhung der Weisheit) und nur Attributsnamen enthalten.
    const inc = /\bIncrease your ((?:(?!\byour\b)[^.;:])+?)(?: scores?)? by (\d+)/i.exec(s)
      ?? /\bYour ((?:(?!\byour\b)[^.;:])+?)(?: scores?)? increases? by (\d+)/i.exec(s)
      ?? /\bErhöhe deine[nr]? ([^.;:]+?)(?:-?[Ww]ert(?:e)?)? um (\d+)/i.exec(s)
      ?? /\b(?:Dein|Deine) (?:Werte? für )?([^.;:]+?)(?:-?[Ww]ert(?:e)?)? (?:wird|werden) um (\d+)(?: Punkte?)? erhöht/i.exec(s);
    if (inc?.[1] && inc[2] && onlyAbilityNames(inc[1])) {
      const abil = abilitiesIn(inc[1]);
      const amount = Number(inc[2]);
      if (abil.length > 1 && /\b(?:or|oder)\b/i.test(inc[1])) {
        const from: Choice['from'] = { from: 'abilities', only: abil, amount };
        if (maxVal !== undefined) from.max = maxVal;
        add({ choice: { idBase: 'ability', label: 'Attributswert', count: 1, from }, label: 'Attributswahl', sure: 'sure' });
      } else {
        for (const a of abil) {
          const e: Effect = { t: 'ability', ability: a, amount };
          if (maxVal !== undefined) e.max = maxVal;
          add({ effect: e, label: 'Attributserhöhung', sure: 'sure' });
        }
      }
    }
  }

  // Zusätzliche Angriffe
  const ea = /\battack (twice|three times|four times)(?:,? instead of once,?)? whenever you take the Attack action/i.exec(s)
    ?? /\b(zweimal|dreimal|viermal)(?: statt einmal)? angreifen\b/i.exec(s);
  if (ea?.[1]) {
    const n = parseNumberWord(ea[1].replace(/ times$/, '')) ?? 2;
    add({ effect: { t: 'extraAttack', count: n }, label: 'Angriffe je Aktion', sure: 'sure' });
  }

  // Trefferpunkte je Stufe
  const hp = /\bHit Point maximum increases by (\d+)[^.]*?(?:whenever you gain a level|for each level|every time you gain a level)/i.exec(s)
    ?? /\bTrefferpunktemaximum (?:wird|steigt|erhöht sich) um (\d+)[^.]*?(?:Stufe|Stufenaufstieg)/i.exec(s);
  // „… increases by an amount equal to twice your character level“ / „… um das Doppelte deiner Charakterstufe“.
  const hpTimes = /\bHit Point maximum increases by an amount equal to (?:(twice|double|two times|three times|four times|\d+ times) )?your (?:character )?level\b/i.exec(s)
    ?? /\bTrefferpunktemaximum (?:erhöht sich|steigt|wird erhöht) um (?:(?:das|den) (doppelte|zweifache|dreifache|vierfache)n?(?: Wert)?|einen Betrag in Höhe) (?:deiner|der) (?:Charakter)?stufe\b/i.exec(s);
  // Umgedreht: erst der Stufenaufstieg („Whenever you gain a level …“), dann „… Hit Point maximum increases by 2“.
  const hpAfter = /\bWhenever you gain a (?:character )?level(?: thereafter| after that)?,? your Hit Point maximum increases by (?:an additional |another )?(\d+)/i.exec(s)
    ?? /\b(?:Jedes Mal|Immer|Wann immer),? wenn du (?:danach |anschließend |später |von da an )?eine (?:Charakter)?stufe (?:erhältst|erreichst|aufsteigst|gewinnst),? (?:erhöht sich|steigt) dein Trefferpunktemaximum um (?:weitere |zusätzlich |zusätzliche )?(\d+)/i.exec(s);
  if (hp?.[1]) {
    const per = /(?:and|und)[^.]*?um (\d+) weiteren/i.exec(s) ?? /by (\d+) (?:again )?whenever you gain a level/i.exec(s);
    add({ effect: { t: 'hpPerLevel', amount: Number(per?.[1] ?? hp[1]) }, label: 'TP je Stufe', sure: per ? 'sure' : 'unsure' });
  } else if (hpTimes) {
    const w = (hpTimes[1] ?? '').toLocaleLowerCase('de');
    const n = w === '' ? 1 : w === 'twice' || w === 'double' ? 2 : (MULTIPLE_DE[w] ?? parseNumberWord(w.replace(/ times$/, '')) ?? 1);
    add({ effect: { t: 'hpPerLevel', amount: n }, label: 'TP je Stufe', sure: 'sure' });
  } else if (hpAfter?.[1]) {
    add({ effect: { t: 'hpPerLevel', amount: Number(hpAfter[1]) }, label: 'TP je Stufe', sure: 'sure', followUp: /\b(?:thereafter|after that|additional|another|danach|anschließend|weitere|zusätzlich)/i.test(hpAfter[0]) });
  }

  // Bonus auf die RK
  const acb = /\bBonus von \+(\d+) auf (?:die|deine) Rüstungsklasse|\+(\d+) bonus to (?:your )?(?:Armor Class|AC)\b/i.exec(s);
  if (acb) {
    const amount = Number(acb[1] ?? acb[2]);
    const e: Extract<Effect, { t: 'acBonus' }> = { t: 'acBonus', amount };
    const wearing = /\b(?:Rüstung trägst|wearing (?:light, medium, or heavy )?armor)\b/i.test(s);
    // „Solange du keine schwere Rüstung trägst“: gilt auch ohne Rüstung – früher als „mit Rüstung“ gelesen.
    const notHeavy = NOT_HEAVY.test(s);
    if (wearing && !notHeavy) e.armored = true;
    // „While you aren’t wearing any armor“ / „ohne Rüstung“: nur ohne Körperrüstung; ein Schild stört nur, wenn er genannt ist.
    if (NO_ARMOR.test(s)) add({ effect: { t: 'acBonusUnarmored', amount, ...(/\bshield\b|\bschild/i.test(s) ? {} : { shieldOk: true as const }) }, label: 'RK-Bonus ohne Rüstung', sure: 'sure', recent: true, was: e });
    else if (notHeavy) add({ effect: e, label: 'RK-Bonus', sure: 'unsure', hint: { code: 'field-unsure', text: 'Der RK-Bonus gilt nicht in schwerer Rüstung – eingetragen ist er ohne diese Bedingung, bitte prüfen.' }, ...(wearing ? { was: { ...e, armored: true as const } } : {}) });
    else add({ effect: e, label: 'RK-Bonus', sure: 'sure' });
  }

  // RK ohne Rüstung
  const ac = /\b(?:base )?Armor Class equals (\d+) plus your (.+?) modifiers?/i.exec(s)
    ?? /\b(?:Basis-Rüstungsklasse|Basis-RK|Rüstungsklasse)[^.]*?(\d+) plus ([^.]+modifikator(?:en)?)/i.exec(s);
  if (ac?.[1]) {
    const abil = abilitiesIn(ac[2] ?? '');
    if (abil.length) add({ effect: { t: 'acBase', base: Number(ac[1]), abilities: abil, shield: !/(?:can't|cannot|nicht).{0,40}(?:shield|schild)|ohne (?:einen )?schild|\bkeinen? schild|noch schild|weder[^.]*schild|nor (?:a )?shield|\bno shield|without (?:a )?shield|not (?:using|wielding|holding) a shield/i.test(s) }, label: 'RK ohne Rüstung', sure: 'unsure' });
  }
  // Bonus auf die Initiative (Wachsam): Übungsbonus, Attributsmodifikator oder feste Zahl.
  if (/\bInitiative\b/i.test(s)) {
    const scaled = /\b(?:twice|double|half|doppelte[nr]?|zweifache[nr]?|halbe[nr]?|hälfte)\b/i.test(s);
    const pbHit = /\b(?:add|adds|plus)\b[^.]*?\bProficiency Bonus\b|\bProficiency Bonus\b[^.]*?\bto (?:the roll|your Initiative|Initiative)/i.test(s)
      || /(?<![\p{L}])Übungsbonus(?![\p{L}])[^.]*?(?<![\p{L}])(?:hinzu|addier|dazu|auf (?:die |deine )?Initiative)|(?<![\p{L}])(?:addier|hinzufüg|füg)\p{L}*[^.]*?(?<![\p{L}])Übungsbonus(?![\p{L}])/iu.test(s);
    const modHit = /\bInitiative\b[^.]*?\b(?:equal to|plus) your (\w+) modifier|\badd your (\w+) modifier to (?:your )?Initiative/i.exec(s)
      ?? /\bwhen(?:ever)? you roll Initiative,? (?:you can )?add (?:your )?(\w+) modifier\b/i.exec(s)
      ?? /\b(\p{L}+)-?[Mm]odifikator\b[^.]*?\bInitiative|\bInitiative\b[^.]*?\b(?:deinen? )?(\p{L}+)-?[Mm]odifikator/iu.exec(s);
    const numHit = /\+(\d+) bonus to (?:your )?Initiative|\bBonus von \+(\d+) auf (?:die |deine )?Initiative|\bInitiative(?:würfe?)? um (\d+) erhöht/i.exec(s);
    if (pbHit && scaled) add({ effect: { t: 'note', text: quote }, label: 'Initiative (Hinweis)', sure: 'unsure', hint: { code: 'field-unsure', text: 'Initiative-Bonus nicht sicher gedeutet – als Hinweis eingetragen.' } });
    else if (pbHit) add({ effect: { t: 'initiative', amount: { pb: true } }, label: 'Initiative-Bonus', sure: 'sure' });
    else if (numHit) add({ effect: { t: 'initiative', amount: Number(numHit[1] ?? numHit[2] ?? numHit[3]) }, label: 'Initiative-Bonus', sure: 'sure' });
    else if (modHit) {
      const ab = abilitiesIn(modHit[1] ?? modHit[2] ?? '')[0];
      if (ab) add({ effect: { t: 'initiative', amount: { ability: ab } }, label: 'Initiative-Bonus', sure: scaled ? 'unsure' : 'sure' });
    }
  }

  // Bonus auf Angriffs-/Schadenswürfe mit Fern- oder Nahkampfwaffen (Bogenschießen).
  const wb = /\+(\d+) bonus to (attack|damage|attack and damage) rolls?(?: you make)? with (?:a |an )?(Ranged|Melee) weapons?/i.exec(s)
    ?? /(?:Bonus von )?\+(\d+) auf (Angriffs|Schadens|Angriffs- und Schadens)würfe(?:,? die du)? mit (Fernkampf|Nahkampf)waffen/i.exec(s);
  if (wb?.[1] && wb[2] && wb[3]) {
    const amount = Number(wb[1]);
    const weapons = /ranged|fernkampf/i.test(wb[3]) ? 'ranged' : 'melee';
    const both = /and|und/i.test(wb[2]);
    if (both || /attack|angriff/i.test(wb[2])) add({ effect: { t: 'weaponBonus', amount, to: 'attack', weapons }, label: 'Waffenbonus', sure: 'sure' });
    if (both || /damage|schaden/i.test(wb[2])) add({ effect: { t: 'weaponBonus', amount, to: 'damage', weapons }, label: 'Waffenbonus', sure: 'sure' });
  }

  // Heldische Inspiration nach einer Rast (Einfallsreich).
  const insp = /\b(?:gain|have|regain) Heroic Inspiration (?:whenever|when|each time|after) you finish an? (Short or Long|Long|Short) Rest/i.exec(s)
    ?? /\bHeldische Inspiration\b[^.]*?\b(Kurze(?:n)? oder (?:eine )?Lange(?:n)?|Lange(?:n)?|Kurze(?:n)?) Rast\b[^.]*?\b(?:beendest|abschließt)/i.exec(s)
    ?? /\b(?:beendest|abschließt)\b[^.]*?\b(Kurze(?:n)? oder (?:eine )?Lange(?:n)?|Lange(?:n)?|Kurze(?:n)?) Rast\b[^.]*?\bHeldische Inspiration/i.exec(s);
  if (insp?.[1]) add({ effect: { t: 'restGain', rest: /short|kurz/i.test(insp[1]) ? 'short' : 'long', what: 'inspiration' }, label: 'Bei Rast', sure: 'sure' });

  // Schadensart wählen (Elementarer Adept): „Choose one of the following damage types: A, B, or C“.
  const dmgPick = /\bChoose (?:one|a) (?:of the following )?damage types?(?: of your choice)?(?: from (?:the following|among))?\s*:\s*([^.]+)/i.exec(s)
    ?? /\bone damage type of your choice from (?:among )?(?:the following\s*:\s*)?([^.]+)/i.exec(s)
    ?? /\bWähle eine (?:der folgenden )?Schadensarten?(?: deiner Wahl)?(?: aus)?\s*:\s*([^.]+)/i.exec(s);
  if (dmgPick?.[1]) {
    const kinds = damageIn(dmgPick[1], /\bWähle\b/.test(dmgPick[0]) ? 'de' : 'en');
    if (kinds.length >= 2) {
      const options = kinds.map((k) => ({ id: k, label: DAMAGE_TYPES.find((d) => d.key === k)?.label ?? k, effects: [] }));
      add({ choice: { idBase: 'damage', label: 'Schadensart', count: 1, from: { from: 'list', options } }, label: 'Schadensart', sure: 'sure' });
    }
  }

  // Waffenmeisterschaft wählen (Waffenmeister): „mastery property of one kind of … weapon of your choice“.
  const mastery = new RegExp(String.raw`\bmastery propert(?:y|ies) of ${COUNT_WORD} kinds? of (.+?) weapons? of your choice`, 'i').exec(s)
    ?? /\bMeisterschaftseigenschaft(?:en)? (einer|zweier|von zwei|von drei|von \d+) Art(?:en)? (?:von )?(.+?) (?:deiner Wahl|nach Wahl)/i.exec(s);
  if (mastery?.[1] && mastery[2] !== undefined) {
    const n = parseNumberWord(mastery[1].replace(/^von /i, '').replace(/^zweier$/i, 'zwei').replace(/^einer$/i, 'eine')) ?? 1;
    const cats: WeaponCategory[] = [];
    if (/\bsimple\b|einfache/i.test(mastery[2])) cats.push('simple');
    if (/\bmartial\b|kriegs/i.test(mastery[2])) cats.push('martial');
    const from: Choice['from'] = cats.length ? { from: 'weapons', categories: cats, mastery: true } : { from: 'weapons', mastery: true };
    add({ choice: { idBase: 'mastery', label: 'Waffenmeisterschaft', count: n, from }, label: 'Waffenmeisterschaft', sure: 'sure' });
  }

  void t;
  return out;
}

/** „aren’t wearing (any) armor“, „ohne Rüstung“, „keine Rüstung trägst“. */
const NO_ARMOR = /\b(?:aren[’']t|are not|not|isn[’']t|without) wearing (?:any )?armor\b|\bwearing no armor\b|\bohne (?:eine )?Rüstung\b|\bkeine Rüstung (?:trägst|angelegt)/i;
/** „keine schwere Rüstung“, „aren’t wearing Heavy armor“. */
const NOT_HEAVY = /\b(?:keine|ohne) schwere(?:r|n)? Rüstung\b|\b(?:aren[’']t|are not|not|isn[’']t|without) wearing (?:any )?heavy armor\b|\bwearing no heavy armor\b/i;
/** Das Merkmal gilt laut Einleitung nicht mit Schild („While you aren’t wearing armor or wielding a Shield …“). */
const NO_SHIELD = /\b(?:aren[’']t|are not|not|without)\b[^.;]*?\b(?:wielding|using|holding|carrying|or) an? shield\b|\bnor (?:a )?shield\b|\bweder[^.;]*?schild\b|\bnoch (?:einen )?schild\b|\bohne (?:Rüstung (?:und|oder) (?:ohne )?)?(?:einen )?schild\b|\bkeine Rüstung (?:und|oder) keinen schild\b/i;

/** Absatz mit fettem Etikett „**Name:** …“ / „**Name.** …“ (Unterpunkt eines Merkmals). */
const isLabelled = (b: PasteBlock): boolean => b.type === 'p' && b.c[0]?.b === true && /[:.]\s*$/.test(b.c[0].text);

/** Einleitung einer Auswahl: „Choose one of the following“, „Wähle eine der folgenden Optionen“. */
const OPTIONS_LEAD = /\b(?:choose|one of the following|of your choice|wähle|eine der folgenden|einen der folgenden|nach deiner wahl|deiner wahl aus)\b/i;
/** Bedingung: gilt nur zeitweise (Kampfrausch, Wirkungsdauer, Aura …). */
const CONDITION = /(?:^|[\s,;(])(?:while|whenever|when|if|until|for (?:the duration|\d+|one|ten) (?:minutes?|hours?)?|for the duration|solange|während|wenn|wann immer|sobald|falls|für die wirkungsdauer|in dieser zeit|bis zum ende|(?:\d+|eine|zehn|einer) (?:minuten?|stunden?) lang)\b/i;
/** Einleitung einer Liste von Vorteilen: „you gain the benefits below“, „the following benefits“, „folgende Vorteile“. */
const BENEFITS = /\bbenefits?\b[^.]*?\b(?:below|as follows)\b|\bfollowing benefits\b|\b(?:an? |the )?additional benefits?\b|\bbenefits? for each\b|\bzusätzliche[nr]? (?:Vorteile?|Vorzüge?|Vorzug)\b|\bfolgenden? (?:Vorteile|Vorzüge)\b|\bdiese Vorzüge\b/i;
/** Keine Bedingung, nur ein Zeitpunkt der Regel: „when you reach level 6“, „when you finish a Long Rest“; ebenso „If you
 * already have Darkvision, its range increases by …“ (Wirkung 'senseAdd'). */
const NOT_CONDITION = /\bwhen(?:ever)? you (?:reach|gain) (?:[A-Z][\w’'-]* )?levels? \d[^,.;]*|\bwhen(?:ever)? you finish an? (?:Short or Long|Long|Short) Rest\b|\bwenn du (?:eine )?(?:Kurze(?:n)? oder (?:eine )?Lange(?:n)?|Lange(?:n)?|Kurze(?:n)?) Rast (?:beendest|abschließt)\b|\bwenn du (?:die )?(?:[\p{L}-]*?)Stufe \d+ erreichst\b|\bif you already have (?:Darkvision|Blindsight|Tremorsense|Truesight)(?: when you gain this (?:feature|trait|benefit))?\b|\b(?:wenn|falls) du (?:bereits|schon) (?:über )?(?:Dunkelsicht|Blindsicht|Erschütterungssinn|Wahrer Blick|Wahre Sicht)\b/giu;
/** Satz mit echter Bedingung (Zeitpunkte des Aufstiegs zählen nicht). */
const conditional = (s: string): boolean => CONDITION.test(s.replace(NOT_CONDITION, ' '));
/** Zeitpunkt einer Wurf-Regel, keine Bedingung: „Whenever you make an ability check …“, „wenn du einen Rettungswurf
 * ablegst“, „The aura is inactive while you have the Incapacitated condition“. */
const ROLL_TIMING = /\b(?:whenever|when) you (?:make|roll|fail|succeed on)\b|\bwann immer du\b[^.,]*?\b(?:würfelst|ablegst|machst|scheiterst)\b|\bwenn du\b[^.,]*?\b(?:würfelst|ablegst|machst|scheiterst)\b|\bwhile you (?:have the Incapacitated condition|aren['’]t Incapacitated|are not Incapacitated)\b|\bsolange du (?:nicht )?(?:kampfunfähig|handlungsunfähig) bist\b/gi;
/** Wurf-Regel nur zeitweise („While your Rage is active …“, „For 1 minute …“, „… until the end of your next turn“)? */
const rollConditional = (s: string): boolean => conditional(s.replace(ROLL_TIMING, ' '));
/** RK-Bonus nur für einen Angriff oder bis zu einem Zeitpunkt. */
const TEMP_AC = /\bagainst (?:that|the triggering|the) attack\b|\buntil the (?:start|end) of\b|gegen diesen Angriff|bis zum (?:Beginn|Ende|Anfang)\b/i;
/** Ausgenommen: „ohne Rüstung“ gehört zur Regel selbst (RK ohne Rüstung). */
const PERSISTENT_ALWAYS = new Set<Effect['t']>(['acBase', 'acBonus', 'acBonusUnarmored', 'extraAttack', 'prof', 'expertise', 'hpPerLevel', 'ability', 'initiative', 'restGain']);

/** Einleitung einer einmaligen Auswahl mit Anzahl: „one of the following“, „zwei der folgenden“. */
const OPTION_PICK = /\b(one|two|three|four|eine[nrm]?|zwei|drei|vier) (?:of the following|der folgenden)\b/i;
/** Einleitung einer Auswahl aus einer Tabelle: „Choose one of the X“, „Wähle einen der …“, „as detailed in the table below“. */
const TABLE_PICK = /\b(?:choose|wähle) (one|a|an|eine[nrm]?)\b/i;

/**
 * Wird die Möglichkeit bei jedem Einsatz neu gewählt? Ja, wenn vor der Auswahl eine Bedingung steht („Whenever you
 * activate your Rage, you gain one of the following …“, „When you mark a creature …“), ein Einsatz („use it for“,
 * „spend“, „expend“) oder die Einleitung eine Aktionsart nennt. Zeitpunkte des Aufstiegs und der Rast zählen nicht.
 */
function perUseLead(lead: string, at: number, lang: PasteLang): boolean {
  const before = lead.slice(0, at).replace(NOT_CONDITION, ' ').replace(/\blasts? until\b[^.;]*/gi, ' ');
  if (CONDITION.test(before)) return true;
  if (/\buse (?:it|them|this|that) (?:for|to)\b|\b(?:spend|expend)s?\b|\bverbrauch|\bausgeb|\beinsetz/i.test(before)) return true;
  return splitSentences(lead).some((x) => parseActivation(x, lang) !== null);
}

/**
 * Wirkungen einer Möglichkeit aus ihrem eigenen Absatz: nur dauerhafte (ein Satz mit Bedingung oder Aktionsart fällt
 * weg, ebenso Hinweise). Resistenz gegen „A, B, or C“ wird eine Wahl in der Möglichkeit.
 */
function optionEffects(sentences: readonly string[], lang: PasteLang, name: string): { effects: Effect[]; choices: Choice[] } {
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const seen = new Set<string>();
  for (const [si, s] of sentences.entries()) {
    if (conditional(s) || parseActivation(s, lang) !== null) continue;
    for (const f of effectsOfSentence(s, lang, sentences[si + 1])) {
      if (f.effect?.t === 'resist' && f.effect.damage.length > 1 && !f.effect.immune && /\b(?:or|oder)\b/i.test(s)) {
        if (!choices.some((c) => c.id === 'resistance')) choices.push({ id: 'resistance', label: 'Resistenz', count: 1, from: { from: 'list', options: f.effect.damage.map((k) => ({ id: k, label: DAMAGE_TYPES.find((d) => d.key === k)?.label ?? k, effects: [{ t: 'resist', damage: [k] }] })) } });
        continue;
      }
      if (f.effect && f.effect.t !== 'note') {
        const key = JSON.stringify(f.effect);
        if (!seen.has(key)) effects.push(f.effect);
        seen.add(key);
      } else if (f.choice) {
        const { idBase, ...rest } = f.choice;
        let id = idBase;
        for (let n = 2; choices.some((c) => c.id === id); n++) id = `${idBase}-${n}`;
        choices.push({ id, ...rest });
      }
    }
  }
  // Zusätzlicher Schaden der Möglichkeit steht mit seiner Bedingung als eigene Schadenszeile da.
  effects.push(...damageEffectsOf({ sentences, name, temporary: false }, damageReaders(lang)).map((f) => f.effect));
  return { effects, choices };
}

/**
 * Möglichkeiten aus einer Tabelle nach „Choose one …“: erste Spalte = Name, Spalte „Resistenz/Resistance …“ =
 * Resistenz, Spalte „Zaubertrick/Cantrip“ bzw. „Zauber/Spell“ = Zauber als Hinweis („Bekannt: X“), den der Aufrufer
 * mit den Zauberseiten auflöst. Leer, wenn die Tabelle keine solche Spalte hat.
 */
function tableOptions(t: Extract<PasteBlock, { type: 'table' }>, lang: PasteLang): { label: string; effects: Effect[]; choices: Choice[] }[] {
  const head = (t.head ?? t.rows[0] ?? []).map((c) => inlineText(c).trim());
  const rows = t.head ? t.rows : t.rows.slice(1);
  const resist = head.findIndex((h, i) => i > 0 && /resist/i.test(h));
  const cantrip = head.findIndex((h, i) => i > 0 && /cantrip|zaubertrick/i.test(h));
  const spell = cantrip >= 0 ? -1 : head.findIndex((h, i) => i > 0 && /^(?:spells?|zauber)$/i.test(h));
  if (resist < 0 && cantrip < 0 && spell < 0) return [];
  return rows.flatMap((r) => {
    const label = inlineText(r[0] ?? []).trim();
    if (!label) return [];
    const effects: Effect[] = [];
    if (resist >= 0) {
      const cell = inlineText(r[resist] ?? []);
      const dmg = damageIn(cell, lang).length ? damageIn(cell, lang) : damageIn(cell, lang === 'de' ? 'en' : 'de');
      if (dmg.length) effects.push({ t: 'resist', damage: dmg });
    }
    const sp = cantrip >= 0 ? cantrip : spell;
    if (sp >= 0) {
      for (const name of splitList(inlineText(r[sp] ?? []))) if (name && !/^[—–-]$/.test(name)) effects.push({ t: 'note', text: `${cantrip >= 0 ? 'Bekannt' : 'Immer vorbereitet'}: ${name}` });
    }
    return [{ label, effects, choices: [] }];
  });
}

/** Wirkungen und Wahlen eines Teils (Fähigkeit) – samt Nutzungen und Aktionsart. */
function partRule(part: PastePart, index: number, lang: PasteLang, idTaken: Set<string>, own: readonly OwnPool[] = []): { effects: Effect[]; choices: Choice[]; fields: InferredField[]; hints: PasteHint[]; toolTables: Record<string, string>; temporary: Effect[]; outdated: Outdated[]; recent: Effect[] } {
  /** Was frühere Fassungen aus diesem Text falsch lasen bzw. was sie noch nicht lasen (siehe InferredRule). */
  const outdated: Outdated[] = [];
  const recent: Effect[] = [];
  const toolTables: Record<string, string> = {};
  const fields: InferredField[] = [];
  const hints: PasteHint[] = [];
  /** Wirkungen, die nur zeitweise gelten und deshalb nicht in den Baustein kommen (für den Hinweis beim Nachbessern). */
  const tempEffects: Effect[] = [];
  /** Sätze je Baustein mit Art: frei, Möglichkeit einer Auswahl (nie alle zugleich) oder nur zeitweise; `label` = fettes
   * Etikett eines Unterpunkts („Flight.“), `lead`: Einleitung „… gain the following benefits“ mit Bedingung. */
  const units: { sentences: string[]; mode: 'plain' | 'option' | 'conditional'; label?: string; lead?: true; group?: number; leadText?: string }[] = [];
  let mode: 'plain' | 'option' | 'conditional' = 'plain';
  let leadMode = false;
  let leadText = '';
  /** Einleitungen einer Auswahl („You gain one of the following options of your choice.“) – die fetten Unterpunkte
   * danach gehören zur Gruppe; `table`: eine Tabelle direkt nach „Choose one …“ (Gott | Resistenz | Zaubertrick). */
  const groups: { lead: string; table?: Extract<PasteBlock, { type: 'table' }> }[] = [];
  let group: number | null = null;
  let lastLead: string | null = null;
  // Unterüberschriften in einem Teil gliedern fast immer Optionen (Anrufungen, Kampfstile, Metamagie):
  // ab der ersten zählt nichts mehr als feste Wirkung.
  let sub = false;
  for (const b of part.blocks) {
    if (b.type === 'h') sub = true;
    if (sub) {
      units.push({ sentences: blockTexts(b).flatMap(splitSentences), mode: 'option' });
      continue;
    }
    const texts = blockTexts(b);
    const labelled = isLabelled(b) || b.type === 'ul' || b.type === 'ol';
    if (b.type === 'table' && lastLead !== null && TABLE_PICK.test(lastLead)) groups.push({ lead: lastLead, table: b });
    if (!labelled) {
      mode = 'plain';
      leadMode = false;
      group = null;
    }
    lastLead = !labelled && b.type === 'p' ? texts.join(' ') : null;
    const sentences = texts.flatMap(splitSentences);
    const para = texts.join(' ');
    // „As a Bonus Action, … the benefits below for 10 minutes.“ / „While X is active, you gain the following
    // benefits.“ – auch mit Punkt am Ende: die Einleitung und ihre Unterpunkte gelten nur zeitweise.
    const benefitsLead = !labelled && BENEFITS.test(para) && (conditional(para) || sentences.some((x) => parseActivation(x, lang) !== null));
    const unit: (typeof units)[number] = { sentences, mode: labelled ? mode : benefitsLead ? 'conditional' : 'plain' };
    if (labelled && b.type === 'p') unit.label = (b.c[0]?.text ?? '').replace(/[:.]\s*$/, '').trim();
    if (labelled ? leadMode && mode === 'conditional' : benefitsLead) unit.lead = true;
    if (labelled && mode === 'conditional') unit.leadText = leadText;
    if (!labelled) leadText = para;
    if (labelled && mode === 'option' && group !== null) unit.group = group;
    units.push(unit);
    const last = texts[texts.length - 1] ?? '';
    if (!labelled && /:\s*$/.test(last)) {
      mode = OPTIONS_LEAD.test(last) ? 'option' : CONDITION.test(last) ? 'conditional' : 'plain';
      leadMode = mode === 'conditional';
      if (mode === 'option') group = groups.push({ lead: para }) - 1;
    } else if (!labelled && OPTIONS_LEAD.test(last) && /following|folgenden/i.test(last)) {
      mode = 'option';
      group = groups.push({ lead: para }) - 1;
    } else if (benefitsLead) {
      mode = 'conditional';
      leadMode = true;
    }
  }
  const free = units.filter((u) => u.mode !== 'option');
  // Nutzungen: „… bis zur nächsten Rast“ allein ist eine Wirkungsdauer – früher galt es als eine Nutzung (`before`).
  const found = usesOfUnits(free, lang, false);
  const before = usesOfUnits(free, lang, true);
  let uses = found?.uses ?? null;
  // Heilwirkung (Durchschnaufen, Handauflegen, Vorrat aus Würfeln); ein genannter Vorrat gibt die Nutzungen.
  const freeText = free.flatMap((u) => u.sentences).join(' ');
  const healFound = parseHeal(freeText, lang);
  if (healFound?.count !== undefined) uses = { count: healFound.count, rest: healFound.rest ?? uses?.rest ?? 'long', sure: healFound.rest || uses ? healFound.sure : 'unsure', quote: healFound.quote };
  let act: ReturnType<typeof parseActivation> = null;
  let actUnit: (typeof units)[number] | null = null;
  let actSentence = '';
  for (const u of free) {
    for (const s of u.sentences) {
      act = parseActivation(s, lang);
      if (!act) continue;
      actUnit = u;
      actSentence = s;
      break;
    }
    if (act) break;
  }
  // „Telekinetic Movement. As a Magic action … Once you take this action, you can’t do so again …“: die Nutzung gehört dem
  // benannten Unterpunkt, nicht der ersten Aktion des Merkmals.
  const usesAt = found ? free.indexOf(found.unit) : -1;
  const owner = !found || healFound?.count !== undefined ? null
    : found.unit.label ? found.unit
      : /\b(?:take|took) this (?:Magic action|action|Bonus Action|Reaction)\b/i.test(found.sentence) && free[usesAt - 1]?.label ? free[usesAt - 1]! : null;
  const ownerAct = owner && owner !== actUnit ? owner.sentences.map((x) => parseActivation(x, lang)).find((x) => x !== null) ?? null : null;
  const all = part.blocks.flatMap(blockTexts).join(' ');
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const usesId = `u${index}`;
  if (uses) {
    const e: Effect = { t: 'uses', id: usesId, label: ownerAct && owner?.label ? owner.label : part.name, count: uses.count, rest: uses.rest };
    // „Nach einer Kurzen Rast eine Anwendung zurück, nach einer Langen alle“ → Lange Rast mit einer bei der Kurzen.
    const oneShort = /(?:kurze[nr]? rast[^.]*?\beine (?:verbrauchte )?anwendung|regain one expended use[^.]*short rest|one expended use when you finish a short rest)/i.test(all);
    const allLong = /(?:lange[nrm]? rast[^.]*?\balle\b|\balle\b[^.]*?lange[nrm]? rast|regain all expended uses[^.]*long rest)/i.test(all);
    if (e.t === 'uses' && oneShort && allLong) {
      e.rest = 'long';
      e.shortRegain = 1;
    }
    effects.push(e);
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Nutzungen', sure: uses.sure, quote: uses.quote });
    if (uses.sure === 'unsure') hints.push({ code: 'uses-unsure', text: `Nutzungen unsicher: „${uses.quote}“ – bitte prüfen.`, at: part.name });
    // „… levels 6 (5 dice), 12 (6 dice), and 17 (7 dice)“: die Anzahl steigt mit der Stufe.
    if (typeof uses.count === 'number' && e.t === 'uses') {
      for (const step of countSteps(free.flatMap((u) => u.sentences))) {
        if (step.count <= uses.count || (part.level !== null && step.level <= part.level)) continue;
        effects.push({ ...e, count: step.count, level: step.level });
        fields.push({ path: `effects[${effects.length - 1}]`, label: 'Nutzungen (ab Stufe)', sure: 'sure', quote: step.quote });
      }
    }
  }
  // Frühere Lesung derselben Stelle: andere Anzahl („bis zur Rast“ als einmal) oder unter dem Namen des Merkmals.
  if (uses?.was !== undefined) {
    const now = effects.find((e) => e.t === 'uses' && e.id === usesId && !e.level);
    if (now) outdated.push({ was: { t: 'uses', id: usesId, label: now.t === 'uses' && now.label ? now.label : part.name, count: uses.was, rest: uses.rest }, now });
  }
  if (before && healFound?.count === undefined && (!uses || ownerAct || before.uses.count !== uses.count || before.uses.rest !== uses.rest)) {
    const now = effects.find((e) => e.t === 'uses' && e.id === usesId && !e.level);
    outdated.push({ was: { t: 'uses', id: usesId, label: part.name, count: before.uses.count, rest: before.uses.rest }, ...(now ? { now } : {}) });
  }
  // Temporäre TP und Heilung aus Spalte, Stufe oder Trefferwürfel (Wirkungen 'tempHp'/'healFrom'): je Satz ein Knopf,
  // Name = Etikett des Unterpunkts. Was parseHeal schon fasst, bleibt dort. Benannte Möglichkeiten („Refreshing Step.“)
  // werden je ein eigener Knopf (gewählt wird beim Einsatz); Möglichkeiten unter Unterüberschriften bleiben außen vor.
  const gains: { found: GainFound; effect: Extract<Effect, { t: 'tempHp' | 'healFrom' }>; activationOwn: boolean }[] = [];
  for (const u of units.filter((x) => x.mode !== 'option' || x.label)) {
    const context = u.sentences.join(' ');
    for (const sentence of u.sentences) {
      if (parseHeal(sentence, lang)) continue;
      const found = parseGain(sentence, context);
      if (!found) continue;
      const ownAct = parseActivation(sentence, lang);
      const foreign = foreignPoolOf(sentence, own) ?? foreignPoolOf(context, own);
      const label = u.label && u.label !== part.name ? u.label : undefined;
      const effect = gainEffect(found, { ...(foreign ? { uses: foreign } : uses ? { uses: usesId } : {}), ...(ownAct ? { activation: ownAct.activation } : {}), ...(label ? { label } : {}) });
      if (found.amount.columnName) effect.column = `?${found.amount.columnName}`;
      if (gains.some((g) => JSON.stringify(g.effect) === JSON.stringify(effect))) continue;
      gains.push({ found, effect, activationOwn: ownAct !== null });
    }
  }
  // Eine einzige Wirkung ohne eigene Aktionsart übernimmt die des Merkmals (und ersetzt die schlichte Aktion).
  let actTaken = false;
  if (act && gains.length === 1 && !healFound && !gains[0]!.activationOwn) {
    gains[0]!.effect.activation = act.activation;
    actTaken = true;
  }
  for (const g of gains) {
    effects.push(g.effect);
    fields.push({ path: `effects[${effects.length - 1}]`, label: g.effect.t === 'tempHp' ? 'Temporäre TP' : g.effect.t === 'healFrom' && g.effect.hitDie ? 'Trefferwürfel ausgeben' : 'Heilung', sure: 'sure', quote: g.found.quote });
  }
  // Preis aus einem fremden Vorrat („expend one use of your Channel Divinity“): benannte Unterpunkte bekommen ihn in
  // resourceEffects; der Text ohne Etikett gibt dem ganzen Merkmal seinen Preis – als Aktion mit „Einsetzen“.
  const pricedAt = (u: (typeof units)[number]): PoolCost | null => u.sentences.map((x) => parseOptionCost(x, own)).find((x) => x !== null) ?? null;
  const paidGain = (uses: string, label?: string): boolean => gains.some((g) => g.effect.uses === uses && (label === undefined || g.effect.label === label));
  const price = uses || healFound ? null : foreignCostOf(actSentence, own) ?? free.filter((u) => !u.label).map(pricedAt).find((x) => x !== null) ?? null;
  const partPrice = price && !paidGain(price.uses) && !(actUnit?.label && foreignCostOf(actSentence, own)) ? price : null;
  const plainAct: Effect | null = act ? { t: 'action', activation: act.activation } : null;
  // Der Unterpunkt der ersten Aktion hat selbst einen Preis: er steht als eigene Aktion da, die schlichte entfällt.
  const labelPriced = act !== null && !healFound && (!uses || ownerAct !== null) && actUnit?.label !== undefined && pricedAt(actUnit) !== null;
  if (plainAct && act && ownerAct && !healFound) outdated.push({ was: { t: 'action', activation: act.activation, uses: usesId } });
  if (plainAct && !actTaken && (labelPriced || partPrice)) outdated.push({ was: plainAct });
  if (partPrice) {
    effects.push({ t: 'optionAction', name: part.name, activation: act && !labelPriced ? act.activation : 'other', cost: partPrice });
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Aktion mit Preis', sure: act ? act.sure : 'sure', quote: quoteOf(actSentence || part.name) });
  }
  if (ownerAct && owner?.label) {
    effects.push({ t: 'optionAction', name: owner.label, activation: ownerAct.activation, cost: { uses: usesId, n: 1 } });
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Aktion im Kampf', sure: ownerAct.sure, quote: ownerAct.quote });
  }
  if (act && !actTaken && !partPrice && !labelPriced) {
    const foreignHeal = healFound && !uses ? foreignCostOf(actSentence, own)?.uses : undefined;
    const e: Effect = uses && !ownerAct ? { t: 'action', activation: act.activation, uses: usesId } : { t: 'action', activation: act.activation, ...(foreignHeal ? { uses: foreignHeal } : {}) };
    if (healFound && e.t === 'action') e.heal = healFound.heal;
    effects.push(e);
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Aktion im Kampf', sure: act.sure, quote: act.quote });
    if (act.sure === 'unsure') hints.push({ code: 'activation-unsure', text: `Aktionsart unsicher: „${act.quote}“.`, at: part.name });
    if (healFound) {
      fields.push({ path: `effects[${effects.length - 1}].heal`, label: 'Heilwirkung', sure: healFound.sure, quote: healFound.quote });
      if (healFound.sure === 'unsure') hints.push({ code: 'heal-unsure', text: `Heilwirkung unsicher: „${healFound.quote}“ – bitte prüfen.`, at: part.name });
    }
  } else if (healFound) {
    hints.push({ code: 'heal-unsure', text: `Heilwirkung erkannt („${healFound.quote}“), aber keine Aktionsart – bitte im Baustein eine Aktion mit Heilwirkung anlegen.`, at: part.name });
  }
  resourceEffects(part, units, freeText, uses ? usesId : null, lang, effects, fields, own, ownerAct ? owner?.label : undefined);
  // Rettungswurf-SG („DC equals 8 plus your Wisdom modifier and Proficiency Bonus“, „against your spell save DC“):
  // gilt auch, wenn das Merkmal nur zeitweise wirkt – er wird nur angezeigt.
  const dcFound = parseSaveDc(all);
  if (dcFound) {
    effects.push(dcFound.effect);
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Rettungswurf-SG', sure: dcFound.effect.ability || dcFound.fromChoice ? 'sure' : 'unsure', quote: dcFound.quote });
    if (dcFound.alt && dcFound.effect.ability && dcFound.effect.ability !== 'spell') {
      hints.push({ code: 'field-unsure', text: `Rettungswurf-SG: mit ${ABILITIES.find((a) => a.key === dcFound.effect.ability)?.label ?? dcFound.effect.ability} gerechnet, wahlweise ${ABILITIES.find((a) => a.key === dcFound.alt)?.label ?? dcFound.alt} – im Baustein umstellbar.`, at: part.name });
    }
  }
  if (!uses && /\bpool\b|\bvorrat (?:aus|von|an) (?:\w+ )?w\d/i.test(freeText) && /\b(?:regains?|expend|spend|verbrauch|ausgeben|zurück)/i.test(freeText)) {
    hints.push({ code: 'uses-unsure', text: 'Vorrat erkannt, Größe bitte eintragen (Nutzungen im Baustein).', at: part.name });
  }
  const addChoice = (c: NonNullable<Found['choice']>, f: Pick<Found, 'label' | 'sure' | 'quote' | 'table'>) => {
    const { idBase, ...rest } = c;
    let id = idBase;
    for (let n = 2; idTaken.has(id); n++) id = `${idBase}-${n}`;
    idTaken.add(id);
    choices.push({ id, ...rest });
    if (f.table) toolTables[id] = f.table;
    fields.push({ path: `choices[${choices.length - 1}]`, label: f.label, sure: f.sure, quote: f.quote });
  };
  // Expertise: „Expertise in zwei Fertigkeiten deiner Wahl“, „Choose two of your skill proficiencies … Expertise“,
  // „Wähle eine der folgenden Fertigkeiten …: A, B oder C. Du hast Expertise …“ (dann nur diese).
  const firstExpertise = units.flatMap((u) => u.sentences).findIndex((x) => /\bExpertise\b/.test(x));
  let expertise = false;
  if (firstExpertise >= 0 && /\b(?:skill|fertigkeit)/i.test(all)) {
    const ss = units.flatMap((u) => u.sentences);
    const around = ss.slice(Math.max(0, firstExpertise - 1), firstExpertise + 1).join(' ');
    const n = new RegExp(String.raw`\bExpertise\b[^.]*?\bin ${COUNT_WORD} (?:weiteren |of your |deiner )?(?:Fertigkeit(?:en)?|skills?|skill proficiencies)`, 'i').exec(around)
      ?? new RegExp(String.raw`\b(?:choose|wähle)\s+${COUNT_WORD}\b`, 'i').exec(around)
      // „You gain proficiency in one of these skills of your choice: A or B. If you are already proficient …, Expertise“ /
      // „Du wirst in einer dieser Fertigkeiten deiner Wahl geübt: A oder B. Bist du bereits geübt, … Expertise“.
      ?? (PROF_OR_EXPERTISE.test(around)
        ? new RegExp(String.raw`\bin ${COUNT_WORD} (?:of (?:these|the following) |dieser |der folgenden )?(?:skills?|Fertigkeit(?:en)?)\b`, 'i').exec(around)
        : null);
    if (n?.[1]) {
      const listAt = /(?:folgenden|following|of these|dieser)[^.:]*:\s*([^.]+)/i.exec(around);
      const only = listAt?.[1] ? skillsIn(listAt[1]) : [];
      // „Übung, und wenn schon geübt, Expertise“ (Scharfsinn, Aufmerksam): Kennung bleibt 'expertise' wie früher.
      const both = PROF_OR_EXPERTISE.test(all);
      const kind: Choice['from'] = both ? { from: 'skills', profOrExpertise: true } : { from: 'skills', expertise: true };
      const from: Choice['from'] = only.length ? { ...kind, only } as Choice['from'] : kind;
      addChoice({ idBase: 'expertise', label: both ? 'Übung oder Expertise' : 'Expertise', count: parseNumberWord(n[1]) ?? 1, from }, { label: both ? 'Übung oder Expertise' : 'Expertise', sure: 'unsure', quote: quoteOf(n[0]) });
      expertise = true;
    }
  }
  const startsCond = /^(?:while|whenever|when|if|solange|während|wenn|wann immer|sobald|falls)\b/i;
  for (const u of units) {
    if (u.mode === 'option') continue;
    /** Zeitweise Wirkungen eines Unterpunkts unter einer bedingten Einleitung – werden ein kurzer Hinweis. */
    const dropped: Effect[] = [];
    for (const [si, s] of u.sentences.entries()) {
      const activated = parseActivation(s, lang) !== null;
      const temporary = u.mode === 'conditional' || conditional(s) || activated;
      const firm = temporary && u.mode !== 'conditional' && !u.lead && !activated ? firmEffectsOf(s, lang) : null;
      for (const was of ignoredResistances(s, lang)) outdated.push({ was });
      // Früher galt für die Figur, was der Satz nur ihren Verbündeten gibt.
      if (forAllies(s)) for (const f of readSentence(s, lang)) if (f.effect && SELF_TYPES.has(f.effect.t)) outdated.push({ was: f.effect });
      for (const f of effectsOfSentence(s, lang, u.sentences[si + 1])) {
        if (expertise && f.choice?.idBase === 'skills') continue;
        if (f.was && f.effect) outdated.push({ was: f.was, now: f.effect });
        else if (f.recent && f.effect) recent.push(f.effect);
        // Schild: steht oft nur in der Einleitung des Merkmals („While you aren’t wearing armor or wielding a Shield …“).
        if (f.effect?.t === 'acBase' && f.effect.shield && NO_SHIELD.test(freeText)) {
          const now: Effect = { ...f.effect, shield: false };
          outdated.push({ was: f.effect, now });
          f.effect = now;
        }
        // Dauerhafter Teil eines Satzes mit Bedingung („You have Resistance to X, and whenever …“, Aura mit „You and your allies“).
        if (f.effect && firm?.has(JSON.stringify(f.effect))) {
          effects.push(f.effect);
          recent.push(f.effect);
          fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: f.sure, quote: f.quote });
          continue;
        }
        // Wurf-Regeln „wann immer du … würfelst“ (Mindestwurf, Bonus, Aura) gelten dauerhaft – nur nicht unter einer
        // zeitweisen Einleitung oder als Aktion. Ein Vorteil unter Bedingung bleibt, mit der Bedingung als Hinweis.
        if (f.effect && (f.effect.t === 'rollFloor' || f.effect.t === 'checkBonus' || f.effect.t === 'saveBonusAbility') && u.mode !== 'conditional' && !u.lead && !activated && !rollConditional(s)) {
          effects.push(f.effect);
          fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: f.sure, quote: f.quote });
          continue;
        }
        if (f.effect?.t === 'advantage' && temporary) {
          const note = f.effect.note ?? (u.mode === 'conditional' || u.lead ? `zeitweise (${u.label ?? part.name})` : f.quote);
          const e: Effect = { ...f.effect, note };
          if (!effects.some((x) => JSON.stringify(x) === JSON.stringify(e))) {
            effects.push(e);
            fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: 'unsure', quote: f.quote });
          }
          continue;
        }
        if (f.effect) {
          const keep = PERSISTENT_ALWAYS.has(f.effect.t)
            && !(f.effect.t === 'prof' && (startsCond.test(s) || u.mode === 'conditional'))
            // Unter „… gain the following benefits“ mit Bedingung gilt nichts dauerhaft (außer RK ohne Rüstung).
            && !(u.lead && f.effect.t !== 'acBase')
            // RK-Bonus als Reaktion oder nur gegen einen Angriff („Reed Shield“) gilt nicht dauerhaft.
            && !((f.effect.t === 'acBonus' || f.effect.t === 'acBonusUnarmored') && (parseActivation(s, lang) !== null || TEMP_AC.test(s)));
          if (temporary && !keep && f.effect.t !== 'note') {
            tempEffects.push(f.effect);
            if (u.lead && u.label) dropped.push(f.effect);
            continue;
          }
          // TP je Stufe höchstens einmal je Teil: der Folgesatz („thereafter … additional 2“) bestätigt nur.
          const hpBefore = f.effect.t === 'hpPerLevel' ? effects.find((x): x is Extract<Effect, { t: 'hpPerLevel' }> => x.t === 'hpPerLevel') : undefined;
          if (hpBefore && f.effect.t === 'hpPerLevel') {
            if (hpBefore.amount !== f.effect.amount) hints.push({ code: 'field-unsure', text: `TP je Stufe: ${hpBefore.amount} und ${f.effect.amount} genannt – ${hpBefore.amount} eingetragen, bitte prüfen.`, at: part.name });
            continue;
          }
          effects.push(f.effect);
          fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: f.sure, quote: f.quote });
        } else if (f.choice && !temporary) addChoice(f.choice, f);
        // Eine Wirkung, die trotz Bedingung im Baustein steht, behält ihren Hinweis.
        if (f.hint && (!temporary || (f.effect && f.effect.t !== 'note'))) hints.push({ ...f.hint, at: part.name });
      }
    }
    if (dropped.length && u.label) {
      const text = `Nur zeitweise (${u.label}): ${[...new Set(dropped.map((e) => effectText(e).replace(/\.+$/, '')))].join(', ')}.`;
      if (!effects.some((e) => e.t === 'note' && e.text === text)) {
        effects.push({ t: 'note', text });
        fields.push({ path: `effects[${effects.length - 1}]`, label: 'Zeitweise (Hinweis)', sure: 'sure', quote: quoteOf(u.sentences.join(' ')) });
      }
    }
  }
  // Zusätzlicher Schaden, kritischer Bereich, Boni auf Zauber, Einstimmungen (pasteDamage).
  let activated = false;
  for (const [ui, u] of free.entries()) {
    const end = free.findIndex((x, k) => k > ui && x.label !== undefined);
    const after = u.label ? [] : free.slice(ui + 1, end < 0 ? undefined : end).flatMap((x) => x.sentences);
    const starts = u.sentences.some((x) => parseActivation(x, lang) !== null && /\bfor (?:\d+|one|ten) (?:minutes?|hours?)\b|\buntil\b|\blasts\b|\b(?:Minuten?|Stunden?) lang\b|\bbis\b/i.test(x));
    for (const f of damageEffectsOf({ sentences: u.sentences, name: u.label ?? part.name, temporary: u.mode === 'conditional' || starts || (activated && !u.label), ...(u.leadText ? { lead: u.leadText } : {}), own, after }, damageReaders(lang))) {
      effects.push(f.effect);
      fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: f.sure, quote: quoteOf(f.quote) });
    }
    if (starts) activated = true;
  }
  // „Expertise in those two skills“ / „Expertise in one of those skills“: aus der Fertigkeitenwahl desselben Teils.
  const thoseExp = /\bExpertise in (one of|both of|both|those|these|the chosen)(?: (?:those|these|the chosen))?(?: (two|three|four))? skills?\b/i.exec(all)
    ?? /\bExpertise in (einer|beiden|diesen|den gewählten)(?: dieser| davon)?(?: (zwei|drei|vier))? Fertigkeiten\b/i.exec(all);
  const skillPick = choices.find((c) => c.from.from === 'skills' && !c.from.expertise && !c.from.profOrExpertise);
  if (thoseExp && skillPick && !expertise && skillPick.from.from === 'skills') {
    const one = /^(?:one of|einer)$/i.test(thoseExp[1]!);
    const count = one ? 1 : thoseExp[2] ? parseNumberWord(thoseExp[2]) ?? 1 : typeof skillPick.count === 'number' ? skillPick.count : 1;
    const from: Choice['from'] = skillPick.from.only ? { from: 'skills', expertise: true, only: [...skillPick.from.only] } : { from: 'skills', expertise: true };
    addChoice({ idBase: 'expertise', label: 'Expertise', count, from }, { label: 'Expertise', sure: 'sure', quote: quoteOf(thoseExp[0]) });
  }
  // Fette Etiketten nach „… one of the following options of your choice“: eine Listenwahl, jede Möglichkeit mit den
  // Wirkungen ihres eigenen Absatzes. Fällt die Wahl bei jeder Nutzung neu („Whenever you activate your Rage …“), bleibt
  // sie Text (mit Hinweis).
  for (const [gi, g] of groups.entries()) {
    const pick = OPTION_PICK.exec(g.lead) ?? (g.table ? TABLE_PICK.exec(g.lead) : null);
    if (!pick) continue;
    const opts = g.table ? tableOptions(g.table, lang) : units.filter((u) => u.group === gi && u.label).map((u) => ({ label: u.label!, ...optionEffects(u.sentences, lang, u.label!) }));
    if (opts.length < 2 || opts.some((o) => o.label.split(/\s+/).length > 6)) continue;
    if (perUseLead(g.lead, pick.index, lang)) {
      hints.push({ code: 'field-unsure', text: `„${part.name}“: die Möglichkeit wird bei jedem Einsatz gewählt – bleibt Text.`, at: part.name });
      continue;
    }
    const ids = new Set<string>();
    const options: ChoiceOption[] = opts.map((o, k) => {
      let id = slugOf(o.label) || `option-${k + 1}`;
      for (let n = 2; ids.has(id); n++) id = `${slugOf(o.label) || `option-${k + 1}`}-${n}`;
      ids.add(id);
      const out: ChoiceOption = { id, label: o.label, effects: o.effects };
      // Kennungen der Wahlen in einer Möglichkeit sind auf der Seite eindeutig: mit der Möglichkeit davor.
      if (o.choices.length) out.choices = o.choices.map((c) => ({ ...c, id: `${id}-${c.id}`.slice(0, 40).replace(/-+$/, '') }));
      return out;
    });
    const count = parseNumberWord(pick[1] ?? 'one') ?? 1;
    addChoice({ idBase: slugOf(part.name) || 'options', label: part.name, count, from: { from: 'list', options } }, { label: 'Wahl aus Möglichkeiten', sure: options.some((o) => o.effects.length || o.choices?.length) ? 'sure' : 'unsure', quote: quoteOf(g.lead) });
  }
  // Attribut ohne Rettungswurf-Übung wählen, dann „Increase the chosen ability score by 1“ /
  // „Wähle ein Attribut, in dem du keine Übung bei Rettungswürfen hast. Erhöhe den gewählten Attributswert um 1“.
  const pickAb = /\bChoose (?:one|an) ability(?: score)?\b[^.]*\.\s*Increase (?:the|that) chosen ability(?: score)? by (\d+)/i.exec(all)
    ?? /\bWähle (?:ein|einen) Attribut(?:swert)?\b[^.]*\.\s*Erhöhe (?:den|das|diesen) gewählten (?:Attribut(?:swert)?|Wert) um (\d+)/i.exec(all);
  if (pickAb?.[1] && !choices.some((c) => c.from.from === 'abilities')) {
    const from: Choice['from'] = { from: 'abilities', amount: Number(pickAb[1]) };
    addChoice({ idBase: 'ability', label: 'Attributswert', count: 1, from }, { label: 'Attributswahl', sure: 'sure', quote: quoteOf(pickAb[0]) });
  }
  // Obergrenze im Folgesatz („Kein Attribut kann dadurch einen Wert von 20 überschreiten.“)
  const cap = /\bWert von (\d+) (?:nicht )?überschreiten|\bcan't (?:be increased above|exceed) (\d+)|\bmaximum of (\d+)|\b(?:bis )?maximal (?:auf )?(\d+)/i.exec(all);
  if (cap) for (const c of choices) if (c.from.from === 'abilities' && c.from.max === undefined) c.from.max = Number(cap[1] ?? cap[2] ?? cap[3] ?? cap[4]);
  return { effects, choices, fields, hints, toolTables, temporary: tempEffects, outdated: [...outdated, ...tempEffects.map((was) => ({ was }))], recent };
}

/** Erste Nutzungen der freien Sätze eines Merkmals; `durations`: auch „… bis zur nächsten Rast“ zählt (frühere Lesung). */
function usesOfUnits<U extends { sentences: string[] }>(free: readonly U[], lang: PasteLang, durations: boolean): { uses: NonNullable<ReturnType<typeof parseUses>>; unit: U; sentence: string } | null {
  const read = (s: string): ReturnType<typeof parseUses> => {
    const r = parseUses(s, lang);
    return r?.duration && !durations ? null : r;
  };
  for (const u of free) {
    const ss = u.sentences;
    for (let i = 0; i < ss.length; i++) {
      const one = ss[i]!;
      // „only once per turn, you can use it a number of times equal to … Long Rest“ nennt beides: dann zählt die Rast.
      if (/\b(?:per turn|on each of your turns|pro zug|in jedem deiner züge)\b/i.test(one) && !/\ba number of times equal to\b[^.]*\bRest\b/i.test(one)) continue;
      let uses = read(one);
      // Anzahl und Rast in zwei Sätzen desselben Absatzes: „You can use this feature twice. You regain … Long Rest.“
      const next = ss[i + 1];
      if (!uses && next !== undefined && /\b(?:regain|zurück)\b/i.test(next) && read(next) === null) uses = read(`${one} ${next}`);
      if (uses) return { uses, unit: u, sentence: one };
    }
  }
  return null;
}

/** „levels 7 (five dice total) and 15 (six dice total)“ / „Stufe 7 (insgesamt fünf)“ → Anzahl je Stufe. */
function countSteps(sentences: readonly string[]): { level: number; count: number; quote: string }[] {
  const out: { level: number; count: number; quote: string }[] = [];
  for (const sen of sentences) {
    if (!/\blevels?\b|stufen?\b/i.test(sen)) continue;
    for (const m of sen.matchAll(/\b(\d{1,2}) \((?:insgesamt )?(\w+)(?: [\wäöü]+)?(?: (?:total|insgesamt))?\)/gi)) {
      const level = Number(m[1]);
      const n = parseNumberWord(m[2]!);
      if (n && level >= 1 && level <= 20 && !out.some((x) => x.level === level)) out.push({ level, count: n, quote: quoteOf(sen) });
    }
  }
  return out.sort((a, b) => a.level - b.level);
}

/** Wirkungsarten, die ein dauerhafter Satzteil gibt, auch wenn der Rest des Satzes eine Bedingung hat. */
const FIRM_TYPES = new Set<Effect['t']>(['resist', 'conditionImmune', 'prof', 'sense', 'speed', 'speedEqual']);
const OWN_AURA = /\b[Yy]ou and (?:your |any )?(?:allies|ally|friendly creatures)\b[^.;]*?\bwhile (?:you[’']re |they[’']re )?in (?:your|the) (?:Aura|aura)\b|\b[Dd]u und deine Verbündeten\b[^.;]*?\bin deiner Aura\b/;

/**
 * Dauerhafte Wirkungen eines Satzes mit Bedingungswort (als JSON): der Hauptsatz vor „, and whenever …“ und eine Aura, in
 * der die Figur selbst immer steht. Alles andere bleibt zeitweise.
 */
function firmEffectsOf(s: string, lang: PasteLang): Set<string> {
  const cut = /(?:,|;) (?:and|und) (?=(?:when(?:ever)?|while|if|wenn|wann immer|solange|falls)\b)/i.exec(s);
  const head = OWN_AURA.test(s) ? s : cut ? s.slice(0, cut.index) : '';
  if (!head || (head !== s && (conditional(head) || !/^(?:(?:In addition|Also|Additionally|Moreover|Zudem|Außerdem),? )?(?:You|Your|Du|Dein)\b/i.test(head)))) return new Set();
  return new Set(effectsOfSentence(head, lang).flatMap((f) => (f.effect && FIRM_TYPES.has(f.effect.t) ? [JSON.stringify(f.effect)] : [])));
}

/** Resistenzen, die frühere Fassungen aus „ignores Resistance to X damage“ lasen (zum Zurücknehmen). */
function ignoredResistances(s: string, lang: PasteLang): Effect[] {
  const re = lang === 'en' ? /\bResistance to (.+?) damage\b/i : /\bResistenz gegen (.+?schaden)\b/i;
  const m = re.exec(s);
  if (!m?.[1] || !(IGNORES.test(s.slice(0, m.index)) || IGNORED_AFTER.test(s.slice(m.index + m[0].length)))) return [];
  const damage = damageIn(m[1], lang);
  return damage.length ? [{ t: 'resist', damage }] : [];
}

/**
 * Vorräte (domain/pasteResources): Nutzung gegen Platz bzw. Vorrat zurückholen, Plätze zurückholen, bei der Initiative
 * auffüllen, Möglichkeiten mit Preis als eigene Aktion. Nur feste Satzformeln; jede Wirkung höchstens einmal.
 */
function resourceEffects(part: PastePart, units: readonly { sentences: string[]; mode: string; label?: string }[], freeText: string, ownUses: string | null, lang: PasteLang, effects: Effect[], fields: InferredField[], own: readonly OwnPool[] = [], done?: string): void {
  const push = (e: Effect, label: string, quote: string) => {
    if (effects.some((x) => JSON.stringify(x) === JSON.stringify(e))) return;
    effects.push(e);
    fields.push({ path: `effects[${effects.length - 1}]`, label, sure: 'sure', quote: quoteOf(quote) });
  };
  const free = units.filter((u) => u.mode !== 'option' && !u.label).flatMap((u) => u.sentences);
  for (const sentence of units.filter((u) => u.mode !== 'option').flatMap((u) => u.sentences)) {
    const r = parseRefill(sentence, own);
    const e = r ? refillEffect(r, ownUses) : null;
    if (e && r) push(e, 'Nutzung zurückholen', r.quote);
    const back = parsePoolRestore(sentence);
    if (back && ownUses) push({ t: 'refill', target: back.target, by: { uses: ownUses, cost: 1 }, amount: back.amount }, 'Vorrat zurück nach Rast', sentence);
    const init = parseOnInitiative(sentence, own);
    const target = init ? init.target ?? ownUses : null;
    // Hat das Merkmal eigene Nutzungen („Once you use this feature …“), füllt es den fremden Vorrat nicht bei jeder
    // Initiative auf: der Knopf am Bogen verbraucht keine Nutzung – dann bleibt es Text.
    if (init && target && ownUses && target !== ownUses) continue;
    if (init && target) push({ t: 'onInitiative', target, refillTo: init.refillTo }, 'Bei Initiative auffüllen', init.quote);
  }
  // Satzgrenzen zerschneiden „Zauberplatz des 1. Grades“ – daher im ganzen Text.
  const plainText = units.filter((u) => u.mode !== 'option').flatMap((u) => u.sentences).join(' ');
  const toSlot = parsePoolToSlot(plainText);
  if (toSlot) push({ t: 'slotRecovery', upTo: toSlot.level, maxLevel: toSlot.level, ...(ownUses ? { uses: ownUses } : {}), cost: { uses: toSlot.pool, n: 1 } }, 'Platz gegen Vorrat', plainText);
  const rec = parseSlotRecovery(free.join(' '));
  if (rec) {
    const { quote, ...spec } = rec;
    push({ t: 'slotRecovery', ...spec, ...(ownUses ? { uses: ownUses } : {}) }, 'Zauberplätze zurückholen', quote);
  }
  // Punkte ⇄ Plätze (Quelle der Magie): Tabelle „Zauberplatzgrad | Zaubereipunktekosten | Min. Zaubererstufe“.
  for (const b of part.blocks) {
    if (b.type !== 'table') continue;
    const conv = convertTable(b.head ? b.head.map(inlineText) : [], b.rows.map((r) => r.map(inlineText)));
    if (conv) push({ t: 'convert', from: conv.pool, to: 'slots', table: conv.table }, 'Punkte und Plätze umwandeln', b.caption ?? conv.pool);
  }
  // Möglichkeiten mit Preis: fette Unterpunkte („Flurry of Blows: … expend 1 Focus Point …“, „Trip (Cost: 1d6)“).
  const below = DESCRIBED_BELOW.test(freeText);
  for (const u of units) {
    if (!u.label) continue;
    const text = u.sentences.join(' ');
    const dice = labelCost(u.label);
    if (dice) {
      push({ t: 'optionAction', name: dice.name, activation: 'other', text: `kostet ${dice.cost}` }, 'Möglichkeit mit Preis', u.label);
      continue;
    }
    // Der Unterpunkt steht schon als Aktion mit den eigenen Nutzungen bzw. als Knopf für TP mit diesem Preis da.
    if (u.label === done) continue;
    const cost = u.sentences.map((x) => parseOptionCost(x, own)).find((x) => x !== null) ?? (below && ownUses ? { uses: ownUses, n: 1 } : null);
    const act = u.sentences.map((x) => parseActivation(x, lang)).find((x) => x !== null)?.activation ?? null;
    if (cost && effects.some((e) => (e.t === 'tempHp' || e.t === 'healFrom') && e.label === u.label && e.uses === cost.uses)) continue;
    if (cost && (act || u.sentences.some((x) => parseOptionCost(x, own) !== null))) push({ t: 'optionAction', name: u.label, activation: act ?? 'other', cost }, 'Möglichkeit mit Preis', text);
  }
  void part;
}

/**
 * Wirkungen eines Teils, die nur zeitweise gelten (Bedingung, Aktivierung, „… gain the following benefits“). Für das
 * Nachbessern: eine solche Wirkung, die als Dauerwirkung im Baustein steht, gilt vermutlich nur zeitweise. Rein.
 */
export function temporaryEffectsOfPart(part: PastePart, lang: PasteLang): Effect[] {
  const r = partRule(part, 0, lang, new Set());
  const kept = new Set(r.effects.map((e) => JSON.stringify(e)));
  return r.temporary.filter((e) => !kept.has(JSON.stringify(e)));
}

// ---------------------------------------------------------------- Seiten nachschlagen

const titleKeys = (p: Page): string[] => [p.title, ...p.aliases].map(nameKey);

/**
 * Namensverzeichnis je Seitenliste (Titel und Zweitnamen → Seiten in Reihenfolge der Liste). Seitenlisten gelten als
 * unveränderlich (ws.all() liefert bis zur nächsten Änderung dieselbe Liste); die Länge sichert zusätzlich ab. Spart
 * beim Großimport das wiederholte Durchgehen aller Seiten.
 */
const NAME_INDEX = new WeakMap<readonly Page[], { length: number; index: Map<string, Page[]> }>();

function nameIndex(pages: readonly Page[]): Map<string, Page[]> {
  const cached = NAME_INDEX.get(pages);
  if (cached && cached.length === pages.length) return cached.index;
  const index = new Map<string, Page[]>();
  for (const p of pages) {
    for (const k of new Set(titleKeys(p))) {
      if (!k) continue;
      const list = index.get(k);
      if (list) list.push(p);
      else index.set(k, [p]);
    }
  }
  NAME_INDEX.set(pages, { length: pages.length, index });
  return index;
}

/** Lebende Seiten eines Bereichs mit diesem Titel oder Zweitnamen (ohne Groß/klein). */
export function pagesNamed(pages: readonly Page[], area: ShelfArea | null, name: string): Page[] {
  const k = nameKey(name);
  if (!k) return [];
  const hits = nameIndex(pages).get(k) ?? [];
  return hits.filter((p) => p.deletedAt === null && !p.isTemplate && (area === null || p.area === area));
}

/** Kennung der einzigen passenden Seite; null = keine oder mehrdeutig. */
export function uniquePage(pages: readonly Page[], area: ShelfArea | null, name: string): string | null {
  const hits = pagesNamed(pages, area, name);
  return hits.length === 1 ? hits[0]!.id : null;
}

/** Hat die Seite einen Regelbaustein dieser Art (oben oder eingebettet)? */
const hasRule = (p: Page, variant: RuleBlock['variant']): boolean => blockSources(p).some((b) => b.kind === 'rule' && b.rule.variant === variant);

/**
 * Gedruckter Talent-Wert eines Hintergrunds („Lucky“, „Magic Initiate (Druid)“) → Talentseite und Klasse der
 * Zauberliste. Talentseite: Titel oder Zweitname im Regelwerk, eindeutig – zuerst unter Seiten mit Talent-Baustein,
 * sonst die einzige Seite dieses Namens. Zusatz in Klammern: eindeutige Klassenseite gleichen Namens → `param`.
 */
export function featRefOf(printed: string, pages: readonly Page[]): { name: string; note: string; ref: { page: string; param?: string } | null; ambiguous: boolean } {
  const value = printed.replace(/^\s*:\s*/, '').trim();
  const name = value.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const note = value.slice(name.length).trim();
  const hits = pagesNamed(pages, 'rules', name);
  const feats = hits.filter((p) => hasRule(p, 'feat'));
  const page = feats.length === 1 ? feats[0]! : feats.length === 0 && hits.length === 1 ? hits[0]! : null;
  if (!page) return { name, note, ref: null, ambiguous: feats.length > 1 || (feats.length === 0 && hits.length > 1) };
  const inner = /^\(([^)]*)\)$/.exec(note)?.[1]?.trim() ?? '';
  const classes = inner ? pagesNamed(pages, 'rules', inner).filter((p) => hasRule(p, 'class')) : [];
  return { name, note, ref: classes.length === 1 ? { page: page.id, param: classes[0]!.id } : { page: page.id }, ambiguous: false };
}

/** Gegenstandsseite (Bereich Gegenstände) zu einem Namen, eindeutig – für die Startausrüstung. */
export const itemFinder = (pages: readonly Page[]) => (name: string): { id: string; title: string } | null => {
  const hits = pagesNamed(pages, 'items', name);
  return hits.length === 1 ? { id: hits[0]!.id, title: hits[0]!.title } : null;
};

/** Startausrüstung aus dem Wert der Kopfzeile in den Baustein (wenn lesbar); sonst ein Hinweis. */
function equipmentFrom(h: Header | undefined, pages: readonly Page[] | undefined, rule: BackgroundRule | ClassRule, fields: InferredField[], hints: PasteHint[]): void {
  if (!h || !h.value.trim()) {
    hints.push(missing('equipment', 'Startausrüstung nicht gefunden.'));
    return;
  }
  const r = equipOptionsFromText(h.value, itemFinder(pages ?? []));
  if (!r.options.length) {
    hints.push(missing('equipment', 'Startausrüstung nicht lesbar – sie bleibt Text; im Baustein selbst eintragen, falls gewünscht.'));
    return;
  }
  rule.equipment = r.options;
  fields.push({ path: 'equipment', label: 'Startausrüstung', sure: r.unsure.length || !r.marked ? 'unsure' : 'sure', quote: quoteOf(h.value) });
  if (r.unsure.length) hints.push({ code: 'field-unsure', text: `Startausrüstung: ohne Gegenstandsseite (nur Name): ${r.unsure.join(', ')}.`, at: 'equipment' });
}

// ---------------------------------------------------------------- Kopf-Bausteine

const RULE_LABEL: Record<RuleBlock['variant'], string> = {
  class: 'Klasse', subclass: 'Unterklasse', species: 'Spezies', background: 'Hintergrund', feat: 'Talent', feature: 'Fähigkeit', item: 'Gegenstand',
};
void RULE_LABEL;

const missing = (at: string, text: string): PasteHint => ({ code: 'field-missing', text, at });

/** Kopf der Namensspalte: „Spells“, „Domain Spells“, „Circle Spells“, „Oath Spells“, „Zauber“ … */
const SPELL_NAMES_HEAD = /^(?:spells|zauber|(?:prepared|domain|circle|oath|expanded|patron|subclass|bonus)\s+spells|vorbereitete zauber|(?:domänen|zirkel|eid|eides|erweiterte|bonus)zauber)$/i;
/** Erste Spalte als Zaubergrad (Regeln 2014, Hexenmeister „Spell Level | Spells“). */
const GRADE_HEAD = /^(?:spell\s+level|zaubergrad|grad(?:\s+des\s+zaubers)?)$/i;
/** Erste Spalte als Stufe („Cleric Level“, „Level“, „Stufe“ …). */
const LEVEL_HEAD = /(?:level|stufe)$|^stufe\b/i;

/** Halbzauberer: Zaubergrad → Klassenstufe (Grad 1 ab 1 → 3, 2 → 5, 3 → 9, 4 → 13, 5 → 17). */
const HALF_CASTERS = /^(?:paladin|ranger|artificer|waldläufer)$/i;
const GRADE_FULL: Record<number, number> = { 1: 3, 2: 3, 3: 5, 4: 7, 5: 9, 6: 11, 7: 13, 8: 15, 9: 17 };
const GRADE_HALF: Record<number, number> = { 1: 3, 2: 5, 3: 9, 4: 13, 5: 17 };

interface SpellRow {
  level: number;
  names: string[];
  quote: string;
  /** Nummer der Tabelle (mehrere Listen zur Wahl, z. B. je Gelände). */
  table: number;
  /** Erste Spalte war ein Zaubergrad (in eine Stufe umgerechnet). */
  grade: boolean;
}

/**
 * Tabellen immer vorbereiteter Zauber: Überschrift/Titel auf „Spells“/„Zauber“ (auch „Circle Spells“, „Oath Spells“;
 * „Spell“ in der Einzahl nur mit einer Stufen- oder Grad-Spalte davor), Spalte 1 Stufe, Spalte 2 Zauber. Regeln 2014:
 * Spalte 1 als Zaubergrad („Spell Level“) wird in die Stufe umgerechnet, ab der der Grad zur Verfügung steht
 * (`half`: Halbzauberer); Stufen 1/2 gelten ab 3 (Unterklassen beginnen in den Regeln 2024 auf Stufe 3).
 */
function spellTables(blocks: readonly PasteBlock[], half = false): SpellRow[] {
  const out: SpellRow[] = [];
  let table = 0;
  for (const b of blocks) {
    if (b.type !== 'table') continue;
    const head = (b.head ?? []).map((c) => inlineText(c));
    const first = head[0] ?? '';
    const grade = GRADE_HEAD.test(first);
    const levelCol = grade || LEVEL_HEAD.test(first);
    const titled = /(spells|zauber)\s*$/i.test(b.caption ?? '') || head.some((h) => SPELL_NAMES_HEAD.test(h))
      || (levelCol && head.slice(1).some((h) => /^spell$/i.test(h)));
    if (!titled) continue;
    // Zaubertabelle mit Plätzen (Drittel-Zauberer: „Prepared Spells“ als Anzahl) – keine Namensliste.
    if (head.some((h) => slotGradeOfName(h) !== null || /^(?:cantrips|zaubertricks)/i.test(h))) continue;
    table++;
    for (const r of b.rows) {
      const lvl = /^(\d+)/.exec(inlineText(r[0] ?? []));
      if (!lvl?.[1]) continue;
      const n = Number(lvl[1]);
      const level = grade ? ((half ? GRADE_HALF : GRADE_FULL)[n] ?? n) : Math.max(n, 3);
      const names = r.slice(1).flatMap((c) => splitList(inlineText(c))).filter((x) => !/^[—–-]$/.test(x) && !/^\d+$/.test(x));
      if (names.length) out.push({ level, names, quote: quoteOf(r.map((c) => inlineText(c)).join(' | ')), table, grade });
    }
  }
  return out;
}

function subclassHead(entry: PasteEntry, pages: readonly Page[] | undefined, hints: PasteHint[]): InferredRule {
  const rule: SubclassRule = emptyRule('subclass') as SubclassRule;
  const fields: InferredField[] = [];
  const half = HALF_CASTERS.test(entry.parentName?.trim() ?? '');
  const rows = spellTables(entry.blocks, half);
  if (rows.some((r) => r.grade) && !entry.parentName) {
    hints.push({ code: 'field-unsure', text: 'Zauberliste nach Zaubergrad: Stufen wie bei einem Vollzauberer angenommen (Grad 1–2 ab Stufe 3, 3 ab 5, 4 ab 7, 5 ab 9) – bitte prüfen.' });
  }
  // Mehrere Listen mit denselben Stufen (Zirkel des Landes: je Gelände eine): alle eingetragen, Wahl bleibt beim Spielleiter.
  const tables = new Set(rows.map((r) => r.table));
  if (tables.size > 1 && rows.some((a) => rows.some((b) => b.table !== a.table && b.level === a.level))) {
    hints.push({ code: 'field-unsure', text: `${tables.size} Zauberlisten zur Wahl (z. B. je Gelände) – alle als immer vorbereitet eingetragen; nicht gewählte im Baustein entfernen.` });
  }
  for (const row of rows) {
    // „Protection from Evil and Good“ kommt als zwei Stücke aus der Zelle; „Detect Magic*“ mit Fußnotenzeichen.
    const named = pages ? spellNamesOf(row.names.join(', '), pages) : row.names.map((name) => ({ name, id: null }));
    for (const { name, id } of named) {
      if (id) {
        rule.effects.push({ t: 'spell', spell: id, mode: 'prepared', level: row.level });
        fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Immer vorbereiteter Zauber', sure: 'sure', quote: row.quote });
      } else {
        const text = `Immer vorbereitet ab Stufe ${row.level}: ${name}`;
        rule.effects.push({ t: 'note', text, level: row.level });
        fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Zauber (Hinweis)', sure: 'unsure', quote: row.quote });
        hints.push({ code: 'field-missing', text: `Zauber „${name}“ nicht im Bereich Zauber gefunden – als Hinweis eingetragen.`, at: name });
      }
    }
  }
  return { rule, fields };
}

function speciesHead(entry: PasteEntry, hs: Header[], hints: PasteHint[], values: PasteValue[]): InferredRule {
  const rule = emptyRule('species') as SpeciesRule;
  const fields: InferredField[] = [];
  const size = hs.find((h) => h.key === 'size');
  const sizes = size ? sizesIn(size.value) : [];
  if (size && sizes.length) {
    rule.size = sizes;
    fields.push({ path: 'size', label: 'Größe', sure: 'sure', quote: quoteOf(size.value) });
  } else hints.push(missing('size', 'Größe nicht gefunden – Vorgabe Mittelgroß.'));
  const speed = hs.find((h) => h.key === 'speed');
  const len = speed ? lengthIn(speed.value) : null;
  if (speed && len) {
    rule.speed = len.meters;
    fields.push({ path: 'speed', label: 'Bewegungsrate', sure: 'sure', quote: quoteOf(speed.value) });
  } else hints.push(missing('speed', 'Bewegungsrate nicht gefunden – Vorgabe 9 Meter.'));
  const type = hs.find((h) => h.key === 'creature-type');
  if (type && type.value) {
    rule.creatureType = type.value;
    fields.push({ path: 'creatureType', label: 'Kreaturentyp', sure: 'sure', quote: quoteOf(type.value) });
  } else hints.push(missing('creatureType', 'Kreaturentyp nicht gefunden – Vorgabe Humanoide.'));
  for (const h of hs) if (h.key !== 'feat') values.push({ key: h.key, value: h.value, sure: 'sure', quote: quoteOf(`${h.label}: ${h.value}`) });
  void entry;
  return { rule, fields };
}

function backgroundHead(entry: PasteEntry, hs: Header[], pages: readonly Page[] | undefined, hints: PasteHint[], values: PasteValue[]): InferredRule {
  const rule = emptyRule('background') as BackgroundRule;
  const fields: InferredField[] = [];
  const ab = hs.find((h) => h.key === 'ability-scores');
  const abil = ab ? abilitiesIn(ab.value) : [];
  if (ab && abil.length) {
    rule.abilities = abil;
    fields.push({ path: 'abilities', label: 'Attributswerte', sure: abil.length === 3 ? 'sure' : 'unsure', quote: quoteOf(ab.value) });
  } else hints.push(missing('abilities', 'Attributswerte nicht gefunden.'));
  const feat = hs.find((h) => h.key === 'feat');
  if (feat) {
    const f = featRefOf(feat.value, pages ?? []);
    if (f.ref) {
      rule.feat = f.ref;
      fields.push({ path: 'feat', label: 'Talent', sure: 'sure', quote: quoteOf(feat.value) });
    } else hints.push({ code: 'field-missing', text: f.ambiguous ? `Talent „${f.name}“ gibt es mehrfach im Regelwerk – bitte im Baustein wählen.` : `Talent „${f.name}“ ist keine Seite im Regelwerk – bitte im Baustein wählen.`, at: 'feat' });
  } else hints.push(missing('feat', 'Talent nicht gefunden.'));
  const sk = hs.find((h) => h.key === 'background-skills');
  const skills = sk ? skillsIn(sk.value) : [];
  if (sk && skills.length) {
    rule.effects.push({ t: 'prof', what: 'skill', ids: skills });
    fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Fertigkeiten', sure: 'sure', quote: quoteOf(sk.value) });
  } else hints.push(missing('skills', 'Fertigkeiten nicht gefunden.'));
  const tool = hs.find((h) => h.key === 'tools');
  if (tool && tool.value) {
    if (/\b(?:choose|of your choice|wähle|deiner wahl)\b/i.test(tool.value)) {
      // „Wähle eine Art von Spielset“ / „one kind of Gaming Set“ → nur Spielsets (ebenso Musikinstrumente).
      const only = toolFamilyOf(tool.value);
      rule.choices.push({ id: 'tool', label: 'Werkzeug', count: 1, from: only.length ? { from: 'tools', only } : { from: 'tools' } });
      fields.push({ path: `choices[${rule.choices.length - 1}]`, label: 'Werkzeug', sure: 'unsure', quote: quoteOf(tool.value) });
    } else {
      const t = toolOf(tool.value);
      rule.effects.push({ t: 'prof', what: 'tool', ids: [t.id] });
      fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Werkzeug', sure: t.known ? 'sure' : 'unsure', quote: quoteOf(tool.value) });
    }
  }
  equipmentFrom(hs.find((h) => h.key === 'starting-equipment'), pages, rule, fields, hints);
  for (const h of hs) if (h.key !== 'feat') values.push({ key: h.key, value: h.value, sure: 'sure', quote: quoteOf(`${h.label}: ${h.value}`) });
  void entry;
  return { rule, fields };
}

const FEAT_CATS: [RegExp, FeatCategory][] = [
  [/\bOrigin Feat\b|\bHerkunftstalent\b/i, 'origin'],
  [/\bGeneral Feat\b|\bAllgemeines Talent\b/i, 'general'],
  [/\bFighting Style Feat\b|\bKampfstil(?:-Talent|talent)?\b/i, 'fighting-style'],
  [/\bEpic Boon Feat\b|\bEpische[-\s]Gabe(?:-Talent)?\b/i, 'epic-boon'],
];

const REPEAT_LEAD = /^(?:Repeatable|Wiederholbar)\s*[.:]/i;
/** Möglichkeit (Anrufung, Manöver …), die mehrmals gewählt werden darf. */
const REPEAT_OPTION = /^(?:Repeatable|Wiederholbar)\s*[.:]?$|^(?:Repeatable|Wiederholbar)\s*[.:]\s|\b(?:gain|take|choose|select|learn) this (?:invocation|option|maneuver|[a-z]+) more than once\b|\bdiese[ns]? \p{L}+ (?:mehrmals|mehrfach|mehr als einmal) (?:erhalten|wählen|nehmen|erlernen)\b/iu;
const REPEAT_SENTENCE = [
  /\b(?:you can|you may)\s+(?:take|select|choose|gain)\s+this feat\s+more than once\b/i,
  /\bthis feat\s+(?:can|may)\s+be\s+(?:taken|selected|chosen|gained)\s+more than once\b/i,
  /\b(?:du kannst|du darfst)\s+dieses talent\s+(?:mehrmals|mehrfach|mehr als einmal)\s+(?:wählen|erhalten|nehmen|erlernen)\b/i,
  /\bdieses talent\s+(?:kann|darf)\s+(?:mehrmals|mehrfach|mehr als einmal)\s+(?:gewählt|genommen|erlernt)\s+werden\b/i,
];

/**
 * Wiederholbar nur bei einem eindeutigen Satz: eigene Zeile oder fetter Anfang „Repeatable.“/„Wiederholbar.“ oder
 * „You can take this feat more than once“ / „Du kannst dieses Talent mehrmals wählen“ – nie wegen eines „not more than
 * once per turn“ in einer Wirkung. Liefert den gedruckten Satz als Zitat, sonst null.
 */
function repeatableQuote(blocks: readonly PasteBlock[]): string | null {
  for (const b of blocks) {
    if (b.type !== 'p' && b.type !== 'h') continue;
    const first = b.c[0];
    const text = inlineText(b.c);
    if (/^(?:Repeatable|Wiederholbar)\.?$/i.test(text) || (first?.b && REPEAT_LEAD.test(inlineText(b.c.slice(0, 2))))) return quoteOf(text);
  }
  for (const t of blocks.flatMap(blockTexts)) {
    for (const sentence of splitSentences(t)) if (REPEAT_SENTENCE.some((re) => re.test(sentence))) return quoteOf(sentence);
  }
  return null;
}

/** Gedruckter Zaubername ohne Fußnotenzeichen („Detect Magic*“ → „Detect Magic“). */
const cleanSpellName = (n: string): string => n.replace(/[*†‡]+$/u, '').replace(/^(?:the|den|die|das)\s+/i, '').trim();

/**
 * Gedruckte Zaubernamen eines Satzteils („Charm Person and Mirror Image“, „A, B, and C“) → Seiten im Bereich Zauber.
 * Zuerst als Ganzes, dann an Kommas und „and/und“ geteilt; ein Stück ohne Treffer wird mit dem folgenden wieder
 * zusammengesetzt, wenn das trifft („Protection from Evil“ + „Good“). Ohne Seiten (oder ohne Treffer) bleiben die Stücke
 * als Namen (`id` null) – der Aufrufer macht daraus einen Hinweis.
 */
export function spellNamesOf(chunk: string, pages: readonly Page[] | undefined): { name: string; id: string | null }[] {
  const find = (n: string): string | null => (pages ? spellPageOf(n, pages) : null);
  const whole = cleanSpellName(chunk);
  const hit = find(whole);
  if (hit) return [{ name: whole, id: hit }];
  const pieces = chunk.split(/\s*,\s*(?:and\s+|or\s+|und\s+|oder\s+)?|\s+(?:and|und)\s+/).map(cleanSpellName).filter((x) => x !== '');
  const out: { name: string; id: string | null }[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const a = pieces[i]!;
    const id = find(a);
    const b = pieces[i + 1];
    if (!id && b !== undefined) {
      const joined = find(`${a} and ${b}`) ?? find(`${a} und ${b}`);
      if (joined) {
        out.push({ name: `${a} and ${b}`, id: joined });
        i++;
        continue;
      }
    }
    out.push({ name: a, id });
  }
  return out;
}

/** „Zauberername’s X“ → „X“ (Regelwerke nennen denselben Zauber mit und ohne Eigennamen); null = kein Name davor. */
const withoutOwner = (n: string): string | null => /^[A-ZÄÖÜ][\p{L}-]*[’'`]s\s+(.+)$/u.exec(n)?.[1] ?? null;

const OWNERLESS = new WeakMap<readonly Page[], { length: number; index: Map<string, Set<string>> }>();

/** Zauberseiten nach Namen ohne Eigennamen davor („Arcanist's Magic Aura“ → „magic aura“). */
function ownerlessIndex(pages: readonly Page[]): Map<string, Set<string>> {
  const hit = OWNERLESS.get(pages);
  if (hit && hit.length === pages.length) return hit.index;
  const index = new Map<string, Set<string>>();
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate || p.area !== 'spells') continue;
    for (const n of [p.title, ...p.aliases]) {
      const bare = withoutOwner(n);
      if (bare) index.set(nameKey(bare), (index.get(nameKey(bare)) ?? new Set()).add(p.id));
    }
  }
  OWNERLESS.set(pages, { length: pages.length, index });
  return index;
}

/**
 * Zauberseite zu einem gedruckten Namen: genau so; sonst ohne „<Name>’s“ davor (auf beiden Seiten) oder mit „Arcane“ an
 * dessen Stelle („<Name>’s Hand“ → „Arcane Hand“). Nur eindeutige Treffer; Sternchen und Apostrophe zählen nicht.
 */
export function spellPageOf(name: string, pages: readonly Page[]): string | null {
  const clean = cleanSpellName(name);
  const exact = uniquePage(pages, 'spells', clean);
  if (exact || pagesNamed(pages, 'spells', clean).length) return exact;
  const bare = withoutOwner(clean);
  if (bare) {
    const hit = uniquePage(pages, 'spells', bare) ?? uniquePage(pages, 'spells', `Arcane ${bare}`);
    if (hit) return hit;
  }
  const others = ownerlessIndex(pages).get(nameKey(bare ?? clean));
  return others?.size === 1 ? [...others][0]! : null;
}

/** „Intelligence is your spellcasting ability for this cantrip“, „your spellcasting ability for it is Intelligence“. */
function spellAbilityOf(text: string): AbilityKey | null {
  const m = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) is your spellcasting ability for (?:it|them|this|these|the|that|those)\b/i.exec(text)
    ?? /\byour spellcasting ability for (?:it|them|this (?:spell|cantrip)|these spells|those spells|the spells?|that spell) is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b/i.exec(text)
    ?? /\b(Stärke|Geschicklichkeit|Konstitution|Intelligenz|Weisheit|Charisma) ist (?:dabei |hierfür |dafür )?dein (?:Zauberattribut|Attribut zum Zauberwirken) (?:für|bei) (?:ihn|sie|diesen|diese|den|die)\b/i.exec(text)
    ?? /\bdein (?:Zauberattribut|Attribut zum Zauberwirken) (?:für|bei) (?:ihn|sie|diesen Zauber(?:trick)?|diese Zauber) ist (Stärke|Geschicklichkeit|Konstitution|Intelligenz|Weisheit|Charisma)\b/i.exec(text);
  return m?.[1] ? abilityOf(m[1]) : null;
}

/** „Bekannt: X“ / „Immer vorbereitet: X“ / „Immer vorbereitet ab Stufe n: X“ – Hinweise, wenn die Zauberseite fehlte. */
const SPELL_NOTE = /^(Bekannt|Immer vorbereitet)(?: ab Stufe (\d+))?: (.+)$/;

/**
 * Zauber-Hinweise einer Wirkungsliste auflösen, deren Seite es (inzwischen) gibt: „Bekannt: X“ → 'spell' known,
 * „Immer vorbereitet (ab Stufe n): X“ → 'spell' prepared (mit Stufe). Zwei aufeinanderfolgende Hinweise derselben Stufe,
 * die nur zusammen einen Namen ergeben („Detect Evil“, „Good“), werden zusammengesetzt. Liefert die neuen Wirkungen
 * (ohne die, deren Zauber schon in `effects` steht); die Hinweise selbst bleiben unberührt. Rein.
 */
export function spellsFromNotes(effects: readonly Effect[], pages: readonly Page[]): Effect[] {
  const notes = effects.flatMap((e) => {
    const m = e.t === 'note' ? SPELL_NOTE.exec(e.text) : null;
    return m ? [{ mode: m[1] === 'Bekannt' ? ('known' as const) : ('prepared' as const), level: m[2] ? Number(m[2]) : (e.level ?? null), name: m[3]! }] : [];
  });
  const have = new Set(effects.flatMap((e) => (e.t === 'spell' ? [e.spell] : [])));
  const out: Effect[] = [];
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    if (/^\d+$/.test(n.name.trim())) continue;
    const next = notes[i + 1];
    let id = spellPageOf(n.name, pages);
    if (!id && next && next.level === n.level && next.mode === n.mode) {
      id = uniquePage(pages, 'spells', `${cleanSpellName(n.name)} and ${cleanSpellName(next.name)}`) ?? uniquePage(pages, 'spells', `${cleanSpellName(n.name)} und ${cleanSpellName(next.name)}`);
      if (id) i++;
    }
    if (!id || have.has(id)) continue;
    have.add(id);
    out.push({ t: 'spell', spell: id, mode: n.mode, ...(n.level !== null ? { level: n.level } : {}) });
  }
  return out;
}

/**
 * Zauber-Hinweise aufräumen: was heute eine Zauberseite hat, wird die echte Wirkung (`added`) und der Hinweis fällt
 * weg; ebenso Hinweise, die nur eine Zahl oder ein Strich sind (Zaubertabelle als Namensliste gelesen). Unbekannte Namen
 * bleiben als Hinweis. Rein.
 */
export function resolveSpellNotes(effects: readonly Effect[], pages: readonly Page[]): { effects: Effect[]; added: Effect[]; removed: Effect[] } {
  const added = spellsFromNotes(effects, pages);
  const have = new Set([...effects, ...added].flatMap((e) => (e.t === 'spell' ? [e.spell] : [])));
  const notes = effects.map((e) => (e.t === 'note' ? SPELL_NOTE.exec(e.text) : null));
  const drop = new Set<number>();
  notes.forEach((m, i) => {
    if (!m) return;
    if (/^[\d\s—–-]+$/.test(m[3]!)) {
      drop.add(i);
      return;
    }
    const id = spellPageOf(m[3]!, pages);
    if (id && have.has(id)) drop.add(i);
    // „Protection from Evil“ + „Good“: beide Hälften ergaben zusammen einen Zauber.
    const next = notes[i + 1];
    if (id || !next || m[1] !== next[1] || m[2] !== next[2]) return;
    const [a, b] = [cleanSpellName(m[3]!), cleanSpellName(next[3]!)];
    const both = uniquePage(pages, 'spells', `${a} and ${b}`) ?? uniquePage(pages, 'spells', `${a} und ${b}`);
    if (both && have.has(both)) drop.add(i).add(i + 1);
  });
  return { effects: [...effects.filter((_e, i) => !drop.has(i)), ...added], added, removed: effects.filter((_e, i) => drop.has(i)) };
}

const SPELL_LIST = String.raw`([A-ZÄÖÜ][\p{L}'’*-]*(?:(?:\s|,\s*)(?:(?:of|the|to|and|or|from|on|in|der|des|von|zu|vom|zum|und)\s)?[A-ZÄÖÜ][\p{L}'’*-]*)*)`;
/** Ein einzelner Zaubername (ohne „or“ dazwischen). */
const SPELL_NAME = String.raw`([A-ZÄÖÜ][\p{L}'’-]*(?: (?:(?:of|the|to|and|from) )?[A-ZÄÖÜ][\p{L}'’-]*)*)`;
/** Ohne Zauberplatz wirken (einmal je Rast): „cast it once without a spell slot“, „ohne einen Zauberplatz zu verbrauchen“. */
const WITHOUT_SLOT = /\bwithout (?:expending |using )?a spell slot\b|\bohne (?:dabei )?(?:einen )?Zauberplatz\b/i;
const ONCE_PER_REST = /\bonce\b|\b(?:Long|Short) Rest\b|\beinmal\b|\b(?:Lange|Kurze)[nr]? Rast\b/i;
const PRONOUN = /\b(?:it|them|the spell|this spell|that spell|these spells|those spells|either spell|each spell|ihn|sie|diesen Zauber|diese Zauber)\b/i;

/**
 * Zauber eines Teils: feste („You always have the X spell prepared“, „You always have the X and Y spells prepared“,
 * „You learn the X cantrip“, „Du hast den Zauber X immer vorbereitet“) und – nur bei Talenten – gewählte („Choose one
 * level 1 spell from the A or B school (of magic)“, so viele Grad-1-Rituale wie der Übungsbonus, deutsch ebenso). `uses` = die Nutzungen des Teils (einmal ohne Platz).
 * Talente (`feature` fehlt): der erste Zauber bekommt deren Kennung, jeder weitere eine eigene (`u1b` …).
 * Merkmale von Klassen, Unterklassen und Spezies (`feature`): ein Zauber bekommt die Nutzung nur, wenn ein Satz ihn
 * (oder „it/them“) ohne Zauberplatz wirken lässt und dieser oder der folgende Satz „once“ bzw. eine Rast nennt; alle
 * teilen sich dann die eine Nutzung. „Your spellcasting ability for it is X“ setzt das Zauberattribut.
 * Namen werden über die Zauberseiten (Titel und Zweitnamen) aufgelöst; Unbekanntes wird ein Hinweis, nie eine erfundene
 * Kennung.
 */
function featPartSpells(part: PastePart, pages: readonly Page[] | undefined, uses: Extract<Effect, { t: 'uses' }> | null, idTaken: Set<string>, opts: { feature?: true; ability?: AbilityKey | null } = {}): { effects: Effect[]; choices: Choice[]; fields: InferredField[]; hints: PasteHint[] } {
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const fields: InferredField[] = [];
  const hints: PasteHint[] = [];
  const text = part.blocks.flatMap(blockTexts).join(' ').replace(/\s+/g, ' ');
  const sentences = splitSentences(text);
  const fixed: { name: string; id: string | null; mode: 'prepared' | 'known'; quote: string }[] = [];
  const fixedRes: [RegExp, 'prepared' | 'known'][] = [
    [new RegExp(String.raw`\balways have (?:that spell and |those spells and |the chosen spell and )?(?:the )?${SPELL_LIST} (?:spells? )?prepared\b`, 'gu'), 'prepared'],
    [new RegExp(String.raw`\b[Yy]ou (?:also )?(?:learn|know) the ${SPELL_LIST} (?:spells?|cantrips?)\b`, 'gu'), 'known'],
    [new RegExp(String.raw`\bDu hast (?:diesen Zauber und )?(?:immer |stets )?(?:den Zauber|die Zauber) ${SPELL_LIST} (?:immer |stets )?vorbereitet`, 'gu'), 'prepared'],
    [new RegExp(String.raw`\bDu (?:erlernst|lernst|kennst) (?:den|die) (?:Zaubertricks?|Zauber) ${SPELL_LIST}`, 'gu'), 'known'],
  ];
  for (const sn of sentences) {
    for (const [re, mode] of fixedRes) {
      for (const m of sn.matchAll(re)) {
        if (!m[1]) continue;
        for (const x of spellNamesOf(m[1].trim(), pages)) fixed.push({ ...x, mode, quote: quoteOf(sn) });
      }
    }
  }
  const schoolEn = /\bChoose (one|two|three|a|\d+) level (\d) spells? from the (\w+)(?:,? or (?:the )?(\w+))? schools?(?: of magic)?/i.exec(text);
  const schoolDe = /\bWähle (einen|zwei|drei|\d+) Zauber des (\d)\. Grades aus der Schule (?:der )?(\p{L}+)(?: oder (?:der )?(\p{L}+))?/iu.exec(text);
  const ritual = /\bChoose a number of level (\d) spells\b[^.]*?\bProficiency Bonus\b[^.]*?\bRitual tag/i.exec(text)
    ?? /\bWähle (?:eine Anzahl (?:von )?|so viele )Zauber(?:n)? des (\d)\. Grades[^.]*?Übungsbonus[^.]*?Ritual/i.exec(text);
  const sm = opts.feature ? null : (schoolEn ?? schoolDe);
  let pick: { count: number | { pb: true }; level: number; schools: string[]; ritual: boolean; quote: string } | null = null;
  if (sm?.[1] && sm[2] && sm[3]) pick = { count: parseNumberWord(sm[1]) ?? 1, level: Number(sm[2]), schools: [sm[3], sm[4]].filter((x): x is string => !!x).map(schoolName), ritual: false, quote: quoteOf(sm[0]) };
  else if (!opts.feature && ritual?.[1]) pick = { count: { pb: true }, level: Number(ritual[1]), schools: [], ritual: true, quote: quoteOf(ritual[0]) };
  const suffixes = ['', 'b', 'c', 'd', 'e', 'f'];
  let next = 0;
  const useFor = (label: string): string | undefined => {
    if (!uses) return undefined;
    const sfx = suffixes[next++];
    if (sfx === undefined) return undefined;
    const id = `${uses.id}${sfx}`;
    if (sfx !== '') {
      effects.push({ t: 'uses', id, label, count: uses.count, rest: uses.rest });
      fields.push({ path: `effects[${effects.length - 1}]`, label: 'Nutzungen', sure: 'sure', quote: quoteOf(label) });
    }
    return id;
  };
  /** Merkmal: wird dieser Zauber laut Text einmal (je Rast) ohne Platz gewirkt? */
  const freeOnce = (name: string): boolean => sentences.some((sn, i) => {
    if (!WITHOUT_SLOT.test(sn)) return false;
    if (!sn.toLowerCase().includes(cleanSpellName(name).toLowerCase()) && !PRONOUN.test(sn)) return false;
    return [sn, sentences[i + 1] ?? '', sentences[i + 2] ?? ''].some((x) => ONCE_PER_REST.test(x));
  });
  /** „… can’t cast that spell in this way again“, „each of these spells“: jeder Zauber hat seine eigene Nutzung. */
  const eachOwn = /\beach of (?:these|those|the) spells\b|\bthat spell in this way\b|\bjeden dieser Zauber\b|\bdiesen Zauber erst wieder\b/i.test(text);
  let freeCount = 0;
  const featureUse = (name: string): string | undefined => {
    if (!uses || !freeOnce(name)) return undefined;
    if (!eachOwn || freeCount++ === 0) return uses.id;
    const id = `${uses.id}${suffixes[freeCount - 1] ?? String(freeCount)}`;
    effects.push({ t: 'uses', id, label: `${part.name} (${name})`, count: uses.count, rest: uses.rest });
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Nutzungen', sure: 'sure', quote: quoteOf(name) });
    return id;
  };
  const ability = opts.feature ? spellAbilityOf(text) : null;
  const seen = new Set<string>();
  for (const f of fixed) {
    const key = f.id ?? nameKey(f.name);
    if (seen.has(key)) continue;
    seen.add(key);
    if (f.id) {
      const e: Effect = { t: 'spell', spell: f.id, mode: f.mode };
      const u = opts.feature ? featureUse(f.name) : useFor(`${part.name} (${f.name})`);
      if (u && e.t === 'spell') e.uses = u;
      if (ability && e.t === 'spell') e.ability = ability;
      effects.push(e);
      fields.push({ path: `effects[${effects.length - 1}]`, label: f.mode === 'known' ? 'Bekannter Zauber' : 'Immer vorbereiteter Zauber', sure: 'sure', quote: f.quote });
    } else {
      effects.push({ t: 'note', text: `${f.mode === 'known' ? 'Bekannt' : 'Immer vorbereitet'}: ${f.name}` });
      fields.push({ path: `effects[${effects.length - 1}]`, label: 'Zauber (Hinweis)', sure: 'unsure', quote: f.quote });
      hints.push({ code: 'field-missing', text: `Zauber „${f.name}“ nicht im Bereich Zauber gefunden – als Hinweis eingetragen.`, at: part.name });
    }
  }
  if (opts.feature && !/^(?:spellcasting|zauberwirken|zauberei)$/i.test(part.name.trim())) {
    for (const c of featureSpellChoices(part, sentences, pages, ability, opts.ability ?? null, hints)) {
      if (idTaken.has(c.choice.id)) continue;
      idTaken.add(c.choice.id);
      choices.push(c.choice);
      fields.push({ path: `choices[${choices.length - 1}]`, label: 'Zauberwahl', sure: 'sure', quote: c.quote });
    }
    // „You can cast the X and Y spells but only as Rituals“: bekannt, mit Hinweis.
    for (const sn of sentences) {
      const m = new RegExp(String.raw`\b[Yy]ou can cast the ${SPELL_LIST} spells? but only as (?:a )?Rituals?\b`, 'u').exec(sn);
      if (!m?.[1]) continue;
      const names = spellNamesOf(m[1].trim(), pages);
      for (const n of names) {
        if (!n.id) continue;
        effects.push({ t: 'spell', spell: n.id, mode: 'known', ...(ability ? { ability } : {}) });
        fields.push({ path: `effects[${effects.length - 1}]`, label: 'Bekannter Zauber', sure: 'sure', quote: quoteOf(sn) });
      }
      effects.push({ t: 'note', text: `Nur als Ritual: ${names.map((n) => n.name).join(', ')}.` });
      fields.push({ path: `effects[${effects.length - 1}]`, label: 'Hinweis', sure: 'sure', quote: quoteOf(sn) });
    }
  }
  if (pick) {
    const from: Choice['from'] = { from: 'spells', minLevel: pick.level, maxLevel: pick.level, mode: /\balways have (?:that|those|the chosen) spells?\b[^.]*?\bprepared|\bimmer vorbereitet|\bstets vorbereitet/i.test(text) || pick.ritual ? 'prepared' : 'known', anyClass: true };
    if (pick.schools.length) from.schools = pick.schools;
    if (pick.ritual) from.ritual = true;
    const u = useFor(`${part.name} (gewählter Zauber)`);
    if (u) from.uses = u;
    let id = 'spells';
    for (let n = 2; idTaken.has(id); n++) id = `spells-${n}`;
    idTaken.add(id);
    choices.push({ id, label: 'Zauber', count: pick.count, from });
    fields.push({ path: `choices[${choices.length - 1}]`, label: 'Zauberwahl', sure: 'sure', quote: pick.quote });
  }
  return { effects, choices, fields, hints };
}

/** Seite einer Klasse zu ihrem gedruckten Namen („Wizard“, „Clerics“), eindeutig. */
function classPageOf(name: string, pages: readonly Page[] | undefined): { id: string; rule: ClassRule } | null {
  if (!pages) return null;
  for (const n of [name, name.replace(/s$/, '')]) {
    const hits = pagesNamed(pages, 'rules', n).flatMap((p) => {
      const b = blockSources(p).find((x) => x.kind === 'rule' && x.rule.variant === 'class');
      return b?.kind === 'rule' && b.rule.variant === 'class' ? [{ id: p.id, rule: b.rule }] : [];
    });
    if (hits.length === 1) return hits[0]!;
  }
  return null;
}

/** Zauberattribut der Klasse, zu der die eingefügte Unterklasse gehört; null = unbekannt oder keines. */
const classAbilityOf = (entry: PasteEntry, pages: readonly Page[] | undefined): AbilityKey | null =>
  (entry.kind === 'subclass' && entry.parentName ? classPageOf(entry.parentName, pages)?.rule.spellcasting : null) ?? null;

/**
 * Zauberwahlen eines Merkmals: Zaubertricks aus der Liste einer Klasse („You learn two Mage cantrips of your choice“,
 * „one cantrip from the Druid spell list“), einer von zweien („either the X or the Y cantrip“), je Grad einer („four
 * Mage spells, one from each of levels 6, 7 …“) und Zauber für das Zauberbuch aus einer Schule. Eine genannte Klasse
 * ohne Seite: kein Baustein, nur ein Hinweis.
 */
function featureSpellChoices(part: PastePart, sentences: readonly string[], pages: readonly Page[] | undefined, printed: AbilityKey | null, own: AbilityKey | null, hints: PasteHint[]): { choice: Choice; quote: string }[] {
  const out: { choice: Choice; quote: string }[] = [];
  const text = sentences.join(' ');
  // Zauber einer fremden Liste wirkt die Figur mit dem Attribut der eigenen Klasse (oder dem genannten).
  const ability = printed ?? own;
  const listOf = (name: string): string | null => {
    const hit = classPageOf(name, pages);
    if (!hit) hints.push({ code: 'field-missing', text: `Zauberwahl erkannt, aber die Klasse „${name}“ gibt es nicht im Regelwerk – bitte im Baustein ergänzen.`, at: part.name });
    return hit?.id ?? null;
  };
  for (const [i, sn] of sentences.entries()) {
    const quote = quoteOf(sn);
    const either = new RegExp(String.raw`\b[Yy]ou (?:learn|know) either (?:the )?${SPELL_NAME} or (?:the )?${SPELL_NAME} cantrip\b`, 'u').exec(sn);
    if (either) {
      const found = [either[1]!, either[2]!].map((n) => ({ name: n, id: pages ? spellPageOf(n, pages) : null }));
      const options: ChoiceOption[] = found.map((f) => ({
        id: slugOf(f.name), label: f.name,
        effects: [f.id ? { t: 'spell', spell: f.id, mode: 'known', ...(ability ? { ability } : {}) } : { t: 'note', text: `Bekannt: ${f.name}` }],
      }));
      out.push({ quote, choice: { id: 'cantrip', label: 'Zaubertrick', count: 1, from: { from: 'list', options } } });
      continue;
    }
    const trick = conditional(sn) ? null : /\b[Yy]ou (?:learn|know) (?:[A-Z]\w+ and )?(one|two|three) (?:([A-Z][a-z]+) cantrips? of your choice|cantrips?(?: of your choice)? from the ([A-Z][a-z]+) spell list)\b/.exec(sn);
    if (trick) {
      const cls = listOf(trick[2] ?? trick[3]!);
      if (cls) out.push({ quote, choice: { id: 'cantrips', label: 'Zaubertricks', count: parseNumberWord(trick[1]!) ?? 1, from: { from: 'spells', classPage: cls, minLevel: 0, maxLevel: 0, mode: 'known', ...(ability ? { ability } : {}) } } });
      continue;
    }
    const each = /\b[Yy]ou learn \w+ ([A-Z][a-z]+) spells, one from each of levels ((?:\d(?:, and |, | and )?)+)/.exec(sn);
    if (each) {
      const cls = listOf(each[1]!);
      const always = /\balways have (?:those|these) spells prepared\b/i.test(text);
      if (cls) for (const g of (each[2]!.match(/\d/g) ?? []).map(Number)) {
        out.push({ quote, choice: { id: `spells-${g}`, label: `Zauber ${g}. Grades`, count: 1, from: { from: 'spells', classPage: cls, minLevel: g, maxLevel: g, mode: always ? 'prepared' : 'known', ...(ability ? { ability } : {}), ...(always ? { always: true } : {}) } } });
      }
      continue;
    }
    const book = /\bChoose (\w+) ([A-Z][a-z]+) spells? from the (\w+) school, each of which must be no higher than level (\d)\b[^.]*?\bspellbook\b/.exec(sn);
    const count = book ? parseNumberWord(book[1]!) : null;
    if (book && count) {
      const cls = listOf(book[2]!);
      if (!cls) continue;
      const first = part.level ?? 3;
      const from = { from: 'spells' as const, classPage: cls, minLevel: 1, mode: 'known' as const, schools: [schoolName(book[3]!)] };
      out.push({ quote, choice: { id: 'spellbook', label: `Zauberbuch (${schoolName(book[3]!)})`, count, at: [first], from: { ...from, maxLevel: Number(book[4]) } } });
      // Mit jedem neuen Platzgrad ein weiterer: Stufen, auf denen ein Vollzauberer einen neuen Grad bekommt.
      if (/\bwhenever you gain access to a new level of spell slots\b[^.]*?\badd one\b[^.]*?\bspellbook\b/i.test(sentences.slice(i + 1).join(' '))) {
        out.push({ quote, choice: { id: 'spellbook-2', label: `Zauberbuch (${schoolName(book[3]!)}, neuer Grad)`, count: 1, at: [5, 7, 9, 11, 13, 15, 17].filter((l) => l > first), from: { ...from, maxLevel: 9 } } });
      }
    }
  }
  return out;
}

/** „… proficiency in the X skill or one skill of your choice from the skills available to Clerics“: X oder eine der Klasse. */
function classSkillsChoice(part: PastePart, r: { choices: Choice[]; outdated: Outdated[] }, pages: readonly Page[] | undefined): void {
  const m = /\bproficiency in the ([A-Z][\w ]*?) skill or one skill of your choice from the skills available to ([A-Z][a-z]+)\b/.exec(part.blocks.flatMap(blockTexts).join(' '));
  if (!m) return;
  const at = r.choices.findIndex((c) => c.from.from === 'skills' && !c.from.expertise);
  const was = r.choices[at];
  if (!was || was.from.from !== 'skills') return;
  const of = classPageOf(m[2]!, pages)?.rule.choices.find((c) => c.from.from === 'skills')?.from;
  const list = of?.from === 'skills' ? of.only : undefined;
  const from: Choice['from'] = list?.length ? { from: 'skills', only: [...new Set([...skillsIn(m[1]!), ...list])] } : { from: 'skills' };
  const now: Choice = { ...was, from };
  r.choices[at] = now;
  r.outdated.push({ wasChoice: was, nowChoice: now });
}

function featHead(entry: PasteEntry, hints: PasteHint[], values: PasteValue[], idTaken: Set<string>, pages?: readonly Page[]): InferredRule {
  const rule = emptyRule('feat') as FeatRule;
  const fields: InferredField[] = [];
  const lines = entry.intro.slice(0, 3).map((b) => (b.type === 'p' || b.type === 'h' ? inlineText(b.c) : ''));
  const catLine = lines.find((l) => FEAT_CATS.some(([re]) => re.test(l))) ?? null;
  if (catLine) {
    const hit = FEAT_CATS.find(([re]) => re.test(catLine))!;
    rule.category = hit[1];
    const printed = catLine.replace(/\s*\(.*\)\s*$/, '').trim();
    fields.push({ path: 'category', label: 'Kategorie', sure: 'sure', quote: quoteOf(catLine) });
    values.push({ key: 'feat-category', value: printed, sure: 'sure', quote: quoteOf(catLine) });
  } else hints.push(missing('category', 'Kategorie nicht gefunden – Vorgabe Allgemeines Talent.'));
  const pre = catLine ? /\((?:Prerequisite|Prerequisites|Voraussetzung|Voraussetzungen):\s*([^)]*)\)/i.exec(catLine) : null;
  const preLine = pre?.[1] ?? lines.map((l) => /^(?:Prerequisite|Voraussetzung)s?:\s*(.+)$/i.exec(l)?.[1]).find((x) => x) ?? null;
  if (preLine) {
    rule.prerequisite = preLine.trim();
    fields.push({ path: 'prerequisite', label: 'Voraussetzung', sure: 'sure', quote: quoteOf(preLine) });
    values.push({ key: 'prerequisite', value: preLine.trim(), sure: 'sure', quote: quoteOf(preLine) });
    const lvl = /\bLevel (\d+)\+?|\b(\d+)(?:st|nd|rd|th)[- ]level\b|\bStufe (\d+)\+?|\b(\d+)\.\s*(?:Charakter)?[Ss]tufe\b/i.exec(preLine);
    const n = lvl ? Number(lvl[1] ?? lvl[2] ?? lvl[3] ?? lvl[4]) : NaN;
    if (Number.isInteger(n) && n >= 1) {
      rule.minLevel = n;
      fields.push({ path: 'minLevel', label: 'Mindeststufe', sure: 'sure', quote: quoteOf(preLine) });
    }
  }
  const repeat = repeatableQuote(entry.blocks);
  if (repeat) {
    rule.repeatable = true;
    fields.push({ path: 'repeatable', label: 'Wiederholbar', sure: 'sure', quote: repeat });
    values.push({ key: 'repeatable', value: 'Ja', sure: 'sure', quote: repeat });
  }
  // Text vor den Teilen (ohne Kategorie-Zeile) trägt oft selbst die Wirkung („Du bist in drei Fertigkeiten … geübt“).
  const introBody = entry.intro.filter((b) => !(b.type === 'p' && catLine !== null && inlineText(b.c) === catLine));
  const own: PastePart[] = introBody.length ? [{ name: entry.title, level: null, style: 'lead', blocks: introBody }] : [];
  const toolTables: Record<string, string> = {};
  const outdated: Outdated[] = [];
  const merge = (r: { effects: Effect[]; choices: Choice[]; fields: InferredField[]; hints: PasteHint[] }) => {
    const base = rule.effects.length;
    const cbase = rule.choices.length;
    rule.effects.push(...r.effects);
    rule.choices.push(...r.choices);
    for (const f of r.fields) {
      const path = f.path.replace(/^effects\[(\d+)\]/, (_m, n: string) => `effects[${base + Number(n)}]`).replace(/^choices\[(\d+)\]/, (_m, n: string) => `choices[${cbase + Number(n)}]`);
      fields.push({ ...f, path });
    }
    hints.push(...r.hints);
  };
  [...entry.parts, ...own].forEach((p, i) => {
    const r = partRule(p, i, entry.lang, idTaken);
    // TP je Stufe höchstens einmal je Talent (Teile wiederholen sich in Einleitung und Absatz).
    const hpHad = rule.effects.find((x): x is Extract<Effect, { t: 'hpPerLevel' }> => x.t === 'hpPerLevel');
    const hpNew = r.effects.findIndex((x) => x.t === 'hpPerLevel');
    if (hpHad && hpNew >= 0) {
      const e = r.effects[hpNew]!;
      if (e.t === 'hpPerLevel' && e.amount !== hpHad.amount) hints.push({ code: 'field-unsure', text: `TP je Stufe: ${hpHad.amount} und ${e.amount} genannt – ${hpHad.amount} eingetragen, bitte prüfen.`, at: p.name });
      r.effects.splice(hpNew, 1);
      r.fields = r.fields.filter((f) => f.path !== `effects[${hpNew}]`).map((f) => ({ ...f, path: f.path.replace(/^effects\[(\d+)\]/, (m, n: string) => (Number(n) > hpNew ? `effects[${Number(n) - 1}]` : m)) }));
    }
    merge(r);
    outdated.push(...r.outdated);
    Object.assign(toolTables, r.toolTables);
    const uses = r.effects.find((x): x is Extract<Effect, { t: 'uses' }> => x.t === 'uses') ?? null;
    merge(featPartSpells(p, pages, uses, idTaken));
  });
  // Folgesätze über die Teile hinweg.
  const all = entry.blocks.flatMap(blockTexts).join(' ').replace(/\s+/g, ' ');
  const abilityPick = rule.choices.find((c) => c.from.from === 'abilities');
  // „You gain saving throw proficiency with the chosen ability“ / „Übung bei Rettungswürfen mit dem gewählten Attribut“.
  if (abilityPick && abilityPick.from.from === 'abilities' && (/\bsaving throw proficiency (?:with|in|for) the chosen ability\b|\bproficiency in saving throws (?:with|using|of) the chosen ability\b/i.test(all) || /Übung (?:bei|in|für) (?:den )?Rettungswürfen? (?:mit|für|in|auf) (?:dem|das|diesem|dieses) gewählten? Attribut|\bin Rettungswürfen (?:mit|für|auf) (?:dem|das) gewählten? Attribut geübt/i.test(all))) {
    abilityPick.from.saveProf = true;
  }
  // „The spell's spellcasting ability is the ability increased by this feat“ / „… das durch dieses Talent erhöhte Attribut“.
  if (abilityPick && (/\bspellcasting ability\b[^.]*?\bis the ability (?:score )?increased by this feat\b/i.test(all) || /\b(?:Zauberattribut|Attribut zum Zauberwirken)\b[^.]*?\b(?:durch|von|mit) diese[mns]? Talent erhöhte[n]? Attribut/i.test(all))) {
    for (const e of rule.effects) if (e.t === 'spell' && !e.ability) e.abilityChoice = abilityPick.id;
    for (const c of rule.choices) if (c.from.from === 'spells' && !c.from.ability) c.from.abilityChoice = abilityPick.id;
  }
  // SG „8 plus the modifier of the ability increased by this feat …“: Attribut aus der Attributs-Wahl des Talents.
  if (abilityPick && (/\bmodifier of the (?:ability|score|ability score)[^.()]*?increased by this feat\b/i.test(all) || /\bModifikator (?:des|deines) (?:durch|mit) diese[sm]? Talent erhöhten Attributs/i.test(all))) {
    for (const e of rule.effects) if (e.t === 'saveDc' && !e.ability && !e.abilityChoice) e.abilityChoice = abilityPick.id;
  }
  // Temporäre TP „… plus the modifier of the ability you increased with this feat“: Attribut aus derselben Wahl.
  for (const e of rule.effects) {
    if ((e.t !== 'tempHp' && e.t !== 'healFrom') || !e.bonus) continue;
    const terms = e.bonus.flatMap((b) => (typeof b === 'object' && 'abilityChoice' in b && b.abilityChoice === CHOICE_PLACEHOLDER ? (abilityPick ? [{ abilityChoice: abilityPick.id }] : []) : [b]));
    if (terms.length !== e.bonus.length) hints.push({ code: 'field-unsure', text: 'Temporäre TP: Attribut des Talents ohne Attributs-Wahl – Summand bitte im Baustein ergänzen.', at: entry.title });
    e.bonus = terms;
    if (!e.bonus.length) delete e.bonus;
  }
  // Werkzeugwahl „aus der Tabelle X“: nur die Werkzeuge in der ersten Spalte einer Tabelle des Talents.
  for (const c of rule.choices) {
    if (c.from.from !== 'tools' || !toolTables[c.id]) continue;
    for (const b of entry.blocks) {
      if (b.type !== 'table') continue;
      const ids = b.rows.map((r) => toolOf(inlineText(r[0] ?? []))).filter((x) => x.known).map((x) => x.id);
      if (ids.length >= 2 && ids.length >= b.rows.length - 1) {
        c.from = { from: 'tools', only: [...new Set(ids)] };
        break;
      }
    }
  }
  return { rule, fields, ...(outdated.length ? { outdated } : {}) };
}

function classHead(entry: PasteEntry, hs: Header[], hints: PasteHint[], values: PasteValue[], idTaken: Set<string>, pages?: readonly Page[]): InferredRule {
  const rule = emptyRule('class') as ClassRule;
  const fields: InferredField[] = [];
  const get = (k: PasteValueKey) => hs.find((h) => h.key === k);
  const hd = get('hit-die');
  const die = hd ? /\b[DdWw](\d+)\b/.exec(hd.value) : null;
  if (die?.[1]) {
    rule.hitDie = Number(die[1]);
    fields.push({ path: 'hitDie', label: 'Trefferwürfel', sure: 'sure', quote: quoteOf(hd!.value) });
  } else hints.push(missing('hitDie', 'Trefferwürfel nicht gefunden – Vorgabe W8.'));
  const pr = get('primary-ability');
  const prim = pr ? abilitiesIn(pr.value) : [];
  if (prim.length) {
    rule.primary = prim;
    fields.push({ path: 'primary', label: 'Hauptattribut', sure: 'sure', quote: quoteOf(pr!.value) });
  }
  const sv = get('saves');
  const saves = sv ? abilitiesIn(sv.value) : [];
  if (saves.length) {
    rule.effects.push({ t: 'prof', what: 'save', ids: saves });
    fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Rettungswürfe', sure: 'sure', quote: quoteOf(sv!.value) });
  } else hints.push(missing('saves', 'Rettungswürfe nicht gefunden.'));
  const ar = get('armor-training');
  const armor = ar ? armorIn(ar.value) : [];
  if (armor.length) {
    rule.effects.push({ t: 'prof', what: 'armor', ids: armor });
    fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Rüstung', sure: 'sure', quote: quoteOf(ar!.value) });
  }
  const wp = get('weapons');
  const weapons = wp ? weaponCats(wp.value) : [];
  if (weapons.length) {
    rule.effects.push({ t: 'prof', what: 'weapon', ids: weapons });
    fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Waffen', sure: /\b(?:with the|mit der eigenschaft)\b/i.test(wp!.value) ? 'unsure' : 'sure', quote: quoteOf(wp!.value) });
  }
  const tl = get('tools');
  if (tl && tl.value && !/^(?:none|keine?)$/i.test(tl.value.trim())) {
    const tools = splitList(tl.value).map(toolOf);
    if (/\b(?:choose|of your choice|wähle|deiner wahl)\b/i.test(tl.value)) {
      rule.choices.push({ id: 'tools', label: 'Werkzeug', count: 1, from: { from: 'tools' } });
      idTaken.add('tools');
      fields.push({ path: `choices[${rule.choices.length - 1}]`, label: 'Werkzeug', sure: 'unsure', quote: quoteOf(tl.value) });
    } else {
      rule.effects.push({ t: 'prof', what: 'tool', ids: tools.map((x) => x.id) });
      fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Werkzeug', sure: tools.every((x) => x.known) ? 'sure' : 'unsure', quote: quoteOf(tl.value) });
    }
  }
  const sk = get('class-skills');
  if (sk) {
    const n = /\b(?:Choose|Wähle)\s+(?:any\s+|beliebige\s+)?(\w+)/i.exec(sk.value);
    const count = n?.[1] ? parseNumberWord(n[1]) ?? 2 : 2;
    const only = skillsIn(sk.value.replace(/^[^:]*:/, ''));
    const any = /\bany\b|\bbeliebige\b/i.test(sk.value);
    rule.choices.push({ id: 'skills', label: 'Fertigkeiten', count, from: only.length && !any ? { from: 'skills', only } : { from: 'skills' } });
    idTaken.add('skills');
    fields.push({ path: `choices[${rule.choices.length - 1}]`, label: 'Fertigkeiten', sure: n ? 'sure' : 'unsure', quote: quoteOf(sk.value) });
  } else hints.push(missing('skills', 'Fertigkeitenwahl nicht gefunden.'));
  const sc = get('spellcasting-ability');
  const all = entry.blocks.flatMap(blockTexts).join(' ');
  const scAb = sc ? abilitiesIn(sc.value)[0] : (/\b(\w+) is your spellcasting ability\b/i.exec(all)?.[1] ?? /\b(\w+) ist dein Attribut zum Zauberwirken\b/i.exec(all)?.[1] ?? /Zauberattribut[^.]*?\b(Stärke|Geschicklichkeit|Konstitution|Intelligenz|Weisheit|Charisma)\b/i.exec(all)?.[1]);
  const scKey = typeof scAb === 'string' ? abilityOf(scAb) : (scAb ?? null);
  if (scKey) {
    rule.spellcasting = scKey;
    fields.push({ path: 'spellcasting', label: 'Zauberattribut', sure: sc ? 'sure' : 'unsure', quote: quoteOf(sc?.value ?? String(scAb)) });
  }
  // Stufe der Unterklasse: Zeile der Stufentabelle mit „Subclass“, sonst ein Teil mit diesem Namen.
  let subLevel: number | null = null;
  for (const b of entry.blocks) {
    if (b.type !== 'table') continue;
    for (const r of b.rows) {
      const lvl = levelOfCell(inlineText(r[0] ?? []));
      if (lvl !== null && r.slice(1).some((c) => /subclass|unterklasse/i.test(inlineText(c)))) {
        subLevel = lvl;
        break;
      }
    }
    if (subLevel !== null) break;
  }
  if (subLevel === null) subLevel = entry.parts.find((p) => /subclass|unterklasse/i.test(p.name) && p.level !== null)?.level ?? null;
  if (subLevel !== null) {
    rule.subclassLevel = subLevel;
    fields.push({ path: 'subclassLevel', label: 'Unterklasse ab Stufe', sure: 'sure', quote: String(subLevel) });
  } else hints.push(missing('subclassLevel', 'Stufe der Unterklasse nicht gefunden – Vorgabe 3.'));
  equipmentFrom(get('starting-equipment'), pages, rule, fields, hints);
  for (const h of hs) if (h.key !== 'feat') values.push({ key: h.key, value: h.value, sure: 'sure', quote: quoteOf(`${h.label}: ${h.value}`) });
  return { rule, fields };
}

/** „1“, „1st“, „1.“ → 1 (Stufen 1–20); sonst null. */
export function levelOfCell(raw: string): number | null {
  const m = /^(\d{1,2})(?:st|nd|rd|th|\.)?$/i.exec(raw.trim());
  if (!m?.[1]) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 20 ? n : null;
}

/** „7, 10, and 15“ / „7, 10 und 15“ → [7, 10, 15] (nur Stufen 1–20). */
export function levelListOf(raw: string): number[] {
  return [...raw.matchAll(/\d{1,2}/g)].map((m) => Number(m[0])).filter((n) => n >= 1 && n <= 20);
}

const LEVEL_LIST = String.raw`\d{1,2}(?:(?:,\s*and\s+|,\s*und\s+|,\s*|\s+and\s+|\s+und\s+)\d{1,2})*`;
const MORE_EN = '(another|one more|an additional|one additional|two more|two additional)';
const CANTRIP_MORE_EN_A = new RegExp(String.raw`\b(?:when you reach|at) (?:[A-Z][\w’'-]* )?levels? (${LEVEL_LIST})\b[^.]*?\byou (?:learn|gain|know) ${MORE_EN}\b[^.]*?\bcantrips?\b`, 'i');
const CANTRIP_MORE_EN_B = new RegExp(String.raw`\byou (?:learn|gain) ${MORE_EN}\b[^.]*?\bcantrips?\b[^.]*?\b(?:when you reach|at) (?:[A-Z][\w’'-]* )?levels? (${LEVEL_LIST})`, 'i');
const CANTRIP_MORE_DE = new RegExp(String.raw`[\wäöü]*stufen? (${LEVEL_LIST})\b[^.]*?\b(?:lernst|erlernst|erhältst|kennst) du (einen|zwei) (?:weiteren|zusätzlichen|weitere|zusätzliche)\b[^.]*?\bzaubertricks?\b`, 'i');

/**
 * Zaubertricks aus dem Text, wenn die Zaubertabelle keine Spalte dafür hat (Drittel-Zauberer bei D&D Beyond): „You
 * know two cantrips …“ / „Du kennst zwei Zaubertricks …“ und „When you reach Fighter level 10, you learn another …
 * cantrip“ / „Wenn du Kämpferstufe 10 erreichst, lernst du einen weiteren Zaubertrick“. null = nichts erkannt.
 */
export function cantripsFromText(text: string): { count: number; more: { level: number; count: number }[] } | null {
  const t = text.replace(/\s+/g, ' ');
  const known = /\byou know (\w+) cantrips?\b/i.exec(t)?.[1] ?? /\bdu kennst (\w+) zaubertricks?\b/i.exec(t)?.[1] ?? null;
  const count = known ? parseNumberWord(known) : null;
  if (count === null || count < 1 || count > 10) return null;
  const more: { level: number; count: number }[] = [];
  const add = (levels: string, n: string | undefined) => {
    const k = n ? (parseNumberWord(n) ?? 1) : 1;
    for (const level of levelListOf(levels)) if (!more.some((m) => m.level === level)) more.push({ level, count: k });
  };
  for (const s of splitSentences(t)) {
    let m = CANTRIP_MORE_EN_A.exec(s);
    if (m) {
      add(m[1]!, /^two/i.test(m[2]!) ? 'two' : 'one');
      continue;
    }
    m = CANTRIP_MORE_EN_B.exec(s);
    if (m) {
      add(m[2]!, /^two/i.test(m[1]!) ? 'two' : 'one');
      continue;
    }
    m = CANTRIP_MORE_DE.exec(s);
    if (m) add(m[1]!, m[2]);
  }
  more.sort((a, b) => a.level - b.level);
  return { count, more };
}

// ---------------------------------------------------------------- Zauber und Gegenstand

const SPELL_LEVEL_EN =/^Level (\d+) ([A-Za-z]+)(?:\s*\(([^)]*)\))?/i;
const SPELL_CANTRIP_EN = /^([A-Za-z]+) Cantrip(?:\s*\(([^)]*)\))?/i;
const SPELL_ORD_EN = /^(\d+)(?:st|nd|rd|th)[- ]level ([A-Za-z]+)(?:\s*\(([^)]*)\))?/i;
const SPELL_DE = /^([A-Za-zÄÖÜäöüß]+) des (\d+)\.\s*Grades(?:\s*\(([^)]*)\))?/;
const SPELL_DE_GRAD = /^(\d+)\.\s*Grad,?\s+([A-Za-zÄÖÜäöüß]+)(?:\s*\(([^)]*)\))?/;
const CANTRIP_DE = /^(?:([A-Za-zÄÖÜäöüß]+)-Zaubertrick|Zaubertrick (?:der|des) ([A-Za-zÄÖÜäöüß]+)|Zaubertrick \(([A-Za-zÄÖÜäöüß]+)\))(?:\s*\(([^)]*)\))?/;

/** Schulen wie im deutschen SRD (`schoolName`); englische Namen und Wortstämme („Hervorrufungs-“) werden übersetzt. */
const SCHOOLS: readonly (readonly [RegExp, string])[] = [
  [/^(?:abjuration|bann)/i, 'Bannmagie'],
  [/^(?:conjuration|beschwörung)/i, 'Beschwörungsmagie'],
  [/^(?:divination|erkenntnis)/i, 'Erkenntnismagie'],
  [/^(?:enchantment|verzauberung)/i, 'Verzauberungsmagie'],
  [/^(?:evocation|hervorrufung)/i, 'Hervorrufungsmagie'],
  [/^illusion/i, 'Illusionsmagie'],
  [/^(?:necromancy|nekromant)/i, 'Nekromantie'],
  [/^(?:transmutation|verwandlung)/i, 'Verwandlungsmagie'],
];
export function schoolName(school: string): string {
  const t = school.trim();
  return SCHOOLS.find(([re]) => re.test(t))?.[1] ?? t;
}

/**
 * Einfacher englischer Zeitaufwand wie im deutschen SRD („Action“ → „Aktion“, „1 minute“ → „1 Minute“). Alles mit
 * Zusatz („Reaction, which you take …“) bleibt, wie es gedruckt ist.
 */
export function castingTimeDe(value: string): string {
  const t = value.trim();
  const fixed: Record<string, string> = { action: 'Aktion', 'bonus action': 'Bonusaktion', reaction: 'Reaktion' };
  const f = fixed[t.toLowerCase()];
  if (f) return f;
  const m = /^(\d+)\s+(minutes?|hours?)$/i.exec(t);
  if (m?.[1] && m[2]) {
    const one = m[1] === '1';
    return `${m[1]} ${/^m/i.test(m[2]) ? (one ? 'Minute' : 'Minuten') : one ? 'Stunde' : 'Stunden'}`;
  }
  return t;
}

/**
 * Grad-Zeile eines Zaubers → Grad, Schule, Klassen. `whole`: der Text besteht nur aus dieser Zeile (danach höchstens
 * eine weitere Klammer oder ein Punkt) – nur dann darf der Absatz aus dem Text fallen.
 */
export function spellLevelLine(line: string): { level: number; school: string; classes: string[]; ritual: boolean; whole: boolean } | null {
  const t = line.trim();
  const classes = (x: string | undefined): { classes: string[]; ritual: boolean } => {
    const parts = splitList(x ?? '').filter((c) => c !== '');
    const ritual = parts.some((c) => /^ritual$/i.test(c));
    return { classes: parts.filter((c) => !/^ritual$/i.test(c)), ritual };
  };
  const whole = (m: RegExpExecArray): boolean => t.length <= 120 && /^(?:\s*\([^)]*\))*\s*\.?$/.test(t.slice(m[0].length));
  let m = SPELL_LEVEL_EN.exec(t);
  if (m) return { level: Number(m[1]), school: m[2]!, ...classes(m[3]), whole: whole(m) };
  m = SPELL_CANTRIP_EN.exec(t);
  if (m) return { level: 0, school: m[1]!, ...classes(m[2]), whole: whole(m) };
  m = SPELL_ORD_EN.exec(t);
  if (m) return { level: Number(m[1]), school: m[2]!, ...classes(m[3]), whole: whole(m) };
  m = SPELL_DE.exec(t);
  if (m) return { level: Number(m[2]), school: m[1]!, ...classes(m[3]), whole: whole(m) };
  m = SPELL_DE_GRAD.exec(t);
  if (m) return { level: Number(m[1]), school: m[2]!, ...classes(m[3]), whole: whole(m) };
  m = CANTRIP_DE.exec(t);
  if (m) return { level: 0, school: (m[1] ?? m[2] ?? m[3])!, ...classes(m[4]), whole: whole(m) };
  const loose = looseSpellLevel(t);
  if (loose) {
    return { level: loose.level, school: loose.school, ...classes(loose.classes), whole: /^(?:\s*\([^)]*\))*\s*\.?$/.test(loose.rest) };
  }
  return null;
}

const HIGHER = SPELL_UPGRADE_HEAD;

function inferSpell(entry: PasteEntry, values: PasteValue[], hints: PasteHint[]): PasteSpellExtra {
  const consumed: number[] = [];
  let found = false;
  let classes: string[] = [];
  let ritualFromLine = false;
  for (let i = 0; i < Math.min(3, entry.blocks.length); i++) {
    const b = entry.blocks[i]!;
    if (b.type !== 'p') continue;
    const text = inlineText(b.c);
    const lv = spellLevelLine(text);
    if (!lv) continue;
    found = true;
    // Steht im selben Absatz noch mehr (ein <br> statt Absatz, eine angehängte Folgezeile), bleibt er im Text.
    if (lv.whole) consumed.push(i);
    values.push({ key: 'spell-level', value: lv.level, sure: 'sure', quote: quoteOf(text) });
    values.push({ key: 'school', value: schoolName(lv.school), sure: 'sure', quote: quoteOf(text) });
    classes = lv.classes;
    ritualFromLine = lv.ritual;
    break;
  }
  if (!found) hints.push(missing('value:spell-level', 'Grad und Schule nicht gefunden.'));
  const hs = headersIn(entry.blocks, SPELL_LABELS);
  let ritual = ritualFromLine;
  consumed.push(...consumedBy(hs));
  for (const h of hs) {
    let value = h.value;
    if (h.key === 'casting-time') {
      if (/\b(?:or|oder) Ritual\b|\bRitual\b/i.test(value)) ritual = true;
      value = castingTimeDe(value.replace(/\s*,?\s*(?:or|oder) Ritual\b/i, '').trim() || value);
    }
    values.push({ key: h.key as PasteValueKey, value, sure: 'sure', quote: quoteOf(`${h.label}: ${h.value}`) });
  }
  for (const k of ['casting-time', 'range', 'components', 'duration'] as const) {
    if (!hs.some((h) => h.key === k)) hints.push(missing(`value:${k}`, `${PASTE_VALUE_LABELS[k]} nicht gefunden.`));
  }
  const dur = hs.find((h) => h.key === 'duration');
  if (dur) values.push({ key: 'concentration', value: /^(?:Concentration|Konzentration)\b/i.test(dur.value) ? 'Ja' : 'Nein', sure: 'sure', quote: quoteOf(dur.value) });
  if (hs.some((h) => h.key === 'casting-time') || ritualFromLine) values.push({ key: 'ritual', value: ritual ? 'Ja' : 'Nein', sure: 'sure', quote: quoteOf(hs.find((h) => h.key === 'casting-time')?.value ?? 'Ritual') });
  let higherAt: number | null = null;
  entry.blocks.forEach((b, i) => {
    if (higherAt === null && b.type === 'p' && HIGHER.test(inlineText(b.c))) higherAt = i;
  });
  return { classes, higherAt, consumed: [...new Set(consumed)].sort((a, b) => a - b) };
}

const ITEM_KINDS = String.raw`(?:Wondrous Item|Wondrous item|Armor|Armour|Weapon|Shield|Ammunition|Ring|Potion|Rod|Scroll|Staff|Wand|Wundersamer Gegenstand|Rüstung|Waffe|Schild|Munition|Trank|Zepter|Schriftrolle|Stab|Zauberstab)`;
const RARITY = String.raw`(?:very rare|uncommon|common|rare|legendary|artifact|rarity varies|sehr selten|ungewöhnlich|gewöhnlich|selten|legendär|artefakt|seltenheit variiert|variiert)`;
/** Eine Seltenheit, ggf. mit Zusatz („uncommon (+1)“). */
const RARITY_PART = String.raw`${RARITY}(?:\s*\([^)]*\))?`;
/** Gestaffelt: „uncommon (+1), rare (+2), or very rare (+3)“, „ungewöhnlich (+1), selten (+2) oder sehr selten (+3)“. */
const RARITY_LIST = String.raw`${RARITY_PART}(?:\s*(?:,\s*(?:or\s+|oder\s+)?|(?:or|oder)\s+)${RARITY_PART})*`;
const ITEM_LINE = new RegExp(String.raw`^(${ITEM_KINDS}(?:\s*\([^)]*\))?)\s*,\s*(${RARITY_LIST})\s*(?:\(([^)]*)\))?\s*$`, 'i');

/** „Wondrous Item, Rare (Requires Attunement …)“ → Art, Seltenheit, Einstimmung. */
export function itemLine(line: string): { category: string; rarity: string; attunement: string } | null {
  const m = ITEM_LINE.exec(line.trim());
  if (!m?.[1] || !m[2]) return null;
  let rarity = m[2].trim();
  let att = m[3]?.trim() ?? '';
  // „rare (requires attunement)“: die Klammer gehört zur Einstimmung, nicht zur Seltenheit.
  const inner = /\(([^)]*)\)\s*$/.exec(rarity);
  if (!att && inner?.[1] && /attunement|einstimmung/i.test(inner[1])) {
    att = inner[1].trim();
    rarity = rarity.slice(0, inner.index).trim();
  }
  return { category: m[1].trim(), rarity, attunement: att && /attunement|einstimmung/i.test(att) ? att : 'Nein' };
}

const ITEM_KIND_DE: readonly (readonly [RegExp, string])[] = [
  [/^wondrous item\b/i, 'Wundersamer Gegenstand'],
  [/^potion\b/i, 'Trank'],
  [/^ring\b/i, 'Ring'],
  [/^wand\b/i, 'Zauberstab'],
  [/^staff\b/i, 'Stab'],
  [/^rod\b/i, 'Zepter'],
  [/^scroll\b/i, 'Schriftrolle'],
  [/^armou?r\b/i, 'Rüstung'],
  [/^weapon\b/i, 'Waffe'],
  [/^shield\b/i, 'Schild'],
  [/^ammunition\b/i, 'Munition'],
];
const RARITY_DE: readonly (readonly [RegExp, string])[] = [
  [/\bvery rare\b/gi, 'sehr selten'],
  [/\buncommon\b/gi, 'ungewöhnlich'],
  [/\bcommon\b/gi, 'gewöhnlich'],
  [/\brare\b/gi, 'selten'],
  [/\blegendary\b/gi, 'legendär'],
  [/\bartifact\b/gi, 'Artefakt'],
  [/\brarity varies\b/gi, 'Seltenheit variiert'],
  [/^variiert$/gi, 'Seltenheit variiert'],
  [/,?\s*\bor\b/gi, ' oder'],
  [/,\s*oder\b/gi, ' oder'],
];
const capFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** Klammer der Art-Zeile („Weapon (any sword)“, „Armor (any light)“) auf Deutsch wie im SRD; Unbekanntes bleibt. */
const ITEM_PAREN_DE: readonly (readonly [RegExp, string])[] = [
  [/\bany simple or martial weapon\b|\bany simple or martial\b/gi, 'beliebige einfache Waffe oder Kriegswaffe'],
  [/\bany melee weapon\b|\bany melee\b/gi, 'beliebige Nahkampfwaffe'],
  [/\bany ranged weapon\b|\bany ranged\b/gi, 'beliebige Fernkampfwaffe'],
  [/\bany ammunition\b/gi, 'beliebiges Geschoss'],
  [/\bany sword\b/gi, 'beliebiges Schwert'],
  [/\bany axe\b/gi, 'beliebige Axt'],
  [/\bany bow\b/gi, 'beliebiger Bogen'],
  [/\bany hammer\b/gi, 'beliebiger Hammer'],
  [/\bany weapon\b/gi, 'beliebige Waffe'],
  [/\bany armou?r\b/gi, 'beliebige Rüstung'],
  [/^\s*any\s*$/gi, 'beliebig'],
  [/\bany\b/gi, 'beliebige'],
  [/\blight crossbow\b/gi, 'Leichte Armbrust'], [/\bheavy crossbow\b/gi, 'Schwere Armbrust'], [/\bhand crossbow\b/gi, 'Handarmbrust'],
  [/\bhalf plate(?: armou?r)?\b/gi, 'Plattenpanzer'], [/\bplate(?: armou?r)?\b/gi, 'Ritterrüstung'], [/\bchain mail\b/gi, 'Kettenpanzer'],
  [/\bchain shirt\b/gi, 'Kettenhemd'], [/\bscale mail\b/gi, 'Schuppenpanzer'], [/\bbreastplate\b/gi, 'Brustplatte'],
  [/\bsplint(?: armou?r)?\b/gi, 'Schienenpanzer'], [/\bring mail\b/gi, 'Ringpanzer'], [/\bstudded leather(?: armou?r)?\b/gi, 'beschlagene Lederrüstung'],
  [/\bleather(?: armou?r)?\b/gi, 'Lederrüstung'], [/\bpadded(?: armou?r)?\b/gi, 'gepolsterte Rüstung'], [/\bhide(?: armou?r)?\b/gi, 'Fellrüstung'],
  [/\blight\b/gi, 'leichte'], [/\bmedium\b/gi, 'mittelschwere'], [/\bheavy\b/gi, 'schwere'], [/\bsimple\b/gi, 'einfache'], [/\bmartial\b/gi, 'Kriegs-'],
  [/\blongsword\b/gi, 'Langschwert'], [/\bshortsword\b/gi, 'Kurzschwert'], [/\bgreatsword\b/gi, 'Zweihandschwert'], [/\bscimitar\b/gi, 'Krummsäbel'],
  [/\brapier\b/gi, 'Rapier'], [/\bdagger\b/gi, 'Dolch'], [/\bmace\b/gi, 'Streitkolben'], [/\bwarhammer\b/gi, 'Kriegshammer'], [/\bmaul\b/gi, 'Zweihandhammer'],
  [/\bgreataxe\b/gi, 'Zweihandaxt'], [/\bbattleaxe\b/gi, 'Streitaxt'], [/\bhandaxe\b/gi, 'Beil'], [/\bhalberd\b/gi, 'Hellebarde'], [/\bglaive\b/gi, 'Glefe'],
  [/\btrident\b/gi, 'Dreizack'], [/\bjavelin\b/gi, 'Wurfspeer'], [/\bquarterstaff\b/gi, 'Kampfstab'], [/\bgreatclub\b/gi, 'Zweihandknüppel'], [/\bclub\b/gi, 'Knüppel'],
  [/\bspear\b/gi, 'Speer'], [/\blongbow\b/gi, 'Langbogen'], [/\bshortbow\b/gi, 'Kurzbogen'], [/\bsickle\b/gi, 'Sichel'], [/\bflail\b/gi, 'Flegel'],
  [/\bmorningstar\b/gi, 'Morgenstern'], [/\bwhip\b/gi, 'Peitsche'], [/\blance\b/gi, 'Lanze'], [/\bpike\b/gi, 'Pike'], [/\bwar pick\b/gi, 'Kriegspicke'],
  [/\bsling\b/gi, 'Schleuder'], [/\bdart\b/gi, 'Wurfpfeil'], [/\bshield\b/gi, 'Schild'], [/\bsword\b/gi, 'Schwert'], [/\baxe\b/gi, 'Axt'], [/\bbow\b/gi, 'Bogen'],
  [/\bweapons?\b/gi, 'Waffe'], [/\barmou?r\b/gi, 'Rüstung'], [/\bexcept\b/gi, 'außer'], [/,?\s*\bor\b/gi, ' oder'], [/\band\b/gi, 'und'],
];
const itemParenDe = (inner: string): string => ITEM_PAREN_DE.reduce((t, [re, de]) => t.replace(re, de), inner);

/**
 * Werte der Art-Zeile wie im deutschen SRD: „Wondrous Item“ → „Wundersamer Gegenstand“, „Rare“ → „Selten“,
 * Einstimmung „Ja“ bzw. „Ja (…)“ mit dem gedruckten Zusatz. Die Klammer der Art wird mit bekannten Wörtern übersetzt
 * („Armor (any light)“ → „Rüstung (beliebige leichte)“), Unbekanntes bleibt stehen.
 */
export function itemLineDe(it: { category: string; rarity: string; attunement: string }): { category: string; rarity: string; attunement: string } {
  const kind = ITEM_KIND_DE.find(([re]) => re.test(it.category));
  const head = kind ? it.category.replace(kind[0], kind[1]) : it.category;
  // Nur die englische Klammer übersetzen; eine deutsche („Waffe (Langschwert)“) bleibt, wie sie ist.
  const category = kind ? head.replace(/\(([^)]*)\)/, (_m, inner: string) => `(${itemParenDe(inner)})`) : head;
  const rarity = capFirst(RARITY_DE.reduce((t, [re, de]) => t.replace(re, de), it.rarity.trim()));
  const att = it.attunement.trim();
  let attunement = att;
  if (/^nein$/i.test(att)) attunement = 'Nein';
  else if (/^(?:requires attunement|erfordert einstimmung)$/i.test(att)) attunement = 'Ja';
  else if (/attunement|einstimmung/i.test(att)) attunement = `Ja (${att})`;
  return { category, rarity, attunement };
}

function inferItem(entry: PasteEntry, values: PasteValue[], hints: PasteHint[], pages?: readonly Page[]): { consumed: number[]; head: InferredRule | null } {
  const consumed: number[] = [];
  let line: { category: string; attunement: string; quote: string } | null = null;
  for (let i = 0; i < Math.min(3, entry.blocks.length); i++) {
    const b = entry.blocks[i]!;
    if (b.type !== 'p') continue;
    const text = inlineText(b.c);
    const it = itemLine(text);
    if (!it) continue;
    consumed.push(i);
    const de = itemLineDe(it);
    values.push({ key: 'item-category', value: de.category, sure: 'sure', quote: quoteOf(text) });
    values.push({ key: 'rarity', value: de.rarity, sure: 'sure', quote: quoteOf(text) });
    values.push({ key: 'attunement', value: de.attunement, sure: 'sure', quote: quoteOf(text) });
    line = { category: it.category, attunement: it.attunement, quote: quoteOf(text) };
    break;
  }
  if (!consumed.length) hints.push(missing('value:item-category', 'Art und Seltenheit nicht gefunden.'));
  const hs = headersIn(entry.blocks, ITEM_LABELS);
  consumed.push(...consumedBy(hs));
  for (const h of hs) {
    values.push({ key: h.key as PasteValueKey, value: h.value, sure: 'sure', quote: quoteOf(`${h.label}: ${h.value}`) });
  }
  const done = [...new Set(consumed)].sort((a, b) => a - b);
  const head = line ? pastedItemRule(entry.blocks, new Set(done), line, pages, hints) : null;
  return { consumed: done, head };
}

/** Art „Trank“/„Schriftrolle“ (verbraucht statt getragen): kein Baustein, wie im SRD. */
const CONSUMABLE_KIND = /^\s*(?:potion|scroll|trank|schriftrolle)\b/i;
/** Absatz einer Spielart („**Schutz (selten):** …“): gilt nur für sie, nicht für den Gegenstand. */
const VARIANT_LEAD = /\((?:common|uncommon|rare|very rare|legendary|artifact|gewöhnlich|ungewöhnlich|selten|sehr selten|legendär|artefakt)\)/i;

/**
 * Zaubernamen eines Satzes ohne Verweise (eingefügter Text) → Zauberseiten: kursive Stücke (D&D Beyond setzt Zauber
 * kursiv), feste Satzbauarten („cast X“, „den Zauber X“, „X (save DC 15)“) und – nur in Sätzen übers Wirken – bekannte
 * Titel und englische Zweitnamen der Zauberseiten. Nur eindeutige Seiten; nichts geraten.
 */
export function spellRefsIn(sentence: string, italics: readonly string[], pages: readonly Page[] | undefined, known: readonly { key: string; id: string }[]): string[] {
  if (!pages?.length) return [];
  const out: string[] = [];
  const add = (name: string) => {
    for (const hit of spellNamesOf(name, pages)) if (hit.id && !out.includes(hit.id)) out.push(hit.id);
  };
  for (const n of italics) if (sentence.includes(n)) add(n);
  const casting = /\bcast\b|\bwirken\b|\bwirkst\b|\bgewirkt\b|\bZauber\b|\bspells?\b/i.test(sentence);
  if (!casting) return out;
  for (const m of sentence.matchAll(/\bcast (?:the )?([A-Z][\w’'-]*(?: (?:of|from|the|and|[A-Z][\w’'-]*))*?)(?= spell\b| \(| from\b| with\b| using\b| at\b| on\b|[.,;]|$)/g)) add(m[1]!);
  for (const m of sentence.matchAll(/\b(?:den|die) Zauber ([A-ZÄÖÜ][\p{L}’'-]*(?: (?:der|des|vor|von|und|gegen|[A-ZÄÖÜ][\p{L}’'-]*))*?)(?= \(| damit\b| mit\b| zu\b| auf\b| wirken\b|[.,;]|$)/gu)) add(m[1]!);
  const low = nameKey(sentence);
  for (const k of known) {
    if (k.key.length < 5 || out.includes(k.id)) continue;
    const at = low.indexOf(k.key);
    if (at < 0) continue;
    const before = at === 0 ? ' ' : low[at - 1]!;
    const after = low[at + k.key.length] ?? ' ';
    if (/[\p{L}\d]/u.test(before) || /[\p{L}\d]/u.test(after)) continue;
    out.push(k.id);
  }
  return out;
}

/** Sätze der Bausteine eines eingefügten Gegenstands (ohne die verbrauchten Zeilen), je Satz die erkannten Zauberseiten. */
export function pastedItemSentences(blocks: readonly PasteBlock[], skip: ReadonlySet<number>, pages: readonly Page[] | undefined): ItemSentence[] {
  const known = (pages ?? []).filter((p) => p.area === 'spells' && p.deletedAt === null && !p.isTemplate).flatMap((p) => [p.title, ...p.aliases].map((n) => ({ key: nameKey(n), id: p.id })));
  // Nur eindeutige Namen (zwei Seiten gleichen Namens: keine).
  const counts = new Map<string, Set<string>>();
  for (const k of known) counts.set(k.key, new Set([...(counts.get(k.key) ?? []), k.id]));
  const unique = known.filter((k, i) => counts.get(k.key)!.size === 1 && known.findIndex((x) => x.key === k.key) === i).sort((a, b) => b.key.length - a.key.length);
  const out: ItemSentence[] = [];
  const para = (c: readonly PasteInline[]) => {
    if (c[0]?.b && VARIANT_LEAD.test(c[0].text)) return;
    const italics = c.filter((x) => x.i && x.text.trim().length > 2).map((x) => x.text.replace(/[*.,;:]+$/, '').trim());
    for (const s of splitSentences(inlineText(c))) {
      const refs = spellRefsIn(s, italics, pages, unique);
      out.push(refs.length ? { text: s, refs } : { text: s });
    }
  };
  const walk = (b: PasteBlock) => {
    if (b.type === 'p' || b.type === 'h') para(b.c);
    else if (b.type === 'ul' || b.type === 'ol') b.items.forEach((it) => it.forEach(walk));
  };
  blocks.forEach((b, i) => {
    if (!skip.has(i)) walk(b);
  });
  return out;
}

/**
 * Baustein 'item' eines eingefügten Gegenstands (Einfügen, Open5e, Großimport): Bedingung aus der Einstimmung,
 * Grundgegenstand aus der Art („Armor (Plate)“, „Weapon (any sword)“), Wirkungen aus den Sätzen (domain/itemText).
 * Tränke und Schriftrollen bekommen keinen; null = nichts Rechenbares.
 */
export function pastedItemRule(blocks: readonly PasteBlock[], skip: ReadonlySet<number>, line: { category: string; attunement: string; quote?: string }, pages: readonly Page[] | undefined, hints: PasteHint[] = []): InferredRule | null {
  if (CONSUMABLE_KIND.test(line.category)) return null;
  const weaponLike = /^\s*(?:waffe|weapon)\b/i.test(line.category);
  const armorLike = /^\s*(?:rüstung|armou?r|schild|shield)\b/i.test(line.category);
  const found = itemEffectsFromText(pastedItemSentences(blocks, skip, pages), { weaponLike, armorLike });
  // Grundgegenstand: ein Name in Klammern, den es als Gegenstandsseite gibt („Armor (Chain Mail)“), sonst wählbar.
  const inner = /\(([^)]*)\)/.exec(line.category)?.[1]?.trim() ?? '';
  const named = inner && !/\b(?:any|beliebige?[nrs]?|außer|except|or|oder)\b/i.test(inner) ? itemFinder(pages ?? [])(inner) : null;
  const shieldKind = /^\s*(?:schild|shield)\b/i.test(line.category) || /^(?:schild|shield)$/i.test(inner);
  const base = named ? { page: named.id } : shieldKind ? { pick: 'shield' as const } : weaponLike || armorLike ? itemBaseOf(line.category, null) : null;
  const needs = itemNeedsOf(!/^\s*(?:nein|no|)\s*$/i.test(line.attunement));
  const rule = itemRule(needs, base, found, { effects: found.unsure.map((u): Effect => ({ t: 'note', text: u })) });
  if (!rule) return null;
  if (inner && !named && (weaponLike || armorLike) && !/\b(?:any|beliebige?[nrs]?)\b/i.test(inner)) hints.push({ code: 'field-unsure', text: `Grundgegenstand „${inner}“ ohne Gegenstandsseite – im Baustein wählen.`, at: 'base' });
  const quote = line.quote ?? quoteOf(line.category);
  const fields: InferredField[] = [{ path: 'needs', label: 'Bedingung', sure: 'sure', quote }];
  if (rule.base) fields.push({ path: 'base', label: 'Grundgegenstand', sure: named ? 'sure' : 'unsure', quote });
  rule.effects.forEach((e, i) => fields.push({ path: `effects[${i}]`, label: EFFECT_NAMES[e.t], sure: e.t === 'note' ? 'unsure' : 'sure', quote: quoteOf(effectText(e, undefined, rule.effects)) }));
  rule.choices.forEach((c, i) => fields.push({ path: `choices[${i}]`, label: c.label || 'Wahl', sure: 'sure', quote: quoteOf(c.label) }));
  return { rule, fields };
}

/** Deutsche Namen der Werte (Seitenleiste, wenn die Feldliste fehlt) – wie die Feldlisten des SRD. */
export const PASTE_VALUE_LABELS: Record<PasteValueKey, string> = {
  'spell-level': 'Grad', school: 'Schule', 'casting-time': 'Zeitaufwand', range: 'Reichweite', components: 'Komponenten',
  duration: 'Wirkungsdauer', concentration: 'Konzentration', ritual: 'Ritual',
  'item-category': 'Kategorie', rarity: 'Seltenheit', attunement: 'Einstimmung', weight: 'Gewicht', price: 'Preis', effect: 'Wirkung',
  'feature-levels': 'Stufe',
  'creature-type': 'Kreaturentyp', size: 'Größe', speed: 'Bewegungsrate',
  'ability-scores': 'Attributswerte', 'background-skills': 'Fertigkeiten', tools: 'Werkzeug', 'starting-equipment': 'Ausrüstung',
  'feat-category': 'Kategorie', prerequisite: 'Voraussetzung', repeatable: 'Wiederholbar',
  'hit-die': 'Trefferpunktewürfel', 'primary-ability': 'Hauptattribut', saves: 'Rettungswürfe', 'class-skills': 'Fertigkeiten',
  weapons: 'Waffen', 'armor-training': 'Rüstung', 'spellcasting-ability': 'Zauberattribut',
};

// ---------------------------------------------------------------- Einstieg

const emptyInference = (): PasteInference => ({ head: null, parts: [], values: [], spell: null, consumed: [], hints: [] });

/** Teil-Bausteine (Fähigkeiten) von Klasse, Unterklasse und Spezies – nur mit Stufe oder erkannter Wirkung. */
function inferParts(entry: PasteEntry, idTaken: Set<string>, hints: PasteHint[], withLevel: boolean, pages?: readonly Page[]): InferredPart[] {
  const out: InferredPart[] = [];
  // Vorräte der Unterklasse zuerst: ihre Merkmale zahlen damit („expend one Mercy Die“).
  const own: OwnPool[] = namedPools(entry).map((x) => ({ id: x.id, name: x.name }));
  const ability = classAbilityOf(entry, pages);
  entry.parts.forEach((p, i) => {
    const r = partRule(p, i, entry.lang, idTaken, own);
    hints.push(...r.hints);
    // Feste Zauber im Satz („You always have the X and Y spells prepared“, „you learn the X cantrip“).
    const uses = r.effects.find((x): x is Extract<Effect, { t: 'uses' }> => x.t === 'uses') ?? null;
    const sp = featPartSpells(p, pages, uses, idTaken, { feature: true, ability });
    r.choices.push(...sp.choices);
    classSkillsChoice(p, r, pages);
    const base = r.effects.length;
    r.effects.push(...sp.effects);
    r.fields.push(...sp.fields.map((f) => ({ ...f, path: f.path.replace(/^effects\[(\d+)\]/, (_m, n: string) => `effects[${base + Number(n)}]`) })));
    hints.push(...sp.hints);
    // Zauber in Möglichkeiten einer Wahl (Tabelle „… | Zaubertrick“): Hinweis → Zauber, wenn die Seite da ist.
    const listAbility = spellAbilityOf(p.blocks.flatMap(blockTexts).join(' '));
    for (const c of r.choices) {
      if (c.from.from !== 'list') continue;
      for (const o of c.from.options) {
        const found = pages ? spellsFromNotes(o.effects, pages) : [];
        if (!found.length) continue;
        const names = new Set(found.flatMap((e) => (e.t === 'spell' ? [e.spell] : [])));
        const kept = o.effects.filter((e) => {
          if (e.t !== 'note') return true;
          const m = SPELL_NOTE.exec(e.text);
          const id = m && pages ? spellPageOf(m[3]!, pages) : null;
          return !(id && names.has(id));
        });
        o.effects = [...kept, ...found.map((e) => (listAbility && e.t === 'spell' ? { ...e, ability: listAbility } : e))];
      }
    }
    const level = withLevel ? p.level : null;
    if (level === null && !r.effects.length && !r.choices.length) return;
    const rule: FeatureRule = { variant: 'feature', choices: r.choices, effects: r.effects, levels: level !== null ? [level] : [1] };
    const fields = [...r.fields];
    if (level !== null) fields.unshift({ path: 'levels', label: 'Stufe', sure: 'sure', quote: `${p.level}` });
    out.push({ part: i, rule: { rule, fields, ...(r.outdated.length ? { outdated: r.outdated } : {}), ...(r.recent.length ? { recent: r.recent } : {}) } });
  });
  return out;
}

// ---------------------------------------------------------------- Über Teile hinweg (Manöver, Würfelvorrat)

const slugOf = (s: string): string =>
  s.replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');

const partSentences = (p: PastePart): string[] => p.blocks.flatMap(blockTexts).flatMap(splitSentences);

/**
 * Teil, der eine Auswahl aufzählt („Maneuver Options“): mindestens drei Unterüberschriften mit je 1–3 Absätzen und
 * kaum Text davor – heißt er „… Options“, auch fette Etiketten am Absatzanfang. Liefert die Möglichkeiten (nur Name und
 * eine gedruckte Voraussetzung, kein Buchtext) mit den Sätzen ihres Absatzes (`body`, nur zum Lesen).
 */
export function optionsOfPart(p: PastePart): { id: string; label: string; text?: string; body: string[] }[] | null {
  const byLabel = /\b(?:options|optionen)$/i.test(p.name.trim()) && !p.blocks.some((b) => b.type === 'h');
  if (byLabel) {
    const first = p.blocks.findIndex(isLabelled);
    const own = p.blocks.slice(first);
    if (first < 0 || first > 2 || own.filter(isLabelled).length < 3) return null;
    const list: { id: string; label: string; body: string[] }[] = [];
    for (const b of own) {
      const text = blockTexts(b).flatMap(splitSentences);
      if (!isLabelled(b)) {
        list[list.length - 1]!.body.push(...text);
        continue;
      }
      const label = b.type === 'p' ? b.c[0]!.text.replace(/[:.]\s*$/, '').trim() : '';
      const id = slugOf(label);
      if (!id || list.some((x) => x.id === id)) return null;
      list.push({ id, label, body: b.type === 'p' ? splitSentences(inlineText(b.c.slice(1))) : text });
    }
    return list;
  }
  const heads = p.blocks.map((b, i) => (b.type === 'h' ? i : -1)).filter((i) => i >= 0);
  if (heads.length < 3) return null;
  const before = heads[0]!;
  if (before > 2) return null;
  const out: { id: string; label: string; text?: string; body: string[] }[] = [];
  const ids = new Set<string>();
  for (let k = 0; k < heads.length; k++) {
    const at = heads[k]!;
    const end = heads[k + 1] ?? p.blocks.length;
    const body = p.blocks.slice(at + 1, end);
    if (body.length < 1 || body.length > 4) return null;
    const h = p.blocks[at]!;
    const label = h.type === 'h' ? inlineText(h.c).replace(/[.:]\s*$/, '').trim() : '';
    let id = slugOf(label) || `option-${k}`;
    for (let n = 2; ids.has(id); n++) id = `${slugOf(label) || `option-${k}`}-${n}`;
    ids.add(id);
    const o: { id: string; label: string; text?: string; body: string[] } = { id, label, body: body.flatMap(blockTexts).flatMap(splitSentences) };
    const first = body[0] ? blockTexts(body[0]).join(' ').trim() : '';
    const pre = /^(?:prerequisites?|voraussetzung(?:en)?)\s*:\s*([^.]*)/i.exec(first);
    if (pre) o.text = `${/^v/i.test(first) ? 'Voraussetzung' : 'Prerequisite'}: ${pre[1]!.trim()}`;
    out.push(o);
  }
  return out;
}

/** Immer vorbereitete Zauber einer Unterklassen-Seite mit ihrer Stufe: ihre festen Zauber, sonst die Spalte „Zauber“
 * ihres Stufen-Blocks (SRD). */
function listedSpells(page: Page): Effect[] {
  const out: Effect[] = [];
  const blocks = blockSources(page);
  for (const b of blocks) {
    if (b.kind !== 'rule') continue;
    for (const e of (reviveRuleBlockData(b)?.rule.effects ?? [])) if ((e.t === 'spell' && e.mode === 'prepared') || (e.t === 'note' && /^Immer vorbereitet\b/.test(e.text))) out.push(e);
  }
  if (out.length) return out;
  for (const b of blocks) {
    const levels = b.kind === 'levels' ? reviveLevels(b.levels) : null;
    const col = levels?.columns.find((c) => c.id === 'srd521-c-spells' && c.type === 'refs');
    if (!levels || !col) continue;
    for (const row of levels.rows) {
      const cell = row.cells[col.id];
      if (Array.isArray(cell)) for (const ref of cell) out.push({ t: 'spell', spell: ref.id, mode: 'prepared', level: row.level });
    }
  }
  return out;
}

/**
 * „Select one of the following Cleric domains: … The Domain Spells of your chosen domain are … spells for you“: eine Wahl,
 * deren Möglichkeiten die Zauber der genannten Unterklassen-Seiten mitbringen. Ohne die Seite bleibt nur der Name.
 */
function domainChoices(entry: PasteEntry, parts: InferredPart[], pages: readonly Page[] | undefined, hints: PasteHint[]): void {
  if (!pages) return;
  entry.parts.forEach((p, pi) => {
    const ss = partSentences(p);
    const lead = ss.map((s) => /\b(?:select|choose) one of the following [A-Z]\w+ (domain|oath|circle)s?: (.+?)\.?$/i.exec(s)).find((m) => m);
    if (!lead || !ss.some((s) => /\balways have the listed spells prepared\b/i.test(s))) return;
    const ip = parts.find((x) => x.part === pi);
    if (!ip || ip.rule.rule.choices.length) return;
    const missing: string[] = [];
    const options = splitList(lead[2]!).map((name): ChoiceOption => {
      const full = `${name} ${lead[1]!}`.toLowerCase();
      const page = pages.find((x) => x.deletedAt === null && [x.title, ...x.aliases].some((t) => t.trim().toLowerCase() === full));
      const effects = page ? listedSpells(page) : [];
      if (!effects.length) missing.push(name);
      return { id: slugOf(name), label: page?.title ?? name, effects };
    });
    if (options.length < 2) return;
    ip.rule.rule.choices.push({ id: slugOf(p.name), label: p.name, count: 1, from: { from: 'list', options } });
    if (missing.length) hints.push({ code: 'field-missing', text: `„${p.name}“: Zu ${missing.join(', ')} gibt es noch keine Seite mit Zaubern – bitte im Baustein ergänzen.`, at: p.name });
  });
}

/** Zusatzschaden einer Möglichkeit aus dem Würfel des Merkmals („equal to two rolls of your X Die“): „+2 Würfel Kälte“. */
function optionDice(body: readonly string[], lang: PasteLang): string | null {
  for (const s of body) {
    const m = /\b(?:takes?|plus) (?:extra )?([A-Z]\w+) damage equal to (one|two|three) rolls? of your [A-Z][\w’' -]*? Die\b/.exec(s);
    const n = m ? parseNumberWord(m[2]!) : null;
    const type = m ? damageIn(`${m[1]!} damage`, lang)[0] : undefined;
    if (n && type) return `+${n} Würfel ${DAMAGE_TYPES.find((d) => d.key === type)?.label ?? type}`;
  }
  return null;
}

/** „Maneuver Options“ → „maneuver“ (Vergleich mit „maneuvers“ im Text). */
const optionStem = (name: string): string => nameKey(name).replace(/\s*(?:options?|optionen|auswahl)$/i, '').replace(/(?:e?s|en|n)$/i, '');

const COUNT_WORDS = String.raw`(\w+)`;
const LEARN_EN = new RegExp(String.raw`\byou (?:learn|know|gain) ${COUNT_WORDS} ([a-z][a-z’' -]*?) of your choice\b`, 'i');
const LEARN_MORE_EN = new RegExp(String.raw`\byou (?:learn|gain) ${COUNT_WORDS} (?:additional|more) ([a-z][a-z’' -]*?) of your choice\b[^.]*?\blevels? (${LEVEL_LIST})`, 'i');
const LEARN_DE = new RegExp(String.raw`\bdu (?:lernst|erlernst|kennst|erhältst) ${COUNT_WORDS} ([a-zäöüß][\wäöüß -]*?) (?:deiner wahl|nach wahl)\b`, 'i');
const LEARN_MORE_DE = new RegExp(String.raw`stufen? (${LEVEL_LIST})\b[^.]*?\b(?:lernst|erlernst|erhältst) du ${COUNT_WORDS} (?:weitere|zusätzliche) ([a-zäöüß][\wäöüß -]*?)\b(?: deiner wahl|[.,])`, 'i');

const POOL_EN = /\b[Yy]ou have (\w+) ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*)* Dic?e)\b/;
const POOL_DE = /\b[Dd]u (?:hast|verfügst über) (\w+) ([A-ZÄÖÜ][\wäöüß-]*würfel)\b/;
const DIE_SIZE = /\b[dW](4|6|8|10|12)s?\b/;

/**
 * Was erst über mehrere Teile einer Klasse oder Unterklasse aufgeht (Kampfmeister): eine Auswahl aus einem Teil mit
 * Unterüberschriften („Maneuver Options“), deren Anzahl ein anderer Teil nennt („You learn three maneuvers of your
 * choice … two additional … at levels 7, 10, and 15“), und ein Würfelvorrat („You have four Superiority Dice, which are
 * d8s … Short or Long Rest … levels 7 (five dice total) and 15 (six …)“, „Your Superiority Die becomes a d10“).
 * Ergänzt `parts` (nur neue Wahl- und Nutzungs-Kennungen).
 */
export function crossPartRules(entry: Pick<PasteEntry, 'parts' | 'lang'>, parts: InferredPart[], hints: PasteHint[]): void {
  const ruleOf = (i: number): FeatureRule => {
    let ip = parts.find((x) => x.part === i);
    if (!ip) {
      const level = entry.parts[i]!.level;
      ip = { part: i, rule: { rule: { variant: 'feature', choices: [], effects: [], levels: level !== null ? [level] : [1] }, fields: [] } };
      parts.push(ip);
      parts.sort((a, b) => a.part - b.part);
    }
    return ip.rule.rule as FeatureRule;
  };
  const taken = (r: FeatureRule, id: string) => r.choices.some((c) => c.id === id);
  const own: OwnPool[] = namedPools(entry).map((x) => ({ id: x.id, name: x.name }));

  // 1. Auswahl aus einem Teil mit Unterüberschriften.
  entry.parts.forEach((op, oi) => {
    const options = optionsOfPart(op);
    if (!options) return;
    const stem = optionStem(op.name);
    if (!stem) return;
    /** Möglichkeiten für den Teil, der die Wahl trägt: je eine Aktion mit ihrem Preis. */
    const priced = (r: FeatureRule, learner: PastePart): ChoiceOption[] => {
      // Nennt der Absatz keinen Vorrat, zahlt die Möglichkeit eine Nutzung des Merkmals, nach dem sie heißt.
      const uses = optionStem(learner.name) === stem ? r.effects.find((e): e is Extract<Effect, { t: 'uses' }> => e.t === 'uses' && !e.level) : undefined;
      return options.map(({ body, ...raw }) => {
        const o = { ...raw, ...(body.some((x) => REPEAT_OPTION.test(x)) ? { repeatable: true as const } : {}) };
        const at = body.findIndex((x) => parseOptionCost(x, own) !== null);
        const cost = at >= 0 ? parseOptionCost(body[at]!, own) : uses ? { uses: uses.id, n: 1 } : null;
        if (!cost) return { ...o, effects: [] };
        const activation = (at >= 0 ? parseActivation(body[at]!, entry.lang)?.activation : undefined) ?? 'other';
        const dice = at >= 0 ? null : optionDice(body, entry.lang);
        return { ...o, effects: [{ t: 'optionAction', name: o.label, activation, cost, ...(dice ? { text: dice } : {}) }] };
      });
    };
    const nounFits = (noun: string) => {
      const n = optionStem(noun);
      return n === stem || n.endsWith(stem) || stem.endsWith(n);
    };
    let found = false;
    entry.parts.forEach((p, pi) => {
      if (pi === oi) return;
      for (const sen of partSentences(p)) {
        const more = LEARN_MORE_EN.exec(sen);
        const moreDe = more ? null : LEARN_MORE_DE.exec(sen);
        if (more || moreDe) {
          const [count, noun, levels] = more ? [more[1]!, more[2]!, more[3]!] : [moreDe![2]!, moreDe![3]!, moreDe![1]!];
          const n = parseNumberWord(count);
          const at = levelListOf(levels);
          if (n && at.length && nounFits(noun)) {
            const r = ruleOf(pi);
            const id = `${slugOf(noun.replace(/([^s])$/, '$1s'))}-more`;
            if (!taken(r, id)) r.choices.push({ id, label: `${noun.trim().replace(/^./, (c) => c.toUpperCase())} (weitere)`, count: n, at, from: { from: 'list', options: priced(r, p) } });
            found = true;
          }
          continue;
        }
        const m = LEARN_EN.exec(sen) ?? LEARN_DE.exec(sen);
        if (!m || /^(?:additional|more|other|weitere|zusätzliche)\b/i.test(m[2]!.trim())) continue;
        const n = parseNumberWord(m[1]!);
        if (!n || n > 20 || !nounFits(m[2]!)) continue;
        const r = ruleOf(pi);
        const id = slugOf(m[2]!);
        if (!taken(r, id)) r.choices.push({ id, label: m[2]!.trim().replace(/^./, (c) => c.toUpperCase()), count: n, ...(p.level !== null ? { at: [p.level] } : {}), from: { from: 'list', options: priced(r, p) } });
        found = true;
      }
    });
    // Fette Etiketten sind hier Möglichkeiten: was einzelne bewirken, gehört nicht fest zum Merkmal.
    if (found && !op.blocks.some((b) => b.type === 'h')) {
      const ip = parts.find((x) => x.part === oi);
      if (ip) {
        ip.rule.outdated = [...(ip.rule.outdated ?? []), ...ip.rule.rule.effects.map((was) => ({ was }))];
        ip.rule.rule.effects = [];
        ip.rule.fields = ip.rule.fields.filter((f) => !f.path.startsWith('effects'));
      }
    }
    if (!found && op.blocks.some((b) => b.type === 'h')) {
      const r = ruleOf(oi);
      const id = slugOf(stem) || 'options';
      if (!taken(r, id)) r.choices.push({ id, label: op.name, count: 1, from: { from: 'list', options: options.map(({ body: _body, ...o }) => ({ ...o, effects: [] })) } });
      hints.push({ code: 'field-unsure', text: `„${op.name}“ als Auswahl erkannt, Anzahl nicht gefunden – bitte im Regelbaustein prüfen.`, at: 'choices' });
    }
  });

  // Würfel eines Merkmals mit eigener Staffel („Your X Die is a d6 … a d8 at level 10, a d10 at level 15“): eine
  // Schadenszeile, die mitwächst.
  entry.parts.forEach((p, pi) => {
    const ss = partSentences(p);
    const base = ss.map((x) => /\bYour ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*)*) Die is an? d(\d{1,2})\b/.exec(x)).find((x) => x);
    if (!base || !ss.some((x) => new RegExp(String.raw`\b${base[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\b[^.]*\boptions?\b`, 'i').test(x))) return;
    const r = ruleOf(pi);
    const label = `${base[1]!} Die`;
    const e: Extract<Effect, { t: 'extraDamage' }> = { t: 'extraDamage', on: 'feature', dice: `1W${base[2]!}`, label, note: 'je Würfel der gewählten Möglichkeit' };
    r.effects.push(e);
    const steps = ss.filter((x) => /\bdie (?:becomes|changes to) an? d\d/i.test(x)).join(' ');
    for (const m of steps.matchAll(/\bd(\d{1,2}) at (?:[A-Z]\w+ )?level (\d{1,2})\b/g)) r.effects.push({ ...e, dice: `1W${m[1]!}`, level: Number(m[2]) });
  });

  // 2. Vorräte der Unterklasse (Würfel, Punkte) mit Steigerung nach Stufen.
  for (const pool of namedPools(entry, hints)) {
    const r = ruleOf(pool.part);
    if (r.effects.some((e) => e.t === 'uses' && e.id === pool.id)) continue;
    r.effects.push(...pool.effects);
    // Eine Aktion des Teils zählt den Vorrat (nur, wenn der Text den Vorrat selbst nennt, nicht bei Tabellen).
    if (pool.kind === 'dice') for (const e of r.effects) if (e.t === 'action' && !e.uses) e.uses = pool.id;
  }

  // 3. Spätere Merkmale ändern die Nutzungen eines früheren: „You regain all expended uses of your X when you finish a
  // Short or Long Rest“, „regain one expended use of X when you finish a Short Rest“ → dieselbe Kennung ab der Stufe.
  entry.parts.forEach((p, pi) => {
    if (p.level === null) return;
    for (const sen of partSentences(p)) {
      const m = /\bregain (all|one)(?: of your)? expended uses? of (?:your |the )?([A-Z][\w’'-]*(?: (?:of |the )*[A-Z][\w’'-]*)*)(?: feature)? when(?:ever)? you finish a (Short(?: or Long)?) Rest\b/.exec(sen)
        ?? /\bwhen(?:ever)? you finish a (Short(?: or Long)?) Rest, you (?:also )?regain (all|one)(?: of your)? expended uses? of (?:your |the )?([A-Z][\w’'-]*(?: (?:of |the )*[A-Z][\w’'-]*)*)/.exec(sen);
      if (!m) continue;
      const [amount, name] = /^Short/.test(m[1]!) ? [m[2]!, m[3]!] : [m[1]!, m[2]!];
      const ti = entry.parts.findIndex((q, i) => i !== pi && nameKey(q.name) === nameKey(name));
      const target = ti < 0 ? undefined : parts.find((x) => x.part === ti)?.rule.rule;
      const base = target?.effects.find((e): e is Extract<Effect, { t: 'uses' }> => e.t === 'uses' && !e.level && /^u\d+$/.test(e.id));
      if (!target || !base || base.rest !== 'long' || base.shortRegain) continue;
      const { shortRegain: _s, level: _l, ...rest } = base;
      void _s;
      void _l;
      target.effects.push(amount === 'all' ? { ...rest, rest: 'short', level: p.level } : { ...rest, shortRegain: 1, level: p.level });
    }
  });
}

/** Vorrat, den eine Unterklasse mitbringt: Wirkungen 'uses' (mit Stufen) am Teil `part`. */
interface NamedPool extends OwnPool {
  part: number;
  kind: 'dice' | 'table' | 'points' | 'rolls';
  effects: Extract<Effect, { t: 'uses' }>[];
}

const REGAIN_POOL = /\bregain (?:all|one)(?: of)?(?: your)? (?:expended|spent) ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*)* (?:Dice|Points))\b/;

/**
 * Vorräte einer Klasse oder Unterklasse: „You have four Tide Dice, which are d8s … levels 7 (five dice total)“, eine
 * Tabelle „<Klasse> Level | Die Size | Number“ (die Kennung trägt die Klasse: zwei Unterklassen mit gleichnamigen
 * Würfeln zählen getrennt), „You have 4 Ink Points“ und Vorhersage-Würfe („roll two d20s and record …“).
 */
function namedPools(entry: Pick<PasteEntry, 'parts' | 'lang'>, hints: PasteHint[] = []): NamedPool[] {
  const out: NamedPool[] = [];
  const dieText = (name: string, die: number | null): string => (die ? `${name} (${entry.lang === 'de' ? 'W' : 'd'}${die})` : name);
  entry.parts.forEach((p, pi) => {
    const ss = partSentences(p);
    const start = p.level ?? 1;
    const regain = ss.find((x) => REGAIN_POOL.test(x));
    const regained = regain ? REGAIN_POOL.exec(regain)![1]! : null;

    // Tabelle: Größe und Anzahl je Stufe.
    const table = p.blocks.find((b): b is Extract<PasteBlock, { type: 'table' }> => {
      const h = b.type === 'table' ? (b.head ?? []).map((c) => inlineText(c).trim()) : [];
      return h.length === 3 && /^[A-Z]\w+ Level$/.test(h[0]!) && /^Die Size$/i.test(h[1]!) && /^Number$/i.test(h[2]!);
    });
    if (table && regain && regained && / Dice$/.test(regained)) {
      const cls = inlineText(table.head![0]!).trim().replace(/ Level$/, '');
      const id = slugOf(`${cls} ${regained}`);
      const all = /\bregain all\b|\ball of them\b/i.test(regain);
      const oneShort = /\bregain one\b[^.]*?\bShort Rest\b/i.test(regain) && /\bLong Rest\b/i.test(regain);
      const effects: NamedPool['effects'] = [];
      for (const r of table.rows) {
        const [level, die, count] = [0, 1, 2].map((k) => Number(/\d+/.exec(inlineText(r[k] ?? []))?.[0])) as [number, number, number];
        if (![level, die, count].every((n) => Number.isInteger(n) && n > 0) || level > 20) continue;
        const e: NamedPool['effects'][number] = { t: 'uses', id, label: dieText(regained, die), count, rest: oneShort || !/\bShort\b/.test(regain) ? 'long' : 'short' };
        if (oneShort && all) e.shortRegain = 1;
        if (level > start) e.level = level;
        effects.push(e);
      }
      if (effects.length && !effects[0]!.level) out.push({ id, name: regained, part: pi, kind: 'table', effects });
      return;
    }

    // Punkte: „You have 4 Ink Points“ (bekannte Vorräte und Treffer-/Erfahrungspunkte nicht).
    if (regain && regained && / Points$/.test(regained) && poolIdOf(regained) === null && !/\b(?:Hit|Experience) Points$/.test(regained)) {
      const have = ss.map((x) => /\b[Yy]ou have (\w+) ((?:[A-Z][\w’'-]* )+Points)\b/.exec(x)).find((m) => m?.[2] === regained);
      const count = have ? parseNumberWord(have[1]!) : null;
      if (count) {
        const id = slugOf(regained);
        out.push({ id, name: regained, part: pi, kind: 'points', effects: [{ t: 'uses', id, label: regained, count, rest: /\bShort\b/.test(regain) ? 'short' : 'long' }] });
        return;
      }
    }

    // Vorhersage: so viele W20 nach jeder Langen Rast; ein späteres Merkmal nennt eine höhere Anzahl.
    const rolls = ss.map((x) => /\bfinish a Long Rest, roll (\w+) d20s and record\b/i.exec(x)).find((m) => m);
    const n = rolls ? parseNumberWord(rolls[1]!) : null;
    if (n) {
      const id = slugOf(p.name);
      const base = { t: 'uses' as const, id, label: p.name, rest: 'long' as const };
      out.push({ id, name: p.name, part: pi, kind: 'rolls', effects: [{ ...base, count: n }] });
      entry.parts.forEach((q, qi) => {
        const more = qi === pi ? null : partSentences(q).map((x) => /\broll (\w+) d20s for your ([A-Z][\w’' -]*?) feature\b/i.exec(x)).find((m) => m && nameKey(m[2]!) === nameKey(p.name));
        const c = more ? parseNumberWord(more[1]!) : null;
        if (c) out.push({ id, name: p.name, part: qi, kind: 'rolls', effects: [{ ...base, count: c }] });
      });
      return;
    }

    const pool = dicePool(entry, p, ss, hints);
    if (pool) out.push({ ...pool, part: pi, kind: 'dice' });
  });
  return out;
}

/** Würfelvorrat im Text mit Steigerung nach Stufen und größerem Würfel in späteren Teilen (Kampfmeister). */
function dicePool(entry: Pick<PasteEntry, 'parts' | 'lang'>, p: PastePart, ss: readonly string[], hints: PasteHint[]): Pick<NamedPool, 'id' | 'name' | 'effects'> | null {
  let pool: { count: number; name: string; die: number | null } | null = null;
  for (const sen of ss) {
    const m = POOL_EN.exec(sen) ?? POOL_DE.exec(sen);
    const n = m ? parseNumberWord(m[1]!) : null;
    if (m && n && n <= 20) {
      const d = DIE_SIZE.exec(sen);
      pool = { count: n, name: m[2]!, die: d ? Number(d[1]) : null };
      break;
    }
  }
  if (!pool) return null;
  const { count: first, name } = pool;
  const word = name.split(' ')[0]!.toLowerCase().replace(/würfel$/, '');
  const about = ss.filter((x) => x.toLowerCase().includes(word));
  const restText = about.find((x) => /\b(?:regain|zurück)\b/i.test(x)) ?? '';
  const rest: RestKind = /\bshort\b|\bkurze/i.test(restText) ? 'short' : 'long';
  if (!restText) hints.push({ code: 'field-unsure', text: `„${name}“: Rast nicht erkannt – Lange Rast angenommen.`, at: 'effects' });
  const size = pool.die ?? (Number(about.map((x) => DIE_SIZE.exec(x)).find((x) => x)?.[1]) || null);
  const steps = countSteps(about);
  // Größerer Würfel in einem späteren Teil.
  const dice: { level: number; die: number }[] = [];
  entry.parts.forEach((q) => {
    if (q.level === null) return;
    for (const sen of partSentences(q)) {
      const m = /\b[Yy]our [A-Z][\w’'-]*(?: [A-Z][\w’'-]*)* Die becomes an? d(\d+)\b/.exec(sen) ?? /\bdein [A-ZÄÖÜ][\wäöüß-]*würfel wird (?:zu )?(?:einem |einem )?W(\d+)\b/i.exec(sen);
      if (m) dice.push({ level: q.level, die: Number(m[1]) });
    }
  });
  const id = slugOf(name);
  const start = p.level ?? 1;
  const levels = [...new Set([start, ...steps.map((x) => x.level), ...dice.map((x) => x.level)])].filter((l) => l >= start).sort((a, b) => a - b);
  const effects = levels.map((l): NamedPool['effects'][number] => {
    const count = steps.filter((x) => x.level <= l).pop()?.count ?? first;
    const die = dice.filter((x) => x.level <= l).sort((a, b) => a.level - b.level).pop()?.die ?? size;
    const label = die ? `${name} (${entry.lang === 'de' ? 'W' : 'd'}${die})` : name;
    return { t: 'uses', id, label, count, rest, ...(l !== start ? { level: l } : {}) };
  });
  return { id, name, effects };
}

/**
 * Regel-Erkennung eines Eintrags. `pages` (optional): die Kampagne, um gedruckte Namen mit vorhandenen Seiten zu
 * verbinden (Zauber einer Unterklasse, Talent eines Hintergrunds). Rein und deterministisch.
 */
// ---------------------------------------------------------------- Werte aus der Klassentabelle

const COLUMN_CACHE = new WeakMap<readonly Page[], { length: number; cols: KnownColumn[] }>();

/** Spalten (ohne Verweise) aller Stufen-Blöcke der Kampagne – für „the X column“ / „your X die“. */
function campaignColumns(pages: readonly Page[] | undefined): KnownColumn[] {
  if (!pages) return [];
  const hit = COLUMN_CACHE.get(pages);
  if (hit && hit.length === pages.length) return hit.cols;
  const cols: KnownColumn[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const b of blockSources(p)) {
      if (b.kind !== 'levels') continue;
      for (const c of b.levels.columns) if (c.type !== 'refs' && !cols.some((x) => x.id === c.id)) cols.push({ id: c.id, name: c.name });
    }
  }
  COLUMN_CACHE.set(pages, { length: pages.length, cols });
  return cols;
}

/**
 * Merkmale von Klassen und Unterklassen: Verweise auf Spalten der Klassentabelle („the amount shown in the Rage Damage
 * column“, „your Martial Arts die“, „laut Spalte „Kampfkünste““) werden die Wirkung 'columnValue'. Aufgelöst über die
 * eigene Tabelle des Eintrags, die Stufen-Blöcke der Kampagne und die SRD-Namen; ein ausdrücklich genannter Name ohne
 * Treffer wird ein Hinweis. Spalten, die das Merkmal schon zählt (Nutzungen, Wahlen), bleiben weg.
 */
/**
 * Würfel aus einer Spalte an 'tempHp', 'healFrom', 'extraDamage' und 'attackStyle' („a roll of your Martial Arts die“): der gedruckte Name (`?Name`) wird
 * zur Kennung der Spalte; ohne Treffer fällt die Spalte weg und ein Hinweis bleibt (der Würfel ist dann selbst zu würfeln).
 */
export function resolveGainColumns(rule: { effects: Effect[] }, known: readonly KnownColumn[], hints: PasteHint[], at: string): void {
  for (const [i, e] of rule.effects.entries()) {
    if ((e.t !== 'tempHp' && e.t !== 'healFrom' && e.t !== 'extraDamage' && e.t !== 'attackStyle') || !e.column?.startsWith('?')) continue;
    const name = e.column.slice(1);
    const col = resolveColumn(name, known);
    if (col) e.column = col.id;
    else {
      delete e.column;
      if (e.t === 'tempHp' || e.t === 'healFrom') delete e.rolls;
      // Schaden ganz ohne Würfel rechnete falsch: dann nur ein Hinweis.
      if (e.t === 'extraDamage') rule.effects[i] = { t: 'note', text: `${e.label ?? at}: zusätzlicher Schaden mit deinem Würfel „${name}“${e.note ? ` (${e.note})` : ''}.` };
      hints.push({ code: 'field-missing', text: `Würfel „${name}“ nicht in einer Klassentabelle gefunden – im Baustein „Würfel aus Spalte“ wählen.`, at });
    }
  }
}

export function columnValuesOfParts(entry: Pick<PasteEntry, 'parts' | 'blocks'>, parts: InferredPart[], pages: readonly Page[] | undefined, hints: PasteHint[]): void {
  const own: KnownColumn[] = [];
  for (const b of entry.blocks) {
    if (b.type !== 'table' || !b.head) continue;
    for (const h of b.head.slice(1)) {
      const name = inlineText(h).trim();
      if (name) own.push(pastedColumn(name));
    }
  }
  const known = [...own, ...campaignColumns(pages)];
  for (const ip of parts) {
    const part = entry.parts[ip.part];
    const rule = ip.rule.rule;
    resolveGainColumns(rule, known, hints, part?.name ?? '');
    if (!part || rule.variant !== 'feature') continue;
    const text = part.blocks.flatMap(blockTexts).join(' ');
    const counted = new Set<string>([
      ...rule.effects.flatMap((e) => (e.t === 'uses' && typeof e.count !== 'number' && 'column' in e.count ? [e.count.column] : [])),
      ...rule.choices.flatMap((c) => (typeof c.count !== 'number' && 'column' in c.count ? [c.count.column] : [])),
    ]);
    for (const ref of columnRefs(text)) {
      const col = resolveColumn(ref.name, known);
      if (!col) {
        if (ref.explicit) hints.push({ code: 'field-missing', text: `Spalte „${ref.name}“ nicht in einer Klassentabelle gefunden – „Wert aus der Klassentabelle“ im Baustein selbst wählen.`, at: part.name });
        continue;
      }
      if (counted.has(col.id) || rule.effects.some((e) => e.t === 'columnValue' && e.column === col.id)) continue;
      const eff: Effect = { t: 'columnValue', column: col.id, label: col.name, ...(ref.die ? { die: ref.die } : {}) };
      rule.effects.push(eff);
      ip.rule.fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Wert aus der Klassentabelle', sure: 'sure', quote: ref.quote });
    }
  }
}

export function inferRules(entry: PasteEntry, pages?: readonly Page[]): PasteInference {
  const inf = emptyInference();
  const hints = inf.hints;
  const values = inf.values;
  switch (entry.kind) {
    case 'page':
      return inf;
    case 'spell':
      inf.spell = inferSpell(entry, values, hints);
      return inf;
    case 'item': {
      const it = inferItem(entry, values, hints, pages);
      inf.consumed = it.consumed;
      inf.head = it.head;
      return inf;
    }
    case 'subclass': {
      const taken = new Set<string>();
      inf.head = subclassHead(entry, pages, hints);
      inf.parts = inferParts(entry, taken, hints, true, pages);
      crossPartRules(entry, inf.parts, hints);
      domainChoices(entry, inf.parts, pages, hints);
      columnValuesOfParts(entry, inf.parts, pages, hints);
      return inf;
    }
    case 'class': {
      const taken = new Set<string>();
      const hs = headersIn(entry.intro, CLASS_LABELS);
      inf.head = classHead(entry, hs, hints, values, taken, pages);
      inf.consumed = consumedBy(hs);
      inf.parts = inferParts(entry, new Set(), hints, true, pages);
      crossPartRules(entry, inf.parts, hints);
      columnValuesOfParts(entry, inf.parts, pages, hints);
      return inf;
    }
    case 'species': {
      const hs = headersIn(entry.intro, SPECIES_LABELS);
      inf.head = speciesHead(entry, hs, hints, values);
      inf.consumed = consumedBy(hs);
      // Merkmale stehen mit eigenem Baustein auf derselben Seite: Kennungen der Wahlen über alle eindeutig.
      inf.parts = inferParts(entry, new Set(), hints, false, pages);
      for (const ip of inf.parts) resolveGainColumns(ip.rule.rule, campaignColumns(pages), hints, entry.parts[ip.part]?.name ?? entry.title);
      return inf;
    }
    case 'background': {
      const hs = headersIn(entry.blocks, BACKGROUND_LABELS);
      inf.head = backgroundHead(entry, hs, pages, hints, values);
      inf.consumed = consumedBy(hs);
      return inf;
    }
    case 'feat': {
      inf.head = featHead(entry, hints, values, new Set(), pages);
      resolveGainColumns(inf.head.rule, campaignColumns(pages), hints, entry.title);
      return inf;
    }
  }
}

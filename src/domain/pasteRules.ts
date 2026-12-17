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
import { equipOptionsFromText } from './pasteEquip';
import {
  CONDITION_TYPES, DAMAGE_TYPES, emptyRule, LANGUAGES, TOOLS,
  type AbilityKey, type Activation, type ArmorKey, type BackgroundRule, type Choice, type ClassRule, type ConditionKey, type DamageType, type Effect, type HealSpec,
  type FeatCategory, type FeatRule, type FeatureRule, type RestKind, type RuleBlock, type SenseKey, type SizeKey, type SpeciesRule,
  type SpeedMode, type SubclassRule, type UsesCount, type WeaponCategory,
} from './ruleBlocks';
import type {
  Confidence, InferredField, InferredPart, InferredRule, PasteBlock, PasteEntry, PasteHint, PasteInference, PasteInline, PasteLang,
  PastePart, PasteSpellExtra, PasteValue, PasteValueKey,
} from './pasteTypes';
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
  s.trim().toLocaleLowerCase('de').replace(/[’'`]/g, '').replace(/\s+/g, ' ').replace(/[.:;,]+$/, '').trim();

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
    .replace(/\s*,?\s*(?:if you don['’]t already have (?:it|them|proficiency(?: with (?:it|them))?)|if you (?:already )?lack (?:it|them)|(?:falls|wenn) du (?:darin |damit )?(?:noch )?(?:nicht|keine Übung)\b.*)$/i, '')
    .replace(/^(?:one type of|one kind of|the|a|an|eine?n?|die|das|den|der)\s+/i, '')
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
 * deinem Übungsbonus“, „Kurze oder Lange Rast“ ebenso. null = kein Muster.
 */
export function parseUses(sentence: string, lang: PasteLang): { count: UsesCount; rest: RestKind; sure: Confidence; quote: string } | null {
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
  const abilityWord = /(strength|dexterity|constitution|intelligence|wisdom|charisma) modifier/.exec(t)
    ?? /(stärke|geschicklichkeits?|konstitutions?|intelligenz|weisheits?|charisma)[-\s]?modifikator/.exec(t);
  if (/proficiency bonus/.test(t) && /(number of times|times equal|equal to your proficiency bonus|uses? equal)/.test(t)) count = { pb: true };
  else if (/übungsbonus/.test(t) && /(so oft|anzahl|häufigkeit|entspricht|gleich|in höhe)/.test(t)) count = { pb: true };
  else if (abilityWord?.[1] && /(number of times|equal to|so oft|anzahl|häufigkeit|entspricht|gleich|in höhe|minimum of once|mindestens einmal)/.test(t)) {
    const a = abilityOf(abilityWord[1].replace(/s$/, '').replace(/-$/, ''));
    if (a) count = { ability: a };
  }
  if (count === null) {
    const n = /\b(once|twice|three times|four times|five times|(\d+) times)\b/.exec(t) ?? /\b(einmal|zweimal|dreimal|viermal|fünfmal|(\d+)[- ]?mal)\b/.exec(t);
    if (n?.[2]) count = Number(n[2]);
    else if (n?.[1]) count = parseNumberWord(n[1].replace(/ times$/, '')) ?? 1;
  }
  if (count === null) {
    // „can't use it again until …“ / „erst (wieder) nach … erneut“ → einmal.
    if (/(can[’']?t|cannot|can not) (?:use|do|be used|activate|cast)[^.]*?(?:again )?until/.test(t) || /\bonce used\b/.test(t)) count = 1;
    // „you must finish a Long Rest before you can cast it in this way again“ / „musst eine Lange Rast beenden, bevor du ihn erneut … wirken kannst“
    else if (/\bmust finish an? (?:short or long|long|short) rest before you can (?:cast|use|do) (?:it|that spell|this|them)\b[^.]*?\bagain\b/.test(t)) count = 1;
    else if (/\bmusst (?:eine|zuerst eine) (?:kurze oder lange|lange|kurze) rast beenden,? bevor du[^.]*?(?:erneut|wieder)/.test(t)) count = 1;
    else if (/erst (?:wieder )?nach (?:einer|einem)|erst nach beginn|nicht (?:erneut|wieder)[^.]*bis du|bis du[^.]*(?:beendest|abschließt)[^.]*nicht (?:erneut|wieder)|erneut verwenden|wieder verwenden|erneut nutzen|wieder nutzen|wieder einsetzen|erneut einsetzen/.test(t)) count = 1;
    else if (/regain (?:all )?(?:expended|of )?(?:uses|use)|expended uses|verbrauchten? anwendungen|anwendungen zurück/.test(t)) {
      // „Du erhältst alle Anwendungen nach einer Langen Rast zurück“ ohne Zahl: Rast sicher, Anzahl offen.
      return null;
    } else if (/\buntil (?:you finish|the next)\b|\bbis du (?:eine|deine)[^.]*rast beendest|\bbis zum nächsten (?:morgengrauen|sonnenaufgang)/.test(t)) {
      // Nur „… bis zur Rast“: vermutlich einmal – unsicher.
      return { count: 1, rest, sure: 'unsure', quote };
    }
  }
  if (count === null) return null;
  return { count, rest, sure: loose ? 'unsure' : 'sure', quote };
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

/** Alle erkannten Wirkungen eines Satzes (Reihenfolge des Textes; Nutzungen und Aktionsart macht der Aufrufer). */
function effectsOfSentence(s: string, lang: PasteLang): Found[] {
  const out: Found[] = [];
  const quote = quoteOf(s);
  const t = s.toLocaleLowerCase('de');
  const add = (f: Omit<Found, 'quote'>) => out.push({ ...f, quote });

  // Übung in Fertigkeiten
  const profEn = /\bproficiency in (?:the )?(.+?)(?: skills?)?(?:[.;]|,? and you\b|$)/i.exec(s);
  const profDe = /(?<![\p{L}])Übung in (?:der Fertigkeit |den Fertigkeiten |einer der Fertigkeiten )?(.+?)(?:[.;]|,? und du\b|$)/iu.exec(s);
  const geuebt = /\bbist (?:du )?in (?:der Fertigkeit |den Fertigkeiten |einer der Fertigkeiten |einer Fertigkeit |zwei Fertigkeiten )?(.+?) geübt/i.exec(s);
  const skillClause = profEn?.[1] ?? profDe?.[1] ?? geuebt?.[1] ?? null;
  if (skillClause !== null && /saving throws?|rettungswürf/i.test(skillClause)) {
    const abil = abilitiesIn(skillClause);
    if (abil.length) add({ effect: { t: 'prof', what: 'save', ids: abil }, label: 'Übung (Rettungswurf)', sure: 'sure' });
  } else if (skillClause !== null) {
    const choose = /(?:of your choice|choose|deiner wahl|wähle|einer der|one of the following|einer fertigkeit|zwei fertigkeiten)/i.test(s) ? true : false;
    const skills = skillsIn(skillClause);
    if (choose) {
      const n = new RegExp(String.raw`\b${COUNT_WORD}\b(?: (?:skills?|of the following skills|fertigkeit(?:en)?|der fertigkeiten))`, 'i').exec(s)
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
  const rawWith = withEn?.[1] ?? withDe?.[1] ?? null;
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
      const ids = tools.filter((x) => x.known || toolish(x.id)).map((x) => x.id);
      if (ids.length) add({ effect: { t: 'prof', what: 'tool', ids }, label: 'Übung (Werkzeug)', sure: tools.every((x) => x.known) ? 'sure' : 'unsure' });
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

  // Resistenz / Immunität
  const resEn = /\bResistance to (.+?) damage\b/i.exec(s) ?? /\bresistant to (.+?) damage\b/i.exec(s);
  const resDe = /\bResistenz gegen (.+?schaden)\b/i.exec(s) ?? /\bgegen (.+?schaden|alle schadensarten[^.]*?) resistent\b/i.exec(s);
  const resClause = (lang === 'en' ? resEn?.[1] : (resDe?.[1] ?? resEn?.[1])) ?? null;
  if (resClause !== null) {
    const damage = damageIn(resClause, /schaden|resistent/i.test(resClause) || lang === 'de' ? 'de' : 'en');
    const dmg = damage.length ? damage : damageIn(resClause, 'en');
    if (dmg.length && !/schadensarten|damage types|außer|except/i.test(resClause)) add({ effect: { t: 'resist', damage: dmg }, label: 'Resistenz', sure: 'sure' });
    else add({ effect: { t: 'note', text: quote }, label: 'Resistenz (Hinweis)', sure: 'unsure', hint: { code: 'field-unsure', text: 'Resistenz nicht sicher gedeutet – als Hinweis eingetragen.' } });
  }
  const immEn = /\bImmunity to (.+?) damage\b/i.exec(s);
  const immDe = /\bImmunität gegen (.+?schaden)\b/i.exec(s) ?? /\bgegen (.+?schaden) immun\b/i.exec(s);
  const immClause = (lang === 'en' ? immEn?.[1] : (immDe?.[1] ?? immEn?.[1])) ?? null;
  if (immClause !== null) {
    const dmg = damageIn(immClause, lang === 'en' ? 'en' : 'de');
    if (dmg.length) add({ effect: { t: 'resist', damage: dmg, immune: true }, label: 'Immunität', sure: 'sure' });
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
    // „Reichweite deiner Dunkelsicht erhöht sich“ ist eine Erhöhung – das fasst der Baustein nicht.
    if (/increases? by|erhöht sich um|steigt um/i.test(after) || !/(range|reichweite|radius|out to|within|von \d|of \d|\d+ (?:feet|ft|meter|metern))/i.test(after)) continue;
    const len = lengthIn(after);
    if (len) add({ effect: { t: 'sense', sense, meters: len.meters }, label: 'Sinn', sure: 'sure' });
  }

  // Bewegung
  const spAdd = /\b(?:your )?(?:walking )?Speed increases by (\d+) feet/i.exec(s)
    ?? new RegExp(String.raw`Bewegungsrate (?:steigt|erhöht sich|wird) um ${NUM} Meter`, 'i').exec(s);
  if (spAdd?.[1]) {
    const n = parseNumberWord(spAdd[1]);
    if (n !== null) add({ effect: { t: 'speed', mode: 'walk', meters: lang === 'en' && /feet/i.test(spAdd[0]) ? feetToMeters(n) : n, op: 'add' }, label: 'Bewegung', sure: 'sure' });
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
    const len = /equal to your Speed|in Höhe deiner Bewegungsrate|gleich deiner Bewegungsrate/i.test(after) ? null : lengthIn(after);
    if (len) add({ effect: { t: 'speed', mode, meters: len.meters, op: 'set' }, label: 'Bewegung', sure: 'sure' });
  }

  // Rettungswürfe
  const saveEn = /\bAdvantage on (?:([A-Za-z, ]+?) )?saving throws?\b/i.exec(s);
  const saveDe = /\bVorteil (?:bei|auf) (?:([\wäöüß-]+?)[- ]?)?Rettungswürf/i.exec(s) ?? /\bbei ([\wäöüß, -]*?)Rettungswürf\w*[^.]*?im Vorteil\b/i.exec(s);
  const saveM = lang === 'en' ? saveEn : (saveDe ?? saveEn);
  if (saveM) {
    const abil = abilitiesIn(saveM[1] ?? '');
    add({ effect: { t: 'saveNote', abilities: abil.length ? abil : 'all', text: quote }, label: 'Rettungswurf-Hinweis', sure: 'sure' });
  }

  // Entrinnen: Geschicklichkeitsrettungswurf, um den Schaden zu halbieren
  if (!saveM) {
    const evasion = /\b(Geschicklichkeits|Dexterity)[^.]*?(?:rettungswurf|saving throw)[^.]*?(?:halbieren|half damage|only half)/i.exec(s);
    const bonus = /\bBonus\b[^.]*?\bauf (?:alle |deine )?Rettungswürfe\b|\bbonus to (?:all |your )?saving throws\b/i.exec(s);
    if (evasion) add({ effect: { t: 'saveNote', abilities: ['dex'], text: quote }, label: 'Rettungswurf-Hinweis', sure: 'unsure' });
    else if (bonus) add({ effect: { t: 'saveNote', abilities: 'all', text: quote }, label: 'Rettungswurf-Hinweis', sure: 'unsure' });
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
    const inc = /\bIncrease your (.+?) scores? by (\d+)/i.exec(s)
      ?? /\bYour (.+?) scores? increases? by (\d+)/i.exec(s)
      ?? /\bErhöhe deine[nr]? (.+?)(?:-?[Ww]ert(?:e)?)? um (\d+)/i.exec(s)
      ?? /\b(?:Dein|Deine) (?:Werte? für )?(.+?)(?:-?[Ww]ert(?:e)?)? (?:wird|werden) um (\d+)(?: Punkte?)? erhöht/i.exec(s);
    if (inc?.[1] && inc[2]) {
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
  // Umgedreht: „Whenever you gain a (character) level (thereafter), your Hit Point maximum increases by (an additional) 2“.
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
    const e: Effect = { t: 'acBonus', amount: Number(acb[1] ?? acb[2]) };
    if (/\b(?:Rüstung trägst|wearing (?:light, medium, or heavy )?armor)\b/i.test(s) && e.t === 'acBonus') e.armored = true;
    add({ effect: e, label: 'RK-Bonus', sure: 'sure' });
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

  // Waffenmeisterschaft wählen (Waffenmeister): „use the mastery property of one kind of Simple or Martial weapon of your choice“.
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

/** Absatz mit fettem Etikett „**Name:** …“ / „**Name.** …“ (Unterpunkt eines Merkmals). */
const isLabelled = (b: PasteBlock): boolean => b.type === 'p' && b.c[0]?.b === true && /[:.]\s*$/.test(b.c[0].text);

/** Einleitung einer Auswahl: „Choose one of the following“, „Wähle eine der folgenden Optionen“. */
const OPTIONS_LEAD = /\b(?:choose|one of the following|of your choice|wähle|eine der folgenden|einen der folgenden|nach deiner wahl|deiner wahl aus)\b/i;
/** Bedingung: gilt nur zeitweise (Kampfrausch, Wirkungsdauer, Aura …). */
const CONDITION = /(?:^|[\s,;(])(?:while|whenever|when|if|until|for (?:the duration|\d+|one|ten) (?:minutes?|hours?)?|for the duration|solange|während|wenn|wann immer|sobald|falls|für die wirkungsdauer|in dieser zeit|bis zum ende|(?:\d+|eine|zehn|einer) (?:minuten?|stunden?) lang)\b/i;
/** RK-Bonus nur für einen Angriff oder bis zu einem Zeitpunkt. */
const TEMP_AC = /\bagainst (?:that|the triggering|the) attack\b|\buntil the (?:start|end) of\b|gegen diesen Angriff|bis zum (?:Beginn|Ende|Anfang)\b/i;
/** Ausgenommen: „ohne Rüstung“ gehört zur Regel selbst (RK ohne Rüstung). */
const PERSISTENT_ALWAYS = new Set<Effect['t']>(['acBase', 'acBonus', 'extraAttack', 'prof', 'expertise', 'hpPerLevel', 'ability', 'initiative', 'restGain']);

/** Wirkungen und Wahlen eines Teils (Fähigkeit) – samt Nutzungen und Aktionsart. */
function partRule(part: PastePart, index: number, lang: PasteLang, idTaken: Set<string>): { effects: Effect[]; choices: Choice[]; fields: InferredField[]; hints: PasteHint[]; toolTables: Record<string, string> } {
  const toolTables: Record<string, string> = {};
  const fields: InferredField[] = [];
  const hints: PasteHint[] = [];
  /** Sätze je Baustein mit Art: frei, Möglichkeit einer Auswahl (nie alle zugleich) oder nur zeitweise. */
  const units: { sentences: string[]; mode: 'plain' | 'option' | 'conditional' }[] = [];
  let mode: 'plain' | 'option' | 'conditional' = 'plain';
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
    if (!labelled) mode = 'plain';
    const sentences = texts.flatMap(splitSentences);
    units.push({ sentences, mode: labelled ? mode : 'plain' });
    const last = texts[texts.length - 1] ?? '';
    if (!labelled && /:\s*$/.test(last)) mode = OPTIONS_LEAD.test(last) ? 'option' : CONDITION.test(last) ? 'conditional' : 'plain';
    else if (!labelled && OPTIONS_LEAD.test(last) && /following|folgenden/i.test(last)) mode = 'option';
  }
  const free = units.filter((u) => u.mode !== 'option');
  let uses: ReturnType<typeof parseUses> = null;
  for (const u of free) {
    const ss = u.sentences;
    for (let i = 0; i < ss.length && !uses; i++) {
      const one = ss[i]!;
      if (/\b(?:per turn|on each of your turns|pro zug|in jedem deiner züge)\b/i.test(one)) continue;
      uses = parseUses(one, lang);
      // Anzahl und Rast in zwei Sätzen desselben Absatzes: „You can use this feature twice. You regain … Long Rest.“
      const next = ss[i + 1];
      if (!uses && next !== undefined && /\b(?:regain|zurück)\b/i.test(next) && parseUses(next, lang) === null) uses = parseUses(`${one} ${next}`, lang);
    }
    if (uses) break;
  }
  // Heilwirkung (Durchschnaufen, Handauflegen, Vorrat aus Würfeln); ein genannter Vorrat gibt die Nutzungen.
  const freeText = free.flatMap((u) => u.sentences).join(' ');
  const healFound = parseHeal(freeText, lang);
  if (healFound?.count !== undefined) uses = { count: healFound.count, rest: healFound.rest ?? uses?.rest ?? 'long', sure: healFound.rest || uses ? healFound.sure : 'unsure', quote: healFound.quote };
  let act: ReturnType<typeof parseActivation> = null;
  for (const u of free) {
    for (const s of u.sentences) {
      act = parseActivation(s, lang);
      if (act) break;
    }
    if (act) break;
  }
  const all = part.blocks.flatMap(blockTexts).join(' ');
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const usesId = `u${index}`;
  if (uses) {
    const e: Effect = { t: 'uses', id: usesId, label: part.name, count: uses.count, rest: uses.rest };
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
  }
  if (act) {
    const e: Effect = uses ? { t: 'action', activation: act.activation, uses: usesId } : { t: 'action', activation: act.activation };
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
      ?? new RegExp(String.raw`\b(?:choose|wähle)\s+${COUNT_WORD}\b`, 'i').exec(around);
    if (n?.[1]) {
      const listAt = /(?:folgenden|following)[^.:]*:\s*([^.]+)/i.exec(around);
      const only = listAt?.[1] ? skillsIn(listAt[1]) : [];
      const from: Choice['from'] = only.length ? { from: 'skills', expertise: true, only } : { from: 'skills', expertise: true };
      addChoice({ idBase: 'expertise', label: 'Expertise', count: parseNumberWord(n[1]) ?? 1, from }, { label: 'Expertise', sure: 'unsure', quote: quoteOf(n[0]) });
      expertise = true;
    }
  }
  const startsCond = /^(?:while|whenever|when|if|solange|während|wenn|wann immer|sobald|falls)\b/i;
  for (const u of units) {
    if (u.mode === 'option') continue;
    for (const s of u.sentences) {
      const temporary = u.mode === 'conditional' || CONDITION.test(s) || parseActivation(s, lang) !== null;
      for (const f of effectsOfSentence(s, lang)) {
        if (expertise && f.choice?.idBase === 'skills') continue;
        if (f.effect) {
          const keep = PERSISTENT_ALWAYS.has(f.effect.t)
            && !(f.effect.t === 'prof' && (startsCond.test(s) || u.mode === 'conditional'))
            // RK-Bonus als Reaktion oder nur gegen einen Angriff („Reed Shield“) gilt nicht dauerhaft.
            && !(f.effect.t === 'acBonus' && (parseActivation(s, lang) !== null || TEMP_AC.test(s)));
          if (temporary && !keep && f.effect.t !== 'note') continue;
          // TP je Stufe höchstens einmal je Teil: der Folgesatz („thereafter … additional 2“) bestätigt nur.
          const hpBefore = f.effect.t === 'hpPerLevel' ? effects.find((x): x is Extract<Effect, { t: 'hpPerLevel' }> => x.t === 'hpPerLevel') : undefined;
          if (hpBefore && f.effect.t === 'hpPerLevel') {
            if (hpBefore.amount !== f.effect.amount) hints.push({ code: 'field-unsure', text: `TP je Stufe: ${hpBefore.amount} und ${f.effect.amount} genannt – ${hpBefore.amount} eingetragen, bitte prüfen.`, at: part.name });
            continue;
          }
          effects.push(f.effect);
          fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: f.sure, quote: f.quote });
        } else if (f.choice && !temporary) addChoice(f.choice, f);
        if (f.hint && !temporary) hints.push({ ...f.hint, at: part.name });
      }
    }
  }
  // „Choose one ability in which you lack saving throw proficiency. Increase the chosen ability score by 1“ /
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
  return { effects, choices, fields, hints, toolTables };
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

/** Tabellen immer vorbereiteter Zauber: Überschrift/Titel auf „Spells“/„Zauber“, Spalte 1 Stufe, Spalte 2 Zauber. */
function spellTables(blocks: readonly PasteBlock[]): { level: number; names: string[]; quote: string }[] {
  const out: { level: number; names: string[]; quote: string }[] = [];
  for (const b of blocks) {
    if (b.type !== 'table') continue;
    const head = (b.head ?? []).map((c) => inlineText(c));
    const titled = /(spells|zauber)\s*$/i.test(b.caption ?? '') || head.some((h) => /^(?:spells|zauber|prepared spells|vorbereitete zauber)$/i.test(h));
    if (!titled) continue;
    // Zaubertabelle mit Plätzen (Drittel-Zauberer: „Prepared Spells“ als Anzahl) – keine Namensliste.
    if (head.some((h) => slotGradeOfName(h) !== null || /^(?:cantrips|zaubertricks)/i.test(h))) continue;
    for (const r of b.rows) {
      const lvl = /^(\d+)/.exec(inlineText(r[0] ?? []));
      if (!lvl?.[1]) continue;
      const names = r.slice(1).flatMap((c) => splitList(inlineText(c))).filter((n) => !/^[—–-]$/.test(n) && !/^\d+$/.test(n));
      if (names.length) out.push({ level: Number(lvl[1]), names, quote: quoteOf(r.map((c) => inlineText(c)).join(' | ')) });
    }
  }
  return out;
}

function subclassHead(entry: PasteEntry, pages: readonly Page[] | undefined, hints: PasteHint[]): InferredRule {
  const rule: SubclassRule = emptyRule('subclass') as SubclassRule;
  const fields: InferredField[] = [];
  for (const row of spellTables(entry.blocks)) {
    for (const name of row.names) {
      const id = pages ? uniquePage(pages, 'spells', name) : null;
      if (id) {
        rule.effects.push({ t: 'spell', spell: id, mode: 'prepared', level: row.level });
        fields.push({ path: `effects[${rule.effects.length - 1}]`, label: 'Immer vorbereiteter Zauber', sure: 'sure', quote: row.quote });
      } else {
        const text = entry.lang === 'de' ? `Immer vorbereitet ab Stufe ${row.level}: ${name}` : `Immer vorbereitet ab Stufe ${row.level}: ${name}`;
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
      const family = /spielset|gaming set/i.test(tool.value) ? 'gaming-set-' : /musikinstrument|musical instrument/i.test(tool.value) ? 'musical-instrument-' : null;
      const only = family ? TOOLS.filter((x) => x.key.startsWith(family)).map((x) => x.key) : [];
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

/**
 * Zauber eines Talent-Teils: feste („You always have the X spell prepared“, „You learn the X cantrip“, „Du hast den
 * Zauber X immer vorbereitet“) und gewählte („Choose one level 1 spell from the A or B school (of magic)“, „Choose a
 * number of level 1 spells equal to your Proficiency Bonus that have the Ritual tag“, deutsch ebenso). `uses` = die
 * Nutzungen des Teils (einmal ohne Platz): der erste Zauber bekommt ihre Kennung, jeder weitere eine eigene (`u1b` …).
 * Namen werden über die Zauberseiten aufgelöst; Unbekanntes wird ein Hinweis, nie eine erfundene Kennung.
 */
function featPartSpells(part: PastePart, pages: readonly Page[] | undefined, uses: Extract<Effect, { t: 'uses' }> | null, idTaken: Set<string>): { effects: Effect[]; choices: Choice[]; fields: InferredField[]; hints: PasteHint[] } {
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const fields: InferredField[] = [];
  const hints: PasteHint[] = [];
  const text = part.blocks.flatMap(blockTexts).join(' ').replace(/\s+/g, ' ');
  const fixed: { name: string; mode: 'prepared' | 'known'; quote: string }[] = [];
  const name = String.raw`([A-ZÄÖÜ][\p{L}'’-]*(?:\s(?:(?:of|the|to|and|from|on|in|der|des|von|zu|vom|zum)\s)?[A-ZÄÖÜ][\p{L}'’-]*)*)`;
  const fixedRes: [RegExp, 'prepared' | 'known'][] = [
    [new RegExp(String.raw`\balways have (?:that spell and |those spells and |the chosen spell and )?the ${name} spell prepared`, 'gu'), 'prepared'],
    [new RegExp(String.raw`\b(?:[Yy]ou learn|[Yy]ou know) the ${name} (?:spell|cantrip)\b`, 'gu'), 'known'],
    [new RegExp(String.raw`\bDu hast (?:diesen Zauber und )?(?:immer |stets )?den Zauber ${name} (?:immer |stets )?vorbereitet`, 'gu'), 'prepared'],
    [new RegExp(String.raw`\bDu (?:erlernst|lernst|kennst) den (?:Zaubertrick|Zauber) ${name}`, 'gu'), 'known'],
  ];
  for (const sn of splitSentences(text)) {
    for (const [re, mode] of fixedRes) for (const m of sn.matchAll(re)) if (m[1]) fixed.push({ name: m[1].trim(), mode, quote: quoteOf(sn) });
  }
  const schoolEn = /\bChoose (one|two|three|a|\d+) level (\d) spells? from the (\w+)(?:,? or (?:the )?(\w+))? schools?(?: of magic)?/i.exec(text);
  const schoolDe = /\bWähle (einen|zwei|drei|\d+) Zauber des (\d)\. Grades aus der Schule (?:der )?(\p{L}+)(?: oder (?:der )?(\p{L}+))?/iu.exec(text);
  const ritual = /\bChoose a number of level (\d) spells equal to your Proficiency Bonus that have the Ritual tag/i.exec(text)
    ?? /\bWähle (?:eine Anzahl (?:von )?|so viele )Zauber(?:n)? des (\d)\. Grades[^.]*?Übungsbonus[^.]*?Ritual/i.exec(text);
  const sm = schoolEn ?? schoolDe;
  let pick: { count: number | { pb: true }; level: number; schools: string[]; ritual: boolean; quote: string } | null = null;
  if (sm?.[1] && sm[2] && sm[3]) pick = { count: parseNumberWord(sm[1]) ?? 1, level: Number(sm[2]), schools: [sm[3], sm[4]].filter((x): x is string => !!x).map(schoolName), ritual: false, quote: quoteOf(sm[0]) };
  else if (ritual?.[1]) pick = { count: { pb: true }, level: Number(ritual[1]), schools: [], ritual: true, quote: quoteOf(ritual[0]) };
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
  const seen = new Set<string>();
  for (const f of fixed) {
    const key = nameKey(f.name);
    if (seen.has(key)) continue;
    seen.add(key);
    const id = pages ? uniquePage(pages, 'spells', f.name) : null;
    if (id) {
      const e: Effect = { t: 'spell', spell: id, mode: f.mode };
      const u = useFor(`${part.name} (${f.name})`);
      if (u && e.t === 'spell') e.uses = u;
      effects.push(e);
      fields.push({ path: `effects[${effects.length - 1}]`, label: f.mode === 'known' ? 'Bekannter Zauber' : 'Immer vorbereiteter Zauber', sure: 'sure', quote: f.quote });
    } else {
      effects.push({ t: 'note', text: `${f.mode === 'known' ? 'Bekannt' : 'Immer vorbereitet'}: ${f.name}` });
      fields.push({ path: `effects[${effects.length - 1}]`, label: 'Zauber (Hinweis)', sure: 'unsure', quote: f.quote });
      hints.push({ code: 'field-missing', text: `Zauber „${f.name}“ nicht im Bereich Zauber gefunden – als Hinweis eingetragen.`, at: part.name });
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
  return { rule, fields };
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
const ITEM_LINE = new RegExp(String.raw`^(${ITEM_KINDS}(?:\s*\([^)]*\))?)\s*,\s*(${RARITY}(?:\s*\([^)]*\))?(?:\s*(?:or|oder)\s*${RARITY})?)\s*(?:\(([^)]*)\))?\s*$`, 'i');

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
  [/\bor\b/gi, 'oder'],
];
const capFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Werte der Art-Zeile wie im deutschen SRD: „Wondrous Item“ → „Wundersamer Gegenstand“, „Rare“ → „Selten“,
 * Einstimmung „Ja“ bzw. „Ja (…)“ mit dem gedruckten Zusatz. Die Klammer der Art („Armor (Plate)“) bleibt, wie sie ist.
 */
export function itemLineDe(it: { category: string; rarity: string; attunement: string }): { category: string; rarity: string; attunement: string } {
  const kind = ITEM_KIND_DE.find(([re]) => re.test(it.category));
  const category = kind ? it.category.replace(kind[0], kind[1]) : it.category;
  const rarity = capFirst(RARITY_DE.reduce((t, [re, de]) => t.replace(re, de), it.rarity.trim()));
  const att = it.attunement.trim();
  let attunement = att;
  if (/^nein$/i.test(att)) attunement = 'Nein';
  else if (/^(?:requires attunement|erfordert einstimmung)$/i.test(att)) attunement = 'Ja';
  else if (/attunement|einstimmung/i.test(att)) attunement = `Ja (${att})`;
  return { category, rarity, attunement };
}

function inferItem(entry: PasteEntry, values: PasteValue[], hints: PasteHint[]): number[] {
  const consumed: number[] = [];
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
    break;
  }
  if (!consumed.length) hints.push(missing('value:item-category', 'Art und Seltenheit nicht gefunden.'));
  const hs = headersIn(entry.blocks, ITEM_LABELS);
  consumed.push(...consumedBy(hs));
  for (const h of hs) {
    values.push({ key: h.key as PasteValueKey, value: h.value, sure: 'sure', quote: quoteOf(`${h.label}: ${h.value}`) });
  }
  return [...new Set(consumed)].sort((a, b) => a - b);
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
function inferParts(entry: PasteEntry, idTaken: Set<string>, hints: PasteHint[], withLevel: boolean): InferredPart[] {
  const out: InferredPart[] = [];
  entry.parts.forEach((p, i) => {
    const r = partRule(p, i, entry.lang, idTaken);
    hints.push(...r.hints);
    const level = withLevel ? p.level : null;
    if (level === null && !r.effects.length && !r.choices.length) return;
    const rule: FeatureRule = { variant: 'feature', choices: r.choices, effects: r.effects, levels: level !== null ? [level] : [1] };
    const fields = [...r.fields];
    if (level !== null) fields.unshift({ path: 'levels', label: 'Stufe', sure: 'sure', quote: `${p.level}` });
    out.push({ part: i, rule: { rule, fields } });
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
 * kaum Text davor. Liefert die Möglichkeiten (nur Name und eine gedruckte Voraussetzung, kein Buchtext).
 */
export function optionsOfPart(p: PastePart): { id: string; label: string; text?: string }[] | null {
  const heads = p.blocks.map((b, i) => (b.type === 'h' ? i : -1)).filter((i) => i >= 0);
  if (heads.length < 3) return null;
  const before = heads[0]!;
  if (before > 2) return null;
  const out: { id: string; label: string; text?: string }[] = [];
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
    const o: { id: string; label: string; text?: string } = { id, label };
    const first = body[0] ? blockTexts(body[0]).join(' ').trim() : '';
    const pre = /^(?:prerequisites?|voraussetzung(?:en)?)\s*:\s*([^.]*)/i.exec(first);
    if (pre) o.text = `${/^v/i.test(first) ? 'Voraussetzung' : 'Prerequisite'}: ${pre[1]!.trim()}`;
    out.push(o);
  }
  return out;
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

  // 1. Auswahl aus einem Teil mit Unterüberschriften.
  entry.parts.forEach((op, oi) => {
    const options = optionsOfPart(op);
    if (!options) return;
    const stem = optionStem(op.name);
    if (!stem) return;
    const nounFits = (noun: string) => {
      const n = nameKey(noun).replace(/(?:e?s|en|n)$/i, '');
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
            const id = `${slugOf(noun)}-more`;
            if (!taken(r, id)) r.choices.push({ id, label: `${noun.trim().replace(/^./, (c) => c.toUpperCase())} (weitere)`, count: n, at, from: { from: 'list', options: options.map((o) => ({ ...o, effects: [] })) } });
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
        if (!taken(r, id)) r.choices.push({ id, label: m[2]!.trim().replace(/^./, (c) => c.toUpperCase()), count: n, ...(p.level !== null ? { at: [p.level] } : {}), from: { from: 'list', options: options.map((o) => ({ ...o, effects: [] })) } });
        found = true;
      }
    });
    if (!found) {
      const r = ruleOf(oi);
      const id = slugOf(stem) || 'options';
      if (!taken(r, id)) r.choices.push({ id, label: op.name, count: 1, from: { from: 'list', options: options.map((o) => ({ ...o, effects: [] })) } });
      hints.push({ code: 'field-unsure', text: `„${op.name}“ als Auswahl erkannt, Anzahl nicht gefunden – bitte im Regelbaustein prüfen.`, at: 'choices' });
    }
  });

  // 2. Würfelvorrat mit Steigerung nach Stufen und größerem Würfel in späteren Teilen.
  entry.parts.forEach((p, pi) => {
    const ss = partSentences(p);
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
    if (!pool) return;
    const word = pool.name.split(' ')[0]!.toLowerCase().replace(/würfel$/, '');
    const about = ss.filter((x) => x.toLowerCase().includes(word));
    const restText = about.find((x) => /\b(?:regain|zurück)\b/i.test(x)) ?? '';
    const rest: RestKind = /\bshort\b|\bkurze/i.test(restText) ? 'short' : 'long';
    if (!restText) hints.push({ code: 'field-unsure', text: `„${pool.name}“: Rast nicht erkannt – Lange Rast angenommen.`, at: 'effects' });
    if (pool.die === null) {
      const d = about.map((x) => DIE_SIZE.exec(x)).find((x) => x);
      if (d) pool.die = Number(d[1]);
    }
    // Stufen: „levels 7 (five dice total) and 15 (six dice total)“ / „Stufe 7 (insgesamt fünf) und 15 (insgesamt sechs)“.
    const steps: { level: number; count: number }[] = [];
    for (const sen of about) {
      for (const m of sen.matchAll(/\b(\d{1,2}) \((?:insgesamt )?(\w+)(?: [\wäöü]+)?(?: (?:total|insgesamt))?\)/gi)) {
        const level = Number(m[1]);
        const n = parseNumberWord(m[2]!);
        if (n && level >= 1 && level <= 20 && !steps.some((x) => x.level === level)) steps.push({ level, count: n });
      }
    }
    // Größerer Würfel in einem späteren Teil.
    const dice: { level: number; die: number }[] = [];
    entry.parts.forEach((q) => {
      if (q.level === null) return;
      for (const sen of partSentences(q)) {
        const m = /\b[Yy]our [A-Z][\w’'-]*(?: [A-Z][\w’'-]*)* Die becomes an? d(\d+)\b/.exec(sen) ?? /\bdein [A-ZÄÖÜ][\wäöüß-]*würfel wird (?:zu )?(?:einem |einem )?W(\d+)\b/i.exec(sen);
        if (m) dice.push({ level: q.level, die: Number(m[1]) });
      }
    });
    const id = slugOf(pool.name);
    const r = ruleOf(pi);
    if (r.effects.some((e) => e.t === 'uses' && e.id === id)) return;
    const start = p.level ?? 1;
    const levels = [...new Set([start, ...steps.map((x) => x.level), ...dice.map((x) => x.level)])].filter((l) => l >= start).sort((a, b) => a - b);
    const singular = pool.name.replace(/ Dice$/, ' Die');
    for (const l of levels) {
      const count = [...steps].filter((x) => x.level <= l).sort((a, b) => a.level - b.level).pop()?.count ?? pool.count;
      const die = [...dice].filter((x) => x.level <= l).sort((a, b) => a.level - b.level).pop()?.die ?? pool.die;
      const label = die ? `${pool.name} (${entry.lang === 'de' ? 'W' : 'd'}${die})` : pool.name;
      const eff: Effect = { t: 'uses', id, label, count, rest };
      if (l !== start) eff.level = l;
      r.effects.push(eff);
    }
    // Eine Aktion des Teils zählt den Vorrat.
    for (const e of r.effects) if (e.t === 'action' && !e.uses) e.uses = id;
    void singular;
  });
}

/**
 * Regel-Erkennung eines Eintrags. `pages` (optional): die Kampagne, um gedruckte Namen mit vorhandenen Seiten zu
 * verbinden (Zauber einer Unterklasse, Talent eines Hintergrunds). Rein und deterministisch.
 */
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
    case 'item':
      inf.consumed = inferItem(entry, values, hints);
      return inf;
    case 'subclass': {
      const taken = new Set<string>();
      inf.head = subclassHead(entry, pages, hints);
      inf.parts = inferParts(entry, taken, hints, true);
      crossPartRules(entry, inf.parts, hints);
      return inf;
    }
    case 'class': {
      const taken = new Set<string>();
      const hs = headersIn(entry.intro, CLASS_LABELS);
      inf.head = classHead(entry, hs, hints, values, taken, pages);
      inf.consumed = consumedBy(hs);
      inf.parts = inferParts(entry, new Set(), hints, true);
      crossPartRules(entry, inf.parts, hints);
      return inf;
    }
    case 'species': {
      const hs = headersIn(entry.intro, SPECIES_LABELS);
      inf.head = speciesHead(entry, hs, hints, values);
      inf.consumed = consumedBy(hs);
      // Merkmale stehen mit eigenem Baustein auf derselben Seite: Kennungen der Wahlen über alle eindeutig.
      inf.parts = inferParts(entry, new Set(), hints, false);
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
      return inf;
    }
  }
}

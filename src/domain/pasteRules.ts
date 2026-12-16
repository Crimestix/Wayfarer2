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
import {
  DAMAGE_TYPES, emptyRule, LANGUAGES, TOOLS,
  type AbilityKey, type Activation, type ArmorKey, type BackgroundRule, type Choice, type ClassRule, type DamageType, type Effect,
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
  const clean = raw.replace(/^(?:one type of|one kind of|a|an|eine?n?)\s+/i, '').trim();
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
    if (/(can[’']?t|cannot|can not) (?:use|do|be used|activate)[^.]*?(?:again )?until/.test(t) || /\bonce used\b/.test(t)) count = 1;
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
  choice?: Omit<Choice, 'id'> & { idBase: string };
  label: string;
  sure: Confidence;
  quote: string;
  hint?: PasteHint;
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
    if (!armor.length && !weapons.length) {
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
  if (hp?.[1]) {
    const per = /(?:and|und)[^.]*?um (\d+) weiteren/i.exec(s) ?? /by (\d+) (?:again )?whenever you gain a level/i.exec(s);
    add({ effect: { t: 'hpPerLevel', amount: Number(per?.[1] ?? hp[1]) }, label: 'TP je Stufe', sure: per ? 'sure' : 'unsure' });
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
const PERSISTENT_ALWAYS = new Set<Effect['t']>(['acBase', 'acBonus', 'extraAttack', 'prof', 'expertise', 'hpPerLevel', 'ability']);

/** Wirkungen und Wahlen eines Teils (Fähigkeit) – samt Nutzungen und Aktionsart. */
function partRule(part: PastePart, index: number, lang: PasteLang, idTaken: Set<string>): { effects: Effect[]; choices: Choice[]; fields: InferredField[]; hints: PasteHint[] } {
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
    effects.push(e);
    fields.push({ path: `effects[${effects.length - 1}]`, label: 'Aktion im Kampf', sure: act.sure, quote: act.quote });
    if (act.sure === 'unsure') hints.push({ code: 'activation-unsure', text: `Aktionsart unsicher: „${act.quote}“.`, at: part.name });
  }
  const addChoice = (c: NonNullable<Found['choice']>, f: Pick<Found, 'label' | 'sure' | 'quote'>) => {
    const { idBase, ...rest } = c;
    let id = idBase;
    for (let n = 2; idTaken.has(id); n++) id = `${idBase}-${n}`;
    idTaken.add(id);
    choices.push({ id, ...rest });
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
          effects.push(f.effect);
          fields.push({ path: `effects[${effects.length - 1}]`, label: f.label, sure: f.sure, quote: f.quote });
        } else if (f.choice && !temporary) addChoice(f.choice, f);
        if (f.hint && !temporary) hints.push({ ...f.hint, at: part.name });
      }
    }
  }
  // Obergrenze im Folgesatz („Kein Attribut kann dadurch einen Wert von 20 überschreiten.“)
  const cap = /\bWert von (\d+) (?:nicht )?überschreiten|\bcan't (?:be increased above|exceed) (\d+)|\bmaximum of (\d+)/i.exec(all);
  if (cap) for (const c of choices) if (c.from.from === 'abilities' && c.from.max === undefined) c.from.max = Number(cap[1] ?? cap[2] ?? cap[3]);
  return { effects, choices, fields, hints };
}

// ---------------------------------------------------------------- Seiten nachschlagen

const titleKeys = (p: Page): string[] => [p.title, ...p.aliases].map(nameKey);

/** Lebende Seiten eines Bereichs mit diesem Titel oder Zweitnamen (ohne Groß/klein). */
export function pagesNamed(pages: readonly Page[], area: ShelfArea | null, name: string): Page[] {
  const k = nameKey(name);
  if (!k) return [];
  return pages.filter((p) => p.deletedAt === null && !p.isTemplate && (area === null || p.area === area) && titleKeys(p).includes(k));
}

/** Kennung der einzigen passenden Seite; null = keine oder mehrdeutig. */
export function uniquePage(pages: readonly Page[], area: ShelfArea | null, name: string): string | null {
  const hits = pagesNamed(pages, area, name);
  return hits.length === 1 ? hits[0]!.id : null;
}

// ---------------------------------------------------------------- Kopf-Bausteine

const RULE_LABEL: Record<RuleBlock['variant'], string> = {
  class: 'Klasse', subclass: 'Unterklasse', species: 'Spezies', background: 'Hintergrund', feat: 'Talent', feature: 'Fähigkeit',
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
    for (const r of b.rows) {
      const lvl = /^(\d+)/.exec(inlineText(r[0] ?? []));
      if (!lvl?.[1]) continue;
      const names = r.slice(1).flatMap((c) => splitList(inlineText(c))).filter((n) => !/^[—–-]$/.test(n));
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
    const name = feat.value.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const id = pages ? uniquePage(pages, 'rules', name) : null;
    if (id) {
      rule.feat = { page: id };
      fields.push({ path: 'feat', label: 'Talent', sure: 'sure', quote: quoteOf(feat.value) });
    } else hints.push({ code: 'field-missing', text: `Talent „${name}“ ist keine Seite im Regelwerk – bitte im Baustein wählen.`, at: 'feat' });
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
  hints.push(missing('equipment', 'Ausrüstung bleibt Text – im Baustein selbst eintragen, falls gewünscht.'));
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

function featHead(entry: PasteEntry, hints: PasteHint[], values: PasteValue[], idTaken: Set<string>): InferredRule {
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
  [...entry.parts, ...own].forEach((p, i) => {
    const r = partRule(p, i, entry.lang, idTaken);
    const base = rule.effects.length;
    const cbase = rule.choices.length;
    rule.effects.push(...r.effects);
    rule.choices.push(...r.choices);
    for (const f of r.fields) {
      const path = f.path.replace(/^effects\[(\d+)\]/, (_m, n: string) => `effects[${base + Number(n)}]`).replace(/^choices\[(\d+)\]/, (_m, n: string) => `choices[${cbase + Number(n)}]`);
      fields.push({ ...f, path });
    }
    hints.push(...r.hints);
  });
  return { rule, fields };
}

function classHead(entry: PasteEntry, hs: Header[], hints: PasteHint[], values: PasteValue[], idTaken: Set<string>): InferredRule {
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
  hints.push(missing('equipment', 'Startausrüstung bleibt Text – im Baustein selbst eintragen, falls gewünscht.'));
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

// ---------------------------------------------------------------- Zauber und Gegenstand

const SPELL_LEVEL_EN = /^Level (\d+) ([A-Za-z]+)(?:\s*\(([^)]*)\))?/i;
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

const HIGHER = /^(?:Using a Higher-Level Spell Slot|At Higher Levels|Cantrip Upgrade|Auf höheren Graden|Auf höheren Stufen|Mit einem höheren Zauberplatz|Einsatz eines höheren Zauberplatzes|Verbesserung des Zaubertricks|Zaubertrick-Verbesserung)\b/i;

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

const ITEM_KINDS = String.raw`(?:Wondrous Item|Wondrous item|Armor|Armour|Weapon|Ring|Potion|Rod|Scroll|Staff|Wand|Wundersamer Gegenstand|Rüstung|Waffe|Trank|Zepter|Schriftrolle|Stab|Zauberstab)`;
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
      return inf;
    }
    case 'class': {
      const taken = new Set<string>();
      const hs = headersIn(entry.intro, CLASS_LABELS);
      inf.head = classHead(entry, hs, hints, values, taken);
      inf.consumed = consumedBy(hs);
      inf.parts = inferParts(entry, new Set(), hints, true);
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
      inf.head = featHead(entry, hints, values, new Set());
      return inf;
    }
  }
}

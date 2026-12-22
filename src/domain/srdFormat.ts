/**
 * Vertrag für den Datenstand „SRD 5.2.1“ (offizielles deutsches Systemreferenzdokument, CC-BY-4.0), wie er unter
 * `content/srd-5.2.1/de/<Kategorie>.json` liegt und von der Übernahme „Regelwerk übernehmen …“ zu normalen Seiten wird.
 *
 * Nur Typen, kleine reine Helfer (Kennungen) und eine knappe Prüfung. Weltwerk selbst bleibt regelunabhängig: alles
 * Wissen über 5E steckt in diesen Daten (Einträge, Feldlisten, Vorlagen), nie in Programmlogik. Aufbau und Regeln
 * der Übernahme stehen in `content/srd-5.2.1/FORMAT.md`.
 *
 * - Jeder Eintrag hat eine feste Kennung `srd-5.2.1:<Kategorie>:<Slug des englischen Namens>`; Unterteile (Merkmale,
 *   Unterklassen, Zauberlisten) hängen mit `/` an der Kennung ihres Eintrags.
 * - Namen und Text deutsch (aus dem deutschen PDF), der englische Name wird Zweitname.
 * - Text als kleines neutrales Dokument (`SrdBlock`), das die Übernahme in TipTap-JSON umsetzt.
 * - Verweise zwischen Einträgen immer über Kennungen (`SrdId`), nie als bloßer Text.
 */

import type { RuleBlock, RuleVariant } from './ruleBlocks';
import type { StatPart, StatSectionKind } from './stats';

// ---------------------------------------------------------------- Kennungen

export const SRD_SOURCE = 'srd-5.2.1' as const;
export type SrdSource = typeof SRD_SOURCE;

/** Version des Dateiformats; jede Datei trägt sie. 2 = mit Regelbausteinen (`rules`, FORMAT.md § 12). */
export const SRD_FORMAT = 2 as const;

export const SRD_CATEGORIES = [
  'rules',
  'conditions',
  'classes',
  'species',
  'backgrounds',
  'feats',
  'spells',
  'creatures',
  'magicItems',
  'equipment',
] as const;
export type SrdCategory = (typeof SRD_CATEGORIES)[number];

/**
 * Weitere Namensräume neben den Kategorien: Gliederungsseiten (`group`), Vorlagen (`template`), Feldlisten
 * (`fieldset`) und Einzelseiten wie „Lizenz und Herkunft“ (`page`).
 */
export type SrdSpace = SrdCategory | 'group' | 'template' | 'fieldset' | 'page';

/** `srd-5.2.1:<Raum>:<slug>[/<slug>…]` – z. B. `srd-5.2.1:classes:barbarian/rage`. */
export type SrdId = string;

const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const SPACES = [...SRD_CATEGORIES, 'group', 'template', 'fieldset', 'page'].join('|');
const ID_RE = new RegExp(`^srd-5\\.2\\.1:(${SPACES}):${SLUG}(?:/${SLUG})*$`);

/** Slug eines englischen Namens: klein, ohne Zeichen außer a–z/0–9, Wörter mit „-“; Apostrophe fallen weg. */
export function srdSlug(nameEn: string): string {
  return nameEn
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function srdId(space: SrdSpace, ...slugs: string[]): SrdId {
  return `${SRD_SOURCE}:${space}:${slugs.join('/')}`;
}

export function isSrdId(x: unknown): x is SrdId {
  return typeof x === 'string' && ID_RE.test(x);
}

/** Raum einer Kennung (`classes`, `group` …) – null, wenn keine gültige Kennung. */
export function srdSpaceOf(id: string): SrdSpace | null {
  if (!isSrdId(id)) return null;
  return id.split(':')[1] as SrdSpace;
}

/**
 * Kennung der Seite, die aus einem Eintrag entsteht: `srd521-<Raum>-<slug>`, Unterteile mit `--`.
 * Beispiel: `srd-5.2.1:classes:barbarian/rage` → `srd521-classes-barbarian--rage`.
 */
export function srdPageId(id: SrdId): string {
  const [, space, path] = id.split(':');
  return `srd521-${space ?? ''}-${(path ?? '').split('/').join('--')}`;
}

/**
 * Slug eines deutschen Namens (Umlaute ausgeschrieben, höchstens 40 Zeichen): Kennung eines Merkmals einer Spezies im
 * Regelbaustein (`SrdRuleOut.slug`) und der Möglichkeiten, die der Umsetzer aus dem Text liest. Gleich wie
 * `optionSlug` in scripts/srd/regelbausteine.mjs.
 */
export function srdNameSlug(name: string): string {
  return name
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
}

/** Kennung eines Feldes einer Feldliste (`srd521-f-<key>`) – gleiche Bedeutung, gleiche Kennung in allen Feldlisten. */
export const srdFieldId = (key: string): string => `srd521-f-${key}`;
/** Kennung einer Spalte im Baustein „Stufen“ (`srd521-c-<key>`) – gleiche Bedeutung, gleiche Kennung in allen Klassen. */
export const srdColumnId = (key: string): string => `srd521-c-${key}`;

// ---------------------------------------------------------------- Text

/** Text im Fluss: schlichter Text, fett, kursiv oder ein Verweis auf einen anderen Eintrag. */
export type SrdInline =
  | string
  | { type: 'b'; text: string }
  | { type: 'i'; text: string }
  /** Verweis: wird zu `pageLink` (id = Seite des Eintrags, label = text). */
  | { type: 'ref'; id: SrdId; text: string };

/** Ein Verweis in einer Verweiszeile, mit Zusatz in Klammern („Eingeweihter der Magie (Kleriker)“). */
export interface SrdRefItem {
  id: SrdId;
  /** Eigener Anzeigetext; fehlt = deutscher Name des Ziels. */
  text?: string;
  /** Zusatz hinter dem Verweis, ohne Klammern. */
  note?: string;
}

/**
 * Absatz-Bausteine. Übernahme nach TipTap:
 * - `p` → paragraph; `h` → heading (level 2–4; der Seitentitel ist der Name, also nie level 1)
 * - `ul`/`ol` → bulletList/orderedList > listItem > Bausteine
 * - `table` → table > tableRow > tableHeader|tableCell > paragraph
 * - `note` → callout (kind 'note') – Kästen des PDFs
 * - `refs` → Verweiszeile: paragraph mit fettem „Label:“, dann pageLinks mit „, “ getrennt (Zusatz als „ (note)“).
 *   Feste Form, damit eine spätere Spielerseite sie lesen kann (Klassen eines Zaubers, Talent eines Hintergrunds …).
 */
export type SrdBlock =
  | { type: 'p'; c: SrdInline[] }
  | { type: 'h'; level: 2 | 3 | 4; c: SrdInline[] }
  | { type: 'ul' | 'ol'; items: SrdBlock[][] }
  | { type: 'table'; title?: string; head: SrdInline[][] | null; rows: SrdInline[][][] }
  | { type: 'note'; c: SrdBlock[] }
  | { type: 'refs'; label: string; items: SrdRefItem[] };

/** Ein benannter Text (Merkmal, Aktion …): wird zu einem Absatz „**Name (usage):** Text“, weitere Absätze folgen. */
export interface SrdTextItem {
  name: string;
  /** Gebrauch, wie gedruckt: „3-mal täglich, im Hort 4-mal täglich“, „Aufladung 5–6“. */
  usage?: string;
  body: SrdBlock[];
}

// ---------------------------------------------------------------- Regelbausteine (Format 2)

/**
 * Ein Regelbaustein für den Charakterbau (Typ RuleBlock aus domain/ruleBlocks), wie ihn der Umsetzer
 * scripts/srd/regelbausteine.mjs erzeugt. Seitenverweise stehen als SRD-Kennung (`srd-5.2.1:feats:alert`), Spalten
 * des Stufen-Blocks als Schlüssel (`count: { column: 'cantrips' }`); die Übernahme macht daraus Seiten- und
 * Spaltenkennungen (srdRuleForPage in domain/srdRules). `slug` nur bei Merkmalen einer Spezies: srdNameSlug ihres
 * Namens – der Baustein steht dann im Text direkt nach dem Absatz des Merkmals.
 */
export interface SrdRuleOut {
  slug?: string;
  rule: RuleBlock;
}

// ---------------------------------------------------------------- Einträge

export interface SrdEntryBase<C extends SrdCategory> {
  id: SrdId;
  category: C;
  /** Deutscher Name = Seitentitel. */
  name: string;
  /** Englischer Name = Zweitname (und Quelle des Slugs). */
  nameEn: string;
  /** Weitere deutsche Namen (Zweitnamen), falls das PDF mehrere nutzt. */
  aliases?: string[];
  /**
   * Übergeordnete Stelle im Baum: eine Gliederungsseite (`srd-5.2.1:group:…`) oder – nur bei `rules` – ein anderer
   * Regel-Eintrag.
   */
  parent: SrdId;
  /** Reihenfolge unter derselben Stelle (aufsteigend; bei Gleichstand der deutsche Name). */
  order: number;
  /** Deutscher Text des Eintrags (ohne das, was in strukturierten Feldern steht). */
  body: SrdBlock[];
  /** Seite im deutschen PDF – nur zum Nachprüfen, wird nicht übernommen. */
  pdfPage?: number;
}

export type SrdAbility = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const SRD_ABILITIES: readonly SrdAbility[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Kapitel, Abschnitt oder Eintrag des Regelglossars (auch Waffeneigenschaften und Meisterschaften). */
export interface SrdRule extends SrdEntryBase<'rules'> {
  /** `chapter` = Kapitel/Abschnitt, `glossary` = Glossar-Eintrag, `property`/`mastery` = Waffeneigenschaft/Meisterschaft. */
  kind: 'chapter' | 'glossary' | 'property' | 'mastery';
  /** Glossar-Markierung wie gedruckt („Aktion“, „Gefahr“ …), ohne Klammern. */
  tag?: string;
}

export interface SrdCondition extends SrdEntryBase<'conditions'> {}

export type SrdSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';
export type SrdCreatureType =
  | 'aberration' | 'beast' | 'celestial' | 'construct' | 'dragon' | 'elemental' | 'fey'
  | 'fiend' | 'giant' | 'humanoid' | 'monstrosity' | 'ooze' | 'plant' | 'undead';

export interface SrdAbilityLine {
  score: number;
  mod: number;
  save: number;
}

export interface SrdCreature extends SrdEntryBase<'creatures'> {
  /** Kopfzeile unter dem Namen, wörtlich wie gedruckt: „Große Aberration, rechtschaffen böse“. */
  header: string;
  /** Wie gedruckt: „Groß“, „Klein oder Mittelgroß“. */
  size: string;
  sizes: SrdSize[];
  /** Wie gedruckt, mit Zusatz: „Aberration“, „Unhold (Teufel)“. */
  type: string;
  typeKey: SrdCreatureType;
  alignment: string;
  ac: number;
  initiative: { mod: number; score: number };
  /** TP: Durchschnitt und Würfel, wie gedruckt („20W10+40“). */
  hp: { avg: number; dice: string };
  /** Wie gedruckt: „3 m, Schwimmen 12 m“. */
  speed: string;
  abilities: Record<SrdAbility, SrdAbilityLine>;
  /** Wie gedruckt; leer = fehlt im Wertekasten. */
  skills: string;
  vulnerabilities: string;
  resistances: string;
  /** Schadens- und Zustandsimmunitäten, wie gedruckt („Gift; Vergiftet“). */
  immunities: string;
  gear: string;
  senses: string;
  languages: string;
  /** HG wie gedruckt („1/4“, „10“) und als Zahl (0,25). */
  cr: string;
  crValue: number;
  xp: number;
  xpLair?: number;
  pb: number;
  traits: SrdTextItem[];
  actions: SrdTextItem[];
  bonusActions: SrdTextItem[];
  reactions: SrdTextItem[];
  legendary: { intro: SrdBlock[]; items: SrdTextItem[] } | null;
}

export type SrdSchool =
  | 'abjuration' | 'conjuration' | 'divination' | 'enchantment' | 'evocation' | 'illusion' | 'necromancy' | 'transmutation';

export interface SrdSpell extends SrdEntryBase<'spells'> {
  /** 0 = Zaubertrick. */
  level: number;
  school: SrdSchool;
  /** Wie gedruckt: „Hervorrufung“. */
  schoolName: string;
  castingTime: string;
  ritual: boolean;
  range: string;
  components: { v: boolean; s: boolean; m: boolean; material?: string };
  /** Wie gedruckt: „V, G, M (ein zerstoßenes Rhabarberblatt)“. */
  componentsText: string;
  duration: string;
  concentration: boolean;
  /** Klassen, deren Liste den Zauber führt (Kennungen von `classes`). */
  classes: SrdId[];
  /** Was gilt, solange der Zauber läuft (Wirkungen 'while', 'spellDuration'); fehlt = nichts Rechenbares. */
  rules?: SrdRuleOut[];
}

export type SrdItemCategory = 'armor' | 'potion' | 'ring' | 'rod' | 'scroll' | 'staff' | 'wand' | 'weapon' | 'wondrous';
export type SrdRarity = 'common' | 'uncommon' | 'rare' | 'very-rare' | 'legendary' | 'artifact' | 'varies';

export interface SrdMagicItem extends SrdEntryBase<'magicItems'> {
  /** Wie gedruckt: „Rüstung (beliebige mittelschwere oder schwere, außer Fellrüstung)“. */
  categoryText: string;
  categoryKey: SrdItemCategory;
  rarityText: string;
  rarity: SrdRarity;
  attunement: boolean;
  /** Zusatz zur Einstimmung („von einem Magier“). */
  attunementNote?: string;
  /** Für die Feldliste: „Nein“, „Ja“ oder „Ja (von einem Magier)“. */
  attunementText: string;
  weight?: string;
  price?: string;
  /**
   * Wirkung in fester Schreibweise, durch „; “ getrennt: `<Ziel> <+|-><Zahl>` – z. B. „RK +1; Rettungswürfe +1“.
   * Leer, wenn sich nichts so fassen lässt. Weltwerk wertet sie heute nicht aus.
   */
  effect: string;
  /** Grundgegenstand aus `equipment`, wenn eindeutig. */
  base?: SrdId;
}

export type SrdEquipmentKind = 'weapon' | 'armor' | 'gear' | 'tool' | 'mount' | 'vehicle' | 'pack' | 'ammunition' | 'focus';

export interface SrdEquipment extends SrdEntryBase<'equipment'> {
  kind: SrdEquipmentKind;
  /** Wie gedruckt: „Einfache Nahkampfwaffe“, „Leichte Rüstung“, „Abenteuerausrüstung“. */
  categoryText: string;
  /** Wie gedruckt („25 GM“) und in Kupfermünzen. */
  price: string;
  priceCp: number | null;
  /** Wie gedruckt („0,5 kg“) und in Kilogramm. */
  weight: string;
  weightKg: number | null;
  weapon?: {
    martial: boolean;
    ranged: boolean;
    /** „1W8 Hieb“ */
    damage: string;
    /** Eigenschaften wie gedruckt und als Verweise auf `rules` (kind 'property'). */
    propertiesText: string;
    properties: SrdId[];
    masteryText: string;
    mastery: SrdId | null;
  };
  armor?: {
    kind: 'light' | 'medium' | 'heavy' | 'shield';
    /** „11 + Ges-Modifikator“, „+2“. */
    ac: string;
    strength: number | null;
    stealthDisadvantage: boolean;
    don: string;
    doff: string;
  };
  /** Wie bei magischen Gegenständen; meist leer. */
  effect: string;
}

/** Spalte einer Stufen-Tabelle. `key` wird zur Spalten-Kennung `srd521-c-<key>` (siehe SRD_COLUMN_KEYS). */
export interface SrdLevelColumn {
  key: string;
  /** Kopf wie gedruckt („Übungsbonus“, „Kampfrausch-Schaden“, „1“ … für Zaubergrade unter „Zauberplätze“). */
  name: string;
  type: 'number' | 'text' | 'refs';
  /** Zahl mit Vorzeichen zeigen („+2“). */
  sign?: true;
}

/** Verweis in einer Stufen-Zelle: Kennung, oder mit Zusatz wie gedruckt („Tatendrang (einmalig)“ → note „einmalig“). */
export type SrdLevelRef = SrdId | { id: SrdId; note: string };

/** Zelle: Zahl, Text („—“ wird weggelassen, nicht als Text gespeichert) oder Verweise. */
export type SrdLevelCell = number | string | SrdLevelRef[];

export interface SrdLevelTable {
  /** Titel wie gedruckt: „Barbarenmerkmale“. */
  title: string;
  first: number;
  last: number;
  columns: SrdLevelColumn[];
  /** Nur Stufen mit Inhalt; aufsteigend, jede Stufe höchstens einmal. Zellen nach `key`. */
  rows: { level: number; cells: Record<string, SrdLevelCell> }[];
}

/** Merkmal einer Klasse oder Unterklasse – wird eine eigene Unterseite. */
export interface SrdFeature {
  /** `srd-5.2.1:classes:<klasse>/<merkmal>` bzw. `…/<unterklasse>/<merkmal>`. */
  id: SrdId;
  name: string;
  nameEn: string;
  /** Stufen, auf denen es (wieder) kommt: Attributswerterhöhung [4, 8, 12, 16] … */
  levels: number[];
  order: number;
  body: SrdBlock[];
  /** Regelbaustein `feature` (Format 2). */
  rules?: SrdRuleOut[];
}

export interface SrdSubclass {
  /** `srd-5.2.1:classes:<klasse>/<unterklasse>`. */
  id: SrdId;
  name: string;
  nameEn: string;
  /** Untertitel wie gedruckt. */
  summary?: string;
  body: SrdBlock[];
  /** Zeilen mit Merkmalen (Spalte `features`) und z. B. Schwurzaubern (Spalte `spells`). */
  table: SrdLevelTable | null;
  features: SrdFeature[];
  /** Regelbaustein `subclass` (Format 2). */
  rules?: SrdRuleOut[];
}

export interface SrdSpellList {
  /** `srd-5.2.1:classes:<klasse>/spell-list`. */
  id: SrdId;
  name: string;
  nameEn: string;
  byLevel: { level: number; spells: SrdId[] }[];
}

export interface SrdClass extends SrdEntryBase<'classes'> {
  /** „W12“ und 12. */
  hitDie: string;
  hitDieSize: number;
  /** Hauptattribut wie gedruckt („Stärke“, „Stärke oder Geschicklichkeit“) und als Kürzel. */
  primaryAbilityText: string;
  primaryAbilities: SrdAbility[];
  saves: SrdAbility[];
  savesText: string;
  /** Wie gedruckt: „Wähle zwei aus: …“. */
  skills: string;
  /** Anzahl der wählbaren Fertigkeiten (2 bei „Wähle zwei aus“). */
  skillChoose: number;
  weapons: string;
  armor: string;
  tools: string;
  equipment: string;
  /** Zauberattribut, wenn die Klasse zaubert – als Kürzel und wie gedruckt („Charisma“; leer = zaubert nicht). */
  spellcasting: SrdAbility | null;
  spellcastingText: string;
  /** „Als Charakter mit Klassenkombination …“ */
  multiclass: SrdBlock[];
  table: SrdLevelTable;
  features: SrdFeature[];
  subclasses: SrdSubclass[];
  spellList: SrdSpellList | null;
  /** Regelbaustein `class` (Format 2). */
  rules?: SrdRuleOut[];
}

export interface SrdSpecies extends SrdEntryBase<'species'> {
  creatureType: string;
  size: string;
  speed: string;
  /** Merkmale der Spezies – Abschnitte im Text der Seite (keine eigenen Seiten). */
  traits: SrdTextItem[];
  /** Regelbaustein `species` und je Merkmal einer `feature` mit `slug` (Format 2). */
  rules?: SrdRuleOut[];
}

export interface SrdBackground extends SrdEntryBase<'backgrounds'> {
  abilities: SrdAbility[];
  abilitiesText: string;
  feat: SrdRefItem;
  skills: string;
  tool: string;
  equipment: string;
  /** Regelbaustein `background` (Format 2). */
  rules?: SrdRuleOut[];
}

export type SrdFeatCategory = 'origin' | 'general' | 'fighting-style' | 'epic-boon';

export interface SrdFeat extends SrdEntryBase<'feats'> {
  featCategory: SrdFeatCategory;
  /** Wie gedruckt: „Herkunftstalent“. */
  categoryText: string;
  prerequisite: string;
  repeatable: boolean;
  /** Regelbaustein `feat` (Format 2). */
  rules?: SrdRuleOut[];
}

export interface SrdEntryOf {
  rules: SrdRule;
  conditions: SrdCondition;
  classes: SrdClass;
  species: SrdSpecies;
  backgrounds: SrdBackground;
  feats: SrdFeat;
  spells: SrdSpell;
  creatures: SrdCreature;
  magicItems: SrdMagicItem;
  equipment: SrdEquipment;
}
export type SrdEntry = SrdEntryOf[SrdCategory];

/** Inhalt von `content/srd-5.2.1/de/<category>.json`. */
export interface SrdFile<C extends SrdCategory = SrdCategory> {
  format: typeof SRD_FORMAT;
  source: SrdSource;
  lang: 'de';
  category: C;
  entries: SrdEntryOf[C][];
}

// ---------------------------------------------------------------- Aufbau (structure.json)

export type SrdArea = 'rules' | 'bestiary' | 'spells' | 'items';

/**
 * Seite, die die Übernahme selbst anlegt: Gliederungsseiten (`group`: Wurzel je Bereich, „Klassen“, „3. Grad“,
 * „Untote“ …) und Einzelseiten (`page`: „Lizenz und Herkunft“, „Feldlisten (5E)“).
 */
export interface SrdStructurePage {
  id: SrdId;
  name: string;
  area: SrdArea;
  /** null = oberste Seite im Bereich (Wurzel „SRD 5.2.1“). */
  parent: SrdId | null;
  order: number;
  icon: string;
  body: SrdBlock[];
  /** Diese Seite trägt nach dem Text alle Feldlisten (Werte-Blöcke mit `define`, Reihenfolge wie `fieldSets`). */
  fieldSets?: true;
}

/** Ziel einer Feldliste/Vorlage: eine Kategorie (bei Ausrüstung mit Art) oder ein Unterteil. */
export type SrdTarget =
  | { category: SrdCategory; kind?: SrdEquipmentKind }
  | { part: 'feature' | 'subclass' | 'spellList' | 'character' };

/** Feld einer Feldliste; wird zu `StatField` mit `id = srdFieldId(key)`. */
export interface SrdFieldSpec {
  key: string;
  name: string;
  type: 'number' | 'text' | 'pool' | 'formula';
  min?: number;
  max?: number;
  life?: true;
  sign?: true;
  dflt?: string | number;
  /** Nur bei `formula`: Rechnung (Grammatik siehe domain/stats, StatField.expr). */
  expr?: string;
  /**
   * Nur bei `number`: Vorgabe als Rechnung (StatField.auto), z. B. `[Stä-Mod]`. Ein übernommener Wert, der genau ihr
   * Ergebnis ist, wird nicht gespeichert – das Feld folgt dann den anderen Werten.
   */
  auto?: string;
  /**
   * Kam erst mit der Anordnung als Wertekasten dazu: nur solche Felder trägt „Anordnung ergänzen“ in eine veränderte
   * Feldliste nach (ein Feld, das der Spielleiter entfernt hat, kommt so nie zurück).
   */
  withLayout?: true;
  /**
   * Woher der Wert beim Übernehmen kommt: Pfad im Eintrag („ac“, „hp.avg“, „abilities.str.score“). Fehlt = leer lassen.
   * Umsetzung: Zahl → Zahl; Text → Text (leer = kein Wert); true/false → „Ja“/„Nein“;
   * Liste von Zahlen/Texten → „, “-verbunden; bei `pool` Zahl n → { cur: n, max: n }. null/fehlend → kein Wert.
   * Rechnungen bekommen nie einen Wert.
   */
  src?: string;
}

/** Teile eines Eintrags, die ein Abschnitt des Wertekastens aufnehmen kann (Pfad im Eintrag, siehe `src`). */
export const SRD_SECTION_SOURCES = ['traits', 'actions', 'bonusActions', 'reactions', 'legendary'] as const;
export type SrdSectionSource = (typeof SRD_SECTION_SOURCES)[number];

/**
 * Art eines Abschnitts im Wertekasten, wie in der Anordnung einer Feldliste – dazu `src`: woher die Übernahme die
 * Einträge nimmt (Liste benannter Texte oder `{ intro, items }`). Fehlt = nur zum Hinzufügen („+ Abschnitt“).
 */
export interface SrdSectionKindSpec extends StatSectionKind {
  src?: SrdSectionSource;
}

/** Anordnung als Wertekasten (FORMAT.md § 10). In `{ f }` und in Rasterzeilen stehen Feld-Schlüssel, keine Kennungen. */
export interface SrdLayoutSpec {
  parts: StatPart[];
  sections: SrdSectionKindSpec[];
  entryEnd: string;
}

export interface SrdFieldSetSpec {
  /** `srd-5.2.1:fieldset:<slug>`; der Block auf der Seite „Feldlisten (5E)“ heißt `srd521-fs-<slug>`. */
  id: SrdId;
  /** Titel des Werte-Blocks = Name der Feldliste. */
  name: string;
  for: SrdTarget[];
  fields: SrdFieldSpec[];
  /** Anordnung als Wertekasten (Kopf wie im Buch, Abschnitte); fehlt = Raster wie bisher. */
  layout?: SrdLayoutSpec;
}

export interface SrdTemplateSpec {
  /** `srd-5.2.1:template:<slug>`. */
  id: SrdId;
  /** Titel der Vorlage („Klasse“). */
  name: string;
  icon: string;
  /** Übergeordnete Vorlage (Unterart: „Waffe“ unter „Gegenstand“); null = oberste im Bereich Vorlagen. */
  parent: SrdId | null;
  /** Werte-Block, der der Feldliste folgt (leer); null = keiner. */
  fieldSet: SrdId | null;
  /** Leerer Stufen-Baustein mit diesen Spalten; null = keiner. */
  levels: { first: number; last: number; columns: SrdLevelColumn[] } | null;
  /** Abschnitte des Wertekastens (Schlüssel der Arten in der Anordnung der Feldliste); fehlt = kein Wertekasten. */
  sections?: string[];
  /** Gerüst des Textes (Überschriften). */
  body: SrdBlock[];
  /** Übernommene Einträge dieser Ziele bekommen die Vorlage als Art (`kindIds`). */
  for: SrdTarget[];
  /** Leerer Regelbaustein dieser Variante nach dem Werte-Block (Format 2), damit neue Seiten aus der Vorlage ihn haben. */
  rule?: RuleVariant;
}

/** Inhalt von `content/srd-5.2.1/de/structure.json`. */
/**
 * Bezeichnungen, die das Übernehmen um Teile eines Eintrags setzt (Überschriften, Verweiszeilen) – sie gehören zum
 * Datenstand, nicht zu Weltwerk. `spellLevel` enthält „{n}“ für den Grad.
 */
export const SRD_LABEL_KEYS = [
  'speciesTraits', 'multiclass', 'spellClasses', 'backgroundFeat', 'cantrips', 'spellLevel',
] as const;
export type SrdLabelKey = (typeof SRD_LABEL_KEYS)[number];

export interface SrdStructure {
  format: typeof SRD_FORMAT;
  source: SrdSource;
  lang: 'de';
  /**
   * `statement`: Pflichthinweis des deutschen SRD 5.2.1, wörtlich. `disclaimer`: Verweis auf Abschnitt 5.
   * `changes`: Änderungsvermerk (CC-BY-4.0 § 3(a)(1)(B)). `short`: Kurzzeile der Wurzelseiten (als Text).
   */
  attribution: { statement: string; disclaimer: string; changes: string; short: string };
  labels: Record<SrdLabelKey, string>;
  groups: SrdStructurePage[];
  pages: SrdStructurePage[];
  fieldSets: SrdFieldSetSpec[];
  templates: SrdTemplateSpec[];
}

// ---------------------------------------------------------------- Prüfung

export interface SrdProblem {
  /** Kennung des Eintrags oder Pfad im JSON. */
  at: string;
  text: string;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const nonEmpty = (x: unknown): x is string => isStr(x) && x.trim() !== '';

function checkInline(x: unknown, at: string, out: SrdProblem[]): void {
  if (isStr(x)) return;
  if (!isObj(x) || !isStr(x['text'])) return void out.push({ at, text: 'Text im Fluss unbrauchbar' });
  if (x['type'] === 'b' || x['type'] === 'i') return;
  if (x['type'] === 'ref' && isSrdId(x['id'])) return;
  out.push({ at, text: `Text im Fluss: unbekannte Art oder Kennung (${String(x['type'])})` });
}

const inlines = (x: unknown, at: string, out: SrdProblem[]) =>
  Array.isArray(x) ? x.forEach((c, i) => checkInline(c, `${at}[${i}]`, out)) : out.push({ at, text: 'Liste erwartet' });

/** Prüft ein Textdokument (Bausteine) auf die zugelassene Form. */
export function checkBlocks(x: unknown, at: string, out: SrdProblem[] = []): SrdProblem[] {
  if (!Array.isArray(x)) {
    out.push({ at, text: 'Liste von Bausteinen erwartet' });
    return out;
  }
  x.forEach((b, i) => {
    const here = `${at}[${i}]`;
    if (!isObj(b)) return void out.push({ at: here, text: 'Baustein unbrauchbar' });
    switch (b['type']) {
      case 'p':
        return inlines(b['c'], here, out);
      case 'h':
        if (b['level'] !== 2 && b['level'] !== 3 && b['level'] !== 4) out.push({ at: here, text: 'Überschrift: Stufe 2–4' });
        return inlines(b['c'], here, out);
      case 'ul':
      case 'ol':
        if (!Array.isArray(b['items'])) return void out.push({ at: here, text: 'Liste ohne Punkte' });
        return b['items'].forEach((it, j) => void checkBlocks(it, `${here}.items[${j}]`, out));
      case 'table':
        if (b['head'] !== null) {
          if (!Array.isArray(b['head'])) out.push({ at: here, text: 'Tabellenkopf unbrauchbar' });
          else b['head'].forEach((c, j) => inlines(c, `${here}.head[${j}]`, out));
        }
        if (!Array.isArray(b['rows'])) return void out.push({ at: here, text: 'Tabelle ohne Zeilen' });
        return b['rows'].forEach((r, j) =>
          Array.isArray(r) ? r.forEach((c, k) => inlines(c, `${here}.rows[${j}][${k}]`, out)) : out.push({ at: here, text: 'Zeile unbrauchbar' }),
        );
      case 'note':
        return void checkBlocks(b['c'], here, out);
      case 'refs':
        if (!nonEmpty(b['label'])) out.push({ at: here, text: 'Verweiszeile ohne Bezeichnung' });
        if (!Array.isArray(b['items'])) return void out.push({ at: here, text: 'Verweiszeile ohne Verweise' });
        return b['items'].forEach((it, j) => {
          if (!isObj(it) || !isSrdId(it['id'])) out.push({ at: `${here}.items[${j}]`, text: 'Verweis ohne gültige Kennung' });
        });
      default:
        out.push({ at: here, text: `unbekannter Baustein „${String(b['type'])}“` });
    }
  });
  return out;
}

/** Alle Kennungen in einem Wert (eigene, parent, Verweise …) – für die Prüfung, ob jedes Ziel existiert. */
export function collectSrdRefs(x: unknown, into: Set<SrdId> = new Set()): Set<SrdId> {
  if (Array.isArray(x)) x.forEach((v) => collectSrdRefs(v, into));
  else if (isObj(x)) Object.values(x).forEach((v) => collectSrdRefs(v, into));
  else if (isSrdId(x)) into.add(x);
  return into;
}

/** Eigene Kennungen eines Eintrags: er selbst und seine Unterteile (Merkmale, Unterklassen, Zauberliste). */
export function ownSrdIds(e: SrdEntry): SrdId[] {
  const ids = [e.id];
  if (e.category === 'classes') {
    ids.push(...e.features.map((f) => f.id));
    for (const s of e.subclasses) ids.push(s.id, ...s.features.map((f) => f.id));
    if (e.spellList) ids.push(e.spellList.id);
  }
  return ids;
}

/**
 * Kopfzeile eines Wesens: nicht leer, beginnt mit der (gebeugten) ersten Größe („Groß“ → „Große …“), nennt jede
 * weitere Größe und die Gesinnung. null = in Ordnung.
 */
export function creatureHeaderProblem(header: unknown, size: unknown, alignment: unknown): string | null {
  if (!nonEmpty(header)) return 'Kopfzeile fehlt';
  const sizes = isStr(size) ? size.split(' oder ').map((x) => x.trim()).filter(Boolean) : [];
  const [first, ...more] = sizes;
  if (!first || !header.startsWith(first)) return `Kopfzeile beginnt nicht mit der Größe „${String(size)}“`;
  const lower = header.toLowerCase();
  if (more.some((m) => !lower.includes(m.toLowerCase()))) return `Kopfzeile nennt nicht jede Größe „${String(size)}“`;
  if (!nonEmpty(alignment) || !header.includes(alignment)) return `Kopfzeile nennt die Gesinnung „${String(alignment)}“ nicht`;
  return null;
}

/** Feld-Schlüssel, die eine Zeilenvorlage nennt (auch in opt/first). */
function tplKeys(tpl: unknown, into: unknown[]): void {
  if (!Array.isArray(tpl)) return void into.push(tpl);
  for (const p of tpl) {
    if (typeof p === 'string') continue;
    if (!isObj(p)) into.push(p);
    else if ('f' in p) into.push(p['f']);
    else if ('opt' in p) tplKeys(p['opt'], into);
    else if ('first' in p && Array.isArray(p['first'])) p['first'].forEach((t) => tplKeys(t, into));
    else into.push(p);
  }
}

/**
 * Prüft die Anordnung einer Feldliste: jeder genannte Schlüssel ist ein Feld der Liste, Arten eindeutig und mit Titel,
 * `src` nur aus `SRD_SECTION_SOURCES`, `entryEnd` nicht leer. Gibt die Schlüssel der Arten zurück.
 */
export function checkSrdLayout(raw: unknown, fieldKeys: ReadonlySet<string>, at: string, out: SrdProblem[]): Set<string> {
  const kinds = new Set<string>();
  if (!isObj(raw)) {
    out.push({ at, text: 'Anordnung unbrauchbar' });
    return kinds;
  }
  const keys: unknown[] = [];
  if (!Array.isArray(raw['parts'])) out.push({ at, text: 'Anordnung ohne parts' });
  else
    for (const p of raw['parts']) {
      if (!isObj(p)) {
        out.push({ at, text: 'Teil der Anordnung unbrauchbar' });
        continue;
      }
      if (p['kind'] === 'subtitle') tplKeys(p['tpl'], keys);
      else if (p['kind'] === 'lines' && Array.isArray(p['lines'])) p['lines'].forEach((l) => tplKeys(isObj(l) ? l['tpl'] : null, keys));
      else if (p['kind'] === 'grid' && isObj(p['grid']) && Array.isArray(p['grid']['rows']))
        p['grid']['rows'].forEach((r) => (isObj(r) && Array.isArray(r['fields']) ? keys.push(...(r['fields'] as unknown[])) : keys.push(r)));
      else out.push({ at, text: `Teil der Anordnung: unbekannte Art „${String(p['kind'])}“` });
    }
  for (const k of keys) if (!isStr(k) || !fieldKeys.has(k)) out.push({ at, text: `Anordnung nennt unbekanntes Feld „${String(k)}“` });
  if (!Array.isArray(raw['sections'])) out.push({ at, text: 'Anordnung ohne sections' });
  else
    for (const k of raw['sections']) {
      if (!isObj(k) || !nonEmpty(k['key']) || !nonEmpty(k['title'])) {
        out.push({ at, text: 'Abschnitt ohne key/title' });
        continue;
      }
      if (kinds.has(k['key'])) out.push({ at, text: `Abschnitt doppelt: ${k['key']}` });
      kinds.add(k['key']);
      if (k['src'] !== undefined && !(SRD_SECTION_SOURCES as readonly unknown[]).includes(k['src'])) out.push({ at: `${at}.${k['key']}`, text: `src unbekannt: ${String(k['src'])}` });
    }
  if (!nonEmpty(raw['entryEnd'])) out.push({ at, text: 'entryEnd fehlt' });
  return kinds;
}

/**
 * Knappe Prüfung einer Datei: Form, Kategorie, Kennungen (gültig, passend, eindeutig, Unterteile unter ihrem Eintrag),
 * Namen und Text. Gibt alle Probleme zurück; leer = in Ordnung. Ob Verweisziele existieren, prüft `checkSrdLinks`.
 */
export function validateSrdFile(raw: unknown, category: SrdCategory): SrdProblem[] {
  const out: SrdProblem[] = [];
  if (!isObj(raw)) return [{ at: category, text: 'Datei ist kein Objekt' }];
  if (raw['format'] !== SRD_FORMAT) out.push({ at: category, text: `format muss ${SRD_FORMAT} sein` });
  if (raw['source'] !== SRD_SOURCE || raw['lang'] !== 'de') out.push({ at: category, text: 'source/lang passen nicht' });
  if (raw['category'] !== category) out.push({ at: category, text: `category muss „${category}“ sein` });
  if (!Array.isArray(raw['entries'])) return [...out, { at: category, text: 'entries fehlt' }];
  const seen = new Set<string>();
  const own = (id: unknown, at: string, prefix: string) => {
    if (!isSrdId(id) || !id.startsWith(prefix)) out.push({ at, text: `Kennung „${String(id)}“ passt nicht zu „${prefix}…“` });
    else if (seen.has(id)) out.push({ at, text: `Kennung doppelt: ${id}` });
    else seen.add(id);
  };
  raw['entries'].forEach((e, i) => {
    const at = isObj(e) && isStr(e['id']) ? e['id'] : `${category}[${i}]`;
    if (!isObj(e)) return void out.push({ at, text: 'Eintrag ist kein Objekt' });
    own(e['id'], at, `${SRD_SOURCE}:${category}:`);
    if (e['category'] !== category) out.push({ at, text: 'category des Eintrags passt nicht' });
    if (!nonEmpty(e['name']) || !nonEmpty(e['nameEn'])) out.push({ at, text: 'name und nameEn nötig' });
    if (!isSrdId(e['parent'])) out.push({ at, text: 'parent fehlt' });
    if (typeof e['order'] !== 'number') out.push({ at, text: 'order fehlt' });
    checkBlocks(e['body'], `${at}.body`, out);
    if (category === 'creatures') {
      const problem = creatureHeaderProblem(e['header'], e['size'], e['alignment']);
      if (problem) out.push({ at, text: problem });
    }
    if (category !== 'classes' || !isStr(e['id'])) return;
    const base = `${e['id']}/`;
    const feats = (list: unknown, prefix: string) =>
      Array.isArray(list)
        ? list.forEach((f, j) => {
            if (!isObj(f)) return void out.push({ at, text: `Merkmal ${j} unbrauchbar` });
            own(f['id'], `${at}.features[${j}]`, prefix);
            if (!Array.isArray(f['levels']) || f['levels'].length === 0) out.push({ at: String(f['id']), text: 'Merkmal ohne Stufe' });
            checkBlocks(f['body'], `${String(f['id'])}.body`, out);
          })
        : out.push({ at, text: 'features fehlt' });
    feats(e['features'], base);
    if (Array.isArray(e['subclasses'])) {
      e['subclasses'].forEach((s, j) => {
        if (!isObj(s)) return void out.push({ at, text: `Unterklasse ${j} unbrauchbar` });
        own(s['id'], `${at}.subclasses[${j}]`, base);
        feats(s['features'], `${String(s['id'])}/`);
      });
    } else out.push({ at, text: 'subclasses fehlt' });
    const list = e['spellList'];
    if (isObj(list)) own(list['id'], `${at}.spellList`, base);
  });
  return out;
}

/** Verweise, deren Ziel in keiner Datei und keinem Aufbau vorkommt. `known` = alle eigenen Kennungen. */
export function checkSrdLinks(values: Iterable<{ at: string; value: unknown }>, known: ReadonlySet<SrdId>): SrdProblem[] {
  const out: SrdProblem[] = [];
  for (const { at, value } of values) for (const id of collectSrdRefs(value)) if (!known.has(id)) out.push({ at, text: `Verweis ins Leere: ${id}` });
  return out;
}

/**
 * Knappe Prüfung von `structure.json`: Kennungen im richtigen Raum und eindeutig, Eltern vorhanden, Feld-Schlüssel je
 * Feldliste eindeutig, Rechnungen mit `expr`, Vorlagen verweisen auf vorhandene Feldlisten/Vorlagen.
 */
export function validateSrdStructure(raw: unknown): SrdProblem[] {
  const out: SrdProblem[] = [];
  if (!isObj(raw)) return [{ at: 'structure', text: 'kein Objekt' }];
  if (raw['format'] !== SRD_FORMAT || raw['source'] !== SRD_SOURCE || raw['lang'] !== 'de') out.push({ at: 'structure', text: 'format/source/lang passen nicht' });
  const a = raw['attribution'];
  if (!isObj(a) || !(['statement', 'disclaimer', 'changes', 'short'] as const).every((k) => nonEmpty(a[k]))) out.push({ at: 'attribution', text: 'unvollständig' });
  const lb = raw['labels'];
  if (!isObj(lb) || !SRD_LABEL_KEYS.every((k) => nonEmpty(lb[k]))) out.push({ at: 'labels', text: 'unvollständig' });
  else if (!String(lb['spellLevel']).includes('{n}')) out.push({ at: 'labels.spellLevel', text: '„{n}“ fehlt' });
  const ids = new Set<string>();
  const list = (key: string, space: SrdSpace): Record<string, unknown>[] => {
    const xs = raw[key];
    if (!Array.isArray(xs)) {
      out.push({ at: key, text: 'Liste fehlt' });
      return [];
    }
    return xs.filter((x, i): x is Record<string, unknown> => {
      if (!isObj(x) || !isSrdId(x['id']) || srdSpaceOf(x['id']) !== space) return void out.push({ at: `${key}[${i}]`, text: `Kennung im Raum „${space}“ nötig` }), false;
      if (ids.has(x['id'])) return void out.push({ at: x['id'], text: 'Kennung doppelt' }), false;
      ids.add(x['id']);
      if (!nonEmpty(x['name'])) out.push({ at: x['id'], text: 'Name fehlt' });
      return true;
    });
  };
  const pages = [...list('groups', 'group'), ...list('pages', 'page')];
  const sets = list('fieldSets', 'fieldset');
  const templates = list('templates', 'template');
  for (const p of pages) {
    if (p['parent'] !== null && !(isStr(p['parent']) && ids.has(p['parent']))) out.push({ at: String(p['id']), text: 'parent unbekannt' });
    checkBlocks(p['body'], `${String(p['id'])}.body`, out);
  }
  const kindsOf = new Map<string, Set<string>>();
  for (const s of sets) {
    const keys = new Set<string>();
    for (const f of Array.isArray(s['fields']) ? s['fields'] : []) {
      if (!isObj(f) || !nonEmpty(f['key']) || !nonEmpty(f['name'])) {
        out.push({ at: String(s['id']), text: 'Feld ohne key/name' });
        continue;
      }
      if (keys.has(f['key'])) out.push({ at: String(s['id']), text: `Feld doppelt: ${f['key']}` });
      keys.add(f['key']);
      if (f['type'] === 'formula' ? !nonEmpty(f['expr']) || f['src'] !== undefined : f['expr'] !== undefined) out.push({ at: `${String(s['id'])}.${f['key']}`, text: 'expr nur und immer bei Rechnungen, nie mit src' });
      if (f['auto'] !== undefined && (f['type'] !== 'number' || !nonEmpty(f['auto']))) out.push({ at: `${String(s['id'])}.${f['key']}`, text: 'auto nur bei Zahlen und nie leer' });
      if (f['withLayout'] !== undefined && f['withLayout'] !== true) out.push({ at: `${String(s['id'])}.${f['key']}`, text: 'withLayout nur true' });

    }
    if (s['layout'] !== undefined) kindsOf.set(String(s['id']), checkSrdLayout(s['layout'], keys, `${String(s['id'])}.layout`, out));
  }
  for (const t of templates) {
    for (const k of ['fieldSet', 'parent'] as const) if (t[k] !== null && !(isStr(t[k]) && ids.has(t[k]))) out.push({ at: String(t['id']), text: `${k} unbekannt` });
    if (t['sections'] !== undefined) {
      const kinds = kindsOf.get(String(t['fieldSet'])) ?? new Set<string>();
      if (!Array.isArray(t['sections'])) out.push({ at: String(t['id']), text: 'sections: Liste erwartet' });
      else for (const k of t['sections']) if (!isStr(k) || !kinds.has(k)) out.push({ at: String(t['id']), text: `Abschnitt „${String(k)}“ fehlt in der Anordnung der Feldliste` });
    }
    if (t['rule'] !== undefined && !(['class', 'subclass', 'species', 'background', 'feat', 'feature'] as readonly unknown[]).includes(t['rule'])) out.push({ at: String(t['id']), text: `rule unbekannt: ${String(t['rule'])}` });
    checkBlocks(t['body'], `${String(t['id'])}.body`, out);
  }
  return out;
}

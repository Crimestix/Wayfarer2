/**
 * Ableitung: aus dem Regelwerk (Verzeichnis des Regelpakets bzw. in Weltwerk aus den Seiten) und den Wahlen einer
 * Figur (domain/build) entstehen die Zahlen des Bogens, die gewährten Fähigkeiten, offene Wahlen und Hinweise. Rein,
 * ohne Speicher und Netz; gleiche Eingabe → gleiches Ergebnis. Ergebnisse werden nie gespeichert.
 *
 * Eigene Werte (`v/<Feld>`) gehen immer vor – das Zusammenführen macht der Bogen (domain/sheet, siehe Vertrag).
 * Nichts sperrt: was nicht passt (Obergrenze, Voraussetzung, fehlende Seite), wird ein ruhiger Hinweis.
 *
 * 5E-Regeln (fest, Entscheidung 4) und wo sie stehen: docs/charakterbau.md („Vertrag Charakterbau“, 4).
 */
import { abilityMethodOf, activeHpTotal, B, entriesUpTo, parseBuildPath, BASE_SOURCE, BUILTIN_CHOICES, buildView, classLevels, instanceTag, equipItemId, equipItemPrefix, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, type AbilityMethod, type BuildView, type EquipPick } from './build';
import { ammoOf } from './ammo';
import { isCharPath, P, viewOf, type CharEntries, type InventoryItem, type Json } from './charDoc';
import { beastById, beastSenses, beastSpeeds, type Beast } from './beasts';
import { formatNumber } from './formula';
import { cellOf as levelCell, cellLinks, cellText, type LevelColumn, type Levels } from './levels';
import { cellNumber, pactColumns, slotColumns } from './multiclass';
import {
  ABILITY_CAP,
  ABILITY_KEYS,
  ARMOR_TRAINING,
  DAMAGE_TYPES,
  type FeatCategory,
  isHeadVariant,
  ITEM_CARRIED_USE,
  LANGUAGES,
  SENSES,
  SIZES,
  SKILL_KEYS,
  SPEED_MODES,
  sameSchool,
  TOOLS,
  WEAPON_CATEGORIES,
  type AbilityKey,
  type Activation,
  type AttackGroup,
  type BonusAmount,
  type CheckAmount,
  type CheckTarget,
  type ConvertStep,
  type LevelAmount,
  type RollTarget,
  type Choice,
  type ConditionKey,
  type ChoiceFrom,
  type DamageType,
  type Effect,
  type HealSpec,
  type RestKind,
  type RestGainKind,
  type RollDieTarget,
  type RunPick,
  type CountScale,
  type UsesCount,
  type WeaponGroup,
  type EquipItem,
  type EquipOption,
  type ItemBaseKind,
  type ItemNeeds,
  type ProfKind,
  type RuleBlock,
  type RuleVariant,
  type SenseKey,
  type SkillKey,
  type SpeedMode,
  type SpellBonusTarget,
  openOptionText,
  optionPrereq,
  usesKey,
  type ChoiceOption,
  scaledCount,
} from './ruleBlocks';
import type { RulesLookup, RulesPage } from './rulesPackage';
import { normalize } from './search';
import { concentratingOn, featureRun, parseRunPath, pickedEffects, readRun, RUN, runActive, spellRun, spellWhiles, type RunState } from './running';
import { SAME_AS_ABOVE } from './pasteEquip';
import { effectText, withNames } from './ruleForm';
import { ruleNames } from './ruleNames';
import { assumedBase, isAmmo, itemBaseKindOf, itemShownName, pickedBonus } from './itemBase';
import { ABILITIES, findField, SKILLS, type CharChanges, type RollPenalty } from './sheet';
import { derivePlay, weaponTraits, type DerivedPlay, type SaveNote } from './sheetPlay';
import { settleSpellMissing } from './spellBalance';
import { lifeField, type StatField, type StatValue } from './stats';

/**
 * Schlüssel der Feldliste „Spielerfigur“ (srdFieldId(key) = `srd521-f-<key>`), die die Ableitung füllt. Rechnungsfelder
 * (ÜB, Modifikatoren, Rettungswürfe, Fertigkeiten, Initiative, passive Wahrnehmung) rechnen danach wie bisher selbst.
 */
export type DerivedKey =
  | 'level'
  | 'size'
  | 'ac'
  | 'hp'
  | 'hit-dice'
  | 'speed'
  | AbilityKey
  | `${AbilityKey}-save-prof`
  | `skill-${string}-prof`
  | 'languages'
  | 'proficiencies';

/** Wo im Assistenten eine Karte erscheint. */
export type BuildStep = 'class' | 'background' | 'species' | 'abilities' | 'equipment' | 'base';

/** Rechentafel eines Attributs (Assistent, Schritt Attribute). */
export interface AbilityBreakdown {
  /** Grundwert nach Verfahren (abil/<k>); null = noch keiner. */
  base: number | null;
  /** Boni aus Hintergrund, Talenten, Fähigkeiten – je Quelle mit Titel. */
  bonuses: { source: string; title: string; amount: number }[];
  /** Zusatzbonus aus der Rechentafel (abil/bonus-<k>). */
  other: number;
  /** Wert, den ein Gegenstand setzt (Amulett der Gesundheit: 19), wenn er über dem eigenen liegt; `total` ist dann er. */
  set?: { score: number; title: string };
  /** Obergrenze (meist 20); `total` darüber ergibt nur einen Hinweis. */
  max: number;
  /** Grundwert + Boni + Zusatzbonus; null ohne Grundwert. */
  total: number | null;
  mod: number | null;
}

/** Eine Möglichkeit einer Wahl, fertig zum Anzeigen. */
export interface ChoiceOptionView {
  id: string;
  label: string;
  /** Seite dahinter (Talent, Zauber, Waffe, Unterklasse …) – für „Mehr zeigen“ und die Karte. */
  page?: string;
  /** Zusatz unter dem Namen (Eigenschaft einer Waffenmeisterschaft, Grad eines Zaubers …). */
  note?: string;
  /** Ruhiger Hinweis, nie gesperrt: „schon geübt (Hintergrund)“, „Voraussetzung: min. 4. Stufe“. */
  hint?: string;
  /** Überschrift in der Liste („Allgemeine Talente“), wenn die Wahl mehrere Arten mischt; Gleiches steht beieinander. */
  group?: string;
}

/** Eine Wahl, wie sie an einer bestimmten Stelle fällt (Quelle, Stufe) – beantwortet oder offen. */
export interface ChoiceState {
  /** Pfad der Wahl (B.choice …; Unterklasse: B.subclass …; Ausrüstung: B.equip …). */
  path: string;
  /** Seite, deren Baustein die Wahl bringt (BASE_SOURCE für die Sprachen jeder Figur). */
  source: string;
  /** Kennung des Regelbausteins; null bei eingebauten Wahlen. */
  block: string | null;
  /** Seite der Karte, auf der die Wahl steht (die Fähigkeit; sonst die Quelle). */
  card: string;
  step: BuildStep;
  choice: Choice;
  level: number;
  count: number;
  picked: string[];
  options: ChoiceOptionView[];
  /** Wie viele noch fehlen (0 = beantwortet; Zauberwahlen: auch durch Überzähliges desselben Kontingents, spellBalance).
   * „!“ auf der Karte, wenn > 0 und nicht optional. */
  missing: number;
  /** Klasse, in deren Stufen die Wahl zählt (Klasse, Unterklasse und dort Gewährtes); null außerhalb von Klassen. */
  classPage: string | null;
  /** Gegenstand im Inventar, an dessen Exemplar die Wahl hängt (Pfad `inv/<id>/o-<Wahl>`); fehlt sonst. */
  item?: string;
  /**
   * Ruhiger Satz unter der Liste, wenn Möglichkeiten wegen unerfüllter Voraussetzung nicht angeboten werden („3 weitere
   * ab höherer Stufe“); fehlt = alles angeboten. Schon Gewähltes bleibt immer in `options`.
   */
  hiddenNote?: string;
}

/**
 * Zauber ohne Platz wirken (Wirkung 'spellCast'): `atWill` beliebig oft, sonst `cost` Nutzungen seines Zählers (Vorgabe 1);
 * `grade` = Grad, mit dem er dann wirkt; `note` = kurzer Zusatz.
 */
export interface FreeCast {
  atWill?: true;
  cost?: number;
  grade?: number;
  note?: string;
  /** Jeder Würfel zählt mit seiner höchsten Zahl. */
  max?: true;
}

/**
 * Ein Gegenstand des Inventars mit Baustein 'item' (Ring des Schutzes, Waffe +1 …): ob er gerade wirkt, sein
 * Grundgegenstand, der Waffenbonus nur für ihn, eine Kurzzeile der Wirkungen, ein ruhiger Hinweis und seine Wahlen.
 */
export interface DerivedItem {
  /** Kennung im Inventar. */
  item: string;
  page: string;
  /** Name im Inventar, sonst Seitentitel. */
  title: string;
  needs: ItemNeeds;
  active: boolean;
  /** Seite des Grundgegenstands (Waffe/Rüstung); null = keiner bzw. noch nicht gewählt. */
  base: string | null;
  /** `base` ist nur angenommen (erster passender der Kategorie), bis einer gewählt ist. */
  assumed?: true;
  /** Magisches Geschoss: keine eigene Waffe, sein Bonus gilt für die Waffe, die es verschießt. */
  ammo?: true;
  /** Weiteres Exemplar: seine Wirkungen gelten nicht doppelt. */
  double?: true;
  /** Wählbarer Grundgegenstand (`inv/<id>/base`); null = fest oder keiner. */
  baseKind: ItemBaseKind | null;
  /** Bonus auf Angriff und Schaden nur mit diesem Gegenstand (Wirkung 'itemWeapon'); null = keiner. */
  weapon: { attack: number; damage: number } | null;
  /** Weitere Eigenschaften und andere Schadensart dieser Waffe (Wirkung 'weaponTraits'); fehlt = wie die Grundwaffe. */
  traits?: { properties: string; damage?: DamageType };
  /** „RK +1 · Rettungswürfe +1“; '' = nichts Rechenbares. */
  summary: string;
  /** „wirkt erst eingestimmt“, „Grundwaffe wählen“ …; null = nichts. */
  hint: string | null;
  choices: ChoiceState[];
}

/** Eine gewährte Fähigkeit als Karte (Klassenmerkmal, Merkmal der Spezies, Talent …). */
export interface GrantedFeature {
  page: string;
  /** Kennung des Regelbausteins (eingebettet auf der Seite der Quelle); null = eigene Seite bzw. nur Text. */
  block: string | null;
  title: string;
  /** Quelle (Klasse, Unterklasse, Spezies, Hintergrund, Talent) und ihr Schritt im Assistenten. */
  source: string;
  step: BuildStep;
  /** Stufe, auf der sie kommt (Klassenstufe bzw. Charakterstufe). */
  level: number;
  /** Pfade der Wahlen auf dieser Karte. */
  choices: string[];
  /** Hinweise der Karte (Wirkungen 'note', nicht fassbare Teile). */
  notes: string[];
  /** Mal einer gewährten Seite (B.choice); fehlt bei Klasse, Spezies, Hintergrund und ihren Fähigkeiten. */
  inst?: string;
  /** Klasse, in deren Stufen `level` zählt; null außerhalb von Klassen (Spezies, Hintergrund, Herkunftstalent). */
  classPage: string | null;
}

/** Herkunft einer Übung (für „schon vorhanden (Hintergrund)“, domain/duplicates). `path` = Pfad der Wahl, aus der sie
 * kommt; fehlt bei festen Übungen (Wirkung `prof`, Gemeinsprache). */
export interface GrantSource {
  title: string;
  path?: string;
}

/** Was eine Figur woher hat: Art → Kennung → Quellen (Fertigkeit, Rettungswurf, Rüstung, Waffe, Werkzeug, Sprache, Expertise). */
export type GrantIndex = Record<ProfKind | 'expertise', Record<string, GrantSource[]>>;

export interface DerivedClass {
  page: string;
  title: string;
  level: number;
  hitDie: number;
  subclass: { page: string; title: string } | null;
  /** Ab dieser Klassenstufe ist die Unterklasse fällig. */
  subclassLevel: number;
  spellcasting: AbilityKey | null;
}

export interface Derived {
  /** Werte nach Schlüssel der Feldliste (über derivedFieldValues auf Feldkennungen abgebildet). */
  values: Partial<Record<DerivedKey, StatValue>>;
  level: number;
  classes: DerivedClass[];
  species: { page: string; title: string } | null;
  background: { page: string; title: string } | null;
  /** Kopfzeile „Spezies Klasse Stufe“ (Bogen, Weltwerk). */
  identity: { species: string; class: string; background: string };
  abilities: Record<AbilityKey, AbilityBreakdown>;
  /**
   * `perLevel`: je Stufe der Anteil (Stufe 1 Höchstes des Würfels, danach Wurf, je + Kon, mindestens 1); mit einem
   * eingetragenen TP-Höchstwert insgesamt (`total`) steht für die Stufen 1 … upTo nur eine Zeile `level: upTo`.
   * `bonus` = Anteil ohne Würfel: Kon-Mod × Stufe + TP je Stufe × Stufe + TP je Klassenstufe (für `total`).
   * `totalBonus` = der Anteil ohne Würfel, der im geltenden `total` steckt (festgehalten oder wie die Figur jetzt
   * dasteht) – settleHpTotalChanges hält ihn fest. Fehlt ohne `total`.
   */
  hp: { max: number; hitDice: string; perLevel: { level: number; amount: number; rolled: boolean }[]; bonus: number; total: { max: number; upTo: number; bonus?: number } | null; totalBonus?: number; /** TP je Stufe aus Merkmalen und Talenten (`cls` = nur je Stufe dieser Klasse); fehlt = keine. */ sources?: { title: string; amount: number; cls: string | null }[] };
  proficiencies: { saves: AbilityKey[]; skills: SkillKey[]; expertise: SkillKey[]; armor: string[]; weapons: string[]; tools: string[]; languages: string[] };
  speed: Partial<Record<SpeedMode, number>>;
  senses: { sense: SenseKey; meters: number }[];
  resist: { damage: DamageType; immune: boolean }[];
  /** `always`: immer vorbereitet aus einer Wirkung bzw. Verweis-Spalte (nicht gewählt); `usesId`: eigene Nutzung;
   * `path`: Pfad der Wahl, wenn gewählt (für „schon bekannt“ ohne sich selbst, domain/duplicates). */
  /** `dc`/`attack`: feste SG bzw. fester Angriffsbonus aus der Quelle (Zauberstab „Rettungswurf-SG 15“, Wirkung 'spellDc'). */
  spells: { page: string; mode: 'prepared' | 'known'; ability: AbilityKey | null; source: string; always?: true; usesId?: string; path?: string; dc?: number; attack?: number; /** Ohne Zauberplatz wirken (Wirkung 'spellCast'). */ cast?: FreeCast }[];
  /** Rituale aus gewählten Zauberbüchern (auch nicht vorbereitete). Fehlt = keine. */
  bookRituals?: { page: string; ability: AbilityKey | null; source: string }[];
  masteries: string[];
  /** Für das Spielen (domain/sheetPlay: derivePlay): Nutzungen, Aktionen, Angriffe, Hinweise, Verteidigung mit Herkunft. */
  play: DerivedExtras;
  features: GrantedFeature[];
  /** Fähigkeiten der Klassen (und gewählten Unterklassen) auf höheren Stufen – „Auf höheren Stufen (n)“, nur lesen. */
  upcoming: GrantedFeature[];
  /** Alle Wahlen (beantwortet und offen), in Assistenten-Reihenfolge. */
  choices: ChoiceState[];
  /** Gewählte Startausrüstung je Quelle. */
  equipment: { source: string; pick: EquipPick | null; options: { id: string; label: string; gold: number }[] }[];
  /** Gespeicherte Wahlen ohne passende Stelle mehr (Regel geändert) – bleiben gespeichert, nur angezeigt. */
  orphaned: { path: string; picked: string[] }[];
  /** Ruhige Hinweise (fehlende Angaben, Obergrenzen, Voraussetzungen, Rüstung ohne Übung …). */
  hints: string[];
  /** Gegenstände mit Baustein 'item' in Reihenfolge des Inventars (wirkt/wirkt nicht, Grundgegenstand, Wahlen). */
  items: DerivedItem[];
  /** Übungen und Expertise mit Herkunft (je Kennung alle Quellen) – für Doppelwahlen (domain/duplicates). */
  granted: GrantIndex;
}


/** Was die Wirkungen fürs Spielen beitragen (Wirkungen 'uses', 'action', 'saveNote', 'attack', 'extraAttack', Verteidigung). */
/** Wonach eine Anzahl an Nutzungen geht, wenn der Bogen sie mit eigenen Werten nachrechnen kann (Attribut, ÜB). */
export type UseCountBy = ({ ability: AbilityKey } | { pb: true }) & CountScale;
/** Wonach ein Wurf-Bonus geht, wenn der Bogen ihn mit eigenen Werten nachrechnet (dazu: halber ÜB). */
export type CheckBy = UseCountBy | { halfPb: true; up?: true };

/** Bonus auf Würfe (Wirkung 'checkBonus'), Betrag schon gerechnet; `by` = nach Attribut/ÜB (der Bogen rechnet nach). */
export interface CheckMod {
  on: CheckTarget;
  ids?: string[];
  amount: number;
  by?: CheckBy;
  min?: number;
  onlyUnproficient?: true;
  hint?: true;
  source: string;
}
/** Vorteil (Wirkung 'advantage'); `note` = nur unter dieser Bedingung. */
export interface AdvantageMod {
  on: RollTarget;
  ids?: string[];
  note?: string;
  /** Entfällt, solange die Figur kampfunfähig ist. */
  able?: true;
  source: string;
}
/** Vorteil bzw. Nachteil nur auf bestimmte Angriffe (Wirkung 'attackMode'); `sources` = nur Zauber dieser Quellen. */
export interface AttackModeMod {
  way: 'advantage' | 'disadvantage';
  with: 'all' | 'weapon' | 'strength' | 'spell';
  sources?: string[];
  source: string;
}
/** Zusatzwürfel am W20-Wurf (Wirkung 'rollDie'). */
export interface RollDieMod {
  on: RollDieTarget[];
  ids?: string[];
  dice: string;
  minus?: true;
  source: string;
}
/** Bonus nur für eine gewählte Waffe (Wirkung 'oneWeapon'), gerechnet; `pick` = Gegenstand, fehlt = die erste passende. */
export interface OneWeaponMod {
  attack: number;
  damage: number;
  attackBy?: CheckBy;
  damageBy?: CheckBy;
  min?: number;
  group: WeaponGroup;
  pick?: string;
  source: string;
}
/** Mindestwurf (Wirkung 'rollFloor'); `min` schon gerechnet (beim Attributswert dessen Wert, `score: true`). */
export interface FloorMod {
  on: 'proficientSkills' | 'ability' | 'save';
  ids?: AbilityKey[];
  min: number;
  score?: true;
  source: string;
}

/**
 * Wert eines Merkmals: Zelle der Klassentabelle (`column`, Text wie „+2“ oder „1W8“) bzw. Rettungswurf-SG (`dc`,
 * 8 + Mod + ÜB; `ability` = Attribut dahinter, damit der Bogen mit eigenen Werten nachrechnet). `page`/`block` = das
 * Merkmal (Karte, Aktion, Zähler derselben Seite).
 */
export type FeatureValueSpec =
  | { kind: 'column'; page: string; block: string | null; label: string; text: string; /** Würfeln verbraucht eine Nutzung dieses Zählers. */ spend?: string }
  /** Schaden ohne Angriffswurf ('damageFrom'): Würfel (mit `times` je Punkt Modifikator, mindestens einmal), `dc` = Attribut
   * der Zauber-SG; `at` = Name der Aktion, bei der er steht. */
  | { kind: 'damage'; page: string; block: string | null; label: string; dice: string; times?: AbilityKey; bonus?: AbilityKey; types: DamageType[]; save?: AbilityKey; half?: true; dc?: AbilityKey; at?: string }
  | { kind: 'dc'; page: string; block: string | null; label: string; ability: AbilityKey; value: number; save?: AbilityKey; spell?: true };

/**
 * Temporäre TP ('tempHp') bzw. Heilung ('healFrom') mit den Stufen der Figur gerechnet; Attributsmodifikatoren und
 * Übungsbonus rechnet der Bogen mit seinen Werten nach. `dice` = Würfel ('' = keine), `flat` = feste Summanden samt
 * Stufen, `abilities` = Modifikatoren, die dazukommen, `pb` = wie oft der Übungsbonus dazukommt; `hitDie`: einen eigenen
 * Trefferwürfel ausgeben; `missing` = Hinweis, wenn etwas fehlt (Spalte, offene Wahl).
 */
export interface GainResolved {
  temp: boolean;
  dice: string;
  flat: number;
  abilities: AbilityKey[];
  pb: number;
  min: number;
  cost: number;
  hitDie: boolean;
  /** Heilt höchstens bis zur Hälfte der Höchst-TP. */
  half?: true;
  /** Heilt nur andere. */
  others?: true;
  missing?: string;
}

/**
 * Vorräte zurückholen und umwandeln (Wirkungen 'refill', 'slotRecovery', 'convert', 'onInitiative'), mit den Stufen
 * gerechnet. `page`/`block` = das Merkmal (Karte, Aktion); Zähler über ihren Schlüssel (usesKey bzw. Gegenstand).
 * - 'refill': `target` um `amount` zurück gegen einen Platz ab Grad `slotMin` (`pact`: Paktmagie) bzw. `cost` aus `pool`.
 * - 'recover': Plätze mit Graden zusammen bis `budget` (Zahl; 'halfMax'/'all' rechnet der Bogen mit der Höchstzahl der
 *   Paktplätze), keiner über `maxLevel`; verbraucht `usesId` (einmal) und `cost` aus `pool`.
 * - 'convert': Punkte aus `pool` gegen Plätze nach `table`; `classLevel` für die Mindeststufe (Hinweis).
 * - 'initiative': `target` bei der Initiative bis `refillTo` auffüllen.
 */
export type ResourceSpec =
  | { kind: 'refill'; page: string; block: string | null; title: string; target: string; amount: number; slotMin?: number; pact?: true; pool?: string; cost?: number; /** Eigentlich nur, wenn keine Nutzung mehr übrig ist. */ empty?: true }
  | { kind: 'recover'; page: string; block: string | null; title: string; budget: number | 'halfMax' | 'all'; maxLevel: number; pact?: true; usesId?: string; rest?: 'short'; pool?: string; cost?: number }
  | { kind: 'convert'; page: string; block: string | null; title: string; pool: string; table: ConvertStep[]; classLevel: number; /** Nur in Plätze, nicht zurück; verbraucht dazu diese Nutzung (Naturmagier). */ oneWay?: true; usesId?: string }
  | { kind: 'initiative'; page: string; block: string | null; title: string; target: string; refillTo: number | 'all' };

/** Angriffe mit anderem Attribut oder Würfel (Wirkung 'attackStyle'), wirksam in der jetzigen Rüstung. */
export interface AttackStyle {
  /** 'monk' = Mönchswaffen, sonst Seiten der gewählten Waffen (leer = nur waffenlos). */
  weapons: 'monk' | string[];
  unarmed?: true;
  abilities: AbilityKey[];
  /** Würfel („1W8“), schon aus der Spalte gelesen. */
  dice?: string;
  /** Beschworene Waffe (Paktwaffe): mit Übung, auch ohne Gegenstand im Inventar. */
  conjured?: true;
  source: string;
}

/**
 * Zusätzlicher Schaden (Wirkung 'extraDamage'), mit den Stufen gerechnet: Würfel und/oder fester Betrag. `note`: nur
 * unter dieser Bedingung. `item` = nur die Waffe dieses Exemplars. `type` = Schadensart als Text ('' = wie der Angriff).
 */
export interface ExtraDamage {
  on: AttackGroup;
  weapons?: string[];
  item?: string;
  dice: string;
  flat: number;
  /** `by` = ein Teil des Betrags geht nach Attribut/ÜB (`amountRuled`, der Bogen rechnet ihn mit seinen Werten nach). */
  by?: CheckBy;
  amountRuled: number;
  type: string;
  note?: string;
  label: string;
  page: string;
}

/**
 * Bonus auf Zauber (Wirkung 'spellBonus'), gerechnet; `by` = nach ÜB/Attribut (der Bogen rechnet nach). `sources` = nur
 * Zauber dieser Quellen (Klasse und Unterklasse), `spells` = nur diese Seiten.
 */
export interface SpellBonus {
  to: SpellBonusTarget;
  amount: number;
  by?: CheckBy;
  perGrade?: true;
  max?: true;
  cantrips?: true;
  school?: string;
  damage?: DamageType[];
  sources?: string[];
  spells?: string[];
  note?: string;
  /** Gilt auch für Heilwürfel, die diesen Vorrat kosten (Schlüssel der Nutzung). */
  uses?: string;
  source: string;
}

/** Was der Bogen beim Würfeln und bei 0 TP anbietet (Halblingsglück, Zwei-Waffen-Kampf, Unbändiger Kampfrausch …). */
export interface FightExtras {
  /** Natürliche 1 neu würfeln: Titel des Merkmals. */
  reroll?: string;
  /** Zweiter Angriff mit leichter Waffe zählt den Modifikator: Titel des Merkmals. */
  offhandMod?: string;
  /** Einsetzen der Nutzung `uses` füllt `target` ganz auf (Schlüssel der Nutzungen). */
  refills?: { uses: string; target: string; initiative?: true }[];
  /** Zusatzschaden dieser Zauber mit anderem Würfel (Seite → Würfel). */
  spellDice?: Record<string, string>;
  /** Bei 0 TP: `hp` schon gerechnet; `usesId` = Schlüssel der Nutzung, `page`/`id` = Pfad der gezählten Einsätze. */
  zeroHp?: { page: string; title: string; usesId: string; id: string; hp: number; save?: { ability: AbilityKey; dc: number; step: number }; running?: string }[];
}

export interface DerivedExtras {
  /** Neu würfeln, zweite Waffe, bei 0 TP stehen bleiben … (fehlt = nichts davon). */
  fight?: FightExtras;
  /** Begrenzte Nutzungen, Anzahl schon gerechnet. `source` = Seite der Fähigkeit (Pfad `use/<source>/<id>`). */
  uses: { source: string; block: string | null; id: string; label: string; max: number; rest: RestKind; shortRegain?: number; by?: UseCountBy; /** Schlüssel eines Gegenstand-Exemplars (sonst usesKey). */ key?: string; /** Name des Gegenstands. */ owner?: string; /** Was mit der Rast zurückkommt („1W6+1“); fehlt oder „alle“ = alles. */ regain?: string; /** Verbrauchtes kommt nie zurück (Ladungen ohne Rückgewinn). */ never?: true }[];
  /** Nutzungen nicht angelegter Gegenstände: kein Zähler im Bogen, aber eine Rast behandelt sie genauso. */
  idleUses?: DerivedExtras['uses'];
  /** Nachteile durch angelegte Rüstung (Heimlichkeit, fehlende Übung); fehlt = keine. */
  penalties?: RollPenalty[];
  /** Kritischer Treffer mit Waffen und waffenlos ab dieser Zahl (Vorgabe 20). */
  critFrom?: number;
  /** `source` = Seite der Quelle (Klasse, Spezies …), `page` = Seite der Fähigkeit. */
  /** `heal` = Heilwirkung, `classLevel` = Stufe der Klasse dazu (Bonus „+ Klassenstufe“, in der Klassenkombination nur diese). */
  actions: { source: string; page: string; title: string; activation: Activation; usesId?: string; heal?: HealSpec; classLevel?: number; /** Baustein der Fähigkeit (für Werte desselben Merkmals). */ block?: string | null; /** Temporäre TP bzw. Heilung aus 'tempHp'/'healFrom'. */ gain?: GainResolved; /** Preis je Einsatz aus `usesId` (Wirkung 'optionAction', Vorgabe 1). */ cost?: number; /** Verbraucht ein Stück dieses Gegenstands im Inventar (Trank). */ consume?: string; /** Kurzer Hinweis einer Möglichkeit mit Preis. */ text?: string; /** Möglichkeit mit Preis (Wirkung 'optionAction'). */ option?: true; /** Rettungswurf des Ziels nur dieser Möglichkeit. */ save?: AbilityKey; /** Schadenswürfel, die danach übrig sind (Raffinierter Schlag). */ roll?: string; /** Ein waffenloser Angriff mit eigener Aktionsart. */ unarmed?: true }[];
  /** Zurückholen, Umwandeln, bei Initiative auffüllen. */
  resources: ResourceSpec[];
  /** Werte eines Merkmals (Wirkungen 'columnValue' und 'saveDc'), schon gerechnet – stehen auf Karte und Aktion. */
  values: FeatureValueSpec[];
  saveNotes: SaveNote[];
  /** `source` = Titel der Fähigkeit. */
  attacks: { source: string; name: string; ability: AbilityKey | 'best'; damage: string; range: string }[];
  attacksPerAction: number;
  /** Verteidigung mit Herkunft (Titel der Fähigkeit). */
  defenses: { kind: 'resistance' | 'immunity' | 'vulnerability' | 'condition'; key: DamageType | ConditionKey; source: string }[];
  /** Initiative-Boni (Wirkung 'initiative'), schon gerechnet; `by` = nach ÜB/Attribut (der Bogen rechnet mit seinen Werten nach). */
  initiative: { amount: number; source: string; by?: UseCountBy }[];
  /** Waffenboni (Wirkung 'weaponBonus'), `source` = Titel der Fähigkeit. */
  weaponBonuses: { amount: number; to: 'attack' | 'damage'; weapons: WeaponGroup; source: string }[];
  /** Angriffe mit anderem Attribut oder Würfel (Wirkung 'attackStyle'). */
  attackStyles: AttackStyle[];
  /** Zusätzlicher Schaden (Wirkung 'extraDamage'). */
  extraDamage: ExtraDamage[];
  /** Boni auf Zauber (Wirkung 'spellBonus'). */
  spellBonuses: SpellBonus[];
  /** Schadenswürfel zweihändig geführter Nahkampfwaffen zählen mindestens so viel; fehlt = ohne. */
  damageFloor?: { min: number; source: string };
  /** So viele Gegenstände lassen sich einstimmen; fehlt = 3. */
  attuneMax?: number;
  /** Was eine Rast zusätzlich gewährt (Wirkung 'restGain'). */
  restGains: { rest: RestKind; what: RestGainKind; source: string }[];
  /** Boni auf Rettungswürfe (Wirkung 'saveBonus', Ring des Schutzes …), `source` = Titel der Quelle. */
  saveBonuses: { abilities: AbilityKey[] | 'all'; amount: number; source: string; by?: UseCountBy; min?: number }[];
  /** Boni auf Fertigkeiten, Attributswürfe, Initiative und Rettungswürfe (Wirkung 'checkBonus'). */
  checks: CheckMod[];
  /** Vorteil-Zeichen (Wirkung 'advantage'). */
  advantages: AdvantageMod[];
  /** Mindestwürfe als Hinweis (Wirkung 'rollFloor'). */
  floors: FloorMod[];
  /** „Läuft gerade“ (domain/running): was die Merkmale der Figur laufen lassen können und jeder eingeschaltete Zauber. */
  runs?: RunState[];
  attackModes?: AttackModeMod[];
  rollDice?: RollDieMod[];
  oneWeapons?: OneWeaponMod[];
  /** Zustände, solange etwas läuft (Unsichtbarkeit). */
  runConditions?: { key: ConditionKey; source: string }[];
  /** Schaden unterbricht die Konzentration auf diese Zauber nicht (Seite → Merkmal). */
  concentrationKeep?: Record<string, string>;
  /** Die angenommene Tiergestalt (domain/beasts). */
  form?: { page: string; id: string };
}

// ---------------------------------------------------------------- Kleinigkeiten

/** Modifikator eines Attributswerts (5E). */
export const abilityMod = (score: number): number => Math.floor((score - 10) / 2);

const labelOf = (list: readonly { key: string; label: string }[], key: string): string => list.find((x) => x.key === key)?.label ?? key;
const abilityLabel = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;
const skillLabel = (k: string): string => SKILLS.find((s) => s.key === k)?.name ?? k;
const meters = (m: number): string => `${formatNumber(m)} m`;
const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'de');

/** Kennung einer Spalte ohne Herkunft („srd521-c-rage-damage“, „paste-c-rage-damage“ → „rage-damage“). */
const columnSlug = (id: string): string => id.replace(/^(?:srd521|paste)-c-/, '');

/**
 * Zelle einer Spalte für „Wert aus der Klassentabelle“: die erste Tabelle (Merkmal, Quelle, Klasse), die die Spalte hat
 * – genau diese Kennung, sonst dieselbe ohne Herkunft (eine eingefügte Unterklasse nennt `paste-c-rage-damage`, die
 * Klasse aus dem SRD heißt `srd521-c-rage-damage`). Leere Zelle: die letzte gefüllte darunter. null = keine Spalte.
 */
export function columnCell(rules: RulesLookup, tables: readonly (string | null)[], column: string, level: number): { text: string; name: string } | null {
  const levels = tables.map((id) => (id ? rules.page(id)?.levels ?? null : null)).filter((l): l is Levels => l !== null);
  let hit: { table: Levels; col: LevelColumn } | null = null;
  for (const t of levels) {
    const col = t.columns.find((c) => c.id === column);
    if (col) {
      hit = { table: t, col };
      break;
    }
  }
  if (!hit) {
    const slug = columnSlug(column);
    for (const t of levels) {
      const col = t.columns.find((c) => c.type !== 'refs' && columnSlug(c.id) === slug);
      if (col) {
        hit = { table: t, col };
        break;
      }
    }
  }
  if (!hit) return null;
  for (let l = Math.max(1, level); l >= 1; l--) {
    const text = cellText(levelCell(hit.table, l, hit.col.id), hit.col).trim();
    if (text !== '' && !/^[—–-]$/.test(text)) return { text, name: hit.col.name };
  }
  return { text: '', name: hit.col.name };
}

/** Kopf-Baustein einer Seite (der erste, alles außer 'feature'). */
export function headRule(p: RulesPage | undefined): { id: string; rule: RuleBlock } | null {
  return p?.rules.find((r) => isHeadVariant(r.rule.variant)) ?? null;
}

function headOf<V extends RuleVariant>(p: RulesPage | undefined, variant: V): Extract<RuleBlock, { variant: V }> | null {
  const h = headRule(p);
  return h && h.rule.variant === variant ? (h.rule as Extract<RuleBlock, { variant: V }>) : null;
}

// ---------------------------------------------------------------- Ableitung (intern)

/** Unter welcher Quelle gerade gezählt wird. */
interface Ctx {
  /** Seite mit dem Kopf-Baustein (Klasse, Unterklasse, Spezies, Hintergrund, Talent) bzw. BASE_SOURCE. */
  source: string;
  step: BuildStep;
  /** Klassenstufe (Klasse, Unterklasse und dort Gewährtes) oder Charakterstufe. */
  level: number;
  /** Stufe, auf der die Quelle hinzukam (Klasse 1, Unterklasse ihre Stufe, Talent die Stufe der Gewährung). */
  first: number;
  /** Klasse, in der gezählt wird (Spalten, Zauberliste, Zauberattribut); null außerhalb von Klassen. */
  classPage: string | null;
  /** Parameter der Gewährung (Klasse der Zauberliste eines Talents). */
  param?: string;
  /** Seiten auf dem Weg hierher (gegen Kreise). */
  chain: string[];
  /** Mal der gewährten Seite (instanceTag), in deren Bausteinen gerade gezählt wird. */
  inst?: string;
  /** Gegenstand im Inventar, dessen Baustein gerade zählt (Wahlen je Exemplar, Waffenbonus nur für ihn). */
  item?: string;
  /** Erstes Exemplar dieser Gegenstandsseite im Inventar: behält den alten Pfad `use/<Seite>/<id>`. */
  itemFirst?: boolean;
  /** Gerade zählt eine laufende Wirkung: ihre Wahl und der Grundgrad des Zaubers. */
  run?: { pick?: RunPick; picked?: string; spellLevel?: number };
}

/**
 * Nutzung aus einem Gegenstand (Deriver.useOf für alle anderen): je Exemplar ein eigener Zähler (zwei Zauberstäbe mit „charges“ teilen nichts). Das erste
 * Exemplar einer Seite behält den Pfad `use/<Seite>/<id>` (gespeicherte Stände bleiben), weitere zählen unter
 * `use/<Seite>/<Exemplar>-<id>`.
 */
const itemUse = (page: string, id: string, item: string, first: boolean): { key: string; id: string } => ({ key: `${page}@${item}#${id}`, id: first ? id : `${item}-${id}` });

interface ProfSource {
  title: string;
  /** Pfad der Wahl, aus der die Übung kommt (für „schon geübt“ ohne sich selbst). */
  path?: string;
}

interface Pending extends Omit<ChoiceState, 'options' | 'missing' | 'classPage'> {
  ctx: Ctx;
}

type FeatureRule = Extract<RuleBlock, { variant: 'feature' }>;

/** Eine Nutzung beim Sammeln (die Anzahl steht erst mit Attributen und Stufe fest). */
type UseGather = { id: string; key?: string; owner?: string; source: string; block: string | null; label: string; count: UsesCount; rest: RestKind; shortRegain?: number; regain?: string; never?: true; at: number; tables: (string | null)[]; classLevel: number };

class Acc {
  profs: Record<ProfKind, Map<string, ProfSource[]>> = { skill: new Map(), save: new Map(), armor: new Map(), weapon: new Map(), tool: new Map(), language: new Map() };
  expertise = new Map<string, ProfSource[]>();
  /** `upTo` = eigene Obergrenze der Wirkung („bis höchstens 20“): der Bonus hebt den Wert nur bis dahin. */
  bonus: Record<AbilityKey, { source: string; title: string; amount: number; upTo?: number }[]> = { str: [], dex: [], con: [], int: [], wis: [], cha: [] };
  cap: Partial<Record<AbilityKey, number>> = {};
  acBase: { base: number; abilities: AbilityKey[]; shield: boolean; source: string; run?: true }[] = [];
  /** `item` = Gegenstand im Inventar, aus dessen Baustein der Bonus kommt (magische Rüstung zählt nur, wenn sie gezählt wird). */
  acBonus: { amount: number; armored: boolean; item?: string }[] = [];
  /** RK-Bonus nur ohne Rüstung (Wirkung 'acBonusUnarmored'); `shieldOk`: auch mit Schild. */
  acUnarmored: { amount: number; shieldOk: boolean; item?: string }[] = [];
  speedSet = new Map<SpeedMode, number>();
  speedAdd = new Map<SpeedMode, number>();
  /** Davon, was aus Laufendem kommt (Lange Schritte, Fliegen): gilt auch in Tiergestalt weiter. */
  runSpeed = { set: new Map<SpeedMode, number>(), add: new Map<SpeedMode, number>(), equal: new Map<SpeedMode, number>() };
  /** Bewegungsarten gleich der Gehbewegung (höchster Faktor je Art). */
  speedEqual = new Map<SpeedMode, number>();
  senses = new Map<SenseKey, number>();
  resist = new Map<DamageType, boolean>();
  spells: Derived['spells'] = [];
  bookRituals: NonNullable<Derived['bookRituals']> = [];
  masteries: string[] = [];
  /** TP je Charakterstufe (Spezies, Talente …). */
  hpPerLevel = 0;
  /** TP je Klassenstufe, schon ausgerechnet (Merkmale von Klasse und Unterklasse, z. B. Drakonische Widerstandskraft). */
  hpFromClass = 0;
  /** Woher die TP je Stufe kommen – nur zum Zeigen. */
  hpSources: { title: string; amount: number; cls: string | null }[] = [];
  features: GrantedFeature[] = [];
  upcoming: GrantedFeature[] = [];
  pending: Pending[] = [];
  hints: string[] = [];
  /** Gewährte Talente: Seite → wie oft. */
  feats = new Map<string, number>();
  uses = new Map<string, UseGather>();
  /** Nutzungen von Gegenständen, die gerade nicht wirken. */
  idleUses = new Map<string, UseGather>();
  actions: DerivedExtras['actions'] = [];
  /** Zurückholen, Umwandeln, Auffüllen; `at` = Stufe (dieselbe Nutzung bzw. dasselbe Ziel auf höherer Stufe ersetzt). */
  resources: { spec: ResourceSpec; at: number; key: string }[] = [];
  /** Stufe und Platz der Knöpfe für temporäre TP bzw. Heilung (höhere Stufe ersetzt). */
  gainAt = new Map<string, { at: number; index: number }>();
  /** Spaltenwerte (schon gelesen) und SG (gerechnet erst in Schritt 9b, wenn Modifikatoren und ÜB feststehen). */
  values: ((Extract<FeatureValueSpec, { kind: 'column' }> & { at?: undefined }) | { kind: 'damage'; from: number; spec: Extract<FeatureValueSpec, { kind: 'damage' }> } | { kind: 'dc'; page: string; block: string | null; label: string; ability: AbilityKey | null; save?: AbilityKey; spell?: true; title: string })[] = [];
  saveNotes: SaveNote[] = [];
  attacks: DerivedExtras['attacks'] = [];
  attacksPerAction = 1;
  defenses: DerivedExtras['defenses'] = [];
  /** Initiative-Boni, gerechnet erst in Schritt 9b (ÜB und Modifikatoren stehen dann fest). */
  initiative: { amount: BonusAmount; source: string }[] = [];
  weaponBonuses: DerivedExtras['weaponBonuses'] = [];
  attackStyles: (AttackStyle & { unarmored: boolean })[] = [];
  /** Zusätzlicher Schaden je Stelle (höhere Stufe ersetzt); fester Betrag gerechnet in Schritt 9b. */
  extraDamage = new Map<string, { at: number; amount: CheckAmount; classLevel: number; spec: ExtraDamage }>();
  critFrom = 20;
  damageFloor: { min: number; source: string } | null = null;
  fight: Required<Pick<FightExtras, 'refills' | 'spellDice' | 'zeroHp'>> & Pick<FightExtras, 'reroll' | 'offhandMod'> = { refills: [], spellDice: {}, zeroHp: [] };
  attuneMax = 0;
  /** Boni auf Zauber, gerechnet in Schritt 9b; `picks` = Wahl, deren Gewählte gemeint sind. */
  spellBonuses: { eff: Extract<Effect, { t: 'spellBonus' }>; ctx: Ctx; page: string; source: string; uses?: string }[] = [];
  /** Zauber ohne Platz wirken – zugeordnet, wenn alle Zauber der Quelle gesammelt sind (applyCasts). */
  casts: { eff: Extract<Effect, { t: 'spellCast' }>; ctx: Ctx; page: string }[] = [];
  /** Gehbewegung nur ohne Rüstung und Schild bzw. ohne schwere Rüstung. */
  speedUnarmored: { meters: number; armor: 'none' | 'light'; source: string }[] = [];
  /** Sinne mit ihrer Seite und „Reichweite steigt um …“ (Wirkung 'senseAdd'). */
  senseOf: { sense: SenseKey; meters: number; page: string }[] = [];
  senseAdd: { sense: SenseKey; meters: number; page: string }[] = [];
  /** Eigenschaften und Schadensart je Gegenstand (Wirkung 'weaponTraits'). */
  itemTraits = new Map<string, { properties: string; damage?: DamageType }>();
  restGains: DerivedExtras['restGains'] = [];
  saveBonuses: DerivedExtras['saveBonuses'] = [];
  /** Rettungswürfe + Attributsmodifikator (Wirkung 'saveBonusAbility'), gerechnet in Schritt 9b. */
  saveAbility: { ability: AbilityKey; saves: AbilityKey[] | 'all'; min?: number; source: string }[] = [];
  /** Wurf-Boni, gerechnet in Schritt 9b; `classLevel` = Klassenstufe der Quelle beim Sammeln. */
  checks: { eff: Extract<Effect, { t: 'checkBonus' }>; classLevel: number; source: string }[] = [];
  advantages: AdvantageMod[] = [];
  floors: { eff: Extract<Effect, { t: 'rollFloor' }>; source: string }[] = [];
  /** Wirkungen, die laufen können (Wirkung 'while'), je Seite und Kennung; höhere Stufe ersetzt. */
  whiles = new Map<string, { at: number; eff: Extract<Effect, { t: 'while' }>; ctx: Ctx; card: GrantedFeature }>();
  acMin = 0;
  /** Angenommene Tiergestalt (Wirkung 'form'). */
  form: { page: string; beast: Beast } | null = null;
  speedFactor = 1;
  /** TP-Höchstwert dazu, solange es läuft (Beistand). */
  hpExtra = 0;
  attackModes: AttackModeMod[] = [];
  rollDice: RollDieMod[] = [];
  oneWeapons: { eff: Extract<Effect, { t: 'oneWeapon' }>; classLevel: number; pick?: RunPick; picked?: string; source: string }[] = [];
  runConditions: { key: ConditionKey; source: string }[] = [];
  concentrationKeep: Record<string, string> = {};
  /** Wahl „Übung, schon geübt: Expertise“ (ChoiceFrom 'skills' mit profOrExpertise) – aufgelöst in Schritt 7. */
  profOrExp: { skill: string; src: ProfSource }[] = [];
  /** Attribut auf Wert (Wirkung 'abilitySet'): der höchste gilt. */
  abilitySet: Partial<Record<AbilityKey, { score: number; title: string }>> = {};
  /** Waffenbonus je Gegenstand (Wirkung 'itemWeapon'), summiert. */
  itemWeapon = new Map<string, { attack: number; damage: number }>();
  /** Wahlen an Gegenständen (getrennt von denen des Charakterbaus – der Bau zählt sie nicht). */
  itemPending: Pending[] = [];

  prof(what: ProfKind, id: string, src: ProfSource): void {
    this.profs[what].set(id, [...(this.profs[what].get(id) ?? []), src]);
  }
}

const MAX_DEPTH = 8;

/** Kennung der Wahl „Zauberbuch“ (Magier): ihre Zauber stehen im Buch, nicht unter den Zaubern der Figur. */
export const SPELLBOOK_CHOICE = 'spellbook';

class Deriver {
  /** Sammler; für Gegenstände, die gerade nicht wirken, kurz ein Wegwerf-Sammler (ihre Wahlen bleiben sichtbar). */
  acc = new Acc();
  readonly view: BuildView;
  readonly charLevel: number;
  /** Fertige Attributswerte (ab Schritt 5) für die Voraussetzungen der Möglichkeiten. */
  scores: Record<AbilityKey, number | null> = { str: null, dex: null, con: null, int: null, wis: null, cha: null };
  /** Feste SG bzw. fester Angriffsbonus je Zauber einer Quelle (Wirkung 'spellDc'): Schlüssel `<Zauber>|<Quelle>`. */
  readonly fixedSpells = new Map<string, { dc?: number; attack?: number }>();

  constructor(
    readonly rules: RulesLookup,
    readonly e: CharEntries,
  ) {
    this.view = buildView(e);
    this.charLevel = this.view.levels.length;
  }

  /** Stufe für Quellen außerhalb von Klassen: Charakterstufe, beim Bau ohne Klasse 1. */
  get baseLevel(): number {
    return Math.max(1, this.charLevel);
  }

  /** Charakterstufe, auf der die Klasse ihre Stufe `classLevel` erreicht (sonst die heutige Charakterstufe). */
  charLevelAt(classPage: string, classLevel: number): number {
    let n = 0;
    for (let i = 0; i < this.view.levels.length; i++) if (this.view.levels[i]?.cls === classPage && ++n >= classLevel) return i + 1;
    return this.baseLevel;
  }

  private catalog: { prefix: string; id: string; label: string; picked: boolean }[] | null = null;

  /**
   * Was in Wahlen mit demselben Vorsatz wie `path` wirklich gewählt ist – nur Wahlen, die die Figur jetzt hat (eine
   * verwaiste Wahl einer zurückgenommenen Stufe zählt nicht), und mit `upTo` nur bis zu dieser Stufe (beim Sprung
   * schaltet eine Wahl auf Stufe 5 nichts auf Stufe 2 frei). Erst nach dem Sammeln aufrufen.
   */
  activePicks(path: string, upTo?: number): Set<string> {
    const prefix = path.slice(0, path.lastIndexOf('/') + 1);
    const out = new Set<string>();
    for (const q of this.acc.pending) if (q.path.startsWith(prefix) && (upTo === undefined || q.level <= upTo)) for (const x of q.picked) out.add(x);
    return out;
  }

  /**
   * Alle Möglichkeiten aller Listen-Wahlen der Figur (je Wahl einmal, über alle Stufen) und ob sie gewählt sind – für
   * Voraussetzungen über Wahlen hinweg („Pact of the Tome feature“). Erst nach dem Sammeln aufrufen.
   */
  listCatalog(): { prefix: string; id: string; label: string; picked: boolean }[] {
    if (this.catalog) return this.catalog;
    const out: { prefix: string; id: string; label: string; picked: boolean }[] = [];
    const seen = new Set<string>();
    for (const p of this.acc.pending) {
      if (p.choice.from.from !== 'list') continue;
      const prefix = p.path.slice(0, p.path.lastIndexOf('/') + 1);
      if (seen.has(prefix)) continue;
      seen.add(prefix);
      const picked = this.activePicks(p.path);
      for (const o of p.choice.from.options) out.push({ prefix, id: `${prefix}#${o.id}`, label: o.label || o.id, picked: picked.has(o.id) });
    }
    // Listen-Wahlen der eigenen Klassen und Unterklassen, die erst später fallen (Pakt auf Stufe 3): bekannt, noch nicht gewählt.
    const pages = new Set([...this.view.levels.map((l) => l.cls), ...Object.values(this.view.subclasses)]);
    for (const page of pages) {
      for (const r of this.rules.page(page)?.rules ?? []) {
        if (!('choices' in r.rule)) continue;
        for (const c of r.rule.choices) {
          if (c.from.from !== 'list') continue;
          const path = B.choice(page, c.id, 1);
          const prefix = path.slice(0, path.lastIndexOf('/') + 1);
          if (seen.has(prefix)) continue;
          seen.add(prefix);
          for (const o of c.from.options) out.push({ prefix, id: `${prefix}#${o.id}`, label: o.label || o.id, picked: false });
        }
      }
    }
    this.catalog = out;
    return out;
  }

  missingPage(id: string, what: string): void {
    this.acc.hints.push(`${what} „${id}“ fehlt im freigegebenen Regelwerk.`);
  }

  spellcastingOf(classPage: string | null | undefined): AbilityKey | null {
    return classPage ? headOf(this.rules.page(classPage), 'class')?.spellcasting ?? null : null;
  }

  /**
   * Schlüssel und gespeicherte Kennung einer Nutzung. Benannte Vorräte gelten seitenübergreifend (höhere Stufe ersetzt) –
   * geben aber mehrere Klassen der Figur denselben (Göttliche Macht fokussieren bei Kleriker und Paladin), zählt jede
   * ihren eigenen; was außerhalb der Klassen darauf verweist, meint den der ersten. Der Pfad `use/<Seite>/<id>` bleibt.
   */
  useOf(page: string, id: string, ctx: Ctx): { key: string; id: string } {
    if (ctx.item) return itemUse(page, id, ctx.item, ctx.itemFirst === true);
    const key = usesKey(page, id);
    const owners = this.sharedUses().get(id);
    if (key !== id || !owners) return { key, id };
    const cls = ctx.classPage && owners.includes(ctx.classPage) ? ctx.classPage : owners[0]!;
    return { key: cls === owners[0] ? key : `${key}@${cls}`, id };
  }

  private shared: Map<string, string[]> | null = null;

  /** Benannte Vorräte, die mehrere Klassen der Figur auf ihrer jetzigen Stufe geben (Kennung → Klassen in Reihenfolge). */
  private sharedUses(): Map<string, string[]> {
    if (this.shared) return this.shared;
    const out = new Map<string, string[]>();
    const classes = classLevels(this.view);
    if (classes.length > 1) {
      for (const cl of classes) {
        const ids = new Set<string>();
        for (const src of [cl.cls, this.view.subclasses[cl.cls]]) {
          const p = src ? this.rules.page(src) : undefined;
          if (!p) continue;
          const lists = [headRule(p)?.rule.effects ?? [], ...this.featureBlocks(p).filter((f) => (f.rule.levels.length ? Math.min(...f.rule.levels) : 1) <= cl.level).map((f) => f.rule.effects)];
          for (const list of lists) for (const x of list) if (x.t === 'uses' && (x.level ?? 1) <= cl.level) ids.add(x.id);
        }
        for (const id of ids) out.set(id, [...(out.get(id) ?? []), cl.cls]);
      }
      for (const [id, list] of [...out]) if (list.length < 2) out.delete(id);
    }
    this.shared = out;
    return out;
  }

  // ------------------------------------------------ Wirkungen

  effects(list: readonly Effect[], ctx: Ctx, start: number, card: GrantedFeature): void {
    for (const eff of list) {
      const at = Math.max(eff.level ?? start, start);
      if (at > ctx.level) continue;
      this.effect(eff, ctx, at, card);
    }
  }

  effect(eff: Effect, ctx: Ctx, at: number, card: GrantedFeature): void {
    const a = this.acc;
    const src: ProfSource = { title: card.title };
    switch (eff.t) {
      case 'prof':
        // Weitere Klassen (Klassenkombination) bringen ihre Kopf-Übungen nie mit – siehe source().
        for (const id of eff.ids) a.prof(eff.what, id, src);
        return;
      case 'expertise':
        for (const s of eff.skills) a.expertise.set(s, [...(a.expertise.get(s) ?? []), src]);
        return;
      case 'ability':
        a.bonus[eff.ability].push({ source: ctx.source, title: card.title, amount: eff.amount, ...(eff.max !== undefined ? { upTo: eff.max } : {}) });
        if (eff.max !== undefined) a.cap[eff.ability] = Math.max(a.cap[eff.ability] ?? ABILITY_CAP, eff.max);
        return;
      case 'acBase':
        a.acBase.push({ base: eff.base, abilities: eff.abilities, shield: eff.shield, source: card.title, ...(ctx.run ? { run: true as const } : {}) });
        return;
      case 'acBonus':
        a.acBonus.push({ amount: eff.amount, armored: eff.armored === true, ...(ctx.item ? { item: ctx.item } : {}) });
        return;
      case 'acBonusUnarmored':
        a.acUnarmored.push({ amount: eff.amount, shieldOk: eff.shieldOk === true, ...(ctx.item ? { item: ctx.item } : {}) });
        return;
      case 'spellDc': {
        const v: { dc?: number; attack?: number } = {};
        if (eff.dc !== undefined) v.dc = eff.dc;
        if (eff.attack !== undefined) v.attack = eff.attack;
        if (eff.spell) this.fixedSpells.set(`${eff.spell}|${ctx.source}`, v);
        return;
      }
      case 'speed':
        if (eff.op === 'set') a.speedSet.set(eff.mode, Math.max(a.speedSet.get(eff.mode) ?? 0, eff.meters));
        else a.speedAdd.set(eff.mode, (a.speedAdd.get(eff.mode) ?? 0) + eff.meters);
        if (ctx.run) {
          const now = a.runSpeed[eff.op === 'set' ? 'set' : 'add'];
          now.set(eff.mode, eff.op === 'set' ? Math.max(now.get(eff.mode) ?? 0, eff.meters) : (now.get(eff.mode) ?? 0) + eff.meters);
        }
        return;
      case 'speedEqual':
        a.speedEqual.set(eff.mode, Math.max(a.speedEqual.get(eff.mode) ?? 0, eff.factor));
        if (ctx.run) a.runSpeed.equal.set(eff.mode, Math.max(a.runSpeed.equal.get(eff.mode) ?? 0, eff.factor));
        return;
      case 'sense':
        a.senses.set(eff.sense, Math.max(a.senses.get(eff.sense) ?? 0, eff.meters));
        a.senseOf.push({ sense: eff.sense, meters: eff.meters, page: card.page });
        return;
      case 'resist':
        for (const d of eff.damage) {
          a.defenses.push({ kind: eff.vulnerable ? 'vulnerability' : eff.immune ? 'immunity' : 'resistance', key: d, source: card.title });
          if (!eff.vulnerable) a.resist.set(d, (a.resist.get(d) ?? false) || eff.immune === true);
        }
        return;
      case 'conditionImmune':
        for (const c of eff.conditions) a.defenses.push({ kind: 'condition', key: c, source: card.title });
        return;
      case 'spell': {
        const chosen = eff.abilityChoice ? this.chosenAbility(card.page, eff.abilityChoice, ctx) : null;
        const sp: Derived['spells'][number] = { page: eff.spell, mode: eff.mode, ability: eff.ability ?? chosen ?? this.spellcastingOf(ctx.param ?? ctx.classPage), source: ctx.source };
        if (eff.mode === 'prepared') sp.always = true;
        if (eff.uses) sp.usesId = this.useOf(card.page, eff.uses, ctx).key;
        a.spells.push(sp);
        return;
      }
      case 'uses': {
        const { key, id } = this.useOf(card.page, eff.id, ctx);
        const old = a.uses.get(key);
        if (old && old.at > at) return;
        const u = { id, ...(ctx.item ? { key, owner: card.title } : key !== usesKey(card.page, id) ? { key } : {}), source: old?.source ?? card.page, block: old ? old.block : card.block, label: eff.label?.trim() || old?.label || card.title, count: eff.count, rest: eff.rest, at, tables: [card.page, ctx.source, ctx.classPage], classLevel: ctx.level };
        // Ladungen eines Gegenstands ohne genannten Rückgewinn (Edelstein der Helligkeit) kommen nie zurück.
        const back = eff.regain ? { regain: eff.regain } : ctx.item && eff.id === 'charges' ? { never: true as const } : {};
        a.uses.set(key, { ...u, ...back, ...(eff.shortRegain ? { shortRegain: eff.shortRegain } : {}) });
        return;
      }
      case 'action': {
        const act: DerivedExtras['actions'][number] = { source: ctx.source, page: card.page, title: card.title, activation: eff.activation, ...(card.block ? { block: card.block } : {}) };
        if (eff.uses) act.usesId = this.useOf(card.page, eff.uses, ctx).key;
        if (eff.heal) {
          act.heal = eff.heal;
          act.classLevel = ctx.level;
        }
        a.actions.push(act);
        return;
      }
      case 'tempHp':
      case 'healFrom': {
        const act: DerivedExtras['actions'][number] = { source: ctx.source, page: card.page, title: eff.label?.trim() || card.title, activation: eff.activation ?? 'other', ...(card.block ? { block: card.block } : {}) };
        if (eff.uses) act.usesId = this.useOf(card.page, eff.uses, ctx).key;
        // Ein Trank ist danach leer: ein Stück weniger im Inventar.
        const own = ctx.item ? this.rules.page(ctx.source) : undefined;
        if (ctx.item && !eff.uses && ITEM_CARRIED_USE.test(own?.title ?? '')) act.consume = ctx.item;
        act.gain = this.gainOf(eff, card.page, ctx);
        // Dieselbe Wirkung auf höherer Stufe (Beistand des Landes 2W6 → 3W6 → 4W6) ersetzt die frühere.
        const gk = `${card.page}|${card.block ?? ''}|${act.title}|${eff.t}|${ctx.item ?? ''}`;
        const prev = a.gainAt.get(gk);
        if (prev && prev.at > at) return;
        if (act.gain.missing) a.hints.push(`${act.title}: ${act.gain.missing}`);
        if (prev) a.actions[prev.index] = act;
        else {
          a.gainAt.set(gk, { at, index: a.actions.length });
          a.actions.push(act);
        }
        if (prev) a.gainAt.set(gk, { at, index: prev.index });
        return;
      }
      case 'optionAction': {
        const act: DerivedExtras['actions'][number] = { source: ctx.source, page: card.page, title: eff.name.trim() || card.title, activation: eff.activation, option: true, ...(card.block ? { block: card.block } : {}) };
        if (eff.cost) {
          act.usesId = this.useOf(card.page, eff.cost.uses, ctx).key;
          act.cost = eff.cost.n;
        }
        if (eff.text) act.text = eff.text;
        if (eff.unarmed) act.unarmed = true;
        if (eff.save) act.save = eff.save;
        if (eff.takes) {
          const m = /^(\d+)W(\d+)$/.exec(this.diceFrom(undefined, eff.takes.column, undefined, card, ctx).dice);
          const left = m ? Number(m[1]) - eff.takes.n : 0;
          if (m && left > 0) act.roll = `${left}W${m[2]}`;
        }
        // Dieselbe Möglichkeit noch einmal (Verbesserung auf höherer Stufe): eine Zeile, der spätere Hinweis gilt.
        const same = a.actions.findIndex((x) => x.option && x.title === act.title && x.usesId === act.usesId);
        if (same >= 0) a.actions[same] = { ...a.actions[same]!, ...(act.text ? { text: act.text } : {}) };
        else a.actions.push(act);
        return;
      }
      case 'refill':
      case 'slotRecovery':
      case 'convert':
      case 'usesToSlot':
      case 'onInitiative': {
        const base = { page: card.page, block: card.block, title: card.title };
        const half = (x: LevelAmount): number => (typeof x === 'number' ? x : x === 'halfClassLevel' ? Math.ceil(Math.max(1, ctx.level) / 2) : Math.max(1, Math.floor(Math.max(1, ctx.level) / 2)));
        let spec: ResourceSpec;
        let key: string;
        if (eff.t === 'refill') {
          const target = this.useOf(card.page, eff.target, ctx).key;
          spec = { kind: 'refill', ...base, target, amount: half(eff.amount ?? 1) };
          if ('slotMin' in eff.by) {
            spec.slotMin = eff.by.slotMin;
            if (eff.by.pact) spec.pact = true;
          } else {
            spec.pool = this.useOf(card.page, eff.by.uses, ctx).key;
            spec.cost = eff.by.cost;
          }
          if (eff.empty) spec.empty = true;
          key = `refill|${target}|${'slotMin' in eff.by ? `s${eff.by.slotMin}${eff.by.pact ? 'p' : ''}` : `u${spec.pool}`}`;
        } else if (eff.t === 'slotRecovery') {
          const budget = eff.upTo === 'halfMax' || eff.upTo === 'all' ? eff.upTo : half(eff.upTo);
          spec = { kind: 'recover', ...base, title: eff.label?.trim() || card.title, budget, maxLevel: eff.maxLevel ?? 9 };
          if (eff.pact) spec.pact = true;
          if (eff.rest) spec.rest = eff.rest;
          if (eff.uses) spec.usesId = this.useOf(card.page, eff.uses, ctx).key;
          if (eff.cost) {
            spec.pool = this.useOf(card.page, eff.cost.uses, ctx).key;
            spec.cost = eff.cost.n;
          }
          key = `recover|${spec.usesId ?? `${card.page}|${card.block ?? ''}|${spec.title}`}`;
        } else if (eff.t === 'convert') {
          const pool = this.useOf(card.page, eff.from, ctx).key;
          spec = { kind: 'convert', ...base, title: eff.label?.trim() || card.title, pool, table: eff.table.map((x) => ({ ...x })), classLevel: ctx.level };
          key = `convert|${pool}`;
        } else if (eff.t === 'usesToSlot') {
          const pool = this.useOf(card.page, eff.from, ctx).key;
          const table = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => n * eff.grades <= 9).map((n) => ({ level: n * eff.grades, cost: n }));
          spec = { kind: 'convert', ...base, pool, table, classLevel: ctx.level, oneWay: true };
          if (eff.uses) spec.usesId = this.useOf(card.page, eff.uses, ctx).key;
          key = `toslot|${pool}`;
        } else {
          const target = this.useOf(card.page, eff.target, ctx).key;
          spec = { kind: 'initiative', ...base, title: eff.label?.trim() || card.title, target, refillTo: eff.refillTo };
          key = `init|${card.page}|${card.block ?? ''}|${target}`;
        }
        const i = a.resources.findIndex((x) => x.key === key);
        if (i < 0) a.resources.push({ spec, at, key });
        else if (a.resources[i]!.at <= at) a.resources[i] = { spec, at, key };
        return;
      }
      case 'saveNote':
        if (eff.text.trim() !== '') a.saveNotes.push({ abilities: eff.abilities, text: eff.text.trim(), source: card.title });
        return;
      case 'attack':
        a.attacks.push({ source: card.title, name: eff.name.trim() || card.title, ability: eff.ability, damage: eff.damage.trim(), range: eff.range.trim() });
        return;
      case 'extraAttack':
        a.attacksPerAction = Math.max(a.attacksPerAction, eff.count);
        return;
      case 'initiative':
        a.initiative.push({ amount: eff.amount, source: card.title });
        return;
      case 'weaponBonus':
        if (eff.amount !== 0) a.weaponBonuses.push({ amount: eff.amount, to: eff.to, weapons: eff.weapons, source: card.title });
        return;
      case 'restGain':
        a.restGains.push({ rest: eff.rest, what: eff.what, source: card.title });
        return;
      case 'saveBonus':
        if (eff.amount !== 0) a.saveBonuses.push({ abilities: eff.abilities, amount: eff.amount, source: card.title });
        return;
      case 'saveBonusAbility':
        a.saveAbility.push({ ability: eff.ability, saves: eff.saves, ...(eff.min ? { min: eff.min } : {}), source: card.title });
        return;
      case 'checkBonus':
        a.checks.push({ eff, classLevel: ctx.level, source: card.title });
        return;
      case 'advantage': {
        const adv: AdvantageMod = { on: eff.on, source: card.title };
        if (eff.ids?.length) adv.ids = [...eff.ids];
        if (eff.note) adv.note = eff.note;
        if (eff.able) adv.able = true;
        a.advantages.push(adv);
        return;
      }
      case 'rollFloor':
        a.floors.push({ eff, source: card.title });
        return;
      case 'abilitySet': {
        const old = a.abilitySet[eff.ability];
        if (!old || eff.score > old.score) a.abilitySet[eff.ability] = { score: eff.score, title: card.title };
        return;
      }
      case 'itemWeapon': {
        if (!ctx.item) {
          a.hints.push(`${card.title}: „Magische Waffe“ wirkt nur im Baustein eines Gegenstands.`);
          return;
        }
        const old = a.itemWeapon.get(ctx.item) ?? { attack: 0, damage: 0 };
        a.itemWeapon.set(ctx.item, { attack: old.attack + eff.attack, damage: old.damage + eff.damage });
        return;
      }
      case 'weaponTraits': {
        if (!ctx.item) {
          a.hints.push(`${card.title}: „Eigenschaften dieser Waffe“ wirkt nur im Baustein eines Gegenstands.`);
          return;
        }
        const old = a.itemTraits.get(ctx.item);
        const next: { properties: string; damage?: DamageType } = { properties: [old?.properties, eff.properties].filter(Boolean).join(', ') };
        const damage = eff.damage ?? old?.damage;
        if (damage) next.damage = damage;
        a.itemTraits.set(ctx.item, next);
        return;
      }
      case 'attackStyle': {
        const style: AttackStyle & { unarmored: boolean } = { weapons: eff.weapons === 'monk' ? 'monk' : eff.weapons === 'choice' && eff.choice ? this.chosen(card.page, eff.choice, ctx) : [], abilities: [...eff.abilities], source: card.title, unarmored: eff.unarmored === true };
        if (eff.unarmed) style.unarmed = true;
        if (eff.conjured) style.conjured = true;
        const dice = this.diceFrom(eff.dice, eff.column, undefined, card, ctx).dice;
        if (dice) style.dice = dice;
        a.attackStyles.push(style);
        return;
      }
      case 'extraDamage': {
        const label = eff.label?.trim() || card.title;
        const key = `${card.page}|${card.block ?? ''}|${label}|${ctx.item ?? ''}`;
        const old = a.extraDamage.get(key);
        if (old && old.at > at) return;
        const { dice, flat } = this.diceFrom(eff.dice, eff.column, eff.die, card, ctx);
        const picked = eff.damageChoice ? this.chosenDamage(card.page, eff.damageChoice, ctx) : [];
        const spec: ExtraDamage = { on: eff.on, dice, flat, amountRuled: 0, type: (picked.length ? picked : eff.damage ?? []).map((d) => labelOf(DAMAGE_TYPES, d)).join(' oder '), label, page: card.page };
        if (eff.weapons?.length) spec.weapons = [...eff.weapons];
        if (eff.on === 'item') {
          if (!ctx.item) return;
          spec.item = ctx.item;
        }
        const note = [eff.damageChoice && !picked.length ? 'Schadensart nach deiner Wahl' : '', eff.note ?? ''].filter(Boolean).join('; ');
        if (note) spec.note = note;
        a.extraDamage.set(key, { at, amount: eff.amount ?? 0, classLevel: ctx.level, spec });
        return;
      }
      case 'critRange':
        a.critFrom = Math.min(a.critFrom, eff.from);
        return;
      case 'damageFloor':
        if (!a.damageFloor || eff.min > a.damageFloor.min) a.damageFloor = { min: eff.min, source: card.title };
        return;
      case 'attunement':
        a.attuneMax = Math.max(a.attuneMax, eff.max);
        return;
      case 'spellBonus':
        a.spellBonuses.push({ eff, ctx, page: card.page, source: card.title, ...(eff.uses ? { uses: this.useOf(card.page, eff.uses, ctx).key } : {}) });
        return;
      case 'spellCast':
        a.casts.push({ eff, ctx, page: card.page });
        return;
      case 'speedUnarmored':
        a.speedUnarmored.push({ meters: eff.meters, armor: eff.armor, source: card.title });
        return;
      case 'senseAdd':
        a.senseAdd.push({ sense: eff.sense, meters: eff.meters, page: card.page });
        return;
      case 'hpPerLevel': {
        // Aus Klasse oder Unterklasse zählt die Klassenstufe (ctx.level), sonst die Charakterstufe (Schritt 6).
        const head = headRule(this.rules.page(ctx.source));
        const perClass = ctx.classPage !== null && (head?.rule.variant === 'class' || head?.rule.variant === 'subclass');
        if (perClass) a.hpFromClass += eff.amount * ctx.level;
        else a.hpPerLevel += eff.amount;
        a.hpSources.push({ title: card.title, amount: eff.amount, cls: perClass ? ctx.classPage : null });
        return;
      }
      case 'mastery':
        a.masteries.push(...eff.weapons);
        return;
      case 'grant':
        this.grant(eff.page, ctx, at, eff.param, `${ctx.inst ?? ''}|${card.page}|${card.block ?? ''}|${eff.param ?? ''}`);
        return;
      case 'columnValue': {
        const found = columnCell(this.rules, [card.page, ctx.source, ctx.classPage], eff.column, ctx.level);
        const label = eff.label.trim() || found?.name || 'Wert';
        if (!found) {
          a.hints.push(`${card.title}: Spalte „${eff.column}“ fehlt im Stufen-Block – „${label}“ selbst nachsehen.`);
          return;
        }
        if (found.text === '') return;
        const n = Number(found.text.replace(/^\+/, ''));
        const text = eff.die && Number.isInteger(n) && n > 0 ? `${n}W${eff.die}` : found.text;
        a.values.push({ kind: 'column', page: card.page, block: card.block, label, text, ...(eff.spend ? { spend: this.useOf(card.page, eff.spend, ctx).key } : {}) });
        return;
      }
      case 'damageFrom': {
        const spec: Extract<FeatureValueSpec, { kind: 'damage' }> = { kind: 'damage', page: card.page, block: card.block, label: eff.label ?? 'Schaden', dice: eff.dice, types: [...eff.damage] };
        if (eff.times) spec.times = eff.times;
        if (eff.bonus) spec.bonus = eff.bonus;
        if (eff.save) spec.save = eff.save;
        if (eff.half) spec.half = true;
        if (eff.at) spec.at = eff.at;
        const dc = this.spellcastingOf(ctx.param ?? ctx.classPage);
        if (dc) spec.dc = dc;
        // Dieselbe Wirkung auf höherer Stufe (Göttlicher Funke 1W8 → 2W8 …) ersetzt die frühere.
        const i = a.values.findIndex((v) => v.kind === 'damage' && v.spec.page === spec.page && v.spec.block === spec.block && v.spec.label === spec.label);
        const old = a.values[i];
        if (old?.kind === 'damage') {
          if (old.from <= at) a.values[i] = { kind: 'damage', from: at, spec };
        } else a.values.push({ kind: 'damage', from: at, spec });
        return;
      }
      case 'form': {
        const beast = beastById(ctx.run?.picked);
        if (beast) a.form = { page: card.page, beast };
        return;
      }
      case 'saveDc': {
        const chosen = eff.abilityChoice ? this.chosenAbility(card.page, eff.abilityChoice, ctx) : null;
        const spell = !chosen && eff.ability === 'spell';
        const ability = chosen ?? (spell ? this.spellcastingOf(ctx.param ?? ctx.classPage) : eff.ability && eff.ability !== 'spell' ? eff.ability : null);
        const v: (typeof a.values)[number] = { kind: 'dc', page: card.page, block: card.block, label: 'Rettungswurf-SG', ability, title: card.title };
        if (eff.save) v.save = eff.save;
        if (spell) v.spell = true;
        a.values.push(v);
        return;
      }
      case 'while': {
        const key = `${card.page}|${eff.id}`;
        const old = a.whiles.get(key);
        if (!old || old.at <= at) a.whiles.set(key, { at, eff, ctx, card });
        return;
      }
      case 'oneWeapon':
        a.oneWeapons.push({ eff, classLevel: ctx.level, ...(ctx.run?.pick ? { pick: ctx.run.pick } : {}), ...(ctx.run?.picked ? { picked: ctx.run.picked } : {}), source: card.title });
        return;
      case 'acMin':
        a.acMin = Math.max(a.acMin, eff.value);
        return;
      case 'speedFactor':
        a.speedFactor *= eff.factor;
        return;
      case 'hpMax':
        a.hpExtra += eff.amount * (eff.perGrade ? Math.max(1, ctx.level - (ctx.run?.spellLevel ?? ctx.level) + 1) : 1);
        return;
      case 'attackMode': {
        const mode: AttackModeMod = { way: eff.way, with: eff.with, source: card.title };
        if (eff.classOnly && ctx.classPage) mode.sources = [ctx.classPage, ...(this.view.subclasses[ctx.classPage] ? [this.view.subclasses[ctx.classPage]!] : [])];
        a.attackModes.push(mode);
        return;
      }
      case 'rollDie': {
        const mod: RollDieMod = { on: [...eff.on], dice: eff.dice, source: card.title };
        if (eff.ids?.length) mod.ids = [...eff.ids];
        if (eff.minus) mod.minus = true;
        a.rollDice.push(mod);
        return;
      }
      case 'condition':
        for (const key of eff.conditions) a.runConditions.push({ key, source: card.title });
        return;
      case 'd20Reroll':
        a.fight.reroll ??= card.title;
        return;
      case 'offhandMod':
        a.fight.offhandMod ??= card.title;
        return;
      case 'usesRefill':
        a.fight.refills.push({ uses: this.useOf(card.page, eff.uses, ctx).key, target: this.useOf(card.page, eff.target, ctx).key, ...(eff.initiative ? { initiative: true as const } : {}) });
        return;
      case 'spellDie':
        if (eff.spell) a.fight.spellDice[eff.spell] = eff.dice;
        return;
      case 'zeroHp': {
        const own = this.useOf(card.page, eff.uses, ctx);
        const row: (typeof a.fight.zeroHp)[number] = { page: card.page, title: card.title, usesId: own.key, id: own.id, hp: typeof eff.hp === 'number' ? eff.hp : eff.hp.classLevel * Math.max(1, ctx.level) };
        if (eff.save) row.save = { ...eff.save };
        if (eff.running) row.running = eff.running;
        const same = a.fight.zeroHp.findIndex((x) => x.usesId === row.usesId && x.page === row.page);
        if (same >= 0) a.fight.zeroHp[same] = row;
        else a.fight.zeroHp.push(row);
        return;
      }
      case 'spellDuration':
        return; // liest running.spellMinutes von der Zauberseite
      case 'concentrationKeep':
        if (eff.spell) a.concentrationKeep[eff.spell] = card.title;
        return;
      case 'note':
        // „Zauberliste: Druide, Kleriker oder Magier“ erübrigt sich, wenn die Gewährung die Liste schon nennt (param).
        if (ctx.param && /^Zauberliste:/i.test(eff.text.trim())) return;
        if (eff.text.trim() !== '') {
          card.notes.push(eff.text.trim());
          a.hints.push(`${card.title}: ${eff.text.trim()}`);
        }
        return;
    }
  }

  /** Würfel und fester Betrag aus fester Angabe bzw. Spalte („3W6“, „+2“; mit `die` ist die Zahl eine Anzahl Würfel). */
  diceFrom(dice: string | undefined, column: string | undefined, die: number | undefined, card: GrantedFeature, ctx: Ctx): { dice: string; flat: number } {
    if (!column) return { dice: dice ?? '', flat: 0 };
    const cell = columnCell(this.rules, [card.page, ctx.source, ctx.classPage], column, ctx.level);
    const m = cell ? /(\d{0,2})\s*[WwDd]\s*(\d{1,3})/.exec(cell.text) : null;
    if (m) return { dice: `${m[1] ? Number(m[1]) : 1}W${Number(m[2])}`, flat: 0 };
    const n = cell ? Number(cell.text.replace(/^\+/, '')) : NaN;
    if (cell && cell.text !== '' && Number.isInteger(n)) return die ? { dice: n > 0 ? `${n}W${die}` : '', flat: 0 } : { dice: '', flat: n };
    if (!cell) this.acc.hints.push(`${card.title}: Spalte „${column}“ fehlt im Stufen-Block – Würfel selbst nachsehen.`);
    return { dice: dice ?? '', flat: 0 };
  }

  /** Schadensart aus einer Wahl derselben Seite: die, gegen die das Gewählte resistent macht (Drakonische Abstammung). */
  chosenDamage(page: string, choiceId: string, ctx: Ctx): DamageType[] {
    const picked = this.chosen(page, choiceId, ctx);
    const out = new Set<DamageType>();
    for (const b of this.rules.page(page)?.rules ?? []) {
      if (!('choices' in b.rule)) continue;
      for (const c of b.rule.choices) {
        if (c.id !== choiceId || c.from.from !== 'list') continue;
        for (const o of c.from.options) if (picked.includes(o.id)) for (const x of o.effects) if (x.t === 'resist' && !x.vulnerable) for (const d of x.damage) out.add(d);
      }
    }
    return [...out];
  }

  /** Alles, was die Figur in einer Wahl derselben Seite gewählt hat (über alle Stufen, auf denen sie fiel). */
  chosen(page: string, choiceId: string, ctx: Ctx): string[] {
    const out = new Set<string>();
    for (let l = 1; l <= Math.max(20, ctx.first); l++) if (l <= Math.max(ctx.level, ctx.first)) for (const x of this.view.choices[B.choice(page, choiceId, l, ctx.inst)] ?? []) out.add(x);
    return [...out];
  }

  /**
   * „Läuft gerade“: alles, was die Merkmale laufen lassen können, und jeder eingeschaltete Zauber; was der Figur gilt,
   * wirkt jetzt wie jede andere Regelwirkung. Bei Zaubern zählt `level` der inneren Wirkungen den Grad des Platzes.
   */
  runs(): RunState[] {
    const conc = concentratingOn(this.e);
    const out: RunState[] = [];
    const apply = (r: RunState, w: Extract<Effect, { t: 'while' }>, ctx: Ctx, at: number): void => {
      if (w.pick?.what === 'form') {
        const pick = w.pick;
        // Bekannte Gestalten: gewählt auf allen Stufen, auch in den Fortsetzungen der Wahl; `all` = alles, was zur Wahl steht.
        const lists = this.rules.page(r.page)?.rules.flatMap((b) => b.rule.choices.filter((c) => c.id === pick.choice || c.id.startsWith(`${pick.choice}-`))) ?? [];
        const known = new Set(lists.flatMap((c) => this.chosen(r.page, c.id, ctx)));
        const options = new Map(lists.flatMap((c) => (c.from.from === 'list' ? c.from.options.filter((o) => (o.minLevel ?? 0) <= ctx.level || known.has(o.id)).map((o) => [o.id, o.label || o.id] as const) : [])));
        r.forms = [...options].map(([id, label]) => ({ id, label, known: known.has(id) }));
        if (pick.temp) r.formTemp = pick.temp * Math.max(1, ctx.level);
      }
      out.push(r);
      if (!runActive(r, conc)) return;
      const run: Ctx['run'] = { ...(w.pick ? { pick: w.pick } : {}), ...(r.entry?.pick ? { picked: r.entry.pick } : {}), ...(ctx.run?.spellLevel !== undefined ? { spellLevel: ctx.run.spellLevel } : {}) };
      // Zeichen des Jägers mit 1W10 (Feindestöter): derselbe Zusatzschaden, anderer Würfel.
      const die = r.spell ? this.acc.fight.spellDice[r.page] : undefined;
      const list = pickedEffects(w, r.entry?.pick).map((x) => (die && x.t === 'extraDamage' && x.dice ? { ...x, dice: die } : x));
      this.effects(list, { ...ctx, run }, at, this.card(r.page, r.block, r.title, ctx, at));
    };
    const with_: { at: number; eff: Extract<Effect, { t: 'while' }>; ctx: Ctx; card: GrantedFeature }[] = [];
    for (const x of [...this.acc.whiles.values()]) {
      const { at, eff, ctx, card } = x;
      if (eff.during) {
        with_.push(x);
        continue;
      }
      const path = RUN.path(card.page, eff.id);
      if (!isCharPath(path)) continue;
      apply(featureRun(eff, { page: card.page, block: card.block, title: card.title }, readRun(this.e[path]?.v)), eff, ctx, at);
    }
    for (const path of Object.keys(this.e).sort()) {
      const at = parseRunPath(path);
      const entry = at ? readRun(this.e[path]?.v) : null;
      const page = at && entry ? this.rules.page(at.page) : undefined;
      if (!at || !page?.spell) continue;
      const found = spellWhiles(page).find((x) => x.w.id === at.id);
      if (!found) continue;
      const level = Math.max(1, page.spell.level, entry?.grade ?? 0);
      apply(spellRun({ ...page, spell: page.spell }, found.block, found.w, entry), found.w, { source: page.id, step: 'base', level, first: 1, classPage: null, chain: [page.id], run: { spellLevel: page.spell.level } }, 1);
    }
    // Was mitläuft, hat keinen eigenen Eintrag und keine eigene Zeile.
    for (const { at, eff, ctx, card } of with_) if (out.some((r) => r.page === eff.during && runActive(r, conc))) this.effects(pickedEffects(eff, undefined), { ...ctx, run: {} }, at, card);
    return out;
  }

  /** Ordnet „ohne Zauberplatz wirken“ den gesammelten Zaubern derselben Quelle zu (Wirkung 'spellCast'). */
  applyCasts(): void {
    const a = this.acc;
    for (const { eff, ctx, page } of a.casts) {
      const picks = eff.choice ? this.chosen(page, eff.choice, ctx) : [];
      const cast: FreeCast = {};
      if (!eff.uses) cast.atWill = true;
      else if (eff.cost !== undefined && eff.cost !== 1) cast.cost = eff.cost;
      if (eff.grade) cast.grade = eff.grade;
      if (eff.note) cast.note = eff.note;
      if (eff.max) cast.max = true;
      // Alle stets vorbereiteten Zauber der Quelle (Zirkelzauber) ab dem 1. Grad, ohne die mit eigener Nutzung.
      const mine = (sp: (typeof a.spells)[number]): boolean => eff.all === true && sp.always === true && sp.usesId === undefined && (this.rules.page(sp.page)?.spell?.level ?? 0) >= 1;
      const done = new Set<string>();
      const more: typeof a.spells = [];
      const spells = a.spells.map((sp) => {
        if (sp.source !== ctx.source || !(mine(sp) || sp.page === eff.spell || (picks.includes(sp.page) && sp.path?.includes(`/${eff.choice}`)))) return sp;
        const key = `${sp.page}|${sp.path ?? ''}|${sp.usesId ?? ''}`;
        // Derselbe Zauber mit einem anderen Preis bzw. Grad (Zauberstab: 2 Ladungen, 4. Grad) ist eine weitere Möglichkeit.
        const twice = sp.cast !== undefined;
        const usesId = eff.uses ? this.useOf(page, eff.uses, ctx).key : undefined;
        const { usesId: _was, ...rest } = sp;
        void _was;
        const out = { ...rest, cast, ...(usesId ? { usesId } : {}) };
        if (!twice) return out;
        const same = done.has(key) || !usesId || sp.usesId !== usesId || a.spells.some((x) => x.page === sp.page && x.source === sp.source && x.path === sp.path && x.usesId === usesId && x.cast?.cost === cast.cost && x.cast?.grade === cast.grade);
        done.add(key);
        if (!same) more.push(out);
        return sp;
      });
      a.spells = [...spells, ...more];
    }
    a.casts = [];
  }

  /** Temporäre TP bzw. Heilung mit Klassen- und Charakterstufe, Spalte und Attributs-Wahl gerechnet (GainResolved). */
  gainOf(eff: Extract<Effect, { t: 'tempHp' | 'healFrom' }>, page: string, ctx: Ctx): GainResolved {
    const out: GainResolved = { temp: eff.t === 'tempHp', dice: '', flat: 0, abilities: [], pb: 0, min: eff.min ?? 0, cost: eff.cost ?? 1, hitDie: eff.t === 'healFrom' && eff.hitDie === true };
    if (eff.half && !out.temp) out.half = true;
    if (eff.t === 'healFrom' && eff.others) out.others = true;
    const dice: string[] = eff.dice ? [eff.dice] : [];
    const missing: string[] = [];
    if (eff.column) {
      const cell = columnCell(this.rules, [page, ctx.source, ctx.classPage], eff.column, ctx.level);
      const m = cell ? /(\d{0,2})\s*[WwDd]\s*(\d{1,3})/.exec(cell.text) : null;
      if (m) dice.push(`${(m[1] ? Number(m[1]) : 1) * (eff.rolls ?? 1)}W${Number(m[2])}`);
      else missing.push(cell ? `Würfel aus Spalte „${cell.name}“ nicht lesbar – selbst würfeln.` : `Spalte „${eff.column}“ fehlt im Stufen-Block – Würfel selbst nachsehen.`);
    }
    out.dice = dice.join('+');
    for (const t of eff.bonus ?? []) {
      if (typeof t === 'number') out.flat += t;
      else if ('ability' in t) out.abilities.push(t.ability);
      else if ('abilityChoice' in t) {
        const k = this.chosenAbility(page, t.abilityChoice, ctx);
        if (k) out.abilities.push(k);
        else missing.push(`Attribut aus Wahl „${t.abilityChoice}“ noch nicht gewählt.`);
      } else if ('classLevel' in t) out.flat += t.classLevel * Math.max(0, ctx.level);
      else if ('characterLevel' in t) out.flat += t.characterLevel * this.baseLevel;
      else out.pb += 1;
    }
    if (missing.length) out.missing = missing.join(' ');
    return out;
  }

  /**
   * Attribut aus einer Attributs-Wahl derselben Seite (`abilityChoice`, Talente: „das durch dieses Talent erhöhte
   * Attribut“): die erste gewählte Möglichkeit auf der ersten Stufe der Quelle; null = noch nicht gewählt.
   */
  chosenAbility(page: string, choiceId: string, ctx: Ctx): AbilityKey | null {
    const picked = this.view.choices[B.choice(page, choiceId, ctx.first, ctx.inst)] ?? [];
    const k = picked.find((x) => (ABILITY_KEYS as readonly string[]).includes(x));
    return k ? (k as AbilityKey) : null;
  }

  // ------------------------------------------------ Wahlen

  /** Stufen, auf denen eine Wahl fällt, mit Anzahl. */
  choiceLevels(c: Choice, base: readonly number[], ctx: Ctx, blockPage: string): { level: number; count: number }[] {
    const levels = [...new Set((c.at ?? base).map((l) => Math.max(l, ctx.first)))].filter((l) => l <= ctx.level).sort((x, y) => x - y);
    const count = c.count;
    if (typeof count === 'number') return levels.map((level) => ({ level, count }));
    if ('pb' in count) {
      // So viele wie der Übungsbonus: auf der ersten Stufe der Wahl alle, danach je Erhöhung (Charakterstufe 5, 9 …) eine.
      const first = levels[0];
      if (first === undefined) return [];
      const pbAt = (l: number) => 2 + Math.floor((Math.max(1, l) - 1) / 4);
      const out = [{ level: first, count: pbAt(first) }];
      for (const l of [5, 9, 13, 17]) if (l > first && l <= this.baseLevel) out.push({ level: l, count: 1 });
      return out;
    }
    const column = count.column;
    const table = [blockPage, ctx.source, ctx.classPage]
      .map((id) => (id ? this.rules.page(id)?.levels ?? null : null))
      .find((l): l is Levels => l !== null && l.columns.some((col) => col.id === column));
    if (!table) {
      this.acc.hints.push(`Wahl „${c.label || c.id}“: Spalte des Stufen-Blocks fehlt – Anzahl selbst eintragen.`);
      return [];
    }
    const out: { level: number; count: number }[] = [];
    let prev = 0;
    for (let l = 1; l <= ctx.level; l++) {
      const cell = levelCell(table, l, column);
      const n = typeof cell === 'number' ? cell : typeof cell === 'string' && /^\s*\d+/.test(cell) ? parseInt(cell, 10) : prev;
      const inc = n - prev;
      prev = n;
      if (l >= ctx.first && inc > 0) out.push({ level: l, count: inc });
    }
    return out;
  }

  choices(list: readonly Choice[], blockPage: string, block: string | null, ctx: Ctx, base: readonly number[], card: GrantedFeature): void {
    for (const c of list) {
      if (ctx.item) {
        // Wahl am Exemplar eines Gegenstands: einmal, gespeichert am Gegenstand (fällt mit ihm weg).
        const path = P.itemPick(ctx.item, c.id);
        if (!isCharPath(path)) continue;
        const raw = this.e[path]?.v;
        const picked = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x !== '') : [];
        const count = typeof c.count === 'number' ? c.count : 1;
        this.acc.itemPending.push({ path, source: ctx.source, block, card: card.page, step: ctx.step, choice: c, level: 1, count, picked, ctx, item: ctx.item });
        card.choices.push(path);
        this.picks(c, picked, ctx, blockPage, block, 1, card, path);
        continue;
      }
      for (const { level, count } of this.choiceLevels(c, base, ctx, blockPage)) {
        const path = B.choice(blockPage, c.id, level, ctx.inst);
        if (!isCharPath(path)) {
          this.acc.hints.push(`Wahl „${c.label || c.id}“: Kennung der Seite zu lang – bitte die Seite umbenennen.`);
          continue;
        }
        const picked = this.view.choices[path] ?? [];
        this.acc.pending.push({ path, source: ctx.source, block, card: card.page, step: ctx.step, choice: c, level, count, picked, ctx });
        card.choices.push(path);
        this.picks(c, picked, ctx, blockPage, block, level, card, path);
      }
    }
  }

  /** Was die Gewählten bewirken. Was nicht mehr zur Wahl gehört (Regel geändert), wirkt nicht und wird ein Hinweis. */
  picks(c: Choice, all: readonly string[], ctx: Ctx, blockPage: string, block: string | null, level: number, card: GrantedFeature, path: string): void {
    const a = this.acc;
    const src: ProfSource = { title: card.title, path };
    const from = c.from;
    const stale = stalePicks(c, all);
    if (stale.length) a.hints.push(`${card.title}: ${stale.map((k) => pickLabel(c, k)).join(', ')} gehört nicht mehr zur Wahl „${c.label || c.id}“ – bitte neu wählen.`);
    const picked = stale.length ? all.filter((k) => !stale.includes(k)) : all;
    switch (from.from) {
      case 'list': {
        const all = choicePicksOf(this.view.choices, path);
        for (const id of new Set(picked)) {
          const opt = from.options.find((o) => o.id === id);
          if (!opt) continue;
          // Voraussetzung nicht erfüllt: nur ein Hinweis, die Wirkungen gelten weiter (Hausregel bleibt möglich).
          const miss = prereqMissing(opt, from.options, ctx.level, all);
          if (miss) a.hints.push(`${c.label || card.title}: „${opt.label || opt.id}“ – ${miss}.`);
          this.effects(opt.effects, ctx, level, card);
          if (opt.page) this.grant(opt.page, ctx, level, undefined, `${path}|${id}`);
          if (opt.choices?.length) this.choices(opt.choices, blockPage, block, ctx, [level], card);
        }
        return;
      }
      case 'skills':
        for (const k of new Set(picked)) {
          // Übung oder Expertise: erst in Schritt 7 entschieden, wenn alle anderen Übungen feststehen.
          if (from.profOrExpertise) a.profOrExp.push({ skill: k, src });
          else if (from.expertise) a.expertise.set(k, [...(a.expertise.get(k) ?? []), src]);
          else a.prof('skill', k, src);
        }
        return;
      case 'abilities': {
        const maxPer = from.maxPer ?? 1;
        const seen = new Map<AbilityKey, number>();
        for (const k of picked) {
          if (!(ABILITY_KEYS as readonly string[]).includes(k)) continue;
          const ab = k as AbilityKey;
          seen.set(ab, (seen.get(ab) ?? 0) + 1);
          a.bonus[ab].push({ source: ctx.source, title: card.title, amount: from.amount });
          if (from.max !== undefined) a.cap[ab] = Math.max(a.cap[ab] ?? ABILITY_CAP, from.max);
          if (from.saveProf && (seen.get(ab) ?? 0) === 1) a.prof('save', ab, src);
        }
        for (const [k, n] of seen) if (n > maxPer) a.hints.push(`${card.title}: ${abilityLabel(k)} ${n}-mal gewählt (höchstens ${maxPer}).`);
        return;
      }
      case 'languages':
        for (const k of new Set(picked)) a.prof('language', k, src);
        return;
      case 'tools':
        for (const k of new Set(picked)) a.prof('tool', k, src);
        return;
      case 'weapons':
        // 5E 2024: Waffenmeisterschaft setzt Übung voraus, gibt sie aber nicht.
        for (const k of new Set(picked)) {
          if (from.mastery) a.masteries.push(k);
          else a.prof('weapon', k, src);
        }
        return;
      case 'pages': {
        const n = new Map<string, number>();
        for (const id of picked) {
          const k = n.get(id) ?? 0;
          n.set(id, k + 1);
          this.grant(id, ctx, level, undefined, `${path}|${id}|${k}`);
        }
        return;
      }
      case 'spells': {
        // Zauberbuch (Wahl `spellbook`, Magier): nur aufgeschrieben, vorbereitet wird aus dem Buch. Rituale darin lassen
        // sich auch unvorbereitet als Ritual wirken.
        if (c.id === SPELLBOOK_CHOICE || /^spellbook-\d+$/.test(c.id)) {
          for (const id of new Set(picked)) if (this.rules.page(id)?.spell?.ritual) a.bookRituals.push({ page: id, ability: this.spellcastingOf(ctx.classPage), source: ctx.source });
          return;
        }
        if (from.owned) return; // nur benannt, nichts gewährt
        const chosen = from.abilityChoice ? this.chosenAbility(blockPage, from.abilityChoice, ctx) : null;
        const ability = from.ability ?? chosen ?? this.spellcastingOf(from.anyClass ? null : ((from.always ? ctx.classPage : null) ?? from.classPage ?? ctx.param ?? ctx.classPage));
        for (const id of new Set(picked)) {
          const sp: Derived['spells'][number] = { page: id, mode: from.mode, ability, source: ctx.source, path };
          if (from.always || (from.mode === 'prepared' && (from.anyClass || from.abilityChoice))) sp.always = true;
          if (from.uses) sp.usesId = this.useOf(card.page, from.uses, ctx).key;
          a.spells.push(sp);
        }
        return;
      }
    }
  }

  // ------------------------------------------------ Quellen und Fähigkeiten

  card(page: string, block: string | null, title: string, ctx: Ctx, level: number): GrantedFeature {
    const c: GrantedFeature = { page, block, title, source: ctx.source, step: ctx.step, level, choices: [], notes: [], classPage: ctx.classPage };
    if (ctx.inst) c.inst = ctx.inst;
    return c;
  }

  /** Eine Fähigkeit (Baustein `feature`) auf ihrer Seite: gewährt, wenn ihre erste Stufe erreicht ist, sonst „später“. */
  feature(page: RulesPage, blockId: string, rule: FeatureRule, cardBlock: string | null, title: string, ctx: Ctx, from: number): void {
    const levels = [...new Set((rule.levels.length ? rule.levels : [1]).map((l) => Math.max(l, from)))].sort((x, y) => x - y);
    const got = levels[0] ?? from;
    const fc = this.card(page.id, cardBlock, title, ctx, got);
    if (got > ctx.level) {
      if (ctx.classPage) this.acc.upcoming.push(fc);
      return;
    }
    this.effects(rule.effects, ctx, got, fc);
    this.choices(rule.choices, page.id, blockId, ctx, levels, fc);
    this.acc.features.push(fc);
  }

  /** Fähigkeits-Bausteine einer Quelle: auf der Seite selbst und auf Unterseiten (nicht in Zweige mit eigenem Kopf). */
  featureBlocks(src: RulesPage): { page: RulesPage; id: string; rule: FeatureRule; title: string; cardBlock: string | null }[] {
    const out: { page: RulesPage; id: string; rule: FeatureRule; title: string; cardBlock: string | null }[] = [];
    const own = (p: RulesPage, embedded: boolean) => {
      let i = 0;
      for (const r of p.rules) {
        if (r.rule.variant !== 'feature') continue;
        const inline = embedded || i > 0;
        const title = inline ? r.title || r.rule.choices[0]?.label || p.title : p.title;
        out.push({ page: p, id: r.id, rule: r.rule, title, cardBlock: inline ? r.id : null });
        i++;
      }
    };
    own(src, true);
    const seen = new Set<string>([src.id]);
    const walk = (id: string) => {
      for (const child of this.rules.children(id)) {
        if (seen.has(child.id) || headRule(child)) continue;
        seen.add(child.id);
        own(child, false);
        walk(child.id);
      }
    };
    walk(src.id);
    return out;
  }

  /** Eine Quelle mit Kopf-Baustein: Wirkungen, Wahlen, Fähigkeiten, Stufen-Block. */
  source(p: RulesPage, head: { id: string; rule: RuleBlock }, ctx: Ctx, opts: { firstClass?: boolean } = {}): GrantedFeature {
    const rule = head.rule;
    const card = this.card(p.id, null, p.title, ctx, ctx.first);
    const at = this.acc.features.length;
    if (rule.variant === 'class' && opts.firstClass === false) {
      // Klassenkombination (5E 2024): eine weitere Klasse gibt keine Übungen und Wahlen ihres Kopfes (Rettungswürfe,
      // Fertigkeiten, Rüstung …), sondern nur, was „Bei Klassenkombination“ nennt – auf ihrer Klassenstufe 1.
      const mc = rule.multiclass;
      if (!mc) this.acc.hints.push(`${p.title}: Übungen bei Klassenkombination fehlen im Regelbaustein – bitte selbst eintragen.`);
      // Hinweise des Kopfes (Waffen, Werkzeuge, Startausrüstung …) gehören zu diesen Übungen und fallen mit ihnen weg.
      this.effects([...rule.effects.filter((x) => x.t !== 'prof' && x.t !== 'note'), ...(mc?.effects ?? [])], ctx, ctx.first, card);
      this.choices(mc?.choices ?? [], p.id, head.id, ctx, [ctx.first], card);
    } else {
      this.effects(rule.effects, ctx, ctx.first, card);
      this.choices(rule.choices, p.id, head.id, ctx, [ctx.first], card);
    }
    // Karte der Quelle selbst (vor dem, was sie gewährt) nur, wenn sie etwas zeigt – Talent und Unterklasse immer.
    if (rule.variant === 'feat' || rule.variant === 'subclass' || card.choices.length || card.notes.length) this.acc.features.splice(at, 0, card);

    const covered = new Set<string>([p.id]);
    for (const f of this.featureBlocks(p)) {
      covered.add(f.page.id);
      this.feature(f.page, f.id, f.rule, f.cardBlock, f.title, ctx, ctx.first);
    }
    // Stufen-Block: Seiten aus Verweis-Spalten ohne eigenen Baustein werden Textkarten ihrer Stufe.
    if (p.levels && (rule.variant === 'class' || rule.variant === 'subclass')) {
      const rows = [...p.levels.rows].sort((x, y) => x.level - y.level);
      for (const col of p.levels.columns) {
        if (col.type !== 'refs') continue;
        for (const row of rows) {
          for (const link of cellLinks(row.cells[col.id])) {
            if (covered.has(link.id)) continue;
            covered.add(link.id);
            const target = this.rules.page(link.id);
            if (target && headRule(target)) continue; // Unterklasse, Talent … gehen eigene Wege
            const level = Math.max(row.level, ctx.first);
            // Zauber in einer Verweis-Spalte (Domänen-, Schwur-, Schutzherrenzauber): ab dieser Stufe stets vorbereitet.
            if (target?.spell) {
              if (level <= ctx.level) this.acc.spells.push({ page: target.id, mode: 'prepared', ability: this.spellcastingOf(ctx.classPage), source: ctx.source, always: true });
              continue;
            }
            const blocks = target ? target.rules.filter((r) => r.rule.variant === 'feature') : [];
            if (target && blocks.length) {
              blocks.forEach((b, i) => {
                if (b.rule.variant === 'feature') this.feature(target, b.id, b.rule, i > 0 ? b.id : null, i > 0 ? b.title || target.title : target.title, ctx, level);
              });
              continue;
            }
            const fc = this.card(link.id, null, target?.title ?? (link.label || link.id), ctx, level);
            if (level > ctx.level) this.acc.upcoming.push(fc);
            else this.acc.features.push(fc);
          }
        }
      }
    }
    return card;
  }

  /**
   * Eine Seite gewähren (Talent, Fähigkeit, gewählte Seite): ihre Bausteine gelten mit. `origin` beschreibt, wer sie
   * gewährt (Wahl und Stelle, Quelle und Parameter) – daraus wird das Mal (eigene Wahlen je Mal, B.choice).
   */
  grant(id: string, ctx: Ctx, at: number, param: string | undefined, origin: string): void {
    if (ctx.chain.includes(id) || ctx.chain.length > MAX_DEPTH) return;
    const p = this.rules.page(id);
    if (!p) {
      this.missingPage(id, 'Seite');
      return;
    }
    const head = headRule(p);
    const next: Ctx = { ...ctx, chain: [...ctx.chain, id], first: Math.max(at, 1), inst: instanceTag(`${ctx.source}|${origin}`) };
    if (param) next.param = param;
    if (head) {
      if (head.rule.variant === 'feat') {
        const n = (this.acc.feats.get(id) ?? 0) + 1;
        this.acc.feats.set(id, n);
        if (n > 1 && !head.rule.repeatable) this.acc.hints.push(`Talent „${p.title}“ ist mehrfach gewählt, aber nicht wiederholbar.`);
        if (head.rule.minLevel !== undefined && this.charLevel < head.rule.minLevel) this.acc.hints.push(`Talent „${p.title}“: Voraussetzung ${head.rule.prerequisite || `min. ${head.rule.minLevel}. Stufe`}.`);
      }
      this.source(p, head, { ...next, source: id });
      return;
    }
    const blocks = p.rules.filter((r) => r.rule.variant === 'feature');
    if (!blocks.length) {
      this.acc.features.push(this.card(id, null, p.title, next, next.first));
      return;
    }
    blocks.forEach((b, i) => {
      if (b.rule.variant === 'feature') this.feature(p, b.id, b.rule, i > 0 ? b.id : null, i > 0 ? b.title || p.title : p.title, next, next.first);
    });
  }

  // ------------------------------------------------ Gegenstände

  /**
   * Gegenstände des Inventars mit Baustein 'item': wirkt der Gegenstand (im Besitz / angelegt / angelegt und
   * eingestimmt), gelten seine Wirkungen und Wahlen wie die jeder Quelle; sonst werden nur seine Wahlen gezeigt. Nichts
   * sperrt: mehr als drei eingestimmte wirken alle (Hinweis im Inventar).
   */
  items(): Omit<DerivedItem, 'choices'>[] {
    const out: Omit<DerivedItem, 'choices'>[] = [];
    const seen = new Set<string>();
    /** Seiten (bei reinen Spielarten samt gewählter Art), von denen schon ein Exemplar wirkt: gleichnamige Wirkungen gelten nicht doppelt (D&D 2024). */
    const working = new Map<string, string>();
    for (const it of wornInventory(this.e)) {
      const p = it.ref ? this.rules.page(it.ref) : undefined;
      const head = headRule(p);
      if (!p || !head || head.rule.variant !== 'item') {
        const own = this.handmade(it, p);
        if (own) out.push(own);
        continue;
      }
      const rule = head.rule;
      const category = p.item?.category ?? '';
      const ammo = isAmmo(category, p.id);
      // Waffenbonus ohne Grundwaffe (Zepter, eigener Stab): die Grundwaffe ist zu wählen, sonst gäbe es keinen Angriff.
      const open = rule.base === null && !p.item?.weapon && [...rule.effects, ...rule.choices.flatMap((c) => (c.from.from === 'list' ? c.from.options.flatMap((o) => o.effects) : []))].some((x) => x.t === 'itemWeapon');
      const baseKind = ammo ? null : rule.base && 'pick' in rule.base ? rule.base.pick : open ? 'weapon' : null;
      let base = ammo || (rule.base === null && !open) ? null : rule.base && 'page' in rule.base ? rule.base.page : it.base ?? null;
      const missing = base !== null && !this.rules.page(base);
      const missingBase = base;
      if (missing) base = null;
      // Nennt die Kategorie bestimmte Stücke („Plattenpanzer oder Ritterrüstung“), gilt bis zur Wahl das passende.
      const assumed = baseKind && !base && !missing ? assumedBase(this.rules, baseKind, category, it.name.trim() || p.title) : null;
      if (assumed) base = assumed;
      const title = itemShownName(it.name, p.title, base && !assumed ? this.rules.page(base)?.title ?? null : null, pickedBonus(it.picks));
      const attunedOk = rule.needs !== 'attuned' || it.attuned;
      const active = rule.needs === 'carried' || (it.equipped && attunedOk);
      const ctx: Ctx = { source: p.id, step: 'equipment', level: this.baseLevel, first: 1, classPage: null, chain: [p.id], item: it.id, itemFirst: !seen.has(p.id) };
      seen.add(p.id);
      const card = this.card(p.id, head.id, title, ctx, 1);
      const real = this.acc;
      // Zweites wirkendes Exemplar derselben Seite: seine Wirkungen gelten nicht doppelt – nur, was je Exemplar zählt
      // (Ladungen, Zauber und Aktionen damit, Waffenbonus, Wahlen), wird übernommen; ein Hinweis, nichts wird abgelegt.
      const picked = rule.choices.flatMap((c) => (c.from.from === 'list' ? c.from.options.filter((o) => (it.picks?.[c.id] ?? []).includes(o.id)).flatMap((o) => o.effects) : []));
      // Zwei Spielarten derselben Seite (Ioun-Steine der Stärke und des Schutzes) sind verschiedene Gegenstände.
      const same = rule.effects.length ? p.id : `${p.id}|${JSON.stringify(rule.choices.flatMap((c) => (c.id === 'bonus' ? [] : it.picks?.[c.id] ?? [])))}`;
      const twin = active ? working.get(same) : undefined;
      if (active && twin === undefined) working.set(same, title);
      const scratch = active && twin === undefined ? real : new Acc();
      let double = false;
      this.acc = scratch;
      try {
        this.effects(rule.effects, ctx, 1, card);
        this.choices(rule.choices, p.id, head.id, ctx, [1], card);
        this.applyCasts();
      } finally {
        this.acc = real;
      }
      if (twin !== undefined) {
        real.itemPending.push(...scratch.itemPending);
        for (const [k, u] of scratch.uses) real.uses.set(k, u);
        real.spells.push(...scratch.spells);
        real.actions.push(...scratch.actions);
        const w = scratch.itemWeapon.get(it.id);
        if (w) real.itemWeapon.set(it.id, w);
        const t = scratch.itemTraits.get(it.id);
        if (t) real.itemTraits.set(it.id, t);
        for (const [k, x] of scratch.extraDamage) if (x.spec.item) real.extraDamage.set(k, x);
        if ([...rule.effects, ...picked].some((x) => x.t !== 'uses' && x.t !== 'spell' && x.t !== 'action' && x.t !== 'spellCast' && x.t !== 'spellDc' && x.t !== 'healFrom' && x.t !== 'itemWeapon' && x.t !== 'weaponTraits' && !(x.t === 'extraDamage' && x.on === 'item') && x.t !== 'note')) {
          double = true;
          real.hints.push(`${title}: weiteres Exemplar von ${twin} – seine Wirkungen gelten nicht doppelt (gleichnamige Wirkungen zählen nur einmal).`);
        }
      } else if (!active) {
        real.itemPending.push(...scratch.itemPending);
        // Eine nicht angelegte Waffe zeigt ihren Angriff trotzdem („nicht angelegt“) – mit ihrem Bonus.
        const w = scratch.itemWeapon.get(it.id);
        if (w && attunedOk) real.itemWeapon.set(it.id, w);
        const t = scratch.itemTraits.get(it.id);
        if (t && attunedOk) real.itemTraits.set(it.id, t);
        if (attunedOk) for (const [k, x] of scratch.extraDamage) if (x.spec.item && !x.spec.note) real.extraDamage.set(k, x);
        for (const [k, u] of scratch.uses) real.idleUses.set(k, u);
      }
      const hints: string[] = [];
      if (missing) hints.push(`Grundgegenstand „${missingBase}“ fehlt im freigegebenen Regelwerk`);
      else if (baseKind && (!base || assumed)) hints.push(`${baseKind === 'weapon' ? 'Grundwaffe wählen' : baseKind === 'shield' ? 'Schild wählen' : 'Grundrüstung wählen'}${assumed ? ` – bis dahin gilt ${this.rules.page(assumed)?.title ?? assumed}` : ''}`);
      if (rule.needs === 'attuned' && it.equipped && !it.attuned) hints.push('angelegt, wirkt erst eingestimmt');
      if (rule.needs !== 'carried' && it.attuned && !it.equipped) hints.push('eingestimmt, aber nicht angelegt – wirkt erst angelegt');
      const hint = hints.length ? hints.join(' · ') : null;
      if (hint && it.equipped) this.acc.hints.push(`${title}: ${hint}.`);
      const titleOf = withNames((id) => this.rules.page(id)?.title ?? null, () => ruleNames(this.rules));
      const all = [...rule.effects, ...picked];
      const summary = all.filter((x) => x.t !== 'note').map((x) => effectText(x, titleOf, all)).join(' · ');
      out.push({ item: it.id, page: p.id, title, needs: rule.needs, active, base, ...(assumed ? { assumed: true as const } : {}), ...(ammo ? { ammo: true as const } : {}), ...(double ? { double: true as const } : {}), baseKind, weapon: this.acc.itemWeapon.get(it.id) ?? null, ...(this.acc.itemTraits.has(it.id) ? { traits: this.acc.itemTraits.get(it.id)! } : {}), summary, hint });
    }
    return out;
  }

  /**
   * Gegenstand ohne Baustein, der als Waffe, Rüstung oder Schild zählt: ein eigener mit Grundgegenstand
   * (`inv/<id>/base`), dazu der eigene Bonus (`inv/<id>/o-bonus`) – auch an einer gewöhnlichen Waffe des Regelwerks.
   */
  private handmade(it: InventoryItem, p: RulesPage | undefined): Omit<DerivedItem, 'choices'> | null {
    const ownStats = p?.item?.weapon !== undefined || p?.item?.armor !== undefined;
    const bonus = pickedBonus(it.picks);
    if (!ownStats && !it.base) return null;
    if (ownStats && bonus === 0) return null;
    const baseId = ownStats ? p!.id : it.base!;
    const b = this.rules.page(baseId);
    const title = it.name.trim() || p?.title || b?.title || '';
    const kind = itemBaseKindOf(b);
    if (!kind) {
      const hint = b ? null : `Grundgegenstand „${baseId}“ fehlt im freigegebenen Regelwerk`;
      if (hint && it.equipped) this.acc.hints.push(`${title}: ${hint}.`);
      return { item: it.id, page: p?.id ?? baseId, title, needs: 'equipped', active: it.equipped, base: null, baseKind: null, weapon: null, summary: '', hint };
    }
    if (kind !== 'weapon' && bonus > 0 && it.equipped) this.acc.acBonus.push({ amount: bonus, armored: false, item: it.id });
    const weapon = kind === 'weapon' && bonus > 0 ? { attack: bonus, damage: bonus } : null;
    const summary = bonus === 0 ? '' : kind === 'weapon' ? `Angriff und Schaden +${bonus}` : `RK +${bonus}`;
    return { item: it.id, page: p?.id ?? baseId, title, needs: 'equipped', active: it.equipped, base: baseId, baseKind: kind, weapon, summary, hint: null };
  }

  // ------------------------------------------------ Eingebaute Wahlen

  builtin(path: string, choice: Choice, ctx: Ctx, level: number, count: number, card: string, picked: string[]): void {
    this.acc.pending.push({ path, source: ctx.source, block: null, card, step: ctx.step, choice, level, count, picked, ctx });
  }

  equipment(source: string, options: readonly EquipOption[], ctx: Ctx): Derived['equipment'][number] | null {
    if (!options.length) return null;
    const last = options[options.length - 1]!;
    const opts = options.map((o) => ({ id: o.id, label: equipLabel(o, (id) => this.rules.page(id)?.title), gold: o.gold }));
    if (last.items.length) opts.push({ id: 'gold', label: `Nur Gold: ${formatNumber(last.gold)} GM`, gold: last.gold });
    const pick = this.view.equip[source] ?? null;
    const choice: Choice = { id: 'equipment', label: 'Startausrüstung', count: 1, from: { from: 'list', options: opts.map((o) => ({ id: o.id, label: o.label, effects: [] })) } };
    this.builtin(B.equip(source), choice, { ...ctx, step: 'equipment' }, 1, 1, source, pick ? [pick] : []);
    return { source, pick, options: opts };
  }
}

/** „A: Lederrüstung, Speer, 5 GM“. */
export function equipLabel(o: EquipOption, titleOf: (page: string) => string | undefined = () => undefined): string {
  const nameOf = (it: EquipItem) => it.name.trim() || (it.page ? titleOf(it.page) : undefined) || 'Gegenstand';
  const items = o.items.map((it) => (it.qty > 1 ? `${it.qty} × ${nameOf(it)}` : nameOf(it)));
  if (o.gold > 0 || !items.length) items.push(`${formatNumber(o.gold)} GM`);
  return `${o.id}: ${items.join(', ')}`;
}

/** Gold einer Möglichkeit der Startausrüstung ('gold' = das der letzten). */
function equipGold(options: readonly EquipOption[], pick: EquipPick | null | undefined): number {
  if (!pick) return 0;
  if (pick === 'gold') return options[options.length - 1]?.gold ?? 0;
  return options.find((o) => o.id === pick)?.gold ?? 0;
}

/**
 * Inventar für die Rechnung: was in einem Behälter liegt, ist nicht angelegt, auch wenn das Häkchen noch steht
 * (`stowed`; der Eintrag selbst bleibt, wie er ist).
 */
function wornInventory(e: CharEntries): (InventoryItem & { stowed?: true })[] {
  const inv = viewOf(e).inventory;
  const ids = new Set(inv.map((x) => x.id));
  return inv.map((x) => (x.equipped && x.container !== null && x.container !== x.id && ids.has(x.container) ? { ...x, equipped: false, stowed: true as const } : x));
}

const subclassChoice = (classPage: string): Choice => ({ id: BUILTIN_CHOICES.subclass, label: 'Unterklasse', count: 1, from: { from: 'pages', under: classPage, variant: 'subclass' } });

/**
 * Boni auf einen Attributswert: einer mit eigener Obergrenze („bis höchstens 20“) hebt nur bis dahin – nach allen
 * anderen, die niedrigste Grenze zuerst. Ohne Grundwert (noch nichts gewählt) stehen sie unverändert.
 */
function cappedBonuses(list: readonly { source: string; title: string; amount: number; upTo?: number }[], from: number, known: boolean): { source: string; title: string; amount: number }[] {
  const plain = ({ source, title, amount }: (typeof list)[number]) => ({ source, title, amount });
  if (!known) return list.map(plain);
  let at = list.reduce((s, b) => (b.upTo === undefined ? s + b.amount : s), from);
  const amounts = new Map<(typeof list)[number], number>();
  for (const b of list.filter((x) => x.upTo !== undefined).sort((x, y) => x.upTo! - y.upTo!)) {
    const n = Math.min(b.amount, Math.max(0, b.upTo! - at));
    amounts.set(b, n);
    at += n;
  }
  return list.map((b) => ({ ...plain(b), amount: amounts.get(b) ?? b.amount })).filter((b) => b.amount !== 0);
}

/**
 * Die Ableitung. `rules` = Verzeichnis (App: aus dem Regelpaket; Weltwerk: rulesLookup(buildRulesPackage(...).index.pages)).
 * Unbekannte Seiten (nicht im Paket, gelöscht) ergeben Hinweise, nie Fehler.
 */
export function deriveCharacter(rules: RulesLookup, e: CharEntries): Derived {
  const d = new Deriver(rules, e);
  const { view, acc } = d;
  const level = d.charLevel;
  const equipment: Derived['equipment'] = [];

  // 1. Klassen (Reihenfolge der ersten Stufe; die erste gibt Rettungswürfe und Ausrüstung).
  const classes: DerivedClass[] = [];
  classLevels(view).forEach((cl, i) => {
    const p = rules.page(cl.cls);
    const head = headRule(p);
    if (!p || !head || head.rule.variant !== 'class') {
      d.missingPage(cl.cls, 'Klasse');
      return;
    }
    const rule = head.rule;
    const ctx: Ctx = { source: p.id, step: 'class', level: cl.level, first: 1, classPage: p.id, chain: [p.id] };
    d.source(p, head, ctx, { firstClass: i === 0 });
    let subclass: DerivedClass['subclass'] = null;
    if (cl.level >= rule.subclassLevel) {
      const sub = view.subclasses[p.id];
      d.builtin(B.subclass(p.id), subclassChoice(p.id), ctx, rule.subclassLevel, 1, p.id, sub ? [sub] : []);
      if (sub) {
        const sp = rules.page(sub);
        const sh = headRule(sp);
        if (!sp || !sh) d.missingPage(sub, 'Unterklasse');
        else {
          subclass = { page: sp.id, title: sp.title };
          d.source(sp, sh, { ...ctx, source: sp.id, first: rule.subclassLevel, chain: [p.id, sp.id] });
        }
      }
    }
    if (i === 0) {
      const eq = d.equipment(p.id, rule.equipment, ctx);
      if (eq) equipment.push(eq);
    }
    classes.push({ page: p.id, title: p.title, level: cl.level, hitDie: rule.hitDie, subclass, subclassLevel: rule.subclassLevel, spellcasting: rule.spellcasting });
  });

  // 2. Hintergrund (+2/+1 oder +1/+1/+1 auf seine drei Attribute, Talent, Ausrüstung).
  let background: Derived['background'] = null;
  if (view.background) {
    const p = rules.page(view.background);
    const head = headRule(p);
    if (!p || !head || head.rule.variant !== 'background') d.missingPage(view.background, 'Hintergrund');
    else {
      background = { page: p.id, title: p.title };
      const rule = head.rule;
      const ctx: Ctx = { source: p.id, step: 'background', level: d.baseLevel, first: 1, classPage: null, chain: [p.id] };
      d.source(p, head, ctx);
      if (rule.abilities.length) {
        const choice: Choice = { id: BUILTIN_CHOICES.abilities, label: 'Attributswerte', count: 3, from: { from: 'abilities', only: [...rule.abilities], amount: 1, maxPer: 2 } };
        const path = B.choice(p.id, choice.id, 1);
        const picked = view.choices[path] ?? [];
        d.builtin(path, choice, ctx, 1, 3, p.id, picked);
        d.picks(choice, picked, ctx, p.id, null, 1, d.card(p.id, null, p.title, ctx, 1), path);
      }
      if (rule.feat) d.grant(rule.feat.page, ctx, 1, rule.feat.param, `${p.id}|feat|${rule.feat.param ?? ''}`);
      const eq = d.equipment(p.id, rule.equipment, ctx);
      if (eq) equipment.push(eq);
    }
  }

  // 3. Spezies.
  let species: Derived['species'] = null;
  let size: string | null = null;
  let walk = 0;
  if (view.species) {
    const p = rules.page(view.species);
    const head = headRule(p);
    if (!p || !head || head.rule.variant !== 'species') d.missingPage(view.species, 'Spezies');
    else {
      species = { page: p.id, title: p.title };
      const rule = head.rule;
      const ctx: Ctx = { source: p.id, step: 'species', level: d.baseLevel, first: 1, classPage: null, chain: [p.id] };
      d.source(p, head, ctx);
      walk = rule.speed;
      if (rule.size.length > 1) {
        const choice: Choice = { id: BUILTIN_CHOICES.size, label: 'Größe', count: 1, from: { from: 'list', options: rule.size.map((s) => ({ id: s, label: labelOf(SIZES, s), effects: [] })) } };
        const path = B.choice(p.id, choice.id, 1);
        const picked = view.choices[path] ?? [];
        d.builtin(path, choice, ctx, 1, 1, p.id, picked);
        const chosen = picked.find((x) => (rule.size as readonly string[]).includes(x));
        size = chosen ? labelOf(SIZES, chosen) : null;
      } else if (rule.size[0]) size = labelOf(SIZES, rule.size[0]);
    }
  }

  // 4. Was jede Figur hat: Gemeinsprache und zwei Standardsprachen.
  {
    const ctx: Ctx = { source: BASE_SOURCE, step: 'base', level: 1, first: 1, classPage: null, chain: [] };
    const choice: Choice = { id: BUILTIN_CHOICES.languages, label: 'Sprachen', count: 2, from: { from: 'languages' } };
    const path = B.choice(BASE_SOURCE, choice.id, 1);
    const picked = view.choices[path] ?? [];
    acc.prof('language', 'common', { title: 'alle Figuren' });
    d.builtin(path, choice, ctx, 1, 2, BASE_SOURCE, picked);
    d.picks(choice, picked, ctx, BASE_SOURCE, null, 1, d.card(BASE_SOURCE, null, 'Sprachen', ctx, 1), path);
  }

  // 4b. Gegenstände (vor den Attributen: Amulett der Gesundheit zählt auch für TP und RK).
  const itemStates = d.items();

  d.applyCasts();

  // 4c. „Läuft gerade“ (Kampfrausch, Magierrüstung …): zählt wie jede andere Wirkung, solange es eingeschaltet ist.
  const runs = d.runs();

  // 5. Attribute (über der Obergrenze nur ein Hinweis; ein Gegenstand, der einen Wert setzt, gilt, wenn er höher ist).
  const abilities = {} as Record<AbilityKey, AbilityBreakdown>;
  for (const k of ABILITY_KEYS) {
    const base = view.base[k] ?? null;
    const other = view.bonus[k] ?? 0;
    const max = acc.cap[k] ?? ABILITY_CAP;
    const bonuses = cappedBonuses(acc.bonus[k], (base ?? 0) + other, base !== null);
    const own = base === null ? null : base + bonuses.reduce((s, b) => s + b.amount, 0) + other;
    const set = acc.abilitySet[k];
    const raised = own !== null && set !== undefined && set.score > own;
    const total = raised ? set.score : own;
    abilities[k] = { base, bonuses, other, max, total, mod: total === null ? null : abilityMod(total) };
    if (raised) abilities[k].set = { ...set };
    if (own !== null && own > max) acc.hints.push(`${abilityLabel(k)} ${own} liegt über der Obergrenze ${max}.`);
  }
  d.scores = { str: abilities.str.total, dex: abilities.dex.total, con: abilities.con.total, int: abilities.int.total, wis: abilities.wis.total, cha: abilities.cha.total };
  // Tiergestalt: Stärke, Geschicklichkeit, Konstitution des Tiers – für alles außer den Trefferpunkten (Schritt 6), die
  // bleiben. Der Charakterbau zeigt weiter die eigenen Werte (`abilities`).
  const form = acc.form?.beast ?? null;
  let formNow = false;
  const formScore = (k: AbilityKey): number | null => (form && (k === 'str' || k === 'dex' || k === 'con') ? form[k] : null);
  const mod = (k: AbilityKey): number => {
    const f = formNow ? formScore(k) : null;
    return f !== null ? abilityMod(f) : abilities[k].mod ?? 0;
  };
  // Voraussetzung der Klassenkombination (nur Hinweis): jede Klasse braucht ihr Attribut mit mindestens 13.
  if (classes.length > 1) acc.hints.push(...multiclassRequirementHints(rules, classes.map((c) => c.page), (k) => abilities[k].total));
  // Stufe im Bogen (eigener Wert) gegen die Summe der Klassenstufen.
  if (level > 0) {
    const own = ownNumber(e[P.value(LEVEL_FIELD)]?.v);
    if (own !== null && own !== level) acc.hints.push(levelMismatchHint(own, level));
  }

  // 6. Trefferpunkte (Stufe 1: Höchstes des Würfels der ersten Klasse; danach gewürfelt, Entscheidung 7).
  // TP-Höchstwert insgesamt (`hp/<n>`, Vertrag „TP-Höchstwert insgesamt“): die Zahl ersetzt die Würfe 1 … upTo samt den
  // Boni, die darin stecken. Festgehalten (`bonus`, nach „Fertig“ bzw. im Bogen) ist das der damalige Anteil ohne
  // Würfel – jede spätere Änderung an Kon (Gegenstand, Zusatzbonus, Talent, Grundwert), TP je Stufe oder je
  // Klassenstufe wirkt wie gewohnt auf alle Stufen. Noch nicht festgehalten (Bau bzw. Aufstieg läuft) gilt die Zahl für
  // die Figur, wie sie auf Stufe upTo jetzt dasteht – im Bau Gewähltes (Kon, Talente) steckt schon darin.
  const total = activeHpTotal(view);
  const con = mod('con');
  const hpBonus = con * level + acc.hpPerLevel * level + acc.hpFromClass;
  const perLevel: Derived['hp']['perLevel'] = [];
  let totalBonus: number | undefined;
  if (total) {
    const at = total.bonus ?? (total.upTo >= level ? hpBonus : deriveCharacter(rules, entriesUpTo(e, total.upTo)).hp.bonus);
    totalBonus = at;
    // Was seither dazukam, steckt im heutigen Anteil ohne Würfel; die Stufen danach zählen ihren Teil selbst.
    perLevel.push({ level: total.upTo, amount: Math.max(1, total.max - at + con * total.upTo), rolled: false });
  }
  view.levels.forEach((l, i) => {
    if (total && i + 1 <= total.upTo) return;
    const die = classes.find((c) => c.page === l.cls)?.hitDie;
    if (die === undefined) return;
    if (i === 0) perLevel.push({ level: 1, amount: Math.max(1, die + con), rolled: false });
    else if (l.hp === null) acc.hints.push(`Stufe ${i + 1}: TP-Wurf fehlt.`);
    else perLevel.push({ level: i + 1, amount: Math.max(1, l.hp + con), rolled: true });
  });
  const hpMax = perLevel.length ? Math.max(1, perLevel.reduce((s, x) => s + x.amount, 0) + acc.hpPerLevel * level + acc.hpFromClass) + acc.hpExtra : 0;
  const hitDice = classes.map((c) => `${c.level}W${c.hitDie}`).join(' + ');
  formNow = form !== null;

  // 7. Übungen. „Übung, schon geübt: Expertise“ (Scharfsinn): geübt aus einer anderen Quelle → Expertise, sonst Übung
  // (dieselbe Fertigkeit zweimal so gewählt: Übung und Expertise).
  for (const x of acc.profOrExp) {
    if (acc.profs.skill.has(x.skill)) acc.expertise.set(x.skill, [...(acc.expertise.get(x.skill) ?? []), x.src]);
    else acc.prof('skill', x.skill, x.src);
  }
  const saves = ABILITY_KEYS.filter((k) => acc.profs.save.has(k));
  const skills = SKILL_KEYS.filter((k) => acc.profs.skill.has(k) || acc.expertise.has(k));
  const expertise = SKILL_KEYS.filter((k) => acc.expertise.has(k));
  const armor = [...acc.profs.armor.keys()];
  const weapons = [...acc.profs.weapon.keys()];
  const tools = [...acc.profs.tool.keys()];
  const languages = [...acc.profs.language.keys()].sort((x, y) => {
    const i = (k: string) => {
      const n = LANGUAGES.findIndex((l) => l.key === k);
      return n < 0 ? LANGUAGES.length : n;
    };
    return i(x) - i(y);
  });

  // 8. Rüstungsklasse: angelegte Rüstung, sonst das Beste aus 10 + Ges und „RK ohne Rüstung“; Schild; Boni.
  // Magische Rüstung ohne eigene Werte (Rüstung +1 …): die ihres Grundgegenstands.
  const baseOf = new Map(itemStates.map((x) => [x.item, x.base]));
  for (const it of wornInventory(e)) if (it.stowed) acc.hints.push(`${it.name.trim() || rules.page(it.ref ?? '')?.title || 'Gegenstand'}: angelegt, liegt aber in einem Behälter – zählt erst herausgenommen.`);
  const worn = wornInventory(e).flatMap((it) => {
    if (!it.equipped) return [];
    const page = it.ref ? rules.page(it.ref) : undefined;
    const base = baseOf.get(it.id);
    const info = page?.item?.armor ?? (base ? rules.page(base)?.item?.armor : undefined);
    if (!info) return [];
    const names = [it.name, page?.title ?? '', ...(page?.aliases ?? [])];
    return [{ armor: info, title: page?.title ?? (it.name.trim() || rules.page(base ?? '')?.title || ''), item: it.id, mithral: names.some((n) => /mithral/i.test(n)), taught: names.some((n) => /elfenrüstung|elven chain/i.test(n)) }];
  });
  // Bonus aus dem Baustein des Exemplars selbst (Kettenpanzer +3): zählt bei der Wahl der besten Rüstung mit.
  const ownBonus = (item: string): number => acc.acBonus.filter((b) => b.item === item).reduce((s, b) => s + b.amount, 0);
  // Mehrere Körperrüstungen bzw. Schilde angelegt: gezählt wird die beste RK (bei Gleichstand die erste im Inventar),
  // getragen werden kann nur eine – nur ein Hinweis, nichts wird abgelegt.
  const bodyAc = (w: (typeof worn)[number]): number => {
    const dm = w.armor.dexMax;
    return w.armor.base + (dm === null ? mod('dex') : dm === 0 ? 0 : Math.min(mod('dex'), dm));
  };
  const bodies = worn.filter((w) => w.armor.type !== 'shield');
  const body = bodies.reduce<(typeof worn)[number] | undefined>((best, w) => (best === undefined || bodyAc(w) + ownBonus(w.item) > bodyAc(best) + ownBonus(best.item) ? w : best), undefined);
  const shields = worn.filter((w) => w.armor.type === 'shield');
  const shieldAc = (w: (typeof worn)[number]): number => (w.armor.bonus ?? 2) + ownBonus(w.item);
  const shield = shields.reduce<(typeof worn)[number] | undefined>((best, w) => (best === undefined || shieldAc(w) > shieldAc(best) ? w : best), undefined);
  // Boni angelegter, aber nicht gezählter Rüstungen und Schilde gelten nicht.
  const uncounted = new Set(worn.filter((w) => w !== body && w !== shield).map((w) => w.item));
  if (bodies.length > 1 && body) acc.hints.push(`Mehrere Rüstungen angelegt (${bodies.map((w) => w.title).join(', ')}) – gezählt wird ${body.title}; getragen werden kann nur eine.`);
  if (shields.length > 1 && shield) acc.hints.push(`Mehrere Schilde angelegt (${shields.map((w) => w.title).join(', ')}) – gezählt wird einer (${shield.title}).`);
  // Den RK-Bonus eines Schilds bekommt nur, wer mit Schilden geübt ist (SRD 5.2.1). Ohne Klasse ist die Übung noch
  // nicht bekannt: dann zählt er.
  const trained = (w: (typeof worn)[number]): boolean => level === 0 || w.taught || acc.profs.armor.has(w.armor.type);
  const shieldBonus = shield && trained(shield) ? shield.armor.bonus ?? 2 : 0;
  let ac: number;
  if (body) {
    ac = bodyAc(body) + shieldBonus;
    for (const b of acc.acBase) if (b.run) acc.hints.push(`${b.source}: gilt nicht mit angelegter Rüstung (${body.title}).`);
  } else {
    // „RK ohne Rüstung und Schild“ (Mönch) gilt mit Schild gar nicht, auch wenn dessen Bonus mangels Übung nicht zählt.
    const unarmored = (b: (typeof acc.acBase)[number]): number => b.base + b.abilities.reduce((s, k) => s + mod(k), 0) + (b.shield ? shieldBonus : 0);
    ac = Math.max(10 + mod('dex') + shieldBonus, ...acc.acBase.filter((b) => b.shield || !shield).map(unarmored));
    for (const b of acc.acBase) if (shield && !b.shield && unarmored(b) > ac) acc.hints.push(`${b.source}: gilt nicht mit Schild (ohne wäre die RK ${unarmored(b)}).`);
  }
  ac += acc.acBonus.filter((b) => (!b.armored || body) && !(b.item && uncounted.has(b.item))).reduce((s, b) => s + b.amount, 0);
  // Ohne Rüstung (Armschienen der Verteidigung): nur ohne Körperrüstung und – sofern nicht erlaubt – ohne Schild.
  ac += acc.acUnarmored.filter((b) => !body && (b.shieldOk || !shield)).reduce((s, b) => s + b.amount, 0);
  // Tiergestalt: die RK des Tiers. Ausrüstung verschmilzt und wirkt nicht; was gerade läuft (Magierrüstung) und Boni ohne
  // Gegenstand zählen weiter.
  if (form) {
    const base = Math.max(form.ac, ...acc.acBase.filter((b) => b.run).map((b) => b.base + b.abilities.reduce((s, k) => s + mod(k), 0)));
    ac = base + acc.acBonus.filter((b) => !b.armored && !b.item).reduce((s, b) => s + b.amount, 0);
  }
  // „Deine RK kann nicht niedriger als 17 sein“ (Rindenhaut) zählt ganz zum Schluss.
  ac = Math.max(ac, acc.acMin);
  // Folgen der Rüstung (SRD 5.2.1 „Rüstung“): Heimlichkeit, fehlende Übung, zu wenig Stärke. Mithral hebt Heimlichkeit
  // und Stärke auf. Nichts sperrt – der Bogen würfelt mit Nachteil und nennt den Grund.
  const penalties: RollPenalty[] = [];
  let armorSlow = 0;
  for (const w of form ? [] : [body, shield]) {
    if (!w) continue;
    if (!w.taught && !acc.profs.armor.has(w.armor.type))
      acc.hints.push(`${w.title}: ohne Übung in ${labelOf(ARMOR_TRAINING, w.armor.type)}${level === 0 ? '' : w === shield ? ' – der RK-Bonus zählt nicht' : ' – Nachteil auf alle Würfe mit Stärke und Geschicklichkeit, keine Zauber'}.`);
    if (w === body && !trained(w)) penalties.push({ on: 'strDex', source: w.title });
    if (w.mithral) continue;
    if (w.armor.stealthDisadvantage) penalties.push({ on: 'stealth', source: w.title });
    if (w.armor.strength && (abilities.str.total ?? 0) < w.armor.strength) {
      acc.hints.push(`${w.title}: braucht Stärke ${w.armor.strength}, sonst 3 m weniger Bewegung.`);
      if (abilities.str.total !== null) armorSlow = 3;
    }
  }

  // 9. Bewegung, Sinne, Verteidigung.
  // Mehr Bewegung nur ohne Rüstung und Schild (Mönch) bzw. nur ohne schwere Rüstung (Barbar, Waldläufer).
  const slowed = new Map<string, number>();
  for (const x of acc.speedUnarmored) {
    if (x.armor === 'none' ? !body && !shield : body?.armor.type !== 'heavy') acc.speedAdd.set('walk', (acc.speedAdd.get('walk') ?? 0) + x.meters);
    else slowed.set(`${x.source}|${x.armor}`, (slowed.get(`${x.source}|${x.armor}`) ?? 0) + x.meters);
  }
  for (const [k, m] of slowed) acc.hints.push(`${k.split('|')[0]}: +${meters(m)} Bewegung nur ${k.endsWith('|none') ? 'ohne Rüstung und Schild' : 'ohne schwere Rüstung'}.`);
  const speed: Derived['speed'] = {};
  // Gehen zuerst (SPEED_MODES beginnt damit): „gleich deiner Bewegungsrate“ rechnet mit der fertigen Gehbewegung.
  for (const m of SPEED_MODES) {
    const equal = m.key !== 'walk' ? (speed.walk ?? 0) * (acc.speedEqual.get(m.key) ?? 0) : 0;
    const set = Math.max(m.key === 'walk' ? walk : 0, acc.speedSet.get(m.key) ?? 0, equal);
    if (set > 0) speed[m.key] = set + (acc.speedAdd.get(m.key) ?? 0);
  }
  if (form) {
    const own = beastSpeeds(form);
    // Die Bewegung des Tiers; was gerade läuft (Lange Schritte, Fliegen), wirkt weiter.
    const now = acc.runSpeed;
    for (const m of SPEED_MODES) {
      delete speed[m.key];
      const base = Math.max(own[m.key] ?? 0, now.set.get(m.key) ?? 0, m.key !== 'walk' ? (speed.walk ?? 0) * (now.equal.get(m.key) ?? 0) : 0);
      if (base > 0) speed[m.key] = base + (now.add.get(m.key) ?? 0);
    }
  }
  if (armorSlow > 0) for (const m of SPEED_MODES) if (speed[m.key] !== undefined) speed[m.key] = Math.max(0, speed[m.key]! - armorSlow);
  if (acc.speedFactor !== 1) for (const m of SPEED_MODES) if (speed[m.key] !== undefined) speed[m.key] = Math.round(speed[m.key]! * acc.speedFactor * 100) / 100;
  // „Hast du den Sinn schon, steigt die Reichweite um …“: zum Sinn aus anderer Quelle dazu (Zwerg 36 + 18); ohne eine
  // andere gilt die Reichweite, die dieselbe Seite nennt, sonst der Zuwachs selbst.
  for (const x of acc.senseAdd) {
    const best = Math.max(0, ...acc.senseOf.filter((s) => s.sense === x.sense && s.page !== x.page).map((s) => s.meters));
    acc.senses.set(x.sense, Math.max(acc.senses.get(x.sense) ?? 0, best + x.meters));
  }
  // Tiergestalt: die Sinne des Tiers, dazu nur, was gerade läuft (Zauber Dunkelsicht).
  if (form) {
    const kept = acc.senseOf.filter((s) => runs.some((r) => r.page === s.page && r.entry?.me));
    acc.senses.clear();
    for (const s of [...beastSenses(form), ...kept]) acc.senses.set(s.sense, Math.max(acc.senses.get(s.sense) ?? 0, s.meters));
  }
  const senses = SENSES.filter((s) => acc.senses.has(s.key)).map((s) => ({ sense: s.key, meters: acc.senses.get(s.key)! }));
  const resist = DAMAGE_TYPES.filter((t) => acc.resist.has(t.key)).map((t) => ({ damage: t.key, immune: acc.resist.get(t.key)! }));

  // 9b. Begrenzte Nutzungen zählen (jetzt, wo Attribute und Stufe feststehen).
  const pb = 2 + Math.floor((Math.max(1, level) - 1) / 4);
  const countUse = (u: UseGather): DerivedExtras['uses'][number] => {
    const useId = u.id;
    let max = 0;
    const c = u.count;
    if (typeof c === 'number') max = c;
    else if ('ability' in c) max = Math.max(1, scaledCount(mod(c.ability), c));
    else if ('pb' in c) max = scaledCount(pb, c);
    else if ('perLevel' in c) max = c.perLevel * Math.max(1, u.classLevel) + (c.plus ?? 0);
    else {
      const table = u.tables.map((id) => (id ? rules.page(id)?.levels ?? null : null)).find((l): l is Levels => l !== null && l.columns.some((col) => col.id === c.column));
      const cell = table ? levelCell(table, u.classLevel, c.column) : undefined;
      if (!table) acc.hints.push(`${u.label}: Spalte des Stufen-Blocks fehlt – Anzahl der Nutzungen selbst eintragen.`);
      max = typeof cell === 'number' ? cell : typeof cell === 'string' && /^\s*\d+/.test(cell) ? parseInt(cell, 10) : 0;
    }
    const out: DerivedExtras['uses'][number] = { source: u.source, block: u.block, id: useId, label: u.label, max: Math.max(0, max), rest: u.rest };
    if (u.key) out.key = u.key;
    if (u.owner) out.owner = u.owner;
    if (u.shortRegain) out.shortRegain = u.shortRegain;
    if (u.regain) out.regain = u.regain;
    if (u.never) out.never = true;
    if (typeof c !== 'number' && ('ability' in c || 'pb' in c)) out.by = c;
    return out;
  };
  const uses = [...acc.uses.values()].map(countUse);
  const idleUses = [...acc.idleUses.values()].map(countUse);
  // Rettungswurf-SG: 8 + Mod + ÜB; „Zauber-SG“ ohne eigene Zauberklasse (Talent, Spezies) nach der ersten Zauberklasse.
  const firstCaster = classes.find((c) => c.spellcasting !== null)?.spellcasting ?? null;
  const featureValues: FeatureValueSpec[] = [];
  for (const v of acc.values) {
    if (v.kind === 'column') {
      featureValues.push(v);
      continue;
    }
    if (v.kind === 'damage') {
      featureValues.push(v.spec);
      continue;
    }
    const ability = v.ability ?? (v.spell ? firstCaster : null);
    if (!ability) {
      acc.hints.push(`${v.title}: Rettungswurf-SG ohne Attribut – ${v.spell ? 'keine Zauberklasse' : 'Attribut noch nicht gewählt'}.`);
      continue;
    }
    const out: FeatureValueSpec = { kind: 'dc', page: v.page, block: v.block, label: v.label, ability, value: 8 + mod(ability) + pb };
    if (v.save) out.save = v.save;
    if (v.spell) out.spell = true;
    featureValues.push(out);
  }
  // Wurf-Boni, Mindestwürfe, Rettungswürfe + Attribut (jetzt, wo Modifikatoren und ÜB feststehen).
  const checkValue = (amount: CheckAmount, classLevel: number): { amount: number; by?: CheckBy } => {
    if (typeof amount === 'number') return { amount };
    if ('ability' in amount) return { amount: mod(amount.ability), by: { ability: amount.ability } };
    if ('halfPb' in amount) return { amount: amount.up ? Math.ceil(pb / 2) : Math.floor(pb / 2), by: amount.up ? { halfPb: true, up: true } : { halfPb: true } };
    if ('pb' in amount) return { amount: pb, by: { pb: true } };
    if ('halfClassLevel' in amount) return { amount: Math.floor(Math.max(0, classLevel) / 2) };
    return { amount: Math.max(1, classLevel) };
  };
  const checks: CheckMod[] = acc.checks.map(({ eff, classLevel, source }) => {
    const v = checkValue(eff.amount, classLevel);
    const out: CheckMod = { on: eff.on, amount: eff.min ? Math.max(eff.min, v.amount) : v.amount, source };
    if (v.by) out.by = v.by;
    if (eff.ids?.length) out.ids = [...eff.ids];
    if (eff.min) out.min = eff.min;
    if (eff.onlyUnproficient) out.onlyUnproficient = true;
    if (eff.hint) out.hint = true;
    return out;
  });
  const floors: FloorMod[] = acc.floors.map(({ eff, source }) => {
    const ab = eff.ids?.[0] ?? 'str';
    const out: FloorMod = { on: eff.on, min: eff.min === 'score' ? abilities[ab].total ?? 10 : eff.min, source };
    if (eff.ids?.length) out.ids = [...eff.ids];
    if (eff.min === 'score') out.score = true;
    return out;
  });
  for (const x of acc.saveAbility) {
    const amount = Math.max(x.min ?? -99, mod(x.ability));
    if (amount === 0 && !x.min) continue;
    const out: DerivedExtras['saveBonuses'][number] = { abilities: x.saves, amount, source: x.source, by: { ability: x.ability } };
    if (x.min) out.min = x.min;
    acc.saveBonuses.push(out);
  }
  // Angriffsart (Kampfkünste): nur, was in der jetzigen Rüstung gilt.
  const attackStyles: AttackStyle[] = [];
  for (const { unarmored, ...style } of acc.attackStyles) {
    if (unarmored && (body || shield)) acc.hints.push(`${style.source}: wirkt nur ohne Rüstung und Schild.`);
    else attackStyles.push(style);
  }
  const extraDamage: ExtraDamage[] = [...acc.extraDamage.values()].map(({ amount, classLevel, spec }) => {
    const v = checkValue(amount, classLevel);
    return { ...spec, flat: spec.flat + v.amount, ...(v.by ? { by: v.by, amountRuled: v.amount } : {}) };
  });
  const spellBonuses: SpellBonus[] = acc.spellBonuses.map(({ eff, ctx, page, source, uses: pool }) => {
    const v = checkValue(eff.amount ?? 0, ctx.level);
    const out: SpellBonus = { to: eff.to, amount: v.amount, source };
    if (v.by) out.by = v.by;
    if (eff.perGrade) out.perGrade = true;
    if (eff.max) out.max = true;
    if (eff.cantrips) out.cantrips = true;
    if (eff.school) out.school = eff.school;
    if (eff.damage?.length) out.damage = [...eff.damage];
    if (eff.classOnly && ctx.classPage) out.sources = [ctx.classPage, ...(view.subclasses[ctx.classPage] ? [view.subclasses[ctx.classPage]!] : [])];
    if (eff.choice) out.spells = d.chosen(page, eff.choice, ctx);
    if (eff.note) out.note = eff.note;
    if (pool) out.uses = pool;
    return out;
  });
  const oneWeapons: OneWeaponMod[] = acc.oneWeapons.map(({ eff, classLevel, pick, picked, source }) => {
    const attack = checkValue(eff.attack ?? 0, classLevel);
    const damage = checkValue(eff.damage ?? 0, classLevel);
    const least = (n: number, x: CheckAmount | undefined): number => (x !== undefined && eff.min !== undefined ? Math.max(eff.min, n) : n);
    const out: OneWeaponMod = { attack: least(attack.amount, eff.attack), damage: least(damage.amount, eff.damage), group: pick?.what === 'weapon' ? pick.group : 'all', source };
    if (attack.by) out.attackBy = attack.by;
    if (damage.by) out.damageBy = damage.by;
    if (eff.min !== undefined) out.min = eff.min;
    if (picked) out.pick = picked;
    return out;
  });
  const play: DerivedExtras = {
    uses,
    ...(runs.length ? { runs } : {}),
    ...(acc.form ? { form: { page: acc.form.page, id: acc.form.beast.id } } : {}),
    ...(acc.attackModes.length ? { attackModes: acc.attackModes } : {}),
    ...(acc.rollDice.length ? { rollDice: dedupe(acc.rollDice, (x) => JSON.stringify(x)) } : {}),
    ...(oneWeapons.length ? { oneWeapons } : {}),
    ...(acc.runConditions.length ? { runConditions: acc.runConditions } : {}),
    ...(Object.keys(acc.concentrationKeep).length ? { concentrationKeep: acc.concentrationKeep } : {}),
    ...(acc.critFrom < 20 ? { critFrom: acc.critFrom } : {}),
    ...(acc.damageFloor ? { damageFloor: acc.damageFloor } : {}),
    ...(acc.attuneMax > 0 ? { attuneMax: acc.attuneMax } : {}),
    ...fightExtras(acc.fight),
    attackStyles,
    extraDamage,
    spellBonuses: dedupe(spellBonuses, (x) => JSON.stringify(x)),
    ...(idleUses.length ? { idleUses } : {}),
    ...(penalties.length ? { penalties } : {}),
    values: dedupe(featureValues, (x) => `${x.page}|${x.block ?? ''}|${x.kind}|${x.label}`),
    resources: acc.resources.map((x) => x.spec),
    actions: dedupe(withoutShadowed(acc.actions), (x) => `${x.page}|${x.title}|${x.activation}|${x.consume ?? ''}|${x.gain ? (x.gain.temp ? 't' : 'h') : ''}`),
    saveNotes: dedupe(acc.saveNotes, (x) => `${x.source}|${x.text}`),
    attacks: dedupe(acc.attacks, (x) => `${x.source}|${x.name}`),
    attacksPerAction: acc.attacksPerAction,
    defenses: dedupe(acc.defenses, (x) => `${x.kind}|${x.key}|${x.source}`),
    // Gleiche Quelle zweimal (Talent doppelt gewählt): zählt einmal – der Hinweis „mehrfach gewählt“ kommt vom Talent.
    initiative: dedupe(acc.initiative, (x) => `${x.source}|${JSON.stringify(x.amount)}`).map((b) => {
      const x = b.amount;
      if (typeof x === 'number') return { amount: x, source: b.source };
      if ('pb' in x) return { amount: pb, source: b.source, by: { pb: true } as UseCountBy };
      return { amount: mod(x.ability), source: b.source, by: { ability: x.ability } as UseCountBy };
    }),
    weaponBonuses: dedupe(acc.weaponBonuses, (x) => `${x.source}|${x.amount}|${x.to}|${x.weapons}`),
    restGains: dedupe(acc.restGains, (x) => `${x.rest}|${x.what}|${x.source}`),
    saveBonuses: dedupe(acc.saveBonuses, (x) => `${x.source}|${x.amount}|${x.abilities === 'all' ? 'all' : x.abilities.join(',')}`).map((x) => ({ ...x, abilities: x.abilities === 'all' ? 'all' : [...x.abilities] })),
    // Gleiche Quelle doppelt (Talent zweimal gewählt): zählt einmal.
    checks: dedupe(checks, (x) => `${x.source}|${x.on}|${(x.ids ?? []).join(',')}|${x.amount}|${x.hint === true}`),
    advantages: dedupe(acc.advantages, (x) => `${x.source}|${x.on}|${(x.ids ?? []).join(',')}|${x.note ?? ''}`),
    floors: dedupe(floors, (x) => `${x.source}|${x.on}|${(x.ids ?? []).join(',')}|${x.min}`),
  };

  // 10. Wahlen fertig machen (Möglichkeiten mit Hinweisen erst jetzt, wo alles gesammelt ist).
  const order: BuildStep[] = ['class', 'background', 'species', 'base', 'abilities', 'equipment'];
  const gathered: ChoiceState[] = acc.pending
    .map((p) => {
      const { options, hiddenNote } = optionsOf(d, p);
      if (!options.length && !hiddenNote && (p.choice.from.from === 'spells' || p.choice.from.from === 'pages')) {
        const why = p.choice.from.from === 'spells' ? ' Zauber brauchen einen Werte-Block mit „Grad“ und die Zeile „Klassen: …“ (oder stehen in der Zauberliste der Klasse).' : '';
        acc.hints.push(`Wahl „${p.choice.label || p.choice.id}“: im freigegebenen Regelwerk gibt es nichts zur Auswahl.${why}`);
      }
      const { ctx, ...rest } = p;
      const valid = p.picked.length - p.picked.filter((k) => stalePicks(p.choice, [k]).length).length;
      return { ...rest, options, missing: Math.max(0, p.count - valid), classPage: ctx.classPage, ...(hiddenNote ? { hiddenNote } : {}) };
    })
    .sort((x, y) => order.indexOf(x.step) - order.indexOf(y.step));
  const choices = settleSpellMissing(classes, gathered, rules);
  const itemChoices: ChoiceState[] = acc.itemPending.map((p) => {
    const { options, hiddenNote } = optionsOf(d, p);
    const { ctx, ...rest } = p;
    const valid = p.picked.length - p.picked.filter((k) => stalePicks(p.choice, [k]).length).length;
    return { ...rest, options, missing: Math.max(0, p.count - valid), classPage: ctx.classPage, ...(hiddenNote ? { hiddenNote } : {}) };
  });
  const items: DerivedItem[] = itemStates.map((x) => ({ ...x, choices: itemChoices.filter((c) => c.item === x.item) }));
  const active = new Set(choices.map((c) => c.path));
  const orphaned: Derived['orphaned'] = [];
  for (const [path, picked] of Object.entries(view.choices)) if (!active.has(path) && picked.length) orphaned.push({ path, picked });
  for (const [cls, sub] of Object.entries(view.subclasses)) if (!active.has(B.subclass(cls))) orphaned.push({ path: B.subclass(cls), picked: [sub] });
  for (const [src, pick] of Object.entries(view.equip)) if (!active.has(B.equip(src))) orphaned.push({ path: B.equip(src), picked: [pick] });
  orphaned.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));

  // 11. Werte für den Bogen.
  const started = level > 0 || species !== null || background !== null;
  const values: Derived['values'] = {};
  if (level > 0) {
    values.level = level;
    values.hp = { cur: hpMax, max: hpMax };
    values['hit-dice'] = hitDice;
  }
  if (started) values.ac = ac;
  if (form) values.size = form.size;
  else if (size) values.size = size;
  if (speed.walk !== undefined) values.speed = speedText(speed);
  for (const k of ABILITY_KEYS) {
    const t = (abilities[k].total !== null ? formScore(k) : null) ?? abilities[k].total;
    if (t !== null) values[k] = t;
  }
  for (const k of saves) values[`${k}-save-prof`] = 1;
  for (const k of skills) values[`skill-${k}-prof`] = expertise.includes(k) ? 2 : 1;
  if (started) values.languages = languages.map((l) => labelOf(LANGUAGES, l)).join(', ');
  const profText = proficiencyText(rules, { armor, weapons, tools });
  if (profText) values.proficiencies = profText;

  return {
    values,
    level,
    classes,
    species,
    background,
    identity: { species: species?.title ?? '', class: classes.map((c) => `${c.title} ${c.level}`).join(' / '), background: background?.title ?? '' },
    abilities,
    hp: { max: hpMax, hitDice, perLevel, bonus: hpBonus, total, ...(totalBonus !== undefined ? { totalBonus } : {}), ...(acc.hpSources.length ? { sources: acc.hpSources } : {}) },
    proficiencies: { saves, skills, expertise, armor, weapons, tools, languages },
    speed,
    senses,
    resist,
    // Jede Quelle bleibt stehen (eigene Nutzung, „immer vorbereitet“) – zu einer Zeile fasst sie erst der Bogen zusammen.
    spells: dedupe(acc.spells, (s) => `${s.page}|${s.mode}|${s.always ? 1 : 0}|${s.source}|${s.usesId ?? ''}|${s.path ?? ''}|${s.ability ?? ''}|${s.cast ? JSON.stringify(s.cast) : ''}`).map((s) => {
      const v = d.fixedSpells.get(`${s.page}|${s.source}`);
      return v ? { ...s, ...v } : s;
    }),
    ...(acc.bookRituals.length ? { bookRituals: dedupe(acc.bookRituals, (s) => s.page) } : {}),
    masteries: [...new Set(acc.masteries)],
    play,
    features: acc.features,
    upcoming: dedupe(acc.upcoming, (f) => `${f.page}|${f.block ?? ''}`).sort((x, y) => x.level - y.level),
    choices,
    equipment,
    orphaned,
    hints: [...new Set(acc.hints)],
    items,
    granted: grantIndex(acc),
  };
}

/** Nur, was da ist – ohne eines davon fehlt `fight` ganz. */
function fightExtras(f: Acc['fight']): Pick<DerivedExtras, 'fight'> {
  const out: FightExtras = {
    ...(f.reroll ? { reroll: f.reroll } : {}),
    ...(f.offhandMod ? { offhandMod: f.offhandMod } : {}),
    ...(f.refills.length ? { refills: dedupe(f.refills, (x) => `${x.uses}|${x.target}`) } : {}),
    ...(Object.keys(f.spellDice).length ? { spellDice: f.spellDice } : {}),
    ...(f.zeroHp.length ? { zeroHp: f.zeroHp } : {}),
  };
  return Object.keys(out).length ? { fight: out } : {};
}

/** Übungen mit Herkunft aus dem Sammler (Kopien, damit Derived unveränderlich bleibt). */
function grantIndex(acc: Acc): GrantIndex {
  const of = (m: Map<string, ProfSource[]>): Record<string, GrantSource[]> => {
    const out: Record<string, GrantSource[]> = {};
    for (const [id, list] of m) out[id] = list.map((x) => (x.path ? { title: x.title, path: x.path } : { title: x.title }));
    return out;
  };
  return { skill: of(acc.profs.skill), save: of(acc.profs.save), armor: of(acc.profs.armor), weapon: of(acc.profs.weapon), tool: of(acc.profs.tool), language: of(acc.profs.language), expertise: of(acc.expertise) };
}

/**
 * Gewähltes, das nicht (mehr) zu einer Wahl gehört: außerhalb ihrer Liste (`only`, Möglichkeiten) – etwa nachdem der
 * Spielleiter den Baustein geändert hat. Bleibt gespeichert, wirkt aber nicht.
 */
export function stalePicks(c: Choice, picked: readonly string[]): string[] {
  const from = c.from;
  const inList = (k: string): boolean => {
    switch (from.from) {
      case 'list':
        return from.options.some((o) => o.id === k);
      case 'skills':
        return (from.only?.length ? (from.only as readonly string[]) : (SKILL_KEYS as readonly string[])).includes(k);
      case 'abilities':
        return (from.only?.length ? (from.only as readonly string[]) : (ABILITY_KEYS as readonly string[])).includes(k);
      case 'languages':
      case 'tools':
        return !from.only?.length || from.only.includes(k);
      default:
        return true;
    }
  };
  return [...new Set(picked.filter((k) => !inList(k)))];
}

function pickLabel(c: Choice, k: string): string {
  switch (c.from.from) {
    case 'skills':
      return skillLabel(k);
    case 'abilities':
      return (ABILITY_KEYS as readonly string[]).includes(k) ? abilityLabel(k as AbilityKey) : k;
    case 'languages':
      return labelOf(LANGUAGES, k);
    case 'tools':
      return labelOf(TOOLS, k);
    case 'list':
      return k;
    default:
      return k;
  }
}

/**
 * Eine schlichte Aktion (ohne Heilung) desselben Merkmals mit derselben Aktionsart wie ein Knopf für temporäre TP bzw.
 * Heilung ('tempHp'/'healFrom') fällt weg – der Knopf zeigt schon Aktionsart und Zähler. Hat die schlichte Aktion einen
 * anderen Zähler, bleibt sie.
 */
function withoutShadowed(list: DerivedExtras['actions']): DerivedExtras['actions'] {
  const gains = list.filter((x) => x.gain);
  if (!gains.length) return [...list];
  return list.filter((x) => x.gain || x.heal || x.option || !gains.some((g) => g.page === x.page && (g.block ?? null) === (x.block ?? null) && g.activation === x.activation && (!x.usesId || x.usesId === g.usesId)));
}

function dedupe<T>(list: readonly T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((x) => {
    const k = key(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** „9 m“, „9 m, Fliegen 9 m“. */
export function speedText(speed: Partial<Record<SpeedMode, number>>): string {
  return SPEED_MODES.flatMap((m) => {
    const v = speed[m.key];
    if (v === undefined) return [];
    return [m.key === 'walk' ? meters(v) : `${m.label} ${meters(v)}`];
  }).join(', ');
}

/** „Rüstung: Leichte Rüstung; Waffen: Einfache Waffen; Werkzeuge: Navigationswerkzeug“. */
function proficiencyText(rules: RulesLookup, p: { armor: string[]; weapons: string[]; tools: string[] }): string {
  const parts: string[] = [];
  const armor = [...ARMOR_TRAINING.filter((a) => p.armor.includes(a.key)).map((a) => a.label), ...p.armor.filter((a) => !ARMOR_TRAINING.some((x) => x.key === a))];
  if (armor.length) parts.push(`Rüstung: ${armor.join(', ')}`);
  const weapons = p.weapons.map((w) => (WEAPON_CATEGORIES.some((c) => c.key === w) ? labelOf(WEAPON_CATEGORIES, w) : rules.page(w)?.title ?? w));
  if (weapons.length) parts.push(`Waffen: ${weapons.join(', ')}`);
  const tools = p.tools.map((t) => (TOOLS.some((x) => x.key === t) ? labelOf(TOOLS, t) : rules.page(t)?.title ?? t));
  if (tools.length) parts.push(`Werkzeuge: ${tools.join(', ')}`);
  return parts.join('; ');
}

/** Hat eine Waffe (Text der Eigenschaften, „Finesse, Leicht“) eine der Eigenschaften? Groß/klein und Zusätze egal. */
export function hasProperty(properties: string, wanted: readonly string[]): boolean {
  const have = properties.split(/[,;]/).map((p) => normalize(p.replace(/\(.*\)/g, '').trim()));
  return wanted.some((w) => have.includes(normalize(w.trim())));
}

/** Ist `id` unter `root` (Unterseite, beliebig tief)? */
function isUnder(rules: RulesLookup, id: string, root: string): boolean {
  const seen = new Set<string>();
  let p = rules.page(id);
  while (p && p.parentId !== null && !seen.has(p.id)) {
    seen.add(p.id);
    if (p.parentId === root) return true;
    p = rules.page(p.parentId);
  }
  return false;
}

/** Seiten, aus denen eine Wahl „aus Seiten“ wählt (Baum, Art, Baustein, Talentkategorie – alle Angaben zugleich). */
export function pageCandidates(rules: RulesLookup, from: Extract<ChoiceFrom, { from: 'pages' }>): RulesPage[] {
  if (!from.under && !from.kind && !from.variant && !from.featCategory) return [];
  return rules
    .all()
    .filter((p) => {
      if (from.under && !isUnder(rules, p.id, from.under)) return false;
      if (from.kind && !p.kindIds.includes(from.kind)) return false;
      if (from.variant && !p.rules.some((r) => r.rule.variant === from.variant)) return false;
      if (from.featCategory && !p.rules.some((r) => r.rule.variant === 'feat' && r.rule.category === from.featCategory)) return false;
      return true;
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'de'));
}

/** Zauber einer Klasse (Seitenkennung; mehrere = eine davon; null = alle) von Grad bis Grad, nach Grad und Titel. */
export function spellCandidates(rules: RulesLookup, classPage: string | readonly string[] | null, minLevel: number, maxLevel: number, filter: { schools?: readonly string[] | undefined; ritual?: boolean } = {}): RulesPage[] {
  const schools = filter.schools?.length ? filter.schools : null;
  const lists = classPage === null ? null : typeof classPage === 'string' ? [classPage] : classPage;
  return rules
    .all()
    .filter((p) => p.spell !== undefined && p.spell.level >= minLevel && p.spell.level <= maxLevel && (lists === null || lists.some((c) => p.spell!.classes.includes(c))))
    .filter((p) => (schools === null || schools.some((s) => sameSchool(s, p.spell?.school ?? ''))) && (!filter.ritual || p.spell?.ritual === true))
    .sort((a, b) => (a.spell?.level ?? 0) - (b.spell?.level ?? 0) || a.title.localeCompare(b.title, 'de'));
}

const spellNote = (level: number): string => (level === 0 ? 'Zaubertrick' : `${level}. Grad`);

/** Eigener Zahlenwert eines Feldes (Zahl oder Text aus Ziffern); sonst null. */
const ownNumber = (v: Json | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : null;

/** Feste Kennung des Stufen-Felds der Feldliste „Spielerfigur“ (srdFieldId('level')). */
const LEVEL_FIELD = 'srd521-f-level';

/** „Stufe im Bogen 3, nach Klassen 1“ – die Ableitung zählt die Klassenstufen; ein eigener Wert bleibt stehen. */
export const levelMismatchHint = (own: number, byClasses: number): string => `Stufe im Bogen ${own}, nach Klassen ${byClasses}.`;

/**
 * Voraussetzung der Klassenkombination (5E 2024, nur Hinweis, nie gesperrt): jede der Klassen braucht mindestens
 * `minimum` (13) in den Attributen aus `multiclass.requires` (leer = Hauptattribute; `requiresAny` = eines reicht).
 * `score` liefert den Gesamtwert (null = noch keiner – dann kein Hinweis).
 * „Voraussetzung für Klingenwächter: Stärke oder Geschicklichkeit 13 (jetzt 12 / 12)“.
 */
export function multiclassRequirementHints(rules: RulesLookup, classPages: readonly string[], score: (k: AbilityKey) => number | null): string[] {
  const out: string[] = [];
  for (const id of [...new Set(classPages)]) {
    const p = rules.page(id);
    const rule = headOf(p, 'class');
    if (!p || !rule) continue;
    const mc = rule.multiclass;
    const req = mc?.requires.length ? mc.requires : rule.primary;
    if (!req.length) continue;
    const min = mc?.minimum ?? 13;
    const any = mc ? mc.requiresAny : false;
    const vals = req.map((k) => ({ k, v: score(k) }));
    if (vals.some((x) => x.v === null)) continue;
    const low = vals.filter((x) => (x.v ?? 0) < min);
    const ok = any ? low.length < vals.length : low.length === 0;
    if (ok) continue;
    const shown = any ? vals : low;
    out.push(`Voraussetzung für ${p.title}: ${shown.map((x) => abilityLabel(x.k)).join(any ? ' oder ' : ' und ')} ${min} (jetzt ${shown.map((x) => x.v).join(' / ')}).`);
  }
  return out;
}

/**
 * Was von einer Talent-Voraussetzung noch offen ist, wenn die Stufe schon reicht: der Teil
 * „min. N. Stufe“ entfällt (die Stufe prüft `minLevel`), und „Kampfstil-Merkmal“ entfällt, wenn
 * die Wahl selbst von einem Kampfstil-Merkmal kommt. Mit `have` (Charakterstufe, Attributswerte, Namen der Merkmale)
 * entfällt auch, was die Figur schon erfüllt („Level 4+“, „Strength or Dexterity 13+“, „Merkmal Zauberwirken“); was
 * nicht zu lesen ist, bleibt stehen. Leer = nichts mehr zu zeigen.
 */
export function openPrerequisite(prerequisite: string, minLevel: number | undefined, fromFightingStyle: boolean, have?: PrereqHave): string {
  // „Strength, Dexterity, or Constitution 13+“: reine Attributsnamen gehören zum nächsten Teil.
  const parts: string[] = [];
  for (const raw of prerequisite.split(',').map((s) => s.trim()).filter(Boolean)) {
    const last = parts[parts.length - 1];
    if (last !== undefined && namedAbilities(last)) parts[parts.length - 1] = /^(?:oder|or|und|and)\s/i.test(raw) ? `${last} ${raw}` : `${last}, ${raw}`;
    else parts.push(raw);
  }
  const style = (s: string): boolean => /^(?:Kampfstil-Merkmal|Merkmal Kampfstil|Fighting Style Feature)$/i.test(s);
  return parts.filter((s) => !(fromFightingStyle && style(s)) && !prereqMet(s, minLevel, have)).join(', ');
}

/** Was eine Figur an Voraussetzungen mitbringt. */
export interface PrereqHave {
  level: number;
  scores: Record<AbilityKey, number | null>;
  /** Titel ihrer Merkmale. */
  features: readonly string[];
  /** Geübte Rüstungsarten (`light`, `medium`, `heavy`, `shield`). */
  armor?: readonly string[];
}

/** Rüstungsart in einer Voraussetzung („Medium Armor Training“, „Übung mit mittelschwerer Rüstung“, „Schildtraining“). */
const ARMOR_WORDS: readonly [RegExp, string][] = [
  [/^(?:light|leichte[nrm]?)\b/, 'light'],
  [/^(?:medium|mittelschwere[nrm]?|mittlere[nrm]?)\b/, 'medium'],
  [/^(?:heavy|schwere[nrm]?)\b/, 'heavy'],
  [/^(?:shields?|schilde?n?)/, 'shield'],
];

/** Verlangte Rüstungsübungen eines Teils (eine davon genügt); null = der Teil spricht nicht davon. */
function armorAsked(part: string): string[] | null {
  const t = part.trim().toLocaleLowerCase('de');
  const m =
    /^(.+?)\s*(?:armou?r\s+)?(?:training|proficiency)$/.exec(t) ??
    /^(?:training|proficiency)\s+(?:with|in)\s+(.+)$/.exec(t) ??
    /^(?:übung|training|ausbildung)\s+(?:im umgang\s+)?(?:mit|in|für)\s+(.+)$/.exec(t) ??
    /^(.+?)[\s-]*(?:rüstungs?|rüstungen)?[\s-]*(?:training|übung)$/.exec(t);
  if (!m) return null;
  const keys = m[1]!.split(/\s+(?:oder|or)\s+/).map((w) => ARMOR_WORDS.find(([re]) => re.test(w.trim()))?.[1]);
  return keys.every((k): k is string => k !== undefined) ? keys : null;
}

const ABILITY_EN: Record<AbilityKey, string> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };
const ABILITY_WORDS: ReadonlyMap<string, AbilityKey> = new Map(ABILITY_KEYS.flatMap((k): [string, AbilityKey][] => [[abilityLabel(k).toLocaleLowerCase('de'), k], [ABILITY_EN[k], k]]));

/** Nur Attributsnamen („Stärke oder Geschicklichkeit“)? Dann ihre Kennungen und ob alle verlangt sind; sonst null. */
function namedAbilities(text: string): { keys: AbilityKey[]; all: boolean } | null {
  const words = text.split(/\s*,\s*(?:(?:oder|or|und|and)\s+)?|\s+(?:oder|or|und|and)\s+/i).map((w) => w.trim().toLocaleLowerCase('de')).filter(Boolean);
  const keys = words.flatMap((w) => ABILITY_WORDS.get(w) ?? []);
  return keys.length && keys.length === words.length ? { keys, all: /\s(?:und|and)\s/i.test(text) } : null;
}

const SPELLCASTING = ['zauberwirken', 'paktmagie', 'spellcasting', 'pact magic'];

/** Ist dieser Teil einer Talent-Voraussetzung erfüllt? Unlesbares gilt als offen. */
function prereqMet(part: string, minLevel: number | undefined, have: PrereqHave | undefined): boolean {
  const lv = /^(?:min(?:destens|\.)?|ab|at least)?\s*(?:(\d{1,2})\.\s*(?:Charakter)?stufe|(?:Charakter)?(?:stufe|level)\s*(\d{1,2})\s*\+?)(?:\s+(?:oder höher|or higher))?$/i.exec(part);
  if (lv) {
    const n = Number(lv[1] ?? lv[2]);
    return (minLevel !== undefined && n <= minLevel) || (have !== undefined && have.level >= n);
  }
  if (!have) return false;
  const score = /^(?:min(?:destens|\.)?\s*)?(.+?)\s+(?:von\s+(?:mindestens\s+)?|of\s+(?:at least\s+)?)?(\d{1,2})\s*\+?(?:\s+(?:oder (?:höher|mehr)|or higher))?$/i.exec(part);
  const named = score ? namedAbilities(score[1]!) : null;
  if (score && named) {
    const ok = (k: AbilityKey): boolean => (have.scores[k] ?? 0) >= Number(score[2]);
    return named.all ? named.keys.every(ok) : named.keys.some(ok);
  }
  const armor = armorAsked(part);
  if (armor) return armor.some((k) => have.armor?.includes(k));
  const feature = /^(?:Merkmal\s+(.+)|(.+?)[\s-]+(?:Merkmal|Feature))$/i.exec(part);
  if (!feature) return false;
  const titles = new Set(have.features.map((t) => t.trim().toLocaleLowerCase('de')));
  return (feature[1] ?? feature[2])!.split(/\s+(?:oder|or)\s+/i).some((x) => {
    const name = x.trim().toLocaleLowerCase('de');
    return titles.has(name) || (SPELLCASTING.includes(name) && SPELLCASTING.some((w) => titles.has(w)));
  });
}

/**
 * Höchster Zaubergrad mit Zauberplätzen bis zu dieser Klassenstufe, aus dem Stufen-Block der Klasse (5E: Spalten
 * „Zauberplätze n. Grad“ bzw. beim Hexenmeister „Grad der Plätze“); null = der Block sagt nichts dazu.
 */
export function highestSlotLevel(levels: Levels | null | undefined, classLevel: number): number | null {
  if (!levels) return null;
  const pact = pactColumns(levels);
  const grades: { id: string; grade: number | null }[] = [...slotColumns(levels), ...(pact ? [{ id: pact.level, grade: null }] : [])];
  if (!grades.length) return null;
  let max = 0;
  for (const r of levels.rows) {
    if (r.level > classLevel) continue;
    for (const g of grades) {
      const v = cellNumber(levels, r.level, g.id);
      if (v <= 0) continue;
      max = Math.max(max, g.grade ?? v);
    }
  }
  return max;
}

/** Alle Gewählten einer Wahl über alle Stufen (gleiche Quelle, gleiche Kennung): `choice/<Quelle>/<Wahl>/…`. */
function choicePicksOf(choices: Readonly<Record<string, string[]>>, path: string): Set<string> {
  const prefix = path.slice(0, path.lastIndexOf('/') + 1);
  const out = new Set<string>();
  for (const [k, v] of Object.entries(choices)) if (k.startsWith(prefix)) for (const x of v) out.add(x);
  return out;
}

/**
 * Fehlende Voraussetzung einer Möglichkeit als kurzer Text („verlangt Stufe 5 (jetzt 3)“, „setzt Pakt der Klinge
 * voraus“); null = erfüllt. `level` = Klassenstufe der Wahl (sonst Charakterstufe). `others` = Möglichkeiten anderer
 * Wahlen der Figur (Listen-Wahlen; Pakt aus einer eigenen Wahl).
 */
export function prereqMissing(
  o: ChoiceOption,
  options: readonly ChoiceOption[],
  level: number,
  picked: ReadonlySet<string>,
  others: readonly { id: string; label: string; picked: boolean }[] = [],
): string | null {
  const u = prereqUnmet(o, options, level, picked, others);
  const parts: string[] = [];
  if (u.level !== null) parts.push(`verlangt Stufe ${u.level} (jetzt ${level})`);
  if (u.missing.length) parts.push(`setzt ${u.missing.join(' und ')} voraus`);
  return parts.length ? `Voraussetzung: ${parts.join(', ')}` : null;
}

/** Was an der Voraussetzung fehlt: Stufe (null = reicht) und Namen der fehlenden Möglichkeiten. */
function prereqUnmet(
  o: Pick<ChoiceOption, 'id' | 'text' | 'minLevel' | 'requires'>,
  options: readonly Pick<ChoiceOption, 'id' | 'label'>[],
  level: number,
  picked: ReadonlySet<string>,
  others: readonly { id: string; label: string; picked: boolean }[],
): { level: number | null; missing: string[] } {
  const { minLevel, requires, requiresOther } = optionPrereq(o, options, others);
  const missing = requires.filter((r) => !picked.has(r)).map((r) => options.find((x) => x.id === r)?.label || r);
  // Gleichnamiges in mehreren anderen Wahlen: eines gewählt reicht.
  const other = new Map<string, boolean>();
  for (const id of requiresOther) {
    const x = others.find((y) => y.id === id);
    if (x) other.set(x.label, (other.get(x.label) ?? false) || x.picked);
  }
  for (const [label, ok] of other) if (!ok) missing.push(label);
  return { level: minLevel !== null && level < minLevel ? minLevel : null, missing };
}

/** „3 weitere ab höherer Stufe · 1 weitere mit anderer Voraussetzung“; undefined = nichts ausgeblendet. */
function hiddenNoteOf(byLevel: number, byOther: number): string | undefined {
  const word = (n: number) => `${n} weitere`;
  const parts: string[] = [];
  if (byLevel) parts.push(`${word(byLevel)} ab höherer Stufe`);
  if (byOther) parts.push(`${word(byOther)} mit anderer Voraussetzung`);
  return parts.length ? parts.join(' · ') : undefined;
}

/** Möglichkeiten einer Wahl; was auf ihrer Stufe die Voraussetzung nicht erfüllt, wird nicht angeboten (nur gezählt). */
function optionsOf(d: Deriver, p: Pending): { options: ChoiceOptionView[]; hiddenNote?: string } {
  const hidden = { level: 0, other: 0 };
  const options = optionList(d, p, hidden);
  const owned = p.choice.from.from === 'spells' && p.choice.from.owned === true && !options.length;
  const note = owned ? 'Noch kein passender Zauber bekannt – erst Zauber wählen, dann hier zuordnen.' : hiddenNoteOf(hidden.level, hidden.other);
  return note ? { options, hiddenNote: note } : { options };
}

const FEAT_GROUPS: Record<FeatCategory, string> = { general: 'Allgemeine Talente', origin: 'Herkunftstalente', 'fighting-style': 'Kampfstile', 'epic-boon': 'Epische Gaben' };

/** Reihenfolge der Talentarten in einer gemischten Wahl: allgemeine zuerst, Epische Gaben ganz vorn, sobald sie gehen. */
function featOrder(cands: readonly RulesPage[], level: number): FeatCategory[] {
  const boons = cands.some((c) => {
    const f = headOf(c, 'feat');
    return f?.category === 'epic-boon' && level >= (f.minLevel ?? 19);
  });
  return boons ? ['epic-boon', 'general', 'origin', 'fighting-style'] : ['general', 'origin', 'fighting-style', 'epic-boon'];
}

/** Hat die Figur ein Merkmal „Kampfstil“ (dem Namen nach oder mit einer Wahl aus den Kampfstil-Talenten)? */
function hasFightingStyle(d: Deriver): boolean {
  return (
    d.acc.features.some((f) => /^(?:kampfstil|fighting style)$/i.test(f.title.trim())) ||
    d.acc.pending.some((q) => q.choice.from.from === 'pages' && q.choice.from.featCategory === 'fighting-style')
  );
}

function optionList(d: Deriver, p: Pending, hidden: { level: number; other: number }): ChoiceOptionView[] {
  const { rules, acc } = d;
  const from = p.choice.from;
  /** „schon geübt (Leuchtturmwärter)“ – aus anderen Quellen als dieser Wahl. */
  const already = (map: Map<string, ProfSource[]>, id: string, word: string): string | undefined => {
    const others = (map.get(id) ?? []).filter((s) => s.path !== p.path);
    return others.length ? `${word} (${[...new Set(others.map((s) => s.title))].join(', ')})` : undefined;
  };
  const withHint = (o: ChoiceOptionView, hint: string | undefined): ChoiceOptionView => (hint ? { ...o, hint } : o);
  switch (from.from) {
    case 'list': {
      // Voraussetzung über eine andere Möglichkeit derselben Wahl: nur, was bis zu dieser Stufe wirklich gewählt ist.
      const all = p.item ? d.activePicks(p.path) : d.activePicks(p.path, p.level);
      const prefix = p.path.slice(0, p.path.lastIndexOf('/') + 1);
      const others = p.item ? [] : d.listCatalog().filter((x) => x.prefix !== prefix);
      // Angeboten wird, was auf der Stufe dieser Wahl geht (beim Sprung über mehrere Stufen: die jeweilige Stufe).
      const at = p.item ? p.ctx.level : p.level;
      const out: ChoiceOptionView[] = [];
      for (const o of from.options) {
        if (!p.picked.includes(o.id)) {
          const u = prereqUnmet(o, from.options, at, all, others);
          if (u.level !== null) {
            hidden.level++;
            continue;
          }
          if (u.missing.length) {
            hidden.other++;
            continue;
          }
        }
        const v: ChoiceOptionView = { id: o.id, label: o.label || o.id };
        if (o.page) v.page = o.page;
        const lacks = prereqMissing(o, from.options, p.ctx.level, all, others);
        // Erfülltes steht nicht mehr da; fehlt etwas, bleibt der ganze Text.
        const text = o.text ? (lacks ? o.text : openOptionText(o.text, [...from.options, ...others].map((x) => x.label))) : '';
        if (text) v.note = text;
        out.push(withHint(v, lacks ?? undefined));
      }
      return out;
    }
    case 'skills':
      return (from.only?.length ? from.only : [...SKILL_KEYS])
        .map((k) => {
          const o: ChoiceOptionView = { id: k, label: skillLabel(k) };
          if (from.profOrExpertise) {
            // Schon geübt (anderswo): wird Expertise – nur ein Hinweis, kein Doppel.
            const exp = already(acc.expertise, k, 'schon Expertise');
            if (exp) return withHint(o, exp);
            const prof = (acc.profs.skill.get(k) ?? []).filter((x) => x.path !== p.path);
            return prof.length ? { ...o, note: 'schon geübt – wird Expertise' } : o;
          }
          if (from.expertise) return withHint(o, !acc.profs.skill.has(k) ? 'noch nicht geübt' : already(acc.expertise, k, 'schon Expertise'));
          return withHint(o, already(acc.profs.skill, k, 'schon geübt'));
        })
        .sort(byLabel);
    case 'abilities':
      return (from.only?.length ? from.only : [...ABILITY_KEYS]).map((k) => {
        const o: ChoiceOptionView = { id: k, label: abilityLabel(k), note: from.saveProf ? `+${from.amount} und Rettungswurf` : `+${from.amount}` };
        return from.saveProf ? withHint(o, already(acc.profs.save, k, 'Rettungswurf schon geübt')) : o;
      });
    case 'languages': {
      const keys = from.only?.length ? from.only : LANGUAGES.filter((l) => from.rare || !l.rare).map((l) => l.key);
      return keys.map((k) => withHint({ id: k, label: labelOf(LANGUAGES, k) }, already(acc.profs.language, k, 'schon bekannt'))).sort(byLabel);
    }
    case 'tools': {
      const keys = from.only?.length ? from.only : TOOLS.map((t) => t.key);
      return keys.map((k) => withHint({ id: k, label: TOOLS.some((t) => t.key === k) ? labelOf(TOOLS, k) : rules.page(k)?.title ?? k }, already(acc.profs.tool, k, 'schon geübt'))).sort(byLabel);
    }
    case 'weapons':
      return rules
        .all()
        .flatMap((w) => {
          const info = w.item?.weapon;
          if (!info || (from.categories?.length && !from.categories.includes(info.category)) || (from.melee && info.ranged)) return [];
          const o: ChoiceOptionView = { id: w.id, label: w.title, page: w.id, note: from.mastery ? (info.mastery ? `Meisterschaft: ${info.mastery}` : 'ohne Meisterschaft') : labelOf(WEAPON_CATEGORIES, info.category) };
          if (from.mastery && !acc.profs.weapon.has(w.id) && !acc.profs.weapon.has(info.category)) o.hint = 'ohne Übung';
          // Eigenschaftsfilter (Schurke: Finesse oder Leicht): andere Waffen bleiben, nur mit Hinweis.
          if (from.properties?.length && !hasProperty(info.properties, from.properties)) o.hint = `nicht ${from.properties.join(' oder ')}`;
          return [o];
        })
        .sort(byLabel);
    case 'pages': {
      const cands = pageCandidates(rules, from).filter((c) => c.id !== p.source);
      const all = p.item ? d.activePicks(p.path) : d.activePicks(p.path, p.level);
      // Talente zählen die Charakterstufe – die auf der Stufe, auf der die Wahl fällt.
      const charAt = p.item ? d.baseLevel : p.ctx.classPage ? d.charLevelAt(p.ctx.classPage, p.level) : p.level;
      const asOptions = cands.map((c) => ({ id: c.id, label: c.title }));
      // „… ein anderes Talent deiner Wahl, für das du qualifiziert bist“: ohne Kategorie stehen die Talente nach Art
      // beieinander (ab der Stufe der Epischen Gaben diese zuerst); Kampfstile nur mit dem Merkmal.
      const mixed = from.variant === 'feat' && from.featCategory === undefined;
      const style = mixed && hasFightingStyle(d);
      const kinds = mixed ? featOrder(cands, charAt) : [];
      const kindAt = (c: RulesPage): number => kinds.indexOf(headOf(c, 'feat')?.category ?? 'general');
      return (mixed ? [...cands].sort((a, b) => kindAt(a) - kindAt(b)) : cands)
        .filter((c) => {
          if (p.picked.includes(c.id)) return true;
          const feat = headOf(c, 'feat');
          if (feat) {
            if (feat.minLevel !== undefined && charAt < feat.minLevel) {
              hidden.level++;
              return false;
            }
            if (mixed && feat.category === 'fighting-style' && !style) {
              hidden.other++;
              return false;
            }
            return true;
          }
          // Andere Seiten (Anrufung als eigene Seite): Voraussetzung aus der Kurzfassung.
          const u = prereqUnmet({ id: c.id, ...(c.summary ? { text: c.summary } : {}) }, asOptions, p.ctx.classPage ? p.level : charAt, all, []);
          if (u.level !== null) hidden.level++;
          else if (u.missing.length) hidden.other++;
          else return true;
          return false;
        })
        .map((c) => {
          const o: ChoiceOptionView = { id: c.id, label: c.title, page: c.id };
          const text = c.summary ? openOptionText(c.summary, cands.map((x) => x.title)) : '';
          if (text) o.note = text;
          const feat = headOf(c, 'feat');
          if (feat) {
            if (mixed) o.group = FEAT_GROUPS[feat.category];
            if (feat.minLevel !== undefined && d.charLevel < feat.minLevel) o.hint = `Voraussetzung: ${feat.prerequisite || `min. ${feat.minLevel}. Stufe`}`;
            else {
              const rest = openPrerequisite(feat.prerequisite, feat.minLevel, feat.category === 'fighting-style' && (from.featCategory === 'fighting-style' || style), { level: d.charLevel, scores: d.scores, features: acc.features.map((x) => x.title), armor: [...acc.profs.armor.keys()] });
              if (rest) o.hint = `Voraussetzung: ${rest}`;
            }
            const taken = (acc.feats.get(c.id) ?? 0) - (p.picked.includes(c.id) ? 1 : 0);
            if (!feat.repeatable && taken > 0) o.hint = 'schon gewählt';
          }
          return o;
        });
    }
    case 'spells': {
      const cls = from.anyClass ? null : (from.classPage ?? p.ctx.param ?? p.ctx.classPage);
      // Zauber der eigenen Klasse über dem höchsten Grad mit Plätzen: nur ein Hinweis (nichts sperrt).
      // Wahl mit eigener Nutzung (Mystisches Arkanum): gewirkt ohne Platz, der Grad der Plätze sagt nichts.
      const top = p.ctx.classPage && (cls === p.ctx.classPage || from.always) && !from.uses ? highestSlotLevel(rules.page(p.ctx.classPage)?.levels, p.ctx.level) : null;
      const more = cls !== null && p.ctx.level >= (from.alsoFrom ?? 1) ? from.alsoClasses ?? [] : [];
      const cands = spellCandidates(rules, cls === null ? null : [cls, ...more], from.minLevel, from.maxLevel, { schools: from.schools, ritual: from.ritual === true });
      // Alle Möglichkeiten desselben Grades: der Zusatz „Zaubertrick“ bzw. „1. Grad“ sagt nichts.
      if (from.owned) {
        const have = new Set(acc.spells.map((x) => x.page));
        return cands.filter((s) => have.has(s.id) || p.picked.includes(s.id)).map((s) => ({ id: s.id, label: s.title, page: s.id, ...(have.has(s.id) ? {} : { hint: 'nicht mehr bekannt' }) }));
      }
      const oneGrade = new Set(cands.map((s) => s.spell?.level ?? 0)).size <= 1;
      return cands.map((s) => {
        const o: ChoiceOptionView = { id: s.id, label: s.title, page: s.id };
        if (!oneGrade) o.note = spellNote(s.spell?.level ?? 0);
        const sources = acc.spells.filter((x) => x.page === s.id).length - (p.picked.includes(s.id) ? 1 : 0);
        if (top !== null && (s.spell?.level ?? 0) > top) o.hint = 'Grad noch nicht erreicht';
        if (sources > 0) o.hint = 'schon bekannt';
        return o;
      });
    }
  }
}

/** Offene Wahlen für den Assistenten (`missing > 0`, nicht optional), optional nur eines Schritts. */
/** Alle Male einer Wahl (Seite, Kennung, Stufe) – bei gewährten Seiten eines je Gewährung (B.choice mit Mal). */
export function choicesAt(d: Derived, page: string, choiceId: string, level: number): ChoiceState[] {
  const plain = B.choice(page, choiceId, level);
  return d.choices.filter((c) => c.path === plain || c.path.startsWith(`${plain}-`));
}

export function openChoices(d: Derived, step?: BuildStep): ChoiceState[] {
  return d.choices.filter((c) => c.missing > 0 && !c.choice.optional && (step === undefined || c.step === step));
}

// ---------------------------------------------------------------- Werte nach Feldkennung

const abilityNames = (k: AbilityKey): string[] => {
  const a = ABILITIES.find((x) => x.key === k);
  return a ? [a.short, a.label] : [k];
};

/** Namen, an denen eine eigene Feldliste die Felder erkennt (wie im Bogen). */
function keyNames(key: DerivedKey): string[] {
  switch (key) {
    case 'level':
      return ['Stufe'];
    case 'size':
      return ['Größe'];
    case 'ac':
      return ['RK', 'Rüstungsklasse'];
    case 'hp':
      return ['TP', 'Trefferpunkte'];
    case 'hit-dice':
      return ['Trefferpunktewürfel', 'Trefferwürfel'];
    case 'speed':
      return ['Bewegungsrate', 'Bewegung', 'Tempo'];
    case 'languages':
      return ['Sprachen'];
    case 'proficiencies':
      return ['Übungen'];
  }
  if ((ABILITY_KEYS as readonly string[]).includes(key)) return abilityNames(key as AbilityKey);
  const save = /^(str|dex|con|int|wis|cha)-save-prof$/.exec(key);
  if (save) return abilityNames(save[1] as AbilityKey).map((n) => `${n}-RW geübt`);
  const skill = /^skill-(.+)-prof$/.exec(key);
  if (skill) return [`${skillLabel(skill[1] ?? '')} geübt`];
  return [];
}

/** Ein Wert passend zur Art des Feldes (Vorrat ↔ Zahl ↔ Text). */
function fitValue(field: StatField, v: StatValue): StatValue | undefined {
  if (field.type === 'formula') return undefined;
  if (field.type === 'pool') return typeof v === 'object' ? v : typeof v === 'number' ? { cur: v, max: v } : undefined;
  if (field.type === 'number') return typeof v === 'object' ? v.max : v;
  return typeof v === 'object' ? `${v.cur} / ${v.max}` : String(v);
}

/**
 * Werte der Ableitung nach Feldkennung der Feldliste „Spielerfigur“ (findField wie im Bogen: feste Kennung, sonst Name).
 * Felder, die die Liste nicht hat, fallen weg; Rechnungsfelder bekommen nie einen Wert.
 */
export function derivedFieldValues(fields: readonly StatField[], d: Derived): Record<string, StatValue> {
  const out: Record<string, StatValue> = {};
  for (const [key, v] of Object.entries(d.values) as [DerivedKey, StatValue | undefined][]) {
    if (v === undefined) continue;
    const field = findField(fields, key, keyNames(key)) ?? (key === 'hp' ? lifeField(fields) ?? null : null);
    if (!field) continue;
    const fitted = fitValue(field, v);
    if (fitted !== undefined) out[field.id] = fitted;
  }
  return out;
}

// ---------------------------------------------------------------- Eingaben des Assistenten → Änderungen

/** Klasse auf Stufe 1 wählen bzw. wechseln (lvl/1 = {cls, hp: null}); Wahlen der alten Klasse bleiben gespeichert. */
export function chooseClassChanges(e: CharEntries, classPage: string): CharChanges {
  const cur = buildView(e).levels[0];
  if (cur && cur.cls === classPage) return {};
  return { [B.level(1)]: { cls: classPage, hp: null } };
}

/** Klasse entfernen (× am Klassennamen): alle Stufen werden Grabsteine; die Wahlen bleiben gespeichert. */
export function clearClassChanges(e: CharEntries): CharChanges {
  const out: CharChanges = {};
  for (const [path, entry] of Object.entries(e)) if (/^lvl\/[1-9][0-9]{0,2}$/.test(path) && entry.v !== null) out[path] = null;
  return out;
}

/** Eine Wahl setzen (Liste der Kennungen, bei Attributen mit Wiederholung); leer = Grabstein. */
export function choiceChanges(path: string, picked: readonly string[]): CharChanges {
  // Die Unterklasse steht als Text unter `sub/<Klasse>` (eine Seite), nicht als Liste.
  if (parseBuildPath(path)?.kind === 'subclass') return { [path]: picked[picked.length - 1] ?? null };
  return { [path]: picked.length ? [...picked] : null };
}

/**
 * Ein Auswahlfeld einer Wahl setzen (der Assistent zeigt je Stück ein Feld): Feld `slot` bekommt `id` (null = leeren).
 * Leere Felder fallen weg; die Reihenfolge der übrigen bleibt.
 */
export function choiceSlotChanges(c: Pick<ChoiceState, 'path' | 'picked' | 'count'>, slot: number, id: string | null): CharChanges {
  const slots: (string | null)[] = Array.from({ length: Math.max(c.count, c.picked.length, slot + 1) }, (_, i) => c.picked[i] ?? null);
  slots[slot] = id;
  return choiceChanges(c.path, slots.filter((x): x is string => x !== null));
}

/** Eine Möglichkeit an- oder abwählen (Liste mit Häkchen); mehr als `count` verdrängt die zuerst gewählte. */
export function toggleChoiceChanges(c: Pick<ChoiceState, 'path' | 'picked' | 'count'>, id: string): CharChanges {
  if (c.picked.includes(id)) return choiceChanges(c.path, c.picked.filter((x) => x !== id));
  const next = [...c.picked, id];
  return choiceChanges(c.path, c.count > 0 && next.length > c.count ? next.slice(next.length - c.count) : next);
}

const liveNum = (e: CharEntries, path: string): number => {
  const v: Json | undefined = e[path]?.v;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
};

/**
 * Welche Waffen der Startausrüstung gleich in der Hand liegen: die erste Nahkampfwaffe – mit einem Schild (hier oder schon
 * angelegt) keine zweihändige –, bei einer leichten auch die zweite leichte; ohne Nahkampfwaffe die erste andere. Liegt
 * schon eine Waffe an (aus der anderen Quelle oder von Hand), bleibt alles liegen.
 */
function startWeapons(rules: RulesLookup, e: CharEntries, sourcePage: string, items: readonly EquipItem[]): ReadonlySet<number> {
  const pageOf = (id: string | undefined): RulesPage | undefined => (id ? rules.page(id) : undefined);
  const own = `inv/${equipItemPrefix(sourcePage)}`;
  const worn = Object.entries(e).flatMap(([path, x]) => {
    const m = /^(inv\/[^/]+)\/eq$/.exec(path);
    if (!m || x.v !== true || path.startsWith(own)) return [];
    const ref = e[`${m[1]}/ref`]?.v ?? e[`${m[1]}/base`]?.v;
    const item = typeof ref === 'string' ? pageOf(ref)?.item : undefined;
    return item ? [item] : [];
  });
  if (worn.some((x) => x.weapon)) return new Set();
  const shield = [...worn, ...items.map((it) => pageOf(it.page)?.item)].some((x) => x?.armor?.type === 'shield');
  const weapons = items.flatMap((it, i) => {
    const w = pageOf(it.page)?.item?.weapon;
    return w ? [{ i, qty: it.qty, ranged: w.ranged, tr: weaponTraits(w.properties) }] : [];
  });
  const fits = weapons.filter((w) => !shield || !w.tr.twoHanded);
  const first = fits.find((w) => !w.ranged) ?? fits[0] ?? weapons[0];
  if (!first) return new Set();
  const second = first.tr.light && first.qty < 2 && !shield ? fits.find((w) => w !== first && w.tr.light && !w.ranged) : undefined;
  return new Set(second ? [first.i, second.i] : [first.i]);
}

/** Seite, die diese Geschosse als Zweitnamen führt („Pfeile“ → „Geschosse“); null = keine. */
function ammoPageOf(rules: RulesLookup, name: string): string | null {
  if (!ammoOf(name)) return null;
  return rules.all().find((x) => x.item && (x.aliases ?? []).some((a) => normalize(a) === normalize(name)))?.id ?? null;
}

/**
 * Startausrüstung wählen: alte Gegenstände dieser Quelle (equipItemPrefix) werden Grabsteine, neue kommen mit fester
 * Kennung (equipItemId) und Verweis auf ihre Seite; Gold wird als Unterschied auf st/gp verrechnet (alte Möglichkeit
 * abziehen, neue dazu – nie unter 0). Rüstung, Schild (je das erste Stück) und die erste passende Waffe werden gleich angelegt. Dieselbe Wahl
 * noch einmal ändert nichts.
 */
export function equipChanges(rules: RulesLookup, e: CharEntries, sourcePage: string, pick: EquipPick | null): CharChanges {
  const old = buildView(e).equip[sourcePage] ?? null;
  if (old === pick) return {};
  const h = headRule(rules.page(sourcePage));
  const options = h && (h.rule.variant === 'class' || h.rule.variant === 'background') ? h.rule.equipment : [];
  const out: CharChanges = {};
  const prefix = `inv/${equipItemPrefix(sourcePage)}`;
  for (const [path, entry] of Object.entries(e)) if (path.startsWith(prefix) && entry.v !== null) out[path] = null;
  const chosen = pick && pick !== 'gold' ? options.find((o) => o.id === pick) : undefined;
  const variant = toolVariants(e, sourcePage);
  const sameTool = pickedTool(e, sourcePage);
  const toolPage = sameTool ? rules.all().find((x) => x.item && normalize(x.title) === normalize(sameTool)) : undefined;
  let body = false;
  let shield = false;
  const items = mergeEquipItems(chosen?.items ?? []);
  const held = startWeapons(rules, e, sourcePage, items);
  items.forEach((it, i) => {
    const id = equipItemId(sourcePage, i);
    // „Pfeile“ stehen ohne Seite in der Ausrüstung: die Seite mit diesem Zweitnamen (Geschosse) gehört dazu.
    const ammo = it.page ? null : ammoPageOf(rules, it.name);
    const page = it.page ? rules.page(it.page) : undefined;
    // Der Name aus der Ausrüstung ("Buch (Gebete)") sagt mehr als der Seitentitel ("Buch").
    const name = it.name.trim() || page?.title || it.name;
    // „Spielset“ in der Ausrüstung folgt der Wahl derselben Quelle („Spielset: Würfel“).
    // „Artisan's Tools (same as above)“, „Handwerkszeug oder Musikinstrument“: das Werkzeug, das dieselbe Quelle wählen
    // ließ (mit seiner Seite: Gewicht, Kosten); ohne Wahl bleibt der Platzhalter.
    const follows = sameTool !== null && !it.page && (SAME_AS_ABOVE.test(name) || ANY_TOOL.test(name));
    out[P.item(id, 'name')] = variant.get(normalize(name)) ?? (follows ? sameTool : name);
    out[P.item(id, 'qty')] = it.qty;
    const ref = it.page ?? (follows ? toolPage?.id : ammo ?? undefined);
    if (ref) out[P.item(id, 'ref')] = ref;
    const armor = page?.item?.armor;
    if (armor && (armor.type === 'shield' ? !shield : !body)) {
      out[P.item(id, 'eq')] = true;
      if (armor.type === 'shield') shield = true;
      else body = true;
    }
    if (held.has(i)) out[P.item(id, 'eq')] = true;
  });
  const before = liveNum(e, P.state('gp'));
  // Abgezogen wird, was die alte Wahl wirklich gutgeschrieben hat (gemerkt); ältere Figuren: nach den Möglichkeiten.
  const credited = e[B.equipGold(sourcePage)]?.v;
  const oldGold = old === null ? 0 : typeof credited === 'number' && Number.isFinite(credited) && credited >= 0 ? credited : equipGold(options, old);
  const newGold = equipGold(options, pick);
  const gp = Math.max(0, before - oldGold + newGold);
  if (gp !== before) out[P.state('gp')] = gp > 0 ? gp : null;
  if (pick !== null || credited !== undefined) out[B.equipGold(sourcePage)] = pick !== null ? newGold : null;
  out[B.equip(sourcePage)] = pick;
  return out;
}

/** Platzhalter der Startausrüstung für das gewählte Werkzeug („Handwerkszeug oder Musikinstrument“). */
const ANY_TOOL = /^(?:handwerks?zeug|handwerkerwerkzeug|artisan[’']s tools?)\s+(?:oder|or)\s+(?:ein\s+|a\s+)?(?:musikinstrument|musical instrument)\b/i;

/** Das eine Werkzeug, das eine Quelle wählen ließ (Bezeichnung) – für „(same as above)“; mehrere oder keins = null. */
function pickedTool(e: CharEntries, sourcePage: string): string | null {
  const prefix = `choice/${sourcePage}/`;
  const labels = new Set<string>();
  for (const [path, entry] of Object.entries(e)) {
    if (!path.startsWith(prefix) || !Array.isArray(entry.v)) continue;
    for (const id of entry.v) {
      const label = typeof id === 'string' ? TOOLS.find((t) => t.key === id)?.label : undefined;
      if (label) labels.add(label);
    }
  }
  return labels.size === 1 ? [...labels][0]! : null;
}

/**
 * Gegenstände der Startausrüstung einer Quelle, die schon von Hand im Inventar stehen (gleicher Name oder dieselbe
 * Seite, nicht aus einer Startausrüstung) – nur für einen Hinweis vor der Wahl; nichts wird zusammengelegt.
 */
export function equipAlreadyOwned(rules: RulesLookup, e: CharEntries, sourcePage: string): string[] {
  const h = headRule(rules.page(sourcePage));
  const options = h && (h.rule.variant === 'class' || h.rule.variant === 'background') ? h.rule.equipment : [];
  if (!options.length) return [];
  const own = viewOf(e).inventory.filter((it) => !/^eq[0-9a-z]+(-\d+)+$/.test(it.id));
  const out: string[] = [];
  for (const o of options) {
    for (const it of o.items) {
      const title = it.page ? rules.page(it.page)?.title : undefined;
      const names = new Set([it.name, title ?? ''].map((n) => normalize(n.trim())).filter(Boolean));
      const hit = own.find((x) => (it.page && x.ref === it.page) || names.has(normalize(x.name.trim())));
      if (hit && !out.includes(hit.name)) out.push(hit.name);
    }
  }
  return out;
}

/**
 * Gewählte Werkzeug-Varianten einer Quelle („Spielset: Würfel“), nach der Art („spielset“) – damit die Ausrüstung den
 * gewählten Namen trägt statt den allgemeinen aus dem Buch.
 */
export function toolVariants(e: CharEntries, sourcePage: string): Map<string, string> {
  const out = new Map<string, string>();
  const prefix = `choice/${sourcePage}/`;
  for (const [path, entry] of Object.entries(e)) {
    if (!path.startsWith(prefix) || !Array.isArray(entry.v)) continue;
    for (const id of entry.v) {
      const label = typeof id === 'string' ? TOOLS.find((t) => t.key === id)?.label : undefined;
      const at = label ? label.indexOf(': ') : -1;
      if (label && at > 0) out.set(normalize(label.slice(0, at)), label);
    }
  }
  return out;
}

/** Gleiche Gegenstände einer Möglichkeit (gleiche Seite bzw. gleicher Name) zusammenfassen: Anzahl statt zwei Zeilen. */
export function mergeEquipItems(items: readonly EquipItem[]): EquipItem[] {
  const out: EquipItem[] = [];
  const at = new Map<string, number>();
  for (const it of items) {
    const key = `${it.page ?? ''}|${normalize(it.name.trim())}`;
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push({ ...it });
    } else out[i] = { ...out[i]!, qty: out[i]!.qty + it.qty };
  }
  return out;
}

/**
 * TP-Höchstwert insgesamt festhalten („Fertig“ im Bau und im Aufstieg): der geltende `hp/<n>` bekommt den Anteil ohne
 * Würfel, der jetzt darin steckt (`{max, bonus}`), damit spätere Änderungen an Kon, Gegenständen … wie gewohnt auf alle
 * Stufen wirken. Werte über der jetzigen Stufe (Zielstufe im Assistenten wieder gesenkt) gehen weg. Die TP-Höchstzahl
 * ändert sich dabei nicht.
 */
export function settleHpTotalChanges(d: Derived, e: CharEntries): CharChanges {
  const out: CharChanges = {};
  const v = buildView(e);
  for (const n of Object.keys(v.hpTotals).map(Number)) if (n > v.levels.length) out[B.hpTotal(n)] = null;
  const t = d.hp.total;
  if (t && t.bonus === undefined && d.hp.totalBonus !== undefined && v.hpTotals[t.upTo] === t.max) out[B.hpTotal(t.upTo)] = { max: t.max, bonus: d.hp.totalBonus };
  return out;
}

/**
 * „Zum Bogen“: st/built = true und – wenn noch keine eigenen TP stehen – v/<TP-Feld> = {cur: max, max} der Ableitung,
 * damit der Spieltisch (lifeOfPage) und Weltwerk die TP sofort sehen. Stehen schon volle TP (unverletzt, etwa vom
 * ersten „Zum Bogen“ vor einem Klassenwechsel), folgen sie dem neuen Höchstwert; verletzte bleiben, wie sie sind.
 */
export function finishBuildChanges(fields: readonly StatField[], d: Derived, e: CharEntries): CharChanges {
  const out: CharChanges = { [B.built]: true, ...settleHpTotalChanges(d, e) };
  const field = findField(fields, 'hp', ['TP', 'Trefferpunkte']) ?? lifeField(fields) ?? null;
  if (field && d.hp.max > 0) {
    const own = e[P.value(field.id)]?.v;
    const full = (v: Json | undefined): boolean => typeof v === 'object' && v !== null && !Array.isArray(v) && typeof v['cur'] === 'number' && v['cur'] === v['max'] && v['max'] !== d.hp.max;
    if (own === undefined || own === null || full(own)) out[P.value(field.id)] = field.type === 'pool' ? { cur: d.hp.max, max: d.hp.max } : d.hp.max;
  }
  return out;
}

// ---------------------------------------------------------------- Attribute (Schritt 4)

/** Kosten eines Werts im Punktekauf (8–15); null = außerhalb. */
export const pointBuyCost = (score: number): number | null => POINT_BUY_COST[score] ?? null;

/** Verbrauchte Punkte (fehlende Werte zählen als 8); null, wenn ein Wert außerhalb 8–15 liegt. */
export function pointBuySpent(base: Partial<Record<AbilityKey, number>>): number | null {
  let sum = 0;
  for (const k of ABILITY_KEYS) {
    const c = pointBuyCost(base[k] ?? 8);
    if (c === null) return null;
    sum += c;
  }
  return sum;
}

/** Werte der Standardreihe, die noch frei sind (jeder Wert einmal). */
export function standardArrayLeft(base: Partial<Record<AbilityKey, number>>): number[] {
  const left = [...STANDARD_ARRAY];
  for (const k of ABILITY_KEYS) {
    const v = base[k];
    const i = v === undefined ? -1 : left.indexOf(v);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
}

/** Ruhige Hinweise zum Verfahren (nie gesperrt): zu viele Punkte, doppelte Werte der Reihe, Werte ohne Wurf. */
export function abilityMethodHints(e: CharEntries): string[] {
  const v = buildView(e);
  const hints: string[] = [];
  const set = ABILITY_KEYS.filter((k) => v.base[k] !== undefined);
  const fromPool = (pool: number[], what: (k: AbilityKey, n: number) => string) => {
    for (const k of set) {
      const n = v.base[k]!;
      const i = pool.indexOf(n);
      if (i < 0) hints.push(what(k, n));
      else pool.splice(i, 1);
    }
  };
  const method = abilityMethodOf(v);
  if (method === 'pointbuy') {
    const spent = pointBuySpent(v.base);
    if (spent === null) hints.push('Punktekauf: Werte nur von 8 bis 15.');
    else if (spent > POINT_BUY_BUDGET) hints.push(`Punktekauf: ${spent - POINT_BUY_BUDGET} Punkte zu viel.`);
  }
  if (method === 'standard') fromPool([...STANDARD_ARRAY], (k, n) => `Standardreihe: ${abilityLabel(k)} ${n} passt nicht (15, 14, 13, 12, 10, 8 je einmal).`);
  if (method === 'roll' && v.rolls.length) fromPool([...v.rolls], (k, n) => `Würfeln: ${abilityLabel(k)} ${n} ist keiner der Würfe.`);
  if (v.method && set.length < ABILITY_KEYS.length) hints.push(`Noch ${ABILITY_KEYS.length - set.length} Attribute ohne Wert.`);
  return hints;
}

/** Ein Attribut mit 4W6 würfeln, den niedrigsten weg (`rand` liefert 0 ≤ x < 1). */
export function roll4d6(rand: () => number): { dice: number[]; total: number } {
  const dice = Array.from({ length: 4 }, () => 1 + Math.min(5, Math.floor(rand() * 6)));
  const sorted = [...dice].sort((a, b) => a - b);
  return { dice, total: sorted.slice(1).reduce((s, x) => s + x, 0) };
}

/** Verfahren wechseln: Grundwerte bleiben stehen (nie Daten verlieren); Punktekauf füllt Leeres mit 8. */
export function abilityMethodChanges(e: CharEntries, method: AbilityMethod): CharChanges {
  const v = buildView(e);
  const out: CharChanges = { [B.abilityMethod]: method };
  if (method === 'pointbuy') for (const k of ABILITY_KEYS) if (v.base[k] === undefined) out[B.abilityBase(k)] = 8;
  return out;
}

/** Grundwert setzen (null = leeren). */
export function abilityBaseChanges(k: AbilityKey, score: number | null): CharChanges {
  return { [B.abilityBase(k)]: score === null || !Number.isFinite(score) ? null : Math.round(score) };
}

/** Grundwert im Assistenten setzen: ist noch kein Verfahren gewählt, wird die Vorbelegung (Standardreihe) mitgespeichert. */
export function abilityScoreChanges(e: CharEntries, k: AbilityKey, score: number | null): CharChanges {
  const v = buildView(e);
  return { ...(v.method === null && score !== null ? { [B.abilityMethod]: abilityMethodOf(v) } : {}), ...abilityBaseChanges(k, score) };
}

/** Zusatzbonus der Rechentafel setzen (0 = leeren). */
export function abilityBonusChanges(k: AbilityKey, bonus: number): CharChanges {
  return { [B.abilityBonus(k)]: Number.isFinite(bonus) && bonus !== 0 ? Math.round(bonus) : null };
}

/** Gewürfelte Summen merken (nur zum Ansehen und für Hinweise). */
export function rollsChanges(totals: readonly number[]): CharChanges {
  return { [B.abilityRolls]: totals.length ? [...totals] : null };
}

// ---------------------------------------------------------------- Listen im Assistenten

/** Kopf-Bausteine einer Sorte als Liste mit Suche, gruppiert wie in der App: „Eigenes“ und „Regelwerk“ (übernommen). */
export function ruleList(rules: RulesLookup, variant: RuleVariant, query = ''): { group: 'Regelwerk' | 'Eigenes'; pages: RulesPage[] }[] {
  const q = normalize(query.trim());
  const hits = rules
    .withVariant(variant)
    .filter((p) => headRule(p)?.rule.variant === variant && (q === '' || normalize(p.title).includes(q) || (p.aliases ?? []).some((a) => normalize(a).includes(q))));
  const groups: { group: 'Regelwerk' | 'Eigenes'; pages: RulesPage[] }[] = [
    { group: 'Eigenes', pages: hits.filter((p) => !p.source) },
    { group: 'Regelwerk', pages: hits.filter((p) => p.source) },
  ];
  return groups.filter((g) => g.pages.length);
}

// ---------------------------------------------------------------- Für den Bogen (domain/sheet)
/**
 * Was der Bogen von der Ableitung braucht – klein und ohne Regelwerk, damit sheetModel rein bleibt. Entsteht mit
 * sheetDerived aus Derived und den Feldern der Feldliste „Spielerfigur“.
 */
export interface SheetDerived {
  /** Werte nach Feldkennung (derivedFieldValues). Eigene Werte `v/<Feld>` gehen immer vor. */
  values: Record<string, StatValue>;
  /** Kopfzeile, wenn der Spieler dort nichts Eigenes eingetragen hat (st/species, st/class, st/background). */
  identity: Derived['identity'];
  /** Zusätzliche Sinne („Dunkelsicht 18 m“) für den Abschnitt Sinne. */
  senses: string[];
  /** Verteidigung („Resistenz: Schall“) für den Abschnitt Verteidigung/Zustände. */
  defenses: string[];
  /** Karten im Reiter Merkmale: Titel, Quelle, Stufe, Seite (für den Regeltext). */
  features: { page: string; title: string; source: string; level: number }[];
  /** Zauber (Seiten) mit Art – für den Reiter Zauber, solange es keinen eigenen gibt unter Merkmale. */
  spells: { page: string; title: string; mode: 'prepared' | 'known' }[];
  /** Offene Wahlen (Anzahl) – „Charakterbau: 2 offene Wahlen“ im Kopf des Bogens. */
  open: number;
  hints: string[];
  /** Spielteil (Angriffe, Plätze, Nutzungen, Verteidigung mit Herkunft …) – füllt `derivePlay` (domain/sheetPlay). */
  play?: DerivedPlay;
  /** Charakterstufe und geltender TP-Höchstwert insgesamt (`hp/<n>`) – für das TP-Fenster; fehlt ohne Charakterbau. */
  hpTotal?: { level: number; total: { max: number; upTo: number } | null; bonus: number };
}

/** Was der Bogen von der Ableitung braucht (Werte nach Feldkennung, Kopf, Sinne, Verteidigung, Merkmale, Zauber). */
export function sheetDerived(fields: readonly StatField[], d: Derived, rules: RulesLookup, e?: CharEntries): SheetDerived {
  const title = (id: string): string => rules.page(id)?.title ?? id;
  // Eigene Feldliste: die Stufe steht dort unter anderer Kennung (die feste prüft schon deriveCharacter).
  const hints = [...d.hints];
  const lf = e && d.level > 0 ? findField(fields, 'level', keyNames('level')) : undefined;
  if (e && lf && lf.id !== LEVEL_FIELD) {
    const n = ownNumber(e[P.value(lf.id)]?.v);
    if (n !== null && n !== d.level) hints.push(levelMismatchHint(n, d.level));
  }
  const resist = d.resist.filter((r) => !r.immune).map((r) => labelOf(DAMAGE_TYPES, r.damage));
  const immune = d.resist.filter((r) => r.immune).map((r) => labelOf(DAMAGE_TYPES, r.damage));
  const defenses: string[] = [];
  if (resist.length) defenses.push(`Resistenz: ${resist.join(', ')}`);
  if (immune.length) defenses.push(`Immunität: ${immune.join(', ')}`);
  return {
    values: derivedFieldValues(fields, d),
    identity: d.identity,
    senses: d.senses.map((s) => `${labelOf(SENSES, s.sense)} ${meters(s.meters)}`),
    defenses,
    features: d.features.filter((f) => f.source !== BASE_SOURCE).map((f) => ({ page: f.page, title: f.title, source: title(f.source), level: f.level })),
    spells: dedupe(d.spells, (s) => `${s.page}|${s.mode}`).map((s) => ({ page: s.page, title: title(s.page), mode: s.mode })),
    open: openChoices(d).length,
    hints,
    play: derivePlay(d, rules),
    ...(d.level > 0 ? { hpTotal: { level: d.level, total: d.hp.total ? { max: d.hp.total.max, upTo: d.hp.total.upTo } : null, bonus: d.hp.bonus } } : {}),
  };
}

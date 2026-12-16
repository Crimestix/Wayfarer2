/**
 * Regelbausteine (Block `kind: 'rule'`): was eine Regelseite für den Charakterbau bedeutet – Klasse, Unterklasse,
 * Spezies, Hintergrund, Talent oder Fähigkeit. Der Seitentext bleibt der Regeltext, den Spieler lesen; der Baustein
 * sagt nur, was der Charakterbau daraus macht (Trefferwürfel, Wahlen, Wirkungen). Eigenes und übernommenes SRD sehen
 * gleich aus und sind gleich mächtig.
 *
 * Erstmal nur D&D 5E 2024 (Entscheidung 4): die Listen unten (Attribute, Fertigkeiten, Rüstungsarten, Sprachen …)
 * stehen fest im Code. Unbekannte Kennungen (eine eigene Sprache „Elarisch“, ein eigenes Werkzeug) sind erlaubt und
 * werden so gezeigt, wie sie geschrieben sind – nichts sperrt.
 *
 * Diese Datei: nur Typen, Konstanten und Wiederbeleber. Vertrag in docs/charakterbau.md („Vertrag Charakterbau“).
 */
import { ABILITIES, SKILLS, type AbilityKey } from './sheet';

export type { AbilityKey };

// ---------------------------------------------------------------- 5E-Listen (fest, Entscheidung 4)

export const ABILITY_KEYS: readonly AbilityKey[] = ABILITIES.map((a) => a.key);

/** Kennung einer der 18 Fertigkeiten (`SKILLS` in domain/sheet: 'acrobatics' … 'survival'). */
export type SkillKey = string;
export const SKILL_KEYS: readonly SkillKey[] = SKILLS.map((s) => s.key);

export type ArmorKey = 'light' | 'medium' | 'heavy' | 'shield';
export const ARMOR_TRAINING: readonly { key: ArmorKey; label: string }[] = [
  { key: 'light', label: 'Leichte Rüstung' },
  { key: 'medium', label: 'Mittelschwere Rüstung' },
  { key: 'heavy', label: 'Schwere Rüstung' },
  { key: 'shield', label: 'Schilde' },
];

/** Waffenkategorien; eine einzelne Waffe ist die Kennung ihrer Seite (Gegenstände). */
export type WeaponCategory = 'simple' | 'martial';
export const WEAPON_CATEGORIES: readonly { key: WeaponCategory; label: string }[] = [
  { key: 'simple', label: 'Einfache Waffen' },
  { key: 'martial', label: 'Kriegswaffen' },
];

/** Werkzeuge wie im SRD 5.2.1 (Schlüssel = Slug der Ausrüstung, Namen wie in content/srd-5.2.1/de/equipment.json). */
export const TOOLS: readonly { key: string; label: string }[] = [
  { key: 'alchemists-supplies', label: 'Alchemistenausrüstung' },
  { key: 'brewers-supplies', label: 'Brauereizubehör' },
  { key: 'calligraphers-supplies', label: 'Kalligrafiewerkzeug' },
  { key: 'carpenters-tools', label: 'Schreinerwerkzeug' },
  { key: 'cartographers-tools', label: 'Kartografenwerkzeug' },
  { key: 'cobblers-tools', label: 'Schusterwerkzeug' },
  { key: 'cooks-utensils', label: 'Kochutensilien' },
  { key: 'glassblowers-tools', label: 'Glasbläserwerkzeug' },
  { key: 'jewelers-tools', label: 'Juwelierwerkzeug' },
  { key: 'leatherworkers-tools', label: 'Ledererwerkzeug' },
  { key: 'masons-tools', label: 'Maurerwerkzeug' },
  { key: 'painters-supplies', label: 'Malutensilien' },
  { key: 'potters-tools', label: 'Töpferwerkzeug' },
  { key: 'smiths-tools', label: 'Schmiedewerkzeug' },
  { key: 'tinkers-tools', label: 'Tüftlerwerkzeug' },
  { key: 'weavers-tools', label: 'Weberwerkzeug' },
  { key: 'woodcarvers-tools', label: 'Holzschnitzwerkzeug' },
  { key: 'disguise-kit', label: 'Verkleidungsausrüstung' },
  { key: 'forgery-kit', label: 'Fälscherausrüstung' },
  { key: 'gaming-set', label: 'Spielset' },
  { key: 'gaming-set-dragonchess', label: 'Spielset: Drachenschach' },
  { key: 'gaming-set-three-dragon-ante', label: 'Spielset: Drei-Drachen-Ante' },
  { key: 'gaming-set-playing-cards', label: 'Spielset: Spielkarten' },
  { key: 'gaming-set-dice', label: 'Spielset: Würfel' },
  { key: 'herbalism-kit', label: 'Kräuterkundeausrüstung' },
  { key: 'musical-instrument', label: 'Musikinstrument' },
  { key: 'navigators-tools', label: 'Navigationswerkzeug' },
  { key: 'poisoners-kit', label: 'Giftmischerausrüstung' },
  { key: 'thieves-tools', label: 'Diebeswerkzeug' },
];

/** Sprachen (SRD 5.2.1, Namen wie im deutschen Text). `rare` = Tabelle „Seltene Sprachen“. */
export const LANGUAGES: readonly { key: string; label: string; rare?: true }[] = [
  { key: 'common', label: 'Gemeinsprache' },
  { key: 'common-sign', label: 'Gebärden-Gemeinsprache' },
  { key: 'draconic', label: 'Drakonisch' },
  { key: 'dwarvish', label: 'Zwergisch' },
  { key: 'elvish', label: 'Elfisch' },
  { key: 'giant', label: 'Riesisch' },
  { key: 'gnomish', label: 'Gnomisch' },
  { key: 'goblin', label: 'Goblinisch' },
  { key: 'halfling', label: 'Halblingisch' },
  { key: 'orc', label: 'Orkisch' },
  { key: 'abyssal', label: 'Abyssisch', rare: true },
  { key: 'celestial', label: 'Celestisch', rare: true },
  { key: 'deep-speech', label: 'Tiefensprache', rare: true },
  { key: 'druidic', label: 'Druidisch', rare: true },
  { key: 'infernal', label: 'Infernalisch', rare: true },
  { key: 'primordial', label: 'Urtümlich', rare: true },
  { key: 'sylvan', label: 'Sylvanisch', rare: true },
  { key: 'thieves-cant', label: 'Diebessprache', rare: true },
  { key: 'undercommon', label: 'Gemeinsprache der Unterreiche', rare: true },
];

export type DamageType =
  | 'acid' | 'bludgeoning' | 'cold' | 'fire' | 'force' | 'lightning' | 'necrotic'
  | 'piercing' | 'poison' | 'psychic' | 'radiant' | 'slashing' | 'thunder';
export const DAMAGE_TYPES: readonly { key: DamageType; label: string }[] = [
  { key: 'acid', label: 'Säure' },
  { key: 'bludgeoning', label: 'Wucht' },
  { key: 'cold', label: 'Kälte' },
  { key: 'fire', label: 'Feuer' },
  { key: 'force', label: 'Energie' },
  { key: 'lightning', label: 'Blitz' },
  { key: 'necrotic', label: 'Nekrotisch' },
  { key: 'piercing', label: 'Stich' },
  { key: 'poison', label: 'Gift' },
  { key: 'psychic', label: 'Psychisch' },
  { key: 'radiant', label: 'Gleißend' },
  { key: 'slashing', label: 'Hieb' },
  { key: 'thunder', label: 'Schall' },
];

export type SenseKey = 'darkvision' | 'blindsight' | 'tremorsense' | 'truesight';
export const SENSES: readonly { key: SenseKey; label: string }[] = [
  { key: 'darkvision', label: 'Dunkelsicht' },
  { key: 'blindsight', label: 'Blindsicht' },
  { key: 'tremorsense', label: 'Erschütterungssinn' },
  { key: 'truesight', label: 'Wahrer Blick' },
];

export type SpeedMode = 'walk' | 'fly' | 'swim' | 'climb' | 'burrow';
export const SPEED_MODES: readonly { key: SpeedMode; label: string }[] = [
  { key: 'walk', label: 'Gehen' },
  { key: 'fly', label: 'Fliegen' },
  { key: 'swim', label: 'Schwimmen' },
  { key: 'climb', label: 'Klettern' },
  { key: 'burrow', label: 'Graben' },
];

export type SizeKey = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';
export const SIZES: readonly { key: SizeKey; label: string }[] = [
  { key: 'tiny', label: 'Winzig' },
  { key: 'small', label: 'Klein' },
  { key: 'medium', label: 'Mittelgroß' },
  { key: 'large', label: 'Groß' },
  { key: 'huge', label: 'Riesig' },
  { key: 'gargantuan', label: 'Gigantisch' },
];

export type FeatCategory = 'origin' | 'general' | 'fighting-style' | 'epic-boon';
export const FEAT_CATEGORIES: readonly { key: FeatCategory; label: string }[] = [
  { key: 'origin', label: 'Herkunftstalent' },
  { key: 'general', label: 'Allgemeines Talent' },
  { key: 'fighting-style', label: 'Kampfstil' },
  { key: 'epic-boon', label: 'Epische Gabe' },
];

/** Die 14 Zustände (2024); Erschöpfung zählt eigens in Stufen. Namen wie im deutschen SRD. */
export type ConditionKey =
  | 'blinded' | 'charmed' | 'deafened' | 'frightened' | 'grappled' | 'incapacitated' | 'invisible'
  | 'paralyzed' | 'petrified' | 'poisoned' | 'prone' | 'restrained' | 'stunned' | 'unconscious';
export const CONDITION_TYPES: readonly { key: ConditionKey; label: string }[] = [
  { key: 'blinded', label: 'Blind' },
  { key: 'charmed', label: 'Bezaubert' },
  { key: 'deafened', label: 'Taub' },
  { key: 'frightened', label: 'Verängstigt' },
  { key: 'grappled', label: 'Gepackt' },
  { key: 'incapacitated', label: 'Kampfunfähig' },
  { key: 'invisible', label: 'Unsichtbar' },
  { key: 'paralyzed', label: 'Gelähmt' },
  { key: 'petrified', label: 'Versteinert' },
  { key: 'poisoned', label: 'Vergiftet' },
  { key: 'prone', label: 'Liegend' },
  { key: 'restrained', label: 'Festgesetzt' },
  { key: 'stunned', label: 'Betäubt' },
  { key: 'unconscious', label: 'Bewusstlos' },
];

/** Wann etwas geht: Aktion, Bonusaktion, Reaktion, sonst. */
export type Activation = 'action' | 'bonus' | 'reaction' | 'other';
export const ACTIVATIONS: readonly { key: Activation; label: string }[] = [
  { key: 'action', label: 'Aktion' },
  { key: 'bonus', label: 'Bonusaktion' },
  { key: 'reaction', label: 'Reaktion' },
  { key: 'other', label: 'Andere' },
];

export type RestKind = 'short' | 'long';
export const RESTS: readonly { key: RestKind; label: string }[] = [
  { key: 'short', label: 'Kurze Rast' },
  { key: 'long', label: 'Lange Rast' },
];

/**
 * Anzahl begrenzter Nutzungen: feste Zahl, Spalte des Stufen-Blocks (Kampfrausch `srd521-c-rages`), Modifikator eines
 * Attributs (mindestens 1) oder der Übungsbonus.
 */
/** Anzahl begrenzter Nutzungen: Zahl, Spalte der Stufentabelle, Attributsmod., ÜB oder „n × Klassenstufe“ (Vorrat wie Handauflegen). */
export type UsesCount = number | { column: string } | { ability: AbilityKey } | { pb: true } | { perLevel: number };

/** Attributsobergrenze ohne eigene Angabe (5E). */
export const ABILITY_CAP = 20;

// ---------------------------------------------------------------- Wirkungen

/** Übung in … – `ids` je nach Art: Fertigkeit (SkillKey), Rettungswurf (AbilityKey), Rüstung (ArmorKey), Waffe
 * (WeaponCategory oder Seitenkennung einer Waffe), Werkzeug (TOOLS-Schlüssel oder freier Name), Sprache
 * (LANGUAGES-Schlüssel oder freier Name). */
export type ProfKind = 'skill' | 'save' | 'armor' | 'weapon' | 'tool' | 'language';

/**
 * Eine Wirkung. `level` = ab welcher Stufe sie gilt – gezählt wie die Quelle: Klassenstufe bei Klasse, Unterklasse
 * und ihren Fähigkeiten, sonst Charakterstufe. Fehlt `level`, gilt sie ab der ersten Stufe der Quelle.
 */
export type Effect = EffectBody & { level?: number };

export type EffectBody =
  | { t: 'prof'; what: ProfKind; ids: string[] }
  /** Expertise (doppelter ÜB) in diesen Fertigkeiten. */
  | { t: 'expertise'; skills: SkillKey[] }
  /** Attribut erhöhen; `max` = Obergrenze (Vorgabe ABILITY_CAP) – darüber nur ein Hinweis, nie gesperrt. */
  | { t: 'ability'; ability: AbilityKey; amount: number; max?: number }
  /** RK ohne Rüstung: `base` + Modifikatoren der Attribute; `shield`: Schild zählt dazu (Barbar ja, Mönch nein). */
  | { t: 'acBase'; base: number; abilities: AbilityKey[]; shield: boolean }
  /** RK-Bonus; `armored`: nur mit angelegter Rüstung (Kampfstil Verteidigung). */
  | { t: 'acBonus'; amount: number; armored?: true }
  /** Bewegung in Metern: setzen (höchster gesetzter Wert gilt) oder dazuzählen. */
  | { t: 'speed'; mode: SpeedMode; meters: number; op: 'set' | 'add' }
  /** Sinn mit Reichweite in Metern (der größte gilt). */
  | { t: 'sense'; sense: SenseKey; meters: number }
  /** Resistenz; `immune`: Immunität; `vulnerable`: Anfälligkeit (geht vor `immune`). */
  | { t: 'resist'; damage: DamageType[]; immune?: true; vulnerable?: true }
  /** Immun gegen Zustände. */
  | { t: 'conditionImmune'; conditions: ConditionKey[] }
  /** Zauber (Seitenkennung) immer vorbereitet bzw. bekannt; `ability` = Zauberattribut dafür (fehlt = das der Klasse
   * bzw. eine Wahl in derselben Möglichkeit, z. B. Elfenabstammung). */
  | { t: 'spell'; spell: string; mode: 'prepared' | 'known'; ability?: AbilityKey; uses?: string }
  /** Zusätzliche Trefferpunkte je Charakterstufe (Zähigkeit der Zwerge …). */
  | { t: 'hpPerLevel'; amount: number }
  /** Waffenmeisterschaft für diese Waffen (Seitenkennungen). Meist eine Wahl, siehe ChoiceFrom 'weapons'. */
  | { t: 'mastery'; weapons: string[] }
  /** Eine andere Seite gewähren (Talent, Fähigkeit) – ihre Bausteine gelten dann mit. `param`: z. B. die Klasse,
   * deren Zauberliste ein Talent wie „Magie-Eingeweihter“ benutzt (Seitenkennung der Klasse). */
  | { t: 'grant'; page: string; param?: string }
  /**
   * Begrenzte Nutzungen („□□ / Lange Rast“). `id` ist auf der Seite eindeutig und Teil des gespeicherten Pfades
   * (`use/<Seite>/<id>`) – nie ändern. Gleiche `id` aus einer späteren Wirkung (höhere Stufe, andere Seite) ersetzt
   * Anzahl und Rast (Bardische Inspiration → Quelle der Inspiration). `shortRegain`: so viele kommen schon mit der
   * Kurzen Rast zurück (Kampfrausch 1), der Rest mit der Langen.
   */
  | { t: 'uses'; id: string; label?: string; count: UsesCount; rest: RestKind; shortRegain?: number }
  /** Die Fähigkeit ist eine Aktion, Bonusaktion, Reaktion … (Reiter Aktionen); `uses` = Kennung ihrer Nutzungen. */
  | { t: 'action'; activation: Activation; uses?: string }
  /** Hinweis zu Rettungswürfen („Vorteil gegen Wirkungen, die du siehst“). */
  | { t: 'saveNote'; abilities: AbilityKey[] | 'all'; text: string }
  /** Natürliche Waffe oder Ähnliches: Angriff mit Attribut ('best' = Stä oder Ges), Schaden wie „1W6 Hieb“. */
  | { t: 'attack'; name: string; ability: AbilityKey | 'best'; damage: string; range: string }
  /** Angriffe je Aktion „Angriff“ (Zusätzlicher Angriff: 2); die höchste gilt. */
  | { t: 'extraAttack'; count: number }
  /** Was sich nicht fassen lässt: ein Hinweis zum Selbsteintragen (erscheint auf der Karte und unter „Hinweise“). */
  | { t: 'note'; text: string };

export type EffectType = EffectBody['t'];

export const EFFECT_NAMES: Record<EffectType, string> = {
  prof: 'Übung',
  expertise: 'Expertise',
  ability: 'Attributserhöhung',
  acBase: 'RK ohne Rüstung',
  acBonus: 'RK-Bonus',
  speed: 'Bewegung',
  sense: 'Sinn',
  resist: 'Resistenz',
  spell: 'Zauber',
  hpPerLevel: 'TP je Stufe',
  mastery: 'Waffenmeisterschaft',
  grant: 'Seite gewähren',
  uses: 'Begrenzte Nutzungen',
  action: 'Aktion im Kampf',
  saveNote: 'Rettungswurf-Hinweis',
  attack: 'Angriff',
  extraAttack: 'Angriffe je Aktion',
  conditionImmune: 'Zustandsimmunität',
  note: 'Hinweis',
};

// ---------------------------------------------------------------- Wahlen

/**
 * Woraus gewählt wird – und was die Wahl bewirkt (in der Ableitung, nicht hier).
 * - `list`: feste Möglichkeiten, jede mit eigenen Wirkungen (und höchstens eine Ebene weiterer Wahlen).
 * - `skills`: Fertigkeiten (`only` fehlt = alle 18) → Übung; `expertise`: Expertise (nur aus geübten).
 * - `abilities`: Attribute → je Wahl +`amount`; dasselbe Attribut höchstens `maxPer`-mal (Vorgabe 1). Hintergrund
 *   „+2/+1 oder +1/+1/+1“ = count 3, amount 1, maxPer 2 (dreimal dasselbe ist damit ausgeschlossen).
 * - `languages`, `tools`: aus den Listen oben (`only` fehlt = alle; `rare`: auch seltene Sprachen) → Übung.
 * - `weapons`: Waffen-Seiten der Gegenstände (nach Kategorie) → Übung, mit `mastery` Waffenmeisterschaft.
 * - `pages`: Seiten unter `under` (Unterseiten, rekursiv) und/oder einer Art `kind` (Vorlagen-Kennung) und/oder mit
 *   Baustein `variant` (bei Talenten auch `featCategory`) → die Seite wird gewährt (ihre Bausteine gelten mit).
 * - `spells`: Zauber einer Klasse (Seitenkennung; fehlt = die Klasse der Quelle bzw. `param` der Gewährung) von Grad
 *   `minLevel` bis `maxLevel` (0 = Zaubertricks) → bekannt bzw. vorbereitet.
 */
export type ChoiceFrom =
  | { from: 'list'; options: ChoiceOption[] }
  | { from: 'skills'; only?: SkillKey[]; expertise?: true }
  | { from: 'abilities'; only?: AbilityKey[]; amount: number; maxPer?: number; max?: number }
  | { from: 'languages'; only?: string[]; rare?: true }
  | { from: 'tools'; only?: string[] }
  /** `properties`: nur Waffen mit einer dieser Eigenschaften (Name wie im Werte-Block, z. B. Finesse, Leicht) – andere
   * bleiben mit Hinweis in der Liste (Schurke: Waffenmeisterschaft). */
  | { from: 'weapons'; categories?: WeaponCategory[]; mastery?: true; melee?: true; properties?: string[] }
  | { from: 'pages'; under?: string; kind?: string; variant?: RuleVariant; featCategory?: FeatCategory }
  | { from: 'spells'; classPage?: string; minLevel: number; maxLevel: number; mode: 'known' | 'prepared'; ability?: AbilityKey };

export type ChoiceSource = ChoiceFrom['from'];

export const CHOICE_SOURCE_NAMES: Record<ChoiceSource, string> = {
  list: 'aus einer Liste',
  skills: 'Fertigkeiten',
  abilities: 'Attribute',
  languages: 'Sprachen',
  tools: 'Werkzeuge',
  weapons: 'Waffen',
  pages: 'Seiten',
  spells: 'Zauber einer Klasse',
};

export interface ChoiceOption {
  /** Kennung der Möglichkeit (wird gespeichert): /^[A-Za-z0-9_-]{1,40}$/. */
  id: string;
  label: string;
  /** Kurzer Text auf der Karte (eigene Worte des Spielleiters). */
  text?: string;
  /** Diese Seite wird mit der Wahl gewährt (wie Effect 'grant'). */
  page?: string;
  effects: Effect[];
  /** Weitere Wahlen dieser Möglichkeit (Elfenabstammung → Zauberattribut); nur eine Ebene tief. */
  choices?: Choice[];
}

/**
 * Eine Wahl. `id` ist auf der Seite eindeutig (über alle Bausteine der Seite) und Teil des gespeicherten Pfades –
 * nie ändern, sonst verwaist die Wahl (sie bleibt gespeichert und erscheint unter „Verwaiste Wahlen“).
 * - `count`: wie viele; `{ column }` = aus einer Spalte des Stufen-Blocks der Klasse (Zuwachs je Stufe, z. B.
 *   Zaubertricks `srd521-c-cantrips`).
 * - `at`: auf welchen Stufen (wieder) gewählt wird; fehlt = auf jeder Stufe der Fähigkeit (`FeatureRule.levels`),
 *   sonst auf der ersten Stufe der Quelle. Mit `{ column }` zusätzlich auf jeder Stufe, auf der die Spalte steigt.
 * - `optional`: darf leer bleiben, ohne „!“ (nichts ist je Pflicht – „!“ ist nur ein Hinweis).
 */
export interface Choice {
  id: string;
  label: string;
  count: number | { column: string };
  at?: number[];
  from: ChoiceFrom;
  optional?: true;
}

// ---------------------------------------------------------------- Bausteine

export type RuleVariant = 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'feature';

export const RULE_VARIANT_NAMES: Record<RuleVariant, string> = {
  class: 'Klasse',
  subclass: 'Unterklasse',
  species: 'Spezies',
  background: 'Hintergrund',
  feat: 'Talent',
  feature: 'Fähigkeit',
};

/** Gegenstand der Startausrüstung: Seite (Gegenstände) oder nur ein Name; Menge. */
export interface EquipItem {
  page?: string;
  name: string;
  qty: number;
}

/** Eine Möglichkeit der Startausrüstung („A“, „B“ …): Gegenstände und Gold. Nur Gold = `items: []`. */
export interface EquipOption {
  /** 'A', 'B', 'C' … – wird gespeichert (equip/<Seite>). */
  id: string;
  items: EquipItem[];
  gold: number;
}

interface RuleCommon {
  /** Wahlen, die die Quelle selbst bringt (Klasse: Fertigkeiten; Spezies: Größe …). */
  choices: Choice[];
  /** Wirkungen der Quelle selbst (Klasse: Übung in Rüstung/Waffen/Rettungswürfen …). */
  effects: Effect[];
}

/**
 * Klasse. Rettungswürfe, Rüstung, Waffen und Werkzeuge sind Wirkungen (`prof`), die Fertigkeitenwahl ist eine Wahl
 * (Kennung 'skills') – das Formular zeigt sie trotzdem als eigene Felder. Unterklassen = Unterseiten mit Baustein
 * 'subclass'; Fähigkeiten = Bausteine 'feature' auf der Seite oder ihren Unterseiten.
 */
export interface ClassRule extends RuleCommon {
  variant: 'class';
  /** Trefferwürfel: 6, 8, 10, 12. */
  hitDie: number;
  /** Hauptattribut(e) – nur Anzeige in der Liste. */
  primary: AbilityKey[];
  /** Zauberattribut; null = zaubert nicht. */
  spellcasting: AbilityKey | null;
  /** Ab welcher Klassenstufe die Unterklasse gewählt wird (Vorgabe 3). */
  subclassLevel: number;
  /** Startausrüstung (A, B …); leer = keine Angabe (Spieler trägt selbst ein). */
  equipment: EquipOption[];
  /**
   * „Bei Klassenkombination“ (5E 2024): was diese Klasse gibt, wenn sie **nicht** die erste ist – statt ihrer Übungen
   * (`prof`-Wirkungen) und Wahlen des Kopfes. Fehlt = keine Angabe (Ableitung: keine Übungen und ein Hinweis).
   * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 3).
   */
  multiclass?: MulticlassRule;
}

/**
 * Klassenkombination einer Klasse. Die Voraussetzung ist **nur ein Hinweis** (nie gesperrt): `requires` = Attribute
 * mit mindestens `minimum` (Vorgabe 13); `requiresAny` = eines davon reicht (Kämpfer: Stärke oder Geschicklichkeit).
 * Leeres `requires` = Hauptattribute (`ClassRule.primary`). `effects`/`choices` gelten auf Klassenstufe 1 dieser Klasse;
 * Kennungen der Wahlen eindeutig auf der Seite (auch gegen die des Kopfes, z. B. `mc-skills`).
 */
export interface MulticlassRule {
  requires: AbilityKey[];
  requiresAny: boolean;
  minimum: number;
  effects: Effect[];
  choices: Choice[];
}

/** Voreinstellung der Klassenkombination (Formular „Bei Klassenkombination“ hinzufügen). */
export const MULTICLASS_MINIMUM = 13;

/** Unterklasse: gilt ab `ClassRule.subclassLevel` der Elternklasse. */
export interface SubclassRule extends RuleCommon {
  variant: 'subclass';
}

export interface SpeciesRule extends RuleCommon {
  variant: 'species';
  /** Eine Größe, oder mehrere zur Wahl (Mensch: klein oder mittelgroß – die Ableitung bietet dann eine Wahl 'size'). */
  size: SizeKey[];
  /** Bewegung zu Fuß in Metern. */
  speed: number;
  /** Kreaturtyp wie gedruckt („Humanoide“). */
  creatureType: string;
}

export interface BackgroundRule extends RuleCommon {
  variant: 'background';
  /** Drei Attribute für +2/+1 oder +1/+1/+1 (die Ableitung bietet die Wahl 'abilities'). */
  abilities: AbilityKey[];
  /** Gewährtes Talent (Seite) und ggf. dessen Parameter (Klasse der Zauberliste). */
  feat: { page: string; param?: string } | null;
  equipment: EquipOption[];
}

export interface FeatRule extends RuleCommon {
  variant: 'feat';
  category: FeatCategory;
  /** Voraussetzung wie gedruckt – nur Hinweis, nie gesperrt. */
  prerequisite: string;
  /** Mindest-Charakterstufe (aus der Voraussetzung), nur Hinweis. */
  minLevel?: number;
  repeatable: boolean;
}

/** Fähigkeit (Klassenmerkmal, Merkmal der Spezies, Teil eines Talents …). */
export interface FeatureRule extends RuleCommon {
  variant: 'feature';
  /** Stufen, auf denen sie (wieder) kommt; die erste = erhalten. Leer = ab Stufe 1. */
  levels: number[];
}

export type RuleBlock = ClassRule | SubclassRule | SpeciesRule | BackgroundRule | FeatRule | FeatureRule;

/** Unbekanntes aus einer neueren Fassung: bleibt beim Wiederbeleben erhalten (nie Daten verlieren). */
export interface RuleExtra {
  /** Unlesbares (neuere Fassung …), das beim Speichern mitgeht; `multiclass` = aus „Bei Klassenkombination“. */
  rest?: {
    effects?: unknown[];
    choices?: unknown[];
    multiclass?: { effects?: unknown[]; choices?: unknown[] };
    /** Unbekannte Felder des Bausteins selbst (neuere Fassung); eine Fassung, die sie kennt, liest sie von hier zurück. */
    extra?: Record<string, unknown>;
  };
}

/** Daten des Blocks im Text (siehe BlockData in domain/blocks). */
export interface RuleBlockData {
  kind: 'rule';
  id: string;
  rule: RuleBlock & RuleExtra;
}

// ---------------------------------------------------------------- Leer anlegen

export function emptyRule(variant: RuleVariant): RuleBlock {
  const common = { choices: [], effects: [] };
  switch (variant) {
    case 'class':
      return { variant, ...common, hitDie: 8, primary: [], spellcasting: null, subclassLevel: 3, equipment: [] };
    case 'subclass':
      return { variant, ...common };
    case 'species':
      return { variant, ...common, size: ['medium'], speed: 9, creatureType: 'Humanoide' };
    case 'background':
      return { variant, ...common, abilities: [], feat: null, equipment: [] };
    case 'feat':
      return { variant, ...common, category: 'general', prerequisite: '', repeatable: false };
    case 'feature':
      return { variant, ...common, levels: [1] };
  }
}

// ---------------------------------------------------------------- Prüfen und Wiederbeleben

export const CHOICE_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const isChoiceId = (x: unknown): x is string => typeof x === 'string' && CHOICE_ID.test(x);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string' && y !== '') : []);
const ints = (x: unknown): number[] => (Array.isArray(x) ? x.filter(isInt) : []);
const oneOf = <T extends string>(x: unknown, keys: readonly { key: T }[]): x is T => typeof x === 'string' && keys.some((k) => k.key === x);
const isAbility = (x: unknown): x is AbilityKey => typeof x === 'string' && (ABILITY_KEYS as readonly string[]).includes(x);
const abilities = (x: unknown): AbilityKey[] => strs(x).filter(isAbility);
const withLevel = (e: EffectBody, r: Record<string, unknown>): Effect => (isInt(r['level']) && r['level'] >= 1 ? { ...e, level: r['level'] } : e);

/** Eine Wirkung lesen; null = unbrauchbar oder unbekannte Art (der Aufrufer hebt sie in `rest` auf). */
export function reviveEffect(raw: unknown): Effect | null {
  if (!isObj(raw)) return null;
  const r = raw;
  switch (r['t']) {
    case 'prof': {
      const what = r['what'];
      if (what !== 'skill' && what !== 'save' && what !== 'armor' && what !== 'weapon' && what !== 'tool' && what !== 'language') return null;
      return withLevel({ t: 'prof', what, ids: strs(r['ids']) }, r);
    }
    case 'expertise':
      return withLevel({ t: 'expertise', skills: strs(r['skills']) }, r);
    case 'ability': {
      if (!isAbility(r['ability']) || !isNum(r['amount'])) return null;
      const e: EffectBody = { t: 'ability', ability: r['ability'], amount: r['amount'] };
      if (isNum(r['max'])) e.max = r['max'];
      return withLevel(e, r);
    }
    case 'acBase':
      if (!isNum(r['base'])) return null;
      return withLevel({ t: 'acBase', base: r['base'], abilities: abilities(r['abilities']), shield: r['shield'] === true }, r);
    case 'acBonus': {
      if (!isNum(r['amount'])) return null;
      const e: EffectBody = { t: 'acBonus', amount: r['amount'] };
      if (r['armored'] === true) e.armored = true;
      return withLevel(e, r);
    }
    case 'speed':
      if (!oneOf(r['mode'], SPEED_MODES) || !isNum(r['meters'])) return null;
      return withLevel({ t: 'speed', mode: r['mode'], meters: r['meters'], op: r['op'] === 'add' ? 'add' : 'set' }, r);
    case 'sense':
      if (!oneOf(r['sense'], SENSES) || !isNum(r['meters'])) return null;
      return withLevel({ t: 'sense', sense: r['sense'], meters: r['meters'] }, r);
    case 'resist': {
      const damage = strs(r['damage']).filter((d): d is DamageType => oneOf(d, DAMAGE_TYPES));
      const e: EffectBody = { t: 'resist', damage };
      if (r['immune'] === true) e.immune = true;
      if (r['vulnerable'] === true) e.vulnerable = true;
      return withLevel(e, r);
    }
    case 'conditionImmune':
      return withLevel({ t: 'conditionImmune', conditions: strs(r['conditions']).filter((c): c is ConditionKey => oneOf(c, CONDITION_TYPES)) }, r);
    case 'spell': {
      if (typeof r['spell'] !== 'string' || r['spell'] === '') return null;
      const e: EffectBody = { t: 'spell', spell: r['spell'], mode: r['mode'] === 'known' ? 'known' : 'prepared' };
      if (isAbility(r['ability'])) e.ability = r['ability'];
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      return withLevel(e, r);
    }
    case 'uses': {
      if (!isChoiceId(r['id'])) return null;
      const c = r['count'];
      const count: UsesCount =
        isObj(c) && typeof c['column'] === 'string' && c['column'] !== ''
          ? { column: c['column'] }
          : isObj(c) && isAbility(c['ability'])
            ? { ability: c['ability'] }
            : isObj(c) && c['pb'] === true
              ? { pb: true }
              : isObj(c) && isInt(c['perLevel']) && c['perLevel'] >= 1 && c['perLevel'] <= 20
                ? { perLevel: c['perLevel'] }
                : isInt(c) && c >= 0
                ? c
                : 1;
      const e: EffectBody = { t: 'uses', id: r['id'], count, rest: r['rest'] === 'short' ? 'short' : 'long' };
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'];
      if (isInt(r['shortRegain']) && r['shortRegain'] >= 1) e.shortRegain = r['shortRegain'];
      return withLevel(e, r);
    }
    case 'action': {
      const e: EffectBody = { t: 'action', activation: oneOf(r['activation'], ACTIVATIONS) ? r['activation'] : 'action' };
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      return withLevel(e, r);
    }
    case 'saveNote':
      return withLevel({ t: 'saveNote', abilities: r['abilities'] === 'all' ? 'all' : abilities(r['abilities']), text: str(r['text']) }, r);
    case 'attack':
      return withLevel(
        { t: 'attack', name: str(r['name']), ability: r['ability'] === 'best' ? 'best' : isAbility(r['ability']) ? r['ability'] : 'str', damage: str(r['damage']), range: str(r['range']) },
        r,
      );
    case 'extraAttack':
      return isInt(r['count']) && r['count'] >= 1 ? withLevel({ t: 'extraAttack', count: r['count'] }, r) : null;
    case 'hpPerLevel':
      return isNum(r['amount']) ? withLevel({ t: 'hpPerLevel', amount: r['amount'] }, r) : null;
    case 'mastery':
      return withLevel({ t: 'mastery', weapons: strs(r['weapons']) }, r);
    case 'grant': {
      if (typeof r['page'] !== 'string' || r['page'] === '') return null;
      const e: EffectBody = { t: 'grant', page: r['page'] };
      if (typeof r['param'] === 'string' && r['param'] !== '') e.param = r['param'];
      return withLevel(e, r);
    }
    case 'note':
      return withLevel({ t: 'note', text: str(r['text']) }, r);
    default:
      return null;
  }
}

function reviveFrom(raw: unknown, depth: number): ChoiceFrom | null {
  if (!isObj(raw)) return null;
  const r = raw;
  const only = Array.isArray(r['only']) ? strs(r['only']) : undefined;
  switch (r['from']) {
    case 'list': {
      const options = (Array.isArray(r['options']) ? r['options'] : []).flatMap((o) => {
        const x = reviveOption(o, depth);
        return x ? [x] : [];
      });
      return { from: 'list', options };
    }
    case 'skills': {
      const f: ChoiceFrom = { from: 'skills' };
      if (only) f.only = only;
      if (r['expertise'] === true) f.expertise = true;
      return f;
    }
    case 'abilities': {
      const f: ChoiceFrom = { from: 'abilities', amount: isNum(r['amount']) ? r['amount'] : 1 };
      if (only) f.only = only.filter(isAbility);
      if (isInt(r['maxPer']) && r['maxPer'] >= 1) f.maxPer = r['maxPer'];
      if (isNum(r['max'])) f.max = r['max'];
      return f;
    }
    case 'languages': {
      const f: ChoiceFrom = { from: 'languages' };
      if (only) f.only = only;
      if (r['rare'] === true) f.rare = true;
      return f;
    }
    case 'tools': {
      const f: ChoiceFrom = { from: 'tools' };
      if (only) f.only = only;
      return f;
    }
    case 'weapons': {
      const f: ChoiceFrom = { from: 'weapons' };
      const cats = strs(r['categories']).filter((c): c is WeaponCategory => c === 'simple' || c === 'martial');
      if (cats.length) f.categories = cats;
      if (r['mastery'] === true) f.mastery = true;
      if (r['melee'] === true) f.melee = true;
      const props = strs(r['properties']).map((x) => x.trim()).filter(Boolean);
      if (props.length) f.properties = props;
      return f;
    }
    case 'pages': {
      const f: ChoiceFrom = { from: 'pages' };
      if (typeof r['under'] === 'string' && r['under'] !== '') f.under = r['under'];
      if (typeof r['kind'] === 'string' && r['kind'] !== '') f.kind = r['kind'];
      if (oneOf(r['variant'], Object.keys(RULE_VARIANT_NAMES).map((key) => ({ key: key as RuleVariant })))) f.variant = r['variant'];
      if (oneOf(r['featCategory'], FEAT_CATEGORIES)) f.featCategory = r['featCategory'];
      return f;
    }
    case 'spells': {
      const f: ChoiceFrom = {
        from: 'spells',
        minLevel: isInt(r['minLevel']) ? r['minLevel'] : 0,
        maxLevel: isInt(r['maxLevel']) ? r['maxLevel'] : 0,
        mode: r['mode'] === 'prepared' ? 'prepared' : 'known',
      };
      if (typeof r['classPage'] === 'string' && r['classPage'] !== '') f.classPage = r['classPage'];
      if (isAbility(r['ability'])) f.ability = r['ability'];
      return f;
    }
    default:
      return null;
  }
}

function reviveOption(raw: unknown, depth: number): ChoiceOption | null {
  if (!isObj(raw) || !isChoiceId(raw['id'])) return null;
  const o: ChoiceOption = { id: raw['id'], label: str(raw['label']), effects: reviveList(raw['effects'], reviveEffect).ok };
  if (typeof raw['text'] === 'string' && raw['text'] !== '') o.text = raw['text'];
  if (typeof raw['page'] === 'string' && raw['page'] !== '') o.page = raw['page'];
  if (depth === 0 && Array.isArray(raw['choices'])) {
    const choices = reviveList(raw['choices'], (c) => reviveChoice(c, 1)).ok;
    if (choices.length) o.choices = choices;
  }
  return o;
}

/** Eine Wahl lesen; null = unbrauchbar. `depth` 1 = innerhalb einer Möglichkeit (dort keine weitere Ebene). */
export function reviveChoice(raw: unknown, depth = 0): Choice | null {
  if (!isObj(raw) || !isChoiceId(raw['id'])) return null;
  const from = reviveFrom(raw['from'], depth);
  if (!from) return null;
  const c = raw['count'];
  const count: Choice['count'] = isObj(c) && typeof c['column'] === 'string' && c['column'] !== '' ? { column: c['column'] } : isInt(c) && c >= 0 ? c : 1;
  const choice: Choice = { id: raw['id'], label: str(raw['label']), count, from };
  const at = ints(raw['at']).filter((n) => n >= 1);
  if (at.length) choice.at = [...new Set(at)].sort((a, b) => a - b);
  if (raw['optional'] === true) choice.optional = true;
  return choice;
}

function reviveList<T>(raw: unknown, one: (x: unknown) => T | null): { ok: T[]; rest: unknown[] } {
  const ok: T[] = [];
  const rest: unknown[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const v = one(x);
    if (v) ok.push(v);
    else if (x !== null && x !== undefined) rest.push(x);
  }
  return { ok, rest };
}

const equipOptions = (raw: unknown): EquipOption[] =>
  (Array.isArray(raw) ? raw : []).flatMap((o) => {
    if (!isObj(o) || typeof o['id'] !== 'string' || o['id'] === '') return [];
    const items = (Array.isArray(o['items']) ? o['items'] : []).flatMap((it) => {
      if (!isObj(it) || typeof it['name'] !== 'string') return [];
      const item: EquipItem = { name: it['name'], qty: isNum(it['qty']) && it['qty'] >= 0 ? Math.floor(it['qty']) : 1 };
      if (typeof it['page'] === 'string' && it['page'] !== '') item.page = it['page'];
      return [item];
    });
    return [{ id: o['id'], items, gold: isNum(o['gold']) && o['gold'] >= 0 ? o['gold'] : 0 }];
  });

/** „Bei Klassenkombination“ lesen; Unlesbare Wirkungen und Wahlen bleiben unter `rest` (nie Daten verlieren). */
function reviveMulticlass(raw: Record<string, unknown>, oldRest: Record<string, unknown>): { rule: MulticlassRule; rest?: { effects?: unknown[]; choices?: unknown[] } } {
  const choices = reviveList(raw['choices'], (c) => reviveChoice(c));
  const effects = reviveList(raw['effects'], reviveEffect);
  const rule: MulticlassRule = {
    requires: abilities(raw['requires']),
    requiresAny: raw['requiresAny'] === true,
    minimum: isInt(raw['minimum']) && raw['minimum'] >= 1 ? raw['minimum'] : MULTICLASS_MINIMUM,
    effects: effects.ok,
    choices: choices.ok,
  };
  const restEffects = [...(Array.isArray(oldRest['effects']) ? oldRest['effects'] : []), ...effects.rest];
  const restChoices = [...(Array.isArray(oldRest['choices']) ? oldRest['choices'] : []), ...choices.rest];
  if (!restEffects.length && !restChoices.length) return { rule };
  const rest: { effects?: unknown[]; choices?: unknown[] } = {};
  if (restEffects.length) rest.effects = restEffects;
  if (restChoices.length) rest.choices = restChoices;
  return { rule, rest };
}

/** Leere Angabe „Bei Klassenkombination“ (Formular: hinzufügen). */
export const emptyMulticlass = (): MulticlassRule => ({ requires: [], requiresAny: false, minimum: MULTICLASS_MINIMUM, effects: [], choices: [] });

/**
 * Baustein aus Datei, Zwischenablage oder Regelpaket: Fehlendes wird ergänzt, Falsches übergangen. Wahlen und
 * Wirkungen, die sich nicht lesen lassen (z. B. aus einer neueren Fassung), bleiben unter `rest` erhalten und gehen
 * beim nächsten Speichern nicht verloren. null nur, wenn die Variante fehlt.
 */
export function reviveRuleBlock(input: unknown): (RuleBlock & RuleExtra) | null {
  if (!isObj(input)) return null;
  // Felder, die eine ältere Fassung unter rest.extra aufgehoben hat, gelten wieder, sobald sie bekannt sind.
  const kept = isObj(input['rest']) && isObj(input['rest']['extra']) ? input['rest']['extra'] : {};
  const raw: Record<string, unknown> = { ...kept, ...input };
  const variant = raw['variant'];
  if (typeof variant !== 'string' || !(variant in RULE_VARIANT_NAMES)) return null;
  const base = emptyRule(variant as RuleVariant);
  const choices = reviveList(raw['choices'], (c) => reviveChoice(c));
  const effects = reviveList(raw['effects'], reviveEffect);
  const out: RuleBlock & RuleExtra = { ...base, choices: choices.ok, effects: effects.ok };
  const oldRest = isObj(raw['rest']) ? raw['rest'] : {};
  const restEffects = [...(Array.isArray(oldRest['effects']) ? oldRest['effects'] : []), ...effects.rest];
  const restChoices = [...(Array.isArray(oldRest['choices']) ? oldRest['choices'] : []), ...choices.rest];
  if (restEffects.length || restChoices.length) {
    out.rest = {};
    if (restEffects.length) out.rest.effects = restEffects;
    if (restChoices.length) out.rest.choices = restChoices;
  }
  switch (out.variant) {
    case 'class':
      if (isInt(raw['hitDie']) && raw['hitDie'] >= 1) out.hitDie = raw['hitDie'];
      out.primary = abilities(raw['primary']);
      out.spellcasting = isAbility(raw['spellcasting']) ? raw['spellcasting'] : null;
      if (isInt(raw['subclassLevel']) && raw['subclassLevel'] >= 1) out.subclassLevel = raw['subclassLevel'];
      out.equipment = equipOptions(raw['equipment']);
      if (isObj(raw['multiclass'])) {
        const mc = reviveMulticlass(raw['multiclass'], isObj(oldRest['multiclass']) ? oldRest['multiclass'] : {});
        out.multiclass = mc.rule;
        if (mc.rest) out.rest = { ...(out.rest ?? {}), multiclass: mc.rest };
      }
      break;
    case 'species': {
      const size = strs(raw['size']).filter((s): s is SizeKey => oneOf(s, SIZES));
      if (size.length) out.size = size;
      if (isNum(raw['speed'])) out.speed = raw['speed'];
      if (typeof raw['creatureType'] === 'string') out.creatureType = raw['creatureType'];
      break;
    }
    case 'background': {
      out.abilities = abilities(raw['abilities']);
      const f = raw['feat'];
      out.feat = isObj(f) && typeof f['page'] === 'string' && f['page'] !== '' ? (typeof f['param'] === 'string' && f['param'] !== '' ? { page: f['page'], param: f['param'] } : { page: f['page'] }) : null;
      out.equipment = equipOptions(raw['equipment']);
      break;
    }
    case 'feat':
      if (oneOf(raw['category'], FEAT_CATEGORIES)) out.category = raw['category'];
      out.prerequisite = str(raw['prerequisite']);
      if (isInt(raw['minLevel']) && raw['minLevel'] >= 1) out.minLevel = raw['minLevel'];
      out.repeatable = raw['repeatable'] === true;
      break;
    case 'feature': {
      const levels = ints(raw['levels']).filter((n) => n >= 1);
      out.levels = levels.length ? [...new Set(levels)].sort((a, b) => a - b) : [1];
      break;
    }
    case 'subclass':
      break;
  }
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) if (!RULE_KEYS.has(k) && v !== undefined) extra[k] = v;
  if (Object.keys(extra).length) out.rest = { ...(out.rest ?? {}), extra };
  return out;
}

/** Felder, die diese Fassung an einem Baustein kennt (alles andere geht unter rest.extra mit). */
const RULE_KEYS = new Set<string>([
  'rest',
  'multiclass',
  'minLevel',
  ...(Object.keys(RULE_VARIANT_NAMES) as RuleVariant[]).flatMap((v) => Object.keys(emptyRule(v))),
]);

/** Block-Daten `{kind:'rule', id, rule}` lesen; null = kein brauchbarer Regelbaustein. */
export function reviveRuleBlockData(raw: unknown): RuleBlockData | null {
  if (!isObj(raw) || raw['kind'] !== 'rule' || typeof raw['id'] !== 'string' || raw['id'] === '') return null;
  const rule = reviveRuleBlock(raw['rule']);
  return rule ? { kind: 'rule', id: raw['id'], rule } : null;
}

/** Alle Kennungen der Wahlen eines Bausteins, auch in Möglichkeiten (zum Prüfen auf Eindeutigkeit je Seite). */
export function choiceIds(rule: RuleBlock): string[] {
  const out: string[] = [];
  const all = rule.variant === 'class' && rule.multiclass ? [...rule.choices, ...rule.multiclass.choices] : rule.choices;
  for (const c of all) {
    out.push(c.id);
    // Möglichkeiten derselben Liste schließen einander aus: dieselbe Kennung in zwei Möglichkeiten (jede Abstammung
    // fragt „lineage-ability“) ist eine Wahl, kein Doppel.
    if (c.from.from === 'list') out.push(...new Set(c.from.options.flatMap((o) => (o.choices ?? []).map((d) => d.id))));
  }
  return out;
}

/** Doppelte Kennungen von Wahlen auf einer Seite (über alle ihre Bausteine) – Hinweis im Formular, nie gesperrt. */
export function duplicateChoiceIds(rules: readonly RuleBlock[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const r of rules) for (const id of choiceIds(r)) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/** Bausteine mit Kopf (alles außer 'feature'): höchstens einer je Seite ist sinnvoll; weitere ergeben einen Hinweis. */
export const isHeadVariant = (v: RuleVariant): boolean => v !== 'feature';

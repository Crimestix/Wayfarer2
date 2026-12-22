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
import type { AbilityKey } from './sheet';

export type { AbilityKey };

// ---------------------------------------------------------------- 5E-Listen (fest, Entscheidung 4)

// Ausgeschrieben statt aus domain/sheet gelesen: sheet lädt über die Tiergestalten diese Datei (ein Kreis beim Laden).
export const ABILITY_KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Kennung einer der 18 Fertigkeiten (`SKILLS` in domain/sheet: 'acrobatics' … 'survival'). */
export type SkillKey = string;
export const SKILL_KEYS: readonly SkillKey[] = [
  'acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation',
  'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival',
];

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

/** Sinne mit Reichweite; `telepathy` = Telepathie (sprechen ohne Worte, Reichweite wie ein Sinn). Ältere Spieler-Apps
 * kennen Telepathie nicht und heben die Wirkung beim Wiederbeleben unverändert in `rest` auf. */
export type SenseKey = 'darkvision' | 'blindsight' | 'tremorsense' | 'truesight' | 'telepathy';
export const SENSES: readonly { key: SenseKey; label: string }[] = [
  { key: 'darkvision', label: 'Dunkelsicht' },
  { key: 'blindsight', label: 'Blindsicht' },
  { key: 'tremorsense', label: 'Erschütterungssinn' },
  { key: 'truesight', label: 'Wahrer Blick' },
  { key: 'telepathy', label: 'Telepathie' },
];

export type SpeedMode = 'walk' | 'fly' | 'swim' | 'climb' | 'burrow';
export const SPEED_MODES: readonly { key: SpeedMode; label: string }[] = [
  { key: 'walk', label: 'Gehen' },
  { key: 'fly', label: 'Fliegen' },
  { key: 'swim', label: 'Schwimmen' },
  { key: 'climb', label: 'Klettern' },
  { key: 'burrow', label: 'Graben' },
];

/** Bewegungsarten, die „gleich deiner Bewegungsrate“ sein können (Wirkung 'speedEqual'). */
export type SpeedEqualMode = 'fly' | 'swim' | 'climb';
export const SPEED_EQUAL_MODES: readonly { key: SpeedEqualMode; label: string }[] = SPEED_MODES.filter((m): m is { key: SpeedEqualMode; label: string } => m.key === 'fly' || m.key === 'swim' || m.key === 'climb');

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
/** `perLevel` mit `plus`: „1 + Klassenstufe“ (Vorrat aus Würfeln wie bei einem Heillicht). */
export type UsesCount = number | { column: string } | ({ ability: AbilityKey } & CountScale) | ({ pb: true } & CountScale) | { perLevel: number; plus?: number };

/** Vielfaches (0,5 = halb, abgerundet) und fester Zuschlag: „zweimal dein ÜB“, „1 + Wei-Mod“. */
export interface CountScale {
  times?: number;
  plus?: number;
}
export const scaledCount = (n: number, s: CountScale): number => Math.floor(n * (s.times ?? 1)) + (s.plus ?? 0);
const reviveScale = (r: Record<string, unknown>): CountScale => ({
  ...(r['times'] === 0.5 || (isInt(r['times']) && r['times'] >= 2 && r['times'] <= 20) ? { times: r['times'] as number } : {}),
  ...(isInt(r['plus']) && r['plus'] !== 0 && Math.abs(r['plus']) <= 50 ? { plus: r['plus'] } : {}),
});

/**
 * Heilwirkung einer Aktion (an der Wirkung 'action', weil eine Aktion auch einen fremden Vorrat verbrauchen kann):
 * - 'roll': eine Nutzung (bzw. `cost`) verbrauchen und `dice` + Bonus heilen (Durchschnaufen: 1W10 + Kämpferstufe).
 * - 'points': der Vorrat zählt TP, die Menge wird frei gewählt (Handauflegen); `cure` entfernt einen dieser Zustände
 *   für `cost` Punkte statt zu heilen.
 * - 'dice': der Vorrat zählt Würfel mit `sides` Seiten; je Einsatz höchstens `perUse` Würfel (Zahl oder
 *   Attributsmodifikator, mindestens 1) – darüber nur ein Hinweis.
 */
export type HealSpec =
  | { mode: 'roll'; dice: string; bonus?: HealBonus; cost?: number }
  | { mode: 'points'; cure?: { conditions: ConditionKey[]; cost: number } }
  | { mode: 'dice'; sides: number; perUse?: number | { ability: AbilityKey } };

/** Bonus einer gewürfelten Heilung: Zahl, Stufe der Klasse (in der Klassenkombination nur diese) oder Attributsmod. */
export type HealBonus = number | { classLevel: true } | { ability: AbilityKey };

/**
 * Ein Summand temporärer TP bzw. einer Heilung ('tempHp', 'healFrom'): feste Zahl, Attributsmodifikator, Modifikator des
 * in einer Attributs-Wahl derselben Seite gewählten Attributs (Talente), `n` × Klassenstufe (in der Klassenkombination
 * nur diese), `n` × Charakterstufe oder der Übungsbonus.
 */
export type HealTerm = number | { ability: AbilityKey } | { abilityChoice: string } | { classLevel: number } | { characterLevel: number } | { pb: true };

/**
 * Gemeinsame Angaben von 'tempHp' und 'healFrom'. `dice` = feste Würfel („1W8“); `column` = Würfel aus einer Spalte des
 * Stufen-Blocks der Klasse (Zelle „W8“, „1W8“ oder „d8“), `rolls` = so oft gewürfelt (Vorgabe 1); `bonus` = Summanden;
 * `min` = mindestens so viel; `uses` = Kennung des Zählers, der verbraucht wird (eigener oder benannter fremder Vorrat),
 * `cost` = so viele je Einsatz (Vorgabe 1); `activation` = Aktionsart am Bogen (fehlt = „Andere“); `label` = Name des
 * Knopfes (fehlt = Titel des Merkmals); `half` (nur Heilung) = höchstens bis zur Hälfte der Höchst-TP des Ziels.
 */
export interface GainSpec {
  dice?: string;
  column?: string;
  rolls?: number;
  bonus?: HealTerm[];
  min?: number;
  uses?: string;
  cost?: number;
  activation?: Activation;
  label?: string;
  half?: true;
}

export const HEAL_MODES: readonly { key: HealSpec['mode']; label: string }[] = [
  { key: 'roll', label: 'Würfeln' },
  { key: 'points', label: 'Vorrat an TP' },
  { key: 'dice', label: 'Vorrat an Würfeln' },
];

/** Schulen der Magie wie im deutschen SRD (Wahl „Zauber“ mit `schools`). */
export const SPELL_SCHOOLS: readonly { key: string; label: string }[] = [
  'Bannmagie', 'Beschwörungsmagie', 'Erkenntnismagie', 'Hervorrufungsmagie', 'Illusionsmagie', 'Nekromantie', 'Verwandlungsmagie', 'Verzauberungsmagie',
].map((x) => ({ key: x, label: x }));

const SCHOOL_STEMS: readonly (readonly string[])[] = [
  ['bann', 'abjur'], ['beschw', 'conjur'], ['erkenntnis', 'divin'], ['hervorruf', 'evoc'], ['illusion'], ['nekro', 'necro'], ['verwandl', 'transm'], ['verzauber', 'enchant'],
];

/** Gleiche Schule der Magie? Deutsch oder englisch, Groß/klein und Endungen egal („Divination“ = „Erkenntnismagie“). */
export function sameSchool(a: string, b: string): boolean {
  const stem = (x: string) => {
    const t = x.trim().toLocaleLowerCase('de');
    const i = SCHOOL_STEMS.findIndex((s) => s.some((w) => t.startsWith(w)));
    return i >= 0 ? `#${i}` : t;
  };
  return a.trim() !== '' && stem(a) === stem(b);
}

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

/**
 * Wirkungsarten. „Ältere Spieler-Apps heben sie unverändert in `rest` auf“ gilt für Wirkungen oben im Baustein (und in
 * „Bei Klassenkombination“). In Möglichkeiten einer Liste (Anrufungen, Metamagie …) verwerfen Fassungen vor 0.1.27 eine
 * unbekannte Art beim Lesen still – dort fehlt sie dann in der älteren App (nichts stürzt ab, die Kampagne schreibt die
 * Spieler-App nie zurück). Seit 0.1.27 heben Möglichkeiten sie unter `rest` auf.
 */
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
  /** RK-Bonus nur ohne Rüstung (Armschienen der Verteidigung): zählt, solange keine Körperrüstung angelegt ist und – ohne
   * `shieldOk` – auch kein Schild. Eigene Art (kein Feld an 'acBonus'), damit ältere Spieler-Apps sie unverändert in
   * `rest` aufheben statt den Bonus immer zu zählen. */
  | { t: 'acBonusUnarmored'; amount: number; shieldOk?: true }
  /** Bewegung in Metern: setzen (höchster gesetzter Wert gilt) oder dazuzählen. */
  | { t: 'speed'; mode: SpeedMode; meters: number; op: 'set' | 'add' }
  /** Flug-, Schwimm- oder Kletterbewegung gleich der Gehbewegung (`factor` 2: doppelt so schnell). Gerechnet nach der
   * Gehbewegung; eine höhere gesetzte Bewegung derselben Art gilt weiter. Eigene Art (kein Feld an 'speed'), damit
   * ältere Spieler-Apps sie unverändert in `rest` aufheben statt ein unbekanntes Feld zu verwerfen. */
  | { t: 'speedEqual'; mode: SpeedEqualMode; factor: 1 | 2 }
  /** Sinn mit Reichweite in Metern (der größte gilt). */
  | { t: 'sense'; sense: SenseKey; meters: number }
  /** Resistenz; `immune`: Immunität; `vulnerable`: Anfälligkeit (geht vor `immune`). */
  | { t: 'resist'; damage: DamageType[]; immune?: true; vulnerable?: true }
  /** Immun gegen Zustände. */
  | { t: 'conditionImmune'; conditions: ConditionKey[] }
  /** Zauber (Seitenkennung) immer vorbereitet bzw. bekannt; `ability` = Zauberattribut dafür (fehlt = das der Klasse
   * bzw. eine Wahl in derselben Möglichkeit, z. B. Elfenabstammung); `abilityChoice` = Kennung einer Attributs-Wahl
   * derselben Seite: das dort gewählte Attribut ist das Zauberattribut (Talente „… das durch dieses Talent erhöhte
   * Attribut“). */
  | { t: 'spell'; spell: string; mode: 'prepared' | 'known'; ability?: AbilityKey; uses?: string; abilityChoice?: string }
  /** Feste SG bzw. fester Angriffsbonus eines Zaubers (Seitenkennung) aus einem Gegenstand („Rettungswurf-SG 15“): der Bogen
   * zeigt sie statt der Werte der Figur. Eigene Art statt eines Feldes an 'spell', damit ältere Spieler-Apps nichts
   * verlieren (sie zeigen weiter die SG der Figur). */
  | { t: 'spellDc'; spell: string; dc?: number; attack?: number }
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
   * Kurzen Rast zurück (Kampfrausch 1), der Rest mit der Langen. `regain`: nur angezeigt, wie viele zurückkommen
   * („1W6+1 im Morgengrauen“ bei Ladungen eines Gegenstands) – am Tisch gewürfelt.
   */
  | { t: 'uses'; id: string; label?: string; count: UsesCount; rest: RestKind; shortRegain?: number; regain?: string }
  /** Die Fähigkeit ist eine Aktion, Bonusaktion, Reaktion … (Reiter Aktionen); `uses` = Kennung ihrer Nutzungen. */
  | { t: 'action'; activation: Activation; uses?: string; heal?: HealSpec }
  /** Hinweis zu Rettungswürfen („Vorteil gegen Wirkungen, die du siehst“). */
  | { t: 'saveNote'; abilities: AbilityKey[] | 'all'; text: string }
  /** Natürliche Waffe oder Ähnliches: Angriff mit Attribut ('best' = Stä oder Ges), Schaden wie „1W6 Hieb“. */
  | { t: 'attack'; name: string; ability: AbilityKey | 'best'; damage: string; range: string }
  /** Angriffe je Aktion „Angriff“ (Zusätzlicher Angriff: 2); die höchste gilt. */
  | { t: 'extraAttack'; count: number }
  /** Bonus auf die Initiative: Zahl, Übungsbonus (Wachsam) oder Modifikator eines Attributs. */
  | { t: 'initiative'; amount: BonusAmount }
  /** Bonus auf Angriffs- bzw. Schadenswürfe mit Waffen: Fernkampf (Bogenschießen), Nahkampf oder alle. Wurfwaffen
   * sind Nahkampfwaffen; waffenlose und natürliche Angriffe sind keine Waffen und bekommen nichts. */
  | { t: 'weaponBonus'; amount: number; to: 'attack' | 'damage'; weapons: WeaponGroup }
  /** Bei einer Rast etwas bekommen – Heldische Inspiration nach der Langen Rast (Einfallsreich). Nur ein Schalter wird
   * eingeschaltet, nie ausgeschaltet. */
  | { t: 'restGain'; rest: RestKind; what: RestGainKind }
  /** Bonus auf Rettungswürfe (Ring des Schutzes: alle +1). */
  | { t: 'saveBonus'; abilities: AbilityKey[] | 'all'; amount: number }
  /** Attribut wird `score`, wenn es niedriger ist (Amulett der Gesundheit: Konstitution 19); höhere Werte bleiben. */
  | { t: 'abilitySet'; ability: AbilityKey; score: number }
  /** Magische Waffe: Bonus auf Angriffs- und Schadenswürfe nur mit diesem Gegenstand (Baustein 'item'). */
  | { t: 'itemWeapon'; attack: number; damage: number }
  /** Zeigt den Wert einer Spalte des Stufen-Blocks der Klasse auf Karte, Zähler und Aktion des Merkmals („Schadensbonus
   * +2“ aus Kampfrausch-Schaden, „Kampfkunst-Würfel 1W8“). Gezählt nach der Klassenstufe; `die`: die Zahl der Zelle ist
   * eine Anzahl Würfel mit so vielen Seiten (Raserei: „+2“ → „2W6“). Rechnet nichts, ändert keinen gespeicherten Pfad.
   * Eigene Art, damit ältere Spieler-Apps sie unverändert in `rest` aufheben. */
  | { t: 'columnValue'; column: string; label: string; die?: number; /** Den Würfel wirft der Spieler selbst: das Antippen verbraucht eine Nutzung (Schneidende Worte). Ältere Apps zeigen nur den Text. */ spend?: string }
  /** Rettungswurf-SG des Merkmals: 8 + Modifikator + ÜB. `ability` = festes Attribut oder 'spell' (Zauber-SG der Klasse
   * bzw. der Quelle); `abilityChoice` = Kennung einer Attributs-Wahl derselben Seite (Talente: „das durch dieses Talent
   * erhöhte Attribut“, geht vor `ability`); `save` = Rettungswurf des Ziels (nur angezeigt). Eigene Art (wie oben). */
  | { t: 'saveDc'; ability?: AbilityKey | 'spell'; abilityChoice?: string; save?: AbilityKey }
  /** Temporäre TP als Knopf am Bogen (Unermüdlichkeit, Segen des Dunklen Meisters, eingefügte Merkmale): Würfel bzw.
   * Würfel aus einer Spalte plus Summanden; der Knopf setzt die temporären TP auf den höheren Wert (nie addiert, nie
   * gesenkt). Eigene Art (wie oben), damit ältere Spieler-Apps sie unverändert in `rest` aufheben. */
  | ({ t: 'tempHp' } & GainSpec)
  /** Heilung, die 'action'.heal nicht fassen kann: Würfel aus einer Spalte („ein Wurf deines Kampfkunst-Würfels“), nur
   * Summanden („das Doppelte deiner Stufe“), ein fremder benannter Vorrat (`uses: 'channel-divinity'`) oder `hitDie`:
   * einen eigenen Trefferwürfel ausgeben (verbraucht `hd/<Klasse>`, Strapazierfähig). Eigene Art statt neuer Felder an
   * 'action'.heal, weil ältere Spieler-Apps neue Felder dort beim Speichern verwerfen würden. */
  | ({ t: 'healFrom'; hitDie?: true; /** Heilt nur andere (Göttlicher Funke): kein „Auf mich anwenden“. */ others?: true } & GainSpec)
  /** Schaden eines Merkmals ohne Angriffswurf, antippbar zum Würfeln (Untote versengen, Göttlicher Funke): `dice`, mit
   * `times` so oft wie der Modifikator dieses Attributs (mindestens einmal), dazu `bonus` = Modifikator eines Attributs;
   * `damage` = Art (mehrere: zur Wahl); `save` = Rettungswurf des Ziels gegen die Zauber-SG, `half`: Erfolg halbiert.
   * `at` = Name der Aktion, bei der er steht (auch die eines anderen Merkmals); an einer Heilung mit diesem Namen wird er
   * die zweite Möglichkeit im Fenster. Dieselbe Wirkung (Name) auf höherer Stufe ersetzt die frühere. Eigene Art (ältere Apps). */
  | { t: 'damageFrom'; dice: string; times?: AbilityKey; bonus?: AbilityKey; damage: DamageType[]; save?: AbilityKey; half?: true; at?: string; label?: string }
  /** Bonus auf Würfe (Alleskönner, Thaumaturg, Magier der Ordnung, Unbeugsamkeit): auf Fertigkeiten (`ids` = Fertigkeiten,
   * fehlt = alle), Attributswürfe (`ids` = Attribute, gilt auch für ihre Fertigkeiten und – bei Ges – die Initiative),
   * die Initiative oder Rettungswürfe (`ids` = Attribute). `onlyUnproficient`: nur ohne Übung; `min`: mindestens so viel
   * („mindestens +1“); `hint`: nur als Hinweis mit der Zahl, nicht dazugerechnet (Unbeugsamkeit: Wiederholung mit
   * +Kämpferstufe). Eigene Art, damit ältere Spieler-Apps sie unverändert in `rest` aufheben. */
  | { t: 'checkBonus'; on: CheckTarget; ids?: string[]; amount: CheckAmount; min?: number; onlyUnproficient?: true; hint?: true }
  /** Vorteil-Zeichen an Fertigkeit, Attributswurf, Initiative, Rettungswurf, Todesrettungswurf oder Angriffswürfen;
   * `ids` wie bei 'checkBonus' (fehlt = alle); `note` = nur unter dieser Bedingung (dann ein Hinweis statt Zeichen). */
  | { t: 'advantage'; on: RollTarget; ids?: string[]; note?: string; /** Entfällt, solange die Figur kampfunfähig ist (Gefahrengespür); ältere Apps übergehen das Feld ohne Schaden. */ able?: true }
  /** Mindestwurf als Hinweis: geübte Fertigkeiten (W20 unter `min` zählt als `min`, Verlässliches Talent) bzw. Würfe
   * eines Attributs (`ids`, Attributs- oder Rettungswurf) mit dem Attributswert als Mindestergebnis (`min: 'score'`,
   * Unbändige Stärke). Rechnet nichts. */
  | { t: 'rollFloor'; on: 'proficientSkills' | 'ability' | 'save'; ids?: AbilityKey[]; min: number | 'score' }
  /** Bonus auf Rettungswürfe in Höhe eines Attributsmodifikators (Aura des Schutzes: Cha, mindestens `min`) – nur für die
   * Figur selbst. Eigene Art statt eines Feldes an 'saveBonus' (ältere Spieler-Apps). */
  | { t: 'saveBonusAbility'; ability: AbilityKey; saves: AbilityKey[] | 'all'; min?: number }
  /** Eine verbrauchte Nutzung `target` (Kennung einer 'uses'-Wirkung, eigene oder benannte fremde) zurückholen, indem ein
   * Zauberplatz ab Grad `slotMin` (`pact`: nur Paktmagie) bzw. `cost` Einheiten eines anderen Vorrats verbraucht werden
   * („… unless you expend a level 5 spell slot …“, Wilde Wiederkehr). `amount` = so viele kommen zurück (Vorgabe 1;
   * Zaubereiauffrischung: halbe Zaubererstufe). Knopf „Zurückholen“ am Zähler. Eigene Art (ältere Spieler-Apps). */
  | { t: 'refill'; target: string; by: RefillBy; amount?: LevelAmount; /** Nur, wenn keine Nutzung mehr übrig ist – sonst ein Hinweis. */ empty?: true }
  /** Verbrauchte Zauberplätze zurückholen (Arkane Erholung, Natürliche Erholung, Magische Raffinesse): Grade zusammen bis
   * `upTo` (halbe Klassenstufe aufgerundet, Zahl, 'halfMax' = Hälfte der Höchstzahl aufgerundet, 'all' = alle), keiner
   * über `maxLevel`; `pact`: Plätze der Paktmagie; `rest` 'short' = nach einer Kurzen Rast (nur Hinweis); `uses` = Kennung
   * der Nutzung, die das verbraucht (einmal je Langer Rast). Dieselbe `uses` aus einer späteren Wirkung ersetzt die
   * frühere (Mystischer Meister). `cost` = dazu so viel aus einem anderen Vorrat (Wilde Wiederkehr: eine Tiergestalt). */
  | { t: 'slotRecovery'; upTo: LevelAmount | 'halfMax' | 'all'; maxLevel?: number; rest?: 'short'; pact?: true; uses?: string; label?: string; cost?: PoolCost }
  /** Punkte eines Vorrats (`from`, Kennung der Nutzung) und Zauberplätze ineinander umwandeln (Quelle der Magie): Platz →
   * so viele Punkte wie sein Grad; Punkte → Platz nach `table` (Grad, Kosten, Mindest-Klassenstufe als Hinweis). */
  | { t: 'convert'; from: string; to: 'slots'; table: ConvertStep[]; label?: string }
  /** Beliebig viele Nutzungen von `from` in einen einzigen Zauberplatz umwandeln, jede zählt `grades` Grade (Naturmagier);
   * `uses` = Kennung der eigenen Nutzung dafür (einmal je Langer Rast). Eigene Art (ältere Apps). */
  | { t: 'usesToSlot'; from: string; grades: number; uses?: string }
  /** Bei der Initiative einen Vorrat auffüllen bis `refillTo` (Zahl oder 'all'), wenn weniger übrig sind (Überlegene
   * Inspiration, Perfekter Fokus). Knopf am Bogen; eine Initiative-Reihenfolge gibt es nicht. */
  | { t: 'onInitiative'; target: string; refillTo: number | 'all'; label?: string }
  /** Eine benannte Möglichkeit als eigene Aktion mit Preis (Metamagie, Schlaghagel, Untote vertreiben): `cost` = so viele
   * aus einem Vorrat (Kennung der Nutzung); `text` = kurzer eigener Hinweis (Kosten ohne Zähler wie „1W6 Hinterhältiger
   * Angriff“). Auch in ChoiceOption.effects: die gewählte Möglichkeit erscheint als Aktion. Eigene Art (ältere Apps). */
  | { t: 'optionAction'; name: string; activation: Activation; cost?: PoolCost; text?: string; /** Ein waffenloser Angriff: steht mit Wurf und Schaden der Zeile „Waffenloser Angriff“ da. */ unarmed?: true;
      /** Rettungswurf des Ziels: nur Möglichkeiten mit einem zeigen dann die SG des Merkmals. Ältere Apps übergehen `save` und `takes` ohne Schaden. */ save?: AbilityKey;
      /** So viele Würfel weniger aus dieser Spalte (Raffinierter Schlag): Knopf mit den übrigen Würfeln. */ takes?: { column: string; n: number } }
  /** Angriffe mit anderem Attribut oder Schadenswürfel (Kampfkünste, Pakt der Klinge): für die Waffen `weapons` ('monk' =
   * einfache Nahkampfwaffen und Nahkampf-Kriegswaffen mit Leicht; 'choice' = die in der Waffenwahl `choice` derselben
   * Seite gewählten; 'none' = keine) und mit `unarmed` für waffenlose Angriffe. Es zählt das beste Attribut aus dem
   * üblichen und `abilities`, und der größere Würfel aus Waffe und `dice` bzw. Spalte `column`. `unarmored`: nur ohne
   * Rüstung und Schild. `conjured`: die gewählte Waffe wird beschworen (Paktwaffe) – Übung damit gehört dazu, und sie steht
   * auch ohne Gegenstand im Inventar bei den Angriffen; ältere Apps übergehen das Feld. Diese und die folgenden Arten sind
   * eigene Arten, damit ältere Apps sie in `rest` aufheben. */
  | { t: 'attackStyle'; weapons: StyleWeapons; choice?: string; unarmed?: true; abilities: AbilityKey[]; dice?: string; column?: string; unarmored?: true; conjured?: true }
  /** Zusätzlicher Schaden bei Treffern (Gleißende Schläge, Hinterhältiger Angriff, Flammenzunge): Würfel (`dice` bzw. Spalte
   * `column`; mit `die` ist deren Zahl eine Anzahl Würfel) und/oder ein fester Betrag. Ohne `note` steckt er im Schaden
   * der passenden Angriffe (`on`, `weapons` = nur diese Waffen-Seiten). Mit `note` gilt er nur unter dieser Bedingung:
   * Würfel werden eine eigene Schadenszeile, ein fester Betrag ein Hinweis am Angriff. `damage` = Art (mehrere: zur
   * Wahl; fehlt = wie der Angriff). Dieselbe Wirkung auf höherer Stufe (gleicher `label`) ersetzt die frühere. */
  | { t: 'extraDamage'; on: AttackGroup; weapons?: string[]; dice?: string; column?: string; die?: number; amount?: CheckAmount; damage?: DamageType[]; label?: string; note?: string;
      /** Schadensart aus einer Wahl derselben Seite: die Art, gegen die das Gewählte resistent macht (Odemwaffe nach Abstammung). */ damageChoice?: string }
  /** Kritischer Treffer mit Waffen und waffenlos schon ab dieser Zahl (Verbesserter kritischer Treffer: 19). */
  | { t: 'critRange'; from: number }
  /** Schadenswürfel einer zweihändig geführten Nahkampfwaffe zählen mindestens so viel (Kampf mit großen Waffen: 3). */
  | { t: 'damageFloor'; min: number }
  /** Bonus auf eigene Zauber: Schaden, Heilung, Zauber-SG oder Zauberangriff. `perGrade`: dazu der Grad des Platzes (Jünger
   * des Lebens); `max`: Heilwürfel zählen ihr Höchstes. Eingrenzen: `cantrips` nur Zaubertricks, `classOnly` nur Zauber
   * der Klasse, zu der das Merkmal gehört, `school` nur diese Schule, `damage` nur Zauber mit dieser Schadensart,
   * `choice` nur in dieser Zauberwahl derselben Seite Gewählte. `note`: gilt nur unter dieser Bedingung – ein Hinweis.
   * `uses` (nur mit `max`): gilt auch für Heilwürfel, die diesen Vorrat kosten (Göttliche Macht fokussieren). */
  | { t: 'spellBonus'; to: SpellBonusTarget; amount?: CheckAmount; perGrade?: true; max?: true; cantrips?: true; classOnly?: true; school?: string; damage?: DamageType[]; choice?: string; note?: string; uses?: string }
  /** Einen Zauber derselben Seite ohne Zauberplatz wirken – `spell` (Seite) bzw. die in der Wahl `choice` gewählten. Ohne
   * `uses` beliebig oft (Anrufungen, Zaubermeisterschaft), sonst für `cost` Nutzungen (Stab: 3 Ladungen). `grade` = Grad,
   * mit dem er dann wirkt (fehlt = sein eigener); `note` = kurzer Zusatz („nur auf dich“). Der Zauber selbst kommt weiter
   * aus der Wirkung 'spell' bzw. der Wahl – ältere Apps zeigen ihn dann ohne diese Möglichkeit. */
  | { t: 'spellCast'; spell?: string; choice?: string; /** Alle stets vorbereiteten Zauber derselben Quelle ab dem 1. Grad (Zirkelzauber). */ all?: true; uses?: string; cost?: number; grade?: number; note?: string; /** Jeder Würfel zählt mit seiner höchsten Zahl (Unholdische Vitalität). */ max?: true }
  /** Mehr Gehbewegung nur ohne Rüstung und Schild ('none', Mönch) bzw. nur ohne schwere Rüstung ('light', Barbar). */
  | { t: 'speedUnarmored'; meters: number; armor: 'none' | 'light' }
  /** Sinn um so viele Meter weiter; wer ihn sonst nicht hat, bekommt ihn mit dieser Reichweite. */
  | { t: 'senseAdd'; sense: SenseKey; meters: number }
  /** Auf so viele Gegenstände gleichzeitig einstimmen (sonst 3); die höchste Zahl gilt. */
  | { t: 'attunement'; max: number }
  /** Nur im Baustein einer Waffe: weitere Eigenschaften („Finesse“) und/oder andere Schadensart als die Grundwaffe. */
  | { t: 'weaponTraits'; properties?: string; damage?: DamageType }
  /**
   * „Läuft gerade“ (docs/charakterbau.md): Wirkungen, die nur gelten, solange der Eintrag `run/<Seite>/<id>` lebt –
   * eingeschaltet durch „Einsetzen“ (Merkmal) bzw. „Wirken“ (Zauber). `id` ist auf der Seite eindeutig und Teil des
   * Pfades – nie ändern. `by` = Name der 'optionAction', die es einschaltet (fehlt = jede andere Aktion der Seite).
   * `minutes` = Dauer (beim Zauber fehlt sie: aus seiner Wirkungsdauer), `until`: bis zum nächsten eigenen Zug bzw. bis
   * zum nächsten Angriffswurf. `self`: gilt immer der Figur (Zeichen des Jägers), ohne Frage „Auf mich“. `ends`: endet
   * mit 0 TP und Kampfunfähig (Kampfrausch). `noConcentration`: Einschalten beendet eine Konzentration. `pick` = was
   * dazu zu wählen ist (die Waffe, die Fertigkeit …) – Wirkungen ohne `ids`/`damage` meinen dann das Gewählte.
   * `level` an einer inneren Wirkung zählt beim Zauber den Grad des Platzes. Ältere Apps heben alles in `rest` auf.
   */
  | {
      t: 'while'; id: string; label?: string; by?: string; minutes?: number; until?: RunUntil; self?: true; ends?: 'incapacitated'; noConcentration?: true; pick?: RunPick;
      /** Läuft ohne eigenen Schalter mit, solange auf dieser Seite etwas läuft (Geistloser Kampfrausch im Kampfrausch). */
      during?: string;
      /** Zauber gegen andere (Verderben): Wirken schaltet beim Wirker nichts ein; nur unter „Jemand hat dich verzaubert“. */
      hostile?: true;
      effects: Effect[];
    }
  /** Bonus nur für die gewählte Waffe einer laufenden Wirkung (Heilige Waffe: Angriff + Cha, mindestens +1). */
  | { t: 'oneWeapon'; attack?: CheckAmount; damage?: CheckAmount; min?: number }
  /** RK mindestens so hoch (Rindenhaut: 17). */
  | { t: 'acMin'; value: number }
  /** Die Figur hat die Gestalt des gewählten Tiers (Tiergestalt; nur in 'while' mit `pick` 'form'): RK, Bewegung, Sinne,
   * Stärke, Geschicklichkeit, Konstitution und Angriffe aus domain/beasts; TP, Int, Wei, Cha und Übungen bleiben. */
  | { t: 'form' }
  /** Alle Bewegungsarten verdoppelt bzw. halbiert (Hast, Verlangsamen). */
  | { t: 'speedFactor'; factor: 2 | 0.5 }
  /** TP-Höchstwert höher; `perGrade`: je Grad des Platzes ab dem Grad des Zaubers noch einmal so viel (Beistand). */
  | { t: 'hpMax'; amount: number; perGrade?: true }
  /** Vorteil bzw. Nachteil nur auf bestimmte Angriffswürfe (Rücksichtsloser Angriff: mit Stärke; Intuitive Zauberei: Zauber
   * dieser Klasse). */
  | { t: 'attackMode'; way: 'advantage' | 'disadvantage'; with: AttackModeGroup; classOnly?: true }
  /** Zusatzwürfel am W20-Wurf (Segnen +1W4, Verderben −1W4); `ids` = nur diese Fertigkeiten. */
  | { t: 'rollDie'; on: RollDieTarget[]; ids?: SkillKey[]; dice: string; minus?: true }
  /** Die Figur hat so lange diesen Zustand (Unsichtbarkeit). */
  | { t: 'condition'; conditions: ConditionKey[] }
  /** Nur auf einer Zauberseite: Wirkungsdauer in Minuten ab diesem Grad des Platzes (Verwünschung: 2. Grad 4 Stunden). */
  | { t: 'spellDuration'; steps: { grade: number; minutes: number }[] }
  /** Schaden unterbricht die Konzentration auf diesen Zauber nicht (Unermüdlicher Jäger). */
  | { t: 'concentrationKeep'; spell: string }
  /** Eine natürliche 1 auf dem W20 darf neu gewürfelt werden; das neue Ergebnis gilt (Halblingsglück). Knopf in der
   * Meldung jedes eigenen W20-Wurfs. */
  | { t: 'd20Reroll' }
  /** Beim zweiten Angriff mit einer leichten Waffe zählt der Attributsmodifikator zum Schaden (Zwei-Waffen-Kampf). */
  | { t: 'offhandMod' }
  /** Wer die Nutzung `uses` einsetzt, bekommt den Vorrat `target` ganz zurück (Unglaublicher Stoffwechsel, Anhaltender
   * Kampfrausch); `initiative`: gedacht für den Initiativewurf – die Meldung bietet es dann an. */
  | { t: 'usesRefill'; uses: string; target: string; initiative?: true }
  /** Dieser Zauber würfelt seinen Zusatzschaden mit diesem Würfel (Feindestöter: Zeichen des Jägers 1W10 statt 1W6). */
  | { t: 'spellDie'; spell: string; dice: string }
  /**
   * Bei 0 TP nicht zu Boden gehen: Knopf über den Todesrettungswürfen, danach stehen die TP auf `hp` (Zahl oder das
   * `classLevel`-Fache der Klassenstufe). `save`: nur mit diesem Rettungswurf (SG `dc`, je Einsatz seit der letzten Rast
   * `step` mehr). `uses` = Nutzung, die das verbraucht (Durchhaltevermögen) bzw. – mit `save` – die Zählung der Einsätze;
   * dazu braucht es keine eigene 'uses'-Wirkung. `running` = nur, solange diese laufende Wirkung ('while') bis eben lief.
   */
  | { t: 'zeroHp'; uses: string; hp: number | { classLevel: number }; save?: { ability: AbilityKey; dc: number; step: number }; running?: string }
  /** Was sich nicht fassen lässt: ein Hinweis zum Selbsteintragen (erscheint auf der Karte und unter „Hinweise“). */
  | { t: 'note'; text: string };

/**
 * Schlüssel einer Nutzung in Ableitung und Bogen. Kennungen nach Teil-Nummer aus dem Einfüge-Import (`u0`, `u1b` …)
 * gelten nur auf ihrer Seite (zwei eingefügte Talente mit `u0` sind zwei Zähler); benannte Kennungen
 * (`bardic-inspiration`, `superiority-dice` …) gelten seitenübergreifend (höhere Stufe ersetzt Anzahl und Rast).
 * Der gespeicherte Pfad `use/<Quelle>/<id>` bleibt unverändert.
 */
export const usesKey = (page: string, id: string): string => (/^u\d+[a-z]?$/.test(id) ? `${page}#${id}` : id);

export type EffectType = EffectBody['t'];

/** Worauf ein Wurf-Bonus gilt (Wirkung 'checkBonus'). */
export type CheckTarget = 'skill' | 'ability' | 'initiative' | 'save';
/** Worauf ein Vorteil gilt (Wirkung 'advantage'). */
export type RollTarget = CheckTarget | 'deathSave' | 'attack';
export const ROLL_TARGETS: readonly { key: RollTarget; label: string }[] = [
  { key: 'skill', label: 'Fertigkeiten' },
  { key: 'ability', label: 'Attributswürfe' },
  { key: 'initiative', label: 'Initiative' },
  { key: 'save', label: 'Rettungswürfe' },
  { key: 'deathSave', label: 'Todesrettungswürfe' },
  { key: 'attack', label: 'Angriffswürfe' },
];
export const CHECK_TARGETS: readonly { key: CheckTarget; label: string }[] = ROLL_TARGETS.filter((x): x is { key: CheckTarget; label: string } => x.key !== 'deathSave' && x.key !== 'attack');

/** Höhe eines Wurf-Bonus: Zahl, Attributsmodifikator, halber Übungsbonus (abgerundet, `up`: aufgerundet), Übungsbonus
 * oder Klassenstufe, ganz oder halb abgerundet (in der Klassenkombination nur die der Quelle). */
export type CheckAmount = number | { ability: AbilityKey } | { halfPb: true; up?: true } | { pb: true } | { classLevel: true } | { halfClassLevel: true };

/** Womit eine Nutzung zurückkommt (Wirkung 'refill'): Zauberplatz ab Grad `slotMin` (`pact`: nur Paktmagie) bzw. `cost`
 * Einheiten eines anderen Vorrats (Kennung der Nutzung). */
export type RefillBy = { slotMin: number; pact?: true } | { uses: string; cost: number };
/** So viel aus einem Vorrat (Kennung der Nutzung). */
export interface PoolCost {
  uses: string;
  n: number;
}
/** Menge nach Stufe: Zahl, halbe Klassenstufe aufgerundet ('halfClassLevel') bzw. abgerundet ('halfClassLevelDown'). */
export type LevelAmount = number | 'halfClassLevel' | 'halfClassLevelDown';
/** Eine Zeile der Umwandlungstabelle: Platz dieses Grades kostet so viele Punkte; ab dieser Klassenstufe (nur Hinweis). */
export interface ConvertStep {
  level: number;
  cost: number;
  minLevel?: number;
}

/** Höhe eines Bonus: feste Zahl, Übungsbonus oder Modifikator eines Attributs. */
export type BonusAmount = number | { pb: true } | { ability: AbilityKey };

/** Für welche Waffenangriffe ein Waffenbonus gilt. */
export type WeaponGroup = 'ranged' | 'melee' | 'all';
export const WEAPON_GROUPS: readonly { key: WeaponGroup; label: string }[] = [
  { key: 'ranged', label: 'Fernkampfwaffen' },
  { key: 'melee', label: 'Nahkampfwaffen' },
  { key: 'all', label: 'alle Waffen' },
];

/** Waffen, für die eine Wirkung 'attackStyle' gilt. */
export type StyleWeapons = 'monk' | 'choice' | 'none';
export const STYLE_WEAPONS: readonly { key: StyleWeapons; label: string }[] = [
  { key: 'monk', label: 'Mönchswaffen' },
  { key: 'choice', label: 'gewählte Waffe' },
  { key: 'none', label: 'keine Waffen' },
];

/** Angriffe, bei denen zusätzlicher Schaden gilt (Wirkung 'extraDamage'); 'item' = nur die Waffe dieses Gegenstands. */
export type AttackGroup = 'feature' | 'weapon' | 'melee' | 'ranged' | 'meleeUnarmed' | 'strength' | 'heavy' | 'item';
export const ATTACK_GROUPS: readonly { key: AttackGroup; label: string }[] = [
  { key: 'weapon', label: 'alle Waffen' },
  { key: 'melee', label: 'Nahkampfwaffen' },
  { key: 'ranged', label: 'Fernkampfwaffen' },
  { key: 'meleeUnarmed', label: 'Nahkampfwaffen und waffenlos' },
  { key: 'strength', label: 'Angriffe mit Stärke' },
  { key: 'heavy', label: 'schwere Waffen' },
  { key: 'item', label: 'diese Waffe' },
  { key: 'feature', label: 'kein Angriff, Schaden des Merkmals' },
];

/** Worauf ein Zauberbonus gilt (Wirkung 'spellBonus'). */
export type SpellBonusTarget = 'damage' | 'heal' | 'dc' | 'attack';
export const SPELL_BONUS_TARGETS: readonly { key: SpellBonusTarget; label: string }[] = [
  { key: 'damage', label: 'Zauberschaden' },
  { key: 'heal', label: 'Heilzauber' },
  { key: 'dc', label: 'Zauber-SG' },
  { key: 'attack', label: 'Zauberangriff' },
];

/** Was eine Rast gewährt (Wirkung 'restGain'). */
export type RestGainKind = 'inspiration' | 'exhaustion';
export const REST_GAINS: readonly { key: RestGainKind; label: string }[] = [
  { key: 'inspiration', label: 'Heldische Inspiration' },
  { key: 'exhaustion', label: 'eine Stufe Erschöpfung weniger' },
];

/** Wann eine laufende Wirkung ohne feste Dauer endet. */
export type RunUntil = 'turn' | 'attack';
export const RUN_UNTILS: readonly { key: RunUntil; label: string }[] = [
  { key: 'turn', label: 'bis zu deinem nächsten Zug' },
  { key: 'attack', label: 'für den nächsten Angriff' },
];
/** Was bei einer laufenden Wirkung zu wählen ist. */
export type RunPick = { what: 'weapon'; group: WeaponGroup } | { what: 'skill' } | { what: 'ability'; only?: AbilityKey[] } | { what: 'damage'; only?: DamageType[] } | { what: 'form'; /** Kennung der Wahl „Bekannte Gestalten“ derselben Seite (auch ihre Fortsetzungen `<choice>-2` …). */ choice: string; /** Temporäre TP beim Verwandeln: so viele je Klassenstufe. */ temp?: number };
export const RUN_PICKS: readonly { key: RunPick['what']; label: string }[] = [
  { key: 'weapon', label: 'Waffe' },
  { key: 'skill', label: 'Fertigkeit' },
  { key: 'ability', label: 'Attribut' },
  { key: 'damage', label: 'Schadensart' },
  { key: 'form', label: 'Gestalt' },
];
export type AttackModeGroup = 'all' | 'weapon' | 'strength' | 'spell';
export const ATTACK_MODE_GROUPS: readonly { key: AttackModeGroup; label: string }[] = [
  { key: 'all', label: 'alle Angriffe' },
  { key: 'weapon', label: 'Waffen und waffenlos' },
  { key: 'strength', label: 'Angriffe mit Stärke' },
  { key: 'spell', label: 'Zauberangriffe' },
];
export type RollDieTarget = 'attack' | 'save' | 'check';
export const ROLL_DIE_TARGETS: readonly { key: RollDieTarget; label: string }[] = [
  { key: 'attack', label: 'Angriffswürfe' },
  { key: 'save', label: 'Rettungswürfe' },
  { key: 'check', label: 'Attributswürfe' },
];

export const EFFECT_NAMES: Record<EffectType, string> = {
  prof: 'Übung',
  expertise: 'Expertise',
  ability: 'Attributserhöhung',
  acBase: 'RK ohne Rüstung',
  acBonus: 'RK-Bonus',
  acBonusUnarmored: 'RK-Bonus ohne Rüstung',
  speed: 'Bewegung',
  speedEqual: 'Bewegung gleich Gehen',
  sense: 'Sinn',
  resist: 'Resistenz',
  spell: 'Zauber',
  spellDc: 'Zauber mit fester SG',
  hpPerLevel: 'TP je Stufe',
  mastery: 'Waffenmeisterschaft',
  grant: 'Seite gewähren',
  uses: 'Begrenzte Nutzungen',
  action: 'Aktion im Kampf',
  saveNote: 'Rettungswurf-Hinweis',
  attack: 'Angriff',
  extraAttack: 'Angriffe je Aktion',
  initiative: 'Initiative-Bonus',
  weaponBonus: 'Waffenbonus',
  restGain: 'Bei Rast',
  conditionImmune: 'Zustandsimmunität',
  saveBonus: 'Rettungswurf-Bonus',
  abilitySet: 'Attribut auf Wert',
  itemWeapon: 'Magische Waffe',
  columnValue: 'Wert aus der Klassentabelle',
  saveDc: 'Rettungswurf-SG',
  tempHp: 'Temporäre TP',
  healFrom: 'Heilung (Spalte, Stufe, Trefferwürfel)',
  damageFrom: 'Schaden ohne Angriff',
  checkBonus: 'Bonus auf Würfe',
  advantage: 'Vorteil',
  rollFloor: 'Mindestwurf',
  saveBonusAbility: 'Rettungswürfe + Attribut',
  refill: 'Nutzung zurückholen',
  slotRecovery: 'Zauberplätze zurückholen',
  convert: 'Punkte und Plätze umwandeln',
  usesToSlot: 'Nutzungen in einen Platz',
  onInitiative: 'Bei Initiative auffüllen',
  optionAction: 'Aktion mit Preis',
  attackStyle: 'Angriff mit anderem Attribut oder Würfel',
  extraDamage: 'Zusätzlicher Schaden',
  critRange: 'Kritisch schon ab',
  damageFloor: 'Mindestwurf beim Schaden',
  spellBonus: 'Bonus auf Zauber',
  spellCast: 'Zauber ohne Platz wirken',
  speedUnarmored: 'Bewegung ohne (schwere) Rüstung',
  senseAdd: 'Sinn weiter',
  attunement: 'Einstimmungen',
  weaponTraits: 'Eigenschaften dieser Waffe',
  while: 'Solange es läuft',
  oneWeapon: 'Bonus für die gewählte Waffe',
  acMin: 'RK mindestens',
  form: 'Gestalt eines Tiers',
  speedFactor: 'Bewegung mal',
  hpMax: 'TP-Höchstwert',
  attackMode: 'Vorteil/Nachteil auf bestimmte Angriffe',
  rollDie: 'Zusatzwürfel am Wurf',
  condition: 'Zustand, solange es läuft',
  spellDuration: 'Dauer bei höherem Grad',
  concentrationKeep: 'Konzentration hält bei Schaden',
  d20Reroll: 'Natürliche 1 neu würfeln',
  offhandMod: 'Zweite Waffe mit Modifikator',
  usesRefill: 'Einsetzen füllt einen Vorrat',
  spellDie: 'Zauber mit anderem Würfel',
  zeroHp: 'Bei 0 TP stehen bleiben',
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
  /** `profOrExpertise`: Übung, und wenn schon geübt, Expertise (Scharfsinn, Aufmerksam). Ältere Spieler-Apps kennen
   * das Merkmal nicht und behandeln die Wahl wie eine Übungswahl (bzw. eine Expertisewahl, wenn `expertise` auch steht);
   * die Kennung der Wahl bleibt gleich, gespeicherte Wahlen gelten weiter. Geht vor `expertise`. */
  | { from: 'skills'; only?: SkillKey[]; expertise?: true; profOrExpertise?: true }
  /** `saveProf`: das gewählte Attribut gibt zusätzlich Übung im Rettungswurf (Talent wie „Unverwüstlich“). */
  | { from: 'abilities'; only?: AbilityKey[]; amount: number; maxPer?: number; max?: number; saveProf?: true }
  | { from: 'languages'; only?: string[]; rare?: true }
  | { from: 'tools'; only?: string[] }
  /** `properties`: nur Waffen mit einer dieser Eigenschaften (Name wie im Werte-Block, z. B. Finesse, Leicht) – andere
   * bleiben mit Hinweis in der Liste (Schurke: Waffenmeisterschaft). */
  | { from: 'weapons'; categories?: WeaponCategory[]; mastery?: true; melee?: true; properties?: string[] }
  | { from: 'pages'; under?: string; kind?: string; variant?: RuleVariant; featCategory?: FeatCategory }
  /** `anyClass`: Zauber aller Klassen (Talente); `schools`: nur diese Schulen (Name wie im Werte-Block, z. B.
   * Erkenntnismagie); `ritual`: nur Rituale; `uses`: Kennung der Nutzungen, die jeder gewählte Zauber bekommt (einmal
   * ohne Platz); `abilityChoice`: Zauberattribut aus einer Attributs-Wahl derselben Seite (wie bei Effect 'spell');
   * `alsoClasses`: Listen weiterer Klassen dazu, ab Klassenstufe `alsoFrom` (fehlt = gleich); `always`: die gewählten
   * Zauber sind immer vorbereitet und zählen nicht zum Kontingent der Klasse; `owned`: aus den Zaubern, die die Figur
   * schon hat – die Wahl gewährt nichts, sie benennt nur (Qualvoller Strahl). */
  | {
      from: 'spells';
      classPage?: string;
      minLevel: number;
      maxLevel: number;
      mode: 'known' | 'prepared';
      ability?: AbilityKey;
      anyClass?: true;
      schools?: string[];
      ritual?: true;
      uses?: string;
      abilityChoice?: string;
      alsoClasses?: string[];
      alsoFrom?: number;
      always?: true;
      owned?: true;
    };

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
  /** Voraussetzung: ab dieser Stufe (Klassenstufe der Wahl, sonst Charakterstufe) – nur ein Hinweis, nie gesperrt. Fehlt
   * es, wird es aus `text` gelesen („Voraussetzung: Ab 5. Hexenmeisterstufe“, „Prerequisite: Level 5+ Warlock“). */
  minLevel?: number;
  /** Voraussetzung: andere Möglichkeiten derselben Wahl (Kennungen), z. B. „Pakt der Klinge“ – nur ein Hinweis. */
  requires?: string[];
  /** Darf mehr als einmal gewählt werden (auf einer anderen Stufe): dann kein „schon gewählt“. */
  repeatable?: true;
  /** Wirkungen, die diese Fassung nicht lesen kann (aus einer neueren) – aufgehoben, nie verworfen. Erst seit 0.1.27:
   * ältere Fassungen verwerfen unbekannte Wirkungen in Möglichkeiten beim Lesen (nur oben im Baustein heben sie sie auf). */
  rest?: unknown[];
}

/**
 * Eine Wahl. `id` ist auf der Seite eindeutig (über alle Bausteine der Seite) und Teil des gespeicherten Pfades –
 * nie ändern, sonst verwaist die Wahl (sie bleibt gespeichert und erscheint unter „Verwaiste Wahlen“).
 * - `count`: wie viele; `{ column }` = aus einer Spalte des Stufen-Blocks der Klasse (Zuwachs je Stufe, z. B.
 *   Zaubertricks `srd521-c-cantrips`); `{ pb }` = so viele wie der Übungsbonus der Charakterstufe (je Erhöhung des
 *   Übungsbonus eine weitere: Ritualwirker).
 * - `at`: auf welchen Stufen (wieder) gewählt wird; fehlt = auf jeder Stufe der Fähigkeit (`FeatureRule.levels`),
 *   sonst auf der ersten Stufe der Quelle. Mit `{ column }` zusätzlich auf jeder Stufe, auf der die Spalte steigt.
 * - `optional`: darf leer bleiben, ohne „!“ (nichts ist je Pflicht – „!“ ist nur ein Hinweis).
 */
export interface Choice {
  id: string;
  label: string;
  count: number | { column: string } | { pb: true };
  at?: number[];
  from: ChoiceFrom;
  optional?: true;
}

// ---------------------------------------------------------------- Bausteine

export type RuleVariant = 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'feature' | 'item';

export const RULE_VARIANT_NAMES: Record<RuleVariant, string> = {
  class: 'Klasse',
  subclass: 'Unterklasse',
  species: 'Spezies',
  background: 'Hintergrund',
  feat: 'Talent',
  feature: 'Fähigkeit',
  item: 'Gegenstand',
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
  /** Vom Spielleiter selbst Entferntes (Schlüssel, siehe domain/ruleGone): „Regeln auffrischen“ bringt es nicht zurück. */
  gone?: string[];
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

/** „Stärke und Charisma“, „Stärke oder Geschicklichkeit“: Hauptattribute einer Klasse, verbunden wie in ihrer Klassenkombination. */
export const joinPrimary = (rule: { multiclass?: MulticlassRule }, names: readonly string[]): string => names.join(rule.multiclass && !rule.multiclass.requiresAny ? ' und ' : ' oder ');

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

/** Wann ein Gegenstand wirkt: im Inventar, angelegt (getragen/geführt) oder angelegt und eingestimmt (5E 2024). */
export type ItemNeeds = 'carried' | 'equipped' | 'attuned';
export const ITEM_NEEDS: readonly { key: ItemNeeds; label: string }[] = [
  { key: 'carried', label: 'im Besitz' },
  { key: 'equipped', label: 'angelegt' },
  { key: 'attuned', label: 'angelegt und eingestimmt' },
];

/** Grundgegenstand einer magischen Waffe bzw. Rüstung: feste Seite oder je Exemplar gewählt (`inv/<id>/base`). */
export type ItemBaseKind = 'weapon' | 'armor' | 'shield';
export const ITEM_BASE_KINDS: readonly { key: ItemBaseKind; label: string }[] = [
  { key: 'weapon', label: 'Waffe' },
  { key: 'armor', label: 'Rüstung' },
  { key: 'shield', label: 'Schild' },
];
/** Gegenstände, die beim Benutzen verbraucht werden (Titel der Seite): ihre Heilung nimmt ein Stück aus dem Inventar. */
export const ITEM_CARRIED_USE = /(?:trank|tränke|elixier|potion|elixir)/i;
export type ItemBase = { page: string } | { pick: ItemBaseKind };

/**
 * Gegenstand (Seite im Bereich Gegenstände): was er bewirkt, solange er `needs` erfüllt. Wirkungen und Wahlen wie bei
 * jeder Quelle (RK-Bonus, Rettungswürfe, Attribut auf Wert, Resistenz, Bewegung, Zauber, Nutzungen/Ladungen …); die
 * Wahlen gelten je Exemplar (`inv/<id>/o-<Wahl>`). Nichts sperrt – was nicht passt, wird ein Hinweis.
 */
export interface ItemRule extends RuleCommon {
  variant: 'item';
  needs: ItemNeeds;
  base: ItemBase | null;
}

export type RuleBlock = ClassRule | SubclassRule | SpeciesRule | BackgroundRule | FeatRule | FeatureRule | ItemRule;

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
    case 'item':
      return { variant, ...common, needs: 'equipped', base: null };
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

/** Höhe eines Bonus lesen; null = unbrauchbar. */
export function reviveBonusAmount(x: unknown): BonusAmount | null {
  if (isNum(x)) return x;
  if (isObj(x) && x['pb'] === true) return { pb: true };
  if (isObj(x) && isAbility(x['ability'])) return { ability: x['ability'] };
  return null;
}

/** Würfelangabe einer Heilung: „1W10“, „2d8“ (ohne Bonus). */
const HEAL_DICE = /^\s*(\d{1,2})\s*[WwDd]\s*(\d{1,3})\s*$/;

/** Heilwirkung lesen; null = keine oder unbrauchbar (die Aktion bleibt trotzdem erhalten). */
export function reviveHeal(x: unknown): HealSpec | null {
  if (!isObj(x)) return null;
  switch (x['mode']) {
    case 'roll': {
      const m = typeof x['dice'] === 'string' ? HEAL_DICE.exec(x['dice']) : null;
      if (!m || Number(m[1]) < 1 || Number(m[2]) < 2) return null;
      const out: HealSpec = { mode: 'roll', dice: `${Number(m[1])}W${Number(m[2])}` };
      const b = x['bonus'];
      if (isInt(b) && b !== 0) out.bonus = b;
      else if (isObj(b) && b['classLevel'] === true) out.bonus = { classLevel: true };
      else if (isObj(b) && isAbility(b['ability'])) out.bonus = { ability: b['ability'] };
      if (isInt(x['cost']) && x['cost'] >= 2 && x['cost'] <= 100) out.cost = x['cost'];
      return out;
    }
    case 'points': {
      const out: HealSpec = { mode: 'points' };
      const c = x['cure'];
      if (isObj(c)) {
        const conditions = strs(c['conditions']).filter((k): k is ConditionKey => oneOf(k, CONDITION_TYPES));
        if (conditions.length && isInt(c['cost']) && c['cost'] >= 1 && c['cost'] <= 100) out.cure = { conditions: [...new Set(conditions)], cost: c['cost'] };
      }
      return out;
    }
    case 'dice': {
      if (!isInt(x['sides']) || x['sides'] < 2 || x['sides'] > 100) return null;
      const out: HealSpec = { mode: 'dice', sides: x['sides'] };
      const p = x['perUse'];
      if (isInt(p) && p >= 1 && p <= 50) out.perUse = p;
      else if (isObj(p) && isAbility(p['ability'])) out.perUse = { ability: p['ability'] };
      return out;
    }
    default:
      return null;
  }
}

/** Einen Summanden lesen; null = unbrauchbar. */
export function reviveHealTerm(x: unknown): HealTerm | null {
  if (isInt(x) && x !== 0 && Math.abs(x) <= 100) return x;
  if (!isObj(x)) return null;
  if (isAbility(x['ability'])) return { ability: x['ability'] };
  if (isChoiceId(x['abilityChoice'])) return { abilityChoice: x['abilityChoice'] };
  if (isInt(x['classLevel']) && x['classLevel'] >= 1 && x['classLevel'] <= 10) return { classLevel: x['classLevel'] };
  if (isInt(x['characterLevel']) && x['characterLevel'] >= 1 && x['characterLevel'] <= 10) return { characterLevel: x['characterLevel'] };
  if (x['pb'] === true) return { pb: true };
  return null;
}

/** Angaben von 'tempHp'/'healFrom' lesen (Unbrauchbares fällt weg, die Wirkung bleibt). */
function reviveGain(r: Record<string, unknown>): GainSpec {
  const g: GainSpec = {};
  const m = typeof r['dice'] === 'string' ? HEAL_DICE.exec(r['dice']) : null;
  if (m && Number(m[1]) >= 1 && Number(m[2]) >= 2) g.dice = `${Number(m[1])}W${Number(m[2])}`;
  if (typeof r['column'] === 'string' && r['column'].trim() !== '') g.column = r['column'].trim();
  if (isInt(r['rolls']) && r['rolls'] >= 2 && r['rolls'] <= 20) g.rolls = r['rolls'];
  const bonus = Array.isArray(r['bonus']) ? r['bonus'].map(reviveHealTerm).filter((x): x is HealTerm => x !== null) : [];
  if (bonus.length) g.bonus = bonus;
  if (isInt(r['min']) && r['min'] >= 1 && r['min'] <= 100) g.min = r['min'];
  if (isChoiceId(r['uses'])) g.uses = r['uses'];
  if (isInt(r['cost']) && r['cost'] >= 2 && r['cost'] <= 100) g.cost = r['cost'];
  if (oneOf(r['activation'], ACTIVATIONS)) g.activation = r['activation'];
  if (typeof r['label'] === 'string' && r['label'].trim() !== '') g.label = r['label'].trim();
  return g;
}

/** Würfelangabe ohne Bonus lesen („1d8“ → „1W8“); null = keine. */
function diceOf(x: unknown): string | null {
  const m = typeof x === 'string' ? HEAL_DICE.exec(x) : null;
  return m && Number(m[1]) >= 1 && Number(m[2]) >= 2 ? `${Number(m[1])}W${Number(m[2])}` : null;
}
const damageTypes = (x: unknown): DamageType[] => strs(x).filter((d): d is DamageType => oneOf(d, DAMAGE_TYPES));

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
    case 'acBonusUnarmored': {
      if (!isNum(r['amount'])) return null;
      const e: EffectBody = { t: 'acBonusUnarmored', amount: r['amount'] };
      if (r['shieldOk'] === true) e.shieldOk = true;
      return withLevel(e, r);
    }
    case 'spellDc': {
      if (typeof r['spell'] !== 'string') return null;
      const e: EffectBody = { t: 'spellDc', spell: r['spell'] };
      if (isInt(r['dc']) && r['dc'] >= 1 && r['dc'] <= 40) e.dc = r['dc'];
      if (isInt(r['attack']) && Math.abs(r['attack']) <= 30) e.attack = r['attack'];
      return withLevel(e, r);
    }
    case 'speed':
      if (!oneOf(r['mode'], SPEED_MODES) || !isNum(r['meters'])) return null;
      return withLevel({ t: 'speed', mode: r['mode'], meters: r['meters'], op: r['op'] === 'add' ? 'add' : 'set' }, r);
    case 'speedEqual':
      if (!oneOf(r['mode'], SPEED_EQUAL_MODES)) return null;
      return withLevel({ t: 'speedEqual', mode: r['mode'], factor: r['factor'] === 2 ? 2 : 1 }, r);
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
      if (isChoiceId(r['abilityChoice'])) e.abilityChoice = r['abilityChoice'];
      return withLevel(e, r);
    }
    case 'uses': {
      if (!isChoiceId(r['id'])) return null;
      const c = r['count'];
      const count: UsesCount =
        isObj(c) && typeof c['column'] === 'string' && c['column'] !== ''
          ? { column: c['column'] }
          : isObj(c) && isAbility(c['ability'])
            ? { ability: c['ability'], ...reviveScale(c) }
            : isObj(c) && c['pb'] === true
              ? { pb: true, ...reviveScale(c) }
              : isObj(c) && isInt(c['perLevel']) && c['perLevel'] >= 1 && c['perLevel'] <= 20
                ? isInt(c['plus']) && c['plus'] !== 0 && Math.abs(c['plus']) <= 50
                  ? { perLevel: c['perLevel'], plus: c['plus'] }
                  : { perLevel: c['perLevel'] }
                : isInt(c) && c >= 0
                ? c
                : 1;
      const e: EffectBody = { t: 'uses', id: r['id'], count, rest: r['rest'] === 'short' ? 'short' : 'long' };
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'];
      if (isInt(r['shortRegain']) && r['shortRegain'] >= 1) e.shortRegain = r['shortRegain'];
      if (typeof r['regain'] === 'string' && r['regain'].trim() !== '') e.regain = r['regain'].trim();
      return withLevel(e, r);
    }
    case 'action': {
      const e: EffectBody = { t: 'action', activation: oneOf(r['activation'], ACTIVATIONS) ? r['activation'] : 'action' };
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      const heal = reviveHeal(r['heal']);
      if (heal) e.heal = heal;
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
    case 'initiative': {
      const amount = reviveBonusAmount(r['amount']);
      return amount === null ? null : withLevel({ t: 'initiative', amount }, r);
    }
    case 'weaponBonus': {
      if (!isNum(r['amount']) || (r['to'] !== 'attack' && r['to'] !== 'damage') || !oneOf(r['weapons'], WEAPON_GROUPS)) return null;
      return withLevel({ t: 'weaponBonus', amount: r['amount'], to: r['to'], weapons: r['weapons'] }, r);
    }
    case 'restGain':
      if ((r['rest'] !== 'short' && r['rest'] !== 'long') || !oneOf(r['what'], REST_GAINS)) return null;
      return withLevel({ t: 'restGain', rest: r['rest'], what: r['what'] }, r);
    case 'mastery':
      return withLevel({ t: 'mastery', weapons: strs(r['weapons']) }, r);
    case 'grant': {
      if (typeof r['page'] !== 'string' || r['page'] === '') return null;
      const e: EffectBody = { t: 'grant', page: r['page'] };
      if (typeof r['param'] === 'string' && r['param'] !== '') e.param = r['param'];
      return withLevel(e, r);
    }
    case 'saveBonus':
      if (!isNum(r['amount'])) return null;
      return withLevel({ t: 'saveBonus', abilities: r['abilities'] === 'all' ? 'all' : abilities(r['abilities']), amount: r['amount'] }, r);
    case 'abilitySet':
      if (!isAbility(r['ability']) || !isInt(r['score']) || r['score'] < 1 || r['score'] > 30) return null;
      return withLevel({ t: 'abilitySet', ability: r['ability'], score: r['score'] }, r);
    case 'itemWeapon':
      if (!isInt(r['attack']) || !isInt(r['damage'])) return null;
      return withLevel({ t: 'itemWeapon', attack: r['attack'], damage: r['damage'] }, r);
    case 'columnValue': {
      if (typeof r['column'] !== 'string') return null;
      const e: EffectBody = { t: 'columnValue', column: r['column'], label: str(r['label']) };
      if (isInt(r['die']) && r['die'] >= 2 && r['die'] <= 100) e.die = r['die'];
      if (isChoiceId(r['spend'])) e.spend = r['spend'];
      return withLevel(e, r);
    }
    case 'saveDc': {
      const e: EffectBody = { t: 'saveDc' };
      if (r['ability'] === 'spell' || isAbility(r['ability'])) e.ability = r['ability'];
      if (isChoiceId(r['abilityChoice'])) e.abilityChoice = r['abilityChoice'];
      if (isAbility(r['save'])) e.save = r['save'];
      return withLevel(e, r);
    }
    case 'tempHp':
      return withLevel({ t: 'tempHp', ...reviveGain(r) }, r);
    case 'healFrom': {
      const e: EffectBody = { t: 'healFrom', ...reviveGain(r) };
      if (r['half'] === true) e.half = true;
      if (r['hitDie'] === true) e.hitDie = true;
      if (r['others'] === true) e.others = true;
      return withLevel(e, r);
    }
    case 'damageFrom': {
      const dice = diceOf(r['dice']);
      if (!dice) return null;
      const e: EffectBody = { t: 'damageFrom', dice, damage: damageTypes(r['damage']) };
      if (isAbility(r['times'])) e.times = r['times'];
      if (isAbility(r['bonus'])) e.bonus = r['bonus'];
      if (isAbility(r['save'])) e.save = r['save'];
      if (r['half'] === true) e.half = true;
      if (typeof r['at'] === 'string' && r['at'].trim() !== '') e.at = r['at'].trim();
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'].trim();
      return withLevel(e, r);
    }
    case 'usesToSlot': {
      if (!isChoiceId(r['from'])) return null;
      const e: EffectBody = { t: 'usesToSlot', from: r['from'], grades: isInt(r['grades']) && r['grades'] >= 1 && r['grades'] <= 9 ? r['grades'] : 1 };
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      return withLevel(e, r);
    }
    case 'form':
      return withLevel({ t: 'form' }, r);
    case 'checkBonus': {
      if (!oneOf(r['on'], CHECK_TARGETS)) return null;
      const amount = reviveCheckAmount(r['amount']);
      if (amount === null) return null;
      const e: EffectBody = { t: 'checkBonus', on: r['on'], amount };
      const ids = rollIds(r['on'], r['ids']);
      if (ids) e.ids = ids;
      if (isInt(r['min']) && r['min'] >= 1 && r['min'] <= 20) e.min = r['min'];
      if (r['onlyUnproficient'] === true) e.onlyUnproficient = true;
      if (r['hint'] === true) e.hint = true;
      return withLevel(e, r);
    }
    case 'advantage': {
      if (!oneOf(r['on'], ROLL_TARGETS)) return null;
      const e: EffectBody = { t: 'advantage', on: r['on'] };
      const ids = rollIds(r['on'], r['ids']);
      if (ids) e.ids = ids;
      if (r['able'] === true) e.able = true;
      if (typeof r['note'] === 'string' && r['note'].trim() !== '') e.note = r['note'].trim();
      return withLevel(e, r);
    }
    case 'rollFloor': {
      const on = r['on'];
      if (on !== 'proficientSkills' && on !== 'ability' && on !== 'save') return null;
      const min = r['min'] === 'score' ? 'score' : isInt(r['min']) && r['min'] >= 2 && r['min'] <= 30 ? r['min'] : null;
      if (min === null) return null;
      const e: EffectBody = { t: 'rollFloor', on, min };
      const ids = on === 'proficientSkills' ? null : abilities(r['ids']);
      if (ids && ids.length) e.ids = ids;
      return withLevel(e, r);
    }
    case 'saveBonusAbility': {
      if (!isAbility(r['ability'])) return null;
      const e: EffectBody = { t: 'saveBonusAbility', ability: r['ability'], saves: r['saves'] === 'all' || r['saves'] === undefined ? 'all' : abilities(r['saves']) };
      if (isInt(r['min']) && r['min'] >= 1 && r['min'] <= 10) e.min = r['min'];
      return withLevel(e, r);
    }
    case 'refill': {
      if (!isChoiceId(r['target'])) return null;
      const b = r['by'];
      let by: RefillBy | null = null;
      if (isObj(b) && isInt(b['slotMin']) && b['slotMin'] >= 1 && b['slotMin'] <= 9) by = b['pact'] === true ? { slotMin: b['slotMin'], pact: true } : { slotMin: b['slotMin'] };
      else if (isObj(b) && isChoiceId(b['uses'])) by = { uses: b['uses'], cost: isInt(b['cost']) && b['cost'] >= 1 && b['cost'] <= 100 ? b['cost'] : 1 };
      if (!by) return null;
      const e: EffectBody = { t: 'refill', target: r['target'], by };
      const amount = reviveLevelAmount(r['amount']);
      if (amount !== null && amount !== 1) e.amount = amount;
      if (r['empty'] === true) e.empty = true;
      return withLevel(e, r);
    }
    case 'slotRecovery': {
      const up = r['upTo'];
      const upTo = up === 'halfMax' || up === 'all' ? up : up === undefined ? null : reviveLevelAmount(up);
      if (upTo === null) return null;
      const e: EffectBody = { t: 'slotRecovery', upTo };
      if (isInt(r['maxLevel']) && r['maxLevel'] >= 1 && r['maxLevel'] <= 9) e.maxLevel = r['maxLevel'];
      if (r['rest'] === 'short') e.rest = 'short';
      if (r['pact'] === true) e.pact = true;
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'].trim();
      const cost = revivePoolCost(r['cost']);
      if (cost) e.cost = cost;
      return withLevel(e, r);
    }
    case 'convert': {
      if (!isChoiceId(r['from'])) return null;
      const table = (Array.isArray(r['table']) ? r['table'] : [])
        .map((x): ConvertStep | null => {
          if (!isObj(x) || !isInt(x['level']) || x['level'] < 1 || x['level'] > 9 || !isInt(x['cost']) || x['cost'] < 0 || x['cost'] > 100) return null;
          const s: ConvertStep = { level: x['level'], cost: x['cost'] };
          if (isInt(x['minLevel']) && x['minLevel'] >= 1 && x['minLevel'] <= 20) s.minLevel = x['minLevel'];
          return s;
        })
        .filter((x): x is ConvertStep => x !== null)
        .filter((x, i, all) => all.findIndex((y) => y.level === x.level) === i)
        .sort((a, b) => a.level - b.level);
      const e: EffectBody = { t: 'convert', from: r['from'], to: 'slots', table };
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'].trim();
      return withLevel(e, r);
    }
    case 'onInitiative': {
      if (!isChoiceId(r['target'])) return null;
      const to = r['refillTo'];
      const refillTo = to === 'all' ? 'all' : isInt(to) && to >= 1 && to <= 100 ? to : null;
      if (refillTo === null) return null;
      const e: EffectBody = { t: 'onInitiative', target: r['target'], refillTo };
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'].trim();
      return withLevel(e, r);
    }
    case 'optionAction': {
      const e: EffectBody = { t: 'optionAction', name: str(r['name']).trim(), activation: oneOf(r['activation'], ACTIVATIONS) ? r['activation'] : 'other' };
      const cost = revivePoolCost(r['cost']);
      if (cost) e.cost = cost;
      if (typeof r['text'] === 'string' && r['text'].trim() !== '') e.text = r['text'].trim();
      if (r['unarmed'] === true) e.unarmed = true;
      if (isAbility(r['save'])) e.save = r['save'];
      const takes = r['takes'];
      if (isObj(takes) && typeof takes['column'] === 'string' && takes['column'] !== '' && isInt(takes['n']) && takes['n'] >= 1 && takes['n'] <= 20) e.takes = { column: takes['column'], n: takes['n'] };
      return withLevel(e, r);
    }
    case 'attackStyle': {
      const e: EffectBody = { t: 'attackStyle', weapons: oneOf(r['weapons'], STYLE_WEAPONS) ? r['weapons'] : 'none', abilities: abilities(r['abilities']) };
      if (isChoiceId(r['choice'])) e.choice = r['choice'];
      if (r['unarmed'] === true) e.unarmed = true;
      const dice = diceOf(r['dice']);
      if (dice) e.dice = dice;
      if (typeof r['column'] === 'string' && r['column'].trim() !== '') e.column = r['column'].trim();
      if (r['unarmored'] === true) e.unarmored = true;
      if (r['conjured'] === true) e.conjured = true;
      return withLevel(e, r);
    }
    case 'extraDamage': {
      if (!oneOf(r['on'], ATTACK_GROUPS)) return null;
      const e: EffectBody = { t: 'extraDamage', on: r['on'] };
      const weapons = strs(r['weapons']);
      if (weapons.length) e.weapons = weapons;
      const dice = diceOf(r['dice']);
      if (dice) e.dice = dice;
      if (typeof r['column'] === 'string' && r['column'].trim() !== '') e.column = r['column'].trim();
      if (isInt(r['die']) && r['die'] >= 2 && r['die'] <= 100) e.die = r['die'];
      const amount = r['amount'] === undefined ? null : reviveCheckAmount(r['amount']);
      if (amount !== null) e.amount = amount;
      const damage = damageTypes(r['damage']);
      if (damage.length) e.damage = damage;
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'].trim();
      if (typeof r['note'] === 'string' && r['note'].trim() !== '') e.note = r['note'].trim();
      if (isChoiceId(r['damageChoice'])) e.damageChoice = r['damageChoice'];
      return withLevel(e, r);
    }
    case 'critRange':
      return isInt(r['from']) && r['from'] >= 2 && r['from'] <= 20 ? withLevel({ t: 'critRange', from: r['from'] }, r) : null;
    case 'damageFloor':
      return isInt(r['min']) && r['min'] >= 2 && r['min'] <= 12 ? withLevel({ t: 'damageFloor', min: r['min'] }, r) : null;
    case 'spellBonus': {
      if (!oneOf(r['to'], SPELL_BONUS_TARGETS)) return null;
      const e: EffectBody = { t: 'spellBonus', to: r['to'] };
      const amount = r['amount'] === undefined ? null : reviveCheckAmount(r['amount']);
      if (amount !== null) e.amount = amount;
      if (r['perGrade'] === true) e.perGrade = true;
      if (r['max'] === true) e.max = true;
      if (r['cantrips'] === true) e.cantrips = true;
      if (r['classOnly'] === true) e.classOnly = true;
      if (typeof r['school'] === 'string' && r['school'].trim() !== '') e.school = r['school'].trim();
      const damage = damageTypes(r['damage']);
      if (damage.length) e.damage = damage;
      if (isChoiceId(r['choice'])) e.choice = r['choice'];
      if (typeof r['note'] === 'string' && r['note'].trim() !== '') e.note = r['note'].trim();
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      return withLevel(e, r);
    }
    case 'spellCast': {
      const e: EffectBody = { t: 'spellCast' };
      if (typeof r['spell'] === 'string' && r['spell'] !== '') e.spell = r['spell'];
      if (isChoiceId(r['choice'])) e.choice = r['choice'];
      if (r['all'] === true) e.all = true;
      if (r['max'] === true) e.max = true;
      if (isChoiceId(r['uses'])) e.uses = r['uses'];
      if (isInt(r['cost']) && r['cost'] >= 0 && r['cost'] <= 100) e.cost = r['cost'];
      if (isInt(r['grade']) && r['grade'] >= 1 && r['grade'] <= 9) e.grade = r['grade'];
      if (typeof r['note'] === 'string' && r['note'].trim() !== '') e.note = r['note'].trim();
      return withLevel(e, r);
    }
    case 'speedUnarmored':
      if (!isNum(r['meters'])) return null;
      return withLevel({ t: 'speedUnarmored', meters: r['meters'], armor: r['armor'] === 'light' ? 'light' : 'none' }, r);
    case 'senseAdd':
      if (!oneOf(r['sense'], SENSES) || !isNum(r['meters'])) return null;
      return withLevel({ t: 'senseAdd', sense: r['sense'], meters: r['meters'] }, r);
    case 'attunement':
      return isInt(r['max']) && r['max'] >= 1 && r['max'] <= 20 ? withLevel({ t: 'attunement', max: r['max'] }, r) : null;
    case 'weaponTraits': {
      const e: EffectBody = { t: 'weaponTraits' };
      if (typeof r['properties'] === 'string' && r['properties'].trim() !== '') e.properties = r['properties'].trim();
      if (oneOf(r['damage'], DAMAGE_TYPES)) e.damage = r['damage'];
      return withLevel(e, r);
    }
    case 'while': {
      if (!isChoiceId(r['id'])) return null;
      const e: Extract<EffectBody, { t: 'while' }> = { t: 'while', id: r['id'], effects: [] };
      if (typeof r['label'] === 'string' && r['label'].trim() !== '') e.label = r['label'].trim();
      if (typeof r['by'] === 'string' && r['by'].trim() !== '') e.by = r['by'].trim();
      if (isInt(r['minutes']) && r['minutes'] >= 1) e.minutes = r['minutes'];
      if (oneOf(r['until'], RUN_UNTILS)) e.until = r['until'];
      if (r['self'] === true) e.self = true;
      if (r['ends'] === 'incapacitated') e.ends = 'incapacitated';
      if (r['noConcentration'] === true) e.noConcentration = true;
      if (typeof r['during'] === 'string' && r['during'] !== '') e.during = r['during'];
      if (r['hostile'] === true) e.hostile = true;
      const pick = reviveRunPick(r['pick']);
      if (pick) e.pick = pick;
      e.effects = (Array.isArray(r['effects']) ? r['effects'] : []).map(reviveEffect).filter((x): x is Effect => x !== null && x.t !== 'while');
      return withLevel(e, r);
    }
    case 'oneWeapon': {
      const e: EffectBody = { t: 'oneWeapon' };
      const attack = r['attack'] === undefined ? null : reviveCheckAmount(r['attack']);
      if (attack !== null) e.attack = attack;
      const damage = r['damage'] === undefined ? null : reviveCheckAmount(r['damage']);
      if (damage !== null) e.damage = damage;
      if (isInt(r['min']) && r['min'] >= 1 && r['min'] <= 10) e.min = r['min'];
      return withLevel(e, r);
    }
    case 'acMin':
      return isInt(r['value']) && r['value'] >= 1 && r['value'] <= 40 ? withLevel({ t: 'acMin', value: r['value'] }, r) : null;
    case 'speedFactor':
      return r['factor'] === 2 || r['factor'] === 0.5 ? withLevel({ t: 'speedFactor', factor: r['factor'] }, r) : null;
    case 'hpMax': {
      if (!isInt(r['amount'])) return null;
      const e: EffectBody = { t: 'hpMax', amount: r['amount'] };
      if (r['perGrade'] === true) e.perGrade = true;
      return withLevel(e, r);
    }
    case 'attackMode': {
      if (!oneOf(r['with'], ATTACK_MODE_GROUPS)) return null;
      const e: EffectBody = { t: 'attackMode', way: r['way'] === 'disadvantage' ? 'disadvantage' : 'advantage', with: r['with'] };
      if (r['classOnly'] === true) e.classOnly = true;
      return withLevel(e, r);
    }
    case 'rollDie': {
      const dice = diceOf(r['dice']);
      if (!dice) return null;
      const e: EffectBody = { t: 'rollDie', on: strs(r['on']).filter((x): x is RollDieTarget => oneOf(x, ROLL_DIE_TARGETS)), dice };
      const ids = strs(r['ids']);
      if (ids.length) e.ids = ids;
      if (r['minus'] === true) e.minus = true;
      return withLevel(e, r);
    }
    case 'condition':
      return withLevel({ t: 'condition', conditions: strs(r['conditions']).filter((c): c is ConditionKey => oneOf(c, CONDITION_TYPES)) }, r);
    case 'spellDuration': {
      const steps = (Array.isArray(r['steps']) ? r['steps'] : [])
        .flatMap((x) => (isObj(x) && isInt(x['grade']) && x['grade'] >= 1 && x['grade'] <= 9 && isInt(x['minutes']) && x['minutes'] >= 1 ? [{ grade: x['grade'], minutes: x['minutes'] }] : []))
        .sort((a, b) => a.grade - b.grade);
      return withLevel({ t: 'spellDuration', steps }, r);
    }
    case 'concentrationKeep':
      return typeof r['spell'] === 'string' ? withLevel({ t: 'concentrationKeep', spell: r['spell'] }, r) : null;
    case 'd20Reroll':
      return withLevel({ t: 'd20Reroll' }, r);
    case 'offhandMod':
      return withLevel({ t: 'offhandMod' }, r);
    case 'usesRefill': {
      if (!isChoiceId(r['uses']) || !isChoiceId(r['target'])) return null;
      const e: EffectBody = { t: 'usesRefill', uses: r['uses'], target: r['target'] };
      if (r['initiative'] === true) e.initiative = true;
      return withLevel(e, r);
    }
    case 'spellDie': {
      const dice = diceOf(r['dice']);
      return typeof r['spell'] === 'string' && dice ? withLevel({ t: 'spellDie', spell: r['spell'], dice }, r) : null;
    }
    case 'zeroHp': {
      if (!isChoiceId(r['uses'])) return null;
      const h = r['hp'];
      const hp = isInt(h) && h >= 1 && h <= 1000 ? h : isObj(h) && isInt(h['classLevel']) && h['classLevel'] >= 1 && h['classLevel'] <= 20 ? { classLevel: h['classLevel'] } : null;
      if (hp === null) return null;
      const e: EffectBody = { t: 'zeroHp', uses: r['uses'], hp };
      const save = r['save'];
      if (isObj(save) && isAbility(save['ability']) && isInt(save['dc']) && save['dc'] >= 1 && save['dc'] <= 40)
        e.save = { ability: save['ability'], dc: save['dc'], step: isInt(save['step']) && save['step'] >= 0 && save['step'] <= 20 ? save['step'] : 0 };
      if (isChoiceId(r['running'])) e.running = r['running'];
      return withLevel(e, r);
    }
    case 'note':
      return withLevel({ t: 'note', text: str(r['text']) }, r);
    default:
      return null;
  }
}

/** Wahl einer laufenden Wirkung lesen; null = keine. */
function reviveRunPick(x: unknown): RunPick | null {
  if (!isObj(x)) return null;
  switch (x['what']) {
    case 'weapon':
      return { what: 'weapon', group: oneOf(x['group'], WEAPON_GROUPS) ? x['group'] : 'all' };
    case 'skill':
      return { what: 'skill' };
    case 'ability': {
      const only = abilities(x['only']);
      return only.length ? { what: 'ability', only } : { what: 'ability' };
    }
    case 'damage': {
      const only = damageTypes(x['only']);
      return only.length ? { what: 'damage', only } : { what: 'damage' };
    }
    case 'form':
      return isChoiceId(x['choice']) ? { what: 'form', choice: x['choice'], ...(isInt(x['temp']) && x['temp'] >= 1 && x['temp'] <= 9 ? { temp: x['temp'] } : {}) } : null;
    default:
      return null;
  }
}

/** Menge nach Stufe lesen; null = unbrauchbar. */
export function reviveLevelAmount(x: unknown): LevelAmount | null {
  if (x === undefined) return 1;
  if (x === 'halfClassLevel' || x === 'halfClassLevelDown') return x;
  return isInt(x) && x >= 1 && x <= 100 ? x : null;
}

/** Preis aus einem Vorrat lesen; null = keiner oder unbrauchbar. */
export function revivePoolCost(x: unknown): PoolCost | null {
  if (!isObj(x) || !isChoiceId(x['uses'])) return null;
  return { uses: x['uses'], n: isInt(x['n']) && x['n'] >= 0 && x['n'] <= 100 ? x['n'] : 1 };
}

/** Höhe eines Wurf-Bonus lesen; null = unbrauchbar. */
export function reviveCheckAmount(x: unknown): CheckAmount | null {
  if (isInt(x) && Math.abs(x) <= 20) return x;
  if (!isObj(x)) return null;
  if (isAbility(x['ability'])) return { ability: x['ability'] };
  if (x['halfPb'] === true) return x['up'] === true ? { halfPb: true, up: true } : { halfPb: true };
  if (x['pb'] === true) return { pb: true };
  if (x['classLevel'] === true) return { classLevel: true };
  if (x['halfClassLevel'] === true) return { halfClassLevel: true };
  return null;
}

/** Kennungen eines Wurf-Ziels: Fertigkeiten bzw. Attribute; leer oder fehlt = alle (undefined). */
function rollIds(on: RollTarget, raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = on === 'skill' ? strs(raw).filter((k) => (SKILL_KEYS as readonly string[]).includes(k)) : on === 'ability' || on === 'save' ? abilities(raw) : [];
  return list.length ? [...new Set(list)] : undefined;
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
      if (r['profOrExpertise'] === true) f.profOrExpertise = true;
      return f;
    }
    case 'abilities': {
      const f: ChoiceFrom = { from: 'abilities', amount: isNum(r['amount']) ? r['amount'] : 1 };
      if (only) f.only = only.filter(isAbility);
      if (isInt(r['maxPer']) && r['maxPer'] >= 1) f.maxPer = r['maxPer'];
      if (isNum(r['max'])) f.max = r['max'];
      if (r['saveProf'] === true) f.saveProf = true;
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
      if (r['anyClass'] === true) f.anyClass = true;
      const schools = strs(r['schools']).map((x) => x.trim()).filter(Boolean);
      if (schools.length) f.schools = [...new Set(schools)];
      if (r['ritual'] === true) f.ritual = true;
      if (isChoiceId(r['uses'])) f.uses = r['uses'];
      if (isChoiceId(r['abilityChoice'])) f.abilityChoice = r['abilityChoice'];
      const also = strs(r['alsoClasses']).filter((x) => x !== '');
      if (also.length) f.alsoClasses = [...new Set(also)];
      if (also.length && isInt(r['alsoFrom']) && r['alsoFrom'] > 1) f.alsoFrom = r['alsoFrom'];
      if (r['always'] === true) f.always = true;
      if (r['owned'] === true) f.owned = true;
      return f;
    }
    default:
      return null;
  }
}

function reviveOption(raw: unknown, depth: number): ChoiceOption | null {
  if (!isObj(raw) || !isChoiceId(raw['id'])) return null;
  const effects = reviveList(raw['effects'], reviveEffect);
  const o: ChoiceOption = { id: raw['id'], label: str(raw['label']), effects: effects.ok };
  const rest = [...(Array.isArray(raw['rest']) ? raw['rest'] : []), ...effects.rest];
  if (rest.length) o.rest = rest;
  if (typeof raw['text'] === 'string' && raw['text'] !== '') o.text = raw['text'];
  if (typeof raw['page'] === 'string' && raw['page'] !== '') o.page = raw['page'];
  if (isInt(raw['minLevel']) && raw['minLevel'] >= 1 && raw['minLevel'] <= 20) o.minLevel = raw['minLevel'];
  if (Array.isArray(raw['requires'])) {
    const req = raw['requires'].filter(isChoiceId);
    if (req.length) o.requires = [...new Set(req)];
  }
  if (raw['repeatable'] === true) o.repeatable = true;
  if (depth === 0 && Array.isArray(raw['choices'])) {
    const choices = reviveList(raw['choices'], (c) => reviveChoice(c, 1)).ok;
    if (choices.length) o.choices = choices;
  }
  return o;
}

/** Kennungen der Einträge, die der Voraussetzungstext als Anrufung bzw. Merkmal nennt („Anrufung Pakt der Klinge“, „Pact of the Blade Invocation“, „Pact of the Tome feature“). */
function mentioned(pre: string, list: readonly { id: string; label: string }[], self: string): string[] {
  const low = pre.toLocaleLowerCase('de');
  return list
    .filter((x) => x.id !== self && x.label.trim().length > 2)
    .filter((x) => {
      const l = x.label.trim().toLocaleLowerCase('de').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:anrufung|invocation|merkmal)\\s+${l}(?![\\wäöüß])|(?<![\\wäöüß])${l}(?:\\s+|-)(?:invocation|anrufung|feature|merkmal)\\b`, 'i').test(low);
    })
    .map((x) => x.id);
}

/**
 * Voraussetzungen einer Möglichkeit: eigene Felder, sonst aus dem Text gelesen („Voraussetzung: Ab 5.
 * Hexenmeisterstufe, Anrufung Pakt der Klinge“ / „Prerequisite: Level 5+ Warlock, Pact of the Blade Invocation“) – die
 * vorausgesetzte Möglichkeit über ihre Beschriftung in derselben Wahl (`requires`) bzw. in anderen Wahlen der Figur
 * (`others` → `requiresOther`, z. B. „Pact of the Tome feature“ aus der Wahl „Pakt“).
 */
export function optionPrereq(
  o: Pick<ChoiceOption, 'id' | 'text' | 'minLevel' | 'requires'>,
  options: readonly Pick<ChoiceOption, 'id' | 'label'>[],
  others: readonly { id: string; label: string }[] = [],
): { minLevel: number | null; requires: string[]; requiresOther: string[] } {
  const text = (o.text ?? '').trim();
  const pre = /^(?:voraussetzung(?:en)?|prerequisites?)\s*:/i.test(text) ? text : '';
  let minLevel = o.minLevel ?? null;
  if (minLevel === null && pre) {
    const n = Number(PREREQ_LEVEL.map((re) => re.exec(pre)).find((m) => m)?.[1] ?? NaN);
    if (n >= 1 && n <= 20) minLevel = n;
  }
  const requires = o.requires ?? (pre ? mentioned(pre, options, o.id) : []);
  const own = new Set(options.map((x) => x.label.trim().toLocaleLowerCase('de')));
  // Gleichnamiges in der eigenen Wahl geht vor (dann zählt die eigene Möglichkeit).
  const requiresOther = !o.requires && pre && others.length ? mentioned(pre, others.filter((x) => !own.has(x.label.trim().toLocaleLowerCase('de'))), o.id) : [];
  return { minLevel, requires, requiresOther };
}

/** Stufe im Text einer Voraussetzung; der Klassenname dahinter („Level 5+ Warlock“) gehört dazu. */
const PREREQ_LEVEL: readonly RegExp[] = [
  /\bab (?:der )?(\d{1,2})\.\s*[\wäöüß-]*stufe\b/i,
  /\blevel (\d{1,2})\+(?:\s+\p{L}+)?/iu,
  /\b(\d{1,2})(?:st|nd|rd|th)?[- ]level\b/i,
  /\bmin(?:destens|\.)?\s*(\d{1,2})\.\s*stufe\b/i,
];

/**
 * Text einer Möglichkeit, deren prüfbare Voraussetzungen (Stufe, andere Möglichkeiten) erfüllt sind: das Erfüllte fällt
 * weg, was niemand prüfen kann („ein Zaubertrick, der Schaden bewirkt“), bleibt stehen. '' = nichts mehr zu zeigen.
 * Ein Text ohne „Voraussetzung:“ bleibt unverändert.
 */
export function openOptionText(text: string, labels: readonly string[]): string {
  const m = /^(voraussetzung(?:en)?|prerequisites?)\s*:\s*(.*)$/is.exec(text.trim());
  if (!m) return text;
  let rest = m[2]!;
  for (const re of PREREQ_LEVEL) rest = rest.replace(re, '');
  for (const label of [...labels].sort((x, y) => y.length - x.length)) {
    const l = label.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (l.length > 2) rest = rest.replace(new RegExp(`(?:anrufung|invocation|merkmal)\\s+${l}(?![\\wäöüß])|(?<![\\wäöüß])${l}(?:\\s+|-)(?:invocation|anrufung|feature|merkmal)\\b`, 'i'), '');
  }
  rest = rest.replace(/(?:\s*[,;]\s*)+/g, ', ').replace(/^[\s,.]+|[\s,.]+$/g, '').replace(/^(?:und|and)\s+/i, '');
  return rest ? `${m[1]}: ${rest}` : '';
}

/** Eine Wahl lesen; null = unbrauchbar. `depth` 1 = innerhalb einer Möglichkeit (dort keine weitere Ebene). */
export function reviveChoice(raw: unknown, depth = 0): Choice | null {
  if (!isObj(raw) || !isChoiceId(raw['id'])) return null;
  const from = reviveFrom(raw['from'], depth);
  if (!from) return null;
  const c = raw['count'];
  const count: Choice['count'] = isObj(c) && typeof c['column'] === 'string' && c['column'] !== '' ? { column: c['column'] } : isObj(c) && c['pb'] === true ? { pb: true } : isInt(c) && c >= 0 ? c : 1;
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
  const gone = strs(raw['gone']);
  if (gone.length) out.gone = gone;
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
    case 'item': {
      if (oneOf(raw['needs'], ITEM_NEEDS)) out.needs = raw['needs'];
      const b = raw['base'];
      out.base = isObj(b) && typeof b['page'] === 'string' && b['page'] !== '' ? { page: b['page'] } : isObj(b) && oneOf(b['pick'], ITEM_BASE_KINDS) ? { pick: b['pick'] } : null;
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
  'gone',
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

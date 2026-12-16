/**
 * Spielen mit dem Bogen (Vorbild D&D Beyond, Abschnitt „Bogen: Abgleich und Vertrag“ in docs/charakterbau.md): Angriffe,
 * Zauber, Zauberplätze, begrenzte Nutzungen, Rasten, Zustände und Erschöpfung, Trefferwürfel, Gewicht und Belastung,
 * Einstimmung, Rettungswurf-Hinweise und Verteidigungen mit Herkunft. Rein gerechnet aus dem Modell des Bogens
 * (domain/sheet: Ableitung + eigene Werte, eigene gehen vor), den Einträgen der Figur und dem Regelwerk.
 *
 * Wie in domain/sheet: Ergebnisse werden nie gespeichert; jede Eingabe wird zu `CharChanges` (Pfad → Wert, null =
 * löschen), gestempelt vom Gastgeber. Nichts sperrt: was nicht passt (Einstimmung über 3, mehr Gewicht als Traglast,
 * kein Platz mehr frei), wird ein ruhiger Hinweis.
 *
 * Regeln (D&D 5E 2024, SRD 5.2.1) stehen bei den Funktionen. Was das Regelwerk nicht strukturiert hergibt (eine Waffe
 * ohne Werte-Block, ein Zauber ohne erkennbaren Angriff), bleibt leer bzw. wird ein Hinweis – geraten wird nicht.
 */
import { BASE_SOURCE } from './build';
import type { Derived, SheetDerived, UseCountBy } from './character';
import { P, type CharEntries, type InventoryItem } from './charDoc';
import { cellOf as levelCell, type Levels } from './levels';
import {
  CONDITION_TYPES, DAMAGE_TYPES, isHeadVariant, SIZES, SPEED_MODES,
  type AbilityKey, type Activation, type ConditionKey, type DamageType, type RestKind, type SizeKey, type SpeedMode,
} from './ruleBlocks';
import type { RulesLookup, RulesPage, SpellEffect } from './rulesPackage';
import { ABILITIES, addItemChanges, healChanges, hpSetChanges, STATE, type CharChanges, type DeathState, type HpState, type SheetModel } from './sheet';

export type { Activation, ConditionKey, RestKind };

// ---------------------------------------------------------------- Pfade (alle bestehen charDoc.isCharPath)

/**
 * Neue Pfade des Bogens. Zähler speichern immer das **Verbrauchte** (nicht das Übrige) – so bleibt der Stand richtig,
 * wenn sich die Höchstzahl ändert (Aufstieg, Regeländerung). 0 bzw. aus = Grabstein (null).
 */
export const PLAY = {
  /** Zustand an (true); aus = null. */
  condition: (key: ConditionKey): string => `st/cond-${key}`,
  /** Erschöpfungsstufe 1–6; 0 = null. */
  exhaustion: 'st/exhaustion',
  /** Verbrauchte Nutzungen einer begrenzten Fähigkeit: Quelle = Seite der Fähigkeit, id = Kennung der Nutzung. */
  uses: (source: string, id: string): string => `use/${source}/${id}`,
  /** Eigene Höchstzahl einer begrenzten Nutzung (geht vor dem Regelwerk; leer = wieder nach Regel). */
  usesMax: (source: string, id: string): string => `umax/${source}/${id}`,
  /** Verbrauchte Zauberplätze eines Grades (1–9) bzw. der Paktmagie ('pact'). */
  slot: (grade: SlotKey): string => `slot/${grade}`,
  /** Eigene Höchstzahl an Plätzen (Bogen von Hand oder abweichend vom Regelwerk – eigene gehen vor). */
  slotMax: (grade: SlotKey): string => `st/slotmax-${grade}`,
  /** Verbrauchte Trefferwürfel je Klasse (Seite der Klasse); ohne Klasse (Bogen von Hand) `hd/_`. */
  hitDice: (classPage: string): string => `hd/${classPage}`,
  /** Zauber von Hand dazu (Seite): 'prepared' | 'known'; entfernen = null. Zauber aus dem Charakterbau stehen sowieso da. */
  spell: (page: string): string => `spell/${page}`,
  /** Notizen je Art (Reiter Notizen); „Sonstiges“ bleibt `notes`, „Vorgeschichte“ bleibt `st/backstory`. */
  note: (key: NoteKey): string => `st/note-${key}`,
  /** Eigenschaften (Reiter Hintergrund); Gesinnung und Aussehen bleiben `st/alignment` und `st/appearance`. */
  trait: (key: TraitKey): string => `st/trait-${key}`,
  /** Gegenstand in einem Behälter (Kennung des Behälter-Gegenstands); null = am Körper. charDoc.ItemKey 'in'. */
  itemContainer: (id: string): string => `inv/${id}/in`,
  /** Eigenes Gewicht je Stück in kg (Zahl) – sonst aus der Seite. charDoc.ItemKey 'wt'. */
  itemWeight: (id: string): string => `inv/${id}/wt`,
  /** Eigene Kosten als Text („15 GM“) – sonst aus der Seite. charDoc.ItemKey 'cost'. */
  itemCost: (id: string): string => `inv/${id}/cost`,
  /** Eingestimmt (bestehender Pfad `inv/<id>/att`, true; aus = null). */
  itemAttuned: (id: string): string => `inv/${id}/att`,
  itemBox: (id: string): string => `inv/${id}/box`,
} as const;

/** Trefferwürfel ohne Klasse (Bogen von Hand). */
export const HAND_CLASS = '_';

// ---------------------------------------------------------------- 5E-Wissen (fest, Entscheidung 4)

/** Die 14 Zustände (2024) mit der Kennung ihrer SRD-Seite (srdPageId) – der Regeltext kommt aus dem Regelwerk. */
export const CONDITIONS: readonly { key: ConditionKey; label: string; page: string }[] = [
  { key: 'blinded', label: 'Blind', page: 'srd521-conditions-blinded' },
  { key: 'charmed', label: 'Bezaubert', page: 'srd521-conditions-charmed' },
  { key: 'deafened', label: 'Taub', page: 'srd521-conditions-deafened' },
  { key: 'frightened', label: 'Verängstigt', page: 'srd521-conditions-frightened' },
  { key: 'grappled', label: 'Gepackt', page: 'srd521-conditions-grappled' },
  { key: 'incapacitated', label: 'Kampfunfähig', page: 'srd521-conditions-incapacitated' },
  { key: 'invisible', label: 'Unsichtbar', page: 'srd521-conditions-invisible' },
  { key: 'paralyzed', label: 'Gelähmt', page: 'srd521-conditions-paralyzed' },
  { key: 'petrified', label: 'Versteinert', page: 'srd521-conditions-petrified' },
  { key: 'poisoned', label: 'Vergiftet', page: 'srd521-conditions-poisoned' },
  { key: 'prone', label: 'Liegend', page: 'srd521-conditions-prone' },
  { key: 'restrained', label: 'Festgesetzt', page: 'srd521-conditions-restrained' },
  { key: 'stunned', label: 'Betäubt', page: 'srd521-conditions-stunned' },
  { key: 'unconscious', label: 'Bewusstlos', page: 'srd521-conditions-unconscious' },
];
export const EXHAUSTION_PAGE = 'srd521-conditions-exhaustion';
export const EXHAUSTION_MAX = 6;

/** Filter im Reiter Aktionen (Vorbild): Alle, Angriff, Aktion, Bonusaktion, Reaktion, Andere, Begrenzt. */
export type ActionFilter = 'all' | 'attack' | Activation | 'limited';
export const ACTION_FILTERS: readonly { key: ActionFilter; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'attack', label: 'Angriff' },
  { key: 'action', label: 'Aktion' },
  { key: 'bonus', label: 'Bonusaktion' },
  { key: 'reaction', label: 'Reaktion' },
  { key: 'other', label: 'Andere' },
  { key: 'limited', label: 'Begrenzt' },
];

/** Aktionen, die jede Figur hat (zum Nachlesen; Seiten aus dem SRD, Text aus dem Regelwerk). */
export const BASIC_ACTIONS: readonly { key: string; label: string; activation: Activation; page: string }[] = [
  { key: 'attack', label: 'Angriff', activation: 'action', page: 'srd521-rules-attack' },
  { key: 'dash', label: 'Spurt', activation: 'action', page: 'srd521-rules-dash' },
  { key: 'disengage', label: 'Rückzug', activation: 'action', page: 'srd521-rules-disengage' },
  { key: 'dodge', label: 'Ausweichen', activation: 'action', page: 'srd521-rules-dodge' },
  { key: 'help', label: 'Helfen', activation: 'action', page: 'srd521-rules-help' },
  { key: 'hide', label: 'Verstecken', activation: 'action', page: 'srd521-rules-hide' },
  { key: 'influence', label: 'Beeinflussen', activation: 'action', page: 'srd521-rules-influence' },
  { key: 'magic', label: 'Magie', activation: 'action', page: 'srd521-rules-magic' },
  { key: 'ready', label: 'Vorbereiten', activation: 'action', page: 'srd521-rules-ready' },
  { key: 'search', label: 'Suchen', activation: 'action', page: 'srd521-rules-search' },
  { key: 'study', label: 'Studieren', activation: 'action', page: 'srd521-rules-study' },
  { key: 'utilize', label: 'Gegenstand benutzen', activation: 'action', page: 'srd521-rules-utilize' },
  { key: 'opportunity', label: 'Gelegenheitsangriff', activation: 'reaction', page: 'srd521-rules-opportunity-attacks' },
];

/** Notizen je Art (Reiter Notizen, Vorbild): Organisationen, Verbündete, Feinde (+ Vorgeschichte, Sonstiges). */
export type NoteKey = 'orgs' | 'allies' | 'enemies';
export const NOTE_KINDS: readonly { key: NoteKey; label: string; placeholder: string }[] = [
  { key: 'orgs', label: 'Organisationen', placeholder: 'Gilden, Orden, Häuser …' },
  { key: 'allies', label: 'Verbündete', placeholder: 'Wer steht zu ihr?' },
  { key: 'enemies', label: 'Feinde', placeholder: 'Wer ist gegen sie?' },
];

/** Eigenschaften (Reiter Hintergrund, Vorbild). */
export type TraitKey = 'gender' | 'age' | 'height' | 'weight' | 'eyes' | 'hair' | 'skin' | 'faith';
export const TRAITS: readonly { key: TraitKey; label: string }[] = [
  { key: 'gender', label: 'Geschlecht' },
  { key: 'age', label: 'Alter' },
  { key: 'height', label: 'Körpergröße' },
  { key: 'weight', label: 'Gewicht' },
  { key: 'eyes', label: 'Augen' },
  { key: 'hair', label: 'Haare' },
  { key: 'skin', label: 'Haut' },
  { key: 'faith', label: 'Glaube' },
];

/** Einstimmung: höchstens so viele Gegenstände (SRD 5.2.1, „Einstimmung“) – darüber nur ein Hinweis. */
export const ATTUNE_MAX = 3;

/** Zaubergrad 1–9 oder die Plätze der Paktmagie. */
export type SlotKey = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 'pact';


// ---------------------------------------------------------------- Was die Ableitung zusätzlich liefert

/**
 * Teil der Ableitung für das Spielen (character.ts füllt `SheetDerived.play` über `derivePlay`). Alles Zählbare ist
 * hier schon ausgerechnet (Spalten der Stufentabelle, Attributsmodifikatoren, ÜB), damit der Bogen nur zusammensetzt.
 */
export interface DerivedPlay {
  /** Charakterstufe (Summe der Klassenstufen). */
  level: number;
  classes: { page: string; title: string; level: number; hitDie: number; spellcasting: AbilityKey | null }[];
  /** Waffenübung: Kategorien ('simple' | 'martial') und Seitenkennungen einzelner Waffen. */
  weaponProfs: string[];
  /** Seiten der Waffen mit Meisterschaft. */
  masteries: string[];
  /** Angriffe je Aktion (Zusätzlicher Angriff); 1 ohne. */
  attacksPerAction: number;
  /** Natürliche Waffen und Ähnliches aus Merkmalen (Wirkung 'attack'). */
  naturalAttacks: { source: string; name: string; ability: AbilityKey | 'best'; damage: string; range: string }[];
  /** Begrenzte Nutzungen (Wirkung 'uses', bzw. für das SRD aus den Bausteinen). `max` schon gerechnet; `by` = nach Attribut/ÜB (der Bogen rechnet mit seinen Werten nach). */
  uses: { source: string; block?: string | null; id: string; label: string; max: number; rest: RestKind; shortRegain?: number; by?: UseCountBy }[];
  /** Fähigkeiten mit Aktivierung (Wirkung 'action') – erscheinen im Reiter Aktionen unter ihrer Art. */
  actions: { source: string; page: string; title: string; activation: Activation; usesId?: string }[];
  /** Rettungswurf-Hinweise (Wirkung 'saveNote'): „Vorteil auf Ges-RW gegen Wirkungen, die du siehst“. */
  saveNotes: SaveNote[];
  defenses: DefenseRow[];
  /** Zauberplätze nach der Stufentabelle (eine Zauberklasse) bzw. der Regel für Klassenkombinationen; Paktmagie getrennt
   * (`level` = Grad der Paktplätze). */
  slots: { grade: SlotKey; max: number; level?: number }[];
  /** Zauber aus dem Charakterbau mit Herkunft und eigener Nutzung („1 Mal / Lange Rast“). */
  spells: { page: string; mode: 'prepared' | 'known' | 'always'; ability: AbilityKey | null; source: string; usesId?: string }[];
  /** Karten im Reiter Merkmale (ohne Kästchen – die setzt sheetPlay dazu). */
  features: Omit<FeatureCard, 'uses'>[];
  /** Bewegungsarten außer Gehen (Meter, ohne Abzug). */
  speeds: { mode: SpeedMode; meters: number }[];
  hints: string[];
}

export interface SaveNote {
  /** Für welche Rettungswürfe; 'all' = alle. */
  abilities: AbilityKey[] | 'all';
  text: string;
  /** Titel der Quelle („Gefahrensinn“). */
  source: string;
}

export interface DefenseRow {
  kind: 'resistance' | 'immunity' | 'vulnerability' | 'condition';
  /** Schadensart (resistance/immunity/vulnerability) bzw. Zustand (condition). */
  key: DamageType | ConditionKey;
  label: string;
  /** Titel der Quelle („Kampfrausch“, „Zwergische Widerstandskraft“); '' = eigener Eintrag. */
  source: string;
}

const labelOf = (list: readonly { key: string; label: string }[], key: string): string => list.find((x) => x.key === key)?.label ?? key;

/** Ableitung → Spielteil (steht in sheetDerived als `play`). Titel statt Kennungen, wo der Bogen Namen zeigt. */
export function derivePlay(d: Derived, rules: RulesLookup): DerivedPlay {
  const title = (id: string): string => rules.page(id)?.title ?? id;
  const hints: string[] = [];
  const groupOf = (source: string): FeatureCard['group'] => {
    const v = rules.page(source)?.rules.find((r) => isHeadVariant(r.rule.variant))?.rule.variant;
    return v === 'class' || v === 'subclass' ? 'class' : v === 'species' ? 'species' : v === 'feat' ? 'feat' : v === 'background' ? 'background' : 'other';
  };
  const features: DerivedPlay['features'] = d.features
    .filter((f) => f.source !== BASE_SOURCE)
    .map((f) => ({
      page: f.page,
      block: f.block,
      title: f.title,
      source: title(f.source),
      group: groupOf(f.source),
      level: f.level,
      picks: f.choices.flatMap((path) => {
        const c = d.choices.find((x) => x.path === path);
        if (!c) return [];
        return [{ label: c.choice.label.trim() || c.choice.id, picked: c.picked.map((id) => c.options.find((o) => o.id === id)?.label ?? rules.page(id)?.title ?? id) }];
      }),
      notes: [...f.notes],
    }));
  const defenses: DefenseRow[] = d.play.defenses.map((x) => ({
    kind: x.kind,
    key: x.key,
    label: x.kind === 'condition' ? labelOf(CONDITION_TYPES, x.key) : labelOf(DAMAGE_TYPES, x.key),
    source: x.source,
  }));
  const speeds = SPEED_MODES.flatMap((s) => (s.key !== 'walk' && d.speed[s.key] !== undefined ? [{ mode: s.key, meters: d.speed[s.key]! }] : []));
  return {
    level: d.level,
    classes: d.classes.map((c) => ({ page: c.page, title: c.title, level: c.level, hitDie: c.hitDie, spellcasting: c.spellcasting })),
    weaponProfs: [...d.proficiencies.weapons],
    masteries: [...d.masteries],
    attacksPerAction: Math.max(1, d.play.attacksPerAction),
    naturalAttacks: d.play.attacks.map((a) => ({ ...a })),
    uses: d.play.uses.map((u) => ({ ...u })),
    actions: d.play.actions.map((a) => ({ ...a })),
    saveNotes: d.play.saveNotes.map((n) => ({ ...n })),
    defenses,
    slots: spellSlots(d.classes, rules, hints),
    spells: d.spells.map((x) => {
      const out: DerivedPlay['spells'][number] = { page: x.page, mode: x.always ? 'always' : x.mode, ability: x.ability, source: title(x.source) };
      if (x.usesId) out.usesId = x.usesId;
      return out;
    }),
    features,
    speeds,
    hints,
  };
}

// ---------------------------------------------------------------- Zauberplätze aus Stufen-Blöcken

const SLOT_ID = /^srd521-c-slot-([1-9])$/;
const SLOT_NAME = /^Zauberplätze ([1-9])\. Grad$/;

/** Spalten „Zauberplätze n. Grad“ eines Stufen-Blocks. */
function slotColumns(l: Levels): { grade: number; id: string }[] {
  return l.columns.flatMap((c) => {
    const m = SLOT_ID.exec(c.id) ?? SLOT_NAME.exec(c.name.trim());
    return m ? [{ grade: Number(m[1]), id: c.id }] : [];
  });
}

/** Paktmagie: Spalten „Zauberplätze“ (Anzahl) und „Grad der Plätze“. */
function pactColumns(l: Levels): { count: string; level: string } | null {
  const level = l.columns.find((c) => c.id === 'srd521-c-slot-level' || c.name.trim() === 'Grad der Plätze');
  if (!level) return null;
  const count = l.columns.find((c) => c.id === 'srd521-c-pact-slots' || (c.name.trim() === 'Zauberplätze' && c.id !== level.id));
  return count ? { count: count.id, level: level.id } : null;
}

const cellNum = (l: Levels, level: number, col: string): number => {
  const c = levelCell(l, level, col);
  return typeof c === 'number' ? c : typeof c === 'string' && /^\s*\d+/.test(c) ? parseInt(c, 10) : 0;
};

/** Volle (bis 9. Grad), halbe (bis 5.) oder Drittel-Zauberklasse (darunter) nach dem Stufen-Block. */
function casterShare(l: Levels): 'full' | 'half' | 'third' {
  const cols = slotColumns(l);
  const top = Math.max(0, ...cols.filter((c) => l.rows.some((r) => typeof r.cells[c.id] === 'number' && (r.cells[c.id] as number) > 0)).map((c) => c.grade));
  return top >= 6 ? 'full' : top === 5 ? 'half' : 'third';
}

/**
 * Zauberplätze. Eine Klasse mit Plätzen: ihre Stufentabelle. Mehrere (Klassenkombination, 2024): Zauberstufe = Stufen
 * voller Zauberklassen + halbe Stufen (aufgerundet) der halben + ein Drittel (abgerundet) der übrigen; die Plätze stehen
 * dann in der Tabelle einer vollen Zauberklasse auf dieser Stufe (die SRD-Tabelle „Klassenkombinationen“ selbst fehlt im
 * Schnappschuss – ein Hinweis sagt es). Paktmagie zählt getrennt.
 */
export function spellSlots(classes: readonly { page: string; level: number }[], rules: RulesLookup, hints: string[] = []): DerivedPlay['slots'] {
  const out: DerivedPlay['slots'] = [];
  const casters = classes.flatMap((c) => {
    const l = rules.page(c.page)?.levels;
    return l && slotColumns(l).length ? [{ ...c, l }] : [];
  });
  let table: Levels | null = null;
  let at = 0;
  if (casters.length === 1) {
    table = casters[0]!.l;
    at = casters[0]!.level;
  } else if (casters.length > 1) {
    at = casters.reduce((n, c) => {
      const share = casterShare(c.l);
      return n + (share === 'full' ? c.level : share === 'half' ? Math.ceil(c.level / 2) : Math.floor(c.level / 3));
    }, 0);
    const full = casters.find((c) => casterShare(c.l) === 'full')?.l ?? rules.withVariant('class').map((p) => p.levels).find((l): l is Levels => !!l && slotColumns(l).length > 0 && casterShare(l) === 'full') ?? null;
    if (full) {
      table = full;
      hints.push(`Zauberplätze nach der Regel für Klassenkombinationen: Zauberstufe ${at} – eigene Höchstzahlen gehen vor.`);
    } else {
      table = casters[0]!.l;
      at = casters[0]!.level;
      hints.push('Klassenkombination: Zauberplätze nur nach der ersten Zauberklasse – bitte selbst eintragen.');
    }
  }
  if (table) {
    for (const c of slotColumns(table).sort((x, y) => x.grade - y.grade)) {
      const max = cellNum(table, at, c.id);
      if (max > 0) out.push({ grade: c.grade as SlotKey, max });
    }
  }
  for (const c of classes) {
    const l = rules.page(c.page)?.levels;
    const pact = l ? pactColumns(l) : null;
    if (!l || !pact) continue;
    const max = cellNum(l, c.level, pact.count);
    if (max > 0) out.push({ grade: 'pact', max, level: cellNum(l, c.level, pact.level) });
  }
  return out;
}

// ---------------------------------------------------------------- Modell des Spielteils

/** Ein Zähler (Nutzungen, Plätze, Trefferwürfel): Kästchen im Bogen. `used` ≤ `max` gezeigt, gespeichert wie eingegeben. */
export interface Tracker {
  path: string;
  label: string;
  max: number;
  used: number;
  /** Wann es zurückkommt; null = nie von selbst. */
  rest: RestKind | null;
  /** Rast 'long', aber so viele kommen schon mit der Kurzen Rast zurück (Kampfrausch 1). */
  shortRegain?: number;
  /** Pfad der eigenen Höchstzahl (Nutzungen aus dem Regelwerk); fehlt = nicht von Hand änderbar. */
  maxPath?: string;
  /** Höchstzahl nach dem Regelwerk, wenn eine eigene Höchstzahl gilt und davon abweicht. */
  ruleMax?: number;
}

export interface AttackRow {
  /** Gegenstand im Inventar (inv/<id>); null bei waffenlosem Schlag, natürlicher Waffe, Zauber. */
  itemId: string | null;
  /** Seite dahinter (Waffe, Zauber, Merkmal) für das Seitenfenster. */
  page: string | null;
  name: string;
  /** „Nahkampfwaffe“, „Fernkampfwaffe“, „Waffenlos“, „Natürlich“, „Zaubertrick“ … */
  kindLabel: string;
  activation: Activation;
  /** „1,5 m“, „Reichweite 6/18 m“, „45/180 m“. */
  range: string;
  /** „+5“; null, wenn ein Rettungswurf gilt. */
  toHit: string | null;
  /** Bei Rettungswurf-Angriffen (Zauber): „SG 13 Ges“. */
  save: string | null;
  /** „1W8+3“ – ohne Art. */
  damage: string;
  /** Schadensart („Hieb“), '' = keine. */
  damageType: string;
  /** Eigenschaften wie gedruckt (Finesse, Leicht, Wurfwaffe …), dazu „Vielseitig (1W10)“. */
  properties: string[];
  /** Meisterschaft (nur wenn gewählt) und ihre Seite. */
  mastery: string | null;
  masteryPage: string | null;
  proficient: boolean;
  /** Ruhige Hinweise („nicht geübt“, „Munition: 20“). */
  hints: string[];
}

export interface ActionRow {
  page: string | null;
  title: string;
  activation: Activation;
  /** Titel der Quelle; '' = jede Figur (Grundaktion). */
  source: string;
  uses: Tracker | null;
}

export interface CombatModel {
  attacks: AttackRow[];
  attacksPerAction: number;
  /** Aktionen aus Merkmalen und Zaubern mit Aktivierung, dann die Grundaktionen. */
  actions: ActionRow[];
}

export interface SpellcastingRow {
  /** Klasse (Seite) bzw. null bei Zaubern aus Spezies/Talent ohne Klasse. */
  classPage: string | null;
  title: string;
  ability: AbilityKey;
  /** Zauberattribut-Modifikator, Zauberangriff, Zauber-SG – schon als Text („+3“, „+5“, „13“). */
  mod: string;
  attack: string;
  dc: string;
}

export interface SpellRow {
  page: string;
  title: string;
  /** 0 = Zaubertrick. */
  level: number;
  school: string;
  castingTime: string;
  activation: Activation;
  range: string;
  components: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  mode: 'prepared' | 'known' | 'always' | 'own';
  /** Titel der Quelle (Klasse, Talent, Spezies, „von Hand“). */
  source: string;
  /** „+5“ bzw. „SG 13 Wei“ – null, wenn der Zauber weder Angriff noch Rettungswurf hat (oder unbekannt). */
  toHit: string | null;
  save: string | null;
  /** Wirkung kurz („3W6 Feuer“, „Heilung 1W8+3“), '' = keine. */
  effect: string;
  /** Eigene Nutzung (Zauber aus Merkmalen: „1 Mal / Lange Rast“). */
  uses: Tracker | null;
}

export interface SpellsModel {
  casting: SpellcastingRow[];
  /** Je Grad (0–9, nur besetzte) die Zauber und die Plätze (null bei Zaubertricks bzw. ohne Plätze). */
  levels: { level: number; spells: SpellRow[]; slots: Tracker | null }[];
  /** Paktmagie (Hexenmeister), getrennt von den Plätzen je Grad. */
  pact: Tracker | null;
  /** Grad der Paktplätze (0 = keine). */
  pactLevel: number;
  /** Ruhige Hinweise (Klassenkombination, Zauber ohne Seite …). */
  hints: string[];
}

export interface InventoryRow {
  item: InventoryItem;
  /** Seite im Regelwerk (inv/<id>/ref), null = frei. */
  page: string | null;
  /** „Waffe“, „Rüstung“, „Werkzeug“, „Ausrüstung“, „Magischer Gegenstand“ … */
  kindLabel: string;
  /** Gewicht je Stück in kg (eigener Wert vor der Seite); null = unbekannt. */
  weight: number | null;
  /** Gewicht × Menge (Behälter: mit Inhalt). */
  totalWeight: number;
  cost: string;
  /** Braucht Einstimmung (aus der Seite). */
  needsAttunement: boolean;
  /** Kennung des Behälters; null = am Körper. */
  container: string | null;
  /** Hat Inhalt bzw. ist als Behälter bekannt. */
  isContainer: boolean;
}

export interface InventoryModel {
  rows: InventoryRow[];
  /** Getragenes Gewicht (kg), Traglast nach Größe und Stärke (SRD 5.2.1 „Traglast“: Klein/Mittelgroß Stä × 7,5 kg). */
  carried: number;
  capacity: number | null;
  attuned: number;
  hints: string[];
}

export interface FeatureCard {
  page: string;
  block: string | null;
  title: string;
  /** Titel der Quelle und ihre Sorte (Filter im Reiter Merkmale). */
  source: string;
  group: 'class' | 'species' | 'feat' | 'background' | 'other';
  level: number;
  /** Getroffene Wahlen: Name der Wahl → gewählte Möglichkeiten (Titel). */
  picks: { label: string; picked: string[] }[];
  notes: string[];
  uses: Tracker[];
}

export interface ConditionsModel {
  active: ConditionKey[];
  exhaustion: number;
  /** Abzug auf alle W20-Würfe (2024: 2 je Stufe) und auf die Bewegung (1,5 m je Stufe). */
  d20Penalty: number;
  speedPenalty: number;
}

export interface SheetPlay {
  combat: CombatModel;
  spells: SpellsModel;
  inventory: InventoryModel;
  features: FeatureCard[];
  defenses: DefenseRow[];
  saveNotes: SaveNote[];
  conditions: ConditionsModel;
  hitDice: (Tracker & { classPage: string; die: number })[];
  /** Weitere Bewegungsarten („Fliegen 9 m“) neben Gehen. */
  speeds: { mode: string; label: string; text: string }[];
  /** Alle Zähler mit Rast (für Rasten und den Filter „Begrenzt“). */
  trackers: Tracker[];
  /** Todesrettungswürfe: stabil (3 Erfolge) – bis zur nächsten Heilung oder zum nächsten Schaden. */
  stable: boolean;
  /** Ruhige Hinweise (Erschöpfung 6, Traglast, Einstimmung …). */
  hints: string[];
}

export interface PlayInput {
  model: SheetModel;
  entries: CharEntries;
  derived: SheetDerived | null;
  /** Regelwerk (Verzeichnis); null = keins (Bogen von Hand – dann nur Eigenes, Waffen ohne Seite nur mit Name). */
  rules: RulesLookup | null;
}

export const EMPTY_PLAY: SheetPlay = {
  combat: { attacks: [], attacksPerAction: 1, actions: [] },
  spells: { casting: [], levels: [], pact: null, pactLevel: 0, hints: [] },
  inventory: { rows: [], carried: 0, capacity: null, attuned: 0, hints: [] },
  features: [],
  defenses: [],
  saveNotes: [],
  conditions: { active: [], exhaustion: 0, d20Penalty: 0, speedPenalty: 0 },
  hitDice: [],
  speeds: [],
  trackers: [],
  stable: false,
  hints: [],
};

/**
 * Alles für das Spielen. Regeln (5E 2024, SRD 5.2.1):
 * - Angriff mit Waffe: Treffer = Mod + ÜB (wenn geübt: Kategorie oder Seite in `weaponProfs`); Mod = Stä, Fernkampf
 *   Ges, Finesse der höhere von Stä/Ges (Wurfwaffen wie im Nahkampf). Schaden = Würfel + Mod (bei 0 ohne „+0“);
 *   Vielseitig: zweihändig der Würfel in Klammern (Hinweis). Reichweite: Nahkampf „1,5 m“ (Weitreichend „3 m“), Wurf-
 *   und Fernkampfwaffen aus „Reichweite a/b“. Meisterschaft nur, wenn die Waffe in `masteries` steht.
 *   Waffenloser Angriff immer: Stä + ÜB, Schaden 1 + Stä Wucht.
 * - Zauber: Mod des Zauberattributs, Angriff = Mod + ÜB, SG = 8 + Mod + ÜB – je Zauberklasse; Zaubertricks mit Angriff
 *   oder Rettungswurf stehen auch unter den Angriffen, ihr Schaden wächst auf Stufe 5, 11 und 17.
 * - Plätze und Nutzungen aus `derived.play`, eigene Höchstzahl `st/slotmax-<g>` geht vor.
 * - Erschöpfung: −2 je Stufe auf W20-Prüfungen, −1,5 m Bewegung je Stufe; Stufe 6 = Tod (Hinweis).
 * - Traglast: Größe × Stärke (Winzig 3,75; Klein/Mittelgroß 7,5; Groß 15; Riesig 30; Gigantisch 60 kg je Punkt).
 * - Einstimmung höchstens 3 (darüber ein Hinweis).
 */
export function sheetPlay(input: PlayInput): SheetPlay {
  const { model: m, entries: e, rules } = input;
  const dp = input.derived?.play ?? null;
  const used = (path: string): number => liveNum(e, path);
  // Eigene Werte im Bogen gehen vor (Stufe, Attribute, ÜB): der Bogen zeigt sie schon über der Ableitung.
  const level = numberIn(m.singles.level?.text) ?? dp?.level ?? 0;
  const mods = abilityMods(m);
  const pb = numberIn(m.singles.pb?.text) ?? proficiencyBonus(Math.max(1, level));
  const hints: string[] = [...(dp?.hints ?? [])];
  const page = (id: string | null): RulesPage | undefined => (id && rules ? rules.page(id) : undefined);

  // Zähler der Nutzungen (je Kennung).
  const uses = new Map<string, Tracker & { source: string; block: string | null }>();
  const ownNum = (path: string): number | null => {
    const v = e[path]?.v;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
  };
  for (const u of dp?.uses ?? []) {
    const path = PLAY.uses(u.source, u.id);
    const maxPath = PLAY.usesMax(u.source, u.id);
    // Nach Attribut bzw. ÜB: mit den Werten des Bogens nachrechnen (eigene gehen vor).
    const ruleMax = u.by ? ('ability' in u.by ? Math.max(1, mods[u.by.ability]) : pb) : u.max;
    const own = ownNum(maxPath);
    const t: Tracker & { source: string; block: string | null } = { ...tracker(path, u.label, own ?? ruleMax, used(path), u.rest, u.shortRegain), source: u.source, block: u.block ?? null, maxPath };
    if (own !== null && own !== ruleMax) t.ruleMax = ruleMax;
    uses.set(u.id, t);
  }
  const useOf = (id: string | undefined): Tracker | null => {
    const t = id ? uses.get(id) : undefined;
    return t ? plainTracker(t) : null;
  };

  // Zustände und Erschöpfung.
  const active = CONDITIONS.filter((c) => e[PLAY.condition(c.key)]?.v === true).map((c) => c.key);
  const exhaustion = Math.min(EXHAUSTION_MAX, used(PLAY.exhaustion));
  if (exhaustion >= EXHAUSTION_MAX) hints.push('Erschöpfung Stufe 6: Die Figur stirbt.');
  const conditions: ConditionsModel = { active, exhaustion, d20Penalty: 2 * exhaustion, speedPenalty: 1.5 * exhaustion };

  // Zauberwerte je Zauberklasse und Quelle.
  const casting: SpellcastingRow[] = [];
  const castRow = (classPage: string | null, title: string, ability: AbilityKey): SpellcastingRow => {
    const mod = mods[ability];
    return { classPage, title, ability, mod: signed(mod), attack: signed(mod + pb), dc: String(8 + mod + pb) };
  };
  for (const c of dp?.classes ?? []) if (c.spellcasting) casting.push(castRow(c.page, c.title, c.spellcasting));
  const classPages = new Set((dp?.classes ?? []).map((c) => c.page));
  for (const sp of dp?.spells ?? []) {
    if (!sp.ability || casting.some((r) => r.ability === sp.ability && (r.classPage !== null || r.title === sp.source))) continue;
    const fromClass = (dp?.classes ?? []).find((c) => c.title === sp.source && classPages.has(c.page));
    if (fromClass) continue;
    casting.push(castRow(null, sp.source, sp.ability));
  }
  const castOf = (ability: AbilityKey | null): SpellcastingRow | null => (ability ? casting.find((r) => r.ability === ability) ?? castRow(null, '', ability) : casting[0] ?? null);

  // Zauber (aus dem Charakterbau, dann von Hand).
  const spellRows: SpellRow[] = [];
  const seen = new Set<string>();
  const addSpell = (id: string, mode: SpellRow['mode'], ability: AbilityKey | null, source: string, usesId: string | undefined) => {
    if (seen.has(id)) return;
    seen.add(id);
    const p = page(id);
    const info = p?.spell;
    if (!p) hints.push(`Zauber „${id}“ fehlt im freigegebenen Regelwerk.`);
    const cast = castOf(ability);
    const time = info?.castingTime ?? '';
    const row: SpellRow = {
      page: id,
      title: p?.title ?? id,
      level: info?.level ?? 0,
      school: info?.school ?? '',
      castingTime: time,
      activation: activationOf(time),
      range: info?.range ?? '',
      components: info?.components ?? '',
      duration: info?.duration ?? '',
      concentration: info?.concentration === true,
      ritual: info?.ritual === true,
      mode,
      source,
      toHit: info?.attack && cast ? cast.attack : null,
      save: info?.save && cast ? `SG ${cast.dc} ${abilityShort(info.save)}` : null,
      effect: info?.effect ? spellEffectText(info.effect, info.level, level, cast ? mods[cast.ability] : 0) : '',
      uses: useOf(usesId),
    };
    spellRows.push(row);
  };
  for (const sp of dp?.spells ?? []) addSpell(sp.page, sp.mode, sp.ability, sp.source, sp.usesId);
  for (const [path, entry] of Object.entries(e)) {
    const mt = /^spell\/(.+)$/.exec(path);
    if (!mt || (entry.v !== 'prepared' && entry.v !== 'known')) continue;
    addSpell(mt[1]!, 'own', casting[0]?.ability ?? null, 'von Hand', undefined);
  }
  spellRows.sort((a, b) => a.level - b.level || a.title.localeCompare(b.title, 'de'));

  // Plätze: Ableitung, eigene Höchstzahl geht vor.
  const slotMax = (g: SlotKey): number | null => {
    const v = e[PLAY.slotMax(g)]?.v;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
  };
  const slots = new Map<number, Tracker>();
  for (let g = 1 as SlotKey; typeof g === 'number' && g <= 9; g = (g + 1) as SlotKey) {
    const max = slotMax(g) ?? dp?.slots.find((x) => x.grade === g)?.max ?? 0;
    if (max > 0 || used(PLAY.slot(g)) > 0) slots.set(g, tracker(PLAY.slot(g), `${g}. Grad`, max, used(PLAY.slot(g)), 'long'));
  }
  const pactD = dp?.slots.find((x) => x.grade === 'pact');
  const pactMax = slotMax('pact') ?? pactD?.max ?? 0;
  const pactLevel = pactD?.level ?? 0;
  const pact = pactMax > 0 ? tracker(PLAY.slot('pact'), pactLevel ? `Paktmagie (${pactLevel}. Grad)` : 'Paktmagie', pactMax, used(PLAY.slot('pact')), 'short') : null;
  const levelsSet = new Set<number>([...spellRows.map((r) => r.level), ...slots.keys()]);
  const spellLevels = [...levelsSet].sort((a, b) => a - b).map((lv) => ({ level: lv, spells: spellRows.filter((r) => r.level === lv), slots: lv === 0 ? null : slots.get(lv) ?? null }));
  const spellsModel: SpellsModel = { casting, levels: spellLevels, pact, pactLevel, hints: dp?.hints.filter((h) => /Zauberplätze|Klassenkombination/.test(h)) ?? [] };

  // Angriffe.
  const weaponProfs = dp ? new Set(dp.weaponProfs) : null;
  const masteries = new Set(dp?.masteries ?? []);
  const attacks: AttackRow[] = [];
  const inv = m.inventory;
  const invIds = new Set(inv.map((i) => i.id));
  const weapons = inv.filter((it) => it.ref !== null && (it.container === null || !invIds.has(it.container)));
  const ordered = [...weapons.filter((w) => w.equipped), ...weapons.filter((w) => !w.equipped)];
  for (const it of ordered) {
    const p = page(it.ref);
    const w = p?.item?.weapon;
    if (p && !w) continue;
    if (!p) {
      attacks.push({ itemId: it.id, page: it.ref, name: it.name || it.ref || 'Waffe', kindLabel: 'Waffe', activation: 'action', range: '', toHit: null, save: null, damage: '', damageType: '', properties: [], mastery: null, masteryPage: null, proficient: true, hints: ['Seite fehlt im freigegebenen Regelwerk'] });
      continue;
    }
    if (!w) continue;
    attacks.push(weaponAttack(it, p, w, { mods, pb, profs: weaponProfs, masteries }));
  }
  // Waffenloser Angriff (jede Figur).
  {
    const str = mods.str;
    const unarmed = page(UNARMED_PAGE);
    attacks.push({ itemId: null, page: unarmed ? UNARMED_PAGE : null, name: unarmed?.title ?? 'Waffenloser Angriff', kindLabel: 'Waffenlos', activation: 'action', range: '1,5 m', toHit: signed(str + pb), save: null, damage: String(Math.max(0, 1 + str)), damageType: labelOf(DAMAGE_TYPES, 'bludgeoning'), properties: [], mastery: null, masteryPage: null, proficient: true, hints: [] });
  }
  for (const n of dp?.naturalAttacks ?? []) {
    const ab: AbilityKey = n.ability === 'best' ? (mods.dex > mods.str ? 'dex' : 'str') : n.ability;
    const { dice, type } = splitDamage(n.damage);
    attacks.push({ itemId: null, page: null, name: n.name, kindLabel: 'Natürlich', activation: 'action', range: n.range || '1,5 m', toHit: signed(mods[ab] + pb), save: null, damage: dice ? withMod(dice, mods[ab]) : '', damageType: type, properties: [], mastery: null, masteryPage: null, proficient: true, hints: n.source && n.source !== n.name ? [n.source] : [] });
  }
  for (const r of spellRows) {
    if (r.level !== 0 || (!r.toHit && !r.save)) continue;
    const { dice, type } = splitDamage(r.effect);
    attacks.push({ itemId: null, page: r.page, name: r.title, kindLabel: 'Zaubertrick', activation: r.activation, range: r.range, toHit: r.toHit, save: r.save, damage: dice, damageType: type, properties: [], mastery: null, masteryPage: null, proficient: true, hints: [] });
  }

  // Aktionen: aus Merkmalen, Zauber mit Bonusaktion/Reaktion, Nutzungen ohne Aktion, dann die Grundaktionen.
  const actions: ActionRow[] = [];
  const usedIds = new Set<string>();
  for (const a of dp?.actions ?? []) {
    if (a.usesId) usedIds.add(a.usesId);
    actions.push({ page: a.page, title: a.title, activation: a.activation, source: page(a.source)?.title ?? a.source, uses: useOf(a.usesId) });
  }
  for (const r of spellRows) {
    if (r.activation !== 'bonus' && r.activation !== 'reaction') continue;
    if (r.uses) usedIds.add([...uses.entries()].find(([, t]) => t.path === r.uses!.path)?.[0] ?? '');
    actions.push({ page: r.page, title: r.title, activation: r.activation, source: r.source, uses: r.uses });
  }
  for (const [id, t] of uses) if (!usedIds.has(id) && !spellRows.some((r) => r.uses?.path === t.path)) actions.push({ page: t.source, title: t.label, activation: 'other', source: page(t.source)?.title ?? '', uses: plainTracker(t) });
  for (const b of BASIC_ACTIONS) actions.push({ page: page(b.page) ? b.page : null, title: b.label, activation: b.activation, source: '', uses: null });

  // Inventar.
  const inventory = inventoryModel(inv, page, m, hints);

  // Merkmale mit ihren Kästchen.
  const features: FeatureCard[] = (dp?.features ?? []).map((f) => ({
    ...f,
    uses: [...uses.values()].filter((t) => t.source === f.page && (t.block === null || t.block === f.block)).map(plainTracker),
  }));

  // Trefferwürfel.
  const hitDice: SheetPlay['hitDice'] = [];
  // Eigener Text „Trefferwürfel“ (z. B. „5W10“) geht vor den Klassenstufen.
  const hdField = m.singles.hitDice?.field;
  const ownHd = hdField !== undefined && typeof e[P.value(hdField.id)]?.v === 'string' && /\d+\s*[WwDd]\s*\d+/.test(String(e[P.value(hdField.id)]?.v));
  if (dp?.classes.length && !ownHd) {
    for (const c of dp.classes) hitDice.push({ ...tracker(PLAY.hitDice(c.page), `W${c.hitDie}`, c.level, used(PLAY.hitDice(c.page)), 'long'), classPage: c.page, die: c.hitDie });
  } else {
    const parts = [...(m.singles.hitDice?.text ?? '').matchAll(/(\d+)\s*[WwDd]\s*(\d+)/g)];
    if (parts.length) {
      const count = parts.reduce((n, p) => n + Number(p[1]), 0);
      const die = Math.max(...parts.map((p) => Number(p[2])));
      hitDice.push({ ...tracker(PLAY.hitDice(HAND_CLASS), `W${die}`, count, used(PLAY.hitDice(HAND_CLASS)), 'long'), classPage: HAND_CLASS, die });
    }
  }

  const speeds = (dp?.speeds ?? []).map((x) => {
    const meters = Math.max(0, x.meters - conditions.speedPenalty);
    return { mode: x.mode, label: labelOf(SPEED_MODES, x.mode), text: `${labelOf(SPEED_MODES, x.mode)} ${formatMeters(meters)}` };
  });

  const trackers: Tracker[] = [...[...uses.values()].map(plainTracker), ...[...slots.values()], ...(pact ? [pact] : []), ...hitDice.map((h) => plainTracker(h))];

  return {
    combat: { attacks, attacksPerAction: dp?.attacksPerAction ?? 1, actions },
    spells: spellsModel,
    inventory,
    features,
    defenses: dp?.defenses ?? [],
    saveNotes: dp?.saveNotes ?? [],
    conditions,
    hitDice,
    speeds,
    trackers,
    stable: e[`st/${STATE.stable}`]?.v === true,
    hints: [...new Set(hints)],
  };
}

// ---------------------------------------------------------------- Bausteine der Rechnung

const UNARMED_PAGE = 'srd521-rules-unarmed-strike';

const liveNum = (e: CharEntries, path: string): number => {
  const v = e[path]?.v;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
};

function tracker(path: string, label: string, max: number, usedRaw: number, rest: RestKind | null, shortRegain?: number): Tracker {
  const t: Tracker = { path, label, max: Math.max(0, max), used: max > 0 ? Math.min(usedRaw, max) : usedRaw, rest };
  if (shortRegain && rest === 'long') t.shortRegain = shortRegain;
  return t;
}

const plainTracker = (t: Tracker): Tracker => {
  const out: Tracker = { path: t.path, label: t.label, max: t.max, used: t.used, rest: t.rest };
  if (t.shortRegain) out.shortRegain = t.shortRegain;
  if (t.maxPath) out.maxPath = t.maxPath;
  if (t.ruleMax !== undefined) out.ruleMax = t.ruleMax;
  return out;
};

/** Eigene Höchstzahl einer Nutzung setzen (null bzw. gleich der Regel = wieder nach dem Regelwerk). */
export function trackerMaxChanges(t: Pick<Tracker, 'maxPath' | 'max' | 'ruleMax'>, max: number | null): CharChanges {
  if (!t.maxPath) return {};
  const rule = t.ruleMax ?? t.max;
  const v = max === null || !Number.isFinite(max) || max < 0 || Math.floor(max) === rule ? null : Math.floor(max);
  return { [t.maxPath]: v };
}

/** Zahl aus einem gezeigten Text („+3“, „−1“, „14“); null = keine. */
function numberIn(text: string | undefined): number | null {
  if (text === undefined) return null;
  const m = /^\s*([+\-−]?)\s*(\d+)/.exec(text);
  if (!m) return null;
  return (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2]);
}

/** Übungsbonus nach Charakterstufe (5E: +2 bis Stufe 4, dann alle vier Stufen +1). */
export const proficiencyBonus = (level: number): number => 2 + Math.floor((Math.max(1, level) - 1) / 4);

/** „+3“, „−1“, „+0“. */
export const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);

const formatMeters = (m: number): string => `${String(Math.round(m * 100) / 100).replace('.', ',')} m`;

const abilityShort = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.short ?? k;

/** Modifikatoren aus dem Bogen (Feld „Mod“, sonst aus dem Wert); fehlt beides: 0. */
function abilityMods(m: SheetModel): Record<AbilityKey, number> {
  const out = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 } as Record<AbilityKey, number>;
  for (const a of m.abilities) {
    const mod = numberIn(a.mod?.text);
    const score = numberIn(a.score?.text);
    out[a.key] = mod ?? (score !== null ? Math.floor((score - 10) / 2) : 0);
  }
  return out;
}

/** Zeitaufwand → wann („Bonusaktion“, „Reaktion, die du …“, „Aktion oder Ritual“, „1 Minute“). */
export function activationOf(castingTime: string): Activation {
  const t = castingTime.trim().toLowerCase();
  if (t.startsWith('bonusaktion')) return 'bonus';
  if (t.startsWith('reaktion')) return 'reaction';
  if (t.startsWith('aktion') || t.startsWith('1 aktion')) return 'action';
  return t === '' ? 'action' : 'other';
}

/** „1W8 Hieb“ → Würfel „1W8“ und Art „Hieb“; „1 Stich“ → „1“. */
export function splitDamage(text: string): { dice: string; type: string } {
  const m = /^\s*(\d+\s*[Ww]\s*\d+(?:\s*[+\-−]\s*\d+)?|\d+)\s*(.*)$/.exec(text);
  if (!m) return { dice: '', type: text.trim() };
  return { dice: m[1]!.replace(/\s+/g, '').replace('w', 'W'), type: m[2]!.trim() };
}

/** Würfel plus Modifikator („1W8+3“, „1W8−1“, bei 0 „1W8“). */
export function withMod(dice: string, mod: number): string {
  if (mod === 0) return dice;
  return `${dice}${mod > 0 ? '+' : '−'}${Math.abs(mod)}`;
}

/** Eigenschaften einer Waffe, wie gedruckt gelesen („Finesse, Leicht, Wurfwaffe (Reichweite 6/18)“). */
export interface WeaponTraits {
  list: string[];
  finesse: boolean;
  light: boolean;
  thrown: boolean;
  ammunition: boolean;
  twoHanded: boolean;
  heavy: boolean;
  reach: boolean;
  loading: boolean;
  /** Würfel bei zweihändiger Führung („1W10“). */
  versatile: string | null;
  /** Meter, normal/weit. */
  range: { normal: number; long: number } | null;
}

export function weaponTraits(properties: string): WeaponTraits {
  const list: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of properties) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) list.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) list.push(cur.trim());
  const has = (word: string) => list.some((x) => x.toLowerCase().startsWith(word));
  const vers = list.find((x) => x.toLowerCase().startsWith('vielseitig'));
  const vm = vers ? /\((\d+\s*[Ww]\s*\d+)\)/.exec(vers) : null;
  const rm = /Reichweite\s+(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/i.exec(properties);
  return {
    list,
    finesse: has('finesse'),
    light: has('leicht'),
    thrown: has('wurfwaffe'),
    ammunition: has('geschosse'),
    twoHanded: has('zweihändig'),
    heavy: has('schwer'),
    reach: has('weitreichend'),
    loading: has('laden'),
    versatile: vm ? vm[1]!.replace(/\s+/g, '').replace('w', 'W') : null,
    range: rm ? { normal: Number(rm[1]!.replace(',', '.')), long: Number(rm[2]!.replace(',', '.')) } : null,
  };
}

type WeaponInfo = NonNullable<NonNullable<RulesPage['item']>['weapon']>;

/** Angriffszeile einer Waffe (Regeln siehe sheetPlay). `profs` null = Bogen von Hand: Übung unbekannt, gilt als geübt. */
export function weaponAttack(it: InventoryItem, p: RulesPage, w: WeaponInfo, c: { mods: Record<AbilityKey, number>; pb: number; profs: ReadonlySet<string> | null; masteries: ReadonlySet<string> }): AttackRow {
  const tr = weaponTraits(w.properties);
  const ranged = w.ranged;
  const ability: AbilityKey = ranged ? 'dex' : tr.finesse ? (c.mods.dex > c.mods.str ? 'dex' : 'str') : 'str';
  const finesseRanged = ranged && tr.finesse && c.mods.str > c.mods.dex ? 'str' : ability;
  const mod = c.mods[finesseRanged];
  const proficient = c.profs === null || c.profs.has(w.category) || c.profs.has(p.id);
  const { dice, type } = splitDamage(w.damage);
  const hints: string[] = [];
  if (!proficient) hints.push('nicht geübt');
  if (!it.equipped) hints.push('nicht angelegt');
  if (tr.versatile) hints.push(`zweihändig ${withMod(tr.versatile, mod)}`);
  const fmt = (r: { normal: number; long: number }) => `${String(r.normal).replace('.', ',')}/${String(r.long).replace('.', ',')} m`;
  const melee = tr.reach ? '3 m' : '1,5 m';
  const range = ranged ? (tr.range ? fmt(tr.range) : '') : tr.thrown && tr.range ? `${melee} · Wurf ${fmt(tr.range)}` : melee;
  const mastery = c.masteries.has(p.id) && w.mastery ? w.mastery : null;
  return {
    itemId: it.id,
    page: p.id,
    name: it.name.trim() || p.title,
    kindLabel: ranged ? 'Fernkampfwaffe' : 'Nahkampfwaffe',
    activation: 'action',
    range,
    toHit: signed(mod + (proficient ? c.pb : 0)),
    save: null,
    damage: dice ? withMod(dice, mod) : '',
    damageType: type,
    properties: tr.list,
    mastery,
    masteryPage: mastery ? w.masteryPage ?? null : null,
    proficient,
    hints,
  };
}

/** Wirkung eines Zaubers kurz („2W10 Feuer“, „Heilung 2W8+3“); Zaubertricks wachsen auf Stufe 5, 11, 17. */
export function spellEffectText(eff: SpellEffect, spellLevel: number, charLevel: number, mod: number): string {
  let dice = eff.dice;
  if (spellLevel === 0 && eff.cantripStep) {
    const tier = (charLevel >= 5 ? 1 : 0) + (charLevel >= 11 ? 1 : 0) + (charLevel >= 17 ? 1 : 0);
    const m = /^(\d+)W(\d+)(.*)$/.exec(dice);
    if (m && tier > 0) dice = `${Number(m[1]) + tier * eff.cantripStep}W${m[2]}${m[3]}`;
  }
  if (eff.kind === 'heal') return `Heilung ${eff.addMod ? withMod(dice, mod) : dice}`;
  const type = eff.damage ? labelOf(DAMAGE_TYPES, eff.damage) : '';
  return `${eff.addMod ? withMod(dice, mod) : dice}${type ? ` ${type}` : ''}`;
}

/** Traglast je Stärkepunkt in kg nach Größe (SRD 5.2.1 „Traglast“). */
export const CARRY_PER_STR: Record<SizeKey, number> = { tiny: 3.75, small: 7.5, medium: 7.5, large: 15, huge: 30, gargantuan: 60 };

/** Größe aus dem gezeigten Text („Mittelgroß“, „Klein“); unbekannt = Mittelgroß. */
export function sizeOf(text: string | undefined): SizeKey {
  const t = (text ?? '').trim().toLowerCase();
  return SIZES.find((s) => t.startsWith(s.label.toLowerCase()))?.key ?? 'medium';
}

const CONTAINER_WORDS = /(rucksack|beutel|truhe|kiste|köcher|sack|fass|korb|tasche|behälter|futteral|kasten)/i;

function inventoryModel(inv: readonly InventoryItem[], page: (id: string | null) => RulesPage | undefined, m: SheetModel, hints: string[]): InventoryModel {
  const ids = new Set(inv.map((i) => i.id));
  const byId = new Map(inv.map((i) => [i.id, i]));
  // Behälter nur, wenn es ihn gibt und kein Kreis entsteht (sonst am Körper).
  const containerOf = (it: InventoryItem): string | null => {
    let c = it.container;
    const seen = new Set<string>([it.id]);
    for (let x = c; x !== null; x = byId.get(x)?.container ?? null) {
      if (!ids.has(x) || seen.has(x)) {
        c = null;
        break;
      }
      seen.add(x);
    }
    return c;
  };
  const container = new Map(inv.map((i) => [i.id, containerOf(i)]));
  const kids = new Map<string, InventoryItem[]>();
  for (const it of inv) {
    const c = container.get(it.id) ?? null;
    if (c) kids.set(c, [...(kids.get(c) ?? []), it]);
  }
  const each = (it: InventoryItem): number | null => it.weight ?? page(it.ref)?.item?.weight ?? null;
  const total = (it: InventoryItem, depth = 0): number => {
    const own = (each(it) ?? 0) * Math.max(0, it.qty);
    if (depth > 20) return own;
    return own + (kids.get(it.id) ?? []).reduce((n, k) => n + total(k, depth + 1), 0);
  };
  const rows: InventoryRow[] = inv.map((it) => {
    const p = page(it.ref);
    const info = p?.item;
    return {
      item: it,
      page: p ? p.id : it.ref,
      kindLabel: info ? ITEM_KIND_LABELS[info.kind === 'armor' && info.armor?.type === 'shield' ? 'shield' : info.kind] : '',
      weight: each(it),
      totalWeight: round2(total(it)),
      cost: it.cost.trim() || info?.cost || '',
      needsAttunement: info?.attunement === true,
      container: container.get(it.id) ?? null,
      isContainer: kids.has(it.id) || (it.box ?? (CONTAINER_WORDS.test(it.name) || CONTAINER_WORDS.test(p?.title ?? ''))),
    };
  });
  const carried = round2(rows.filter((r) => r.container === null).reduce((n, r) => n + r.totalWeight, 0));
  const str = numberIn(m.abilities.find((a) => a.key === 'str')?.score?.text);
  const capacity = str !== null ? round2(str * CARRY_PER_STR[sizeOf(m.singles.size?.text)]) : null;
  const attuned = inv.filter((i) => i.attuned).length;
  const own: string[] = [];
  if (attuned > ATTUNE_MAX) own.push(`Eingestimmt auf ${attuned} Gegenstände – höchstens ${ATTUNE_MAX}.`);
  if (capacity !== null && carried > capacity) own.push(`Getragen ${formatKg(carried)} – mehr als die Traglast von ${formatKg(capacity)}.`);
  for (const r of rows) if (r.item.attuned && !r.needsAttunement && r.page && page(r.page)?.item) own.push(`${r.item.name || 'Gegenstand'}: braucht keine Einstimmung.`);
  hints.push(...own);
  return { rows, carried, capacity, attuned, hints: own };
}

const ITEM_KIND_LABELS: Record<'weapon' | 'armor' | 'shield' | 'tool' | 'gear' | 'magic', string> = {
  weapon: 'Waffe',
  armor: 'Rüstung',
  shield: 'Schild',
  tool: 'Werkzeug',
  gear: 'Ausrüstung',
  magic: 'Magischer Gegenstand',
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
export const formatKg = (kg: number): string => `${String(round2(kg)).replace('.', ',')} kg`;

// ---------------------------------------------------------------- Eingaben → Änderungen

/** Zustand an/aus. */
export function conditionChanges(key: ConditionKey, on: boolean): CharChanges {
  return { [PLAY.condition(key)]: on ? true : null };
}

/** Erschöpfung setzen (0–6). */
export function exhaustionChanges(level: number): CharChanges {
  const n = Math.min(EXHAUSTION_MAX, Math.max(0, Math.floor(level)));
  return { [PLAY.exhaustion]: n > 0 ? n : null };
}

/** Verbrauchte Anzahl eines Zählers setzen (0 löscht). Nie über max hinaus gesperrt – angezeigt wird bis max. */
export function trackerChanges(t: Pick<Tracker, 'path'>, used: number): CharChanges {
  const n = Math.max(0, Math.floor(used));
  return { [t.path]: n > 0 ? n : null };
}

/** Ein Kästchen antippen: das n-te (ab 1) an → n verbraucht; das schon letzte verbrauchte → eins weniger. */
export function trackerToggleChanges(t: Pick<Tracker, 'path' | 'used'>, box: number): CharChanges {
  return trackerChanges(t, box === t.used ? box - 1 : box);
}

/** Eigene Höchstzahl der Zauberplätze eines Grades (leer bzw. null = wieder nach dem Regelwerk). */
export function slotMaxChanges(grade: SlotKey, max: number | null): CharChanges {
  return { [PLAY.slotMax(grade)]: max === null || !Number.isFinite(max) || max < 0 ? null : Math.floor(max) };
}

/** Kurze Rast: ausgegebene Trefferwürfel mit ihren Würfen (je Würfel Wurf + Kon-Mod, mindestens 1). */
export interface ShortRestInput {
  hp: HpState | null;
  conMod: number;
  /** Je Klasse die Würfe der ausgegebenen Würfel (Ergebnis des Würfels, ohne Mod). */
  spend: { classPage: string; rolls: number[] }[];
  play: SheetPlay;
  /** Stand der Todesrettungswürfe: wer bei 0 TP durch die Heilung aufsteht, verliert sie (wie bei jeder Heilung). */
  death?: DeathState;
}

/**
 * Heilung aus einer Kurzen Rast (SRD 5.2.1 „Kurze Rast“: je verbrauchtem Trefferpunktewürfel Wurf + Kon-Mod, je Würfel
 * mindestens 1).
 */
export function shortRestHeal(rolls: readonly number[], conMod: number): number {
  return rolls.reduce((n, r) => n + Math.max(1, Math.floor(r) + conMod), 0);
}

/**
 * Kurze Rast: TP dazu (bis höchstens), Trefferwürfel verbraucht (nie mehr als übrig – der Rest zählt nicht), Zähler mit
 * Rast 'short' zurück, Zähler der Langen Rast mit `shortRegain` um so viele zurück (Kampfrausch, Durchschnaufen).
 */
export function shortRestChanges(input: ShortRestInput): CharChanges {
  const { hp, conMod, spend, play, death } = input;
  const out: CharChanges = {};
  let rolls: number[] = [];
  for (const s of spend) {
    const hd = play.hitDice.find((h) => h.classPage === s.classPage);
    const left = hd ? Math.max(0, hd.max - hd.used) : s.rolls.length;
    const take = s.rolls.slice(0, left);
    if (!take.length) continue;
    rolls = rolls.concat(take);
    Object.assign(out, trackerChanges({ path: PLAY.hitDice(s.classPage) }, (hd?.used ?? 0) + take.length));
  }
  if (hp && rolls.length) Object.assign(out, healChanges(hp, shortRestHeal(rolls, conMod), death));
  for (const t of play.trackers) {
    if (t.used <= 0 || t.path.startsWith('hd/')) continue;
    if (t.rest === 'short') out[t.path] = null;
    else if (t.rest === 'long' && t.shortRegain) Object.assign(out, trackerChanges(t, Math.max(0, t.used - t.shortRegain)));
  }
  return out;
}

/**
 * Lange Rast nach SRD 5.2.1 („Lange Rast“): alle TP zurück, eine verringerte Höchstzahl wieder normal (negative
 * Anpassung endet), **alle** verbrauchten Trefferwürfel zurück, temporäre TP weg, Todesrettungswürfe und „stabil“ weg,
 * alle Plätze und Nutzungen zurück (auch solche, die keine Regel mehr nennt), Erschöpfung −1.
 */
export function longRestChanges(input: { hp: HpState | null; play: SheetPlay; entries: CharEntries }): CharChanges {
  const { hp, entries: e } = input;
  const out: CharChanges = {};
  const live = (path: string): boolean => e[path] !== undefined && e[path]!.v !== null;
  const reduced = hp && hp.set && hp.maxMod !== undefined && hp.maxMod < 0 ? hp.maxMod : 0;
  if (hp && reduced < 0) {
    const max = hp.max - reduced;
    Object.assign(out, hpSetChanges(hp, { max, cur: max }));
    out[`st/${STATE.hpMaxMod}`] = null;
  } else if (hp && hp.set && hp.cur < hp.max) Object.assign(out, hpSetChanges(hp, { cur: hp.max }));
  for (const k of [STATE.tempHp, STATE.deathOk, STATE.deathFail, STATE.stable]) if (live(`st/${k}`)) out[`st/${k}`] = null;
  for (const path of Object.keys(e)) if (/^(use|slot|hd)\//.test(path) && live(path)) out[path] = null;
  const ex = liveNum(e, PLAY.exhaustion);
  if (ex > 0) out[PLAY.exhaustion] = ex - 1 > 0 ? ex - 1 : null;
  return out;
}

/**
 * Hinweis vor einer Rast (SRD 5.2.1: „mindestens 1 Trefferpunkt“, um eine Rast zu beginnen); nur Hinweis, sperrt nichts.
 * Leer = kein Hinweis.
 */
export function restHpHint(hp: HpState | null): string {
  return hp && hp.set && hp.cur <= 0 ? 'Nach den Regeln braucht man mindestens 1 TP, um eine Rast zu beginnen.' : '';
}

/** Teil eines Gegenstands für das Inventar (Behälter, Gewicht je Stück, Kosten, Einstimmung); Leeres löscht. */
export function itemPlayChanges(id: string, change: { container?: string | null; weight?: number | null; cost?: string; attuned?: boolean; box?: boolean | null }): CharChanges {
  const out: CharChanges = {};
  if (change.box !== undefined) out[PLAY.itemBox(id)] = change.box;
  if (change.container !== undefined) out[PLAY.itemContainer(id)] = change.container && change.container !== id ? change.container : null;
  if (change.weight !== undefined) out[PLAY.itemWeight(id)] = change.weight !== null && Number.isFinite(change.weight) && change.weight >= 0 ? Math.round(change.weight * 1000) / 1000 : null;
  if (change.cost !== undefined) out[PLAY.itemCost(id)] = change.cost.trim() === '' ? null : change.cost.trim();
  if (change.attuned !== undefined) out[PLAY.itemAttuned(id)] = change.attuned ? true : null;
  return out;
}

/** Wann Nutzungen zurückkommen, kurz: „Kurze Rast“, „Lange Rast“, „Lange Rast · 1 nach Kurzer Rast“; nie = ''. */
export function restText(t: Pick<Tracker, 'rest' | 'shortRegain'>): string {
  if (t.rest === 'short') return 'Kurze Rast';
  if (t.rest !== 'long') return '';
  return t.shortRegain ? `Lange Rast · ${t.shortRegain} nach Kurzer Rast` : 'Lange Rast';
}

/** Alle Behälter, in die der Gegenstand darf: nicht er selbst und nichts, was (mittelbar) in ihm liegt; sein jetziger bleibt wählbar. */
export function containerChoices(rows: readonly InventoryRow[], id: string): InventoryRow[] {
  const inside = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) {
      if (r.container && inside.has(r.container) && !inside.has(r.item.id)) {
        inside.add(r.item.id);
        grew = true;
      }
    }
  }
  const current = rows.find((x) => x.item.id === id)?.container ?? null;
  return rows.filter((r) => !inside.has(r.item.id) && (r.isContainer || r.item.id === current));
}

/** Neuer Gegenstand mit Seite im Regelwerk: Name wie die Seite, Menge 1, Verweis auf die Seite. */
export function addFromRulesChanges(id: string, page: { id: string; title: string }): CharChanges {
  const c = addItemChanges(id, page.title);
  return Object.keys(c).length ? { ...c, [P.item(id, 'ref')]: page.id } : c;
}

/** Gewicht wie eingegeben lesen („0,5“, „1,5 kg“, „125 g“); leer = null (wieder aus der Seite), Unlesbares = undefined. */
export function parseWeight(raw: string): number | null | undefined {
  const t = raw.trim();
  if (t === '') return null;
  const m = /^(\d+(?:[.,]\d+)?)\s*(kg|g)?$/i.exec(t);
  if (!m) return undefined;
  const n = Number(m[1]!.replace(',', '.'));
  return m[2]?.toLowerCase() === 'g' ? n / 1000 : n;
}

/** Notiz einer Art setzen (leer löscht). */
export function noteChanges(key: NoteKey, raw: string): CharChanges {
  const v = raw.replace(/\s+$/u, '');
  return { [PLAY.note(key)]: v.trim() === '' ? null : v };
}

/** Eigenschaft setzen (leer löscht). */
export function traitChanges(key: TraitKey, raw: string): CharChanges {
  const v = raw.trim();
  return { [PLAY.trait(key)]: v === '' ? null : v };
}

/** Zauber von Hand dazu oder weg. */
export function ownSpellChanges(page: string, mode: 'prepared' | 'known' | null): CharChanges {
  return { [PLAY.spell(page)]: mode };
}

// ---------------------------------------------------------------- Würfeln (nur kleines Ergebnis im Bogen, kein Protokoll)

export interface DiceExpr {
  dice: { count: number; sides: number }[];
  bonus: number;
}

/** „1W8+3“, „2w6 − 1“, „W20+5“, „+5“ (= W20+5), „1d8+3“ lesen; null = nicht lesbar. */
export function parseDice(text: string): DiceExpr | null {
  const t = text.replace(/\s+/g, '').replace(/−/g, '-').replace(/[dD]/g, 'W').replace(/w/g, 'W');
  if (t === '') return null;
  if (/^[+-]\d{1,3}$/.test(t)) return { dice: [{ count: 1, sides: 20 }], bonus: Number(t) };
  if (!/^[+-]?(\d{0,2}W\d{1,3}|\d{1,4})([+-](\d{0,2}W\d{1,3}|\d{1,4}))*$/.test(t)) return null;
  const out: DiceExpr = { dice: [], bonus: 0 };
  for (const m of t.matchAll(/([+-]?)(\d{0,2}W\d{1,3}|\d{1,4})/g)) {
    const sign = m[1] === '-' ? -1 : 1;
    const part = m[2] ?? '';
    const w = part.indexOf('W');
    if (w < 0) out.bonus += sign * Number(part);
    else {
      const count = w === 0 ? 1 : Number(part.slice(0, w));
      const sides = Number(part.slice(w + 1));
      if (sign < 0 || count < 1 || sides < 2) return null;
      out.dice.push({ count, sides });
    }
  }
  return out;
}

export interface RollResult {
  /** Einzelne Würfe je Würfel, in Reihenfolge. */
  rolls: number[];
  total: number;
  /** „W20+5: 14 + 5 = 19“. */
  text: string;
}

/** Würfeln mit `rand` (0 ≤ x < 1). Rein: gleiche Zufallszahlen → gleiches Ergebnis. */
export function rollDice(expr: DiceExpr, rand: () => number): RollResult {
  const rolls: number[] = [];
  for (const d of expr.dice) for (let i = 0; i < d.count; i++) rolls.push(1 + Math.floor(rand() * d.sides));
  const sum = rolls.reduce((a, b) => a + b, 0);
  const total = sum + expr.bonus;
  const name = expr.dice.map((d) => `${d.count === 1 ? '' : d.count}W${d.sides}`).join('+');
  const bonus = expr.bonus === 0 ? '' : expr.bonus > 0 ? `+${expr.bonus}` : `−${-expr.bonus}`;
  const parts = rolls.length ? rolls.join(' + ') : '';
  const calc = expr.bonus === 0 ? (rolls.length > 1 ? `${parts} = ${total}` : `${total}`) : `${parts || 0} ${expr.bonus > 0 ? '+' : '−'} ${Math.abs(expr.bonus)} = ${total}`;
  return { rolls, total, text: `${name}${bonus}: ${calc}` };
}

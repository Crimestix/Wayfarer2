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
import type { AttackStyle, CheckBy, ExtraDamage, FreeCast, SpellBonus, AdvantageMod, CheckMod, ChoiceState, Derived, DerivedItem, FeatureValueSpec, FloorMod, GainResolved, ResourceSpec, SheetDerived, UseCountBy } from './character';
import { P, type CharEntries, type InventoryItem } from './charDoc';
import { isAmmo, itemBaseKindOf, itemBaseOptions, BONUS_PICK } from './itemBase';
import { classCasting, multiclassSlots, pactSlots } from './multiclass';
import {
  CONDITION_TYPES, DAMAGE_TYPES, isHeadVariant, sameSchool, SIZES, SPEED_MODES, usesKey,
  type AbilityKey, type Activation, type ConditionKey, type DamageType, type HealSpec, type ItemBaseKind, type RestGainKind, type RestKind, type SizeKey, type SpeedMode, type WeaponGroup,
  scaledCount,
} from './ruleBlocks';
import type { RulesLookup, RulesPage, SpellEffect } from './rulesPackage';
import {
  ABILITIES, addItemChanges, healChanges, hpSetChanges, rollMode, speedZeroReasons, STATE, tempHpGainChanges,
  type CharChanges, type DeathState, type HpState, type RollMark, type RollMode, type RollModeInput, type RollPenalty, type RollWay, type SheetModel,
} from './sheet';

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
  /** Zusätzliche Plätze eines Grades, erschaffen aus Punkten (Quelle der Magie); verschwinden mit der Langen Rast (die
   * setzt alle `slot/*` zurück). Ältere Spieler-Apps lesen den Pfad nicht und zeigen die Plätze ohne sie. */
  slotExtra: (grade: SlotKey): string => `slot/${grade}/extra`,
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

/** Einstimmung: höchstens so viele Gegenstände (SRD 5.2.1, „Einstimmung“) – darüber nur ein Hinweis. Manche Merkmale
 * erlauben mehr: gilt für die Figur ist InventoryModel.attuneMax. */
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
  uses: { source: string; block?: string | null; id: string; label: string; max: number; rest: RestKind; shortRegain?: number; by?: UseCountBy; key?: string; owner?: string; regain?: string; never?: true }[];
  /** Nutzungen nicht angelegter Gegenstände (kein Zähler, zählen nur bei der Rast). Fehlt bei älteren Ableitungen. */
  idleUses?: DerivedPlay['uses'];
  /** Nachteile durch angelegte Rüstung (rollMode). Fehlt = keine. */
  penalties?: RollPenalty[];
  /** Kritischer Treffer mit Waffen und waffenlos ab dieser Zahl. Fehlt = 20. */
  critFrom?: number;
  /** Fähigkeiten mit Aktivierung (Wirkung 'action') – erscheinen im Reiter Aktionen unter ihrer Art. */
  actions: { source: string; page: string; title: string; activation: Activation; usesId?: string; heal?: HealSpec; classLevel?: number; block?: string | null; gain?: GainResolved; cost?: number; text?: string; option?: true; unarmed?: true; consume?: string }[];
  /** Zurückholen, Umwandeln, bei Initiative auffüllen. Fehlt bei älteren Ableitungen. */
  resources?: ResourceSpec[];
  /** Werte der Merkmale (Spalte der Klassentabelle, Rettungswurf-SG). Fehlt bei älteren Ableitungen. */
  values?: FeatureValueSpec[];
  /** Rettungswurf-Hinweise (Wirkung 'saveNote'): „Vorteil auf Ges-RW gegen Wirkungen, die du siehst“. */
  saveNotes: SaveNote[];
  defenses: DefenseRow[];
  /** Zauberplätze nach der Stufentabelle (eine Zauberklasse) bzw. der Regel für Klassenkombinationen; Paktmagie getrennt
   * (`level` = Grad der Paktplätze). */
  slots: { grade: SlotKey; max: number; level?: number }[];
  /** Zauber aus dem Charakterbau mit Herkunft und eigener Nutzung („1 Mal / Lange Rast“). */
  spells: { page: string; mode: 'prepared' | 'known' | 'always'; ability: AbilityKey | null; source: string; usesId?: string; /** Feste SG bzw. fester Angriffsbonus der Quelle (Zauberstab). */ dc?: number; attack?: number; /** Ohne Zauberplatz wirken (Preis, Grad, beliebig oft). */ cast?: FreeCast; /** Boni, die für diesen Zauber gelten (Stellen in `spellBonuses`). */ boosts?: number[] }[];
  /** Rituale im Zauberbuch, auch nicht vorbereitete (sie lassen sich als Ritual wirken). Fehlt = keine. */
  bookRituals?: { page: string; ability: AbilityKey | null; source: string }[];
  /** Karten im Reiter Merkmale (ohne Kästchen und Werte – die setzt sheetPlay dazu). */
  features: Omit<FeatureCard, 'uses' | 'values'>[];
  /** Bewegungsarten außer Gehen (Meter, ohne Abzug). */
  speeds: { mode: SpeedMode; meters: number }[];
  /** Initiative-Boni (Wachsam …), schon gerechnet; `by` = nach ÜB/Attribut. Fehlt bei älteren Ableitungen. */
  initiative?: { amount: number; source: string; by?: UseCountBy }[];
  /** Waffenboni (Bogenschießen …). Fehlt bei älteren Ableitungen. */
  weaponBonuses?: WeaponBonus[];
  /** Angriffsarten, zusätzlicher Schaden, Zauberboni, Mindestwurf beim Schaden, Einstimmungen. Fehlen bei älteren Ableitungen. */
  attackStyles?: AttackStyle[];
  extraDamage?: ExtraDamage[];
  spellBonuses?: SpellBonus[];
  damageFloor?: { min: number; source: string };
  attuneMax?: number;
  /** Was eine Rast zusätzlich gewährt (Einfallsreich …). Fehlt bei älteren Ableitungen. */
  restGains?: RestGain[];
  /** Boni auf Rettungswürfe (Ring des Schutzes …). Fehlt bei älteren Ableitungen. */
  saveBonuses?: SaveBonus[];
  /** Boni auf Fertigkeiten, Attributswürfe, Initiative, Rettungswürfe (Alleskönner …). Fehlt bei älteren Ableitungen. */
  checks?: CheckMod[];
  /** Vorteil-Zeichen (Wilder Instinkt …). Fehlt bei älteren Ableitungen. */
  advantages?: AdvantageMod[];
  /** Mindestwürfe als Hinweis (Verlässliches Talent …). Fehlt bei älteren Ableitungen. */
  floors?: FloorMod[];
  /** Gegenstände mit Baustein 'item' (wirkt/wirkt nicht, Grundgegenstand, Bonus, Kurzzeile, Wahlen). Fehlt bei älteren Ableitungen. */
  items?: PlayItem[];
  hints: string[];
}

/** Bonus auf Rettungswürfe; `source` = Titel der Quelle („Ring des Schutzes“). */
export interface SaveBonus {
  abilities: AbilityKey[] | 'all';
  amount: number;
  source: string;
  /** Nach einem Attributsmodifikator (Aura des Schutzes): der Bogen rechnet mit seinen Werten nach, mindestens `min`. */
  by?: UseCountBy;
  min?: number;
}

/** Ein Gegenstand mit Baustein 'item' fürs Spielen (siehe DerivedItem in domain/character). */
export type PlayItem = DerivedItem;

/** Bonus auf Angriffs- bzw. Schadenswürfe mit Waffen (Wirkung 'weaponBonus'); `source` = Titel der Fähigkeit. */
export interface WeaponBonus {
  amount: number;
  to: 'attack' | 'damage';
  weapons: WeaponGroup;
  source: string;
}

/** Was eine Rast zusätzlich gewährt (Wirkung 'restGain'); `source` = Titel der Fähigkeit. */
export interface RestGain {
  rest: RestKind;
  what: RestGainKind;
  source: string;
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

/** Gilt ein Zauberbonus (Schaden, Heilung) für diesen Zauber dieser Quelle? */
export function spellBonusFits(b: SpellBonus, sp: { page: string; source: string }, info: NonNullable<RulesPage['spell']>): boolean {
  if (b.to !== 'damage' && b.to !== 'heal') return false;
  const eff = info.effect;
  if (!eff || eff.kind !== b.to) return false;
  if (b.cantrips && info.level !== 0) return false;
  if (b.school && !sameSchool(info.school ?? '', b.school)) return false;
  if (b.damage?.length && ![eff, ...(eff.also ?? [])].some((x) => x.damage !== undefined && b.damage!.includes(x.damage))) return false;
  if (b.sources && !b.sources.includes(sp.source)) return false;
  return !b.spells || b.spells.includes(sp.page);
}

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
      // Wahlen mit gleichem Namen (Zauberbuch 6 + 2 + 2 …, Talent auf 4 und 6) stehen als eine Zeile da.
      picks: f.choices.reduce<{ label: string; picked: string[] }[]>((out, path) => {
        const c = d.choices.find((x) => x.path === path);
        if (!c) return out;
        const label = c.choice.label.trim() || c.choice.id;
        const picked = c.picked.map((id) => c.options.find((o) => o.id === id)?.label ?? rules.page(id)?.title ?? id);
        const same = out.find((x) => x.label === label);
        if (same) same.picked.push(...picked);
        else out.push({ label, picked });
        return out;
      }, []),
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
    ...(d.play.idleUses ? { idleUses: d.play.idleUses.map((u) => ({ ...u })) } : {}),
    ...(d.play.penalties ? { penalties: d.play.penalties.map((x) => ({ ...x })) } : {}),
    ...(d.play.critFrom !== undefined ? { critFrom: d.play.critFrom } : {}),
    ...(d.play.damageFloor ? { damageFloor: { ...d.play.damageFloor } } : {}),
    ...(d.play.attuneMax !== undefined ? { attuneMax: d.play.attuneMax } : {}),
    attackStyles: d.play.attackStyles.map((x) => ({ ...x })),
    extraDamage: d.play.extraDamage.map((x) => ({ ...x })),
    spellBonuses: d.play.spellBonuses.map((x) => ({ ...x })),
    actions: d.play.actions.map((a) => ({ ...a })),
    resources: d.play.resources.map((x) => ({ ...x, ...(x.kind === 'convert' ? { table: x.table.map((t) => ({ ...t })) } : {}) })),
    values: d.play.values.map((v) => ({ ...v })),
    saveNotes: d.play.saveNotes.map((n) => ({ ...n })),
    defenses,
    slots: spellSlots(d.classes, rules, hints),
    spells: d.spells.map((x) => {
      const out: DerivedPlay['spells'][number] = { page: x.page, mode: x.always ? 'always' : x.mode, ability: x.ability, source: title(x.source) };
      if (x.usesId) out.usesId = x.usesId;
      if (x.dc !== undefined) out.dc = x.dc;
      if (x.attack !== undefined) out.attack = x.attack;
      if (x.cast) out.cast = { ...x.cast };
      const info = rules.page(x.page)?.spell;
      const boosts = d.play.spellBonuses.flatMap((b, i) => (info && !b.note && spellBonusFits(b, { page: x.page, source: x.source }, info) ? [i] : []));
      if (boosts.length) out.boosts = boosts;
      return out;
    }),
    ...(d.bookRituals?.length ? { bookRituals: d.bookRituals.map((x) => ({ page: x.page, ability: x.ability, source: title(x.source) })) } : {}),
    features,
    speeds,
    initiative: d.play.initiative.map((x) => ({ ...x })),
    weaponBonuses: d.play.weaponBonuses.map((x) => ({ ...x })),
    restGains: d.play.restGains.map((x) => ({ ...x })),
    saveBonuses: d.play.saveBonuses.map((x) => ({ ...x })),
    checks: d.play.checks.map((x) => ({ ...x, ...(x.ids ? { ids: [...x.ids] } : {}) })),
    advantages: d.play.advantages.map((x) => ({ ...x, ...(x.ids ? { ids: [...x.ids] } : {}) })),
    floors: d.play.floors.map((x) => ({ ...x, ...(x.ids ? { ids: [...x.ids] } : {}) })),
    items: d.items.map((x) => ({ ...x })),
    hints,
  };
}

// ---------------------------------------------------------------- Zauberplätze aus Stufen-Blöcken

/**
 * Zauberplätze (Rechnung in domain/multiclass). Eine Klasse mit Plätzen: ihre Stufentabelle. Mehrere
 * (Klassenkombination, 2024): Zauberstufe = Stufen voller Zauberklassen + halbe Stufen (aufgerundet) der halben + ein
 * Drittel (abgerundet) der übrigen; die Plätze stehen in der festen Tabelle für Klassenkombinationen. Hat eine Klasse
 * selbst keine Plätze, zählt der Stufen-Block ihrer gewählten Unterklasse (Drittel). Paktmagie zählt getrennt.
 */
export function spellSlots(classes: readonly { page: string; level: number; subclass?: { page: string } | null }[], rules: RulesLookup, hints: string[] = []): DerivedPlay['slots'] {
  const casting = classes.map((c) => classCasting(c, rules.page(c.page)?.levels, c.subclass ? rules.page(c.subclass.page)?.levels : null));
  const { casterLevel, multi, slots } = multiclassSlots(casting);
  if (multi) hints.push(`Zauberplätze nach der Regel für Klassenkombinationen: Zauberstufe ${casterLevel} – eigene Höchstzahlen gehen vor.`);
  const out: DerivedPlay['slots'] = slots.map((x) => ({ grade: x.grade as SlotKey, max: x.max }));
  const pact = pactSlots(casting);
  if (pact) out.push({ grade: 'pact', max: pact.max, level: pact.level });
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
  /**
   * Was mit der Rast zurückkommt: „1W6+1“ (wird gewürfelt, rollRegains) oder eine Zahl; fehlt = alles. Nur bei `rest`
   * ungleich null.
   */
  regain?: string;
  /** Gegenstand, zu dem der Zähler gehört („Zauberstab der Magischen Geschosse“); fehlt sonst. */
  owner?: string;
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
  /** Attribut des Angriffswurfs; fehlt = unbekannt. */
  ability?: AbilityKey;
  /** Wie der Angriffswurf geworfen wird (Zustände, Rüstung, schwere Waffe …); fehlt ohne Trefferbonus. */
  roll?: RollMode;
  /** Kritischer Treffer ab dieser Zahl; fehlt = 20. */
  critFrom?: number;
  /** So viele Strahlen, jeder mit eigenem Angriffswurf und diesem Schaden; fehlt = einer. */
  shots?: number;
  /** Kein eigener Angriff, sondern zusätzlicher Schaden bei einem Treffer (Hinterhältiger Angriff): nur `damage` würfeln. */
  rider?: true;
  /** Jeder Schadenswürfel zählt mindestens so viel (Kampf mit großen Waffen): drittes Argument von rollDice. */
  dieMin?: number;
}

export interface ActionRow {
  page: string | null;
  title: string;
  activation: Activation;
  /** Titel der Quelle; '' = jede Figur (Grundaktion). */
  source: string;
  uses: Tracker | null;
  /** Heilwirkung (Durchschnaufen, Handauflegen …); fehlt = die Aktion zählt nur Nutzungen. */
  heal?: HealModel;
  /** Werte des Merkmals („Schadensbonus +2“, „SG 14 Wei“); fehlt = keine. */
  values?: FeatureValue[];
  /** Möglichkeit mit Preis (Metamagie, Schlaghagel): Knopf „Einsetzen“ verbraucht `cost` aus `uses`. */
  option?: true;
  cost?: number;
  /** Kurzer Hinweis (Kosten ohne Zähler). */
  text?: string;
  /** Verbraucht ein Stück dieses Gegenstands (Trank): `consume` von healActionChanges. */
  consume?: { id: string; qty: number };
}

/**
 * Zurückholen, Umwandeln, Auffüllen mit den Zählern des Bogens (siehe ResourceSpec in domain/character). Gerechnet wird
 * in domain/sheetResources; `key` ist stabil je Darstellung.
 */
export type ResourceRow =
  | { kind: 'refill'; key: string; page: string; title: string; target: Tracker; amount: number; slotMin?: number; pact?: true; pool: Tracker | null; cost: number; /** `pool` ist die eigene Nutzung dieses Merkmals: eigene Zeile, nicht am Zähler `target`. */ own?: true }
  | { kind: 'recover'; key: string; page: string; title: string; budget: number; maxLevel: number; pact?: true; uses: Tracker | null; pool: Tracker | null; cost: number; rest?: 'short' }
  | { kind: 'convert'; key: string; page: string; title: string; pool: Tracker | null; table: { level: number; cost: number; minLevel?: number }[]; classLevel: number }
  | { kind: 'initiative'; key: string; page: string; title: string; target: Tracker; refillTo: number };

/** Ein Wert eines Merkmals am Bogen: `label` und `text` für die Karte, `short` für die Zeile der Aktion. */
export interface FeatureValue {
  label: string;
  text: string;
  short: string;
}

/**
 * Heilwirkung einer Aktion, mit den Werten des Bogens gerechnet:
 * - 'roll': `formula` würfeln („1W10+3“), verbraucht `cost` Nutzungen.
 * - 'points': der Vorrat zählt TP, Menge frei; `cure` = Zustand entfernen für `cost` Punkte (heilt keine TP).
 * - 'dice': der Vorrat zählt W`sides`; je Einsatz höchstens `perUse` Würfel (null = ohne Grenze).
 * - 'temp': temporäre TP wie 'roll' gewürfelt; der höhere Wert gilt (nie addiert, nie gesenkt).
 * - 'hitDie': einen eigenen Trefferwürfel ausgeben (Zähler `hd/<Klasse>`), würfeln + `bonus`.
 * `dice` '' = ohne Würfel (nur Summanden, „das Doppelte deiner Stufe“); `min` = mindestens so viel (0 = ohne);
 * `half` = heilt höchstens bis zur Hälfte der Höchst-TP (Leben erhalten).
 */
export type HealModel =
  | { mode: 'roll'; dice: string; bonus: number; formula: string; cost: number; min?: number; half?: true }
  | { mode: 'temp'; dice: string; bonus: number; formula: string; cost: number; min: number }
  | { mode: 'hitDie'; bonus: number; min: number }
  | { mode: 'points'; cure: { conditions: ConditionKey[]; cost: number } | null }
  | { mode: 'dice'; sides: number; perUse: number | null };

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
  /** 'ritual' = steht nur im Zauberbuch: nur als Ritual zu wirken. */
  mode: 'prepared' | 'known' | 'always' | 'own' | 'ritual';
  /** Zweitnamen der Seite (englischer Name) für die Suche; fehlt = keine. */
  aliases?: string[];
  /** Konzentration nur bis zu diesem Platzgrad; fehlt = auf jedem. */
  concentrationTo?: number;
  /** Titel der Quellen (Klasse, Talent, Spezies, „von Hand“). */
  source: string;
  /** „+5“ bzw. „SG 13 Wei“ – null, wenn der Zauber weder Angriff noch Rettungswurf hat (oder unbekannt). */
  toHit: string | null;
  save: string | null;
  /** Wie der Zauberangriff geworfen wird; fehlt ohne Angriff. */
  roll?: RollMode;
  /** Wirkung kurz („3W6 Feuer“, „Heilung 1W8+3“), '' = keine. */
  effect: string;
  /** Wirkung auf höherem Grad (Grad → „Heilung 4W8+3“), nur wenn sie sich lesbar ändert. */
  upcast?: Record<number, string>;
  /** Wirkung zum Würfeln je Grad (ab dem Grad des Zaubers; Zaubertricks unter 0): Würfel, Art, Strahlen, weitere Teile. */
  views?: Record<number, SpellEffectView>;
  /** Auf höherem Grad ändert sich etwas, das sich nicht rechnen lässt (Ziele, Geschosse, Dauer …): Regeltext lesen. */
  upcastNote?: true;
  /** Eigene Nutzung (Zauber aus Merkmalen: „1 Mal / Lange Rast“). */
  uses: Tracker | null;
  /** Alle eigenen Nutzungen mit Quelle, wenn es mehrere sind oder eine feste SG gilt (Zauberstab); fehlt = nur `uses`. */
  useList?: { tracker: Tracker; source: string; note?: string; /** Preis in Nutzungen (Vorgabe 1). */ cost?: number; /** Grad, mit dem er so wirkt. */ grade?: number }[];
  /** Beliebig oft ohne Zauberplatz (Anrufung, Zaubermeisterschaft); `note` = kurzer Zusatz („nur auf dich“). */
  atWill?: { note?: string; grade?: number };
  /** Boni in der Wirkung, zum Nachlesen („Verstärkte Zaubertricks +4“); fehlt = keine. */
  bonuses?: string[];
  /** Wirkung ohne Zauberplatz (Ladungen, eigene Nutzung), wenn ein Bonus nur mit Platz gilt (Jünger des Lebens): `without` =
   * dessen Quellen. Fehlt = kein Unterschied; einsetzen mit rowForCast (sheetActions). */
  noSlot?: Pick<SpellRow, 'effect' | 'views' | 'upcast' | 'bonuses'> & { without: string };
  /** Auch aus einer anderen Klasse mit anderem Zauberattribut: „Kleriker (Wei): SG 13, Bonus +2“; fehlt = keine. */
  otherSources?: string[];
}

/** Worauf sich die Figur gerade konzentriert (st/conc). */
export interface ConcentrationState {
  /** Wert des Eintrags: Seite des Zaubers bzw. `own:<id>`. */
  id: string;
  title: string;
  /** Seite des Zaubers; null = eigener Zauber. */
  page: string | null;
  ownId: string | null;
  duration: string;
  /** Hält länger als eine Stunde – eine Kurze Rast beendet sie nicht. */
  long: boolean;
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
  /** Name zum Anzeigen: wie eingetragen, bei „Waffe +1, +2 oder +3“ nach der Wahl „Langschwert +2“. */
  name: string;
  /** Seite im Regelwerk (inv/<id>/ref), null = frei. */
  page: string | null;
  /** „Waffe“, „Rüstung“, „Werkzeug“, „Ausrüstung“, „Magischer Gegenstand“ … */
  kindLabel: string;
  /** Gewicht je Stück in kg (eigener Wert vor der Seite); null = unbekannt. */
  weight: number | null;
  /** Gewicht × Menge (Behälter: mit Inhalt, außer `fixedWeight`). */
  totalWeight: number;
  cost: string;
  /** Braucht Einstimmung (aus der Seite). */
  needsAttunement: boolean;
  /** Kennung des Behälters; null = am Körper. */
  container: string | null;
  /** Hat Inhalt bzw. ist als Behälter bekannt. */
  isContainer: boolean;
  /** Behälter mit festem Gewicht (Nimmervoller Beutel): der Inhalt wiegt nicht mit. */
  fixedWeight?: true;
  /** RK einer Rüstung aus dem Werte-Block („RK 15 + Ges (höchstens 2)“, Schild „RK +2“); '' = keine Rüstung. */
  armorText: string;
  /** Was der Gegenstand bewirkt (Baustein 'item'); fehlt = nichts Rechenbares. */
  effect?: { active: boolean; /** Weiteres Exemplar: gilt nicht doppelt. */ double?: true; summary: string; hint: string | null; /** Gewählter Grundgegenstand. */ base: string | null; /** Angenommen, solange keiner gewählt ist. */ assumedBase?: string; baseKind: ItemBaseKind | null; choices: ChoiceState[] };
}

/** RK-Angabe einer Rüstung kurz – damit sich gleich klingende Rüstungen (Plattenpanzer, Ritterrüstung) unterscheiden. */
export function armorText(a: NonNullable<NonNullable<RulesPage['item']>['armor']> | undefined): string {
  if (!a) return '';
  if (a.type === 'shield') return `RK +${a.bonus ?? 2}`;
  return `RK ${a.base}${a.dexMax === null ? ' + Ges' : a.dexMax > 0 ? ` + Ges (höchstens ${a.dexMax})` : ''}`;
}

export interface InventoryModel {
  rows: InventoryRow[];
  /** Getragenes Gewicht (kg), Traglast nach Größe und Stärke (SRD 5.2.1 „Traglast“: Klein/Mittelgroß Stä × 7,5 kg). */
  carried: number;
  capacity: number | null;
  attuned: number;
  /** So viele Gegenstände darf die Figur einstimmen (sonst ATTUNE_MAX). */
  attuneMax: number;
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
  /** Werte des Merkmals (Spalte der Klassentabelle, Rettungswurf-SG); fehlt = keine. */
  values?: FeatureValue[];
}

export interface ConditionsModel {
  active: ConditionKey[];
  exhaustion: number;
  /** Abzug auf alle W20-Würfe (2024: 2 je Stufe) und auf die Bewegung (1,5 m je Stufe). */
  d20Penalty: number;
  speedPenalty: number;
  /** Bewegungsrate 0 durch diese Zustände („Gepackt“); fehlt = keiner. Gilt für jede Bewegungsart. */
  speedZero?: string[];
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
  /** Zähler nicht angelegter Gegenstände – nur für die Rast (Ladungen kommen auch im Rucksack zurück). */
  idleTrackers?: Tracker[];
  /** Nachteile durch angelegte Rüstung – für playRollMode. */
  penalties?: RollPenalty[];
  /** Vorteil auf Angriffswürfe (SheetModel.attackAdv) – für eigene Angriffe und Zauber. */
  attackAdv?: RollMark[];
  /** Konzentration auf einen Zauber; null = keine. Fehlt bei älteren Modellen. */
  concentration?: ConcentrationState | null;
  /** Todesrettungswürfe: stabil (3 Erfolge) – bis zur nächsten Heilung oder zum nächsten Schaden. */
  stable: boolean;
  /** Was eine Rast zusätzlich gewährt (Heldische Inspiration durch Einfallsreich …). */
  restGains: RestGain[];
  /** Zurückholen, Umwandeln, bei Initiative auffüllen (Arkane Erholung, Quelle der Magie …). Fehlt bei älteren Modellen. */
  resources?: ResourceRow[];
  /** Zusätzliche Plätze je Grad aus Punkten (Pfad PLAY.slotExtra), schon in den Höchstzahlen enthalten. */
  slotExtra?: Partial<Record<SlotKey, number>>;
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
  inventory: { rows: [], carried: 0, capacity: null, attuned: 0, attuneMax: ATTUNE_MAX, hints: [] },
  features: [],
  defenses: [],
  saveNotes: [],
  conditions: { active: [], exhaustion: 0, d20Penalty: 0, speedPenalty: 0 },
  hitDice: [],
  speeds: [],
  trackers: [],
  stable: false,
  restGains: [],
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
  type UseTracker = Tracker & { source: string; block: string | null };
  const useTracker = (u: DerivedPlay['uses'][number]): UseTracker => {
    const path = PLAY.uses(u.source, u.id);
    const maxPath = PLAY.usesMax(u.source, u.id);
    // Nach Attribut bzw. ÜB: mit den Werten des Bogens nachrechnen (eigene gehen vor).
    const ruleMax = u.by ? ('ability' in u.by ? Math.max(1, scaledCount(mods[u.by.ability], u.by)) : scaledCount(pb, u.by)) : u.max;
    const own = ownNum(maxPath);
    const t: UseTracker = { ...tracker(path, u.label, own ?? ruleMax, used(path), u.never ? null : u.rest, u.shortRegain, u.regain), source: u.source, block: u.block ?? null, maxPath };
    if (u.owner && u.owner !== u.label) t.owner = u.owner;
    if (own !== null && own !== ruleMax) t.ruleMax = ruleMax;
    return t;
  };
  for (const u of dp?.uses ?? []) uses.set(u.key ?? usesKey(u.source, u.id), useTracker(u));
  // „Ohne Zauberplatz“ sagt am Zähler nicht, wofür: gehört er zu genau einem Zauber, steht dessen Name davor.
  for (const [key, t] of uses) {
    if (!NO_SLOT_LABEL.test(t.label)) continue;
    const pages = new Set((dp?.spells ?? []).filter((x) => x.usesId === key).map((x) => x.page));
    const only = pages.size === 1 ? page([...pages][0]!) : undefined;
    if (only) t.label = `${only.title} ohne Zauberplatz`;
  }
  const idleTrackers = (dp?.idleUses ?? []).map((u) => plainTracker(useTracker(u)));
  const useOf = (id: string | undefined): Tracker | null => {
    const t = id ? uses.get(id) : undefined;
    return t ? plainTracker(t) : null;
  };

  // Zustände und Erschöpfung.
  const active = CONDITIONS.filter((c) => e[PLAY.condition(c.key)]?.v === true).map((c) => c.key);
  const exhaustion = Math.min(EXHAUSTION_MAX, used(PLAY.exhaustion));
  if (exhaustion >= EXHAUSTION_MAX) hints.push('Erschöpfung Stufe 6: Die Figur stirbt.');
  const conditions: ConditionsModel = { active, exhaustion, d20Penalty: 2 * exhaustion, speedPenalty: 1.5 * exhaustion };
  const speedZero = speedZeroReasons(active);
  if (speedZero.length) conditions.speedZero = speedZero;
  const penalties = dp?.penalties ?? [];
  const attackRoll = (ability: AbilityKey | null, disadvantage: readonly string[] = []): RollMode =>
    rollMode({ kind: 'attack', active, penalties, marks: m.attackAdv ?? [], disadvantage, ...(ability ? { ability } : {}) });

  // Zauberwerte je Zauberklasse und Quelle.
  const casting: SpellcastingRow[] = [];
  const boosts = dp?.spellBonuses ?? [];
  /** Höhe eines Zauber- oder Schadensbonus mit den Werten des Bogens. */
  const amountOf = (b: { amount: number; by?: CheckBy }): number => (b.by ? modByAmount(b.by, mods, pb) : b.amount);
  const castBonus = (to: SpellBonus['to'], classPage: string | null): number => boosts.filter((b) => b.to === to && !b.note && (!b.sources || (classPage !== null && b.sources.includes(classPage)))).reduce((n, b) => n + amountOf(b), 0);
  const castRow = (classPage: string | null, title: string, ability: AbilityKey): SpellcastingRow => {
    const mod = mods[ability];
    return { classPage, title, ability, mod: signed(mod), attack: signed(mod + pb + castBonus('attack', classPage)), dc: String(8 + mod + pb + castBonus('dc', classPage)) };
  };
  for (const c of dp?.classes ?? []) if (c.spellcasting) casting.push(castRow(c.page, c.title, c.spellcasting));
  const classPages = new Set((dp?.classes ?? []).map((c) => c.page));
  for (const sp of dp?.spells ?? []) {
    if (!sp.ability || casting.some((r) => r.ability === sp.ability && (r.classPage !== null || r.title === sp.source))) continue;
    const fromClass = (dp?.classes ?? []).find((c) => c.title === sp.source && classPages.has(c.page));
    if (fromClass) continue;
    casting.push(castRow(null, sp.source, sp.ability));
  }
  // Feste Werte der Quelle (Zauberstab „Rettungswurf-SG 15“) gehen vor SG und Angriff der Figur.
  const castOf = (ability: AbilityKey | null, fixed?: { dc?: number; attack?: number }): SpellcastingRow | null => {
    const row = ability ? casting.find((r) => r.ability === ability) ?? castRow(null, '', ability) : casting[0] ?? null;
    if (!fixed || (fixed.dc === undefined && fixed.attack === undefined)) return row;
    const base = row ?? { classPage: null, title: '', ability: 'int' as AbilityKey, mod: '+0', attack: '', dc: '' };
    return { ...base, ...(fixed.dc !== undefined ? { dc: String(fixed.dc) } : {}), ...(fixed.attack !== undefined ? { attack: signed(fixed.attack) } : {}) };
  };

  // Zauber (aus dem Charakterbau, dann Rituale aus dem Zauberbuch und von Hand). Derselbe Zauber aus mehreren Quellen ist
  // eine Zeile: „immer vorbereitet“ gewinnt, jede eigene Nutzung bleibt wählbar.
  const spellRows: SpellRow[] = [];
  const seen = new Set<string>();
  type SpellSource = Omit<DerivedPlay['spells'][number], 'mode'> & { mode: SpellRow['mode'] };
  const isFixed = (x: SpellSource): boolean => x.dc !== undefined || x.attack !== undefined;
  const addSpell = (id: string, all: readonly SpellSource[]) => {
    if (seen.has(id)) return;
    seen.add(id);
    // Eigene Werte der Figur gehen vor den festen eines Zauberstabs; dessen SG steht an seiner Nutzung.
    // In zwei Klassen vorbereitet: es gilt die mit dem höheren Zauberbonus, die andere steht als Hinweis dabei.
    const power = (x: SpellSource): number => Number((castOf(x.ability)?.attack ?? '').replace('−', '-')) || 0;
    const sources = all.filter((x) => !isFixed(x) && x.ability);
    const main = sources.reduce<SpellSource | undefined>((best, x) => (best === undefined || power(x) > power(best) ? x : best), undefined) ?? all.find((x) => !isFixed(x)) ?? all[0]!;
    const others = sources.filter((x, i) => x.ability !== main.ability && sources.findIndex((y) => y.ability === x.ability) === i);
    const fixed = isFixed(main) ? main : undefined;
    const mode = all.some((x) => x.mode === 'always' && !isFixed(x)) ? 'always' : main.mode;
    const p = page(id);
    const info = p?.spell;
    if (!p) hints.push(`Zauber „${id}“ fehlt im freigegebenen Regelwerk.`);
    const cast = castOf(main.ability, fixed);
    // Zusatz zum Schaden („+ Zaubermodifikator“) bleibt der der Figur – feste SG ändern nur SG und Angriff.
    const own = fixed ? castOf(main.ability) : cast;
    const effMod = own ? mods[own.ability] : 0;
    const time = info?.castingTime ?? '';
    const useList: NonNullable<SpellRow['useList']> = [];
    for (const x of all) {
      const t = useOf(x.usesId);
      if (!t || useList.some((u) => u.tracker.path === t.path && u.cost === x.cast?.cost && u.grade === x.cast?.grade)) continue;
      const note = isFixed(x) && !fixed ? [x.dc !== undefined && info?.save ? `SG ${x.dc}` : '', x.attack !== undefined && info?.attack ? `Angriff ${signed(x.attack)}` : ''].filter(Boolean).join(', ') : '';
      const c = x.cast ?? {};
      const extra = [note, c.note ?? ''].filter(Boolean).join(', ');
      useList.push({ tracker: t, source: x.source, ...(extra ? { note: extra } : {}), ...(c.cost !== undefined ? { cost: c.cost } : {}), ...(c.grade ? { grade: c.grade } : {}) });
    }
    const atWill = all.find((x) => x.cast?.atWill)?.cast;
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
      source: [...new Set(all.map((x) => x.source))].join(', '),
      toHit: info?.attack && cast ? cast.attack : null,
      save: info?.save && cast ? `SG ${cast.dc} ${abilityShort(info.save)}` : null,
      effect: '',
      uses: useList[0]?.tracker ?? null,
    };
    if (useList.length > 1 || useList[0]?.note || useList[0]?.cost !== undefined || useList[0]?.grade) row.useList = useList;
    if (atWill) row.atWill = { ...(atWill.note ? { note: atWill.note } : {}), ...(atWill.grade ? { grade: atWill.grade } : {}) };
    // Ein Betrag auf Heilung gilt nicht für Zaubertricks (boostView) – dann steht er auch nicht als eingerechnet da.
    const mine = (main.boosts ?? []).flatMap((i) => (boosts[i] ? [boosts[i]!] : [])).filter((b) => info?.level !== 0 || b.to !== 'heal' || b.max);
    if (mine.length) row.bonuses = mine.map((b) => spellBonusLabel(b, amountOf(b)));
    if (others.length)
      row.otherSources = others.flatMap((x) => {
        const c = castOf(x.ability);
        if (!c) return [];
        const parts = [info?.save ? `SG ${c.dc}` : '', info?.attack ? `Angriff ${c.attack}` : '', `Bonus ${c.mod}`].filter(Boolean);
        return [`${x.source} (${abilityShort(c.ability)}): ${parts.join(', ')}`];
      });
    if (p?.aliases?.length) row.aliases = [...p.aliases];
    if (info?.concentrationTo !== undefined) row.concentrationTo = info.concentrationTo;
    if (row.toHit) row.roll = attackRoll(cast?.ability ?? null);
    if (info?.effect) {
      const { effect: eff, level: grade } = info;
      const effects = (list: readonly SpellBonus[]): Pick<SpellRow, 'effect' | 'views' | 'upcast'> => {
        const views: Record<number, SpellEffectView> = {};
        for (let g = grade; g <= (grade === 0 ? 0 : 9); g++) views[g] = boostView(spellEffectView(eff, grade, level, effMod, g), list.map((b) => ({ ...b, amount: amountOf(b) })), grade, g);
        const effect = views[grade]?.text ?? '';
        const upcast = Object.fromEntries(Object.entries(views).filter(([g]) => Number(g) > grade).map(([g, v]) => [g, v.text]));
        return { views, effect, ...(Object.values(upcast).some((t) => t !== effect) ? { upcast } : {}) };
      };
      Object.assign(row, effects(mine));
      // „2 plus Zauberplatzgrad“ gibt es nur mit Zauberplatz (SRD 5.2.1), nicht aus Ladungen oder eigener Nutzung.
      const bySlot = mine.filter((b) => b.perGrade);
      if (bySlot.length) {
        const rest = mine.filter((b) => !b.perGrade);
        row.noSlot = { ...effects(rest), ...(rest.length ? { bonuses: rest.map((b) => spellBonusLabel(b, amountOf(b))) } : {}), without: [...new Set(bySlot.map((b) => b.source))].join(', ') };
      }
    }
    // Zaubertricks verändern sich erst ab Stufe 5 – vorher gibt es nichts nachzulesen.
    if (info?.upcastNote && (info.level > 0 || level >= 5)) row.upcastNote = true;
    spellRows.push(row);
  };
  const bySpell = new Map<string, SpellSource[]>();
  for (const sp of dp?.spells ?? []) bySpell.set(sp.page, [...(bySpell.get(sp.page) ?? []), sp]);
  for (const [id, all] of bySpell) addSpell(id, all);
  for (const [path, entry] of Object.entries(e)) {
    const mt = /^spell\/(.+)$/.exec(path);
    if (!mt || (entry.v !== 'prepared' && entry.v !== 'known')) continue;
    // Boni, die für jede Quelle gelten (Jünger des Lebens), gelten auch hier; die einer bestimmten Klasse nicht.
    const info = page(mt[1]!)?.spell;
    const own = boosts.flatMap((b, i) => (info && !b.note && !b.sources && spellBonusFits(b, { page: mt[1]!, source: '' }, info) ? [i] : []));
    addSpell(mt[1]!, [{ page: mt[1]!, mode: 'own', ability: casting[0]?.ability ?? null, source: 'von Hand', ...(own.length ? { boosts: own } : {}) }]);
  }
  for (const r of dp?.bookRituals ?? []) addSpell(r.page, [{ ...r, mode: 'ritual' }]);
  spellRows.sort((a, b) => a.level - b.level || a.title.localeCompare(b.title, 'de'));

  // Plätze: Ableitung, eigene Höchstzahl geht vor.
  const slotMax = (g: SlotKey): number | null => {
    const v = e[PLAY.slotMax(g)]?.v;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
  };
  const slots = new Map<number, Tracker>();
  const slotExtra: Partial<Record<SlotKey, number>> = {};
  const extraOf = (g: SlotKey): number => {
    const n = used(PLAY.slotExtra(g));
    if (n > 0) slotExtra[g] = n;
    return n;
  };
  for (let g = 1 as SlotKey; typeof g === 'number' && g <= 9; g = (g + 1) as SlotKey) {
    const max = (slotMax(g) ?? dp?.slots.find((x) => x.grade === g)?.max ?? 0) + extraOf(g);
    if (max > 0 || used(PLAY.slot(g)) > 0) slots.set(g, tracker(PLAY.slot(g), `${g}. Grad`, max, used(PLAY.slot(g)), 'long'));
  }
  const pactD = dp?.slots.find((x) => x.grade === 'pact');
  const pactMax = (slotMax('pact') ?? pactD?.max ?? 0) + extraOf('pact');
  const pactLevel = pactD?.level ?? 0;
  const pact = pactMax > 0 ? tracker(PLAY.slot('pact'), pactLevel ? `Paktmagie (${pactLevel}. Grad)` : 'Paktmagie', pactMax, used(PLAY.slot('pact')), 'short') : null;
  const levelsSet = new Set<number>([...spellRows.map((r) => r.level), ...slots.keys()]);
  const spellLevels = [...levelsSet].sort((a, b) => a - b).map((lv) => ({ level: lv, spells: spellRows.filter((r) => r.level === lv), slots: lv === 0 ? null : slots.get(lv) ?? null }));
  const untrained = penalties.find((x) => x.on === 'strDex');
  const noCasting = untrained && spellRows.length ? [`${untrained.source} ohne Übung: so lassen sich keine Zauber wirken.`] : [];
  // Boni unter einer Bedingung (Intuitive Zauberei) rechnen nicht mit, sie stehen als Hinweis da.
  const sometimes = spellRows.length ? boosts.filter((b) => b.note).map((b) => `${spellBonusLabel(b, amountOf(b))} (${b.note})`) : [];
  const spellsModel: SpellsModel = { casting, levels: spellLevels, pact, pactLevel, hints: [...noCasting, ...sometimes, ...(dp?.hints.filter((h) => /Zauberplätze|Klassenkombination/.test(h)) ?? [])] };

  // Angriffe.
  const weaponProfs = dp ? new Set(dp.weaponProfs) : null;
  const masteries = new Set(dp?.masteries ?? []);
  // Waffenboni (Bogenschießen …) nur für Waffen – waffenlose und natürliche Angriffe sind keine Waffen (SRD 5.2.1).
  const weaponBonuses = dp?.weaponBonuses ?? [];
  const attacks: AttackRow[] = [];
  const extras: ResolvedExtra[] = (dp?.extraDamage ?? []).map((x) => ({ ...x, flat: x.by ? x.flat - x.amountRuled + modByAmount(x.by, mods, pb) : x.flat }));
  const styles = dp?.attackStyles ?? [];
  const floor = dp?.damageFloor;
  const inv = m.inventory;
  const invIds = new Set(inv.map((i) => i.id));
  const critFrom = dp?.critFrom !== undefined && dp.critFrom < 20 ? { critFrom: dp.critFrom } : {};
  const score = (k: AbilityKey): number | null => numberIn(m.abilities.find((a) => a.key === k)?.score?.text);
  const weapons = inv.filter((it) => (it.ref !== null || it.base !== undefined) && (it.container === null || !invIds.has(it.container)));
  const ordered = [...weapons.filter((w) => w.equipped), ...weapons.filter((w) => !w.equipped)];
  const itemOf = new Map((dp?.items ?? []).map((x) => [x.item, x]));
  // Magische Geschosse sind keine eigene Waffe: ihr Bonus steht als Hinweis an der Waffe, die sie verschießt.
  const ammoHints = (dp?.items ?? []).filter((x) => x.ammo && x.active && x.weapon).map((x) => `mit ${x.title}: +${x.weapon!.attack} Angriff, +${x.weapon!.damage} Schaden`);
  for (const it of ordered) {
    const di = itemOf.get(it.id);
    // Eigener Gegenstand mit Grundgegenstand: rechnet mit dessen Werten.
    const p = page(it.ref ?? di?.base ?? it.base ?? null);
    if (di?.ammo || (p && isAmmo(p.item?.category ?? '', p.id))) continue;
    if (it.ref === null && !p?.item?.weapon) continue;
    // Magische Waffe ohne eigene Werte (Waffe +1 …): Werte des Grundgegenstands, Name und Bonus des Exemplars.
    const basePage = !p?.item?.weapon && di?.base ? page(di.base) : undefined;
    const w = p?.item?.weapon ?? basePage?.item?.weapon;
    if (p && !w && di?.baseKind === 'weapon') {
      attacks.push({ itemId: it.id, page: p.id, name: di.title, kindLabel: 'Waffe', activation: 'action', range: '', toHit: null, save: null, damage: '', damageType: '', properties: [], mastery: null, masteryPage: null, proficient: true, hints: ['Grundwaffe wählen'] });
      continue;
    }
    if (p && !w) continue;
    if (!p) {
      attacks.push({ itemId: it.id, page: it.ref, name: it.name || it.ref || 'Waffe', kindLabel: 'Waffe', activation: 'action', range: '', toHit: null, save: null, damage: '', damageType: '', properties: [], mastery: null, masteryPage: null, proficient: true, hints: ['Seite fehlt im freigegebenen Regelwerk'] });
      continue;
    }
    if (!w) continue;
    const own = di?.traits ? { ...w, properties: [w.properties, di.traits.properties].filter(Boolean).join(', '), damage: di.traits.damage ? `${splitDamage(w.damage).dice} ${labelOf(DAMAGE_TYPES, di.traits.damage)}` : w.damage } : w;
    const row = weaponAttack(it, basePage ?? p, own, { mods, pb, profs: weaponProfs, masteries, bonuses: weaponBonuses, styles, extras, ...(floor ? { floor } : {}), ...(di?.weapon ? { magic: di.weapon } : {}) });
    const tr = weaponTraits(own.properties);
    // Schwere Waffe (SRD 5.2.1): Nachteil im Nahkampf unter Stärke 13, im Fernkampf unter Geschicklichkeit 13.
    const need: AbilityKey = w.ranged ? 'dex' : 'str';
    const has = score(need);
    const heavy = tr.heavy && has !== null && has < 13 ? [`schwere Waffe (${ABILITIES.find((a) => a.key === need)!.label} unter 13)`] : [];
    attacks.push({
      ...row,
      ...(basePage ? { page: p.id } : {}),
      name: di?.title || row.name,
      hints: tr.ammunition ? [...row.hints, ...ammoHints] : row.hints,
      roll: attackRoll(row.ability ?? null, heavy),
      ...critFrom,
    });
  }
  mergeAttacks(attacks);
  // Waffenloser Angriff (jede Figur).
  {
    const mine = styles.filter((s) => s.unarmed);
    const ab = bestAbility(['str', ...mine.flatMap((s) => s.abilities)], mods);
    const mod = mods[ab];
    const die = mine.reduce((best, s) => (s.dice && diceMean(s.dice) > diceMean(best) ? s.dice : best), '');
    const plus = extraFor(extras, { kind: 'unarmed', ability: ab, page: null, item: null });
    const flat = mod + plus.flat + (die ? 0 : 1);
    const damage = [die, ...plus.dice].filter(Boolean).join('+');
    const unarmed = page(UNARMED_PAGE);
    const strike: AttackRow = { itemId: null, page: unarmed ? UNARMED_PAGE : null, name: unarmed?.title ?? 'Waffenloser Angriff', kindLabel: 'Waffenlos', activation: 'action', range: '1,5 m', toHit: signed(mod + pb), save: null, damage: damage ? withMod(damage, flat) : String(Math.max(0, flat)), damageType: [labelOf(DAMAGE_TYPES, 'bludgeoning'), ...plus.types].join(' + '), properties: [], mastery: null, masteryPage: null, proficient: true, hints: plus.hints, ability: ab, roll: attackRoll(ab), ...critFrom };
    attacks.push(strike);
    // „Waffenloser Bonusangriff“ (Mönch): derselbe Schlag als Bonusaktion – eine Zeile mit Wurf und Schaden.
    for (const a of dp?.actions ?? []) {
      if (a.unarmed && !a.usesId) attacks.push({ ...strike, page: a.page, name: a.title, activation: a.activation, hints: a.text ? [...strike.hints, a.text] : strike.hints });
    }
  }
  // Zusätzlicher Schaden unter einer Bedingung („einmal pro Zug …“): eine eigene Zeile zum Würfeln, kein Angriff.
  for (const x of extras) {
    if ((!x.note && x.on !== 'feature') || x.dice === '') continue;
    attacks.push({ itemId: x.item ?? null, page: x.page, name: x.label, kindLabel: x.on === 'feature' ? 'Schaden' : 'Zusätzlicher Schaden', activation: 'action', range: '', toHit: null, save: null, damage: withMod(x.dice, x.flat), damageType: x.type, properties: [], mastery: null, masteryPage: null, proficient: true, hints: x.note ? [x.note] : [], rider: true });
  }
  for (const n of dp?.naturalAttacks ?? []) {
    const ab: AbilityKey = n.ability === 'best' ? (mods.dex > mods.str ? 'dex' : 'str') : n.ability;
    const { dice, type } = splitDamage(n.damage);
    attacks.push({ itemId: null, page: null, name: n.name, kindLabel: 'Natürlich', activation: 'action', range: n.range || '1,5 m', toHit: signed(mods[ab] + pb), save: null, damage: dice ? withMod(dice, mods[ab]) : '', damageType: type, properties: [], mastery: null, masteryPage: null, proficient: true, hints: n.source && n.source !== n.name ? [n.source] : [], ability: ab, roll: attackRoll(ab) });
  }
  for (const r of spellRows) {
    if (r.level !== 0 || (!r.toHit && !r.save)) continue;
    const v = r.views?.[0];
    const shots = v?.shots;
    attacks.push({ itemId: null, page: r.page, name: r.title, kindLabel: 'Zaubertrick', activation: r.activation, range: r.range, toHit: r.toHit, save: r.save, damage: v?.dice ?? '', damageType: v?.type ?? '', properties: [], mastery: null, masteryPage: null, proficient: true, hints: [...(shots ? [`${shots.label}, je ein Angriffswurf`] : []), ...(r.bonuses ?? [])], ...(r.roll ? { roll: r.roll } : {}), ...(shots ? { shots: shots.count } : {}) });
  }

  // Werte der Merkmale: SG mit den Werten des Bogens nachgerechnet (eigene gehen vor).
  const valuesOf = (pageId: string, block: string | null | undefined): FeatureValue[] =>
    (dp?.values ?? []).filter((v) => v.page === pageId && (block === undefined || v.block === null || block === null || v.block === block)).map((v) => featureValue(v, mods, pb));

  // Aktionen: aus Merkmalen, Zauber mit Bonusaktion/Reaktion, Nutzungen ohne Aktion, dann die Grundaktionen.
  const actions: ActionRow[] = [];
  const usedIds = new Set<string>();
  for (const a of dp?.actions ?? []) {
    if (a.unarmed && !a.usesId) continue; // steht bei den Angriffen
    if (a.usesId) usedIds.add(a.usesId);
    const row: ActionRow = { page: a.page, title: a.title, activation: a.activation, source: page(a.source)?.title ?? a.source, uses: useOf(a.usesId) };
    if (a.heal) row.heal = healModel(a.heal, mods, a.classLevel ?? level);
    if (a.gain) row.heal = gainModel(a.gain, mods, pb);
    if (a.option) {
      row.option = true;
      if (a.usesId) row.cost = a.cost ?? 1;
    }
    if (a.text) row.text = a.text;
    if (a.consume) {
      const it = inv.find((x) => x.id === a.consume);
      // Aufgebraucht: kein Knopf mehr (der Gegenstand bleibt im Inventar stehen).
      if (!it || it.qty <= 0) continue;
      row.consume = { id: it.id, qty: it.qty };
      row.text = `noch ${formatQty(it.qty)}`;
    }
    const vals = valuesOf(a.page, a.block);
    if (vals.length) row.values = vals;
    actions.push(row);
  }
  for (const r of spellRows) {
    if (r.mode === 'ritual' || (r.activation !== 'bonus' && r.activation !== 'reaction')) continue;
    actions.push({ page: r.page, title: r.title, activation: r.activation, source: r.source, uses: r.uses });
  }
  // Zurückholen, Umwandeln, Auffüllen: Zähler über ihre Schlüssel.
  const resources: ResourceRow[] = [];
  (dp?.resources ?? []).forEach((r, i) => {
    const key = `r${i}:${r.page}:${r.kind}`;
    const missing = (what: string) => hints.push(`${r.title}: ${what} fehlt – Zähler selbst anlegen.`);
    if (r.kind === 'refill' || r.kind === 'initiative') {
      const target = useOf(r.target);
      if (!target) return missing('Zähler der Nutzung');
      if (r.kind === 'initiative') {
        resources.push({ kind: 'initiative', key, page: r.page, title: r.title, target, refillTo: r.refillTo === 'all' ? target.max : r.refillTo });
        return;
      }
      const row: ResourceRow = { kind: 'refill', key, page: r.page, title: r.title, target, amount: r.amount, pool: r.pool ? useOf(r.pool) : null, cost: r.cost ?? 0 };
      if (r.slotMin) row.slotMin = r.slotMin;
      if (r.pact) row.pact = true;
      if (r.pool && !row.pool) missing('Vorrat');
      // Eigene Nutzung als Preis („einmal je Langer Rast 5 Punkte zurück“): eine Zeile mit ihrem Kästchen und dem Knopf.
      if (r.pool && row.pool && uses.get(r.pool)?.source === r.page && !usedIds.has(r.pool)) {
        row.own = true;
        usedIds.add(r.pool);
      }
      resources.push(row);
    } else if (r.kind === 'recover') {
      const budget = r.budget === 'all' ? (r.pact ? pactMax : 9 * 9) : r.budget === 'halfMax' ? Math.ceil((r.pact ? pactMax : 0) / 2) : r.budget;
      const row: ResourceRow = { kind: 'recover', key, page: r.page, title: r.title, budget, maxLevel: r.maxLevel, uses: useOf(r.usesId), pool: r.pool ? useOf(r.pool) : null, cost: r.cost ?? 0 };
      // Der Zähler steht an der Zeile „Plätze zurückholen“, nicht noch einmal als eigene Zeile.
      if (r.usesId && row.uses) usedIds.add(r.usesId);
      if (r.pact) row.pact = true;
      if (r.rest) row.rest = r.rest;
      resources.push(row);
    } else {
      const pool = useOf(r.pool);
      if (!pool) missing('Vorrat');
      resources.push({ kind: 'convert', key, page: r.page, title: r.title, pool, table: r.table.map((x) => ({ ...x })), classLevel: r.classLevel });
    }
  });
  const spellUses = new Set(spellRows.flatMap((r) => (r.useList ? r.useList.map((u) => u.tracker.path) : r.uses ? [r.uses.path] : [])));
  for (const [id, t] of uses) {
    if (usedIds.has(id) || spellUses.has(t.path)) continue;
    const row: ActionRow = { page: t.source, title: t.label, activation: 'other', source: page(t.source)?.title ?? '', uses: plainTracker(t) };
    const vals = valuesOf(t.source, t.block);
    if (vals.length) row.values = vals;
    actions.push(row);
  }
  for (const b of BASIC_ACTIONS) actions.push({ page: page(b.page) ? b.page : null, title: b.label, activation: b.activation, source: '', uses: null });

  // Inventar.
  const inventory = inventoryModel(inv, page, m, hints, itemOf, dp?.attuneMax);

  // Merkmale mit ihren Kästchen.
  const features: FeatureCard[] = (dp?.features ?? []).map((f) => {
    const card: FeatureCard = { ...f, uses: [...uses.values()].filter((t) => t.source === f.page && (t.block === null || t.block === f.block)).map(plainTracker) };
    const vals = valuesOf(f.page, f.block);
    if (vals.length) card.values = vals;
    return card;
  });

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
    const meters = speedZero.length ? 0 : Math.max(0, x.meters - conditions.speedPenalty);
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
    ...(idleTrackers.length ? { idleTrackers } : {}),
    ...(penalties.length ? { penalties: penalties.map((x) => ({ ...x })) } : {}),
    ...(m.attackAdv ? { attackAdv: m.attackAdv.map((x) => ({ ...x })) } : {}),
    concentration: concentrationOf(e, spellRows, page),
    stable: e[`st/${STATE.stable}`]?.v === true,
    restGains: (dp?.restGains ?? []).map((g) => ({ ...g })),
    resources,
    slotExtra,
    hints: [...new Set(hints)],
  };
}

// ---------------------------------------------------------------- Bausteine der Rechnung

const UNARMED_PAGE = 'srd521-rules-unarmed-strike';

const liveNum = (e: CharEntries, path: string): number => {
  const v = e[path]?.v;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
};

/**
 * Gleiche Waffen (zweimal „Dolch“ aus Klasse und Hintergrund) mit denselben Werten als eine Zeile; eine nicht angelegte
 * geht in der angelegten auf (die steht zuerst). Im Inventar bleiben sie getrennt.
 */
function mergeAttacks(rows: AttackRow[]): void {
  const seen = new Set<string>();
  const keyOf = (r: AttackRow): string => JSON.stringify({ ...r, itemId: null, hints: r.hints.filter((h) => h !== 'nicht angelegt') });
  const kept = rows.filter((r) => {
    const k = keyOf(r);
    return seen.has(k) ? false : seen.add(k) !== undefined;
  });
  rows.splice(0, rows.length, ...kept);
}

/** Wurfart mit dem Stand des Bogens (Zustände, Rüstung) – siehe rollMode in domain/sheet. */
export const playRollMode = (play: Pick<SheetPlay, 'conditions' | 'penalties'>, roll: Omit<RollModeInput, 'active' | 'penalties'>): RollMode =>
  rollMode({ ...roll, active: play.conditions.active, penalties: play.penalties ?? [] });

function tracker(path: string, label: string, max: number, usedRaw: number, rest: RestKind | null, shortRegain?: number, regain?: string): Tracker {
  const t: Tracker = { path, label, max: Math.max(0, max), used: max > 0 ? Math.min(usedRaw, max) : usedRaw, rest };
  if (shortRegain && rest === 'long') t.shortRegain = shortRegain;
  if (rest && regain && !isAllRegain(regain)) t.regain = regain;
  return t;
}

const plainTracker = (t: Tracker): Tracker => {
  const out: Tracker = { path: t.path, label: t.label, max: t.max, used: t.used, rest: t.rest };
  if (t.shortRegain) out.shortRegain = t.shortRegain;
  if (t.regain) out.regain = t.regain;
  if (t.owner) out.owner = t.owner;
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
/**
 * Wert eines Merkmals für den Bogen. Spalte: wie in der Tabelle („Schadensbonus“ „+2“). SG: 8 + Mod + ÜB mit den Werten
 * des Bogens („Rettungswurf-SG“ „14 (Wei-RW)“, kurz „SG 14 Wei“). Rein.
 */
export function featureValue(v: FeatureValueSpec, mods: Record<AbilityKey, number>, pb: number): FeatureValue {
  if (v.kind === 'column') return { label: v.label, text: v.text, short: `${v.label} ${v.text}` };
  const dc = 8 + mods[v.ability] + pb;
  const save = v.save ? abilityShort(v.save) : '';
  return { label: v.label, text: `${dc}${save ? ` (${save}-RW)` : ''}`, short: `SG ${dc}${save ? ` ${save}` : ''}` };
}

export function activationOf(castingTime: string): Activation {
  const t = castingTime.trim().toLowerCase();
  if (t.startsWith('bonusaktion')) return 'bonus';
  if (t.startsWith('reaktion')) return 'reaction';
  if (t.startsWith('aktion') || t.startsWith('1 aktion')) return 'action';
  return t === '' ? 'action' : 'other';
}

/** „1W8 Hieb“ → Würfel „1W8“ und Art „Hieb“; „1 Stich“ → „1“; „2W10+4W6 Wucht + Kälte“ bleibt eine Summe. */
export function splitDamage(text: string): { dice: string; type: string } {
  const m = /^\s*(\d+\s*[Ww]\s*\d+(?:\s*[+\-−]\s*\d+(?:\s*[Ww]\s*\d+)?)*|\d+)\s*(.*)$/.exec(text);
  if (!m) return { dice: '', type: text.trim() };
  return { dice: m[1]!.replace(/\s+/g, '').replaceAll('w', 'W'), type: m[2]!.trim() };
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

/**
 * Summe der Waffenboni für einen Angriff mit einer Fern- oder Nahkampfwaffe (Wurfwaffen sind Nahkampfwaffen)
 * und je Quelle ein Hinweis („Bogenschießen +2 Angriff“).
 */
export function weaponBonusFor(bonuses: readonly WeaponBonus[], kind: 'ranged' | 'melee'): { attack: number; damage: number; hints: string[] } {
  let attack = 0;
  let damage = 0;
  const hints: string[] = [];
  for (const b of bonuses) {
    if (b.weapons !== 'all' && b.weapons !== kind) continue;
    if (b.to === 'attack') attack += b.amount;
    else damage += b.amount;
    hints.push(`${b.source} ${b.amount >= 0 ? '+' : '−'}${Math.abs(b.amount)} ${b.to === 'attack' ? 'Angriff' : 'Schaden'}`);
  }
  return { attack, damage, hints };
}

/** Angriffszeile einer Waffe (Regeln siehe sheetPlay). `profs` null = Bogen von Hand: Übung unbekannt, gilt als geübt. */
export function weaponAttack(
  it: InventoryItem,
  p: RulesPage,
  w: WeaponInfo,
  c: { mods: Record<AbilityKey, number>; pb: number; profs: ReadonlySet<string> | null; masteries: ReadonlySet<string>; bonuses?: readonly WeaponBonus[]; /** Bonus dieser Waffe selbst (Waffe +1 …). */ magic?: { attack: number; damage: number }; /** Andere Attribute und Würfel, zusätzlicher Schaden, Mindestwurf beim Schaden. */ styles?: readonly AttackStyle[]; extras?: readonly ResolvedExtra[]; floor?: { min: number; source: string } },
): AttackRow {
  const tr = weaponTraits(w.properties);
  const ranged = w.ranged;
  const styles = (c.styles ?? []).filter((s) => (s.weapons === 'monk' ? !ranged && (w.category === 'simple' || (w.category === 'martial' && tr.light)) : s.weapons.includes(p.id)));
  const base: AbilityKey[] = tr.finesse ? (ranged ? ['dex', 'str'] : ['str', 'dex']) : [ranged ? 'dex' : 'str'];
  const ability = bestAbility([...base, ...styles.flatMap((s) => s.abilities)], c.mods);
  const mod = c.mods[ability];
  const proficient = c.profs === null || c.profs.has(w.category) || c.profs.has(p.id);
  const printed = splitDamage(w.damage);
  const bigger = (d: string): string => styles.reduce((best, s) => (s.dice && diceMean(s.dice) > diceMean(best) ? s.dice : best), d);
  const dice = printed.dice === '' ? '' : bigger(printed.dice);
  const extra = extraFor(c.extras ?? [], { kind: ranged ? 'ranged' : 'melee', ability, page: p.id, item: it.id });
  const type = [printed.type, ...extra.types].filter(Boolean).join(' + ');
  /** Würfel der Waffe, dann die festen Zusatzwürfel, dann alle Boni. */
  const damageOf = (d: string): string => withMod([d, ...extra.dice].join('+'), mod + bonus.damage + extra.flat);
  const hints: string[] = [];
  if (!proficient) hints.push('nicht geübt');
  if (!it.equipped) hints.push('nicht angelegt');
  const others = weaponBonusFor(c.bonuses ?? [], ranged ? 'ranged' : 'melee');
  const magic = c.magic ?? { attack: 0, damage: 0 };
  const plus = (n: number): string => signed(n);
  const magicHint =
    magic.attack === magic.damage ? (magic.attack === 0 ? [] : [`magisch ${plus(magic.attack)}`]) : [...(magic.attack ? [`magisch ${plus(magic.attack)} Angriff`] : []), ...(magic.damage ? [`magisch ${plus(magic.damage)} Schaden`] : [])];
  const bonus = { attack: others.attack + magic.attack, damage: others.damage + magic.damage, hints: [...others.hints, ...magicHint] };
  // Zweihändig gilt derselbe Schadensbonus wie einhändig (magische Waffe, Kampfstil …).
  const big = tr.versatile ? bigger(tr.versatile) : null;
  const floored = c.floor && !ranged ? ` (${c.floor.source}: Würfel zählen mindestens ${c.floor.min})` : '';
  if (big && (big !== dice || floored)) hints.push(`zweihändig ${damageOf(big)}${floored}`);
  if (tr.twoHanded && c.floor && floored) hints.push(`${c.floor.source}: Würfel zählen mindestens ${c.floor.min}`);
  const fmt = (r: { normal: number; long: number }) => `${String(r.normal).replace('.', ',')}/${String(r.long).replace('.', ',')} m`;
  const melee = tr.reach ? '3 m' : '1,5 m';
  const range = ranged ? (tr.range ? fmt(tr.range) : '') : tr.thrown && tr.range ? `${melee} · Wurf ${fmt(tr.range)}` : melee;
  const mastery = c.masteries.has(p.id) && w.mastery ? w.mastery : null;
  hints.push(...bonus.hints, ...extra.hints);
  return {
    itemId: it.id,
    page: p.id,
    name: it.name.trim() || p.title,
    kindLabel: ranged ? 'Fernkampfwaffe' : 'Nahkampfwaffe',
    activation: 'action',
    range,
    toHit: signed(mod + (proficient ? c.pb : 0) + bonus.attack),
    save: null,
    damage: dice ? damageOf(dice) : '',
    damageType: type,
    properties: tr.list,
    mastery,
    masteryPage: mastery ? w.masteryPage ?? null : null,
    proficient,
    hints,
    ability,
    ...(c.floor && !ranged && tr.twoHanded ? { dieMin: c.floor.min } : {}),
  };
}

/** Zusätzlicher Schaden, fester Betrag schon mit den Werten des Bogens. */
export type ResolvedExtra = Omit<ExtraDamage, 'by'>;

/** Höhe nach Attribut, (halbem) Übungsbonus mit den Werten des Bogens. */
const modByAmount = (by: CheckBy, mods: Record<AbilityKey, number>, pb: number): number => ('ability' in by ? mods[by.ability] : 'halfPb' in by ? (by.up ? Math.ceil(pb / 2) : Math.floor(pb / 2)) : pb);

/** Das Attribut mit dem höchsten Modifikator; bei Gleichstand das erste. */
const bestAbility = (list: readonly AbilityKey[], mods: Record<AbilityKey, number>): AbilityKey => list.reduce((best, k) => (mods[k] > mods[best] ? k : best), list[0] ?? 'str');

/** Mittelwert einer Würfelangabe („1W8“ → 4,5) – zum Vergleich zweier Würfel; '' = 0. */
function diceMean(dice: string): number {
  const d = parseDice(dice);
  return d ? d.bonus + d.dice.reduce((n, x) => n + (x.count * (x.sides + 1)) / 2, 0) : 0;
}

/** Was an zusätzlichem Schaden zu einem Angriff gehört: feste Würfel und Beträge, Bedingtes als Hinweis. */
function extraFor(extras: readonly ResolvedExtra[], at: { kind: 'melee' | 'ranged' | 'unarmed'; ability: AbilityKey; page: string | null; item: string | null }): { dice: string[]; types: string[]; flat: number; hints: string[] } {
  const out: { dice: string[]; types: string[]; flat: number; hints: string[] } = { dice: [], types: [], flat: 0, hints: [] };
  for (const x of extras) {
    const fits =
      x.on === 'item' ? x.item === at.item : x.on === 'strength' ? at.ability === 'str' : x.on === 'meleeUnarmed' ? at.kind !== 'ranged' : x.on === 'weapon' ? at.kind !== 'unarmed' : x.on === at.kind;
    if (!fits || (x.weapons && !(at.page && x.weapons.includes(at.page)))) continue;
    const amount = x.dice ? withMod(x.dice, x.flat) : signed(x.flat);
    if (x.note) {
      // Würfel unter einer Bedingung haben ihre eigene Zeile.
      if (!x.dice && x.flat !== 0) out.hints.push(`${amount} Schaden ${x.note}`);
      continue;
    }
    if (!x.dice && x.flat === 0) continue;
    if (x.dice) out.dice.push(x.dice);
    if (x.dice && x.type) out.types.push(x.type);
    out.flat += x.flat;
    out.hints.push(`${x.label} ${x.dice ? `+${amount}` : amount}${x.type ? ` ${x.type}` : ' Schaden'}`);
  }
  return out;
}

/** Bonus auf Zauber kurz: „Verstärkte Zaubertricks +4“, „Intuitive Zauberei: Zauber-SG +1“. */
export function spellBonusLabel(b: Pick<SpellBonus, 'to' | 'perGrade' | 'max' | 'source'>, amount: number): string {
  const what = b.to === 'dc' ? ': Zauber-SG' : b.to === 'attack' ? ': Zauberangriff' : '';
  if (b.max) return `${b.source}: Heilwürfel zählen ihr Höchstes`;
  return `${b.source}${what} ${signed(amount)}${b.perGrade ? ' + Grad' : ''}`;
}

/** Höchstes Ergebnis einer Würfelangabe („2W8+6“ → „22“); nicht lesbar = unverändert. */
export function maxDice(dice: string): string {
  const d = parseDice(dice);
  return d ? String(d.bonus + d.dice.reduce((n, x) => n + x.count * x.sides, 0)) : dice;
}

/**
 * Boni in die Wirkung eines Zaubers rechnen (`amount` schon mit den Werten des Bogens). Heilung: nur mit Platz gewirkt,
 * auf Wunsch + Grad. Schaden: zu einem Schadenswurf; bei mehreren Strahlen eines Zaubertricks zu jedem, bei mehreren
 * Geschossen eines Zaubers mit Grad einmal (eigener Teil).
 */
export function boostView(view: SpellEffectView, boosts: readonly SpellBonus[], spellLevel: number, castLevel: number): SpellEffectView {
  if (!boosts.length || view.dice === '') return view;
  let dice = view.dice;
  const more = [...view.more];
  for (const b of boosts) {
    const n = b.amount + (b.perGrade ? castLevel : 0);
    if (b.to === 'heal') {
      if (spellLevel > 0 && n !== 0) dice = addFlat(dice, n);
    } else if (n !== 0) {
      if (view.shots && spellLevel > 0) more.push({ dice: String(n), type: view.type, note: `einmal: ${b.source}` });
      else dice = addFlat(dice, n);
    }
  }
  if (boosts.some((b) => b.to === 'heal' && b.max)) dice = maxDice(dice);
  const out: SpellEffectView = { ...view, dice, more };
  out.text = effectLine(out);
  return out;
}

/** Eine Wirkung in einer Zeile. */
function effectLine(v: SpellEffectView): string {
  const main = v.type === 'Heilung' ? `Heilung ${v.dice}` : v.type ? `${v.dice} ${v.type}` : v.dice;
  return [main, ...(v.shots ? [v.shots.label] : []), ...v.more.map((x) => `dazu ${[x.dice, x.type].filter(Boolean).join(' ')}`)].join(' · ');
}

const formatQty = (n: number): string => String(n).replace('.', ',');

/** Wirkung eines Zaubers auf einem Grad, fertig zum Zeigen und Würfeln. */
export interface SpellEffectView {
  /** Alles in einer Zeile („2W6 Feuer · 3 Strahlen“, „Heilung 2W8+3“). */
  text: string;
  /** Würfel eines Strahls bzw. des ganzen ersten Teils („2W10+4W6“); '' = keine. */
  dice: string;
  /** „Feuer“, „Wucht + Kälte“, „Heilung“, „temporäre TP“. */
  type: string;
  /** Mehrere Strahlen/Geschosse: `dice` gilt für jeden einzeln. */
  shots?: { count: number; label: string };
  /** Weitere Würfe zu anderer Zeit oder unter anderer Bedingung („2W4 Säure – am Ende des nächsten Zugs“). */
  more: { dice: string; type: string; note: string }[];
}

/** Würfel um `n` Würfel derselben Art erhöhen („4W6+2“ → „5W6+2“); ein fester Betrag wächst um `n`. */
function growDice(dice: string, n: number): string {
  if (n <= 0) return dice;
  const m = /^(\d+)(W\d+.*)?$/.exec(dice);
  return m ? `${Number(m[1]) + n}${m[2] ?? ''}` : dice;
}

/** Fester Betrag dazu („2W4+4“ und 5 → „2W4+9“, „70“ und 10 → „80“). */
function addFlat(dice: string, n: number): string {
  if (n === 0) return dice;
  if (/^\d+$/.test(dice)) return String(Number(dice) + n);
  const m = /^(.*W\d+)([+−-]\d+)?$/.exec(dice);
  return m ? withMod(m[1]!, Number((m[2] ?? '0').replace('−', '-')) + n) : withMod(dice, n);
}

/**
 * Wirkung eines Zaubers („2W10 Feuer“, „Heilung 2W8+3“); Zaubertricks wachsen auf Stufe 5, 11, 17, Zauber mit Würfeln je
 * Grad wachsen mit dem gewirkten Grad (`castLevel`, fehlt = Grad des Zaubers).
 */
export function spellEffectView(eff: SpellEffect, spellLevel: number, charLevel: number, mod: number, castLevel: number = spellLevel): SpellEffectView {
  const tier = (charLevel >= 5 ? 1 : 0) + (charLevel >= 11 ? 1 : 0) + (charLevel >= 17 ? 1 : 0);
  // „über dem N.“ zählt ab N; nie unter dem Grad des Zaubers (dessen Würfel stehen schon in der Grundwirkung).
  const over = (from: number | undefined): number => (spellLevel > 0 ? Math.max(0, Math.min(9, castLevel) - Math.max(spellLevel, from ?? spellLevel)) : 0);
  const partOf = (x: { dice: string; slotStep?: number; slotFrom?: number; addMod?: boolean }): string => {
    const d = growDice(x.dice, over(x.slotFrom) * (x.slotStep ?? 0));
    return x.addMod ? withMod(d, mod) : d;
  };
  const typeOf = (d: DamageType | undefined): string => (d ? labelOf(DAMAGE_TYPES, d) : '');
  const base = spellLevel === 0 ? (eff.tiers ? eff.tiers[tier] ?? '' : growDice(eff.dice, tier * (eff.cantripStep ?? 0))) : addFlat(eff.dice, over(undefined) * (eff.slotBonus ?? 0));
  const more = (eff.also ?? []).flatMap((x) => (x.note !== undefined ? [{ dice: partOf(x), type: typeOf(x.damage), note: x.note }] : []));
  if (base === '') return { text: '', dice: '', type: '', more };
  const same = (eff.also ?? []).filter((x) => x.note === undefined);
  const dice = [partOf({ ...eff, dice: base }), ...same.map(partOf)].join('+');
  const type = eff.kind === 'heal' ? 'Heilung' : eff.kind === 'temp' ? 'temporäre TP' : eff.label ?? [typeOf(eff.damage), ...same.map((x) => typeOf(x.damage))].filter(Boolean).join(' + ');
  const out: SpellEffectView = { text: '', dice, type, more };
  if (eff.shots) {
    const n = eff.shots.count + (eff.shots.cantrip && spellLevel === 0 ? tier : 0) + over(undefined) * (eff.shots.slot ?? 0);
    if (n > 1) {
      out.shots = { count: n, label: `${n} ${eff.shots.word === 'ray' ? 'Strahlen' : 'Geschosse'}` };
    }
  }
  out.text = effectLine(out);
  return out;
}

/** Dieselbe Wirkung als eine Zeile. */
export function spellEffectText(eff: SpellEffect, spellLevel: number, charLevel: number, mod: number, castLevel: number = spellLevel): string {
  return spellEffectView(eff, spellLevel, charLevel, mod, castLevel).text;
}

/** Traglast je Stärkepunkt in kg nach Größe (SRD 5.2.1 „Traglast“). */
export const CARRY_PER_STR: Record<SizeKey, number> = { tiny: 3.75, small: 7.5, medium: 7.5, large: 15, huge: 30, gargantuan: 60 };

/** Größe aus dem gezeigten Text („Mittelgroß“, „Klein“); unbekannt = Mittelgroß. */
export function sizeOf(text: string | undefined): SizeKey {
  const t = (text ?? '').trim().toLowerCase();
  return SIZES.find((s) => t.startsWith(s.label.toLowerCase()))?.key ?? 'medium';
}

const CONTAINER_WORDS = /(rucksack|beutel|truhe|kiste|köcher|sack|fass|korb|tasche|behälter|futteral|kasten)/i;

function inventoryModel(inv: readonly InventoryItem[], page: (id: string | null) => RulesPage | undefined, m: SheetModel, hints: string[], items: ReadonlyMap<string, PlayItem> = new Map(), attuneMax: number = ATTUNE_MAX): InventoryModel {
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
  // Eigenes Gewicht, sonst das der Seite, sonst das des Grundgegenstands (Rüstung +1 wiegt wie ihre Grundrüstung).
  const each = (it: InventoryItem): number | null => it.weight ?? page(it.ref)?.item?.weight ?? page(items.get(it.id)?.base ?? it.base ?? null)?.item?.weight ?? null;
  const fixed = (it: InventoryItem): boolean => page(it.ref)?.item?.fixedWeight === true;
  const total = (it: InventoryItem, depth = 0): number => {
    const own = (each(it) ?? 0) * Math.max(0, it.qty);
    if (depth > 20 || fixed(it)) return own;
    return own + (kids.get(it.id) ?? []).reduce((n, k) => n + total(k, depth + 1), 0);
  };
  const rows: InventoryRow[] = inv.map((it) => {
    const p = page(it.ref);
    const di = items.get(it.id);
    // Magische Rüstung ohne eigene Werte zeigt die RK ihres Grundgegenstands.
    const info = p?.item;
    const basePage = page(di?.base ?? (it.ref === null ? it.base ?? null : null));
    const baseInfo = !info?.armor ? basePage?.item : undefined;
    const ownKind = !info ? itemBaseKindOf(basePage) : null;
    const row: InventoryRow = {
      item: it,
      name: di?.title || it.name.trim() || p?.title || '',
      page: p ? p.id : it.ref,
      kindLabel: info ? ITEM_KIND_LABELS[info.kind === 'armor' && info.armor?.type === 'shield' ? 'shield' : info.kind] : ownKind ? ITEM_KIND_LABELS[ownKind] : '',
      weight: each(it),
      totalWeight: round2(total(it)),
      cost: it.cost.trim() || info?.cost || '',
      needsAttunement: info?.attunement === true,
      container: container.get(it.id) ?? null,
      isContainer: kids.has(it.id) || fixed(it) || (it.box ?? (CONTAINER_WORDS.test(it.name) || CONTAINER_WORDS.test(p?.title ?? ''))),
      armorText: armorText(info?.armor ?? baseInfo?.armor),
    };
    if (fixed(it)) row.fixedWeight = true;
    if (di) row.effect = { active: di.active, ...(di.double ? { double: true as const } : {}), summary: di.summary, hint: di.hint, base: di.assumed ? null : di.base, ...(di.assumed && di.base ? { assumedBase: di.base } : {}), baseKind: di.baseKind, choices: di.choices };
    return row;
  });
  const carried = round2(rows.filter((r) => r.container === null).reduce((n, r) => n + r.totalWeight, 0));
  const str = numberIn(m.abilities.find((a) => a.key === 'str')?.score?.text);
  const capacity = str !== null ? round2(str * CARRY_PER_STR[sizeOf(m.singles.size?.text)]) : null;
  const attuned = inv.filter((i) => i.attuned).length;
  const own: string[] = [];
  if (attuned > attuneMax) own.push(`Eingestimmt auf ${attuned} Gegenstände – höchstens ${attuneMax}.`);
  if (capacity !== null && carried > capacity) own.push(`Getragen ${formatKg(carried)} – mehr als die Traglast von ${formatKg(capacity)}.`);
  for (const r of rows) if (r.item.attuned && !r.needsAttunement && r.page && page(r.page)?.item) own.push(`${r.item.name || 'Gegenstand'}: braucht keine Einstimmung.`);
  hints.push(...own);
  return { rows, carried, capacity, attuned, attuneMax, hints: own };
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

// ---------------------------------------------------------------- Konzentration

const CONC_PATH = `st/${STATE.concentration}`;
const OWN_CONC = /^own:(.+)$/;
const NO_SLOT_LABEL = /^ohne zauberplatz/i;

/** Hält eine Wirkungsdauer länger als eine Stunde („bis zu 8 Stunden“, „1 Tag“)? Unbekanntes zählt als länger. */
function outlastsHour(duration: string): boolean {
  if (/\b(?:runden?|minuten?|rounds?|minutes?)\b/i.test(duration)) return false;
  const h = /(\d+)\s*(?:stunden?|hours?)/i.exec(duration);
  return h ? Number(h[1]) > 1 : true;
}

function concentrationOf(e: CharEntries, rows: readonly SpellRow[], page: (id: string | null) => RulesPage | undefined): ConcentrationState | null {
  const id = e[CONC_PATH]?.v;
  if (typeof id !== 'string' || id === '') return null;
  const ownId = OWN_CONC.exec(id)?.[1] ?? null;
  if (ownId !== null) {
    const part = (k: string): string => {
      const v = e[`own/${ownId}/${k}`]?.v;
      return typeof v === 'string' ? v : '';
    };
    const duration = part('dur');
    return { id, title: part('name') || 'Eigener Zauber', page: null, ownId, duration, long: outlastsHour(duration) };
  }
  const row = rows.find((r) => r.page === id);
  const p = page(id);
  const duration = row?.duration ?? p?.spell?.duration ?? '';
  return { id, title: row?.title ?? p?.title ?? 'Zauber', page: id, ownId: null, duration, long: outlastsHour(duration) };
}

/** Braucht dieser Zauber auf diesem Grad Konzentration? */
export function spellConcentrates(r: Pick<SpellRow, 'concentration' | 'concentrationTo'>, level: number): boolean {
  return r.concentration && (r.concentrationTo === undefined || level <= r.concentrationTo);
}

/** Sich auf einen Zauber konzentrieren (ersetzt eine frühere Konzentration). */
export function concentrateChanges(spell: { page: string; ownId: string | null }): CharChanges {
  return { [CONC_PATH]: spell.ownId !== null ? `own:${spell.ownId}` : spell.page };
}

/** Konzentration beenden (jederzeit, ohne Aktion). */
export function endConcentrationChanges(): CharChanges {
  return { [CONC_PATH]: null };
}

/** SG des Konstitutionsrettungswurfs bei Schaden (SRD 5.2.1 „Konzentration“): 10 oder der halbe Schaden, höchstens 30. */
export function concentrationDc(damage: number): number {
  return Math.min(30, Math.max(10, Math.floor(damage / 2)));
}

/** Zustände, in denen die Figur kampfunfähig ist (SRD 5.2.1). */
const INCAPACITATING: readonly ConditionKey[] = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/**
 * Änderungen, die die Konzentration beenden, um ihr Ende ergänzen: 0 TP oder ein Zustand, der kampfunfähig macht. Für die
 * eine Stelle, an der der Bogen speichert – alles Übrige bleibt unverändert.
 */
export function withConcentrationEnd(changes: CharChanges, play: Pick<SheetPlay, 'concentration'>, hp: HpState | null): CharChanges {
  if (!play.concentration || CONC_PATH in changes) return changes;
  const next = hp ? changes[P.value(hp.field.id)] : undefined;
  const cur = typeof next === 'object' && next !== null && !Array.isArray(next) ? next['cur'] : undefined;
  const down = typeof cur === 'number' && cur <= 0;
  const out = INCAPACITATING.some((k) => changes[PLAY.condition(k)] === true);
  return down || out ? { ...changes, ...endConcentrationChanges() } : changes;
}

/**
 * „Rückgängig“ (Wirken, verlorene Konzentration): stellt es eine Konzentration wieder her, obwohl die Figur inzwischen bei
 * 0 TP oder kampfunfähig ist, bleibt die Konzentration weg – der Rest wird zurückgenommen. `now` = Stand beim Antippen.
 */
export function undoWithoutConcentration(undo: CharChanges, now: { hp: HpState | null; conditions: Pick<SheetPlay['conditions'], 'active'> }): CharChanges {
  if ((undo[CONC_PATH] ?? null) === null) return undo;
  const down = now.hp !== null && now.hp.set && now.hp.cur <= 0;
  if (!down && !INCAPACITATING.some((k) => now.conditions.active.includes(k))) return undo;
  return { ...undo, ...endConcentrationChanges() };
}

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

/** Übrige Anzahl eines Zählers eintragen (Vorrat über 20, z. B. Handauflegen): verbraucht = max − übrig, 0 … max. */
export function trackerLeftChanges(t: Pick<Tracker, 'path' | 'max'>, left: number): CharChanges {
  if (!Number.isFinite(left)) return {};
  return trackerChanges(t, Math.min(t.max, Math.max(0, t.max - Math.floor(left))));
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
  /** Gewürfelter Rückgewinn je Pfad (rollRegains). */
  regained?: Readonly<Record<string, number>>;
  /** Heldische Inspiration ist schon an (dann ändert eine Rast daran nichts). */
  inspired?: boolean;
}

/** Quellen, die nach dieser Rast Heldische Inspiration geben (die Lange Rast zählt auch für „nach Kurzer Rast“). */
export function restInspiration(play: Pick<SheetPlay, 'restGains'>, rest: RestKind): string[] {
  return [...new Set((play.restGains ?? []).filter((g) => g.what === 'inspiration' && (g.rest === 'short' || rest === 'long')).map((g) => g.source))];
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
  if (!input.inspired && restInspiration(play, 'short').length) out[`st/${STATE.inspiration}`] = true;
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
    if (t.rest === 'short') Object.assign(out, trackerChanges(t, t.used - regainOf(t, input.regained)));
    else if (t.rest === 'long' && t.shortRegain) Object.assign(out, trackerChanges(t, Math.max(0, t.used - t.shortRegain)));
  }
  // Die Kurze Rast dauert eine Stunde: was höchstens so lange hält, ist danach vorbei.
  if (play.concentration && !play.concentration.long) Object.assign(out, endConcentrationChanges());
  return out;
}

/**
 * Lange Rast nach SRD 5.2.1 („Lange Rast“): alle TP zurück, eine verringerte Höchstzahl wieder normal (negative
 * Anpassung endet), **alle** verbrauchten Trefferwürfel zurück, temporäre TP weg, Todesrettungswürfe und „stabil“ weg,
 * alle Plätze und Nutzungen zurück (auch solche, die keine Regel mehr nennt), Erschöpfung −1; Heldische Inspiration, wenn
 * ein Merkmal sie nach der Rast gibt (Einfallsreich). Ladungen mit eigenem Rückgewinn („1W6+1“) bekommen nur so viele
 * zurück, wie in `regained` steht (rollRegains; ohne Angabe der Durchschnitt), Ladungen ohne Rückgewinn keine – auch bei
 * Gegenständen, die gerade nicht angelegt sind.
 */
export function longRestChanges(input: { hp: HpState | null; play: SheetPlay; entries: CharEntries; regained?: Readonly<Record<string, number>> }): CharChanges {
  const { hp, entries: e } = input;
  const out: CharChanges = {};
  const live = (path: string): boolean => e[path] !== undefined && e[path]!.v !== null;
  const reduced = hp && hp.set && hp.maxMod !== undefined && hp.maxMod < 0 ? hp.maxMod : 0;
  if (hp && reduced < 0) {
    const max = hp.max - reduced;
    Object.assign(out, hpSetChanges(hp, { max, cur: max }));
    out[`st/${STATE.hpMaxMod}`] = null;
  } else if (hp && hp.set && hp.cur < hp.max) Object.assign(out, hpSetChanges(hp, { cur: hp.max }));
  for (const k of [STATE.tempHp, STATE.deathOk, STATE.deathFail, STATE.stable, STATE.concentration]) if (live(`st/${k}`)) out[`st/${k}`] = null;
  const special = new Map([...input.play.trackers, ...(input.play.idleTrackers ?? [])].filter((t) => t.rest === null || t.regain).map((t) => [t.path, t]));
  for (const path of Object.keys(e)) {
    if (!/^(use|slot|hd)\//.test(path) || !live(path)) continue;
    const t = special.get(path);
    if (!t) out[path] = null;
    else if (t.rest !== null && t.used > 0) {
      const back = regainOf(t, input.regained);
      if (back > 0) Object.assign(out, trackerChanges(t, t.used - back));
    }
  }
  const ex = liveNum(e, PLAY.exhaustion);
  if (ex > 0) out[PLAY.exhaustion] = ex - 1 > 0 ? ex - 1 : null;
  // Heldische Inspiration aus einem Merkmal (Einfallsreich): nur einschalten, nie ausschalten.
  if (e[`st/${STATE.inspiration}`]?.v !== true && restInspiration(input.play, 'long').length) out[`st/${STATE.inspiration}`] = true;
  return out;
}

const isAllRegain = (regain: string): boolean => /^(?:alle|all|alles)$/i.test(regain.trim());

/** Wie viele ein Zähler mit einer Rast zurückbekommt: alles, das Gewürfelte bzw. sonst der Durchschnitt. */
function regainOf(t: Tracker, regained?: Readonly<Record<string, number>>): number {
  if (!t.regain) return t.used;
  const given = regained?.[t.path];
  const expr = parseDice(t.regain);
  const n = given ?? (expr ? Math.floor(expr.dice.reduce((s, d) => s + (d.count * (d.sides + 1)) / 2, expr.bonus)) : t.used);
  return Math.min(t.used, Math.max(0, Math.floor(n)));
}

/** Ein Zähler, dessen Rückgewinn bei der Rast gewürfelt wird. */
export interface RegainRoll {
  path: string;
  /** „Zauberstab der Magischen Geschosse“ bzw. Name des Zählers. */
  label: string;
  /** „1W6+1“. */
  regain: string;
  /** Verbrauchte vor der Rast. */
  used: number;
  /** Gewürfeltes Ergebnis (kann über `used` liegen – zurück kommt nie mehr als verbraucht ist). */
  amount: number;
  /** „W6+1: 4 + 1 = 5“. */
  text: string;
}

/**
 * Rückgewinn der Ladungen für eine Rast würfeln (einmal beim Öffnen des Rastfensters): je Zähler mit Verbrauch und
 * eigenem Rückgewinn. Die Ergebnisse gehen als `regained` (Pfad → Zahl, änderbar) an longRestChanges bzw. shortRestChanges.
 */
export function rollRegains(play: Pick<SheetPlay, 'trackers' | 'idleTrackers'>, rest: RestKind, rand: () => number): RegainRoll[] {
  return [...play.trackers, ...(play.idleTrackers ?? [])].flatMap((t) => {
    if (t.used <= 0 || !t.regain || (t.rest !== rest && !(rest === 'long' && t.rest === 'short'))) return [];
    const expr = parseDice(t.regain);
    if (!expr) return [];
    const r = rollDice(expr, rand);
    return [{ path: t.path, label: t.owner ?? t.label, regain: t.regain, used: t.used, amount: Math.max(0, r.total), text: r.text }];
  });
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
  // In einen Behälter gelegt ist nichts mehr angelegt.
  if (out[PLAY.itemContainer(id)]) out[P.item(id, 'eq')] = null;
  if (change.weight !== undefined) out[PLAY.itemWeight(id)] = change.weight !== null && Number.isFinite(change.weight) && change.weight >= 0 ? Math.round(change.weight * 1000) / 1000 : null;
  if (change.cost !== undefined) out[PLAY.itemCost(id)] = change.cost.trim() === '' ? null : change.cost.trim();
  if (change.attuned !== undefined) out[PLAY.itemAttuned(id)] = change.attuned ? true : null;
  return out;
}

/** Grundgegenstand einer magischen Waffe/Rüstung setzen (Seite); null = wieder offen. */
export function itemBaseChanges(id: string, page: string | null): CharChanges {
  return { [P.item(id, 'base')]: page && page !== '' ? page : null };
}

/**
 * Eigenen Gegenstand als Waffe, Rüstung oder Schild zählen lassen: Grundgegenstand (Seite; null = zählt als nichts) und
 * Bonus 0–3. Beides auf den vorhandenen Pfaden `inv/<id>/base` und `inv/<id>/o-bonus`; der Name bleibt.
 */
export function ownItemChanges(id: string, change: { base?: string | null; bonus?: number }): CharChanges {
  const out: CharChanges = change.base !== undefined ? itemBaseChanges(id, change.base) : {};
  if (change.bonus !== undefined || change.base === null) {
    const n = change.base === null ? 0 : Math.min(3, Math.max(0, Math.floor(change.bonus ?? 0)));
    out[P.itemPick(id, BONUS_PICK)] = n > 0 ? [`plus${n}`] : null;
  }
  return out;
}

/** Seiten, die als Grundgegenstand passen: Waffen, Körperrüstungen bzw. Schilde des Regelwerks (siehe itemBaseOptions). */
export function itemBaseCandidates(rules: RulesLookup | null, kind: ItemBaseKind, category = ''): { id: string; title: string; fits: boolean }[] {
  return itemBaseOptions(rules, kind, category);
}

/** Wann Nutzungen zurückkommen, kurz: „Kurze Rast“, „Lange Rast“, „Lange Rast · 1 nach Kurzer Rast“; nie = ''. */
export function restText(t: Pick<Tracker, 'rest' | 'shortRegain' | 'regain'>): string {
  if (t.rest !== null && t.regain) return `${t.rest === 'short' ? 'Kurze' : 'Lange'} Rast · ${t.regain} zurück`;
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

/** Würfeln mit `rand` (0 ≤ x < 1); `dieMin`: jeder Würfel zählt mindestens so viel (AttackRow.dieMin). Rein. */
export function rollDice(expr: DiceExpr, rand: () => number, dieMin = 1): RollResult {
  const rolls: number[] = [];
  for (const d of expr.dice) for (let i = 0; i < d.count; i++) rolls.push(Math.max(Math.min(dieMin, d.sides), 1 + Math.floor(rand() * d.sides)));
  const sum = rolls.reduce((a, b) => a + b, 0);
  const total = sum + expr.bonus;
  const name = expr.dice.map((d) => `${d.count === 1 ? '' : d.count}W${d.sides}`).join('+');
  const bonus = expr.bonus === 0 ? '' : expr.bonus > 0 ? `+${expr.bonus}` : `−${-expr.bonus}`;
  const parts = rolls.length ? rolls.join(' + ') : '';
  const calc = expr.bonus === 0 ? (rolls.length > 1 ? `${parts} = ${total}` : `${total}`) : `${parts || 0} ${expr.bonus > 0 ? '+' : '−'} ${Math.abs(expr.bonus)} = ${total}`;
  return { rolls, total, text: `${name}${bonus}: ${calc}` };
}

/** Zwei W20 (Würfel `i`), der höhere bzw. niedrigere zählt („W20+5 (Vorteil): 7 | 14 → 14 + 5 = 19“); er steht vorn in `rolls`. */
function rollTwo(expr: DiceExpr, i: number, way: 'advantage' | 'disadvantage', rand: () => number): RollResult {
  const a = 1 + Math.floor(rand() * 20);
  const b = 1 + Math.floor(rand() * 20);
  const keep = way === 'advantage' ? Math.max(a, b) : Math.min(a, b);
  const rest = rollDice({ dice: expr.dice.map((d, k) => (k === i ? { ...d, count: d.count - 1 } : d)).filter((d) => d.count > 0), bonus: expr.bonus }, rand);
  const total = keep + rest.total;
  const name = expr.dice.map((d) => `${d.count === 1 ? '' : d.count}W${d.sides}`).join('+');
  const bonus = expr.bonus === 0 ? '' : expr.bonus > 0 ? `+${expr.bonus}` : `−${-expr.bonus}`;
  const others = rest.rolls.length ? ` + ${rest.rolls.join(' + ')}` : '';
  const calc = expr.bonus === 0 && !others ? `${total}` : `${keep}${others}${expr.bonus === 0 ? '' : ` ${expr.bonus > 0 ? '+' : '−'} ${Math.abs(expr.bonus)}`} = ${total}`;
  return { rolls: [keep, ...rest.rolls], total, text: `${name}${bonus} (${way === 'advantage' ? 'Vorteil' : 'Nachteil'}): ${a} | ${b} → ${calc}` };
}

export interface D20Roll extends RollResult {
  /** Der W20, der zählt (ohne Boni); null = kein W20 im Wurf oder automatisch gescheitert. */
  d20: number | null;
  way: RollWay;
  /** Angriff: kritischer Treffer (W20 ab `critFrom`). */
  crit: boolean;
  /** Angriff: natürliche 1 – daneben. */
  miss: boolean;
}

/**
 * Einen W20 werfen, wie rollMode es sagt: Vorteil der höhere, Nachteil der niedrigere von zweien, 'fail' ohne Wurf.
 * `crit`/`miss` lesen den nackten W20 und gelten nur für Angriffe (`critFrom`, Vorgabe 20). Rein.
 */
export function rollD20(expr: DiceExpr, way: RollWay, rand: () => number, critFrom = 20): D20Roll {
  if (way === 'fail') return { rolls: [], total: 0, text: 'scheitert automatisch', d20: null, way, crit: false, miss: false };
  const i = expr.dice.findIndex((d) => d.sides === 20 && d.count >= 1);
  if (i < 0) return { ...rollDice(expr, rand), d20: null, way: 'normal', crit: false, miss: false };
  if (way === 'normal') {
    const r = rollDice(expr, rand);
    const d20 = r.rolls[expr.dice.slice(0, i).reduce((n, d) => n + d.count, 0)]!;
    return { ...r, d20, way, crit: d20 >= critFrom, miss: d20 === 1 };
  }
  const r = rollTwo(expr, i, way, rand);
  const d20 = r.rolls[0]!;
  return { ...r, d20, way, crit: d20 >= critFrom, miss: d20 === 1 };
}

/** Schaden eines kritischen Treffers (SRD 5.2.1): alle Würfel doppelt, Boni einfach – „1W8+3“ → „2W8+3“, „2W6+1W4+2“ → „4W6+2W4+2“. */
export const critDamage = (damage: string): string => damage.replace(/(\d*)\s*([WwDd])\s*(\d+)/g, (_, n: string, _w: string, sides: string) => `${2 * (n === '' ? 1 : Number(n))}W${sides}`);

// ---------------------------------------------------------------- Heilen über eine Aktion

/** Heilwirkung mit den Werten des Bogens: Bonus „+ Klassenstufe“ bzw. Attributsmod. wird zur Zahl. */
export function healModel(h: HealSpec, mods: Record<AbilityKey, number>, classLevel: number): HealModel {
  switch (h.mode) {
    case 'roll': {
      const b = h.bonus;
      const bonus = b === undefined ? 0 : typeof b === 'number' ? b : 'classLevel' in b ? Math.max(0, classLevel) : mods[b.ability];
      return { mode: 'roll', dice: h.dice, bonus, formula: withMod(h.dice, bonus), cost: h.cost ?? 1 };
    }
    case 'points':
      return { mode: 'points', cure: h.cure ? { conditions: [...h.cure.conditions], cost: h.cure.cost } : null };
    case 'dice': {
      const p = h.perUse;
      return { mode: 'dice', sides: h.sides, perUse: p === undefined ? null : typeof p === 'number' ? p : Math.max(1, mods[p.ability]) };
    }
  }
}

/**
 * Temporäre TP bzw. Heilung aus 'tempHp'/'healFrom' mit den Werten des Bogens: Attributsmodifikatoren und Übungsbonus
 * kommen zu den festen Summanden. Ohne Würfel ist die Formel die Zahl selbst (mindestens `min`).
 */
export function gainModel(g: GainResolved, mods: Record<AbilityKey, number>, pb: number): HealModel {
  const bonus = g.flat + g.abilities.reduce((n, a) => n + mods[a], 0) + g.pb * pb;
  if (g.hitDie) return { mode: 'hitDie', bonus, min: g.min };
  const formula = g.dice ? withMod(g.dice, bonus) : String(Math.max(g.min, bonus));
  if (g.temp) return { mode: 'temp', dice: g.dice, bonus, formula, cost: g.cost, min: g.min };
  return { mode: 'roll', dice: g.dice, bonus, formula, cost: g.cost, ...(g.min ? { min: g.min } : {}), ...(g.half ? { half: true as const } : {}) };
}

/** Beschriftung des Knopfes am Bogen. */
export function healButtonLabel(heal: HealModel): string {
  return heal.mode === 'temp' ? 'Temporäre TP …' : heal.mode === 'hitDie' ? 'Trefferwürfel …' : 'Heilen …';
}

/** Feste Menge ohne Würfel (nur Summanden); null = es wird gewürfelt bzw. die Menge frei gewählt. */
export function healFixed(heal: HealModel): number | null {
  if ((heal.mode === 'roll' || heal.mode === 'temp') && heal.dice === '') return Math.max(heal.min ?? 0, heal.bonus);
  return null;
}

type HpNow = { cur: number; max: number } | null;

/** So viele TP darf die Wirkung der eigenen Figur noch geben („höchstens bis zur Hälfte“); null = ohne Grenze. */
export const healRoom = (heal: HealModel, hp: HpNow): number | null => (heal.mode === 'roll' && heal.half && hp ? Math.max(0, Math.floor(hp.max / 2) - hp.cur) : null);

/** Vorschlag im Feld „Ergebnis“ ohne Würfel: die feste Menge, für die eigene Figur auf healRoom begrenzt. */
export function healFixedFor(heal: HealModel, hp: HpNow): number | null {
  const fixed = healFixed(heal);
  return fixed === null ? null : Math.min(fixed, healRoom(heal, hp) ?? fixed);
}

/** Satz zur Grenze: was sie für die eigene Figur heißt bzw. dass die eingetragene Menge darüber liegt; '' = ohne Grenze. */
export function healHalfText(heal: HealModel, hp: HpNow, amount: number): string {
  const room = healRoom(heal, hp);
  if (room === null || !hp) return '';
  const half = Math.floor(hp.max / 2);
  if (amount > room) return `Diese Wirkung heilt höchstens bis zur Hälfte der Höchst-TP (${half}) – auf dich wären es ${room}.`;
  return room === 0 ? `Heilt höchstens bis zur Hälfte der Höchst-TP (${half}) – so viel hast du schon.` : `Heilt höchstens bis zur Hälfte der Höchst-TP (${half}); auf mehrere Ziele aufteilbar.`;
}

/** Gewürfeltes Ergebnis mit der Untergrenze der Wirkung („mindestens 1“). */
export function healResult(heal: HealModel, total: number, hp: HpNow = null): number {
  const min = heal.mode === 'roll' || heal.mode === 'temp' || heal.mode === 'hitDie' ? heal.min ?? 0 : 0;
  const n = Math.max(min, total);
  return Math.min(n, healRoom(heal, hp) ?? n);
}

/** Übrig im Vorrat (ohne Zähler: unbegrenzt). */
const leftOf = (uses: Pick<Tracker, 'max' | 'used'> | null): number => (uses ? Math.max(0, uses.max - uses.used) : Infinity);

/**
 * Vorschlag für die Menge im Heilfenster: TP-Vorrat bis zum Höchsten (höchstens der Rest, bei vollen TP 0), Würfel-Vorrat so viele wie
 * je Einsatz erlaubt (höchstens der Rest, mindestens 1), gewürfelte Heilung 1.
 */
export function healDefaultCount(heal: HealModel, uses: Pick<Tracker, 'max' | 'used'> | null, hp: { cur: number; max: number } | null): number {
  const left = leftOf(uses);
  if (heal.mode === 'points') {
    // Volle TP (oder keine bekannt): 0 – sonst verbraucht „Anwenden“ ungefragt den ganzen Vorrat.
    const missing = hp ? Math.max(0, hp.max - hp.cur) : 0;
    return Math.max(0, Math.min(left, missing));
  }
  if (heal.mode === 'dice') {
    const n = Math.min(left, heal.perUse ?? 1);
    return Number.isFinite(n) ? Math.max(1, n) : 1;
  }
  return 1;
}

/**
 * Was ein Einsatz verbraucht und was gewürfelt wird. `count` = gewählte Menge (TP bzw. Würfel); `cure` = Zustand
 * entfernen (nur TP-Vorrat, kostet dessen Punkte zusätzlich). Nie gesperrt: zu viel gibt nur Hinweise.
 */
export function healPlan(heal: HealModel, uses: Pick<Tracker, 'max' | 'used'> | null, count: number, cure = false, die?: number): { spend: number; expr: string | null; hints: string[] } {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const hints: string[] = [];
  let spend: number;
  let expr: string | null = null;
  if (heal.mode === 'roll' || heal.mode === 'temp') {
    spend = heal.cost;
    expr = heal.dice ? heal.formula : null;
  } else if (heal.mode === 'hitDie') {
    // Ein Trefferwürfel der gewählten Klasse (`uses` = ihr Zähler, `die` = seine Seiten).
    spend = 1;
    expr = die ? withMod(`1W${die}`, heal.bonus) : null;
    if (!uses) hints.push('Keine Trefferwürfel bekannt – Ergebnis selbst eintragen.');
  } else if (heal.mode === 'points') {
    spend = n + (cure && heal.cure ? heal.cure.cost : 0);
  } else {
    spend = n;
    expr = n > 0 ? `${n}W${heal.sides}` : null;
    if (heal.perUse !== null && n > heal.perUse) hints.push(`Je Einsatz höchstens ${heal.perUse} Würfel – ${n} gewählt.`);
  }
  const left = leftOf(uses);
  if (spend > left) hints.push(`Vorrat reicht nicht – ${spend - left} über.`);
  return { spend, expr, hints };
}

export interface HealActionInput {
  hp: HpState | null;
  death: DeathState;
  /** Zähler des Vorrats bzw. der Nutzungen; null = keiner. */
  uses: Pick<Tracker, 'path' | 'used'> | null;
  /** Was verbraucht wird (healPlan). */
  spend: number;
  /** Geheilte TP (Wurf bzw. gewählte Menge). */
  amount: number;
  /** 'self' heilt die eigene Figur; 'other' verbraucht nur (die Heilung trifft jemand anderen). */
  target: 'self' | 'other';
  /** Zustand, der entfernt wird (nur bei 'self' gespeichert). */
  cure?: ConditionKey | null;
  /** Temporäre TP statt Heilung: der höhere Wert gilt (nie addiert, nie gesenkt), die TP bleiben. */
  temp?: boolean;
  /** Trank: ein Stück weniger im Inventar (ActionRow.consume). */
  consume?: { id: string; qty: number } | null;
}

/**
 * Eine Heil-Aktion anwenden: immer den Vorrat verbrauchen; nur „auf mich“ heilt die eigenen TP (bis zum Höchsten, wer
 * von 0 TP aufsteht, verliert die Todesrettungswürfe) und entfernt den Zustand. „Anderes Ziel“ ändert die eigenen TP nie.
 */
export function healActionChanges(input: HealActionInput): CharChanges {
  const out: CharChanges = {};
  if (input.uses && input.spend > 0) Object.assign(out, trackerChanges(input.uses, input.uses.used + input.spend));
  if (input.consume) out[P.item(input.consume.id, 'qty')] = Math.max(0, input.consume.qty - 1);
  if (input.target !== 'self') return out;
  const amount = Math.max(0, Math.floor(Number.isFinite(input.amount) ? input.amount : 0));
  if (input.temp) return Object.assign(out, tempHpGainChanges(input.hp?.temp ?? 0, amount));
  if (input.hp && amount > 0) Object.assign(out, healChanges(input.hp, amount, input.death));
  if (input.cure) Object.assign(out, conditionChanges(input.cure, false));
  return out;
}

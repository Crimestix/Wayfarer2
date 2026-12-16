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
import { abilityMethodOf, B, parseBuildPath, BASE_SOURCE, BUILTIN_CHOICES, buildView, classLevels, instanceTag, equipItemId, equipItemPrefix, POINT_BUY_BUDGET, POINT_BUY_COST, STANDARD_ARRAY, type AbilityMethod, type BuildView, type EquipPick } from './build';
import { isCharPath, P, viewOf, type CharEntries, type Json } from './charDoc';
import { formatNumber } from './formula';
import { cellOf as levelCell, cellLinks, type Levels } from './levels';
import {
  ABILITY_CAP,
  ABILITY_KEYS,
  ARMOR_TRAINING,
  DAMAGE_TYPES,
  isHeadVariant,
  LANGUAGES,
  SENSES,
  SIZES,
  SKILL_KEYS,
  SPEED_MODES,
  TOOLS,
  WEAPON_CATEGORIES,
  type AbilityKey,
  type Activation,
  type Choice,
  type ConditionKey,
  type ChoiceFrom,
  type DamageType,
  type Effect,
  type RestKind,
  type UsesCount,
  type EquipItem,
  type EquipOption,
  type ProfKind,
  type RuleBlock,
  type RuleVariant,
  type SenseKey,
  type SkillKey,
  type SpeedMode,
} from './ruleBlocks';
import type { RulesLookup, RulesPage } from './rulesPackage';
import { normalize } from './search';
import { ABILITIES, findField, SKILLS, type CharChanges } from './sheet';
import { derivePlay, type DerivedPlay, type SaveNote } from './sheetPlay';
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
  /** Wie viele noch fehlen (0 = beantwortet). „!“ auf der Karte, wenn > 0 und nicht optional. */
  missing: number;
  /** Klasse, in deren Stufen die Wahl zählt (Klasse, Unterklasse und dort Gewährtes); null außerhalb von Klassen. */
  classPage: string | null;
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
  hp: { max: number; hitDice: string; perLevel: { level: number; amount: number; rolled: boolean }[] };
  proficiencies: { saves: AbilityKey[]; skills: SkillKey[]; expertise: SkillKey[]; armor: string[]; weapons: string[]; tools: string[]; languages: string[] };
  speed: Partial<Record<SpeedMode, number>>;
  senses: { sense: SenseKey; meters: number }[];
  resist: { damage: DamageType; immune: boolean }[];
  /** `always`: immer vorbereitet aus einer Wirkung bzw. Verweis-Spalte (nicht gewählt); `usesId`: eigene Nutzung;
   * `path`: Pfad der Wahl, wenn gewählt (für „schon bekannt“ ohne sich selbst, domain/duplicates). */
  spells: { page: string; mode: 'prepared' | 'known'; ability: AbilityKey | null; source: string; always?: true; usesId?: string; path?: string }[];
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
  /** Übungen und Expertise mit Herkunft (je Kennung alle Quellen) – für Doppelwahlen (domain/duplicates). */
  granted: GrantIndex;
}


/** Was die Wirkungen fürs Spielen beitragen (Wirkungen 'uses', 'action', 'saveNote', 'attack', 'extraAttack', Verteidigung). */
/** Wonach eine Anzahl an Nutzungen geht, wenn der Bogen sie mit eigenen Werten nachrechnen kann (Attribut, ÜB). */
export type UseCountBy = { ability: AbilityKey } | { pb: true };

export interface DerivedExtras {
  /** Begrenzte Nutzungen, Anzahl schon gerechnet. `source` = Seite der Fähigkeit (Pfad `use/<source>/<id>`). */
  uses: { source: string; block: string | null; id: string; label: string; max: number; rest: RestKind; shortRegain?: number; by?: UseCountBy }[];
  /** `source` = Seite der Quelle (Klasse, Spezies …), `page` = Seite der Fähigkeit. */
  actions: { source: string; page: string; title: string; activation: Activation; usesId?: string }[];
  saveNotes: SaveNote[];
  /** `source` = Titel der Fähigkeit. */
  attacks: { source: string; name: string; ability: AbilityKey | 'best'; damage: string; range: string }[];
  attacksPerAction: number;
  /** Verteidigung mit Herkunft (Titel der Fähigkeit). */
  defenses: { kind: 'resistance' | 'immunity' | 'vulnerability' | 'condition'; key: DamageType | ConditionKey; source: string }[];
}

// ---------------------------------------------------------------- Kleinigkeiten

/** Modifikator eines Attributswerts (5E). */
export const abilityMod = (score: number): number => Math.floor((score - 10) / 2);

const labelOf = (list: readonly { key: string; label: string }[], key: string): string => list.find((x) => x.key === key)?.label ?? key;
const abilityLabel = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;
const skillLabel = (k: string): string => SKILLS.find((s) => s.key === k)?.name ?? k;
const meters = (m: number): string => `${formatNumber(m)} m`;
const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'de');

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
}

interface ProfSource {
  title: string;
  /** Pfad der Wahl, aus der die Übung kommt (für „schon geübt“ ohne sich selbst). */
  path?: string;
}

interface Pending extends Omit<ChoiceState, 'options' | 'missing' | 'classPage'> {
  ctx: Ctx;
}

type FeatureRule = Extract<RuleBlock, { variant: 'feature' }>;

class Acc {
  profs: Record<ProfKind, Map<string, ProfSource[]>> = { skill: new Map(), save: new Map(), armor: new Map(), weapon: new Map(), tool: new Map(), language: new Map() };
  expertise = new Map<string, ProfSource[]>();
  bonus: Record<AbilityKey, { source: string; title: string; amount: number }[]> = { str: [], dex: [], con: [], int: [], wis: [], cha: [] };
  cap: Partial<Record<AbilityKey, number>> = {};
  acBase: { base: number; abilities: AbilityKey[]; shield: boolean }[] = [];
  acBonus: { amount: number; armored: boolean }[] = [];
  speedSet = new Map<SpeedMode, number>();
  speedAdd = new Map<SpeedMode, number>();
  senses = new Map<SenseKey, number>();
  resist = new Map<DamageType, boolean>();
  spells: Derived['spells'] = [];
  masteries: string[] = [];
  /** TP je Charakterstufe (Spezies, Talente …). */
  hpPerLevel = 0;
  /** TP je Klassenstufe, schon ausgerechnet (Merkmale von Klasse und Unterklasse, z. B. Drakonische Widerstandskraft). */
  hpFromClass = 0;
  features: GrantedFeature[] = [];
  upcoming: GrantedFeature[] = [];
  pending: Pending[] = [];
  hints: string[] = [];
  /** Gewährte Talente: Seite → wie oft. */
  feats = new Map<string, number>();
  uses = new Map<string, { source: string; block: string | null; label: string; count: UsesCount; rest: RestKind; shortRegain?: number; at: number; tables: (string | null)[]; classLevel: number }>();
  actions: DerivedExtras['actions'] = [];
  saveNotes: SaveNote[] = [];
  attacks: DerivedExtras['attacks'] = [];
  attacksPerAction = 1;
  defenses: DerivedExtras['defenses'] = [];

  prof(what: ProfKind, id: string, src: ProfSource): void {
    this.profs[what].set(id, [...(this.profs[what].get(id) ?? []), src]);
  }
}

const MAX_DEPTH = 8;

/** Kennung der Wahl „Zauberbuch“ (Magier): ihre Zauber stehen im Buch, nicht unter den Zaubern der Figur. */
export const SPELLBOOK_CHOICE = 'spellbook';

class Deriver {
  readonly acc = new Acc();
  readonly view: BuildView;
  readonly charLevel: number;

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

  missingPage(id: string, what: string): void {
    this.acc.hints.push(`${what} „${id}“ fehlt im freigegebenen Regelwerk.`);
  }

  spellcastingOf(classPage: string | null | undefined): AbilityKey | null {
    return classPage ? headOf(this.rules.page(classPage), 'class')?.spellcasting ?? null : null;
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
        a.bonus[eff.ability].push({ source: ctx.source, title: card.title, amount: eff.amount });
        if (eff.max !== undefined) a.cap[eff.ability] = Math.max(a.cap[eff.ability] ?? ABILITY_CAP, eff.max);
        return;
      case 'acBase':
        a.acBase.push({ base: eff.base, abilities: eff.abilities, shield: eff.shield });
        return;
      case 'acBonus':
        a.acBonus.push({ amount: eff.amount, armored: eff.armored === true });
        return;
      case 'speed':
        if (eff.op === 'set') a.speedSet.set(eff.mode, Math.max(a.speedSet.get(eff.mode) ?? 0, eff.meters));
        else a.speedAdd.set(eff.mode, (a.speedAdd.get(eff.mode) ?? 0) + eff.meters);
        return;
      case 'sense':
        a.senses.set(eff.sense, Math.max(a.senses.get(eff.sense) ?? 0, eff.meters));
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
        const sp: Derived['spells'][number] = { page: eff.spell, mode: eff.mode, ability: eff.ability ?? this.spellcastingOf(ctx.param ?? ctx.classPage), source: ctx.source };
        if (eff.mode === 'prepared') sp.always = true;
        if (eff.uses) sp.usesId = eff.uses;
        a.spells.push(sp);
        return;
      }
      case 'uses': {
        const old = a.uses.get(eff.id);
        if (old && old.at > at) return;
        const u = { source: old?.source ?? card.page, block: old ? old.block : card.block, label: eff.label?.trim() || old?.label || card.title, count: eff.count, rest: eff.rest, at, tables: [card.page, ctx.source, ctx.classPage], classLevel: ctx.level };
        a.uses.set(eff.id, eff.shortRegain ? { ...u, shortRegain: eff.shortRegain } : u);
        return;
      }
      case 'action': {
        const act: DerivedExtras['actions'][number] = { source: ctx.source, page: card.page, title: card.title, activation: eff.activation };
        if (eff.uses) act.usesId = eff.uses;
        a.actions.push(act);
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
      case 'hpPerLevel': {
        // Aus Klasse oder Unterklasse zählt die Klassenstufe (ctx.level), sonst die Charakterstufe (Schritt 6).
        const head = headRule(this.rules.page(ctx.source));
        const perClass = ctx.classPage !== null && (head?.rule.variant === 'class' || head?.rule.variant === 'subclass');
        if (perClass) a.hpFromClass += eff.amount * ctx.level;
        else a.hpPerLevel += eff.amount;
        return;
      }
      case 'mastery':
        a.masteries.push(...eff.weapons);
        return;
      case 'grant':
        this.grant(eff.page, ctx, at, eff.param, `${ctx.inst ?? ''}|${card.page}|${card.block ?? ''}|${eff.param ?? ''}`);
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

  // ------------------------------------------------ Wahlen

  /** Stufen, auf denen eine Wahl fällt, mit Anzahl. */
  choiceLevels(c: Choice, base: readonly number[], ctx: Ctx, blockPage: string): { level: number; count: number }[] {
    const levels = [...new Set((c.at ?? base).map((l) => Math.max(l, ctx.first)))].filter((l) => l <= ctx.level).sort((x, y) => x - y);
    const count = c.count;
    if (typeof count === 'number') return levels.map((level) => ({ level, count }));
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
      case 'list':
        for (const id of new Set(picked)) {
          const opt = from.options.find((o) => o.id === id);
          if (!opt) continue;
          this.effects(opt.effects, ctx, level, card);
          if (opt.page) this.grant(opt.page, ctx, level, undefined, `${path}|${id}`);
          if (opt.choices?.length) this.choices(opt.choices, blockPage, block, ctx, [level], card);
        }
        return;
      case 'skills':
        for (const k of new Set(picked)) {
          if (from.expertise) a.expertise.set(k, [...(a.expertise.get(k) ?? []), src]);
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
        // Zauberbuch (Wahl `spellbook`, Magier): nur aufgeschrieben, nicht gewirkt – vorbereitet wird aus dem Buch.
        if (c.id === SPELLBOOK_CHOICE) return;
        const ability = from.ability ?? this.spellcastingOf(from.classPage ?? ctx.param ?? ctx.classPage);
        for (const id of new Set(picked)) a.spells.push({ page: id, mode: from.mode, ability, source: ctx.source, path });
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

const subclassChoice = (classPage: string): Choice => ({ id: BUILTIN_CHOICES.subclass, label: 'Unterklasse', count: 1, from: { from: 'pages', under: classPage, variant: 'subclass' } });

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

  // 5. Attribute (über der Obergrenze nur ein Hinweis).
  const abilities = {} as Record<AbilityKey, AbilityBreakdown>;
  for (const k of ABILITY_KEYS) {
    const base = view.base[k] ?? null;
    const bonuses = acc.bonus[k];
    const other = view.bonus[k] ?? 0;
    const max = acc.cap[k] ?? ABILITY_CAP;
    const total = base === null ? null : base + bonuses.reduce((s, b) => s + b.amount, 0) + other;
    abilities[k] = { base, bonuses, other, max, total, mod: total === null ? null : abilityMod(total) };
    if (total !== null && total > max) acc.hints.push(`${abilityLabel(k)} ${total} liegt über der Obergrenze ${max}.`);
  }
  const mod = (k: AbilityKey): number => abilities[k].mod ?? 0;
  // Voraussetzung der Klassenkombination (nur Hinweis): jede Klasse braucht ihr Attribut mit mindestens 13.
  if (classes.length > 1) acc.hints.push(...multiclassRequirementHints(rules, classes.map((c) => c.page), (k) => abilities[k].total));
  // Stufe im Bogen (eigener Wert) gegen die Summe der Klassenstufen.
  if (level > 0) {
    const own = ownNumber(e[P.value(LEVEL_FIELD)]?.v);
    if (own !== null && own !== level) acc.hints.push(levelMismatchHint(own, level));
  }

  // 6. Trefferpunkte (Stufe 1: Höchstes des Würfels der ersten Klasse; danach gewürfelt, Entscheidung 7).
  const perLevel: Derived['hp']['perLevel'] = [];
  view.levels.forEach((l, i) => {
    const die = classes.find((c) => c.page === l.cls)?.hitDie;
    if (die === undefined) return;
    if (i === 0) perLevel.push({ level: 1, amount: Math.max(1, die + mod('con')), rolled: false });
    else if (l.hp === null) acc.hints.push(`Stufe ${i + 1}: TP-Wurf fehlt.`);
    else perLevel.push({ level: i + 1, amount: Math.max(1, l.hp + mod('con')), rolled: true });
  });
  const hpMax = perLevel.length ? perLevel.reduce((s, x) => s + x.amount, 0) + acc.hpPerLevel * level + acc.hpFromClass : 0;
  const hitDice = classes.map((c) => `${c.level}W${c.hitDie}`).join(' + ');

  // 7. Übungen.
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
  const worn = viewOf(e).inventory.flatMap((it) => {
    const page = it.equipped && it.ref ? rules.page(it.ref) : undefined;
    const info = page?.item?.armor;
    return info && page ? [{ armor: info, title: page.title }] : [];
  });
  const body = worn.filter((w) => w.armor.type !== 'shield').sort((x, y) => y.armor.base - x.armor.base)[0];
  const shield = worn.find((w) => w.armor.type === 'shield');
  const shieldBonus = shield ? shield.armor.bonus ?? 2 : 0;
  let ac: number;
  if (body) {
    const dm = body.armor.dexMax;
    ac = body.armor.base + (dm === null ? mod('dex') : dm === 0 ? 0 : Math.min(mod('dex'), dm)) + shieldBonus;
  } else {
    const candidates = [10 + mod('dex') + shieldBonus, ...acc.acBase.map((b) => b.base + b.abilities.reduce((s, k) => s + mod(k), 0) + (b.shield ? shieldBonus : 0))];
    ac = Math.max(...candidates);
  }
  ac += acc.acBonus.filter((b) => !b.armored || body).reduce((s, b) => s + b.amount, 0);
  for (const w of [body, shield]) {
    if (!w) continue;
    if (!acc.profs.armor.has(w.armor.type)) acc.hints.push(`${w.title}: ohne Übung in ${labelOf(ARMOR_TRAINING, w.armor.type)}.`);
    if (w.armor.strength && (abilities.str.total ?? 0) < w.armor.strength) acc.hints.push(`${w.title}: braucht Stärke ${w.armor.strength}, sonst 3 m weniger Bewegung.`);
  }

  // 9. Bewegung, Sinne, Verteidigung.
  const speed: Derived['speed'] = {};
  for (const m of SPEED_MODES) {
    const set = Math.max(m.key === 'walk' ? walk : 0, acc.speedSet.get(m.key) ?? 0);
    if (set > 0) speed[m.key] = set + (acc.speedAdd.get(m.key) ?? 0);
  }
  const senses = SENSES.filter((s) => acc.senses.has(s.key)).map((s) => ({ sense: s.key, meters: acc.senses.get(s.key)! }));
  const resist = DAMAGE_TYPES.filter((t) => acc.resist.has(t.key)).map((t) => ({ damage: t.key, immune: acc.resist.get(t.key)! }));

  // 9b. Begrenzte Nutzungen zählen (jetzt, wo Attribute und Stufe feststehen).
  const pb = 2 + Math.floor((Math.max(1, level) - 1) / 4);
  const uses: DerivedExtras['uses'] = [];
  for (const [useId, u] of acc.uses) {
    let max = 0;
    const c = u.count;
    if (typeof c === 'number') max = c;
    else if ('ability' in c) max = Math.max(1, mod(c.ability));
    else if ('pb' in c) max = pb;
    else if ('perLevel' in c) max = c.perLevel * Math.max(1, u.classLevel);
    else {
      const table = u.tables.map((id) => (id ? rules.page(id)?.levels ?? null : null)).find((l): l is Levels => l !== null && l.columns.some((col) => col.id === c.column));
      const cell = table ? levelCell(table, u.classLevel, c.column) : undefined;
      if (!table) acc.hints.push(`${u.label}: Spalte des Stufen-Blocks fehlt – Anzahl der Nutzungen selbst eintragen.`);
      max = typeof cell === 'number' ? cell : typeof cell === 'string' && /^\s*\d+/.test(cell) ? parseInt(cell, 10) : 0;
    }
    const out: DerivedExtras['uses'][number] = { source: u.source, block: u.block, id: useId, label: u.label, max: Math.max(0, max), rest: u.rest };
    if (u.shortRegain) out.shortRegain = u.shortRegain;
    if (typeof c !== 'number' && 'ability' in c) out.by = { ability: c.ability };
    else if (typeof c !== 'number' && 'pb' in c) out.by = { pb: true };
    uses.push(out);
  }
  const play: DerivedExtras = {
    uses,
    actions: dedupe(acc.actions, (x) => `${x.page}|${x.title}|${x.activation}`),
    saveNotes: dedupe(acc.saveNotes, (x) => `${x.source}|${x.text}`),
    attacks: dedupe(acc.attacks, (x) => `${x.source}|${x.name}`),
    attacksPerAction: acc.attacksPerAction,
    defenses: dedupe(acc.defenses, (x) => `${x.kind}|${x.key}|${x.source}`),
  };

  // 10. Wahlen fertig machen (Möglichkeiten mit Hinweisen erst jetzt, wo alles gesammelt ist).
  const order: BuildStep[] = ['class', 'background', 'species', 'base', 'abilities', 'equipment'];
  const choices: ChoiceState[] = acc.pending
    .map((p) => {
      const options = optionsOf(d, p);
      if (!options.length && (p.choice.from.from === 'spells' || p.choice.from.from === 'pages')) {
        const why = p.choice.from.from === 'spells' ? ' Zauber brauchen einen Werte-Block mit „Grad“ und die Zeile „Klassen: …“ (oder stehen in der Zauberliste der Klasse).' : '';
        acc.hints.push(`Wahl „${p.choice.label || p.choice.id}“: im freigegebenen Regelwerk gibt es nichts zur Auswahl.${why}`);
      }
      const { ctx, ...rest } = p;
      const valid = p.picked.length - p.picked.filter((k) => stalePicks(p.choice, [k]).length).length;
      return { ...rest, options, missing: Math.max(0, p.count - valid), classPage: ctx.classPage };
    })
    .sort((x, y) => order.indexOf(x.step) - order.indexOf(y.step));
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
  if (size) values.size = size;
  if (speed.walk !== undefined) values.speed = speedText(speed);
  for (const k of ABILITY_KEYS) {
    const t = abilities[k].total;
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
    hp: { max: hpMax, hitDice, perLevel },
    proficiencies: { saves, skills, expertise, armor, weapons, tools, languages },
    speed,
    senses,
    resist,
    spells: dedupe(acc.spells, (s) => `${s.page}|${s.mode}`),
    masteries: [...new Set(acc.masteries)],
    play,
    features: acc.features,
    upcoming: dedupe(acc.upcoming, (f) => `${f.page}|${f.block ?? ''}`).sort((x, y) => x.level - y.level),
    choices,
    equipment,
    orphaned,
    hints: [...new Set(acc.hints)],
    granted: grantIndex(acc),
  };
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

/** Zauber einer Klasse (Seitenkennung; null = alle) von Grad bis Grad, nach Grad und Titel. */
export function spellCandidates(rules: RulesLookup, classPage: string | null, minLevel: number, maxLevel: number): RulesPage[] {
  return rules
    .all()
    .filter((p) => p.spell !== undefined && p.spell.level >= minLevel && p.spell.level <= maxLevel && (classPage === null || p.spell.classes.includes(classPage)))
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
 * die Wahl selbst von einem Kampfstil-Merkmal kommt. Leer = nichts mehr zu zeigen.
 */
export function openPrerequisite(prerequisite: string, minLevel: number | undefined, fromFightingStyle: boolean): string {
  let parts = prerequisite.split(',').map((s) => s.trim()).filter(Boolean);
  if (minLevel !== undefined) parts = parts.filter((s) => !/^min\.\s*\d+\.\s*Stufe$/i.test(s));
  if (fromFightingStyle) parts = parts.filter((s) => !/^Kampfstil-Merkmal$/i.test(s));
  return parts.join(', ');
}

/**
 * Höchster Zaubergrad mit Zauberplätzen bis zu dieser Klassenstufe, aus dem Stufen-Block der Klasse (5E: Spalten
 * „Zauberplätze n. Grad“ bzw. beim Hexenmeister „Grad der Plätze“); null = der Block sagt nichts dazu.
 */
export function highestSlotLevel(levels: Levels | null | undefined, classLevel: number): number | null {
  if (!levels) return null;
  const grades = levels.columns.flatMap((c) => {
    const m = /^srd521-c-slot-(\d)$/.exec(c.id) ?? /^Zauberplätze (\d)\. Grad$/.exec(c.name.trim());
    if (m) return [{ id: c.id, grade: Number(m[1]) as number | null }];
    return c.id === 'srd521-c-slot-level' || c.name.trim() === 'Grad der Plätze' ? [{ id: c.id, grade: null as number | null }] : [];
  });
  if (!grades.length) return null;
  let max = 0;
  for (const r of levels.rows) {
    if (r.level > classLevel) continue;
    for (const g of grades) {
      const v = r.cells[g.id];
      if (typeof v !== 'number' || v <= 0) continue;
      max = Math.max(max, g.grade ?? v);
    }
  }
  return max;
}

function optionsOf(d: Deriver, p: Pending): ChoiceOptionView[] {
  const { rules, acc } = d;
  const from = p.choice.from;
  /** „schon geübt (Leuchtturmwärter)“ – aus anderen Quellen als dieser Wahl. */
  const already = (map: Map<string, ProfSource[]>, id: string, word: string): string | undefined => {
    const others = (map.get(id) ?? []).filter((s) => s.path !== p.path);
    return others.length ? `${word} (${[...new Set(others.map((s) => s.title))].join(', ')})` : undefined;
  };
  const withHint = (o: ChoiceOptionView, hint: string | undefined): ChoiceOptionView => (hint ? { ...o, hint } : o);
  switch (from.from) {
    case 'list':
      return from.options.map((o) => {
        const v: ChoiceOptionView = { id: o.id, label: o.label || o.id };
        if (o.page) v.page = o.page;
        if (o.text) v.note = o.text;
        return v;
      });
    case 'skills':
      return (from.only?.length ? from.only : [...SKILL_KEYS])
        .map((k) => {
          const o: ChoiceOptionView = { id: k, label: skillLabel(k) };
          if (from.expertise) return withHint(o, !acc.profs.skill.has(k) ? 'noch nicht geübt' : already(acc.expertise, k, 'schon Expertise'));
          return withHint(o, already(acc.profs.skill, k, 'schon geübt'));
        })
        .sort(byLabel);
    case 'abilities':
      return (from.only?.length ? from.only : [...ABILITY_KEYS]).map((k) => ({ id: k, label: abilityLabel(k), note: `+${from.amount}` }));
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
    case 'pages':
      return pageCandidates(rules, from)
        .filter((c) => c.id !== p.source)
        .map((c) => {
          const o: ChoiceOptionView = { id: c.id, label: c.title, page: c.id };
          if (c.summary) o.note = c.summary;
          const feat = headOf(c, 'feat');
          if (feat) {
            if (feat.minLevel !== undefined && d.charLevel < feat.minLevel) o.hint = `Voraussetzung: ${feat.prerequisite || `min. ${feat.minLevel}. Stufe`}`;
            else {
              const rest = openPrerequisite(feat.prerequisite, feat.minLevel, from.featCategory !== undefined && from.featCategory === feat.category && feat.category === 'fighting-style');
              if (rest) o.hint = `Voraussetzung: ${rest}`;
            }
            const taken = (acc.feats.get(c.id) ?? 0) - (p.picked.includes(c.id) ? 1 : 0);
            if (!feat.repeatable && taken > 0) o.hint = 'schon gewählt';
          }
          return o;
        });
    case 'spells': {
      const cls = from.classPage ?? p.ctx.param ?? p.ctx.classPage;
      // Zauber der eigenen Klasse über dem höchsten Grad mit Plätzen: nur ein Hinweis (nichts sperrt).
      const top = p.ctx.classPage && cls === p.ctx.classPage ? highestSlotLevel(rules.page(cls)?.levels, p.ctx.level) : null;
      const cands = spellCandidates(rules, cls, from.minLevel, from.maxLevel);
      // Alle Möglichkeiten desselben Grades: der Zusatz „Zaubertrick“ bzw. „1. Grad“ sagt nichts.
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
 * Startausrüstung wählen: alte Gegenstände dieser Quelle (equipItemPrefix) werden Grabsteine, neue kommen mit fester
 * Kennung (equipItemId) und Verweis auf ihre Seite; Gold wird als Unterschied auf st/gp verrechnet (alte Möglichkeit
 * abziehen, neue dazu – nie unter 0). Rüstung und Schild werden gleich angelegt (je das erste Stück). Dieselbe Wahl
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
  let body = false;
  let shield = false;
  mergeEquipItems(chosen?.items ?? []).forEach((it, i) => {
    const id = equipItemId(sourcePage, i);
    const page = it.page ? rules.page(it.page) : undefined;
    // Der Name aus der Ausrüstung ("Buch (Gebete)") sagt mehr als der Seitentitel ("Buch").
    const name = it.name.trim() || page?.title || it.name;
    // „Spielset“ in der Ausrüstung folgt der Wahl derselben Quelle („Spielset: Würfel“).
    out[P.item(id, 'name')] = variant.get(normalize(name)) ?? name;
    out[P.item(id, 'qty')] = it.qty;
    if (it.page) out[P.item(id, 'ref')] = it.page;
    const armor = page?.item?.armor;
    if (armor && (armor.type === 'shield' ? !shield : !body)) {
      out[P.item(id, 'eq')] = true;
      if (armor.type === 'shield') shield = true;
      else body = true;
    }
  });
  const before = liveNum(e, P.state('gp'));
  const gp = Math.max(0, before - equipGold(options, old) + equipGold(options, pick));
  if (gp !== before) out[P.state('gp')] = gp > 0 ? gp : null;
  out[B.equip(sourcePage)] = pick;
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
 * „Zum Bogen“: st/built = true und – wenn noch keine eigenen TP stehen – v/<TP-Feld> = {cur: max, max} der Ableitung,
 * damit der Spieltisch (lifeOfPage) und Weltwerk die TP sofort sehen. Stehen schon volle TP (unverletzt, etwa vom
 * ersten „Zum Bogen“ vor einem Klassenwechsel), folgen sie dem neuen Höchstwert; verletzte bleiben, wie sie sind.
 */
export function finishBuildChanges(fields: readonly StatField[], d: Derived, e: CharEntries): CharChanges {
  const out: CharChanges = { [B.built]: true };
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
    spells: d.spells.map((s) => ({ page: s.page, title: title(s.page), mode: s.mode })),
    open: openChoices(d).length,
    hints,
    play: derivePlay(d, rules),
  };
}

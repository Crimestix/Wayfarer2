/**
 * Reiter Aktionen und Zauber des Bogens (Teil B, Vorbild D&D Beyond – nur Aufbau und Abläufe): Filter, Abschnitte je
 * Aktivierung, Würfelausdrücke beim Antippen, Suche und Gradfilter der Zauber, Wirken mit Gradwahl (verbraucht einen
 * Platz bzw. eine Nutzung) und **eigene Einträge von Hand** (Angriffe, Aktionen, Zauber mit Name, Text und Werten).
 *
 * Rein gerechnet aus `SheetPlay` (domain/sheetPlay), dem Modell des Bogens und den Einträgen. Jede Eingabe wird zu
 * `CharChanges` (Pfad → Wert, null = löschen). Nichts sperrt: ist kein Platz frei, bleibt „Wirken“ möglich, der Bogen
 * zeigt nur einen ruhigen Hinweis.
 *
 * Eigene Einträge (alle Pfade bestehen charDoc.isCharPath, der Dienst prüft nur die Gestalt):
 * - `own/<id>/<Teil>` – Teile siehe `OwnKey`; ein Eintrag lebt, solange `own/<id>/kind` lebt.
 * - `use/_own/<id>` – verbrauchte Nutzungen (die Lange Rast setzt alle `use/*` zurück, also auch diese).
 */
import type { CharEntries, Json } from './charDoc';
import { optionCostText, resourcesAt } from './sheetResources';
import { castRunChanges, type RunState } from './running';
import type { AbilityKey, Activation, RestKind } from './ruleBlocks';
import { ACTIVATIONS } from './ruleBlocks';
import type { RulesLookup, RulesPage } from './rulesPackage';
import { ABILITIES, isItemId, type CharChanges, type SheetModel } from './sheet';
import {
  activationOf,
  maxView,
  parseDice,
  playRollMode,
  proficiencyBonus,
  concentrateChanges,
  signed,
  spellConcentrates,
  splitDamage,
  trackerChanges,
  withMod,
  type ActionFilter,
  attackModesFor,
  type AttackRow,
  type FeatureValue,
  type HealModel,
  type ResourceRow,
  type SheetPlay,
  type SpellEffectView,
  type SpellRow,
  type SpellsModel,
  type Tracker,
} from './sheetPlay';

// ---------------------------------------------------------------- Rechengrundlage

/** Attributsmodifikatoren, Übungsbonus und Stufe aus dem Bogen (eigene Werte gehen vor – das Modell hat sie schon). */
export interface PlayCtx {
  mods: Record<AbilityKey, number>;
  pb: number;
  level: number;
}

/** Zahl aus einem gezeigten Text („+3“, „−1“, „14“); null = keine. */
export function numberIn(text: string | undefined | null): number | null {
  if (text === undefined || text === null) return null;
  const m = /^\s*([+\-−]?)\s*(\d+)/.exec(text);
  if (!m) return null;
  return (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2]);
}

export function playCtx(m: SheetModel): PlayCtx {
  const mods = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 } as Record<AbilityKey, number>;
  for (const a of m.abilities) {
    const mod = numberIn(a.mod?.text);
    const score = numberIn(a.score?.text);
    mods[a.key] = mod ?? (score !== null ? Math.floor((score - 10) / 2) : 0);
  }
  const level = numberIn(m.singles.level?.text) || m.derived?.play?.level || 1;
  const pb = numberIn(m.singles.pb?.text) ?? proficiencyBonus(level);
  return { mods, pb, level };
}

const abilityShort = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.short ?? k;
const isAbility = (v: unknown): v is AbilityKey => typeof v === 'string' && ABILITIES.some((a) => a.key === v);

export const activationLabel = (a: Activation): string => ACTIVATIONS.find((x) => x.key === a)?.label ?? a;

// ---------------------------------------------------------------- Würfeln beim Antippen

/** Treffer „+5“ → „W20+5“; Erschöpfung zieht ab (2024: −2 je Stufe auf W20-Würfe). null = nicht würfelbar (SG). */
export function hitRollExpr(toHit: string | null, d20Penalty = 0): string | null {
  if (!toHit || !/^\s*[+\-−]\s*\d+\s*$/.test(toHit)) return null;
  const n = (numberIn(toHit) ?? 0) - Math.max(0, d20Penalty);
  return n === 0 ? 'W20' : `W20${n > 0 ? '+' : '-'}${Math.abs(n)}`;
}

/** Schaden „1W8+3“ (oder „1W8+3 Feuer“) → würfelbarer Ausdruck; ohne Würfel (fester Schaden „4“) null. */
export function damageRollExpr(damage: string): string | null {
  const { dice } = splitDamage(damage);
  const e = dice ? parseDice(dice) : null;
  return e && e.dice.length > 0 ? dice : null;
}

// ---------------------------------------------------------------- Eigene Einträge (von Hand)

export type OwnKind = 'attack' | 'action' | 'spell';
export const OWN_KINDS: readonly { key: OwnKind; label: string }[] = [
  { key: 'attack', label: 'Angriff' },
  { key: 'action', label: 'Aktion' },
  { key: 'spell', label: 'Zauber' },
];

/**
 * Teile eines eigenen Eintrags:
 * kind, name, text; act (Aktivierung, Angriff/Aktion), range; abil (Attribut für Treffer und Schaden bzw. Zauberattribut),
 * prof (geübt, true), hit (Treffer/SG als Text, wenn kein Attribut – bei Zaubern 'atk' oder 'save-<Attribut>'),
 * dmg („1W6 Feuer“ bzw. Wirkung des Zaubers), dmod (Attributsmod auf den Schaden, true); lvl (Grad 0–9), school, time
 * (Zeitaufwand), dur, comp, conc (true), rit (true); uses (Höchstzahl), rest ('short' | 'long').
 */
export type OwnKey =
  | 'kind' | 'name' | 'text' | 'act' | 'range' | 'abil' | 'prof' | 'hit' | 'dmg' | 'dmod'
  | 'lvl' | 'school' | 'time' | 'dur' | 'comp' | 'conc' | 'rit' | 'uses' | 'rest';

const OWN_KEYS: readonly OwnKey[] = ['kind', 'name', 'text', 'act', 'range', 'abil', 'prof', 'hit', 'dmg', 'dmod', 'lvl', 'school', 'time', 'dur', 'comp', 'conc', 'rit', 'uses', 'rest'];
const BOOL_KEYS: ReadonlySet<OwnKey> = new Set<OwnKey>(['prof', 'dmod', 'conc', 'rit']);
const NUM_KEYS: ReadonlySet<OwnKey> = new Set<OwnKey>(['lvl', 'uses']);

export const OWN = {
  part: (id: string, k: OwnKey): string => `own/${id}/${k}`,
  /** Verbrauchte Nutzungen eines eigenen Eintrags (die Lange Rast setzt `use/*` zurück). */
  uses: (id: string): string => `use/_own/${id}`,
} as const;

/** Höchstzahlen, damit ein Tippfehler nicht hunderte Kästchen zeichnet. */
const USES_MAX = 99;

export interface OwnEntry {
  id: string;
  kind: OwnKind;
  name: string;
  text: string;
  activation: Activation;
  range: string;
  ability: AbilityKey | null;
  proficient: boolean;
  /** Treffer/SG als Text (wenn kein Attribut) bzw. bei Zaubern 'atk' / 'save-<Attribut>' / ''. */
  hit: string;
  damage: string;
  damageMod: boolean;
  level: number;
  school: string;
  castingTime: string;
  duration: string;
  components: string;
  concentration: boolean;
  ritual: boolean;
  /** Höchstzahl der Nutzungen (0 = keine) und ihre Rast. */
  usesMax: number;
  rest: RestKind;
  uses: Tracker | null;
}

const liveVal = (e: CharEntries, path: string): Json | undefined => {
  const v = e[path]?.v;
  return v === null ? undefined : v;
};
const str = (v: Json | undefined): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const int = (v: Json | undefined, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : lo);

/** Alle lebenden eigenen Einträge (nach Art, dann Name). */
export function ownEntries(e: CharEntries): OwnEntry[] {
  const ids = new Set<string>();
  for (const [path, entry] of Object.entries(e)) {
    const m = /^own\/([A-Za-z0-9_-]+)\/kind$/.exec(path);
    if (m && entry.v !== null) ids.add(m[1]!);
  }
  const out: OwnEntry[] = [];
  for (const id of ids) {
    const g = (k: OwnKey) => liveVal(e, OWN.part(id, k));
    const kindRaw = g('kind');
    const kind: OwnKind = kindRaw === 'attack' || kindRaw === 'spell' ? kindRaw : 'action';
    const actRaw = g('act');
    const activation: Activation = ACTIVATIONS.some((a) => a.key === actRaw) ? (actRaw as Activation) : 'action';
    const castingTime = str(g('time'));
    const usesMax = int(g('uses'), 0, USES_MAX);
    const rest: RestKind = g('rest') === 'short' ? 'short' : 'long';
    const usedRaw = int(liveVal(e, OWN.uses(id)), 0, 10_000);
    const name = str(g('name')).trim();
    const abil = g('abil');
    out.push({
      id,
      kind,
      name: name || (kind === 'spell' ? 'Eigener Zauber' : kind === 'attack' ? 'Eigener Angriff' : 'Eigene Aktion'),
      text: str(g('text')),
      activation: kind === 'spell' ? activationOf(castingTime) : activation,
      range: str(g('range')),
      ability: isAbility(abil) ? abil : null,
      proficient: g('prof') === true,
      hit: str(g('hit')),
      damage: str(g('dmg')),
      damageMod: g('dmod') === true,
      level: int(g('lvl'), 0, 9),
      school: str(g('school')),
      castingTime,
      duration: str(g('dur')),
      components: str(g('comp')),
      concentration: g('conc') === true,
      ritual: g('rit') === true,
      usesMax,
      rest,
      uses: usesMax > 0 ? { path: OWN.uses(id), label: name || 'Nutzungen', max: usesMax, used: Math.min(usedRaw, usesMax), rest } : null,
    });
  }
  const order: Record<OwnKind, number> = { attack: 0, action: 1, spell: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name, 'de'));
}

/** Neuer eigener Eintrag: Art und Name. Ohne Namen oder mit ungültiger Kennung: nichts. */
export function addOwnChanges(id: string, kind: OwnKind, name: string, more: Partial<Record<OwnKey, string | number | boolean | null>> = {}): CharChanges {
  const n = name.trim();
  if (!n || !isItemId(id)) return {};
  const out: CharChanges = { [OWN.part(id, 'kind')]: kind, [OWN.part(id, 'name')]: n };
  if (kind === 'attack' && more.act === undefined) out[OWN.part(id, 'act')] = 'action';
  return { ...out, ...ownChanges(id, more) };
}

/**
 * Attribut eines eigenen Eintrags. Bei einem Angriff zählen mit dem ersten Attribut auch Übungsbonus und Modifikator auf
 * den Schaden (der Regelfall); wer das nicht will, schaltet es aus, und das bleibt beim Wechsel des Attributs so.
 */
export function ownAbilityChanges(o: Pick<OwnEntry, 'id' | 'kind' | 'ability'>, ability: AbilityKey | null): CharChanges {
  const usual = ability !== null && o.ability === null && o.kind === 'attack';
  return ownChanges(o.id, { abil: ability, ...(usual ? { prof: true, dmod: true } : {}) });
}

/**
 * Teile eines eigenen Eintrags ändern. Leere Texte, false und null werden gelöscht; Zahlen ganz (Grad 0–9, Nutzungen
 * 0–99, 0 = gelöscht); der Name bleibt (leerer Name wird nicht geschrieben).
 */
export function ownChanges(id: string, patch: Partial<Record<OwnKey, string | number | boolean | null>>): CharChanges {
  const out: CharChanges = {};
  if (!isItemId(id)) return out;
  for (const k of OWN_KEYS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    const path = OWN.part(id, k);
    if (k === 'kind') {
      if (v === 'attack' || v === 'action' || v === 'spell') out[path] = v;
      continue;
    }
    if (k === 'name') {
      if (typeof v === 'string' && v.trim()) out[path] = v.trim();
      continue;
    }
    if (BOOL_KEYS.has(k)) {
      out[path] = v === true ? true : null;
      continue;
    }
    if (NUM_KEYS.has(k)) {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? numberIn(v) : null;
      const hi = k === 'lvl' ? 9 : USES_MAX;
      const val = n === null || !Number.isFinite(n) ? null : Math.min(hi, Math.max(0, Math.floor(n)));
      out[path] = val === null || val === 0 ? null : val;
      continue;
    }
    if (k === 'abil') {
      out[path] = isAbility(v) ? v : null;
      continue;
    }
    if (k === 'act') {
      out[path] = ACTIVATIONS.some((a) => a.key === v) ? (v as Activation) : null;
      continue;
    }
    if (k === 'rest') {
      out[path] = v === 'short' ? 'short' : v === 'long' ? 'long' : null;
      continue;
    }
    // Text: Zeilen bleiben (text), sonst getrimmt.
    const t = typeof v === 'string' ? (k === 'text' ? v : v.trim()) : '';
    out[path] = t.trim() === '' ? null : t;
  }
  return out;
}

/** Eigenen Eintrag entfernen: jeder lebende Teil und der Zähler werden gelöscht (Grabsteine – gilt überall). */
export function removeOwnChanges(e: CharEntries, id: string): CharChanges {
  const out: CharChanges = {};
  const prefix = `own/${id}/`;
  for (const [path, entry] of Object.entries(e)) if ((path.startsWith(prefix) || path === OWN.uses(id)) && entry.v !== null) out[path] = null;
  return out;
}

/** Treffer eines eigenen Angriffs bzw. einer Aktion: mit Attribut Mod (+ ÜB, wenn geübt), sonst der eingetragene Text. */
function ownHit(o: OwnEntry, c: PlayCtx): { toHit: string | null; save: string | null } {
  if (o.ability) return { toHit: signed(c.mods[o.ability] + (o.proficient ? c.pb : 0)), save: null };
  const t = o.hit.trim();
  if (!t) return { toHit: null, save: null };
  if (/^\s*[+\-−]?\s*\d+\s*$/.test(t)) {
    const n = numberIn(t) ?? 0;
    return { toHit: signed(n), save: null };
  }
  return { toHit: null, save: t };
}

/** Eigener Angriff als Zeile der Angriffstabelle. */
export function ownAttackRow(o: OwnEntry, c: PlayCtx, play?: SheetPlay): AttackRow {
  const more = attackModesFor(play?.attackModes ?? [], o.ability);
  const { toHit, save } = ownHit(o, c);
  const { dice, type } = splitDamage(o.damage);
  const damage = dice && o.damageMod && o.ability ? withMod(dice, c.mods[o.ability]) : dice;
  return {
    itemId: null,
    page: null,
    name: o.name,
    kindLabel: 'Eigener Angriff',
    activation: o.activation,
    range: o.range,
    toHit,
    save,
    damage,
    damageType: type.charAt(0).toLocaleUpperCase('de') + type.slice(1),
    properties: [],
    mastery: null,
    masteryPage: null,
    proficient: o.ability ? o.proficient : true,
    hints: [],
    ...(o.ability ? { ability: o.ability } : {}),
    ...(toHit && play ? { roll: playRollMode(play, { kind: 'attack', marks: [...(play.attackAdv ?? []), ...more.marks], disadvantage: more.disadvantage, ...(o.ability ? { ability: o.ability } : {}) }) } : {}),
  };
}

/** Zauberwerte für einen eigenen Zauber: eigenes Attribut, sonst die erste Zauberklasse. */
function ownCasting(o: OwnEntry, model: SpellsModel, c: PlayCtx): { attack: string; dc: string } | null {
  if (o.ability) {
    const mod = c.mods[o.ability];
    return { attack: signed(mod + c.pb), dc: String(8 + mod + c.pb) };
  }
  const first = model.casting[0];
  return first ? { attack: first.attack, dc: first.dc } : null;
}

/** Eigener Zauber als Zeile der Zaubertabelle (`page` = '' – er hat keine Seite). */
export function ownSpellRow(o: OwnEntry, model: SpellsModel, c: PlayCtx, play?: SheetPlay): SpellRow {
  const cast = ownCasting(o, model, c);
  const saveAb = /^save-(str|dex|con|int|wis|cha)$/.exec(o.hit)?.[1] as AbilityKey | undefined;
  const ability = o.ability ?? model.casting[0]?.ability;
  const more = attackModesFor(play?.attackModes ?? [], ability ?? null, { classPage: o.ability ? null : model.casting[0]?.classPage ?? null });
  return {
    ...(o.hit === 'atk' && cast && play ? { roll: playRollMode(play, { kind: 'attack', marks: [...(play.attackAdv ?? []), ...more.marks], disadvantage: more.disadvantage, ...(ability ? { ability } : {}) }) } : {}),
    page: '',
    title: o.name,
    level: o.level,
    school: o.school,
    castingTime: o.castingTime,
    activation: o.activation,
    range: o.range,
    components: o.components,
    duration: o.duration,
    concentration: o.concentration,
    ritual: o.ritual,
    mode: 'own',
    source: 'von Hand',
    toHit: o.hit === 'atk' && cast ? cast.attack : null,
    save: saveAb && cast ? `SG ${cast.dc} ${abilityShort(saveAb)}` : null,
    effect: o.damage.trim(),
    uses: o.uses,
  };
}

// ---------------------------------------------------------------- Reiter Aktionen

export interface AttackItem {
  key: string;
  row: AttackRow;
  /** Index in `play.combat.attacks` (Fenster `attack`); null = eigener Angriff. */
  index: number | null;
  ownId: string | null;
}

export interface ActionItem {
  key: string;
  title: string;
  /** Titel der Quelle; '' = Grundaktion. */
  source: string;
  page: string | null;
  activation: Activation;
  uses: Tracker | null;
  /** Heilwirkung (Knopf „Heilen …“). */
  heal?: HealModel;
  /** Möglichkeit mit Preis: Knopf „Einsetzen“ verbraucht `cost` aus `uses` (domain/sheetResources). */
  cost?: number;
  /** Würfelbare Werte des Merkmals als Knöpfe (Untote versengen, Schneidende Worte). */
  rolls?: FeatureValue[];
  /** Statt der Kästchen, wenn die Zeile nur aus einem geteilten Vorrat zahlt: „Zaubereipunkte: noch 11 von 11“. */
  usesText?: string;
  /** Verbraucht ein Stück dieses Gegenstands (Trank): `consume` von healActionChanges. */
  consume?: { id: string; qty: number };
  /** Schaltet eine laufende Wirkung ein (Knopf „Einsetzen“); läuft sie, steht dort „Beenden“. */
  run?: RunState;
  /** Einsetzen füllt diese Vorräte auf. */
  fills?: Tracker[];
  /** Eigener Würfelknopf („Hinterhältiger Angriff“, „2W6“). */
  roll?: { label: string; dice: string };
  /** Zurückholen, Umwandeln, Auffüllen an diesem Zähler bzw. als eigene Zeile (Plätze zurückholen). */
  res?: ResourceRow[];
  ownId: string | null;
  /** Kurzer Text eines eigenen Eintrags (erste Zeile). */
  summary: string;
  /** Zweite Zeile: Quelle (wenn nicht gleich dem Titel) und Kurztext. */
  meta: string;
}

const metaOf = (title: string, source: string, summary: string): string => [source !== title ? source : '', summary].filter(Boolean).join(' · ');

export interface ActionSection {
  activation: Activation;
  label: string;
  attacks: AttackItem[];
  /** Aktionen aus Merkmalen, Zaubern und eigenen Einträgen. */
  rows: ActionItem[];
  /** Grundaktionen dieser Art („Aktionen im Kampf“) zum Nachlesen. */
  basic: ActionItem[];
}

export interface ActionsView {
  attacksPerAction: number;
  sections: ActionSection[];
  /** Nichts zu zeigen unter diesem Filter. */
  empty: boolean;
}

/** „Zaubereipunkte: noch 11 von 11“. */
const leftText = (t: Tracker): string => `${t.label}: noch ${Math.max(0, t.max - t.used)} von ${t.max}`;

const firstLine = (t: string): string => t.split('\n').map((x) => x.trim()).find((x) => x !== '') ?? '';

/**
 * Abschnitte des Reiters Aktionen (Vorbild): je Aktivierung (Aktion, Bonusaktion, Reaktion, Andere) die Angriffe dieser
 * Art, die Aktionen aus Merkmalen/Zaubern/Eigenem und die Grundaktionen. Filter: 'all' alles; 'attack' nur Angriffe;
 * eine Aktivierung nur deren Abschnitt; 'limited' nur, was Nutzungen hat.
 */
export function actionsView(play: SheetPlay, own: readonly OwnEntry[], c: PlayCtx, filter: ActionFilter): ActionsView {
  const attacks: AttackItem[] = play.combat.attacks.map((row, index) => ({ key: `a${index}:${row.itemId ?? row.name}`, row, index, ownId: null }));
  for (const o of own) if (o.kind === 'attack') attacks.push({ key: `own:${o.id}`, row: ownAttackRow(o, c, play), index: null, ownId: o.id });
  // Zusätzlicher Schaden (Hinterhältiger Angriff) steht unter den Angriffen, zu denen er gehört.
  attacks.sort((a, b) => Number(a.row.rider === true) - Number(b.row.rider === true));
  const rows: ActionItem[] = [];
  const basic: ActionItem[] = [];
  const placed = new Set<string>();
  play.combat.actions.forEach((a, i) => {
    // Werte des Merkmals („Schadensbonus +2 · SG 14 Wei“) stehen in der zweiten Zeile, dazu der Preis einer Möglichkeit.
    // Der SG steht vor dem Text: er wird beim Ansagen gebraucht.
    // Was als Knopf in der Zeile (Schaden eines Merkmals, eigener Würfel) bzw. im Heilfenster steht, nicht noch einmal.
    const rolls = (a.values ?? []).filter((v) => v.roll && (v.damage || v.spend) && !(a.heal?.mode === 'roll' && a.heal.others));
    const inPanel = (a.values ?? []).filter((v) => v.damage && !rolls.includes(v));
    const values = [optionCostText(a), ...(a.values ?? []).filter((v) => !rolls.includes(v) && !inPanel.includes(v)).map((v) => v.short), ...rolls.flatMap((v) => (v.damage?.save && !(a.values ?? []).some((x) => /^SG /.test(x.short)) ? [v.damage.save] : [])), a.text ?? ''].filter((x) => x !== '').join(' · ');
    const item: ActionItem = { key: `x${i}:${a.page ?? a.title}`, title: a.title, source: a.source, page: a.page, activation: a.activation, uses: a.uses, ownId: null, summary: '', meta: metaOf(a.title, a.source, values) };
    if (a.heal) item.heal = a.heal;
    if (a.consume) item.consume = a.consume;
    if (a.run) item.run = a.run;
    if (a.fills) item.fills = a.fills;
    if (rolls.length) item.rolls = rolls;
    if (a.roll) item.roll = a.roll;
    if (a.option && a.cost) {
      item.cost = a.cost;
      if (a.uses) item.usesText = leftText(a.uses);
    }
    // Zurückholen und Auffüllen hängen am Zähler der Aktion (nicht an Möglichkeiten, die ihn nur verbrauchen).
    const res = a.option ? [] : resourcesAt(play.resources, a.uses).filter((r) => !placed.has(r.key) && !(r.kind === 'refill' && r.own));
    if (res.length) {
      item.res = res;
      for (const r of res) placed.add(r.key);
    }
    (a.source === '' ? basic : rows).push(item);
  });
  // Plätze zurückholen und alles, was keinen Zähler in einer Zeile fand, als eigene Zeile unter „Andere“.
  for (const r of play.resources ?? []) {
    if (placed.has(r.key)) continue;
    const uses = r.kind === 'recover' ? r.uses : r.kind === 'convert' || (r.kind === 'refill' && r.own) ? r.pool : r.target;
    rows.push({ key: `res:${r.key}`, title: r.title, source: r.title, page: r.page, activation: 'other', uses, ownId: null, summary: '', meta: r.kind === 'convert' && r.pool ? leftText(r.pool) : '', res: [r] });
  }
  // Eigene Angriffe mit Nutzungen stehen zusätzlich unter „Begrenzt“.
  const ownLimitedAttacks: ActionItem[] = [];
  for (const o of own) {
    if (o.kind === 'spell') continue;
    const summary = firstLine(o.text);
    const item: ActionItem = { key: `own:${o.id}`, title: o.name, source: 'von Hand', page: null, activation: o.activation, uses: o.uses, ownId: o.id, summary, meta: metaOf(o.name, 'von Hand', summary) };
    if (o.kind === 'action') rows.push(item);
    else if (o.uses) ownLimitedAttacks.push(item);
  }

  const sections: ActionSection[] = [];
  for (const act of ACTIVATIONS) {
    const s: ActionSection = { activation: act.key, label: act.label, attacks: [], rows: [], basic: [] };
    if (filter === 'all' || filter === act.key) {
      s.attacks = attacks.filter((a) => a.row.activation === act.key);
      s.rows = rows.filter((r) => r.activation === act.key);
      s.basic = basic.filter((r) => r.activation === act.key);
    } else if (filter === 'attack') {
      s.attacks = attacks.filter((a) => a.row.activation === act.key);
    } else if (filter === 'limited') {
      s.rows = [...rows, ...ownLimitedAttacks].filter((r) => r.activation === act.key && r.uses !== null);
    }
    if (s.attacks.length || s.rows.length || s.basic.length) sections.push(s);
  }
  return { attacksPerAction: play.combat.attacksPerAction, sections, empty: sections.length === 0 };
}

/** Kurzer Hinweis-Text einer Angriffszeile: Bereich kritischer Treffer, Hinweise, Eigenschaften. */
export function attackNotes(row: AttackRow): string[] {
  const crit = row.critFrom !== undefined && row.critFrom < 20 ? [`kritisch ${row.critFrom}–20`] : [];
  return [...crit, ...row.hints, ...row.properties];
}

// ---------------------------------------------------------------- Reiter Zauber

export const levelLabel = (lv: number): string => (lv === 0 ? 'Zaubertricks' : `${lv}. Grad`);
export const levelShort = (lv: number): string => (lv === 0 ? 'Zaubertrick' : `${lv}. Grad`);

export const MODE_LABELS: Record<SpellRow['mode'], string> = {
  prepared: 'vorbereitet',
  known: 'bekannt',
  always: 'immer vorbereitet',
  own: 'von Hand',
  ritual: 'aus dem Zauberbuch, nur als Ritual',
};

export interface SpellItem {
  key: string;
  row: SpellRow;
  /** Eigener Zauber (von Hand mit Name und Werten); null = Zauber mit Seite. */
  ownId: string | null;
}

export interface SpellGroup {
  level: number;
  label: string;
  spells: SpellItem[];
  slots: Tracker | null;
  /** Paktmagie, wenn ihr Grad dieser ist. */
  pact: Tracker | null;
}

export interface SpellsView {
  groups: SpellGroup[];
  /** Grade, die es gibt (für die Filterknöpfe), aufsteigend. */
  levels: number[];
  /** Zauber insgesamt bzw. nach Suche/Filter gezeigt. */
  total: number;
  shown: number;
}

const norm = (t: string): string => t.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Zauber nach Grad, mit Suche (Name, Schule, Quelle) und Gradfilter; Plätze und Paktmagie am Kopf ihres Grades. */
export function spellsView(model: SpellsModel, own: readonly OwnEntry[], c: PlayCtx, opts: { query: string; level: number | 'all'; play?: SheetPlay }): SpellsView {
  const byLevel = new Map<number, SpellGroup>();
  const group = (lv: number): SpellGroup => {
    let g = byLevel.get(lv);
    if (!g) {
      g = { level: lv, label: levelLabel(lv), spells: [], slots: null, pact: null };
      byLevel.set(lv, g);
    }
    return g;
  };
  for (const l of model.levels) {
    const g = group(l.level);
    g.slots = l.slots;
    for (const r of l.spells) g.spells.push({ key: `p:${r.page}`, row: r, ownId: null });
  }
  for (const o of own) if (o.kind === 'spell') group(o.level).spells.push({ key: `own:${o.id}`, row: ownSpellRow(o, model, c, opts.play), ownId: o.id });
  if (model.pact && model.pactLevel > 0) group(model.pactLevel).pact = model.pact;
  for (const g of byLevel.values()) g.spells.sort((a, b) => a.row.title.localeCompare(b.row.title, 'de'));

  const all = [...byLevel.values()].sort((a, b) => a.level - b.level);
  const total = all.reduce((n, g) => n + g.spells.length, 0);
  const q = norm(opts.query.trim());
  const match = (r: SpellRow) => !q || norm([r.title, ...(r.aliases ?? []), r.school, r.source].join(' ')).includes(q);
  const groups = all
    .filter((g) => opts.level === 'all' || g.level === opts.level)
    .map((g) => ({ ...g, spells: g.spells.filter((s) => match(s.row)) }))
    .filter((g) => g.spells.length > 0 || (!q && (g.slots !== null || g.pact !== null)));
  return { groups, levels: all.map((g) => g.level), total, shown: groups.reduce((n, g) => n + g.spells.length, 0) };
}

/** Hinweise einer Zauberzeile (Vorbild „Notes“): Dauer, Konzentration, Ritual, Komponenten. */
export function spellNotes(r: SpellRow): string[] {
  const out: string[] = [];
  if (r.duration) out.push(r.duration);
  if (r.concentration && !/konzentration/i.test(r.duration)) out.push('Konzentration');
  if (r.ritual) out.push('Ritual');
  // Komponenten kurz („V, G, M“) – das Material steht im Fenster.
  const comp = r.components.replace(/\s*\(.*\)\s*$/s, '').trim();
  if (comp) out.push(comp);
  return out;
}

/** Zweite Zeile einer Zauberzeile: Art (außer „vorbereitet“) und Herkunft, ohne Doppel („von Hand“). */
export function spellMeta(r: SpellRow): string {
  const mode = r.mode === 'prepared' ? '' : MODE_LABELS[r.mode];
  return [mode, r.source !== mode ? r.source : ''].filter(Boolean).join(' · ');
}

/** Zeitaufwand kurz für die Tabelle: „1 Aktion“ → „Aktion“, sonst wie gedruckt (gekürzt vor dem ersten Komma). */
export function castTimeShort(r: SpellRow): string {
  if (r.activation !== 'other') return activationLabel(r.activation);
  return r.castingTime.split(',')[0]!.trim() || activationLabel(r.activation);
}

export interface CastOption {
  key: string;
  label: string;
  /** Platz bzw. Nutzung, die verbraucht wird; null = kostet nichts (Zaubertrick, Ritual). */
  tracker: Tracker | null;
  /** Noch frei (bei tracker null: Infinity). */
  free: number;
  /** Grad, mit dem gewirkt wird (für höhere Grade). */
  level: number;
  /** So viele Nutzungen kostet es (Stab: 3 Ladungen); fehlt = 1. */
  cost?: number;
  /** Ohne Zauberplatz gewirkt (Ladungen, eigene Nutzung, beliebig oft, Ritual): Boni „nur mit Platz“ gelten nicht. */
  noSlot?: true;
  /** Würfel zählen mit ihrer höchsten Zahl (Unholdische Vitalität). */
  max?: true;
}

/** Die Zeile, wie der Zauber auf diese Weise wirkt: ohne Zauberplatz ohne die Boni, die einen Platz verlangen. */
export function rowForCast(r: SpellRow, opt: Pick<CastOption, 'noSlot' | 'max'> | null): SpellRow {
  if (opt?.max && r.views) {
    const views = Object.fromEntries(Object.entries(r.views).map(([g, v]) => [g, maxView(v)]));
    const { upcast: _u, ...rest } = r;
    void _u;
    return { ...rest, views, effect: views[r.level]?.text ?? r.effect };
  }
  if (!opt?.noSlot || !r.noSlot) return r;
  const { effect, views, upcast, bonuses } = r.noSlot;
  const { views: _views, upcast: _upcast, bonuses: _bonuses, ...rest } = r;
  void [_views, _upcast, _bonuses];
  return { ...rest, effect, ...(views ? { views } : {}), ...(upcast ? { upcast } : {}), ...(bonuses ? { bonuses } : {}) };
}

/**
 * Wie sich ein Zauber wirken lässt: Zaubertrick ohne Platz; eigene Nutzung (Zauber aus Merkmalen); jeder Grad ab dem
 * Grad des Zaubers mit Plätzen; Paktmagie, wenn ihr Grad reicht; Ritual ohne Platz. Auch ohne freien Platz bleibt eine
 * Möglichkeit wählbar (nichts sperrt) – `free` 0 zeigt der Bogen als Hinweis.
 */
export function castOptions(model: SpellsModel, r: SpellRow): CastOption[] {
  if (r.level === 0) return [{ key: 'free', label: 'Zaubertrick (ohne Platz)', tracker: null, free: Infinity, level: 0 }];
  const ritual: CastOption = { key: 'ritual', label: 'Als Ritual (ohne Platz)', tracker: null, free: Infinity, level: r.level, noSlot: true };
  // Nur im Zauberbuch, nicht vorbereitet: allein als Ritual.
  if (r.mode === 'ritual') return [ritual];
  const out: CastOption[] = [];
  const without = r.noSlot ? `ohne ${r.noSlot.without}` : '';
  // Beliebig oft (Anrufung, Zaubermeisterschaft): ohne Platz und ohne Zähler.
  if (r.atWill) out.push({ key: 'atwill', label: `Ohne Zauberplatz${r.atWill.note || without ? ` (${[r.atWill.note, without].filter(Boolean).join(', ')})` : ''}`, tracker: null, free: Infinity, level: r.atWill.grade ?? r.level, noSlot: true, ...(r.atWill.max ? { max: true as const } : {}) });
  const uses = r.useList ?? (r.uses ? [{ tracker: r.uses, source: '' }] : []);
  uses.forEach((u, i) => {
    const t = u.tracker;
    const cost = 'cost' in u && u.cost !== undefined ? u.cost : 1;
    const name = /ohne zauberplatz/i.test(t.label) ? 'Ohne Zauberplatz' : t.label && t.label !== r.title ? t.label : 'Eigene Nutzung';
    const extra = [uses.length > 1 && u.source !== name ? u.source : '', 'note' in u && u.note ? u.note : '', 'grade' in u && u.grade && uses.filter((x) => x.tracker.path === t.path).length > 1 ? `${u.grade}. Grad` : '', cost !== 1 ? `kostet ${cost}` : '', without].filter(Boolean).join(', ');
    const left = Math.max(0, t.max - t.used);
    out.push({ key: i === 0 ? 'uses' : `uses${i + 1}`, label: extra ? `${name} (${extra})` : name, tracker: t, free: cost > 0 ? Math.floor(left / cost) : Infinity, level: ('grade' in u && u.grade) || r.level, noSlot: true, ...(cost !== 1 ? { cost } : {}) });
  });
  // Beim selben Grad zuerst die Paktmagie, solange sie frei ist: sie kommt schon mit der Kurzen Rast zurück.
  const pact: CastOption | null = model.pact && model.pactLevel >= r.level ? { key: 'pact', label: `Paktmagie (${model.pactLevel}. Grad)`, tracker: model.pact, free: Math.max(0, model.pact.max - model.pact.used), level: model.pactLevel } : null;
  for (const l of model.levels) {
    if (!l.slots || l.level < r.level || l.slots.max <= 0) continue;
    if (pact && pact.free > 0 && l.level === pact.level) out.push(pact);
    out.push({ key: `slot${l.level}`, label: levelShort(l.level), tracker: l.slots, free: Math.max(0, l.slots.max - l.slots.used), level: l.level });
  }
  if (pact && !out.includes(pact)) out.push(pact);
  if (r.ritual) out.push(ritual);
  return out;
}

/**
 * Grad, mit dem das Zauberfenster die Wirkung zeigt und würfelt: der zuletzt gewirkte (bis eine andere Wahl kommt),
 * sonst die gewählte bzw. vorausgewählte Möglichkeit, sonst der Grad des Zaubers.
 */
export function shownCastLevel(options: readonly CastOption[], pick: string | null, castLevel: number | null, spellLevel: number): number {
  if (castLevel !== null) return castLevel;
  return (options.find((o) => o.key === pick) ?? defaultCast(options))?.level ?? spellLevel;
}

/** Wirkung eines Zaubers auf einem Grad („Heilung 18W8+2“); ohne Würfel je Grad die Grundwirkung. */
export function effectAt(r: Pick<SpellRow, 'effect' | 'upcast' | 'level'>, level: number): string {
  return level > r.level ? r.upcast?.[level] ?? r.effect : r.effect;
}

/** Dieselbe Wirkung zum Würfeln (Würfel, Art, Strahlen, weitere Teile); null = keine bzw. eigener Zauber (dann effectParts). */
export function effectViewAt(r: Pick<SpellRow, 'views' | 'level'>, level: number): SpellEffectView | null {
  return r.views?.[r.level === 0 ? 0 : Math.max(r.level, level)] ?? null;
}

/** Auf diesem Grad (Zaubertrick: auf dieser Stufe) ändert sich mehr, als der Bogen rechnet (Hinweis „siehe Regeltext“). */
export function upcastHint(r: Pick<SpellRow, 'upcast' | 'upcastNote' | 'level'>, level: number): boolean {
  if (r.level === 0) return r.upcastNote === true;
  return level > r.level && r.upcastNote === true && r.upcast?.[level] === undefined;
}

/** Vorauswahl beim Wirken: die erste Möglichkeit mit freiem Platz, sonst die erste. */
export function defaultCast(options: readonly CastOption[]): CastOption | null {
  return options.find((o) => o.free > 0) ?? options[0] ?? null;
}

/**
 * „Wirken“ direkt in der Zauberliste: die erste freie Möglichkeit, die etwas verbraucht (eigene Nutzung, dann der
 * niedrigste passende Platz). null = nichts frei bzw. Zaubertrick – dann öffnet die Liste das Zauberfenster.
 */
export function quickCast(model: SpellsModel, r: SpellRow): CastOption | null {
  if (r.level === 0) return null;
  return castOptions(model, r).find((o) => (o.tracker !== null || o.key === 'atwill' || r.mode === 'ritual') && o.free > 0) ?? null;
}

/** Was eine Zeile der Zauberliste zeigt: passend zu dem Platz, den ihr Knopf „Wirken“ verbraucht. */
export interface LineCast {
  /** Was „Wirken“ tut; null = nichts frei bzw. Zaubertrick (dann öffnet der Knopf das Zauberfenster). */
  cast: CastOption | null;
  /** Die Zeile, wie sie so wirkt (rowForCast) – zum Würfeln. */
  row: SpellRow;
  /** Grad, für den `effect` gilt – auch ohne freien Platz (Paktmagie: der Grad der Paktplätze). */
  level: number;
  effect: string;
  view: SpellEffectView | null;
  /** „Wirken“, „Wirken · 3.“ (höherer Grad), „Als Ritual“. */
  label: string;
}

export function lineCast(model: SpellsModel, r: SpellRow): LineCast {
  const cast = quickCast(model, r);
  const options = castOptions(model, r);
  const shown = cast ?? options.find((o) => o.tracker !== null) ?? options[0] ?? null;
  const level = shown?.level ?? r.level;
  const row = rowForCast(r, shown);
  const label = cast?.key === 'ritual' ? 'Als Ritual' : level > r.level ? `Wirken · ${level}.` : 'Wirken';
  return { cast, row, level, effect: effectAt(row, level), view: effectViewAt(row, level), label };
}

/** Kurze Meldung nach dem Wirken: „Feuerball gewirkt – 3. Grad, noch 1 Platz.“ */
export function castDoneText(opt: CastOption, title: string): string {
  if (!opt.tracker) return `${title} gewirkt${opt.key === 'ritual' ? ' – als Ritual, ohne Platz' : ''}.`;
  const cost = opt.cost ?? 1;
  const left = Math.max(0, opt.tracker.max - opt.tracker.used - cost);
  const slot = opt.key === 'pact' || opt.key.startsWith('slot');
  return `${title} gewirkt – ${opt.label}, ${left === 0 ? (slot ? 'kein Platz mehr' : 'keine Nutzung mehr') : `noch ${left} ${slot ? (left === 1 ? 'Platz' : 'Plätze') : left === 1 ? 'Nutzung' : 'Nutzungen'}`}.`;
}

/**
 * Wirken: verbraucht einen Platz bzw. eine Nutzung (Zaubertrick und Ritual: nichts). Mit `spell` (die Zeile) merkt sich
 * die Figur auch die Konzentration; sie ersetzt eine frühere. Was der Zauber laufen lässt, wird eingeschaltet – auf die
 * Figur selbst bei Reichweite „Selbst“ oder mit `me` („Auf mich“).
 */
export function castChanges(opt: CastOption, spell?: Pick<SpellItem, 'row' | 'ownId'>, me = false): CharChanges {
  return {
    ...(opt.tracker ? trackerChanges(opt.tracker, opt.tracker.used + (opt.cost ?? 1)) : {}),
    ...(spell && spellConcentrates(spell.row, opt.level) ? concentrateChanges({ page: spell.row.page, ownId: spell.ownId }, opt.level > spell.row.level ? opt.level : undefined) : {}),
    ...(spell?.row.runs && spell.ownId === null ? castRunChanges(spell.row.page, spell.row.runs, opt.level, me) : {}),
  };
}

/** „Beendet die Konzentration auf Segnen“ – Hinweis vor dem Wirken; null = nichts endet. */
export function concentrationHint(play: Pick<SheetPlay, 'concentration'>, spell: Pick<SpellItem, 'row' | 'ownId'>, level: number): string | null {
  const now = play.concentration;
  if (!now || !spellConcentrates(spell.row, level)) return null;
  return now.id === (spell.ownId !== null ? `own:${spell.ownId}` : spell.row.page) ? null : `Beendet die Konzentration auf ${now.title}`;
}

/** Zauber aus dem Regelwerk, die man von Hand dazunehmen kann (Suche im Titel), ohne die schon vorhandenen. */
export function spellCandidates(rules: RulesLookup | null, query: string, have: ReadonlySet<string>, limit = 12): RulesPage[] {
  const q = norm(query.trim());
  if (!rules || q.length < 2) return [];
  return rules
    .all()
    .filter((p) => p.spell && !have.has(p.id) && norm(`${p.title} ${(p.aliases ?? []).join(' ')}`).includes(q))
    .sort((a, b) => (a.spell?.level ?? 0) - (b.spell?.level ?? 0) || a.title.localeCompare(b.title, 'de'))
    .slice(0, limit);
}

/** Alle Zauberseiten, die schon im Bogen stehen. */
export function spellPages(model: SpellsModel): Set<string> {
  return new Set(model.levels.flatMap((l) => l.spells.map((s) => s.page)));
}

/** Wirkung eines Zaubers in Würfel und Art („3W6 Feuer“ → 3W6 · Feuer; „Heilung 1W8+3“ → 1W8+3 · Heilung). */
export function effectParts(effect: string): { dice: string; type: string } {
  const heal = /^\s*Heilung\s+(.*)$/i.exec(effect);
  if (heal) {
    const { dice, type } = splitDamage(heal[1]!);
    return dice ? { dice, type: type ? `Heilung ${type}` : 'Heilung' } : { dice: '', type: effect.trim() };
  }
  return splitDamage(effect);
}

/**
 * Das Spielmodell samt den Nutzungen eigener Einträge (`use/_own/<id>`) unter `trackers` – damit Rasten (Kurze Rast
 * setzt eigene Nutzungen mit „Kurze Rast“ zurück) und ihre Vorschau sie kennen wie die aus dem Regelwerk.
 */
export function withOwnTrackers(play: SheetPlay, own: readonly OwnEntry[]): SheetPlay {
  const extra = own.flatMap((o) => (o.uses ? [o.uses] : []));
  if (!extra.length) return play;
  const known = new Set(play.trackers.map((t) => t.path));
  return { ...play, trackers: [...play.trackers, ...extra.filter((t) => !known.has(t.path))] };
}

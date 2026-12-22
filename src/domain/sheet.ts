/**
 * Der gemeinsame Charakterbogen (Spieler-App und Weltwerk), rein gerechnet: aus der Feldliste „Spielerfigur“ und den
 * Einträgen einer Figur entsteht das, was der Bogen zeigt (`sheetModel`), und aus jeder Eingabe die Änderungen als
 * „Pfad → neuer Wert“ (`CharChanges`, null = löschen). Stempel setzt erst, wer die Änderungen weitergibt
 * (`stampChanges`) – der Bogen selbst kennt keine Uhr, kein Netz und keinen Speicher.
 *
 * Erstmal nur D&D 5E (Entscheidung 4): die sechs Attribute, Rettungswürfe und 18 Fertigkeiten stehen hier fest. Die
 * Felder werden über ihre feste Kennung aus der SRD-Übernahme (`srdFieldId`) gefunden, sonst über den Namen; was der
 * Bogen nicht kennt, steht unter „Weitere Werte“. Gerechnet wird nur über `formulaResults` – Ergebnisse werden nie
 * gespeichert. Laufendes (temporäre TP, Todesrettungswürfe, Inspiration, Münzen) liegt unter `st/…`.
 */
import { BEAST_DATA } from './beastData';
import type { AdvantageMod, CheckBy, SheetDerived, UseCountBy } from './character';
import { P, viewOf, type CharEntries, type CharView, type InventoryItem, type Json, type Stamp } from './charDoc';
import { dropDerived, formatNumber, formulaResults, shownValue, type FormulaResult } from './formula';
import type { CharacterFieldSet } from './playerProtocol';
import { normalize } from './search';
import { srdFieldId } from './srdFormat';
import { clampPool, lifeField, outOfRange, setStatValue, valueOf, valueText, type Pool, type StatField, type Stats, type StatValue } from './stats';

/** Änderungen des Bogens: Pfad → neuer Wert; null = gelöscht (wird beim Stempeln ein Grabstein). */
export type CharChanges = Record<string, Json>;

/** Änderungen mit einem Stempel versehen (ein Bündel, ein Stempel – jeder Pfad nur einmal). */
export function stampChanges(changes: CharChanges, s: Stamp): CharEntries {
  const out: CharEntries = {};
  for (const [path, v] of Object.entries(changes)) out[path] = { v, s };
  return out;
}

// ---------------------------------------------------------------- 5E-Wissen (fest, Entscheidung 4)

export type AbilityKey = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export const ABILITIES: readonly { key: AbilityKey; label: string; short: string }[] = [
  { key: 'str', label: 'Stärke', short: 'Stä' },
  { key: 'dex', label: 'Geschicklichkeit', short: 'Ges' },
  { key: 'con', label: 'Konstitution', short: 'Kon' },
  { key: 'int', label: 'Intelligenz', short: 'Int' },
  { key: 'wis', label: 'Weisheit', short: 'Wei' },
  { key: 'cha', label: 'Charisma', short: 'Cha' },
];

export const SKILLS: readonly { key: string; name: string; ability: AbilityKey }[] = [
  { key: 'acrobatics', name: 'Akrobatik', ability: 'dex' },
  { key: 'animal-handling', name: 'Mit Tieren umgehen', ability: 'wis' },
  { key: 'arcana', name: 'Arkane Kunde', ability: 'int' },
  { key: 'athletics', name: 'Athletik', ability: 'str' },
  { key: 'deception', name: 'Täuschen', ability: 'cha' },
  { key: 'history', name: 'Geschichte', ability: 'int' },
  { key: 'insight', name: 'Motiv erkennen', ability: 'wis' },
  { key: 'intimidation', name: 'Einschüchtern', ability: 'cha' },
  { key: 'investigation', name: 'Nachforschungen', ability: 'int' },
  { key: 'medicine', name: 'Heilkunde', ability: 'wis' },
  { key: 'nature', name: 'Naturkunde', ability: 'int' },
  { key: 'perception', name: 'Wahrnehmung', ability: 'wis' },
  { key: 'performance', name: 'Auftreten', ability: 'cha' },
  { key: 'persuasion', name: 'Überzeugen', ability: 'cha' },
  { key: 'religion', name: 'Religion', ability: 'int' },
  { key: 'sleight-of-hand', name: 'Fingerfertigkeit', ability: 'dex' },
  { key: 'stealth', name: 'Heimlichkeit', ability: 'dex' },
  { key: 'survival', name: 'Überlebenskunst', ability: 'wis' },
];

/** Münzen in der Reihenfolge des Buchs (Kupfer bis Platin). */
export const COINS: readonly { key: CoinKey; label: string; name: string }[] = [
  { key: 'cp', label: 'KM', name: 'Kupfermünzen' },
  { key: 'sp', label: 'SM', name: 'Silbermünzen' },
  { key: 'ep', label: 'EM', name: 'Elektrummünzen' },
  { key: 'gp', label: 'GM', name: 'Goldmünzen' },
  { key: 'pp', label: 'PM', name: 'Platinmünzen' },
];
export type CoinKey = 'cp' | 'sp' | 'ep' | 'gp' | 'pp';

/** Schlüssel des Laufenden unter `st/…`. */
export const STATE = { tempHp: 'tempHp', deathOk: 'deathOk', deathFail: 'deathFail', stable: 'stable', inspiration: 'inspiration', hpMaxMod: 'hpmaxmod', /** TP, die beim Sinken der Höchstzahl unter 1 gefallen wären (HpState.owed). */ hpOwed: 'hpowed', /** Konzentration: Seite des Zaubers bzw. `own:<id>` (eigener Zauber). */ concentration: 'conc' } as const;

/**
 * Freie Texte unter `st/…` wie in den bekannten Online-Bögen: die Kopfzeile (Spezies, Klasse, Hintergrund) und die
 * Reiter „Merkmale“ und „Hintergrund“. Bis der Charakterbau sie aus dem Regelwerk füllt, schreibt der Spieler sie selbst.
 */
export const IDENTITY = [
  { key: 'species', label: 'Spezies' },
  { key: 'class', label: 'Klasse' },
  { key: 'background', label: 'Hintergrund' },
] as const;
export const FEATURE_TEXTS = [{ key: 'features', label: 'Merkmale und Fähigkeiten', placeholder: 'Klassenmerkmale, Merkmale der Spezies, Talente …' }] as const;
export const STORY_TEXTS = [
  { key: 'alignment', label: 'Gesinnung', placeholder: 'z. B. Chaotisch gut' },
  { key: 'appearance', label: 'Aussehen', placeholder: 'Alter, Größe, Augen, Haare …' },
  { key: 'personality', label: 'Persönlichkeit', placeholder: 'Wie tritt die Figur auf?' },
  { key: 'ideals', label: 'Ideale', placeholder: 'Woran glaubt sie?' },
  { key: 'bonds', label: 'Bindungen', placeholder: 'Wer oder was ist ihr wichtig?' },
  { key: 'flaws', label: 'Makel', placeholder: 'Schwächen, Laster' },
  { key: 'backstory', label: 'Vorgeschichte', placeholder: 'Woher kommt sie?' },
] as const;
export type TextKey = (typeof IDENTITY)[number]['key'] | (typeof FEATURE_TEXTS)[number]['key'] | (typeof STORY_TEXTS)[number]['key'];
const TEXT_KEYS: readonly TextKey[] = [...IDENTITY, ...FEATURE_TEXTS, ...STORY_TEXTS].map((t) => t.key);

/** Einen freien Text setzen; leer löscht ihn. */
export function textChanges(key: TextKey, raw: string): CharChanges {
  const v = raw.replace(/\s+$/u, '');
  return { [P.state(key)]: v.trim() === '' ? null : v };
}

/** Die Kopfzeile „Spezies · Klasse · Hintergrund“ (nur Eingetragenes). */
export function identityLine(texts: Partial<Record<TextKey, string>>): string {
  return IDENTITY.map((t) => texts[t.key]?.trim() ?? '').filter(Boolean).join(' · ');
}

/** Feste Kennungen der Einzelwerte (Schlüssel der SRD-Feldliste) und die Namen, an denen eigene Feldlisten erkannt werden. */
const SINGLES = {
  level: { key: 'level', names: ['Stufe'] },
  pb: { key: 'pb', names: ['ÜB', 'Übungsbonus'] },
  ac: { key: 'ac', names: ['RK', 'Rüstungsklasse'] },
  initiative: { key: 'initiative', names: ['Initiative'] },
  speed: { key: 'speed', names: ['Bewegungsrate', 'Bewegung', 'Tempo'] },
  passive: { key: 'passive-perception', names: ['Passive Wahrnehmung'] },
  hitDice: { key: 'hit-dice', names: ['Trefferpunktewürfel', 'Trefferwürfel'] },
  size: { key: 'size', names: ['Größe'] },
  xp: { key: 'xp', names: ['EP', 'Erfahrungspunkte'] },
  languages: { key: 'languages', names: ['Sprachen'] },
  proficiencies: { key: 'proficiencies', names: ['Übungen'] },
} as const;
type SingleKey = keyof typeof SINGLES;

/** Ein Feld finden: zuerst über die feste Kennung, sonst über einen der Namen (Groß/klein, Umlaute egal). */
export function findField(fields: readonly StatField[], key: string, names: readonly string[]): StatField | null {
  const id = srdFieldId(key);
  const byId = fields.find((f) => f.id === id);
  if (byId) return byId;
  const wanted = new Set(names.map((n) => normalize(n.trim())));
  return fields.find((f) => wanted.has(normalize(f.name.trim()))) ?? null;
}

// ---------------------------------------------------------------- Modell

/** Ein Wert im Bogen: was er zeigt, was im Eingabefeld steht, ob man ihn ändern kann. */
export interface SheetCell {
  field: StatField;
  /** Gezeigter Text („+2“, „14“, „30 m“); '' = leer. */
  text: string;
  /** Text im Eingabefeld (eigener Wert, sonst der gezeigte). */
  input: string;
  /** Rechnungen und Vorräte ändert man hier nicht direkt. */
  editable: boolean;
  /** Ruhiger Hinweis (Rechnung ohne Ergebnis, außerhalb der Grenzen). */
  hint?: string;
  /** Wert nach dem Regelwerk (Charakterbau), wenn ein eigener Wert davon abweicht – der Bogen zeigt „Regel: 14“. */
  rule?: string;
}

/** Übung (0 = keine, 1 = geübt, 2 = Expertise), umschaltbar bis `max`. */
export interface ProfCell {
  field: StatField;
  level: number;
  max: number;
  /** Stufe ohne eigenen Wert (nach dem Regelwerk, sonst die Vorgabe) – wird nie gespeichert. */
  auto?: number;
  /** Stufe nach dem Regelwerk, wenn der eigene Wert davon abweicht. */
  rule?: number;
}

export interface AbilityRow {
  key: AbilityKey;
  label: string;
  short: string;
  score: SheetCell | null;
  mod: SheetCell | null;
  save: SheetCell | null;
  saveProf: ProfCell | null;
  /** Vorteil auf den Rettungswurf (Wirkung 'advantage'); fehlt = keiner. */
  saveAdv?: RollMark[];
  /** Vorteil auf Attributswürfe dieses Attributs. */
  checkAdv?: RollMark[];
  /** Hinweise zum Rettungswurf bzw. zum Attributswurf (Mindestwurf, Wiederholung mit Bonus …). */
  saveNotes?: string[];
  checkNotes?: string[];
}

export interface SkillRow {
  key: string;
  name: string;
  /** Kürzel des Attributs („Ges“). */
  ability: string;
  value: SheetCell | null;
  prof: ProfCell | null;
  /** Vorteil (Wirkung 'advantage' auf die Fertigkeit oder ihr Attribut); fehlt = keiner. */
  adv?: RollMark[];
  /** Hinweise: Mindestwurf („W20 mindestens 10 · Verlässliches Talent“) und Boni nur als Hinweis. */
  notes?: string[];
}

/** Ein Vorteil mit Herkunft; `note` = nur unter dieser Bedingung (der Bogen zeigt dann „V*“ mit Hinweis). */
export interface RollMark {
  source: string;
  note?: string;
  /** Entfällt, solange die Figur kampfunfähig ist (Gefahrengespür). */
  able?: true;
}

/** Hat die Liste einen Vorteil ohne Bedingung? (Dann würfelt der Bogen zweimal und nimmt den höheren.) */
export const plainAdvantage = (marks: readonly RollMark[] | undefined): boolean => (marks ?? []).some((m) => !m.note);

/** Wurfarten des Bogens: Attributswurf (auch Fertigkeit), Rettungswurf, Initiative, Angriff, Todesrettungswurf. */
export type RollKind = 'check' | 'save' | 'initiative' | 'attack' | 'death';

/** Wie ein W20 geworfen wird; 'fail' = scheitert automatisch, es wird nicht geworfen. */
export type RollWay = 'normal' | 'advantage' | 'disadvantage' | 'fail';

/** Nachteil durch angelegte Rüstung: 'stealth' = Heimlichkeit, 'strDex' = jeder W20 mit Stärke oder Geschicklichkeit. */
export interface RollPenalty {
  on: 'stealth' | 'strDex';
  /** Titel der Rüstung („Kettenpanzer“). */
  source: string;
}

export interface RollModeInput {
  kind: RollKind;
  /** Attribut des Wurfs (Rettungswurf, Attributswurf, Angriff); Initiative ist immer Geschicklichkeit. */
  ability?: AbilityKey;
  /** Fertigkeit („stealth“). */
  skill?: string;
  /** Vorteile aus Merkmalen und Gegenständen (SkillRow.adv, AbilityRow.saveAdv, SheetModel.attackAdv …). */
  marks?: readonly RollMark[];
  /** Zustände, die gerade gelten (ConditionsModel.active). */
  active?: readonly string[];
  /** Nachteile durch Rüstung (SheetPlay.penalties). */
  penalties?: readonly RollPenalty[];
  /** Weitere Nachteile nur dieses Wurfs („Schwer: Stärke unter 13“). */
  disadvantage?: readonly string[];
  /** Zusatzwürfel, solange etwas läuft (Segnen +1W4); hier wird ausgewählt, welche zu diesem Wurf gehören. */
  dice?: readonly RollExtraDie[];
}

/** Zusatzwürfel am W20-Wurf; `on` = Angriffe, Rettungswürfe (auch gegen den Tod), Attributswürfe (auch Initiative). */
export interface RollExtraDie {
  on: readonly ('attack' | 'save' | 'check')[];
  /** Nur diese Fertigkeiten. */
  ids?: readonly string[];
  dice: string;
  minus?: true;
  source: string;
}

/** Ergebnis von rollMode: Wurfart mit Gründen je Seite. */
export interface RollMode {
  way: RollWay;
  /** Gründe für Vorteil, Nachteil und automatisches Scheitern. */
  advantage: string[];
  disadvantage: string[];
  fail: string[];
  /** Was nur unter einer Bedingung gilt und den Wurf deshalb nicht ändert („Gepackt: Nachteil gegen alle außer dem Packenden“). */
  notes: string[];
  /** Zusatz zur Aufschrift: '', „ (Vorteil)“, „ (Nachteil)“, „ (Vorteil und Nachteil heben sich auf)“, „ (scheitert automatisch)“. */
  suffix: string;
  /** Ein Satz für den Hinweis („Nachteil: Vergiftet, Kettenpanzer“); '' = nichts. */
  hint: string;
  /** Zusatzwürfel dieses Wurfs („1W4“), von rollD20 mitgeworfen; fehlt = keine. */
  dice?: { dice: string; minus?: true; source: string }[];
}

/** Zustände, in denen die Figur kampfunfähig ist (SRD 5.2.1). */
export const INCAPACITATING: readonly string[] = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

type ConditionRolls = {
  label: string;
  attack?: 'advantage' | 'disadvantage';
  attackNote?: string;
  /** Nachteil auf Attributswürfe (auch Initiative). */
  check?: true;
  checkNote?: string;
  dexSave?: true;
  /** Stärke- und Geschicklichkeitsrettungswürfe scheitern automatisch. */
  failSaves?: true;
  initiative?: 'advantage' | 'disadvantage';
  speedZero?: true;
};

/**
 * Was Zustände an Würfen und Bewegung ändern (SRD 5.2.1, Glossar). Gelähmt, Versteinert, Betäubt und Bewusstlos
 * schließen Kampfunfähig ein (Nachteil auf Initiative), Bewusstlos auch Liegend. Namen wie CONDITION_TYPES
 * (domain/ruleBlocks – von dort nicht holbar, die Datei baut auf dieser auf; ein Test vergleicht sie).
 */
export const CONDITION_ROLLS: Readonly<Record<string, ConditionRolls>> = {
  blinded: { label: 'Blind', attack: 'disadvantage', checkNote: 'scheitert, wenn der Wurf Sehen verlangt' },
  deafened: { label: 'Taub', checkNote: 'scheitert, wenn der Wurf Hören verlangt' },
  frightened: { label: 'Verängstigt', attack: 'disadvantage', check: true },
  grappled: { label: 'Gepackt', attackNote: 'Nachteil gegen alle außer dem Packenden', speedZero: true },
  incapacitated: { label: 'Kampfunfähig', initiative: 'disadvantage' },
  invisible: { label: 'Unsichtbar', attack: 'advantage', initiative: 'advantage' },
  paralyzed: { label: 'Gelähmt', failSaves: true, initiative: 'disadvantage', speedZero: true },
  petrified: { label: 'Versteinert', failSaves: true, initiative: 'disadvantage', speedZero: true },
  poisoned: { label: 'Vergiftet', attack: 'disadvantage', check: true },
  prone: { label: 'Liegend', attack: 'disadvantage' },
  restrained: { label: 'Festgesetzt', attack: 'disadvantage', dexSave: true, speedZero: true },
  stunned: { label: 'Betäubt', failSaves: true, initiative: 'disadvantage' },
  unconscious: { label: 'Bewusstlos', attack: 'disadvantage', failSaves: true, initiative: 'disadvantage', speedZero: true },
};

/** Gibt der Zustand diesem Wurf Nachteil? */
function conditionHinders(c: ConditionRolls, kind: RollKind, ability?: AbilityKey): boolean {
  if (kind === 'attack') return c.attack === 'disadvantage';
  if (kind === 'check') return c.check === true;
  if (kind === 'initiative') return c.check === true || c.initiative === 'disadvantage';
  return kind === 'save' && ability === 'dex' && c.dexSave === true;
}

/**
 * Die eine Stelle, die sagt, wie ein W20 geworfen wird – für Attributswurf, Fertigkeit, Rettungswurf, Initiative,
 * Angriff (Waffe und Zauber) und Todesrettungswurf (SRD 5.2.1 „Vorteil/Nachteil“): Vorteil und Nachteil heben sich auf,
 * gleich wie viele Gründe es je Seite gibt; ein automatisch gescheiterter Rettungswurf wird nicht geworfen. Bedingtes
 * (`note`) ändert nichts und steht nur in `notes`. Rein.
 */
export function rollMode(input: RollModeInput): RollMode {
  const { kind, skill } = input;
  const ability = kind === 'initiative' ? 'dex' : input.ability;
  const advantage = new Set<string>();
  const disadvantage = new Set<string>(input.disadvantage ?? []);
  const fail = new Set<string>();
  const notes = new Set<string>();
  const out = (input.active ?? []).some((k) => INCAPACITATING.includes(k));
  for (const m of input.marks ?? []) {
    if (m.able && out) continue;
    if (m.note) notes.add(`${m.source}: Vorteil (${m.note})`);
    else advantage.add(m.source);
  }
  for (const key of input.active ?? []) {
    const c = CONDITION_ROLLS[key];
    if (!c) continue;
    if (conditionHinders(c, kind, ability)) disadvantage.add(c.label);
    if ((kind === 'attack' && c.attack === 'advantage') || (kind === 'initiative' && c.initiative === 'advantage')) advantage.add(c.label);
    if (kind === 'save' && c.failSaves && (ability === 'str' || ability === 'dex')) fail.add(c.label);
    if (kind === 'attack' && c.attackNote) notes.add(`${c.label}: ${c.attackNote}`);
    if (kind === 'check' && c.checkNote && (skill === undefined || skill === 'perception')) notes.add(`${c.label}: ${c.checkNote}`);
  }
  for (const p of input.penalties ?? []) {
    if (p.on === 'stealth' ? kind === 'check' && skill === 'stealth' : kind !== 'death' && (ability === 'str' || ability === 'dex')) disadvantage.add(p.on === 'stealth' ? p.source : `${p.source} ohne Übung`);
  }
  const of = kind === 'death' ? 'save' : kind === 'initiative' ? 'check' : kind;
  const dice = (input.dice ?? []).filter((x) => x.on.includes(of) && (!x.ids?.length || (skill !== undefined && x.ids.includes(skill)))).map((x) => ({ dice: x.dice, ...(x.minus ? { minus: true as const } : {}), source: x.source }));
  return finishMode([...advantage], [...disadvantage], [...fail], [...notes], dice);
}

/** Aus den Gründen je Seite die Wurfart mit Aufschrift und Hinweis. */
function finishMode(adv: string[], dis: string[], failed: string[], notes: string[], dice: NonNullable<RollMode['dice']>): RollMode {
  const way: RollWay = failed.length ? 'fail' : adv.length && !dis.length ? 'advantage' : dis.length && !adv.length ? 'disadvantage' : 'normal';
  const even = way === 'normal' && adv.length > 0;
  const suffix = way === 'fail' ? ' (scheitert automatisch)' : way === 'advantage' ? ' (Vorteil)' : way === 'disadvantage' ? ' (Nachteil)' : even ? ' (Vorteil und Nachteil heben sich auf)' : '';
  const parts: string[] = [];
  if (failed.length) parts.push(`Scheitert automatisch: ${failed.join(', ')}`);
  else {
    if (adv.length) parts.push(`Vorteil: ${adv.join(', ')}`);
    if (dis.length) parts.push(`Nachteil: ${dis.join(', ')}`);
    if (even) parts.push('heben sich auf');
  }
  const extra = failed.length ? '' : dice.map((x) => `${x.minus ? '−' : '+'}${x.dice} ${x.source}`).join(', ');
  return { way, advantage: adv, disadvantage: dis, fail: failed, notes, suffix, hint: [[...parts, extra].filter((x) => x !== '').join(' · '), ...notes].filter((x) => x !== '').join('; '), ...(dice.length ? { dice } : {}) };
}

/** Grund für selbst gewählten Vorteil oder Nachteil. */
export const OWN_WAY = 'selbst gewählt';

/**
 * Vorteil oder Nachteil, den der Spieler für diesen Wurf selbst gewählt hat: ein Grund mehr auf seiner Seite, verrechnet
 * wie jeder andere (hebt sich mit der Gegenseite auf). null = nichts gewählt, die Wurfart bleibt, wie sie ist.
 */
export function withOwnWay(mode: RollMode | undefined, way: 'advantage' | 'disadvantage' | null): RollMode | undefined {
  if (!way) return mode;
  const m = mode ?? { advantage: [], disadvantage: [], fail: [], notes: [] };
  return finishMode(way === 'advantage' ? [...m.advantage, OWN_WAY] : [...m.advantage], way === 'disadvantage' ? [...m.disadvantage, OWN_WAY] : [...m.disadvantage], [...m.fail], [...m.notes], mode?.dice ?? []);
}

/** Zustände, durch die die Bewegungsrate 0 ist (SRD 5.2.1), mit Namen; leer = keiner. */
export const speedZeroReasons = (active: readonly string[]): string[] => active.flatMap((k) => (CONDITION_ROLLS[k]?.speedZero ? [CONDITION_ROLLS[k]!.label] : []));

/** Kurzer Text eines Vorteils für den Hinweis („Vorteil · Wilder Instinkt“, „Vorteil (im Schnee) · Arktischer Jäger“). */
export const advantageText = (marks: readonly RollMark[]): string => marks.map((m) => `Vorteil${m.note ? ` (${m.note})` : ''} · ${m.source}`).join('; ');

/** Trefferpunkte: ohne eingetragenen Wert `set: false` (dann fragt der Bogen nach den höchsten TP). */
export interface HpState {
  field: StatField;
  set: boolean;
  cur: number;
  max: number;
  temp: number;
  /** Höchste TP nach dem Regelwerk (mit Anpassung), wenn die eigenen davon abweichen (z. B. nach einem Aufstieg). */
  rule?: number;
  /**
   * Höchst-TP-Anpassung (`st/hpmaxmod`, z. B. durch einen Zauber): wie viel der gespeicherten Höchstzahl `max` die
   * Anpassung ist (Grundwert = `max` − Anpassung). Die gespeicherte Höchstzahl bleibt maßgeblich.
   */
  maxMod?: number;
  /**
   * Beim Sinken der Höchstzahl Verschlucktes (`st/hpowed`): wer mit 3 TP 6 verliert, steht noch mit 1 da – die übrigen 4
   * gehen ab, wenn die Höchstzahl wieder steigt (levelUp.followedHp), sonst heilte das Ab- und Anlegen eines Amuletts.
   * Verfällt bei 0, bei vollen und bei von Hand gesetzten TP.
   */
  owed?: number;
  /** Höchste TP nach Regel (mit Charakterbau), sonst fehlt es. */
  base?: number;
}

export interface SheetModel {
  view: CharView;
  /** Die Feldliste fehlt (Hinweis statt Werte). */
  noFieldSet: boolean;
  singles: Record<SingleKey, SheetCell | null>;
  abilities: AbilityRow[];
  saves: AbilityRow[];
  skills: SkillRow[];
  hp: HpState | null;
  deathOk: number;
  deathFail: number;
  /** Stabil nach drei Erfolgen (bis zur nächsten Heilung oder zum nächsten Schaden). */
  stable: boolean;
  inspiration: boolean;
  coins: { key: CoinKey; label: string; name: string; amount: number }[];
  inventory: InventoryItem[];
  /** Felder der Feldliste, die der Bogen sonst nirgends zeigt. */
  rest: SheetCell[];
  /** Freie Texte (Kopfzeile, Merkmale, Hintergrund). */
  texts: Partial<Record<TextKey, string>>;
  /** Vorteil auf Initiative, Todesrettungswürfe und Angriffswürfe (Wirkung 'advantage'). */
  initiativeAdv?: RollMark[];
  deathAdv?: RollMark[];
  attackAdv?: RollMark[];
  /** Weitere Würfe-Hinweise ohne eigenen Platz im Bogen (Attributswürfe, Rettungswürfe mit Bedingung …). */
  rollNotes: { label: string; text: string; source: string }[];
  /** Passive Werte wie im Buch: 10 + Fertigkeit (Wahrnehmung aus der Feldliste, sonst gerechnet). */
  senses: { key: string; label: string; text: string }[];
  /** Hinweise der Rechnungen, ohne Doppel. */
  hints: string[];
  /** Was der Charakterbau beiträgt (Merkmale, Sinne, Verteidigung, Zauber, offene Wahlen, Hinweise); null = Bogen von Hand. */
  derived: SheetDerived | null;
}

/** Die Werte einer Figur als Werte-Block (für die Rechnungen); Felder aus der Feldliste. */
export function sheetStats(view: CharView, fields: readonly StatField[]): Stats {
  const values: Record<string, StatValue> = {};
  for (const [id, v] of Object.entries(view.values)) values[id] = typeof v === 'object' ? { cur: v.cur, max: v.max } : v;
  return { title: '', def: null, fields: [...fields], values };
}

const intOf = (v: Json | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** Eigene Werte und Werte der Ableitung (Charakterbau) – gerechnet wird auf beiden, eigene gehen vor. */
interface Layers {
  own: Record<string, StatValue>;
  derived: Record<string, StatValue>;
}

const NO_LAYERS: Layers = { own: {}, derived: {} };

function cellOf(stats: Stats, field: StatField, results: Record<string, FormulaResult>, layers: Layers = { own: stats.values, derived: {} }): SheetCell {
  const value = valueOf(stats, field);
  const result = results[field.id];
  const shown = shownValue(field, value, result);
  const own = layers.own[field.id];
  const rule = layers.derived[field.id];
  // Hinweis: Rechnung ohne Ergebnis (auch die Vorgabe-Rechnung einer leeren Zahl), sonst außerhalb der Grenzen.
  const autoHint = field.type === 'number' && stats.values[field.id] === undefined && result && 'hint' in result ? result.hint : undefined;
  const hint = shown.hint ?? autoHint ?? outOfRange(field, value) ?? undefined;
  const cell: SheetCell = {
    field,
    text: shown.text,
    input: own !== undefined ? valueText(own) : shown.text,
    editable: field.type !== 'formula',
  };
  if (hint) cell.hint = hint;
  if (own !== undefined && rule !== undefined && field.type !== 'formula' && !sameValue(own, rule)) cell.rule = shownValue(field, rule).text;
  return cell;
}

/**
 * Initiative (und Rettungswürfe) mit Boni aus dem Charakterbau: Rechnung (bzw. Vorgabe-Rechnung einer Zahl) + Summe der Boni; der Hinweis
 * nennt die Quellen („Wachsam +6“). Ein eigener Wert geht vor – dann zeigt `rule` den Wert nach dem Regelwerk.
 */
export function withInitiativeBonus(cell: SheetCell, bonuses: readonly { source: string; amount: number }[], result: FormulaResult | undefined, own: StatValue | undefined): SheetCell {
  const sum = bonuses.reduce((n, b) => n + b.amount, 0);
  if (!bonuses.length) return cell;
  const base = result && 'value' in result ? result.value : null;
  if (base === null) return cell;
  const text = formatNumber(base + sum, true);
  const why = bonuses.map((b) => `${b.source} ${b.amount >= 0 ? '+' : '−'}${Math.abs(b.amount)}`).join(', ');
  const out: SheetCell = { ...cell, hint: cell.hint ? `${cell.hint} · ${why}` : why };
  if (own === undefined) {
    out.text = text;
    out.input = text;
  } else if (cell.text !== text) out.rule = text;
  return out;
}

function profOf(stats: Stats, field: StatField, layers: Layers = NO_LAYERS): ProfCell {
  const max = field.max !== undefined && field.max >= 1 ? Math.floor(field.max) : 1;
  const levelOf = (v: StatValue | undefined): number => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : 0;
    return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : 0;
  };
  const cell: ProfCell = { field, level: levelOf(valueOf(stats, field)), max };
  const derived = layers.derived[field.id];
  if (derived !== undefined) {
    cell.auto = levelOf(derived);
    const own = layers.own[field.id];
    if (own !== undefined && levelOf(own) !== cell.auto) cell.rule = cell.auto;
  }
  return cell;
}

/**
 * Ergebnisse der Rechnungen, wie der Bogen sie zeigt (mit Boni aus dem Charakterbau: Umhang des Schutzes, Alleskönner …),
 * für „Alle Werte einzeln“ in Weltwerk. Nur zum Ansehen: Es entsteht kein Eintrag und kein eigener Wert.
 */
export function sheetResults(results: Record<string, FormulaResult>, m: SheetModel): Record<string, FormulaResult> {
  const out = { ...results };
  const cells = [...Object.values(m.singles), ...m.abilities.flatMap((a) => [a.mod, a.save]), ...m.skills.map((s) => s.value)];
  for (const c of cells) {
    if (!c || !out[c.field.id]) continue;
    const n = Number(c.text.trim().replace('−', '-').replace(',', '.'));
    if (c.text.trim() !== '' && Number.isFinite(n)) out[c.field.id] = { value: n };
  }
  return out;
}

/**
 * Was der Bogen zeigt. Ohne Feldliste (`fieldSet` null) bleiben Kopf, TP-freie Teile, Inventar und Notizen – die
 * Werte fehlen dann, nichts geht verloren (sie stehen weiter in den Einträgen).
 */
export function sheetModel(fieldSet: CharacterFieldSet | null, e: CharEntries, derived: SheetDerived | null = null): SheetModel {
  const view = viewOf(e);
  const fields = fieldSet?.fields ?? [];
  const ownStats = sheetStats(view, fields);
  const layers: Layers = { own: ownStats.values, derived: derived?.values ?? {} };
  // Gerechnet wird auf der Ableitung mit den eigenen Werten darüber (eigene gehen immer vor, Entscheidung 2).
  const stats: Stats = { ...ownStats, values: { ...layers.derived, ...layers.own } };
  const results = formulaResults(stats, fields);
  const used = new Set<string>();
  const cell = (f: StatField | null): SheetCell | null => {
    if (!f) return null;
    used.add(f.id);
    return cellOf(stats, f, results, layers);
  };
  const prof = (f: StatField | null): ProfCell | null => {
    if (!f) return null;
    used.add(f.id);
    return profOf(stats, f, layers);
  };

  const singles = {} as Record<SingleKey, SheetCell | null>;
  for (const k of Object.keys(SINGLES) as SingleKey[]) singles[k] = cell(findField(fields, SINGLES[k].key, SINGLES[k].names));

  const abilities: AbilityRow[] = ABILITIES.map((a) => ({
    key: a.key,
    label: a.label,
    short: a.short,
    score: cell(findField(fields, a.key, [a.short, a.label])),
    mod: cell(findField(fields, `${a.key}-mod`, [`${a.short}-Mod`, `${a.label}-Mod`])),
    save: cell(findField(fields, `${a.key}-save`, [`${a.short}-RW`, `${a.label}-RW`])),
    saveProf: prof(findField(fields, `${a.key}-save-prof`, [`${a.short}-RW geübt`, `${a.label}-RW geübt`])),
  }));

  const play = derived?.play;
  const num = (t: string | undefined): number | null => {
    const n = Number((t ?? '').trim().replace('−', '-').replace('+', ''));
    return t !== undefined && t.trim() !== '' && Number.isFinite(n) ? n : null;
  };
  const pbNow = num(singles.pb?.text);
  const modNow = (k: AbilityKey): number | null => num(abilities.find((a) => a.key === k)?.mod?.text);
  /** Betrag mit den Werten des Bogens nachgerechnet (Attributsmod., ÜB, halber ÜB), mindestens `min`. */
  const amountNow = (b: { amount: number; by?: CheckBy | UseCountBy; min?: number }): number => {
    const by = b.by;
    const raw = !by ? b.amount : 'ability' in by ? modNow(by.ability) ?? b.amount : 'halfPb' in by ? (pbNow === null ? b.amount : by.up ? Math.ceil(pbNow / 2) : Math.floor(pbNow / 2)) : pbNow ?? b.amount;
    return b.min !== undefined ? Math.max(b.min, raw) : raw;
  };
  /** Rechnung ohne eigenen Wert (für „Regel: …“), wenn einer gesetzt ist. */
  const ruleResultOf = (fid: string): FormulaResult | undefined =>
    layers.own[fid] === undefined ? results[fid] : formulaResults({ ...stats, values: Object.fromEntries(Object.entries(stats.values).filter(([k]) => k !== fid)) }, fields)[fid];
  const checks = (play?.checks ?? []).map((c) => ({ ...c, now: amountNow(c) }));
  const advantages = play?.advantages ?? [];
  const floors = play?.floors ?? [];
  const forAbility = (ids: readonly string[] | undefined, k: string): boolean => !ids?.length || ids.includes(k);
  const marks = (list: readonly AdvantageMod[]): RollMark[] => list.map((a) => ({ source: a.source, ...(a.note ? { note: a.note } : {}), ...(a.able ? { able: true as const } : {}) }));
  const signed = (n: number): string => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

  // Initiative-Boni aus dem Charakterbau (Wachsam, Alleskönner …) kommen auf die Rechnung; ein eigener Wert geht weiter vor.
  const initChecks = checks.filter((c) => !c.hint && (c.on === 'initiative' || (c.on === 'ability' && forAbility(c.ids, 'dex'))));
  if (singles.initiative && (play?.initiative?.length || initChecks.length)) {
    const bonuses = [
      ...(play?.initiative ?? []).map((b) => ({ source: b.source, amount: amountNow(b) })),
      ...initChecks.map((c) => ({ source: c.source, amount: c.now })),
    ];
    const fid = singles.initiative.field.id;
    singles.initiative = withInitiativeBonus(singles.initiative, bonuses, ruleResultOf(fid), layers.own[fid]);
  }
  // Ein Vorteil unter einer Bedingung meint seinen eigenen Wurf („um Gepackt zu beenden“), nicht die Initiative.
  const initAdv = advantages.filter((a) => a.on === 'initiative' || (a.on === 'ability' && !a.note && forAbility(a.ids, 'dex')));
  if (singles.initiative && initAdv.length) {
    const why = advantageText(marks(initAdv));
    singles.initiative = { ...singles.initiative, hint: singles.initiative.hint ? `${singles.initiative.hint} · ${why}` : why };
  }

  // Boni auf Rettungswürfe (Ring des Schutzes, Aura des Schutzes …) kommen auf die Rechnung des Rettungswurfs; eigene Werte gehen vor.
  const saveBonuses = play?.saveBonuses ?? [];
  for (const row of abilities) {
    const list = [
      ...saveBonuses.filter((b) => b.abilities === 'all' || b.abilities.includes(row.key)).map((b) => ({ source: b.source, amount: amountNow(b) })),
      ...checks.filter((c) => !c.hint && c.on === 'save' && forAbility(c.ids, row.key)).map((c) => ({ source: c.source, amount: c.now })),
    ].filter((b) => b.amount !== 0);
    if (row.save && list.length) row.save = withInitiativeBonus(row.save, list, ruleResultOf(row.save.field.id), layers.own[row.save.field.id]);
    const saveAdv = advantages.filter((a) => a.on === 'save' && forAbility(a.ids, row.key));
    if (saveAdv.length) row.saveAdv = marks(saveAdv);
    const checkAdv = advantages.filter((a) => a.on === 'ability' && forAbility(a.ids, row.key));
    if (checkAdv.length) row.checkAdv = marks(checkAdv);
    const saveNotes = [
      ...floors.filter((f) => f.on === 'save' && forAbility(f.ids, row.key)).map((f) => `Ergebnis mindestens ${f.min}${f.score ? ' (Attributswert)' : ''} · ${f.source}`),
      ...checks.filter((c) => c.hint && c.on === 'save' && forAbility(c.ids, row.key)).map((c) => `Wiederholung mit ${signed(c.now)} · ${c.source}`),
    ];
    if (saveNotes.length) row.saveNotes = saveNotes;
    const checkNotes = [
      ...floors.filter((f) => f.on === 'ability' && forAbility(f.ids, row.key)).map((f) => `Ergebnis mindestens ${f.min}${f.score ? ' (Attributswert)' : ''} · ${f.source}`),
      ...checks.filter((c) => !c.hint && c.on === 'ability' && forAbility(c.ids, row.key)).map((c) => `${signed(c.now)}${c.onlyUnproficient ? ' ohne Übung' : ''} · ${c.source}`),
      ...checks.filter((c) => c.hint && c.on === 'ability' && forAbility(c.ids, row.key)).map((c) => `${signed(c.now)} (Hinweis) · ${c.source}`),
    ];
    if (checkNotes.length) row.checkNotes = checkNotes;
  }

  // Tiergestalt: Rettungswürfe und Fertigkeiten des Tiers gelten, wenn sie höher sind; eigene Werte gehen vor.
  const formId = play?.form?.id;
  const beast = formId === undefined ? undefined : BEAST_DATA.find((b) => b.id === formId);
  const atLeast = (c: SheetCell | null, n: number | undefined): SheetCell | null => {
    if (!c || !beast || n === undefined || layers.own[c.field.id] !== undefined || n <= (num(c.text) ?? -99)) return c;
    return { ...c, text: signed(n), input: signed(n), hint: `${beast.name} ${signed(n)}` };
  };
  if (beast) for (const row of abilities) row.save = atLeast(row.save, beast.saves?.[row.key]);

  const short = (k: AbilityKey) => ABILITIES.find((a) => a.key === k)?.short ?? '';
  const skills: SkillRow[] = SKILLS.map((s) => {
    let value = cell(findField(fields, `skill-${s.key}`, [s.name]));
    const p = prof(findField(fields, `skill-${s.key}-prof`, [`${s.name} geübt`]));
    const applies = (c: (typeof checks)[number]): boolean => (c.on === 'skill' ? forAbility(c.ids, s.key) : c.on === 'ability' && forAbility(c.ids, s.ability));
    // „Nur ohne Übung“ (Alleskönner): zählt die Übung des Bogens (eigene vor dem Regelwerk).
    const proficient = (p?.level ?? 0) > 0;
    const list = checks.filter((c) => !c.hint && applies(c) && !(c.onlyUnproficient && proficient)).map((c) => ({ source: c.source, amount: c.now }));
    if (value && list.length) value = withInitiativeBonus(value, list, ruleResultOf(value.field.id), layers.own[value.field.id]);
    value = atLeast(value, beast?.skills?.[s.key]);
    const row: SkillRow = {
      key: s.key,
      name: value?.field.name.trim() || s.name,
      ability: short(s.ability),
      value,
      prof: p,
    };
    const adv = advantages.filter((a) => (a.on === 'skill' && forAbility(a.ids, s.key)) || (a.on === 'ability' && forAbility(a.ids, s.ability)));
    if (adv.length) row.adv = marks(adv);
    const notes = [
      ...floors.filter((f) => (f.on === 'proficientSkills' && proficient) || (f.on === 'ability' && forAbility(f.ids, s.ability))).map((f) => (f.on === 'proficientSkills' ? `W20 mindestens ${f.min} · ${f.source}` : `Ergebnis mindestens ${f.min}${f.score ? ' (Attributswert)' : ''} · ${f.source}`)),
      ...checks.filter((c) => c.hint && applies(c)).map((c) => `${signed(c.now)} (Hinweis) · ${c.source}`),
    ];
    if (notes.length) row.notes = notes;
    if (value && (row.adv || row.notes)) {
      const why = [row.adv ? advantageText(row.adv) : '', ...(row.notes ?? [])].filter((x) => x !== '').join(' · ');
      row.value = { ...value, hint: value.hint ? `${value.hint} · ${why}` : why };
    }
    return row;
  }).sort((a, b) => a.name.localeCompare(b.name, 'de'));

  const initiativeAdv = initAdv.length ? marks(initAdv) : undefined;
  const deathAdv = advantages.filter((a) => a.on === 'deathSave');
  const attackAdv = advantages.filter((a) => a.on === 'attack');
  const rollNotes: SheetModel['rollNotes'] = [];
  for (const a of abilities) {
    for (const m of a.checkAdv ?? []) rollNotes.push({ label: `${a.short}-Würfe`, text: `Vorteil${m.note ? ` (${m.note})` : ''}`, source: m.source });
    for (const t of a.checkNotes ?? []) {
      const [text, source] = t.split(' · ');
      rollNotes.push({ label: `${a.short}-Würfe`, text: text ?? t, source: source ?? '' });
    }
    for (const t of a.saveNotes ?? []) {
      const [text, source] = t.split(' · ');
      rollNotes.push({ label: `${a.short}-RW`, text: text ?? t, source: source ?? '' });
    }
  }
  for (const m of attackAdv) rollNotes.push({ label: 'Angriffe', text: `Vorteil${m.note ? ` (${m.note})` : ''}`, source: m.source });
  for (const m of deathAdv) rollNotes.push({ label: 'Todesrettungswürfe', text: `Vorteil${m.note ? ` (${m.note})` : ''}`, source: m.source });

  const hpField = findField(fields, 'hp', ['TP', 'Trefferpunkte']) ?? lifeField(fields) ?? null;
  let hp: HpState | null = null;
  const temp = intOf(view.state[STATE.tempHp]);
  if (hpField) {
    used.add(hpField.id);
    const v = valueOf(stats, hpField);
    if (v && typeof v === 'object') hp = { field: hpField, set: true, cur: v.cur, max: v.max, temp };
    else if (typeof v === 'number') hp = { field: hpField, set: true, cur: v, max: v, temp };
    else hp = { field: hpField, set: false, cur: 0, max: 0, temp };
    const own = layers.own[hpField.id];
    const rule = layers.derived[hpField.id];
    const ruleMax = rule === undefined ? undefined : typeof rule === 'object' ? rule.max : typeof rule === 'number' ? rule : undefined;
    const mod = view.state[STATE.hpMaxMod];
    if (ruleMax !== undefined) hp.base = ruleMax;
    // Die gespeicherte Höchstzahl gilt (sie enthält eine Anpassung schon) – so zeigen Bogen, Werte-Block und Spieltisch
    // dieselbe Zahl. Der Hinweis „Regel: …“ nennt Regel + Anpassung, wenn die Höchstzahl davon abweicht.
    if (hp.set && typeof mod === 'number' && Number.isFinite(mod) && Math.trunc(mod) !== 0) hp.maxMod = Math.trunc(mod);
    const owed = view.state[STATE.hpOwed];
    if (hp.set && typeof owed === 'number' && owed > 0) hp.owed = Math.trunc(owed);
    const expected = ruleMax === undefined ? undefined : Math.max(1, ruleMax + (hp.maxMod ?? 0));
    if (own !== undefined && expected !== undefined && expected !== hp.max) hp.rule = expected;
  }

  const rest = fields.filter((f) => !used.has(f.id)).map((f) => cellOf(stats, f, results, layers));
  const texts: Partial<Record<TextKey, string>> = {};
  for (const k of TEXT_KEYS) {
    const v = view.state[k];
    if (typeof v === 'string' && v.trim() !== '') texts[k] = v;
  }
  // Kopfzeile: eigener Text vor dem Charakterbau.
  if (derived) for (const t of IDENTITY) if (texts[t.key] === undefined && derived.identity[t.key].trim() !== '') texts[t.key] = derived.identity[t.key];
  const passiveOf = (skill: string): string => {
    const t = skills.find((s) => s.key === skill)?.value?.text ?? '';
    const n = Number(t.replace('−', '-').replace('+', ''));
    return t !== '' && Number.isFinite(n) ? String(10 + n) : '';
  };
  const senses = [
    { key: 'perception', label: 'Passive Wahrnehmung', text: singles.passive?.text || passiveOf('perception') },
    { key: 'insight', label: 'Passives Motiv erkennen', text: passiveOf('insight') },
    { key: 'investigation', label: 'Passive Nachforschungen', text: passiveOf('investigation') },
  ].filter((x) => x.text !== '');
  const hints = [...new Set(Object.values(results).flatMap((r) => ('hint' in r ? [r.hint] : [])))];

  return {
    view,
    noFieldSet: fieldSet === null,
    singles,
    abilities,
    saves: abilities.filter((a) => a.save || a.saveProf),
    skills: skills.filter((s) => s.value || s.prof),
    ...(initiativeAdv ? { initiativeAdv } : {}),
    ...(deathAdv.length ? { deathAdv: marks(deathAdv) } : {}),
    ...(attackAdv.length ? { attackAdv: marks(attackAdv) } : {}),
    rollNotes,
    hp,
    deathOk: Math.min(3, intOf(view.state[STATE.deathOk])),
    deathFail: Math.min(3, intOf(view.state[STATE.deathFail])),
    stable: view.state[STATE.stable] === true,
    inspiration: view.state[STATE.inspiration] === true,
    coins: COINS.map((c) => ({ ...c, amount: intOf(view.state[c.key]) })),
    inventory: view.inventory,
    rest,
    texts,
    senses,
    hints,
    derived,
  };
}

// ---------------------------------------------------------------- Eingaben → Änderungen

const sameValue = (a: StatValue | undefined, b: StatValue | undefined): boolean => {
  if (a === undefined || b === undefined) return a === b;
  if (typeof a === 'object' || typeof b === 'object') return typeof a === 'object' && typeof b === 'object' && a.cur === b.cur && a.max === b.max;
  return a === b;
};

const toJson = (v: StatValue | undefined): Json => (v === undefined ? null : typeof v === 'object' ? { cur: v.cur, max: v.max } : v);

/**
 * Einen Wert eintragen – wie im Werte-Block (`setStatValue`): Zahl, wenn sie sich lesen lässt, sonst Text; leer löscht
 * den eigenen Wert. Danach fallen eigene Werte weg, die genau ihrer Vorgabe-Rechnung entsprechen (`dropDerived`).
 * Liefert nur, was sich ändert.
 */
export function valueChanges(fieldSet: CharacterFieldSet | null, e: CharEntries, field: StatField, raw: string, derived: SheetDerived | null = null): CharChanges {
  const fields = fieldSet?.fields ?? [field];
  const stats = sheetStats(viewOf(e), fields);
  const next = dropDerived(setStatValue(stats, field, raw, null), fields);
  // Gleicht der eingetragene Wert dem Regelwerk, wird er nicht gespeichert – der Wert folgt dann wieder dem Charakterbau.
  // Nur dieses Feld: andere eigene Werte (etwa die TP, die „Zum Bogen“ für den Spieltisch einträgt) bleiben stehen.
  if (derived && sameValue(next.values[field.id], derived.values[field.id])) delete next.values[field.id];
  const out: CharChanges = {};
  const ids = new Set([...Object.keys(stats.values), ...Object.keys(next.values)]);
  for (const id of ids) if (!sameValue(stats.values[id], next.values[id])) out[P.value(id)] = toJson(next.values[id]);
  return out;
}

/** Übung umschalten: 0 → 1 (→ 2 bei Expertise) → 0. Die Vorgabe (meist 0) wird nicht gespeichert, sondern gelöscht. */
export function profChanges(p: ProfCell, to?: number): CharChanges {
  const next = to ?? (p.level + 1) % (p.max + 1);
  // Ohne eigenen Wert gilt das Regelwerk (bzw. die Vorgabe): diese Stufe wird nicht gespeichert, sondern gelöscht.
  const dflt = p.auto ?? (typeof p.field.dflt === 'number' ? p.field.dflt : 0);
  return { [P.value(p.field.id)]: next === dflt ? null : next };
}

/**
 * Eine Menge wie „7“ oder „1.000“ lesen: ganze Zahl ab 0, sonst null. Mit `current` (heutiger Stand) auch „+5“, „−3“
 * (dazu bzw. weg, nie unter 0) und kurze Rechnungen „12+5“, „12−3“.
 */
export function parseAmount(raw: string, current?: number): number | null {
  const t = raw.replace(/[−–]/g, '-').replace(/\s+/g, '');
  const num = '(?:\\d{1,3}(?:\\.\\d{3})+|\\d{1,6})';
  if (!new RegExp(current === undefined ? `^${num}$` : `^[+-]?${num}(?:[+-]${num})*$`).test(t)) return null;
  const parts = [...t.matchAll(/([+-]?)([\d.]+)/g)].map((m) => (m[1] === '-' ? -1 : 1) * Number(m[2]!.replaceAll('.', '')));
  const sum = parts.reduce((n, x) => n + x, /^[+-]/.test(t) ? current ?? 0 : 0);
  return Math.min(999999, Math.max(0, sum));
}

const poolJson = (p: Pool): Json => ({ cur: p.cur, max: p.max });

/** Bei 0 und bei vollen TP verfällt, was beim Sinken der Höchstzahl offen blieb (HpState.owed). */
const owedOver = (hp: HpState, next: Pool): CharChanges => (hp.owed && (next.cur <= 0 || next.cur >= next.max) ? { [P.state(STATE.hpOwed)]: null } : {});

/** Stand der Todesrettungswürfe (aus dem Modell: deathOk, deathFail, stable). */
export interface DeathState {
  ok: number;
  fail: number;
  stable?: boolean;
}

/**
 * Schaden: zuerst die temporären TP, dann die TP (nicht unter den Boden des Vorrats). Mit `death` (Stand der
 * Todesrettungswürfe) gelten die Regeln bei 0 TP (SRD 5.2.1): Schaden bei 0 TP = ein Fehlschlag (kritischer Treffer
 * zwei), „stabil“ endet; Schaden in Höhe der höchsten TP (über die 0 hinaus bzw. bei 0) = sofortiger Tod (drei
 * Fehlschläge).
 */
export function damageChanges(hp: HpState, amount: number, death?: DeathState, crit = false): CharChanges {
  if (!hp.set || amount <= 0) return {};
  const absorbed = Math.min(hp.temp, amount);
  const out: CharChanges = {};
  if (absorbed > 0) out[P.state(STATE.tempHp)] = hp.temp - absorbed > 0 ? hp.temp - absorbed : null;
  const rest = amount - absorbed;
  if (rest > 0) {
    const next = clampPool(hp.field, { cur: hp.cur - rest, max: hp.max });
    if (next.cur !== hp.cur) Object.assign(out, { [P.value(hp.field.id)]: poolJson(next) }, owedOver(hp, next));
    if (death) {
      const over = hp.cur > 0 ? rest - hp.cur : rest;
      if (hp.cur <= 0 || over >= 0) {
        const dead = hp.max > 0 && over >= hp.max;
        const fail = dead ? 3 : hp.cur <= 0 ? Math.min(3, death.fail + (crit ? 2 : 1)) : death.fail;
        if (fail !== death.fail) out[P.state(STATE.deathFail)] = fail > 0 ? fail : null;
        if (death.stable) out[P.state(STATE.stable)] = null;
      }
    }
  }
  return out;
}

/** Heilung: bis zum Höchsten. Wer von 0 TP wieder aufsteht, verliert seine Todesrettungswürfe und „stabil“ (Regel 5E). */
export function healChanges(hp: HpState, amount: number, death: DeathState = { ok: 0, fail: 0 }): CharChanges {
  if (!hp.set || amount <= 0) return {};
  const next = clampPool(hp.field, { cur: hp.cur + amount, max: hp.max });
  const out: CharChanges = {};
  if (next.cur !== hp.cur) Object.assign(out, { [P.value(hp.field.id)]: poolJson(next) }, owedOver(hp, next));
  if (hp.cur <= 0 && next.cur > 0) Object.assign(out, deathOverChanges(death));
  return out;
}

/** Wieder über 0 TP: Todesrettungswürfe und „stabil“ sind vorbei (nur, was gesetzt ist). */
function deathOverChanges(death: DeathState): CharChanges {
  return {
    ...(death.ok > 0 ? { [P.state(STATE.deathOk)]: null } : {}),
    ...(death.fail > 0 ? { [P.state(STATE.deathFail)]: null } : {}),
    ...(death.stable ? { [P.state(STATE.stable)]: null } : {}),
  };
}

/**
 * Ein Todesrettungswurf (W20, SRD 5.2.1): ab 10 ein Erfolg, darunter ein Fehlschlag; eine 1 zählt zwei Fehlschläge,
 * eine 20 gibt 1 TP zurück (Todesrettungswürfe enden). Der dritte Erfolg macht stabil (beide Zähler auf 0), der dritte
 * Fehlschlag bedeutet den Tod.
 */
export function deathSaveRollChanges(roll: number, death: DeathState, hp: HpState | null, penalty = 0): { changes: CharChanges; outcome: 'success' | 'failure' | 'stable' | 'dead' | 'revived' } {
  // Die natürliche 1 bzw. 20 hängt am nackten Wurf; die Schwelle 10 prüft den Wurf nach dem Abzug (Erschöpfung).
  const r = Math.floor(roll);
  if (r >= 20) {
    const changes: CharChanges = { ...(hp ? hpSetChanges(hp, { cur: Math.max(1, hp.cur) }) : {}) };
    if (death.ok > 0) changes[P.state(STATE.deathOk)] = null;
    if (death.fail > 0) changes[P.state(STATE.deathFail)] = null;
    if (death.stable) changes[P.state(STATE.stable)] = null;
    return { changes, outcome: 'revived' };
  }
  // Ein Zusatzwürfel (Segnen) kommt als negativer Abzug.
  if (r > 1 && r - Math.floor(penalty) >= 10) {
    const ok = death.ok + 1;
    if (ok >= 3) return { changes: { [P.state(STATE.deathOk)]: null, [P.state(STATE.deathFail)]: null, [P.state(STATE.stable)]: true }, outcome: 'stable' };
    return { changes: { [P.state(STATE.deathOk)]: ok }, outcome: 'success' };
  }
  const fail = Math.min(3, death.fail + (r <= 1 ? 2 : 1));
  return { changes: { [P.state(STATE.deathFail)]: fail }, outcome: fail >= 3 ? 'dead' : 'failure' };
}

/**
 * Temporäre TP aus einer Wirkung erhalten (Knopf am Bogen): sie addieren sich nicht – der höhere Wert gilt. Weniger oder
 * gleich viele als vorhanden ändern nichts (leeres Ergebnis), es wird nie gesenkt.
 */
export function tempHpGainChanges(current: number, amount: number): CharChanges {
  const n = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0));
  return n > Math.max(0, current) ? { [P.state(STATE.tempHp)]: n } : {};
}

/** Temporäre TP setzen (wie eingegeben; 0 löscht sie). */
export function tempHpChanges(amount: number): CharChanges {
  return { [P.state(STATE.tempHp)]: amount > 0 ? amount : null };
}

/**
 * Aktuelle und/oder höchste TP setzen. Ohne bisherigen Wert setzt eine Zahl beides (volle TP). Höhere höchste TP
 * heilen nicht; niedrigere kürzen die aktuellen. Mit `death`: wer dadurch von 0 TP wieder darüber kommt, verliert seine
 * Todesrettungswürfe und „stabil“ (wie bei der Heilung).
 */
export function hpSetChanges(hp: HpState, change: { cur?: number; max?: number }, death?: DeathState): CharChanges {
  if (change.cur === undefined && change.max === undefined) return {};
  let next: Pool;
  if (!hp.set) {
    const max = change.max ?? change.cur ?? 0;
    next = clampPool(hp.field, { cur: change.cur ?? max, max });
  } else {
    const max = change.max ?? hp.max;
    next = clampPool(hp.field, { cur: change.cur ?? Math.min(hp.cur, max), max });
    if (next.cur === hp.cur && next.max === hp.max) return {};
  }
  return { [P.value(hp.field.id)]: poolJson(next), ...(hp.owed && change.cur !== undefined ? { [P.state(STATE.hpOwed)]: null } : owedOver(hp, next)), ...(death && hp.cur <= 0 && next.cur > 0 ? deathOverChanges(death) : {}) };
}

/** Todesrettungswürfe (0–3 Erfolge bzw. Fehlschläge); 0 löscht. Der dritte Erfolg macht stabil (beide Zähler auf 0). */
export function deathChanges(kind: 'ok' | 'fail', n: number): CharChanges {
  const k = kind === 'ok' ? STATE.deathOk : STATE.deathFail;
  const v = Math.min(3, Math.max(0, Math.floor(n)));
  if (kind === 'ok' && v >= 3) return { [P.state(STATE.deathOk)]: null, [P.state(STATE.deathFail)]: null, [P.state(STATE.stable)]: true };
  return { [P.state(k)]: v > 0 ? v : null };
}

/** „Stabil“ von Hand setzen (beide Zähler zurück, wie beim dritten Erfolg) bzw. aufheben. */
export function stableChanges(on: boolean): CharChanges {
  return on ? { [P.state(STATE.deathOk)]: null, [P.state(STATE.deathFail)]: null, [P.state(STATE.stable)]: true } : { [P.state(STATE.stable)]: null };
}

/** Inspiration an oder aus. */
export function inspirationChanges(on: boolean): CharChanges {
  return { [P.state(STATE.inspiration)]: on ? true : null };
}

/** Münzen einer Sorte setzen; unlesbar = keine Änderung, 0 löscht. Mit `current` auch „+5“ und „−3“ (parseAmount). */
export function coinChanges(key: CoinKey, raw: string, current?: number): CharChanges {
  const n = parseAmount(raw, current);
  if (n === null && raw.trim() !== '') return {};
  return { [P.state(key)]: n ? n : null };
}

export const nameChanges = (name: string): CharChanges => ({ [P.name]: name });
export const notesChanges = (notes: string): CharChanges => ({ [P.notes]: notes });
export const imageChanges = (hash: string | null): CharChanges => ({ [P.image]: hash });

/** Kennung eines neuen Gegenstands prüfen (Pfadabschnitt: Buchstaben, Ziffern, „_“, „-“, höchstens 40 Zeichen). */
export const isItemId = (id: string): boolean => /^[A-Za-z0-9_-]{1,40}$/.test(id);

/** Neuer Gegenstand: Name und Menge 1. Ohne Namen oder mit ungültiger Kennung: nichts. */
export function addItemChanges(id: string, name: string, qty = 1): CharChanges {
  const n = name.trim();
  if (!n || !isItemId(id)) return {};
  return { [P.item(id, 'name')]: n, [P.item(id, 'qty')]: Math.max(0, Math.floor(qty)) };
}

/** Teil eines Gegenstands ändern. Menge: ganze Zahl ab 0; angelegt: an/aus (aus wird gelöscht). */
export function itemChanges(id: string, change: { name?: string; qty?: number; equipped?: boolean; note?: string }): CharChanges {
  const out: CharChanges = {};
  if (change.name !== undefined && change.name.trim() !== '') out[P.item(id, 'name')] = change.name.trim();
  if (change.qty !== undefined && Number.isFinite(change.qty)) out[P.item(id, 'qty')] = Math.max(0, Math.floor(change.qty));
  if (change.equipped !== undefined) out[P.item(id, 'eq')] = change.equipped ? true : null;
  // Angelegt liegt nichts mehr im Behälter.
  if (change.equipped) out[P.item(id, 'in')] = null;
  if (change.note !== undefined) out[P.item(id, 'note')] = change.note === '' ? null : change.note;
  return out;
}

/** Gegenstand entfernen: jeder noch lebende Eintrag wird gelöscht (Grabsteine, damit es überall gilt). */
export function removeItemChanges(e: CharEntries, id: string): CharChanges {
  const out: CharChanges = {};
  const prefix = `inv/${id}/`;
  for (const [path, entry] of Object.entries(e)) if (path.startsWith(prefix) && entry.v !== null) out[path] = null;
  return out;
}

/** Name einer Übungsstufe (für Bildschirmleser und Titel): „nicht geübt“, „geübt“, „Expertise“. */
export function profLabel(level: number): string {
  return level >= 2 ? 'Expertise' : level === 1 ? 'geübt' : 'nicht geübt';
}

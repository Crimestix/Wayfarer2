/**
 * Mehrere Stufen auf einmal (Wunsch 16. 12. 2026, Vorbild D&D Beyond): im Schritt Klasse die Stufe je Klasse einstellen
 * statt jede Stufe einzeln durchzuklicken – im Neubau (Stufe 1 → N) und im Aufstieg (Stufe n → N). Es entstehen genau
 * dieselben Pfade und Werte wie bei N einzelnen Aufstiegen (`lvl/<n> = {cls, hp}`, Wahlen `choice/<Quelle>/<Wahl>/<Stufe>`,
 * Unterklasse `sub/<Klasse>`); nichts Neues beim Dienst. Rein; die Zahlen rechnet weiter deriveCharacter, die Stufen
 * einzeln beschreibt weiter levelUpPlan (hier nur gebündelt).
 *
 * Begriffe: `base` = Charakterstufen, die beim Öffnen schon standen (werden hier nie umgeschrieben, nur ihr fehlender
 * TP-Wurf nachgetragen); der **Sprung** = die Stufen base+1 … Ziel, verteilt auf Klassen (`ClassAlloc`, in Reihenfolge).
 *
 * Vertrag: docs/charakterbau.md („Mehrere Stufen auf einmal (Vertrag 16. 12. 2026)“).
 */
import { B, BASE_SOURCE, buildView, characterLevel, classLevels, MAX_LEVEL } from './build';
import type { CharEntries, Json } from './charDoc';
import { deriveCharacter, headRule, type ChoiceState, type GrantedFeature } from './character';
import {
  entriesUpTo,
  hpRollChanges,
  LEVEL_UP_STEPS,
  levelUpPlan,
  multiclassGains,
  multiclassHints,
  rollHitDie,
  summaryLines,
  withHpFollow,
  type LevelUpPlan,
  type LevelUpStep,
} from './levelUp';
import type { RulesLookup } from './rulesPackage';
import type { CharChanges } from './sheet';
import type { StatField } from './stats';

// ---------------------------------------------------------------- Rahmen: von wo bis wo

/** Rahmen des Sprungs für die Stufen-Auswahl. */
export interface LevelRange {
  /** Stufen, die beim Öffnen schon standen (Neubau mit gewählter Klasse: 1). */
  base: number;
  /** Erste Stufe ohne TP-Wurf (≤ base, wenn eine vorhandene Stufe noch keinen Wurf hat), sonst base + 1. */
  from: number;
  /** Höchste wählbare Charakterstufe: max(base, Freigabe), höchstens 20. */
  max: number;
  /** Freigabe `gm/lvl` (null = keine). */
  released: number | null;
  /** Ruhiger Satz, warum nicht höher: „Der Spielleiter hat bis Stufe 5 freigegeben.“; null bei 20. */
  limitText: string | null;
}

/** „Der Spielleiter hat bis Stufe 5 freigegeben.“ – null, wenn schon Stufe 20 wählbar ist. */
function limitTextOf(max: number, released: number | null): string | null {
  if (max >= MAX_LEVEL) return null;
  if (released === null || released <= 1) return 'Weitere Stufen gibt der Spielleiter frei.';
  return `Der Spielleiter hat bis Stufe ${released} freigegeben.`;
}

/** Erste vorhandene Stufe ab 2 ohne TP-Wurf; null = keine. */
function firstMissing(e: CharEntries): number | null {
  return missingHpLevels(e)[0] ?? null;
}

/**
 * Rahmen für die Figur. null = nichts zu tun (keine Klasse, keine Freigabe über base und kein fehlender Wurf).
 * Ersetzt in der Oberfläche levelUpTarget/levelUpTo für die Auswahl (beide bleiben für Kopf und Weltwerk).
 */
export function levelUpRange(e: CharEntries): LevelRange | null {
  const v = buildView(e);
  const base = characterLevel(v);
  if (base < 1) return null;
  const max = Math.min(MAX_LEVEL, Math.max(base, v.released ?? 0));
  const missing = firstMissing(e);
  if (max <= base && missing === null) return null;
  return { base, from: missing ?? base + 1, max, released: v.released, limitText: limitTextOf(max, v.released) };
}

/**
 * Rahmen eines schon angefangenen Sprungs (Ausgangsstufe `startBase` auf dem Gerät gemerkt, beim Öffnen geschrieben):
 * nach Neuladen bleibt so der Schritt Klasse mit der Verteilung, und „Abbrechen“ nimmt den ganzen Sprung zurück.
 * Ungültiges (null, < 1, nicht mehr unter der jetzigen Stufe) → levelUpRange.
 */
export function resumeLevelUpRange(e: CharEntries, startBase: number | null): LevelRange | null {
  const v = buildView(e);
  const n = characterLevel(v);
  const b = startBase === null || !Number.isFinite(startBase) ? 0 : Math.floor(startBase);
  if (b < 1 || b >= n) return levelUpRange(e);
  const max = Math.min(MAX_LEVEL, Math.max(n, v.released ?? 0));
  const missing = firstMissing(e);
  return { base: b, from: Math.min(missing ?? b + 1, b + 1), max, released: v.released, limitText: limitTextOf(max, v.released) };
}

/**
 * Zahl auf dem Knopf „Aufstieg auf Stufe N“ im Kopf des Bogens (Spieler-App): der Assistent springt gleich bis zur
 * Freigabe, also nennt der Knopf dieselbe Stufe wie sein Kopf (`range.max`). `next` = levelUp.levelUpTarget (nächste
 * bzw. angefangene Stufe); null = kein Knopf.
 */
export function levelUpButtonTo(e: CharEntries, next: number | null): number | null {
  if (next === null) return null;
  const range = levelUpRange(e);
  return range ? Math.max(next, range.max) : next;
}

/**
 * Rahmen im Neubau (Bauassistent, Schritt Klasse): base = 1 (nur Stufe 1 gehört fest dem Bau), höchstens
 * max(Freigabe, vorhandene Stufen) – vom Spielleiter angelegte Stufen bleiben wählbar. null = keine Klasse oder nur
 * Stufe 1 möglich (dann bleibt der Satz „Aufstieg … gibt der Spielleiter frei“).
 */
export function buildLevelRange(e: CharEntries): LevelRange | null {
  const v = buildView(e);
  const n = characterLevel(v);
  if (n < 1) return null;
  const max = Math.min(MAX_LEVEL, Math.max(n, v.released ?? 1));
  if (max <= 1) return null;
  return { base: 1, from: 2, max, released: v.released, limitText: limitTextOf(max, v.released) };
}

// ---------------------------------------------------------------- Verteilung auf Klassen

/** Neue Stufen einer Klasse im Sprung, in der Reihenfolge der Liste (erste Klasse zuerst). */
export interface ClassAlloc {
  cls: string;
  count: number;
}

/** Verteilung, die gerade in den Einträgen steht (Stufen über base, gruppiert nach Klasse in Reihenfolge des ersten Auftretens). */
export function jumpAlloc(e: CharEntries, base: number): ClassAlloc[] {
  return classLevels({ levels: buildView(e).levels.slice(Math.max(0, base)) }).map((c) => ({ cls: c.cls, count: c.level }));
}

const allocSum = (alloc: readonly ClassAlloc[]): number => alloc.reduce((s, a) => s + a.count, 0);

/**
 * Stepper „– Kämpfer 4 +“ bzw. Auswahl „Stufe [7]“: setzt die Zahl neuer Stufen einer Klasse. count 0 nimmt die Klasse
 * aus der Liste, eine neue Klasse (Klasse hinzufügen) kommt ans Ende. Die Summe wird auf `room` (= max − base) gekürzt,
 * indem **diese** Klasse weniger bekommt (nie eine andere verändern).
 */
export function setAllocCount(alloc: readonly ClassAlloc[], cls: string, count: number, room: number): ClassAlloc[] {
  const others = allocSum(alloc.filter((a) => a.cls !== cls));
  const c = Math.max(0, Math.min(Math.floor(count), Math.max(0, room - others)));
  const out: ClassAlloc[] = [];
  let placed = false;
  for (const a of alloc) {
    if (a.cls !== cls) out.push({ ...a });
    else if (!placed) {
      placed = true;
      if (c > 0) out.push({ cls, count: c });
    }
  }
  if (!placed && c > 0) out.push({ cls, count: c });
  return out;
}

/**
 * „+ Klasse hinzufügen“: die Klasse bekommt eine Stufe (hinten angehängt). Ist kein Platz mehr bis zur Freigabe, gibt
 * die zuletzt dazugekommene Klasse mit Stufen eine ab – so geht Hinzufügen immer, nie über `room`. room 0: unverändert.
 */
export function addClassAlloc(alloc: readonly ClassAlloc[], cls: string, room: number): ClassAlloc[] {
  if (room <= 0) return alloc.map((a) => ({ ...a }));
  const have = alloc.find((a) => a.cls === cls)?.count ?? 0;
  let next = alloc.map((a) => ({ ...a }));
  if (allocSum(next) >= room) {
    const i = next.map((a) => a.cls !== cls && a.count > 0).lastIndexOf(true);
    if (i < 0) return next;
    next[i] = { ...next[i]!, count: next[i]!.count - 1 };
    next = next.filter((a) => a.count > 0);
  }
  return setAllocCount(next, cls, have + 1, room);
}

/**
 * Auswahl „Stufe 3 → [7 ▾]“: die Zahl aller neuen Stufen setzen. Mehr Stufen gehen an `main` (die Klasse von
 * `lvl/<base>` bzw. die erste Klasse; fehlt sie in der Liste, kommt sie nach vorn), weniger nimmt von hinten weg (die
 * zuletzt dazugekommene Klasse zuerst). Höchstens `room`.
 */
export function setJumpTotal(alloc: readonly ClassAlloc[], main: string, total: number, room: number): ClassAlloc[] {
  const want = Math.max(0, Math.min(Math.floor(total), room));
  const have = allocSum(alloc);
  if (want === have) return alloc.map((a) => ({ ...a }));
  if (want > have) {
    const add = want - have;
    return alloc.some((a) => a.cls === main) ? alloc.map((a) => (a.cls === main ? { cls: main, count: a.count + add } : { ...a })) : [{ cls: main, count: add }, ...alloc.map((a) => ({ ...a }))];
  }
  let cut = have - want;
  const out = alloc.map((a) => ({ ...a }));
  for (let i = out.length - 1; i >= 0 && cut > 0; i--) {
    const a = out[i]!;
    const take = Math.min(a.count, cut);
    a.count -= take;
    cut -= take;
  }
  return out.filter((a) => a.count > 0);
}

const isObj = (x: Json | undefined): x is { [k: string]: Json } => typeof x === 'object' && x !== null && !Array.isArray(x);
const LEVEL_PATH = /^lvl\/([1-9][0-9]{0,2})$/;

/** Würfe je Klasse im Sprung (Stufen über base), in Reihenfolge: das k-te neue Level von Klasse X → k-ter Wurf. */
export type JumpRolls = Readonly<Record<string, readonly (number | null)[]>>;

export function jumpRolls(e: CharEntries, base: number): Record<string, (number | null)[]> {
  const v = buildView(e);
  const b = Math.max(0, Math.min(Math.floor(base), characterLevel(v)));
  const out: Record<string, (number | null)[]> = {};
  for (const l of v.levels.slice(b)) (out[l.cls] ??= []).push(l.hp);
  return out;
}

/**
 * Gemerkte Würfe auffrischen: wo die Stufe gerade steht, gilt ihr jetziger Wurf (auch ein geleerter), dahinter bleibt
 * der gemerkte – so kommen Würfe beim Senken und Wiedererhöhen der Stufe zurück („Nie Daten verlieren“).
 */
export function keepRolls(kept: JumpRolls, now: JumpRolls): Record<string, (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  for (const cls of new Set([...Object.keys(kept), ...Object.keys(now)])) {
    const a = kept[cls] ?? [];
    const b = now[cls] ?? [];
    out[cls] = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (i < b.length ? (b[i] ?? null) : (a[i] ?? null)));
  }
  return out;
}

/**
 * Den Sprung schreiben: `lvl/<base+1 …>` nach der Verteilung (lückenlos, höchstens `max`), höhere `lvl/*` der Figur
 * werden Grabsteine. Ein Wurf bleibt bei seiner Klasse: das k-te neue Level von Klasse X behält den k-ten vorhandenen
 * Wurf von X im Sprung, sonst den k-ten gemerkten (`kept`, siehe keepRolls), sonst hp null. Stufen ≤ base bleiben
 * unberührt. Unveränderte Pfade fehlen im Ergebnis. Wahlen werden nie gelöscht (verwaist, gelten beim Wiedererhöhen
 * wieder) – wie undoLastLevelChanges.
 */
export function levelJumpChanges(e: CharEntries, base: number, alloc: readonly ClassAlloc[], max: number, kept: JumpRolls = {}): CharChanges {
  const v = buildView(e);
  const b = Math.max(0, Math.min(Math.floor(base), characterLevel(v)));
  const top = Math.min(MAX_LEVEL, Math.max(b, Math.floor(max)));
  const rolls = keepRolls(kept, jumpRolls(e, b));
  const seq: string[] = [];
  for (const a of alloc) for (let i = 0; i < a.count && b + seq.length < top; i++) seq.push(a.cls);
  const used = new Map<string, number>();
  const out: CharChanges = {};
  seq.forEach((cls, i) => {
    const n = b + i + 1;
    const k = used.get(cls) ?? 0;
    used.set(cls, k + 1);
    const hp = rolls[cls]?.[k] ?? null;
    const old = v.levels[n - 1];
    if (old && old.cls === cls && old.hp === hp) return;
    out[B.level(n)] = { cls, hp };
  });
  // Alles darüber wird Grabstein (auch Stufen hinter einer Lücke).
  const end = b + seq.length;
  const graves = Object.entries(e)
    .flatMap(([path, entry]) => {
      const m = LEVEL_PATH.exec(path);
      return m && Number(m[1]) > end && entry.v !== null ? [Number(m[1])] : [];
    })
    .sort((x, y) => x - y);
  for (const n of graves) out[B.level(n)] = null;
  return out;
}

/** Anzeige je Klasse: „Kämpfer 3 → 7“ (from = Klassenstufe bis base, to = danach); neue Klasse from 0. */
export interface AllocRow {
  cls: string;
  title: string;
  from: number;
  to: number;
  hitDie: number;
  newClass: boolean;
  /** Hinweise der Klassenkombination (multiclassHints) – nur Hinweis, nie gesperrt. */
  hints: string[];
  /** Was die neue Klasse gibt (multiclassGains); leer bei schon vorhandenen Klassen. */
  gains: string[];
}

const hitDieOf = (rules: RulesLookup, cls: string): number => {
  const h = headRule(rules.page(cls));
  return h && h.rule.variant === 'class' ? h.rule.hitDie : 0;
};

export function allocRows(rules: RulesLookup, e: CharEntries, base: number): AllocRow[] {
  const levels = buildView(e).levels;
  const b = Math.max(0, Math.min(base, levels.length));
  const before = classLevels({ levels: levels.slice(0, b) });
  const after = classLevels({ levels });
  const order = [...before.map((c) => c.cls), ...after.map((c) => c.cls).filter((c) => !before.some((x) => x.cls === c))];
  const d = order.some((c) => !before.some((x) => x.cls === c)) && b > 0 ? deriveCharacter(rules, entriesUpTo(e, b)) : null;
  return order.map((cls) => {
    const from = before.find((c) => c.cls === cls)?.level ?? 0;
    const to = after.find((c) => c.cls === cls)?.level ?? from;
    const newClass = from === 0 && b > 0;
    return {
      cls,
      title: rules.page(cls)?.title ?? cls,
      from,
      to,
      hitDie: hitDieOf(rules, cls),
      newClass,
      hints: newClass && d ? multiclassHints(rules, d, cls) : [],
      gains: newClass ? multiclassGains(rules, cls) : [],
    };
  });
}

// ---------------------------------------------------------------- Trefferpunkte (immer würfeln)

/** Eine Zeile der TP-Liste: „Stufe 4 · Kämpfer 4 · W10 · Wurf 7 + 2 = 9“. */
export interface HpRow {
  level: number;
  cls: string;
  title: string;
  classLevel: number;
  die: number;
  roll: number | null;
  con: number;
  /** max(1, Wurf + Kon); null ohne Wurf. */
  base: number | null;
  /** „Wurf 12 passt nicht zu W10 (1–10).“ */
  hint: string | null;
}

/**
 * Stufen from … to (ohne Stufe 1, die das Höchste bekommt) mit Wurf. Der Kon-Mod ist für jede Zeile der jetzige
 * (Ableitung der ganzen Figur) – so rechnet auch deriveCharacter das TP-Maximum (eine höhere Konstitution gilt
 * rückwirkend für alle Stufen), damit Stufe 1 + Σ Zeilen genau hp.max ergibt.
 */
export function hpRows(rules: RulesLookup, e: CharEntries, from: number, to: number): HpRow[] {
  const levels = buildView(e).levels;
  const out: HpRow[] = [];
  const d = deriveCharacter(rules, e);
  const con = d.abilities.con.mod ?? 0;
  for (let n = Math.max(2, Math.floor(from)); n <= Math.min(Math.floor(to), levels.length); n++) {
    const entry = levels[n - 1]!;
    const dc = d.classes.find((c) => c.page === entry.cls);
    const die = dc?.hitDie ?? hitDieOf(rules, entry.cls);
    const roll = entry.hp;
    out.push({
      level: n,
      cls: entry.cls,
      title: dc?.title ?? rules.page(entry.cls)?.title ?? entry.cls,
      classLevel: levels.slice(0, n).filter((l) => l.cls === entry.cls).length,
      die,
      roll,
      con,
      base: roll === null ? null : Math.max(1, roll + con),
      hint: roll !== null && die > 0 && (roll < 1 || roll > die) ? `Wurf ${roll} passt nicht zu W${die} (1–${die}).` : null,
    });
  }
  return out;
}

/** Stufen ab 2 mit `hp: null` (aufsteigend) – für „Alle würfeln“ und den Zähler „3 Würfe offen“. */
export function missingHpLevels(e: CharEntries, from = 2): number[] {
  const out: number[] = [];
  buildView(e).levels.forEach((l, i) => {
    const n = i + 1;
    if (n >= Math.max(2, from) && l.hp === null) out.push(n);
  });
  return out;
}

/**
 * „Alle würfeln“: würfelt jede genannte Stufe mit dem Trefferwürfel ihrer Klasse (rollHitDie, `rand` von außen) und
 * gibt alle Würfe als **eine** Änderung zurück (hpRollChanges je Stufe). Den TP-Vorrat legt der Aufrufer mit
 * withHpFollow darüber. Einzelnes Neuwürfeln bleibt hpRollChanges.
 */
export function hpRollAllChanges(rules: RulesLookup, e: CharEntries, levels: readonly number[], rand: () => number): CharChanges {
  const view = buildView(e).levels;
  const out: CharChanges = {};
  for (const n of [...new Set(levels)].sort((x, y) => x - y)) {
    const entry = view[n - 1];
    if (!entry || n < 2) continue;
    const die = hitDieOf(rules, entry.cls);
    if (die <= 0) continue;
    const raw = e[B.level(n)]?.v;
    if (!isObj(raw)) continue;
    Object.assign(out, hpRollChanges(e, n, rollHitDie(die, rand)));
  }
  return out;
}

// ---------------------------------------------------------------- Plan des Sprungs (Merkmale, Zauber, Zusammenfassung gebündelt)

/** Eine Stufe im Bündel: der unveränderte levelUpPlan dieser Stufe, dazu die Überschrift „Stufe 5 · Kämpfer 5“. */
export interface JumpLevel {
  level: number;
  heading: string;
  plan: LevelUpPlan;
  /** Offene Wahlen dieser Stufe (Karten + Unterklasse), für „2 Wahlen offen“ an der Überschrift. */
  open: number;
}

export interface LevelJumpPlan {
  from: number;
  to: number;
  /** Je Stufe from … to der levelUpPlan (Reihenfolge aufsteigend); Stufen ohne Karten bleiben drin (zeigen „nichts zu wählen“). */
  levels: JumpLevel[];
  /** Schritte wie LEVEL_UP_STEPS, `open` über alle Stufen summiert ('class' zählt nichts, 'hp' = fehlende Würfe). */
  steps: { key: LevelUpStep; label: string; open: number }[];
  /** Summe offener Wahlen ohne Würfe („3 Wahlen offen“). */
  openChoices: number;
  /** Klassen mit neuen bzw. wachsenden oder offenen Zauberwahlen im Sprung (je eine SpellPicker-Gruppe, `only`). */
  spellClasses: string[];
  /** Diese Zauberwahlen (nach dem Sprung) – für den Zähler „Neu 3/6“. */
  spells: ChoiceState[];
  /** Zusammenfassung von Stufe from − 1 nach to: „TP 31 → 58“, „Übungsbonus +2 → +3“, Plätze, Attribute, neue Merkmale. */
  summary: string[];
  hints: string[];
}

const isOpen = (c: ChoiceState): boolean => c.missing > 0 && !c.choice.optional;
const stepOpen = (p: LevelUpPlan, key: LevelUpStep): number => p.steps.find((s) => s.key === key)?.open ?? 0;

/** Plan der Stufen from … to (aus levelUpPlan je Stufe; die Zusammenfassung vergleicht from − 1 mit to). */
export function levelJumpPlan(rules: RulesLookup, e: CharEntries, from: number, to: number): LevelJumpPlan {
  const have = characterLevel(buildView(e));
  const f = Math.max(1, Math.floor(from));
  const t = Math.min(Math.floor(to), have);
  const levels: JumpLevel[] = [];
  for (let n = f; n <= t; n++) {
    const plan = levelUpPlan(rules, e, n);
    if (!plan.cls) continue;
    levels.push({ level: n, heading: `Stufe ${n} · ${plan.cls.title} ${plan.cls.classLevel}${plan.cls.newClass ? ' · neue Klasse' : ''}`, plan, open: stepOpen(plan, 'features') });
  }
  const sum = (key: LevelUpStep): number => levels.reduce((s, l) => s + stepOpen(l.plan, key), 0);
  const before = deriveCharacter(rules, entriesUpTo(e, f - 1));
  const after = deriveCharacter(rules, entriesUpTo(e, t));

  // Zauber: neue Zauberwahlen der Klassen im Sprung, dazu solche, deren Zahl mitwächst (Zauberbuch 6 → 14,
  // Zaubertricks 3 → 4) oder die noch offen sind – levelUpPlan zählt je Stufe nur ganz neue Wahlen.
  const jumpClasses = new Set(levels.map((l) => l.plan.cls!.page));
  const beforeCount = new Map(before.choices.map((c) => [c.path, c.count]));
  const spells = after.choices.filter((c) => {
    if (c.choice.from.from !== 'spells' || !c.classPage || !jumpClasses.has(c.classPage)) return false;
    const was = beforeCount.get(c.path);
    return was === undefined || c.count > was || isOpen(c);
  });
  const spellOpen = spells.filter(isOpen).length;
  const steps = LEVEL_UP_STEPS.filter((s) => s.key !== 'spells' || spells.length > 0).map((s) => ({
    ...s,
    open: s.key === 'class' || s.key === 'summary' ? 0 : s.key === 'spells' ? spellOpen : sum(s.key),
  }));
  const spellClasses = [...new Set(spells.map((c) => c.classPage!))];
  const openChoices = sum('features') + spellOpen;

  let summary: string[] = [];
  if (levels.length) {
    const key = (x: GrantedFeature): string => `${x.source}|${x.page}|${x.block ?? ''}|${x.inst ?? ''}`;
    const old = new Set(before.features.map(key));
    // Nach Stufen geordnet: was Stufe 2 bringt, steht vor dem von Stufe 3.
    const titles = [...new Set(levels.flatMap((l) => l.plan.features).filter((x) => x.source !== BASE_SOURCE && !old.has(key(x))).map((x) => x.title))];
    const extra = levels.flatMap((l) => (l.plan.multiclass && l.plan.multiclass.gains.length && l.plan.cls ? [`Übungen von ${l.plan.cls.title} (neue Klasse): ${l.plan.multiclass.gains.join(' · ')}`] : []));
    summary = summaryLines(rules, before, after, f, t, { missing: sum('hp'), newTitles: titles, extra });
  }
  return { from: f, to: Math.max(f, t), levels, steps, openChoices, spellClasses, spells, summary, hints: [...new Set(levels.flatMap((l) => l.plan.hints))] };
}

// ---------------------------------------------------------------- Rücknahme

/**
 * Den ganzen Sprung zurücknehmen („Abbrechen“ bzw. „Sprung zurücknehmen“): `lvl/<base+1 …>` werden Grabsteine, der
 * TP-Vorrat folgt zurück (withHpFollow). Wahlen bleiben gespeichert. base ≥ 1 (Stufe 1 gehört dem Bau).
 */
export function undoJumpChanges(rules: RulesLookup, fields: readonly StatField[], e: CharEntries, base: number): CharChanges {
  const b = Math.max(1, Math.floor(base));
  const graves = Object.entries(e)
    .flatMap(([path, entry]) => {
      const m = LEVEL_PATH.exec(path);
      return m && Number(m[1]) > b && entry.v !== null ? [Number(m[1])] : [];
    })
    .sort((x, y) => x - y);
  const out: CharChanges = {};
  for (const n of graves) out[B.level(n)] = null;
  return withHpFollow(rules, fields, e, out);
}

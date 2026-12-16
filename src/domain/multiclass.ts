/**
 * Klassenkombination nach 5E 2024 (fest eingebaut, Entscheidung 4): Zauberstufe aus den Klassenstufen und die Tabelle
 * der Zauberplätze für Klassenkombinationen. Paktmagie zählt getrennt (eigene Plätze aus der Tabelle des Hexenmeisters).
 * Volle Zauberklasse = alle Stufen, halbe = Hälfte aufgerundet, Drittel = Drittel abgerundet.
 *
 * Welche Klasse wie zählt, steht nicht im Code, sondern im Stufen-Block ihrer Seite (Spalten „Zauberplätze n. Grad“
 * bzw. „Zauberplätze“ und „Grad der Plätze“ für Paktmagie) – so zählt auch eine selbst geschriebene Klasse richtig.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 3). Besitzer: KERN-A.
 */
import { cellOf, type Levels } from './levels';

/** Anteil einer Klasse an der Zauberstufe; 'pact' = Paktmagie (zählt nicht mit), 'none' = zaubert nicht. */
export type CasterShare = 'full' | 'half' | 'third' | 'pact' | 'none';

/**
 * Zauberplätze je Zauberstufe 1–20 (Index 0 = Stufe 1), je Grad 1–9 – die Tabelle für Klassenkombinationen
 * (dieselbe Zahlenreihe wie die einer vollen Zauberklasse).
 */
export const MULTICLASS_SLOTS: readonly (readonly number[])[] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** Plätze einer Zauberstufe (0 = keine): Grad → Anzahl, nur Grade mit Plätzen. */
export function slotsAtCasterLevel(casterLevel: number): { grade: number; max: number }[] {
  const row = MULTICLASS_SLOTS[Math.min(20, Math.floor(casterLevel)) - 1];
  return row ? row.map((max, i) => ({ grade: i + 1, max })).filter((x) => x.max > 0) : [];
}

// ---------------------------------------------------------------- Spalten des Stufen-Blocks

const SLOT_ID = /^srd521-c-slot-([1-9])$/;
/** Wort vor der Zahl, das eine Zauberplatz-Spalte ausweist („Spell Slots per Spell Level 1“, „Zauberplätze 1. Grad“). */
const SLOT_WORD = /spell\s*slots?|slots?\b|zauberpl(?:ä|ae)tze|pl(?:ä|ae)tze/i;

/**
 * Grad einer Zauberplatz-Spalte nach ihrem Namen: „Zauberplätze 1. Grad“, „1“, „1st“, „1.“, „Spell Slots per Spell
 * Level 1st“ (eingefügte Tabellen aus D&D Beyond oder einem PDF). null = keine Zauberplatz-Spalte.
 */
export function slotGradeOfName(name: string): number | null {
  const t = name.trim().replace(/\s+/g, ' ');
  const m = /^(?:(.*?) )?([1-9])(?:st|nd|rd|th|\.)?(?: (?:grad(?:es)?|level))?$/i.exec(t);
  if (!m) return null;
  const pre = m[1] ?? '';
  return pre === '' || SLOT_WORD.test(pre) ? Number(m[2]) : null;
}

/** Spalten „Zauberplätze n. Grad“ eines Stufen-Blocks (feste SRD-Kennung oder Name, auch englisch eingefügt). */
export function slotColumns(l: Levels): { grade: number; id: string }[] {
  return l.columns.flatMap((c) => {
    const m = SLOT_ID.exec(c.id);
    const grade = m ? Number(m[1]) : slotGradeOfName(c.name);
    return grade !== null ? [{ grade, id: c.id }] : [];
  });
}

const PACT_LEVEL = /^(?:grad der plätze|slot level)$/i;
const PACT_COUNT = /^(?:zauberplätze|spell slots|pact slots)$/i;

/** Paktmagie: Spalten „Zauberplätze“ (Anzahl) und „Grad der Plätze“ (auch „Spell Slots“/„Slot Level“); null = keine Paktmagie. */
export function pactColumns(l: Levels): { count: string; level: string } | null {
  const level = l.columns.find((c) => c.id === 'srd521-c-slot-level' || PACT_LEVEL.test(c.name.trim()));
  if (!level) return null;
  const count = l.columns.find((c) => c.id === 'srd521-c-pact-slots' || (PACT_COUNT.test(c.name.trim()) && c.id !== level.id));
  return count ? { count: count.id, level: level.id } : null;
}

/** Zahl einer Zelle („3“, 3, „3 (Bonus)“ → 3; sonst 0). */
export function cellNumber(l: Levels, level: number, col: string): number {
  const c = cellOf(l, level, col);
  return typeof c === 'number' ? c : typeof c === 'string' && /^\s*\d+/.test(c) ? parseInt(c, 10) : 0;
}

/** Plätze eines Stufen-Blocks auf einer Klassenstufe (nur Grade mit Plätzen, aufsteigend). */
export function tableSlots(l: Levels, classLevel: number): { grade: number; max: number }[] {
  return slotColumns(l)
    .sort((x, y) => x.grade - y.grade)
    .map((c) => ({ grade: c.grade, max: cellNumber(l, classLevel, c.id) }))
    .filter((x) => x.max > 0);
}

/**
 * Anteil einer Klasse nach ihrem Stufen-Block (höchster Grad mit Plätzen über alle Stufen: 6+ voll, 5 halb, darunter
 * Drittel; nur Spalten „Grad der Plätze“ = Paktmagie; keine Plätze = none). Unterklassen mit eigenem Stufen-Block
 * (Drittel) zählen über die Klasse, sobald die Unterklasse gewählt ist (siehe classCasting).
 */
export function casterShareOf(levels: Levels | null | undefined): CasterShare {
  if (!levels) return 'none';
  const cols = slotColumns(levels);
  const used = cols.filter((c) => levels.rows.some((r) => {
    const v = r.cells[c.id];
    return (typeof v === 'number' && v > 0) || (typeof v === 'string' && /^\s*[1-9]/.test(v));
  }));
  if (used.length) {
    const top = Math.max(...used.map((c) => c.grade));
    return top >= 6 ? 'full' : top === 5 ? 'half' : 'third';
  }
  return pactColumns(levels) ? 'pact' : 'none';
}

/** Zauberstufe einer Klassenkombination: Σ voll + ⌈halb/2⌉ + ⌊drittel/3⌋ (5E 2024, je Klasse gerundet). */
export function multiclassCasterLevel(classes: readonly { level: number; share: CasterShare }[]): number {
  return classes.reduce((n, c) => {
    const l = Math.max(0, Math.floor(c.level));
    switch (c.share) {
      case 'full':
        return n + l;
      case 'half':
        return n + Math.ceil(l / 2);
      case 'third':
        return n + Math.floor(l / 3);
      default:
        return n;
    }
  }, 0);
}

/** Wie eine Klasse der Figur zaubert: Anteil und der Stufen-Block, der zählt (Klasse oder gewählte Unterklasse). */
export interface ClassCasting {
  page: string;
  level: number;
  share: CasterShare;
  /** Stufen-Block mit den Plätzen (bei Paktmagie der mit den Paktspalten); null = zaubert nicht. */
  table: Levels | null;
}

/**
 * Anteil einer Klasse samt Unterklasse: hat die Klasse selbst keine Plätze, zählt der Stufen-Block der gewählten
 * Unterklasse (Drittel-Zauberer wie „Arkaner Ritter“), sonst die Klasse.
 */
export function classCasting(c: { page: string; level: number }, classLevels: Levels | null | undefined, subclassLevels?: Levels | null): ClassCasting {
  const own = casterShareOf(classLevels);
  if (own !== 'none') return { page: c.page, level: c.level, share: own, table: classLevels ?? null };
  const sub = casterShareOf(subclassLevels);
  if (sub !== 'none') return { page: c.page, level: c.level, share: sub, table: subclassLevels ?? null };
  return { page: c.page, level: c.level, share: 'none', table: null };
}

/**
 * Zauberplätze der Figur (ohne Paktmagie). Eine Klasse mit Plätzen: ihre eigene Tabelle auf ihrer Stufe. Zwei oder
 * mehr: Zauberstufe nach multiclassCasterLevel, Plätze aus MULTICLASS_SLOTS. `casterLevel` = 0, wenn es keine gibt.
 */
export function multiclassSlots(classes: readonly ClassCasting[]): { casterLevel: number; multi: boolean; slots: { grade: number; max: number }[] } {
  const casters = classes.filter((c) => c.table && (c.share === 'full' || c.share === 'half' || c.share === 'third'));
  if (casters.length === 0) return { casterLevel: 0, multi: false, slots: [] };
  if (casters.length === 1) {
    const c = casters[0]!;
    return { casterLevel: multiclassCasterLevel([c]), multi: false, slots: tableSlots(c.table!, c.level) };
  }
  const at = multiclassCasterLevel(casters);
  return { casterLevel: at, multi: true, slots: slotsAtCasterLevel(at) };
}

/** Paktmagie je Klasse mit Paktspalten: Anzahl und Grad der Plätze (zählt nie mit den übrigen Plätzen zusammen). */
export function pactSlots(classes: readonly ClassCasting[]): { max: number; level: number } | null {
  let out: { max: number; level: number } | null = null;
  for (const c of classes) {
    const pact = c.table ? pactColumns(c.table) : null;
    if (!c.table || !pact) continue;
    const max = cellNumber(c.table, c.level, pact.count);
    if (max <= 0) continue;
    const level = cellNumber(c.table, c.level, pact.level);
    // Zwei Klassen mit Paktmagie gibt es im SRD nicht; dann zählt die mit den meisten Plätzen.
    if (!out || max > out.max) out = { max, level };
  }
  return out;
}

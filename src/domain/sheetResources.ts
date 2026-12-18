/**
 * Vorräte am Bogen (Vorbild D&D Beyond, nur Abläufe): eine verbrauchte Nutzung gegen einen Zauberplatz oder einen anderen
 * Vorrat zurückholen ('refill'), Zauberplätze bis zu einer Summe von Graden zurückholen ('recover': Arkane Erholung,
 * Natürliche Erholung, Magische Raffinesse), Punkte und Plätze umwandeln ('convert': Quelle der Magie), einen Vorrat bei
 * der Initiative auffüllen ('initiative': Überlegene Inspiration, Perfekter Fokus) und Möglichkeiten mit Preis einsetzen
 * (Metamagie, Schlaghagel, Untote vertreiben).
 *
 * Rein gerechnet aus `SheetPlay` (domain/sheetPlay) – jede Eingabe wird zu `CharChanges` (Pfad → Wert, null = löschen),
 * dazu ruhige Hinweise. Nichts sperrt: fehlt ein freier Platz oder reicht der Vorrat nicht, geht es trotzdem, der Bogen
 * zeigt nur einen Hinweis. `undoChanges` liefert das Gegenstück, damit jeder Knopf ein „Rückgängig“ hat.
 */
import type { CharEntries } from './charDoc';
import type { CharChanges } from './sheet';
import { PLAY, trackerChanges, type ActionRow, type ResourceRow, type SheetPlay, type SlotKey, type Tracker } from './sheetPlay';

export interface ResourcePlan {
  changes: CharChanges;
  hints: string[];
}

/** Ein Platz zur Auswahl: Grad (bzw. Paktmagie mit ihrem Grad), Zähler, frei und verbraucht. */
export interface SlotOption {
  grade: SlotKey;
  /** Zaubergrad (bei Paktmagie der Grad der Paktplätze). */
  level: number;
  label: string;
  tracker: Tracker;
  free: number;
  used: number;
}

type Play = Pick<SheetPlay, 'spells' | 'slotExtra'>;
type Refill = Extract<ResourceRow, { kind: 'refill' }>;
type Recover = Extract<ResourceRow, { kind: 'recover' }>;
type Convert = Extract<ResourceRow, { kind: 'convert' }>;
type Initiative = Extract<ResourceRow, { kind: 'initiative' }>;

const left = (t: Pick<Tracker, 'max' | 'used'>): number => Math.max(0, t.max - t.used);

/** Alle Plätze des Bogens (Grad 1–9, dann Paktmagie). */
export function slotOptions(play: Play): SlotOption[] {
  const out: SlotOption[] = [];
  for (const lv of play.spells.levels) {
    const t = lv.slots;
    if (!t || lv.level === 0) continue;
    out.push({ grade: lv.level as SlotKey, level: lv.level, label: `${lv.level}. Grad`, tracker: t, free: left(t), used: t.used });
  }
  const p = play.spells.pact;
  if (p) out.push({ grade: 'pact', level: play.spells.pactLevel || 1, label: play.spells.pactLevel ? `Paktmagie (${play.spells.pactLevel}. Grad)` : 'Paktmagie', tracker: p, free: left(p), used: p.used });
  return out;
}

const merge = (...parts: CharChanges[]): CharChanges => Object.assign({}, ...parts);

// ---------------------------------------------------------------- Nutzung zurückholen

/** „Platz ab 3. Grad“, „Paktmagie-Platz“, „2 Zaubereipunkte“ – womit zurückgeholt wird. */
export function refillVia(row: Refill): string {
  if (row.slotMin !== undefined) return row.pact ? 'Paktmagie-Platz' : row.slotMin > 1 ? `Platz ab ${row.slotMin}. Grad` : 'Zauberplatz';
  return `${row.cost} × ${row.pool?.label ?? 'Vorrat'}`;
}

/** Plätze, mit denen sich zurückholen lässt (Grad ≥ `slotMin`; bei `pact` nur Paktmagie). Freie zuerst. */
export function refillSlots(row: Refill, play: Play): SlotOption[] {
  if (row.slotMin === undefined) return [];
  const all = slotOptions(play).filter((o) => o.level >= row.slotMin! && (!row.pact || o.grade === 'pact'));
  return [...all.filter((o) => o.free > 0), ...all.filter((o) => o.free <= 0)];
}

/** Standardwahl: der niedrigste freie Platz, der reicht; null = keiner. */
export function refillDefaultSlot(row: Refill, play: Play): SlotKey | null {
  const free = refillSlots(row, play).filter((o) => o.free > 0).sort((a, b) => a.level - b.level);
  return free[0]?.grade ?? null;
}

/**
 * Zurückholen: `target` um `amount` weniger verbraucht; bezahlt mit einem Platz (`grade`, Vorgabe der niedrigste freie,
 * der reicht) bzw. `cost` aus dem Vorrat. Ist nichts verbraucht, ändert sich nichts.
 */
export function refillPlan(row: Refill, play: Play, grade?: SlotKey | null): ResourcePlan {
  const hints: string[] = [];
  if (row.target.used <= 0) return { changes: {}, hints: ['Nichts verbraucht – nichts zurückzuholen.'] };
  const changes = trackerChanges(row.target, Math.max(0, row.target.used - row.amount));
  if (row.slotMin !== undefined) {
    const pick = grade ?? refillDefaultSlot(row, play);
    const opt = slotOptions(play).find((o) => o.grade === pick);
    if (!opt) {
      hints.push(`Kein Zauberplatz ${row.slotMin > 1 ? `ab dem ${row.slotMin}. Grad ` : ''}auf dem Bogen – Platz selbst abziehen.`);
      return { changes, hints };
    }
    if (opt.level < row.slotMin) hints.push(`Der Platz sollte mindestens den ${row.slotMin}. Grad haben.`);
    if (opt.free <= 0) hints.push(`Kein freier Platz (${opt.label}).`);
    return { changes: merge(changes, trackerChanges(opt.tracker, opt.used + 1)), hints };
  }
  if (!row.pool) {
    hints.push('Vorrat fehlt auf dem Bogen – selbst abziehen.');
    return { changes, hints };
  }
  if (left(row.pool) < row.cost) hints.push(`Nicht genug ${row.pool.label} übrig.`);
  return { changes: merge(changes, trackerChanges(row.pool, row.pool.used + row.cost)), hints };
}

// ---------------------------------------------------------------- Zauberplätze zurückholen

/** Plätze, die zurückkommen können: verbraucht, Grad höchstens `maxLevel`; bei `pact` nur Paktmagie, sonst ohne sie. */
export function recoverSlots(row: Recover, play: Play): SlotOption[] {
  return slotOptions(play).filter((o) => (row.pact ? o.grade === 'pact' : o.grade !== 'pact') && o.level <= row.maxLevel && o.used > 0);
}

/** Summe, die eine Auswahl zählt: Grade (bei Paktmagie zählt jeder Platz eins – „Anzahl“). */
export function recoverTotal(row: Recover, play: Play, picks: Partial<Record<SlotKey, number>>): number {
  let n = 0;
  for (const o of slotOptions(play)) {
    const k = Math.max(0, Math.floor(picks[o.grade] ?? 0));
    n += row.pact ? k : k * o.level;
  }
  return n;
}

/** Vorschlag: die höchsten verbrauchten Plätze zuerst, bis die Summe erreicht ist. */
export function recoverDefault(row: Recover, play: Play): Partial<Record<SlotKey, number>> {
  const out: Partial<Record<SlotKey, number>> = {};
  let budget = row.budget;
  for (const o of [...recoverSlots(row, play)].sort((a, b) => b.level - a.level)) {
    const step = row.pact ? 1 : o.level;
    const k = Math.min(o.used, Math.floor(budget / step));
    if (k > 0) {
      out[o.grade] = k;
      budget -= k * step;
    }
  }
  return out;
}

/**
 * Plätze zurückholen: je Grad so viele weniger verbraucht (höchstens die verbrauchten), die Nutzung des Merkmals und der
 * Preis aus einem anderen Vorrat werden verbraucht. Über der Summe oder über dem Höchstgrad: nur ein Hinweis.
 */
export function recoverPlan(row: Recover, play: Play, picks: Partial<Record<SlotKey, number>>): ResourcePlan & { total: number } {
  const hints: string[] = [];
  const changes: CharChanges = {};
  for (const o of slotOptions(play)) {
    const k = Math.min(o.used, Math.max(0, Math.floor(picks[o.grade] ?? 0)));
    if (k <= 0) continue;
    if (row.pact ? o.grade !== 'pact' : o.grade === 'pact') hints.push(`${o.label} gehört nicht zu diesem Merkmal.`);
    else if (o.level > row.maxLevel) hints.push(`Plätze über dem ${row.maxLevel}. Grad kommen so nicht zurück.`);
    Object.assign(changes, trackerChanges(o.tracker, o.used - k));
  }
  const total = recoverTotal(row, play, picks);
  if (total > row.budget) hints.push(`Mehr als erlaubt: ${total} statt höchstens ${row.budget}.`);
  if (Object.keys(changes).length === 0) return { changes, hints: [...hints, 'Keine Plätze gewählt.'], total };
  if (row.uses) {
    if (left(row.uses) <= 0) hints.push(`${row.uses.label}: schon verbraucht – erst nach einer Langen Rast wieder.`);
    Object.assign(changes, trackerChanges(row.uses, row.uses.used + 1));
  }
  if (row.pool && row.cost > 0) {
    if (left(row.pool) < row.cost) hints.push(`Nicht genug ${row.pool.label} übrig.`);
    Object.assign(changes, trackerChanges(row.pool, row.pool.used + row.cost));
  }
  return { changes, hints, total };
}

// ---------------------------------------------------------------- Punkte und Plätze umwandeln

/** Grade, die sich aus Punkten erschaffen lassen, mit Kosten und Hinweis zur Mindeststufe. */
export function convertSteps(row: Convert): { level: number; cost: number; hint: string }[] {
  return row.table.map((x) => ({ level: x.level, cost: x.cost, hint: x.minLevel && row.classLevel < x.minLevel ? `erst ab Stufe ${x.minLevel}` : '' }));
}

/** Platz verbrauchen → so viele Punkte wie sein Grad zurück (höchstens bis zur Höchstzahl). */
export function convertToPointsPlan(row: Convert, play: Play, grade: SlotKey): ResourcePlan {
  const hints: string[] = [];
  const opt = slotOptions(play).find((o) => o.grade === grade);
  if (!row.pool) return { changes: {}, hints: ['Vorrat fehlt auf dem Bogen.'] };
  if (!opt) return { changes: {}, hints: ['Diesen Platz gibt es auf dem Bogen nicht.'] };
  if (opt.free <= 0) hints.push(`Kein freier Platz (${opt.label}).`);
  const gain = opt.level;
  if (row.pool.used < gain) hints.push(`Mehr als die Höchstzahl an ${row.pool.label} geht nicht – ${gain - row.pool.used} verfallen.`);
  return { changes: merge(trackerChanges(opt.tracker, opt.used + 1), trackerChanges(row.pool, Math.max(0, row.pool.used - gain))), hints };
}

/**
 * Punkte → Platz des Grades `level` nach der Tabelle. Ist ein Platz dieses Grades verbraucht, kommt er zurück; sonst
 * entsteht ein zusätzlicher (PLAY.slotExtra), der mit der Langen Rast verschwindet.
 */
export function convertToSlotPlan(row: Convert, play: Play, level: number): ResourcePlan {
  const hints: string[] = [];
  const step = row.table.find((x) => x.level === level);
  if (!row.pool) return { changes: {}, hints: ['Vorrat fehlt auf dem Bogen.'] };
  if (!step) return { changes: {}, hints: [`Plätze des ${level}. Grades lassen sich so nicht erschaffen.`] };
  if (step.minLevel && row.classLevel < step.minLevel) hints.push(`Nach der Tabelle erst ab Stufe ${step.minLevel}.`);
  if (left(row.pool) < step.cost) hints.push(`Nicht genug ${row.pool.label} übrig (${step.cost} nötig).`);
  const changes = trackerChanges(row.pool, row.pool.used + step.cost);
  const opt = slotOptions(play).find((o) => o.grade === level);
  if (opt && opt.used > 0) return { changes: merge(changes, trackerChanges(opt.tracker, opt.used - 1)), hints };
  const g = level as SlotKey;
  const extra = play.slotExtra?.[g] ?? 0;
  return { changes: merge(changes, { [PLAY.slotExtra(g)]: extra + 1 }), hints: [...hints, 'Zusätzlicher Platz – verschwindet mit der Langen Rast.'] };
}

// ---------------------------------------------------------------- Bei Initiative auffüllen

/** Auffüllen bis `refillTo` übrig (nie mehr als die Höchstzahl); sind schon so viele übrig, ändert sich nichts. */
export function initiativePlan(row: Initiative): ResourcePlan {
  const want = Math.min(row.target.max, row.refillTo);
  if (left(row.target) >= want) return { changes: {}, hints: [`Schon ${left(row.target)} übrig.`] };
  return { changes: trackerChanges(row.target, row.target.max - want), hints: [] };
}

/** Alle Auffüllungen auf einmal („Initiative gewürfelt“). */
export function initiativeAllPlan(rows: readonly ResourceRow[]): ResourcePlan {
  const out: ResourcePlan = { changes: {}, hints: [] };
  for (const r of rows) {
    if (r.kind !== 'initiative') continue;
    const p = initiativePlan(r);
    Object.assign(out.changes, p.changes);
  }
  return out;
}

// ---------------------------------------------------------------- Möglichkeit mit Preis

/** „2 Zaubereipunkte“, „1 × Göttliche Macht fokussieren“; '' = ohne Preis. */
export function optionCostText(row: Pick<ActionRow, 'cost' | 'uses'>): string {
  if (!row.cost || !row.uses) return '';
  return `${row.cost} × ${row.uses.label}`;
}

/** Einsetzen: `cost` aus dem Vorrat; reicht er nicht, nur ein Hinweis. */
export function optionUsePlan(row: Pick<ActionRow, 'cost' | 'uses' | 'title'>): ResourcePlan {
  if (!row.uses || !row.cost) return { changes: {}, hints: [] };
  const hints = left(row.uses) < row.cost ? [`Nicht genug ${row.uses.label} übrig.`] : [];
  return { changes: trackerChanges(row.uses, row.uses.used + row.cost), hints };
}

// ---------------------------------------------------------------- Rückgängig

/** Das Gegenstück eines Bündels: jeder Pfad bekommt seinen Wert von vorher (fehlte er, wird er gelöscht). */
export function undoChanges(entries: CharEntries, changes: CharChanges): CharChanges {
  const out: CharChanges = {};
  for (const path of Object.keys(changes)) out[path] = entries[path]?.v ?? null;
  return out;
}

/** Zeilen dieser Art, die an einem Zähler hängen (gleicher Pfad) – für Knöpfe an der Zeile des Zählers. */
export function resourcesAt(rows: readonly ResourceRow[] | undefined, t: Pick<Tracker, 'path'> | null): ResourceRow[] {
  if (!t || !rows) return [];
  return rows.filter((r) => (r.kind === 'refill' || r.kind === 'initiative' ? r.target.path === t.path : r.kind === 'convert' ? r.pool?.path === t.path : false));
}

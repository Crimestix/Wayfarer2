/**
 * Würfe am Bogen: welche Wurfart für Attribut, Rettungswurf, Fertigkeit, Initiative und Konzentration gilt, welches
 * kurze Zeichen daneben steht, und was eine Wirkung zum Würfeln ergibt (mehrere Schadensteile, Strahlen, Geschosse).
 * Die Teile in src/sheet zeigen nur; geworfen wird in CharacterSheet mit rollD20 und rollDice. Rein.
 */
import { openCheckChanges } from './running';
import { SKILLS, type AbilityRow, type CharChanges, type HpState, type RollMark, type RollMode, type SheetModel, type SkillRow } from './sheet';
import { damageRollExpr, effectParts, effectViewAt, rowForCast, type CastOption } from './sheetActions';
import { concentrationDc, parseDice, playRollMode, type AttackRow, type ConcentrationState, type D20Roll, type SheetPlay, type SpellRow } from './sheetPlay';

type Play = Pick<SheetPlay, 'conditions' | 'penalties' | 'rollDice'>;

export const abilityRollMode = (play: Play, row: Pick<AbilityRow, 'key' | 'checkAdv'>): RollMode => playRollMode(play, { kind: 'check', ability: row.key, marks: row.checkAdv ?? [] });

export const saveRollMode = (play: Play, row: Pick<AbilityRow, 'key' | 'saveAdv'>): RollMode => playRollMode(play, { kind: 'save', ability: row.key, marks: row.saveAdv ?? [] });

export function skillRollMode(play: Play, row: Pick<SkillRow, 'key' | 'adv'>): RollMode {
  const ability = SKILLS.find((x) => x.key === row.key)?.ability;
  return playRollMode(play, { kind: 'check', skill: row.key, marks: row.adv ?? [], ...(ability ? { ability } : {}) });
}

export const initiativeRollMode = (play: Play, marks: readonly RollMark[] | undefined): RollMode => playRollMode(play, { kind: 'initiative', marks: marks ?? [] });

/** Konstitutionsrettungswurf für die Konzentration: ein Vorteil „für die Konzentration“ gilt hier ohne Einschränkung. */
export function concentrationRollMode(play: Play, row: Pick<AbilityRow, 'key' | 'saveAdv'>): RollMode {
  const marks = (row.saveAdv ?? []).map((m) => (m.note && /konzentr|concentrat/i.test(m.note) ? { source: m.source } : m));
  return playRollMode(play, { kind: 'save', ability: row.key, marks });
}

/**
 * SG des Rettungswurfs, den dieser Schaden verlangt; null = keine Konzentration, kein Schaden, ohnehin 0 TP oder ein
 * Merkmal hält diese Konzentration gegen Schaden (Unermüdlicher Jäger beim Zeichen des Jägers).
 */
export function concentrationCheck(play: Pick<SheetPlay, 'concentration' | 'concentrationKeep'>, hp: HpState | null, damage: number): number | null {
  if (!play.concentration || play.concentrationKeep?.[play.concentration.id] !== undefined || damage <= 0 || !hp || hp.cur + hp.temp - damage <= 0) return null;
  return concentrationDc(damage);
}

/** Wurf als Text für die Meldung: steht der Grund darunter, wird „(Nachteil)“ bzw. „automatisch“ nicht doppelt genannt. */
export const rollText = (roll: Pick<D20Roll, 'text'>, mode: Pick<RollMode, 'hint'> | undefined): string => (mode?.hint ? roll.text.replace(/ \((?:Vorteil|Nachteil)\)| automatisch$/, '') : roll.text);

/** Zeichen neben einem Wert; `cond` = gilt nur unter einer Bedingung (blasser). */
export interface RollSign {
  text: 'V' | 'N' | 'V/N' | 'V*' | 'N*' | '✕';
  cond: boolean;
  hint: string;
}

/** „V“ Vorteil, „N“ Nachteil, „V/N“ heben sich auf, „✕“ scheitert, mit Stern nur unter einer Bedingung; null = nichts. */
export function rollSign(mode: RollMode | undefined): RollSign | null {
  if (!mode) return null;
  const sign = (text: RollSign['text'], cond = false): RollSign => ({ text, cond, hint: mode.hint });
  if (mode.way === 'fail') return sign('✕');
  if (mode.way === 'advantage') return sign('V');
  if (mode.way === 'disadvantage') return sign('N');
  if (mode.advantage.length) return sign('V/N');
  if (!mode.notes.length) return null;
  return sign(mode.notes.some((n) => /: Vorteil \(/.test(n)) ? 'V*' : 'N*', true);
}

/** Ein Wurf einer Wirkung: Aufschrift, Schadensart, Ausdruck zum Würfeln (null = feste Zahl) und wann er gilt. */
export interface EffectRoll {
  text: string;
  type: string;
  expr: string | null;
  note: string;
}

/** Dieselben Würfel mehrmals zusammen: „1W4+1“ und 3 → „3W4+3“; nicht lesbar = unverändert. */
export function timesDice(dice: string, n: number): string {
  const d = parseDice(dice);
  if (!d || n <= 1) return dice;
  const bonus = d.bonus * n;
  return d.dice.map((x) => `${x.count * n}W${x.sides}`).join('+') + (bonus === 0 ? '' : `${bonus > 0 ? '+' : '−'}${Math.abs(bonus)}`);
}

/**
 * Was die Wirkung eines Zaubers auf einem Grad zu würfeln gibt. Strahlen mit Angriffswurf zählen einzeln („je Strahl“),
 * Geschosse ohne Angriff fallen zusammen in einen Wurf. Späterer oder bedingter Schaden ist ein eigener Wurf.
 */
export function effectRolls(row: Pick<SpellRow, 'views' | 'level' | 'effect' | 'toHit'>, level: number): EffectRoll[] {
  const v = effectViewAt(row, level);
  if (!v) {
    const { dice, type } = effectParts(row.effect);
    return row.effect.trim() ? [{ text: dice || row.effect.trim(), type: dice ? type : '', expr: dice ? damageRollExpr(dice) : null, note: '' }] : [];
  }
  const out: EffectRoll[] = [];
  if (v.dice) {
    const together = v.shots && !row.toHit ? timesDice(v.dice, v.shots.count) : v.dice;
    const kind = v.shots ? (row.toHit ? `${v.type} je Strahl` : `${v.type} · ${v.shots.label}`) : v.type;
    out.push({ text: together, type: kind.trim(), expr: damageRollExpr(together), note: '' });
  }
  for (const x of v.more) if (x.dice) out.push({ text: x.dice, type: x.type, expr: damageRollExpr(x.dice), note: x.note });
  return out;
}

/** Heilung bzw. temporäre TP als Wirkung – dann bietet der Wurf „Auf mich“ an. */
export type GainKind = 'heal' | 'temp';
export const gainKind = (type: string): GainKind | null => (/^Heilung/.test(type) ? 'heal' : /^temporäre TP/.test(type) ? 'temp' : null);

/**
 * Was ein gerade gewirkter Heilzauber der eigenen Figur geben kann, so wie er gewirkt wurde (Grad, ohne Platz): Würfel
 * (`expr`) oder eine feste Zahl (`amount`, Unholdische Vitalität 12); null = keine Heilung.
 */
export function castGain(row: SpellRow, opt: CastOption): { kind: GainKind; text: string; expr: string | null; amount: number | null } | null {
  const main = effectRolls(rowForCast(row, opt), opt.level)[0];
  const kind = main && main.note === '' ? gainKind(main.type) : null;
  if (!main || !kind) return null;
  const amount = /^\d+$/.test(main.text) ? Number(main.text) : null;
  return { kind, text: main.text, expr: amount === null ? main.expr : null, amount };
}

/** Schaden eines Angriffs, der bei einem kritischen Treffer doppelte Würfel hat (nicht: Rettungswurf, Odem, fester Schaden). */
export const canCrit = (row: Pick<AttackRow, 'toHit' | 'rider' | 'kindLabel' | 'damage'>): boolean => damageRollExpr(row.damage) !== null && (row.toHit !== null || (row.rider === true && row.kindLabel !== 'Schaden'));

/** Ausgang des Rettungswurfs: hält die Konzentration? */
/**
 * Knopf für die offenen Rettungswürfe zur Konzentration: jeder Schaden verlangt seinen eigenen Wurf, der älteste zuerst.
 */
export const concentrationCheckText = (open: readonly number[]): string => (open.length ? `Kon-Rettung SG ${open[0]}${open.length > 1 ? ` (noch ${open.length - 1})` : ''}` : '');

/** Schaden nehmen samt dem Rettungswurf, den er verlangt – die offenen Würfe werden gespeichert (Neuladen, zweites Gerät). */
export function damageWithCheck(play: Pick<SheetPlay, 'concentration' | 'concentrationKeep'>, hp: HpState, amount: number, changes: CharChanges): CharChanges {
  const dc = concentrationCheck(play, hp, amount);
  return dc === null || !play.concentration ? changes : { ...changes, ...openCheckChanges(play.concentration.id, [...play.concentration.checks, dc]) };
}

/** Der älteste offene Rettungswurf ist erledigt (gehalten, am Tisch geworfen oder erlassen). */
export const checkDoneChanges = (now: Pick<ConcentrationState, 'id' | 'checks'>): CharChanges => openCheckChanges(now.id, now.checks.slice(1));

/** Ein passiver Wert mit dem, was Vorteil und Nachteil daran ändern (SRD 5.2.1: +5 bzw. −5). */
export interface PassiveValue {
  key: string;
  label: string;
  text: string;
  /** „−5 Vergiftet“; '' = nichts. */
  why: string;
}

/** Die drei passiven Werte; eine eigene Passive Wahrnehmung bleibt, wie eingetragen. */
export function passiveValues(m: Pick<SheetModel, 'senses' | 'skills' | 'singles' | 'view'>, play: Play): PassiveValue[] {
  return m.senses.map((x) => {
    const own = x.key === 'perception' && m.singles.passive && m.singles.passive.field.type !== 'formula' && m.view.values[m.singles.passive.field.id] !== undefined;
    const row = m.skills.find((s) => s.key === x.key);
    const n = /^\d+$/.test(x.text) ? Number(x.text) : null;
    const mode = row && !own && n !== null ? skillRollMode(play, row) : null;
    if (!mode || n === null || (mode.way !== 'advantage' && mode.way !== 'disadvantage')) return { ...x, why: '' };
    const up = mode.way === 'advantage';
    return { ...x, text: String(n + (up ? 5 : -5)), why: `${up ? '+5' : '−5'} ${(up ? mode.advantage : mode.disadvantage).join(', ')}` };
  });
}

export const concentrationHeld = (roll: Pick<D20Roll, 'way' | 'total'>, dc: number): boolean => roll.way !== 'fail' && roll.total >= dc;

/**
 * Knopf für den Aufstieg im Kopf des Bogens: sagt, was wirklich ansteht – aufsteigen, einen angefangenen Aufstieg
 * fortsetzen oder einen fehlenden TP-Wurf nachholen. Rein.
 */
import { buildView, characterLevel, MAX_LEVEL } from './build';
import type { CharEntries } from './charDoc';
import { missingHpLevels } from './levelJump';

export interface LevelUpButton {
  /** Stufe, um die es geht. */
  to: number;
  text: string;
  /** Kurz für das Handy. */
  short: string;
}

/** Ist der gemerkte Aufstieg (Ausgangsstufe) noch offen? */
export const jumpOpen = (e: CharEntries, startBase: number | null): startBase is number => startBase !== null && startBase >= 1 && startBase < characterLevel(buildView(e));

export function levelUpButton(e: CharEntries, startBase: number | null): LevelUpButton | null {
  const n = characterLevel(buildView(e));
  if (n < 1) return null;
  if (jumpOpen(e, startBase)) return { to: n, text: `Aufstieg auf Stufe ${n} fortsetzen`, short: 'Fortsetzen' };
  const missing = missingHpLevels(e);
  if (missing.length === 1) return { to: missing[0]!, text: `TP für Stufe ${missing[0]} würfeln`, short: 'TP würfeln' };
  if (missing.length > 1) return { to: missing[0]!, text: `TP für ${missing.length} Stufen würfeln`, short: 'TP würfeln' };
  return n < MAX_LEVEL ? { to: n + 1, text: `Aufstieg auf Stufe ${n + 1}`, short: `Auf Stufe ${n + 1}` } : null;
}

const HP_HINT = /^Stufe \d+: TP-Wurf fehlt\.$/;

/** Hinweise der Ableitung trennen: fehlende TP-Würfe gehören unter die TP, der Rest ans Ende des Bogens. */
export function splitHpHints(hints: readonly string[]): { hp: string | null; rest: string[] } {
  const levels = hints.filter((h) => HP_HINT.test(h)).map((h) => /\d+/.exec(h)![0]);
  const rest = hints.filter((h) => !HP_HINT.test(h));
  if (!levels.length) return { hp: null, rest };
  return { hp: levels.length === 1 ? `Der TP-Wurf für Stufe ${levels[0]} fehlt noch.` : `Die TP-Würfe für die Stufen ${levels.slice(0, -1).join(', ')} und ${levels[levels.length - 1]} fehlen noch.`, rest };
}

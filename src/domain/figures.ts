/**
 * Mehrere Figuren eines Spielers in der App: anlegen, wechseln, weglegen und zurückholen. Weggelegt ist nur ein Eintrag
 * der Figur (`st/archived`) – gelöscht wird nie etwas, und der Spielleiter sieht sie weiter. Rein.
 */
import type { CharEntries } from './charDoc';
import { CHARS_PER_PLAYER } from './playerProtocol';
import type { CharChanges } from './sheet';

export const ARCHIVED = 'st/archived';

export const isArchived = (e: CharEntries): boolean => e[ARCHIVED]?.v === true;
export const archiveChanges = (on: boolean): CharChanges => ({ [ARCHIVED]: on ? true : null });

/** Aktive und weggelegte Figuren, Reihenfolge bleibt. */
export function splitFigures<T extends { e: CharEntries }>(all: readonly T[]): { active: T[]; away: T[] } {
  return { active: all.filter((c) => !isArchived(c.e)), away: all.filter((c) => isArchived(c.e)) };
}

/**
 * Welche Figur die App zeigt: die gewählte, sonst immer dieselbe (kleinste Kennung) – die Reihenfolge, in der die Figuren
 * vom Tisch oder aus dem Speicher des Geräts kommen, wechselt.
 */
export function shownFigure<T extends { id: string; e: CharEntries }>(all: readonly T[], selected: string | null): T | null {
  const { active } = splitFigures(all);
  return active.find((c) => c.id === selected) ?? active.reduce<T | null>((best, c) => (best && best.id < c.id ? best : c), null);
}

/** Warum keine weitere Figur geht; null = es geht. Weggelegte zählen mit (der Dienst hebt sie auf). */
export function newFigureBlock(count: number): string | null {
  return count >= CHARS_PER_PLAYER ? `Mehr als ${CHARS_PER_PLAYER} Figuren je Spieler nimmt der Tisch nicht an, weggelegte zählen mit. Du kannst eine zurückholen und umbauen.` : null;
}

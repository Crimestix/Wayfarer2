/**
 * Klicks selbst zählen: zwei Klicks auf dasselbe Ziel kurz hintereinander sind ein Doppelklick.
 * Auf die Zählung des Browsers (`detail`) ist auf Karten kein Verlass – der erste Klick zeichnet die Pins neu,
 * und je nach System (Windows, Mac) zählt der zweite Klick dann wieder als erster.
 */

export const DOUBLE_CLICK_MS = 450;

export interface ClickMemo {
  id: string;
  at: number;
  count: number;
}

/** Zählt einen Klick auf `id` zur Zeit `at` (ms). Gibt die neue Zählung zurück: 1 = einfach, 2 = doppelt … */
export function countClick(last: ClickMemo | null, id: string, at: number, within = DOUBLE_CLICK_MS): ClickMemo {
  const count = last && last.id === id && at - last.at >= 0 && at - last.at <= within ? last.count + 1 : 1;
  return { id, at, count };
}

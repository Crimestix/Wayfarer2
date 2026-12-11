/**
 * Eine Reise auf der Karte in Stücken: eine Reise über die Verbindungen, die an einer Szene hält und danach
 * weitergeht, besteht aus mehreren Zeitsprüngen. Sie bleibt trotzdem *eine* Reise:
 * - „Zurücknehmen“ nimmt alle Stücke zurück (Zeit, Ort der Gruppe, Gruppenmarke wie vor dem ersten Stück);
 * - Strg+Z / Strg+Y auf der Karte gehen Stück für Stück – springt die Gruppenmarke über ein Stück zurück oder
 *   wieder vor, gehen Zeit und Ort mit; ebenso, wenn sie in einem Schritt über die ganze Reise springt (der
 *   Schritt des Knopfs „Zurücknehmen“).
 * Reine Rechnung; die Karte und die Welt ändert die Oberfläche.
 */
import type { World } from './calendar';
import { journeyRecord, repeatJourney, takeBackJourney, type JourneyRecord } from './travel';

export interface Point {
  x: number;
  y: number;
}

/** Ein Stück der Reise: was es an der Welt änderte und wo die Gruppenmarke davor und danach stand. */
export interface JourneyPart {
  world: JourneyRecord;
  partyBefore: Point | null;
  partyAfter: Point | null;
  /** Pin, auf dem die Gruppe davor stand (Pointcrawl) – damit sie beim Zurücknehmen wieder darauf steht. */
  pinBefore: string | null;
  /** Pin, auf den das Stück die Gruppe stellte. */
  pinAfter: string | null;
  /** Zurückgenommen (Knopf oder Strg+Z) – bleibt gemerkt, damit Strg+Y es wieder gelten lässt. */
  undone: boolean;
}

export const samePoint = (a: Point | null, b: Point | null): boolean => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);

/** Ist die ganze Reise zurückgenommen (oder gibt es kein Stück)? */
export const journeyUndone = (parts: readonly JourneyPart[]): boolean => parts.every((p) => p.undone);

/**
 * Gehört ein neues Stück noch zu dieser Reise? Nur, wenn kein Stück zurückgenommen ist und die Gruppe noch dort
 * steht, wo das letzte sie hinstellte.
 */
export function continuesJourney(parts: readonly JourneyPart[], party: Point | null, partyPinId: string | null): boolean {
  const last = parts[parts.length - 1];
  if (!last || !parts.every((p) => !p.undone)) return false;
  return samePoint(last.partyAfter, party) || (last.pinAfter !== null && last.pinAfter === partyPinId);
}

/** Wohin die Gruppenmarke beim Zurücknehmen geht: auf ihren alten Pin, an ihre alte Stelle – oder sie bleibt (null). */
export type PartyBack = { pinId: string } | { point: Point | null } | null;

/**
 * Alle Stücke, die noch gelten, zurücknehmen (das jüngste zuerst): Zeit und Ort der Gruppe wie vor dem ersten.
 * Die Gruppenmarke geht nur zurück, wenn sie noch dort steht, wo die Reise sie hinstellte – an derselben Stelle
 * oder auf demselben Pin (auch wenn der Pin seither verschoben wurde).
 */
export function takeBackParts(
  world: World,
  parts: readonly JourneyPart[],
  party: { party: Point | null; partyPinId: string | null },
  pinExists: (pinId: string) => boolean,
): { world: World; parts: JourneyPart[]; party: PartyBack } {
  const live = parts.filter((p) => !p.undone);
  const first = live[0];
  const last = live[live.length - 1];
  if (!first || !last) return { world, parts: [...parts], party: null };
  let next = world;
  for (let i = live.length - 1; i >= 0; i--) next = takeBackJourney(next, (live[i] as JourneyPart).world);
  const stillThere = samePoint(party.party, last.partyAfter) || (last.pinAfter !== null && party.party !== null && party.partyPinId === last.pinAfter);
  const back: PartyBack = !stillThere ? null : first.pinBefore !== null && pinExists(first.pinBefore) ? { pinId: first.pinBefore } : { point: first.partyBefore };
  return { world: next, parts: parts.map((p) => (p.undone ? p : { ...p, undone: true })), party: back };
}

const moves = (p: JourneyPart) => !samePoint(p.partyBefore, p.partyAfter);

/**
 * Strg+Z / Strg+Y auf der Karte hat die Gruppenmarke von `before` nach `after` gesetzt. Passt das zu einem Stück
 * der Reise (zurück oder wieder vor) oder zur ganzen Reise, gehen Zeit und Ort mit; sonst null.
 */
export function historyStep(
  world: World,
  parts: readonly JourneyPart[],
  before: Point | null,
  after: Point | null,
): { world: World; parts: JourneyPart[]; /** Zurück (sonst wieder vor). */ back: boolean } | null {
  if (parts.length === 0) return null;
  let live = -1;
  for (let i = 0; i < parts.length; i++) if (!(parts[i] as JourneyPart).undone) live = i;
  const cur = live >= 0 ? (parts[live] as JourneyPart) : undefined;
  const nxt = parts[live + 1];
  const first = parts[0] as JourneyPart;
  const last = parts[parts.length - 1] as JourneyPart;

  const back = (from: number, to: number) => {
    let w = world;
    for (let i = to; i >= from; i--) {
      const p = parts[i] as JourneyPart;
      if (!p.undone) w = takeBackJourney(w, p.world);
    }
    return { world: w, parts: parts.map((p, i) => (i >= from && i <= to ? { ...p, undone: true } : p)), back: true };
  };
  const forward = (from: number, to: number) => {
    let w = world;
    const next = parts.map((p, i) => {
      if (i < from || i > to || !p.undone) return p;
      const after = repeatJourney(w, p.world);
      const rec = journeyRecord(w, after);
      w = after;
      return { ...p, world: rec, undone: false };
    });
    return { world: w, parts: next, back: false };
  };

  // Ein Stück zurück oder wieder vor.
  if (cur && moves(cur) && samePoint(before, cur.partyAfter) && samePoint(after, cur.partyBefore)) return back(live, live);
  if (nxt && nxt.undone && moves(nxt) && samePoint(before, nxt.partyBefore) && samePoint(after, nxt.partyAfter)) return forward(live + 1, live + 1);
  // Die ganze Reise in einem Schritt (so setzt „Zurücknehmen“ die Marke).
  if (parts.length > 1 && samePoint(first.partyBefore, last.partyAfter) === false) {
    if (live === parts.length - 1 && parts.every((p) => !p.undone) && samePoint(before, last.partyAfter) && samePoint(after, first.partyBefore)) return back(0, parts.length - 1);
    if (journeyUndone(parts) && samePoint(before, first.partyBefore) && samePoint(after, last.partyAfter)) return forward(0, parts.length - 1);
  }
  return null;
}

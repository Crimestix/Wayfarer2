import { describe, expect, it } from 'vitest';
import { newCalendar, type World } from './calendar';
import { continuesJourney, historyStep, journeyUndone, takeBackParts, type JourneyPart } from './journeyParts';
import { journeyRecord, startJourney } from './travel';

// Erfundene Welt: Tor › Brücke › Mühle › Dorf im Moorland; an der Mühle hält die Reise für eine Szene.
const cal = newCalendar();
const DAY = 1440;
const start: World = { calendar: cal, now: 2 * DAY + 8 * 60, previousNow: 2 * DAY + 7 * 60, placeId: 'seite-tor' };
const TOR = { x: 0, y: 0 };
const MUEHLE = { x: 200, y: 0 };
const DORF = { x: 300, y: 0 };

/** Ein Stück gehen wie `walkTrip`: Zeit und Ort in einem Sprung, die Gruppe von Pin zu Pin. */
function walk(world: World, minutes: number, place: string, from: [typeof TOR, string], to: [typeof TOR, string]): { world: World; part: JourneyPart } {
  const after = startJourney(world, minutes, place);
  return { world: after, part: { world: journeyRecord(world, after), partyBefore: from[0], partyAfter: to[0], pinBefore: from[1], pinAfter: to[1], undone: false } };
}

function trip() {
  const first = walk(start, 120, 'seite-muehle', [TOR, 'tor'], [MUEHLE, 'muehle']); // Halt an der Mühle um 10:00
  const second = walk(first.world, 60, 'seite-dorf', [MUEHLE, 'muehle'], [DORF, 'dorf']); // Weiterreisen: Dorf um 11:00
  return { world: second.world, mid: first.world, parts: [first.part, second.part] };
}

describe('Eine Reise in Stücken', () => {
  it('ein Stück gehört zur Reise, solange die Gruppe dort steht, wo das letzte sie hinstellte', () => {
    const { parts } = trip();
    expect(continuesJourney(parts.slice(0, 1), MUEHLE, 'muehle')).toBe(true);
    // Der Pin wurde seither verschoben – die Gruppe steht noch auf ihm.
    expect(continuesJourney(parts.slice(0, 1), { x: 210, y: 5 }, 'muehle')).toBe(true);
    expect(continuesJourney(parts.slice(0, 1), { x: 50, y: 50 }, null)).toBe(false);
    expect(continuesJourney([{ ...parts[0]!, undone: true }], MUEHLE, 'muehle')).toBe(false);
    expect(continuesJourney([], TOR, 'tor')).toBe(false);
  });

  it('„Zurücknehmen“ nimmt die ganze Reise zurück: Zeit, Ort und Gruppe wie vor dem Aufbruch', () => {
    const { world, parts } = trip();
    const r = takeBackParts(world, parts, { party: DORF, partyPinId: 'dorf' }, () => true);
    expect(r.world).toEqual(start);
    expect(r.party).toEqual({ pinId: 'tor' });
    expect(journeyUndone(r.parts)).toBe(true);
    // Gibt es den alten Pin nicht mehr, geht die Marke an ihre alte Stelle.
    expect(takeBackParts(world, parts, { party: DORF, partyPinId: 'dorf' }, () => false).party).toEqual({ point: TOR });
  });

  it('die Marke geht mit, wenn ihr Pin seither verschoben wurde – nicht, wenn sie von Hand versetzt wurde', () => {
    const { world, parts } = trip();
    expect(takeBackParts(world, parts, { party: { x: 320, y: 40 }, partyPinId: 'dorf' }, () => true).party).toEqual({ pinId: 'tor' });
    const moved = takeBackParts(world, parts, { party: { x: 320, y: 40 }, partyPinId: null }, () => true);
    expect(moved.party).toBeNull();
    // Zeit und Ort gehen trotzdem zurück.
    expect(moved.world).toEqual(start);
  });

  it('Strg+Z geht Stück für Stück zurück, Strg+Y wieder vor – Zeit und Ort immer im Schritt mit der Marke', () => {
    const { world, mid, parts } = trip();
    // Erstes Strg+Z: Dorf → Mühle.
    const z1 = historyStep(world, parts, DORF, MUEHLE);
    expect(z1?.back).toBe(true);
    expect(z1?.world).toEqual(mid);
    // Zweites Strg+Z: Mühle → Tor – das erste Stück geht mit.
    const z2 = z1 ? historyStep(z1.world, z1.parts, MUEHLE, TOR) : null;
    expect(z2?.world).toEqual(start);
    expect(z2 && journeyUndone(z2.parts)).toBe(true);
    // Ein drittes passt zu nichts mehr.
    expect(z2 ? historyStep(z2.world, z2.parts, TOR, { x: 9, y: 9 }) : 'x').toBeNull();
    // Strg+Y: Tor → Mühle → Dorf.
    const y1 = z2 ? historyStep(z2.world, z2.parts, TOR, MUEHLE) : null;
    expect(y1?.back).toBe(false);
    expect(y1?.world).toMatchObject({ now: mid.now, placeId: 'seite-muehle' });
    const y2 = y1 ? historyStep(y1.world, y1.parts, MUEHLE, DORF) : null;
    expect(y2?.world).toMatchObject({ now: world.now, placeId: 'seite-dorf' });
    // Danach lässt sich alles wieder zurücknehmen.
    const again = y2 ? takeBackParts(y2.world, y2.parts, { party: DORF, partyPinId: 'dorf' }, () => true) : null;
    expect(again?.world).toMatchObject({ now: start.now, placeId: 'seite-tor' });
  });

  it('springt die Marke in einem Schritt über die ganze Reise (Schritt des Knopfs), gehen Zeit und Ort ganz mit', () => {
    const { world, parts } = trip();
    // Strg+Y nach „Zurücknehmen“ (Marke Dorf → Tor).
    const back = historyStep(world, parts, DORF, TOR);
    expect(back?.world).toEqual(start);
    // Strg+Z nimmt den Knopf zurück (Marke Tor → Dorf): die ganze Reise gilt wieder.
    const forward = back ? historyStep(back.world, back.parts, TOR, DORF) : null;
    expect(forward?.world).toMatchObject({ now: world.now, placeId: 'seite-dorf' });
    expect(forward && journeyUndone(forward.parts)).toBe(false);
  });

  it('nach einem Strg+Z nimmt der Knopf den Rest zurück', () => {
    const { world, parts } = trip();
    const z1 = historyStep(world, parts, DORF, MUEHLE);
    const rest = z1 ? takeBackParts(z1.world, z1.parts, { party: MUEHLE, partyPinId: 'muehle' }, () => true) : null;
    expect(rest?.world).toEqual(start);
    expect(rest?.party).toEqual({ pinId: 'tor' });
  });
});

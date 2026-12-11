import { describe, expect, it } from 'vitest';
import { newCalendar } from './calendar';
import {
  addLink, addPin, duplicateObjects, EMPTY_MAP, insertLinkPoint, isOnMap, linkLength, linkLine, linkLineFrom, moveObjects, newPin, removeLinkPoint, removeObjects,
  replaceImage, reshapeLink, reviveMap, setLinkPoint, validSelection, type PageMap,
} from './map';
import { pathLine, pinPath, planTrip } from './pointcrawl';
import { TRAVEL_MODES } from './travel';

// Erfundene Welt: Pfade durch einen Nebelwald, Verbindungen mit Knickpunkten.
const base: PageMap = { ...EMPTY_MAP, file: 'nebelwald.png', width: 1000, height: 1000 };
const pins = (m: PageMap, list: [string, number, number][]) => list.reduce((acc, [id, x, y]) => addPin(acc, newPin({ id, x, y, name: id })), m);

/** Lichtung (0,0) – Quelle (300,0) – Turm (300,400); der Bogen geht über (0,400). */
function wald(): PageMap {
  let m = pins(base, [['lichtung', 0, 0], ['quelle', 300, 0], ['turm', 300, 400]]);
  m = addLink(m, { id: 'pfad', a: 'lichtung', b: 'quelle', points: [[150, 100]] });
  m = addLink(m, { id: 'bogen', a: 'lichtung', b: 'turm', points: [[0, 400]] });
  return m;
}

describe('Verbindungen mit Knickpunkten', () => {
  it('Linie und Länge laufen über die Knickpunkte; die Enden sitzen auf den Pins', () => {
    const m = wald();
    const pfad = m.links[0] as PageMap['links'][number];
    expect(linkLine(m, pfad)).toEqual([[0, 0], [150, 100], [300, 0]]);
    expect(linkLength(m, pfad)).toBeCloseTo(2 * Math.hypot(150, 100));
    expect(linkLength(m, { a: 'lichtung', b: 'quelle' })).toBe(300);
    expect(linkLine(m, { a: 'lichtung', b: 'fehlt' })).toBeNull();
    // Wandert ein Pin, folgt das Ende – der Knickpunkt bleibt.
    const moved = moveObjects(m, ['quelle'], 0, 50);
    expect(linkLine(moved, moved.links[0] as PageMap['links'][number])).toEqual([[0, 0], [150, 100], [300, 50]]);
  });

  it('rückwärts begangen läuft die Linie von b nach a', () => {
    const m = wald();
    const pfad = m.links[0] as PageMap['links'][number];
    expect(linkLineFrom(m, pfad, 'quelle')).toEqual([[300, 0], [150, 100], [0, 0]]);
    expect(linkLineFrom(m, pfad, 'lichtung')).toEqual([[0, 0], [150, 100], [300, 0]]);
    expect(linkLineFrom(m, pfad, 'turm')).toBeNull();
    // Das gespeicherte Original bleibt unberührt.
    expect(pfad.points).toEqual([[150, 100]]);
  });

  it('Knickpunkte setzen, einfügen und entfernen', () => {
    const m = wald();
    const one = setLinkPoint(m, 'pfad', 0, [150, 120]);
    expect(one.links[0]?.points).toEqual([[150, 120]]);
    expect(setLinkPoint(m, 'pfad', 0, [150, 100])).toBe(m);
    expect(setLinkPoint(m, 'pfad', 3, [1, 1])).toBe(m);
    const two = insertLinkPoint(one, 'pfad', 0, [50, 50]);
    expect(two.links[0]?.points).toEqual([[50, 50], [150, 120]]);
    expect(insertLinkPoint(two, 'pfad', 2, [250, 60]).links[0]?.points).toEqual([[50, 50], [150, 120], [250, 60]]);
    expect(insertLinkPoint(two, 'pfad', 5, [1, 1])).toBe(two);
    expect(removeLinkPoint(two, 'pfad', 0).links[0]?.points).toEqual([[150, 120]]);
    expect(removeLinkPoint(removeLinkPoint(two, 'pfad', 0), 'pfad', 0).links[0]?.points).toEqual([]);
    expect(removeLinkPoint(m, 'fehlt', 0)).toBe(m);
  });

  it('liest Knickpunkte nachsichtig und bewahrt sie beim Speichern', () => {
    const m = reviveMap({
      pins: [{ id: 'a' }, { id: 'b', x: 10 }],
      links: [
        { id: 'x', a: 'a', b: 'b', points: [[1, 2], 'Unsinn', [3], [Number.NaN, 1], [4, 5]] },
        { id: 'y', a: 'b', b: 'a', points: 'kaputt' },
      ],
    });
    expect(m.links.map((l) => l.points)).toEqual([[[1, 2], [4, 5]]]);
    expect(reviveMap({ pins: [{ id: 'a' }, { id: 'b' }], links: [{ id: 'y', a: 'b', b: 'a', points: 'kaputt' }] }).links[0]?.points).toEqual([]);
    expect(reviveMap({ pins: [{ id: 'a' }, { id: 'b' }], links: [{ id: 'z', a: 'a', b: 'b' }] }).links[0]?.points).toEqual([]);
    const saved = wald();
    expect(reviveMap(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('ein neues Kartenbild nimmt die Knickpunkte anteilig mit', () => {
    const { map } = replaceImage(wald(), { file: 'gross.png', width: 2000, height: 3000 });
    expect(map.links.map((l) => l.points)).toEqual([[[300, 300]], [[0, 1200]]]);
  });

  it('verdoppeln nimmt Knickpunkte versetzt mit; verschieben nur, wenn beide Pins mitgehen', () => {
    let n = 0;
    const m = wald();
    const r = duplicateObjects(m, ['lichtung', 'quelle'], () => `k${++n}`, 10);
    const copy = r.map.links[r.map.links.length - 1];
    expect(copy).toMatchObject({ a: 'k1', b: 'k2', points: [[160, 110]] });
    expect(r.map.links[0]?.points).toEqual([[150, 100]]);
    const both = moveObjects(m, ['lichtung', 'quelle'], 20, 30);
    expect(both.links.map((l) => l.points)).toEqual([[[170, 130]], [[0, 400]]]);
    const one = moveObjects(m, ['turm'], -20, 0);
    expect(one.links.map((l) => l.points)).toEqual([[[150, 100]], [[0, 400]]]);
  });

  it('eine gewählte Verbindung gilt als auf der Karte und lässt sich allein löschen', () => {
    const m = wald();
    expect(isOnMap(m, 'pfad')).toBe(true);
    expect(isOnMap(m, 'quelle')).toBe(true);
    expect(isOnMap(m, 'nichts')).toBe(false);
    const r = removeObjects(m, ['pfad']);
    expect(r.links.map((l) => l.id)).toEqual(['bogen']);
    expect(r.pins).toHaveLength(3);
  });
});

describe('Reisen entlang der Knickpunkte', () => {
  // Lichtung (0,0) und Quelle (300,0): über den Hügel mit zwei weiten Bögen oder über einen Steg mit flachem Knick.
  function zweiWege(): PageMap {
    let m = pins({ ...base, scale: { perPixel: 0.04828032, unit: 'km' } }, [['lichtung', 0, 0], ['huegel', 150, 0], ['quelle', 300, 0]]);
    m = addLink(m, { id: 'hoch', a: 'lichtung', b: 'huegel', points: [[75, 300]] });
    m = addLink(m, { id: 'runter', a: 'huegel', b: 'quelle', points: [[225, 300]] });
    m = addLink(m, { id: 'steg', a: 'quelle', b: 'lichtung', points: [[150, 50]] });
    return m;
  }

  it('der kürzeste Weg zählt die Länge entlang der Knickpunkte', () => {
    const m = zweiWege();
    const p = pinPath(m, 'lichtung', 'quelle');
    expect(p?.linkIds).toEqual(['steg']);
    expect(p?.pixels).toBeCloseTo(2 * Math.hypot(150, 50));
    // Gerade gerechnet wären beide Wege gleich lang (der früher angelegte gewönne) – entlang der Knickpunkte ist der Steg kürzer.
    expect(pathLine(m, p as NonNullable<typeof p>)).toEqual([[0, 0], [150, 50], [300, 0]]);
  });

  it('die Linie einer Reise folgt jeder Verbindung in Reiserichtung', () => {
    const m = zweiWege();
    expect(pathLine(m, { pinIds: ['quelle', 'huegel', 'lichtung'], linkIds: ['runter', 'hoch'] })).toEqual([[300, 0], [225, 300], [150, 0], [75, 300], [0, 0]]);
    expect(pathLine(m, { pinIds: ['quelle'], linkIds: [] })).toEqual([[300, 0]]);
  });

  it('die Reiseplanung rechnet die Dauer mit der Länge entlang der Knickpunkte', () => {
    const foot = TRAVEL_MODES[0] ?? null;
    const m = zweiWege();
    const world = { calendar: newCalendar(), now: 3 * 1440 };
    const plan = planTrip({ map: m, mapPageId: 'wald', mapTabId: 'karte' }, 'quelle', 'lichtung', world, [], foot);
    const len = 2 * Math.hypot(150, 50);
    expect(plan?.legs).toHaveLength(1);
    expect(plan?.legs[0]?.pixels).toBeCloseTo(len);
    // 100 px sind eine Stunde zu Fuß.
    expect(plan?.totalMinutes).toBeCloseTo((len / 100) * 60, 0);
  });
});

describe('Verbindungen: Auswahl und neuer Verlauf', () => {
  it('eine Verbindung bleibt nur allein gewählt – nie unbemerkt in einer Mehrfachauswahl', () => {
    const m = wald();
    const alone = ['pfad'];
    expect(validSelection(m, alone)).toBe(alone);
    expect(validSelection(m, ['pfad', 'turm'])).toEqual(['turm']);
    expect(validSelection(m, ['quelle', 'pfad', 'nichts'])).toEqual(['quelle']);
    const both = ['quelle', 'turm'];
    expect(validSelection(m, both)).toBe(both);
  });

  it('neue Knickpunkte für eine schon vorhandene Verbindung, auch andersherum gezeichnet', () => {
    const m = wald();
    const forward = reshapeLink(m, 'lichtung', 'quelle', [[100, -50], [200, -50]]);
    expect(forward.links.find((l) => l.id === 'pfad')?.points).toEqual([[100, -50], [200, -50]]);
    // Von der Quelle aus gezeichnet: gespeichert bleibt die Richtung Lichtung → Quelle.
    const backward = reshapeLink(m, 'quelle', 'lichtung', [[200, -50], [100, -50]]);
    expect(backward.links.find((l) => l.id === 'pfad')?.points).toEqual([[100, -50], [200, -50]]);
    expect(backward.links.find((l) => l.id === 'pfad')?.a).toBe('lichtung');
    expect(reshapeLink(m, 'quelle', 'turm', [[1, 1]])).toBe(m);
  });
});

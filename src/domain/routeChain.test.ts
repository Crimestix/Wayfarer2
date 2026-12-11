import { describe, expect, it } from 'vitest';
import { addPin, addShape, EMPTY_MAP, newPin, newShape, type PageMap } from './map';
import {
  appendPoint, chainPoints, chainRoute, fromPoints, insertPoint, insertSpots, joinRoutes, lastPointIsPin, movePoint, NO_ENDS, popPoint, removePinPoint, removePoint,
  routeFromHere, routeHasPin, routeToHere, setStartPoint, viaText, type RouteEnds, type RoutePoint,
} from './routeChain';
import { route } from './travel';

// Erfundene Welt: Karte 1000 × 1000 mit einer Straße von West nach Ost.
const blank: PageMap = { ...EMPTY_MAP, file: 'heide.png', width: 1000, height: 1000 };
const spot = (x: number, y: number): RoutePoint => ({ x, y, pinId: null, party: false });
const pin = (id: string, x: number, y: number): RoutePoint => ({ x, y, pinId: id, party: false });
const party = (x: number, y: number): RoutePoint => ({ x, y, pinId: null, party: true });

describe('Punkte einer Route', () => {
  it('hängt jeden Klick an: erst der Start, dann das Ziel, davor wandert es zu den Zwischenpunkten', () => {
    let e: RouteEnds = NO_ENDS;
    e = appendPoint(e, spot(0, 0));
    expect(e).toEqual({ start: spot(0, 0), via: [], end: null });
    e = appendPoint(e, spot(10, 0));
    expect(e).toEqual({ start: spot(0, 0), via: [], end: spot(10, 0) });
    e = appendPoint(e, pin('furt', 20, 0));
    expect(e).toEqual({ start: spot(0, 0), via: [spot(10, 0)], end: pin('furt', 20, 0) });
    expect(chainPoints(e)).toEqual([spot(0, 0), spot(10, 0), pin('furt', 20, 0)]);
  });

  it('nimmt denselben Punkt nicht zweimal hintereinander (Doppelklick)', () => {
    const e = appendPoint(appendPoint(NO_ENDS, spot(0, 0)), pin('furt', 5, 5));
    expect(appendPoint(e, pin('furt', 5, 5))).toBe(e);
    expect(appendPoint(e, spot(5, 5))).toBe(e);
  });

  it('nur der Start darf die Gruppe sein', () => {
    const e = appendPoint(appendPoint(NO_ENDS, party(1, 1)), spot(9, 9));
    expect(e.start?.party).toBe(true);
    const again = appendPoint(e, party(30, 30));
    expect(again.end).toEqual(spot(30, 30));
  });

  it('Rechtsklick nimmt den letzten Punkt zurück – bis nichts mehr steht', () => {
    let e = fromPoints([spot(0, 0), spot(1, 0), spot(2, 0)]);
    e = popPoint(e);
    expect(e).toEqual({ start: spot(0, 0), via: [], end: spot(1, 0) });
    e = popPoint(e);
    expect(e).toEqual({ start: spot(0, 0), via: [], end: null });
    e = popPoint(e);
    expect(chainPoints(e)).toEqual([]);
    expect(popPoint(NO_ENDS)).toEqual(NO_ENDS);
  });

  it('versteht die alte Form ohne Zwischenpunkte', () => {
    const old: RouteEnds = { start: spot(0, 0), end: spot(5, 0) };
    expect(chainPoints(old)).toEqual([spot(0, 0), spot(5, 0)]);
    expect(appendPoint(old, spot(9, 0))).toEqual({ start: spot(0, 0), via: [spot(5, 0)], end: spot(9, 0) });
    // Zwischenpunkte ohne Ziel zählen nicht.
    expect(chainPoints({ start: spot(0, 0), via: [spot(1, 1)], end: null })).toEqual([spot(0, 0)]);
  });

  it('ersetzt den Start, verschiebt, fügt ein und nimmt heraus', () => {
    const e = fromPoints([spot(0, 0), spot(5, 0), spot(9, 0)]);
    expect(chainPoints(setStartPoint(e, party(-1, -1)))).toEqual([party(-1, -1), spot(5, 0), spot(9, 0)]);
    expect(chainPoints(setStartPoint(NO_ENDS, spot(3, 3)))).toEqual([spot(3, 3)]);
    expect(chainPoints(movePoint(fromPoints([spot(0, 0), pin('furt', 5, 0)]), 1, { x: 6, y: 1 }))).toEqual([spot(0, 0), spot(6, 1)]);
    expect(movePoint(e, 7, { x: 0, y: 0 })).toBe(e);
    expect(chainPoints(insertPoint(e, 1, spot(2, 2)))).toEqual([spot(0, 0), spot(2, 2), spot(5, 0), spot(9, 0)]);
    expect(insertPoint(e, 0, spot(2, 2))).toBe(e);
    expect(chainPoints(removePoint(e, 1))).toEqual([spot(0, 0), spot(9, 0)]);
    expect(lastPointIsPin(fromPoints([spot(0, 0), pin('furt', 5, 0)]), 'furt')).toBe(true);
    expect(lastPointIsPin(e, 'furt')).toBe(false);
  });

  it('nennt die Zwischenpunkte kurz', () => {
    const names = (id: string) => ({ furt: 'Furt', muehle: 'Mühle' })[id] ?? null;
    expect(viaText([], names)).toBeNull();
    expect(viaText([pin('furt', 0, 0), pin('muehle', 1, 1)], names)).toBe('Furt › Mühle');
    expect(viaText([pin('furt', 0, 0), spot(1, 1)], names)).toBe('2 Punkte');
    expect(viaText([spot(1, 1)], names)).toBe('1 Punkt');
  });
});

describe('Route über mehrere Punkte', () => {
  it('geht Stück für Stück geradeaus und setzt Länge, Linie und Abschnitte zusammen', () => {
    const r = chainRoute(blank, [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }]);
    expect(r?.length).toBeCloseTo(700, 6);
    expect(r?.points).toEqual([[0, 0], [300, 0], [300, 400]]);
    expect(r?.joints).toEqual([0, 300, 700]);
    // Zwei Stücke querfeldein werden ein Abschnitt.
    expect(r?.legs).toEqual([{ kind: 'offroad', length: 700 }]);
    expect(chainRoute(blank, [{ x: 0, y: 0 }])).toBeNull();
  });

  it('folgt auf jedem Stück den Wegen und zählt Pins am Weg nur einmal', () => {
    let m = addShape(blank, newShape({ id: 'strasse', kind: 'path', points: [[0, 500], [1000, 500]], name: 'Heerstraße' }));
    m = addPin(m, newPin({ id: 'meilenstein', x: 500, y: 500, name: 'Meilenstein' }));
    const r = chainRoute(m, [{ x: 0, y: 510 }, { x: 600, y: 510 }, { x: 1000, y: 510 }]);
    expect(r).not.toBeNull();
    if (!r) return;
    expect(r.legs.some((l) => l.kind === 'road' && l.pathId === 'strasse')).toBe(true);
    expect(r.waypoints.map((w) => w.pinId)).toEqual(['meilenstein']);
    expect(r.length).toBeCloseTo(r.legs.reduce((n, l) => n + l.length, 0), 6);
    expect(r.joints[r.joints.length - 1]).toBeCloseTo(r.length, 6);
  });

  it('verschiebt die Wegpunkte späterer Stücke um die Strecke davor', () => {
    const m = addPin(blank, newPin({ id: 'brunnen', x: 150, y: 0, name: 'Brunnen' }));
    const a = route(m, { x: 0, y: 0 }, { x: 100, y: 0 });
    const b = route(m, { x: 100, y: 0 }, { x: 200, y: 0 });
    const joined = joinRoutes([a, b]);
    expect(joined.waypoints).toEqual([{ pinId: 'brunnen', name: 'Brunnen', distanceFromStart: 150 }]);
    expect(joined.points).toEqual([[0, 0], [100, 0], [200, 0]]);
    expect(joinRoutes([])).toEqual({ points: [], length: 0, legs: [], waypoints: [] });
  });

  it('bietet in der Mitte jedes Stücks eine Stelle zum Einfügen an', () => {
    const r = chainRoute(blank, [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }]);
    expect(r && insertSpots(r)).toEqual([{ index: 1, x: 100, y: 0 }, { index: 2, x: 200, y: 50 }]);
  });
});

describe('„Route von hier“ und „Route hierher“ aus dem Menü', () => {
  // Eine alte Route A › B › C, gerade nicht gezeigt (anderes Werkzeug).
  const old = fromPoints([spot(0, 0), spot(10, 0), spot(20, 0)]);
  const here = spot(50, 50);

  it('beginnt eine neue Route, wenn die alte nicht zu sehen ist', () => {
    expect(routeFromHere(old, here, false)).toEqual({ start: here, via: [], end: null });
    // Mit dem Routen-Werkzeug (die Route ist zu sehen) wird nur der Start ersetzt.
    expect(chainPoints(routeFromHere(old, here, true))).toEqual([here, spot(10, 0), spot(20, 0)]);
  });

  it('verlängert nur die gezeigte Route – sonst geht es von der Gruppe hierher', () => {
    const group = party(1, 1);
    expect(chainPoints(routeToHere(old, here, false, group) ?? NO_ENDS)).toEqual([group, here]);
    expect(routeToHere(old, here, false, null)).toBeNull();
    expect(chainPoints(routeToHere(old, here, true, group) ?? NO_ENDS)).toEqual([spot(0, 0), spot(10, 0), spot(20, 0), here]);
    // Gezeigt, aber noch ohne Start: von der Gruppe.
    expect(chainPoints(routeToHere(NO_ENDS, here, true, group) ?? NO_ENDS)).toEqual([group, here]);
  });
});

describe('Pins in der Route', () => {
  const e = fromPoints([party(0, 0), pin('furt', 10, 0), spot(20, 0), pin('muehle', 30, 0)]);

  it('nimmt genau diesen Pin heraus, nicht den letzten Punkt', () => {
    expect(routeHasPin(e, 'furt')).toBe(true);
    expect(routeHasPin(e, 'turm')).toBe(false);
    expect(chainPoints(removePinPoint(e, 'furt'))).toEqual([party(0, 0), spot(20, 0), pin('muehle', 30, 0)]);
    expect(removePinPoint(e, 'turm')).toBe(e);
  });

  it('ein Klick auf den Pin, der schon das Ziel ist, ändert nichts – der Doppelklick darf ihn dann nicht nehmen', () => {
    // MapView merkt sich, ob der erste Klick etwas hinzugefügt hat: `appendPoint` gibt die Route dann unverändert zurück.
    expect(appendPoint(e, pin('muehle', 30, 0))).toBe(e);
    expect(lastPointIsPin(e, 'muehle')).toBe(true);
    expect(appendPoint(e, pin('furt', 10, 0))).not.toBe(e);
  });
});

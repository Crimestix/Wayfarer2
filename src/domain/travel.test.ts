import { describe, expect, it } from 'vitest';
import { EMPTY_WORLD, undoAdvance } from './calendar';
import { addPin, addShape, EMPTY_MAP, formatMeasure, newPin, newShape, reviveMap, type PageMap } from './map';
import { cloneJson } from './pages';
import {
  buildNetwork, calibrate, convertLength, customMode, formatDuration, formatLength, lengthInUnits, measureLine, parseUnit, pointAlong,
  journeyRecord, legLines, repeatJourney, roundBelow, route, routeSteps, scaleBar, setParty, setScale, sliceAlong, startJourney, takeBackJourney, TRAVEL_MODES,
  travelMinutes, travelMode, UNIT_LABELS,
} from './travel';

// Erfundene Welt: Karte 1000 × 1000.
const blank: PageMap = { ...EMPTY_MAP, file: 'bild.png', width: 1000, height: 1000 };
const path = (id: string, points: [number, number][], name = '') => newShape({ id, kind: 'path', points, name });
const withPaths = (...shapes: ReturnType<typeof path>[]) => shapes.reduce(addShape, blank);

describe('Einheiten', () => {
  it('kennt die vier Einheiten und rechnet zwischen ihnen um', () => {
    expect(UNIT_LABELS).toEqual({ km: 'km', mi: 'Meilen', m: 'm', ft: 'Fuß' });
    expect(convertLength(1, 'mi', 'km')).toBeCloseTo(1.609344, 9);
    expect(convertLength(1, 'km', 'm')).toBeCloseTo(1000, 9);
    expect(convertLength(1, 'mi', 'ft')).toBeCloseTo(5280, 6);
    expect(convertLength(7, 'ft', 'ft')).toBe(7);
  });

  it('liest gespeicherte Einheiten; Unbekanntes zählt als Kilometer', () => {
    expect(parseUnit('km')).toBe('km');
    expect(parseUnit(' Miles ')).toBe('mi');
    expect(parseUnit('Meilen')).toBe('mi');
    expect(parseUnit('ft')).toBe('ft');
    expect(parseUnit('Fuß')).toBe('ft');
    expect(parseUnit('m')).toBe('m');
    expect(parseUnit('Tagesritte')).toBe('km');
    expect(parseUnit('')).toBe('km');
  });

  it('schreibt Längen gut lesbar', () => {
    expect(formatLength(0.85, 'km')).toBe('850 m');
    expect(formatLength(12.4, 'km')).toBe('12,4 km');
    expect(formatLength(3, 'mi')).toBe('3 Meilen');
    expect(formatLength(1, 'mi')).toBe('1 Meile');
    expect(formatLength(1.5, 'mi')).toBe('1,5 Meilen');
    expect(formatLength(0.05, 'mi')).toBe('264 Fuß');
    expect(formatLength(2500, 'm')).toBe('2,5 km');
    expect(formatLength(10560, 'ft')).toBe('2 Meilen');
    expect(formatLength(40, 'ft')).toBe('40 Fuß');
    expect(formatLength(0.9996, 'km')).toBe('1 km');
    expect(formatLength(0, 'km')).toBe('0 km');
    expect(formatLength(1234567, 'km')).toBe('1.234.567 km');
  });

  it('nutzt die lesbare Schreibweise auch für Maße der Karte; eigene Einheiten bleiben stehen', () => {
    expect(formatMeasure(85, { perPixel: 0.01, unit: 'km' }, 'length')).toBe('850 m');
    expect(formatMeasure(3, { perPixel: 1, unit: 'mi' }, 'length')).toBe('3 Meilen');
    expect(formatMeasure(3, { perPixel: 1, unit: 'miles' }, 'length')).toBe('3 Meilen');
    expect(formatMeasure(3, { perPixel: 1, unit: 'Tagesritte' }, 'length')).toBe('3 Tagesritte');
  });
});

describe('Eichen und Messen', () => {
  it('eicht aus einer bekannten Strecke', () => {
    expect(calibrate({ x: 0, y: 0 }, { x: 30, y: 40 }, 100, 'km')).toEqual({ perPixel: 2, unit: 'km' });
    expect(calibrate({ x: 5, y: 5 }, { x: 5, y: 5 }, 100, 'km')).toBeNull();
    expect(calibrate({ x: 0, y: 0 }, { x: 10, y: 0 }, 0, 'km')).toBeNull();
    expect(calibrate({ x: 0, y: 0 }, { x: 10, y: 0 }, -3, 'km')).toBeNull();
    expect(calibrate({ x: 0, y: 0 }, { x: 10, y: 0 }, Number.NaN, 'km')).toBeNull();
  });

  it('setzt und entfernt den Maßstab', () => {
    const m = setScale(blank, { perPixel: 2, unit: 'mi' });
    expect(m.scale).toEqual({ perPixel: 2, unit: 'mi' });
    expect(setScale(m, null).scale).toBeNull();
    expect(setScale(m, { perPixel: 0, unit: 'km' }).scale).toBeNull();
    expect(blank.scale).toBeNull();
  });

  it('misst eine Linie, mit und ohne Maßstab', () => {
    const line: [number, number][] = [[0, 0], [30, 40], [30, 100]];
    expect(measureLine(line, null)).toEqual({ pixels: 110, text: null });
    expect(measureLine(line, { perPixel: 0.5, unit: 'km' })).toEqual({ pixels: 110, text: '55 km' });
    expect(measureLine(line, { perPixel: 0.005, unit: 'km' }).text).toBe('550 m');
    expect(measureLine([], { perPixel: 1, unit: 'km' })).toEqual({ pixels: 0, text: '0 km' });
    expect(lengthInUnits(110, { perPixel: 2, unit: 'Miles' })).toEqual({ value: 220, unit: 'mi' });
    expect(lengthInUnits(110, null)).toBeNull();
    // Eine eigene Einheit wird nicht stillschweigend zu Kilometern.
    expect(lengthInUnits(110, { perPixel: 2, unit: 'Wegstunden' })).toEqual({ value: 220, unit: null });
  });
});

describe('Maßstabsleiste', () => {
  it('rundet auf 1, 2, 5 mal Zehnerpotenz ab', () => {
    expect(roundBelow(7)).toBe(5);
    expect(roundBelow(1000)).toBe(1000);
    expect(roundBelow(199)).toBe(100);
    expect(roundBelow(2)).toBe(2);
    expect(roundBelow(0.35)).toBe(0.2);
    expect(roundBelow(0.07)).toBe(0.05);
    expect(roundBelow(0)).toBe(0);
  });

  it('wählt einen runden Wert, der in die Breite passt', () => {
    // 1 Bildpixel = 0,5 km; Zoom 0 (1 Bildpixel je Bildschirmpixel); 120 px Platz = 60 km → 50 km auf 100 px.
    expect(scaleBar({ perPixel: 0.5, unit: 'km' }, 1, 120)).toEqual({ label: '50 km', screenWidth: 100, value: 50, unit: 'km' });
    // Hineingezoomt (4 Bildschirmpixel je Bildpixel): 120 px = 15 km → 10 km auf 80 px.
    expect(scaleBar({ perPixel: 0.5, unit: 'km' }, 0.25, 120)).toMatchObject({ label: '10 km', screenWidth: 80 });
    // Stadtkarte: unter einem Kilometer wird in Metern gezählt.
    const town = scaleBar({ perPixel: 0.002, unit: 'km' }, 1, 120);
    expect(town).toMatchObject({ label: '200 m', unit: 'm' });
    expect(town?.screenWidth).toBeCloseTo(100, 9);
    expect(scaleBar({ perPixel: 1, unit: 'mi' }, 1, 120)).toMatchObject({ label: '100 Meilen', screenWidth: 100 });
    expect(scaleBar({ perPixel: 0.01, unit: 'mi' }, 1, 120)).toMatchObject({ label: '1 Meile', screenWidth: 100 });
    expect(scaleBar({ perPixel: 0.001, unit: 'mi' }, 1, 120)).toMatchObject({ label: '500 Fuß', unit: 'ft' });
    expect(scaleBar({ perPixel: 100, unit: 'ft' }, 1, 120)).toMatchObject({ label: '2 Meilen', unit: 'mi' });
  });

  it('passt immer in die Breite und schweigt ohne Maßstab', () => {
    for (const perPixel of [0.0003, 0.017, 0.4, 3, 77]) {
      for (const zoom of [-3, -1, 0, 2, 4]) {
        const bar = scaleBar({ perPixel, unit: 'km' }, 2 ** -zoom, 140);
        expect(bar).not.toBeNull();
        expect(bar?.screenWidth).toBeLessThanOrEqual(140 + 1e-9);
        expect(bar?.screenWidth).toBeGreaterThan(140 * 0.39);
      }
    }
    expect(scaleBar(null, 1, 120)).toBeNull();
    expect(scaleBar({ perPixel: 1, unit: 'km' }, 0, 120)).toBeNull();
    expect(scaleBar({ perPixel: 1, unit: 'km' }, 1, 0)).toBeNull();
  });

  it('lässt eine eigene Einheit stehen, statt sie als Kilometer zu beschriften', () => {
    expect(scaleBar({ perPixel: 1, unit: 'Wegstunden' }, 1, 100)).toEqual({ label: '100 Wegstunden', screenWidth: 100, value: 100, unit: null });
    // Kein Wechsel auf Meter: die Einheit ist kein Kilometer.
    expect(scaleBar({ perPixel: 0.001, unit: 'Wegstunden' }, 1, 100)).toMatchObject({ label: '0,1 Wegstunden', screenWidth: 100, unit: null });
    expect(scaleBar({ perPixel: 1, unit: '' }, 1, 120)).toMatchObject({ label: '100', screenWidth: 100, unit: null });
    expect(formatMeasure(100, { perPixel: 1, unit: 'Wegstunden' }, 'length')).toBe('100 Wegstunden');
  });
});

describe('Route entlang der Wege', () => {
  // Handelsstraße von West nach Ost, Bergpfad zweigt in der Mitte nach Norden ab (Punkt liegt auf der Strecke).
  const roads = () => withPaths(
    path('strasse', [[100, 500], [900, 500]], 'Handelsstraße'),
    path('pfad', [[500, 501], [500, 100]], 'Bergpfad'),
  );

  it('geht ohne Wege geradeaus', () => {
    const r = route(blank, { x: 0, y: 0 }, { x: 30, y: 40 });
    expect(r.points).toEqual([[0, 0], [30, 40]]);
    expect(r.length).toBe(50);
    expect(r.legs).toEqual([{ kind: 'offroad', length: 50 }]);
    expect(r.waypoints).toEqual([]);
  });

  it('folgt den Wegen über einen Abzweig, der auf einer Strecke liegt', () => {
    const r = route(roads(), { x: 100, y: 500 }, { x: 500, y: 100 });
    expect(r.points).toEqual([[100, 500], [500, 500], [500, 501], [500, 100]]);
    expect(r.legs.map((l) => [l.kind, l.pathId, l.pathName])).toEqual([['road', 'strasse', 'Handelsstraße'], ['road', 'pfad', 'Bergpfad']]);
    expect(r.length).toBe(400 + 1 + 401);
    expect(r.legs.reduce((n, l) => n + l.length, 0)).toBeCloseTo(r.length, 9);
  });

  it('verbindet Endpunkte verschiedener Wege, die nah beieinanderliegen', () => {
    const m = withPaths(path('a', [[100, 100], [400, 100]]), path('b', [[402, 101], [402, 600]]), path('c', [[402, 600], [800, 600]]));
    const r = route(m, { x: 100, y: 100 }, { x: 800, y: 600 });
    expect(r.legs.map((l) => l.pathId)).toEqual(['a', 'b', 'c']);
    expect(r.points[0]).toEqual([100, 100]);
    expect(r.points[r.points.length - 1]).toEqual([800, 600]);
    // Weiter auseinander als die Toleranz: kein Anschluss von a nach b. Die Route nimmt nur den Weg, der zum
    // Ziel führt, und geht bis dorthin querfeldein.
    const far = withPaths(path('a', [[100, 100], [400, 100]]), path('b', [[420, 100], [420, 600]]));
    expect(route(far, { x: 100, y: 100 }, { x: 420, y: 600 }).legs).toEqual([{ kind: 'offroad', length: 320 }, { kind: 'road', length: 500, pathId: 'b' }]);
    // Mit größerer Toleranz schließt es an.
    expect(route(far, { x: 100, y: 100 }, { x: 420, y: 600 }, { tolerance: 25 }).legs.map((l) => l.pathId)).toEqual(['a', 'b']);
  });

  it('schließt Start und Ziel am nächsten Punkt eines Wegs an; das Stück dorthin ist querfeldein', () => {
    const r = route(roads(), { x: 200, y: 530 }, { x: 800, y: 480 });
    expect(r.points).toEqual([[200, 530], [200, 500], [500, 500], [800, 500], [800, 480]]);
    expect(r.legs).toEqual([
      { kind: 'offroad', length: 30 },
      { kind: 'road', length: 600, pathId: 'strasse', pathName: 'Handelsstraße' },
      { kind: 'offroad', length: 20 },
    ]);
    expect(r.length).toBe(650);
  });

  it('teilt dieselbe Strecke für Start und Ziel, auch rückwärts', () => {
    const r = route(roads(), { x: 700, y: 500 }, { x: 300, y: 500 });
    expect(r.points).toEqual([[700, 500], [500, 500], [300, 500]]);
    expect(r.length).toBe(400);
    expect(r.legs).toHaveLength(1);
    expect(r.legs[0]).toMatchObject({ kind: 'road', pathId: 'strasse' });
  });

  it('nimmt den kürzesten Weg durchs Netz', () => {
    const m = withPaths(
      path('kurz', [[100, 100], [500, 100], [900, 100]]),
      path('lang', [[100, 100], [100, 900], [900, 900], [900, 100]]),
    );
    const r = route(m, { x: 100, y: 100 }, { x: 900, y: 100 });
    expect(r.legs.map((l) => l.pathId)).toEqual(['kurz']);
    expect(r.length).toBe(800);
  });

  it('bleibt bei der geraden Linie, wenn die Netze nicht verbunden sind', () => {
    const m = withPaths(path('west', [[100, 100], [100, 900]]), path('ost', [[900, 100], [900, 900]]));
    const r = route(m, { x: 100, y: 500 }, { x: 900, y: 500 });
    expect(r.legs).toEqual([{ kind: 'offroad', length: 800 }]);
    expect(r.points).toEqual([[100, 500], [900, 500]]);
  });

  it('verbindet Wege, die sich kreuzen, ohne dort einen Punkt zu haben', () => {
    const m = withPaths(path('a', [[0, 100], [200, 100]]), path('b', [[100, 0], [100, 200]]));
    const r = route(m, { x: 0, y: 100 }, { x: 100, y: 200 });
    expect(r.points).toEqual([[0, 100], [100, 100], [100, 200]]);
    expect(r.legs).toEqual([{ kind: 'road', length: 100, pathId: 'a' }, { kind: 'road', length: 100, pathId: 'b' }]);
    expect(r.length).toBe(200);
  });

  it('schließt am Netz an, das zum Ziel führt, auch wenn ein unverbundenes Wegstück näher liegt', () => {
    const m = withPaths(path('gasse', [[0, 5], [10, 5]]), path('strasse', [[0, 10], [500, 10], [500, 300]]));
    const r = route(m, { x: 5, y: 0 }, { x: 500, y: 300 });
    expect(r.points).toEqual([[5, 0], [5, 10], [500, 10], [500, 300]]);
    expect(r.legs).toEqual([{ kind: 'offroad', length: 10 }, { kind: 'road', length: 785, pathId: 'strasse' }]);
  });

  it('schließt einen Ring, dessen Ende knapp neben dem Anfang liegt, und eine Schlaufe auf der eigenen Strecke', () => {
    const ring = withPaths(path('ring', [[0, 0], [100, 0], [100, 100], [0, 100], [2, 2]]));
    const r = route(ring, { x: 0, y: 0 }, { x: 0, y: 100 });
    expect(r.length).toBeCloseTo(100, 6);
    expect(r.legs.map((l) => l.pathId)).toEqual(['ring']);
    // P-Form: das Ende liegt auf einer früheren Strecke desselben Wegs.
    const loop = withPaths(path('schlaufe', [[0, 0], [300, 0], [300, 100], [200, 100], [200, 1]]));
    const s = route(loop, { x: 100, y: 0 }, { x: 200, y: 100 });
    expect(s.length).toBeCloseTo(100 + 1 + 99, 6);
    // Eng gesetzte Nachbarpunkte desselben Wegs fallen nicht zusammen.
    const dense = buildNetwork(withPaths(path('dicht', [[0, 0], [2, 0], [4, 0], [6, 0]])));
    expect(dense.nodes).toHaveLength(4);
    expect(dense.segments).toHaveLength(3);
  });

  it('bleibt bei der geraden Linie, wenn sich das Netz nicht lohnt', () => {
    // Beide Punkte weit ab vom einzigen Weg: der Abstecher dorthin wäre länger als die Luftlinie.
    const r = route(roads(), { x: 200, y: 950 }, { x: 260, y: 950 });
    expect(r.legs).toEqual([{ kind: 'offroad', length: 60 }]);
    // Riesiger Umweg (Hufeisen): Luftlinie 100, Weg 1700 – mehr als das Dreifache.
    const hufeisen = withPaths(path('u', [[100, 100], [100, 900], [200, 900], [200, 100]]));
    expect(route(hufeisen, { x: 100, y: 100 }, { x: 200, y: 100 }).legs).toEqual([{ kind: 'offroad', length: 100 }]);
    // Wer es anders will, stellt es ein.
    expect(route(hufeisen, { x: 100, y: 100 }, { x: 200, y: 100 }, { offroadFactor: Infinity }).length).toBe(1700);
    // Start gleich Ziel: nichts zu gehen, kein Fehler.
    expect(route(roads(), { x: 300, y: 500 }, { x: 300, y: 500 })).toMatchObject({ length: 0, legs: [{ kind: 'offroad', length: 0 }] });
  });

  it('lässt verborgene Wege und Pins aus, wenn nach Sichtbarkeit gefragt ist', () => {
    let m = roads();
    m = addPin(m, newPin({ id: 'markt', x: 500, y: 505, name: 'Markt' }));
    const all = route(m, { x: 100, y: 500 }, { x: 500, y: 100 });
    expect(all.legs.map((l) => l.pathId)).toEqual(['strasse', 'pfad']);
    const hidden = route(m, { x: 100, y: 500 }, { x: 500, y: 100 }, { visible: (o) => o.id !== 'pfad' && o.id !== 'markt' });
    expect(hidden.legs.some((l) => l.pathId === 'pfad')).toBe(false);
    expect(hidden.waypoints).toEqual([]);
  });

  it('nennt Pins an der Route als Wegpunkte, in der Reihenfolge der Reise', () => {
    let m = roads();
    m = addPin(m, newPin({ id: 'ziel', x: 500, y: 100, name: 'Passhöhe' }));
    m = addPin(m, newPin({ id: 'start', x: 100, y: 500, name: 'Hafen' }));
    m = addPin(m, newPin({ id: 'rast', x: 300, y: 508 }));
    m = addPin(m, newPin({ id: 'abseits', x: 300, y: 700, name: 'Turm' }));
    const r = route(m, { x: 100, y: 500 }, { x: 500, y: 100 });
    expect(r.waypoints.map((w) => w.pinId)).toEqual(['start', 'rast', 'ziel']);
    expect(r.waypoints[0]).toEqual({ pinId: 'start', name: 'Hafen', distanceFromStart: 0 });
    expect(r.waypoints[1]?.name).toBeUndefined();
    expect(r.waypoints[1]?.distanceFromStart).toBeCloseTo(200, 0);
    expect(r.waypoints[2]?.distanceFromStart).toBeCloseTo(r.length, 6);
    expect(route(m, { x: 100, y: 500 }, { x: 500, y: 100 }, { waypointTolerance: 250 }).waypoints.map((w) => w.pinId)).toContain('abseits');
  });

  it('rechnet mit einem vorab gebauten Netz genauso; Flächen zählen nicht als Wege', () => {
    const m = addShape(roads(), newShape({ id: 'wald', kind: 'region', points: [[0, 0], [1000, 0], [1000, 1000]] }));
    const network = buildNetwork(m);
    expect(new Set(network.segments.map((s) => s.pathId))).toEqual(new Set(['strasse', 'pfad']));
    const a = { x: 120, y: 520 };
    const b = { x: 510, y: 150 };
    expect(route(m, a, b, { network })).toEqual(route(m, a, b));
    expect(route(m, a, b, { network })).toEqual(route(m, a, b, { network }));
  });

  it('findet den Punkt für die wandernde Gruppenmarke', () => {
    const line: [number, number][] = [[0, 0], [100, 0], [100, 100]];
    expect(pointAlong(line, 0)).toEqual({ x: 0, y: 0 });
    expect(pointAlong(line, 50)).toEqual({ x: 50, y: 0 });
    expect(pointAlong(line, 150)).toEqual({ x: 100, y: 50 });
    expect(pointAlong(line, 999)).toEqual({ x: 100, y: 100 });
    expect(pointAlong([], 5)).toBeNull();
  });
});

describe('Reisedauer', () => {
  it('bringt die Fortbewegungen nach D&D 2024 mit', () => {
    expect(TRAVEL_MODES.map((m) => m.label)).toEqual(['Zu Fuß', 'Zu Pferd', 'Wagen', 'Schiff']);
    const foot = travelMode('foot');
    // 24 Meilen an einem Reisetag von 8 Stunden.
    expect(convertLength((foot?.speedKmPerHour ?? 0) * (foot?.hoursPerDay ?? 0), 'km', 'mi')).toBeCloseTo(24, 9);
    expect(travelMode('drache')).toBeNull();
    expect(customMode(10, 'mi', 10)).toMatchObject({ id: 'custom', hoursPerDay: 10 });
    expect(customMode(10, 'mi').speedKmPerHour).toBeCloseTo(16.09344, 9);
  });

  it('rechnet Reisezeit und vergangene Zeit mit nächtlicher Rast', () => {
    const speed = convertLength(3, 'mi', 'km');
    // 12 Meilen: 4 Stunden, keine Rast.
    expect(travelMinutes(12, 'mi', speed, 8)).toEqual({ travelMinutes: 240, elapsedMinutes: 240 });
    // 24 Meilen: genau ein Reisetag, danach keine Rast mehr.
    expect(travelMinutes(24, 'mi', speed, 8)).toEqual({ travelMinutes: 480, elapsedMinutes: 480 });
    // 36 Meilen: ein voller Tag (24 Std. mit Rast) und 4 Stunden.
    expect(travelMinutes(36, 'mi', speed, 8)).toEqual({ travelMinutes: 720, elapsedMinutes: 1440 + 240 });
    // 72 Meilen: drei Reisetage, Ankunft am Ende des dritten.
    expect(travelMinutes(72, 'mi', speed, 8)).toEqual({ travelMinutes: 1440, elapsedMinutes: 2 * 1440 + 480 });
    // Schiff fährt Tag und Nacht.
    expect(travelMinutes(240, 'mi', convertLength(5, 'mi', 'km'), 24)).toEqual({ travelMinutes: 2880, elapsedMinutes: 2880 });
    // Kilometer und unbekannte Einheiten (zählen als Kilometer).
    expect(travelMinutes(10, 'km', 5, 8)).toEqual({ travelMinutes: 120, elapsedMinutes: 120 });
    // Eine eigene Einheit lässt sich nicht umrechnen: keine Dauer, statt Kilometer zu raten.
    expect(travelMinutes(10, 'Tagesritte', 5, 8)).toBeNull();
    expect(travelMinutes(10, '', 5, 8)).toBeNull();
    expect(travelMinutes(10, null, 5, 8)).toBeNull();
    expect(travelMinutes(10, 'Miles', convertLength(5, 'mi', 'km'), 8)).toEqual({ travelMinutes: 120, elapsedMinutes: 120 });
    expect(travelMinutes(0, 'km', 5, 8)).toEqual({ travelMinutes: 0, elapsedMinutes: 0 });
    expect(travelMinutes(10, 'km', 0, 8)).toBeNull();
    expect(travelMinutes(10, 'km', -1, 8)).toBeNull();
    // Unbrauchbare Stunden je Tag: ohne Rast gerechnet.
    expect(travelMinutes(100, 'km', 5, 0)).toEqual({ travelMinutes: 1200, elapsedMinutes: 1200 });
  });

  it('schreibt Dauern deutsch', () => {
    expect(formatDuration(3 * 1440 + 4 * 60)).toBe('3 Tage 4 Std.');
    expect(formatDuration(150)).toBe('2 Std. 30 Min.');
    expect(formatDuration(120)).toBe('2 Std.');
    expect(formatDuration(45)).toBe('45 Min.');
    expect(formatDuration(0)).toBe('0 Min.');
    expect(formatDuration(1440)).toBe('1 Tag');
    expect(formatDuration(1440 + 60)).toBe('1 Tag 1 Std.');
    expect(formatDuration(2 * 1440 + 23 * 60 + 40)).toBe('3 Tage');
    expect(formatDuration(-5)).toBe('0 Min.');
    expect(formatDuration(Number.NaN)).toBe('0 Min.');
  });
});

describe('Gruppenmarke', () => {
  it('fehlt zunächst, lässt sich setzen und wegnehmen', () => {
    expect(EMPTY_MAP.party).toBeNull();
    const m = setParty(blank, { x: 120, y: 340 });
    expect(m.party).toEqual({ x: 120, y: 340 });
    expect(blank.party).toBeNull();
    expect(setParty(m, { x: 120, y: 340 })).toBe(m);
    expect(setParty(m, { x: -50, y: 2000 }).party).toEqual({ x: 0, y: 1000 });
    expect(setParty(m, null).party).toBeNull();
    expect(setParty(blank, null)).toBe(blank);
  });

  it('übersteht Speichern, Lesen und Kopieren; alte Stände haben keine', () => {
    const m = setParty(blank, { x: 12.5, y: 7 });
    expect(reviveMap(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(cloneJson(m).party).toEqual({ x: 12.5, y: 7 });
    expect(reviveMap({ file: 'bild.png', width: 10, height: 10 }).party).toBeNull();
    expect(reviveMap({ party: { x: 'links', y: 3 } }).party).toBeNull();
    expect(reviveMap({ party: 'hier' }).party).toBeNull();
    expect(reviveMap({ party: [1, 2] }).party).toBeNull();
  });
});

describe('Reise antreten', () => {
  const world = { ...EMPTY_WORLD, now: 10_000, placeId: 'hafen' };

  it('lässt die Zeit vergehen und setzt den Ort der Gruppe', () => {
    const after = startJourney(world, 1680, 'passhoehe');
    expect(after).toMatchObject({ now: 11_680, previousNow: 10_000, placeId: 'passhoehe' });
    expect(world).toMatchObject({ now: 10_000, placeId: 'hafen' });
    // Das Zurücknehmen in der Kopfleiste nimmt den Zeitsprung zurück.
    expect(undoAdvance(after).now).toBe(10_000);
  });

  it('lässt den Ort stehen, wenn kein Ziel genannt ist', () => {
    expect(startJourney(world, 60, null)).toMatchObject({ now: 10_060, placeId: 'hafen' });
    expect(startJourney(world, 0, null)).toBe(world);
    expect(startJourney(world, Number.NaN, 'turm')).toMatchObject({ now: 10_000, previousNow: null, placeId: 'turm' });
    expect(startJourney(world, -30, null)).toBe(world);
  });
});

describe('Reise zurücknehmen', () => {
  const world = { ...EMPTY_WORLD, now: 10_000, previousNow: 9_000, placeId: 'hafen' };

  it('stellt Zeit, vorherigen Zeitsprung und Ort wieder her', () => {
    const after = startJourney(world, 1680, 'passhoehe');
    const rec = journeyRecord(world, after);
    expect(rec).toMatchObject({ minutes: 1680, placeBefore: 'hafen', placeAfter: 'passhoehe' });
    expect(takeBackJourney(after, rec)).toEqual(world);
  });

  it('zieht nur die Reisedauer ab, wenn seither weitere Zeit verging, und lässt einen neuen Ort stehen', () => {
    const after = startJourney(world, 600, 'passhoehe');
    const rec = journeyRecord(world, after);
    const later = { ...after, now: after.now + 60, previousNow: after.now, placeId: 'turm' };
    // Der letzte Zeitsprung der Kopfleiste rückt mit – sonst spränge ihr „Zurücknehmen“ vorwärts.
    const back = takeBackJourney(later, rec);
    expect(back).toMatchObject({ now: 10_060, previousNow: 10_000, placeId: 'turm' });
    expect(undoAdvance(back).now).toBe(10_000);
  });

  it('zieht die Dauer nicht ein zweites Mal ab, wenn die Kopfleiste den Zeitsprung schon zurückgenommen hat', () => {
    const after = startJourney(world, 600, 'passhoehe');
    const rec = journeyRecord(world, after);
    const undone = undoAdvance(after);
    expect(undone).toMatchObject({ now: 10_000, previousNow: null, placeId: 'passhoehe' });
    // Die Zeit bleibt beim Stand vor der Reise, nur der Ort geht zurück.
    expect(takeBackJourney(undone, rec)).toEqual({ ...undone, placeId: 'hafen' });
    // Steht die Uhr sogar vor dem Reisebeginn, bleibt sie dort.
    const earlier = { ...undone, now: 9_500 };
    expect(takeBackJourney(earlier, rec).now).toBe(9_500);
    // Nur zum Teil zurückgestellt: nie vor den Beginn der Reise.
    const partly = { ...after, now: 10_200, previousNow: null };
    expect(takeBackJourney(partly, rec).now).toBe(10_000);
  });

  it('lässt eine zurückgenommene Reise wieder gelten (Wiederholen)', () => {
    const after = startJourney(world, 600, 'passhoehe');
    const rec = journeyRecord(world, after);
    const back = takeBackJourney(after, rec);
    expect(repeatJourney(back, rec)).toEqual(after);
    // Ohne Ortswechsel bleibt der Ort, wie er jetzt ist.
    const stay = startJourney(world, 60, null);
    expect(repeatJourney({ ...world, placeId: 'turm' }, journeyRecord(world, stay))).toMatchObject({ now: 10_060, placeId: 'turm' });
  });

  it('ohne vergangene Zeit bleibt die Uhr stehen', () => {
    const after = startJourney(world, 0, 'passhoehe');
    const rec = journeyRecord(world, after);
    expect(takeBackJourney(after, rec)).toEqual(world);
    const same = startJourney(world, 0, null);
    expect(takeBackJourney(same, journeyRecord(world, same))).toBe(world);
  });
});

describe('Route zeigen', () => {
  const line: [number, number][] = [[0, 0], [100, 0], [100, 100]];

  it('schneidet ein Stück aus einem Linienzug', () => {
    expect(sliceAlong(line, 50, 150)).toEqual([[50, 0], [100, 0], [100, 50]]);
    expect(sliceAlong(line, 0, 100)).toEqual([[0, 0], [100, 0]]);
    expect(sliceAlong(line, -5, 999)).toEqual([[0, 0], [100, 0], [100, 100]]);
    expect(sliceAlong([], 0, 10)).toEqual([]);
  });

  it('teilt die Route in ihre Abschnitte und ordnet Wegpunkte ein', () => {
    const m = addPin(
      addPin(withPaths(path('strasse', [[100, 500], [900, 500]], 'Handelsstraße')), newPin({ id: 'dorf', x: 500, y: 505, name: 'Dorf' })),
      newPin({ id: 'ziel', x: 900, y: 600, name: 'Ziel' }),
    );
    const r = route(m, { x: 100, y: 400 }, { x: 900, y: 600 });
    const lines = legLines(r);
    expect(lines.map((l) => l.kind)).toEqual(['offroad', 'road', 'offroad']);
    expect(lines[1]?.points).toEqual([[100, 500], [900, 500]]);
    const steps = routeSteps(r, ['ziel']);
    expect(steps.map((s) => (s.type === 'leg' ? s.leg.kind : s.waypoint.pinId))).toEqual(['offroad', 'road', 'dorf', 'offroad']);
    expect(steps[1]).toMatchObject({ type: 'leg', from: 100 });
  });
});

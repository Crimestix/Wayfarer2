import { describe, expect, it } from 'vitest';
import {
  addGroup, addLabel, addMapTab, addPin, addShape, allObjects, changeLabel, changePin, changeShape, clampToMap, duplicateObjects,
  emptyHistory, EMPTY_MAP, firstMapTab, formatMeasure, isMapUsed, isObjectVisible, isSoloGroup, labelText, linkedPageIds, mapInventory,
  moveDelta, moveObjects, newLabel,
  newPin, newShape, objectById, objectsInRect, pathLength, pinView, pointInRect, pushHistory, redo, regionArea, regionPerimeter,
  removeGroup, removeObjects, removePin, renameGroup, reviveMap, setObjectsColor, setObjectsGroup, setObjectsZoom, snapPoint,
  soloGroup, toggleGroupHidden, undo, unlinkObjects, updateMap, zoomFraction, zoomSpan, type PageMap,
} from './map';
import { newPage } from './pages';

// Erfundene Welt.
const page = () => newPage({ id: 'land', parentId: null, order: 1, now: 1, title: 'Land' });

describe('Karten', () => {
  it('legt einen Kartenreiter an und ändert nur dessen Karte', () => {
    const p = addMapTab(addMapTab(page(), 'k1', 'Karte'), 'k2', 'Keller');
    expect(firstMapTab(p)).toBeNull();
    const q = updateMap(p, 'k2', (m) => ({ ...m, file: 'bild.png', width: 100, height: 50 }));
    expect(firstMapTab(q)).toBe('k2');
    expect(q.tabs[0]?.map).toEqual(EMPTY_MAP);
  });

  it('setzt, ändert und entfernt Pins', () => {
    let m = addPin(EMPTY_MAP, newPin({ id: 'a', x: 1, y: 2, pageId: 'stadt' }));
    expect(m.pins[0]).toMatchObject({ sync: true, pageId: 'stadt' });
    m = changePin(m, 'a', { x: 9, id: 'x' } as never);
    expect(m.pins[0]).toMatchObject({ id: 'a', x: 9 });
    expect(removePin(m, 'a').pins).toEqual([]);
  });

  it('zeigt Name und Symbol der Seite nur beim Abgleich', () => {
    const stadt = { ...newPage({ id: 'stadt', parentId: null, order: 1, now: 1, title: 'Hafenstadt' }), icon: 'castle' };
    const get = (id: string) => (id === 'stadt' ? stadt : undefined);
    const pin = { ...newPin({ id: 'a', x: 0, y: 0, pageId: 'stadt', name: 'Eigen' }) };
    expect(pinView(pin, get)).toMatchObject({ name: 'Hafenstadt', icon: 'castle' });
    expect(pinView({ ...pin, sync: false }, get)).toMatchObject({ name: 'Eigen', icon: 'map-pin' });
    expect(pinView({ ...pin, pageId: 'weg' }, get)).toMatchObject({ name: 'Eigen', page: null });
  });

  it('hält Punkte auf dem Bild und liest Unbrauchbares als leer', () => {
    expect(clampToMap({ width: 10, height: 5 }, -3, 9)).toEqual({ x: 0, y: 5 });
    expect(reviveMap({ pins: [{ id: 'a', x: 'x', shape: 'stern' }, 7] }).pins).toMatchObject([{ id: 'a', x: 0, shape: 'pin', label: 'hover' }]);
  });
});

// Erfundene Karte: 100 × 50 Pixel, ein Pin, ein Weg, eine Fläche, eine Beschriftung.
const sample = (): PageMap => {
  let m: PageMap = { ...EMPTY_MAP, file: 'bild.png', width: 100, height: 50 };
  m = addPin(m, newPin({ id: 'pin', x: 10, y: 10 }));
  m = addShape(m, newShape({ id: 'weg', kind: 'path', points: [[0, 0], [30, 40]] }));
  m = addShape(m, newShape({ id: 'reich', kind: 'region', points: [[60, 10], [90, 10], [90, 40], [60, 40]] }));
  return addLabel(m, newLabel({ id: 'schrift', x: 50, y: 25, text: 'Nordmark' }));
};

describe('Formen und Beschriftungen', () => {
  it('legt an und ändert, ohne die Kennung zu verlieren', () => {
    let m = sample();
    expect(m.shapes[0]).toMatchObject({ kind: 'path', width: 2, dashed: false, zoom: [0, 1], groupId: null });
    expect(m.labels[0]).toMatchObject({ text: 'Nordmark', size: 'medium', pageId: null, zoom: [0, 1], groupId: null });
    m = changeShape(m, 'weg', { dashed: true, id: 'x' });
    m = changeLabel(m, 'schrift', { size: 'large', id: 'x' });
    expect(m.shapes[0]).toMatchObject({ id: 'weg', dashed: true });
    expect(m.labels[0]).toMatchObject({ id: 'schrift', size: 'large' });
  });

  it('kopiert die Punkte einer neuen Form', () => {
    const points: [number, number][] = [[1, 2], [3, 4]];
    const s = newShape({ id: 'a', kind: 'path', points });
    (points[0] as [number, number])[0] = 99;
    expect(s.points[0]).toEqual([1, 2]);
  });

  it('nennt eine Beschriftung nach ihrem Text, sonst nach der Seite', () => {
    const burg = newPage({ id: 'burg', parentId: null, order: 1, now: 1, title: 'Felsenburg' });
    const get = (id: string) => (id === 'burg' ? burg : undefined);
    expect(labelText(newLabel({ id: 'a', x: 0, y: 0, text: ' Eigen ' }), get)).toBe('Eigen');
    expect(labelText(newLabel({ id: 'a', x: 0, y: 0, pageId: 'burg' }), get)).toBe('Felsenburg');
    expect(labelText(newLabel({ id: 'a', x: 0, y: 0 }), get)).toBe('Beschriftung');
  });

  it('sammelt Verweise aller Objekte', () => {
    let m = sample();
    m = changePin(m, 'pin', { pageId: 'a' });
    m = changeShape(m, 'reich', { pageId: 'b' });
    m = changeLabel(m, 'schrift', { pageId: 'a' });
    expect(linkedPageIds(m)).toEqual(['a', 'b']);
  });
});

describe('Verknüpfung lösen', () => {
  const stadt = { ...newPage({ id: 'stadt', parentId: null, order: 1, now: 1, title: 'Hafenstadt' }), icon: 'castle' };
  const leer = newPage({ id: 'leer', parentId: null, order: 1, now: 1, title: ' ' });
  const get = (id: string) => (id === 'stadt' ? stadt : id === 'leer' ? leer : undefined);

  it('lässt beim Pin stehen, was zuletzt zu sehen war', () => {
    let m = addPin(EMPTY_MAP, newPin({ id: 'a', x: 0, y: 0, pageId: 'stadt', name: 'Alt' }));
    m = addPin(m, { ...newPin({ id: 'b', x: 0, y: 0, pageId: 'stadt', name: 'Eigen' }), sync: false });
    m = addPin(m, newPin({ id: 'c', x: 0, y: 0, pageId: 'leer' }));
    m = addPin(m, { ...newPin({ id: 'd', x: 0, y: 0, pageId: 'stadt' }), sync: false });
    const n = unlinkObjects(m, ['a', 'b', 'c', 'd'], get);
    expect(n.pins[0]).toMatchObject({ pageId: null, sync: false, name: 'Hafenstadt', icon: 'castle' });
    expect(n.pins[1]).toMatchObject({ pageId: null, name: 'Eigen', icon: 'map-pin' });
    // Platzhalter („Ohne Titel“, „Pin“) werden nie als Name festgeschrieben.
    expect(n.pins[2]).toMatchObject({ pageId: null, sync: false, name: '' });
    expect(n.pins[3]).toMatchObject({ pageId: null, name: 'Hafenstadt', icon: 'map-pin' });
  });

  it('gibt Formen und Beschriftungen den Titel der Seite, wenn sie keinen eigenen Namen haben', () => {
    let m = addShape(EMPTY_MAP, newShape({ id: 's', kind: 'path', points: [[0, 0], [1, 1]], pageId: 'stadt' }));
    m = addLabel(m, newLabel({ id: 'l', x: 0, y: 0, pageId: 'leer' }));
    m = addLabel(m, newLabel({ id: 'k', x: 0, y: 0, pageId: 'stadt', text: 'Eigen' }));
    const n = unlinkObjects(m, ['s', 'l'], get);
    expect(n.shapes[0]).toMatchObject({ pageId: null, name: 'Hafenstadt' });
    expect(n.labels[0]).toMatchObject({ pageId: null, text: '' });
    expect(n.labels[1]).toBe(m.labels[1]);
    expect(unlinkObjects(n, ['s', 'l'], get)).toBe(n);
  });
});

describe('Karte in Worten', () => {
  it('zählt alles Eingezeichnete, nicht nur Pins', () => {
    expect(isMapUsed(EMPTY_MAP)).toBe(false);
    expect(mapInventory(EMPTY_MAP)).toBe('');
    const shapes = addShape(EMPTY_MAP, newShape({ id: 'f', kind: 'region', points: [[0, 0], [1, 0], [1, 1]] }));
    expect(isMapUsed(shapes)).toBe(true);
    expect(isMapUsed(addLabel(EMPTY_MAP, newLabel({ id: 'l', x: 0, y: 0 })))).toBe(true);
    expect(isMapUsed({ ...EMPTY_MAP, file: 'bild.png' })).toBe(true);
    expect(mapInventory(shapes)).toBe('1 Fläche');
    expect(mapInventory(sample())).toBe('1 Pin, 1 Fläche, 1 Weg, 1 Beschriftung');
    expect(mapInventory(addPin(sample(), newPin({ id: 'p2', x: 1, y: 1 })))).toBe('2 Pins, 1 Fläche, 1 Weg, 1 Beschriftung');
  });
});

describe('Objekte allgemein', () => {
  it('findet Objekte jeder Sorte', () => {
    const m = sample();
    expect(objectById(m, 'pin')?.type).toBe('pin');
    expect(objectById(m, 'reich')?.type).toBe('shape');
    expect(objectById(m, 'schrift')?.type).toBe('label');
    expect(objectById(m, 'nichts')).toBeNull();
    expect(allObjects(m).map((o) => o.object.id)).toEqual(['pin', 'weg', 'reich', 'schrift']);
  });

  it('entfernt mehrere auf einmal und lässt die Vorlage unberührt', () => {
    const m = sample();
    const n = removeObjects(m, ['pin', 'reich', 'schrift']);
    expect(allObjects(n).map((o) => o.object.id)).toEqual(['weg']);
    expect(allObjects(m)).toHaveLength(4);
    expect(removeObjects(m, [])).toBe(m);
  });

  it('verschiebt und hält alles auf dem Bild; Formen behalten ihre Gestalt', () => {
    const m = sample();
    const n = moveObjects(m, new Set(['pin', 'reich', 'schrift']), 20, 30);
    // Die Fläche stößt rechts und unten an: nur 10 Pixel Platz – das gilt dann für die ganze Auswahl,
    // damit die Objekte ihre Anordnung zueinander behalten.
    expect(moveDelta(m, ['pin', 'reich', 'schrift'], 20, 30)).toEqual({ dx: 10, dy: 10 });
    expect(n.pins[0]).toMatchObject({ x: 20, y: 20 });
    expect(n.labels[0]).toMatchObject({ x: 60, y: 35 });
    expect(n.shapes[1]?.points).toEqual([[70, 20], [100, 20], [100, 50], [70, 50]]);
    // Allein hat der Pin mehr Platz.
    expect(moveObjects(m, ['pin'], 20, 30).pins[0]).toMatchObject({ x: 30, y: 40 });
    expect(moveDelta(m, [], 20, 30)).toEqual({ dx: 0, dy: 0 });
    expect(n.shapes[0]).toBe(m.shapes[0]);
    expect(m.pins[0]).toMatchObject({ x: 10, y: 10 });
    expect(moveObjects(m, ['pin'], -500, -500).pins[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('schiebt nichts zurück, was schon außerhalb liegt, und rechnet ohne Bild frei', () => {
    const out = addPin({ ...EMPTY_MAP, width: 100, height: 50 }, newPin({ id: 'a', x: -5, y: 60 }));
    expect(moveObjects(out, ['a'], 0, 0).pins[0]).toMatchObject({ x: -5, y: 60 });
    expect(moveObjects(out, ['a'], -3, 3).pins[0]).toMatchObject({ x: -5, y: 60 });
    expect(moveObjects(out, ['a'], 10, -20).pins[0]).toMatchObject({ x: 5, y: 40 });
    const free = addPin(EMPTY_MAP, newPin({ id: 'a', x: 1, y: 1 }));
    expect(moveObjects(free, ['a'], 500, -500).pins[0]).toMatchObject({ x: 501, y: -499 });
  });

  it('verdoppelt mit neuen Kennungen und Versatz', () => {
    let n = 0;
    const m = sample();
    const d = duplicateObjects(m, ['pin', 'weg', 'schrift', 'fehlt'], () => `k${++n}`, 5);
    expect(d.ids).toEqual(['k1', 'k2', 'k3']);
    expect(d.map.pins[1]).toMatchObject({ id: 'k1', x: 15, y: 15 });
    expect(d.map.shapes[2]).toMatchObject({ id: 'k2', points: [[5, 5], [35, 45]] });
    expect(d.map.labels[1]).toMatchObject({ id: 'k3', x: 55, y: 30, text: 'Nordmark' });
    expect(allObjects(m)).toHaveLength(4);
    expect(duplicateObjects(m, [], () => 'x')).toEqual({ map: m, ids: [] });
  });

  it('setzt Farbe, Gruppe und Zoombereich für mehrere', () => {
    let m = addGroup(sample(), 'g', 'Städte');
    m = setObjectsColor(m, ['pin', 'weg', 'schrift'], '#112233');
    expect([m.pins[0]?.color, m.shapes[0]?.color, m.labels[0]?.color]).toEqual(['#112233', '#112233', '#112233']);
    expect(m.shapes[1]?.color).not.toBe('#112233');
    m = setObjectsGroup(m, ['pin', 'reich'], 'g');
    expect([m.pins[0]?.groupId, m.shapes[1]?.groupId, m.labels[0]?.groupId]).toEqual(['g', 'g', null]);
    expect(setObjectsGroup(m, ['pin'], 'gibt-es-nicht').pins[0]?.groupId).toBeNull();
    m = setObjectsZoom(m, ['pin', 'schrift'], [0.9, 0.25]);
    expect(m.pins[0]?.zoom).toEqual([0.25, 0.9]);
    expect(m.labels[0]?.zoom).toEqual([0.25, 0.9]);
    expect(setObjectsZoom(m, ['pin'], [-3, 7]).pins[0]?.zoom).toEqual([0, 1]);
  });
});

describe('Gruppen', () => {
  const grouped = () => {
    let m = addGroup(addGroup(addGroup(sample(), 'a', 'Städte'), 'b', 'Wege'), 'c', 'Reiche');
    m = setObjectsGroup(m, ['pin'], 'a');
    return setObjectsGroup(m, ['weg'], 'b');
  };

  it('benennt um, blendet aus und löst auf, ohne Objekte zu verlieren', () => {
    let m = renameGroup(grouped(), 'a', 'Orte');
    expect(m.groups[0]).toEqual({ id: 'a', name: 'Orte', hidden: false });
    m = toggleGroupHidden(m, 'a');
    expect(m.groups[0]?.hidden).toBe(true);
    expect(toggleGroupHidden(m, 'a').groups[0]?.hidden).toBe(false);
    m = removeGroup(m, 'a');
    expect(m.groups.map((g) => g.id)).toEqual(['b', 'c']);
    expect(m.pins[0]).toMatchObject({ id: 'pin', groupId: null });
    expect(m.shapes[0]?.groupId).toBe('b');
  });

  it('zeigt eine Gruppe allein und beim zweiten Mal wieder alle', () => {
    const solo = soloGroup(grouped(), 'b');
    expect(solo.groups.map((g) => g.hidden)).toEqual([true, false, true]);
    expect(isSoloGroup(solo, 'b')).toBe(true);
    expect(soloGroup(solo, 'a').groups.map((g) => g.hidden)).toEqual([false, true, true]);
    expect(soloGroup(solo, 'b').groups.map((g) => g.hidden)).toEqual([false, false, false]);
    expect(soloGroup(solo, 'fehlt')).toBe(solo);
  });

  it('verbindet Gruppe und Zoombereich zur Sichtbarkeit', () => {
    let m = setObjectsZoom(grouped(), ['pin'], [0.5, 1]);
    const pin = () => m.pins[0] as PageMap['pins'][number];
    expect(isObjectVisible(m, pin(), 0.2)).toBe(false);
    expect(isObjectVisible(m, pin(), 0.5)).toBe(true);
    expect(isObjectVisible(m, pin(), 0.2, { ignoreZoom: true })).toBe(true);
    m = toggleGroupHidden(m, 'a');
    expect(isObjectVisible(m, pin(), 0.8)).toBe(false);
    expect(isObjectVisible(m, pin(), 0.8, { ignoreGroups: true })).toBe(true);
    // Ohne Gruppe zählt nur der Zoom.
    expect(isObjectVisible(m, m.labels[0] as PageMap['labels'][number], 0)).toBe(true);
    expect(zoomFraction(1, -2, 2)).toBe(0.75);
    expect(zoomFraction(9, -2, 2)).toBe(1);
    expect(zoomFraction(1, 3, 3)).toBe(0);
  });
});

describe('Geometrie', () => {
  it('misst Länge, Fläche und Umfang', () => {
    expect(pathLength([[0, 0], [3, 4], [3, 10]])).toBe(11);
    expect(pathLength([[5, 5]])).toBe(0);
    expect(regionArea([[0, 0], [10, 0], [10, 5], [0, 5]])).toBe(50);
    expect(regionArea([[0, 5], [10, 5], [10, 0], [0, 0]])).toBe(50);
    expect(regionArea([[0, 0], [1, 1]])).toBe(0);
    expect(regionPerimeter([[0, 0], [10, 0], [10, 5], [0, 5]])).toBe(30);
  });

  it('schreibt Maße deutsch und schweigt ohne Maßstab', () => {
    const scale = { perPixel: 0.5, unit: 'km' };
    expect(formatMeasure(24.8, scale, 'length')).toBe('12,4 km');
    expect(formatMeasure(12.4, scale, 'area')).toBe('3,1 km²');
    expect(formatMeasure(20, scale, 'length')).toBe('10 km');
    expect(formatMeasure(2469134, scale, 'length')).toBe('1.234.567 km');
    expect(formatMeasure(10, { perPixel: 1, unit: '' }, 'length')).toBe('10');
    expect(formatMeasure(10, null, 'length')).toBeNull();
    // Kleine Maße (Stadtkarte) verschwinden nicht zu „0“.
    const town = { perPixel: 0.01, unit: 'km' };
    expect(formatMeasure(4, town, 'length')).toBe('40 m');
    expect(formatMeasure(400, town, 'area')).toBe('0,04 km²');
    expect(formatMeasure(50, town, 'length')).toBe('500 m');
    expect(formatMeasure(12.34, town, 'length')).toBe('123 m');
    expect(formatMeasure(0.04, town, 'length')).toBe('0,4 m');
    expect(formatMeasure(0, town, 'length')).toBe('0 km');
    expect(formatMeasure(-0.000001, town, 'length')).toBe('0 km');
    expect(formatMeasure(10, { perPixel: 0, unit: 'km' }, 'area')).toBeNull();
  });

  it('wählt mit dem Rahmen aus, egal in welche Richtung gezogen', () => {
    expect(pointInRect(5, 5, { x1: 10, y1: 10, x2: 0, y2: 0 })).toBe(true);
    expect(pointInRect(11, 5, { x1: 10, y1: 10, x2: 0, y2: 0 })).toBe(false);
    const m = sample();
    expect(objectsInRect(m, { x1: 0, y1: 0, x2: 55, y2: 30 })).toEqual(['pin', 'weg', 'schrift']);
    expect(objectsInRect(m, { x1: 95, y1: 45, x2: 85, y2: 35 })).toEqual(['reich']);
    expect(objectsInRect(m, { x1: 70, y1: 20, x2: 80, y2: 30 })).toEqual([]);
  });

  it('rastet zuerst an Eckpunkten, dann an Kanten ein', () => {
    const m = sample();
    expect(snapPoint(m, 61, 12, 5)).toEqual({ x: 60, y: 10, snapped: 'vertex', shapeId: 'reich' });
    expect(snapPoint(m, 75, 12, 5)).toEqual({ x: 75, y: 10, snapped: 'edge', shapeId: 'reich' });
    // Die schließende Kante einer Fläche zählt mit, bei einem Weg gibt es keine.
    expect(snapPoint(m, 58, 25, 5)).toMatchObject({ x: 60, y: 25, snapped: 'edge' });
    expect(snapPoint(m, 75, 25, 5)).toEqual({ x: 75, y: 25, snapped: null, shapeId: null });
    expect(snapPoint(m, 61, 12, 5, 'reich')).toMatchObject({ x: 61, y: 12, snapped: null });
    const onPath = snapPoint(m, 17, 18, 5);
    expect(onPath.snapped).toBe('edge');
    expect(onPath.x * 4).toBeCloseTo(onPath.y * 3);
  });
});

describe('Rückgängig', () => {
  it('geht zurück und wieder vor', () => {
    let h = pushHistory(pushHistory(emptyHistory<string>(), 'a'), 'b');
    const back = undo(h, 'c');
    expect(back).toEqual({ history: { past: ['a'], future: ['c'] }, value: 'b' });
    const again = redo(back?.history ?? h, 'b');
    expect(again).toEqual({ history: { past: ['a', 'b'], future: [] }, value: 'c' });
    h = pushHistory(back?.history ?? h, 'neu');
    expect(h.future).toEqual([]);
    expect(undo(emptyHistory<string>(), 'x')).toBeNull();
    expect(redo(emptyHistory<string>(), 'x')).toBeNull();
  });

  it('behält höchstens so viele Stände wie erlaubt', () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < 5; i++) h = pushHistory(h, i, 3);
    expect(h.past).toEqual([2, 3, 4]);
  });
});

describe('Lesen gespeicherter Karten', () => {
  it('ergänzt bei alten Ständen die neuen Angaben', () => {
    const old = reviveMap({
      file: 'bild.png', width: 100, height: 50,
      pins: [{ id: 'a', x: 1, y: 2, name: 'Ort' }],
      shapes: [{ id: 's', kind: 'region', points: [[0, 0], [1, 0], [1, 1]] }],
    });
    expect(old.pins[0]).toMatchObject({ id: 'a', zoom: [0, 1], groupId: null });
    expect(old.shapes[0]).toMatchObject({ id: 's', zoom: [0, 1], groupId: null });
    expect(old.labels).toEqual([]);
    expect(old.groups).toEqual([]);
  });

  it('liest Beschriftungen, Gruppen und Zoombereiche und räumt Unbrauchbares auf', () => {
    const m = reviveMap({
      groups: [{ id: 'g', name: 'Orte', hidden: true }, { name: 'ohne Kennung' }, 4],
      pins: [{ id: 'a', groupId: 'g', zoom: [0.8, 0.2] }, { id: 'b', groupId: 'weg', zoom: ['x', 1] }],
      labels: [{ id: 'l', x: 3, y: 4, text: 'Nordmark', size: 'riesig', groupId: 'g', zoom: [0.5, 2] }, { text: 'ohne Kennung' }],
    });
    expect(m.groups).toEqual([{ id: 'g', name: 'Orte', hidden: true }]);
    expect(m.pins[0]).toMatchObject({ groupId: 'g', zoom: [0.2, 0.8] });
    expect(m.pins[1]).toMatchObject({ groupId: null, zoom: [0, 1] });
    expect(m.labels).toEqual([{ id: 'l', x: 3, y: 4, text: 'Nordmark', size: 'medium', color: '#d9d6cf', pageId: null, zoom: [0.5, 1], groupId: 'g' }]);
  });

  it('übersteht Speichern und Lesen unverändert', () => {
    const m = setObjectsGroup(addGroup(sample(), 'g', 'Orte'), ['pin', 'schrift'], 'g');
    expect(reviveMap(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });
});

describe('Zoomspanne', () => {
  it('hängt nur von der Bildgröße ab', () => {
    expect(zoomSpan({ width: 2048, height: 1024 })).toEqual([-2, 4]);
    expect(zoomSpan({ width: 512, height: 300 })).toEqual([0, 4]);
  });
  it('bleibt auch ohne Bild und bei winzigen Bildern eine echte Spanne', () => {
    expect(zoomSpan({ width: 0, height: 0 })).toEqual([0, 4]);
    expect(zoomSpan({ width: 8, height: 8 })).toEqual([3, 4]);
  });
});

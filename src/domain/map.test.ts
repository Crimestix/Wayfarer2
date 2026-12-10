import { describe, expect, it } from 'vitest';
import { addMapTab, addPin, changePin, clampToMap, EMPTY_MAP, firstMapTab, newPin, pinView, removePin, reviveMap, updateMap } from './map';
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

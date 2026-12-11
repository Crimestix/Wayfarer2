import { describe, expect, it } from 'vitest';
import { newPage } from '../domain/pages';
import { lacksLkMaps, addLkMaps, applyMapFiles, collectMapUrls, convertLkExport, parseLkExport } from './legendkeeper';

// Erfundene Sicherung: eine Seite mit Kartenreiter, eine zweite als Ziel eines Pins.
const backup = () => parseLkExport({
  resources: [
    {
      id: 'land', name: 'Land', pos: 'a',
      documents: [
        { id: 'd1', name: 'Text', type: 'page', isFirst: true, pos: 'a', content: { type: 'doc', content: [] } },
        {
          id: 'd2', name: 'Karte', type: 'map', pos: 'b',
          map: { mapId: 'https://assets.legendkeeper.com/bild.png', min_x: 0, max_x: 800, min_y: -400, max_y: 0, max_zoom: 2 },
          presentation: { calibration: { realUnitsPerMapUnit: 40, unit: 'km' } },
          content: { pins: [
            { id: 'p1', name: 'Ort', pos: [-50, 100], uri: 'lk://resources/stadt/docs/x', iconShape: 'shield-medium', iconColor: '#112233', isSynced: true },
            { id: 'p2', name: 'Frei', pos: [-10, 20], uri: 'p2', isSynced: false },
            { id: 'p3', name: 'Straße', type: 'path', polyline: [[-1, 2], [-3, 4]], color: '#EF4444', strokeWidth: 3, strokeStyle: 'dashed' },
            { id: 'p4', name: 'Reich', type: 'region', polygon: [[0, 0], [-10, 0], [-10, 10]], fillOpacity: 0.5 },
            { id: 'p5', name: 'Dorf', pos: [-20, 30], visibilityRange: [0.5, 1] },
            { id: 'p6', name: 'Pfad', type: 'path', polyline: [[-1, 1], [-2, 2]], visibilityRange: [0.9, 0.25] },
            { id: 'p7', name: 'Hof', pos: [-5, 5], visibilityRange: ['x', 2] },
          ] },
        },
        { id: 'd3', name: 'Leer', type: 'map', pos: 'c', content: { pins: [] } },
      ],
    },
    { id: 'stadt', name: 'Stadt', pos: 'b', documents: [] },
  ],
});

describe('Karten aus LegendKeeper', () => {
  it('rechnet Punkte in Bildpixel um und übernimmt Verweise, Formen und Maßstab', () => {
    let n = 0;
    const land = convertLkExport(backup(), { now: 1, makeId: () => `n${++n}` }).pages[0];
    const map = land?.tabs.find((t) => t.map)?.map;
    expect(land?.tabs.map((t) => t.name)).toEqual(['Karte']);
    expect(map).toMatchObject({ width: 800, height: 400, sourceId: 'd2', scale: { perPixel: 10, unit: 'km' } });
    expect(map?.pins[0]).toMatchObject({ x: 400, y: 200, pageId: 'stadt', sync: true, shape: 'square', color: '#112233' });
    expect(map?.pins[1]).toMatchObject({ x: 80, y: 40, pageId: null, sync: false, shape: 'pin' });
    expect(map?.shapes[0]).toMatchObject({ kind: 'path', points: [[8, 4], [16, 12]], dashed: true, width: 3 });
    expect(map?.shapes[1]).toMatchObject({ kind: 'region', fill: 0.5 });
  });

  it('übernimmt den sichtbaren Zoombereich und füllt Neues mit Vorgaben', () => {
    let n = 0;
    const map = convertLkExport(backup(), { now: 1, makeId: () => `n${++n}` }).pages[0]?.tabs.find((t) => t.map)?.map;
    expect(map?.labels).toEqual([]);
    expect(map?.groups).toEqual([]);
    expect(map?.pins[0]).toMatchObject({ zoom: [0, 1], groupId: null });
    expect(map?.pins[2]).toMatchObject({ name: 'Dorf', zoom: [0.5, 1], groupId: null });
    expect(map?.pins[3]).toMatchObject({ name: 'Hof', zoom: [0, 1] });
    expect(map?.shapes[0]).toMatchObject({ zoom: [0, 1], groupId: null });
    expect(map?.shapes[2]).toMatchObject({ name: 'Pfad', zoom: [0.25, 0.9] });
  });

  it('holt Karten nach, ohne sie zu verdoppeln, und setzt die Bilder ein', () => {
    let n = 0;
    const opts = { now: 5, makeId: () => `m${++n}` };
    const current = [newPage({ id: 'land', parentId: null, order: 1, now: 1, title: 'Land' })];
    const first = addLkMaps(current, backup(), opts);
    expect(first).toMatchObject({ maps: 1, pins: 4 });
    // „stadt“ gibt es hier nicht (mehr): der Pin bleibt, aber ohne Verweis.
    expect(first.pages[0]?.tabs[0]?.map?.pins[0]).toMatchObject({ pageId: null, sync: false });
    expect(collectMapUrls(first.pages)).toEqual(['https://assets.legendkeeper.com/bild.png']);
    const done = applyMapFiles(first.pages, new Map([['https://assets.legendkeeper.com/bild.png', 'a.png']]));
    expect(done[0]?.tabs[0]?.map?.file).toBe('a.png');
    expect(addLkMaps(done, backup(), opts).maps).toBe(0);
    expect(applyMapFiles(first.pages, new Map())[0]?.tabs[0]?.map?.file).toBeNull();
  });

  it('erkennt übernommene Projekte ohne Karten', () => {
    const lk = newPage({ id: 'ab12cd34', parentId: null, order: 1, now: 1, title: 'Land' });
    const own = newPage({ id: '0b0e5a6e-1111-4222-8333-444455556666', parentId: null, order: 2, now: 1, title: 'Eigenes' });
    expect(lacksLkMaps([own])).toBe(false);
    expect(lacksLkMaps([lk, own])).toBe(true);
    const withMap = { ...lk, tabs: [{ id: 't', name: 'Karte', content: lk.content, map: { file: null, width: 0, height: 0, pins: [], shapes: [], labels: [], groups: [], scale: null, sourceId: 'd2', sourceRev: 2, party: null, partyPinId: null, links: [], plain: false, hiddenKinds: [] } }] };
    const oldMap = { ...withMap, tabs: withMap.tabs.map((t) => ({ ...t, map: { ...t.map, sourceRev: 0 } })) };
    expect(lacksLkMaps([oldMap, own])).toBe(true);
    expect(lacksLkMaps([withMap, own])).toBe(false);
  });

  it('rückt ältere Übernahmen an die richtige Stelle und lässt selbst Gesetztes liegen', () => {
    // 7000 Pixel breit: 2^5 Pixel je Einheit, auch wenn „max_zoom“ 4 sagt.
    const exp = parseLkExport({
      resources: [{
        id: 'ab12cd34', name: 'Land', pos: 'a',
        documents: [{
          id: 'k1', name: 'Karte', type: 'map', pos: 'a',
          map: { mapId: 'https://assets.legendkeeper.com/gross.png', min_x: 0, max_x: 7000, min_y: -5000, max_y: 0, max_zoom: 4 },
          presentation: { calibration: { realUnitsPerMapUnit: 32, unit: 'km' } },
          content: { pins: [
            { id: 'p1', name: 'Ort', pos: [-50, 100] },
            { id: 'p2', name: 'Weg', type: 'path', polyline: [[-10, 10], [-20, 30]] },
          ] },
        }],
      }],
    });
    let n = 0;
    const opts = { now: 9, makeId: () => `r${++n}` };
    const fresh = convertLkExport(exp, opts).pages[0]?.tabs[0]?.map;
    expect(fresh?.pins[0]).toMatchObject({ x: 3200, y: 1600 });
    expect(fresh?.scale?.perPixel).toBe(1);

    // So lag es nach der ersten Fassung (2^4), dazu ein selbst gesetzter Pin.
    const page = newPage({ id: 'ab12cd34', parentId: null, order: 1, now: 1, title: 'Land' });
    const own = { ...fresh!.pins[0]!, id: 'own', x: 123, y: 456 };
    const old = {
      ...fresh!, sourceRev: 0, scale: { perPixel: 2, unit: 'km' },
      pins: [{ ...fresh!.pins[0]!, x: 1600, y: 800 }, own],
      shapes: [{ ...fresh!.shapes[0]!, points: [[160, 160], [480, 320]] as [number, number][] }],
      // Die Gruppe steht auf dem alten Pin – sie geht mit ihm mit.
      party: { x: 1600, y: 800 }, partyPinId: fresh!.pins[0]!.id,
    };
    const r = addLkMaps([{ ...page, tabs: [{ id: 't', name: 'Karte', content: page.content, map: old }] }], exp, opts);
    const map = r.pages[0]?.tabs[0]?.map;
    expect(r).toMatchObject({ maps: 0, fixed: 1 });
    expect(map?.pins).toMatchObject([{ x: 3200, y: 1600 }, { id: 'own', x: 123, y: 456 }]);
    expect(map?.shapes[0]?.points).toEqual([[320, 320], [960, 640]]);
    expect(map).toMatchObject({ sourceRev: 2, scale: { perPixel: 1 }, party: { x: 3200, y: 1600 }, partyPinId: fresh!.pins[0]!.id });
    expect(addLkMaps(r.pages, exp, opts)).toMatchObject({ maps: 0, fixed: 0, pages: [] });
  });
});

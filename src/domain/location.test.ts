import { describe, expect, it } from 'vitest';
import { addPin, addShape, EMPTY_MAP, newPin, newShape, type PageMap } from './map';
import { buildContainerIndex, liegtIn } from './location';
import { newPage } from './pages';
import { newCalendar } from './calendar';
import { scenesAt, scenesStagedAt } from './scenes';
import type { Page } from './types';

// Erfundene Welt: Weltkarte › Nordreich › Hafenstadt › Schänke.
const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const base: PageMap = { ...EMPTY_MAP, file: 'k.png', width: 10, height: 10 };
const withPins = (p: Page, linked: string[], regions: string[] = []): Page => {
  let m = linked.reduce((acc, id, i) => addPin(acc, newPin({ id: `pin-${i}`, x: 1, y: 1, pageId: id })), base);
  m = regions.reduce((acc, id, i) => addShape(acc, newShape({ id: `f-${i}`, kind: 'region', points: [[0, 0], [1, 0], [1, 1]], pageId: id })), m);
  return { ...p, tabs: [{ id: 'karte', name: 'Karte', content: p.content, map: m }] };
};

describe('Liegt in', () => {
  const welt = withPins(page('Weltkarte'), [], ['Nordreich']);
  const reich = withPins(page('Nordreich'), ['Hafenstadt', 'Hafenstadt']);
  const stadt = withPins(page('Hafenstadt'), ['Schänke']);
  const insel = withPins(page('Insel'), ['Schänke']);
  const schaenke = page('Schänke');
  const pages = [welt, reich, stadt, insel, schaenke];
  const get = (id: string) => pages.find((p) => p.id === id);
  const ids = (chains: Page[][]) => chains.map((c) => c.map((p) => p.id));

  it('folgt Pins und Flächen nach außen, die nächste Stelle zuerst', () => {
    const index = buildContainerIndex(pages);
    expect(index.get('Hafenstadt')).toEqual(['Nordreich']);
    expect(ids(liegtIn(index, 'Schänke', get))).toEqual([['Hafenstadt', 'Nordreich', 'Weltkarte'], ['Insel']]);
    expect(ids(liegtIn(index, 'Weltkarte', get))).toEqual([]);
  });

  it('Papierkorb und Vorlagen zählen nicht; das Ergebnis lässt sich begrenzen', () => {
    const trashed = pages.map((p) => (p.id === 'Insel' ? { ...p, deletedAt: 3 } : p));
    expect(ids(liegtIn(buildContainerIndex(trashed), 'Schänke', (id) => trashed.find((p) => p.id === id)))).toEqual([['Hafenstadt', 'Nordreich', 'Weltkarte']]);
    const tpl = pages.map((p) => (p.id === 'Insel' ? { ...p, isTemplate: true } : p));
    expect(buildContainerIndex(tpl).get('Schänke')).toEqual(['Hafenstadt']);
    expect(liegtIn(buildContainerIndex(pages), 'Schänke', get, 1)).toHaveLength(1);
  });

  it('läuft bei Kreisen nicht endlos', () => {
    const a = withPins(page('A'), ['B']);
    const b = withPins(page('B'), ['A', 'B']);
    const ring = [a, b];
    const index = buildContainerIndex(ring);
    expect(ids(liegtIn(index, 'A', (id) => ring.find((p) => p.id === id)))).toEqual([['B']]);
    expect(ids(liegtIn(index, 'B', (id) => ring.find((p) => p.id === id)))).toEqual([['A']]);
  });
});

describe('Szenen an einem Ort', () => {
  const cal = newCalendar();
  const pin = { mapPageId: 'Hafenstadt', mapTabId: 'karte', pinId: 'pin-0' };
  const scene = (id: string, extra: Partial<Page> = {}) => page(id, { story: true, storyKind: 'scene', stage: pin, ...extra });
  const pages = [
    scene('Ankunft'),
    scene('Nachtmarkt', { window: { days: [], from: '20:00', to: '02:00' } }),
    scene('Gespielt', { playState: 'played' }),
    scene('Weg', { deletedAt: 4 }),
    page('Weltseite', { stage: pin }),
    scene('Anderswo', { stage: { ...pin, pinId: 'pin-9' } }),
  ];

  it('listet alle Szenen am Pin und die, die jetzt dran sind', () => {
    expect(scenesStagedAt(pin, pages).map((p) => p.id)).toEqual(['Ankunft', 'Nachtmarkt', 'Gespielt']);
    expect(scenesAt(pin, { calendar: cal, now: 12 * 60 }, pages).map((p) => p.id)).toEqual(['Ankunft']);
    expect(scenesAt(pin, { calendar: cal, now: 1440 + 60 }, pages).map((p) => p.id)).toEqual(['Ankunft', 'Nachtmarkt']);
  });
});

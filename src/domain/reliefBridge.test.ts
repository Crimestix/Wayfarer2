import { describe, expect, it } from 'vitest';
import { EMPTY_WORLD, newCalendar, type World } from './calendar';
import { addPin, EMPTY_MAP, newPin, type PageMap } from './map';
import { newPage } from './pages';
import { changeMessages, fullMessage, readCommand, reliefState } from './reliefBridge';
import type { Page, RoutineEntry } from './types';

// Erfundene Welt: Kesselbruck mit Schänke und Markt.
const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const withMap = (p: Page, pins: [string, string | null][]): Page => ({
  ...p,
  tabs: [{ id: 'karte', name: 'Karte', content: p.content, map: pins.reduce((m, [id, pageId]) => addPin(m, newPin({ id, x: 1, y: 1, pageId })), { ...EMPTY_MAP, file: 'k.png', width: 10, height: 10 } as PageMap) }],
});
const entry = (id: string, from: string, to: string, pin: string): RoutineEntry => ({ id, days: [], from, to, placePinId: pin, mapPageId: 'Kesselbruck', mapTabId: 'karte' });
const world = (hour: number, extra: Partial<World> = {}): World => ({ ...EMPTY_WORLD, calendar: newCalendar(), now: 3 * 1440 + hour * 60, ...extra });

const pages: Page[] = [
  page('ort', { isTemplate: true, title: 'Siedlung' }),
  withMap(page('Kesselbruck', { kindIds: ['ort'], aliases: ['Die Brücke'], summary: ' Stadt am Fluss. ', banner: { file: 'b.png', offsetY: 50 } }), [['p-schaenke', 'Schänke'], ['p-markt', null], ['p-wirt', 'Wirt']]),
  page('Schänke', { parentId: 'Kesselbruck', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'streng geheim' }] }] } }),
  page('Wirt', { presence: { mode: 'stationary' } }),
  page('Händlerin', { presence: { mode: 'moving', routine: [entry('a', '08:00', '12:00', 'p-markt'), entry('b', '18:00', '23:00', 'p-schaenke')] } }),
  page('Zauber', { area: 'spells' }),
  page('Alt', { deletedAt: 5 }),
];
const at = (hour: number) => reliefState(pages, world(hour));

describe('Stand für RELIEF', () => {
  it('schickt Seiten in Kurzform, ohne Vorlagen, Papierkorb und Zauber', () => {
    const s = at(9);
    expect([...s.pages.keys()]).toEqual(['Kesselbruck', 'Schänke', 'Wirt', 'Händlerin']);
    expect(s.pages.get('Kesselbruck')).toEqual({
      id: 'Kesselbruck', titel: 'Kesselbruck', bereich: 'world', sorte: 'place', zweitnamen: ['Die Brücke'], arten: ['Siedlung'], kurz: 'Stadt am Fluss.', banner: 'b.png',
    });
    expect(s.pages.get('Schänke')).toMatchObject({ eltern: 'Kesselbruck', liegtIn: ['Kesselbruck'] });
  });

  it('gibt nie den Text einer Seite heraus', () => {
    expect(JSON.stringify(fullMessage('Probe', at(9)))).not.toContain('geheim');
  });

  it('weiß, wer gerade wo ist', () => {
    const where = (hour: number) => at(hour).pages.get('Händlerin')?.istBei;
    expect(where(9)).toEqual(['Kesselbruck']);
    expect(where(20)).toEqual(['Schänke']);
    expect(where(3)).toBeUndefined();
    expect(at(3).pages.get('Wirt')?.istBei).toEqual(['Kesselbruck']);
  });

  it('nennt Zeit und Ort der Gruppe', () => {
    const w = reliefState(pages, world(21, { placeId: 'Schänke' })).world;
    expect(w).toMatchObject({ minute: 21 * 60, uhr: '21:00', gruppeBei: 'Schänke' });
    expect(w.datum).toContain('4. Monat 1');
    expect(reliefState([], EMPTY_WORLD).world.datum).toBeNull();
  });
});

describe('Änderungen für RELIEF', () => {
  it('schweigt, wenn nichts anders ist', () => {
    expect(changeMessages(at(9), at(9))).toEqual([]);
  });

  it('schickt nur, was sich geändert hat', () => {
    const next = reliefState(pages.filter((p) => p.id !== 'Wirt').map((p) => (p.id === 'Schänke' ? { ...p, title: 'Zum Kessel' } : p)), world(9));
    expect(changeMessages(at(9), next)).toEqual([{ v: 1, art: 'seiten', neu: [{ ...at(9).pages.get('Schänke'), titel: 'Zum Kessel' }], weg: ['Wirt'] }]);
  });

  it('vergeht Zeit, kommen Weltzeit und gewanderte Personen mit', () => {
    const m = changeMessages(at(9), at(20));
    expect(m.map((x) => x.art)).toEqual(['seiten', 'welt']);
    expect(m[0]).toMatchObject({ neu: [{ id: 'Händlerin', istBei: ['Schänke'] }], weg: [] });
  });
});

describe('Wünsche von RELIEF', () => {
  it('liest nur, was es kennt', () => {
    expect(readCommand('{"id":"1","art":"seite.oeffnen","seite":"Schänke"}')).toEqual({ id: '1', art: 'seite.oeffnen', seite: 'Schänke' });
    for (const bad of ['', '[]', '{"id":"1","art":"seite.loeschen","seite":"x"}', '{"art":"seite.oeffnen","seite":"x"}', '{"id":"1","art":"seite.oeffnen"}']) expect(readCommand(bad)).toBeNull();
  });
});

import { msLimit } from './testLimit';
import { describe, expect, it } from 'vitest';
import { newCalendar } from './calendar';
import { addPin, EMPTY_MAP, newPin, type PageMap } from './map';
import { newPage } from './pages';
import { scenesStagedAt, waitingSceneCounts } from './scenes';
import { buildTree } from './tree';
import type { Page } from './types';
import { inPool, poolItemNote, sameWait, scenePool, scenesWaitingFor, setWait, waitCandidates, waitLabel, waitNote, waitOf, type PoolInput } from './waits';

const noon = { calendar: newCalendar(), now: 12 * 60 };
const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const scene = (id: string, extra: Partial<Page> = {}) => page(id, { story: true, storyKind: 'scene', ...extra });
const withMap = (id: string, pins: [string, string | null][], extra: Partial<Page> = {}): Page => {
  const map = pins.reduce((m, [pin, to]) => addPin(m, newPin({ id: pin, x: 1, y: 1, pageId: to, name: pin })), { ...EMPTY_MAP } as PageMap);
  const p = page(id, extra);
  return { ...p, tabs: [{ id: 'k', name: 'Karte', content: p.content, map }] };
};
const pin = (mapPageId: string, pinId: string) => ({ mapPageId, mapTabId: 'k', pinId });
const night = { days: [], from: '22:00', to: '02:00' };

const world = [
  withMap('Insel', [['p1', 'Stadt'], ['p2', 'Turm'], ['frei', null]]),
  withMap('Stadt', [['p3', 'Schenke'], ['p4', 'Wache']]),
  page('Turm'),
  page('Schenke'),
  page('Keller', { parentId: 'Schenke' }),
  page('Wirt', { presence: { mode: 'stationary' } }),
  page('Wache', { presence: { mode: 'moving', routine: [] } }),
];
const pool = (scenes: Page[], over: Partial<PoolInput> = {}) => {
  const pages = [...world, ...scenes];
  return scenePool({ pages, tree: buildTree(pages), world: noon, placeId: null, closeIds: [], frontId: null, runningId: null, chapterId: null, ...over });
};
const ids = (items: { page: Page }[]) => items.map((i) => i.page.id);

describe('Wo eine Szene wartet', () => {
  const get = (id: string) => world.find((p) => p.id === id);

  it('ist immer nur eines: Seite, Pin oder überall', () => {
    const s = scene('A');
    expect(waitOf(s)).toBeNull();
    const atPin = setWait(s, { kind: 'pin', pin: pin('Insel', 'p1') }, 5);
    expect(atPin.stage).toEqual(pin('Insel', 'p1'));
    const atPage = setWait(atPin, { kind: 'page', pageId: 'Turm' }, 6);
    expect(atPage).toMatchObject({ stage: null, waitsAt: 'Turm', updatedAt: 6 });
    expect(setWait(atPage, { kind: 'page', pageId: 'Turm' }, 7)).toBe(atPage);
    const free = setWait(atPage, null, 8);
    expect(waitOf(free)).toBeNull();
    expect('waitsAt' in free).toBe(false);
    expect(sameWait(waitOf(atPin), waitOf(atPage))).toBe(false);
  });

  it('nennt den Namen – und null, wenn es die Seite nicht mehr gibt', () => {
    expect(waitLabel({ kind: 'page', pageId: 'Turm' }, get)).toBe('Turm');
    expect(waitLabel({ kind: 'page', pageId: 'weg' }, get)).toBeNull();
    expect(waitNote(scene('A', { waitsAt: 'Turm' }), get, 'Szene')).toContain('„Turm“');
    expect(waitNote(scene('A', { waitsAt: 'weg' }), get, 'Szene')).toContain('gibt es nicht mehr');
    expect(waitNote(scene('A'), get, 'Szene')).toContain('Jederzeit');
    expect(waitNote(scene('A', { playState: 'played' }), get, 'Szene')).toContain('Erledigt');
  });
});

describe('Der Vorrat am Spieltisch', () => {
  it('ohne Ort der Gruppe stehen Szenen ohne Angabe unter „Jederzeit“, die anderen woanders', () => {
    const r = pool([scene('Wagen'), scene('Gespräch', { waitsAt: 'Wirt' })]);
    expect(ids(r.anytime)).toEqual(['Wagen']);
    expect(ids(r.elsewhere)).toEqual(['Gespräch']);
    expect(r.here).toEqual([]);
  });

  it('„Hier“: am Ort, bei jemandem dort, bei der geöffneten Seite', () => {
    const s = [scene('Streit', { waitsAt: 'Schenke' }), scene('Gespräch', { waitsAt: 'Wirt', order: 2 }), scene('Fern', { waitsAt: 'Turm' })];
    expect(ids(pool(s, { placeId: 'Schenke', closeIds: ['Wirt'] }).here)).toEqual(['Streit', 'Gespräch']);
    expect(ids(pool(s, { frontId: 'Wirt' }).here)).toEqual(['Gespräch']);
    // Beim Ansehen der Szene selbst bleibt sie stehen.
    expect(ids(pool(s, { frontId: 'Gespräch' }).here)).toEqual(['Gespräch']);
    const at = pool(s, { placeId: 'Schenke', closeIds: ['Wirt'] }).here;
    expect(at.map((i) => i.where)).toEqual([null, 'Wirt']);
  });

  it('kennt Orte innerhalb und ringsum – aber niemanden, der umherzieht und nicht da ist', () => {
    const s = [scene('Stadtfest', { waitsAt: 'Stadt' }), scene('Fass', { waitsAt: 'Keller' }), scene('Patrouille', { waitsAt: 'Wache' }), scene('Streit', { waitsAt: 'Schenke' })];
    expect(ids(pool(s, { placeId: 'Schenke' }).here)).toEqual(['Streit', 'Fass', 'Stadtfest']);
    expect(ids(pool(s, { placeId: 'Stadt' }).here)).toEqual(['Stadtfest', 'Fass', 'Streit']);
    expect(ids(pool(s, { placeId: 'Stadt', closeIds: ['Wache'] }).here)).toContain('Patrouille');
    expect(ids(pool(s, { placeId: 'Turm' }).here)).toEqual([]);
  });

  it('eine Szene am Pin zählt wie bei der Seite, zu der er führt', () => {
    const s = [scene('Ankunft', { stage: pin('Insel', 'p1') }), scene('Bucht', { stage: pin('Insel', 'frei') })];
    expect(ids(pool(s, { placeId: 'Stadt' }).here)).toEqual(['Ankunft']);
    expect(ids(pool(s, { placeId: 'Insel' }).here)).toEqual(['Ankunft', 'Bucht']);
  });

  it('ein Rückweg auf der Karte macht aus der Region keinen Teil der Stadt', () => {
    const pages = [
      withMap('Reich', [['a', 'A'], ['b', 'B']]), withMap('A', [['raus', 'Reich']]), withMap('B', [['tor', 'Tor von B']]), page('Tor von B'),
      scene('Fern', { waitsAt: 'Tor von B' }), scene('Nah', { waitsAt: 'A' }),
    ];
    const r = scenePool({ pages, tree: buildTree(pages), world: noon, placeId: 'A', closeIds: [], frontId: null, runningId: null, chapterId: null });
    expect(ids(r.here)).toEqual(['Nah']);
    expect(ids(r.elsewhere)).toEqual(['Fern']);
  });

  it('eine alte Szene am Pin einer Person, die umherzieht, bleibt an diesem Pin', () => {
    expect(ids(pool([scene('Alt', { stage: pin('Stadt', 'p4') })], { placeId: 'Stadt' }).here)).toEqual(['Alt']);
  });

  it('ein Pin ohne Seite zählt, wenn die Gruppenmarke dort steht oder seine Karte offen ist', () => {
    const s = scene('Bucht', { stage: pin('Insel', 'frei') });
    expect(ids(pool([s], { placeId: 'Turm' }).here)).toEqual([]);
    expect(ids(pool([s], { frontId: 'Insel' }).here)).toEqual(['Bucht']);
    const pages = [...world, s].map((p) => (p.id === 'Insel' ? { ...p, tabs: p.tabs.map((t) => (t.map ? { ...t, map: { ...t.map, partyPinId: 'frei' } } : t)) } : p));
    const r = scenePool({ pages, tree: buildTree(pages), world: noon, placeId: 'Turm', closeIds: [], frontId: null, runningId: null, chapterId: null });
    expect(ids(r.here)).toEqual(['Bucht']);
  });

  it('auch ein Rückweg über Umwege trennt; direkte Nachbarn auf der Karte zählen trotzdem', () => {
    const pages = [
      withMap('Region', [['a', 'Ort'], ['b', 'Burg']]), withMap('Ort', [['c', 'Krug']]), withMap('Krug', [['d', 'Region']]), page('Burg'),
      withMap('Dorf', [['e', 'Mühle']]), withMap('Mühle', [['f', 'Dorf']]),
      scene('Belagerung', { waitsAt: 'Burg' }), scene('Mahlstein', { waitsAt: 'Mühle' }),
    ];
    const at = (placeId: string) => ids(scenePool({ pages, tree: buildTree(pages), world: noon, placeId, closeIds: [], frontId: null, runningId: null, chapterId: null }).here);
    expect(at('Krug')).toEqual([]);
    expect(at('Dorf')).toEqual(['Mahlstein']);
  });

  it('Szenen an einem Pin ohne Seite bleiben stehen, während man eine davon ansieht; auch die frei gesetzte Marke zählt', () => {
    const s = [scene('A', { stage: pin('Insel', 'frei') }), scene('B', { stage: pin('Insel', 'frei') })];
    expect(ids(pool(s, { frontId: 'A' }).here)).toEqual(['A', 'B']);
    const pages = [...world, ...s].map((p) => (p.id === 'Insel' ? { ...p, tabs: p.tabs.map((t) => (t.map ? { ...t, map: { ...t.map, party: { x: 1, y: 1 }, partyPinId: null } } : t)) } : p));
    const r = scenePool({ pages, tree: buildTree(pages), world: noon, placeId: 'Turm', closeIds: [], frontId: null, runningId: null, chapterId: null });
    expect(ids(r.here)).toEqual(['A', 'B']);
  });

  it('wer umherzieht, zählt dort, wo ihn der Tagesablauf gerade hinstellt', () => {
    const routine = [{ id: 'r', days: [], from: '08:00', to: '18:00', mapPageId: 'Schenke', mapTabId: 'k', placePinId: 'theke' }];
    const pages = [
      ...world.filter((p) => p.id !== 'Schenke' && p.id !== 'Wache'), withMap('Schenke', [['theke', null]]),
      page('Wache', { presence: { mode: 'moving', routine } }), scene('Verhör', { waitsAt: 'Wache' }),
    ];
    const at = (now: number) => ids(scenePool({ pages, tree: buildTree(pages), world: { ...noon, now }, placeId: 'Stadt', closeIds: [], frontId: null, runningId: null, chapterId: null }).here);
    expect(at(12 * 60)).toEqual(['Verhör']);
    expect(at(20 * 60)).toEqual([]);
  });

  it('bleibt mit vielen Seiten schnell', () => {
    const many = Array.from({ length: 2000 }, (_, i) => (i % 4 === 0 ? scene(`s${i}`, { waitsAt: `p${i + 1}` }) : withMap(`p${i}`, [['x', `p${i + 1}`]], { parentId: i % 20 === 1 ? null : `p${i - 1}` })));
    const pages = [...world, ...many];
    const tree = buildTree(pages);
    const start = performance.now();
    scenePool({ pages, tree, world: noon, placeId: 'p41', closeIds: [], frontId: null, runningId: null, chapterId: null });
    const ms = performance.now() - start;
    expect(ms).toBeLessThan(msLimit(1000));
  });

  it('nichts verschwindet still: falsche Uhrzeit steht hinten, fehlender Ort unter „Jederzeit“', () => {
    const r = pool([scene('Nachts', { window: night }), scene('Wagen'), scene('Verwaist', { waitsAt: 'weg', order: 2 })]);
    expect(ids(r.anytime)).toEqual(['Wagen', 'Verwaist', 'Nachts']);
    const last = r.anytime[2]!;
    expect(last.timeFits).toBe(false);
    expect(poolItemNote(last)).toMatch(/^erst /);
    expect(poolItemNote(r.anytime[1]!)).toBe('Ort oder Person gibt es nicht mehr');
  });

  it('Gespieltes, Laufendes, Akte und Papierkorb gehören nicht hinein', () => {
    const s = [
      scene('Gespielt', { playState: 'played' }), scene('Läuft'), scene('Weg', { deletedAt: 3 }), page('Akt', { story: true, storyKind: 'act' }),
      page('Notiz', { story: true }), page('Alt', { story: true, waitsAt: 'Turm' }),
    ];
    const r = pool(s, { runningId: 'Läuft' });
    expect(ids([...r.here, ...r.anytime, ...r.elsewhere])).toEqual(['Alt']);
    expect(inPool(s[4]!)).toBe(false);
  });

  it('unter „Jederzeit“ stehen die Szenen des Kapitels vorn, in dem gerade gespielt wird', () => {
    const s = [
      page('Eins', { story: true, storyKind: 'chapter', order: 1 }), page('Zwei', { story: true, storyKind: 'chapter', order: 2 }),
      scene('a', { parentId: 'Eins' }), scene('b', { parentId: 'Zwei', order: 1 }), scene('c', { parentId: 'Zwei', order: 2 }),
    ];
    expect(ids(pool(s).anytime)).toEqual(['a', 'b', 'c']);
    expect(ids(pool(s, { runningId: 'b', chapterId: 'Zwei' }).anytime)).toEqual(['c', 'a']);
    expect(ids(pool(s, { chapterId: 'Zwei' }).anytime)).toEqual(['b', 'c', 'a']);
  });
});

describe('Auf Seite und Karte', () => {
  const scenes = [scene('Fertig', { waitsAt: 'Stadt', playState: 'played' }), scene('Fest', { waitsAt: 'Stadt' }), scene('Ankunft', { stage: pin('Insel', 'p1') }), scene('Streife', { waitsAt: 'Wache' })];
  const pages = [...world, ...scenes];
  const get = (id: string) => pages.find((p) => p.id === id);

  it('zeigt, was bei einer Seite wartet – offene zuerst', () => {
    expect(scenesWaitingFor('Stadt', pages, get).map((p) => p.id)).toEqual(['Ankunft', 'Fest', 'Fertig']);
    expect(scenesWaitingFor('Insel', pages, get)).toEqual([]);
  });

  it('der Pin zu einer Seite zeigt auch, was bei ihr wartet – nicht bei Personen, die umherziehen', () => {
    expect(scenesStagedAt(pin('Insel', 'p1'), pages).map((p) => p.id)).toEqual(['Fertig', 'Fest', 'Ankunft']);
    expect(scenesStagedAt(pin('Stadt', 'p4'), pages)).toEqual([]);
    expect([...waitingSceneCounts(pin('Insel', 'x'), pages, noon, true)]).toEqual([['p1', 2]]);
    expect([...waitingSceneCounts(pin('Stadt', 'x'), pages, noon, true)]).toEqual([]);
  });

  it('bietet Orte und Personen zuerst an, Szenen nie; gesucht wird auch im Zweitnamen', () => {
    const all = [...pages, page('Aal', { aliases: ['Turmwächter'] })];
    const found = waitCandidates(all, '').map((p) => p.id);
    expect(found.indexOf('Wirt')).toBeLessThan(found.indexOf('Aal'));
    expect(found).not.toContain('Fest');
    expect(waitCandidates(all, 'turm').map((p) => p.id)).toEqual(['Turm', 'Aal']);
  });
});

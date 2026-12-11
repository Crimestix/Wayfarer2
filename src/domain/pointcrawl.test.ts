import { describe, expect, it } from 'vitest';
import { newCalendar, type World } from './calendar';
import {
  addLink, addPin, changeLink, duplicateObjects, EMPTY_MAP, entranceOf, findLink, hasCanvas, isMapUsed, linksOf, makePlain, mapInventory, moveObjects,
  newPin, PLAIN_MAP_SIZE, removeLink, removeObjects, removePin, reviveMap, setEntrance, setParty, setPartyAtPin, type PageMap,
} from './map';
import { newPage } from './pages';
import { crawlPins, crawlStart, linkText, nextStop, pinPath, planTrip, tripText, walkTrip } from './pointcrawl';
import { TRAVEL_MODES } from './travel';
import type { Page } from './types';

// Erfundene Welt: ein kleiner Pointcrawl im Moorland.
const base: PageMap = { ...EMPTY_MAP, file: 'moor.png', width: 1000, height: 1000 };
const pins = (m: PageMap, list: [string, number, number][]) => list.reduce((acc, [id, x, y]) => addPin(acc, newPin({ id, x, y, name: id })), m);
const link = (m: PageMap, id: string, a: string, b: string) => addLink(m, { id, a, b });

function moor(): PageMap {
  let m = pins(base, [['tor', 0, 0], ['bruecke', 100, 0], ['muehle', 200, 0], ['dorf', 300, 0], ['umweg', 100, 400]]);
  m = link(m, 'l1', 'tor', 'bruecke');
  m = link(m, 'l2', 'bruecke', 'muehle');
  m = link(m, 'l3', 'muehle', 'dorf');
  m = link(m, 'l4', 'tor', 'umweg');
  m = link(m, 'l5', 'umweg', 'dorf');
  return m;
}

describe('Verbindungen zwischen Pins', () => {
  it('verbindet zwei Pins einmal, nie einen mit sich selbst oder mit fehlenden', () => {
    const m = pins(base, [['a', 0, 0], ['b', 10, 0]]);
    const one = link(m, 'x', 'a', 'b');
    expect(one.links).toEqual([{ id: 'x', a: 'a', b: 'b', note: '', points: [] }]);
    expect(link(one, 'y', 'b', 'a')).toBe(one);
    expect(link(m, 'y', 'a', 'a')).toBe(m);
    expect(link(m, 'y', 'a', 'fehlt')).toBe(m);
    expect(findLink(one, 'b', 'a')?.id).toBe('x');
    expect(linksOf(one, 'b')).toEqual([{ link: one.links[0], other: 'a' }]);
    expect(changeLink(one, 'x', { note: 'Furt' }).links[0]?.note).toBe('Furt');
    expect(removeLink(one, 'x').links).toEqual([]);
    expect(removeLink(one, 'nichts')).toBe(one);
  });

  it('entfernt mit einem Pin auch seine Verbindungen und den Stand der Gruppe auf ihm', () => {
    let m = setPartyAtPin(moor(), 'bruecke');
    expect(m.partyPinId).toBe('bruecke');
    m = removePin(m, 'bruecke');
    expect(m.links.map((l) => l.id)).toEqual(['l3', 'l4', 'l5']);
    expect(m.partyPinId).toBeNull();
    expect(removeObjects(moor(), ['tor', 'dorf']).links.map((l) => l.id)).toEqual(['l2']);
  });

  it('verdoppelt Verbindungen nur, wenn beide Pins mitkommen; die Kopie ist kein Eingang', () => {
    let n = 0;
    const m = setEntrance(moor(), 'tor', true);
    const r = duplicateObjects(m, ['tor', 'bruecke', 'dorf'], () => `k${++n}`);
    const copies = r.map.links.slice(m.links.length);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ a: 'k1', b: 'k2' });
    expect(r.map.pins.filter((p) => p.entrance).map((p) => p.id)).toEqual(['tor']);
  });

  it('hat höchstens einen Eingang', () => {
    let m = setEntrance(moor(), 'tor', true);
    m = setEntrance(m, 'dorf', true);
    expect(entranceOf(m)?.id).toBe('dorf');
    expect(m.pins.filter((p) => p.entrance)).toHaveLength(1);
    m = setEntrance(m, 'dorf', false);
    expect(entranceOf(m)).toBeNull();
    expect(setEntrance(m, 'dorf', false)).toBe(m);
  });

  it('die Gruppe steht auf einem Pin, geht mit ihm mit und verlässt ihn beim freien Setzen', () => {
    let m = setPartyAtPin(moor(), 'muehle');
    expect(m.party).toEqual({ x: 200, y: 0 });
    m = moveObjects(m, ['muehle'], 0, 50);
    expect(m.party).toEqual({ x: 200, y: 50 });
    expect(m.partyPinId).toBe('muehle');
    expect(setParty(m, { x: 200, y: 50 }).partyPinId).toBe('muehle');
    expect(setParty(m, { x: 5, y: 5 }).partyPinId).toBeNull();
    expect(setParty(m, null)).toMatchObject({ party: null, partyPinId: null });
  });

  it('liest Verbindungen, Eingang und Stand der Gruppe nachsichtig', () => {
    const m = reviveMap({
      file: 'moor.png', width: 10, height: 10,
      pins: [{ id: 'a', entrance: true }, { id: 'b', entrance: true }, { id: 'c' }],
      links: [
        { id: 'x', a: 'a', b: 'b', note: 'Steg' },
        { id: 'y', a: 'b', b: 'a' },
        { id: 'z', a: 'a', b: 'fehlt' },
        { id: 'w', a: 'c', b: 'c' },
        { a: 'a', b: 'c' },
        'Unsinn',
        { id: 'v', a: 'c', b: 'b', note: 7 },
      ],
      party: { x: 1, y: 1 },
      partyPinId: 'c',
      plain: 'ja',
    });
    expect(m.links).toEqual([{ id: 'x', a: 'a', b: 'b', note: 'Steg', points: [] }, { id: 'v', a: 'c', b: 'b', note: '', points: [] }]);
    expect(m.pins.map((p) => p.entrance)).toEqual([true, false, false]);
    expect(m.partyPinId).toBe('c');
    expect(m.plain).toBe(false);
    expect(reviveMap({ pins: [{ id: 'a' }], partyPinId: 'a' }).partyPinId).toBeNull();
    const old = reviveMap({ file: 'alt.png', pins: [{ id: 'a' }] });
    expect(old).toMatchObject({ links: [], partyPinId: null, plain: false });
    expect(old.pins[0]?.entrance).toBe(false);
    const saved = setPartyAtPin(setEntrance(moor(), 'tor', true), 'dorf');
    expect(reviveMap(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('schlichte Karte: feste Größe, ohne Bild, gilt als Karte', () => {
    expect(hasCanvas(EMPTY_MAP)).toBe(false);
    const plain = makePlain(EMPTY_MAP);
    expect(plain).toMatchObject({ file: null, plain: true, ...PLAIN_MAP_SIZE });
    expect(hasCanvas(plain)).toBe(true);
    expect(isMapUsed(plain)).toBe(true);
    expect(makePlain(base)).toBe(base);
    expect(reviveMap(JSON.parse(JSON.stringify(plain)))).toEqual(plain);
    expect(mapInventory(moor())).toBe('5 Pins, 5 Verbindungen');
  });
});

describe('Kürzester Weg über Verbindungen', () => {
  it('ohne Maßstab zählen die Schritte', () => {
    const p = pinPath(moor(), 'tor', 'dorf');
    expect(p).toMatchObject({ pinIds: ['tor', 'umweg', 'dorf'], linkIds: ['l4', 'l5'], hops: 2 });
  });

  it('mit Maßstab zählt die Länge', () => {
    const m = { ...moor(), scale: { perPixel: 0.01, unit: 'km' } };
    const p = pinPath(m, 'tor', 'dorf');
    expect(p?.pinIds).toEqual(['tor', 'bruecke', 'muehle', 'dorf']);
    expect(p?.pixels).toBeCloseTo(300);
    expect(pinPath(m, 'dorf', 'tor')?.pinIds).toEqual(['dorf', 'muehle', 'bruecke', 'tor']);
  });

  it('findet nichts ohne Verbindung, und Start = Ziel ist kein Weg', () => {
    const m = pins(moor(), [['insel', 900, 900]]);
    expect(pinPath(m, 'tor', 'insel')).toBeNull();
    expect(pinPath(m, 'tor', 'fehlt')).toBeNull();
    expect(pinPath(m, 'tor', 'tor')).toEqual({ pinIds: ['tor'], linkIds: [], pixels: 0, hops: 0 });
  });

  it('meidet Pins, die nicht begehbar sind', () => {
    expect(pinPath(moor(), 'tor', 'dorf', { usable: (p) => p.id !== 'umweg' })?.pinIds).toEqual(['tor', 'bruecke', 'muehle', 'dorf']);
  });

  it('Länge und Dauer einer Verbindung nur mit Maßstab', () => {
    const foot = TRAVEL_MODES[0] ?? null;
    const m = moor();
    const l = m.links[0] as (typeof m.links)[number];
    expect(linkText(m, l, foot)).toBeNull();
    // 100 px × 0,0482803 km = 4,828 km = 3 Meilen: eine Stunde zu Fuß.
    const scaled = { ...m, scale: { perPixel: 0.04828032, unit: 'km' } };
    expect(linkText(scaled, l, foot)).toBe('4,8 km · 1 Std.');
    expect(linkText(scaled, l, null)).toBe('4,8 km');
  });
});

// ---------------------------------------------------------------- Reise mit Halt

const cal = newCalendar();
const DAY = 1440;

function scene(id: string, pinId: string, extra: Partial<Page> = {}): Page {
  return { ...newPage({ id, parentId: null, order: 1, now: 1, title: id, story: true, storyKind: 'scene' }), stage: { mapPageId: 'moorland', mapTabId: 'karte', pinId }, ...extra };
}

describe('Reise planen', () => {
  const foot = TRAVEL_MODES[0] ?? null;
  const scaled = { ...moor(), scale: { perPixel: 0.04828032, unit: 'km' } };
  const where = { map: scaled, mapPageId: 'moorland', mapTabId: 'karte' };
  const world = { calendar: cal, now: 2 * DAY + 8 * 60 };

  it('rechnet Stück für Stück die Ankunftszeiten', () => {
    const plan = planTrip(where, 'tor', 'dorf', world, [], foot);
    expect(plan?.legs.map((l) => [l.to, l.minutes, l.arriveAt - world.now])).toEqual([['bruecke', 60, 60], ['muehle', 60, 120], ['dorf', 60, 180]]);
    expect(plan).toMatchObject({ totalMinutes: 180, timed: true, stopIndex: null, stopScenes: [] });
    expect(tripText(plan as NonNullable<typeof plan>, (id) => id)).toBe('über bruecke › muehle › dorf · 3 Std.');
  });

  it('hält am ersten Pin, an dem bei Ankunft eine Szene wartet', () => {
    const pages = [
      scene('Zoll', 'muehle', { window: { days: [], from: '09:30', to: '10:30' } }),
      scene('Spuk', 'bruecke', { window: { days: [], from: '20:00', to: '04:00' } }),
      scene('Fest', 'dorf'),
    ];
    const plan = planTrip(where, 'tor', 'dorf', world, pages, foot);
    // Ankunft an der Mühle um 10:00 – der Spuk an der Brücke (09:00) ist nicht dran.
    expect(plan?.stopIndex).toBe(1);
    expect(plan?.stopScenes.map((p) => p.id)).toEqual(['Zoll']);
    const played = pages.map((p) => (p.id === 'Zoll' ? { ...p, playState: 'played' as const } : p));
    const later = planTrip(where, 'tor', 'dorf', world, played, foot);
    expect(later?.stopIndex).toBe(2);
    expect(later?.stopScenes.map((p) => p.id)).toEqual(['Fest']);
    // Weiterreisen ab dem Halt: der Halt selbst zählt nicht noch einmal.
    expect(planTrip(where, 'muehle', 'dorf', { ...world, now: world.now + 120 }, pages, foot)?.stopScenes.map((p) => p.id)).toEqual(['Fest']);
  });

  it('ohne Maßstab vergeht keine Zeit, Szenen gelten zur jetzigen Zeit', () => {
    const plan = planTrip({ ...where, map: moor() }, 'tor', 'dorf', world, [scene('Fest', 'dorf')], foot);
    expect(plan).toMatchObject({ timed: false, totalMinutes: 0, stopIndex: 1 });
    expect(plan?.path.pinIds).toEqual(['tor', 'umweg', 'dorf']);
    expect(tripText(plan as NonNullable<typeof plan>, (id) => id)).toBe('über umweg › dorf');
  });

  it('ohne Kalender werden Szenen zur jetzigen Zeit gesucht – es vergeht ja keine', () => {
    const plain = { calendar: null, now: 8 * 60 };
    // Um 9 Uhr spielte die Szene an der Brücke – angekommen wird aber um 8 Uhr (keine Zeit vergeht).
    const later = [scene('Zoll', 'bruecke', { window: { days: [], from: '09:00', to: '10:00' } })];
    const plan = planTrip(where, 'tor', 'dorf', plain, later, foot);
    expect(plan?.legs.map((l) => l.arriveAt)).toEqual([480, 480, 480]);
    expect(plan?.stopIndex).toBeNull();
    // Was jetzt spielt, hält die Reise an.
    const now = [scene('Markt', 'muehle', { window: { days: [], from: '08:00', to: '08:30' } })];
    expect(planTrip(where, 'tor', 'dorf', plain, now, foot)?.stopIndex).toBe(1);
  });

  it('Szenen anderer Karten zählen nicht; ohne Weg gibt es keinen Plan', () => {
    const other = { ...scene('Fest', 'dorf'), stage: { mapPageId: 'anderswo', mapTabId: 'karte', pinId: 'dorf' } };
    expect(planTrip(where, 'tor', 'dorf', world, [other], foot)?.stopIndex).toBeNull();
    expect(planTrip(where, 'tor', 'fehlt', world, [], foot)).toBeNull();
  });
});

// ---------------------------------------------------------------- Reisen am Tisch

describe('Reisen am Tisch', () => {
  const foot = TRAVEL_MODES[0] ?? null;
  const scaled = { ...moor(), scale: { perPixel: 0.04828032, unit: 'km' } };
  const where = { map: scaled, mapPageId: 'moorland', mapTabId: 'karte' };
  const world: World = { calendar: cal, now: 2 * DAY + 8 * 60, previousNow: null, placeId: 'heide' };
  const places: Record<string, string> = { muehle: 'seite-muehle', dorf: 'seite-dorf' };
  const placeOf = (pinId: string) => places[pinId] ?? null;

  it('beginnt beim Pin der Gruppe, sonst am Eingang – nur mit Verbindungen', () => {
    const m = setEntrance(scaled, 'tor', true);
    expect(crawlStart(m)).toBe('tor');
    expect(crawlStart(setPartyAtPin(m, 'muehle'))).toBe('muehle');
    // Frei gesetzte Gruppe steht auf keinem Pin: dann zählt der Eingang.
    expect(crawlStart(setParty(setPartyAtPin(m, 'muehle'), { x: 7, y: 7 }))).toBe('tor');
    expect(crawlStart(scaled)).toBeNull();
    expect(crawlStart(setEntrance(pins(base, [['a', 0, 0]]), 'a', true))).toBeNull();
  });

  it('nimmt Start und Ziel der Route als Pins, die Gruppe nur auf einem Pin', () => {
    const m = setPartyAtPin(scaled, 'tor');
    const pin = (pinId: string) => ({ pinId, party: false });
    const party = { pinId: null, party: true };
    expect(crawlPins(m, { start: party, end: pin('dorf') })).toEqual({ from: 'tor', to: 'dorf' });
    expect(crawlPins(m, { start: pin('muehle'), end: pin('dorf') })).toEqual({ from: 'muehle', to: 'dorf' });
    expect(crawlPins(m, { start: party, end: pin('tor') })).toBeNull();
    expect(crawlPins(m, { start: party, end: null })).toBeNull();
    expect(crawlPins(setParty(m, { x: 7, y: 7 }), { start: party, end: pin('dorf') })).toBeNull();
    expect(crawlPins(m, { start: pin('tor'), end: { pinId: null, party: false } })).toBeNull();
    expect(crawlPins({ ...m, links: [] }, { start: party, end: pin('dorf') })).toBeNull();
  });

  it('geht bis zum Halt: Zeit vergeht Stück für Stück in einem Sprung, der Ort wird die Seite des Pins', () => {
    const pages = [scene('Zoll', 'muehle', { window: { days: [], from: '09:30', to: '10:30' } }), scene('Fest', 'dorf')];
    const plan = planTrip(where, 'tor', 'dorf', world, pages, foot);
    const first = plan ? walkTrip(world, plan, placeOf) : null;
    expect(first?.step).toMatchObject({ pinId: 'muehle', minutes: 120, arrived: false });
    expect(first?.step.legs.map((l) => l.to)).toEqual(['bruecke', 'muehle']);
    expect(first?.step.scenes.map((p) => p.id)).toEqual(['Zoll']);
    expect(first?.world).toEqual({ calendar: cal, now: world.now + 120, previousNow: world.now, placeId: 'seite-muehle' });
    // Weiterreisen ab dem Halt, mit der Zeit von dort: Ankunft im Dorf, wo das Fest wartet.
    const after = first?.world ?? world;
    const rest = planTrip(where, 'muehle', 'dorf', after, pages, foot);
    const second = rest ? walkTrip(after, rest, placeOf) : null;
    expect(second?.step).toMatchObject({ pinId: 'dorf', minutes: 60, arrived: true });
    expect(second?.step.scenes.map((p) => p.id)).toEqual(['Fest']);
    expect(second?.world).toMatchObject({ now: world.now + 180, placeId: 'seite-dorf' });
  });

  it('ohne Halt geht es bis zum Ziel; ein Pin ohne Seite lässt den Ort', () => {
    const plan = planTrip(where, 'muehle', 'bruecke', world, [], foot);
    const done = plan ? walkTrip(world, plan, placeOf) : null;
    expect(done?.step).toMatchObject({ pinId: 'bruecke', minutes: 60, arrived: true, scenes: [] });
    expect(done?.world).toMatchObject({ now: world.now + 60, placeId: 'heide' });
  });

  it('ohne Kalender vergeht keine Zeit, der Ort wechselt trotzdem', () => {
    const plain: World = { ...world, calendar: null };
    const plan = planTrip(where, 'tor', 'muehle', plain, [], foot);
    const done = plan ? walkTrip(plain, plan, placeOf) : null;
    expect(done?.step.minutes).toBe(120);
    expect(done?.world).toEqual({ ...plain, placeId: 'seite-muehle' });
  });

  it('ohne Stücke gibt es nichts zu gehen', () => {
    expect(nextStop({ legs: [], stopIndex: null, stopScenes: [] })).toBeNull();
    const plan = planTrip(where, 'tor', 'tor', world, [], foot);
    expect(plan ? walkTrip(world, plan, placeOf) : 'kein Plan').toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { newCalendar } from './calendar';
import { newEvent } from './events';
import { addPin, EMPTY_MAP, newPin, reviveMap, type MapPin, type PageMap } from './map';
import { newPage } from './pages';
import { addPinShown, autoPinKind, showKindsOf, isKindHidden, kindIndex, pageKind, partyPlaceOf, pinKind, pinOpen, placeMapTab, setPinsKind, toggleHiddenKind } from './pinKind';
import { isEventCurrent, pinLooks } from './pinLook';
import { presentAt } from './presence';
import type { Page } from './types';

// Erfundene Welt: das Dorf Nebelgrund mit Mühle, Köhlerin, Laterne und einem Fest.
const cal = newCalendar();
const DAY = 1440;
const at = (day: number, h: number, m = 0) => ({ calendar: cal, now: day * DAY + h * 60 + m });

const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const withMap = (p: Page, tabId: string, map: PageMap): Page => ({ ...p, tabs: [...p.tabs, { id: tabId, name: 'Karte', content: p.content, map }] });
const imageMap: PageMap = { ...EMPTY_MAP, file: 'n.png', width: 10, height: 10 };
const pin = (id: string, pageId: string | null, kind: MapPin['kind'] = null): MapPin => ({ ...newPin({ id, x: 1, y: 1, pageId }), kind });

const muehle = withMap(page('Mühle'), 'innen', imageMap);
const koehlerin = withMap(page('Köhlerin', { presence: { mode: 'stationary' } }), 'hütte', imageMap);
const laterne = page('Laterne');
const szene = page('Überfall', { story: true });
const fest = page('Erntefest');
const leer = withMap(page('Keller'), 'k', EMPTY_MAP);
const weg = page('Alte Brücke', { deletedAt: 5 });
const pages = [muehle, koehlerin, laterne, szene, fest, leer, weg];
// Das Fest dauert zwei Tage ab Tag 3, 18 Uhr.
const events = [newEvent('e-fest', 3, { title: 'Erntefest', minute: 18 * 60, days: 2, pageId: 'Erntefest', placeId: 'Mühle' })];
const ix = kindIndex(pages, events);

describe('Art eines Pins', () => {
  it('ergibt sich aus der Seite: Person vor Ort vor Ereignis vor Sache', () => {
    expect(pageKind(koehlerin, ix.eventPageIds)).toBe('person'); // Person mit eigener Karte bleibt Person
    expect(pageKind(muehle, ix.eventPageIds)).toBe('place');
    expect(pageKind(leer, ix.eventPageIds)).toBe('place'); // auch eine Karte noch ohne Bild
    expect(pageKind(szene, ix.eventPageIds)).toBe('event');
    expect(pageKind(fest, ix.eventPageIds)).toBe('event'); // Seite eines Ereignisses im Kalender
    expect(pageKind(laterne, ix.eventPageIds)).toBe('thing');
    expect(pageKind(withMap(szene, 'karte', imageMap), ix.eventPageIds)).toBe('place');
  });

  it('eine Seite, um die ein Ereignis nur geht, bleibt, was sie ist', () => {
    const amulett = page('Amulett');
    const raub = newEvent('e-raub', 10, { title: 'Raub des Amuletts', pageId: 'Amulett', placeId: 'Mühle' });
    const eigene = newEvent('e-markt', 12, { title: '  markttag ', pageId: 'Markttag' });
    const markt = page('Markttag');
    const all = [...pages, amulett, markt];
    const ix2 = kindIndex(all, [...events, raub, eigene]);
    expect(ix2.eventPageIds.has('Amulett')).toBe(false);
    expect(pageKind(amulett, ix2.eventPageIds)).toBe('thing');
    expect(pageKind(markt, ix2.eventPageIds)).toBe('event'); // gleicher Titel: die eigene Seite
    const map = [pin('1', 'Amulett')].reduce(addPin, imageMap);
    const dorf = withMap(page('Nebelgrund'), 'karte', map);
    expect(presentAt('Nebelgrund', at(1, 9), [...all, dorf], [raub]).things.map((p) => p.id)).toEqual(['Amulett']);
    // Am Tisch bleibt es eine Sache und wird nie gedämpft.
    expect(pinLooks(map, all, [raub], at(1, 9), { atTable: true }).get('1')).toEqual({ kind: 'thing', muted: false, hidden: false, scene: false, scenes: 0 });
  });

  it('ohne Seite oder mit gelöschter Seite: Sache', () => {
    expect(autoPinKind(pin('a', null), ix)).toBe('thing');
    expect(autoPinKind(pin('b', 'Alte Brücke'), ix)).toBe('thing');
    expect(autoPinKind(pin('c', 'gibt es nicht'), ix)).toBe('thing');
  });

  it('eigene Wahl geht vor; null folgt wieder der Seite', () => {
    expect(pinKind(pin('a', 'Mühle', 'event'), ix)).toBe('event');
    expect(pinKind(pin('a', 'Mühle', null), ix)).toBe('place');
    const m = [pin('a', 'Mühle'), pin('b', 'Laterne'), pin('c', null)].reduce(addPin, EMPTY_MAP);
    const set = setPinsKind(m, ['a', 'b'], 'person');
    expect(set.pins.map((p) => p.kind)).toEqual(['person', 'person', null]);
    expect(setPinsKind(set, ['a', 'b'], 'person')).toBe(set);
    expect(setPinsKind(set, ['a'], null).pins.map((p) => p.kind)).toEqual([null, 'person', null]);
  });

  it('liest Art und ausgeblendete Arten nachsichtig', () => {
    const m = reviveMap({ pins: [{ id: 'a', kind: 'event' }, { id: 'b', kind: 'drache' }, { id: 'c' }], hiddenKinds: ['thing', 'quatsch', 'place', 'thing'] });
    expect(m.pins.map((p) => p.kind)).toEqual(['event', null, null]);
    expect(m.hiddenKinds).toEqual(['place', 'thing']);
    expect(reviveMap({}).hiddenKinds).toEqual([]);
    expect(reviveMap({ hiddenKinds: 'thing' }).hiddenKinds).toEqual([]);
    expect(newPin({ id: 'x', x: 0, y: 0 }).kind).toBeNull();
  });

  it('blendet Arten aus und wieder ein – nichts geht verloren', () => {
    const m = [pin('a', 'Mühle'), pin('b', 'Laterne')].reduce(addPin, EMPTY_MAP);
    const off = toggleHiddenKind(toggleHiddenKind(m, 'thing'), 'place');
    expect(off.hiddenKinds).toEqual(['place', 'thing']);
    expect(off.pins).toBe(m.pins);
    expect(isKindHidden(off, 'thing')).toBe(true);
    expect(toggleHiddenKind(off, 'thing').hiddenKinds).toEqual(['place']);
  });

  it('ein neuer Pin blendet seine ausgeblendete Art wieder ein', () => {
    const m: PageMap = { ...EMPTY_MAP, hiddenKinds: ['person', 'thing'] };
    const lose = addPinShown(m, pin('a', null), ix);
    expect(lose.pins.map((p) => p.id)).toEqual(['a']);
    expect(lose.hiddenKinds).toEqual(['person']);
    expect(addPinShown(m, pin('b', 'Köhlerin'), ix).hiddenKinds).toEqual(['thing']);
    expect(addPinShown(m, pin('c', 'Mühle'), ix).hiddenKinds).toEqual(['person', 'thing']);
  });

  it('eingefügte Pins blenden ihre ausgeblendeten Arten wieder ein, andere bleiben aus', () => {
    const m: PageMap = { ...[pin('a', null), pin('b', 'Köhlerin')].reduce(addPin, EMPTY_MAP), hiddenKinds: ['person', 'thing', 'event'] };
    expect(showKindsOf(m, ['a'], ix).hiddenKinds).toEqual(['person', 'event']);
    expect(showKindsOf(m, ['a', 'b'], ix).hiddenKinds).toEqual(['event']);
    expect(showKindsOf(m, [], ix)).toBe(m);
  });
});

describe('Doppelklick auf einen Pin', () => {
  it('ein Ort öffnet seine Karte, ohne Karte gibt es die Wahl', () => {
    expect(pinOpen(pin('a', 'Mühle'), ix, false)).toEqual({ do: 'map', pageId: 'Mühle', tabId: 'innen' });
    expect(pinOpen(pin('a', 'Mühle'), ix, true)).toEqual({ do: 'text', pageId: 'Mühle' });
    expect(pinOpen(pin('a', 'Laterne', 'place'), ix, false)).toEqual({ do: 'offer', pageId: 'Laterne' });
    expect(pinOpen(pin('a', 'Keller'), ix, false)).toEqual({ do: 'map', pageId: 'Keller', tabId: 'k' });
  });

  it('andere Arten öffnen die Seite; ohne Seite geschieht nichts', () => {
    expect(pinOpen(pin('a', 'Köhlerin'), ix, false)).toEqual({ do: 'page', pageId: 'Köhlerin' });
    expect(pinOpen(pin('a', 'Mühle', 'thing'), ix, false)).toEqual({ do: 'page', pageId: 'Mühle' });
    expect(pinOpen(pin('a', null), ix, false)).toBeNull();
    expect(pinOpen(pin('a', 'Alte Brücke'), ix, false)).toBeNull();
  });

  it('nimmt die erste Karte mit Fläche, sonst die erste überhaupt', () => {
    const beide = withMap(withMap(page('Turm'), 'leer', EMPTY_MAP), 'bild', imageMap);
    expect(placeMapTab(beide)).toBe('bild');
    expect(placeMapTab(leer)).toBe('k');
    expect(placeMapTab(laterne)).toBeNull();
  });
});

describe('Ereignisse am Spieltisch', () => {
  it('eine Szene ist dran, solange sie nicht gespielt ist und ihr Zeitfenster gilt', () => {
    const p = pin('s', 'Überfall');
    expect(isEventCurrent(p, at(1, 9), pages, events)).toBe(true); // ohne Zeitfenster: immer
    const nachts = pages.map((q) => (q.id === 'Überfall' ? { ...q, window: { days: [], from: '22:00', to: '04:00' } } : q));
    expect(isEventCurrent(p, at(1, 9), nachts, events)).toBe(false);
    expect(isEventCurrent(p, at(1, 23), nachts, events)).toBe(true);
    const gespielt = pages.map((q) => (q.id === 'Überfall' ? { ...q, playState: 'played' as const } : q));
    expect(isEventCurrent(p, at(1, 9), gespielt, events)).toBe(false);
  });

  it('ein Ereignis im Kalender ist dran, während es läuft', () => {
    const p = pin('f', 'Erntefest');
    expect(isEventCurrent(p, at(3, 17), pages, events)).toBe(false);
    expect(isEventCurrent(p, at(3, 18), pages, events)).toBe(true);
    expect(isEventCurrent(p, at(4, 23, 59), pages, events)).toBe(true);
    expect(isEventCurrent(p, at(5, 0), pages, events)).toBe(false);
    expect(isEventCurrent(p, { calendar: null, now: 3 * DAY + 19 * 60 }, pages, events)).toBe(false);
  });

  it('ohne Seite oder ohne Zeitangaben gibt es kein „jetzt“', () => {
    expect(isEventCurrent(pin('x', null, 'event'), at(3, 19), pages, events)).toBe(false);
    expect(isEventCurrent(pin('x', 'Laterne', 'event'), at(3, 19), pages, events)).toBe(false);
  });

  it('nur am Tisch und nur Ereignisse werden gedämpft', () => {
    const m = [pin('fest', 'Erntefest'), pin('mühle', 'Mühle'), pin('laterne', 'Laterne', 'event')].reduce(addPin, { ...EMPTY_MAP, hiddenKinds: ['place'] } as PageMap);
    const wiki = pinLooks(m, pages, events, at(1, 9), { atTable: false });
    expect([...wiki.values()].some((l) => l.muted)).toBe(false);
    const tisch = pinLooks(m, pages, events, at(1, 9), { atTable: true });
    expect(tisch.get('fest')).toEqual({ kind: 'event', muted: true, hidden: false, scene: false, scenes: 0 });
    expect(tisch.get('mühle')).toEqual({ kind: 'place', muted: false, hidden: true, scene: false, scenes: 0 });
    expect(tisch.get('laterne')).toEqual({ kind: 'event', muted: true, hidden: false, scene: false, scenes: 0 });
    expect(pinLooks(m, pages, events, at(3, 20), { atTable: true }).get('fest')?.muted).toBe(false);
  });
});

describe('„Hier sind“ nach derselben Regel', () => {
  it('gruppiert auch Ereignisse', () => {
    const map = [pin('1', 'Köhlerin'), pin('2', 'Keller'), pin('3', 'Erntefest'), pin('4', 'Laterne'), pin('5', 'Überfall')].reduce(addPin, imageMap);
    const dorf = withMap(page('Nebelgrund'), 'karte', map);
    const here = presentAt('Nebelgrund', at(1, 9), [...pages, dorf], events);
    expect(here.people.map((p) => p.id)).toEqual(['Köhlerin']);
    expect(here.places.map((p) => p.id)).toEqual(['Keller']);
    expect(here.events.map((p) => p.id)).toEqual(['Erntefest']);
    expect(here.things.map((p) => p.id)).toEqual(['Laterne']);
    // Ohne Ereignisse zählt die Seite des Fests als Sache.
    expect(presentAt('Nebelgrund', at(1, 9), [...pages, dorf]).things.map((p) => p.id)).toEqual(['Erntefest', 'Laterne']);
  });
});

describe('partyPlaceOf', () => {
  const pages: Record<string, { deletedAt: string | null }> = { halle: { deletedAt: null }, alt: { deletedAt: '2026-01-01' } };
  const get = (id: string) => (pages[id] ? ({ id, ...pages[id] } as unknown as Page) : undefined);
  it('nimmt die Seite des Pins, sonst die Seite der Karte', () => {
    expect(partyPlaceOf({ pageId: 'halle' }, 'karte', get)).toBe('halle');
    expect(partyPlaceOf({ pageId: null }, 'karte', get)).toBe('karte');
    expect(partyPlaceOf({ pageId: 'alt' }, 'karte', get)).toBe('karte');
    expect(partyPlaceOf(null, 'karte', get)).toBe('karte');
  });
});

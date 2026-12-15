import { describe, expect, it } from 'vitest';
import { newCalendar } from './calendar';
import { addPin, EMPTY_MAP, newPin, type PageMap } from './map';
import { newPage } from './pages';
import {
  addRoutineEntry, changeRoutineEntry, clockText, filterPinChoices, formatWindow, normalizeClock, parseClock, pinChoices, pinsLinking, presentAt,
  removeRoutineEntry, restoreRoutineEntry, revivePinRef, revivePresence, reviveWindow, setPresence, setPresenceMode, setStage, setWindow, toggleDay,
  liveDays, weekdayShorts, whereIs, whereText, windowMatches,
} from './presence';
import { revivePage } from '../storage/store';
import type { Page, RoutineEntry } from './types';

// Erfundene Welt: die Stadt Kesselbruck mit Schänke und Markt.
const cal = newCalendar(); // sieben Wochentage, Tag 0 ist Wochentag 0
const DAY = 1440;
const at = (day: number, h: number, m = 0) => ({ calendar: cal, now: day * DAY + h * 60 + m });

const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const withMap = (p: Page, tabId: string, map: PageMap): Page => ({ ...p, tabs: [...p.tabs, { id: tabId, name: 'Karte', content: p.content, map }] });
const mapWith = (list: [string, string | null][]) => list.reduce((m, [id, pageId]) => addPin(m, newPin({ id, x: 1, y: 1, pageId })), { ...EMPTY_MAP, file: 'k.png', width: 10, height: 10 } as PageMap);

const entry = (id: string, days: number[], from: string, to: string, pinId: string, mapPageId = 'Kesselbruck', mapTabId = 'karte'): RoutineEntry => ({ id, days, from, to, placePinId: pinId, mapPageId, mapTabId });

describe('Uhrzeit und Zeitfenster', () => {
  it('liest und schreibt Uhrzeiten', () => {
    expect(parseClock('9:05')).toBe(545);
    expect(parseClock('24:00')).toBe(1440);
    expect(parseClock('24:01')).toBeNull();
    expect(parseClock('12:60')).toBeNull();
    expect(parseClock('mittags')).toBeNull();
    expect(clockText(545)).toBe('09:05');
    expect(normalizeClock('7:30', '00:00')).toBe('07:30');
    expect(normalizeClock('x', '00:00')).toBe('00:00');
  });

  it('gilt am Tag innerhalb von–bis', () => {
    const w = { days: [], from: '14:00', to: '16:00' };
    expect(windowMatches(w, at(3, 14))).toBe(true);
    expect(windowMatches(w, at(3, 15, 59))).toBe(true);
    expect(windowMatches(w, at(3, 16))).toBe(false);
    expect(windowMatches(w, at(3, 13, 59))).toBe(false);
  });

  it('beachtet die Wochentage – und ohne Kalender nicht', () => {
    const w = { days: [1, 3], from: '08:00', to: '12:00' };
    expect(windowMatches(w, at(1, 9))).toBe(true);
    expect(windowMatches(w, at(2, 9))).toBe(false);
    expect(windowMatches(w, at(10, 9))).toBe(true); // Tag 10 ist Wochentag 3
    expect(windowMatches(w, { calendar: null, now: 2 * DAY + 9 * 60 })).toBe(true);
  });

  it('geht über Mitternacht – der Morgen gehört zum Tag davor', () => {
    const w = { days: [5], from: '22:00', to: '02:00' };
    expect(windowMatches(w, at(5, 23))).toBe(true);
    expect(windowMatches(w, at(6, 1))).toBe(true);
    expect(windowMatches(w, at(6, 2))).toBe(false);
    expect(windowMatches(w, at(5, 1))).toBe(false);
    expect(windowMatches(w, at(6, 23))).toBe(false);
  });

  it('gleiche Zeiten heißen den ganzen Tag', () => {
    expect(windowMatches({ days: [2], from: '00:00', to: '00:00' }, at(2, 23, 59))).toBe(true);
    expect(windowMatches({ days: [2], from: '06:00', to: '06:00' }, at(3, 0))).toBe(false);
  });

  it('beschreibt Zeitfenster kurz', () => {
    const named = { ...cal, weekdays: ['Mondtag', 'Wassertag', 'Feuertag'] };
    expect(formatWindow({ days: [], from: '14:00', to: '16:00' }, named)).toBe('jeden Tag 14:00–16:00');
    expect(formatWindow({ days: [2, 0], from: '9:00', to: '10:00' }, named)).toBe('Mo, Fe 09:00–10:00');
    expect(formatWindow({ days: [1], from: '00:00', to: '00:00' }, null)).toBe('jeden Tag, ganztägig');
    expect(toggleDay([3, 1], 2)).toEqual([1, 2, 3]);
    expect(toggleDay([1, 2], 2)).toEqual([1]);
  });
});

describe('Wo ist jemand?', () => {
  const stadt = withMap(page('Kesselbruck'), 'karte', mapWith([['schaenke', 'Schänke'], ['markt', 'Markt'], ['wache', 'Wirtin']]));
  const wirtin = page('Wirtin', { presence: { mode: 'stationary' } });
  const haendler = page('Händler', {
    presence: {
      mode: 'moving',
      routine: [
        entry('r0', [], '06:00', '07:00', ''), // noch ohne Ort – zählt nicht
        entry('r1', [1, 2, 3, 4, 5], '08:00', '18:00', 'markt'),
        entry('r2', [], '20:00', '01:00', 'schaenke'),
      ],
    },
  });
  const pages = [stadt, wirtin, haendler, page('Schänke'), page('Markt')];
  const get = (id: string) => pages.find((p) => p.id === id);

  it('ohne Aufenthalt ist niemand eine Person', () => {
    expect(whereIs(page('Stein'), at(1, 9), pages)).toEqual({ kind: 'none' });
  });

  it('stationär: dort, wo die Pins stehen', () => {
    expect(whereIs(wirtin, at(1, 9), pages)).toEqual({ kind: 'stationary', pins: [{ mapPageId: 'Kesselbruck', mapTabId: 'karte', pinId: 'wache' }] });
    expect(whereText(whereIs(wirtin, at(1, 9), pages), get)).toBe('Kesselbruck');
    expect(whereText({ kind: 'stationary', pins: [] }, get)).toBe('noch auf keiner Karte');
  });

  it('beweglich: erste passende Zeile, mit Tagen und über Mitternacht', () => {
    expect(whereIs(haendler, at(1, 9), pages)).toMatchObject({ kind: 'routine', entry: { id: 'r1' } });
    expect(whereIs(haendler, at(0, 9), pages)).toEqual({ kind: 'unknown' });
    expect(whereIs(haendler, at(0, 23), pages)).toMatchObject({ kind: 'routine', entry: { id: 'r2' } });
    expect(whereIs(haendler, at(1, 0, 30), pages)).toMatchObject({ kind: 'routine', pin: { pinId: 'schaenke' } });
    expect(whereIs(haendler, at(1, 6, 30), pages)).toEqual({ kind: 'unknown' });
    expect(whereText({ kind: 'unknown' }, get)).toBe('unterwegs / unbekannt');
    expect(whereText(whereIs(haendler, at(1, 9), pages), get)).toBe('Markt (Kesselbruck)');
  });

  it('findet Pins, die auf eine Seite zeigen, und bietet alle Pins zur Wahl', () => {
    expect(pinsLinking(pages, 'Markt')).toEqual([{ mapPageId: 'Kesselbruck', mapTabId: 'karte', pinId: 'markt' }]);
    const choices = pinChoices(pages, get);
    expect(choices.map((c) => c.label)).toEqual(['Markt (Kesselbruck)', 'Schänke (Kesselbruck)', 'Wirtin (Kesselbruck)']);
    expect(filterPinChoices(choices, 'schä').map((c) => c.ref.pinId)).toEqual(['schaenke']);
    expect(filterPinChoices(choices, 'kessel')).toHaveLength(3);
  });
});

describe('Wer ist hier?', () => {
  const schaenke = withMap(page('Schänke'), 'innen', mapWith([['theke', 'Wirtin'], ['tisch', 'Würfelbecher'], ['keller', 'Keller'], ['selbst', 'Schänke']]));
  const stadt = withMap(page('Kesselbruck'), 'karte', mapWith([['p-schaenke', 'Schänke'], ['p-markt', 'Markt'], ['p-haendler', 'Händler']]));
  const keller = withMap(page('Keller'), 'k', mapWith([]));
  const wirtin = page('Wirtin', { presence: { mode: 'stationary' } });
  const haendler = page('Händler', { presence: { mode: 'moving', routine: [entry('r1', [], '20:00', '23:00', 'p-schaenke'), entry('r2', [], '08:00', '12:00', 'tisch', 'Schänke', 'innen')] } });
  const szene = page('Prügelei', { story: true, stage: null });
  const weg = page('Würfelbecher');
  const pages = [schaenke, stadt, keller, wirtin, haendler, szene, weg, page('Markt')];

  it('zeigt, was auf der eigenen Karte steht, und bewegliche Personen nach Tagesablauf', () => {
    // Abends zeigt die Zeile des Händlers auf den Pin der Stadtkarte, der mit der Schänke verknüpft ist.
    const evening = presentAt('Schänke', at(1, 21), pages);
    expect(evening.people.map((p) => p.id)).toEqual(['Händler', 'Wirtin']);
    expect(evening.places.map((p) => p.id)).toEqual(['Keller']);
    expect(evening.things.map((p) => p.id)).toEqual(['Würfelbecher']);
    // Morgens steht er am Tisch – einem Pin auf der Karte der Schänke.
    expect(presentAt('Schänke', at(1, 9), pages).people.map((p) => p.id)).toEqual(['Händler', 'Wirtin']);
    // Mittags ist er nirgends.
    expect(presentAt('Schänke', at(1, 13), pages).people.map((p) => p.id)).toEqual(['Wirtin']);
  });

  it('die eigene Art des Pins gilt: eine Seite ohne Karte an einem Pin „Ort“ ist ein Ort, keine Sache', () => {
    const m = mapWith([['tor', 'Nordtor']]);
    const stadtMitTor = withMap(page('Furt'), 'karte', { ...m, pins: m.pins.map((p) => ({ ...p, kind: 'place' as const })) });
    const here = presentAt('Furt', at(1, 9), [stadtMitTor, page('Nordtor')]);
    expect(here.places.map((p) => p.id)).toEqual(['Nordtor']);
    expect(here.things).toEqual([]);
  });

  it('ein beweglicher Pin auf der Karte zählt nicht – nur der Tagesablauf', () => {
    expect(presentAt('Kesselbruck', at(1, 13), pages).people).toEqual([]);
    expect(presentAt('Kesselbruck', at(1, 13), pages).places.map((p) => p.id)).toEqual(['Schänke']);
    expect(presentAt('Kesselbruck', at(1, 13), pages).things.map((p) => p.id)).toEqual(['Markt']);
  });

  it('ohne Papierkorb, Vorlagen und Geschichte; unbekannter Ort ist leer', () => {
    const trashed = pages.map((p) => (p.id === 'Wirtin' ? { ...p, deletedAt: 5 } : p));
    expect(presentAt('Schänke', at(1, 13), trashed).people).toEqual([]);
    expect(presentAt('nirgends', at(1, 13), pages)).toEqual({ people: [], places: [], events: [], things: [] });
  });
});

describe('Verwaiste Verweise und geänderte Kalender', () => {
  const stadt = withMap(page('Kesselbruck'), 'karte', mapWith([['schaenke', 'Schänke']]));
  const anderswo = withMap(page('Moorhof'), 'hof', mapWith([['stall', null]]));
  // Zeile 1 zeigt auf einen Pin, den es nicht (mehr) gibt; Zeile 2 auf den Stall im Moorhof.
  const haendler = page('Händler', {
    presence: { mode: 'moving', routine: [entry('tot', [], '08:00', '18:00', 'markt'), entry('hof', [], '08:00', '18:00', 'stall', 'Moorhof', 'hof')] },
  });
  const pages = [stadt, anderswo, haendler, page('Schänke')];

  it('eine Zeile mit gelöschtem Pin zählt nicht – die nächste passende gilt', () => {
    expect(whereIs(haendler, at(1, 9), pages)).toMatchObject({ kind: 'routine', entry: { id: 'hof' } });
    expect(presentAt('Kesselbruck', at(1, 9), pages).people).toEqual([]);
    expect(presentAt('Moorhof', at(1, 9), pages).people.map((p) => p.id)).toEqual(['Händler']);
  });

  it('ein gelöschter Kartenreiter bringt niemanden mehr an den Ort', () => {
    const ohneReiter = pages.map((p) => (p.id === 'Moorhof' ? { ...p, tabs: p.tabs.filter((t) => t.id !== 'hof') } : p));
    expect(whereIs(haendler, at(1, 9), ohneReiter)).toEqual({ kind: 'unknown' });
    expect(presentAt('Moorhof', at(1, 9), ohneReiter).people).toEqual([]);
  });

  it('Wochentage, die der Kalender nicht mehr hat, zählen nicht – nichts wird für immer ausgeschlossen', () => {
    const kurz = { ...cal, weekdays: ['Erstag', 'Zweitag', 'Drittag'] };
    const w = { days: [8], from: '08:00', to: '12:00' };
    expect(liveDays(w.days, kurz)).toEqual([]);
    expect(windowMatches(w, { calendar: kurz, now: DAY + 9 * 60 })).toBe(true);
    expect(formatWindow(w, kurz)).toBe('jeden Tag 08:00–12:00');
    expect(windowMatches({ days: [8, 1], from: '08:00', to: '12:00' }, { calendar: kurz, now: DAY + 9 * 60 })).toBe(true);
    expect(windowMatches({ days: [8, 1], from: '08:00', to: '12:00' }, { calendar: kurz, now: 9 * 60 })).toBe(false);
  });

  it('richtet sich nach dem Anker der Wochentage', () => {
    // Tag 0 ist hier Wochentag 4 – Tag 3 also Wochentag 0.
    const verschoben = { ...cal, weekdayAnchor: { day: 0, weekday: 4 } };
    const w = { days: [0], from: '22:00', to: '02:00' };
    expect(windowMatches(w, { calendar: verschoben, now: 3 * DAY + 23 * 60 })).toBe(true);
    expect(windowMatches(w, { calendar: verschoben, now: 4 * DAY + 60 })).toBe(true);
    expect(windowMatches(w, { calendar: verschoben, now: 0 * DAY + 23 * 60 })).toBe(false);
    const bote = page('Bote', { presence: { mode: 'moving', routine: [entry('r', [0], '22:00', '02:00', 'schaenke')] } });
    expect(whereIs(bote, { calendar: verschoben, now: 4 * DAY + 60 }, pages)).toMatchObject({ kind: 'routine', entry: { id: 'r' } });
    expect(whereIs(bote, { calendar: verschoben, now: 1 * DAY + 60 }, pages)).toEqual({ kind: 'unknown' });
  });

  it('Kurznamen der Wochentage sind unterscheidbar, unbenannte Pins werden durchgezählt', () => {
    expect(weekdayShorts(['Mondtag', 'Morgentag', 'Feuertag'])).toEqual(['Mon', 'Mor', 'Fe']);
    expect(weekdayShorts(['Sonntag', 'Sonnabend'])).toEqual(['Sonnt', 'Sonna']);
    expect(weekdayShorts(['Tag', 'Tag'])).toEqual(['Ta1', 'Ta2']);
    expect(formatWindow({ days: [0, 1], from: '08:00', to: '09:00' }, { ...cal, weekdays: ['Mondtag', 'Morgentag'] })).toBe('Mon, Mor 08:00–09:00');
    const hof = withMap(page('Hof'), 'k', mapWith([['a', null], ['b', null], ['c', 'Schänke']]));
    const all = [hof, page('Schänke')];
    const get = (id: string) => all.find((p) => p.id === id);
    expect(pinChoices(all, get).map((c) => c.label)).toEqual(['Pin 1 (Hof)', 'Pin 2 (Hof)', 'Schänke (Hof)']);
  });
});

describe('Ändern und Lesen', () => {
  it('der Tagesablauf wird beim Wechsel zu „stationär“ nur beiseitegelegt und kommt wieder', () => {
    let p = setPresence(page('Bote'), { mode: 'moving', routine: [entry('a', [], '08:00', '09:00', 'x'), entry('b', [], '10:00', '11:00', 'y')] }, 2);
    p = setPresenceMode(p, 'stationary', 3);
    expect(p.presence).toMatchObject({ mode: 'stationary', setAside: [{ id: 'a' }, { id: 'b' }] });
    expect(whereIs(p, at(1, 8, 30), [p])).toEqual({ kind: 'stationary', pins: [] });
    p = setPresenceMode(p, 'moving', 4);
    expect(p.presence).toMatchObject({ mode: 'moving', routine: [{ id: 'a' }, { id: 'b' }] });
    // Ohne Zeilen bleibt „stationär“ schlicht.
    expect(setPresenceMode(page('Leer', { presence: { mode: 'moving', routine: [] } }), 'stationary', 5).presence).toEqual({ mode: 'stationary' });
    // Gespeichert und wieder gelesen bleibt der beiseitegelegte Ablauf.
    const stat = setPresenceMode(p, 'stationary', 6);
    expect(revivePresence(JSON.parse(JSON.stringify(stat.presence)))).toEqual(stat.presence);
  });

  it('ändert Aufenthalt und Tagesablauf, Entfernen lässt sich zurücknehmen', () => {
    let p = setPresence(page('Bote'), { mode: 'stationary' }, 2);
    expect(p.presence).toEqual({ mode: 'stationary' });
    expect(addRoutineEntry(p, entry('a', [], '08:00', '09:00', 'x'), 3)).toBe(p);
    p = setPresenceMode(p, 'moving', 3);
    p = addRoutineEntry(p, entry('a', [], '08:00', '09:00', 'x'), 4);
    p = addRoutineEntry(p, entry('b', [], '10:00', '11:00', 'y'), 4);
    p = changeRoutineEntry(p, 'a', { from: '07:00' }, 5);
    expect(p.presence).toMatchObject({ mode: 'moving', routine: [{ id: 'a', from: '07:00' }, { id: 'b' }] });
    const r = removeRoutineEntry(p, 'a', 6);
    expect(r.removed?.index).toBe(0);
    const back = restoreRoutineEntry(r.page, (r.removed as { entry: RoutineEntry }).entry, 0, 7);
    expect(back.presence).toEqual(p.presence);
    expect(restoreRoutineEntry(back, entry('a', [], '', '', ''), 0, 8)).toBe(back);
    expect(setPresence(back, null, 9).presence).toBeNull();
  });

  it('setzt Ort und Zeit einer Szene', () => {
    const ref = { mapPageId: 'k', mapTabId: 't', pinId: 'p' };
    const s = setStage(page('Szene'), ref, 2);
    expect(s.stage).toEqual(ref);
    expect(setStage(s, { ...ref }, 3)).toBe(s);
    const w = setWindow(s, { days: [1], from: '10:00', to: '11:00' }, 3);
    expect(w.window).toEqual({ days: [1], from: '10:00', to: '11:00' });
    expect(setWindow(w, null, 4).window).toBeNull();
  });

  it('liest gespeicherte Angaben nachsichtig', () => {
    expect(revivePresence({ mode: 'stationary', routine: [1] })).toEqual({ mode: 'stationary' });
    expect(revivePresence({ mode: 'fliegend' })).toBeNull();
    expect(revivePresence('x')).toBeNull();
    expect(revivePresence({ mode: 'moving', routine: [{ id: 'a', days: [3, 1, 1, -2, 'x'], from: '8:00', to: 'abends', placePinId: 'p', mapPageId: 'k' }, { id: 'a' }, { days: [] }] })).toEqual({
      mode: 'moving',
      routine: [{ id: 'a', days: [1, 3], from: '08:00', to: '00:00', placePinId: 'p', mapPageId: 'k', mapTabId: '' }],
    });
    expect(revivePinRef({ mapPageId: 'k', mapTabId: 't', pinId: '' })).toBeNull();
    expect(revivePinRef({ mapPageId: 'k', mapTabId: 't', pinId: 'p', mehr: 1 })).toEqual({ mapPageId: 'k', mapTabId: 't', pinId: 'p' });
    expect(reviveWindow(null)).toBeNull();
    expect(reviveWindow({ from: '14:00', to: '16:00' })).toEqual({ days: [], from: '14:00', to: '16:00' });
    const old = revivePage({ id: 'alt', title: 'Alt' });
    expect(old).toMatchObject({ presence: null, stage: null, window: null });
    const full = { ...page('neu'), presence: { mode: 'moving', routine: [entry('a', [2], '08:00', '09:00', 'p')] }, stage: { mapPageId: 'k', mapTabId: 't', pinId: 'p' }, window: { days: [1], from: '10:00', to: '11:00' } } as Page;
    expect(revivePage(JSON.parse(JSON.stringify(full)))).toEqual(full);
  });
});

import { describe, expect, it } from 'vitest';
import { newCalendar, type World } from './calendar';
import { addLink, addPin, changeLink, EMPTY_MAP, newPin, reviveMap, setEntrance, setPartyAtPin, type PageMap } from './map';
import { newPage } from './pages';
import { linkText, pinPath, planTrip, timeWeight } from './pointcrawl';
import { presentAt } from './presence';
import {
  addLine, buildTransit, changeLine, EMPTY_TRANSIT, findTransit, formatExactMinutes, itineraryText, lineById, linkMinutes, nextTransitStop, noTransitReason, parseMinutes,
  planTransit, partyStation, reachablePages, reviveTransit, takeBackTransit, targetStations, transitLive, transitStart, transitUndoMatches, walkTransit, type TransitPart,
} from './transit';
import { customMode, journeyRecord, takeBackJourney, TRAVEL_MODES } from './travel';
import type { Page, PinRef } from './types';

// Erfundene Welt: die Stadt Kesselstein mit einer Treppe hinab in die vierte Ebene.
const DAY = 24 * 60;
const cal = newCalendar();
const foot = TRAVEL_MODES[0] ?? null;
const base: PageMap = { ...EMPTY_MAP, file: 'x.png', width: 2000, height: 2000 };

const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const withMap = (p: Page, map: PageMap): Page => ({ ...p, tabs: [...p.tabs, { id: 'k', name: 'Karte', content: p.content, map }] as Page['tabs'] });
const pin = (m: PageMap, id: string, x: number, y: number, pageId: string | null = null) => addPin(m, newPin({ id, x, y, name: id, pageId }));
const at = (mapPageId: string, pinId: string): PinRef => ({ mapPageId, mapTabId: 'k', pinId });

function cityMap(): PageMap {
  let m = pin(pin(base, 'tor', 0, 0), 'treppe-oben', 1000, 0, 'Treppe');
  m = addLink(m, { id: 's1', a: 'tor', b: 'treppe-oben' });
  return changeLink(m, 's1', { minutes: 20 });
}

function levelMap(): PageMap {
  let m = pin(pin(pin(base, 'treppe-unten', 0, 0, 'Treppe'), 'markt', 100, 0), 'halle', 200, 0, 'Halle');
  m = setEntrance(m, 'treppe-unten', true);
  m = addLink(m, { id: 'e1', a: 'treppe-unten', b: 'markt' });
  m = addLink(m, { id: 'e2', a: 'markt', b: 'halle' });
  m = changeLink(changeLink(m, 'e1', { minutes: 15, lineId: 'haendler' }), 'e2', { minutes: 30, lineId: 'haendler' });
  return m;
}

function world(): Page[] {
  const wirt = page('Wirt', { presence: { mode: 'stationary' } });
  const halle = withMap(page('Halle'), pin(base, 'wirt-pin', 50, 50, 'Wirt'));
  const scene = { ...newPage({ id: 'Begegnung', parentId: null, order: 1, now: 1, title: 'Begegnung', story: true, storyKind: 'scene' }), stage: at('Ebene', 'halle') };
  return [withMap(page('Stadt'), setPartyAtPin(cityMap(), 'tor')), withMap(page('Ebene'), levelMap()), page('Treppe'), halle, wirt, scene];
}

const names = (pages: readonly Page[]) => ({
  map: (pageId: string) => (pageId === 'Ebene' ? 'Ebene 4' : pageId),
  pin: (s: PinRef) => {
    const p = pages.find((q) => q.id === s.mapPageId)?.tabs.find((t) => t.id === s.mapTabId)?.map?.pins.find((x) => x.id === s.pinId);
    return p?.pageId ?? p?.name ?? '?';
  },
  line: (id: string) => (id === 'haendler' ? 'Händlerweg' : id),
});

const w0: World = { calendar: cal, now: 2 * DAY + 8 * 60, previousNow: null, placeId: 'Stadt' };

describe('Feste Zeit an Verbindungen', () => {
  it('gilt vor der Länge, auch ohne Maßstab', () => {
    const m = cityMap();
    expect(linkMinutes(m.links[0] as PageMap['links'][number], m, foot)).toBe(20);
    expect(linkText(m, m.links[0] as PageMap['links'][number], foot)).toBe('20 Min. (feste Zeit)');
  });

  it('zählt im Pointcrawl einer Karte', () => {
    const plan = planTrip({ map: levelMap(), mapPageId: 'Ebene', mapTabId: 'k' }, 'treppe-unten', 'halle', w0, [], foot);
    expect(plan?.totalMinutes).toBe(45);
    expect(plan?.timed).toBe(true);
    expect(plan?.legs.map((l) => l.minutes)).toEqual([15, 30]);
  });

  it('liest Dauern wie man sie schreibt', () => {
    expect(parseMinutes('20')).toBe(20);
    expect(parseMinutes('20 Min.')).toBe(20);
    expect(parseMinutes('1 Std. 30')).toBe(90);
    expect(parseMinutes('1:30')).toBe(90);
    expect(parseMinutes('1,5 Std.')).toBe(90);
    expect(parseMinutes('2 Tage 4 Std.')).toBe(2 * DAY + 240);
    expect(parseMinutes('')).toBeNull();
    expect(parseMinutes('bald')).toBeNull();
    expect(parseMinutes('3 Wochen')).toBeNull();
  });

  it('wird nachsichtig gelesen', () => {
    const raw = { pins: [{ id: 'a' }, { id: 'b' }], links: [{ id: 'l', a: 'a', b: 'b', minutes: 12.4, lineId: 'x' }, { id: 'm', a: 'b', b: 'a' }] };
    expect(reviveMap(raw).links[0]).toMatchObject({ minutes: 12, lineId: 'x' });
    const bad = reviveMap({ pins: [{ id: 'a' }, { id: 'b' }], links: [{ id: 'l', a: 'a', b: 'b', minutes: -3, lineId: 7 }] }).links[0];
    expect(bad?.minutes).toBeUndefined();
    expect(bad?.lineId).toBeUndefined();
  });
});

describe('Linien', () => {
  it('werden angelegt, geändert und nachsichtig gelesen', () => {
    const d = addLine(EMPTY_TRANSIT, { id: 'haendler', name: ' Händlerweg ', color: '#7fa863' });
    expect(d.lines).toEqual([{ id: 'haendler', name: 'Händlerweg', color: '#7fa863' }]);
    expect(addLine(d, { id: 'haendler', name: 'x', color: '#000' })).toBe(d);
    expect(lineById(changeLine(d, 'haendler', { name: 'Salzweg' }), 'haendler')?.name).toBe('Salzweg');
    expect(reviveTransit({ lines: [{ id: 'a', name: 'A' }, { id: 'a' }, { name: 'ohne' }, 3] })).toEqual({ lines: [{ id: 'a', name: 'A', color: '#d9a441' }] });
    expect(reviveTransit(null)).toBe(EMPTY_TRANSIT);
  });
});

describe('Reisen über mehrere Karten', () => {
  it('steigt an derselben Seite um und plant wie ein Fahrplan', () => {
    const pages = world();
    const net = buildTransit(pages, foot);
    const from = transitStart('Stadt', 'k', pages[0]?.tabs[0]?.map as PageMap);
    expect(from).toEqual(at('Stadt', 'tor'));
    const it = planTransit(net, from as PinRef, { pageId: 'Halle' }, w0, pages, foot);
    expect(it).not.toBeNull();
    if (!it) return;
    expect(it.path.stations).toEqual([at('Stadt', 'tor'), at('Stadt', 'treppe-oben'), at('Ebene', 'treppe-unten'), at('Ebene', 'markt'), at('Ebene', 'halle')]);
    expect(it.legs.map((l) => l.kind)).toEqual(['link', 'transfer', 'link', 'link']);
    expect(it.totalMinutes).toBe(65);
    expect(it.segments.map((s) => [s.mapPageId, s.minutes, s.lineIds])).toEqual([['Stadt', 20, []], ['Ebene', 45, ['haendler']]]);
    expect(itineraryText(it, names(pages))).toBe('Stadt: tor › Treppe · 20 Min. → umsteigen → Ebene 4: Treppe › markt › Halle mit Händlerweg · 45 Min. – gesamt 1 Std. 5 Min.');
    // Die erste Begegnung wartet an der Halle (Ziel): Halt dort.
    expect(it.stopIndex).toBe(3);
    expect(it.stopScenes.map((p) => p.id)).toEqual(['Begegnung']);
  });

  it('geht in einem Stück bis zur Szene, versetzt die Marke auf jeder Karte und nimmt alles wieder zurück', () => {
    const pages = world();
    const net = buildTransit(pages, foot);
    const it = planTransit(net, at('Stadt', 'tor'), { pageId: 'Halle' }, w0, pages, foot);
    if (!it) throw new Error('kein Weg');
    const placeOf = (s: PinRef) => names(pages).pin(s);
    const r = walkTransit(w0, it, (s) => (placeOf(s) === '?' ? null : placeOf(s)));
    expect(r?.step.arrived).toBe(true);
    expect(r?.step.at).toEqual(at('Ebene', 'halle'));
    expect(r?.step.moves).toEqual([at('Stadt', 'treppe-oben'), at('Ebene', 'halle')]);
    expect(r?.world.now).toBe(w0.now + 65);
    expect(r?.world.placeId).toBe('Halle');
    // Bei Ankunft: „Hier sind“ nennt den Wirt, der auf der Karte der Halle steht.
    expect(presentAt('Halle', r?.world ?? w0, pages).people.map((p) => p.id)).toEqual(['Wirt']);

    if (!r) return;
    const part: TransitPart = {
      world: journeyRecord(w0, r.world),
      moves: [
        { mapPageId: 'Stadt', mapTabId: 'k', partyBefore: { x: 0, y: 0 }, pinBefore: 'tor', partyAfter: { x: 1000, y: 0 }, pinAfter: 'treppe-oben' },
        { mapPageId: 'Ebene', mapTabId: 'k', partyBefore: null, pinBefore: null, partyAfter: { x: 200, y: 0 }, pinAfter: 'halle' },
      ],
      undone: false,
    };
    const party = new Map<string, { party: { x: number; y: number } | null; partyPinId: string | null }>([['Stadt', { party: { x: 1000, y: 0 }, partyPinId: 'treppe-oben' }], ['Ebene', { party: { x: 200, y: 0 }, partyPinId: 'halle' }]]);
    const back = takeBackTransit(r.world, [part], (p) => party.get(p) ?? null, () => true, takeBackJourney);
    expect(back.world.now).toBe(w0.now);
    expect(back.world.placeId).toBe('Stadt');
    expect(back.parts.every((p) => p.undone)).toBe(true);
    expect(back.restores).toEqual([
      { mapPageId: 'Stadt', mapTabId: 'k', back: { pinId: 'tor' } },
      { mapPageId: 'Ebene', mapTabId: 'k', back: { point: null } },
    ]);
    // Wurde die Marke inzwischen von Hand versetzt, bleibt sie.
    party.set('Ebene', { party: { x: 5, y: 5 }, partyPinId: null });
    expect(takeBackTransit(r.world, [part], (p) => party.get(p) ?? null, () => true, takeBackJourney).restores).toHaveLength(1);
  });

  it('findet die Gruppe auch auf einer anderen Karte (über ihren Ort)', () => {
    const pages = world();
    expect(partyStation(pages, { pageId: 'Ebene', tabId: 'k' }, 'Stadt')).toEqual(at('Stadt', 'tor'));
    expect(partyStation(pages, { pageId: 'Ebene', tabId: 'k' }, 'Irgendwo')).toEqual(at('Ebene', 'treppe-unten'));
    const moved = pages.map((p) => (p.id === 'Stadt' ? withMap({ ...p, tabs: [] }, setPartyAtPin(cityMap(), 'treppe-oben')) : p));
    expect(partyStation(moved, { pageId: 'Ebene', tabId: 'k' }, 'Treppe')).toEqual(at('Stadt', 'treppe-oben'));
    expect(partyStation(moved, { pageId: 'Stadt', tabId: 'k' }, null)).toEqual(at('Stadt', 'treppe-oben'));
  });

  it('hält unterwegs, wenn auf einer anderen Karte eine Szene wartet', () => {
    const pages = world().map((p) => (p.id === 'Begegnung' ? { ...p, stage: at('Ebene', 'markt') } : p));
    const it = planTransit(buildTransit(pages, foot), at('Stadt', 'tor'), { station: at('Ebene', 'halle') }, w0, pages, foot);
    expect(it?.stopIndex).toBe(2);
    const step = it ? nextTransitStop(it) : null;
    expect(step?.arrived).toBe(false);
    expect(step?.at).toEqual(at('Ebene', 'markt'));
    expect(step?.minutes).toBe(35);
  });

  it('steigt auch über die Seite mit eigener Karte ein (Eingang)', () => {
    // Die Treppe oben führt zur Seite der Ebene; deren Eingang ist die Treppe unten.
    const pages = world().map((p) => (p.id === 'Stadt' ? withMap({ ...p, tabs: [] }, changeLinkPage(cityMap(), 'treppe-oben', 'Ebene')) : p));
    const net = buildTransit(pages, foot);
    const it = planTransit(net, at('Stadt', 'tor'), { station: at('Ebene', 'markt') }, w0, pages, foot);
    expect(it?.path.stations.map((s) => s.pinId)).toEqual(['tor', 'treppe-oben', 'treppe-unten', 'markt']);
    expect(reachablePages(net, at('Stadt', 'tor'), pages).has('Halle')).toBe(true);
    // Die Seite der Karte als Ziel: ihr Eingang.
    expect(targetStations(net, { pageId: 'Ebene' }, pages)).toContainEqual(at('Ebene', 'treppe-unten'));
  });

  it('sagt, warum es keinen Weg gibt', () => {
    const noDoor = world().map((p) =>
      p.id === 'Stadt'
        ? withMap({ ...p, tabs: [] }, changeLinkPage(cityMap(), 'treppe-oben', 'Ebene'))
        : p.id === 'Ebene'
          ? withMap({ ...p, tabs: [] }, changeLinkPage(setEntrance(levelMap(), 'treppe-unten', false), 'treppe-unten', null))
          : p,
    );
    const net = buildTransit(noDoor, foot);
    const title = (id: string) => (id === 'Ebene' ? 'Ebene 4' : id);
    expect(findTransit(net, at('Stadt', 'tor'), targetStations(net, { pageId: 'Halle' }, noDoor))).toBeNull();
    expect(noTransitReason(net, at('Stadt', 'tor'), { pageId: 'Halle' }, noDoor, title)).toBe('Kein Weg: Die Karte von „Ebene 4“ hat keinen Eingang.');
    expect(noTransitReason(net, null, { pageId: 'Halle' }, noDoor, title)).toBe('Kein Weg: Die Gruppe steht auf keinem Pin dieser Karte.');
    const lone = [...world(), page('Irgendwo')];
    expect(noTransitReason(buildTransit(lone, foot), at('Stadt', 'tor'), { pageId: 'Irgendwo' }, lone, title)).toBe('Kein Weg: „Irgendwo“ liegt auf keiner Karte.');
  });

  it('lässt Karten im Papierkorb und ausgeblendete Gruppen aus', () => {
    const trashed = world().map((p) => (p.id === 'Ebene' ? { ...p, deletedAt: 5 } : p));
    expect(planTransit(buildTransit(trashed, foot), at('Stadt', 'tor'), { pageId: 'Halle' }, w0, trashed, foot)).toBeNull();
    const hidden = world().map((p) => {
      if (p.id !== 'Ebene') return p;
      const m = levelMap();
      const g = { ...m, groups: [{ id: 'g', name: 'Geheim', hidden: true }], pins: m.pins.map((x) => (x.id === 'markt' ? { ...x, groupId: 'g' } : x)) };
      return withMap({ ...p, tabs: [] }, g);
    });
    expect(planTransit(buildTransit(hidden, foot), at('Stadt', 'tor'), { pageId: 'Halle' }, w0, hidden, foot)).toBeNull();
  });

  it('nennt Linienwechsel auf einer Karte als Umsteigen', () => {
    const pages = world().map((p) => (p.id === 'Ebene' ? withMap({ ...p, tabs: [] }, changeLink(levelMap(), 'e2', { lineId: 'ring' })) : p));
    const it = planTransit(buildTransit(pages, foot), at('Ebene', 'treppe-unten'), { pageId: 'Halle' }, w0, pages, foot);
    expect(it ? itineraryText(it, names(pages)) : null).toBe('Ebene 4: Treppe › markt › Halle mit Händlerweg, umsteigen in ring · 45 Min.');
  });
});

function changeLinkPage(m: PageMap, pinId: string, pageId: string | null): PageMap {
  return { ...m, pins: m.pins.map((p) => (p.id === pinId ? { ...p, pageId } : p)) };
}

// ---------------------------------------------------------------- Nachbesserungen

/** 5 km/h, 8 Stunden am Tag: 40 km sind ein Reisetag. */
const walk5 = customMode(5, 'km', 8);
/** 1 Bildpixel = 0,1 km. */
const scaled = (m: PageMap): PageMap => ({ ...m, scale: { perPixel: 0.1, unit: 'km' } });
const stair = (p: Page, map: PageMap) => withMap({ ...p, tabs: [] }, map);

describe('Wo die Gruppe ist, nach einer Reise über mehrere Karten', () => {
  // Die Stadt behält ihre Marke an der Treppe, die Gruppe ist aber in der Halle (Ort = Halle).
  const after = () =>
    world().map((p) =>
      p.id === 'Stadt' ? stair(p, setPartyAtPin(cityMap(), 'treppe-oben')) : p.id === 'Ebene' ? stair(p, setPartyAtPin(levelMap(), 'halle')) : p,
    );

  it('nimmt die Marke, die zum Ort passt – nicht die zurückgelassene auf der gezeigten Karte', () => {
    const pages = after();
    expect(partyStation(pages, { pageId: 'Stadt', tabId: 'k' }, 'Halle')).toEqual(at('Ebene', 'halle'));
    expect(partyStation(pages, { pageId: 'Ebene', tabId: 'k' }, 'Halle')).toEqual(at('Ebene', 'halle'));
    // Der Weg zurück zum Tor führt über die Ebene und die Treppe – die ganze Zeit vergeht.
    const it = planTransit(buildTransit(pages, foot), at('Ebene', 'halle'), { station: at('Stadt', 'tor') }, w0, pages, foot);
    expect(it?.totalMinutes).toBe(65);
    // Ohne Ort gilt die Marke der gezeigten Karte wie bisher.
    expect(partyStation(pages, { pageId: 'Stadt', tabId: 'k' }, null)).toEqual(at('Stadt', 'treppe-oben'));
  });

  it('beginnt nicht am Eingang, wenn die Marke hier auf freier Fläche steht', () => {
    const pages = world().map((p) => (p.id === 'Ebene' ? stair(p, { ...levelMap(), party: { x: 5, y: 5 }, partyPinId: null }) : p));
    expect(partyStation(pages, { pageId: 'Ebene', tabId: 'k' }, 'Irgendwo')).toBeNull();
  });
});

describe('Suche nach Dauer stimmt mit der Reise überein', () => {
  // A–B feste 20 Std.; A–C–B zweimal 40 km (je ein Reisetag) – das sind mit Nachtrast 1 Tag 8 Std.
  function triangle(): PageMap {
    let m = scaled(pin(pin(pin(base, 'a', 0, 0), 'c', 400, 0), 'b', 800, 0));
    m = addLink(m, { id: 'ab', a: 'a', b: 'b' });
    m = addLink(m, { id: 'ac', a: 'a', b: 'c' });
    m = addLink(m, { id: 'cb', a: 'c', b: 'b' });
    return changeLink(m, 'ab', { minutes: 20 * 60 });
  }

  it('wählt den Weg, der beim Reisen schneller ist (Rast über die ganze Strecke)', () => {
    const pages = [withMap(page('Land'), triangle())];
    const it = planTransit(buildTransit(pages, walk5), at('Land', 'a'), { station: at('Land', 'b') }, w0, pages, walk5);
    expect(it?.path.stations.map((s) => s.pinId)).toEqual(['a', 'b']);
    expect(it?.totalMinutes).toBe(20 * 60);
    // Dieselbe Wahl auf der Karte allein.
    expect(pinPath(triangle(), 'a', 'b', { timed: timeWeight(triangle(), walk5) })?.pinIds).toEqual(['a', 'b']);
    // Über C wären es 1 Tag 8 Std.
    const viaC = planTransit(buildTransit(pages, walk5), at('Land', 'a'), { station: at('Land', 'c') }, w0, pages, walk5);
    expect(viaC?.totalMinutes).toBe(8 * 60);
  });

  it('sucht ohne gewählte Fortbewegung trotzdem nach Dauer, nicht nach Schritten', () => {
    // Ohne Tempo: die 500-km-Verbindung darf nicht billiger sein als 20 feste Minuten.
    let m = scaled(pin(pin(pin(base, 'a', 0, 0), 'c', 5, 0), 'b', 5000, 0));
    m = addLink(addLink(addLink(m, { id: 'ab', a: 'a', b: 'b' }), { id: 'ac', a: 'a', b: 'c' }), { id: 'cb', a: 'c', b: 'b' });
    m = changeLink(changeLink(m, 'ac', { minutes: 10 }), 'cb', { minutes: 10 });
    expect(pinPath(m, 'a', 'b', { timed: timeWeight(m, null) })?.pinIds).toEqual(['a', 'c', 'b']);
    const pages = [withMap(page('Land'), m)];
    expect(findTransit(buildTransit(pages, null), at('Land', 'a'), [at('Land', 'b')])?.stations.map((s) => s.pinId)).toEqual(['a', 'c', 'b']);
  });

  it('nimmt keinen Umweg über eine Karte ohne Maßstab, wenn ein Weg mit bekannter Zeit hinführt', () => {
    // Stadt: Tor – Treppe 60 Min. direkt; daneben ein Kanal (Seite mit eigener Karte ohne Maßstab) bis zur Treppe.
    let city = scaled(pin(pin(pin(base, 'tor', 0, 0), 'treppe-oben', 1000, 0, 'Treppe'), 'kanal', 0, 10, 'Kanal'));
    city = addLink(addLink(city, { id: 's1', a: 'tor', b: 'treppe-oben' }), { id: 's2', a: 'tor', b: 'kanal' });
    city = changeLink(changeLink(city, 's1', { minutes: 60 }), 's2', { minutes: 1 });
    let sewer = pin(pin(pin(base, 'einstieg', 0, 0), 'gang', 10, 0), 'treppe-kanal', 20, 0, 'Treppe');
    sewer = setEntrance(sewer, 'einstieg', true);
    sewer = addLink(addLink(sewer, { id: 'k1', a: 'einstieg', b: 'gang' }), { id: 'k2', a: 'gang', b: 'treppe-kanal' });
    const pages = [withMap(page('Stadt'), city), withMap(page('Kanal'), sewer), page('Treppe')];
    const it = planTransit(buildTransit(pages, foot), at('Stadt', 'tor'), { pageId: 'Treppe' }, w0, pages, foot);
    expect(it?.path.stations.map((s) => s.pinId)).toEqual(['tor', 'treppe-oben']);
    expect(it?.timed).toBe(true);
    // Gibt es nur den Kanal, führt er hin – ohne Zeit für das Stück ohne Maßstab.
    const only = pages.map((p) => (p.id === 'Stadt' ? stair(p, { ...city, links: city.links.filter((l) => l.id !== 's1') }) : p));
    const viaSewer = planTransit(buildTransit(only, foot), at('Stadt', 'tor'), { station: at('Kanal', 'treppe-kanal') }, w0, only, foot);
    expect(viaSewer?.timed).toBe(false);
    expect(viaSewer ? itineraryText(viaSewer, names(only)) : null).toBe('Stadt: tor › Kanal · 1 Min. → umsteigen → Kanal: einstieg › gang › Treppe · ohne Zeit – gesamt mindestens 1 Min.');
  });

  it('rechnet die Nachtrast über alle Karten zusammen', () => {
    // Je Karte 35 km (7 Std.) – zusammen 14 Std. Gehen: ein Reisetag und 6 Std. am nächsten.
    let up = scaled(pin(pin(base, 'tor', 0, 0), 'treppe-oben', 350, 0, 'Treppe'));
    up = addLink(up, { id: 'u', a: 'tor', b: 'treppe-oben' });
    let down = scaled(pin(pin(base, 'treppe-unten', 0, 0, 'Treppe'), 'halle', 350, 0, 'Halle'));
    down = addLink(down, { id: 'd', a: 'treppe-unten', b: 'halle' });
    const pages = [withMap(page('Stadt'), up), withMap(page('Ebene'), down), page('Treppe'), page('Halle')];
    const it = planTransit(buildTransit(pages, walk5), at('Stadt', 'tor'), { pageId: 'Halle' }, w0, pages, walk5);
    expect(it?.segments.map((s) => s.minutes)).toEqual([7 * 60, DAY - 7 * 60 + 6 * 60]);
    expect(it?.totalMinutes).toBe(DAY + 6 * 60);
    expect(it?.legs[it.legs.length - 1]?.arriveAt).toBe(w0.now + DAY + 6 * 60);
  });
});

describe('Warum es keinen Weg gibt – nur der passende Grund', () => {
  it('nennt keine fremde Karte ohne Eingang', () => {
    // Die Schenke am Tor hat eine eigene Karte ohne Eingang; die Ebene ist gar nicht angebunden.
    const pages = world().map((p) => {
      if (p.id === 'Stadt') {
        let m = pin(cityMap(), 'schenke', 0, 100, 'Schenke');
        m = addLink(m, { id: 's9', a: 'tor', b: 'schenke' });
        return stair(p, changeLinkPage(setPartyAtPin(m, 'tor'), 'treppe-oben', null));
      }
      return p;
    });
    pages.push(withMap(page('Schenke'), pin(base, 'theke', 0, 0)));
    const net = buildTransit(pages, foot);
    expect(noTransitReason(net, at('Stadt', 'tor'), { pageId: 'Halle' }, pages, (id) => id)).toBe('Kein Weg: Das Ziel ist nicht über Verbindungen erreichbar.');
  });

  it('lässt Vorlagen aus', () => {
    const pages = [...world(), withMap(page('Muster', { isTemplate: true }), pin(base, 'x', 0, 0))];
    pages[0] = stair(pages[0] as Page, setPartyAtPin(pin(cityMap(), 'muster', 5, 5, 'Muster'), 'tor'));
    expect(buildTransit(pages, foot).noEntrance.has('Muster')).toBe(false);
  });
});

describe('Feld für feste Zeit und Zurücknehmen', () => {
  it('zeigt Dauern genau und liest sie zurück', () => {
    for (const n of [0, 5, 60, 90, DAY, DAY + 20, DAY + 30, 2 * DAY + 61]) expect(parseMinutes(formatExactMinutes(n))).toBe(n);
    expect(formatExactMinutes(DAY + 20)).toBe('1 Tag 20 Min.');
    expect(formatExactMinutes(2 * DAY + 61)).toBe('2 Tage 1 Std. 1 Min.');
  });

  const part = (now: number): TransitPart => ({
    world: { minutes: 65, nowBefore: now - 65, nowAfter: now, previousNowBefore: null, placeBefore: 'Stadt', placeAfter: 'Halle' } as TransitPart['world'],
    moves: [
      { mapPageId: 'Stadt', mapTabId: 'k', partyBefore: { x: 0, y: 0 }, pinBefore: 'tor', partyAfter: { x: 1000, y: 0 }, pinAfter: 'treppe-oben' },
      { mapPageId: 'Ebene', mapTabId: 'k', partyBefore: null, pinBefore: null, partyAfter: { x: 200, y: 0 }, pinAfter: 'halle' },
    ],
    undone: false,
  });

  it('erkennt Strg+Z, das die Marke einer Reise zurücksetzt', () => {
    const parts = [part(500)];
    expect(transitUndoMatches(parts, 'Ebene', 'k', { x: 200, y: 0 }, null)).toBe(true);
    expect(transitUndoMatches(parts, 'Stadt', 'k', { x: 1000, y: 0 }, { x: 0, y: 0 })).toBe(true);
    // Ein anderer Schritt (Marke stand woanders) gehört nicht dazu.
    expect(transitUndoMatches(parts, 'Ebene', 'k', { x: 7, y: 7 }, null)).toBe(false);
    expect(transitUndoMatches(parts, 'Woanders', 'k', { x: 200, y: 0 }, null)).toBe(false);
    expect(transitUndoMatches([{ ...part(500), undone: true }], 'Ebene', 'k', { x: 200, y: 0 }, null)).toBe(false);
  });

  it('gilt nur, solange die Uhr dort steht, wo die Reise sie ließ', () => {
    expect(transitLive({ now: 500 }, [part(500)])).toBe(true);
    expect(transitLive({ now: 900 }, [part(500)])).toBe(false);
    expect(transitLive({ now: 500 }, [])).toBe(false);
  });
});

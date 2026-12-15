import { describe, expect, it } from 'vitest';
import { addGroup, addLink, addPin, addShape, EMPTY_MAP, newLabel, newPin, newShape, type PageMap } from './map';
import { copyObjects, copyUnlinked, clipSize, pasteObjects, showGroupsOf } from './mapClip';
import { canTakeBackPage, emptyMapMenu, newPageSpot, objectEditMenu, objectMenu, pathLinkEnds, pathToLink, routeCanStepBack, shapeMeasureText, travelBuilding, undoLinkTo, type ObjectMenuContext, type SingleObjectContext } from './mapMenu';
import { newPage } from './pages';

// Erfundene Welt: eine schlichte Karte 1000 × 600 mit drei Pins.
const base = (): PageMap => {
  let m: PageMap = { ...EMPTY_MAP, plain: true, width: 1000, height: 600 };
  m = addPin(m, newPin({ id: 'mühle', x: 100, y: 100, pageId: 'p-mühle' }));
  m = addPin(m, newPin({ id: 'brücke', x: 300, y: 100 }));
  m = addPin(m, newPin({ id: 'turm', x: 300, y: 400 }));
  return m;
};

let n = 0;
const ids = () => `neu${++n}`;

const items = (sections: { items: string[] }[]) => sections.flatMap((s) => s.items);
const headings = (sections: { heading: string | null }[]) => sections.map((s) => s.heading);

describe('Menü der freien Karte', () => {
  it('bietet beim Vorbereiten erst das Anlegen, dann das Reisen', () => {
    const s = emptyMapMenu({ atTable: false, canPaste: false, canRouteTo: false });
    expect(headings(s)).toEqual([null, 'Pin hier', 'Reisen', null]);
    expect(items(s)).toEqual(['newPageHere', 'pinPageHere', 'labelHere', 'pinPlace', 'pinPerson', 'pinEvent', 'pinThing', 'routeFrom', 'measureHere', 'partyHere', 'fitAll']);
  });

  it('stellt am Spieltisch das Reisen nach vorn und bietet Zeit verstreichen', () => {
    const s = emptyMapMenu({ atTable: true, canPaste: true, canRouteTo: true });
    expect(s[0]?.heading).toBe('Reisen');
    expect(s[0]?.items).toEqual(['routeFrom', 'routeTo', 'measureHere', 'partyHere', 'passTime']);
    expect(items(s)).toContain('paste');
  });
});

const single = (over: Partial<SingleObjectContext> = {}): SingleObjectContext => ({
  type: 'pin', hasPage: false, placeWithMap: false, canTravelHere: false, canStandHere: true, canStage: true, pathToLink: false, ...over,
});
const ctx = (over: Partial<ObjectMenuContext> = {}): ObjectMenuContext => ({ atTable: false, pins: 1, shapes: 0, labels: 0, anyLinked: false, single: single(), ...over });

describe('Menü an Objekten', () => {
  it('bietet einem Pin ohne Seite eine neue oder eine vorhandene Seite an', () => {
    const all = items(objectMenu(ctx()));
    expect(all.slice(0, 2)).toEqual(['newPageFrom', 'linkPage']);
    expect(all).not.toContain('whoIsHere');
    expect(all).not.toContain('unlink');
    expect(all).toContain('sceneHere');
    expect(all).toContain('kind');
    expect(all).not.toContain('kindAuto');
    expect(all.slice(-3)).toEqual(['copy', 'duplicate', 'delete']);
  });

  it('öffnet einen Ort mit Karte auf der Karte oder als Text – am Tisch auch daneben und als eigene Karte', () => {
    const prep = objectMenu(ctx({ single: single({ hasPage: true, placeWithMap: true }) }));
    expect(prep[0]?.items).toEqual(['openMap', 'openText', 'unlink']);
    expect(items(prep)).toContain('whoIsHere');
    const table = objectMenu(ctx({ atTable: true, single: single({ hasPage: true, placeWithMap: true }) }));
    expect(table[0]?.items).toEqual(['openMap', 'openBeside', 'mapOnTable', 'unlink']);
    expect(items(table)).toContain('passTime');
  });

  it('stellt am Tisch Reisen und Geschichte vor, alles zum Ändern liegt hinter „Bearbeiten …“', () => {
    const c = ctx({ atTable: true, single: single({ hasPage: true, canTravelHere: true }) });
    const table = objectMenu(c);
    expect(table.map((s) => s.heading)).toEqual([null, 'Reisen', 'Geschichte', null]);
    expect(table[1]?.items).toEqual(['travelHere', 'partyToPin', 'passTime']);
    expect(items(table).slice(-1)).toEqual(['editMenu']);
    for (const edit of ['kind', 'rename', 'color', 'copy', 'duplicate', 'delete', 'connect'] as const) expect(items(table)).not.toContain(edit);
    expect(items(objectEditMenu(c))).toEqual(['kind', 'rename', 'icon', 'group', 'color', 'connect', 'entrance', 'copy', 'duplicate', 'delete']);
    // Beim Vorbereiten bleibt alles, wie es war.
    expect(items(objectMenu({ ...c, atTable: false }))).not.toContain('editMenu');
  });

  it('öffnet am Tisch auch eine Seite ohne Karte daneben', () => {
    const plain = objectMenu(ctx({ atTable: true, single: single({ hasPage: true }) }));
    expect(plain[0]?.items).toEqual(['openBeside', 'unlink']);
  });

  it('zeigt Reisen nur, wo es geht', () => {
    const none = items(objectMenu(ctx({ single: single({ canStandHere: false }) })));
    expect(none).not.toContain('travelHere');
    expect(none).not.toContain('partyToPin');
    const both = items(objectMenu(ctx({ single: single({ canTravelHere: true }) })));
    expect(both).toContain('travelHere');
    expect(both).toContain('partyToPin');
    expect(both).not.toContain('routeOut');
    expect(items(objectMenu(ctx({ single: single({ inRoute: true }) })))).toContain('routeOut');
  });

  it('bietet bei mehreren nur, was für viele gilt', () => {
    const s = objectMenu(ctx({ pins: 2, shapes: 1, anyLinked: true, single: null }));
    expect(headings(s)).toEqual(['Art', null, null]);
    expect(items(s)).toEqual(['kindAuto', 'kindPlace', 'kindPerson', 'kindEvent', 'kindThing', 'unlink', 'color', 'group', 'copy', 'duplicate', 'delete']);
    const noPins = objectMenu(ctx({ pins: 0, shapes: 2, single: null }));
    expect(items(noPins)).not.toContain('kindAuto');
  });

  it('bietet „In Verbindung umwandeln“ nur einem Weg zwischen zwei Pins', () => {
    const path = items(objectMenu(ctx({ pins: 0, shapes: 1, single: single({ type: 'path', pathToLink: true }) })));
    expect(path).toContain('toLink');
    expect(path).toContain('measureInfo');
    const region = items(objectMenu(ctx({ pins: 0, shapes: 1, single: single({ type: 'region', pathToLink: true }) })));
    expect(region).not.toContain('toLink');
    expect(region).not.toContain('kindAuto');
  });
});

describe('Rechnungen hinter den Einträgen', () => {
  it('nennt Länge und Fläche mit Maßstab, sonst den Hinweis', () => {
    const weg = newShape({ id: 'w', kind: 'path', points: [[0, 0], [30, 40]] });
    expect(shapeMeasureText(weg, null)).toBe('Länge: noch ohne Maßstab');
    expect(shapeMeasureText(weg, { perPixel: 0.1, unit: 'km' })).toBe('Länge: 5 km');
    const feld = newShape({ id: 'f', kind: 'region', points: [[0, 0], [10, 0], [10, 10], [0, 10]] });
    expect(shapeMeasureText(feld, { perPixel: 1, unit: 'm' })).toBe('Fläche: 100 m²');
  });

  it('wandelt einen Weg zwischen zwei Pins in eine Verbindung mit Knickpunkten um', () => {
    const m = addShape(base(), newShape({ id: 'w', kind: 'path', points: [[102, 98], [200, 50], [250, 80], [298, 103]], name: 'Treidelpfad' }));
    expect(pathLinkEnds(m, 'w', 6)).toEqual({ a: 'mühle', b: 'brücke' });
    expect(pathLinkEnds(m, 'w', 1)).toBeNull();
    const r = pathToLink(m, 'w', 6, 'v1');
    expect(r?.shapes).toEqual([]);
    expect(r?.links).toEqual([{ id: 'v1', a: 'mühle', b: 'brücke', note: 'Treidelpfad', points: [[200, 50], [250, 80]] }]);
  });

  it('lässt eine schon vorhandene Verbindung dem Weg folgen', () => {
    let m = addLink(base(), { id: 'alt', a: 'brücke', b: 'mühle' });
    m = addShape(m, newShape({ id: 'w', kind: 'path', points: [[100, 100], [200, 50], [300, 100]] }));
    const r = pathToLink(m, 'w', 5, 'v1');
    expect(r?.links).toEqual([{ id: 'alt', a: 'brücke', b: 'mühle', note: '', points: [[200, 50]] }]);
  });

  it('wandelt keinen Weg um, dessen Enden am selben Pin liegen', () => {
    const m = addShape(base(), newShape({ id: 'w', kind: 'path', points: [[100, 100], [150, 150], [101, 101]] }));
    expect(pathToLink(m, 'w', 5, 'v1')).toBeNull();
  });

  it('legt neue Seiten unter die Kartenseite, wenn sie in der Welt liegt', () => {
    const land = newPage({ id: 'land', parentId: null, order: 1, now: 1, title: 'Land' });
    expect(newPageSpot(land)).toEqual({ parentId: 'land', section: 'world' });
    expect(newPageSpot({ ...land, story: true })).toEqual({ parentId: null, section: 'world' });
    expect(newPageSpot(null)).toEqual({ parentId: null, section: 'world' });
  });
});

describe('Kopieren und Einfügen', () => {
  it('fügt die Anordnung an der Stelle ein, behält Seiten und kopiert Verbindungen zwischen kopierten Pins', () => {
    let m = addLink(base(), { id: 'v', a: 'mühle', b: 'brücke', points: [[200, 60]] });
    m = addLink(m, { id: 'v2', a: 'brücke', b: 'turm' });
    const clip = copyObjects(m, ['mühle', 'brücke']);
    expect(clip && clipSize(clip)).toBe(2);
    const r = pasteObjects(m, clip!, { x: 500, y: 300 }, ids);
    expect(r.ids).toHaveLength(2);
    const [a, b] = r.map.pins.slice(-2);
    expect([a?.x, a?.y, b?.x, b?.y]).toEqual([400, 300, 600, 300]);
    expect(a?.pageId).toBe('p-mühle');
    const copied = r.map.links.slice(-1)[0];
    expect(copied).toMatchObject({ a: a?.id, b: b?.id, points: [[500, 260]] });
    expect(r.map.links).toHaveLength(3);
  });

  it('schiebt Eingefügtes als Ganzes aufs Bild', () => {
    const m = base();
    const clip = copyObjects(m, ['mühle', 'brücke'])!;
    const r = pasteObjects(m, clip, { x: 990, y: 5 }, ids);
    const [a, b] = r.map.pins.slice(-2);
    expect([a?.x, a?.y, b?.x, b?.y]).toEqual([800, 5, 1000, 5]);
  });

  it('nimmt keinen Eingang und keine fremde Gruppe mit', () => {
    const src = addGroup(base(), 'g', 'Wald');
    const withLabel = { ...src, pins: src.pins.map((p) => (p.id === 'turm' ? { ...p, entrance: true, groupId: 'g' } : p)), labels: [newLabel({ id: 'l', x: 10, y: 10, text: 'Moor' })] };
    const clip = copyObjects(withLabel, ['turm', 'l'])!;
    const target: PageMap = { ...EMPTY_MAP, plain: true, width: 400, height: 400 };
    const r = pasteObjects(target, clip, { x: 200, y: 200 }, ids);
    expect(r.map.pins[0]).toMatchObject({ entrance: false, groupId: null });
    expect(r.map.labels[0]?.text).toBe('Moor');
    const same = pasteObjects(withLabel, clip, { x: 200, y: 200 }, ids);
    expect(same.map.pins.slice(-1)[0]?.groupId).toBe('g');
  });

  it('kopiert nichts, wenn nichts gewählt ist', () => {
    expect(copyObjects(base(), ['fehlt'])).toBeNull();
  });

  it('blendet eine ausgeblendete Gruppe des Eingefügten wieder ein', () => {
    const src = addGroup(addGroup(base(), 'g', 'Wald'), 'h', 'Sumpf');
    const m: PageMap = {
      ...src,
      pins: src.pins.map((p) => (p.id === 'turm' ? { ...p, groupId: 'g' } : p)),
      groups: src.groups.map((g) => ({ ...g, hidden: true })),
    };
    const clip = copyObjects(m, ['turm'])!;
    const r = pasteObjects(m, clip, { x: 500, y: 300 }, ids);
    const shown = showGroupsOf(r.map, r.ids);
    expect(shown.groups).toEqual([{ id: 'g', name: 'Wald', hidden: false }, { id: 'h', name: 'Sumpf', hidden: true }]);
    const plain = base();
    expect(showGroupsOf(plain, ['turm'])).toBe(plain);
  });

  it('kopiert für eine andere Kampagne ohne Verknüpfung, mit dem Namen, den der Pin zeigte', () => {
    const mühle = newPage({ id: 'p-mühle', parentId: null, order: 1, now: 1, title: 'Grauwassermühle' });
    const clip = copyUnlinked(base(), ['mühle', 'brücke'], (id) => (id === 'p-mühle' ? mühle : undefined))!;
    const pin = clip.pins.find((p) => p.name === 'Grauwassermühle');
    expect(pin).toMatchObject({ pageId: null, sync: false });
    // Die Karte selbst bleibt verknüpft.
    expect(base().pins[0]?.pageId).toBe('p-mühle');
  });
});

describe('Zurücknehmen einer eben angelegten Seite', () => {
  const blank = () => newPage({ id: 'neu', parentId: null, order: 1, now: 1, title: 'Grauburg' });

  it('nimmt die Seite nur weg, solange sie ganz leer ist', () => {
    expect(canTakeBackPage(blank(), false)).toBe(true);
    expect(canTakeBackPage(blank(), true)).toBe(false);
    const withText = { ...blank(), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nebel' }] }] } };
    expect(canTakeBackPage(withText, false)).toBe(false);
    // Eine Karte zählt hier als Inhalt (anders als beim Angebot einer Vorlage).
    const withMap = { ...blank(), tabs: [{ id: 't', name: 'Karte', content: { type: 'doc', content: [] }, map: EMPTY_MAP }] };
    expect(canTakeBackPage(withMap, false)).toBe(false);
  });

  it('löst nur die Verknüpfung und lässt spätere Änderungen stehen', () => {
    const m = base();
    const linked: PageMap = { ...m, pins: m.pins.map((p) => (p.id === 'brücke' ? { ...p, pageId: 'neu', sync: true } : p)) };
    // Danach verschoben, umgefärbt, umbenannt:
    const later: PageMap = { ...linked, pins: linked.pins.map((p) => (p.id === 'brücke' ? { ...p, x: 50, color: '#123456', kind: 'person' } : p)) };
    const r = undoLinkTo(later, 'brücke', 'neu', { pageId: null, sync: false });
    expect(r.pins.find((p) => p.id === 'brücke')).toMatchObject({ pageId: null, sync: false, x: 50, color: '#123456', kind: 'person' });
    // Ist das Objekt inzwischen mit etwas anderem verknüpft, bleibt es.
    const other: PageMap = { ...later, pins: later.pins.map((p) => (p.id === 'brücke' ? { ...p, pageId: 'anders' } : p)) };
    expect(undoLinkTo(other, 'brücke', 'neu', { pageId: null, sync: false })).toBe(other);
    // Formen ebenso.
    const shaped = addShape(m, newShape({ id: 'w', kind: 'path', points: [[0, 0], [5, 5]], pageId: 'neu' }));
    expect(undoLinkTo(shaped, 'w', 'neu', { pageId: null, sync: false }).shapes[0]?.pageId).toBeNull();
  });
});

describe('Rechtsklick beim Messen und bei der Route', () => {
  const party = { x: 1, y: 1, pinId: null, party: true };
  const spot = { x: 5, y: 5, pinId: null, party: false };
  const noMeasure = { points: [], done: false };

  it('nimmt nur zurück, solange gebaut wird', () => {
    expect(travelBuilding('route', noMeasure, { start: spot, end: null })).toBe(true);
    expect(travelBuilding('route', noMeasure, { start: spot, end: spot })).toBe(true);
    expect(travelBuilding('route', noMeasure, { start: null, end: null })).toBe(false);
    expect(travelBuilding('measure', { points: [[0, 0]], done: false }, { start: null, end: null })).toBe(true);
    expect(travelBuilding('measure', { points: [[0, 0], [3, 3]], done: true }, { start: null, end: null })).toBe(false);
  });

  it('zählt den Start auf der Gruppenmarke nach einer Reise nicht', () => {
    expect(travelBuilding('route', noMeasure, { start: party, end: null })).toBe(false);
    // Ist ein Punkt dazugekommen, nimmt der Rechtsklick ihn zurück.
    expect(travelBuilding('route', noMeasure, { start: party, end: spot })).toBe(true);
  });

  it('ein Pin hat bei der Route immer sein Menü', () => {
    expect(travelBuilding('route', noMeasure, { start: spot, end: spot }, { onPin: true })).toBe(false);
    expect(travelBuilding('route', noMeasure, { start: spot, end: null }, { onPin: true })).toBe(false);
    // Beim Messen nimmt der Rechtsklick auch auf einem Pin zurück.
    expect(travelBuilding('measure', { points: [[0, 0]], done: false }, { start: null, end: null }, { onPin: true })).toBe(true);
  });

  it('am Spieltisch kommt das Menü der Karte, sobald die Route ein Ziel hat', () => {
    expect(travelBuilding('route', noMeasure, { start: party, end: spot }, { atTable: true })).toBe(false);
    expect(travelBuilding('route', noMeasure, { start: spot, end: spot }, { atTable: true })).toBe(false);
    // Ein freier Start allein nimmt der Rechtsklick auch dort zurück.
    expect(travelBuilding('route', noMeasure, { start: spot, end: null }, { atTable: true })).toBe(true);
  });

  it('bietet „Letzten Punkt zurücknehmen“ an, solange es einen gibt', () => {
    expect(routeCanStepBack({ start: party, end: spot })).toBe(true);
    expect(routeCanStepBack({ start: spot, end: null })).toBe(true);
    expect(routeCanStepBack({ start: party, end: null })).toBe(false);
    expect(routeCanStepBack({ start: null, end: null })).toBe(false);
    const items = (c: Parameters<typeof emptyMapMenu>[0]) => emptyMapMenu(c).flatMap((s) => s.items);
    expect(items({ atTable: true, canPaste: false, canRouteTo: true, canRouteBack: true })).toContain('routeBack');
    expect(items({ atTable: true, canPaste: false, canRouteTo: true })).not.toContain('routeBack');
  });
});

describe('Gebiete', () => {
  it('bieten das Menü der freien Karte an dieser Stelle an', () => {
    const region = items(objectMenu(ctx({ pins: 0, shapes: 1, single: single({ type: 'region' }) })));
    expect(region).toContain('placeHere');
    const path = items(objectMenu(ctx({ pins: 0, shapes: 1, single: single({ type: 'path' }) })));
    expect(path).not.toContain('placeHere');
  });
});

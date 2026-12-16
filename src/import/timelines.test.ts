import { describe, expect, it } from 'vitest';
import { newPage } from '../domain/pages';
import { mentionedIn } from '../domain/links';
import { reviveTimeline } from '../domain/timelineTab';
import type { Page } from '../domain/types';
import { addLkMaps, addLkTimelines, applyImageFiles, applyTimelineImageFiles, collectImageUrls, collectTimelineImageUrls, convertLkExport, lacksLkTimelines, parseLkExport, repairLkTabs } from './legendkeeper';

// Erfundene Welt. Aufbau einer Zeitleiste wie in LegendKeepers freiem Zeitleisten-Baukasten:
// Zeit in Minuten seit Beginn des Jahres 1, Spuren mit „rank“, Verweis als „lk://resources/…“.
const YEAR = 365 * 1440;
const timeDoc = (events: unknown[], lanes: unknown[] = [{ id: 'spur1', name: '', rank: 'b' }, { id: 'spur2', name: 'Kriege', rank: 'a' }]) => ({
  id: 'zl1', name: 'Geschichte', type: 'time', pos: 'b', isFirst: false, content: { events, lanes, timelineName: 'x' },
});
const EVENTS: unknown[] = [
  { id: 'e1', name: 'Gründung', start: 10 * YEAR, color: '#0079CC', laneId: 'spur1', sourceUri: 'lk://resources/ort', type: 'event', imageUrl: 'https://assets.legendkeeper.com/x.png' },
  { id: 'e2', name: 'Langer Krieg', start: -300 * YEAR, end: -250 * YEAR, color: 'blau', laneId: 'spur2', type: 'event' },
  { id: 'e3', name: 'Kaputt', start: 'nie' },
  { id: 'e4', name: 'Verirrt', start: 5, laneId: 'gibt-es-nicht', sourceUri: 'lk://resources/fehlt' },
];
const raw = (events: unknown[] = EVENTS) => ({
  resources: [
    { id: 'chronik1', name: 'Chronik', parentId: null, pos: 'a', iconGlyph: '', documents: [
      { id: 'd0', name: 'Main', type: 'page', pos: 'a', isFirst: true, content: { type: 'doc', content: [] } },
      timeDoc(events),
    ] },
    { id: 'ort', name: 'Ort a', parentId: null, pos: 'b', iconGlyph: '', documents: [] },
  ],
});

let n = 0;
const makeId = () => `id${++n}`;
const page = (pages: Page[], id: string): Page => {
  const p = pages.find((x) => x.id === id);
  if (!p) throw new Error(id);
  return p;
};

describe('Zeitleisten aus LegendKeeper', () => {
  it('werden beim Übernehmen Zeitleistenreiter mit Spuren und Ereignissen', () => {
    const result = convertLkExport(parseLkExport(raw()), { now: 1, makeId });
    const tab = page(result.pages, 'chronik1').tabs[0];
    expect(tab?.name).toBe('Geschichte');
    const t = tab?.timeline;
    expect(t?.sourceId).toBe('zl1');
    expect(t?.lanes).toEqual([{ id: 'spur2', name: 'Kriege', size: 'small', collapsed: false }, { id: 'spur1', name: '', size: 'small', collapsed: false }]);
    expect(t?.items.map((i) => [i.title, i.start, i.end, i.laneId, i.pageId, i.sourceId])).toEqual([
      ['Gründung', 10 * YEAR, null, 'spur1', 'ort', 'e1'],
      ['Langer Krieg', -300 * YEAR, -250 * YEAR, 'spur2', null, 'e2'],
      ['Verirrt', 5, null, null, null, 'e4'],
    ]);
    expect(t?.items[0]?.color).toBe('#0079cc');
    expect(result.report.skippedTabs).toEqual([]);
    // Das Ereignis nennt „Ort a“ – damit steht die Chronik bei „Wird erwähnt in“.
    expect(mentionedIn(result.pages, 'ort').map((p) => p.id)).toEqual(['chronik1']);
  });

  it('übersteht Speichern und Laden', () => {
    const t = page(convertLkExport(parseLkExport(raw()), { now: 1, makeId }).pages, 'chronik1').tabs[0]?.timeline;
    expect(reviveTimeline(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it('meldet Zeitleisten ohne lesbare Daten als übersprungen', () => {
    const broken = { resources: [{ id: 'x', name: 'X', documents: [{ id: 'q', name: 'Leer', type: 'time', pos: 'a', content: null }] }] };
    const result = convertLkExport(parseLkExport(broken), { now: 1, makeId });
    expect(result.report.skippedTabs).toEqual([{ page: 'X', tab: 'Leer', kind: 'time' }]);
    expect(page(result.pages, 'x').tabs).toEqual([]);
  });

  it('lassen sich nachholen – ein zweiter Lauf ändert nichts, Eigenes bleibt', () => {
    // Übernahme aus der Zeit, als es noch keine Zeitleisten gab.
    const before = convertLkExport(parseLkExport(raw()), { now: 1, makeId }).pages.map((p) => ({ ...p, tabs: [] }));
    expect(lacksLkTimelines(before.map((p) => ({ ...p, id: p.id === 'ort' ? 'abcdefgh' : p.id })))).toBe(true);
    const first = addLkTimelines(before, parseLkExport(raw()), { now: 2, makeId });
    expect(first).toMatchObject({ timelines: 1, events: 3 });
    const after = before.map((p) => first.pages.find((x) => x.id === p.id) ?? p);
    expect(addLkTimelines(after, parseLkExport(raw()), { now: 3, makeId })).toMatchObject({ pages: [], timelines: 0, events: 0 });

    // Selbst umbenannt und ein eigenes Ereignis dazu; in LegendKeeper kam ein Ereignis hinzu.
    const own = after.map((p) =>
      p.id !== 'chronik1'
        ? p
        : { ...p, tabs: p.tabs.map((t) => (t.timeline ? { ...t, timeline: { ...t.timeline, items: [...t.timeline.items.map((i) => (i.sourceId === 'e1' ? { ...i, title: 'Eigener Titel' } : i)), { ...t.timeline.items[0]!, id: 'eigen', sourceId: null, title: 'Eigenes' }] } } : t)) },
    );
    const more = addLkTimelines(own, parseLkExport(raw([...EVENTS, { id: 'e5', name: 'Neu', start: 20 * YEAR, laneId: 'spur1' }])), { now: 4, makeId });
    expect(more).toMatchObject({ timelines: 0, events: 1 });
    const items = page(more.pages, 'chronik1').tabs[0]?.timeline?.items ?? [];
    expect(items.map((i) => i.title)).toEqual(['Eigener Titel', 'Langer Krieg', 'Verirrt', 'Eigenes', 'Neu']);
  });

  it('bringen Symbol, Genauigkeit, Deckkraft, Bild, Zeitalter und Gruppengröße mit', () => {
    const events = [
      { id: 'k', name: 'Krönung', start: 10 * YEAR, iconGlyph: 'crown', detail: 2, opacity: 1, laneId: 'spur1', imageUrl: 'https://assets.legendkeeper.com/k.png', imageFit: 'tile' },
      { id: 'z', name: 'Kupferzeit', start: 0, end: 100 * YEAR, type: 'era', iconGlyph: 'gibt-es-nicht', detail: 1, opacity: 0.25 },
      { id: 'p', name: 'Pest', start: 50 * YEAR, iconGlyph: 'fas fa-skull', detail: 4 },
    ];
    const lanes = [{ id: 'spur1', name: 'Groß', rank: 'a', size: 'lg' }];
    const exp = parseLkExport({ resources: [{ id: 'c', name: 'C', parentId: null, pos: 'a', iconGlyph: '', documents: [timeDoc(events, lanes)] }] });
    const result = convertLkExport(exp, { now: 1, makeId });
    const t = page(result.pages, 'c').tabs[0]?.timeline;
    expect(t?.lanes[0]?.size).toBe('large');
    expect(t?.items.map((i) => [i.icon, i.precision, i.opacity, i.era])).toEqual([
      ['crown', 'month', 1, false],
      ['hourglass', 'year', 0.25, true],
      ['skull', 'time', 0.5, false],
    ]);
    expect(t?.items[0]?.image).toEqual({ source: 'file', name: 'https://assets.legendkeeper.com/k.png', fit: 'tile' });
    // Das Bild läuft mit den übrigen Bildern durch das Herunterladen; was nicht ankommt, verliert nur sein Bild.
    expect(collectImageUrls(result.pages)).toContain('https://assets.legendkeeper.com/k.png');
    expect(collectTimelineImageUrls(result.pages)).toEqual(['https://assets.legendkeeper.com/k.png']);
    const loaded = applyImageFiles(result.pages, new Map([['https://assets.legendkeeper.com/k.png', 'k.png']]));
    expect(page(loaded, 'c').tabs[0]?.timeline?.items[0]?.image).toEqual({ source: 'file', name: 'k.png', fit: 'tile' });
    const failed = applyTimelineImageFiles(result.pages, new Map());
    expect(page(failed, 'c').tabs[0]?.timeline?.items[0]?.image).toBeNull();
    expect(page(failed, 'c').tabs[0]?.timeline?.items[0]?.title).toBe('Krönung');
  });

  it('ergänzen beim Nachholen die neuen Felder älterer Übernahmen – nur, wo noch die Vorgabe steht', () => {
    const events = [
      { id: 'k', name: 'Krönung', start: 10 * YEAR, iconGlyph: 'crown', detail: 2, opacity: 1, laneId: 'spur1' },
      { id: 'p', name: 'Pest', start: 50 * YEAR, iconGlyph: 'skull', detail: 1, laneId: 'spur1' },
    ];
    const lanes = [{ id: 'spur1', name: '', rank: 'a', size: 'lg' }];
    const exp = parseLkExport({ resources: [{ id: 'c', name: 'C', parentId: null, pos: 'a', iconGlyph: '', documents: [timeDoc(events, lanes)] }] });
    const current = convertLkExport(exp, { now: 1, makeId }).pages;
    // So sah eine Übernahme mit Weltwerk 0.1.14 aus: ohne die neuen Felder. Eines hat der Spielleiter selbst bebildert.
    const old = current.map((p) => ({
      ...p,
      tabs: p.tabs.map((t) => (t.timeline ? { ...t, timeline: reviveTimeline({ ...JSON.parse(JSON.stringify(t.timeline)), lkFieldsFilled: undefined, lanes: [{ id: 'spur1', name: '' }], items: t.timeline.items.map((i) => ({ ...i, icon: undefined, precision: undefined, opacity: undefined, image: i.sourceId === 'p' ? { source: 'page' } : null, title: i.sourceId === 'p' ? 'Eigene Pest' : i.title })) }) } : t)),
    }));
    expect(old[0]?.tabs[0]?.timeline?.items[0]).toMatchObject({ icon: 'calendar', precision: 'day', opacity: 0.5 });
    const caught = addLkTimelines(old, exp, { now: 2, makeId });
    expect(caught).toMatchObject({ timelines: 0, events: 0, filled: 2 });
    const t = page(caught.pages, 'c').tabs[0]?.timeline;
    expect(t?.lanes[0]?.size).toBe('large');
    expect(t?.items.map((i) => [i.title, i.icon, i.precision, i.opacity, i.image])).toEqual([
      ['Krönung', 'crown', 'month', 1, null],
      ['Eigene Pest', 'skull', 'year', 0.5, { source: 'page' }],
    ]);
    // Ein zweiter Lauf ändert nichts mehr.
    expect(addLkTimelines(caught.pages, exp, { now: 3, makeId })).toMatchObject({ pages: [], filled: 0 });
    // Was danach hier geändert wird, bleibt – auch die Vorgabe zurückgestellt, „Kein Bild“ oder ein Bild, das sich
    // nicht laden ließ.
    const mine = caught.pages.map((p) => ({
      ...p,
      tabs: p.tabs.map((tab) => (tab.timeline ? { ...tab, timeline: { ...tab.timeline, items: tab.timeline.items.map((i) => ({ ...i, icon: 'calendar', precision: 'day' as const, opacity: 0.5, image: null })) } } : tab)),
    }));
    const withImage = parseLkExport({ resources: [{ id: 'c', name: 'C', parentId: null, pos: 'a', iconGlyph: '', documents: [timeDoc(events.map((e) => ({ ...e, imageUrl: 'https://assets.legendkeeper.com/x.png' })), lanes)] }] });
    expect(addLkTimelines(mine, withImage, { now: 4, makeId })).toMatchObject({ pages: [], events: 0, filled: 0 });
    const reread = mine.map((p) => ({ ...p, tabs: p.tabs.map((tab) => (tab.timeline ? { ...tab, timeline: reviveTimeline(JSON.parse(JSON.stringify(tab.timeline))) } : tab)) }));
    expect(addLkTimelines(reread, withImage, { now: 5, makeId })).toMatchObject({ pages: [], filled: 0 });
  });

  it('kommen sich mit Karten nachholen und Reiter nachholen nicht in die Quere', () => {
    const result = convertLkExport(parseLkExport(raw()), { now: 1, makeId });
    expect(addLkMaps(result.pages, parseLkExport(raw()), { now: 2, makeId }).pages).toEqual([]);
    const fresh = newPage({ id: 'chronik1', parentId: null, order: 1, now: 1, title: 'Chronik' });
    const withTimeline = { ...fresh, tabs: page(result.pages, 'chronik1').tabs };
    // Eine Seite, die nur einen Zeitleistenreiter hat, gilt nicht als „hat schon Textreiter“.
    expect(repairLkTabs([withTimeline], parseLkExport(raw()), { now: 2, makeId }).pages).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { newPage } from '../domain/pages';
import { mentionedIn } from '../domain/links';
import { reviveTimeline } from '../domain/timelineTab';
import type { Page } from '../domain/types';
import { addLkMaps, addLkTimelines, convertLkExport, lacksLkTimelines, parseLkExport, repairLkTabs } from './legendkeeper';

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
    expect(t?.lanes).toEqual([{ id: 'spur2', name: 'Kriege' }, { id: 'spur1', name: '' }]);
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

  it('kommen sich mit Karten nachholen und Reiter nachholen nicht in die Quere', () => {
    const result = convertLkExport(parseLkExport(raw()), { now: 1, makeId });
    expect(addLkMaps(result.pages, parseLkExport(raw()), { now: 2, makeId }).pages).toEqual([]);
    const fresh = newPage({ id: 'chronik1', parentId: null, order: 1, now: 1, title: 'Chronik' });
    const withTimeline = { ...fresh, tabs: page(result.pages, 'chronik1').tabs };
    // Eine Seite, die nur einen Zeitleistenreiter hat, gilt nicht als „hat schon Textreiter“.
    expect(repairLkTabs([withTimeline], parseLkExport(raw()), { now: 2, makeId }).pages).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, newCalendar, type CalendarDef } from './calendar';
import { newPage } from './pages';
import { EMPTY_LOG } from './sessionLog';
import { endSession, startSession } from './sessions';
import {
  addItem, addLane, addTimelineTab, addYears, centerView, changeItem, dateAt, dateDraftOf, EMPTY_TIMELINE, FALLBACK_CALENDAR, fitView, formatHistoryDate,
  changeLane, cleanOpacity, duplicateItem, formatItemWhen, isTimelineUsed, laneOf, MIN_SPAN, moveItem, moveLane, newItem, newLane, packRows, resizeItem, setViews, panView, removeLane, restoreLane, reviveTimeline, groupedYear, shownYear, sortedItems, timeAtDate, timelineCalendar, timelineInventory,
  sessionBars, timeOfDateDraft, updateTimeline, zoomView,
} from './timelineTab';

// Erfundener Kalender: zwölf Monate zu 30 Tagen, Zeitrechnung „NZ“ ab dem absoluten Jahr 1.
const cal: CalendarDef = { ...newCalendar(), eras: [{ id: 'e', label: 'NZ', offset: 0 }] };
const DAY = MINUTES_PER_DAY;
const YEAR = 360 * DAY;

describe('Datum vor und nach dem Jahr 1', () => {
  it('rechnet Datum und Zeitpunkt hin und zurück, auch weit in der Vergangenheit', () => {
    for (const time of [0, 5 * DAY + 61, -1, -DAY, -YEAR, -1234 * YEAR - 17 * DAY + 600, 4567 * YEAR]) {
      const d = dateAt(cal, time);
      expect(timeAtDate(cal, d, d.hour * 60 + d.minute)).toBe(time);
    }
    expect(dateAt(cal, -1)).toMatchObject({ year: 0, month: 11, day: 30, hour: 23, minute: 59 });
    expect(formatHistoryDate(cal, -YEAR)).toBe('1. Monat 1 0 NZ');
  });

  it('rechnet wie LegendKeeper gregorianisch, wenn die Welt keinen Kalender hat', () => {
    expect(timelineCalendar(null)).toBe(FALLBACK_CALENDAR);
    // Im freien Baukasten von LegendKeeper: 16. Januar 3 = 1072800 Minuten.
    expect(timeAtDate(FALLBACK_CALENDAR, { year: 3, month: 0, day: 16 })).toBe(1072800);
    expect(formatHistoryDate(FALLBACK_CALENDAR, 1072800)).toBe('16. Januar 3');
    expect(dateAt(FALLBACK_CALENDAR, timeAtDate(FALLBACK_CALENDAR, { year: 2024, month: 1, day: 29 }) ?? 0)).toMatchObject({ year: 2024, month: 1, day: 29 });
  });

  it('rechnet ganze Jahre weiter, auch gregorianisch am Schalttag', () => {
    expect(addYears(cal, -800 * YEAR + 5 * DAY + 61, 100)).toBe(-700 * YEAR + 5 * DAY + 61);
    const leap = timeAtDate(FALLBACK_CALENDAR, { year: 2024, month: 1, day: 29 }) ?? 0;
    expect(dateAt(FALLBACK_CALENDAR, addYears(FALLBACK_CALENDAR, leap, 1))).toMatchObject({ year: 2025, month: 1, day: 28 });
  });

  it('zeigt Zeitpunkt und Zeitraum knapp', () => {
    expect(formatHistoryDate(cal, 3 * YEAR, 'year')).toBe('4 NZ');
    expect(formatHistoryDate(cal, 3 * YEAR, 'month')).toBe('Monat 1 4 NZ');
    expect(formatItemWhen(cal, { start: 0, end: null })).toBe('1. Monat 1 1 NZ');
    expect(formatItemWhen(cal, { start: 0, end: 2 * YEAR })).toBe('1. Monat 1 1 NZ → 1. Monat 1 3 NZ');
  });

  it('liest Eingaben mit negativen Jahren und behält die Uhrzeit', () => {
    const before = -40 * YEAR + 7 * DAY + 125;
    const draft = dateDraftOf(cal, before);
    expect(draft).toEqual({ day: '8', month: 0, year: '-39' });
    expect(timeOfDateDraft(cal, draft, before)).toBe(before);
    expect(timeOfDateDraft(cal, { ...draft, year: '-38' }, before)).toBe(before + YEAR);
    expect(timeOfDateDraft(cal, { ...draft, day: '31' })).toBeNull();
    expect(timeOfDateDraft(cal, { ...draft, year: 'x' })).toBeNull();
  });
});

describe('Ereignisse und Spuren', () => {
  it('legt einen Zeitleistenreiter an und ändert nur ihn', () => {
    const page = addTimelineTab(newPage({ id: 'p', parentId: null, order: 1, now: 1, title: 'Ort a' }), 't', 'Zeitleiste', 'l');
    const changed = updateTimeline(page, 't', (t) => addItem(t, newItem('i', 10, { title: 'Etwas' })));
    expect(changed.tabs[0]?.timeline?.items.map((i) => i.title)).toEqual(['Etwas']);
    expect(changed.content).toBe(page.content);
  });

  it('räumt Zeiträume auf: getauscht, gleich = Zeitpunkt, fremde Farbe = Grundfarbe', () => {
    expect(newItem('a', 50, { end: 10 })).toMatchObject({ start: 10, end: 50 });
    expect(newItem('a', 50, { end: 50 }).end).toBeNull();
    expect(newItem('a', 0, { color: 'rot' }).color).toMatch(/^#[0-9a-f]{6}$/);
    let t = addItem(EMPTY_TIMELINE, newItem('a', 0));
    t = changeItem(t, 'a', { end: -100 });
    expect(t.items[0]).toMatchObject({ start: -100, end: 0 });
  });

  it('entfernt Spuren, ohne Ereignisse zu verlieren; die letzte Spur bleibt', () => {
    let t = addLane(addLane(EMPTY_TIMELINE, newLane('l1')), newLane('l2', 'Kriege'));
    t = addItem(t, newItem('a', 0, { laneId: 'l2' }));
    t = removeLane(t, 'l2');
    expect(t.lanes.map((l) => l.id)).toEqual(['l1']);
    expect(t.items[0] && laneOf(t, t.items[0])).toBe('l1');
    expect(removeLane(t, 'l1')).toBe(t);
  });

  it('sortiert, zählt und erkennt Benutztes', () => {
    const t = { ...EMPTY_TIMELINE, items: [newItem('b', 5, { title: 'B' }), newItem('a', 5, { title: 'A', end: 9, era: true }), newItem('c', -3, { title: 'C' })] };
    expect(sortedItems(t.items).map((i) => i.title)).toEqual(['C', 'A', 'B']);
    expect(timelineInventory(t)).toBe('2 Ereignisse, 1 Zeitalter');
    expect(isTimelineUsed(EMPTY_TIMELINE)).toBe(false);
    expect(isTimelineUsed(t)).toBe(true);
  });

  it('lädt nur Gültiges', () => {
    const t = reviveTimeline({ lanes: [{ id: 'l' }, { id: 'l' }, 3], items: [{ id: 'a', start: 4, end: 2 }, { id: 'b' }, null], showSessions: true });
    expect(t.lanes).toEqual([{ id: 'l', name: '', size: 'small', collapsed: false }]);
    expect(t.items.map((i) => [i.id, i.start, i.end])).toEqual([['a', 2, 4]]);
    expect(t.showSessions).toBe(true);
    expect(reviveTimeline(undefined)).toEqual(EMPTY_TIMELINE);
  });
});

describe('Symbol, Genauigkeit, Deckkraft, Bild, Gruppen und Ansichten', () => {
  it('lädt alte Zeitleisten ohne die neuen Felder unverändert mit Vorgaben', () => {
    const old = { lanes: [{ id: 'l', name: 'Kriege' }], items: [{ id: 'a', title: 'Schlacht', start: 4, end: 9, color: '#7d9a78', laneId: 'l', pageId: null, note: 'n', era: false, sourceId: null }, { id: 'z', start: 0, end: 5, era: true }], showSessions: true };
    const t = reviveTimeline(old);
    expect(t.lanes).toEqual([{ id: 'l', name: 'Kriege', size: 'small', collapsed: false }]);
    expect(t.items[0]).toMatchObject({ title: 'Schlacht', start: 4, end: 9, color: '#7d9a78', note: 'n', icon: 'calendar', precision: 'day', opacity: 0.5, image: null });
    expect(t.items[1]?.icon).toBe('hourglass');
    expect(t.views).toEqual(['list', 'timeline', 'calendar']);
    expect(t.defaultView).toBe('timeline');
    expect(t.showSessions).toBe(true);
  });

  it('behält die neuen Felder über Speichern und Laden', () => {
    let t = addLane(EMPTY_TIMELINE, { ...newLane('l', 'Groß', 'large'), collapsed: true });
    t = addItem(t, newItem('a', 10, { icon: 'crown', precision: 'month', opacity: 1, image: { source: 'file', name: 'bild.png', fit: 'tile' } }));
    t = addItem(t, newItem('b', 20, { image: { source: 'page' } }));
    t = setViews(t, ['list', 'calendar'], 'calendar');
    expect(reviveTimeline(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it('räumt Unlesbares auf: Deckkraft auf die nächste Stufe, fremde Genauigkeit und Bilder weg', () => {
    const t = reviveTimeline({ items: [{ id: 'a', start: 0, opacity: 0.3, precision: 'woche', image: { source: 'file' }, icon: '' }, { id: 'b', start: 0, opacity: 'x', image: { source: 'web' } }], views: ['nichts'], defaultView: 'list' });
    expect(t.items.map((i) => [i.opacity, i.precision, i.image, i.icon])).toEqual([[0.25, 'day', null, 'calendar'], [0.5, 'day', null, 'calendar']]);
    // Ohne gültige Ansicht bleibt die Zeitleiste; die Vorgabe liegt immer unter den angebotenen.
    expect(t.views).toEqual(['timeline']);
    expect(t.defaultView).toBe('timeline');
    expect(cleanOpacity(0.9)).toBe(1);
  });

  it('verschiebt, zieht, kopiert und ordnet', () => {
    const item = newItem('a', 100, { end: 200, sourceId: 'lk' });
    expect(moveItem(item, 50, 'l2')).toMatchObject({ start: 150, end: 250, laneId: 'l2' });
    expect(resizeItem(item, 'end', 120)).toMatchObject({ start: 100, end: 120 });
    expect(resizeItem(item, 'end', 50)).toMatchObject({ start: 100, end: 101 });
    expect(resizeItem(item, 'start', 500)).toMatchObject({ start: 199, end: 200 });
    expect(resizeItem(newItem('p', 5), 'end', 50).end).toBeNull();
    let t = addItem(addItem(EMPTY_TIMELINE, item), newItem('b', 0));
    t = duplicateItem(t, 'a', 'c');
    expect(t.items.map((i) => [i.id, i.sourceId])).toEqual([['a', 'lk'], ['c', null], ['b', null]]);
    t = addLane(addLane(addLane(t, newLane('l1')), newLane('l2')), newLane('l3'));
    expect(moveLane(t, 'l3', 0).lanes.map((l) => l.id)).toEqual(['l3', 'l1', 'l2']);
    expect(changeLane(t, 'l2', { size: 'large' }).lanes[1]?.size).toBe('large');
  });

  it('zeigt Daten in ihrer Genauigkeit, mit Uhrzeit und Pfeil', () => {
    const t = 3 * YEAR + 2 * DAY + 8 * 60 + 5;
    expect(formatHistoryDate(cal, t, 'time')).toBe('3. Monat 1 4 NZ, 08:05');
    expect(formatItemWhen(cal, { start: 0, end: 2 * YEAR, precision: 'year' })).toBe('1 NZ → 3 NZ');
    expect(formatItemWhen(cal, { start: 0, end: 5 * DAY, precision: 'month' })).toBe('Monat 1 1 NZ');
  });
});

describe('Ansicht', () => {
  it('passt alles ein, zoomt um den Zeiger und verschiebt', () => {
    const fit = fitView([0, 100 * DAY], 0);
    expect(fit.from).toBeCloseTo(-5 * DAY);
    expect(fit.to).toBeCloseTo(125 * DAY);
    const v = { from: 0, to: 100 * DAY };
    const z = zoomView(v, 0.25, 0.5);
    expect(z.to - z.from).toBe(50 * DAY);
    expect(z.from + (z.to - z.from) * 0.25).toBe(25 * DAY);
    expect(zoomView(v, 0.5, 1e-9).to - zoomView(v, 0.5, 1e-9).from).toBe(MIN_SPAN);
    expect(panView(v, 0.1)).toEqual({ from: 10 * DAY, to: 110 * DAY });
    expect(centerView(v, 0)).toEqual({ from: -50 * DAY, to: 50 * DAY });
  });

  it('verteilt Überlappendes auf Zeilen', () => {
    const rows = packRows([{ id: 'a', a: 0, b: 10 }, { id: 'b', a: 5, b: 8 }, { id: 'c', a: 10, b: 12 }, { id: 'd', a: 6, b: 7 }]);
    expect([...rows].sort()).toEqual([['a', 0], ['b', 1], ['c', 0], ['d', 2]]);
  });
});

describe('Sessions aus der Chronik', () => {
  it('werden Balken in Weltzeit; die laufende reicht bis jetzt', () => {
    let log = startSession(EMPTY_LOG, { id: 's1', now: 100, realDate: '' });
    log = endSession(log, 400);
    log = startSession(log, { id: 's2', now: 900, realDate: '' });
    expect(sessionBars(log, 1000)).toEqual([
      { id: 's1', title: 'Session 1', start: 100, end: 400 },
      { id: 's2', title: 'Session 2', start: 900, end: 1000 },
    ]);
  });
});

describe('Jahreszahlen und Gruppen zurückholen', () => {
  it('setzt große Jahre mit Tausenderpunkten und echtem Minus', () => {
    expect(groupedYear(1150)).toBe('1150');
    expect(groupedYear(-340)).toBe('\u2212340');
    expect(groupedYear(-1000000)).toBe('\u22121.000.000');
    expect(groupedYear(124847)).toBe('124.847');
    expect(shownYear(cal, 12001)).toBe('12.001 NZ');
  });

  it('holt eine entfernte Gruppe zurück, ohne spätere Änderungen zu verlieren', () => {
    const lanes = [newLane('a', 'Erste'), newLane('b', 'Kriege'), newLane('c', 'Dritte')];
    const t0 = { ...EMPTY_TIMELINE, lanes, items: [newItem('x', 0, { laneId: 'b' }), newItem('y', 5, { laneId: 'b' }), newItem('z', 9, { laneId: 'c' })] };
    const removed = removeLane(t0, 'b');
    // Inzwischen: ein neues Ereignis, eines der alten in eine andere Gruppe gelegt, eines umbenannt.
    const later = addItem(changeItem(changeItem(removed, 'y', { laneId: 'c' }), 'x', { title: 'Neu benannt' }), newItem('neu', 3));
    const back = restoreLane(later, lanes[1]!, 1, ['x', 'y']);
    expect(back.lanes.map((l) => l.id)).toEqual(['a', 'b', 'c']);
    expect(back.items.map((i) => [i.id, i.laneId, i.title])).toEqual([
      ['x', 'b', 'Neu benannt'],
      ['y', 'c', ''],
      ['z', 'c', ''],
      ['neu', null, ''],
    ]);
    // Ein zweites Mal ändert nichts.
    expect(restoreLane(back, lanes[1]!, 1, ['x', 'y'])).toBe(back);
  });
});

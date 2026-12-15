import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, newCalendar, type CalendarDef } from './calendar';
import { newPage } from './pages';
import { EMPTY_LOG } from './sessionLog';
import { endSession, startSession } from './sessions';
import {
  addItem, addLane, addTimelineTab, addYears, axisTicks, centerView, changeItem, dateAt, dateDraftOf, EMPTY_TIMELINE, FALLBACK_CALENDAR, fitView, formatHistoryDate,
  formatItemWhen, isTimelineUsed, laneOf, newItem, packRows, panView, removeLane, reviveTimeline, sortedItems, timeAtDate, timelineCalendar, timelineInventory,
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
    expect(formatItemWhen(cal, { start: 0, end: 2 * YEAR })).toBe('1. Monat 1 1 NZ – 1. Monat 1 3 NZ');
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
    let t = addLane(addLane(EMPTY_TIMELINE, { id: 'l1', name: '' }), { id: 'l2', name: 'Kriege' });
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
    expect(t.lanes).toEqual([{ id: 'l', name: '' }]);
    expect(t.items.map((i) => [i.id, i.start, i.end])).toEqual([['a', 2, 4]]);
    expect(t.showSessions).toBe(true);
    expect(reviveTimeline(undefined)).toEqual(EMPTY_TIMELINE);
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
    expect(zoomView(v, 0.5, 1e-9).to - zoomView(v, 0.5, 1e-9).from).toBe(DAY);
    expect(panView(v, 0.1)).toEqual({ from: 10 * DAY, to: 110 * DAY });
    expect(centerView(v, 0)).toEqual({ from: -50 * DAY, to: 50 * DAY });
  });

  it('teilt die Achse in runde Jahre, Monate oder Tage', () => {
    const years = axisTicks(cal, { from: -1000 * YEAR, to: 1000 * YEAR }, 1100);
    expect(years.unit).toBe('year');
    expect(years.ticks.map((t) => t.label)).toContain('0 NZ');
    expect(years.ticks.every((t, i, all) => i === 0 || t.time > (all[i - 1]?.time ?? 0))).toBe(true);
    expect(years.ticks.length).toBeLessThanOrEqual(11);
    const months = axisTicks(cal, { from: 0, to: YEAR }, 1100);
    expect(months.unit).toBe('month');
    expect(months.ticks[0]?.label).toBe('Monat 1 1 NZ');
    const days = axisTicks(cal, { from: 0, to: 10 * DAY }, 1100);
    expect(days.unit).toBe('day');
    expect(days.ticks.map((t) => t.label).slice(0, 3)).toEqual(['1. Monat 1', '2.', '3.']);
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

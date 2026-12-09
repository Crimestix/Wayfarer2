import { describe, expect, it } from 'vitest';
import {
  advanceTo,
  formatClock,
  nextTimeOfDay,
  undoAdvance,
  MINUTES_PER_DAY,
  dayIndexOfDate,
  eraOffsetFor,
  formatDate,
  formatLongDate,
  fromDayIndex,
  fromTime,
  isLeapYear,
  keepDate,
  monthGrid,
  moonAnchorForPhase,
  moonEventOnDay,
  moonPhaseIndex,
  newCalendar,
  readWayfarer1,
  reviveWorld,
  shiftMonth,
  withWeekdayOn,
  yearLength,
  type CalendarDef,
} from './calendar';

/** Erfundener Kalender: drei Monate, Schaltjahre, fünf Wochentage. */
const cal: CalendarDef = {
  name: 'Probe',
  months: [
    { name: 'Erster', days: 10, leapDays: 0 },
    { name: 'Zweiter', days: 8, leapDays: 1 },
    { name: 'Dritter', days: 12, leapDays: 0 },
  ],
  weekdays: ['A', 'B', 'C', 'D', 'E'],
  leapRule: 'gregorian',
  weekdayAnchor: { day: 0, weekday: 2 },
  eras: [{ id: 'x', label: 'NZ', offset: 100 }],
  moons: [{ id: 'm', name: 'Mond', period: 10 * MINUTES_PER_DAY, anchor: 0, color: '#fff' }],
};

describe('Kalender', () => {
  it('erkennt Schaltjahre', () => {
    expect([4, 100, 400, 7].map((y) => isLeapYear(cal, y))).toEqual([true, false, true, false]);
    expect(yearLength(cal, 4)).toBe(31);
    expect(yearLength(cal, 5)).toBe(30);
    expect(isLeapYear({ ...cal, leapRule: 'none' }, 4)).toBe(false);
  });

  it('rechnet Tag und Datum hin und zurück', () => {
    for (let i = 0; i < 20000; i += 7) {
      const d = fromDayIndex(cal, i);
      expect(dayIndexOfDate(cal, d)).toBe(i);
    }
    expect(fromDayIndex(cal, 0)).toMatchObject({ year: 1, month: 0, day: 1, weekday: 2 });
    // Jahr 4 ist Schaltjahr: der Zweite hat 9 Tage.
    const leap = dayIndexOfDate(cal, { year: 4, month: 1, day: 9 });
    expect(fromDayIndex(cal, leap + 1)).toMatchObject({ year: 4, month: 2, day: 1 });
  });

  it('liest Uhrzeit aus der Weltzeit', () => {
    expect(fromTime(cal, 3 * MINUTES_PER_DAY + 125)).toMatchObject({ day: 4, hour: 2, minute: 5 });
  });

  it('zeigt Zeitrechnung und Wochentag', () => {
    expect(formatDate(cal, { year: 101, month: 2, day: 5 })).toBe('5. Dritter 1 NZ');
    expect(formatLongDate(cal, 1)).toBe('D, 2. Erster -99 NZ');
    expect(eraOffsetFor(2000, 5)).toBe(1995);
  });

  it('blättert Monate, nie vor Jahr 1', () => {
    expect(shiftMonth(cal, 1, 2, 1)).toEqual({ year: 2, month: 0 });
    expect(shiftMonth(cal, 2, 0, -1)).toEqual({ year: 1, month: 2 });
    expect(shiftMonth(cal, 1, 0, -1)).toEqual({ year: 1, month: 0 });
  });

  it('baut das Monatsraster mit Wochentag-Versatz', () => {
    const g = monthGrid(cal, 1, 0);
    expect(g.weeks[0]![0]).toBeNull();
    expect(g.weeks[0]![2]).toMatchObject({ day: 1, inMonth: true });
    expect(g.weeks.flat().filter((c) => c?.inMonth).length).toBe(10);
    expect(g.weeks.every((w) => w.length === 5)).toBe(true);
  });

  it('legt den Wochentag eines Tages fest', () => {
    const c = withWeekdayOn(cal, 12, 0);
    expect(fromDayIndex(c, 12).weekday).toBe(0);
    expect(fromDayIndex(c, 13).weekday).toBe(1);
  });

  it('findet Voll- und Neumond', () => {
    const moon = cal.moons[0]!;
    expect(moonEventOnDay(moon, 0)).toBe('new');
    expect(moonEventOnDay(moon, 5)).toBe('full');
    expect(moonEventOnDay(moon, 3)).toBeNull();
    const t = 33 * MINUTES_PER_DAY;
    expect(moonPhaseIndex({ ...moon, anchor: moonAnchorForPhase(moon, t, 4) }, t)).toBe(4);
  });

  it('behält das Datum, wenn Monate wegfallen', () => {
    const t = dayIndexOfDate(cal, { year: 3, month: 2, day: 12 }) * MINUTES_PER_DAY + 60;
    const shorter = { ...cal, months: cal.months.slice(0, 2) };
    expect(fromTime(shorter, keepDate(cal, shorter, t))).toMatchObject({ year: 3, month: 1, day: 8, hour: 1 });
  });

  it('liest gespeicherte Welt fehlertolerant', () => {
    expect(reviveWorld(null)).toEqual({ calendar: null, now: 0, previousNow: null, placeId: null });
    const w = reviveWorld({ calendar: { months: [{ name: 'M', days: -3 }], weekdays: [] }, now: 'x' });
    expect(w.calendar?.months[0]).toEqual({ name: 'M', days: 1, leapDays: 0 });
    expect(w.calendar?.weekdays).toEqual(['Tag']);
    expect(w.now).toBe(0);
    expect(newCalendar().months).toHaveLength(12);
  });

  it('übernimmt Wayfarer-1-Dateien', () => {
    const calendar = { ...cal, id: 'probe', months: cal.months.map((m) => ({ name: m.name, days: m.days })) };
    const backup = readWayfarer1({ format: 'x', campaign: { calendar }, state: { now: 5000 } });
    expect(backup.now).toBe(5000);
    expect(backup.calendar?.months[1]).toEqual({ name: 'Zweiter', days: 8, leapDays: 0 });
    expect(readWayfarer1({ calendar }).now).toBeNull();
    expect(readWayfarer1({ now: 7 })).toEqual({ calendar: null, now: 7 });
  });
});

describe('Zeit vergehen lassen', () => {
  const w = reviveWorld({ now: 600 });
  it('merkt sich den letzten Stand und nimmt genau einen Sprung zurück', () => {
    const a = advanceTo(w, 660);
    expect(a.now).toBe(660);
    expect(a.previousNow).toBe(600);
    const b = undoAdvance(a);
    expect(b.now).toBe(600);
    expect(b.previousNow).toBeNull();
    expect(undoAdvance(b)).toBe(b);
  });
  it('rechnet „bis zum Morgen“ in den nächsten Tag, wenn der Morgen vorbei ist', () => {
    expect(nextTimeOfDay(600, 18)).toBe(1080);
    expect(nextTimeOfDay(600, 6)).toBe(1440 + 360);
  });
  it('zeigt die Uhrzeit zweistellig', () => {
    expect(formatClock(1440 * 3 + 65)).toBe('01:05');
  });
  it('liest den Ort der Gruppe', () => {
    expect(reviveWorld({ now: 1, placeId: 'ort' }).placeId).toBe('ort');
  });
});

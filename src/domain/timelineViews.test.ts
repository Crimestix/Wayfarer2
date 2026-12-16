import { describe, expect, it } from 'vitest';
import { MINUTES_PER_DAY, newCalendar, type CalendarDef } from './calendar';
import { EMPTY_TIMELINE, FALLBACK_CALENDAR, newItem, newLane, timeAtDate } from './timelineTab';
import {
  calendarMonth, cardBox, draggedStart, durationText, erasInMonth, gapText, shiftByUnits, jumpView, laneHeight, laneRows, listEntries, monthTitle, visibleItems, parseHistoryDate, readableOn, rulerTiers, sameAtPrecision,
  scaleOfView, shiftCalendarMonth, snapTime, spanText, viewForScale, TIMELINE_SCALES,
} from './timelineViews';

// Erfundener Kalender: zwölf Monate zu 30 Tagen, Zeitrechnung „NZ“ ab dem absoluten Jahr 1.
const cal: CalendarDef = { ...newCalendar(), months: newCalendar().months.map((m, i) => ({ ...m, name: ['Saat', 'Blüte', 'Glut', 'Ernte', 'Nebel', 'Frost', 'Eis', 'Tau', 'Wind', 'Laub', 'Regen', 'Stille'][i] ?? m.name })), eras: [{ id: 'e', label: 'NZ', offset: 0 }] };
const DAY = MINUTES_PER_DAY;
const YEAR = 360 * DAY;
const G = FALLBACK_CALENDAR;
const g = (year: number, month: number, day: number) => timeAtDate(G, { year, month, day }) ?? NaN;

describe('Lineal in zwei Stufen', () => {
  it('zeigt weit draußen runde Jahre oben und nur Linien unten', () => {
    const r = rulerTiers(cal, { from: 0, to: 1000 * YEAR }, 1200);
    expect(r.scale).toBe('centuries');
    expect(r.lowerLabelled).toBe(false);
    expect(r.upper.map((t) => t.label).slice(0, 3)).toEqual(['0 NZ', '100 NZ', '200 NZ']);
    expect(r.lower.length).toBeGreaterThan(r.upper.length);
    expect(r.lower.every((t) => t.label === '')).toBe(true);
  });

  it('zeigt Jahre oben und Quartale oder Monate unten', () => {
    const q = rulerTiers(G, { from: g(1205, 0, 1), to: g(1208, 0, 1) }, 1200);
    expect(q.scale).toBe('months');
    expect(q.upper[0]?.label).toBe('1205');
    expect(q.lower.slice(0, 4).map((t) => t.label)).toEqual(['Jan – Apr', 'Apr – Jul', 'Jul – Okt', 'Okt – Dez']);
    const m = rulerTiers(G, { from: g(1206, 5, 1), to: g(1206, 11, 1) }, 1200);
    expect(m.lower.slice(0, 2).map((t) => t.label)).toEqual(['Juni', 'Juli']);
  });

  it('zeigt Monate oben und Tagesspannen unten; die erste obere Beschriftung liegt links vom Rand', () => {
    const r = rulerTiers(G, { from: g(1206, 9, 20), to: g(1206, 11, 31) }, 1200);
    expect(r.scale).toBe('days');
    expect(r.upper[0]?.label).toBe('Oktober 1206');
    expect(r.upper[0]?.time).toBeLessThanOrEqual(g(1206, 9, 20));
    expect(r.lower.some((t) => /^\d+ – \d+$/.test(t.label))).toBe(true);
    // Tagesspannen fangen in jedem Monat neu an.
    expect(r.lower.find((t) => t.time === g(1206, 10, 1))?.label).toMatch(/^1 – /);
  });

  it('zeigt Stunden und Minuten', () => {
    expect(rulerTiers(cal, { from: 0, to: 2 * DAY }, 1200).lower[1]?.label).toBe('03:00');
    const min = rulerTiers(cal, { from: 0, to: 120 }, 1200);
    expect(min.scale).toBe('minutes');
    expect(min.upper[0]?.label).toBe('1. Saa 1 NZ, 00:00');
  });

  it('funktioniert vor dem Jahr 1', () => {
    const r = rulerTiers(cal, { from: -500 * YEAR, to: -380 * YEAR }, 1200);
    expect(r.upper.map((t) => t.label)).toContain('\u2212480 NZ');
    expect(r.upper.every((t, i, all) => i === 0 || t.time > (all[i - 1]?.time ?? 0))).toBe(true);
  });
});

describe('Maßstab und Sprung', () => {
  it('stellt jeden Maßstab ein und erkennt ihn wieder', () => {
    const v = { from: g(1200, 0, 1), to: g(1201, 0, 1) };
    for (const s of TIMELINE_SCALES) expect(scaleOfView(G, viewForScale(G, v, s.id), 1200)).toBe(s.id);
  });

  it('zeigt nach der Wahl genau den gewählten Maßstab – auch in schmalen und breiten Flächen', () => {
    const v = { from: g(1200, 0, 1), to: g(1201, 0, 1) };
    for (const width of [480, 700, 956, 1172, 1600]) {
      for (const s of TIMELINE_SCALES) expect([width, scaleOfView(G, viewForScale(G, v, s.id, width), width)]).toEqual([width, s.id]);
    }
    // Die Mitte bleibt.
    const days = viewForScale(G, v, 'days', 956);
    expect((days.from + days.to) / 2).toBeCloseTo((v.from + v.to) / 2);
  });

  it('springt so, dass das Datum am linken Rand steht', () => {
    expect(jumpView({ from: 0, to: 100 }, 1000)).toEqual({ from: 1000, to: 1100 });
  });

  it('rastet auf die nächste Einheit', () => {
    expect(snapTime(cal, 3 * DAY + 13 * 60, { kind: 'day', n: 5 })).toBe(4 * DAY);
    expect(snapTime(cal, 3 * DAY + 11 * 60, { kind: 'day', n: 1 })).toBe(3 * DAY);
    expect(snapTime(cal, 40 * DAY, { kind: 'month', n: 3 })).toBe(30 * DAY);
    expect(snapTime(cal, -YEAR + 200 * DAY, { kind: 'year', n: 10 })).toBe(0);
    expect(snapTime(cal, 128, { kind: 'minute', n: 15 })).toBe(135);
  });

  it('verschiebt beim Ziehen um ganze Einheiten – Tag und Uhrzeit bleiben', () => {
    const start = g(1200, 2, 3) + 14 * 60 + 30;
    // Ohne waagerechte Bewegung (etwa nur in eine andere Gruppe) bleibt das Datum.
    expect(draggedStart(G, start, 0, { kind: 'year', n: 2 })).toBe(start);
    expect(draggedStart(G, start, 10 * DAY, { kind: 'year', n: 2 })).toBe(start);
    // Ein Jahr weiter ist wieder der 3. März, auch über Schaltjahre hinweg.
    expect(draggedStart(G, start, 365 * DAY, { kind: 'year', n: 1 })).toBe(g(1201, 2, 3) + 14 * 60 + 30);
    expect(draggedStart(G, start, 3 * 365 * DAY, { kind: 'year', n: 1 })).toBe(g(1203, 2, 3) + 14 * 60 + 30);
    expect(draggedStart(G, start, -2 * 30 * DAY, { kind: 'month', n: 3 })).toBe(g(1200, 0, 3) + 14 * 60 + 30);
    expect(draggedStart(G, start, 2 * DAY + 3 * 60, { kind: 'day', n: 5 })).toBe(start + 2 * DAY);
    // Am Monatsende so nah wie möglich.
    expect(shiftByUnits(G, g(1201, 0, 31), { kind: 'month', n: 1 }, 1)).toBe(g(1201, 1, 28));
    expect(shiftByUnits(cal, -YEAR + 4 * DAY, { kind: 'year', n: 1 }, -2)).toBe(-3 * YEAR + 4 * DAY);
  });
});

describe('Karten', () => {
  it('packt Ereignisse mit ihrem Text in Zeilen', () => {
    const { rows, count } = laneRows([
      { id: 'a', left: 0, right: 0, labelWidth: 200 },
      { id: 'b', left: 100, right: 300, labelWidth: 50 },
      { id: 'c', left: 250, right: 250, labelWidth: 30 },
    ]);
    expect([rows.get('a'), rows.get('b'), rows.get('c')]).toEqual([0, 1, 0]);
    expect(count).toBe(2);
    expect(laneHeight(2, 'small', false)).toBe(8 + 50 + 40 + 18);
    // Ein Balken, der links außerhalb beginnt, trägt seinen Text am Rand – dort ist kein Platz mehr frei.
    const sticky = laneRows([
      { id: 'lang', left: -900, right: 20, labelWidth: 160 },
      { id: 'b', left: 60, right: 60, labelWidth: 80 },
    ]);
    expect(sticky.rows.get('b')).toBe(1);
    // Was ganz links außerhalb liegt, belegt am Rand nichts.
    const gone = laneRows([{ id: 'weg', left: -900, right: -900, labelWidth: 160 }, { id: 'alt', left: -900, right: -20, labelWidth: 160 }, { id: 'b', left: 60, right: 60, labelWidth: 80 }]);
    expect([gone.rows.get('weg'), gone.rows.get('alt'), gone.rows.get('b'), gone.count]).toEqual([undefined, undefined, 0, 1]);
    // Was erst rechts außerhalb beginnt, belegt ebenfalls keine (leere) Zeile.
    const right = laneRows([{ id: 'a', left: 10, right: 10, labelWidth: 100 }, { id: 'fern', left: 1300, right: 1300, labelWidth: 100 }, { id: 'fern2', left: 1400, right: 2000, labelWidth: 100 }], 8, 900);
    expect([right.rows.get('a'), right.rows.get('fern'), right.rows.get('fern2'), right.count]).toEqual([0, undefined, undefined, 1]);
    expect(laneHeight(1, 'large', false)).toBe(8 + 88 + 18);
    expect(laneHeight(5, 'large', true)).toBe(30);
  });

  it('lässt den Inhalt am linken Rand kleben und blendet rechts aus', () => {
    expect(cardBox(-500, 100, 800)).toEqual({ left: -60, width: 160, stick: 60, fadeRight: false });
    // Rechts endet die Karte genau am Rand, damit das Ausblenden zu sehen ist.
    expect(cardBox(100, 5000, 800)).toEqual({ left: 100, width: 700, stick: 0, fadeRight: true });
    expect(cardBox(100, 300, 800)).toEqual({ left: 100, width: 200, stick: 0, fadeRight: false });
  });

  it('wählt die Schrift nach Farbe und Deckkraft', () => {
    expect(readableOn('#f9a8d4', 1)).toBe('dark');
    expect(readableOn('#1e3a8a', 1)).toBe('light');
    expect(readableOn('#f9a8d4', 0.5)).toBe('theme');
  });
});

describe('Liste', () => {
  it('nennt Dauer und Abstand wie LegendKeeper', () => {
    expect(durationText(G, { start: g(1205, 5, 3), end: g(1205, 5, 7) })).toBe('(4 Tage)');
    expect(durationText(G, { start: g(1201, 2, 3), end: g(1203, 10, 20) })).toBe('(2 Jahre)');
    expect(durationText(G, { start: 0, end: null })).toBe('');
    // Ab dem Ende des vorigen gezählt.
    expect(gapText(G, { start: g(1201, 2, 3), end: g(1203, 10, 20) }, { start: g(1205, 3, 1) })).toBe('1 Jahr später');
    expect(gapText(G, { start: g(1205, 3, 1), end: null }, { start: g(1205, 5, 3) })).toBe('63 Tage später');
    // Beginnt, während der vorige noch läuft.
    expect(gapText(G, { start: g(1205, 5, 3), end: g(1205, 5, 7) }, { start: g(1205, 5, 4) })).toBe('Beginnt 1 Tag später');
    expect(gapText(G, { start: 5, end: null }, { start: 5 })).toBe('Zur selben Zeit');
    expect(spanText(G, 0, 90)).toBe('1 Stunde');
  });

  it('baut die Einträge chronologisch; gleiches Datum steht nur einmal', () => {
    const items = [
      newItem('c', g(1205, 5, 20), { title: 'C', precision: 'month' }),
      newItem('a', g(1201, 2, 3), { title: 'A', end: g(1203, 10, 20) }),
      newItem('b', g(1205, 5, 3), { title: 'B', precision: 'month' }),
    ];
    expect(listEntries(G, items).map((e) => [e.item.id, e.date, e.gap])).toEqual([
      ['a', '3. März 1201', ''],
      ['b', 'Juni 1205', '1 Jahr später'],
      ['c', null, '17 Tage später'],
    ]);
  });

  it('blendet Gruppen nur in der Anzeige aus; Zeitalter bleiben', () => {
    const t = { ...EMPTY_TIMELINE, lanes: [newLane('l1'), newLane('l2')], items: [newItem('a', 0, { laneId: 'l1' }), newItem('b', 0, { laneId: 'l2' }), newItem('c', 0), newItem('z', 0, { laneId: 'l2', era: true })] };
    expect(visibleItems(t, new Set(['l1'])).map((i) => i.id)).toEqual(['b', 'z']);
    expect(visibleItems(t, new Set())).toBe(t.items);
  });

  it('erkennt gleiche Daten in der Genauigkeit', () => {
    expect(sameAtPrecision(G, g(1205, 5, 3), g(1205, 5, 20), 'month')).toBe(true);
    expect(sameAtPrecision(G, g(1205, 5, 3), g(1205, 5, 20), 'day')).toBe(false);
    expect(sameAtPrecision(G, g(1205, 0, 1), g(1205, 11, 31), 'year')).toBe(true);
  });
});

describe('Kalender', () => {
  it('legt mehrtägige Ereignisse über die Wochen und stapelt Überlappendes', () => {
    // Der erste Monat des Jahres 1 beginnt in der ersten Spalte.
    const items = [
      newItem('fest', 2 * DAY, { end: 8 * DAY, title: 'Erntefest' }),
      newItem('markt', 3 * DAY, { end: 8 * DAY, title: 'Markt' }),
      newItem('punkt', 4 * DAY, { title: 'Überfall' }),
      newItem('lang', -10 * DAY, { end: 100 * DAY, title: 'Zeitalter' }),
    ];
    const weeks = calendarMonth(cal, 1, 0, items);
    expect(weeks[0]?.days[0]).toMatchObject({ day: 1, inMonth: true });
    expect(weeks.every((w) => w.days.length === 7)).toBe(true);
    const first = weeks[0]?.segments ?? [];
    expect(first.find((s) => s.id === 'lang')).toMatchObject({ row: 0, from: 0, to: 6, continuesLeft: true, continuesRight: true });
    expect(first.find((s) => s.id === 'fest')).toMatchObject({ from: 2, to: 6, continuesRight: true });
    expect(first.find((s) => s.id === 'markt')?.row).not.toBe(first.find((s) => s.id === 'fest')?.row);
    expect(weeks[1]?.segments.find((s) => s.id === 'fest')).toMatchObject({ from: 0, to: 1, continuesLeft: true, continuesRight: false });
    expect(weeks[0]?.rows).toBe(first.reduce((n, s) => Math.max(n, s.row + 1), 0));
  });

  it('blättert über das Jahr 1 hinaus zurück', () => {
    expect(shiftCalendarMonth(cal, 1, 0, -1)).toEqual({ year: 0, month: 11 });
    expect(shiftCalendarMonth(cal, -3, 11, 2)).toEqual({ year: -2, month: 1 });
    expect(monthTitle(cal, -3, 1)).toBe('Blüte \u22123 NZ');
    expect(calendarMonth(cal, -3, 1, []).length).toBeGreaterThan(3);
  });
});

describe('Datum eintippen', () => {
  it('liest Jahr, Monat, Tag und Uhrzeit; die Genauigkeit folgt der Eingabe', () => {
    expect(parseHistoryDate(cal, '1200')).toEqual({ time: 1199 * YEAR, precision: 'year' });
    expect(parseHistoryDate(cal, '1200 NZ')).toEqual({ time: 1199 * YEAR, precision: 'year' });
    expect(parseHistoryDate(cal, '-40')).toEqual({ time: -41 * YEAR, precision: 'year' });
    expect(parseHistoryDate(cal, 'Glut 3')).toEqual({ time: 2 * YEAR + 60 * DAY, precision: 'month' });
    expect(parseHistoryDate(cal, '5. glut 3')).toEqual({ time: 2 * YEAR + 64 * DAY, precision: 'day' });
    expect(parseHistoryDate(cal, '5.3.3')).toEqual({ time: 2 * YEAR + 64 * DAY, precision: 'day' });
    expect(parseHistoryDate(cal, '5. Glut 3 NZ, 08:30')).toEqual({ time: 2 * YEAR + 64 * DAY + 510, precision: 'time' });
    expect(parseHistoryDate(cal, 'Ern 3')?.precision).toBe('month');
  });

  it('lehnt Unmögliches ab', () => {
    expect(parseHistoryDate(cal, '')).toBeNull();
    expect(parseHistoryDate(cal, '31. Glut 3')).toBeNull();
    expect(parseHistoryDate(cal, 'Sommer 3')).toBeNull();
    expect(parseHistoryDate(cal, '5. Glut 3, 25:00')).toBeNull();
  });
});

describe('Zeitalter im Kalender', () => {
  it('nennt nur die Zeitalter, die in den Monat reichen', () => {
    const items = [
      newItem('alt', 0, { end: 100 * YEAR, era: true }),
      newItem('vorbei', -50 * YEAR, { end: -10 * YEAR, era: true }),
      newItem('fest', 10 * YEAR + 5 * DAY),
      newItem('punkt', 10 * YEAR + 2 * 30 * DAY, { era: true }),
    ];
    expect(erasInMonth(cal, 11, 0, items).map((i) => i.id)).toEqual(['alt']);
    expect(erasInMonth(cal, 11, 2, items).map((i) => i.id)).toEqual(['alt', 'punkt']);
    expect(erasInMonth(cal, -20, 0, items).map((i) => i.id)).toEqual(['vorbei']);
  });
});

describe('Jahreszahlen im deutschen Satz', () => {
  it('liest, was angezeigt wird: echtes Minus und Tausenderpunkte', () => {
    expect(parseHistoryDate(cal, '\u2212480 NZ')).toEqual(parseHistoryDate(cal, '-480'));
    expect(parseHistoryDate(cal, '\u22121.000.000')).toEqual({ time: -1000001 * YEAR, precision: 'year' });
    expect(parseHistoryDate(cal, '3. Saat 12.500 NZ')).toEqual(parseHistoryDate(cal, '3. Saat 12500'));
    // „3.3.1201“ bleibt ein Datum mit Tag und Monat.
    expect(parseHistoryDate(cal, '3.3.1201')?.precision).toBe('day');
  });
});

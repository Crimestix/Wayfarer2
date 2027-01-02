import { describe, expect, it } from 'vitest';
import { formatYearAfterMonth, MINUTES_PER_DAY, newCalendar, type CalendarDef, type MoonDef } from './calendar';
import { EARTH_MOON, EMPTY_TIMELINE, FALLBACK_CALENDAR, formatHistoryDate, formatItemWhen, newItem, newLane, TIMELINE_COLORS, TIMELINE_PALETTE, timeAtDate, timelineMoons } from './timelineTab';
import {
  calendarMonth, cardBox, cardFill, contentTimes, quietMoonTone, shortMonth, cardFootprint, cardTextLeft, pictureSpace, pointWidth, rangeText, draggedStart, earthPhaseTime, initialView, luminance, moonMarksOnDay, durationText, erasInMonth, gapText, shiftByUnits, jumpView, laneHeight, laneRows, listEntries, monthTitle, visibleItems, parseHistoryDate, rulerTiers, sameAtPrecision,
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
    expect(q.upper[0]?.label).toBe('Jahr 1205');
    expect(q.lower.slice(0, 4).map((t) => t.label)).toEqual(['Jan – Apr', 'Apr – Jul', 'Jul – Okt', 'Okt – Dez']);
    const m = rulerTiers(G, { from: g(1206, 5, 1), to: g(1206, 11, 1) }, 1200);
    expect(m.lower.slice(0, 2).map((t) => t.label)).toEqual(['Juni', 'Juli']);
  });

  it('zeigt Monate oben und Tagesspannen unten; die erste obere Beschriftung liegt links vom Rand', () => {
    const r = rulerTiers(G, { from: g(1206, 9, 20), to: g(1206, 11, 31) }, 1200);
    expect(r.scale).toBe('days');
    expect(r.upper[0]?.label).toBe('Oktober im Jahr 1206');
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

  it('lässt den Text nie halb in der Farbfläche stehen', () => {
    // Kurze Karte (54px), langer Text (150): rechts daneben.
    // Kurz: Symbol und Text stehen ganz rechts neben der Fläche (8px Abstand, dann Symbol, dann Text).
    expect(cardTextLeft(cardBox(100, 154, 800), 150)).toEqual({ left: 92, iconLeft: 62, outside: true, clipped: false });
    // Sehr kurz (25px, wie „Belagerung“ an drei Tagen): auch das Symbol liegt nicht mehr halb in der Fläche.
    const tiny = cardTextLeft(cardBox(100, 125, 800), 150);
    expect(tiny.iconLeft).toBeGreaterThanOrEqual(25 + 8);
    expect(tiny.left).toBe(tiny.iconLeft + 30);
    // Ein 4px-Strich: nie links vom üblichen Platz.
    expect(cardTextLeft(cardBox(100, 100, 800), 150).left).toBeGreaterThanOrEqual(40);
    // Passt der Text hinein, bleibt er an seinem Platz.
    expect(cardTextLeft(cardBox(100, 400, 800), 150)).toEqual({ left: 40, iconLeft: 10, outside: false, clipped: false });
    // Fast breit genug: daneben, ganz lesbar – gekürzt wird nur, wenn daneben kein Platz ist.
    expect(cardTextLeft(cardBox(100, 260, 800), 150)).toEqual({ left: 198, iconLeft: 168, outside: true, clipped: false });
    // Lange Karte, noch längerer Text: daneben.
    expect(cardTextLeft(cardBox(100, 300, 800), 400)).toEqual({ left: 238, iconLeft: 208, outside: true, clipped: false });
    // Links angeschnitten: der Text klebt am Rand.
    expect(cardTextLeft(cardBox(-500, 600, 800), 100).left).toBe(100);
    // Läuft rechts aus dem Bild: gekürzt in der Fläche, nie unsichtbar daneben.
    expect(cardTextLeft(cardBox(700, 5000, 800), 150)).toEqual({ left: 40, iconLeft: 10, outside: false, clipped: true });
    // Platz in der Zeile: daneben stehender Text zählt mit, gekürzter nicht.
    expect(cardFootprint(100, 154, 800, 150)).toBe(92 + 150 + 4);
    expect(cardFootprint(100, 260, 800, 150)).toBe(198 + 150 + 4);
    expect(cardFootprint(700, 5000, 800, 150)).toBe(100);
  });

  it('hält dem Bild einer Karte Platz frei: klein vor dem Text, groß über ihm', () => {
    const small = pictureSpace('small', true);
    const large = pictureSpace('large', true);
    expect([small, large, pictureSpace('small', false)]).toEqual([{ span: 76, beside: 0 }, { span: 30, beside: 132 }, { span: 30, beside: 0 }]);
    expect(pointWidth(100)).toBe(144);
    expect(pointWidth(100, small)).toBe(190);
    // Kurzer Titel unter breitem Bild: Die Breite des Bilds zählt.
    expect(pointWidth(40, large)).toBe(146);
    expect(cardTextLeft(cardBox(100, 400, 800), 150, small.span)).toEqual({ left: 86, iconLeft: 10, outside: false, clipped: false });
    expect(cardTextLeft(cardBox(100, 154, 800), 150, small.span)).toEqual({ left: 138, iconLeft: 62, outside: true, clipped: false });
    expect(cardFootprint(100, 154, 800, 150, small)).toBe(138 + 150 + 4);
    expect(cardFootprint(100, 154, 800, 40, large)).toBe(62 + 132 + 4);
  });

  it('lässt das kleine Bild weg, wenn von der Karte nur ein schmaler Rest zu sehen ist', () => {
    // Links hinausgelaufen, 108 Punkte sichtbar: neben dem Bild bliebe kaum ein Buchstabe.
    const rest = cardBox(-500, 108, 800);
    expect(rangeText(rest, 150, 'small', true, true, 608)).toEqual({ left: 100, iconLeft: 70, outside: false, clipped: true, picture: false });
    expect(rangeText(rest, 150, 'small', false, true, 608)).toMatchObject({ left: 100, picture: false });
    expect(rangeText(cardBox(-500, 160, 800), 150, 'small', true, true, 660)).toEqual({ left: 146, iconLeft: 70, outside: false, clipped: true, picture: true });
    // Rechts hinaus: ebenso, auch in Gruppen mit wenigen Karten.
    expect(rangeText(cardBox(690, 2000, 800), 150, 'small', true, false, 1310)).toMatchObject({ left: 40, clipped: true, picture: false });
    // Steht der Text daneben oder passt er ganz, bleibt das Bild.
    expect(rangeText(rest, 150, 'small', true, false, 608)).toMatchObject({ outside: true, picture: true });
    expect(rangeText(cardBox(100, 400, 800), 150, 'small', true, true, 300)).toMatchObject({ clipped: false, picture: true });
    expect(rangeText(rest, 150, 'large', true, true, 608)).toMatchObject({ left: 100, picture: true });
  });
});

describe('Farben', () => {
  it('bietet 24 ruhige Farben ohne reines Rot und ohne Gold; die alten bleiben darin', () => {
    const all = TIMELINE_PALETTE.flat();
    expect(all).toHaveLength(24);
    expect(new Set(all).size).toBe(24);
    for (const c of TIMELINE_COLORS) expect(all).toContain(c);
    for (const c of all) {
      const [r, gr, b] = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) as [number, number, number];
      const max = Math.max(r, gr, b);
      const min = Math.min(r, gr, b);
      // gedämpft: keine kräftige Sättigung
      expect((max - min) / Math.max(1, max)).toBeLessThan(0.45);
      // kein Rot (Rot weit vor Grün und Blau) und kein Gold (Rot und Grün weit vor Blau)
      expect(r - Math.max(gr, b) < 60).toBe(true);
      expect(Math.min(r, gr) - b < 60).toBe(true);
    }
  });

  it('dunkelt Füllungen nur so weit ab, dass helle Schrift trägt – im Dunkeln wie im Hellen', () => {
    for (const color of [...TIMELINE_PALETTE.flat(), '#ffffff', '#ef4444', '#fbbf24', '#000000']) {
      for (const o of [1, 0.5, 0.25]) {
        const f = cardFill(color, o);
        // Hell: deckend, dunkel genug für Weiß
        expect(luminance(f.light)).toBeLessThanOrEqual(0.305);
        // Dunkel: durchscheinend über dem Hintergrund, zusammen dunkel genug – `shown` ist genau diese Mischung
        const bg = [22, 23, 26];
        const c = [1, 3, 5].map((k) => parseInt(f.dark.slice(k, k + 2), 16));
        const mixed = `#${c.map((v, i) => Math.round(v * o + (bg[i] as number) * (1 - o)).toString(16).padStart(2, '0')).join('')}`;
        expect(luminance(mixed)).toBeLessThanOrEqual(0.305);
        expect(Math.abs(luminance(f.shown) - luminance(mixed))).toBeLessThan(0.01);
      }
    }
    // Dunkle Farben bleiben, wie sie sind.
    expect(cardFill('#3a4f69', 0.5).dark).toBe('#3a4f69');
    expect(cardFill('#3a4f69', 1).light).toBe('#3a4f69');
    // Unlesbares wird nicht zum Fehler
    expect(cardFill('rot', 0.5).dark).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('hält helle, mittlere und dunkle Farben auch als Füllung auseinander', () => {
    for (const col of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const [hi, mid, lo] = TIMELINE_PALETTE.map((row) => cardFill(row[col] as string, 1));
      for (const k of ['shown', 'light'] as const) {
        const l = [hi, mid, lo].map((f) => luminance((f as { shown: string; light: string })[k]));
        expect(l[0] as number).toBeGreaterThan((l[1] as number) + 0.03);
        expect(l[1] as number).toBeGreaterThan((l[2] as number) + 0.02);
      }
    }
  });

  it('zeigt jede Deckkraft anders – im Hellen wird weniger Deckkraft blasser, nie tiefer', () => {
    for (const color of TIMELINE_PALETTE.flat()) {
      const shown = [1, 0.5, 0.25].map((o) => cardFill(color, o).shown);
      const light = [1, 0.5, 0.25].map((o) => cardFill(color, o).light);
      expect(new Set(shown).size).toBe(3);
      expect(new Set(light).size).toBe(3);
    }
    // Dunkle Farben: 25 % ist im Hellen heller als 100 %, nicht die schwerste Karte.
    for (const color of TIMELINE_PALETTE[2] as readonly string[]) {
      if (color === '#8a877f') continue;
      expect(luminance(cardFill(color, 0.25).light)).toBeGreaterThan(luminance(cardFill(color, 0.5).light));
      expect(luminance(cardFill(color, 0.5).light)).toBeGreaterThan(luminance(cardFill(color, 1).light));
    }
  });
});

describe('Mondphasen im Kalender', () => {
  const dayOf = (year: number, month: number, day: number) => Math.floor(g(year, month, day) / DAY);
  const phaseOn = (year: number, month: number, day: number) => moonMarksOnDay([EARTH_MOON], dayOf(year, month, day)).map((m) => m.phase);

  it('rechnet ohne Kalender der Welt den echten Mond', () => {
    expect(timelineMoons(null)).toEqual([EARTH_MOON]);
    // Vollmond 25. Januar 2024, Neumond 11. Januar 2024, Vollmond 24. Juni 2021 – Tageszeichen wie in LegendKeeper.
    expect(phaseOn(2024, 0, 25)).toEqual([4]);
    expect(phaseOn(2024, 0, 11)).toEqual([0]);
    expect(phaseOn(2021, 5, 24)).toEqual([4]);
    // Auf Minuten genau: Vollmond am 25. Januar 2024 um 17:54 Uhr (Weltzeit), erstes Viertel am 18. Januar um 3:53 Uhr.
    const k = Math.round((g(2024, 0, 25) / DAY + 1721425.5 - 2451550.09766) / 29.530588861 * 2) / 2;
    expect(Math.abs(earthPhaseTime(k) - (g(2024, 0, 25) + 17 * 60 + 54))).toBeLessThan(10);
    expect(Math.abs(earthPhaseTime(k - 0.25) - (g(2024, 0, 18) + 3 * 60 + 53))).toBeLessThan(10);
    // Nicht an jedem Tag ein Zeichen, aber jeder der acht Abschnitte einmal im Umlauf.
    let marks = 0;
    const seen = new Set<number>();
    for (let d = 0; d < 30; d++) {
      const m = moonMarksOnDay([EARTH_MOON], dayOf(2024, 0, 1) + d);
      marks += m.length;
      for (const x of m) seen.add(x.phase);
    }
    expect(marks).toBeGreaterThanOrEqual(8);
    expect(marks).toBeLessThanOrEqual(9);
    expect(seen.size).toBe(8);
  });

  it('nimmt die Monde des Weltkalenders und erfindet keinen', () => {
    expect(timelineMoons(cal)).toEqual([]);
    const moon: MoonDef = { id: 'm', name: 'Silbermond', period: 8 * DAY, anchor: 0, color: '#ccc' };
    expect(timelineMoons({ ...cal, moons: [moon] })).toEqual([moon]);
    // Umlauf 8 Tage: jeden Tag ein neuer Abschnitt, Tag 0 Neumond, Tag 4 Vollmond.
    expect(moonMarksOnDay([moon], 0).map((m) => m.phase)).toEqual([0]);
    expect(moonMarksOnDay([moon], 4).map((m) => m.phase)).toEqual([4]);
    expect(moonMarksOnDay([], 4)).toEqual([]);
  });

  it('zeigt einen Mond in seiner eigenen Farbe – nur nie in Rot oder Gold', () => {
    expect(quietMoonTone('#8fa8c8')).toBe('#8fa8c8');
    expect(quietMoonTone('#d8d2c4')).toBe('#d8d2c4');
    expect(quietMoonTone('#9cc7c1')).toBe('#9cc7c1');
    expect(quietMoonTone('#c9a24a')).toBeNull();
    expect(quietMoonTone('#d4af37')).toBeNull();
    expect(quietMoonTone('#c0392b')).toBeNull();
    expect(quietMoonTone('#ef4444')).toBeNull();
    expect(quietMoonTone('')).toBeNull();
  });
});

describe('Datum ohne Verwechslung', () => {
  it('zeigt das Jahr mit Kürzel der Zeitrechnung oder mit „Jahr“ – in jeder Genauigkeit', () => {
    const t = g(1, 1, 3) + 8 * 60 + 5;
    expect(formatHistoryDate(G, t, 'year')).toBe('Jahr 1');
    expect(formatHistoryDate(G, t, 'month')).toBe('Februar im Jahr 1');
    expect(formatHistoryDate(G, t, 'day')).toBe('3. Februar 1');
    expect(formatHistoryDate(G, t, 'time')).toBe('3. Februar 1, 08:05');
    expect(formatItemWhen(G, { start: t, end: g(3, 4, 1), precision: 'month' })).toBe('Februar im Jahr 1 → Mai im Jahr 3');
    expect(formatHistoryDate(cal, 0, 'month')).toBe('Saat 1 NZ');
    expect(monthTitle(G, 1205, 5)).toBe('Juni im Jahr 1205');
    expect(formatHistoryDate(G, g(-340, 0, 1), 'year')).toBe('Jahr \u2212340');
  });

  it('schreibt einen Tag wie Weltkalender und Uhr, einen Monat ohne Tag mit „im Jahr“ wie die Überschrift des Weltkalenders', () => {
    const plain = newCalendar();
    expect(formatHistoryDate(plain, timeAtDate(plain, { year: 1205, month: 1, day: 8 }) ?? NaN, 'day')).toBe('8. Monat 2 1205');
    expect(formatHistoryDate(plain, timeAtDate(plain, { year: 1205, month: 1, day: 8 }) ?? NaN, 'month')).toBe(`Monat 2 ${formatYearAfterMonth(plain, 1205)}`);
    expect(formatYearAfterMonth(plain, 1)).toBe('im Jahr 1');
    expect(formatYearAfterMonth(cal, 1)).toBe('1 NZ');
    // Mit Kürzel bleibt alles wie gehabt.
    expect(formatHistoryDate(cal, 0, 'day')).toBe('1. Saat 1 NZ');
  });

  it('kürzt Monatsnamen, ohne dass zwei Monate gleich heißen', () => {
    const names = newCalendar().months.map((m) => m.name);
    expect(shortMonth('Januar')).toBe('Jan');
    expect(shortMonth('Monat 9', names)).toBe('Mon 9');
    expect(new Set(names.map((n) => shortMonth(n, names))).size).toBe(12);
    expect(shortMonth('Tauwind', ['Tauwind', 'Taunacht'])).toBe('Tauwind');
    expect(shortMonth('Juni', ['Juni', 'Juli'])).toBe('Jun');
    // Im Lineal eines neuen Weltkalenders: „Mon 1 – Mon 3“ statt „Mon – Mon“.
    const plain = newCalendar();
    const r = rulerTiers(plain, { from: 0, to: 3 * 360 * DAY }, 1200);
    expect(r.scale).toBe('months');
    const lower = r.lower.map((t) => t.label).filter((l) => l.includes('–'));
    for (const l of lower) expect(l).toMatch(/^Mon \d+ – Mon \d+$/);
  });

  it('liest zurück, was es anzeigt', () => {
    const t = g(1205, 1, 3);
    for (const p of ['year', 'month', 'day', 'time'] as const) {
      const shown = formatHistoryDate(G, t, p);
      expect(parseHistoryDate(G, shown)).toEqual({ time: p === 'year' ? g(1205, 0, 1) : p === 'month' ? g(1205, 1, 1) : t, precision: p });
    }
    expect(parseHistoryDate(G, 'Jahr \u2212340')?.time).toBe(g(-340, 0, 1));
  });

  it('beschriftet auch das Lineal eindeutig', () => {
    const r = rulerTiers(G, { from: g(1205, 0, 1), to: g(1205, 2, 1) }, 1200);
    expect(r.upper[0]?.label).toMatch(/im Jahr 1205$/);
  });
});

describe('Erster Ausschnitt', () => {
  it('beginnt beim ersten Ereignis, sonst beim Heute der Welt, sonst am Beginn des Jahres 1', () => {
    const a = g(1205, 3, 30);
    const v = initialView(G, [a, g(1206, 0, 1)], null);
    expect(v.from).toBeLessThanOrEqual(a);
    expect(v.to).toBeGreaterThan(g(1206, 0, 1));
    const now = g(812, 6, 14) + 600;
    expect(initialView(G, [], now).from).toBe(g(812, 6, 1));
    expect(initialView(G, [], null).from).toBe(0);
    expect(formatHistoryDate(G, initialView(G, [], null).from, 'month')).toBe('Januar im Jahr 1');
    expect(initialView(G, [], null).to).toBeGreaterThan(g(1, 11, 1));
  });

  it('passt ein einzelnes Jahres-Ereignis auf sein Jahr ein, nicht auf einen Tag', () => {
    const year = newItem('y', g(-50, 0, 1), { precision: 'year' });
    const times = contentTimes(G, [year]);
    expect(times).toEqual([g(-50, 0, 1), g(-49, 0, 1)]);
    const v = initialView(G, times, null);
    expect(['years', 'months']).toContain(scaleOfView(G, v, 1200));
    // Ein Monat belegt seinen Monat, ein Zeitpunkt mit Uhrzeit nur sich selbst.
    expect(contentTimes(G, [newItem('m', g(1201, 2, 1), { precision: 'month' })])).toEqual([g(1201, 2, 1), g(1201, 3, 1)]);
    const t = g(1201, 2, 4) + 600;
    expect(contentTimes(G, [newItem('t', t, { precision: 'time' })])).toEqual([t, t]);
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
      ['b', 'Juni im Jahr 1205', '1 Jahr später'],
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

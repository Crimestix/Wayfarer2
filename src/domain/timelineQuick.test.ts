import { describe, expect, it } from 'vitest';
import { at, CAL, MONTHS, timelinePages } from './__fixtures__/timelineWorld';
import { newCalendar } from './calendar';
import { newEvent } from './events';
import { newPage } from './pages';
import { addQuickLine, derivedEventItems, derivedItems, derivedOffer, derivedPageItems, derivedSource, isDerivedId, keepDerived, pageWhen, parseWhen, readQuickLine, readQuickLines, replaceTitle, sameCard, suggestPages, timelineTabs, withPage } from './timelineQuick';
import { msLimit } from './testLimit';
import { EMPTY_TIMELINE, formatItemWhen, newItem, timeAtDate } from './timelineTab';
import type { Page } from './types';

const line = (text: string, pages: readonly Page[] = []) => readQuickLine(CAL, text, pages, at(900));
const short = (text: string) => {
  const l = line(text);
  return [l.when?.start, l.when?.end, l.when?.precision, l.title, l.problem];
};
const withFields = (id: string, title: string, fields: Record<string, string>, patch: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId: null, order: 0, now: 1, title }), blocks: [{ id: 'b', kind: 'fields', rows: Object.entries(fields).map(([name, value], i) => ({ id: `r${i}`, name, value })) }], ...patch,
});

describe('Zeile „Jahr Titel“', () => {
  it.each([
    ['1204 Fall der Nordfeste', [at(1204), null, 'year', 'Fall der Nordfeste', null]],
    ['−340 bis −200 Zeitalter der Glut', [at(-340), at(-200), 'year', 'Zeitalter der Glut', null]],
    ['-340 – -200: Zeitalter', [at(-340), at(-200), 'year', 'Zeitalter', null]],
    ['1204-1210 Krieg', [at(1204), at(1210), 'year', 'Krieg', null]],
    ['1204 - Krieg', [at(1204), null, 'year', 'Krieg', null]],
    ['1204 - 3 Türme brennen', [at(1204), null, 'year', '3 Türme brennen', null]],
    ['- 1204 NZ: Listenpunkt', [at(1204), null, 'year', 'Listenpunkt', null]],
    ['um 1204 Gerücht', [at(1204), null, 'year', 'Gerücht', null]],
    ['Jahr 12 Anfang', [at(12), null, 'year', 'Anfang', null]],
    ['−1.000.000 Urzeit', [at(-1000000), null, 'year', 'Urzeit', null]],
    ['Laub 12 Ernte', [at(12, 10), null, 'month', 'Ernte', null]],
    ['3. Laub 12 NZ Fest', [at(12, 10, 3), null, 'day', 'Fest', null]],
    ['3.10.12 Fest', [at(12, 10, 3), null, 'day', 'Fest', null]],
    ['3. bis 5. Laub 12 Fest', [at(12, 10, 3), at(12, 10, 5), 'day', 'Fest', null]],
    ['3. Saat bis 5. Laub 12 Fest', [at(12, 1, 3), at(12, 10, 5), 'day', 'Fest', null]],
    ['3. Laub 12 bis 14 Belagerung', [at(12, 10, 3), at(14), 'year', 'Belagerung', null]],
    ['880 bis heute Frieden', [at(880), at(900), 'year', 'Frieden', null]],
    ['1204', [at(1204), null, 'year', '', 'Der Titel fehlt.']],
    ['31. Laub 12 Fest', [undefined, undefined, undefined, '31. Laub 12 Fest', 'Das Datum „31. Laub 12“ gibt es nicht.']],
    ['1210 bis 1204 Krieg', [undefined, undefined, undefined, '1210 bis 1204 Krieg', 'Das Ende liegt vor dem Beginn.']],
    ['Nur ein Titel', [undefined, undefined, undefined, 'Nur ein Titel', 'Das Jahr fehlt, z. B. „1204 Titel“.']],
  ])('%s', (text, want) => expect(short(text)).toEqual(want));

  it('kommt mit Monatsnamen aus mehreren Wörtern und Zahlen zurecht', () => {
    const cal = newCalendar();
    expect(readQuickLine(cal, '3. Monat 9 1204 Fest', []).when?.start).toBe(timeAtDate(cal, { year: 1204, month: 8, day: 3 }));
    expect(MONTHS).toHaveLength(12);
  });

  it('verbindet mit vorhandenen Seiten; steht das Datum dort, reicht der Titel', () => {
    const pages = [...timelinePages(), withFields('burg', 'Nordburg', { Gegründet: '812' }), withFields('zahl', '1204 Tage', {})];
    expect(line('12 die stadt am KAI', pages).pages.map((p) => p.id)).toEqual(['hafen']);
    expect(line('12 Monolith', pages).pages).toHaveLength(2);
    expect(line('Nordburg', pages)).toMatchObject({ fromPage: true, when: { start: at(812), precision: 'year' }, problem: null });
    expect(line('Hafenstadt', pages).problem).toContain('Das Jahr fehlt');
    expect(line('1204 Tage', pages).pages.map((p) => p.id)).toEqual(['zahl']);
    const t = addQuickLine(EMPTY_TIMELINE, 'x', line('12 Hafenstadt', pages));
    expect(t.items).toMatchObject([{ id: 'x', title: 'Hafenstadt', pageId: 'hafen', start: at(12), precision: 'year' }]);
    expect(addQuickLine(t, 'y', line('ohne Datum'))).toBe(t);
  });

  it('liest mehrere Zeilen', () => {
    expect(readQuickLines(CAL, '12 A\r\n\n-3 B\nC', []).map((l) => [l.title, l.problem === null])).toEqual([['A', true], ['B', true], ['C', false]]);
  });
});

describe('Vorschläge und Wahl einer Seite', () => {
  const pages = [withFields('a', 'Die Nordburg', { Gegründet: '812' }), withFields('b', 'Nordburg', {}), withFields('c', 'Alte Nordburg', {}), withFields('d', 'Burgnord', {}, { aliases: ['Nordwacht'] }), withFields('e', 'Nordstern', {}, { area: 'spells' }), withFields('v', 'Nordtor', {}, { isTemplate: true })];
  const ids = (q: string) => suggestPages(pages, q).map((p) => p.id);

  it('ordnet: gleicher Name, Anfang, Regelwerk danach, Wortanfang; ohne Vorlagen', () => {
    expect(ids('nordburg')).toEqual(['b', 'a', 'c']);
    expect(ids('Nord')).toEqual(['d', 'b', 'e', 'a', 'c']);
    expect(ids('n')).toEqual([]);
  });

  it('nimmt Titel und notfalls das Datum der gewählten Seite', () => {
    const page = pages[0] as Page;
    expect(replaceTitle(line('−340  bis −200  nordb'), 'Die Nordburg')).toBe('−340 bis −200 Die Nordburg');
    expect(replaceTitle(line('1204'), 'X')).toBe('1204 X');
    expect(replaceTitle(line('nordb'), 'Die Nordburg')).toBe('Die Nordburg');
    expect(withPage(CAL, line('nordb'), page)).toMatchObject({ title: 'Die Nordburg', fromPage: true, when: { start: at(812) }, problem: null });
    expect(withPage(CAL, line('900 nordb'), page)).toMatchObject({ fromPage: false, when: { start: at(900) }, pages: [{ id: 'a' }] });
    expect(withPage(CAL, line('900 Nordburg', pages), null)).toMatchObject({ title: 'Nordburg', pages: [], problem: null });
    expect(withPage(CAL, line('Die Nordburg', pages), null).problem).toContain('Das Jahr fehlt');
  });

  it('erkennt, was schon dasteht', () => {
    const t = { ...EMPTY_TIMELINE, items: [newItem('x', at(900), { title: 'Fest', pageId: null }), newItem('y', at(5), { pageId: 'b' })] };
    expect(sameCard(t, line('900 fest'))?.id).toBe('x');
    expect(sameCard(t, line('901 fest'))).toBeUndefined();
    expect(sameCard(t, line('12 Nordburg', pages))?.id).toBe('y');
  });

  it('liest die eigene Anzeige eines Zeitraums wieder ein', () => {
    for (const w of ['1204', '−340 bis −200', 'Laub 12', '3. Laub 12 bis 5. Laub 12']) {
      const when = parseWhen(CAL, w);
      expect(when && parseWhen(CAL, formatItemWhen(CAL, when))).toEqual(when);
    }
  });

  it('liest 1000 Zeilen gegen 5000 Seiten flott', () => {
    const many = Array.from({ length: 5000 }, (_, i) => newPage({ id: `p${i}`, parentId: null, order: i, now: 1, title: `Seite ${i}` }));
    const start = performance.now();
    expect(readQuickLines(CAL, Array.from({ length: 1000 }, (_, i) => `${i} Seite ${i}`).join('\n'), many).every((l) => l.pages.length === 1)).toBe(true);
    expect(performance.now() - start).toBeLessThan(msLimit(600));
  });
});

describe('Seiten und Ereignisse mit Datum', () => {
  it('liest Werte nur, wenn sie ganz ein Datum sind', () => {
    expect(parseWhen(CAL, '−340 bis −200 NZ')).toEqual({ start: at(-340), end: at(-200), precision: 'year' });
    expect(parseWhen(CAL, 'um 12 NZ (geschätzt)')?.start).toBe(at(12));
    for (const v of ['3 Stunden', 'unbekannt', '12 Männer', '', '5–3 Tage']) expect(parseWhen(CAL, v)).toBeNull();
  });

  it.each([
    [{ Zeitraum: '12 bis 20' }, at(12), at(20), 'Zeitraum'],
    [{ 'Datum:': '3. Laub 12' }, at(12, 10, 3), null, 'Datum:'],
    [{ Geboren: '12', Gestorben: '60' }, at(12), at(60), 'Geboren – Gestorben'],
    [{ Beginn: '12', Ende: 'offen' }, at(12), null, 'Beginn'],
    [{ Gestorben: '60' }, at(60), null, 'Gestorben'],
    [{ Gegründet: '5', Jahr: '9' }, at(9), null, 'Jahr'],
  ])('findet das Datum in %o', (fields, start, end, field) => {
    expect(pageWhen(CAL, withFields('p', 'P', fields as Record<string, string>))).toMatchObject({ when: { start, end }, field });
  });

  it('leitet Karten ab, aber nie doppelt', () => {
    const pages = [withFields('a', 'A', { Jahr: '12' }), withFields('b', 'B', { Jahr: '13' }), withFields('c', 'C', { Ort: '13' }), withFields('weg', 'W', { Jahr: '1' }, { deletedAt: 3 }), withFields('v', 'V', { Jahr: '1' }, { isTemplate: true }), withFields('home', 'H', { Jahr: '1' })];
    const t = { ...EMPTY_TIMELINE, items: [newItem('k', 0, { pageId: 'b' }), newItem('f', at(600, 2, 2), { title: 'Fest' })] };
    const derived = derivedPageItems(CAL, pages, t, { homeId: 'home' });
    expect(derived.map((d) => [d.item.id, d.item.start, d.from])).toEqual([['seite:a', at(12), { kind: 'page', pageId: 'a', field: 'Jahr' }]]);
    const day = (y: number, m = 1, x = 1) => at(y, m, x) / 1440;
    const events = [newEvent('1', day(600, 2, 2), { title: 'Fest' }), newEvent('2', day(601), { title: 'Markt', days: 3, repeat: 'year' }), newEvent('3', day(602), { pageId: 'b' }), newEvent('4', day(603), { title: 'A-Tag', pageId: 'a', minute: 60 })];
    const titleOf = (id: string) => pages.find((p) => p.id === id)?.title ?? null;
    expect(derivedEventItems(events, t, titleOf).map((d) => [d.item.id, d.item.start, d.item.end, d.from.kind === 'event' && d.from.repeats])).toEqual([
      ['kalender:2', at(601), at(601, 1, 3), true], ['kalender:4', at(603) + 60, null, false],
    ]);
    expect(derivedItems(CAL, { pages, events, homeId: 'home', titleOf }, t).map((d) => d.item.id)).toEqual(['seite:a', 'kalender:2']);
    expect(derivedOffer(derivedItems(CAL, { pages, events, homeId: 'home', titleOf }, t))).toBe('1 Seite und 1 Ereignis des Kalenders haben ein Datum');
    expect([derivedOffer([]), derivedOffer(derived)]).toEqual(['', '1 Seite hat ein Datum']);
    expect(derivedSource(derived[0] as (typeof derived)[number])).toBe('Aus dem Feld „Jahr“ der Seite');
    expect([isDerivedId('seite:a'), isDerivedId('kalender:2'), isDerivedId('a')]).toEqual([true, true, false]);
    const kept = keepDerived(t, derived[0] as (typeof derived)[number], 'fest');
    expect(kept.items[2]).toMatchObject({ id: 'fest', title: 'A', pageId: 'a' });
    expect(derivedPageItems(CAL, pages, kept, { homeId: 'home' })).toEqual([]);
  });
});

it('nennt alle Zeitleisten, die größte zuerst', () => {
  expect(timelineTabs(timelinePages()).map((t) => [t.page.id, t.tabId, t.name])).toEqual([['home', 'tab', 'Zeitleiste']]);
});

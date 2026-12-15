import { describe, expect, it } from 'vitest';
import { dropDerived, formatNumber, formulaResults, parseFormula, shownValue } from './formula';
import type { StatField, Stats } from './stats';

const num = (id: string, name: string, extra: Partial<StatField> = {}): StatField => ({ id, name, type: 'number', ...extra });
const calc = (id: string, name: string, expr: string, extra: Partial<StatField> = {}): StatField => ({ id, name, type: 'formula', expr, ...extra });
const stats = (values: Stats['values']): Stats => ({ title: '', def: null, fields: [], values });

/** Ergebnis einer einzelnen Rechnung über die Felder `fields` mit den Werten `values`. */
function run(expr: string, fields: StatField[] = [], values: Stats['values'] = {}) {
  const all = [...fields, calc('x', 'Ergebnis', expr)];
  return formulaResults(stats(values), all)['x'];
}

describe('Rechnung lesen', () => {
  it('rechnet Punkt vor Strich, Klammern und Vorzeichen', () => {
    expect(run('1 + 2 * 3')).toEqual({ value: 7 });
    expect(run('(1 + 2) * 3')).toEqual({ value: 9 });
    expect(run('-3 + 1')).toEqual({ value: -2 });
    expect(run('--3')).toEqual({ value: 3 });
    expect(run('10 - 4 - 3')).toEqual({ value: 3 });
    expect(run('12 / 4 / 3')).toEqual({ value: 1 });
    expect(run('1,5 * 2')).toEqual({ value: 3 });
    expect(run('1.5 * 2')).toEqual({ value: 3 });
    expect(run('7 − 2 × 3')).toEqual({ value: 1 });
  });

  it('kennt abrunden, aufrunden, min und max (Groß/klein egal)', () => {
    expect(run('abrunden(7 / 2)')).toEqual({ value: 3 });
    expect(run('abrunden(-1 / 2)')).toEqual({ value: -1 });
    expect(run('Aufrunden(9 / 4) + 1')).toEqual({ value: 4 });
    expect(run('min(4, 2, 9)')).toEqual({ value: 2 });
    expect(run('max(4; 2; 9)')).toEqual({ value: 9 });
    expect(run('min(1, 5)')).toEqual({ value: 1 });
    // Ohne Leerzeichen trennt „,“ in einer Funktion ebenso – nie still „1,5“.
    expect(run('min(1,5)')).toEqual({ value: 1 });
    expect(run('max(3,2)')).toEqual({ value: 3 });
    expect(run('max(0,5; 2)')).toEqual({ value: 2 });
    expect(run('max(0,5; 0,25)')).toEqual({ value: 0.5 });
    expect(run('max(1.5,1)')).toEqual({ value: 1.5 });
    expect(run('max(2, (1,5 + 1))')).toEqual({ value: 2.5 });
    expect(run('1,5 * 2')).toEqual({ value: 3 });
    // Kleine Rechenfehler kippen beim Runden nicht über die Grenze.
    expect(run('aufrunden((0,1 + 0,2) * 10)')).toEqual({ value: 3 });
  });

  it('gibt bei Fehlern nur einen Hinweis, nie eine Ausnahme', () => {
    expect(parseFormula('')).toEqual({ hint: 'Rechnung: noch leer' });
    expect(parseFormula('(1 + 2')).toEqual({ hint: 'Rechnung: „)“ fehlt' });
    expect(parseFormula('1 +')).toEqual({ hint: 'Rechnung: Wert fehlt am Ende' });
    expect(parseFormula('1 2')).toEqual({ hint: 'Rechnung: unerwartetes „2“' });
    expect(parseFormula('[Stä')).toEqual({ hint: 'Rechnung: „[“ ohne „]“' });
    expect(parseFormula('2 % 3')).toEqual({ hint: 'Rechnung: unerwartetes Zeichen „%“' });
    expect(parseFormula('abrunden(1, 2)')).toEqual({ hint: 'Rechnung: abrunden braucht genau einen Wert' });
    expect(parseFormula('max()')).toEqual({ hint: 'Rechnung: max braucht mindestens einen Wert' });
    expect(parseFormula('max + 1')).toEqual({ hint: 'Rechnung: „max“ braucht Klammern, z. B. max(…)' });
    expect(run('4 / (2 - 2)')).toEqual({ hint: 'Rechnung: Teilen durch 0' });
  });
});

describe('Felder in der Rechnung', () => {
  const sta = num('s', 'Stä');
  it('liest Felder als Wort oder in eckigen Klammern, mit Umlauten, Groß/klein egal', () => {
    expect(run('abrunden((Stä - 10) / 2)', [sta], { s: 15 })).toEqual({ value: 2 });
    expect(run('abrunden((stae - 10) / 2)', [sta], { s: 8 })).toEqual({ hint: 'Rechnung: unbekanntes Feld „stae“' });
    expect(run('abrunden((STÄ - 10) / 2)', [sta], { s: 8 })).toEqual({ value: -1 });
    expect(run('[Stä-RW geübt] * 2', [num('g', 'Stä-RW geübt')], { g: 1 })).toEqual({ value: 2 });
    expect(run('[ Ü B ] + 1', [num('u', 'Ü B')], { u: 2 })).toEqual({ value: 3 });
  });

  it('nimmt die Vorgabe, das Höchste eines Vorrats und Text, der eine Zahl ist', () => {
    expect(run('Stä + 1', [num('s', 'Stä', { dflt: 10 })])).toEqual({ value: 11 });
    expect(run('TP * 2', [{ id: 't', name: 'TP', type: 'pool' }], { t: { cur: 3, max: 20 } })).toEqual({ value: 40 });
    expect(run('Notiz + 1', [{ id: 'n', name: 'Notiz', type: 'text' }], { n: ' 4 ' })).toEqual({ value: 5 });
    expect(run('Notiz + 1', [{ id: 'n', name: 'Notiz', type: 'text' }], { n: 'viel' })).toEqual({ hint: 'Rechnung: „Notiz“ ist keine Zahl' });
    expect(run('Stä + 1', [sta])).toEqual({ hint: 'Rechnung: „Stä“ ist leer' });
    expect(run('STA + 1', [sta], { s: 3 })).toEqual({ value: 4 });
    expect(run('STR + 1', [sta], { s: 3 })).toEqual({ hint: 'Rechnung: unbekanntes Feld „STR“' });
  });

  it('rechnet mit anderen Rechnungen und erkennt Kreise', () => {
    const fields = [num('lvl', 'Stufe'), calc('ub', 'ÜB', 'aufrunden(Stufe / 4) + 1'), num('mod', 'Stä-Mod'), num('g', 'Stä-RW geübt'), calc('rw', 'Stä-RW', '[Stä-Mod] + ÜB * [Stä-RW geübt]', { sign: true })];
    const r = formulaResults(stats({ lvl: 5, mod: 3, g: 1 }), fields);
    expect(r).toEqual({ ub: { value: 3 }, rw: { value: 6 } });
    const loop = formulaResults(stats({}), [calc('a', 'A', 'B + 1'), calc('b', 'B', 'A + 1'), calc('c', 'C', 'C')]);
    expect(loop['a']).toEqual({ hint: 'Rechnung: Kreis über „A“' });
    expect(loop['c']).toEqual({ hint: 'Rechnung: Kreis über „C“' });
    expect(formulaResults(stats({}), [{ id: 'e', name: 'Leer', type: 'formula' }])['e']).toEqual({ hint: 'Rechnung: noch leer' });
  });

  it('Funktionsnamen gehen vor Feldnamen – in eckigen Klammern ist es das Feld', () => {
    expect(run('[Max] + 1', [num('m', 'Max')], { m: 4 })).toEqual({ value: 5 });
    expect(run('max(Max, 9)', [num('m', 'Max')], { m: 4 })).toEqual({ hint: 'Rechnung: „Max“ braucht Klammern, z. B. max(…)' });
  });
});

describe('Anzeige', () => {
  it('zeigt Vorzeichen und Komma', () => {
    expect(formatNumber(2, true)).toBe('+2');
    expect(formatNumber(-1, true)).toBe('−1');
    expect(formatNumber(0, true)).toBe('+0');
    expect(formatNumber(-0, true)).toBe('+0');
    expect(formatNumber(1 / 3)).toBe('0,33');
    expect(formatNumber(-2.5)).toBe('-2,5');
  });

  it('shownValue: Ergebnis, Hinweis und Zahl mit Vorzeichen', () => {
    const f = calc('m', 'Mod', 'x', { sign: true });
    expect(shownValue(f, undefined, { value: -1 })).toEqual({ text: '−1' });
    expect(shownValue(f, undefined, { hint: 'Rechnung: Kreis über „A“' })).toEqual({ text: '', hint: 'Rechnung: Kreis über „A“' });
    expect(shownValue(num('i', 'Initiative', { sign: true }), 3)).toEqual({ text: '+3' });
    expect(shownValue(num('i', 'Initiative', { sign: true }), 'viel')).toEqual({ text: 'viel' });
    expect(shownValue(num('i', 'RK'), 14)).toEqual({ text: '14' });
  });
});

describe('resultHint', () => {
  it('nennt nur Hinweise', async () => {
    const { resultHint } = await import('./formula');
    expect(resultHint({ value: 1 })).toBeUndefined();
    expect(resultHint({ hint: 'Rechnung: noch leer' })).toBe('Rechnung: noch leer');
    expect(resultHint(undefined)).toBeUndefined();
  });
});

describe('Vorgabe als Rechnung (auto)', () => {
  // Erfundene Werte: „Kraft“ mit Mod und einem Rettungswurf, der ohne eigenen Wert dem Mod folgt.
  const kraft = num('k', 'Kraft');
  const mod = calc('m', 'Kraft-Mod', 'abrunden((Kraft - 10) / 2)', { sign: true });
  const rw = num('rw', 'Kraft-RW', { sign: true, auto: '[Kraft-Mod]' });
  const wert = num('w', 'Wert', { auto: '10 + [Kraft-RW]' });
  const fields = [kraft, mod, rw, wert];

  it('zeigt ohne eigenen Wert das Ergebnis – auch weiter verwendet – und ein eigener Wert geht vor', () => {
    const r = formulaResults(stats({ k: 21 }), fields);
    expect(r['rw']).toEqual({ value: 5 });
    expect(r['w']).toEqual({ value: 15 });
    expect(shownValue(rw, undefined, r['rw']).text).toBe('+5');
    const geübt = formulaResults(stats({ k: 21, rw: 9 }), fields);
    expect(geübt['rw']).toBeUndefined();
    expect(geübt['w']).toEqual({ value: 19 });
    // Attribut steigt: der Rettungswurf folgt.
    expect(formulaResults(stats({ k: 23 }), fields)['rw']).toEqual({ value: 6 });
    // Feste Vorgabe geht vor der Rechnung.
    expect(formulaResults(stats({ k: 21 }), [kraft, mod, { ...rw, dflt: 2 }])['rw']).toBeUndefined();
    // Ohne Grundlage nur ein Hinweis.
    expect(formulaResults(stats({}), fields)['rw']).toMatchObject({ hint: expect.stringContaining('Kraft') });
  });

  it('lässt übernommene Werte weg, die genau ihrer Rechnung entsprechen – sonst bleibt alles', () => {
    const s = { ...stats({ k: 21, rw: 5, w: 15 }), fields };
    const d = dropDerived(s, fields);
    expect(d.values).toEqual({ k: 21 });
    expect(formulaResults(d, fields)['w']).toEqual({ value: 15 });
    const geübt = { ...stats({ k: 21, rw: 9, w: 19 }), fields };
    expect(dropDerived(geübt, fields).values).toEqual({ k: 21, rw: 9 });
    const none = { ...stats({ k: 21, rw: 8 }), fields };
    expect(dropDerived(none, fields)).toBe(none);
  });

  it('liest einen Bruch wie „1/8“ als Zahl', () => {
    const hg = { id: 'hg', name: 'HG', type: 'text' as const };
    expect(run('max(2, aufrunden(HG / 4) + 1)', [hg], { hg: '1/8' })).toEqual({ value: 2 });
    expect(run('max(2, aufrunden(HG / 4) + 1)', [hg], { hg: '10' })).toEqual({ value: 4 });
    expect(run('max(2, aufrunden(HG / 4) + 1)', [hg], { hg: '17' })).toEqual({ value: 6 });
  });
});

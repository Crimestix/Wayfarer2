import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import {
  addField, bindTo, boundDef, defMissing, editField, emptyStats, fieldSetUsage, fieldsOf, findFieldSets, LIFE_NAME, lifeField, lifeOf, moveField, orphanValues, outOfRange,
  fieldSetDoc, followersText, newFieldFrom, parseBound, parseDefault, setLifeField, soleFieldSet, undoKeepAsSet,
  parseAdjust, poolInput, removeField, removeOrphan, reviveStats, setStatValue, toFieldSet, unbind, usualFieldSet, type FieldSet, type StatField, type Stats,
  layoutFieldIds, layoutOf, mergeFieldSetLayout, numberDefault, reviveLayout, statblockFieldSet, statblockStats, type StatLayout,

} from './stats';
import type { DocNode, Page, ShelfArea } from './types';

const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const block = (id: string, stats: Stats): DocNode => ({ type: 'wwBlock', attrs: { data: { id, kind: 'stats', stats } } });
const page = (id: string, title: string, content: DocNode, area: ShelfArea | null = null): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 0, title, area }), content });

const tp: StatField = { id: 'tp', name: 'TP', type: 'pool' };
const rk: StatField = { id: 'rk', name: 'RK', type: 'number', min: 1, max: 30 };
const notiz: StatField = { id: 'no', name: 'Notiz', type: 'text' };
const set = (fields: StatField[], title = 'Wesen'): Stats => ({ title, define: true, def: null, fields, values: {} });
const own = (fields: StatField[], values: Stats['values'] = {}): Stats => ({ title: '', def: null, fields, values });
const info = (fields: StatField[], page = 'r', key = 'w'): FieldSet => ({ ref: { page, key }, title: 'Wesen', pageTitle: 'Regeln', inRules: true, fields });

describe('Laden', () => {
  it('repariert fehlende und falsche Daten, ohne Brauchbares zu verlieren', () => {
    expect(reviveStats(null)).toEqual({ title: '', def: null, fields: [], values: {} });
    const s = reviveStats({
      title: 7,
      def: { page: 'p', key: 'k' },
      fields: [{ id: 'a', name: 'TP', type: 'pool', max: 20 }, { id: 'a', name: 'doppelt' }, { name: 'ohne Kennung' }, { id: 'b', type: 'quatsch', life: 'ja' }],
      values: { a: { cur: 3, max: 20 }, b: 'zwölf', c: 4, d: { cur: 'x' }, e: null },
      gone: { c: 'Alt', x: 3 },
    });
    expect(s.title).toBe('');
    expect(s.def).toEqual({ page: 'p', key: 'k' });
    expect(s.fields).toEqual([{ id: 'a', name: 'TP', type: 'pool', max: 20 }, { id: 'b', name: '', type: 'number' }]);
    expect(s.values).toEqual({ a: { cur: 3, max: 20 }, b: 'zwölf', c: 4 });
    expect(s.gone).toEqual({ c: 'Alt' });
    // Ein Feldsatz ist nie gebunden.
    expect(reviveStats({ define: true, def: { page: 'p', key: 'k' } })).toMatchObject({ define: true, def: null });
    expect(reviveStats({ define: 'ja' }).define).toBeUndefined();
  });
});

describe('Feldsätze', () => {
  it('legt im Regelwerk gleich einen Feldsatz an, sonst bindet er sich an den einzigen', () => {
    expect(emptyStats([], true)).toEqual({ title: '', define: true, def: null, fields: [], values: {} });
    expect(emptyStats([], false)).toEqual({ title: '', def: null, fields: [], values: {} });
    const one = info([tp, rk]);
    const s = emptyStats([one], false);
    expect(s.def).toEqual(one.ref);
    expect(s.fields).toEqual([tp, rk]);
    expect(s.fields[0]).not.toBe(tp);
    expect(emptyStats([one, info([rk], 'r2')], false).def).toBeNull();
    // Im Regelwerk wird nur der erste Werte-Block zur Feldliste; danach folgen auch dort neue der vorhandenen.
    expect(emptyStats([one], true).define).toBeUndefined();
    expect(emptyStats([one], true).def).toEqual(one.ref);
    expect(emptyStats([{ ...one, inRules: false }], true).define).toBe(true);
    // Mehrere: es zählt die einzige im Regelwerk.
    const loose = { ...info([rk], 'z', 'q'), inRules: false };
    expect(emptyStats([one, loose], false).def).toEqual(one.ref);
    expect(soleFieldSet([one, loose])).toBe(one);
    expect(soleFieldSet([one, info([rk], 'r2')])).toBeNull();
    expect(boundDef(own([]), [one, loose])).toBe(one);
  });

  it('findet nur Feldsätze außerhalb des Papierkorbs, Regelwerk zuerst, dann nach Titel', () => {
    const pages = [
      page('a', 'Zettel', doc(block('x', set([rk], 'Zauber')), block('y', own([tp])))),
      page('b', 'Regeln', doc(block('w', set([tp], 'Wesen'))), 'rules'),
      page('c', 'Regeln 2', doc(block('v', set([tp], 'Gegenstand'))), 'rules'),
      { ...page('d', 'Weg', doc(block('u', set([tp], 'Alt'))), 'rules'), deletedAt: 1 },
    ];
    const sets = findFieldSets(pages);
    expect(sets.map((s) => s.title)).toEqual(['Gegenstand', 'Wesen', 'Zauber']);
    expect(sets[1]).toMatchObject({ ref: { page: 'b', key: 'w' }, pageTitle: 'Regeln', inRules: true });
    expect(sets[2]?.inRules).toBe(false);
  });

  it('folgt der Bindung – ohne Bindung und eigene Felder dem einzigen Feldsatz', () => {
    const a = info([tp], 'r', 'a');
    const b = info([rk], 'r', 'b');
    expect(boundDef({ ...own([]), def: b.ref }, [a, b])).toBe(b);
    expect(boundDef(own([]), [a])).toBe(a);
    expect(boundDef(own([]), [a, b])).toBeNull();
    expect(boundDef(own([notiz]), [a])).toBeNull();
    expect(boundDef(set([]), [a])).toBeNull();
    const lost = { ...own([tp]), def: { page: 'weg', key: 'x' } };
    expect(boundDef(lost, [a])).toBeNull();
    expect(defMissing(lost, [a])).toBe(true);
    expect(defMissing(own([]), [a])).toBe(false);
  });

  it('zeigt die Felder des Feldsatzes, sonst den gespeicherten Stand', () => {
    const a = info([tp, rk]);
    expect(fieldsOf({ ...own([tp]), def: a.ref }, a)).toEqual([tp, rk]);
    expect(fieldsOf({ ...own([tp]), def: a.ref }, null)).toEqual([tp]);
  });

  it('zählt, wie viele Blöcke einen Feldsatz benutzen', () => {
    const ref = { page: 'b', key: 'w' };
    const pages = [
      page('b', 'Regeln', doc(block('w', set([tp]))), 'rules'),
      page('c', 'Flinkzahn', doc(block('1', { ...own([]), def: ref }), block('2', { ...own([]), def: ref }))),
      { ...page('d', 'Weg', doc(block('3', { ...own([]), def: ref }))), deletedAt: 5 },
      page('e', 'Anderes', doc(block('4', { ...own([]), def: { page: 'b', key: 'x' } }))),
    ];
    expect(fieldSetUsage(pages, ref)).toBe(2);
  });
});

describe('Werte', () => {
  it('behält Werte beim Umbenennen eines Feldes', () => {
    const s = setStatValue(own([rk]), rk, '15', null);
    const renamed = editField(s, 'rk', { name: 'Rüstungsklasse' });
    expect(renamed.fields[0]?.name).toBe('Rüstungsklasse');
    expect(renamed.values['rk']).toBe(15);
  });

  it('entfernt ein Feld, aber nie seinen Wert – erst „Entfernen“ löscht ihn', () => {
    const s = removeField(setStatValue(own([rk, tp]), rk, '15', null), 'rk');
    expect(s.fields).toEqual([tp]);
    expect(s.values['rk']).toBe(15);
    expect(orphanValues(s, s.fields)).toEqual([{ id: 'rk', name: 'RK', value: 15 }]);
    const cleared = removeOrphan(s, 'rk');
    expect(cleared.values).toEqual({});
    expect(cleared.gone).toBeUndefined();
    // Ohne Wert gibt es nichts zu merken.
    expect(removeField(own([rk]), 'rk').gone).toBeUndefined();
  });

  it('setzt Zahlen, Texte und Vorräte – Unlesbares bleibt als Text, Vorräte bleiben in ihren Grenzen', () => {
    let s = own([rk, notiz, { ...tp, min: 0 }]);
    s = setStatValue(s, rk, '17', null);
    expect(s.values['rk']).toBe(17);
    s = setStatValue(s, rk, '1W6+2', null);
    expect(s.values['rk']).toBe('1W6+2');
    s = setStatValue(s, notiz, 'Hat Angst vor Feuer', null);
    expect(s.values['no']).toBe('Hat Angst vor Feuer');
    s = setStatValue(s, tp, { cur: 30, max: 20 }, null);
    expect(s.values['tp']).toEqual({ cur: 20, max: 20 });
    s = setStatValue(s, tp, '-25', null);
    expect(s.values['tp']).toEqual({ cur: 0, max: 20 });
    s = setStatValue(s, tp, 'abc', null);
    expect(s.values['tp']).toEqual({ cur: 0, max: 20 });
    s = setStatValue(s, rk, '', null);
    expect('rk' in s.values).toBe(false);
  });

  it('frischt beim Schreiben Bindung und gespeicherten Stand auf', () => {
    const a = info([tp, rk]);
    const s = setStatValue({ ...own([rk, notiz], { no: 'alt' }), def: a.ref }, rk, '12', a);
    expect(s.fields).toEqual([tp, rk]);
    expect(s.def).toEqual(a.ref);
    expect(s.values).toEqual({ no: 'alt', rk: 12 });
    expect(orphanValues(s, s.fields)).toEqual([{ id: 'no', name: 'Notiz', value: 'alt' }]);
  });

  it('nimmt in einen Vorrat Zahlen, „aktuell/höchstens“ und Änderungen', () => {
    expect(poolInput(tp, undefined, '20')).toEqual({ cur: 20, max: 20 });
    expect(poolInput(tp, undefined, '-3')).toBeNull();
    expect(poolInput(tp, undefined, '7/20')).toEqual({ cur: 7, max: 20 });
    expect(poolInput(tp, { cur: 12, max: 20 }, '-7')).toEqual({ cur: 5, max: 20 });
    expect(poolInput(tp, { cur: 12, max: 20 }, '+30')).toEqual({ cur: 20, max: 20 });
  });

  it('weist auf Zahlen außerhalb der Grenzen hin, ohne sie zu ändern', () => {
    expect(outOfRange(rk, 31)).toBe('außerhalb 1–30');
    expect(outOfRange(rk, 12)).toBeNull();
    expect(outOfRange({ ...rk, max: undefined }, 0)).toBe('unter 1');
    expect(outOfRange({ ...rk, min: undefined }, 40)).toBe('über 30');
    expect(outOfRange(rk, '1W6')).toBeNull();
    expect(setStatValue(own([rk]), rk, '99', null).values['rk']).toBe(99);
  });

  it('liest Änderungen wie „-7“, „−7“, „+3“, „=12“ und „12“', () => {
    expect(parseAdjust('-7', 20)).toBe(13);
    expect(parseAdjust('−7', 20)).toBe(13);
    expect(parseAdjust('+3', 20)).toBe(23);
    expect(parseAdjust('=12', 20)).toBe(12);
    expect(parseAdjust(' 12 ', 20)).toBe(12);
    expect(parseAdjust('abc', 20)).toBeNull();
    expect(parseAdjust('', 20)).toBeNull();
  });
});

describe('Felder bearbeiten und binden', () => {
  it('legt Felder an, ändert und ordnet sie', () => {
    let n = 0;
    let s = addField(own([]), { name: 'RK', type: 'number' }, () => `f${++n}`);
    s = addField(s, { name: 'TP', type: 'pool', max: 20 }, () => `f${++n}`);
    expect(s.fields.map((f) => f.id)).toEqual(['f1', 'f2']);
    s = moveField(s, 'f2', -1);
    expect(s.fields.map((f) => f.name)).toEqual(['TP', 'RK']);
    expect(moveField(s, 'f2', -1)).toBe(s);
    s = editField(s, 'f2', { max: undefined, life: true });
    expect(s.fields[0]).toEqual({ id: 'f2', name: 'TP', type: 'pool', life: true });
  });

  it('gibt beim Binden Werte gleichnamiger Felder weiter und behält den Rest', () => {
    const mine = own(
      [{ id: 'a', name: 'tp', type: 'number' }, { id: 'b', name: 'Geruch', type: 'text' }],
      { a: 9, b: 'Moos' },
    );
    const s = bindTo(mine, info([tp, rk]));
    expect(s.def).toEqual({ page: 'r', key: 'w' });
    expect(s.fields).toEqual([tp, rk]);
    expect(s.values).toEqual({ tp: { cur: 9, max: 9 }, b: 'Moos' });
    expect(orphanValues(s, s.fields)).toEqual([{ id: 'b', name: 'Geruch', value: 'Moos' }]);
    // Lösen: die Felder werden eigene.
    const free = unbind(s, info([tp, rk]));
    expect(free.def).toBeNull();
    expect(free.fields).toEqual([tp, rk]);
  });

  it('macht aus eigenen Feldern einen Feldsatz mit denselben Kennungen', () => {
    const mine = { ...own([tp, rk], { tp: { cur: 3, max: 9 } }), title: 'Wesen' };
    const s = toFieldSet(mine);
    expect(s).toEqual({ title: 'Wesen', define: true, def: null, fields: [tp, rk], values: {} });
    const bound = bindTo(mine, { ref: { page: 'neu', key: 'k' }, title: 'Wesen', pageTitle: 'Werte', inRules: true, fields: s.fields });
    expect(bound.values).toEqual({ tp: { cur: 3, max: 9 } });
  });
});

describe('Lebenspunkte', () => {
  it('findet das Feld nach Kennzeichen, nach Namen – nie gegen „zählt nicht“', () => {
    const leben: StatField = { id: 'l', name: 'Ausdauer', type: 'pool', life: true };
    expect(lifeField([tp, leben])?.id).toBe('l');
    expect(lifeField([rk, tp])?.id).toBe('tp');
    expect(lifeField([{ ...tp, life: false }])).toBeUndefined();
    expect(lifeField([{ id: 'n', name: 'HP', type: 'number' }])?.id).toBe('n');
    expect(lifeField([rk, notiz])).toBeUndefined();
  });

  it('zählt ein Feld ohne Wert als voll', () => {
    const f: StatField = { ...tp, max: 20 };
    expect(lifeOf(own([f]), [f])).toEqual({ fieldId: 'tp', name: 'TP', cur: 20, max: 20, pool: true });
    expect(lifeOf(own([f], { tp: { cur: 4, max: 11 } }), [f])).toEqual({ fieldId: 'tp', name: 'TP', cur: 4, max: 11, pool: true });
    expect(lifeOf(own([tp]), [tp])).toBeNull();
    expect(lifeOf(own([{ ...tp, dflt: 7 }]), [{ ...tp, dflt: 7 }])).toMatchObject({ cur: 7, max: 7 });
    const hp: StatField = { id: 'n', name: 'TP', type: 'number' };
    expect(lifeOf(own([hp], { n: 13 }), [hp])).toEqual({ fieldId: 'n', name: 'TP', cur: 13, max: 13, pool: false });
  });

  it('erkennt dieselben Namen wie der Lebensbalken bisher', () => {
    const old = /^(tp|hp|lp|leben|lebenspunkte|trefferpunkte)$/i;
    for (const n of ['TP', 'hp', 'Lp', 'Leben', 'Lebenspunkte', 'TREFFERPUNKTE', 'Mana', 'TPs', 'leben '])
      expect(LIFE_NAME.test(n), n).toBe(old.test(n));
  });
});

describe('Felder bearbeiten (Eingaben)', () => {
  it('nur ein Feld zählt ausdrücklich als Lebenspunkte', () => {
    const a: StatField = { ...tp, life: true };
    const b: StatField = { id: 'b', name: 'Ausdauer', type: 'pool' };
    let s = setLifeField(own([a, b]), 'b', true);
    expect(s.fields.map((f) => f.life)).toEqual([undefined, true]);
    s = setLifeField(s, 'b', false);
    expect(s.fields[1]?.life).toBe(false);
  });

  it('liest Vorgaben, Grenzen und neue Felder', () => {
    expect(parseDefault('number', ' 12 ')).toBe(12);
    expect(parseDefault('number', 'W6')).toBe('W6');
    expect(parseDefault('text', ' 12 ')).toBe(' 12 ');
    expect(parseDefault('pool', '   ')).toBeUndefined();
    expect(parseBound('3')).toBe(3);
    expect(parseBound('')).toBeUndefined();
    expect(newFieldFrom('  ', 'number', '', '')).toBeNull();
    expect(newFieldFrom(' TP ', 'pool', '', '20')).toEqual({ name: 'TP', type: 'pool', max: 20 });
    expect(newFieldFrom('Notiz', 'text', '1', '2')).toEqual({ name: 'Notiz', type: 'text' });
  });

  it('Feldliste auf eigener Seite und „Rückgängig“ auf dem jetzigen Stand', () => {
    const d = fieldSetDoc('k', set([tp]));
    expect(d.content?.[0]?.attrs?.['data']).toEqual({ id: 'k', kind: 'stats', stats: set([tp]) });
    const ref = { page: 'neu', key: 'k' };
    // Nach dem Merken wurde weiter eingetragen – das bleibt.
    const now: Stats = { ...own([tp], { tp: { cur: 3, max: 9 } }), def: ref };
    const back = undoKeepAsSet(now, ref, [tp]);
    expect(back.def).toBeNull();
    expect(back.fields).toEqual([tp]);
    expect(back.values).toEqual({ tp: { cur: 3, max: 9 } });
    const other: Stats = { ...now, def: { page: 'x', key: 'y' } };
    expect(undoKeepAsSet(other, ref, [tp])).toBe(other);
  });

  it('zählt Folgende richtig', () => {
    expect(followersText(0)).toBe('noch folgt ihr kein Werte-Block');
    expect(followersText(1)).toBe('1 Werte-Block folgt ihr');
    expect(followersText(3)).toBe('3 Werte-Blöcke folgen ihr');
  });
});

describe('Rechnung und Feldliste nach Bereich', () => {
  const wesen = info([tp], 'r', 'wesen');
  const zauber = { ...info([notiz], 'r', 'zauber'), title: 'Zauber' };
  const bound = (key: string): Stats => ({ title: '', def: { page: 'r', key }, fields: [], values: {} });

  it('eine Rechnung bekommt nie einen eigenen Wert', () => {
    const f: StatField = { id: 'm', name: 'Mod', type: 'formula', expr: '1 + 1' };
    const s = own([f]);
    expect(setStatValue(s, f, '5', null)).toEqual(s);
  });

  it('newFieldFrom: Rechnung mit Ausdruck, ohne Grenzen', () => {
    expect(newFieldFrom('Mod', 'formula', '1', '9', ' abrunden((Stä - 10) / 2) ')).toEqual({ name: 'Mod', type: 'formula', expr: 'abrunden((Stä - 10) / 2)' });
    expect(newFieldFrom('Mod', 'formula', '', '', '')).toEqual({ name: 'Mod', type: 'formula' });
  });

  it('eine Rechnung zählt nie als Lebenspunkte', () => {
    expect(lifeField([{ id: 'x', name: 'TP', type: 'formula', life: true, expr: '3' }])).toBeUndefined();
  });

  it('usualFieldSet: die Feldliste, der im Bereich die meisten Blöcke folgen', () => {
    const pages = [
      page('a', 'Eulenbär', doc(block('1', bound('wesen'))), 'bestiary'),
      page('b', 'Wolf', doc(block('2', bound('wesen'))), 'bestiary'),
      page('c', 'Feuerball', doc(block('3', bound('zauber'))), 'bestiary'),
      page('d', 'Blitz', doc(block('4', bound('zauber')), block('5', bound('zauber')), block('6', bound('zauber'))), 'spells'),
      { ...page('e', 'Weg', doc(block('7', bound('zauber')), block('8', bound('zauber'))), 'bestiary'), deletedAt: 1 },
    ];
    expect(usualFieldSet([wesen, zauber], pages, 'bestiary')).toBe(wesen);
    expect(usualFieldSet([wesen, zauber], pages, 'spells')).toBe(zauber);
    expect(usualFieldSet([wesen, zauber], pages, 'world')).toBeNull();
    // Gleichstand: keine Vorgabe.
    expect(usualFieldSet([wesen, zauber], [...pages, page('f', 'Funke', doc(block('9', bound('zauber'))), 'bestiary')], 'bestiary')).toBeNull();
    // Nur eine Feldliste: dafür gibt es soleFieldSet.
    expect(usualFieldSet([wesen], pages, 'bestiary')).toBeNull();
  });

  it('emptyStats folgt der üblichen Feldliste, wenn es mehrere gibt', () => {
    expect(emptyStats([wesen, zauber], false, wesen).def).toEqual(wesen.ref);
    expect(emptyStats([wesen, zauber], false, null).def).toBeNull();
    expect(emptyStats([wesen], false, zauber).def).toEqual(wesen.ref);
  });
});

describe('Anordnung als Wertekasten', () => {
  const layout: StatLayout = {
    parts: [
      { kind: 'subtitle', tpl: [{ first: [[{ f: 'no' }], ['x']] }] },
      { kind: 'lines', lines: [{ label: 'RK', tpl: [{ f: 'rk' }, { opt: [' (', { f: 'neu' }, ')'] }] }, { label: 'TP', join: true, tpl: [{ f: 'tp' }] }] },
      { kind: 'grid', grid: { heads: ['Mod'], split: 3, rows: [{ label: 'A', fields: ['rk', 'tp'] }] } },
    ],
    sections: [
      { key: 'traits', title: 'Merkmale', note: 'Immer aktiv', initial: true, intro: [[{ type: 'b', text: 'Fett:' }, ' Text']], presets: [{ label: 'L', name: '[N]', usage: '1/Tag', body: [['a', { type: 'i', text: 'b' }]] }] },
      { key: 'actions', title: 'Aktionen' },
    ],
    entryEnd: ':',
  };
  const neu: StatField = { id: 'neu', name: 'Neu', type: 'number' };

  it('lädt eine gültige Anordnung unverändert, Unbrauchbares fällt einzeln weg', () => {
    expect(reviveLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
    const messy = reviveLayout({
      parts: [{ kind: 'quatsch' }, null, { kind: 'lines', lines: [{ label: 'X', tpl: [{ f: '' }, 3, 'a', { opt: 'kein' }, { f: 'rk' }] }, 'kaputt'] }, { kind: 'grid' }],
      sections: [{ key: 'a', title: 'A' }, { key: 'a', title: 'doppelt' }, { title: 'ohne' }, { key: 'b', title: 'B', presets: [{ body: [] }, { name: 'n', body: [['x', { type: 'u', text: 'y' }]] }] }],
    });
    expect(messy).toEqual({
      parts: [{ kind: 'lines', lines: [{ label: 'X', tpl: ['a', { f: 'rk' }] }] }],
      sections: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B', presets: [{ name: 'n', body: [['x']] }] }],
      entryEnd: ':',
    });
    expect(reviveLayout('nein')).toBeUndefined();
    expect(reviveLayout({})).toBeUndefined();
    expect(reviveStats({ define: true, fields: [rk], layout }).layout).toEqual(layout);
    expect(reviveStats({ fields: [rk], layout: 7 }).layout).toBeUndefined();
  });

  it('behält „always“ an Zeilen und die Vorgabe-Rechnung an Zahlen', () => {
    const l = reviveLayout({ parts: [{ kind: 'lines', lines: [{ label: 'S', always: true, tpl: [{ f: 'rk' }] }, { label: 'T', always: 'ja', tpl: [] }] }], sections: [] });
    expect(l?.parts[0]).toEqual({ kind: 'lines', lines: [{ label: 'S', always: true, tpl: [{ f: 'rk' }] }, { label: 'T', tpl: [] }] });
    expect(reviveStats({ fields: [{ ...rk, auto: '[Mod]' }] }).fields[0]?.auto).toBe('[Mod]');
    expect(reviveStats({ fields: [{ ...rk, auto: ' ' }] }).fields[0]).not.toHaveProperty('auto');
    // „= …“ in der Vorgabe ist eine Rechnung, sonst eine feste Vorgabe; die andere Angabe fällt weg.
    expect(numberDefault('= [Stä-Mod]')).toEqual({ auto: '[Stä-Mod]', dflt: undefined });
    expect(numberDefault('12')).toEqual({ dflt: 12, auto: undefined });
    expect(numberDefault('=')).toEqual({ auto: undefined, dflt: undefined });
    const withAuto = editField(own([{ ...rk, dflt: 3 }]), 'rk', numberDefault('= 10 + RK'));
    expect(withAuto.fields[0]).toEqual({ ...rk, auto: '10 + RK' });
    expect(editField(withAuto, 'rk', numberDefault('')).fields[0]).toEqual(rk);
  });

  it('„/Wertekasten“ folgt einer Feldliste mit Abschnitten – der üblichen, sonst der im Regelwerk', () => {
    const ref = (key: string) => ({ page: 'p', key });
    const plain: FieldSet = { ref: ref('a'), title: 'Einfach', pageTitle: 'R', inRules: true, fields: [rk] };
    const book: FieldSet = { ref: ref('b'), title: 'Buch', pageTitle: 'R', inRules: false, fields: [rk, tp], layout };
    const bookRules: FieldSet = { ...book, ref: ref('c'), inRules: true };
    expect(statblockFieldSet([plain, book, bookRules], null)).toBe(bookRules);
    expect(statblockFieldSet([plain, book, bookRules], book)).toBe(book);
    expect(statblockFieldSet([plain, book], plain)).toBe(book);
    expect(statblockFieldSet([plain], plain)).toBeNull();
    expect(statblockFieldSet([{ ...book, layout: { ...layout, sections: [] } }], null)).toBeNull();
    const s = statblockStats([plain, book], plain, () => own([]));
    expect(s.def).toEqual(ref('b'));
    expect(s.fields.map((f) => f.id)).toEqual(['rk', 'tp']);
    expect(s).not.toHaveProperty('layout');
    expect(statblockStats([plain], null, () => own([], { x: 1 })).values).toEqual({ x: 1 });
  });

  it('liest die Anordnung aus der Feldliste – gebundene Blöcke bekommen nie eine Kopie', () => {
    const fs: Stats = { ...set([rk, tp]), layout };
    const pages = [page('r', 'Regeln', doc(block('w', fs)), 'rules')];
    const [found] = findFieldSets(pages);
    expect(found?.layout).toBe(layout);
    expect(findFieldSets([page('r', 'Regeln', doc(block('w', set([rk]))), 'rules')])[0]).not.toHaveProperty('layout');
    expect(layoutOf(fs, null)).toBe(layout);
    const bound = bindTo(own([rk], { rk: 12 }), found!);
    expect(bound).not.toHaveProperty('layout');
    expect(layoutOf(bound, found!)).toBe(layout);
    // Feldliste verschwunden: keine Anordnung (die Werte bleiben im Raster).
    expect(layoutOf(bound, null)).toBeNull();
    expect(layoutOf(own([rk]), null)).toBeNull();
    expect(layoutOf({ ...own([rk]), layout }, null)).toBe(layout);
    const after = setStatValue(bound, rk, '14', found!);
    expect(after).not.toHaveProperty('layout');
    // „Eigene Felder“: die Anordnung kommt mit – sonst fiele der Block aufs Raster zurück.
    const loose = unbind(bound, found!);
    expect(loose.layout).toBe(layout);
    expect(layoutOf(loose, null)).toBe(layout);
    expect(unbind(own([rk]), null)).not.toHaveProperty('layout');
    // „Als Feldliste merken“ nimmt die Anordnung mit.
    expect(toFieldSet(loose).layout).toBe(layout);
    expect(toFieldSet(own([rk]))).not.toHaveProperty('layout');
  });

  it('ergänzt eine Feldliste nur: Anordnung und fehlende genannte Felder hinten an', () => {
    const current: Stats = { ...set([{ ...tp, name: 'Leben' }, rk]), values: {} };
    const planned: Stats = { ...set([rk, tp, neu, notiz]), layout };
    const added = new Set(['neu', 'no']);
    const merged = mergeFieldSetLayout(current, planned, added)!;
    expect(merged.fields.map((f) => f.id)).toEqual(['tp', 'rk', 'neu', 'no']);
    // Ohne Angabe, was neu ist, kommt kein Feld dazu – nur die Anordnung (ein entferntes Feld kommt nie zurück).
    expect(mergeFieldSetLayout(current, planned)!.fields.map((f) => f.id)).toEqual(['tp', 'rk']);
    expect(mergeFieldSetLayout(current, planned, new Set(['neu']))!.fields.map((f) => f.id)).toEqual(['tp', 'rk', 'neu']);
    expect(merged.fields[0]?.name).toBe('Leben');
    expect(merged.layout).toBe(layout);
    expect(mergeFieldSetLayout(merged, planned, added)).toBeNull();
    expect(mergeFieldSetLayout(current, { ...planned, layout: undefined })).toBeNull();
    expect(mergeFieldSetLayout(own([rk]), planned)).toBeNull();
    // Eigene Anordnung bleibt; nur fehlende Felder kommen dazu.
    const mine: Stats = { ...current, layout: { ...layout, entryEnd: '.' } };
    const m2 = mergeFieldSetLayout(mine, planned, added)!;

    expect(m2.layout?.entryEnd).toBe('.');
    expect(m2.fields.map((f) => f.id)).toEqual(['tp', 'rk', 'neu', 'no']);
    expect(layoutFieldIds(layout)).toEqual(['no', 'rk', 'neu', 'tp']);
  });
});

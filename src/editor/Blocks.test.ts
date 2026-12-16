// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { expect, it } from 'vitest';
import { Column, Columns, Smart, convertTable } from './Blocks';
import type { DocNode } from '../domain/types';
import { filterSlash, slashInsertPos, slashItems } from './commands';

const items = slashItems(async () => 'bild');
const create = (content?: JSONContent) => new Editor({ extensions: [StarterKit, TableKit, Smart, Columns, Column], content });
const run = (e: Editor, q: string) => filterSlash(items, q)[0]!.run(e, { from: e.state.selection.from, to: e.state.selection.from });
const cell = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
const innTable: JSONContent = {
  type: 'table',
  content: [
    { type: 'tableRow', content: ['Raum', 'Bestand', 'Kosten'].map((t) => cell('tableHeader', t)) },
    { type: 'tableRow', content: ['Doppelzimmer', '4', '2 SM pro Nacht'].map((t) => cell('tableCell', t)) },
  ],
};
const blockIds = (e: Editor) => {
  const ids: string[] = [];
  e.state.doc.descendants((n) => {
    if (n.type.name === 'wwBlock') ids.push((n.attrs.data as { id: string }).id);
  });
  return ids;
};

it('findet Kurzformen und exakte Namen zuerst', () => {
  const cases = [
    ['haltung', 'Skala'],
    ['gasthaus', 'Unterkunft'],
    ['steckbrief', 'Felder'],
    ['zähler', 'Meter'],
    ['spalten', 'Spalten'],
    ['quelle', 'Einbetten'],
  ] as const;
  for (const [q, label] of cases) expect(filterSlash(items, q)[0]?.title).toBe(label);
});

it('speichert Spalten, beide Feldtypen und Quellen nach erneutem Laden', () => {
  for (const q of ['spalten', 'felder', 'meter', 'einbetten']) {
    const e = create();
    run(e, q);
    expect(e.state.doc.firstChild?.type.name).toBe(q === 'spalten' ? 'wwColumns' : 'wwBlock');
    e.state.doc.check();
    const json = e.getJSON();
    e.commands.setContent(json);
    expect(e.getJSON()).toEqual(json);
    e.destroy();
  }
});

it('lässt nach einem Block eine leere Zeile mit der Schreibmarke – Getipptes landet nicht in der Tabelle darunter', () => {
  const e = create({ type: 'doc', content: [{ type: 'paragraph' }, innTable] });
  e.commands.setTextSelection(1);
  run(e, 'meter');
  e.commands.insertContent('X');
  const doc = e.getJSON();
  expect(doc.content?.slice(0, 3).map((n) => n.type)).toEqual(['wwBlock', 'paragraph', 'table']);
  expect(JSON.stringify(doc.content?.[1])).toContain('"text":"X"');
  expect(JSON.stringify(doc.content?.[2])).not.toContain('XRaum');
  e.destroy();
});

it('legt mit „/Unterkunft“ gleich den Block an – ohne Beispielzimmer, und zurück wird eine gültige Tabelle', () => {
  const e = create();
  run(e, 'gasthaus');
  const doc = e.getJSON();
  const blocks = doc.content?.filter((n) => n.type === 'wwBlock') ?? [];
  expect(blocks).toHaveLength(1);
  const data = blocks[0]?.attrs?.data as { kind: string; inn: { rooms: unknown[]; stays: unknown[]; original: JSONContent } };
  expect(data.kind).toBe('inn');
  expect(data.inn.rooms).toEqual([]);
  expect(data.inn.stays).toEqual([]);
  expect(JSON.stringify(doc)).not.toContain('Doppelzimmer');
  // Neu geladen bleibt alles gleich.
  e.commands.setContent(doc);
  expect(e.getJSON()).toEqual(doc);
  // „Wieder als Tabelle“ setzt die Originaltabelle ein – sie muss ins Schema passen.
  e.commands.setContent({ type: 'doc', content: [data.inn.original] });
  e.state.doc.check();
  expect(e.state.doc.firstChild?.type.name).toBe('table');
  expect(e.getText()).toContain('Bestand');
  e.destroy();
});

it('wandelt nur die gewählte Tabelle um und bewahrt das Original', () => {
  const e = create({ type: 'doc', content: [innTable] });
  e.commands.setTextSelection(4);
  const original = e.getJSON();
  expect(convertTable(e)).toBe(true);
  expect(e.state.doc.firstChild?.attrs.data.inn.original).toEqual(original.content?.[0]);
  e.state.doc.check();
  e.destroy();
});

it('trägt einen Block über die Zwischenablage auch in ein neues Fenster (nach einem Neustart)', () => {
  const a = create();
  run(a, 'felder');
  const html = a.getHTML();
  const data = a.state.doc.firstChild?.attrs.data;
  a.destroy();
  const b = create();
  b.commands.setContent(html);
  expect(b.state.doc.firstChild?.type.name).toBe('wwBlock');
  expect(b.state.doc.firstChild?.attrs.data).toEqual(data);
  b.destroy();
});

it('behält die Kennung beim Ausschneiden und Einfügen, gibt einer Kopie im selben Text eine neue', () => {
  const e = create();
  run(e, 'meter');
  const [id] = blockIds(e);
  const html = e.getHTML();
  // Ausgeschnitten und wieder eingefügt: dieselbe Kennung – Einbettungen finden ihre Quelle weiter.
  e.commands.setContent('<p></p>');
  e.commands.insertContent(html);
  expect(blockIds(e)).toEqual([id]);
  // Ein zweites Mal eingefügt: eine Kopie, die eigene Kennung bekommt.
  e.commands.insertContent(html);
  const ids = blockIds(e);
  expect(ids).toHaveLength(2);
  expect(ids).toContain(id);
  expect(new Set(ids).size).toBe(2);
  e.destroy();
});

it('übernimmt beim Kopieren einer Unterkunft die Räume, aber nicht die Buchungen', () => {
  const e = create({ type: 'doc', content: [innTable] });
  e.commands.setTextSelection(4);
  expect(convertTable(e)).toBe(true);
  const block = e.state.doc.firstChild!;
  const booked = { ...block.attrs.data, inn: { ...block.attrs.data.inn, stays: [{ row: 0, count: 1, nights: 2, total: 4, unit: 'SM', start: null }] } };
  e.commands.setContent({ type: 'doc', content: [{ type: 'wwBlock', attrs: { data: booked } }, { type: 'paragraph' }] });
  const html = e.getHTML();
  e.commands.focus('end');
  e.commands.insertContent(html);
  const inns: { id: string; inn: { rooms: unknown[]; stays: unknown[] } }[] = [];
  e.state.doc.descendants((n) => {
    if (n.type.name === 'wwBlock') inns.push(n.attrs.data);
  });
  expect(inns).toHaveLength(2);
  expect(inns[0]!.inn.stays).toHaveLength(1);
  expect(inns[1]!.inn.stays).toEqual([]);
  expect(inns[1]!.inn.rooms).toEqual(inns[0]!.inn.rooms);
  e.destroy();
});

it('liest fremdes HTML ohne Blockdaten nicht als Block ein', () => {
  const e = create();
  e.commands.setContent('<div data-ww-block data-ww-data="{&quot;kind&quot;:&quot;virus&quot;}">Felder</div><div data-ww-block>Alt</div>');
  expect(blockIds(e)).toEqual([]);
  expect(e.getText()).toContain('Felder');
  e.destroy();
});

it('führt „Block hinzufügen“ in einen leeren Absatz und öffnet dort das „/“-Menü', () => {
  const e = create({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Text' }] }, innTable] });
  const { pos, needsParagraph } = slashInsertPos(e.getJSON() as DocNode, e.state.doc.content.size);
  expect(needsParagraph).toBe(true);
  e.chain().insertContentAt(e.state.doc.content.size, { type: 'paragraph' }).setTextSelection(pos).insertContent('/').run();
  const doc = e.getJSON();
  expect(doc.content?.map((n) => n.type)).toEqual(['paragraph', 'table', 'paragraph']);
  expect((doc.content?.[2]?.content?.[0] as DocNode | undefined)?.text).toBe('/');
  e.destroy();
});

it('gibt kopierten und älteren Skalen eigene Schlüssel, die erste behält ihren', async () => {
  const { Scale } = await import('./nodes');
  const { newScale } = await import('../domain/scale');
  const e = new Editor({ extensions: [StarterKit, Scale] });
  const sc = { ...newScale('k1'), title: 'Haltung' };
  e.commands.setContent({
    type: 'doc',
    content: [
      { type: 'scale', attrs: { scale: sc } },
      { type: 'scale', attrs: { scale: sc } },
      { type: 'scale', attrs: { scale: { ...sc, key: '' } } },
      { type: 'scale' },
    ],
  });
  const keys: string[] = [];
  e.state.doc.descendants((n) => {
    if (n.type.name === 'scale') keys.push((n.attrs.scale as { key: string }).key);
  });
  expect(keys[0]).toBe('k1');
  expect(new Set(keys).size).toBe(4);
  expect(keys.every((k) => k !== '')).toBe(true);
  e.destroy();
});

const dataOf = (e: Editor) => {
  const all: { id: string; kind: string; [k: string]: unknown }[] = [];
  e.state.doc.descendants((n) => {
    if (n.type.name === 'wwBlock') all.push(n.attrs.data);
  });
  return all;
};

it('trägt Werte, Begegnungen und Stufen über HTML und die Zwischenablage', () => {
  for (const q of ['werte', 'begegnung', 'stufen']) {
    const a = create();
    run(a, q);
    const html = a.getHTML();
    const data = a.state.doc.firstChild?.attrs.data;
    expect(data.kind).toBe(q === 'werte' ? 'stats' : q === 'stufen' ? 'levels' : 'encounter');
    a.destroy();
    const b = create();
    b.commands.setContent(html);
    expect(b.state.doc.firstChild?.attrs.data).toEqual(data);
    b.destroy();
  }
});

it('setzt eine kopierte Begegnung zurück und macht einen kopierten Feldsatz zu einem gewöhnlichen Werte-Block', () => {
  const enc = {
    groups: [{ id: 'g', page: 'flinkzahn', count: 2 }],
    foes: [
      { id: 'f1', group: 'g', n: 1, hp: 3, down: true },
      { id: 'f2', group: 'g', n: 2, hp: null },
    ],
  };
  const stats = { title: 'Wesen', define: true, def: null, fields: [{ id: 'tp', name: 'TP', type: 'pool' }], values: {} };
  const e = create({
    type: 'doc',
    content: [{ type: 'wwBlock', attrs: { data: { id: 'b', kind: 'encounter', enc } } }, { type: 'wwBlock', attrs: { data: { id: 's', kind: 'stats', stats } } }, { type: 'paragraph' }],
  });
  const html = e.getHTML();
  e.commands.focus('end');
  e.commands.insertContent(html);
  const all = dataOf(e);
  expect(all).toHaveLength(4);
  expect(all[0]).toMatchObject({ id: 'b', enc });
  const copy = all[2] as unknown as { id: string; enc: typeof enc };
  expect(copy.id).not.toBe('b');
  expect(copy.enc.foes.map((f) => [f.hp, 'down' in f])).toEqual([
    [null, false],
    [null, false],
  ]);
  expect((all[1] as unknown as { stats: typeof stats }).stats.define).toBe(true);
  const setCopy = all[3] as unknown as { id: string; stats: Partial<typeof stats> };
  expect(setCopy.id).not.toBe('s');
  expect(setCopy.stats.define).toBeUndefined();
  expect(setCopy.stats.fields).toEqual(stats.fields);
  e.destroy();
});

it('repariert Stufen aus der Zwischenablage und behält Verweise', async () => {
  const { reviveBlockData, blockName } = await import('./Blocks');
  const levels = {
    title: 'Klasse',
    first: 1,
    last: 20,
    columns: [{ id: 'm', name: 'Merkmale', type: 'refs' }],
    rows: [{ level: 3, cells: { m: [{ id: 'p', label: 'Merkmal' }], leer: '' } }],
  };
  const data = reviveBlockData({ id: 'l', kind: 'levels', levels });
  expect(data).toEqual({ id: 'l', kind: 'levels', levels: { ...levels, rows: [{ level: 3, cells: { m: [{ id: 'p', label: 'Merkmal' }] } }] } });
  expect(data && blockName(data)).toBe('Klasse');
  expect(blockName({ id: 'x', kind: 'levels', levels: { title: ' ', first: 1, last: 20, columns: [], rows: [] } })).toBe('Stufen');
});

it('übernimmt eine Spielerfigur aus der Zwischenablage nur mit lesbaren Einträgen', async () => {
  const { reviveBlockData } = await import('./Blocks');
  const good = { kind: 'character', id: 'pc-a-char', owner: 'Ilka', history: [], char: { id: 'a', owner: 'sp1', rev: 2, e: { name: { v: 'Wren', s: { at: 1, n: 0, by: 'g1' } } } } };
  expect(reviveBlockData(good)).toMatchObject({ kind: 'character', id: 'pc-a-char', char: { id: 'a', rev: 2 } });
  expect(reviveBlockData({ ...good, char: { id: 'a' } })).toBeNull();
});

it('legt mit „/Klasse“ und „/Fähigkeit“ Regelbausteine an, die die Zwischenablage überstehen – auch mit Unbekanntem', () => {
  for (const [q, variant] of [['klasse', 'class'], ['fähigkeit', 'feature'], ['talent', 'feat'], ['spezies', 'species'], ['hintergrund', 'background'], ['unterklasse', 'subclass']] as const) {
    const a = create();
    run(a, q);
    const data = a.state.doc.firstChild?.attrs.data as { kind: string; rule: { variant: string } };
    expect(data.kind, q).toBe('rule');
    expect(data.rule.variant, q).toBe(variant);
    a.destroy();
  }
  const a = create({ type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'r1', rule: { variant: 'feature', levels: [2], choices: [], effects: [{ t: 'neu', x: 1 }] } } } }] });
  const html = a.getHTML();
  a.destroy();
  const b = create();
  b.commands.setContent(html);
  expect(b.state.doc.firstChild?.attrs.data).toEqual({ kind: 'rule', id: 'r1', rule: { variant: 'feature', levels: [2], choices: [], effects: [], rest: { effects: [{ t: 'neu', x: 1 }] } } });
  b.destroy();
});

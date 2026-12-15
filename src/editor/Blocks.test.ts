// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { expect, it } from 'vitest';
import { Column, Columns, Smart, convertTable } from './Blocks';
import { filterSlash, slashItems } from './commands';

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

it('legt für die Unterkunft eine leere Tabelle an, ohne Beispielzimmer', () => {
  const e = create();
  run(e, 'gasthaus');
  const text = JSON.stringify(e.getJSON());
  expect(text).toContain('Bestand');
  expect(text).not.toContain('Doppelzimmer');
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

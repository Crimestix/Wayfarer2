// @vitest-environment jsdom
import { Editor, getSchema, type JSONContent } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import { NodeSelection } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, it } from 'vitest';
import { canonical } from '../domain/srdImport';
import { STATBLOCK } from '../domain/statblock';
import type { StatLayout, Stats } from '../domain/stats';
import { syncDoc } from '../domain/templateSync';
import type { DocNode } from '../domain/types';
import { Column, Columns, Smart } from './Blocks';
import { filterSlash, slashItems } from './commands';
import { PageLink } from './nodes';
import { adoptHere, canAdoptHere, Statblock } from './Statblock';

const layout: StatLayout = {
  parts: [{ kind: 'lines', lines: [{ label: 'RK', tpl: [{ f: 'rk' }] }] }],
  sections: [
    { key: 'traits', title: 'Merkmale', initial: true },
    { key: 'actions', title: 'Aktionen', initial: true },
    { key: 'legendary', title: 'Legendäre Aktionen', intro: [[{ type: 'b', text: 'Anwendungen:' }, ' [3].']] },
  ],
  entryEnd: ':',
};
const stats: Stats = { title: '', def: null, fields: [{ id: 'rk', name: 'RK', type: 'number' }], values: { rk: 17 } };
const extensions = () => [StarterKit, TableKit, Smart, Columns, Column, PageLink, Statblock.configure({ layoutFor: () => layout })];
const create = (content?: JSONContent) => new Editor({ extensions: extensions(), content });

const text = (t: string, marks?: string[]): JSONContent => (marks ? { type: 'text', text: t, marks: marks.map((type) => ({ type })) } : { type: 'text', text: t });
const p = (...content: JSONContent[]): JSONContent => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const h = (t: string, level = 3): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const statsBlock = (id = 's1'): JSONContent => ({ type: 'wwBlock', attrs: { data: { id, kind: 'stats', stats } } });
const frame = (...rest: JSONContent[]): JSONContent => ({ type: STATBLOCK, content: [statsBlock(), ...rest] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const textOf = (e: Editor) => e.state.doc.textBetween(0, e.state.doc.content.size, '|', '#');
const types = (e: Editor) => (e.getJSON().content ?? []).map((n) => n.type);

const sample = () => doc(p(text('Davor')), frame(h('Merkmale'), p(text('Biss:', ['bold', 'italic']), text(' Ziel ist '), { type: 'pageLink', attrs: { id: 'x', label: 'Gepackt' } }), p()), p());

describe('Wertekasten im Editor', () => {
  it('lädt einen Rahmen ins Schema und gibt ihn unverändert zurück', () => {
    getSchema(extensions()).nodeFromJSON(sample()).check();
    const e = create(sample());
    expect(canonical(e.getJSON())).toBe(canonical(sample()));
    // Über HTML (Zwischenablage) ebenso.
    const html = e.getHTML();
    e.commands.setContent(html);
    expect(canonical(e.getJSON())).toBe(canonical(sample()));
    e.destroy();
  });

  it('löst den Rahmen auf, wenn der Werte-Block gelöscht wird – verlustfrei, Rückgängig holt alles zurück', () => {
    const e = create(sample());
    const before = e.getJSON();
    const pos = e.state.doc.child(0).nodeSize + 1;
    expect(e.state.doc.nodeAt(pos)?.type.name).toBe('wwBlock');
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, pos)).deleteSelection());
    expect(types(e)).toEqual(['paragraph', 'heading', 'paragraph', 'paragraph', 'paragraph']);
    expect(textOf(e)).toContain('Biss: Ziel ist');
    e.commands.undo();
    expect(canonical(e.getJSON())).toBe(canonical(before));
    e.destroy();
  });

  it('löst einen Rahmen im Rahmen auf', () => {
    const e = create(sample());
    const inner = e.state.schema.nodeFromJSON({ type: STATBLOCK, content: [statsBlock('s2'), p(text('innen'))] });
    const at = e.state.doc.child(0).nodeSize + e.state.doc.child(1).nodeSize - 1;
    e.view.dispatch(e.state.tr.insert(at, inner));
    let frames = 0;
    e.state.doc.descendants((n) => {
      if (n.type.name === STATBLOCK) frames++;
    });
    expect(frames).toBe(1);
    expect(textOf(e)).toContain('innen');
    const ids: string[] = [];
    e.state.doc.descendants((n) => {
      if (n.type.name === 'wwBlock') ids.push((n.attrs.data as { id: string }).id);
    });
    expect(ids).toEqual(['s1', 's2']);
    e.destroy();
  });

  it('legt mit „/Wertekasten“ Werte und die ersten Abschnitte der Anordnung an', () => {
    const items = slashItems(
      async () => 'bild',
      () => ({ ...stats, values: {} }),
      () => layout,
    );
    const e = create();
    filterSlash(items, 'wertekasten')[0]!.run(e, { from: 1, to: 1 });
    const fr = e.getJSON().content?.[0] as DocNode;
    expect(fr.type).toBe(STATBLOCK);
    expect(fr.content?.map((n) => (n.type === 'heading' ? (n.content?.[0]?.text ?? '') : n.type))).toEqual(['wwBlock', 'Merkmale', 'paragraph', 'Aktionen', 'paragraph']);
    e.state.doc.check();
    e.destroy();
    // Ohne Anordnung: Werte und ein leerer Absatz.
    const plain = create();
    filterSlash(slashItems(async () => 'bild'), 'wertekasten')[0]!.run(plain, { from: 1, to: 1 });
    expect((plain.getJSON().content?.[0]?.content ?? []).map((n) => n.type)).toEqual(['wwBlock', 'paragraph']);
    plain.destroy();
  });

  it('beginnt mit Enter im leeren Absatz nach einem Eintrag einen neuen Namen und beendet ihn mit „:“', () => {
    const e = create(sample());
    // Schreibmarke in den leeren Absatz am Ende des Rahmens.
    let at = -1;
    e.state.doc.descendants((n, pos) => {
      if (n.type.name === 'paragraph' && n.content.size === 0 && at < 0 && pos > 10) at = pos + 1;
    });
    e.commands.setTextSelection(at);
    const size = e.state.doc.content.size;
    e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Enter' })));
    expect(e.state.doc.content.size).toBe(size);
    expect((e.state.storedMarks ?? []).map((m) => m.type.name)).toEqual(['bold', 'italic']);
    e.commands.insertContent('Klaue');
    const from = e.state.selection.from;
    const handled = e.view.someProp('handleTextInput', (f) => f(e.view, from, from, ':', () => e.state.tr));
    expect(handled).toBe(true);
    e.commands.insertContent('Reißt.');
    const last = e.getJSON().content?.[1]?.content?.[3];
    expect(last).toEqual(p(text('Klaue:', ['bold', 'italic']), text(' Reißt.')));
    e.destroy();
  });

  it('macht die leere Zeile unter einer Einleitung zum Platz für einen Eintrag: Klick hinein, Name fett-kursiv', () => {
    const intro = p(text('Anwendungen:', ['bold']), text(' 3.'));
    const e = create(doc(p(text('Davor')), frame(h('Legendäre Aktionen'), intro, p()), p()));
    let slot = -1;
    e.state.doc.descendants((n, pos) => {
      if (n.type.name === 'paragraph' && n.content.size === 0 && slot < 0 && pos > 10) slot = pos + 1;
    });
    // Leere Zeile hat die Klasse für den Hinweis; die Einleitung bleibt Einleitung.
    const classes = () => {
      const out: string[] = [];
      e.view.someProp('decorations', (f) => {
        const set = f(e.state);
        if (set instanceof DecorationSet) for (const d of set.find()) out.push(String((d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs?.['class'] ?? 'widget'));
      });
      return out;
    };
    expect(classes().filter((c) => c.includes('wk-intro'))).toHaveLength(1);
    expect(classes()).toContain('wk-cont wk-slot');
    e.commands.setTextSelection(slot);
    expect((e.state.storedMarks ?? []).map((m) => m.type.name)).toEqual(['bold', 'italic']);
    e.commands.insertContent('Schlag');
    const from = e.state.selection.from;
    e.view.someProp('handleTextInput', (f) => f(e.view, from, from, ':', () => e.state.tr));
    e.commands.insertContent('Trifft.');
    expect(e.getJSON().content?.[1]?.content?.[3]).toEqual(p(text('Schlag:', ['bold', 'italic']), text(' Trifft.')));
    expect(classes().filter((c) => c === 'wk-entry')).toHaveLength(1);
    expect(classes().filter((c) => c.includes('wk-intro'))).toHaveLength(1);
    expect(classes()).not.toContain('wk-cont wk-slot');
    e.destroy();
  });

  it('schiebt Einträge mit Alt+↑', () => {

    const e = create(doc(frame(h('Aktionen'), p(text('A:', ['bold', 'italic']), text(' eins')), p(text('B:', ['bold', 'italic']), text(' zwei'))), p()));
    let at = -1;
    e.state.doc.descendants((n, pos) => {
      if (n.isText && n.text === 'B:') at = pos + 1;
    });
    e.commands.setTextSelection(at);
    e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true })));
    expect(textOf(e)).toMatch(/Aktionen\|B: zwei\|A: eins/);
    expect(e.state.selection.$from.parent.textContent).toBe('B: zwei');
    e.destroy();
  });

  it('holt Abschnitte einer Seite aus 0.1.12 in einen Rahmen, in einem Schritt', () => {
    const old = doc(statsBlock(), h('Merkmale', 2), p(text('Amphibisch:', ['bold']), text(' Atmet.')), h('Notizen', 2), p(text('Meins.')));
    const e = create(old);
    expect(canAdoptHere(e, 's1', layout.sections)).toBe(true);
    adoptHere(e, 's1', layout.sections);
    expect(types(e)).toEqual([STATBLOCK, 'heading', 'paragraph']);
    expect(e.getJSON().content?.[0]?.content?.[2]).toEqual(p(text('Amphibisch:', ['bold', 'italic']), text(' Atmet.')));
    expect(canAdoptHere(e, 's1', layout.sections)).toBe(false);
    e.commands.undo();
    expect(canonical(e.getJSON())).toBe(canonical(old));
    e.destroy();
  });

  it('lässt das Angleichen an Vorlagen mit einem Rahmen in der Vorlage arbeiten', () => {
    const tpl = doc(frame(h('Merkmale'), p()), h('Geschichte', 2), p()) as DocNode;
    const own = doc(frame(h('Merkmale'), p(text('Eigenes.'))), p(text('Text'))) as DocNode;
    const r = syncDoc(tpl, own);
    expect(r.doc.content?.[0]).toEqual(own.content?.[0]);
    expect(r.doc.content?.filter((n) => n.type === STATBLOCK)).toHaveLength(1);
    expect(r.doc.content?.some((n) => n.type === 'heading')).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { newPage } from '../domain/pages';
import type { DocNode, Page } from '../domain/types';
import { parseLkExport, repairLkTabs } from './legendkeeper';

// Erfundene Welt: Seiten so, wie die erste Fassung der Übernahme sie angelegt hat.
const t = (text: string): DocNode => ({ type: 'text', text });
const p = (text: string): DocNode => ({ type: 'paragraph', content: [t(text)] });
const h1 = (text: string): DocNode => ({ type: 'heading', attrs: { level: 1 }, content: [t(text)] });
const lkDoc = (name: string, pos: string, extra: Record<string, unknown> = {}) => ({ name, type: 'page', pos, isFirst: false, isHidden: false, content: null, ...extra });

const exp = parseLkExport({
  resources: [
    {
      id: 'a', name: 'Bund', parentId: null, pos: 'a', iconGlyph: '', isHidden: false, tags: [], banner: null, properties: [],
      documents: [lkDoc('Übersicht', 'a', { isFirst: true }), lkDoc('Glaube', 'b'), lkDoc('Geheim', 'c', { isHidden: true }), { name: 'Karte', type: 'map', pos: 'd', isFirst: false }],
    },
    { id: 'b', name: 'Ohne', parentId: null, pos: 'b', iconGlyph: '', isHidden: false, tags: [], banner: null, properties: [], documents: [lkDoc('Übersicht', 'a', { isFirst: true })] },
    { id: 'c', name: 'Verändert', parentId: null, pos: 'c', iconGlyph: '', isHidden: false, tags: [], banner: null, properties: [], documents: [lkDoc('Ü', 'a', { isFirst: true }), lkDoc('Ränge', 'b')] },
  ],
});

const page = (id: string, content: DocNode[]): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), content: { type: 'doc', content } });

let n = 0;
const opts = { now: 9, makeId: () => `t${++n}` };

describe('Reiter aus LegendKeeper nachholen', () => {
  it('teilt angehängte Abschnitte wieder in Reiter auf – auch verborgene', () => {
    const before = [
      page('a', [h1('Bund'), p('Haupttext'), h1('Glaube'), p('Sie glauben.'), p('Neu dazugeschrieben.'), { type: 'secret', content: [h1('Geheim'), p('Nur für mich')] }]),
      page('b', [p('Nur Haupttext')]),
      page('c', [p('Ränge gibt es nicht mehr als Überschrift')]),
    ];
    const { pages, tabs } = repairLkTabs(before, exp, opts);
    expect(tabs).toBe(2);
    expect(pages.map((x) => x.id)).toEqual(['a']);
    const a = pages[0]!;
    expect(a.content.content).toEqual([h1('Bund'), p('Haupttext')]);
    expect(a.tabs.map((x) => x.name)).toEqual(['Glaube', 'Geheim']);
    expect(a.tabs[0]!.content.content).toEqual([p('Sie glauben.'), p('Neu dazugeschrieben.')]);
    expect(a.tabs[1]!.content.content).toEqual([{ type: 'secret', content: [p('Nur für mich')] }]);
  });

  it('lässt Seiten mit Reitern in Ruhe', () => {
    const withTabs = { ...page('a', [h1('Glaube'), p('x'), { type: 'secret', content: [h1('Geheim')] }]), tabs: [{ id: 'x', name: 'Eigen', content: { type: 'doc', content: [p('y')] } }] };
    expect(repairLkTabs([withTabs], exp, opts).pages).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { addPin, EMPTY_MAP, newPin } from './map';
import { newPage, pageFromTemplate } from './pages';
import { newScale } from './scale';
import { pagesOfTemplate, syncFromTemplate } from './templateSync';
import type { DocNode, Page } from './types';

// Erfundene Vorlage „Bund“ – Platzhalter, keine echten Namen.
const t = (s: string): DocNode => ({ type: 'text', text: s });
const h = (s: string, level = 2): DocNode => ({ type: 'heading', attrs: { level }, content: [t(s)] });
const p = (s: string): DocNode => ({ type: 'paragraph', content: [t(s)] });
const doc = (...c: DocNode[]): DocNode => ({ type: 'doc', content: c });
let n = 0;
const id = () => `id${++n}`;

const tplBase = (): Page => ({ ...newPage({ id: 'tpl', parentId: null, order: 1, now: 1, title: 'Bund', isTemplate: true }), content: doc(h('Kopf'), p('Vorgabe'), h('Ziele')) });

describe('Vorlagenänderungen angleichen', () => {
  it('setzt eine neue Skala unter die Überschrift und lässt den Text stehen', () => {
    const tpl0 = tplBase();
    const page0 = pageFromTemplate(tpl0, { id: 'a', parentId: null, order: 1, now: 2 }, id);
    const page = { ...page0, content: doc(h('Kopf'), p('Eigener Text'), h('Ziele'), p('Mehr')) };
    const scale = { ...newScale('k1'), title: 'Haltung', steps: ['Feind', 'Neutral', 'Freund'] };
    const tpl = { ...tpl0, content: doc(h('Kopf'), { type: 'scale', attrs: { scale } }, p('Vorgabe'), h('Ziele'), h('Geheimnisse')) };
    const r = syncFromTemplate(tpl, page, id, 9);
    expect(r.changes).toBe(2);
    expect(r.page.content.content?.map((x) => x.type)).toEqual(['heading', 'scale', 'paragraph', 'heading', 'paragraph', 'heading']);
    expect(r.page.content.content?.[2]).toEqual(p('Eigener Text'));
    expect(r.page.content.content?.[5]).toEqual(h('Geheimnisse'));
  });

  it('übernimmt Stufen einer vorhandenen Skala und behält die Wahl', () => {
    const scale = { ...newScale('k1'), steps: ['a', 'b', 'c'] };
    const tpl0 = { ...tplBase(), content: doc(h('Kopf'), { type: 'scale', attrs: { scale } }) };
    const page0 = pageFromTemplate(tpl0, { id: 'a', parentId: null, order: 1, now: 2 }, id);
    const page = { ...page0, content: doc(h('Kopf'), { type: 'scale', attrs: { scale: { ...scale, value: 1 } } }) };
    const tpl = { ...tpl0, content: doc(h('Kopf'), { type: 'scale', attrs: { scale: { ...scale, title: 'Ruf', steps: ['x', 'y', 'z', 'w'] } } }) };
    const out = syncFromTemplate(tpl, page, id, 9).page.content.content?.[1]?.attrs?.['scale'];
    expect(out).toMatchObject({ title: 'Ruf', steps: ['x', 'y', 'z', 'w'], value: 1 });
    expect(syncFromTemplate(tpl, { ...page, content: doc(h('Kopf'), { type: 'scale', attrs: { scale: out } }) }, id, 9).changes).toBe(0);
  });

  it('gleicht Reiter und Seitenleiste an, ohne Werte zu verlieren', () => {
    const tpl0 = { ...tplBase(), blocks: [{ id: 'f', kind: 'fields' as const, rows: [{ id: 'r1', name: 'Sitz', value: '' }] }] };
    const page0 = pageFromTemplate(tpl0, { id: 'a', parentId: null, order: 1, now: 2 }, id);
    const page: Page = { ...page0, blocks: page0.blocks.map((b) => (b.kind === 'fields' ? { ...b, rows: [{ ...b.rows[0]!, value: 'Hafen' }] } : b)) };
    const tpl: Page = {
      ...tpl0,
      tabs: [{ id: 't1', name: 'Ränge', content: doc(p('Rangliste')) }],
      blocks: [
        { id: 'f', kind: 'fields', rows: [{ id: 'r1', name: 'Sitz', value: '' }, { id: 'r2', name: 'Anführer', value: '' }] },
        { id: 's', kind: 'scale', ...newScale('k2') },
      ],
    };
    const r = syncFromTemplate(tpl, page, id, 9);
    expect(r.page.tabs.map((x) => x.name)).toEqual(['Ränge']);
    const fields = r.page.blocks[0];
    expect(fields?.kind === 'fields' && fields.rows.map((x) => [x.name, x.value])).toEqual([['Sitz', 'Hafen'], ['Anführer', '']]);
    expect(r.page.blocks[1]).toMatchObject({ kind: 'scale', key: 'k2', sourceId: 's' });
    expect(syncFromTemplate(tpl, r.page, id, 9).changes).toBe(0);
  });

  it('bringt einen neuen Kartenreiter mit seiner Karte mit', () => {
    const tpl0 = tplBase();
    const page = pageFromTemplate(tpl0, { id: 'a', parentId: null, order: 1, now: 2 }, id);
    const map = addPin({ ...EMPTY_MAP, file: 'bild.png', width: 100, height: 50 }, newPin({ id: 'p', x: 1, y: 2 }));
    const tpl: Page = { ...tpl0, tabs: [{ id: 'k', name: 'Karte', content: doc(), map }] };
    const r = syncFromTemplate(tpl, page, id, 9);
    expect(r.changes).toBe(1);
    expect(r.page.tabs[0]?.map).toEqual(map);
    expect(r.page.tabs[0]?.map).not.toBe(map);
    expect(syncFromTemplate(tpl, r.page, id, 9).changes).toBe(0);
  });

  it('findet nur lebende Seiten dieser Vorlage', () => {
    const a = { ...newPage({ id: 'a', parentId: null, order: 1, now: 1 }), kindIds: ['tpl'] };
    const b = { ...a, id: 'b', deletedAt: 5 };
    const c = { ...a, id: 'c', kindIds: ['x'] };
    expect(pagesOfTemplate([a, b, c], 'tpl').map((x) => x.id)).toEqual(['a']);
  });
});

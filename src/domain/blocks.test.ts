import { expect, it } from 'vitest';
import { blockSources, inlineBlock, replaceInlineBlock, replaceInlineBlockInPage, scaleKeyFixes, inlineBlockAttrs, inlineBlockId, type BlockData } from './blocks';
import { newScale } from './scale';
import type { DocNode, Page, SidebarBlock } from './types';

const meter = (id: string, value: number): BlockData => ({ id, kind: 'meter', style: 'bar', label: 'TP', value, max: 10 });
const scale = { ...newScale('s1'), title: 'Ruf' };
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const text: DocNode = { type: 'paragraph', content: [{ type: 'text', text: 'Hallo' }] };
const side: SidebarBlock = { id: 'f', kind: 'fields', rows: [] };
const page = (content: DocNode, tabs: Page['tabs'] = []) => ({ blocks: [side], content, tabs });

it('findet Blöcke der Seitenleiste, Skalen und Blöcke im Text, aber keine Einbettungen', () => {
  const p = page(
    doc(text, { type: 'wwBlock', attrs: { data: meter('m', 3) } }, { type: 'wwBlock', attrs: { data: { id: 'e', kind: 'embed' } } }),
    [{ id: 't', name: 'Reiter', content: doc({ type: 'scale', attrs: { scale } }) }],
  );
  expect(blockSources(p).map((b) => b.id)).toEqual(['f', 'm', 's1']);
  expect(inlineBlock(p, 'm')?.kind).toBe('meter');
  expect(inlineBlock(p, 'f')).toBeUndefined();
  expect(inlineBlock(p, 'e')).toBeUndefined();
});

it('ersetzt nur die Daten des einen Blocks und lässt den Text, wie er ist', () => {
  const d = doc(text, { type: 'wwColumns', content: [{ type: 'wwColumn', content: [{ type: 'wwBlock', attrs: { data: meter('m', 3) } }] }] });
  const next = replaceInlineBlock(d, 'm', meter('m', 7))!;
  expect(next.content?.[0]).toBe(text);
  expect((next.content?.[1]?.content?.[0]?.content?.[0]?.attrs?.data as { value: number }).value).toBe(7);
  expect(replaceInlineBlock(d, 'fehlt', meter('fehlt', 1))).toBeNull();
  // Falsche Art: nichts ändern.
  expect(replaceInlineBlock(d, 'm', { id: 'm', kind: 'fields', rows: [] })).toBeNull();
});

it('ersetzt eine Skala nach ihrem Schlüssel – auch in einem Reiter', () => {
  const p = page(doc(text), [{ id: 't', name: 'Reiter', content: doc({ type: 'scale', attrs: { scale } }) }]);
  const next = replaceInlineBlockInPage(p, 's1', { ...scale, kind: 'scale', id: 's1', value: 2 })!;
  expect(next.content).toBe(p.content);
  expect(next.tabs[0]?.content.content?.[0]?.attrs?.scale).toEqual({ ...scale, value: 2 });
  expect(replaceInlineBlockInPage(p, 'f', { ...side })).toBeNull();
});

it('ändert nichts, wenn dieselbe Kennung doppelt im Text steht', () => {
  const twice = page(doc({ type: 'wwBlock', attrs: { data: meter('m', 1) } }, { type: 'wwBlock', attrs: { data: meter('m', 2) } }));
  expect(replaceInlineBlockInPage(twice, 'm', meter('m', 5))).toBeNull();
});

it('gibt leeren und doppelten Skalen-Schlüsseln einen neuen, die erste behält ihren', () => {
  let n = 0;
  const ids = () => `neu${++n}`;
  expect(scaleKeyFixes(['a', 'b', 'a', '', 'b'], ids)).toEqual([null, null, 'neu1', 'neu2', 'neu3']);
  expect(scaleKeyFixes(['a', 'b'], ids)).toEqual([null, null]);
});

it('vergibt keinen Schlüssel, der auf der Seite schon steht', () => {
  const queue = ['b', 'c'];
  expect(scaleKeyFixes(['', 'b'], () => queue.shift() ?? 'x')).toEqual(['c', null]);
});

it('liefert die Attribute und die Kennung eines Blocks im Text', () => {
  const sc = { ...newScale('s1'), title: 'Haltung', value: 2 };
  const asBlock: BlockData = { ...sc, kind: 'scale', id: 's1' };
  expect(inlineBlockAttrs('scale', 's1', asBlock)).toEqual({ scale: { key: 's1', title: 'Haltung', steps: sc.steps, value: 2, from: sc.from, to: sc.to } });
  expect(inlineBlockAttrs('wwBlock', 'b1', asBlock)).toEqual({ data: { ...asBlock, id: 'b1' } });
  expect(inlineBlockAttrs('scale', 's1', { kind: 'embed', id: 'e' })).toBeNull();
  expect(inlineBlockId('scale', { scale: sc })).toBe('s1');
  expect(inlineBlockId('scale', { scale: { ...sc, key: '' } })).toBeNull();
  expect(inlineBlockId('wwBlock', { data: { kind: 'embed', id: 'e' } })).toBeNull();
  expect(inlineBlockId('paragraph', {})).toBeNull();
});

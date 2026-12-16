import { describe, expect, it } from 'vitest';
import { chunkHashOf, docSection, docTextLength, missingBlobs, reviveRulesChunk, reviveRulesIndex, rulesBlobUrl, unusedBlobs } from './rulesClient';
import { RULES_FORMAT, type RulesIndex, type RulesRelease } from './rulesPackage';
import type { DocNode } from './types';
import { FULL_WORLD } from './__fixtures__/rulesWorld';

const h = (c: string): string => c.repeat(64);

describe('Regelpaket in der App lesen', () => {
  it('Verzeichnis übersteht JSON unverändert, Kaputtes fällt einzeln weg', () => {
    const index: RulesIndex = { format: RULES_FORMAT, at: 5, pages: FULL_WORLD, chunks: [{ hash: h('a'), bytes: 10 }], license: null };
    const back = reviveRulesIndex(JSON.parse(JSON.stringify(index)));
    expect(back).toEqual(JSON.parse(JSON.stringify(index)));
    const broken = reviveRulesIndex({ ...index, pages: [{ id: '' }, { id: 'x', area: 'lore' }, null, FULL_WORLD[0], FULL_WORLD[0]], chunks: [{ hash: 'kurz' }] });
    expect(broken?.pages).toHaveLength(1);
    expect(broken?.chunks).toEqual([]);
    expect(reviveRulesIndex({ format: 99, pages: [] })).toBeNull();
    expect(reviveRulesIndex(null)).toBeNull();
  });

  it('Textstück: Dokumente und Werte, Unbrauchbares fällt weg', () => {
    const chunk = reviveRulesChunk({
      format: RULES_FORMAT,
      texts: { a: { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hallo', marks: [{ type: 'bold' }, 3] }] }] }, facts: [['Grad', '1'], ['kaputt']] }, b: { doc: 'nein' } },
    });
    expect(Object.keys(chunk?.texts ?? {})).toEqual(['a']);
    expect(chunk?.texts['a']?.facts).toEqual([['Grad', '1']]);
    expect(chunk?.texts['a']?.doc.content?.[0]?.content?.[0]?.marks).toEqual([{ type: 'bold' }]);
    expect(reviveRulesChunk({ format: RULES_FORMAT })).toBeNull();
  });

  it('Adressen, Stücke, fehlende und unbenutzte Blobs', () => {
    expect(rulesBlobUrl({ table: 't1', player: 'p 1', key: 'k&' }, h('b'))).toBe(`/api/t/t1/regeln/${h('b')}?p=p%201&s=k%26`);
    const index: RulesIndex = { format: RULES_FORMAT, at: 0, pages: [{ ...FULL_WORLD[0]!, chunk: 0 }, FULL_WORLD[1]!], chunks: [{ hash: h('c'), bytes: 1 }], license: null };
    expect(chunkHashOf(index, FULL_WORLD[0]!.id)).toBe(h('c'));
    expect(chunkHashOf(index, FULL_WORLD[1]!.id)).toBeNull();
    const rel: RulesRelease = { index: h('a'), at: 1, pages: 2, bytes: 3, blobs: [h('a'), h('c')] };
    expect(missingBlobs(rel, new Set([h('c')]))).toEqual([h('a')]);
    expect(unusedBlobs([h('a'), h('d')], [rel, null])).toEqual([h('d')]);
  });
});

const p = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const text = (s: string): DocNode => ({ type: 'text', text: s });
const bold = (s: string): DocNode => ({ type: 'text', text: s, marks: [{ type: 'bold' }] });
const heading = (level: number, s: string): DocNode => ({ type: 'heading', attrs: { level }, content: [text(s)] });

describe('Abschnitt einer eingebetteten Fähigkeit', () => {
  const doc: DocNode = {
    type: 'doc',
    content: [
      p(text('Einleitung')),
      p(bold('Nebelblick:'), text(' Du siehst im Dunkeln.')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('Punkt'))] }] },
      p(bold('Nebelgabe.'), text(' Wähle eine Gabe.')),
      heading(2, 'Merkmale'),
      heading(3, 'Sturmzeichen'),
      p(text('Ein Zeichen.')),
      heading(4, 'Unterpunkt'),
      p(text('Mehr.')),
      heading(3, 'Weiter'),
    ],
  };

  it('fetter Absatz samt Liste bis zum nächsten fetten Anfang', () => {
    const s = docSection(doc, 'Nebelblick');
    expect(s?.content?.map((n) => n.type)).toEqual(['paragraph', 'bulletList']);
    expect(docSection(doc, 'nebelgabe')?.content).toHaveLength(1);
  });

  it('Überschrift bis zur nächsten gleicher Ebene; Unbekanntes = null', () => {
    const s = docSection(doc, 'Sturmzeichen');
    expect(s?.content?.map((n) => n.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(docSection(doc, 'Gibt es nicht')).toBeNull();
    expect(docSection(doc, '')).toBeNull();
    expect(docTextLength({ type: 'doc', content: [p(text('abc')), p({ type: 'pageLink', attrs: { label: 'de' } })] })).toBe(6);
  });
});

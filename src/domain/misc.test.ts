import { describe, expect, it } from 'vitest';
import { excerpt, linkedIds, mentionedIn, plainText, relabelLinks } from './links';
import { arcPath, clampMeter, fraction, symbolClick } from './meter';
import { newPage, pageFromTemplate } from './pages';
import { normalize, pushRecent, searchPages } from './search';
import type { DocNode, Page } from './types';

const link = (id: string, label: string): DocNode => ({ type: 'pageLink', attrs: { id, label } });
const para = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const text = (t: string): DocNode => ({ type: 'text', text: t });

function pageWith(id: string, title: string, content: DocNode[]): Page {
  return { ...newPage({ id, parentId: null, order: 0, now: 1, title }), content: { type: 'doc', content } };
}

describe('Verweise', () => {
  const a = pageWith('a', 'Turm', [para(text('Liegt bei '), link('b', 'Fluss'))]);
  const b = pageWith('b', 'Fluss', [para(text('Fließt.'))]);
  const c = pageWith('c', 'Brücke', [{ type: 'secret', content: [para(link('b', 'Fluss'))] }]);

  it('findet Verweise, auch in Geheimnissen', () => {
    expect([...linkedIds(a.content)]).toEqual(['b']);
    expect(mentionedIn([a, b, c], 'b').map((p) => p.id)).toEqual(['c', 'a']);
  });

  it('ignoriert Seiten im Papierkorb', () => {
    expect(mentionedIn([{ ...a, deletedAt: 5 }, b], 'b')).toEqual([]);
  });

  it('macht reinen Text und Auszüge', () => {
    expect(plainText(a.content)).toBe('Liegt bei Fluss');
    expect(plainText(c.content, { skipSecrets: true })).toBe('');
    const long = pageWith('x', 'X', [para(text('Wort '.repeat(100)))]);
    expect(excerpt(long.content, 50).endsWith('…')).toBe(true);
  });

  it('beschriftet Verweise nach Umbenennen neu', () => {
    const out = relabelLinks(a.content, 'b', 'Strom');
    expect(plainText(out!)).toBe('Liegt bei Strom');
    expect(relabelLinks(a.content, 'zzz', 'X')).toBeNull();
  });
});

describe('Suche', () => {
  const pages = [
    pageWith('1', 'Hafenstadt', []),
    pageWith('2', 'Alte Straße', [para(text('Hier liegt der Hafen im Norden'))]),
    pageWith('3', 'Hafen', []),
    { ...pageWith('4', 'Hafenmeister', []), deletedAt: 3 },
  ];

  it('normalisiert', () => {
    expect(normalize('Straße Öl')).toBe('strasse ol');
  });

  it('ordnet Titel vor Text und lässt den Papierkorb aus', () => {
    const hits = searchPages(pages, 'hafen');
    expect(hits.map((h) => h.page.id)).toEqual(['3', '1', '2']);
    expect(hits[2]?.snippet).toContain('Hafen');
  });

  it('findet über mehrere Wörter und Umlaute', () => {
    expect(searchPages(pages, 'strasse norden').map((h) => h.page.id)).toEqual(['2']);
    expect(searchPages(pages, '   ')).toEqual([]);
  });

  it('merkt zuletzt Besuchtes', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b', 3)).toEqual(['b', 'a', 'c']);
    expect(pushRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});

describe('Meter', () => {
  it('begrenzt Werte', () => {
    expect(clampMeter(12, 10, 'bar')).toEqual({ value: 10, max: 10 });
    expect(clampMeter(-1, 0, 'bar')).toEqual({ value: 0, max: 1 });
    expect(clampMeter(2.6, 99, 'rating')).toEqual({ value: 3, max: 20 });
    expect(fraction(5, 0)).toBe(0);
    expect(fraction(3, 4)).toBe(0.75);
  });

  it('zeichnet Bögen', () => {
    expect(arcPath(50, 50, 40, 0, 0)).toBe('');
    expect(arcPath(50, 50, 40, -90, 90)).toBe('M 10 50 A 40 40 0 0 1 90 50');
    expect(arcPath(50, 50, 40, 0, 360).split('A')).toHaveLength(3);
  });

  it('Symbolklick setzt und nimmt zurück', () => {
    expect(symbolClick(2, 4)).toBe(4);
    expect(symbolClick(4, 4)).toBe(3);
  });
});

describe('Vorlagen', () => {
  it('übernimmt Inhalt und Seitenleiste mit neuen IDs', () => {
    const tpl: Page = {
      ...pageWith('t', 'Ort', [para(text('Lage:'))]),
      isTemplate: true,
      icon: 'castle',
      blocks: [{ id: 'f', kind: 'fields', rows: [{ id: 'r', name: 'Größe', value: '' }] }],
    };
    let n = 0;
    const page = pageFromTemplate(tpl, { id: 'p', parentId: null, order: 0, now: 2 }, () => `x${++n}`);
    expect(page.isTemplate).toBe(false);
    expect(page.icon).toBe('castle');
    expect(page.title).toBe('');
    expect(plainText(page.content)).toBe('Lage:');
    expect(page.blocks[0]?.id).toBe('x1');
    expect(page.content).not.toBe(tpl.content);
  });
});

describe('Linke Leiste', () => {
  it('bleibt in ihren Grenzen', async () => {
    const { clampLeftWidth, LEFT_WIDTH } = await import('./layout');
    expect(clampLeftWidth(320)).toBe(320);
    expect(clampLeftWidth(50)).toBe(LEFT_WIDTH.min);
    expect(clampLeftWidth(5000)).toBe(LEFT_WIDTH.max);
    expect(clampLeftWidth(Number.NaN)).toBe(LEFT_WIDTH.default);
    // Schmales Fenster: die Seite behält Platz.
    expect(clampLeftWidth(500, 900)).toBe(420);
    expect(clampLeftWidth(500, 600)).toBe(LEFT_WIDTH.min);
  });
});

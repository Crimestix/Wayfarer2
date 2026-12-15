import { describe, expect, it } from 'vitest';
import { excerpt, linkedIds, linkLabel, mentionedIn, plainText, relabelLinks } from './links';
import { arcPath, clampMeter, fraction, symbolClick, wedgePath } from './meter';
import { fillFromTemplate, isBlankPage, newPage, pageFromTemplate } from './pages';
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

  it('zählt eingebettete Blöcke für „Wird erwähnt in“, aber nicht als @-Verweis', () => {
    const embed: DocNode = { type: 'wwBlock', attrs: { data: { id: 'e', kind: 'embed', source: { page: 'b', key: 'm' } } } };
    const inn: DocNode = { type: 'wwBlock', attrs: { data: { id: 'i', kind: 'inn', inn: { rooms: [], stays: [], rule: { source: { page: 'd', key: 's' } } } } } };
    const e = pageWith('e', 'Szene', [embed, inn]);
    expect([...linkedIds(e.content)]).toEqual([]);
    expect([...linkedIds(e.content, { embeds: true })].sort()).toEqual(['b', 'd']);
    expect(mentionedIn([a, b, e], 'b').map((p) => p.id)).toEqual(['e', 'a']);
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
    // Tortenstück: von der Mitte zum Bogen und zurück.
    expect(wedgePath(50, 50, 40, 0, 90)).toBe('M 50 50 L 50 10 A 40 40 0 0 1 90 50 Z');
    expect(wedgePath(50, 50, 40, 90, 90)).toBe('');
    expect(wedgePath(50, 50, 40, 0, 360).endsWith('Z')).toBe(true);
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

describe('Reiter und Seitenart', () => {
  it('legt Reiter an, benennt, verschiebt und löscht sie', async () => {
    const t = await import('./pages');
    let p = newPage({ id: 'p', parentId: null, order: 1, now: 1 });
    p = t.addTab(p, 'a', t.nextTabName(p));
    p = t.addTab(p, 'b', t.nextTabName(p));
    expect(p.tabs.map((x) => x.name)).toEqual(['Neuer Reiter', 'Neuer Reiter 2']);
    p = t.renameTab(p, 'b', 'Karte');
    p = t.moveTab(p, 'b', -1);
    expect(p.tabs.map((x) => x.id)).toEqual(['b', 'a']);
    expect(t.moveTab(p, 'b', -1)).toBe(p);
    const doc: DocNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
    p = t.setTabDoc(p, 'a', doc);
    expect(t.tabDoc(p, 'a')).toBe(doc);
    expect(t.isEmptyDoc(t.tabDoc(p, 'b'))).toBe(true);
    expect(t.isEmptyDoc(doc)).toBe(false);
    expect(t.pageDocs(p)).toHaveLength(3);
    p = t.removeTab(p, 'a');
    // Ein gelöschter Reiter darf nie die Hauptseite überschreiben.
    expect(t.setTabDoc(p, 'a', doc)).toBe(p);
    expect(t.validTab(p, 'a')).toBeNull();
  });

  it('übernimmt die Seitenart aus der Vorlage', async () => {
    const t = await import('./pages');
    const tpl = t.addTab({ ...newPage({ id: 'tpl', parentId: null, order: 1, now: 1, isTemplate: true }), title: 'Stadt' }, 'x', 'Karte');
    let n = 0;
    const page = pageFromTemplate(tpl, { id: 'p', parentId: null, order: 1, now: 2 }, () => `n${++n}`);
    expect(page.kindIds).toEqual(['tpl']);
    expect(page.tabs.map((x) => x.name)).toEqual(['Karte']);
    expect(page.tabs[0]?.id).not.toBe('x');
    const get = (id: string) => (id === 'tpl' ? tpl : undefined);
    expect(t.kindOf(page, get)?.title).toBe('Stadt');
    expect(t.kindOf({ ...page, kindIds: ['weg'] }, get)).toBeUndefined();
    expect(t.kindOf(page, () => ({ ...tpl, deletedAt: 5 }))).toBeUndefined();
  });

  it('findet Verweise auch in weiteren Reitern', () => {
    const link: DocNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'pageLink', attrs: { id: 'ziel', label: 'Z' } }] }] };
    const a = { ...newPage({ id: 'a', parentId: null, order: 1, now: 1 }), tabs: [{ id: 't', name: 'R', content: link }] };
    expect(mentionedIn([a], 'ziel').map((x) => x.id)).toEqual(['a']);
  });
});

describe('Leere Seite aus Vorlage füllen', () => {
  const ids = () => { let n = 0; return () => `n${++n}`; };
  const text: DocNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Gerüst' }] }] };
  const template: Page = { ...newPage({ id: 't', parentId: null, order: 1, now: 1, title: 'Muster', isTemplate: true, icon: 'castle' }), content: text, blocks: [{ id: 'b', kind: 'fields', title: '', rows: [{ id: 'r', name: 'Größe', value: '' }] } as Page['blocks'][number]] };

  it('leer ist nur, was weder Text noch Seitenleiste, Banner, Reiter oder Art hat', () => {
    const page = newPage({ id: 'p', parentId: null, order: 1, now: 1, title: 'Titel zählt nicht' });
    expect(isBlankPage(page)).toBe(true);
    expect(isBlankPage({ ...page, content: text })).toBe(false);
    expect(isBlankPage({ ...page, kindIds: ['t'] })).toBe(false);
    expect(isBlankPage(template)).toBe(false);
  });

  it('füllt Text, Seitenleiste und Art, behält Titel und Stelle', () => {
    const page = { ...newPage({ id: 'p', parentId: 'x', order: 3, now: 1, title: 'Mein Titel' }), aliases: ['Zweit'] };
    const filled = fillFromTemplate(page, template, ids(), 9);
    expect(filled.title).toBe('Mein Titel');
    expect(filled.parentId).toBe('x');
    expect(filled.aliases).toEqual(['Zweit']);
    expect(filled.icon).toBe('castle');
    expect(filled.kindIds).toEqual(['t']);
    expect(filled.content).toEqual(text);
    expect(filled.blocks).toHaveLength(1);
    expect(filled.blocks[0]?.id).not.toBe('b');
    expect(isBlankPage(filled)).toBe(false);
  });

  it('eine Seite mit Karte, aber ohne Text ist leer; die Karte bleibt beim Füllen', () => {
    const empty: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] };
    const map = { id: 'm', name: 'Karte', content: empty, map: {} } as unknown as Page['tabs'][number];
    const page = { ...newPage({ id: 'p', parentId: null, order: 1, now: 1 }), tabs: [map] };
    expect(isBlankPage(page)).toBe(true);
    expect(isBlankPage({ ...page, tabs: [{ ...map, content: text }] })).toBe(false);
    const filled = fillFromTemplate(page, template, ids(), 9);
    expect(filled.tabs[0]).toBe(map);
    expect(filled.content).toEqual(text);
  });

  it('fasst eine beschriebene Seite nie an', () => {
    const page = { ...newPage({ id: 'p', parentId: null, order: 1, now: 1 }), content: text };
    expect(fillFromTemplate(page, template, ids(), 9)).toBe(page);
  });
});

describe('Bereich beim Laden', () => {
  it('alte Seiten ohne Bereich stehen in der Welt, Unbekanntes auch', async () => {
    const { revivePage } = await import('../storage/store');
    expect(revivePage({ id: 'a', title: 'Flinkzahn' })?.area).toBeNull();
    expect(revivePage({ id: 'a', area: 'bestiary' })?.area).toBe('bestiary');
    expect(revivePage({ id: 'a', area: 'xyz' })?.area).toBeNull();
    expect(revivePage({ id: 'a', area: 7 })?.area).toBeNull();
  });

  it('Vorlage und Geschichte gehen vor', async () => {
    const { revivePage } = await import('../storage/store');
    const { sectionOf } = await import('./tree');
    const tpl = revivePage({ id: 'a', area: 'bestiary', isTemplate: true });
    expect(tpl?.area).toBeNull();
    expect(tpl && sectionOf(tpl)).toBe('templates');
    const story = revivePage({ id: 'b', area: 'rules', story: true });
    expect(story?.area).toBeNull();
    expect(story && sectionOf(story)).toBe('story');
  });
});

describe('Beschriftung eines Verweises', () => {
  it('zeigt den aktuellen Titel – außer klein und gebeugt im Satz geschrieben', () => {
    expect(linkLabel('Gepackt', 'gepackt')).toBe('gepackt');
    expect(linkLabel('Gepackt', 'gepackte')).toBe('gepackte');
    expect(linkLabel('Verängstigt', 'verängstigten')).toBe('verängstigten');
    // Groß geschrieben (wie beim Anlegen eines Verweises) oder etwas anderes: der Titel.
    expect(linkLabel('Gepackt (Zustand)', 'Gepackt')).toBe('Gepackt (Zustand)');
    expect(linkLabel('Hans', 'hansa')).toBe('Hans');
    expect(linkLabel('Gepackt', 'gefesselt')).toBe('Gepackt');
    expect(linkLabel('Gepackt', '')).toBe('Gepackt');
    expect(linkLabel('Gepackt', undefined)).toBe('Gepackt');
  });
});

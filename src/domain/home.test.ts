import { describe, expect, it } from 'vitest';
import {
  EMPTY_LAYOUT,
  autoCategories,
  categoryIcon,
  categoryName,
  categoryPages,
  moveItem,
  newCategory,
  reviveLayout,
  shownQuickLinks,
  toggleQuickLink,
} from './home';
import { newPage } from './pages';
import { buildTree } from './tree';

const page = (id: string, parentId: string | null, order: number, extra: Partial<ReturnType<typeof newPage>> = {}) => ({
  ...newPage({ id, parentId, order, now: 1, title: id }),
  ...extra,
});

const pages = [
  page('Wesen', null, 1, { isTemplate: true, icon: 'user' }),
  page('Ort', null, 2, { isTemplate: true, icon: 'castle' }),
  page('Leer', null, 3, { isTemplate: true }),
  page('Orte', null, 1),
  page('Stadt', 'Orte', 1, { kindId: 'Ort' }),
  page('Gasse', 'Stadt', 1),
  page('Bert', 'Stadt', 2, { kindId: 'Wesen' }),
  page('Anna', null, 2, { kindId: 'Wesen' }),
  page('Weg', 'Orte', 3, { kindId: 'Wesen', deletedAt: 5 }),
];
const tree = buildTree(pages);
const get = (id: string) => tree.get(id);
const ids = (ps: { id: string }[]) => ps.map((p) => p.id);

describe('Startseite', () => {
  it('schlägt je Seitenart mit Seiten eine Kategorie vor', () => {
    const cats = autoCategories(pages, tree);
    expect(cats.map((c) => c.kinds)).toEqual([['Wesen'], ['Ort']]);
    expect(cats.map((c) => categoryName(c, get))).toEqual(['Wesen', 'Ort']);
    expect(categoryIcon(cats[0]!, get)).toBe('user');
  });

  it('sammelt Seiten nach Seitenart, überall oder nur unter einer Seite', () => {
    const people = { ...newCategory('a'), name: 'Personen', kinds: ['Wesen'] };
    expect(ids(categoryPages(people, pages, tree))).toEqual(['Anna', 'Bert']);
    expect(ids(categoryPages({ ...people, placeId: 'Orte' }, pages, tree))).toEqual(['Bert']);
  });

  it('nimmt ohne Seitenart alles unter der Seite', () => {
    const cat = { ...newCategory('b'), placeId: 'Orte' };
    expect(ids(categoryPages(cat, pages, tree))).toEqual(['Bert', 'Gasse', 'Stadt']);
    expect(categoryName(cat, get)).toBe('Orte');
    expect(categoryPages(newCategory('c'), pages, tree)).toEqual([]);
    expect(categoryPages({ ...cat, placeId: 'Weg' }, pages, tree)).toEqual([]);
  });

  it('verwaltet Schnelllinks', () => {
    expect(toggleQuickLink(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleQuickLink(['a', 'b'], 'a')).toEqual(['b']);
    expect(ids(shownQuickLinks(['Gasse', 'Weg', 'fehlt'], tree))).toEqual(['Gasse']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a'], 0, 1)).toEqual(['a']);
  });

  it('liest gespeicherte Einstellungen fehlertolerant, auch die frühere Fassung', () => {
    expect(reviveLayout(null)).toEqual(EMPTY_LAYOUT);
    const l = reviveLayout({ quickLinks: ['a', 'a', 3], home: { title: 'T', categories: [{ id: 'x', kinds: ['k', 'k', 2], icon: 5 }, 'kaputt'] } });
    expect(l.quickLinks).toEqual(['a']);
    expect(l.home).toEqual({ title: 'T', subtitle: '', categories: [{ id: 'x', name: '', icon: '', kinds: ['k'], placeId: null }] });
    const old = reviveLayout({ home: { tiles: [{ pageId: 'p', label: 'Städte', icon: null, templateId: null }] } });
    expect(old.home.categories).toEqual([{ id: 'k0', name: 'Städte', icon: '', kinds: [], placeId: 'p' }]);
  });
});

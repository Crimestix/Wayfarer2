import { describe, expect, it } from 'vitest';
import {
  EMPTY_LAYOUT,
  addToCategory,
  categoriesOf,
  categoryIcon,
  categoryName,
  categoryPages,
  moveItem,
  newCategory,
  removeFromCategory,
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
  it('zeigt die zugeordneten Seiten nach Titel, ohne Papierkorb und Vorlagen', () => {
    const cat = { ...newCategory('a'), pageIds: ['Bert', 'Anna', 'Weg', 'Wesen', 'fehlt'] };
    expect(ids(categoryPages(cat, get))).toEqual(['Anna', 'Bert']);
  });

  it('nimmt Name und Symbol der Vorlage, wenn nichts eingetragen ist', () => {
    const cat = { ...newCategory('a'), templateId: 'Wesen' };
    expect(categoryName(cat, get)).toBe('Wesen');
    expect(categoryIcon(cat, get)).toBe('user');
    expect(categoryName({ ...cat, name: ' Personen ' }, get)).toBe('Personen');
    expect(categoryName(newCategory('b'), get)).toBe('Ohne Namen');
  });

  it('ordnet Seiten zu und wieder ab', () => {
    let cats = [newCategory('a'), newCategory('b')];
    cats = addToCategory(cats, 'a', ['Anna', 'Bert']);
    cats = addToCategory(cats, 'a', ['Anna']);
    expect(cats[0]!.pageIds).toEqual(['Anna', 'Bert']);
    expect(categoriesOf(cats, 'Anna').map((c) => c.id)).toEqual(['a']);
    cats = removeFromCategory(cats, 'a', ['Anna']);
    expect(cats[0]!.pageIds).toEqual(['Bert']);
  });

  it('verwaltet Schnelllinks', () => {
    expect(toggleQuickLink(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleQuickLink(['a', 'b'], 'a')).toEqual(['b']);
    expect(ids(shownQuickLinks(['Gasse', 'Weg', 'fehlt'], tree))).toEqual(['Gasse']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a'], 0, 1)).toEqual(['a']);
  });

  it('liest gespeicherte Einstellungen fehlertolerant', () => {
    expect(reviveLayout(null)).toEqual(EMPTY_LAYOUT);
    const l = reviveLayout({ quickLinks: ['a', 'a', 3], home: { title: 'T', categories: [{ id: 'x', pageIds: ['p', 'p', 2], icon: 5 }, 'kaputt'] } });
    expect(l.quickLinks).toEqual(['a']);
    expect(l.home).toEqual({ title: 'T', subtitle: '', categories: [{ id: 'x', name: '', icon: '', templateId: null, placeId: null, pageIds: ['p'] }] });
  });

  it('übernimmt frühere Fassungen als feste Seitenlisten', () => {
    const byKind = reviveLayout({ home: { categories: [{ id: 'x', kinds: ['Wesen'], placeId: null }] } }, pages);
    expect(byKind.home.categories[0]).toMatchObject({ templateId: 'Wesen', pageIds: ['Bert', 'Anna'] });
    const tiles = reviveLayout({ home: { tiles: [{ pageId: 'Orte', label: 'Städte', icon: null, templateId: null }] } }, pages);
    expect(tiles.home.categories[0]).toMatchObject({ name: 'Städte', placeId: 'Orte', templateId: null });
    expect([...tiles.home.categories[0]!.pageIds].sort()).toEqual(['Bert', 'Gasse', 'Stadt']);
  });
});

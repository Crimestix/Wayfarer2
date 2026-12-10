import { describe, expect, it } from 'vitest';
import {
  EMPTY_LAYOUT,
  addToCategory,
  categoriesOf,
  categoryIcon,
  categoryName,
  categoryPages,
  handSummaryText,
  categoryEffectLines,
  categoryMembers,
  changeCategories,
  joinCategory,
  keepMembersOnPurge,
  leaveCategory,
  undoCategoryChange,
  undoJoin,
  undoLeave,
  moveItem,
  newCategory,
  removeFromCategory,
  reviveLayout,
  shownQuickLinks,
  toggleQuickLink,
} from './home';
import { newPage } from './pages';
import { buildTree, purgeCleanup, purgeKindLoss } from './tree';

const page = (id: string, parentId: string | null, order: number, extra: Partial<ReturnType<typeof newPage>> = {}) => ({
  ...newPage({ id, parentId, order, now: 1, title: id }),
  ...extra,
});

const pages = [
  page('Wesen', null, 1, { isTemplate: true, icon: 'user' }),
  page('Ort', null, 2, { isTemplate: true, icon: 'castle' }),
  page('Leer', null, 3, { isTemplate: true }),
  page('Orte', null, 1),
  page('Stadt', 'Orte', 1, { kindIds: ['Ort'] }),
  page('Gasse', 'Stadt', 1),
  page('Bert', 'Stadt', 2, { kindIds: ['Wesen'] }),
  page('Anna', null, 2, { kindIds: ['Wesen'] }),
  page('Weg', 'Orte', 3, { kindIds: ['Wesen'], deletedAt: 5 }),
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

describe('Kategorie zuordnen und herausnehmen', () => {
  const world = [
    {
      ...page('Hafenort', null, 1, { isTemplate: true }),
      blocks: [{ id: 'tb', kind: 'fields' as const, rows: [{ id: 'tr', name: 'Einwohner', value: '' }] }],
    },
    page('Fischerdorf', 'Hafenort', 1, { isTemplate: true }),
    page('Alt', null, 1),
    page('Neu', null, 2),
    page('Klein', null, 3, { kindIds: ['Fischerdorf'] }),
  ];
  const get = (id: string) => world.find((p) => p.id === id);
  let n = 0;
  const makeId = () => `n${n++}`;
  const withKind = { ...newCategory('k'), templateId: 'Hafenort', pageIds: ['Alt'] };
  const byHand = { ...newCategory('h'), name: 'Merkliste', pageIds: ['Alt'] };

  it('mit Vorlage vergibt das Zuordnen die Art und lässt die Handliste, wie sie ist', () => {
    const join = joinCategory([withKind], 'k', [get('Neu')!], get, makeId, 5);
    expect(join.categories[0]?.pageIds).toEqual(['Alt']);
    expect(join.changed.map((p) => [p.id, p.kindIds])).toEqual([['Neu', ['Hafenort']]]);
    expect(join.changed[0]?.blocks).toHaveLength(1);
    expect(join.changed[0]?.content).toEqual(get('Neu')!.content);
    const after = (id: string) => join.changed.find((p) => p.id === id) ?? get(id);
    const back = undoJoin(join.categories, join.undo, after, 6);
    expect(back.changed.map((p) => [p.id, p.kindIds, p.blocks.length])).toEqual([['Neu', [], 0]]);
  });

  it('ohne Vorlage kommt die Seite in die Handliste und lässt sich wieder herausnehmen', () => {
    const join = joinCategory([byHand], 'h', [get('Alt')!, get('Neu')!], get, makeId, 5);
    expect(join.changed).toEqual([]);
    expect(join.categories[0]?.pageIds).toEqual(['Alt', 'Neu']);
    expect(join.undo.addedIds).toEqual(['Neu']);
    expect(undoJoin(join.categories, join.undo, get, 6).categories[0]?.pageIds).toEqual(['Alt']);
    expect(handSummaryText(byHand, ['Alt', 'Neu'], 'Merkliste')).toBe('1 Seite kommt in die Kategorie „Merkliste“ (1 weitere steht schon drin). An den Seiten selbst ändert sich nichts.');
    expect(handSummaryText(byHand, [], 'Merkliste')).toBe('Noch keine Seite gewählt.');
  });

  it('Herausnehmen wählt bei einer Kategorie mit Vorlage die Art oder Unterart ab, Felder bleiben', () => {
    const out = leaveCategory([withKind], 'k', ['Alt', 'Klein'], get, 9);
    expect(out.categories[0]?.pageIds).toEqual([]);
    expect(out.changed.map((p) => [p.id, p.kindIds])).toEqual([['Klein', []]]);
    const none = leaveCategory([byHand], 'h', ['Klein'], get, 9);
    expect(none.categories).toEqual([byHand]);
    expect(none.changed).toEqual([]);
    // Zurücknehmen: Handliste und Unterart sind wieder da.
    const after = (id: string) => out.changed.find((p) => p.id === id) ?? get(id);
    const back = undoLeave(out.categories, out.undo, after, 10);
    expect(back.categories[0]?.pageIds).toEqual(['Alt']);
    expect(back.changed.map((p) => [p.id, p.kindIds])).toEqual([['Klein', ['Fischerdorf']]]);
  });

  describe('Dialog „Kategorien …“ an einer Seite mit Unterseiten', () => {
    const land = [
      ...world,
      page('Reich', null, 4, { kindIds: ['Hafenort'] }),
      page('Kind1', 'Reich', 1),
      page('Kind2', 'Reich', 2, { kindIds: ['Fischerdorf'] }),
    ];
    const lget = (id: string) => land.find((p) => p.id === id);
    const cats = [{ ...newCategory('k'), templateId: 'Hafenort' }, { ...newCategory('h'), name: 'Merkliste' }];
    const below = ['Kind1', 'Kind2'];

    it('ein unverändertes Häkchen an einer Kategorie mit Vorlage gibt den Unterseiten keine Art', () => {
      const change = changeCategories(cats, 'Reich', below, new Set(['k']), new Set(['k', 'h']), lget, makeId, 5);
      expect(change.changed).toEqual([]);
      expect(change.categories[1]?.pageIds).toEqual(['Reich', 'Kind1', 'Kind2']);
      expect(categoryEffectLines(change.effects)).toEqual([]);
    });

    it('neu angekreuzt: sagt vorher, was geschieht, und lässt sich zurücknehmen', () => {
      const change = changeCategories(cats, 'Alt', [], new Set(), new Set(['k']), lget, makeId, 5);
      expect(categoryEffectLines(change.effects)).toEqual(['1 Seite bekommt die Art Hafenort; fehlende Felder der Seitenleiste kommen dazu, der Text bleibt.']);
      expect(categoryEffectLines(change.effects, true)).toEqual(['1 Seite hat jetzt die Art Hafenort.']);
      expect(change.changed.map((p) => [p.id, p.kindIds, p.blocks.length])).toEqual([['Alt', ['Hafenort'], 1]]);
      const after = (id: string) => change.changed.find((p) => p.id === id) ?? lget(id);
      const back = undoCategoryChange(change.categories, change.undo, after, 6);
      expect(back.changed.map((p) => [p.id, p.kindIds, p.blocks.length])).toEqual([['Alt', [], 0]]);
    });

    it('abgewählt samt Unterseiten: nennt die Zahl und gibt beim Zurücknehmen jede Unterart zurück', () => {
      const change = changeCategories(cats, 'Reich', below, new Set(['k']), new Set(), lget, makeId, 5);
      expect(categoryEffectLines(change.effects)).toEqual(['2 Seiten verlieren die Art Hafenort (auch ihre Unterarten); Text und Felder bleiben.']);
      expect(change.changed.map((p) => [p.id, p.kindIds])).toEqual([['Reich', []], ['Kind2', []]]);
      const after = (id: string) => change.changed.find((p) => p.id === id) ?? lget(id);
      const back = undoCategoryChange(change.categories, change.undo, after, 6);
      expect(back.changed.map((p) => [p.id, p.kindIds])).toEqual([['Reich', ['Hafenort']], ['Kind2', ['Fischerdorf']]]);
    });
  });

  describe('endgültiges Löschen einer Vorlage', () => {
    const trashed = world.map((p) => (p.isTemplate ? { ...p, deletedAt: 3 } : p)).concat([page('Neu2', null, 5, { kindIds: ['Hafenort'] })]);

    it('die Kategorie behält ihre Seiten als Handliste', () => {
      const cat = { ...newCategory('k'), templateId: 'Hafenort', pageIds: ['Alt'] };
      const gone = ['Hafenort', 'Fischerdorf'];
      expect(purgeKindLoss(trashed, gone)).toBe(2);
      const kept = keepMembersOnPurge([cat, byHand], trashed, gone);
      expect(kept[0]).toMatchObject({ name: 'Hafenort', templateId: null, pageIds: ['Alt', 'Klein', 'Neu2'] });
      expect(kept[1]).toBe(byHand);
      const rest = trashed.filter((p) => !gone.includes(p.id)).map((p) => purgeCleanup(trashed, gone).find((c) => c.id === p.id) ?? p);
      const rget = (id: string) => rest.find((p) => p.id === id);
      expect(categoryMembers(kept[0]!, rest, rget).map((m) => m.page.id)).toEqual(['Alt', 'Klein', 'Neu2']);
    });

    it('verschwindet nur eine Unterart, bleiben ihre Seiten von Hand in der Kategorie der Oberart', () => {
      const cat = { ...newCategory('k'), templateId: 'Hafenort' };
      const kept = keepMembersOnPurge([cat], trashed, ['Fischerdorf']);
      expect(kept[0]).toMatchObject({ templateId: 'Hafenort', pageIds: ['Klein'] });
      expect(keepMembersOnPurge([cat], trashed, ['Alt'])).toEqual([cat]);
    });
  });
});

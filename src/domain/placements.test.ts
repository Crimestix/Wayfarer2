import { describe, expect, it } from 'vitest';
import { addAlias, aliasesText, cleanAliases, newPage, parseAliases, removeAlias, setAliases } from './pages';
import {
  addPlacement,
  buildPlacements,
  dropSlot,
  movePlacement,
  placeText,
  putPlacement,
  placementLabel,
  placementProblem,
  placementProblemText,
  placementTab,
  placementTabName,
  placesOf,
  removePlacement,
  renamePlacement,
  reorderPlacement,
  setPlacementTab,
} from './placements';
import { searchPages } from './search';
import { applyMove, buildTree, planMove, purgeCleanup, purgeIds, restore, rowKey, trash, visibleRows } from './tree';
import type { DocNode, Page } from './types';

// Erfundene Welt: Reich > (Stadt > Gasse), Wald > Lichtung ; Baumeister (oben) ; Vorlage: Ort
const doc = (s: string): DocNode => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: s }] }] });
function world(): Page[] {
  return [
    newPage({ id: 'reich', parentId: null, order: 0, now: 1, title: 'Reich' }),
    newPage({ id: 'stadt', parentId: 'reich', order: 0, now: 1, title: 'Stadt' }),
    newPage({ id: 'gasse', parentId: 'stadt', order: 0, now: 1, title: 'Gasse' }),
    newPage({ id: 'wald', parentId: null, order: 1, now: 1, title: 'Wald' }),
    newPage({ id: 'lichtung', parentId: 'wald', order: 0, now: 1, title: 'Lichtung' }),
    { ...newPage({ id: 'meister', parentId: null, order: 2, now: 1, title: 'Baumeister' }), tabs: [{ id: 'werk', name: 'Werke', content: doc('Brücke') }] },
    newPage({ id: 'ort', parentId: null, order: 0, now: 1, title: 'Ort', isTemplate: true }),
  ];
}
const put = (pages: Page[], ...changed: (Page | null)[]): Page[] => {
  const m = new Map(pages.map((p) => [p.id, p]));
  for (const c of changed) if (c) m.set(c.id, c);
  return [...m.values()];
};
const lookup = (pages: Page[]) => (id: string) => pages.find((p) => p.id === id);
const one = (pages: Page[], id: string) => pages.find((p) => p.id === id) as Page;
const rows = (pages: Page[], open: string[]) =>
  visibleRows(buildTree(pages), 'world', new Set(open), null, buildPlacements(pages)).map((r) => `${'  '.repeat(r.depth)}${r.placement ? '→' : ''}${r.placement ? placementLabel(r.page, r.placement) : r.page.title}`);

describe('Erscheint auch unter', () => {
  it('legt einen Verweis-Eintrag an, ohne die Seite zu bewegen oder zu kopieren', () => {
    const w = world();
    const meister = addPlacement(w, 'meister', 'stadt', { id: 'v1' }) as Page;
    expect(meister.parentId).toBeNull();
    expect(meister.placements).toEqual([{ id: 'v1', parentId: 'stadt', order: 1, label: '', tabId: null }]);
    const next = put(w, meister);
    expect(next).toHaveLength(w.length);
    expect(rows(next, ['reich', 'stadt'])).toEqual(['Reich', '  Stadt', '    Gasse', '    →Baumeister', 'Wald', 'Baumeister']);
    // Ohne die Verweis-Einträge bleibt der Baum genau wie bisher.
    expect(visibleRows(buildTree(next), 'world', new Set(['reich', 'stadt'])).map((r) => r.page.id)).toEqual(['reich', 'stadt', 'gasse', 'wald', 'meister']);
    expect(buildTree(next).children('stadt', 'world').map((p) => p.id)).toEqual(['gasse']);
  });

  it('gibt Verweis-Einträgen keine Unterseiten und eigene Schlüssel', () => {
    let w = world();
    w = put(w, addPlacement(w, 'wald', 'stadt', { id: 'v1' }));
    const r = visibleRows(buildTree(w), 'world', new Set(['reich', 'stadt', 'wald']), null, buildPlacements(w));
    const ref = r.find((x) => x.placement);
    expect(ref).toMatchObject({ hasChildren: false, expanded: false, depth: 2 });
    expect(ref?.page.id).toBe('wald');
    expect(r.map(rowKey)).toEqual(['reich', 'stadt', 'gasse', 'ref:v1', 'wald', 'lichtung', 'meister']);
    expect(new Set(r.map(rowKey)).size).toBe(r.length);
  });

  it('macht eine Seite aufklappbar, unter der nur Verweis-Einträge stehen', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'gasse', { id: 'v1' }));
    const tree = buildTree(w);
    const closed = visibleRows(tree, 'world', new Set(['reich', 'stadt']), null, buildPlacements(w));
    expect(closed.find((x) => x.page.id === 'gasse')).toMatchObject({ hasChildren: true, expanded: false });
    expect(rows(w, ['reich', 'stadt', 'gasse'])).toContain('      →Baumeister');
    expect(visibleRows(tree, 'world', new Set(['reich', 'stadt'])).find((x) => x.page.id === 'gasse')?.hasChildren).toBe(false);
  });

  it('reiht Einträge nach Reihenfolge zwischen den Unterseiten ein', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'reich', { id: 'v1' }));
    w = put(w, addPlacement(w, 'lichtung', 'reich', { id: 'v2' }));
    expect(rows(w, ['reich'])).toEqual(['Reich', '  Stadt', '  →Baumeister', '  →Lichtung', 'Wald', 'Baumeister']);
    w = put(w, reorderPlacement(one(w, 'lichtung'), 'v2', -1));
    expect(rows(w, ['reich'])).toEqual(['Reich', '  →Lichtung', '  Stadt', '  →Baumeister', 'Wald', 'Baumeister']);
    expect(buildPlacements(w).under('reich').map((e) => e.placement.id)).toEqual(['v2', 'v1']);
  });

  it('trägt einen eigenen Anzeigenamen, ohne die Seite umzubenennen', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v1', label: '  Erbauer der Brücke ' }));
    const m = one(w, 'meister');
    expect(m.title).toBe('Baumeister');
    expect(placementLabel(m, m.placements[0]!)).toBe('Erbauer der Brücke');
    const renamed = renamePlacement(m, 'v1', ' Der Alte ');
    expect(renamed.placements[0]?.label).toBe('Der Alte');
    expect(renamed.title).toBe('Baumeister');
    const cleared = renamePlacement(renamed, 'v1', '   ');
    expect(placementLabel(cleared, cleared.placements[0]!)).toBe('Baumeister');
    expect(renamePlacement(cleared, 'v1', '')).toBe(cleared);
    expect(renamePlacement(cleared, 'fehlt', 'x')).toBe(cleared);
    expect(placementLabel({ title: ' ' }, { label: '' })).toBe('Ohne Titel');
  });

  it('zielt auf einen Reiter und fällt auf die Hauptseite zurück, wenn er fehlt', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v1', tabId: 'werk' }));
    const m = one(w, 'meister');
    expect(m.placements[0]?.tabId).toBe('werk');
    expect(placementTab(m, m.placements[0]!)).toBe('werk');
    expect(placementTabName(m, m.placements[0]!)).toBe('Werke');
    const noTab = { ...m, tabs: [] };
    expect(placementTab(noTab, noTab.placements[0]!)).toBeNull();
    expect(placementTabName(noTab, noTab.placements[0]!)).toBeNull();
    // Unbekannter Reiter beim Anlegen: Hauptseite.
    expect((addPlacement(w, 'meister', 'wald', { id: 'v2', tabId: 'fehlt' }) as Page).placements[1]?.tabId).toBeNull();
    expect(setPlacementTab(m, 'v1', null).placements[0]?.tabId).toBeNull();
    expect(setPlacementTab(m, 'v1', 'fehlt')).toBe(m);
    expect(setPlacementTab(m, 'fehlt', null)).toBe(m);
  });

  it('schützt vor Unsinn', () => {
    let w = world();
    const get = () => lookup(w);
    expect(placementProblem(get(), 'stadt', 'stadt')).toBe('self');
    expect(placementProblem(get(), 'gasse', 'stadt')).toBe('home');
    expect(placementProblem(get(), 'fehlt', 'stadt')).toBe('missing');
    expect(placementProblem(get(), 'stadt', 'fehlt')).toBe('missing');
    expect(placementProblem(get(), 'ort', 'stadt')).toBe('template');
    expect(placementProblem(get(), 'stadt', 'ort')).toBe('template');
    expect(addPlacement(w, 'stadt', 'stadt', { id: 'x' })).toBeNull();
    expect(addPlacement(w, 'gasse', 'stadt', { id: 'x' })).toBeNull();
    expect(addPlacement(w, 'stadt', 'ort', { id: 'x' })).toBeNull();

    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v1' }));
    expect(placementProblem(get(), 'meister', 'stadt')).toBe('duplicate');
    expect(addPlacement(w, 'meister', 'stadt', { id: 'v2', label: 'Anders' })).toBeNull();
    // Derselbe Ort mit anderem Reiter ist ein anderer Eintrag.
    expect(placementProblem(get(), 'meister', 'stadt', 'werk')).toBeNull();
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v2', tabId: 'werk' }));
    expect(one(w, 'meister').placements).toHaveLength(2);
    expect(setPlacementTab(one(w, 'meister'), 'v2', null)).toBe(one(w, 'meister'));
    expect(placementProblem(get(), 'meister', 'stadt', null, 'v1')).toBeNull();

    const trashed = put(w, ...trash(buildTree(w), 'wald', 5));
    expect(placementProblem(lookup(trashed), 'meister', 'wald')).toBe('trashed');
    expect(placementProblem(lookup(trashed), 'lichtung', 'stadt')).toBe('trashed');
    // Unter einer eigenen Unterseite ist erlaubt – der Eintrag hat keine Unterseiten, es entsteht kein Kreis.
    expect(placementProblem(get(), 'reich', 'gasse')).toBeNull();
    expect(placementProblemText('self')).toMatch(/sich selbst/);
    for (const p of ['missing', 'self', 'template', 'trashed', 'home', 'duplicate'] as const) expect(placementProblemText(p)).not.toBe('');
  });

  it('lässt Seiten der Geschichte außen vor, ohne gespeicherte Einträge zu löschen', () => {
    let w = [...world(), newPage({ id: 'kapitel', parentId: null, order: 0, now: 1, title: 'Kapitel', story: true })];
    expect(placementProblem(lookup(w), 'kapitel', 'stadt')).toBe('story');
    expect(placementProblem(lookup(w), 'stadt', 'kapitel')).toBe('story');
    expect(placementProblemText('story')).not.toBe('');
    // Eine Seite mit Eintrag wandert in die Geschichte: der Eintrag ruht und kommt zurück, wenn sie wieder in die Welt zieht.
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v1' }));
    const t = buildTree(w);
    const moved = put(w, ...applyMove(t, 'meister', planMove(t, 'meister', 'kapitel', 'inside', 'world')!, 2));
    expect(one(moved, 'meister').placements).toHaveLength(1);
    expect(buildPlacements(moved).under('stadt')).toEqual([]);
    const t2 = buildTree(moved);
    const back = put(moved, ...applyMove(t2, 'meister', planMove(t2, 'meister', null, 'after', 'world')!, 3));
    expect(buildPlacements(back).under('stadt').map((e) => e.page.id)).toEqual(['meister']);
  });

  it('entfernt nur den Verweis-Eintrag, nie die Seite', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v1' }));
    const removed = removePlacement(one(w, 'meister'), 'v1');
    expect(removed.placements).toEqual([]);
    expect(removed).toMatchObject({ id: 'meister', deletedAt: null, title: 'Baumeister' });
    expect(removePlacement(removed, 'v1')).toBe(removed);
    expect(rows(put(w, removed), ['reich', 'stadt'])).toEqual(['Reich', '  Stadt', '    Gasse', 'Wald', 'Baumeister']);
  });

  it('nennt an der Seite, wo sie noch erscheint', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'wald', { id: 'v1' }));
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v2', label: 'Erbauer' }));
    expect(placesOf(one(w, 'meister'), lookup(w)).map((e) => [e.parent.title, e.placement.id])).toEqual([
      ['Stadt', 'v2'],
      ['Wald', 'v1'],
    ]);
    expect(placesOf(one(w, 'stadt'), lookup(w))).toEqual([]);
  });

  it('verschwindet still, wenn der Ort im Papierkorb liegt, und kommt beim Wiederherstellen zurück', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'gasse', { id: 'v1' }));
    const open = ['reich', 'stadt', 'gasse'];
    expect(rows(w, open)).toContain('      →Baumeister');
    // Der Ort wandert mit seinem Zweig in den Papierkorb.
    const gone = put(w, ...trash(buildTree(w), 'stadt', 5));
    expect(rows(gone, open)).toEqual(['Reich', 'Wald', 'Baumeister']);
    expect(placesOf(one(gone, 'meister'), lookup(gone))).toEqual([]);
    expect(one(gone, 'meister').placements).toHaveLength(1);
    expect(one(gone, 'meister').deletedAt).toBeNull();
    const back = put(gone, ...restore(gone, 'stadt', 9));
    expect(rows(back, open)).toEqual(['Reich', '  Stadt', '    Gasse', '      →Baumeister', 'Wald', 'Baumeister']);
  });

  it('verschwindet still, wenn die Seite selbst im Papierkorb liegt, und kommt zurück', () => {
    let w = world();
    w = put(w, addPlacement(w, 'lichtung', 'stadt', { id: 'v1' }));
    const open = ['reich', 'stadt'];
    const gone = put(w, ...trash(buildTree(w), 'wald', 5));
    expect(rows(gone, open)).toEqual(['Reich', '  Stadt', '    Gasse', 'Baumeister']);
    expect(buildPlacements(gone).under('stadt')).toEqual([]);
    const back = put(gone, ...restore(gone, 'wald', 9));
    expect(rows(back, open)).toEqual(['Reich', '  Stadt', '    Gasse', '    →Lichtung', 'Baumeister', 'Wald']);
  });

  it('lässt Papierkorb, Verschieben und Ziehen der echten Seiten unberührt', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'stadt', { id: 'v1' }));
    w = put(w, addPlacement(w, 'gasse', 'wald', { id: 'v2' }));
    const tree = buildTree(w);
    // Der Papierkorb nimmt nur den echten Zweig mit – nicht die Seite, die dort bloß erscheint.
    expect(trash(tree, 'stadt', 5).map((p) => p.id)).toEqual(['stadt', 'gasse']);
    expect(trash(tree, 'wald', 5).map((p) => p.id)).toEqual(['wald', 'lichtung']);
    // Ziehen rechnet nur mit echten Unterseiten.
    expect(planMove(tree, 'wald', 'stadt', 'inside', 'world')).toEqual({ parentId: 'stadt', order: 1, section: 'world' });
    // Die Seite zieht um: Ihr Eintrag bleibt, wo er war.
    const plan = planMove(tree, 'meister', 'wald', 'inside', 'world');
    const moved = put(w, ...applyMove(tree, 'meister', plan!, 7));
    expect(one(moved, 'meister')).toMatchObject({ parentId: 'wald', placements: [{ id: 'v1', parentId: 'stadt' }] });
    expect(rows(moved, ['reich', 'stadt', 'wald'])).toEqual(['Reich', '  Stadt', '    Gasse', '    →Baumeister', 'Wald', '  Lichtung', '  Baumeister', '  →Gasse']);
    // Wird die Seite zur Vorlage, ruht der Eintrag.
    const tplPlan = planMove(tree, 'meister', 'ort', 'inside', 'templates');
    const asTemplate = put(w, ...applyMove(tree, 'meister', tplPlan!, 7));
    expect(buildPlacements(asTemplate).under('stadt')).toEqual([]);
    expect(one(asTemplate, 'meister').placements).toHaveLength(1);
  });

  it('räumt beim endgültigen Löschen auf', () => {
    let w = world();
    w = put(w, addPlacement(w, 'meister', 'gasse', { id: 'v1' }));
    w = put(w, addPlacement(w, 'meister', 'wald', { id: 'v2' }));
    w = put(w, addPlacement(w, 'lichtung', 'stadt', { id: 'v3' }));
    w = put(w, addPlacement(w, 'gasse', 'wald', { id: 'v4' }));
    const gone = put(w, ...trash(buildTree(w), 'stadt', 5));
    const purged = purgeIds(gone, 'stadt');
    expect(purged).toEqual(['stadt', 'gasse']);
    const changed = purgeCleanup(gone, purged);
    // Einträge unter den gelöschten Orten gehen; andere Einträge und die Seiten bleiben.
    expect(changed.map((p) => [p.id, p.placements.map((x) => x.id)])).toEqual([
      ['lichtung', []],
      ['meister', ['v2']],
    ].sort((a, b) => gone.findIndex((p) => p.id === a[0]) - gone.findIndex((p) => p.id === b[0])));
    // Der Eintrag der gelöschten Seite selbst (v4) verschwindet mit ihr.
    const rest = put(gone, ...changed).filter((p) => !purged.includes(p.id));
    expect(rest.flatMap((p) => p.placements.map((x) => x.id)).sort()).toEqual(['v2']);
    expect(rows(rest, ['wald'])).toEqual(['Reich', 'Wald', '  Lichtung', '  →Baumeister', 'Baumeister']);
  });
});

describe('Zweitnamen', () => {
  const erbauer = { ...newPage({ id: 'a', parentId: null, order: 0, now: 1, title: 'Meister Holzbein' }), aliases: ['der Erbauer', 'Alter Fuchs'] };
  const other = { ...newPage({ id: 'b', parentId: null, order: 1, now: 1, title: 'Erbauerstraße' }), content: doc('Hier wohnte einst ein Fuchs.') };
  const third = { ...newPage({ id: 'c', parentId: null, order: 2, now: 1, title: 'Der Erbauer' }) };

  it('pflegt die Liste ohne Leeres, Doppelte und den Titel selbst', () => {
    expect(cleanAliases([' der  Erbauer ', 'DER ERBAUER', '', '  ', 'Alter Fuchs'])).toEqual(['der Erbauer', 'Alter Fuchs']);
    expect(cleanAliases(['Meister Holzbein', 'Fuchs'], 'meister holzbein')).toEqual(['Fuchs']);
    const p = addAlias(erbauer, 'Brückenbauer');
    expect(p.aliases).toEqual(['der Erbauer', 'Alter Fuchs', 'Brückenbauer']);
    expect(addAlias(p, 'der erbauer')).toBe(p);
    expect(addAlias(p, '  ')).toBe(p);
    expect(removeAlias(p, 'ALTER FUCHS').aliases).toEqual(['der Erbauer', 'Brückenbauer']);
    expect(removeAlias(p, 'fehlt')).toBe(p);
    expect(setAliases(p, []).aliases).toEqual([]);
    expect(aliasesText(erbauer)).toBe('der Erbauer, Alter Fuchs');
    expect(parseAliases('der Erbauer; Alter Fuchs,\n , der erbauer')).toEqual(['der Erbauer', 'Alter Fuchs']);
    expect(parseAliases(aliasesText(erbauer))).toEqual(erbauer.aliases);
  });

  it('findet die Seite in der Suche über den Zweitnamen und nennt ihn im Treffer', () => {
    const hits = searchPages([erbauer, other], 'erbauer');
    expect(hits.map((h) => [h.page.id, h.alias])).toEqual([
      ['b', null],
      ['a', 'der Erbauer'],
    ]);
    const exact = searchPages([erbauer, other], 'der erbauer');
    expect(exact[0]).toMatchObject({ page: { id: 'a' }, alias: 'der Erbauer', snippet: null });
    expect(searchPages([erbauer], 'FÜCHS')[0]?.alias).toBe('Alter Fuchs');
    expect(searchPages([erbauer], 'dachs')).toEqual([]);
    expect(searchPages([erbauer], 'alter fu')[0]?.alias).toBe('Alter Fuchs');
  });

  it('lässt den Titel gewinnen, wenn Titel und Zweitname gleich gut passen', () => {
    const hits = searchPages([erbauer, third], 'der erbauer');
    expect(hits.map((h) => h.page.id)).toEqual(['c', 'a']);
    expect(hits[0]?.alias).toBeNull();
    const own = searchPages([erbauer], 'holzbein');
    expect(own[0]?.alias).toBeNull();
  });

  it('findet über Wörter aus Titel und Zweitname zusammen, vor bloßen Textstellen', () => {
    const hits = searchPages([erbauer, other], 'fuchs');
    expect(hits.map((h) => [h.page.id, h.alias, h.snippet !== null])).toEqual([
      ['a', 'Alter Fuchs', false],
      ['b', null, true],
    ]);
    expect(searchPages([erbauer], 'holzbein fuchs').map((h) => h.page.id)).toEqual(['a']);
  });

  it('schlägt die Seite bei „@“ über den Zweitnamen vor (gleiche Suche, kleine Trefferzahl)', () => {
    const hits = searchPages([erbauer, other, third], 'erb', 8);
    expect(hits.map((h) => h.page.id)).toEqual(['b', 'c', 'a']);
    expect(hits[2]).toMatchObject({ alias: 'der Erbauer', page: { title: 'Meister Holzbein' } });
    expect(searchPages([{ ...erbauer, deletedAt: 4 }], 'erbauer')).toEqual([]);
  });
});

describe('Verweis-Einträge ziehen und zurückholen', () => {
  const setup = () => {
    let pages = world();
    pages = put(pages, addPlacement(pages, 'meister', 'reich', { id: 'v1' }));
    pages = put(pages, addPlacement(pages, 'lichtung', 'reich', { id: 'v2', label: 'Der helle Fleck' }));
    return pages;
  };
  const kids = (pages: Page[]) => {
    const tree = buildTree(pages);
    return (parentId: string) => tree.children(parentId, 'world');
  };

  it('findet die Stelle zwischen echten Unterseiten und Verweis-Einträgen', () => {
    const pages = setup();
    const placed = buildPlacements(pages);
    const v1 = one(pages, 'meister').placements[0]!;
    const v2 = one(pages, 'lichtung').placements[0]!;
    // Unter „Reich“: Stadt (0), v1 (1), v2 (2)
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'stadt') }, 'after')).toEqual({ parentId: 'reich', order: 0.5 });
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'stadt') }, 'before')).toEqual({ parentId: 'reich', order: -1 });
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'meister'), placement: v1 }, 'after')).toEqual({ parentId: 'reich', order: 1.5 });
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'lichtung'), placement: v2 }, 'after')).toEqual({ parentId: 'reich', order: 3 });
    // Auf einem Verweis-Eintrag gibt es kein „hinein“.
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'lichtung'), placement: v2 }, 'inside')).toEqual({ parentId: 'reich', order: 3 });
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'wald') }, 'inside')).toEqual({ parentId: 'wald', order: 1 });
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'gasse') }, 'inside')).toEqual({ parentId: 'gasse', order: 0 });
    // Oberste Ebene: dort stehen keine Verweis-Einträge.
    expect(dropSlot(kids(pages), placed, { page: one(pages, 'wald') }, 'before')).toBeNull();
  });

  it('zieht einen Eintrag an eine andere Stelle, ohne die Seite zu bewegen', () => {
    let pages = setup();
    pages = put(pages, movePlacement(one(pages, 'lichtung'), 'v2', 'reich', -1, lookup(pages)));
    const rows = visibleRows(buildTree(pages), 'world', new Set(['reich']), null, buildPlacements(pages));
    expect(rows.filter((r) => r.depth === 1).map(rowKey)).toEqual(['ref:v2', 'stadt', 'ref:v1']);
    expect(one(pages, 'lichtung').parentId).toBe('wald');
    pages = put(pages, movePlacement(one(pages, 'lichtung'), 'v2', 'stadt', 5, lookup(pages)));
    expect(buildPlacements(pages).under('stadt').map((e) => e.placement.id)).toEqual(['v2']);
    expect(one(pages, 'lichtung').placements[0]!.label).toBe('Der helle Fleck');
  });

  it('lässt einen Eintrag nicht dorthin ziehen, wo er keinen Sinn ergibt', () => {
    const pages = setup();
    const lichtung = one(pages, 'lichtung');
    // unter sich selbst, nach Hause, unter eine Vorlage
    expect(movePlacement(lichtung, 'v2', 'lichtung', 0, lookup(pages))).toBe(lichtung);
    expect(movePlacement(lichtung, 'v2', 'wald', 0, lookup(pages))).toBe(lichtung);
    expect(movePlacement(lichtung, 'v2', 'ort', 0, lookup(pages))).toBe(lichtung);
    expect(movePlacement(lichtung, 'gibt-es-nicht', 'stadt', 0, lookup(pages))).toBe(lichtung);
  });

  it('holt einen entfernten Eintrag unverändert zurück', () => {
    const pages = setup();
    const before = one(pages, 'lichtung');
    const placement = before.placements[0]!;
    const removed = removePlacement(before, 'v2');
    expect(removed.placements).toEqual([]);
    expect(putPlacement(removed, placement).placements).toEqual([placement]);
    expect(putPlacement(before, placement)).toBe(before);
  });

  it('zeigt keinen doppelten Eintrag, wenn die Seite selbst dorthin zieht – und wieder einen, wenn sie weiterzieht', () => {
    let pages = setup();
    const move = (parentId: string) => {
      const tree = buildTree(pages);
      const plan = planMove(tree, 'lichtung', parentId, 'inside', 'world');
      pages = put(pages, ...applyMove(tree, 'lichtung', plan!, 5));
    };
    move('reich');
    expect(buildPlacements(pages).under('reich').map((e) => e.placement.id)).toEqual(['v1']);
    expect(placesOf(one(pages, 'lichtung'), lookup(pages))).toEqual([]);
    expect(one(pages, 'lichtung').placements).toHaveLength(1);
    move('stadt');
    expect(buildPlacements(pages).under('reich').map((e) => e.placement.id)).toEqual(['v1', 'v2']);
  });

  it('nennt eine weitere Stelle in einem kurzen Satz', () => {
    let pages = setup();
    pages = put(pages, addPlacement(pages, 'meister', 'wald', { id: 'v3', label: 'der Erbauer', tabId: 'werk' }));
    const texts = placesOf(one(pages, 'meister'), lookup(pages)).map(placeText);
    expect(texts).toEqual(['Reich', 'Wald (als „der Erbauer“, Reiter Werke)']);
  });
});

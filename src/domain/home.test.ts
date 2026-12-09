import { describe, expect, it } from 'vitest';
import { EMPTY_LAYOUT, moveItem, reviveLayout, shownQuickLinks, shownTiles, toggleQuickLink } from './home';
import { newPage } from './pages';
import { buildTree } from './tree';

const page = (id: string, parentId: string | null, order: number, extra: Partial<ReturnType<typeof newPage>> = {}) => ({
  ...newPage({ id, parentId, order, now: 1, title: id }),
  ...extra,
});

const pages = [
  page('Orte', null, 1),
  page('Stadt', 'Orte', 1),
  page('Gasse', 'Stadt', 1),
  page('Leute', null, 2),
  page('Weg', 'Leute', 1, { deletedAt: 5 }),
  page('Vorlage', null, 3, { isTemplate: true }),
];
const tree = buildTree(pages);

describe('Startseite', () => {
  it('zeigt ohne Einstellung alle obersten Seiten mit Zahl der Unterseiten', () => {
    const tiles = shownTiles(EMPTY_LAYOUT.home, tree);
    expect(tiles.map((t) => [t.pageId, t.count])).toEqual([
      ['Orte', 2],
      ['Leute', 0],
    ]);
  });

  it('folgt der eigenen Auswahl und übergeht Seiten im Papierkorb', () => {
    const home = {
      title: '',
      subtitle: '',
      tiles: [
        { pageId: 'Stadt', label: 'Städte', icon: 'castle', templateId: null },
        { pageId: 'Weg', label: '', icon: null, templateId: null },
        { pageId: 'fehlt', label: '', icon: null, templateId: null },
      ],
    };
    expect(shownTiles(home, tree).map((t) => [t.label, t.count])).toEqual([['Städte', 1]]);
  });

  it('verwaltet Schnelllinks', () => {
    expect(toggleQuickLink(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleQuickLink(['a', 'b'], 'a')).toEqual(['b']);
    expect(shownQuickLinks(['Gasse', 'Weg', 'fehlt'], tree).map((p) => p.id)).toEqual(['Gasse']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a'], 0, 1)).toEqual(['a']);
  });

  it('liest gespeicherte Einstellungen fehlertolerant', () => {
    expect(reviveLayout(null)).toEqual(EMPTY_LAYOUT);
    const l = reviveLayout({ quickLinks: ['a', 'a', 3], home: { title: 'T', tiles: [{ pageId: 'x', icon: 5 }, { label: 'ohne' }] } });
    expect(l.quickLinks).toEqual(['a']);
    expect(l.home).toEqual({ title: 'T', subtitle: '', tiles: [{ pageId: 'x', label: '', icon: null, templateId: null }] });
  });
});

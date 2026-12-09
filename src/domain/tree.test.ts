import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import {
  applyMove,
  buildTree,
  duplicate,
  planMove,
  purgeIds,
  restore,
  subtree,
  trash,
  trashEntries,
  visibleRows,
} from './tree';
import type { Page } from './types';

function world(): Page[] {
  // Erfundene Welt: Reich > (Stadt > Gasse), Wald ; Vorlage: Ort
  return [
    newPage({ id: 'reich', parentId: null, order: 0, now: 1, title: 'Reich' }),
    newPage({ id: 'stadt', parentId: 'reich', order: 0, now: 1, title: 'Stadt' }),
    newPage({ id: 'gasse', parentId: 'stadt', order: 0, now: 1, title: 'Gasse' }),
    newPage({ id: 'wald', parentId: null, order: 1, now: 1, title: 'Wald' }),
    newPage({ id: 'ort', parentId: null, order: 0, now: 1, title: 'Ort', isTemplate: true }),
  ];
}

let counter = 0;
const ids = () => `neu${++counter}`;

function apply(pages: Page[], changed: Page[]): Page[] {
  const map = new Map(pages.map((p) => [p.id, p]));
  for (const c of changed) map.set(c.id, c);
  return [...map.values()];
}

describe('Baum', () => {
  it('trennt Welt und Vorlagen und sortiert', () => {
    const t = buildTree(world());
    expect(t.children(null, 'world').map((p) => p.id)).toEqual(['reich', 'wald']);
    expect(t.children(null, 'templates').map((p) => p.id)).toEqual(['ort']);
    expect(t.children('reich', 'world').map((p) => p.id)).toEqual(['stadt']);
  });

  it('zeigt verwaiste Seiten oben statt sie zu verlieren', () => {
    const pages = [...world(), newPage({ id: 'waise', parentId: 'gibtsnicht', order: 5, now: 1 })];
    expect(buildTree(pages).children(null, 'world').map((p) => p.id)).toContain('waise');
  });

  it('zeigt auf Wunsch nur die Unterseiten einer Seite (Schnelllink)', () => {
    const t = buildTree(world());
    expect(visibleRows(t, 'world', new Set(['stadt']), 'reich').map((r) => [r.page.id, r.depth])).toEqual([
      ['stadt', 0],
      ['gasse', 1],
    ]);
  });

  it('sichtbare Zeilen folgen dem Aufklappen', () => {
    const t = buildTree(world());
    expect(visibleRows(t, 'world', new Set()).map((r) => r.page.id)).toEqual(['reich', 'wald']);
    const rows = visibleRows(t, 'world', new Set(['reich', 'stadt']));
    expect(rows.map((r) => [r.page.id, r.depth])).toEqual([
      ['reich', 0],
      ['stadt', 1],
      ['gasse', 2],
      ['wald', 0],
    ]);
    expect(rows[0]?.hasChildren).toBe(true);
  });
});

describe('Ziehen', () => {
  it('davor, danach und hinein', () => {
    const pages = world();
    const t = buildTree(pages);
    const before = planMove(t, 'wald', 'reich', 'before', 'world');
    expect(before?.parentId).toBeNull();
    expect(before!.order).toBeLessThan(0);
    const inside = planMove(t, 'wald', 'stadt', 'inside', 'world');
    expect(inside?.parentId).toBe('stadt');
    const after = planMove(t, 'gasse', 'reich', 'after', 'world');
    expect(after?.parentId).toBeNull();
    const moved = apply(pages, applyMove(t, 'gasse', after!, 2));
    expect(buildTree(moved).children(null, 'world').map((p) => p.id)).toEqual(['reich', 'gasse', 'wald']);
  });

  it('verbietet das Ziehen in sich selbst', () => {
    const t = buildTree(world());
    expect(planMove(t, 'reich', 'gasse', 'inside', 'world')).toBeNull();
    expect(planMove(t, 'reich', 'reich', 'before', 'world')).toBeNull();
  });

  it('ein Zweig in die Vorlagen wird ganz zur Vorlage', () => {
    const pages = world();
    const t = buildTree(pages);
    const plan = planMove(t, 'stadt', 'ort', 'after', 'templates')!;
    const changed = applyMove(t, 'stadt', plan, 2);
    expect(changed.map((p) => [p.id, p.isTemplate])).toEqual([
      ['stadt', true],
      ['gasse', true],
    ]);
  });
});

describe('Papierkorb', () => {
  it('wirft Zweige weg und holt sie zurück', () => {
    let pages = world();
    pages = apply(pages, trash(buildTree(pages), 'stadt', 10));
    expect(subtree(buildTree(pages), 'reich').map((p) => p.id)).toEqual(['reich']);
    expect(trashEntries(pages).map((p) => p.id)).toEqual(['stadt']);
    pages = apply(pages, restore(pages, 'stadt', 11));
    expect(subtree(buildTree(pages), 'reich').map((p) => p.id)).toEqual(['reich', 'stadt', 'gasse']);
    expect(trashEntries(pages)).toEqual([]);
  });

  it('stellt nach oben wieder her, wenn die Eltern fehlen', () => {
    let pages = world();
    pages = apply(pages, trash(buildTree(pages), 'gasse', 10));
    pages = apply(pages, trash(buildTree(pages), 'reich', 11));
    pages = apply(pages, restore(pages, 'gasse', 12));
    const t = buildTree(pages);
    expect(t.children(null, 'world').map((p) => p.id)).toEqual(['wald', 'gasse']);
    // „Reich“ holt beim Wiederherstellen die einzeln gelöschte Gasse nicht mit.
    expect(purgeIds(pages, 'reich').sort()).toEqual(['reich', 'stadt']);
  });
});

describe('Kopieren', () => {
  it('kopiert Zweige mit neuen IDs direkt hinter das Original', () => {
    const pages = world();
    const t = buildTree(pages);
    const copy = duplicate(t, 'reich', 5, ids, { titleSuffix: ' (Kopie)' });
    expect(copy).toHaveLength(3);
    expect(copy[0]?.title).toBe('Reich (Kopie)');
    expect(copy[1]?.parentId).toBe(copy[0]?.id);
    const all = apply(pages, copy);
    expect(buildTree(all).children(null, 'world').map((p) => p.title)).toEqual(['Reich', 'Reich (Kopie)', 'Wald']);
  });

  it('als Vorlage landet die Kopie im Vorlagenbereich', () => {
    const t = buildTree(world());
    const copy = duplicate(t, 'wald', 5, ids, { asTemplate: true });
    expect(copy[0]?.isTemplate).toBe(true);
    expect(copy[0]?.parentId).toBeNull();
  });
});

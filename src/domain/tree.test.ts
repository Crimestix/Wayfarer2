import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import {
  applyMove,
  buildTree,
  duplicate,
  inSection,
  pickedTops,
  planMove,
  planMoves,
  purgeIds,
  restore,
  sectionChangeText,
  sectionOf,
  subtree,
  trash,
  trashEntries,
  undoMove,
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

describe('Bereich Geschichte', () => {
  // Erfundene Welt mit Geschichte: Welt Reich > Stadt > Gasse, Wald; Geschichte Kapitel > Szene; Vorlage Ort
  function withStory(): Page[] {
    return [
      ...world(),
      newPage({ id: 'kapitel', parentId: null, order: 0, now: 1, title: 'Kapitel', story: true }),
      { ...newPage({ id: 'szene', parentId: 'kapitel', order: 0, now: 1, title: 'Szene', story: true, storyKind: 'scene' }), playState: 'played' as const },
    ];
  }

  it('trennt Welt, Geschichte und Vorlagen', () => {
    const t = buildTree(withStory());
    expect(t.children(null, 'world').map((p) => p.id)).toEqual(['reich', 'wald']);
    expect(t.children(null, 'story').map((p) => p.id)).toEqual(['kapitel']);
    expect(t.children(null, 'templates').map((p) => p.id)).toEqual(['ort']);
    expect(sectionOf(t.get('szene') as Page)).toBe('story');
    expect(visibleRows(t, 'story', new Set(['kapitel'])).map((r) => r.page.id)).toEqual(['kapitel', 'szene']);
  });

  it('ein Zweig der Welt in die Geschichte: ganzer Zweig wechselt, Text und Arten bleiben', () => {
    const pages = withStory().map((p) => (p.id === 'stadt' ? { ...p, kindIds: ['ort'], content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mauern' }] }] } } : p));
    const t = buildTree(pages);
    const plan = planMove(t, 'stadt', 'kapitel', 'inside', 'world');
    expect(plan).toEqual({ parentId: 'kapitel', order: 1, section: 'story' });
    const changed = applyMove(t, 'stadt', plan!, 2);
    expect(changed.map((p) => [p.id, p.story, p.isTemplate])).toEqual([
      ['stadt', true, false],
      ['gasse', true, false],
    ]);
    const stadt = changed[0] as Page;
    const before = t.get('stadt') as Page;
    expect(stadt.content).toBe(before.content);
    expect(stadt.kindIds).toEqual(['ort']);
    expect(stadt.title).toBe('Stadt');
  });

  it('aus der Geschichte zurück in die Welt und in die Vorlagen – nie beides zugleich', () => {
    const t = buildTree(withStory());
    const toWorld = applyMove(t, 'kapitel', planMove(t, 'kapitel', null, 'after', 'world')!, 3);
    expect(toWorld.map((p) => [p.id, p.parentId, p.story, p.isTemplate])).toEqual([
      ['kapitel', null, false, false],
      ['szene', 'kapitel', false, false],
    ]);
    // Der Spielstand bleibt gespeichert, auch wenn er in der Welt nicht zu sehen ist.
    expect(toWorld[1]?.playState).toBe('played');
    // Ebenso die Art: sie ruht in der Welt und gilt wieder, wenn die Seite zurückkommt.
    expect(toWorld[1]?.storyKind).toBe('scene');
    const toTemplates = applyMove(t, 'kapitel', planMove(t, 'kapitel', 'ort', 'after', 'story')!, 3);
    expect(toTemplates.every((p) => p.isTemplate && !p.story)).toBe(true);
  });

  it('innerhalb der Geschichte ändert ein Zug nur die gezogene Seite', () => {
    const pages = [...withStory(), newPage({ id: 'kapitel2', parentId: null, order: 1, now: 1, title: 'Kapitel 2', story: true })];
    const t = buildTree(pages);
    const changed = applyMove(t, 'kapitel', planMove(t, 'kapitel', 'kapitel2', 'after', 'story')!, 4);
    expect(changed.map((p) => p.id)).toEqual(['kapitel']);
    expect(changed[0]?.story).toBe(true);
  });

  it('Duplizieren behält den Bereich, als Vorlage gespeichert ist es keine Geschichte mehr', () => {
    const t = buildTree(withStory());
    const copy = duplicate(t, 'kapitel', 5, ids);
    expect(copy.every((p) => p.story && !p.isTemplate)).toBe(true);
    const tmpl = duplicate(t, 'kapitel', 5, ids, { asTemplate: true });
    expect(tmpl.every((p) => p.isTemplate && !p.story)).toBe(true);
  });

  it('Wiederherstellen ohne Eltern bringt die Seite oben in ihren eigenen Bereich', () => {
    let pages = withStory();
    let t = buildTree(pages);
    pages = apply(pages, trash(t, 'szene', 10));
    t = buildTree(pages);
    pages = apply(pages, trash(t, 'kapitel', 11));
    pages = pages.filter((p) => p.id !== 'kapitel');
    const back = restore(pages, 'szene', 12);
    expect(back[0]?.parentId).toBeNull();
    t = buildTree(apply(pages, back));
    expect(t.children(null, 'story').map((p) => p.id)).toEqual(['szene']);
    expect(t.children(null, 'world').map((p) => p.id)).toEqual(['reich', 'wald']);
  });

  it('Wiederherstellen unter einer Elternseite, die inzwischen den Bereich gewechselt hat, folgt deren Bereich', () => {
    let pages = world();
    let t = buildTree(pages);
    pages = apply(pages, trash(t, 'gasse', 10));
    t = buildTree(pages);
    pages = apply(pages, applyMove(t, 'stadt', planMove(t, 'stadt', null, 'after', 'story')!, 11));
    const back = restore(pages, 'gasse', 12);
    expect(back[0]).toMatchObject({ parentId: 'stadt', story: true, isTemplate: false });
    t = buildTree(apply(pages, back));
    expect(t.children('stadt', 'story').map((p) => p.id)).toEqual(['gasse']);
  });

  it('Kopien sind noch nicht gespielt; eine Vorlage trägt keine Angaben der Geschichte', () => {
    const pages = withStory().map((p) => (p.id === 'kapitel' ? { ...p, branching: true, playState: 'played' as const, storyKind: 'chapter' as const, summary: 'Die Glocke schweigt.' } : p));
    const t = buildTree(pages);
    const copy = duplicate(t, 'kapitel', 5, ids);
    expect(copy.map((p) => p.playState)).toEqual([null, null]);
    expect(copy[0]?.branching).toBe(true);
    // Art und Kurzfassung kommen mit der Kopie.
    expect(copy[0]?.storyKind).toBe('chapter');
    expect(copy[0]?.summary).toBe('Die Glocke schweigt.');
    const tmpl = duplicate(t, 'kapitel', 5, ids, { asTemplate: true });
    expect(tmpl.every((p) => p.playState === null && !p.branching && p.storyKind === null)).toBe(true);
  });

  it('ein Zug in einen anderen Bereich lässt sich zurücknehmen und sagt es in einem Hinweis', () => {
    let pages = withStory();
    const t = buildTree(pages);
    const before = t.get('ort') as Page;
    const moved = applyMove(t, 'ort', planMove(t, 'ort', 'kapitel', 'after', 'story')!, 4);
    expect(sectionChangeText(before.title, 'templates', 'story')).toBe('„Ort“ steht jetzt in der Geschichte. Als Vorlage und Art wird sie nicht mehr angeboten.');
    expect(sectionChangeText('Wald', 'world', 'world')).toBeNull();
    pages = apply(pages, moved);
    // Seither Geschriebenes bleibt, nur Stelle und Bereich kommen zurück.
    pages = pages.map((p) => (p.id === 'ort' ? { ...p, title: 'Ort (neu)' } : p));
    const map = new Map(pages.map((p) => [p.id, p]));
    const undone = undoMove([before], (id) => map.get(id), 6);
    expect(undone[0]).toMatchObject({ id: 'ort', title: 'Ort (neu)', isTemplate: true, story: false, parentId: null, order: before.order });
  });
});

describe('Eigene Bereiche', () => {
  const AREAS = ['party', 'bestiary', 'items', 'spells', 'rules'] as const;
  const text = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Beißt gern.' }] }] };

  function shelf(): Page[] {
    // Erfundene Welt: Moor > Flinkzahn > Flinkzahn-Junges ; Bestiarium: Schlammwurm > Larve ; Vorlage: Ort
    return [
      ...world(),
      newPage({ id: 'moor', parentId: null, order: 2, now: 1, title: 'Moor' }),
      { ...newPage({ id: 'flink', parentId: 'moor', order: 0, now: 1, title: 'Flinkzahn' }), content: text, storyKind: 'scene' },
      newPage({ id: 'junges', parentId: 'flink', order: 0, now: 1, title: 'Flinkzahn-Junges' }),
      newPage({ id: 'wurm', parentId: null, order: 0, now: 1, title: 'Schlammwurm', area: 'bestiary' }),
      newPage({ id: 'larve', parentId: 'wurm', order: 0, now: 1, title: 'Larve', area: 'bestiary' }),
    ];
  }

  it('sectionOf und inSection passen für jeden Bereich zusammen; Kennzeichen schließen sich aus', () => {
    const p = { ...newPage({ id: 'p', parentId: null, order: 0, now: 1, title: 'Moorschleicher' }), content: text };
    for (const a of [...AREAS, 'world', 'story', 'templates'] as const) {
      const q = inSection(p, a);
      expect(sectionOf(q)).toBe(a);
      expect([q.isTemplate, q.story, q.area !== null].filter(Boolean).length).toBeLessThanOrEqual(1);
      expect(q.content).toBe(p.content);
      expect(q.blocks).toBe(p.blocks);
      // Nichts ändert sich: dieselbe Seite.
      expect(inSection(q, a)).toBe(q);
      // Zurück in die Welt: wie vorher.
      expect(inSection(q, 'world')).toEqual(p);
    }
  });

  it('der Baum gruppiert die oberste Ebene je Bereich', () => {
    const t = buildTree(shelf());
    expect(t.children(null, 'bestiary').map((p) => p.id)).toEqual(['wurm']);
    expect(t.children('wurm', 'bestiary').map((p) => p.id)).toEqual(['larve']);
    expect(t.children(null, 'world').map((p) => p.id)).toEqual(['reich', 'wald', 'moor']);
    expect(t.children(null, 'party')).toEqual([]);
    expect(visibleRows(t, 'bestiary', new Set(['wurm'])).map((r) => r.page.id)).toEqual(['wurm', 'larve']);
  });

  it('ein ganzer Zweig zieht von der Welt ins Bestiarium – Text, Bausteine und Art bleiben', () => {
    const pages = shelf();
    const t = buildTree(pages);
    const plan = planMove(t, 'flink', null, 'after', 'bestiary')!;
    expect(plan).toMatchObject({ parentId: null, section: 'bestiary', order: 1 });
    const moved = applyMove(t, 'flink', plan, 5);
    expect(moved.map((p) => [p.id, p.area])).toEqual([['flink', 'bestiary'], ['junges', 'bestiary']]);
    const old = t.get('flink') as Page;
    const now = moved[0] as Page;
    expect(now.content).toBe(old.content);
    expect(now.blocks).toBe(old.blocks);
    expect(now.storyKind).toBe('scene');
    expect(now.title).toBe('Flinkzahn');
    const after = buildTree(apply(pages, moved));
    expect(after.children(null, 'bestiary').map((p) => p.id)).toEqual(['wurm', 'flink']);
    expect(after.children('flink', 'bestiary').map((p) => p.id)).toEqual(['junges']);
  });

  it('auf eine Seite im Bestiarium gezogen, wechselt die Seite in dessen Bereich', () => {
    const t = buildTree(shelf());
    const plan = planMove(t, 'wald', 'wurm', 'inside', 'world')!;
    expect(plan.section).toBe('bestiary');
    expect(applyMove(t, 'wald', plan, 5)[0]).toMatchObject({ area: 'bestiary', parentId: 'wurm' });
  });

  it('Zurücknehmen stellt auch den Bereich wieder her (auch die Welt)', () => {
    const pages = shelf();
    const t = buildTree(pages);
    const moved = applyMove(t, 'flink', planMove(t, 'flink', null, 'after', 'bestiary')!, 5);
    const before = moved.map((p) => t.get(p.id) as Page);
    const map = new Map(apply(pages, moved).map((p) => [p.id, p]));
    const undone = undoMove(before, (id) => map.get(id), 6);
    expect(undone.map((p) => [p.id, p.area, p.parentId])).toEqual([['flink', null, 'moor'], ['junges', null, 'flink']]);

    const t2 = buildTree(pages);
    const out = applyMove(t2, 'wurm', planMove(t2, 'wurm', null, 'after', 'world')!, 5);
    expect(out.every((p) => p.area === null)).toBe(true);
    const map2 = new Map(apply(pages, out).map((p) => [p.id, p]));
    expect(undoMove(out.map((p) => t2.get(p.id) as Page), (id) => map2.get(id), 6).map((p) => p.area)).toEqual(['bestiary', 'bestiary']);
  });

  it('aus dem Papierkorb zurück: unter die alte Elternseite oder oben ins Bestiarium', () => {
    let pages = shelf();
    pages = apply(pages, trash(buildTree(pages), 'larve', 3));
    const back = restore(pages, 'larve', 4);
    expect(back[0]).toMatchObject({ id: 'larve', parentId: 'wurm', area: 'bestiary', deletedAt: null });

    let p2 = shelf();
    p2 = apply(p2, trash(buildTree(p2), 'larve', 3));
    p2 = p2.filter((p) => p.id !== 'wurm');
    const back2 = restore(p2, 'larve', 4);
    expect(back2[0]).toMatchObject({ id: 'larve', parentId: null, area: 'bestiary' });
  });

  it('Hinweis nennt den Bereich', () => {
    expect(sectionChangeText('Flinkzahn', 'world', 'bestiary')).toBe('„Flinkzahn“ steht jetzt im Bestiarium.');
    expect(sectionChangeText('Feuerball', 'bestiary', 'spells')).toBe('„Feuerball“ steht jetzt bei den Zaubern.');
    expect(sectionChangeText('Regel', 'templates', 'rules')).toBe('„Regel“ steht jetzt im Regelwerk. Als Vorlage und Art wird sie nicht mehr angeboten.');
    expect(sectionChangeText('Larve', 'bestiary', 'bestiary')).toBeNull();
  });

  it('Duplizieren behält den Bereich; als Vorlage gespeichert ist er weg', () => {
    const t = buildTree(shelf());
    expect(duplicate(t, 'wurm', 5, ids).map((p) => p.area)).toEqual(['bestiary', 'bestiary']);
    const tpl = duplicate(t, 'wurm', 5, ids, { asTemplate: true });
    expect(tpl.every((p) => p.isTemplate && p.area === null)).toBe(true);
  });

  it('Duplizieren macht keine zweite Feldliste und keinen Begegnungs-Spielstand', () => {
    const stats = { title: '', define: true, def: null, fields: [], values: {} };
    const enc = { groups: [{ id: 'g', page: 'x', count: 1 }], foes: [{ id: 'f', group: 'g', n: 1, hp: 2, down: true }] };
    const content = {
      type: 'doc',
      content: [
        { type: 'wwBlock', attrs: { data: { id: 'w', kind: 'stats', stats } } },
        { type: 'wwBlock', attrs: { data: { id: 'e', kind: 'encounter', enc } } },
      ],
    };
    const t = buildTree([{ ...newPage({ id: 'regel', parentId: null, order: 0, now: 0, title: 'Regel', area: 'rules' }), content }]);
    const [copy] = duplicate(t, 'regel', 5, ids);
    const blocks = (copy?.content.content ?? []).map((n) => n.attrs?.['data'] as Record<string, Record<string, unknown>>);
    expect(blocks[0]?.['stats']?.['define']).toBeUndefined();
    expect(blocks[0]?.['stats']?.['def']).toEqual({ page: 'regel', key: 'w' });
    expect(blocks[1]?.['enc']?.['foes']).toEqual([{ id: 'f', group: 'g', n: 1, hp: null }]);
  });
});

describe('Mehrere Seiten auf einmal', () => {
  const four = () => ['a', 'b', 'c', 'd'].map((id, i) => newPage({ id, parentId: null, order: i, now: 1, title: id }));
  const roots = (pages: Page[]) => buildTree(pages).children(null, 'world').map((p) => p.id);
  const move = (pages: Page[], ids: string[], target: string | null, pos: 'before' | 'after' | 'inside') => {
    const t = buildTree(pages);
    const plans = planMoves(t, ids, target, pos, 'world')!;
    return apply(pages, ids.flatMap((id, i) => applyMove(t, id, plans[i]!, 2)));
  };

  it('stehen danach in ihrer Reihenfolge beieinander', () => {
    expect(roots(move(four(), ['a', 'd'], 'b', 'after'))).toEqual(['b', 'a', 'd', 'c']);
    expect(roots(move(four(), ['b', 'd'], 'a', 'before'))).toEqual(['b', 'd', 'a', 'c']);
    const inside = move(four(), ['a', 'c'], 'd', 'inside');
    expect(buildTree(inside).children('d', 'world').map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('nichts bewegt sich, wenn das Ziel in der Auswahl liegt', () => {
    const t = buildTree(world());
    expect(planMoves(t, ['wald', 'reich'], 'gasse', 'inside', 'world')).toBeNull();
  });

  it('Unterseiten ausgewählter Seiten wandern mit ihnen', () => {
    const t = buildTree(world());
    expect(pickedTops(t, new Set(['wald', 'gasse', 'reich']))).toEqual(['reich', 'wald']);
    expect(pickedTops(t, new Set(['gasse', 'wald']))).toEqual(['gasse', 'wald']);
  });
});

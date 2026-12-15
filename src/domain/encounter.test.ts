import { describe, expect, it } from 'vitest';
import {
  addGroup, adjustFoe, emptyEncounter, encounterCandidates, encounterSummary, foeHp, foeLabel, foesOf, foeState, freshInlineBlocks, moveGroup, parseCountQuery, removeGroup,
  resetEncounter, reviveEncounter, setCount, syncFoes, toggleDown, type Encounter,
  foeDown, groupTouched, offerNewFoe, restoreFoes, undoReset,
} from './encounter';
import { newPage } from './pages';
import type { DocNode, Page, ShelfArea } from './types';

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};
const page = (id: string, title: string, area: ShelfArea | null = null): Page => newPage({ id, parentId: null, order: 0, now: 0, title, area });

describe('Gruppen', () => {
  it('legt Wesen mit Anzahl an – dieselbe Seite noch einmal erhöht die Anzahl', () => {
    const mk = ids();
    let enc = addGroup(emptyEncounter(), 'flink', 3, mk);
    enc = addGroup(enc, 'moor', 1, mk);
    enc = addGroup(enc, 'flink', 2, mk);
    expect(enc.groups.map((g) => [g.page, g.count])).toEqual([
      ['flink', 5],
      ['moor', 1],
    ]);
    expect(foesOf(enc, enc.groups[0]!.id).map((f) => f.n)).toEqual([1, 2, 3, 4, 5]);
  });

  it('senkt die Anzahl zuerst bei Unberührten, die Nummern bleiben fest', () => {
    const mk = ids();
    let enc = addGroup(emptyEncounter(), 'flink', 4, mk);
    const g = enc.groups[0]!.id;
    const [f1, , f3, f4] = foesOf(enc, g);
    enc = adjustFoe(enc, f4!.id, '-2', { max: 7 })!;
    enc = toggleDown(enc, f3!.id);
    let r = setCount(enc, g, 2, mk);
    expect(r.removedTouched).toBe(0);
    expect(foesOf(r.enc, g).map((f) => f.n)).toEqual([3, 4]);
    r = setCount(r.enc, g, 1, mk);
    expect(r.removedTouched).toBe(1);
    expect(foesOf(r.enc, g).map((f) => f.n)).toEqual([3]);
    // Mehr: neue Nummern hinter der höchsten.
    r = setCount(r.enc, g, 3, mk);
    expect(foesOf(r.enc, g).map((f) => f.n)).toEqual([3, 4, 5]);
    expect(setCount(r.enc, g, 0, mk).enc.groups[0]?.count).toBe(1);
    expect(f1).toBeDefined();
  });

  it('entfernt und verschiebt Gruppen', () => {
    const mk = ids();
    let enc = addGroup(addGroup(emptyEncounter(), 'a', 2, mk), 'b', 1, mk);
    enc = moveGroup(enc, enc.groups[1]!.id, -1);
    expect(enc.groups.map((g) => g.page)).toEqual(['b', 'a']);
    enc = removeGroup(enc, enc.groups[1]!.id);
    expect(enc.groups.map((g) => g.page)).toEqual(['b']);
    expect(enc.foes).toHaveLength(1);
  });

  it('repariert fehlende, verwaiste und doppelte Wesen – Schaden geht nie verloren', () => {
    const mk = ids();
    const broken: Encounter = {
      groups: [{ id: 'g', page: 'flink', count: 1 }],
      foes: [
        { id: 'a', group: 'g', n: 1, hp: 3 },
        { id: 'b', group: 'g', n: 1, hp: 2 },
        { id: 'c', group: 'weg', n: 1, hp: null },
      ],
    };
    const enc = syncFoes(broken, mk);
    expect(enc.groups[0]?.count).toBe(2);
    expect(foesOf(enc, 'g').map((f) => [f.id, f.n])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
    const more = syncFoes({ groups: [{ id: 'g', page: 'x', count: 3 }], foes: [] }, mk);
    expect(more.foes.map((f) => f.n)).toEqual([1, 2, 3]);
  });

  it('lädt aus der Datei, was brauchbar ist', () => {
    const enc = reviveEncounter({ groups: [{ id: 'g', page: 'p', count: 2 }, { id: 'x' }, 'quatsch'], foes: [{ id: 'f', group: 'g', n: 1, hp: 'viel', down: true }], view: 'each' }, ids());
    expect(enc.groups).toEqual([{ id: 'g', page: 'p', count: 2 }]);
    expect(enc.foes[0]).toEqual({ id: 'f', group: 'g', n: 1, hp: null, down: true });
    expect(enc.foes).toHaveLength(2);
    expect(enc.view).toBe('each');
    expect(reviveEncounter(null, ids())).toEqual({ groups: [], foes: [] });
  });
});

describe('Am Tisch', () => {
  const start = () => addGroup(emptyEncounter(), 'flink', 2, ids());

  it('folgt ohne eigenen Stand den Trefferpunkten der Seite', () => {
    const foe = start().foes[0]!;
    expect(foeHp(foe, { max: 7 })).toBe(7);
    expect(foeHp(foe, { max: 9 })).toBe(9);
    expect(foeHp(foe, null)).toBeNull();
    expect(foeHp({ ...foe, hp: 2 }, { max: 9 })).toBe(2);
  });

  it('ändert Trefferpunkte zwischen 0 und dem Höchsten – ohne Höchstes nach oben offen', () => {
    let enc = start();
    const id = enc.foes[0]!.id;
    enc = adjustFoe(enc, id, '-5', { max: 7 })!;
    expect(enc.foes[0]?.hp).toBe(2);
    enc = adjustFoe(enc, id, '−9', { max: 7 })!;
    expect(enc.foes[0]?.hp).toBe(0);
    enc = adjustFoe(enc, id, '+20', { max: 7 })!;
    expect(enc.foes[0]?.hp).toBe(7);
    expect(adjustFoe(enc, id, 'viel', { max: 7 })).toBeNull();
    // Ohne Trefferpunkte auf der Seite: erst setzen, dann ändern.
    let free = start();
    expect(adjustFoe(free, id, '-3', null)).toBeNull();
    free = adjustFoe(free, id, '40', null)!;
    free = adjustFoe(free, id, '+5', null)!;
    expect(free.foes[0]?.hp).toBe(45);
  });

  it('schaltet „besiegt“ um und setzt alles zurück', () => {
    let enc = start();
    const id = enc.foes[1]!.id;
    enc = toggleDown(adjustFoe(enc, id, '-1', { max: 7 })!, id);
    expect(enc.foes[1]).toMatchObject({ hp: 6, down: true });
    expect(toggleDown(enc, id).foes[1]?.down).toBeUndefined();
    const fresh = resetEncounter(enc);
    expect(fresh.foes.every((f) => f.hp === null && f.down === undefined)).toBe(true);
    expect(fresh.groups).toBe(enc.groups);
  });

  it('nennt den Zustand: voll, verletzt oder besiegt', () => {
    expect(foeState(7, 7, false)).toBe('full');
    expect(foeState(3, 7, false)).toBe('hurt');
    expect(foeState(0, 7, false)).toBe('down');
    expect(foeState(7, 7, true)).toBe('down');
    expect(foeState(null, null, false)).toBe('full');
  });

  it('beschriftet Wesen und fasst die Begegnung zusammen', () => {
    expect(foeLabel('Flinkzahn', 2, 3)).toBe('Flinkzahn 2');
    expect(foeLabel('Flinkzahn', 1, 1)).toBe('Flinkzahn');
    const enc = addGroup(addGroup(emptyEncounter(), 'f', 3, ids()), 'm', 1, ids());
    const names: Record<string, string> = { f: 'Flinkzahn', m: 'Moorschleicher' };
    expect(encounterSummary(enc, (id) => names[id] ?? '')).toBe('3 × Flinkzahn, 1 × Moorschleicher');
  });

  it('setzt Begegnungen in Texten aus Vorlagen zurück, alles andere bleibt dasselbe', () => {
    let enc = start();
    enc = adjustFoe(enc, enc.foes[0]!.id, '-3', { max: 7 })!;
    const other: DocNode = { type: 'paragraph', content: [{ type: 'text', text: 'Hinterhalt' }] };
    const inn: DocNode = { type: 'wwBlock', attrs: { data: { id: 'i', kind: 'inn', inn: { stays: [{ row: 0 }] } } } };
    const doc: DocNode = { type: 'doc', content: [other, inn, { type: 'wwBlock', attrs: { data: { id: 'e', kind: 'encounter', enc } } }] };
    const next = freshInlineBlocks(doc);
    expect(next.content?.[0]).toBe(other);
    expect(next.content?.[1]).toBe(inn);
    const data = next.content?.[2]?.attrs?.['data'] as { enc: Encounter };
    expect(data.enc.foes.every((f) => f.hp === null)).toBe(true);
    expect(freshInlineBlocks(next)).toBe(next);
  });

  it('eine kopierte Feldliste wird keine zweite – sie folgt dem Original', () => {
    const stats = { title: 'Wesen', define: true, def: null, fields: [{ id: 'tp', name: 'TP', type: 'pool' }], values: {} };
    const doc: DocNode = { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { id: 'w', kind: 'stats', stats } } }] };
    const copy = freshInlineBlocks(doc, 'regeln');
    const data = copy.content?.[0]?.attrs?.['data'] as { stats: Record<string, unknown> };
    expect(data.stats['define']).toBeUndefined();
    expect(data.stats['def']).toEqual({ page: 'regeln', key: 'w' });
    expect(data.stats['fields']).toEqual(stats.fields);
    expect((freshInlineBlocks(doc).content?.[0]?.attrs?.['data'] as { stats: Record<string, unknown> }).stats['def']).toBeNull();
  });
});

describe('Rückgängig', () => {
  it('bringt weggenommene Wesen zurück, ohne späteren Schaden zu verlieren', () => {
    const mk = ids();
    let enc = addGroup(emptyEncounter(), 'flink', 3, mk);
    enc = addGroup(enc, 'moor', 1, mk);
    const g = enc.groups[0]!;
    const [, f2, f3] = foesOf(enc, g.id);
    enc = adjustFoe(enc, f3!.id, '-4', { max: 7 })!;
    expect(groupTouched(enc, g.id)).toBe(true);
    expect(groupTouched(enc, enc.groups[1]!.id)).toBe(false);
    // Anzahl senken: zuerst fallen die Unberührten weg, das beschädigte bleibt.
    const r = setCount(enc, g.id, 1, mk);
    expect(r.removed).toHaveLength(2);
    // Danach geht der Kampf weiter …
    let now = adjustFoe(r.enc, foesOf(r.enc, g.id)[0]!.id, '-1', { max: 7 })!;
    now = restoreFoes(now, g, r.removed);
    expect(now.groups[0]?.count).toBe(3);
    expect(foesOf(now, g.id).map((f) => [f.n, f.hp])).toEqual([
      [1, null],
      [2, null],
      [3, 2],
    ]);
    // Ganze Gruppe weg und zurück – an ihre alte Stelle.
    const foes = foesOf(now, g.id);
    const gone = removeGroup(now, g.id);
    const back = restoreFoes(gone, g, foes, 0);
    expect(back.groups.map((x) => [x.page, x.count])).toEqual([
      ['flink', 3],
      ['moor', 1],
    ]);
    expect(foesOf(back, g.id).map((f) => f.hp)).toEqual([null, null, 2]);
    // Schon da: nichts doppelt.
    expect(restoreFoes(back, g, foes)).toBe(back);
    expect(f2).toBeDefined();
  });

  it('belegte Nummern bekommen neue', () => {
    const mk = ids();
    const enc = addGroup(emptyEncounter(), 'flink', 2, mk);
    const g = enc.groups[0]!;
    const r = setCount(enc, g.id, 1, mk);
    const grown = setCount(r.enc, g.id, 2, mk).enc;
    const back = restoreFoes(grown, g, r.removed);
    expect(foesOf(back, g.id).map((f) => f.n)).toEqual([1, 2, 3]);
    expect(back.groups[0]?.count).toBe(3);
  });

  it('Zurücksetzen rückgängig: nur Unberührte bekommen ihren alten Stand', () => {
    const mk = ids();
    let enc = addGroup(emptyEncounter(), 'flink', 2, mk);
    const [a, b] = enc.foes;
    enc = adjustFoe(enc, a!.id, '-3', { max: 7 })!;
    enc = toggleDown(adjustFoe(enc, b!.id, '-1', { max: 7 })!, b!.id);
    const before = enc;
    let now = resetEncounter(enc);
    now = adjustFoe(now, b!.id, '-5', { max: 7 })!;
    const back = undoReset(now, before);
    expect(back.foes.map((f) => [f.hp, f.down])).toEqual([
      [4, undefined],
      [2, undefined],
    ]);
    expect(undoReset(back, back)).toBe(back);
  });
});

describe('Auswahl', () => {
  it('bietet „im Bestiarium anlegen“ nur ohne gleichnamigen Treffer an', () => {
    expect(offerNewFoe([{ title: 'Flinkzahn' }], 'flinkzahn ')).toBe(false);
    expect(offerNewFoe([{ title: 'Flinkzahn' }], 'Flink')).toBe(true);
    expect(offerNewFoe([], '  ')).toBe(false);
  });

  it('0 Lebenspunkte zählen als besiegt', () => {
    expect(foeDown({ id: 'a', group: 'g', n: 1, hp: 0 }, 0)).toBe(true);
    expect(foeDown({ id: 'a', group: 'g', n: 1, hp: 3, down: true }, 3)).toBe(true);
    expect(foeDown({ id: 'a', group: 'g', n: 1, hp: null }, 7)).toBe(false);
  });

  it('liest die Anzahl vor dem Namen', () => {
    expect(parseCountQuery('3 gob')).toEqual({ count: 3, query: 'gob' });
    expect(parseCountQuery('3x gob')).toEqual({ count: 3, query: 'gob' });
    expect(parseCountQuery('3× gob')).toEqual({ count: 3, query: 'gob' });
    expect(parseCountQuery('3 × gob')).toEqual({ count: 3, query: 'gob' });
    expect(parseCountQuery('3 x gob')).toEqual({ count: 3, query: 'gob' });
    expect(parseCountQuery('gob')).toEqual({ count: 1, query: 'gob' });
    expect(parseCountQuery('2 xorn')).toEqual({ count: 2, query: 'xorn' });
    expect(parseCountQuery('4')).toEqual({ count: 4, query: '' });
    expect(parseCountQuery('0 gob').count).toBe(1);
  });

  it('zeigt Wesen aus dem Bestiarium zuerst, andere Seiten bleiben darunter', () => {
    const pages = [
      page('p', 'Flinkzahns Mutter'),
      page('b', 'Flinkzahn', 'bestiary'),
      page('s', 'Schlammwurm', 'bestiary'),
      { ...page('t', 'Flinkzahn Vorlage'), isTemplate: true },
      { ...page('d', 'Flinkzahn alt', 'bestiary'), deletedAt: 1 },
    ];
    expect(encounterCandidates(pages, 'flinkzahn').map((p) => p.id)).toEqual(['b', 'p']);
    expect(encounterCandidates(pages, '').map((p) => p.id)).toEqual(['b', 's']);
    expect(encounterCandidates(pages, 'flink', 1).map((p) => p.id)).toEqual(['b']);
  });

  it('Seiten mit Lebenspunkten stehen vor Gliederungsseiten, Zaubern und Regeln – keine fällt weg', () => {
    const stats = { title: '', fields: [{ id: 'tp', name: 'TP', type: 'pool' as const }], values: { tp: { cur: 7, max: 7 } } };
    const withLife = (id: string, title: string): Page => ({
      ...page(id, title, 'bestiary'),
      content: { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { id: `${id}-w`, kind: 'stats', stats } } }] },
    });
    const pages = [page('g', 'Goblinoide', 'bestiary'), withLife('k', 'Goblin'), page('z', 'Goblinfluch', 'spells'), withLife('a', 'Aboleth')];
    expect(encounterCandidates(pages, '').map((p) => p.id)).toEqual(['a', 'k', 'g']);
    expect(encounterCandidates(pages, 'goblin').map((p) => p.id)).toEqual(['k', 'g', 'z']);
  });
});

/** Verlauf einer Figur: Namen statt Kennungen, ein entfernter Gegenstand als eine Zeile. Erfundene Welt. */
import { describe, expect, it } from 'vitest';
import { historyRows, restoreRow } from './charHistory';
import { B } from './build';
import type { CharEntries, Json, LostValue } from './charDoc';
import { charStatsLabel } from './charLink';
import { charPageId, newCharPage, statsBlockId } from './charPage';
import { rulesLookup, type RulesPage } from './rulesPackage';

const lost = (path: string, v: Json, replacedAt = 50): LostValue => ({ path, v, s: { at: 5, n: 0, by: 'geraet' }, replacedAt });
const page = (id: string, title: string, more: Partial<RulesPage> = {}): RulesPage => ({ id, title, icon: '', parentId: null, order: 0, area: 'rules', kindIds: [], rules: [], levels: null, ...more });
const rules = rulesLookup([
  page('sp-elf', 'Elf'),
  page('cls', 'Magier'),
  page('zauber-1', 'Feuerball'),
  page('ref-stab', 'Stab des Feuers'),
  page('stil', 'Kampfstil', {
    rules: [{ id: 'r', rule: { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'cstil', label: 'Stil', count: 1, from: { from: 'list', options: [{ id: 'o1', label: 'Bogen', effects: [] }] } }] } }],
  }),
]);
const values = (list: LostValue[], e: CharEntries = {}) => historyRows(list, [], e, { rules }).map((r) => r.value);

describe('Verlauf mit Namen', () => {
  it('Seiten, Stufen, Wahlen und Verfahren', () => {
    expect(values([lost(B.species, 'sp-elf')])).toEqual(['Elf']);
    expect(values([lost('lvl/5', { cls: 'cls', hp: 5 })])).toEqual(['Magier, TP-Wurf 5']);
    expect(values([lost('lvl/6', { cls: 'cls', hp: null })])).toEqual(['Magier, TP-Wurf offen']);
    expect(values([lost('choice/cls/spells/1', ['zauber-1', 'arcana'])])).toEqual(['Feuerball, Arkane Kunde']);
    expect(values([lost('choice/stil/cstil/1', ['o1'])])).toEqual(['Bogen']);
    expect(values([lost('st/etwas', { a: 1 })])).toEqual(['frühere Angaben']);
  });
});

describe('Entfernter Gegenstand', () => {
  const dead = (at: number) => ({ v: null, s: { at, n: 0, by: 'geraet' } });
  const gone: CharEntries = { 'inv/i1/ref': dead(50), 'inv/i1/qty': dead(50), 'inv/i1/eq': dead(50), 'inv/i1/note': dead(50) };
  const history = [lost('inv/i1/ref', 'ref-stab'), lost('inv/i1/qty', 1), lost('inv/i1/eq', true), lost('inv/i1/note', 'warm'), lost('inv/i1/note', 'kalt', -9000)];
  const ctx = { rules, pageTitle: (id: string) => rules.page(id)?.title };
  it('ist eine Zeile und kommt als Ganzes zurück', () => {
    const rows = historyRows(history, [], gone, ctx);
    expect(rows.map((r) => `${r.what}: ${r.value}`)).toEqual(['Inventar: Stab des Feuers entfernt', 'Inventar · Stab des Feuers · Notiz: kalt']);
    const s = { at: 99, n: 0, by: 'sl' };
    expect(restoreRow(rows[0]!, s, { history, entries: gone })).toEqual({ 'inv/i1/ref': { v: 'ref-stab', s }, 'inv/i1/qty': { v: 1, s }, 'inv/i1/eq': { v: true, s }, 'inv/i1/note': { v: 'warm', s } });
    const again = historyRows(history, [], restoreRow(rows[0]!, s, { history, entries: gone }), ctx);
    expect([again.length, again[0]!.value, again[0]!.same]).toEqual([2, 'Stab des Feuers entfernt', true]);
  });
  it('ein vorhandener Gegenstand behält seine einzelnen Zeilen', () => {
    const e: CharEntries = { ...gone, 'inv/i1/ref': { v: 'ref-stab', s: { at: 60, n: 0, by: 'sl' } } };
    expect(historyRows(history, [], e, ctx)).toHaveLength(5);
  });
});

it('nur der gespiegelte Werte-Block der Figur ist zum Zuklappen', () => {
  const p = newCharPage({ doc: { id: 'k1', owner: 'p1', rev: 1, e: {} } as unknown as Parameters<typeof newCharPage>[0]['doc'], ownerName: 'Probe', sets: [], order: 1, now: 1 });
  expect(p.id).toBe(charPageId('k1'));
  expect(charStatsLabel(p, statsBlockId(p.id))).toBe('Alle Werte einzeln');
  expect(charStatsLabel(p, 'anderer')).toBeNull();
  expect(charStatsLabel({ ...p, id: 'kopie' }, statsBlockId(p.id))).toBeNull();
});

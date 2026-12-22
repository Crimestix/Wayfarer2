import { describe, expect, it } from 'vitest';
import type { CharEntries, Json } from '../domain/charDoc';
import { groupView, takeItem, type Transfer, type TransferChar } from '../domain/group';
import type { CharChanges } from '../domain/sheet';
import { foreignMark, itemLine, itemTitle, nestedItems, noteLine, questLine, whenText } from './format';
import { moveWithUndo } from './moves';

let at = 1000;
const entries = (o: Record<string, Json>, by = 'a'): CharEntries => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { v, s: { at: (at += 1), n: 0, by } }]));
const one = (id: string, name: string, more: Record<string, Json> = {}): Record<string, Json> => ({ [`inv/${id}/name`]: name, [`mv/${id}/b`]: { n: 1, who: 'Rabe', why: 'new' }, ...more });

describe('Liste der Gegenstände', () => {
  it('rückt den Inhalt unter seinen Behälter', () => {
    const v = groupView(entries({ ...one('seil', 'Seil', { 'inv/seil/in': 'kiste' }), ...one('trank', 'Trank'), ...one('kiste', 'Kiste') }));
    expect(nestedItems(v.items).map((r) => [r.item.name, r.depth])).toEqual([['Trank', 0], ['Kiste', 0], ['Seil', 1]]);
  });
  it('zeigt jeden Gegenstand einmal, auch wenn zwei Behälter ineinander liegen', () => {
    const v = groupView(entries({ ...one('a', 'Kiste', { 'inv/a/in': 'b' }), ...one('b', 'Truhe', { 'inv/b/in': 'a' }) }));
    expect(nestedItems(v.items).map((r) => r.item.id).sort()).toEqual(['a', 'b']);
  });
  it('nennt Menge, Träger, Behälter und Notiz', () => {
    const [i] = groupView(entries({ ...one('a', 'Fackel', { 'inv/a/who': 'Ilka', 'inv/a/note': 'aus der\nGruft', 'inv/a/wt': 0.5 }), 'mv/a/c': { n: 2, who: 'Ilka', why: 'new' } })).items;
    expect(itemTitle(i!)).toBe('3 × Fackel');
    expect(itemLine(i!, 'Kiste')).toContain('in Kiste · bei Ilka · 1,5 kg · aus der Gruft');
  });
});

describe('kurze Zeilen', () => {
  it('Quest: Angaben, sonst Text', () => {
    const [q, r] = groupView(entries({ 'quest/a/title': 'Turm', 'quest/a/giver': 'Olm', 'quest/a/reward': '50 GM', 'quest/b/title': 'Brunnen', 'quest/b/text': 'Etwas\nlebt darin' })).quests;
    expect(questLine(q!)).toBe('von Olm · Belohnung: 50 GM');
    expect(questLine(r!)).toBe('Etwas lebt darin');
  });
  it('Notiz ohne Titel wiederholt ihre erste Zeile nicht', () => {
    const [n, m] = groupView(entries({ 'note/a/text': 'Der Wirt\nweiß mehr', 'note/b/title': 'Wirt', 'note/b/text': 'Wirt lügt' })).notes;
    expect([n!.label, noteLine(n!)]).toEqual(['Der Wirt', 'weiß mehr']);
    expect(noteLine(m!)).toBe('Wirt lügt');
  });
});

it('Uhrzeiten', () => {
  const now = new Date(2026, 5, 10, 14, 0).getTime();
  const t = (y: number, m: number, d: number, h: number, min: number): string => whenText(new Date(y, m, d, h, min).getTime(), now);
  expect([whenText(now + 5000, now), t(2026, 5, 10, 13, 48), t(2026, 5, 10, 9, 5), t(2026, 5, 9, 23, 59), t(2026, 5, 2, 8, 0), t(2025, 11, 24, 8, 0)]).toEqual(['gerade eben', 'vor 12 Min.', '09:05', 'gestern 23:59', '2. 6.', '24. 12. 2025']);
});

describe('foreignMark', () => {
  const theirs = entries({ 'note/a/title': 'x', 'note/a/text': 'y' }, 'anderes');
  it('ist leer ohne Fremdes und bleibt bei eigenen Einträgen gleich', () => {
    expect(foreignMark(entries({ 'note/b/title': 'mein' }, 'ich'), 'ich')).toBe('');
    expect(foreignMark({ ...theirs, ...entries({ 'note/b/title': 'mein' }, 'ich') }, 'ich')).toBe(foreignMark(theirs, 'ich'));
  });
  it('ändert sich bei jeder fremden Änderung, nicht durch die Reihenfolge', () => {
    expect(foreignMark(Object.fromEntries(Object.entries(theirs).reverse()), 'ich')).toBe(foreignMark(theirs, 'ich'));
    expect(foreignMark({ ...theirs, ...entries({ 'note/a/text': 'y' }, 'anderes') }, 'ich')).not.toBe(foreignMark(theirs, 'ich'));
  });
});

describe('moveWithUndo', () => {
  const put = (e: CharEntries, c: CharChanges): CharEntries => ({ ...e, ...entries(c as Record<string, Json>) });
  const world = () => {
    const state = { char: { id: 'figur', e: entries({ name: 'Rabe' }) }, group: { id: 'g', e: entries(one('a', 'Trank')) } };
    const run = (make: (c: TransferChar, g: TransferChar) => Transfer | null): boolean => {
      const t = make(state.char, state.group);
      if (!t) return false;
      state.char.e = put(state.char.e, t.char);
      state.group.e = put(state.group.e, t.group);
      return true;
    };
    return { state, run };
  };
  let n = 0;
  const b = { who: 'Rabe', id: () => `k${(n += 1)}` };
  it('nimmt samt Mitgehendem und macht beides rückgängig', () => {
    const { state, run } = world();
    const undo = moveWithUndo(run, (c, g) => takeItem(c, g, 'a', 1, b), (_e, c) => ({ ...c, 'v/tp': 7 }));
    expect(groupView(state.group.e).items).toEqual([]);
    expect(state.char.e['v/tp']?.v).toBe(7);
    expect(undo?.()).toBe(true);
    expect(groupView(state.group.e).items.map((i) => i.qty)).toEqual([1]);
    expect(state.char.e['v/tp']?.v).toBeNull();
    expect(undo?.()).toBe(false);
  });
  it('ist nichts da, geschieht nichts', () => {
    const { run } = world();
    expect(moveWithUndo(run, (c, g) => takeItem(c, g, 'fehlt', 1, b))).toBeNull();
  });
});

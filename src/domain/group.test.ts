import { describe, expect, it } from 'vitest';
import { isCharPath, mergeEntries, P, stampClock, viewOf, type CharEntries, type StampClock } from './charDoc';
import { emptyLocalGroup, groupAtHello, pushesOf, withAck, withLocal, withServer, type LocalChar } from './charOutbox';
import type { Purse } from './coins';
import {
  addGroupItem, addStep, bookCoins, charPurse, dropGroupItem, editGroupItem, editNote, editQuest, editStep, equalShare, fromSheetItem, giveCoins, giveItem, GP, GROUP_DOC,
  groupHasEntries, groupPathLabel, groupPurse, groupRoom, groupView, itemQty, joinItems, joinTargets, newNote, newQuest, removeNote, removeQuest, removeStep, setItemQty, settleItem, settlePurse, shareRound, takeCoins, takeItem,
  takeShare, undoChanges, undoTransfer, type Booker, type Transfer,
} from './group';
import { isToken } from './playerProtocol';
import { acceptPush } from './playerTable';
import type { RulesPage } from './rulesPackage';
import { addItemChanges, stampChanges, type CharChanges } from './sheet';

let count = 0;
const booker = (who: string, over: Partial<Booker> = {}): Booker => ({ who, id: () => `id${++count}`, ...over });
const purse = (p: Partial<Purse>): Purse => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...p });
let time = 1000;
const put = (e: CharEntries, c: CharChanges, by = 'g1'): CharEntries => mergeEntries(e, stampChanges(c, { at: ++time, n: 0, by })).merged;
const both = (char: CharEntries, group: CharEntries, t: Transfer | null, by = 'g1') => {
  if (!t) throw new Error('kein Zug');
  const s = { at: ++time, n: 0, by };
  return { char: mergeEntries(char, stampChanges(t.char, s)).merged, group: mergeEntries(group, stampChanges(t.group, s)).merged };
};
const rabe = booker('Rabe');
const ilka = booker('Ilka');
const rope = (id = 'seil', qty = 1): CharChanges => addItemChanges(id, 'Seil', qty);
const names = (e: CharEntries): string[] => groupView(e).items.map((i) => `${i.qty} ${i.name}`);

describe('Kennung und Pfade', () => {
  it('sind für den Dienst gültig', () => {
    expect(isToken(GROUP_DOC)).toBe(true);
    const id = 'a'.repeat(40);
    for (const p of [GP.move(id, id), GP.coin(id), GP.carrier(id), GP.item(id, 'o-bonus'), GP.note(id, 'text'), GP.quest(id, 'reward'), GP.step(id, id, 'done')]) expect(isCharPath(p)).toBe(true);
  });
});

describe('Gegenstände', () => {
  it('neu, stapeln, Menge setzen, entfernen und zurückholen', () => {
    let g = put({}, addGroupItem({}, rope('s1', 2), null, rabe));
    g = put(g, addGroupItem(g, rope('s2'), null, ilka));
    expect(names(g)).toEqual(['3 Seil']);
    g = put(g, setItemQty(g, 's1', 5, ilka));
    expect(itemQty(g, 's1')).toBe(5);
    const before = g;
    const drop = dropGroupItem(g, 's1', rabe);
    g = put(g, drop);
    expect(names(g)).toEqual([]);
    expect(groupView(g).log.map((l) => `${l.who}: ${l.text}`)).toEqual(['Rabe: 5 × Seil entfernt', 'Ilka: Seil: Menge +2', 'Ilka: Seil dazugelegt', 'Rabe: 2 × Seil dazugelegt']);
    g = put(g, undoChanges(before, drop, g));
    expect(names(g)).toEqual(['5 Seil']);
  });

  it('schnelle − und + desselben Geräts sind eine Buchung', () => {
    let g = put({}, addGroupItem({}, rope('s1', 5), null, rabe));
    const tap = () => booker('Rabe', { device: 'g1', now: time });
    g = put(g, setItemQty(g, 's1', 4, tap()));
    g = put(g, setItemQty(g, 's1', 3, tap()));
    expect(itemQty(g, 's1')).toBe(3);
    expect(groupView(g).log).toHaveLength(2);
    // Ein anderes Gerät überschreibt sie nie.
    g = put(g, setItemQty(g, 's1', 2, booker('Rabe', { device: 'g2', now: time })), 'g2');
    expect(groupView(g).log).toHaveLength(3);
    expect(itemQty(g, 's1')).toBe(2);
  });

  it('Angaben, Behälter, Gewicht aus dem Regelwerk', () => {
    const page = { id: 'srd-seil', title: 'Seil', item: { kind: 'gear', weight: 2.5, cost: '1 GM' } } as unknown as RulesPage;
    const rules = { page: (id: string) => (id === page.id ? page : undefined) };
    let g = put({}, addGroupItem({}, { ...rope('s1', 2), [P.item('s1', 'ref')]: 'srd-seil' }, null, rabe));
    g = put(g, addGroupItem(g, addItemChanges('t1', 'Truhe'), null, rabe));
    g = put(g, { ...editGroupItem('s1', { container: 't1', carrier: '  Packesel ' }), ...editGroupItem('t1', { weight: 10 }) });
    const v = groupView(g, rules);
    expect(v.items.find((i) => i.id === 's1')).toMatchObject({ container: 't1', totalWeight: 5, cost: '1 GM', carrier: 'Packesel' });
    expect(v.weight).toBe(15);
    // Truhe weg: das Seil liegt obenauf.
    g = put(g, dropGroupItem(g, 't1', rabe));
    expect(groupView(g, rules).items).toMatchObject([{ id: 's1', container: null }]);
  });

  it('übersetzt Änderungen aus dem Fenster des Bogens', () => {
    const g = put({}, addGroupItem({}, rope('s1', 2), null, rabe));
    const c = fromSheetItem(g, { 'inv/s1/qty': 4, 'inv/s1/eq': true, 'inv/s1/att': null, 'inv/s1/base': 'x' }, booker('Rabe', { id: () => 'b1' }));
    expect(c).toEqual({ 'mv/s1/b1': { n: 2, who: 'Rabe', why: 'set' }, 'inv/s1/base': 'x' });
  });

  it('zwei nehmen dasselbe letzte Stück: Hinweis mit Namen, „Ist geklärt“ zählt auch doppelt nur einmal', () => {
    const g = put({}, addGroupItem({}, rope('s1'), null, rabe));
    const a = both({}, g, takeItem({ id: 'figur1', e: {} }, g, 's1', 1, rabe), 'g1').group;
    const b = both({}, g, takeItem({ id: 'figur2', e: {} }, g, 's1', 1, ilka), 'g2').group;
    let m = mergeEntries(a, b).merged;
    expect(groupView(m).items[0]).toMatchObject({ qty: -1, over: { count: 1, by: ['Ilka'], text: 'Einmal zu viel genommen (Ilka)' } });
    m = mergeEntries(put(m, settleItem(m, 's1', rabe), 'g1'), put(m, settleItem(m, 's1', ilka), 'g2')).merged;
    expect(itemQty(m, 's1')).toBe(0);
    expect(settleItem(m, 's1', rabe)).toEqual({});
  });
});

describe('Zug zwischen Bogen und Gruppe', () => {
  const char = (e: CharEntries, id = 'figur1') => ({ id, e });

  it('alles am Exemplar wandert hin und zurück; angelegt und eingestimmt enden', () => {
    const full: CharChanges = { ...addItemChanges('k', 'Klinge'), 'inv/k/ref': 'srd-x', 'inv/k/note': 'Von Oma', 'inv/k/wt': 1.5, 'inv/k/cost': '15 GM', 'inv/k/base': 'srd-y', 'inv/k/o-bonus': ['plus1'], 'inv/k/eq': true, 'inv/k/att': true };
    const e = put({}, full);
    const there = both(e, {}, giveItem(char(e), {}, 'k', 1, rabe));
    expect(viewOf(there.char).inventory).toEqual([]);
    const [it] = groupView(there.group).items;
    expect(it).toMatchObject({ qty: 1, name: 'Klinge', item: { ref: 'srd-x', note: 'Von Oma', weight: 1.5, cost: '15 GM', base: 'srd-y', picks: { bonus: ['plus1'] }, equipped: false, attuned: false } });
    const back = both(there.char, there.group, takeItem(char(there.char), there.group, it!.id, 1, rabe));
    expect(groupView(back.group).items).toEqual([]);
    expect(viewOf(back.char).inventory).toMatchObject([{ name: 'Klinge', ref: 'srd-x', note: 'Von Oma', qty: 1, equipped: false, attuned: false, picks: { bonus: ['plus1'] } }]);
  });

  it('Teilmengen und Stapeln; mit eigener Notiz oder anderer Wahl bleibt es getrennt', () => {
    let e = put({}, addItemChanges('p', 'Pfeil', 20));
    let g: CharEntries = {};
    ({ char: e, group: g } = both(e, g, giveItem(char(e), g, 'p', 5, rabe)));
    ({ char: e, group: g } = both(e, g, giveItem(char(e), g, 'p', 3, rabe)));
    expect(names(g)).toEqual(['8 Pfeil']);
    expect(viewOf(e).inventory[0]?.qty).toBe(12);
    ({ char: e, group: g } = both(e, g, takeItem(char(e), g, groupView(g).items[0]!.id, 2, rabe)));
    expect(viewOf(e).inventory).toMatchObject([{ id: 'p', qty: 14 }]);
    e = put(e, { ...addItemChanges('q', 'Pfeil'), 'inv/q/note': 'Silber' });
    ({ char: e, group: g } = both(e, g, giveItem(char(e), g, 'q', 1, rabe)));
    expect(names(g)).toEqual(['6 Pfeil', '1 Pfeil']);
    e = put(e, { ...addItemChanges('r', 'Pfeil'), 'inv/r/o-bonus': ['plus1'] });
    ({ char: e, group: g } = both(e, g, giveItem(char(e), g, 'r', 1, rabe)));
    expect(names(g)).toEqual(['6 Pfeil', '1 Pfeil', '1 Pfeil']);
    // Mehr als da ist: alles. Nichts da: kein Zug.
    expect(giveItem(char(e), g, 'p', 99, rabe)?.char['inv/p/name']).toBeNull();
    expect(giveItem(char(e), g, 'weg', 1, rabe)).toBeNull();
    expect(giveItem(char(e), g, 'p', 0, rabe)).toBeNull();
  });

  it('ein Behälter nimmt seinen Inhalt mit, auch verschachtelt und zurück; ein Kreis hängt nicht', () => {
    let e = put({}, { ...addItemChanges('r', 'Rucksack'), ...addItemChanges('b', 'Beutel'), 'inv/b/in': 'r', ...addItemChanges('w', 'Würfel', 3), 'inv/w/in': 'b' });
    let g = put({}, addGroupItem({}, addItemChanges('w9', 'Würfel'), null, ilka));
    ({ char: e, group: g } = both(e, g, giveItem(char(e), g, 'r', 1, rabe)));
    expect(viewOf(e).inventory).toEqual([]);
    const v = groupView(g);
    const id = (n: string): string => v.items.filter((i) => i.name === n).at(-1)!.id;
    expect(names(g)).toEqual(expect.arrayContaining(['1 Rucksack', '1 Beutel', '3 Würfel', '1 Würfel']));
    expect(v.items.find((i) => i.name === 'Beutel')?.container).toBe(id('Rucksack'));
    expect(v.items.find((i) => i.qty === 3)?.container).toBe(id('Beutel'));
    expect(v.log[0]?.text).toContain('hineingelegt');
    ({ char: e, group: g } = both(e, g, takeItem(char(e), g, id('Rucksack'), 1, rabe)));
    expect(names(g)).toEqual(['1 Würfel']);
    const inv = viewOf(e).inventory;
    expect(inv.find((i) => i.name === 'Würfel')).toMatchObject({ qty: 3, container: inv.find((i) => i.name === 'Beutel')?.id });
    const loop = put({}, { ...addItemChanges('a', 'Kiste'), 'inv/a/in': 'c', ...addItemChanges('c', 'Sack'), 'inv/c/in': 'a' });
    expect(names(both(loop, {}, giveItem(char(loop), {}, 'a', 1, rabe)).group).sort()).toEqual(['1 Kiste', '1 Sack']);
  });

  // Dieselbe Figur auf zwei Geräten: siehe charCounts.test.ts.

  it('wer sein überzähliges Stück zurücklegt, gleicht „einmal zu viel genommen“ aus – auch mit Notiz', () => {
    const g = put({}, { ...addGroupItem({}, addItemChanges('r', 'Ring'), null, ilka), 'inv/r/note': 'glüht' });
    const a = both({}, g, takeItem(char({}), g, 'r', 1, rabe), 'g1');
    const b = both({}, g, takeItem(char({}, 'figur2'), g, 'r', 1, ilka), 'g2');
    const m = mergeEntries(a.group, b.group).merged;
    expect(names(m)).toEqual(['-1 Ring']);
    const back = both(a.char, m, giveItem(char(a.char), m, viewOf(a.char).inventory[0]!.id, 1, rabe));
    expect(names(back.group)).toEqual([]);
    // Neu dazugelegt gleicht es ebenso aus.
    const plain = { ...m, 'inv/r/note': { v: null, s: { at: ++time, n: 0, by: 'g1' } } };
    expect(names(put(plain, addGroupItem(plain, addItemChanges('r2', 'Ring', 3), null, rabe)))).toEqual(['2 Ring']);
  });

  it('Rückgängig ganz oder gar nicht', () => {
    const e = put({}, addItemChanges('p', 'Pfeil', 5));
    const before = { char: e, group: {} as CharEntries };
    const t = giveItem(char(e), {}, 'p', 2, rabe)!;
    const now = both(e, {}, t);
    const u = undoTransfer(before, t, now);
    const back = both(now.char, now.group, u);
    expect(viewOf(back.char).inventory[0]?.qty).toBe(5);
    expect(groupView(back.group)).toMatchObject({ items: [], log: [] });
    // Inzwischen genommen bzw. am Bogen verbraucht: geht nicht mehr.
    const gid = groupView(now.group).items[0]!.id;
    expect(undoTransfer(before, t, both({}, now.group, takeItem(char({}, 'figur2'), now.group, gid, 1, ilka))) ?? null).toBeNull();
    expect(undoTransfer(before, t, { char: put(now.char, { 'inv/p/qty': 1 }), group: now.group })).toBeNull();
  });

  it('Rückgängig eines neuen Gegenstands lässt die Angaben stehen, wenn ihn inzwischen jemand anders gebucht hat', () => {
    const add = addGroupItem({}, rope('s1'), null, rabe);
    let g = put({}, add);
    g = put(g, addGroupItem(g, rope('s2', 2), null, ilka));
    g = put(g, undoChanges({}, add, g));
    expect(names(g)).toEqual(['2 Seil']);
  });

  it('… auch wenn dessen Buchung erst nach dem Rückgängig ankommt', () => {
    const add = { ...addGroupItem({}, rope('s1'), null, rabe), 'inv/s1/cost': '1 GM' };
    const g = put({}, add);
    const other = put(g, addGroupItem(g, { ...rope('s2'), 'inv/s2/cost': '1 GM' }, null, ilka), 'g2');
    const mine = put(g, undoChanges({}, add, g));
    expect(names(mine)).toEqual([]);
    expect(groupView(mergeEntries(mine, other).merged).items).toMatchObject([{ qty: 1, name: 'Seil', cost: '1 GM' }]);
  });
});

const itemsIn = (e: CharEntries, name: string): number => viewOf(e).inventory.filter((i) => i.name === name).reduce((n, i) => n + i.qty, 0);
const groupItems = (e: CharEntries, name: string): number => groupView(e).items.filter((i) => i.name === name).reduce((n, i) => n + i.qty, 0);

describe('Kasse', () => {
  it('Einnahme, Ausgabe mit Wechseln, Verlauf ohne Wechselzeile', () => {
    let g = put({}, bookCoins({}, 'in', purse({ pp: 1, gp: 2 }), rabe, 'Beute')!);
    g = put(g, bookCoins(g, 'out', purse({ gp: 5 }), ilka)!);
    expect(groupPurse(g)).toEqual(purse({ gp: 7 }));
    expect(groupView(g).log.map((l) => [l.who, l.text, l.note])).toEqual([['Ilka', '5 GM ausgegeben', ''], ['Rabe', '1 PM, 2 GM eingenommen', 'Beute']]);
    expect(bookCoins(g, 'out', purse({ gp: 8 }), ilka)).toBeNull();
    expect(bookCoins(g, 'in', purse({}), ilka)).toBeNull();
  });

  it('einlegen und nehmen wechselt auch am Bogen; zu wenig ergibt nichts', () => {
    let e = put({}, { 'st/pp': 1 });
    let g: CharEntries = {};
    // Zweimal dieselbe Summe aus demselben Platin: jede Buchung zählt.
    ({ char: e, group: g } = both(e, g, giveCoins({ id: 'f', e }, purse({ gp: 4 }), rabe)));
    ({ char: e, group: g } = both(e, g, giveCoins({ id: 'f', e }, purse({ gp: 4 }), rabe)));
    expect([charPurse(e), groupPurse(g)]).toEqual([purse({ gp: 2 }), purse({ gp: 8 })]);
    expect(giveCoins({ id: 'f', e }, purse({ gp: 3 }), rabe)).toBeNull();
    ({ char: e, group: g } = both(e, g, takeCoins({ id: 'f', e }, g, purse({ sp: 5 }), rabe)));
    expect(charPurse(e)).toEqual(purse({ gp: 2, sp: 5 }));
    expect(groupPurse(g)).toEqual(purse({ gp: 7, sp: 5 }));
  });

  const take = (g: CharEntries, who: string, parts: number, fresh = false) => both({}, g, takeShare({ id: `figur${who}`, e: {} }, g, parts, booker(who), fresh), who);

  it('gleich aufteilen: der Erste legt fest, spätere Einnahmen gehören zur nächsten Teilung', () => {
    let g = put({}, bookCoins({}, 'in', purse({ gp: 100 }), rabe)!);
    g = take(g, 'A', 4).group;
    g = put(g, bookCoins(g, 'in', purse({ gp: 1 }), rabe)!);
    for (const who of ['B', 'C', 'D']) {
      expect(shareRound(g)).toMatchObject({ by: 'A', of: 4, eachText: '25 GM' });
      const r = take(g, who, 4);
      expect(charPurse(r.char)).toEqual(purse({ gp: 25 }));
      g = r.group;
    }
    expect(shareRound(g)).toBeNull();
    expect(groupPurse(g)).toEqual(purse({ gp: 1 }));
  });

  it('gleich aufteilen: andere Zahl als der Erste wird bemerkt, „neu teilen“ beginnt von vorn', () => {
    let g = put({}, bookCoins({}, 'in', purse({ gp: 100 }), rabe)!);
    g = take(g, 'A', 5).group;
    expect(equalShare(g, 4, 'B')).toMatchObject({ differs: true, text: '25 GM', round: { of: 5, eachText: '20 GM' } });
    expect(equalShare(g, 5, 'B')).toMatchObject({ differs: false, text: '20 GM' });
    expect(equalShare(g, 4, 'A', true)).toMatchObject({ already: false, round: null, text: '20 GM' });
    g = take(g, 'A', 4, true).group;
    expect(shareRound(g)).toMatchObject({ of: 4, eachText: '20 GM', taken: ['A'] });
    // Reicht es nicht mehr für einen ganzen Anteil, ist die Teilung vorbei.
    g = put(g, bookCoins(g, 'out', purse({ gp: 50 }), rabe)!);
    expect(shareRound(g)).toBeNull();
  });

  it('gleich aufteilen: beginnen zwei ohne Netz, ist es dieselbe Teilung mit den Angaben des Ersten', () => {
    const g = put({}, bookCoins({}, 'in', purse({ gp: 100 }), rabe)!);
    const m = mergeEntries(take(g, 'A', 5).group, take(g, 'B', 4).group).merged;
    expect(shareRound(m)).toMatchObject({ by: 'A', of: 5, taken: ['A', 'B'] });
  });

  it('gleich aufteilen: der Letzte bekommt so viel wie der Erste, danach beginnt eine neue Runde', () => {
    let g = put({}, bookCoins({}, 'in', purse({ gp: 13, sp: 4 }), rabe)!);
    const got: Purse[] = [];
    for (const who of ['A', 'B', 'C', 'D']) {
      const s = equalShare(g, 4, who);
      expect(s.already).toBe(false);
      const r = both({}, g, takeShare({ id: `figur${who}`, e: {} }, g, 4, booker(who)));
      g = r.group;
      got.push(charPurse(r.char));
      if (who === 'A') expect(equalShare(g, 4, 'A')).toMatchObject({ already: true, round: { taken: ['A'] }, text: '3 GM, 1 SM' });
    }
    expect(got).toEqual(Array(4).fill(purse({ gp: 3, sp: 1 })));
    expect(groupPurse(g)).toEqual(purse({ gp: 1 }));
    expect(equalShare(g, 4, 'A')).toMatchObject({ already: false, round: null, share: purse({}) });
    expect(takeShare({ id: 'figurA', e: {} }, g, 4, booker('A'))).toBeNull();
  });

  it('unter 0: Hinweis mit Namen, geklärt bucht auf 0', () => {
    const g = put({}, bookCoins({}, 'in', purse({ gp: 5 }), rabe)!);
    let m = mergeEntries(put(g, bookCoins(g, 'out', purse({ gp: 5 }), rabe)!, 'g1'), put(g, bookCoins(g, 'out', purse({ gp: 4 }), ilka)!, 'g2')).merged;
    expect(groupView(m).purseOver).toEqual({ missing: purse({ gp: 4 }), by: ['Ilka'], text: '4 GM zu viel entnommen (Ilka)' });
    m = mergeEntries(put(m, settlePurse(m, rabe)), put(m, settlePurse(m, ilka), 'g2')).merged;
    expect(groupPurse(m)).toEqual(purse({}));
    expect(groupView(m).purseOver).toBeNull();
  });
});

describe('Aufräumen', () => {
  it('doppelte Zeilen zusammenlegen: Menge, Angaben und Inhalt gehen mit; zwei zugleich zählt einmal', () => {
    let g = put({}, { ...addItemChanges('a', 'Kiste'), 'inv/a/note': 'grün', 'inv/a/who': 'Tom', ...rope('s1'), 'inv/s1/in': 'a', ...addItemChanges('b', ' kiste ') });
    for (const p of Object.keys(g)) if (/\/(qty|eq)$/.test(p)) delete g[p];
    g = put(g, { ...setItemQty(g, 'a', 1, rabe), ...setItemQty(g, 'b', 2, rabe), ...setItemQty(g, 's1', 1, rabe) });
    expect(joinTargets(g, 'a').map((i) => i.id)).toEqual(['b']);
    expect(joinTargets(g, 's1')).toEqual([]);
    const m = mergeEntries(put(g, joinItems(g, 'a', 'b', rabe), 'g1'), put(g, joinItems(g, 'a', 'b', ilka), 'g2')).merged;
    expect(groupView(m).items).toMatchObject([{ id: 'b', qty: 3, carrier: 'Tom', item: { note: 'grün' } }, { id: 's1', container: 'b' }]);
    expect(groupView(m).log.some((l) => l.why === 'join')).toBe(false);
    const c = joinItems(g, 'a', 'b', rabe);
    const now = put(g, c);
    expect(groupView(put(now, undoChanges(g, c, now))).items.map((i) => [i.id, i.qty])).toEqual([['a', 1], ['b', 2], ['s1', 1]]);
  });

  it('andere Notiz, andere Wahl oder anderer Name bleiben getrennt', () => {
    let g: CharEntries = {};
    for (const [id, more] of [['a', { 'inv/a/note': 'x' }], ['b', { 'inv/b/note': 'y' }], ['c', { 'inv/c/o-bonus': ['plus1'] }]] as const) g = put(g, addGroupItem(g, { ...addItemChanges(id, 'Klinge'), ...more } as CharChanges, null, rabe));
    for (const id of ['a', 'b', 'c']) expect(joinTargets(g, id)).toEqual([]);
  });

  it('warnt, bevor der Platz voll ist', () => {
    const text = (n: number) => put({}, newNote('n1', rabe, { text: 'x'.repeat(n) }));
    expect([groupRoom({}).state, groupRoom(text(850_000)), groupRoom(text(980_000)).state]).toEqual(['ok', { state: 'near', percent: 85 }, 'full']);
  });
});

describe('Notizen und Quests', () => {
  it('Notiz: Titel oder erste Zeile, Angeheftetes zuerst, stabile Reihenfolge, entfernen und zurück', () => {
    let g = put({}, newNote('n1', rabe, { text: '\nDer Wirt lügt.\nSicher.' }));
    g = put(g, newNote('n2', ilka, { title: 'Namen' }));
    g = put(g, editNote('n1', { title: '', text: 'Der Wirt lügt nicht.' }));
    expect(groupView(g).notes.map((n) => n.label)).toEqual(['Der Wirt lügt nicht.', 'Namen']);
    g = put(g, editNote('n2', { pinned: true }));
    expect(groupView(g).notes.map((n) => [n.id, n.by])).toEqual([['n2', 'Ilka'], ['n1', 'Rabe']]);
    const before = g;
    const gone = removeNote(g, 'n1');
    g = put(g, gone);
    expect(groupView(g).notes).toHaveLength(1);
    expect(groupView(put(g, undoChanges(before, gone, g))).notes).toHaveLength(2);
    // Schreibt jemand nach dem Entfernen weiter, ist sie wieder da.
    expect(groupView(put(g, editNote('n1', { text: 'Doch.' }))).notes).toHaveLength(2);
  });

  it('Quest mit Schritten: Reihenfolge bleibt beim Ändern und Abhaken', () => {
    let g = put({}, newQuest('q1', ' Der  Turm ', rabe));
    expect(newQuest('q2', ' ', rabe)).toEqual({});
    g = put(g, addStep('q1', 's1', 'Tür finden', rabe));
    g = put(g, addStep('q1', 's2', 'Hinein', ilka));
    g = put(g, { ...editStep('q1', 's1', { text: 'Tür suchen', done: true }), ...editQuest('q1', { state: 'active', reward: '50 GM', title: '' }) });
    const [q] = groupView(g).quests;
    expect(q).toMatchObject({ title: 'Der Turm', state: 'active', reward: '50 GM', by: 'Rabe', doneSteps: 1, steps: [{ id: 's1', text: 'Tür suchen', done: true }, { id: 's2', done: false }] });
    expect(groupView(put(g, removeStep(g, 'q1', 's1'))).quests[0]?.steps).toHaveLength(1);
    const gone = removeQuest(g, 'q1');
    const after = put(g, gone);
    expect(groupView(after).questGroups).toEqual([]);
    expect(groupHasEntries(after)).toBe(false);
    expect(groupView(put(after, undoChanges(g, gone, after))).quests[0]?.steps).toHaveLength(2);
    expect(groupPathLabel('quest/q1/reward', g)).toBe('Quest · Der Turm · Belohnung');
  });

  it('Unbekanntes und Kaputtes wird übergangen', () => {
    const s = { at: 1, n: 0, by: 'x' };
    const v = groupView({ 'neu/x': { v: 1, s }, 'mv/a/b': { v: 'x', s }, 'coin/c': { v: { gp: 'viel' }, s }, 'quest/q/state': { v: 'done', s }, 'note/n/pin': { v: true, s } });
    expect(v).toMatchObject({ items: [], notes: [], quests: [], purseText: 'nichts' });
  });
});

// ---------------------------------------------------------------- Eigenschaften

/** Kleiner fester Zufall (gleiche Saat, gleicher Lauf). */
function random(seed: number): (n: number) => number {
  let x = seed * 2654435761;
  return (n) => {
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((x ^ (x >>> 13)) >>> 0) % n;
  };
}

interface Device {
  who: string;
  char: CharEntries;
  group: LocalChar;
  clock: StampClock;
}

const gold = (p: Purse): number => p.cp + p.sp * 10 + p.ep * 50 + p.gp * 100 + p.pp * 1000;

/** Eine zufällige Handlung an diesem Gerät; liefert, um wie viel sich Seile und Kupferwert insgesamt ändern dürfen. */
function act(d: Device, rnd: (n: number) => number): { rope: number; coin: number } {
  const b = booker(d.who, { device: d.who, now: time });
  const g = d.group.e;
  const me = { id: `figur-${d.who}`, e: d.char };
  const items = groupView(g).items.filter((i) => i.name === 'Seil');
  const own = viewOf(d.char).inventory;
  const pick = items.length ? items[rnd(items.length)] : undefined;
  const mine = own.length ? own[rnd(own.length)] : undefined;
  let change = { rope: 0, coin: 0 };
  let t: Transfer | null = null;
  switch (rnd(7)) {
    case 0: {
      const n = 1 + rnd(4);
      t = { char: {}, group: addGroupItem(g, rope(b.id(), n), null, b) };
      change = { rope: n, coin: 0 };
      break;
    }
    case 1:
      if (mine) t = giveItem(me, g, mine.id, 1 + rnd(4), b);
      break;
    case 2:
      if (pick) t = takeItem(me, g, pick.id, 1 + rnd(3), b);
      break;
    case 3:
      t = giveCoins(me, purse({ gp: rnd(3), sp: rnd(5) }), b);
      break;
    case 4:
      t = takeCoins(me, g, purse({ gp: rnd(3), sp: rnd(5) }), b);
      break;
    case 5: {
      const c = bookCoins(g, 'in', purse({ gp: 3, sp: 2 }), b);
      if (c) t = { char: {}, group: c };
      change = { rope: 0, coin: 320 };
      break;
    }
    default:
      t = takeShare(me, g, 3, b);
  }
  if (!t) return { rope: 0, coin: 0 };
  const s = d.clock();
  d.char = mergeEntries(d.char, stampChanges(t.char, s)).merged;
  d.group = withLocal(d.group, stampChanges(t.group, s));
  return change;
}

describe('Zwei und mehr Geräte in beliebiger Reihenfolge', () => {
  it('gleiches Ergebnis überall, nichts verdoppelt, nichts verloren – auch mit Wiederholungen über den Dienst', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = random(seed);
      const devices: Device[] = ['Rabe', 'Ilka', 'Tom'].map((who) => ({ who, char: put({}, { ...rope('seil', 5), 'st/gp': 10, 'st/pp': 1 }), group: emptyLocalGroup(), clock: stampClock(who, rnd(500), () => ++time) }));
      const total = { rope: 15, coin: 3 * 2000 };
      let server: Parameters<typeof acceptPush>[0] = null;
      const sync = (d: Device) => {
        const pushes = pushesOf(d.group);
        for (const p of [...pushes, ...pushes]) {
          const r = acceptPush(server, p, { role: 'player', id: d.who }, time + 10_000);
          expect(r.refused).toBeUndefined();
          server = r.stored;
          // Manche Bestätigung geht unterwegs verloren.
          if (r.ack && rnd(3)) d.group = withAck(d.group, r.ack);
        }
        if (server) d.group = withServer(d.group, { t: 'char', char: server.id, owner: server.owner, rev: server.rev, e: server.e, full: true });
      };
      for (let i = 0; i < 40; i++) {
        const d = devices[rnd(3)]!;
        const c = act(d, rnd);
        total.rope += c.rope;
        total.coin += c.coin;
        if (rnd(4) === 0) sync(devices[rnd(3)]!);
      }
      for (const d of [...devices, ...devices]) sync(d);
      const [a, b, c] = devices.map((d) => groupView(d.group.e));
      expect(b).toEqual(a);
      expect(c).toEqual(a);
      expect(groupItems(devices[0]!.group.e, 'Seil') + devices.reduce((n, d) => n + itemsIn(d.char, 'Seil'), 0)).toBe(total.rope);
      expect(gold(groupPurse(devices[0]!.group.e)) + devices.reduce((n, d) => n + gold(charPurse(d.char)), 0)).toBe(total.coin);
    }
  });

  it('neuer Tisch mit kleinerem Stand: alles geht noch einmal hinaus, ohne sich zu verdoppeln', () => {
    const own = { ...withLocal(emptyLocalGroup(), put({}, addGroupItem({}, rope('s1', 3), null, rabe))), rev: 7, outbox: {} };
    expect(groupAtHello(own, 7)).toBe(own);
    const again = groupAtHello(own, 0);
    expect(again.rev).toBe(0);
    const r = acceptPush(null, pushesOf(again)[0]!, { role: 'sl' }, time);
    expect(itemQty(r.stored!.e, 's1')).toBe(3);
    expect(pushesOf(again)[0]!.create).toBeUndefined();
  });
});

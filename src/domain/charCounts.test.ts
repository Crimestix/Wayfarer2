import { describe, expect, it } from 'vitest';
import { mergeEntries, P, stampClock, viewOf, type CharDoc, type CharEntries, type StampClock } from './charDoc';
import { backChanges, rebaseCounts, withMark, withRebased } from './charCounts';
import { emptyLocalGroup, mergeSaved, pushesOf, withAck, withGiven, withLocal, withServer, type LocalChar } from './charOutbox';
import { purseValue, spendCoins, type Purse } from './coins';
import { addGroupItem, bookCoins, charPurse, coinsOf, giveCoins, giveItem, groupPurse, groupView, takeCoins, takeItem, takeShare, undoChanges, undoTransfer, type Booker, type Transfer } from './group';
import { acceptPush } from './playerTable';
import { addItemChanges, itemChanges, removeItemChanges, stampChanges, type CharChanges } from './sheet';

let time = 1000;
let count = 0;
const purse = (p: Partial<Purse>): Purse => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...p });
const start = (c: CharChanges): CharEntries => stampChanges(c, { at: ++time, n: 0, by: 'sl' });

/** Ein Gerät einer Figur; der Hook in der App tut dasselbe (spieler/useTable). */
class Device {
  char: LocalChar;
  group: LocalChar = emptyLocalGroup();
  clock: StampClock;
  texts: string[] = [];
  /** Was auf zwei Geräten zugleich verbraucht wurde und nur einmal da war (Kupferwert bzw. Stück). */
  constructor(readonly id: string, readonly who: string, e: CharEntries, readonly server: Server) {
    this.char = { id: who, owner: who, rev: 1, e, outbox: {}, known: true };
    this.clock = stampClock(id, 0, () => ++time);
  }
  get booker(): Booker {
    return { who: this.who, id: () => `${this.id}x${++count}`, device: this.id, now: time };
  }
  change(c: CharChanges): void {
    this.char = withLocal(this.char, stampChanges(withMark(c, this.id), this.clock()));
  }
  group_(c: CharChanges): void {
    this.group = withLocal(this.group, stampChanges(c, this.clock()));
  }
  transfer(t: Transfer | null): boolean {
    if (!t) return false;
    const s = this.clock();
    this.char = withGiven(withLocal(this.char, stampChanges(withMark(t.char, this.id), s)), t.given);
    this.group = withLocal(this.group, stampChanges(t.group, s));
    return true;
  }
  receive(doc: CharDoc): void {
    const m = { t: 'char' as const, char: doc.id, owner: doc.owner, rev: doc.rev, e: doc.e, full: true };
    for (const x of Object.values(doc.e)) this.clock.observe(x.s);
    if (doc.id !== this.char.id) {
      this.group = withServer(this.group, m);
      return;
    }
    const next = withServer(this.char, m);
    const r = rebaseCounts(this.char, m, next, this.id);
    if (!r) {
      this.char = next;
      return;
    }
    const s = this.clock();
    this.char = withRebased(next, r, stampChanges(withMark(r.changes, this.id), s));
    this.group = withLocal(this.group, stampChanges(backChanges(this.group.e, r, this.char.id, this.who), s));
    if (r.text) this.texts.push(r.text);
  }
  /** Verbinden: erst der Stand des Dienstes, dann der Ausgang (wie in der App). */
  sync(loseAck = false): void {
    for (const id of [this.char.id, this.group.id]) {
      const d = this.server.docs.get(id);
      if (d) this.receive(d);
    }
    for (const c of [this.char, this.group]) {
      for (const p of pushesOf(c)) {
        const ack = this.server.push(p, this.who);
        if (loseAck) continue;
        if (p.char === this.group.id) this.group = withAck(this.group, ack);
        else this.char = withAck(this.char, ack);
      }
    }
    for (const id of loseAck ? [] : [this.char.id, this.group.id]) {
      const d = this.server.docs.get(id);
      if (d) this.receive(d);
    }
  }
}

class Server {
  docs = new Map<string, CharDoc>();
  push(p: ReturnType<typeof pushesOf>[number], player: string) {
    const r = acceptPush(this.docs.get(p.char) ?? null, p, { role: 'player', id: player }, time + 10_000);
    if (r.stored) this.docs.set(p.char, r.stored);
    return r.ack!;
  }
}

/** Handy und Tablet mit derselben Figur. */
function pair(c: CharChanges): { a: Device; b: Device; server: Server } {
  const server = new Server();
  const e = start(c);
  server.docs.set('anna', { id: 'anna', owner: 'anna', rev: 1, e });
  return { a: new Device('handy', 'anna', e, server), b: new Device('tablet', 'anna', e, server), server };
}
const settle = (...d: Device[]): void => {
  for (let i = 0; i < 3; i++) for (const x of d) x.sync();
};
const me = (d: Device) => ({ id: d.char.id, e: d.char.e });
const qtyOf = (d: Device, name: string): number => viewOf(d.char.e).inventory.filter((i) => i.name === name).reduce((n, i) => n + i.qty, 0);
const inGroup = (d: Device, name: string): number => groupView(d.group.e).items.filter((i) => i.name === name).reduce((n, i) => n + i.qty, 0);
const spend = (d: Device, p: Purse): void => {
  const have = charPurse(d.char.e);
  const left = spendCoins(have, p);
  if (left) d.change(Object.fromEntries((['cp', 'sp', 'ep', 'gp', 'pp'] as const).flatMap((k) => (left[k] === have[k] ? [] : [[`st/${k}`, left[k] || null]]))));
};

describe('Dieselbe Figur auf zwei Geräten', () => {
  it('eingelegt hier, ausgegeben dort: beides zählt, gleich wer später dran war', () => {
    for (const first of ['handy', 'tablet']) {
      const { a, b } = pair({ 'st/gp': 10 });
      const give = () => a.transfer(giveCoins(me(a), purse({ gp: 5 }), a.booker));
      if (first === 'handy') give();
      spend(b, purse({ gp: 2 }));
      if (first !== 'handy') give();
      b.sync();
      settle(a, b);
      for (const d of [a, b]) expect([charPurse(d.char.e).gp, groupPurse(d.group.e).gp]).toEqual([3, 5]);
      expect([a.texts, b.texts]).toEqual([[], []]);
    }
  });

  it('beide legen vom selben Stapel hinein, auch gleich viel', () => {
    const { a, b } = pair(addItemChanges('p', 'Pfeil', 10));
    a.transfer(giveItem(me(a), a.group.e, 'p', 3, a.booker));
    b.transfer(giveItem(me(b), b.group.e, 'p', 3, b.booker));
    settle(a, b);
    for (const d of [a, b]) expect([qtyOf(d, 'Pfeil'), inGroup(d, 'Pfeil')]).toEqual([4, 6]);
  });

  it('dasselbe letzte Stück auf beiden hineingelegt: Es liegt einmal in der Gruppe', () => {
    const { a, b } = pair({ ...addItemChanges('r', 'Ring'), 'inv/r/note': 'glüht' });
    a.transfer(giveItem(me(a), a.group.e, 'r', 1, a.booker));
    b.transfer(giveItem(me(b), b.group.e, 'r', 1, b.booker));
    settle(a, b);
    for (const d of [a, b]) {
      expect([qtyOf(d, 'Ring'), inGroup(d, 'Ring')]).toEqual([0, 1]);
      expect(viewOf(d.char.e).inventory).toEqual([]);
    }
    expect([...a.texts, ...b.texts].join()).toContain('liegt auch nicht mehr bei der Gruppe');
  });

  it('dort verbraucht, hier das letzte hineingelegt: Es liegt nichts mehr in der Gruppe', () => {
    const { a, b } = pair({ ...addItemChanges('t', 'Heiltrank'), 'st/gp': 10 });
    a.transfer(giveItem(me(a), a.group.e, 't', 1, a.booker));
    a.transfer(giveCoins(me(a), purse({ gp: 8 }), a.booker));
    b.change(removeItemChanges(b.char.e, 't'));
    spend(b, purse({ gp: 6 }));
    b.sync();
    settle(a, b);
    for (const d of [a, b]) expect([qtyOf(d, 'Heiltrank'), inGroup(d, 'Heiltrank'), charPurse(d.char.e).gp, groupPurse(d.group.e).gp]).toEqual([0, 0, 0, 4]);
  });

  it('zu viel ohne Zug: ruhiger Hinweis, was fehlte', () => {
    const { a, b } = pair({ ...addItemChanges('t', 'Heiltrank', 2), 'st/gp': 5 });
    a.change(itemChanges('t', { qty: 0 }));
    spend(a, purse({ gp: 4 }));
    b.change(removeItemChanges(b.char.e, 't'));
    spend(b, purse({ gp: 3 }));
    settle(a, b);
    expect(viewOf(a.char.e)).toEqual(viewOf(b.char.e));
    expect(b.texts.join()).toContain('2 × Heiltrank, 2 GM zu viel verbraucht');
  });

  it('dort ganz entfernt, hier dazugenommen: Der Rest behält Name und Notiz', () => {
    for (const swap of [false, true]) {
      const { a, b } = pair({ ...addItemChanges('p', 'Pfeil', 3), 'inv/p/cost': '1 SM' });
      const [x, y] = swap ? [b, a] : [a, b];
      x.change(removeItemChanges(x.char.e, 'p'));
      y.change(itemChanges('p', { qty: 7 }));
      settle(a, b);
      for (const d of [a, b]) expect(viewOf(d.char.e).inventory).toMatchObject([{ name: 'Pfeil', qty: 4, cost: '1 SM' }]);
    }
  });

  it('wechselt, wenn nur eine Sorte fehlt', () => {
    const { a, b } = pair({ 'st/gp': 1, 'st/sp': 20 });
    a.transfer(giveCoins(me(a), purse({ gp: 1 }), a.booker));
    spend(b, purse({ gp: 1 }));
    settle(a, b);
    for (const d of [a, b]) expect([purseValue(charPurse(d.char.e)), purseValue(groupPurse(d.group.e))]).toEqual([100, 100]);
  });

  it('ging eine Bestätigung verloren, zählt das schon Angekommene nicht noch einmal', () => {
    const { a, b } = pair({ 'st/gp': 10 });
    spend(a, purse({ gp: 1 }));
    a.sync(true);
    b.sync();
    spend(b, purse({ gp: 2 }));
    b.sync();
    spend(a, purse({ gp: 3 }));
    settle(a, b);
    for (const d of [a, b]) expect(charPurse(d.char.e).gp).toBe(4);
  });

  it('übersteht den gemeinsamen Speicher zweier Reiter; nach der Bestätigung ist nichts gemerkt', () => {
    const { a } = pair({ 'st/gp': 10 });
    const before = a.char;
    a.transfer(giveCoins(me(a), purse({ gp: 5 }), a.booker));
    const saved = mergeSaved(before, before, a.char);
    expect(saved.from?.['st/gp']?.n).toBe(10);
    expect(saved.given).toEqual({ coin: [{ item: null, n: 500 }] });
    a.sync();
    expect([a.char.from, a.char.given]).toEqual([undefined, undefined]);
  });
});

/** Kleiner fester Zufall (gleiche Saat, gleicher Lauf). */
function random(seed: number): (n: number) => number {
  let x = seed * 2654435761;
  return (n) => {
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((x ^ (x >>> 13)) >>> 0) % n;
  };
}

const NAMES = ['Seil', 'Silberglocke', 'Fackel'];

/** Zufällige Züge; liefert die erlaubte Änderung der Summen und merkt sich, wie der Zug zurückgeht. */
function step(d: Device, rnd: (n: number) => number, undo: Map<Device, { back: () => boolean; add: Record<string, number>; coin: number }[]>, total: Record<string, number>, spending: boolean): void {
  const g = d.group.e;
  const b = d.booker;
  const own = viewOf(d.char.e).inventory;
  const items = groupView(g).items.filter((i) => i.qty > 0);
  const mine = own[rnd(Math.max(1, own.length))];
  const theirs = items[rnd(Math.max(1, items.length))];
  const list = undo.get(d) ?? [];
  undo.set(d, list);
  const run = (t: Transfer | null) => {
    const before = { char: d.char.e, group: g };
    if (t && d.transfer(t)) list.push({ add: {}, coin: 0, back: () => d.transfer(undoTransfer(before, t, { char: d.char.e, group: d.group.e })) });
  };
  switch (rnd(spending ? 9 : 7)) {
    case 0: {
      const name = NAMES[rnd(3)]!;
      const n = 1 + rnd(3);
      const c = addGroupItem(g, addItemChanges(b.id(), name, n), null, b);
      d.group_(c);
      total[name]! += n;
      list.push({
        add: { [name]: n }, coin: 0,
        back: () => {
          const u = undoChanges(g, c, d.group.e);
          d.group_(u);
          return Object.keys(u).length > 0;
        },
      });
      break;
    }
    case 1:
      if (mine) run(giveItem(me(d), g, mine.id, 1 + rnd(4), b));
      break;
    case 2:
      if (theirs) run(takeItem(me(d), g, theirs.id, 1 + rnd(3), b));
      break;
    case 3:
      run(giveCoins(me(d), purse({ gp: rnd(3), sp: rnd(5) }), b));
      break;
    case 4:
      run(rnd(2) ? takeCoins(me(d), g, purse({ gp: rnd(3), sp: rnd(5) }), b) : takeShare(me(d), g, 3, b));
      break;
    case 5: {
      const c = bookCoins(g, 'in', purse({ gp: 3, sp: 2 }), b)!;
      d.group_(c);
      total['coin']! += 320;
      break;
    }
    case 6: {
      const last = list.pop();
      if (last?.back()) for (const [k, n] of Object.entries(last.add)) total[k]! -= n;
      break;
    }
    case 7:
      if (mine && mine.qty > 1) {
        d.change(itemChanges(mine.id, { qty: mine.qty - 1 }));
        total[mine.name]! -= 1;
      }
      break;
    default:
      if (purseValue(charPurse(d.char.e)) >= 30) {
        spend(d, purse({ sp: 3 }));
        total['coin']! -= 30;
      }
  }
}

function run(seed: number, twoDevices: boolean, spending: boolean): void {
  const rnd = random(seed);
  const server = new Server();
  const devices = ['anna', 'ben', 'cora'].flatMap((who) => {
    // Viel Vorrat: Hier geht es darum, dass jede Änderung genau einmal zählt (zu wenig: siehe oben).
    const e = start({ ...addItemChanges('seil', 'Seil', 200), ...addItemChanges('glocke', 'Silberglocke', 200), 'inv/glocke/cost': '9 GM', 'st/gp': 1000, 'st/sp': 500 });
    server.docs.set(who, { id: who, owner: who, rev: 1, e });
    return twoDevices ? [new Device(`${who}1`, who, e, server), new Device(`${who}2`, who, e, server)] : [new Device(`${who}1`, who, e, server)];
  });
  const total: Record<string, number> = { Seil: 600, Silberglocke: 600, Fackel: 0, coin: 3 * 105_000 };
  const undo = new Map();
  for (let i = 0; i < 50; i++) {
    step(devices[rnd(devices.length)]!, rnd, undo, total, spending);
    if (rnd(4) === 0) devices[rnd(devices.length)]!.sync(rnd(3) === 0);
  }
  settle(...devices);
  const [first] = devices;
  const chars = devices.filter((_, i) => !twoDevices || i % 2 === 0);
  for (const d of devices) expect(groupView(d.group.e)).toEqual(groupView(first!.group.e));
  for (const name of [...NAMES, 'Gegenstand']) expect([name, inGroup(first!, name) + chars.reduce((n, d) => n + qtyOf(d, name), 0)]).toEqual([name, total[name] ?? 0]);
  expect(purseValue(groupPurse(first!.group.e)) + chars.reduce((n, d) => n + purseValue(charPurse(d.char.e)), 0)).toBe(total['coin']);
  if (twoDevices) for (let i = 0; i < devices.length; i += 2) expect(viewOf(devices[i]!.char.e)).toEqual(viewOf(devices[i + 1]!.char.e));
}

describe('Zufällige Züge: Summen je Name und Geld stimmen, nichts verliert seinen Namen', () => {
  it('ein Gerät je Figur, mit Rückgängig und verlorenen Bestätigungen', () => {
    for (let seed = 1; seed <= 40; seed++) run(seed, false, true);
  });
  it('zwei Geräte je Figur, zeitweise ohne Netz', () => {
    for (let seed = 1; seed <= 40; seed++) run(seed, true, true);
  });
});

it('Kupferwert als Münzen', () => {
  expect(coinsOf(1234)).toEqual(purse({ gp: 12, sp: 3, cp: 4 }));
  expect(Object.keys(mergeEntries({}, start({ [P.name]: 'x' })).merged)).toEqual(['name']);
});

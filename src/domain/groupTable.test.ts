// @vitest-environment jsdom
/**
 * Der Tisch in der App mit der Gruppe: echter Hook, echter Ausgang; Verbindung und IndexedDB sind nachgebildet (der
 * nachgebildete Dienst entscheidet mit denselben Funktionen wie der echte).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharDoc } from './charDoc';
import { giveCoins, giveItem, GROUP_DOC, groupPurse, groupView, newNote, type Booker } from './group';
import type { ClientMessage, ServerMessage } from './playerProtocol';
import { acceptPush, groupReply, helloMessage, syncReply } from './playerTable';
import { addItemChanges } from './sheet';
import type { PlayerInvite } from '../../spieler/session';

const invite: PlayerInvite = { kind: 'player', table: 'tisch123456', player: 'spieler1', key: 'x'.repeat(40) };
let n = 0;
const me: Booker = { who: 'Rabe', id: () => `b${++n}` };

/** Gespeichertes je Schlüssel; jeder Vorgang mit den Schlüsseln, die er schrieb. */
let stored: Map<string, unknown>;
let transactions: string[][];

function fakeIndexedDb(): unknown {
  const later = <T>(result: T) => {
    const req: { result: T; onsuccess: (() => void) | null } = { result, onsuccess: null };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  };
  return {
    open: () =>
      later({
        transaction: () => {
          const wrote: string[] = [];
          transactions.push(wrote);
          return {
            objectStore: (name: string) => ({
              get: (key: string) => later(stored.get(`${name}:${key}`)),
              getAll: () => later([...stored].filter(([k]) => k.startsWith(`${name}:`)).map(([, v]) => v)),
              put: (v: unknown, key: string) => {
                wrote.push(key);
                stored.set(`${name}:${key}`, structuredClone(v));
              },
            }),
          };
        },
      }),
  };
}

/** Der Tisch beim Dienst; `old` = eine Fassung ohne Gruppe. */
class FakeTable {
  docs = new Map<string, CharDoc>();
  sent: ClientMessage[] = [];
  socket: FakeSocket | null = null;
  constructor(readonly old = false) {}

  connect(s: FakeSocket): void {
    this.socket = s;
    const figures = [...this.docs.values()].filter((d) => d.id !== GROUP_DOC);
    this.emit(
      helloMessage({
        name: 'Ilka', shown: null, history: [], now: Date.now(), player: { id: 'spieler1', name: 'Ilka' }, docs: figures, who: { role: 'player', id: 'spieler1' }, fieldSet: null,
        ...(this.old ? {} : { group: { rev: this.docs.get(GROUP_DOC)?.rev ?? 0 } }),
      }),
    );
  }

  emit(m: ServerMessage): void {
    this.socket?.onmessage?.({ data: JSON.stringify(m) });
  }

  receive(m: ClientMessage): void {
    this.sent.push(m);
    if (m.t === 'sync') {
      for (const x of syncReply(m.known, [...this.docs.values()], { role: 'player', id: 'spieler1' })) this.emit(x);
      const g = m.group === undefined ? null : groupReply(m.group, this.docs.get(GROUP_DOC) ?? null);
      if (g) this.emit(g);
    }
    if (m.t === 'push') this.accept(m, 'spieler1');
  }

  accept(m: Extract<ClientMessage, { t: 'push' }>, player: string): void {
    const r = acceptPush(this.docs.get(m.char) ?? null, m, { role: 'player', id: player }, Date.now());
    if (r.write && r.stored) this.docs.set(m.char, r.stored);
    if (r.ack && player === 'spieler1') this.emit(r.ack);
    if (r.refused) this.emit(r.refused);
    if (r.broadcast) this.emit(r.broadcast);
  }
}

let table: FakeTable | null = null;
class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    const t = table;
    if (!t) return;
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
      t.connect(this);
    }, 0);
  }
  send(raw: string): void {
    if (raw !== 'ping') table?.receive(JSON.parse(raw) as ClientMessage);
  }
  close(): void {
    this.readyState = 3;
  }
}

type Hook = ReturnType<typeof import('../../spieler/useTable').useTable>;
let root: Root | null = null;

/** App (neu) starten: frische Module, gespeichert bleibt, was auf dem Gerät liegt. */
async function start(): Promise<() => Hook> {
  if (root) await act(async () => root?.unmount());
  vi.resetModules();
  const { useTable } = await import('../../spieler/useTable');
  let last: Hook | null = null;
  function Probe() {
    last = useTable(invite);
    return null;
  }
  root = createRoot(document.createElement('div'));
  await act(async () => root?.render(createElement(Probe)));
  await settle();
  return () => last!;
}
const settle = async (ms = 50): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  stored = new Map();
  transactions = [];
  localStorage.clear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('indexedDB', fakeIndexedDb());
  vi.stubGlobal('IDBKeyRange', { bound: () => null });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', async () => (table ? new Response('{}') : Promise.reject(new Error('kein Netz'))));
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  table = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const groupPushes = (): ClientMessage[] => (table?.sent ?? []).filter((m) => m.t === 'push' && m.char === GROUP_DOC);
const keyOf = (id: string): string => `${invite.table}/${invite.player}/${id}`;

describe('useTable mit der Gruppe', () => {
  it('ein Zug wird zusammen gesichert, geht hinaus und taucht nie als Figur auf', async () => {
    table = new FakeTable();
    const t = await start();
    expect(t().groupReady).toBe('ok');
    let id = '';
    await act(async () => {
      id = t().create('Rabe', null);
      t().change(id, addItemChanges('seil', 'Seil', 3));
    });
    await settle();
    transactions = [];
    let done = false;
    await act(async () => {
      done = t().transfer(id, (c, g) => giveItem(c, g.e, 'seil', 2, me));
    });
    // Notfallkopie sofort und zusammen, IndexedDB in einem Vorgang.
    const rescue = JSON.parse(localStorage.getItem('weltwerk.spieler.ausgang') ?? '{}') as Record<string, unknown>;
    expect(Object.keys(rescue).sort()).toEqual([keyOf(id), keyOf(GROUP_DOC)].sort());
    await settle();
    expect(done).toBe(true);
    expect(transactions.filter((w) => w.length === 2).map((w) => [...w].sort())).toContainEqual([keyOf(id), keyOf(GROUP_DOC)].sort());
    expect(t().state.chars.map((c) => c.id)).toEqual([id]);
    await settle(2000);
    expect(groupView(table.docs.get(GROUP_DOC)!.e).items).toMatchObject([{ qty: 2, name: 'Seil' }]);
    expect(t().pending).toBe(false);
    expect(table.sent.filter((m) => m.t === 'sync')).toEqual([{ t: 'sync', known: {}, group: 0 }]);
    // Ein Zug, der nichts tut.
    expect(t().transfer(id, () => null)).toBe(false);
    expect(t().transfer(GROUP_DOC, { char: { name: 'x' }, group: {} })).toBe(false);
  });

  it('ohne Netz: überlebt den Neustart – auch wenn nur die Notfallkopie geschrieben ist – und geht später hinaus', async () => {
    table = new FakeTable();
    let t = await start();
    let id = '';
    await act(async () => {
      id = t().create('Rabe', null);
      t().change(id, addItemChanges('seil', 'Seil', 3));
    });
    await settle(2000);
    const online = table;
    table = null;
    t = await start();
    expect(t().groupReady).toBe('ok');
    const saved = new Map(stored);
    await act(async () => {
      t().transfer(id, (c, g) => giveItem(c, g.e, 'seil', 3, me));
      t().changeGroup(newNote('n1', me, { text: 'Der Wirt lügt.' }));
    });
    await settle();
    stored = saved; // IndexedDB kam nicht mehr dazu.
    t = await start();
    expect(groupView(t().group.e)).toMatchObject({ items: [{ qty: 3 }], notes: [{ text: 'Der Wirt lügt.' }] });
    expect(t().state.chars).toHaveLength(1);
    table = online;
    t = await start();
    await settle(2000);
    expect(groupView(online.docs.get(GROUP_DOC)!.e).items).toMatchObject([{ qty: 3 }]);
    expect(online.docs.get(id)!.e['inv/seil/name']?.v).toBeNull();
    expect(t().pending).toBe(false);
  });

  it('alter Dienst: sagt es, sendet nichts von der Gruppe und behält alles; nach dem Erneuern geht es hinaus', async () => {
    table = new FakeTable(true);
    let t = await start();
    expect(t().groupReady).toBe('old-service');
    await act(async () => t().changeGroup(newNote('n1', me, { text: 'Hallo' })));
    await settle(5000);
    expect(groupPushes()).toEqual([]);
    expect(table.sent.filter((m) => m.t === 'sync')).toEqual([{ t: 'sync', known: {} }]);
    expect(t().pending).toBe(false);
    table = new FakeTable();
    t = await start();
    await settle(2000);
    expect(t().groupReady).toBe('ok');
    expect(groupView(table.docs.get(GROUP_DOC)!.e).notes).toHaveLength(1);
  });

  it('zwei schreiben zugleich an einer Notiz: beide Texte stehen untereinander, mit Hinweis statt Frage', async () => {
    table = new FakeTable();
    const t = await start();
    const theirs = (v: string, later: number) => table?.accept({ t: 'push', char: GROUP_DOC, e: { 'note/n1/text': { v, s: { at: Date.now() + later, n: 0, by: 'g2' } } } }, 'spieler2');
    await act(async () => t().changeGroup(newNote('n1', me, { title: 'Wirt', text: 'alt' })));
    await settle(2000);
    // Der andere war später dran …
    await act(async () => {
      t().changeGroup({ 'note/n1/text': 'mein Satz' });
      theirs('ihr Sa', 1000);
    });
    await settle(3000);
    expect(table.docs.get(GROUP_DOC)!.e['note/n1/text']?.v).toBe('ihr Sa\n\nmein Satz');
    expect([t().conflict, t().state.joined]).toEqual([null, 'note/n1/text']);
    await act(async () => t().dismissJoined());
    expect(t().state.joined).toBeNull();
    // … und ersetzt beim Weitertippen, was er nicht gesehen hat.
    await act(async () => t().replacing('ihr Sa\n\nmein Satz', () => t().changeGroup({ 'note/n1/text': 'ihr Satz' })));
    await settle(3000);
    expect(table.docs.get(GROUP_DOC)!.e['note/n1/text']?.v).toBe('ihr Satz\n\nmein Satz');
    expect(t().conflict).toBeNull();
  });

  it('dieselbe Figur auf einem zweiten Gerät: eingelegt hier, ausgegeben dort – auch über einen Neustart ohne Netz', async () => {
    table = new FakeTable();
    let t = await start();
    let id = '';
    await act(async () => {
      id = t().create('Rabe', null);
      t().change(id, { 'st/gp': 10 });
    });
    await settle(2000);
    const online = table;
    table = null;
    online.socket = null;
    t = await start();
    await act(async () => {
      t().transfer(id, (c) => giveCoins(c, { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 }, me));
    });
    await settle();
    online.accept({ t: 'push', char: id, e: { 'st/gp': { v: 8, s: { at: Date.now() + 5000, n: 0, by: 'tablet' } } } }, 'spieler1');
    table = online;
    t = await start();
    await settle(8000);
    expect(online.docs.get(id)!.e['st/gp']?.v).toBe(3);
    expect(groupPurse(online.docs.get(GROUP_DOC)!.e).gp).toBe(5);
    expect(t().pending).toBe(false);
  });

  it('ist der Platz der Gruppe voll, wird kein Zug halb ausgeführt', async () => {
    table = new FakeTable();
    const big = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`note/n${i}/text`, { v: 'x'.repeat(49_000), s: { at: 5, n: 0, by: 'g2' } }]));
    table.docs.set(GROUP_DOC, { id: GROUP_DOC, owner: GROUP_DOC, rev: 1, e: big });
    const t = await start();
    let id = '';
    await act(async () => {
      id = t().create('Rabe', null);
      t().change(id, addItemChanges('seil', 'Seil', 3));
    });
    await settle(2000);
    let done = true;
    await act(async () => {
      done = t().transfer(id, (c, g) => giveItem(c, g.e, 'seil', 2, me));
    });
    await settle(2000);
    expect(done).toBe(false);
    expect(t().state.notice).toContain('voll');
    expect(table.docs.get(id)!.e['inv/seil/qty']?.v).toBe(3);
    // Platz geschaffen: es geht wieder.
    await act(async () => t().changeGroup({ 'note/n1/text': 'kurz', 'note/n2/text': null }));
    await settle(2000);
    await act(async () => {
      done = t().transfer(id, (c, g) => giveItem(c, g.e, 'seil', 2, me));
    });
    expect(done).toBe(true);
  });

  it('geleerter Tisch: die Gruppe kommt vom Gerät ganz zurück', async () => {
    table = new FakeTable();
    let t = await start();
    await act(async () => t().changeGroup(newNote('n1', me, { text: 'Hallo' })));
    await settle(2000);
    table = new FakeTable();
    t = await start();
    await settle(2000);
    expect(t().groupReady).toBe('ok');
    expect(groupView(table.docs.get(GROUP_DOC)!.e).notes).toMatchObject([{ text: 'Hallo' }]);
  });
});

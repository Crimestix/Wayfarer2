// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inlineBlock, replaceInlineBlockInPage } from '../domain/blocks';
import { characterBlock, statsBlockId } from '../domain/charPage';
import { newPage } from '../domain/pages';
import type { ClientMessage } from '../domain/playerProtocol';
import type { Page } from '../domain/types';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { PlayerLink } from './playerLink';

// Erfundene Welt: eine Regelseite mit der Feldliste „Spielerfigur“, eine Figur „Wren“.
class MemoryStore implements CampaignStore {
  name = 'Probe';
  location = 'Speicher';
  settings = new Map<string, string>();
  async loadPages() {
    return [];
  }
  async putPages() {}
  async deletePages() {}
  async loadSetting(key: string) {
    return this.settings.get(key) ?? null;
  }
  async saveSetting(key: string, value: string) {
    this.settings.set(key, value);
  }
  async saveImage() {
    return 'x.jpg';
  }
  imageUrl(f: string) {
    return f;
  }
  async close() {}
}

class FakeSocket {
  static all: FakeSocket[] = [];
  static OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  messages(): ClientMessage[] {
    return this.sent.filter((s) => s !== 'ping').map((s) => JSON.parse(s) as ClientMessage);
  }
}

const rules: Page = {
  ...newPage({ id: 'regeln', parentId: null, order: 0, now: 1, title: 'Regeln', area: 'rules' }),
  content: {
    type: 'doc',
    content: [
      {
        type: 'wwBlock',
        attrs: {
          data: {
            kind: 'stats',
            id: 'srd521-fs-character',
            stats: {
              title: 'Spielerfigur',
              define: true,
              def: null,
              values: {},
              fields: [
                { id: 'lvl', name: 'Stufe', type: 'number' },
                { id: 'str', name: 'Stä', type: 'number' },
              ],
            },
          },
        },
      },
    ],
  },
};

const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
const stamp = (at: number, by = 'g1') => ({ at, n: 0, by });

let fetches: { url: string; method: string }[] = [];

beforeEach(() => {
  FakeSocket.all = [];
  fetches = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    fetches.push({ url, method: init?.method ?? 'GET' });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function connected() {
  const store = new MemoryStore();
  store.settings.set('players', JSON.stringify({ url: 'https://dienst.test', table: 'tisch01', key: 'schluessel01', code: 'code01' }));
  const ws = new Workspace(store, [rules], 10);
  const link = new PlayerLink(ws);
  link.start();
  await tick();
  const s = FakeSocket.all[0];
  if (!s) throw new Error('keine Verbindung');
  s.open();
  s.receive({ t: 'hello', name: 'Tisch', shown: null, history: [], serverTime: Date.now(), player: null, chars: [{ id: 'c1', owner: 'sp1', rev: 3 }], fieldSet: null });
  return { ws, link, s, store };
}

describe('Figuren zwischen Weltwerk und Dienst', () => {
  it('gleicht ab, legt die Seite in der Gruppe an und meldet erst nach dem Speichern', async () => {
    const { ws, s, link } = await connected();
    const first = s.messages();
    expect(first[0]).toEqual({ t: 'sync', known: {} });
    expect(first.find((m) => m.t === 'fieldSet')).toMatchObject({ fieldSet: { title: 'Spielerfigur', fields: [{ id: 'lvl' }, { id: 'str' }] } });

    s.receive({ t: 'char', char: 'c1', owner: 'sp1', rev: 3, full: true, e: { name: { v: 'Wren', s: stamp(10) }, 'v/str': { v: 12, s: stamp(10) } } });
    await tick(30);
    const page = ws.get('pc-c1');
    expect(page?.area).toBe('party');
    expect(page?.title).toBe('Wren');
    const stats = page ? inlineBlock(page, statsBlockId(page.id)) : undefined;
    expect(stats?.kind === 'stats' && stats.stats.values['str']).toBe(12);
    expect(s.messages()).toContainEqual({ t: 'stored', revs: { c1: 3 } });
    link.stop();
  });

  it('macht aus einer Änderung des Spielleiters einen push, bis zum ack im Ausgang', async () => {
    const { ws, s, link } = await connected();
    s.receive({ t: 'char', char: 'c1', owner: 'sp1', rev: 3, full: true, e: { name: { v: 'Wren', s: stamp(10) }, 'v/str': { v: 12, s: stamp(10) } } });
    await tick(30);
    ws.update('pc-c1', (p) => {
      const b = inlineBlock(p, statsBlockId(p.id));
      if (b?.kind !== 'stats') return p;
      return replaceInlineBlockInPage(p, b.id, { ...b, stats: { ...b.stats, values: { ...b.stats.values, str: 15 } } }) ?? p;
    });
    await tick(800);
    const push = s.messages().find((m) => m.t === 'push');
    expect(push).toMatchObject({ t: 'push', char: 'c1', e: { 'v/str': { v: 15 } } });
    const outbox = characterBlock(ws.get('pc-c1')!)?.outbox;
    expect(outbox?.['v/str']?.v).toBe(15);
    expect(outbox?.['v/str']?.s.by).toBe('sl');

    s.receive({ t: 'ack', char: 'c1', rev: 4, acked: { 'v/str': outbox!['v/str']!.s } });
    await tick(30);
    expect(characterBlock(ws.get('pc-c1')!)?.outbox).toBeUndefined();
    expect(characterBlock(ws.get('pc-c1')!)?.char.rev).toBe(4);
    expect(s.messages()).toContainEqual({ t: 'stored', revs: { c1: 4 } });
    link.stop();
  });

  it('wartet mit Eingehendem, solange der Spielleiter in einem Feld tippt', async () => {
    const { ws, s, link } = await connected();
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    s.receive({ t: 'char', char: 'c1', owner: 'sp1', rev: 3, full: true, e: { name: { v: 'Wren', s: stamp(10) } } });
    await tick(30);
    expect(ws.get('pc-c1')).toBeUndefined();
    expect(s.messages().some((m) => m.t === 'stored')).toBe(false);
    input.blur();
    await tick(120);
    expect(ws.get('pc-c1')?.title).toBe('Wren');
    input.remove();
    link.stop();
  });

  it('löscht den Tisch erst, wenn alle Figuren gesichert sind', async () => {
    const { s, link } = await connected();
    // Die Figur c1 (Stand 3) ist noch nicht da: ohne Abholen kein Auflösen.
    const pending = link.forget();
    await tick(300);
    expect(fetches.some((f) => f.url.endsWith('/aufloesen'))).toBe(false);
    s.receive({ t: 'char', char: 'c1', owner: 'sp1', rev: 3, full: true, e: { name: { v: 'Wren', s: stamp(10) } } });
    await pending;
    expect(fetches.some((f) => f.url.endsWith('/aufloesen'))).toBe(true);
    expect(link.get().config).toBeNull();
  });
});

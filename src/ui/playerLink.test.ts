// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inlineBlock, replaceInlineBlockInPage } from '../domain/blocks';
import { characterBlock, statsBlockId } from '../domain/charPage';
import type { CharDoc } from '../domain/charDoc';
import { GROUP_BLOCK_ID, GROUP_PAGE_ID, ownGroupBlock } from '../domain/groupPage';
import { newPage } from '../domain/pages';
import { acceptPush, groupReply, mayDissolve } from '../domain/playerTable';
import { GROUP_DOC, type ClientMessage } from '../domain/playerProtocol';
import type { Page } from '../domain/types';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { buildRulesPackage } from '../domain/rulesPackage';
import { PlayerLink, rulesStateOf } from './playerLink';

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
    const sheet = document.createElement('div');
    sheet.className = 'cs-sheet';
    sheet.append(input);
    document.body.append(sheet);
    input.focus();
    s.receive({ t: 'char', char: 'c1', owner: 'sp1', rev: 3, full: true, e: { name: { v: 'Wren', s: stamp(10) } } });
    await tick(30);
    expect(ws.get('pc-c1')).toBeUndefined();
    expect(s.messages().some((m) => m.t === 'stored')).toBe(false);
    input.blur();
    await tick(120);
    expect(ws.get('pc-c1')?.title).toBe('Wren');
    sheet.remove();
    link.stop();
  });

  it('der Cursor in der Mitschrift oder Suche hält nichts auf', async () => {
    const { ws, s, link } = await connected();
    for (const [n, tag] of (['textarea', 'input'] as const).entries()) {
      const field = document.createElement(tag);
      document.body.append(field);
      field.focus();
      s.receive({ t: 'char', char: 'c1', owner: 'sp1', rev: 3 + n, full: true, e: { name: { v: `Wren ${n}`, s: stamp(10 + n) } } });
      await tick(120);
      expect(document.activeElement).toBe(field);
      expect(ws.get('pc-c1')?.title).toBe(`Wren ${n}`);
      field.remove();
    }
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

describe('Gruppe zwischen Weltwerk und Dienst', () => {
  /** Der Tisch beim Dienst: antwortet wie der echte (dieselben Funktionen). */
  class GroupTable {
    doc: CharDoc | null = null;
    slAcked: Record<string, number> = {};
    private seen = 0;
    constructor(private s: FakeSocket) {}
    hello() {
      this.s.open();
      this.s.receive({ t: 'hello', name: 'Tisch', shown: null, history: [], serverTime: Date.now(), player: null, chars: [], fieldSet: null, group: { rev: this.doc?.rev ?? 0 } });
    }
    player(e: CharDoc['e'], tell = true) {
      const r = acceptPush(this.doc, { t: 'push', char: GROUP_DOC, e }, { role: 'player', id: 'sp1' }, Date.now());
      if (r.write) this.doc = r.stored;
      if (tell && r.broadcast) this.s.receive(r.broadcast);
      if (tell && r.lost) this.s.receive(r.lost);
    }
    /** Alles beantworten, was Weltwerk seither schickte. */
    answer() {
      for (let all = this.s.messages(); this.seen < all.length; all = this.s.messages()) {
        const m = all[this.seen++]!;
        if (m.t === 'sync' && m.group !== undefined) {
          const g = groupReply(m.group, this.doc);
          if (g) this.s.receive(g);
        }
        if (m.t === 'stored') Object.assign(this.slAcked, m.revs);
        if (m.t === 'push') {
          const r = acceptPush(this.doc, m, { role: 'sl' }, Date.now());
          if (r.write) this.doc = r.stored;
          if (r.ack) this.s.receive(r.ack);
          if (r.broadcast) this.s.receive(r.broadcast);
        }
      }
    }
    async settle() {
      for (let i = 0; i < 6; i++) {
        this.answer();
        await tick(15);
      }
    }
  }
  const note = (id: string, text: string, at = 10) => ({ [`note/${id}/text`]: { v: text, s: stamp(at) } });

  /** Weltwerk mit gespeicherten Seiten an einem Tisch, der (vielleicht) schon etwas hat. */
  async function open(opts: { pages?: Page[]; table?: string; doc?: CharDoc | null } = {}) {
    const store = new MemoryStore();
    store.settings.set('players', JSON.stringify({ url: 'https://dienst.test', table: opts.table ?? 'tisch01', key: 'schluessel01', code: 'code01' }));
    const ws = new Workspace(store, opts.pages ?? [rules], 10);
    const link = new PlayerLink(ws);
    link.start();
    await tick();
    const s = FakeSocket.all.at(-1)!;
    const table = new GroupTable(s);
    table.doc = opts.doc ?? null;
    table.hello();
    await table.settle();
    return { ws, link, s, table, store };
  }
  const group = (ws: Workspace) => ownGroupBlock(ws.get(GROUP_PAGE_ID));

  it('ein alter Dienst erfährt nie etwas über sie, und ohne Einträge entsteht keine Seite', async () => {
    const old = await connected();
    expect(old.s.messages()[0]).toEqual({ t: 'sync', known: {} });
    old.link.stop();
    const { ws, s, link } = await open();
    expect(s.messages()[0]).toEqual({ t: 'sync', known: {}, group: 0 });
    expect(ws.get(GROUP_PAGE_ID)).toBeUndefined();
    link.stop();
  });

  it('legt die Seite mit den ersten Einträgen an, meldet sie gespeichert, und Änderungen gehen hin und her', async () => {
    const { ws, s, link, table } = await open();
    table.player(note('a', 'Vom Handy'));
    await table.settle();
    expect(ws.get(GROUP_PAGE_ID)).toMatchObject({ area: 'party', title: 'Gruppe' });
    expect(s.messages()).toContainEqual({ t: 'stored', revs: { [GROUP_DOC]: 1 } });
    link.editGroup((e) => ({ 'note/a/text': `${String(e['note/a/text']?.v)} und Rechner` }));
    expect(group(ws)?.outbox?.['note/a/text']?.s.by).toBe('sl');
    await table.settle();
    expect(table.doc?.e['note/a/text']?.v).toBe('Vom Handy und Rechner');
    expect([group(ws)?.outbox, group(ws)?.group.rev]).toEqual([undefined, 2]);
    expect(mayDissolve(table.slAcked, [{ id: GROUP_DOC, rev: 2 }])).toBe(true);
    link.stop();
  });

  it('holt nach einer Lücke den ganzen Stand', async () => {
    const { ws, link, table } = await open();
    table.player(note('a', 'eins'));
    await table.settle();
    table.player(note('b', 'verpasst'), false);
    table.player(note('c', 'drei'));
    await table.settle();
    expect([group(ws)?.group.e['note/b/text']?.v, group(ws)?.group.rev]).toEqual(['verpasst', 3]);
    link.stop();
  });

  it('ohne Netz geändert, neu gestartet: nichts fehlt, und der Dienst bekommt es', async () => {
    const a = await open();
    a.table.player(note('a', 'eins'));
    await a.table.settle();
    a.s.readyState = 3;
    a.link.editGroup(() => ({ 'note/b/text': 'ohne Netz' }));
    a.link.stop();
    a.table.player(note('c', 'inzwischen'), false);
    const b = await open({ pages: a.ws.all(), doc: a.table.doc });
    expect(b.table.doc?.e['note/b/text']?.v).toBe('ohne Netz');
    expect(group(b.ws)?.group.e).toEqual(b.table.doc?.e);
    expect(group(b.ws)?.outbox).toBeUndefined();
    b.link.stop();
  });

  it('an einem neuen Tisch kommt der ganze Stand wieder an – auch neben dem, was dort schon steht', async () => {
    const a = await open();
    a.table.player({ ...note('a', 'eins'), ...note('b', 'zwei') });
    await a.table.settle();
    a.link.stop();
    const b = await open({ pages: a.ws.all(), table: 'tisch02' });
    expect(b.table.doc?.e).toEqual(a.table.doc?.e);
    b.link.stop();
    const c = await open({ pages: a.ws.all(), table: 'tisch03', doc: { id: GROUP_DOC, owner: GROUP_DOC, rev: 1, e: note('z', 'schon da', 40) } });
    expect(Object.keys(c.table.doc!.e).sort()).toEqual(['note/a/text', 'note/b/text', 'note/z/text']);
    expect(group(c.ws)?.group.e).toEqual(c.table.doc?.e);
    c.link.stop();
  });

  it('löst den Tisch erst auf, wenn die Gruppe gesichert ist – auch nach dem Löschen ihrer Seite', async () => {
    const { ws, link, table } = await open();
    table.player(note('a', 'eins'));
    await table.settle();
    ws.update(GROUP_PAGE_ID, (p) => ({ ...p, content: { type: 'doc', content: [{ type: 'paragraph' }] } }));
    const pending = link.forget();
    await tick(300);
    expect(fetches.some((f) => f.url.endsWith('/aufloesen'))).toBe(false);
    table.answer();
    await pending;
    table.answer();
    expect(fetches.some((f) => f.url.endsWith('/aufloesen'))).toBe(true);
    expect(group(ws)?.group.e['note/a/text']?.v).toBe('eins');
    expect(table.slAcked[GROUP_DOC]).toBe(1);
  });

  it('wartet, solange er tippt, und sein eigener Text der Seite bleibt', async () => {
    const { ws, link, table } = await open();
    table.player(note('a', 'eins'));
    await table.settle();
    ws.update(GROUP_PAGE_ID, (p) => ({ ...p, title: 'Die Bande', content: { ...p.content, content: [...p.content.content!, { type: 'paragraph', content: [{ type: 'text', text: 'Nur für mich' }] }] } }));
    const input = document.createElement('textarea');
    input.className = 'title-input';
    document.body.append(input);
    input.focus();
    table.player(note('b', 'zwei'));
    await tick(40);
    expect(group(ws)?.group.e['note/b/text']).toBeUndefined();
    input.blur();
    await tick(120);
    await table.settle();
    expect(group(ws)?.group.e['note/b/text']?.v).toBe('zwei');
    expect(ws.get(GROUP_PAGE_ID)?.title).toBe('Die Bande');
    expect(JSON.stringify(ws.get(GROUP_PAGE_ID)?.content)).toContain('Nur für mich');
    expect(JSON.stringify(table.doc)).not.toContain('Nur für mich');
    expect(inlineBlock(ws.get(GROUP_PAGE_ID)!, GROUP_BLOCK_ID)?.kind).toBe('group');
    input.remove();
    link.stop();
  });

  it('der Spielleiter öffnet die Gruppe selbst und legt Beute hinein, bevor ein Spieler etwas tat', async () => {
    const { ws, link, table } = await open();
    expect(link.openGroup()).toBe(GROUP_PAGE_ID);
    expect(ws.get(GROUP_PAGE_ID)).toMatchObject({ area: 'party', title: 'Gruppe', deletedAt: null });
    expect(group(ws)?.table).toBe('tisch01');
    link.editGroup(() => ({ 'note/a/text': 'Beute' }));
    await table.settle();
    expect(table.doc?.e['note/a/text']?.v).toBe('Beute');
    // Noch einmal öffnen legt nichts doppelt an; aus dem Papierkorb und ohne Baustein kommt sie zurück.
    ws.update(GROUP_PAGE_ID, (p) => ({ ...p, deletedAt: 5, deletedRoot: true, content: { type: 'doc', content: [{ type: 'paragraph' }] } }));
    link.openGroup();
    expect(ws.get(GROUP_PAGE_ID)?.deletedAt).toBeNull();
    expect(group(ws)?.group.e['note/a/text']?.v).toBe('Beute');
    expect(ws.all().filter((p) => p.title === 'Gruppe')).toHaveLength(1);
    link.stop();
  });

  it('Baustein gelöscht und mit Strg+Z zurückgeholt: der Stand geht nicht zurück', async () => {
    const { ws, link, table } = await open();
    table.player(note('a', 'eins'));
    await table.settle();
    const old = ws.get(GROUP_PAGE_ID)!;
    ws.update(GROUP_PAGE_ID, (p) => ({ ...p, content: { type: 'doc', content: [{ type: 'paragraph' }] } }));
    table.player(note('b', 'zwei'));
    await table.settle();
    expect([group(ws)?.group.rev, Object.keys(group(ws)!.group.e)]).toEqual([2, ['note/a/text', 'note/b/text']]);
    ws.update(GROUP_PAGE_ID, (p) => ({ ...p, content: old.content }));
    expect(group(ws)?.group.rev).toBe(1);
    await tick(800);
    expect([group(ws)?.group.rev, group(ws)?.group.e['note/b/text']?.v]).toEqual([2, 'zwei']);
    link.stop();
  });

  it('Spielleiter und Spieler schreiben zugleich: beide Texte stehen untereinander', async () => {
    const { ws, link, table } = await open();
    table.player(note('a', 'alt'));
    await table.settle();
    link.editGroup(() => ({ 'note/a/text': 'vom Spielleiter' }));
    table.player(note('a', 'vom Spieler', 20));
    await table.settle();
    expect(table.doc?.e['note/a/text']?.v).toBe('vom Spielleiter\n\nvom Spieler');
    expect(group(ws)?.group.e['note/a/text']?.v).toBe('vom Spielleiter\n\nvom Spieler');
    expect(link.get().groupJoined).toBe('note/a/text');
    link.stop();
  });

  it('ein großer Stand geht in Stücken hinaus, jedes nur einmal', async () => {
    const a = await open();
    a.table.player(note('a', 'eins'));
    await a.table.settle();
    a.link.editGroup(() => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`note/n${i}/text`, 'x'.repeat(20_000)])));
    await a.table.settle();
    const pushes = a.s.messages().filter((m) => m.t === 'push');
    expect(pushes.length).toBeLessThanOrEqual(6);
    expect(new Set(pushes.flatMap((m) => (m.t === 'push' ? Object.keys(m.e) : []))).size).toBe(12);
    expect(group(a.ws)?.outbox).toBeUndefined();
    a.link.stop();
  });
});

describe('Regelwerk von selbst an die Spieler geben', () => {
  const release = { index: 'a'.repeat(64), at: 1, pages: 1, bytes: 10, blobs: ['a'.repeat(64)] };
  beforeEach(() => {
    vi.useFakeTimers();
  });
  const pongs: ReturnType<typeof setInterval>[] = [];
  afterEach(() => {
    pongs.splice(0).forEach((t) => clearInterval(t));
    vi.useRealTimers();
  });

  /** Verbunden, Regelwerk freigegeben (Stand der Seite „Regeln“ oder ein älterer). */
  async function released(opts: { auto: boolean; old?: boolean }) {
    const store = new MemoryStore();
    store.settings.set('players', JSON.stringify({ url: 'https://dienst.test', table: 'tisch01', key: 'schluessel01', code: 'code01' }));
    const fingerprint = opts.old ? 'aelter' : buildRulesPackage([rules], { now: 0 }).fingerprint;
    store.settings.set('playersRules', JSON.stringify({ fingerprint, release }));
    if (opts.auto) store.settings.set('playersRulesAuto', 'true');
    const ws = new Workspace(store, [rules], 10);
    const link = new PlayerLink(ws);
    const give = vi.spyOn(link, 'releaseRules').mockImplementation(async () => undefined);
    link.start();
    await vi.advanceTimersByTimeAsync(10);
    const s = FakeSocket.all[0]!;
    s.open();
    s.receive({ t: 'hello', name: 'Tisch', shown: null, history: [], serverTime: Date.now(), player: null, chars: [], fieldSet: null, rules: release });
    await vi.advanceTimersByTimeAsync(3000);
    // Der Dienst lebt: er beantwortet das Klopfen, sonst gälte die Verbindung als tot.
    const pong = setInterval(() => s.onmessage?.({ data: 'pong' }), 5000);
    pongs.push(pong);
    const edit = (title: string) => ws.update('regeln', (p) => ({ ...p, title }));
    return { ws, link, give, store, edit };
  }

  it('Vorgabe aus: eine Änderung wird gemeldet, aber nie gesendet', async () => {
    const { link, give, edit } = await released({ auto: false });
    expect(rulesStateOf(link.get())).toBe('released');
    edit('Hausregeln');
    await vi.advanceTimersByTimeAsync(3000);
    expect(rulesStateOf(link.get())).toBe('changed');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(give).not.toHaveBeenCalled();
    link.stop();
  });

  it('an: etwa eine Minute nach der letzten Änderung, einmal; Zurückgeändertes geht nicht hinaus', async () => {
    const { link, give, edit } = await released({ auto: true });
    edit('Hausregeln');
    await vi.advanceTimersByTimeAsync(40_000);
    edit('Hausregeln 2');
    await vi.advanceTimersByTimeAsync(50_000);
    expect(give).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(give).toHaveBeenCalledTimes(1);
    link.stop();

    FakeSocket.all = [];
    const b = await released({ auto: true });
    b.edit('Hausregeln');
    await vi.advanceTimersByTimeAsync(10_000);
    b.edit('Regeln');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(b.give).not.toHaveBeenCalled();
    b.link.stop();
  });

  it('an: beim Verbinden gleich, wenn sich seit der Freigabe etwas geändert hat', async () => {
    const { link, give } = await released({ auto: true, old: true });
    expect(give).toHaveBeenCalledTimes(1);
    link.stop();
  });

  it('ein Fehlschlag steht als Hinweis da und wird nicht bei jeder fremden Änderung wiederholt', async () => {
    const { ws, link, give, edit } = await released({ auto: true });
    give.mockRejectedValue(new Error('Kein Netz.'));
    edit('Hausregeln');
    await vi.advanceTimersByTimeAsync(70_000);
    expect(give).toHaveBeenCalledTimes(1);
    expect(link.get().rulesProblem).toBe('Kein Netz.');
    ws.setWorld({ ...ws.world });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(give).toHaveBeenCalledTimes(1);
    link.stop();
  });

  it('der Schalter wird in der Kampagne gemerkt', async () => {
    const { link, store } = await released({ auto: false });
    await link.setRulesAuto(true);
    expect([link.get().rulesAuto, store.settings.get('playersRulesAuto')]).toEqual([true, 'true']);
    link.stop();
  });
});

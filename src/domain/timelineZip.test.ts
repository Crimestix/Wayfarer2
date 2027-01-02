import { afterEach, describe, expect, it, vi } from 'vitest';
import { imageHashes, runTimelineImport, undoTimelineImport } from '../storage/timelineImport';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { packZip, utf8, type ZipPart } from './__fixtures__/zip';
import { CAL, rawTimeline, timelinePages, type RawEntry } from './__fixtures__/timelineWorld';
import { importSummary, planTimelineImport, readTimelineFile, readTimelineZip, type ImportDecisions, type TimelineArchive, type TimelineFile } from './timelineImport';
import { bannerOffer, doneText, importSections, nothingToDo, replaceable, warningText } from './timelineImportView';
import { changeItem, reviveTimeline, updateTimeline, type TimelineItem } from './timelineTab';
import { imageHash, imageKind } from './timelineZip';
import type { Page } from './types';

// ── Kleine Bilder mit echtem Aufbau; `n` macht jedes verschieden. ──
const png = (n = 0) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 3, 0, 0, 0, 1, 8, 2, 0, 0, 0, n, 0, 0, 0, 0, 0, 0, 0, 73, 69, 78, 68, 0xae, 0x42, 0x60, 0x82]);
const jpg = (n = 0) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, n, 0xff, 0xc0, 0, 11, 8, 0, 1, 0, 3, 1, 1, 0x11, 0, 0xff, 0xda, 0, 2, 7, 0xff, 0xd9]);
const webp = (n = 0) => new Uint8Array([...utf8('RIFF'), 22, 0, 0, 0, ...utf8('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, n]);

const pack = (raw: unknown, images: Record<string, Uint8Array>, dir = '') =>
  packZip([{ name: `${dir}zeit.json`, data: utf8(JSON.stringify(raw)) }, ...Object.entries(images).map(([name, data]): ZipPart => ({ name: dir + name, data, store: true }))]);
const fileOf = (a: TimelineArchive): TimelineFile => {
  if (!a.read.ok) throw new Error(a.read.errors.map((e) => e.text).join('\n'));
  return a.read.file;
};
const errorsOf = (a: TimelineArchive): string => (a.read.ok ? '' : a.read.errors.map((e) => `${e.n ?? '-'} ${e.title}: ${e.text}`).join('\n'));

describe('ZIP lesen', () => {
  it('erkennt Bilder am Inhalt', () => {
    expect([png(), jpg(), webp()].map(imageKind)).toEqual(['png', 'jpg', 'webp']);
    expect(imageKind(utf8('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(imageKind(new Uint8Array())).toBeNull();
    expect(imageKind(jpg().subarray(0, 8))).toBeNull();
    expect(imageKind(webp().subarray(0, 24))).toBeNull();
    expect(imageKind(utf8('GIF89a'))).toBeNull();
    // Abgeschnitten: Der Kopf stimmt, das Ende fehlt.
    expect(imageKind(png().subarray(0, 40))).toBeNull();
    expect(imageKind(jpg().subarray(0, 26))).toBeNull();
    // Was manche Programme hinter das Bild hängen, schadet nicht.
    expect([png(), jpg()].map((b) => imageKind(new Uint8Array([...b, 0, 1, 2])))).toEqual(['png', 'jpg']);
    expect(imageHash(png(1))).not.toBe(imageHash(png(2)));
  });

  it('findet die JSON oben oder in genau einem Unterordner; Pfade gelten ab ihrem Ort', async () => {
    const raw = rawTimeline();
    const [first, second] = raw.eintraege;
    raw.eintraege = [{ ...(first as RawEntry), banner: 'Banner/a.webp' }, { ...(second as RawEntry), banner: './banner/A.WEBP' }];
    for (const dir of ['', 'Ordner/']) {
      // Falsche Endung: Der Inhalt zählt.
      const file = fileOf(await readTimelineZip(await pack(raw, { 'Banner/a.webp': png(1) }, dir)));
      expect(file.entries.map((e) => file.images?.get(e.banner ?? ''))).toEqual([{ ok: true, kind: 'png', hash: imageHash(png(1)) }, { ok: true, kind: 'png', hash: imageHash(png(1)) }]);
    }
    const deep = await packZip([{ name: 'zeit.json', data: utf8(JSON.stringify(raw)) }, { name: 'alt/alt.json', data: utf8('{}') }]);
    expect(fileOf(await readTimelineZip(deep)).entries).toHaveLength(2);
  });

  it('rät nicht, wenn mehrere oder keine JSON da sind', async () => {
    expect(errorsOf(await readTimelineZip(await packZip([{ name: 'a.json', data: utf8('{}') }, { name: 'b.json', data: utf8('{}') }])))).toContain('2 JSON-Dateien nebeneinander: „a.json“, „b.json“');
    expect(errorsOf(await readTimelineZip(await packZip([{ name: 'a/x.json', data: utf8('{}') }, { name: 'b/x.json', data: utf8('{}') }])))).toContain('nebeneinander');
    expect(errorsOf(await readTimelineZip(await packZip([{ name: 'bild.png', data: png() }])))).toContain('keine JSON-Datei');
    expect(errorsOf(await readTimelineZip(utf8('PK kaputt')))).not.toBe('');
  });

  it('weist Pfade aus dem ZIP hinaus mit Nummer und Titel ab', () => {
    for (const banner of ['../a.png', '/a.png', 'C:\\a.png', 'Banner/../../a.png']) {
      const r = readTimelineFile(JSON.stringify([{ titel: 'Flut', start: 3, banner }]));
      expect(r.ok ? [] : r.errors).toMatchObject([{ n: 1, title: 'Flut', text: expect.stringContaining(banner) as string }]);
    }
  });

  it('meldet fehlende und unlesbare Bilder, ohne den Eintrag zu verlieren', async () => {
    const raw = [{ titel: 'A', start: 1, banner: 'weg.png' }, { titel: 'B', start: 2, banner: 'text.png' }, { titel: 'C', start: 3, banner: 'zu.png' }];
    const zip = await packZip([{ name: 'z.json', data: utf8(JSON.stringify(raw)) }, { name: 'text.png', data: utf8('kein Bild') }, { name: 'zu.png', data: png(), flags: 1 }]);
    const file = fileOf(await readTimelineZip(zip));
    expect([...(file.images?.values() ?? [])].map((i) => (i.ok ? '' : i.problem))).toEqual([expect.stringContaining('fehlt im ZIP'), expect.stringContaining('kein lesbares'), expect.stringContaining('lässt sich nicht lesen')]);
  });

  it('fragt auf Wunsch, ob sich ein Bild wirklich öffnen lässt', async () => {
    const zip = await pack([{ titel: 'A', start: 1, banner: 'a.png' }, { titel: 'B', start: 2, banner: 'b.png' }], { 'a.png': png(1), 'b.png': png(2) });
    const file = fileOf(await readTimelineZip(zip, { opens: async (b) => b[29] !== 2 }));
    expect(file.images?.get('a.png')).toEqual({ ok: true, kind: 'png', hash: imageHash(png(1)) });
    expect(file.images?.get('b.png')).toMatchObject({ ok: false, problem: expect.stringContaining('kein lesbares') as string });
  });

  it('lässt beim Lesen vieler ungepackter Bilder andere Arbeit zwischendurch zu', async () => {
    const big = (n: number) => {
      const b = new Uint8Array(4_000_000);
      b.set(png(n));
      return b;
    };
    const names = Array.from({ length: 30 }, (_, i) => `b${i}.png`);
    const zip = await pack(names.map((banner, i) => ({ titel: banner, start: i + 1, banner })), Object.fromEntries(names.map((name, i) => [name, big(i)])));
    let turns = 0;
    const timer = setInterval(() => turns++, 0);
    const seen: number[] = [];
    await readTimelineZip(zip, { onImage: (done) => seen.push(done) });
    clearInterval(timer);
    expect(seen).toEqual(names.map((_, i) => i + 1));
    expect(turns).toBeGreaterThan(0);
  });
});

// ── Planen, anwenden, zurücknehmen ──

const shown = new Map<string, Uint8Array<ArrayBuffer>>();
class Store implements CampaignStore {
  name = 'Probe';
  location = 'Speicher';
  settings = new Map<string, string>();
  images: string[] = [];
  /** Beim wievielten Bild es scheitert. */
  failAt = 0;
  async loadPages() { return []; }
  async putPages() {}
  async deletePages() {}
  async loadSetting(key: string) { return this.settings.get(key) ?? null; }
  async saveSetting(key: string, value: string) { this.settings.set(key, value); }
  async saveImage(data: Uint8Array, ext: string) {
    if (this.images.length + 1 === this.failAt) throw new Error('Platte voll');
    const file = `bild-${shown.size}.${ext}`;
    shown.set(file, new Uint8Array(data));
    this.images.push(file);
    return file;
  }
  imageUrl(f: string) { return shown.has(f) ? `bild:${f}` : ''; }
  async close() {}
}
vi.stubGlobal('fetch', async (url: string) => new Response(shown.get(url.slice(5)) ?? null));
afterEach(() => shown.clear());

let n = 0;
const env = { now: 1000, makeId: () => `neu-${++n}` };
const open = { pageId: 'home', tabId: 'tab' };
const workspace = (pages = timelinePages()) => {
  const store = new Store();
  return { store, ws: new Workspace(store, pages, 10_000, { calendar: CAL, now: 0, previousNow: null, placeId: null }) };
};
const zipOf = async (raw: unknown, images: Record<string, Uint8Array>) => readTimelineZip(await pack(raw, images));
const run = (ws: Workspace, a: TimelineArchive, decisions: ImportDecisions = {}) => runTimelineImport(ws, fileOf(a), open, decisions, env, a);
const planOf = (ws: Workspace, file: TimelineFile, decisions: ImportDecisions = {}) => planTimelineImport(file, { pages: ws.all(), calendar: CAL, open, imageHashes: imageHashes(ws) }, decisions, env);
const card = (ws: Workspace, id: string) => ws.get('home')?.tabs.find((t) => t.id === 'tab')?.timeline?.items.find((i) => i.importId === id) as TimelineItem;
const pageOf = (ws: Workspace, id: string) => ws.get(card(ws, id).pageId ?? '') as Page;
const patchPage = (ws: Workspace, id: string, patch: Partial<Page>) => ws.put([{ ...(ws.get(id) as Page), ...patch }]);
const patchCard = (ws: Workspace, id: string, patch: Partial<TimelineItem>) => ws.put([updateTimeline(ws.get('home') as Page, 'tab', (t) => changeItem(t, card(ws, id).id, patch))]);

/** Drei Einträge: eine neue Seite, eine verknüpfte mit eigenem Banner, eine weitere neue. */
const three = (a = 'a.png', b = 'b.png', c = 'c.jpg') => [
  { id: 'a', titel: 'Die Flut', start: 3, banner: a },
  { id: 'b', titel: 'Hafenstadt', start: 4, aktion: 'verknuepfen', seite: 'Hafenstadt', banner: b },
  { id: 'c', titel: 'Der Umzug', start: 5, ende: 9, banner: c },
];
const all = { 'a.png': png(1), 'b.png': png(2), 'c.jpg': webp(3) };

describe('Banner planen und anwenden', () => {
  it('setzt Banner auf neue Seiten, zeigt sie auf den Karten und lässt ein vorhandenes in Ruhe', async () => {
    const { ws, store } = workspace();
    const done = await run(ws, await zipOf(three(), all));
    expect(pageOf(ws, 'a').banner).toEqual({ file: store.images[0], offsetY: 50 });
    expect(store.images.map((f) => f.split('.')[1])).toEqual(['png', 'webp']);
    expect(['a', 'b', 'c'].map((id) => card(ws, id).image)).toEqual([{ source: 'page' }, { source: 'page' }, { source: 'page' }]);
    expect(ws.get('hafen')?.banner).toEqual({ file: 'hafen.png', offsetY: 10 });
    expect(done.banners).toBe(2);
    expect(importSummary(done)).toContain('2 Banner');
    expect(doneText(done)).toContain('2 Banner gesetzt');
    expect(replaceable(done.rows)).toEqual(['b']);
  });

  it('ändert beim zweiten Mal nichts und speichert nichts doppelt, auch nicht mit „ersetzen“', async () => {
    const { ws, store } = workspace();
    const zip = await zipOf(three(), all);
    await run(ws, zip, { banners: { b: true } });
    expect(ws.get('hafen')?.banner?.file).toBe(store.images[2]);
    const before = ws.all();
    const again = await run(ws, zip, { banners: { a: true, b: true, c: true } });
    expect(again.pages).toEqual([]);
    expect(nothingToDo(again)).toBe(true);
    expect(store.images).toHaveLength(3);
    expect(ws.all()).toEqual(before);
  });

  it('erkennt dasselbe Bild, auch wenn es von Hand kam', async () => {
    const pages = timelinePages().map((p) => (p.id === 'hafen' ? { ...p, banner: { file: 'eigen.png', offsetY: 10 } } : p));
    const { ws, store } = workspace(pages);
    shown.set('eigen.png', png(2));
    const done = await run(ws, await zipOf(three(), all), { banners: { b: true } });
    expect(done.rows.find((r) => r.entry.id === 'b')?.banner).toMatchObject({ on: false, offer: null });
    expect(ws.get('hafen')?.banner).toEqual({ file: 'eigen.png', offsetY: 10 });
    expect(store.images).toHaveLength(2);
  });

  it('bietet ein anderes Bild nur an', async () => {
    const { ws, store } = workspace();
    await run(ws, await zipOf(three(), all));
    const next = await zipOf(three(), { ...all, 'a.png': png(9) });
    const p = planOf(ws, fileOf(next));
    expect(nothingToDo(p)).toBe(true);
    expect(bannerOffer(p.rows)).toBe('2 Banner sind bei dir anders als im ZIP.');
    expect(importSections(p.rows, {}).map((s) => [s.key, s.rows.length])).toEqual([['banner', 2], ['same', 1]]);
    const ticked = planOf(ws, fileOf(next), { banners: { a: true } });
    expect(importSections(ticked.rows, {}).map((s) => s.key)).toEqual(['banner', 'same']);
    expect(ticked).toMatchObject({ work: 1, banners: 1, counts: { overwrite: 1 } });
    await run(ws, next, { banners: { a: true } });
    expect(pageOf(ws, 'a').banner?.file).toBe(store.images.at(-1));
    expect(ws.get('hafen')?.banner?.file).toBe('hafen.png');
  });

  it('lässt ein entferntes Banner und ein entferntes Kartenbild weg, bis er es will', async () => {
    const { ws, store } = workspace();
    const zip = await zipOf(three(), all);
    await run(ws, zip);
    const id = pageOf(ws, 'a').id;
    const first = pageOf(ws, 'a').banner?.file;
    patchPage(ws, id, { banner: null });
    patchCard(ws, 'a', { image: null });
    expect((await run(ws, zip)).pages).toEqual([]);
    expect(planOf(ws, fileOf(zip)).rows.find((r) => r.entry.id === 'a')?.banner).toMatchObject({ offer: 'set', on: false, before: null });
    await run(ws, zip, { banners: { a: true } });
    expect(ws.get(id)?.banner?.file).toBe(first);
    expect(card(ws, 'a').image).toBeNull();
    expect(store.images).toHaveLength(2);
  });

  it('lässt das eigene Bild einer Karte stehen', async () => {
    const { ws } = workspace();
    await run(ws, await zipOf(three().map(({ banner: _b, ...e }) => e), {}));
    patchCard(ws, 'a', { image: { source: 'file', name: 'mein.png', fit: 'tile' } });
    await run(ws, await zipOf(three(), all));
    expect(card(ws, 'a').image).toEqual({ source: 'file', name: 'mein.png', fit: 'tile' });
    expect(pageOf(ws, 'a').banner).not.toBeNull();
    expect(card(ws, 'c').image).toEqual({ source: 'page' });
  });

  it('gibt einer Karte ohne Seite das Bild selbst, ein Mal', async () => {
    const { ws, store } = workspace();
    const plain = [{ id: 'a', titel: 'Die Flut', start: 3 }];
    await run(ws, await zipOf(plain, {}));
    patchCard(ws, 'a', { pageId: null, title: 'Die Flut' });
    const zip = await zipOf([{ ...plain[0], banner: 'a.png' }], all);
    await run(ws, zip);
    const c = card(ws, 'a');
    expect(c).toMatchObject({ pageId: null, image: { source: 'file', name: store.images[0], fit: 'cover' } });
    expect((await run(ws, zip)).pages).toEqual([]);
  });

  it('löscht ohne Feld und ohne ZIP kein Banner und sagt es in genau einem Satz', async () => {
    const { ws } = workspace();
    await run(ws, await zipOf(three(), all));
    const before = pageOf(ws, 'a').banner;
    const r = readTimelineFile(JSON.stringify(three()));
    if (!r.ok) throw new Error('unlesbar');
    const p = planOf(ws, r.file);
    expect(p).toMatchObject({ pages: [], warnings: [], bannerNote: 'Die Datei nennt 3 Banner. Die Bilder kommen mit, wenn du das ZIP importierst.' });
    await run(ws, await zipOf(three().map(({ banner: _b, ...e }) => e), {}));
    expect(pageOf(ws, 'a').banner).toEqual(before);
  });

  it('reicht Banner nach: erst die JSON, dann das ZIP', async () => {
    const { ws } = workspace();
    const r = readTimelineFile(JSON.stringify(three()));
    if (!r.ok) throw new Error('unlesbar');
    await runTimelineImport(ws, r.file, open, {}, env);
    expect(pageOf(ws, 'a').banner).toBeNull();
    const done = await run(ws, await zipOf(three(), all));
    expect(done).toMatchObject({ banners: 2, created: [] });
    expect(card(ws, 'a').image).toEqual({ source: 'page' });
  });

  it('warnt bei fehlendem Bild, merkt sich nichts und holt es beim nächsten Mal', async () => {
    const { ws } = workspace();
    const some = await zipOf(three(), { 'b.png': png(2), 'c.jpg': webp(3) });
    const done = await run(ws, some);
    expect(warningText(done)).toEqual({ text: '1 Bild kommt nicht mit', list: ['Eintrag 1 „Die Flut“: Das Bild „a.png“ fehlt im ZIP.'] });
    expect(warningText(done, true)?.text).toBe('1 Bild kam nicht mit');
    expect(pageOf(ws, 'a')).toMatchObject({ title: 'Die Flut', banner: null });
    await run(ws, await zipOf(three(), all));
    expect(pageOf(ws, 'a').banner).not.toBeNull();
  });

  it('gibt bei zwei Bildern für eine Seite dem ersten den Vorrang und fragt beim zweiten', async () => {
    const two = [...three().slice(0, 1), { id: 'a2', titel: 'Noch einmal', start: 8, aktion: 'verknuepfen', seite: 'Die Flut', banner: 'b.png' }];
    const { ws, store } = workspace();
    const zip = await zipOf(two, all);
    const p = planOf(ws, fileOf(zip));
    expect(p.rows.find((r) => r.entry.id === 'a2')?.banner).toMatchObject({ offer: 'replace', on: false, from: { id: 'a' } });
    await run(ws, zip, { banners: { a2: true } });
    expect(store.images).toHaveLength(1);
    expect(pageOf(ws, 'a').banner?.file).toBe(store.images[0]);
    expect(JSON.stringify(ws.all())).not.toContain('zip:');
    expect((await run(ws, zip)).pages).toEqual([]);
  });

  // ── Von Hand geändert: Dieselbe Datei noch einmal bietet an und setzt nie ungefragt. ──
  const offered = async (ws: Workspace, zip: TimelineArchive, id: string) => {
    const before = ws.all();
    const again = await run(ws, zip);
    expect(again).toMatchObject({ pages: [], banners: 0, work: 0 });
    expect(nothingToDo(again)).toBe(true);
    expect(ws.all()).toEqual(before);
    expect(again.rows.find((r) => r.entry.id === id)?.banner).toMatchObject({ on: false, offer: 'set', before: null });
  };

  it('setzt einer von Hand gewählten anderen Seite das Bild nur auf Wunsch', async () => {
    const { ws } = workspace();
    const zip = await zipOf(three(), all);
    await run(ws, zip);
    const other = pageOf(ws, 'c').id;
    patchPage(ws, other, { banner: null });
    patchCard(ws, 'a', { pageId: other });
    await offered(ws, zip, 'a');
    await run(ws, zip, { banners: { a: true } });
    expect(ws.get(other)?.banner).not.toBeNull();
  });

  it('setzt das Bild von selbst, wenn die Datei die Karte an eine andere Seite hängt', async () => {
    const { ws } = workspace();
    const entry = { id: 'x', titel: 'Fest', start: 4, aktion: 'verknuepfen', banner: 'a.png' };
    await run(ws, await zipOf([...three().slice(2), { ...entry, seite: 'Hafenstadt' }], all));
    const target = pageOf(ws, 'c').id;
    patchPage(ws, target, { banner: null });
    await run(ws, await zipOf([{ ...entry, seite: 'Der Umzug' }], all));
    expect(card(ws, 'x').pageId).toBe(target);
    expect(ws.get(target)?.banner).not.toBeNull();
  });

  it('gibt einer gelösten Karte ein schon angebotenes Bild nur auf Wunsch', async () => {
    const { ws, store } = workspace();
    const zip = await zipOf(three(), all);
    await run(ws, zip);
    patchCard(ws, 'b', { pageId: null });
    await offered(ws, zip, 'b');
    expect(store.images).toHaveLength(2);
    await run(ws, zip, { banners: { b: true } });
    expect(card(ws, 'b').image).toMatchObject({ source: 'file' });
  });

  it('setzt kein Bild an die Stelle eines gelöschten eigenen Banners', async () => {
    const { ws } = workspace();
    const zip = await zipOf(three(), all);
    await run(ws, zip);
    patchPage(ws, 'hafen', { banner: null });
    await offered(ws, zip, 'b');
    // Auch nach dem Laden aus der Datei.
    const loaded = reviveTimeline(JSON.parse(JSON.stringify(ws.get('home')?.tabs.find((t) => t.id === 'tab')?.timeline)));
    expect(loaded.items.find((i) => i.importId === 'b')?.imported?.offered).toBe(true);
  });

  it('zählt je Seite ein Banner und lässt ein schon gesetztes samt Ausschnitt in Ruhe', async () => {
    const two = [...three(), { id: 'a2', titel: 'Noch einmal', start: 8, aktion: 'verknuepfen', seite: 'Die Flut', banner: 'd.png' }];
    const { ws, store } = workspace();
    const zip = await zipOf(two, { ...all, 'd.png': png(4) });
    const both = { banners: { a: true, a2: true } };
    const p = planOf(ws, fileOf(zip), both);
    expect(p).toMatchObject({ banners: 2, work: 4 });
    expect(p.rows.find((r) => r.entry.id === 'a')?.banner).toMatchObject({ on: false, by: { id: 'a2' } });
    await run(ws, zip, both);
    const id = pageOf(ws, 'a').id;
    patchPage(ws, id, { banner: { file: pageOf(ws, 'a').banner?.file ?? '', offsetY: 7 } });
    const before = ws.all();
    expect(await run(ws, zip, both)).toMatchObject({ pages: [], banners: 0, work: 0, images: [] });
    expect(ws.all()).toEqual(before);
    expect(store.images).toHaveLength(2);
  });

  it('hält ein Banner, das ein anderer Eintrag ersetzt hat, nicht für Handarbeit', async () => {
    const two = [...three().slice(0, 1), { id: 'a2', titel: 'Noch einmal', start: 8, aktion: 'verknuepfen', seite: 'Die Flut', banner: 'b.png' }];
    const { ws } = workspace();
    const zip = await zipOf(two, all);
    await run(ws, zip);
    await run(ws, zip, { banners: { a2: true } });
    const own = () => planOf(ws, fileOf(zip)).rows.map((r) => r.own);
    expect(own()).toEqual([false, false]);
    patchPage(ws, pageOf(ws, 'a').id, { banner: { file: 'mein.png', offsetY: 50 } });
    expect(own()).toEqual([true, true]);
  });

  it('verändert nichts, wenn ein Bild sich nicht speichern lässt, und nennt den Eintrag', async () => {
    const { ws, store } = workspace();
    const zip = await zipOf(three(), all);
    store.failAt = 2;
    const before = ws.all();
    await expect(run(ws, zip)).rejects.toThrow('Das Bild zu Eintrag 3 „Der Umzug“ ließ sich nicht speichern (Platte voll)');
    expect(ws.all()).toEqual(before);
    store.failAt = 0;
    await run(ws, zip);
    // Das erste Bild lag schon da und wird wiederverwendet.
    expect(store.images).toHaveLength(2);
  });

  it('bringt beim Zurücknehmen das frühere Banner wieder – außer es wurde seitdem geändert', async () => {
    const { ws, store } = workspace();
    const zip = await zipOf(three(), all);
    await run(ws, zip, { banners: { b: true } });
    await undoTimelineImport(ws, 2000);
    expect(ws.get('hafen')?.banner).toEqual({ file: 'hafen.png', offsetY: 10 });
    // Noch einmal dasselbe ZIP: Die gespeicherten Bilder werden wieder benutzt.
    await run(ws, zip, { banners: { b: true } });
    expect(store.images).toHaveLength(3);
    patchPage(ws, 'hafen', { banner: { file: 'neu.png', offsetY: 1 } });
    await undoTimelineImport(ws, 3000);
    expect(ws.get('hafen')?.banner?.file).toBe('neu.png');
  });

  it('lässt mit einer Sicherung aus früherer Fassung (ohne Banner) alle Banner, wie sie sind', async () => {
    const { ws, store } = workspace();
    await run(ws, await zipOf(three(), all), { banners: { b: true } });
    const now = ws.get('hafen')?.banner;
    for (const [key, value] of store.settings) store.settings.set(key, value.replace(/"banner":(null|\{"file":"[^"]*","offsetY":\d+\}),?/g, '').replace(/,\}/g, '}'));
    await undoTimelineImport(ws, 2000);
    expect(ws.get('hafen')?.banner).toEqual(now);
  });
});

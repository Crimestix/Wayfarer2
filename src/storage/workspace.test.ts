import { describe, expect, it } from 'vitest';
import { newPage } from '../domain/pages';
import type { Page } from '../domain/types';
import { BrowserStore } from './browserStore';
import { revivePage, imageFileName, type CampaignStore } from './store';
import { Workspace } from './workspace';

class FakeStore implements CampaignStore {
  name = 'Probe';
  location = 'Speicher';
  saved = new Map<string, Page>();
  failNext = false;
  writes = 0;
  async loadPages() {
    return [...this.saved.values()];
  }
  async putPages(pages: Page[]) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('Platte voll');
    }
    this.writes++;
    for (const p of pages) this.saved.set(p.id, p);
  }
  async deletePages(ids: string[]) {
    for (const id of ids) this.saved.delete(id);
  }
  settings = new Map<string, string>();
  async loadSetting(key: string) {
    return this.settings.get(key) ?? null;
  }
  async saveSetting(key: string, value: string) {
    this.settings.set(key, value);
  }
  async saveImage() {
    return 'x.png';
  }
  imageUrl(f: string) {
    return f;
  }
  async close() {}
}

const page = (id: string) => newPage({ id, parentId: null, order: 0, now: 1, title: id });

describe('Workspace', () => {
  it('sammelt Änderungen und schreibt sie beim flush', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    ws.put([page('a')]);
    ws.update('a', (p) => ({ ...p, title: 'Neu' }));
    expect(ws.get('a')?.title).toBe('Neu');
    expect(store.saved.size).toBe(0);
    expect(ws.hasUnsaved()).toBe(true);
    await ws.flush();
    expect(store.saved.get('a')?.title).toBe('Neu');
    expect(store.writes).toBe(1);
    expect(ws.saveState).toBe('saved');
    expect(ws.hasUnsaved()).toBe(false);
  });

  it('behält bei einem Fehler alles vorgemerkt', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    store.failNext = true;
    ws.put([page('a')]);
    await ws.flush();
    expect(ws.saveState).toBe('error');
    expect(ws.hasUnsaved()).toBe(true);
    await ws.flush();
    expect(store.saved.has('a')).toBe(true);
    expect(ws.saveState).toBe('saved');
  });

  it('löscht endgültig', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    ws.put([page('a'), page('b')], { immediate: true });
    await ws.flush();
    ws.remove(['a']);
    await ws.flush();
    expect([...store.saved.keys()]).toEqual(['b']);
  });

  it('schreibt Kalender und „heute“ sofort', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    ws.setWorld({ calendar: null, now: 42, previousNow: null, placeId: null });
    expect(ws.hasUnsaved()).toBe(true);
    await ws.flush();
    expect(JSON.parse(store.settings.get('world') ?? '{}')).toEqual({ calendar: null, now: 42, previousNow: null, placeId: null });
    expect(ws.hasUnsaved()).toBe(false);
    ws.setLayout({ quickLinks: ['x'], home: { title: 'T', subtitle: '', categories: [] } });
    await ws.flush();
    expect(JSON.parse(store.settings.get('layout') ?? '{}').quickLinks).toEqual(['x']);
  });

  it('meldet Änderungen an Zuhörer', () => {
    const ws = new Workspace(new FakeStore(), [page('a')], 10_000);
    let calls = 0;
    const off = ws.subscribe(() => calls++);
    const v = ws.getVersion();
    ws.update('a', (p) => ({ ...p, hidden: true }));
    expect(calls).toBeGreaterThan(0);
    expect(ws.getVersion()).toBeGreaterThan(v);
    expect(ws.tree().children(null, 'world')).toHaveLength(1);
    off();
  });
});

describe('Ablage', () => {
  it('liest unvollständige alte Daten ohne Fehler', () => {
    const p = revivePage({ id: 'x', title: 'Alt' });
    expect(p?.blocks).toEqual([]);
    expect(p?.content.type).toBe('doc');
    expect(revivePage({ title: 'ohne id' })).toBeNull();
  });

  it('macht sichere Bildnamen', () => {
    expect(imageFileName('JPEG', 'abc')).toBe('abc.jpg');
    expect(imageFileName('../x', 'abc')).toBe('abc.x');
  });

  it('Browser-Ablage funktioniert ohne IndexedDB im Speicher', async () => {
    const s = await BrowserStore.open();
    await s.putPages([page('a')]);
    expect((await s.loadPages()).map((p) => p.id)).toEqual(['a']);
    await s.deletePages(['a']);
    expect(await s.loadPages()).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { newPage } from '../domain/pages';
import { EMPTY_EVENTS, newEvent, reviveEvents } from '../domain/events';
import { addNote, EMPTY_LOG, reviveLog } from '../domain/sessionLog';
import { addIdea } from '../domain/ideas';
import { createQuestion, EMPTY_STORY, reviveStory } from '../domain/questions';
import { setKindName } from '../domain/story';
import { addClock, EMPTY_TABLE, newClock, openPanel, pageRef, reviveTable, saveSetup } from '../domain/table';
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
  failSetting: string | null = null;
  async saveSetting(key: string, value: string) {
    if (this.failSetting === key) {
      this.failSetting = null;
      throw new Error('Platte voll');
    }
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

  it('schreibt Spieltisch und Mitschrift sofort und liest sie wieder', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    expect(ws.table).toBe(EMPTY_TABLE);
    expect(ws.log).toBe(EMPTY_LOG);
    let table = addClock(EMPTY_TABLE, newClock({ id: 'u', name: 'Probe', size: 6 }));
    table = saveSetup(openPanel(table, 'f1', pageRef('a')), { id: 's', name: 'Erste' });
    const log = addNote(EMPTY_LOG, { id: 'z', time: 5, at: 9 }, 'Eine Zeile');
    ws.setTable(table);
    ws.setLog(log);
    expect(ws.hasUnsaved()).toBe(true);
    await ws.flush();
    expect(ws.hasUnsaved()).toBe(false);
    expect(ws.saveState).toBe('saved');
    expect(reviveTable(JSON.parse(store.settings.get('table') ?? 'null'))).toEqual(table);
    expect(reviveLog(JSON.parse(store.settings.get('log') ?? 'null'))).toEqual(log);
    // Nur was sich geändert hat, wird geschrieben.
    expect([...store.settings.keys()].sort()).toEqual(['log', 'table']);
    // Ein neuer Workspace steht mit dem Gelesenen wieder genauso da.
    const again = new Workspace(store, [], 10_000, undefined, undefined, reviveTable(JSON.parse(store.settings.get('table') ?? 'null')), reviveLog(JSON.parse(store.settings.get('log') ?? 'null')));
    expect(again.table).toEqual(table);
    expect(again.log).toEqual(log);
    expect(again.hasUnsaved()).toBe(false);
  });

  it('schreibt Ereignisse sofort, liest sie wieder und versucht es nach einem Fehler erneut', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    expect(ws.events).toBe(EMPTY_EVENTS);
    const events = [newEvent('e', 12, { title: 'Probe', days: 2, repeat: 'year', placeId: 'ort' })];
    store.failSetting = 'events';
    ws.setEvents(events);
    expect(ws.hasUnsaved()).toBe(true);
    // Der erste Schreibversuch scheitert: nichts ist verloren, der nächste holt es nach.
    const states: string[] = [];
    ws.subscribe(() => states.push(ws.saveState));
    await ws.flush();
    if (ws.saveState === 'error') await ws.flush();
    expect(states).toContain('error');
    expect(ws.saveState).toBe('saved');
    expect(ws.hasUnsaved()).toBe(false);
    expect([...store.settings.keys()]).toEqual(['events']);
    const read = reviveEvents(JSON.parse(store.settings.get('events') ?? 'null'));
    expect(read).toEqual(events);
    const again = new Workspace(store, [], 10_000, undefined, undefined, undefined, undefined, read);
    expect(again.events).toEqual(events);
    expect(again.hasUnsaved()).toBe(false);
    // Dieselbe Liste noch einmal: nichts zu schreiben.
    again.setEvents(read);
    expect(again.hasUnsaved()).toBe(false);
  });

  it('schreibt Fragen sofort, liest sie wieder, versucht es nach einem Fehler erneut und findet ihre Stellen', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    expect(ws.story).toBe(EMPTY_STORY);
    const story = createQuestion(EMPTY_STORY, 'q1', 'Kommt die Fähre?', 1);
    store.failSetting = 'story';
    ws.setStory(story);
    await ws.flush();
    if (ws.saveState === 'error') await ws.flush();
    expect(ws.saveState).toBe('saved');
    const read = reviveStory(JSON.parse(store.settings.get('story') ?? 'null'));
    expect(read).toEqual(story);
    // Wo die Frage steht, folgt jeder Änderung an den Seiten.
    expect(ws.questionUses('q1')).toEqual([]);
    ws.put([{ ...page('Ufer'), content: { type: 'doc', content: [{ type: 'question', attrs: { questionId: 'q1' } }] } }]);
    expect(ws.questionUses('q1').map((u) => u.page.id)).toEqual(['Ufer']);
  });

  it('schreibt Ideen und eigene Namen der Arten mit und liest sie unverändert wieder', async () => {
    const store = new FakeStore();
    const ws = new Workspace(store, [], 10_000);
    const story = setKindName(addIdea(addIdea(EMPTY_STORY, 'i1', 'Der Fährmann schweigt', 1), 'i2', 'Zwei Zeilen\nam Ufer', 2), 'scene', 'Auftritt');
    ws.setStory(story);
    await ws.flush();
    expect(ws.hasUnsaved()).toBe(false);
    const read = reviveStory(JSON.parse(store.settings.get('story') ?? 'null'));
    expect(read).toEqual(story);
    expect(read.ideas.map((i) => i.text)).toEqual(['Zwei Zeilen\nam Ufer', 'Der Fährmann schweigt']);
    expect(read.kindNames.scene).toBe('Auftritt');
  });

  it('versucht Spieltisch und Mitschrift nach einem Fehler erneut', async () => {
    for (const key of ['table', 'log'] as const) {
      const store = new FakeStore();
      const ws = new Workspace(store, [], 10_000);
      const table = openPanel(EMPTY_TABLE, 'f1', pageRef('a'));
      const log = addNote(EMPTY_LOG, { id: 'z', time: 5, at: 9 }, 'Eine Zeile');
      store.failSetting = key;
      ws.setTable(table);
      ws.setLog(log);
      // Der erste Schreibversuch scheitert an dieser Einstellung: nichts ist verloren, alles bleibt vorgemerkt.
      const states: string[] = [];
      ws.subscribe(() => states.push(ws.saveState));
      await ws.flush();
      if (ws.saveState === 'error') {
        expect(ws.lastError).toBe('Platte voll');
        expect(ws.hasUnsaved()).toBe(true);
        await ws.flush();
      }
      expect(states).toContain('error');
      expect(ws.saveState).toBe('saved');
      expect(ws.lastError).toBeNull();
      expect(ws.hasUnsaved()).toBe(false);
      expect(JSON.parse(store.settings.get('table') ?? 'null')).toEqual(table);
      expect(JSON.parse(store.settings.get('log') ?? 'null')).toEqual(log);
    }
  });

  it('Spieltisch und Mitschrift melden sich bei Zuhörern, ohne den Baum neu zu bauen', async () => {
    const ws = new Workspace(new FakeStore(), [page('a')], 10_000);
    const tree = ws.tree();
    const all = ws.all();
    let calls = 0;
    ws.subscribe(() => calls++);
    const v = ws.getVersion();
    ws.setTable(openPanel(ws.table, 'f1', pageRef('a')));
    ws.setLog(addNote(ws.log, { id: 'z', time: 1, at: 1 }, 'x'));
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(ws.getVersion()).toBeGreaterThan(v);
    await ws.flush();
    expect(ws.tree()).toBe(tree);
    expect(ws.all()).toBe(all);
    // Dasselbe noch einmal setzen ändert nichts.
    const before = ws.getVersion();
    ws.setTable(ws.table);
    ws.setLog(ws.log);
    expect(ws.getVersion()).toBe(before);
    expect(ws.hasUnsaved()).toBe(false);
    // Eine Seitenänderung baut den Baum weiterhin neu.
    ws.update('a', (p) => ({ ...p, title: 'Neu' }));
    expect(ws.tree()).not.toBe(tree);
    expect(ws.all()[0]?.title).toBe('Neu');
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

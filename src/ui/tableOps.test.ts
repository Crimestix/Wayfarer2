import { describe, expect, it } from 'vitest';
import { advanceTo, EMPTY_WORLD, newCalendar, undoAdvance } from '../domain/calendar';
import { newEvent } from '../domain/events';
import { newPage } from '../domain/pages';
import { EMPTY_LOG, type SessionLog } from '../domain/sessionLog';
import { journeyRecord, startJourney, takeBackJourney } from '../domain/travel';
import { activePanel, closePanel, allPanels, changeClock, clearTable, EMPTY_TABLE, findByRef, layoutOf, LOG_REF, pageRef, saveSetup, type Setup } from '../domain/table';
import type { Page } from '../domain/types';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { addClockOnTable, browseOnTable, changeTable, clickClockOnTable, endScene, openOnTable, passWorld, playScene, resumeScene, tableArea, tableNow, takeBackWorld, viewOnTable, watchWorld } from './tableOps';

// Erfundene Welt: Seiten heißen „Ort a“, „Ort b“.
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
    return 'x.png';
  }
  imageUrl(f: string) {
    return f;
  }
  async close() {}
}

const page = (id: string): Page => newPage({ id, parentId: null, order: 0, now: 1, title: `Ort ${id}` });
const setup = (pages: Page[] = [page('a'), page('b')]) => {
  const store = new MemoryStore();
  const ws = new Workspace(store, pages, 10_000, { ...EMPTY_WORLD, now: 600 }, undefined, EMPTY_TABLE, EMPTY_LOG);
  return { store, ws };
};
const texts = (log: SessionLog) => log.entries.map((e) => e.text);

describe('Tisch am Workspace', () => {
  it('öffnet Flächen und schreibt den Tisch sofort', async () => {
    const { store, ws } = setup();
    openOnTable(ws, pageRef('a'));
    openOnTable(ws, LOG_REF);
    openOnTable(ws, pageRef('a'));
    expect(allPanels(ws.table).map((p) => p.kind)).toEqual(['page', 'log']);
    await ws.flush();
    expect(JSON.parse(store.settings.get('table') ?? '{}').columns).toHaveLength(2);
  });

  it('macht aus „daneben“ einen Reiter, wenn der Tisch zu schmal ist', () => {
    const { ws } = setup();
    tableArea.width = 400;
    tableArea.height = 700;
    openOnTable(ws, pageRef('a'));
    openOnTable(ws, pageRef('b'));
    expect(ws.table.columns).toHaveLength(1);
    expect(ws.table.columns[0]?.cells[0]?.panels).toHaveLength(2);
    tableArea.width = 0;
    tableArea.height = 0;
  });

  it('zeigt Flächen gelöschter Seiten nicht – und speichert das erst mit der nächsten Änderung', () => {
    const { ws } = setup();
    openOnTable(ws, pageRef('a'));
    openOnTable(ws, pageRef('b'));
    const stored = ws.table;
    ws.update('b', (p) => ({ ...p, deletedAt: 5 }));
    expect(allPanels(tableNow(ws))).toHaveLength(1);
    expect(ws.table).toBe(stored);
    // Kommt die Seite zurück, steht ihre Fläche wieder da.
    ws.update('b', (p) => ({ ...p, deletedAt: null }));
    expect(allPanels(tableNow(ws))).toHaveLength(2);
    ws.update('b', (p) => ({ ...p, deletedAt: 5 }));
    changeTable(ws, (t) => t);
    expect(allPanels(ws.table)).toHaveLength(1);
  });
});

describe('Die Welt ändert sich (watchWorld)', () => {
  it('schreibt Zeit, Anlass und Ort mit – und hört wieder auf', () => {
    const { ws } = setup();
    ws.setWorld(advanceTo(ws.world, 610));
    expect(ws.log).toBe(EMPTY_LOG);
    const stop = watchWorld(ws);
    ws.setWorld(advanceTo(ws.world, 630));
    passWorld(ws, advanceTo(ws.world, 630 + 480), 'Lange Rast');
    ws.setWorld({ ...ws.world, placeId: 'b' });
    expect(texts(ws.log)).toEqual(['20 Min. vergangen', 'Lange Rast, 8 Std. vergangen', 'Ort der Gruppe: Ort b']);
    expect(ws.log.entries[2]?.pageId).toBe('b');
    // Der Anlass gilt nur für diesen einen Sprung.
    ws.setWorld(advanceTo(ws.world, ws.world.now + 60));
    expect(texts(ws.log)[3]).toBe('1 Std. vergangen');
    stop();
    ws.setWorld(advanceTo(ws.world, ws.world.now + 60));
    expect(ws.log.entries).toHaveLength(4);
  });

  it('nimmt mit dem Zeitsprung auch seine Zeile zurück', () => {
    const { ws } = setup();
    const stop = watchWorld(ws);
    ws.setWorld(advanceTo(ws.world, 660));
    expect(ws.log.entries).toHaveLength(1);
    ws.setWorld(undoAdvance(ws.world));
    expect(ws.log.entries).toHaveLength(0);
    stop();
  });

  it('lässt Uhren mitlaufen; eine voll gewordene kommt in die Mitschrift und geht beim Zurücknehmen wieder', () => {
    const { ws } = setup();
    const stop = watchWorld(ws);
    const id = addClockOnTable(ws, 2);
    expect(findByRef(ws.table, { kind: 'clock', clockId: id })).not.toBeNull();
    changeTable(ws, (t) => changeClock(t, id, { name: 'Alarm', every: 30 }, ws.world.now));
    ws.setWorld(advanceTo(ws.world, 630));
    expect(ws.table.clocks[0]?.filled).toBe(1);
    ws.setWorld(advanceTo(ws.world, 660));
    expect(ws.table.clocks[0]?.filled).toBe(2);
    expect(texts(ws.log)).toEqual(['30 Min. vergangen', '30 Min. vergangen', 'Uhr „Alarm“ ist voll']);
    ws.setWorld(undoAdvance(ws.world));
    expect(ws.table.clocks[0]?.filled).toBe(1);
    expect(texts(ws.log)).toEqual(['30 Min. vergangen']);
    stop();
  });

  it('stellt Uhren beim Beginn des Leitens auf die Weltzeit', () => {
    const { ws } = setup();
    const id = addClockOnTable(ws, 4);
    changeTable(ws, (t) => changeClock(t, id, { every: 60 }, ws.world.now));
    // Beim Vorbereiten wird die Zeit im Kalender verstellt – niemand hört zu.
    ws.setWorld({ ...ws.world, now: 600 + 150 });
    expect(ws.table.clocks[0]?.filled).toBe(0);
    const stop = watchWorld(ws);
    expect(ws.table.clocks[0]?.filled).toBe(2);
    stop();
  });
});

describe('Klick auf eine Uhr', () => {
  it('schreibt „voll“ in die Mitschrift und nimmt die Zeile mit dem Feld wieder zurück', () => {
    const { ws } = setup();
    const id = addClockOnTable(ws, 3);
    clickClockOnTable(ws, id, 2);
    expect(ws.log.entries).toHaveLength(0);
    clickClockOnTable(ws, id, 3);
    expect(texts(ws.log)).toEqual(['Uhr „Uhr“ ist voll']);
    expect(ws.log.entries[0]).toMatchObject({ kind: 'clock', clockId: id, auto: false, time: 600 });
    // Erneuter Klick auf das letzte Feld nimmt es zurück – war wohl ein Versehen.
    clickClockOnTable(ws, id, 3);
    expect(ws.table.clocks[0]?.filled).toBe(2);
    expect(ws.log.entries).toHaveLength(0);
  });

  it('bietet beim Ortswechsel die für den Ort (oder seinen Vorfahren) gemerkte Aufstellung an – und lädt sie nicht', () => {
    const child: Page = { ...page('c'), parentId: 'a' };
    const { ws } = setup([page('a'), page('b'), child]);
    openOnTable(ws, pageRef('a'));
    changeTable(ws, (t) => saveSetup(t, { id: 's1', name: 'Probe', placeId: 'a' }));
    changeTable(ws, clearTable);
    const offers: (Setup | null)[] = [];
    const stop = watchWorld(ws, (s) => offers.push(s));
    ws.setWorld({ ...ws.world, placeId: 'c' });
    expect(offers.map((s) => s?.id ?? null)).toEqual(['s1']);
    expect(allPanels(ws.table)).toHaveLength(0);
    // Ein Ort ohne Aufstellung nimmt das Angebot zurück; ein Zeitsprung allein meldet nichts.
    ws.setWorld({ ...ws.world, placeId: 'b' });
    passWorld(ws, advanceTo(ws.world, 700));
    expect(offers.map((s) => s?.id ?? null)).toEqual(['s1', null]);
    stop();
    ws.setWorld({ ...ws.world, placeId: 'a' });
    expect(offers).toHaveLength(2);
  });

  it('Reise zurücknehmen nach weiterer Zeit: Reisezeile und die Zeile der wieder leereren Uhr gehen, danach füllt sie sich genau einmal', () => {
    const { ws } = setup();
    ws.setWorld({ ...ws.world, placeId: 'a' });
    const id = addClockOnTable(ws, 2);
    changeTable(ws, (t) => changeClock(t, id, { every: 100 }, ws.world.now));
    clickClockOnTable(ws, id, 1);
    const stop = watchWorld(ws);
    const before = ws.world;
    passWorld(ws, startJourney(before, 60, 'b'));
    const journey = journeyRecord(before, ws.world);
    passWorld(ws, advanceTo(ws.world, ws.world.now + 50));
    expect(texts(ws.log)).toEqual(['Reise nach Ort b, 1 Std.', '50 Min. vergangen', 'Uhr „Uhr“ ist voll']);
    takeBackWorld(ws, takeBackJourney(ws.world, journey));
    expect(ws.world).toMatchObject({ now: 650, placeId: 'a' });
    expect(ws.table.clocks[0]?.filled).toBe(1);
    expect(texts(ws.log)).toEqual(['50 Min. vergangen']);
    passWorld(ws, advanceTo(ws.world, 700));
    expect(texts(ws.log)).toEqual(['50 Min. vergangen', '50 Min. vergangen', 'Uhr „Uhr“ ist voll']);
    stop();
  });

  it('Reise ohne Zeit zurücknehmen: keine zweite Ortszeile und kein Angebot einer Aufstellung', () => {
    const { ws } = setup();
    ws.setWorld({ ...ws.world, placeId: 'a' });
    openOnTable(ws, pageRef('a'));
    changeTable(ws, (t) => saveSetup(t, { id: 's1', name: 'Probe', placeId: 'a' }));
    changeTable(ws, clearTable);
    const offers: (Setup | null)[] = [];
    const stop = watchWorld(ws, (s) => offers.push(s));
    const before = ws.world;
    passWorld(ws, startJourney(before, 0, 'b'));
    expect(texts(ws.log)).toEqual(['Ort der Gruppe: Ort b']);
    takeBackWorld(ws, takeBackJourney(ws.world, journeyRecord(before, ws.world)));
    expect(ws.world.placeId).toBe('a');
    expect(texts(ws.log)).toEqual([]);
    expect(offers.map((s) => s?.id ?? null)).toEqual([null, null]);
    stop();
  });
});

describe('Ereignisse des Kalenders am Tisch', () => {
  // Erfundene Welt: „Ort b“ liegt unter „Ort a“. Tag 0, es ist 10:00.
  const world = () => {
    const pages = [page('a'), { ...page('b'), parentId: 'a' }, page('c')];
    const events = [
      newEvent('frei', 0, { title: 'Glocke', minute: 11 * 60 }),
      newEvent('oben', 0, { title: 'Markt', minute: 11 * 60 + 30, placeId: 'a', pageId: 'c' }),
      newEvent('fern', 0, { title: 'Woanders', minute: 11 * 60, placeId: 'c' }),
      newEvent('spät', 1, { title: 'Morgen' }),
    ];
    const store = new MemoryStore();
    const ws = new Workspace(store, pages, 10_000, { ...EMPTY_WORLD, calendar: newCalendar(), now: 600, placeId: 'b' }, undefined, EMPTY_TABLE, EMPTY_LOG, events);
    return { store, ws };
  };

  it('schreibt mit, was in der vergangenen Zeit am Ort der Gruppe beginnt – auch am Ort darüber', async () => {
    const { store, ws } = world();
    const stop = watchWorld(ws);
    ws.setWorld(advanceTo(ws.world, 630));
    expect(texts(ws.log)).toEqual(['30 Min. vergangen']);
    ws.setWorld(advanceTo(ws.world, 720));
    expect(texts(ws.log)).toEqual(['30 Min. vergangen', 'Ereignis beginnt: Glocke', 'Ereignis beginnt: Markt', '1 Std. 30 Min. vergangen']);
    expect(ws.log.entries[2]).toMatchObject({ kind: 'event', eventId: 'oben', time: 690, pageId: 'c', auto: true });
    await ws.flush();
    expect(JSON.parse(store.settings.get('log') ?? '{}').entries).toHaveLength(4);
    stop();
  });

  it('nimmt die Zeilen mit dem Zeitsprung zurück und schreibt sie beim nächsten Mal neu', () => {
    const { ws } = world();
    const stop = watchWorld(ws);
    ws.setWorld(advanceTo(ws.world, 720));
    expect(ws.log.entries).toHaveLength(3);
    ws.setWorld(undoAdvance(ws.world));
    expect(ws.log.entries).toHaveLength(0);
    ws.setWorld(advanceTo(ws.world, 670));
    expect(texts(ws.log)).toEqual(['Ereignis beginnt: Glocke', '1 Std. 10 Min. vergangen']);
    stop();
  });

  it('Reise zurücknehmen nach weiterer Zeit: die Ereigniszeile des Ziels geht mit, was auch am alten Ort zählt, bleibt', () => {
    const { ws } = world();
    const stop = watchWorld(ws);
    // 10:00 in „Ort b“. Reise nach „Ort c“, 2 Std.: dort beginnen um 11:00 „Glocke“ (überall) und „Woanders“ (nur dort).
    ws.setWorld({ ...ws.world, now: 720, placeId: 'c' });
    expect(texts(ws.log)).toEqual(['Ereignis beginnt: Glocke', 'Ereignis beginnt: Woanders', 'Reise nach Ort c, 2 Std.']);
    ws.setWorld(advanceTo(ws.world, 780));
    // Die Reise geht an der Karte zurück: 11:00, wieder in „Ort b“ – dort war „Woanders“ nie.
    takeBackWorld(ws, { ...ws.world, now: 660, placeId: 'b' });
    expect(ws.log.entries.map((e) => [e.text, e.time])).toEqual([['Ereignis beginnt: Glocke', 660], ['1 Std. vergangen', 660]]);
    stop();
  });

  it('ohne Ort der Gruppe zählt nur, was keinen Ort hat; ohne Kalender nichts', () => {
    const { ws } = world();
    ws.setWorld({ ...ws.world, placeId: null });
    const stop = watchWorld(ws);
    ws.setWorld(advanceTo(ws.world, 720));
    expect(texts(ws.log)).toEqual(['Ereignis beginnt: Glocke', '2 Std. vergangen']);
    ws.setWorld({ ...ws.world, calendar: null });
    ws.setWorld(advanceTo(ws.world, 2 * 1440));
    expect(ws.log.entries).toHaveLength(3);
    stop();
  });
});

describe('Ort, Szene und Ansicht sind unabhängig', () => {
  const world = () => {
    tableArea.width = 0;
    tableArea.height = 0;
    const scene = (id: string): Page => ({ ...page(id), story: true });
    const t = setup([page('a'), page('b'), page('c'), scene('s1'), scene('s2')]);
    t.ws.setWorld({ ...t.ws.world, placeId: 'a' });
    return t;
  };
  const shownPages = (ws: Workspace) => allPanels(tableNow(ws)).map((p) => ('pageId' in p ? p.pageId : p.kind));

  it('„Szene spielen“ ändert nie den Ort und legt die neue Szene an die Stelle der alten', () => {
    const { ws } = world();
    playScene(ws, 's1');
    expect(tableNow(ws).desk.scene).toBe('s1');
    const panel = activePanel(tableNow(ws))?.id;
    playScene(ws, 's2');
    expect(ws.world.placeId).toBe('a');
    expect(tableNow(ws).desk.scene).toBe('s2');
    expect(activePanel(tableNow(ws))?.id).toBe(panel);
    expect(shownPages(ws)).toEqual(['s2']);
  });

  it('eine beendete Szene macht der nächsten Platz – von Hand wieder geöffnet bleibt sie liegen', () => {
    const { ws } = world();
    playScene(ws, 's1');
    endScene(ws, 's1');
    playScene(ws, 's2');
    expect(shownPages(ws)).toEqual(['s2']);
    endScene(ws, 's2');
    const panel = activePanel(tableNow(ws))!.id;
    changeTable(ws, (t) => closePanel(t, panel));
    viewOnTable(ws, 's2', { beside: true });
    playScene(ws, 's1');
    expect(shownPages(ws).sort()).toEqual(['s1', 's2']);
    // Zurücknehmen holt eine Szene nur wieder, solange keine andere läuft.
    expect(resumeScene(ws, 's2')).toBe(false);
    endScene(ws, 's1');
    expect(resumeScene(ws, 's1')).toBe(true);
  });

  it('Ansehen ändert weder Ort noch Szene und füllt den Tisch nicht', () => {
    const { ws } = world();
    playScene(ws, 's1');
    for (const id of ['b', 'c', 'a', 'b']) browseOnTable(ws, pageRef(id), tableNow(ws).desk.scene);
    expect(ws.world.placeId).toBe('a');
    expect(tableNow(ws).desk.scene).toBe('s1');
    expect(shownPages(ws)).toEqual(['s1', 'b']);
    // Ausdrücklich daneben: eine behaltene Fläche; die Vorschau bleibt die Vorschau.
    const peek = tableNow(ws).peekId;
    viewOnTable(ws, 'c', { beside: true });
    expect(tableNow(ws).peekId).toBe(peek);
    viewOnTable(ws, 'a');
    expect(shownPages(ws).sort()).toEqual(['a', 'c', 's1']);
    expect(ws.world.placeId).toBe('a');
  });

  it('ein Ortswechsel lässt Flächen und Szene, wie sie sind', () => {
    const { ws } = world();
    const stop = watchWorld(ws);
    playScene(ws, 's1');
    viewOnTable(ws, 'b');
    const before = tableNow(ws);
    ws.setWorld({ ...ws.world, placeId: 'c' });
    passWorld(ws, { ...ws.world, now: ws.world.now + 30, placeId: 'b' });
    expect(layoutOf(tableNow(ws))).toEqual(layoutOf(before));
    expect(tableNow(ws).peekId).toBe(before.peekId);
    expect(tableNow(ws).desk).toEqual(before.desk);
    stop();
  });
});

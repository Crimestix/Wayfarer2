// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newPage } from '../domain/pages';
import { activePanel, allPanels, EMPTY_TABLE, layoutOf, openPanel, pageRef, saveSetup, type Table } from '../domain/table';
import type { Page } from '../domain/types';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { AppContext, type AppApi } from './context';
import { LiveDesk } from './LiveDesk';
import { tableArea, tableNow, viewOnTable } from './tableOps';

// Erfundene Welt: Seiten heißen „a“, „b“, „Tor“ …
const LOCATION = 'testdesk';
const create = (id: string, over: Partial<Page> = {}): Page => ({ ...newPage({ id, title: id, order: 1, parentId: null, now: 1 }), ...over });

let restore: (() => void) | null = null;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom kennt ResizeObserver nicht und showModal/close nicht vollständig.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const proto = HTMLDialogElement.prototype;
  const { showModal, close } = proto;
  proto.showModal = function () {
    this.setAttribute('open', '');
  };
  proto.close = function () {
    this.removeAttribute('open');
  };
  restore = () => {
    proto.showModal = showModal;
    proto.close = close;
  };
  tableArea.width = 0;
  tableArea.height = 0;
});
afterEach(() => {
  restore?.();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function setup(pages: Page[], table: Table = EMPTY_TABLE, more: { setupOffer?: string | null; initial?: string } = {}) {
  const store = { location: LOCATION, saveSetting: async () => {}, putPages: async () => {}, imageUrl: () => '' } as unknown as CampaignStore;
  const ws = new Workspace(store, pages, undefined, undefined, undefined, table);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  // Wie beim Leiten in `Shell`: Öffnen heißt ansehen.
  const app = {
    ws,
    imageUrl: () => '',
    notify: () => {},
    openSearch: () => {},
    focusTitleFor: { current: null },
    playing: true,
    openPage: (id: string | null, opts?: { tabId?: string | null; beside?: boolean }) => {
      if (id) viewOnTable(ws, id, opts);
    },
  } as unknown as AppApi;
  let offer = more.setupOffer ?? null;
  const render = () =>
    root.render(
      h(
        AppContext.Provider,
        { value: app },
        h(LiveDesk, {
          ...(more.initial ? { initial: more.initial } : {}),
          setupOffer: offer,
          onSetupOfferDone: () => {
            offer = null;
          },
          treeOpen: true,
          onToggleTree: () => {},
          theme: 'dark',
          onToggleTheme: () => {},
        }),
      ),
    );
  const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text) || b.title === text);
  const front = () => {
    const p = activePanel(tableNow(ws));
    return p && 'pageId' in p ? p.pageId : null;
  };
  const pages_ = () => allPanels(tableNow(ws)).map((p) => ('pageId' in p ? p.pageId : p.kind));
  return { ws, app, host, root, render, button, front, pages: pages_ };
}

/** „Szene wählen“ öffnen und eine Szene spielen. */
async function chooseScene(t: ReturnType<typeof setup>, name: string) {
  await act(() => (t.host.querySelector<HTMLButtonElement>('.ld-scene-more') ?? t.host.querySelector<HTMLButtonElement>('.ld-scene'))!.click());
  const option = [...t.host.querySelectorAll<HTMLButtonElement>('.ld-options .ld-item')].find((b) => b.textContent?.includes(name));
  expect(option).toBeDefined();
  await act(() => option!.click());
}

it('hält Gruppe und „Im Blick“ in der Kampagne und übernimmt sie einmal aus 0.1.9', async () => {
  const party = Array.from({ length: 3 }, (_, i) => create(`held${i}`));
  localStorage.setItem(`desk:1:${LOCATION}`, JSON.stringify({ party: party.map((p) => p.id), tasks: [{ text: 'Fackel', done: false }], steps: {} }));
  const t = setup([create('a'), ...party]);
  await act(t.render);
  expect(t.ws.table.desk.party).toEqual(party.map((p) => p.id));
  expect(t.ws.table.desk.notes).toEqual([{ text: 'Fackel', done: false }]);
  expect(t.host.querySelectorAll('.ld-members button')).toHaveLength(3);
  // Kein zweites Mal – auch nicht, nachdem ein Punkt entfernt wurde.
  await act(() => t.button('Punkt entfernen')!.click());
  await act(() => t.root.render(null));
  await act(t.render);
  expect(t.ws.table.desk.notes).toEqual([]);
  await act(() => t.root.unmount());
});

it('ein Ortswechsel lässt die vordere Fläche und die aktive Szene, wie sie sind', async () => {
  const scene = create('Tor', { story: true, storyKind: 'scene' });
  const t = setup([scene, create('a'), create('b'), create('wirtin')]);
  t.ws.setWorld({ ...t.ws.world, placeId: 'a' });
  await act(t.render);
  await chooseScene(t, 'Tor');
  expect(t.ws.table.desk.scene).toBe('Tor');
  expect(t.front()).toBe('Tor');
  await act(() => t.app.openPage('wirtin'));
  const before = tableNow(t.ws);
  await act(() => t.ws.setWorld({ ...t.ws.world, placeId: 'b' }));
  expect(layoutOf(tableNow(t.ws))).toEqual(layoutOf(before));
  expect(t.front()).toBe('wirtin');
  expect(t.ws.table.desk.scene).toBe('Tor');
  // Links steht der neue Ort.
  expect(t.host.querySelector('.ld-name')?.textContent).toContain('b');
  await act(() => t.root.unmount());
});

it('„Szene spielen“ lässt den Ort und legt die neue Szene an die Stelle der alten', async () => {
  const t = setup([create('Tor', { story: true, storyKind: 'scene' }), create('Hof', { story: true, storyKind: 'scene' }), create('a')]);
  t.ws.setWorld({ ...t.ws.world, placeId: 'a' });
  await act(t.render);
  await chooseScene(t, 'Tor');
  const panel = activePanel(tableNow(t.ws))?.id;
  await chooseScene(t, 'Hof');
  expect(t.ws.world.placeId).toBe('a');
  expect(t.ws.table.desk.scene).toBe('Hof');
  expect(activePanel(tableNow(t.ws))?.id).toBe(panel);
  // Der Ort liegt seit dem ersten Zeigen da; die Szene hat nur eine Fläche.
  expect(t.pages()).toEqual(['a', 'Hof']);
  expect(t.host.querySelector('.ld-scene-title')?.textContent).toBe('Hof');
  await act(() => t.root.unmount());
});

it('Blättern bleibt in einer Vorschau, „Szene“ führt mit einem Klick zurück', async () => {
  const t = setup([create('Tor', { story: true, storyKind: 'scene' }), create('a'), create('b'), create('c')]);
  await act(t.render);
  await chooseScene(t, 'Tor');
  for (const id of ['a', 'b', 'c']) await act(() => t.app.openPage(id));
  expect(t.pages()).toEqual(['Tor', 'c']);
  expect(t.front()).toBe('c');
  const anchor = t.host.querySelector<HTMLButtonElement>('.ld-scene')!;
  expect(anchor.getAttribute('aria-pressed')).toBe('false');
  expect(t.host.querySelector('.tp-tab.peek')?.textContent).toContain('c');
  await act(() => anchor.click());
  expect(t.front()).toBe('Tor');
  expect(t.host.querySelector('.ld-scene')?.getAttribute('aria-pressed')).toBe('true');
  // Geschlossen? Dann öffnet „Szene“ sie wieder – als behaltene Fläche.
  await act(() => t.host.querySelector<HTMLButtonElement>('.tp-tab.front .tp-tab-close')!.click());
  expect(t.pages()).toEqual(['c']);
  await act(() => t.host.querySelector<HTMLButtonElement>('.ld-scene')!.click());
  expect(t.front()).toBe('Tor');
  expect(t.ws.table.peekId).not.toBe(activePanel(tableNow(t.ws))?.id);
  await act(() => t.root.unmount());
});

it('legt einmal auf den Tisch, was 0.1.9 zuletzt zeigte – ein Tisch mit Flächen bleibt, wie er ist', async () => {
  localStorage.setItem(`wf2:desk:${LOCATION}`, JSON.stringify({ view: { id: 'b', tab: null } }));
  const t = setup([create('a'), create('b')]);
  await act(t.render);
  expect(t.pages()).toEqual(['b']);
  expect(t.ws.table.peekId).toBeNull();
  // Leer geräumt und neu gezeigt: nichts kommt von allein zurück.
  await act(() => t.host.querySelector<HTMLButtonElement>('.tp-tab-close')!.click());
  await act(() => t.root.render(null));
  await act(t.render);
  expect(t.pages()).toEqual([]);
  await act(() => t.root.unmount());

  localStorage.clear();
  const kept = setup([create('a'), create('b')], openPanel(EMPTY_TABLE, 'x', pageRef('a')), { initial: 'b' });
  await act(kept.render);
  expect(kept.pages()).toEqual(['a']);
  await act(() => kept.root.unmount());
});

it('bietet eine gemerkte Aufstellung nur an – geladen wird nichts von allein', async () => {
  const table = saveSetup(openPanel(EMPTY_TABLE, 'x', pageRef('b')), { id: 's', name: 'Hafen', placeId: 'b' });
  const t = setup([create('a'), create('b')], openPanel(table, 'y', pageRef('a'), { tab: true }), { setupOffer: 's' });
  await act(t.render);
  const before = layoutOf(tableNow(t.ws));
  expect(t.host.querySelector('.tsetup-offer')?.textContent).toContain('Hafen');
  expect(layoutOf(tableNow(t.ws))).toEqual(before);
  await act(() => t.root.unmount());
});

it('„Ort wechseln“ stellt auch die Gruppenmarke auf den Pin des Ortes – und öffnet nichts', async () => {
  const map = {
    file: null, width: 100, height: 100, shapes: [], labels: [], groups: [], scale: null, sourceId: null, sourceRev: 0,
    pins: [{ id: 'p1', pageId: 'hafen', x: 10, y: 10 }, { id: 'p2', pageId: 'turm', x: 50, y: 50 }],
    links: [{ id: 'l', a: 'p1', b: 'p2', note: '', points: [] }],
    party: { x: 50, y: 50 }, partyPinId: 'p2',
  };
  const region = create('region', { tabs: [{ id: 'k', name: 'Karte', content: { type: 'doc' }, map: map as unknown as NonNullable<Page['tabs'][number]['map']> }] });
  const t = setup([region, create('hafen', { parentId: 'region' }), create('turm', { parentId: 'region' }), create('notiz')], openPanel(EMPTY_TABLE, 'n', pageRef('notiz')));
  t.ws.setWorld({ ...t.ws.world, placeId: 'turm' });
  await act(t.render);
  const goal = [...t.host.querySelectorAll<HTMLButtonElement>('.ld-left .ld-item')].find((b) => b.textContent?.includes('hafen'));
  expect(goal).toBeDefined();
  const before = layoutOf(tableNow(t.ws));
  await act(() => goal!.click());
  expect(t.ws.world.placeId).toBe('hafen');
  expect(t.ws.get('region')?.tabs[0]?.map?.partyPinId).toBe('p1');
  expect(layoutOf(tableNow(t.ws))).toEqual(before);
  expect(t.ws.table.desk.scene).toBeNull();
  await act(() => t.root.unmount());
});

it('der Vorrat steht links, auch ohne Ort der Gruppe; „Gespielt“ beendet die Szene, „Zurücknehmen“ holt sie wieder', async () => {
  const wagen = create('Wagen', { story: true, storyKind: 'scene' });
  const talk = create('Gespräch', { story: true, storyKind: 'scene', waitsAt: 'wirtin', order: 2 });
  const t = setup([wagen, talk, create('wirtin')]);
  const notices: { text: string; undo?: () => void }[] = [];
  (t.app as { notify: (n: { text: string; undo?: () => void }) => void }).notify = (n) => void notices.push(n);
  const left = () => t.host.querySelector('.ld-scenes')?.textContent ?? '';
  await act(t.render);
  expect(left()).toContain('JederzeitWagen');
  expect(left()).toContain('1 Szene wartet woanders');
  // Die Seite der Person öffnen: ihr Gespräch steht unter „Hier“ – und bleibt dort, während man es ansieht.
  await act(() => t.app.openPage('wirtin'));
  expect(left()).toContain('HierGespräch');
  await act(() => t.app.openPage('Gespräch'));
  expect(left()).toContain('HierGespräch');
  expect(t.ws.table.desk.scene).toBeNull();
  // Spielen und beenden.
  await act(() => t.host.querySelector<HTMLButtonElement>('.ld-scenes [title="Diese Szene spielen"]')!.click());
  expect(t.ws.table.desk.scene).toBe('Gespräch');
  expect(left()).toContain('LäuftGespräch');
  await act(() => t.host.querySelector<HTMLButtonElement>('.ld-scenes [title^="Gespielt"]')!.click());
  expect(t.ws.table.desk).toMatchObject({ scene: null, last: 'Gespräch' });
  expect(t.ws.get('Gespräch')?.playState).toBe('played');
  expect(left()).not.toContain('Gespräch');
  expect(notices).toHaveLength(1);
  await act(() => notices[0]!.undo!());
  expect(t.ws.table.desk.scene).toBe('Gespräch');
  expect(t.ws.get('Gespräch')?.playState).toBeNull();
  // Beenden ohne Spielstand: sie wartet wieder.
  await act(() => t.host.querySelector<HTMLButtonElement>('.ld-scenes [title^="Beenden"]')!.click());
  expect(t.ws.table.desk.scene).toBeNull();
  expect(left()).toContain('Gespräch');
  await act(() => t.root.unmount());
});

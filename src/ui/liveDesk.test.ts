// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newPage } from '../domain/pages';
import type { DeskView } from '../domain/desk';
import type { Page } from '../domain/types';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { AppContext, type AppApi } from './context';
import { LiveDesk } from './LiveDesk';

const LOCATION = 'testdesk';
const create = (id: string, over: Partial<Page> = {}): Page => ({ ...newPage({ id, title: id, order: 1, parentId: null, now: 1 }), ...over });

let restoreDialog: (() => void) | null = null;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom kennt showModal/close nicht vollständig.
  const proto = HTMLDialogElement.prototype;
  const { showModal, close } = proto;
  proto.showModal = function () {
    this.setAttribute('open', '');
  };
  proto.close = function () {
    this.removeAttribute('open');
  };
  restoreDialog = () => {
    proto.showModal = showModal;
    proto.close = close;
  };
});
afterEach(() => {
  restoreDialog?.();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function setup(pages: Page[]) {
  const ws = new Workspace({ location: LOCATION, saveSetting: async () => {}, putPages: async () => {}, imageUrl: () => '' } as unknown as CampaignStore, pages);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const app = { ws, imageUrl: () => '', notify: () => {}, openSearch: () => {}, focusTitleFor: { current: null }, playing: true } as unknown as AppApi;
  let requests: DeskView[] = [];
  const shown: (string | null)[] = [];
  const render = () =>
    root.render(
      h(
        AppContext.Provider,
        { value: app },
        h(LiveDesk, {
          requests,
          onRequestsTaken: () => {
            requests = [];
          },
          onShow: (id) => shown.push(id),
          classic: () => {},
          treeOpen: false,
          onToggleTree: () => {},
          theme: 'dark',
          onToggleTheme: () => {},
        }),
      ),
    );
  const request = async (...views: DeskView[]) => {
    requests = views;
    await act(render);
  };
  const title = () => host.querySelector<HTMLTextAreaElement>('.ld-page-head textarea')?.value;
  const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(text) || b.title === text);
  return { ws, host, root, render, request, title, button, shown };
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

it('zeigt eine Szene als beschreibbare Seite und folgt dem Ort nur, wenn die Mitte ihm folgte', async () => {
  const scene = create('Tor', { story: true, storyKind: 'scene' });
  const t = setup([scene, create('a'), create('b'), create('c'), create('wirtin')]);
  t.ws.setWorld({ ...t.ws.world, placeId: 'a' });
  await act(t.render);
  await t.request({ id: scene.id, tab: null });
  expect(t.title()).toBe('Tor');
  expect(t.host.querySelector('.ld-page .ProseMirror')).not.toBeNull();
  expect(t.button('Szene gespielt')).toBeDefined();

  // Die Mitte zeigt den Ort: sie folgt.
  await t.request({ id: 'a', tab: null });
  await act(() => t.ws.setWorld({ ...t.ws.world, placeId: 'b' }));
  expect(t.title()).toBe('b');
  // Eine andere Seite vorn: sie bleibt stehen.
  await t.request({ id: 'wirtin', tab: null });
  await act(() => t.ws.setWorld({ ...t.ws.world, placeId: 'c' }));
  expect(t.title()).toBe('wirtin');
  expect(t.host.querySelector('.ld-name')?.textContent).toContain('c');
  await act(() => t.root.unmount());
});

it('öffnet mehrere Anfragen der Reihe nach – alle stehen in „Zurück“', async () => {
  const t = setup([create('karte'), create('ziel'), create('szene', { story: true })]);
  await act(t.render);
  await t.request({ id: 'karte', tab: null });
  await t.request({ id: 'ziel', tab: null }, { id: 'szene', tab: null });
  expect(t.title()).toBe('szene');
  expect(t.shown.at(-1)).toBe('szene');
  await act(() => t.button('Zurück')!.click());
  expect(t.title()).toBe('ziel');
  await act(() => t.button('Zurück')!.click());
  expect(t.title()).toBe('karte');
  await act(() => t.root.unmount());
});

it('„Ort wechseln“ stellt auch die Gruppenmarke auf den Pin des Ortes', async () => {
  const map = {
    file: null, width: 100, height: 100, shapes: [], labels: [], groups: [], scale: null, sourceId: null, sourceRev: 0,
    pins: [{ id: 'p1', pageId: 'hafen', x: 10, y: 10 }, { id: 'p2', pageId: 'turm', x: 50, y: 50 }],
    links: [{ id: 'l', a: 'p1', b: 'p2', note: '', points: [] }],
    party: { x: 50, y: 50 }, partyPinId: 'p2',
  };
  const region = create('region', { tabs: [{ id: 'k', name: 'Karte', content: { type: 'doc' }, map: map as unknown as NonNullable<Page['tabs'][number]['map']> }] });
  const t = setup([region, create('hafen', { parentId: 'region' }), create('turm', { parentId: 'region' })]);
  t.ws.setWorld({ ...t.ws.world, placeId: 'turm' });
  await act(t.render);
  const goal = [...t.host.querySelectorAll<HTMLButtonElement>('.ld-left .ld-item')].find((b) => b.textContent?.includes('hafen'));
  expect(goal).toBeDefined();
  await act(() => goal!.click());
  expect(t.ws.world.placeId).toBe('hafen');
  expect(t.ws.get('region')?.tabs[0]?.map?.partyPinId).toBe('p1');
  await act(() => t.root.unmount());
});

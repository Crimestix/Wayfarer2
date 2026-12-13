// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createElement as h, act } from 'react';
import { createRoot } from 'react-dom/client';
import { newPage } from '../domain/pages';
import { Workspace } from '../storage/workspace';
import { AppContext, type AppApi } from './context';
import { LiveDesk } from './LiveDesk';
import type { CampaignStore } from '../storage/store';

it('behält Abschnitt, fixierte Szene und acht Figuren über einen Tischwechsel', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const create = (id: string) => newPage({ id, title: id, order: 1, parentId: null, now: 1 });
  const party = Array.from({ length: 8 }, (_, i) => create('p' + i));
  const scene = create('Tor');
  scene.story = true;
  scene.storyKind = 'scene';
  const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  scene.content = {
    type: 'doc',
    content: [para('Teil A'), { type: 'blockquote', content: [para('Satz')] }, para('Teil B')],
  };
  const ws = new Workspace(
    { location: 'testdesk', saveSetting: async () => {}, imageUrl: () => '' } as unknown as CampaignStore,
    [scene, create('a'), create('b'), ...party],
  );
  ws.setWorld({ ...ws.world, placeId: 'a' });
  const key = 'desk:1:testdesk';
  localStorage.setItem(
    key,
    JSON.stringify({
      view: { id: scene.id, tab: null },
      place: 'a',
      party: party.map((p) => p.id),
      steps: {},
      tasks: [],
      recent: [],
      left: 26,
      right: 25,
      pin: false,
    }),
  );
  const host = document.createElement('div');
  const root = createRoot(host);
  const mount = () =>
    root.render(h(AppContext.Provider, { value: { ws } as AppApi }, h(LiveDesk, { request: null, classic: () => {} })));
  const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
  const proto = HTMLDialogElement.prototype;
  const original = proto.close;
  proto.close = () => {};
  try {
    await act(mount);
    expect(host.querySelectorAll('.ld-members button')).toHaveLength(8);
    await click('.ld-story .ld-next');
    await click('.ld-bar [aria-pressed]');
    await act(() => ws.setWorld({ ...ws.world, placeId: 'b' }));
    expect(host.querySelector('.ld-story')?.textContent).toContain('Teil B');
    await act(() => root.render(null));
    await act(mount);
    expect(host.querySelector('.ld-story')?.textContent).toContain('Teil B');
    expect(host.querySelector('.ld-name')?.textContent).toContain('b');
  } finally {
    await act(() => root.unmount());
    await ws.flush();
    localStorage.removeItem(key);
    proto.close = original;
    vi.unstubAllGlobals();
  }
});

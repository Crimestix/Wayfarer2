import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newPage } from '../domain/pages';
import type { ReliefMessage } from '../domain/reliefBridge';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { ReliefFeed } from './reliefLink';

const writes: string[] = [];
const store: CampaignStore = {
  name: 'Probe',
  location: 'Speicher',
  loadPages: async () => [],
  putPages: async () => void writes.push('pages'),
  deletePages: async () => void writes.push('delete'),
  saveImage: async () => '',
  imageUrl: (f) => f,
  loadSetting: async () => null,
  saveSetting: async (k) => void writes.push(k),
  close: async () => undefined,
};
const page = (id: string) => newPage({ id, parentId: null, order: 1, now: 1, title: id });

describe('ReliefFeed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    writes.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  const setup = async () => {
    const ws = new Workspace(store, [page('Kesselbruck')]);
    const sent: { message: ReliefMessage; reset: boolean }[] = [];
    const feed = new ReliefFeed(ws, async (message, reset) => void sent.push({ message: JSON.parse(message) as ReliefMessage, reset }));
    await feed.start();
    return { ws, sent, feed };
  };

  it('beginnt mit dem ganzen Stand und schreibt dabei nichts in die Kampagne', async () => {
    const { sent } = await setup();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ reset: true, message: { art: 'stand', kampagne: 'Probe', seiten: [{ id: 'Kesselbruck' }] } });
    expect(writes).toEqual([]);
  });

  it('fasst schnelle Änderungen zusammen und schweigt bei solchen, die RELIEF nicht betreffen', async () => {
    const { ws, sent, feed } = await setup();
    for (const title of ['K', 'Ke', 'Kes']) ws.update('Kesselbruck', (p) => ({ ...p, title }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent.slice(1).map((s) => s.message)).toMatchObject([{ art: 'seiten', neu: [{ titel: 'Kes' }] }]);
    ws.update('Kesselbruck', (p) => ({ ...p, icon: 'globe' }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(2);
    feed.stop();
    ws.update('Kesselbruck', (p) => ({ ...p, title: 'Neu' }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(2);
  });

  it('schickt nach vielen Nachrichten wieder den ganzen Stand', async () => {
    const { ws, sent } = await setup();
    for (let i = 0; i < 205; i++) {
      ws.setWorld({ ...ws.world, now: i + 1 });
      await vi.advanceTimersByTimeAsync(400);
    }
    const full = sent.filter((s) => s.reset);
    expect(full).toHaveLength(2);
    expect(full[1]?.message).toMatchObject({ art: 'stand', welt: { zeit: 200 } });
  });
});

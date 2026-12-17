import { describe, expect, it } from 'vitest';
import { fetchAllRecords, fetchDocuments, type FetchLike } from '../ui/open5eClient';
import { o5CastingTime, o5Records, o5SafeUrl, open5eFiles } from './open5e';
import { bulkDefaultChoices, bulkEntries, bulkSummary } from './pasteBulk';
import { newPage } from './pages';
import { buildPasteContext, entriesToPages } from './pastePages';
import { planPasteImport } from './pastePlan';
import { inferRules } from './pasteRules';
import type { Page, ShelfArea } from './types';

const DOC = {
  key: 'probe-buch', name: 'Probebuch der Funken', publisher: { name: 'Erfundener Verlag', key: 'ev' },
  gamesystem: { name: '5th Edition 2014', key: '5e-2014' }, licenses: [{ name: 'OPEN GAME LICENSE Version 1.0a', key: 'ogl-10a' }], permalink: 'https://example.invalid/buch',
};
const SPELL = {
  key: 'probe_glimmerpfeil', name: 'Glimmerpfeil', document: DOC, level: 2, school: { name: 'Evocation', key: 'evocation' },
  classes: [{ name: 'Wizard', key: 'srd_wizard' }], casting_time: 'action', range_text: '90 feet', verbal: true, somatic: true, material: true,
  material_specified: 'a shard of glass', duration: '1 minute', concentration: true, ritual: false,
  desc: 'A dart of pale light streaks toward a creature you can see within range.\n\nOn a hit, the target sheds dim light.',
  higher_level: 'The damage increases by 1d6 for each spell slot level above 2.',
};
const CANTRIP = { ...SPELL, key: 'probe_funke', name: 'Probefunke', level: 0, concentration: false, duration: 'instantaneous', higher_level: null, material: false, ritual: true, casting_time: 'bonus_action' };
const ITEM = {
  key: 'probe_mantel', name: 'Mantel der Probe', document: DOC, desc: 'While wearing this cloak, you have a made-up bonus.',
  category: { name: 'Wondrous Item', key: 'wondrous-item' }, rarity: { name: 'Very Rare', key: 'very-rare' }, requires_attunement: true, attunement_detail: 'by a wizard',
};
const FEAT = {
  key: 'probe_talent', name: 'Probetalent', document: DOC, desc: 'You practiced a made-up art.', type: 'GENERAL',
  prerequisite: '*Wisdom 13 or higher*', benefits: [{ desc: 'Increase your Wisdom score by 1, to a maximum of 20.' }, { desc: 'You can do a made-up trick.' }],
};

const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 1, title, area }), ...extra });
const counter = () => {
  let i = 0;
  return () => `n${++i}`;
};

describe('Open5e-Datensätze', () => {
  it('prüft Datensätze, kaputte werden gezählt', () => {
    const r = o5Records('spells', [SPELL, { key: 'x' }, null, 'Unsinn', { ...SPELL, name: '' }]);
    expect(r.records.map((x) => x.name)).toEqual(['Glimmerpfeil']);
    expect(r.invalid).toBe(4);
  });

  it('Zeitaufwand lesbar', () => {
    expect([o5CastingTime('action'), o5CastingTime('bonus_action'), o5CastingTime('1minute'), o5CastingTime('reaction')]).toEqual(['Action', 'Bonus Action', '1 minute', 'Reaction']);
  });

  it('Zauber wird über die Kette des Einfüge-Imports ein Zauber mit allen Werten und Quellenangabe', () => {
    const { records } = o5Records('spells', [SPELL, CANTRIP]);
    const { entries } = bulkEntries(open5eFiles('spells', records));
    expect(entries.map((e) => [e.kind, e.title])).toEqual([['spell', 'Glimmerpfeil'], ['spell', 'Probefunke']]);
    const inf = inferRules(entries[0]!, []);
    const v = Object.fromEntries(inf.values.map((x) => [x.key, x.value]));
    expect(v['spell-level']).toBe(2);
    expect(v['concentration']).toBe('Ja');
    expect(v['range']).toBeTruthy();
    expect(String(v['components'])).toContain('a shard of glass');
    expect(inf.spell?.classes).toEqual(['Wizard']);
    expect(inf.spell?.higherAt).not.toBeNull();
    expect(inf.hints.filter((h) => h.code === 'field-missing')).toEqual([]);
    const c = Object.fromEntries(inferRules(entries[1]!, []).values.map((x) => [x.key, x.value]));
    expect([c['spell-level'], c['ritual']]).toEqual([0, 'Ja']);
    expect(JSON.stringify(entries[0]!.blocks)).toContain('Quelle: Probebuch der Funken (Erfundener Verlag)');
  });

  it('magischer Gegenstand und Talent', () => {
    const items = bulkEntries(open5eFiles('magicitems', o5Records('magicitems', [ITEM]).records)).entries;
    expect(items.map((e) => [e.kind, e.title])).toEqual([['item', 'Mantel der Probe']]);
    const iv = Object.fromEntries(inferRules(items[0]!, []).values.map((x) => [x.key, x.value]));
    expect(String(iv['rarity']).toLowerCase()).toContain('sehr selten');
    expect(String(iv['attunement'] ?? '')).not.toBe('');
    const feats = bulkEntries(open5eFiles('feats', o5Records('feats', [FEAT]).records)).entries;
    expect(feats.map((e) => [e.kind, e.title])).toEqual([['feat', 'Probetalent']]);
  });

  it('Doppel mit der deutschen SRD-Seite über den englischen Zweitnamen; deutscher Name bleibt', () => {
    const pages = [page('srd-g', 'Glimmerpfeil (deutsch)', 'spells', { aliases: ['Glimmerpfeil'] })];
    const { records } = o5Records('spells', [SPELL, CANTRIP]);
    const { entries } = bulkEntries(open5eFiles('spells', records));
    const sets = entriesToPages(entries, buildPasteContext(pages, counter(), 5));
    const choices = bulkDefaultChoices(entries, sets, pages);
    const s = bulkSummary(sets, choices, pages);
    expect([s.create, s.duplicates]).toEqual([1, 1]);
    const plan = planPasteImport(sets, choices, pages, 9);
    expect(plan.pages.map((p) => p.title)).toEqual(['Probefunke']);
  });

  it('folgt nur Adressen von api.open5e.com', () => {
    expect(o5SafeUrl('http://api.open5e.com/v2/spells/?page=2')).toBe('https://api.open5e.com/v2/spells/?page=2');
    expect(o5SafeUrl('https://example.invalid/x')).toBeNull();
    expect(o5SafeUrl(null)).toBeNull();
  });
});

describe('Abruf (ohne echtes Netz)', () => {
  const pageOf = (results: unknown[], next: string | null, count = 3) => ({ ok: true, status: 200, json: async () => ({ count, next, results }) });

  it('führt Seiten über next zusammen und wiederholt bei 429/5xx', async () => {
    const calls: string[] = [];
    let failed = 0;
    const f: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes('page=2') && failed < 2) {
        failed++;
        return { ok: false, status: failed === 1 ? 429 : 503, json: async () => ({}) };
      }
      if (url.includes('page=2')) return pageOf([{ n: 2 }], 'https://api.open5e.com/v2/spells/?page=3');
      if (url.includes('page=3')) return pageOf([{ n: 3 }], 'https://elsewhere.invalid/?page=4');
      return pageOf([{ n: 1 }], 'https://api.open5e.com/v2/spells/?page=2');
    };
    const all = await fetchAllRecords('spells', 'probe-buch', { fetch: f, waitMs: 1 });
    expect(all).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(calls.length).toBe(5);
    expect(calls.every((u) => u.startsWith('https://api.open5e.com/'))).toBe(true);
  });

  it('Bücher: über mehrere Seiten (next), nur zu api.open5e.com', async () => {
    const calls: string[] = [];
    const f: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes('page=2')) return pageOf([{ ...DOC, key: 'zweites-buch' }], 'https://elsewhere.invalid/v2/documents/?page=3');
      return pageOf([DOC, { nope: true }], 'https://api.open5e.com/v2/documents/?limit=200&page=2');
    };
    const docs = await fetchDocuments({ fetch: f });
    expect(docs.map((d) => d.key)).toEqual(['probe-buch', 'zweites-buch']);
    expect(calls).toHaveLength(2);
  });

  it('gibt nach drei Wiederholungen auf und lässt sich abbrechen', async () => {
    const down: FetchLike = async () => ({ ok: false, status: 500, json: async () => ({}) });
    await expect(fetchAllRecords('feats', 'x', { fetch: down, waitMs: 1 })).rejects.toThrow('500');
    const ctrl = new AbortController();
    const aborting: FetchLike = async (_u, init) => {
      if (init?.signal?.aborted) throw new Error('abgebrochen');
      return pageOf([], null, 0);
    };
    ctrl.abort();
    await expect(fetchAllRecords('feats', 'x', { fetch: aborting, signal: ctrl.signal })).rejects.toThrow('abgebrochen');
  });
});

import { describe, expect, it } from 'vitest';
import {
  activeScene, addDeskNote, defaultSideWidths, destinations, hitPoints, lifeOfPage, linkedPlaces, mergeLegacyDesk, nextScene, pinOfPlace, placeBrief, recentPlaces,
  removeDeskNote, scenesHere, setDeskScene, suggestionAt, toggleDeskNote, storedDeskView, toggleMember,
} from './desk';
import { newCharPage } from './charPage';
import { newPage } from './pages';
import { EMPTY_DESK, reviveDesk, reviveTable } from './table';
import { buildTree } from './tree';
import type { Page } from './types';
import type { PageMap } from './map';

const page = (id: string, over: Partial<Page> = {}): Page => ({ ...newPage({ id, title: id, parentId: null, order: 0, now: 1 }), ...over });
const mapWith = (pins: { id: string; pageId: string | null }[], links: [string, string][] = [], partyPinId: string | null = null): PageMap =>
  ({
    file: null,
    width: 100,
    height: 100,
    pins: pins.map((p) => ({ ...p, x: 1, y: 1, name: '', icon: '' })),
    shapes: [],
    labels: [],
    groups: [],
    links: links.map(([a, b], i) => ({ id: `l${i}`, a, b, note: '', points: [] })),
    scale: null,
    party: partyPinId ? { x: 1, y: 1 } : null,
    partyPinId,
  }) as unknown as PageMap;

describe('Aktive Szene', () => {
  it('wird gesetzt und gelöst – sonst ändert sich nichts', () => {
    const d = { ...EMPTY_DESK, party: ['held'] };
    const playing = setDeskScene(d, 'tor');
    expect(playing).toEqual({ party: ['held'], notes: [], scene: 'tor' });
    expect(setDeskScene(playing, 'tor')).toBe(playing);
    expect(setDeskScene(playing, null).scene).toBeNull();
  });

  it('zählt nicht, wenn die Seite im Papierkorb liegt, eine Vorlage ist oder fehlt', () => {
    const pages = new Map([page('tor', { story: true }), page('weg', { story: true, deletedAt: 5 }), page('muster', { isTemplate: true })].map((p) => [p.id, p]));
    const get = (id: string) => pages.get(id);
    expect(activeScene({ scene: 'tor' }, get)?.id).toBe('tor');
    expect(activeScene({ scene: 'weg' }, get)).toBeUndefined();
    expect(activeScene({ scene: 'muster' }, get)).toBeUndefined();
    expect(activeScene({ scene: 'nirgends' }, get)).toBeUndefined();
    expect(activeScene({ scene: null }, get)).toBeUndefined();
  });

  it('liest Gespeichertes; Unbrauchbares heißt: keine Szene', () => {
    expect(reviveDesk({ scene: 'tor' }).scene).toBe('tor');
    for (const scene of [undefined, null, '', 3, {}]) expect(reviveDesk({ scene }).scene).toBeNull();
    expect(mergeLegacyDesk({ ...EMPTY_DESK, scene: 'tor' }, { party: ['a'] }).scene).toBe('tor');
  });
});

describe('Tisch beim Öffnen', () => {
  it('liest die zuletzt gezeigte Ansicht aus 0.1.9', () => {
    expect(storedDeskView({ id: 'a', tab: 'k' })).toEqual({ id: 'a', tab: 'k' });
    expect(storedDeskView({ id: 'a' })).toEqual({ id: 'a', tab: null });
    expect(storedDeskView(null)).toBeNull();
    expect(storedDeskView({ id: 3 })).toBeNull();
  });

  it('lässt der Mitte in schmalen Fenstern mehr Platz', () => {
    expect(defaultSideWidths(1280)).toEqual({ left: 20, right: 20 });
    expect(defaultSideWidths(1440)).toEqual({ left: 22, right: 22 });
  });

  it('merkt die zuletzt besuchten Orte, ohne den jetzigen', () => {
    expect(recentPlaces(['b', 'c'], 'a', 'c')).toEqual(['a', 'b']);
    expect(recentPlaces([], null, 'a')).toEqual([]);
  });
});

describe('Szenen am Ort', () => {
  const hafen = page('hafen');
  const region = page('region', { tabs: [{ id: 'k', name: 'Karte', content: { type: 'doc' }, map: mapWith([{ id: 'p1', pageId: 'hafen' }]) }] });
  const s1 = page('s1', { story: true, order: 1, stage: { mapPageId: 'region', mapTabId: 'k', pinId: 'p1' }, playState: 'played' });
  const s2 = page('s2', { story: true, order: 2, stage: { mapPageId: 'region', mapTabId: 'k', pinId: 'p1' } });
  const s3 = page('s3', { story: true, order: 3 });
  const pages = [hafen, region, s1, s2, s3];
  const get = (id: string) => pages.find((p) => p.id === id);
  const world = { calendar: null, now: 0 };

  it('findet Szenen an einem Pin des Ortes und schlägt die erste ungespielte vor', () => {
    const here = scenesHere(hafen, pages, world, get);
    expect(here.map((p) => p.id)).toEqual(['s1', 's2']);
    expect(suggestionAt(hafen, here)?.id).toBe('s2');
    expect(suggestionAt(hafen, [s1])?.id).toBe('hafen');
  });

  it('kennt die nächste Szene unter derselben Elternseite', () => {
    expect(nextScene(s1, pages)?.id).toBe('s2');
    expect(nextScene(s3, pages)).toBeUndefined();
    expect(nextScene(hafen, pages)).toBeUndefined();
  });
});

describe('Ort wechseln', () => {
  const region = page('region', {
    tabs: [{ id: 'k', name: 'Karte', content: { type: 'doc' }, map: mapWith([{ id: 'p1', pageId: 'hafen' }, { id: 'p2', pageId: 'turm' }, { id: 'p3', pageId: 'wirtin' }], [['p1', 'p2'], ['p1', 'p3']], 'p2') }],
  });
  const hafen = page('hafen', { parentId: 'region' });
  const turm = page('turm', { parentId: 'region' });
  const wirtin = page('wirtin', { parentId: 'region', presence: { mode: 'stationary' } });
  const szene = page('szene', { story: true });
  const pages = [region, hafen, turm, wirtin, szene];
  const tree = buildTree(pages);
  const get = (id: string) => pages.find((p) => p.id === id);

  it('findet den Pin, auf den die Gruppenmarke beim Ortswechsel gehört', () => {
    expect(pinOfPlace(tree, 'hafen')).toMatchObject({ pageId: 'region', tabId: 'k', pinId: 'p1' });
    expect(pinOfPlace(tree, 'region')).toBeNull();
  });

  it('bietet über Verbindungen erreichbare Orte an, aber keine Personen und keine Szenen', () => {
    const linked = linkedPlaces(tree, 'hafen', get);
    expect(linked.map((p) => p.id)).toEqual(['turm', 'wirtin']);
    const list = destinations({ place: hafen, linked, recent: [szene, wirtin, hafen], present: [], pages, get });
    expect(list.map((p) => p.id)).toEqual(['turm', 'region']);
  });
});

describe('Gruppe und „Im Blick“ in der Kampagne', () => {
  it('schaltet Figuren um und pflegt die Liste', () => {
    let d = toggleMember(EMPTY_DESK, 'a');
    d = toggleMember(d, 'b');
    d = toggleMember(d, 'a');
    expect(d.party).toEqual(['b']);
    d = addDeskNote(d, '  Fackel  ');
    d = addDeskNote(d, ' ');
    d = toggleDeskNote(d, 0);
    expect(d.notes).toEqual([{ text: 'Fackel', done: true }]);
    expect(removeDeskNote(d, 0).notes).toEqual([]);
  });

  it('wird mit dem Tisch gespeichert und wieder gelesen; Beschädigtes fällt weg', () => {
    expect(reviveTable({}).desk).toEqual(EMPTY_DESK);
    expect(reviveDesk({ party: ['a', 'a', 3, ''], notes: [{ text: 'x', done: true }, { text: '' }, 'kaputt'] })).toEqual({ party: ['a'], notes: [{ text: 'x', done: true }], scene: null });
  });

  it('übernimmt einmal, was 0.1.9 nur auf dem Rechner hielt – ohne Doppeltes', () => {
    const legacy = { party: ['a', 'b'], tasks: [{ text: 'Fackel', done: false }, { text: 'Tor', done: true }], steps: {} };
    const once = mergeLegacyDesk({ party: ['b'], notes: [{ text: 'Fackel', done: true }], scene: null }, legacy);
    expect(once).toEqual({ party: ['b', 'a'], notes: [{ text: 'Fackel', done: true }, { text: 'Tor', done: true }], scene: null });
    expect(mergeLegacyDesk(once, legacy)).toEqual(once);
    expect(mergeLegacyDesk(EMPTY_DESK, 'kaputt')).toBe(EMPTY_DESK);
  });
});

describe('Kleinigkeiten', () => {
  it('findet die Lebenspunkte über den Namen des Meters', () => {
    const p = page('held', { blocks: [{ id: 'm', kind: 'meter', style: 'bar', label: ' TP ', value: 3, max: 9 }] });
    expect(hitPoints(p)?.id).toBe('m');
    expect(hitPoints(page('x'))).toBeUndefined();
  });

  it('nimmt die Lebenspunkte vom Meter der Seitenleiste, sonst vom Werte-Block', () => {
    const stats = { title: '', def: null, fields: [{ id: 'tp', name: 'TP', type: 'pool' as const }], values: { tp: { cur: 4, max: 11 } } };
    const content = { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { id: 'w', kind: 'stats', stats } } }] };
    const both = page('held', { content, blocks: [{ id: 'm', kind: 'meter', style: 'bar', label: 'HP', value: 3, max: 9 }] });
    expect(lifeOfPage(both, [])).toEqual({ name: 'HP', cur: 3, max: 9, write: { kind: 'meter', blockId: 'm' } });
    const onlyStats = page('wesen', { content });
    expect(lifeOfPage(onlyStats, [])).toEqual({ name: 'TP', cur: 4, max: 11, write: { kind: 'stats', blockId: 'w', fieldId: 'tp', pool: true } });
    // Gebunden: die Felder kommen aus dem Feldsatz.
    const bound = { title: '', def: { page: 'r', key: 'k' }, fields: [], values: { x: { cur: 2, max: 5 } } };
    const set = { ref: { page: 'r', key: 'k' }, title: '', pageTitle: 'Regeln', inRules: true, fields: [{ id: 'x', name: 'Leben', type: 'pool' as const }] };
    const p = page('w2', { content: { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { id: 'b', kind: 'stats', stats: bound } } }] } });
    expect(lifeOfPage(p, [set])).toMatchObject({ name: 'Leben', cur: 2 });
    expect(lifeOfPage(p, [])).toBeNull();
    expect(lifeOfPage(undefined, [])).toBeNull();
  });

  it('findet die TP einer Spielerfigur aus der Spieler-App (Seite pc-<id>, ohne eigenen Code)', () => {
    const set = {
      ref: { page: 'regeln', key: 'srd521-fs-character' },
      title: 'Spielerfigur (5E)',
      pageTitle: 'Regeln',
      inRules: true,
      fields: [{ id: 'srd521-f-hp', name: 'TP', type: 'pool' as const }],
    };
    const pc = newCharPage({
      doc: { id: 'figur1', owner: 'spieler1', rev: 1, e: { 'v/srd521-f-hp': { v: { cur: 5, max: 11 }, s: { at: 1, n: 0, by: 'g1' } } } },
      ownerName: 'Spielerin',
      sets: [set],
      order: 0,
      now: 1,
    });
    expect(lifeOfPage(pc, [set])).toEqual({ name: 'TP', cur: 5, max: 11, write: { kind: 'stats', blockId: 'pc-figur1-stats', fieldId: 'srd521-f-hp', pool: true } });
  });

  it('kürzt den Text zum Ort', () => {
    const p = page('ort', { content: { type: 'doc', content: [{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'Wort '.repeat(80) }] }] } });
    const brief = placeBrief(p, 50);
    expect(brief.length).toBeLessThanOrEqual(52);
    expect(brief.endsWith('…')).toBe(true);
    expect(placeBrief({ ...p, summary: 'Kurz.' })).toBe('Kurz.');
  });
});

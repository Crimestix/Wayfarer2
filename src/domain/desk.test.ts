import { describe, expect, it } from 'vitest';
import {
  addDeskNote, destinations, followsPlace, hitPoints, linkedPlaces, mergeLegacyDesk, nextScene, pinOfPlace, placeBrief, pushHistory, recentPlaces,
  removeDeskNote, scenesHere, suggestionAt, toggleDeskNote, toggleMember,
} from './desk';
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

describe('Ortswechsel am Tisch', () => {
  it('folgt nur, wenn die Mitte dem alten Ort folgte', () => {
    const base = { pinned: false, oldPlaceId: 'alt', oldSuggestionId: 'szene' };
    expect(followsPlace({ ...base, view: null })).toBe(true);
    expect(followsPlace({ ...base, view: { id: 'alt', tab: null } })).toBe(true);
    expect(followsPlace({ ...base, view: { id: 'szene', tab: null } })).toBe(true);
    // Die Karte des alten Ortes, eine Person, eine festgehaltene Ansicht: bleiben stehen.
    expect(followsPlace({ ...base, view: { id: 'alt', tab: 'karte' } })).toBe(false);
    expect(followsPlace({ ...base, view: { id: 'wirtin', tab: null } })).toBe(false);
    expect(followsPlace({ ...base, pinned: true, view: { id: 'alt', tab: null } })).toBe(false);
  });

  it('merkt sich Schritte für „Zurück“, ohne Doppeltes', () => {
    const a = { id: 'a', tab: null };
    const b = { id: 'b', tab: null };
    expect(pushHistory([], a, b)).toEqual([a]);
    expect(pushHistory([a], b, b)).toEqual([a]);
    expect(pushHistory([], null, b)).toEqual([]);
    expect(pushHistory(Array.from({ length: 30 }, (_, i) => ({ id: String(i), tab: null })), a, b)).toHaveLength(30);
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
    expect(reviveDesk({ party: ['a', 'a', 3, ''], notes: [{ text: 'x', done: true }, { text: '' }, 'kaputt'] })).toEqual({ party: ['a'], notes: [{ text: 'x', done: true }] });
  });

  it('übernimmt einmal, was 0.1.9 nur auf dem Rechner hielt – ohne Doppeltes', () => {
    const legacy = { party: ['a', 'b'], tasks: [{ text: 'Fackel', done: false }, { text: 'Tor', done: true }], steps: {} };
    const once = mergeLegacyDesk({ party: ['b'], notes: [{ text: 'Fackel', done: true }] }, legacy);
    expect(once).toEqual({ party: ['b', 'a'], notes: [{ text: 'Fackel', done: true }, { text: 'Tor', done: true }] });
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

  it('kürzt den Text zum Ort', () => {
    const p = page('ort', { content: { type: 'doc', content: [{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'Wort '.repeat(80) }] }] } });
    const brief = placeBrief(p, 50);
    expect(brief.length).toBeLessThanOrEqual(52);
    expect(brief.endsWith('…')).toBe(true);
    expect(placeBrief({ ...p, summary: 'Kurz.' })).toBe('Kurz.');
  });
});

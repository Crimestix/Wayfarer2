import { describe, expect, it } from 'vitest';
import { newCalendar } from './calendar';
import { addPin, EMPTY_MAP, newPin, type PageMap } from './map';
import { objectMenu } from './mapMenu';
import { newPage } from './pages';
import { pinLooks } from './pinLook';
import {
  pinNameWithScenes, pinsWithWaitingScenes, sceneWaits, scenesForPin, stageCandidates, stageHint, stageMoveText, stageUndoSkipped,
  waitingSceneCounts,
} from './scenes';
import type { Page, PinRef } from './types';
import { sameWait } from './waits';

const cal = newCalendar();
const noon = { calendar: cal, now: 12 * 60 };
const night = { calendar: cal, now: 23 * 60 };
const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), ...extra });
const mapOf = (...pinIds: string[]): PageMap =>
  pinIds.reduce((m, id) => addPin(m, newPin({ id, x: 1, y: 1, pageId: null, name: id })), { ...EMPTY_MAP, file: 'k.png', width: 10, height: 10 } as PageMap);
const town = (): Page => {
  const p = page('Nebelfurt');
  return { ...p, tabs: [...p.tabs, { id: 'karte', name: 'Karte', content: p.content, map: mapOf('Brunnen', 'Turm') }] };
};
const at = (pinId: string): PinRef => ({ mapPageId: 'Nebelfurt', mapTabId: 'karte', pinId });
const scene = (id: string, extra: Partial<Page> = {}) => page(id, { story: true, storyKind: 'scene', stage: at('Brunnen'), ...extra });
const lookup = (pages: Page[]) => (id: string) => pages.find((p) => p.id === id);

describe('Szenen an einem Pin', () => {
  const pages = [
    town(),
    scene('Gespielt', { playState: 'played' }),
    scene('Mitternacht', { window: { days: [], from: '22:00', to: '02:00' } }),
    scene('Ankunft'),
    scene('Weg', { deletedAt: 4 }),
    scene('Turmszene', { stage: at('Turm'), playState: 'skipped' }),
  ];

  it('zeigt wartende zuerst, gespielte bleiben stehen; mit Zeit als Text', () => {
    const prep = scenesForPin(at('Brunnen'), pages, noon, false);
    expect(prep.map((s) => s.page.id)).toEqual(['Mitternacht', 'Ankunft', 'Gespielt']);
    expect(prep[0]?.timeText).toBe('jeden Tag 22:00–02:00');
    expect(prep[1]?.timeText).toBeNull();
    // Am Tisch zählt mittags nur, was jetzt dran ist.
    const table = scenesForPin(at('Brunnen'), pages, noon, true);
    expect(table.filter((s) => s.waiting).map((s) => s.page.id)).toEqual(['Ankunft']);
    expect(table.map((s) => s.page.id)).toEqual(['Ankunft', 'Mitternacht', 'Gespielt']);
  });

  it('Zeichen am Pin: beim Vorbereiten jede ungespielte, am Tisch nur, wenn die Zeit gilt; nur gespielte nie', () => {
    expect(sceneWaits({ playState: null, window: { days: [], from: '22:00', to: '02:00' } }, noon, true)).toBe(false);
    expect(sceneWaits({ playState: null, window: { days: [], from: '22:00', to: '02:00' } }, night, true)).toBe(true);
    expect(sceneWaits({ playState: 'played', window: null }, noon, false)).toBe(false);
    const only = [town(), scene('Mitternacht', { window: { days: [], from: '22:00', to: '02:00' } }), scene('Alt', { stage: at('Turm'), playState: 'played' })];
    expect([...pinsWithWaitingScenes(at('x'), only, noon, false)]).toEqual(['Brunnen']);
    expect([...pinsWithWaitingScenes(at('x'), only, noon, true)]).toEqual([]);
    expect([...pinsWithWaitingScenes(at('x'), only, night, true)]).toEqual(['Brunnen']);
    // Eine Weltseite mit Ort zählt nicht, eine andere Karte auch nicht.
    expect([...pinsWithWaitingScenes(at('x'), [page('Welt', { stage: at('Turm') })], noon, false)]).toEqual([]);
    expect([...pinsWithWaitingScenes({ mapPageId: 'Nebelfurt', mapTabId: 'andere' }, only, noon, false)]).toEqual([]);
  });

  it('gibt das Zeichen im Aussehen der Pins weiter – nur mit Angabe der Karte', () => {
    const t = town();
    const m = t.tabs.find((x) => x.id === 'karte')?.map as PageMap;
    const looks = pinLooks(m, pages, [], noon, { atTable: false, place: at('x') });
    expect(looks.get('Brunnen')?.scene).toBe(true);
    expect(looks.get('Turm')?.scene).toBe(false);
    expect(pinLooks(m, pages, [], noon, { atTable: false }).get('Brunnen')?.scene).toBe(false);
  });
});

describe('Szene hier spielen lassen', () => {
  const pages = [
    town(),
    page('Akt Eins', { story: true, storyKind: 'act' }),
    scene('Zollhaus', { stage: null, playState: 'played' }),
    scene('Brücke', { stage: null, aliases: ['Übergang'] }),
    page('Kapitel ohne Ort', { story: true }),
    page('Weltseite Brücke'),
    scene('Gelöscht', { deletedAt: 3 }),
  ];

  it('bietet alle Seiten der Geschichte an: Szenen zuerst, ungespielte vor gespielten', () => {
    expect(stageCandidates(pages, '').map((p) => p.id)).toEqual(['Brücke', 'Zollhaus', 'Akt Eins', 'Kapitel ohne Ort']);
    expect(stageCandidates(pages, 'über').map((p) => p.id)).toEqual(['Brücke']);
    expect(stageCandidates(pages, '', 2)).toHaveLength(2);
  });

  it('sagt, wo eine Seite bisher spielte', () => {
    const get = lookup(pages);
    expect(stageMoveText({ title: 'Brücke', stage: null }, at('Brunnen'), get)).toBe('„Brücke“ wartet jetzt hier.');
    expect(stageMoveText({ title: 'Brücke', stage: at('Brunnen') }, at('Brunnen'), get)).toBeNull();
    expect(stageMoveText({ title: 'Brücke', stage: at('Turm') }, at('Brunnen'), get)).toBe('„Brücke“ wartete bisher bei Turm (Nebelfurt) – jetzt hier.');
    expect(stageMoveText({ title: 'Brücke', stage: at('fehlt') }, at('Brunnen'), get)).toBe('„Brücke“ wartet jetzt hier.');
    expect(stageHint({ stage: at('Brunnen') }, at('Brunnen'), get)).toBe('wartet hier');
    expect(stageHint({ stage: at('Turm') }, at('Brunnen'), get)).toBe('wartet bei Turm (Nebelfurt)');
    expect(stageHint({ stage: null }, at('Brunnen'), get)).toBeNull();
  });

  it('Rechtsklick auf einen Pin: Szenen hier (wenn es welche gibt), anlegen und hier spielen lassen', () => {
    const single = { type: 'pin' as const, hasPage: false, placeWithMap: false, canTravelHere: false, canStandHere: true, canStage: true, pathToLink: false };
    const base = { atTable: false, pins: 1, shapes: 0, labels: 0, anyLinked: false };
    const story = (s: ReturnType<typeof objectMenu>) => s.find((x) => x.heading === 'Geschichte')?.items;
    expect(story(objectMenu({ ...base, single }))).toEqual(['sceneHere', 'stageHere']);
    expect(story(objectMenu({ ...base, single: { ...single, scenesHere: 2 } }))).toEqual(['scenesHere', 'sceneHere', 'stageHere']);
    expect(story(objectMenu({ ...base, single: { ...single, canStage: false } }))).toBeUndefined();
  });
});

const samePlace = (a: PinRef | null, b: PinRef | null) => sameWait(a && { kind: 'pin', pin: a }, b && { kind: 'pin', pin: b });

describe('Zurücknehmen beim Ort', () => {
  it('legt nur zurück, solange die Seite noch dort liegt, wo die Änderung sie hingelegt hat', () => {
    // „Hier spielen lassen“ an Brunnen, danach über „Ort“ an Turm gelegt: Zurücknehmen tut nichts.
    expect(samePlace(at('Brunnen'), at('Brunnen'))).toBe(true);
    expect(samePlace(at('Turm'), at('Brunnen'))).toBe(false);
    expect(samePlace(null, at('Brunnen'))).toBe(false);
    // „Lösen“, danach neu gelegt: Zurücknehmen tut nichts; noch ohne Ort: es legt zurück.
    expect(samePlace(null, null)).toBe(true);
    expect(samePlace(at('Turm'), null)).toBe(false);
    // Gleicher Pin-Name auf einer anderen Karte ist ein anderer Ort.
    expect(samePlace({ ...at('Brunnen'), mapTabId: 'andere' }, at('Brunnen'))).toBe(false);
  });

  it('sagt dann, dass nichts zurückgenommen ist', () => {
    expect(stageUndoSkipped({ title: 'Ankunft' })).toBe('„Ankunft“ wartet inzwischen woanders – nichts zurückgenommen.');
  });
});

describe('Hinweis am Pin', () => {
  const pages = [
    town(),
    scene('Ankunft'),
    scene('Abschied'),
    scene('Gespielt', { playState: 'played' }),
    page('Kapitel', { story: true, storyKind: 'chapter', stage: at('Turm') }),
  ];

  it('zählt wartende Seiten der Geschichte je Pin (gespielte nicht)', () => {
    const counts = waitingSceneCounts(at('x'), pages, noon, false);
    expect(counts.get('Brunnen')).toBe(2);
    expect(counts.get('Turm')).toBe(1);
    expect(counts.has('Sonst')).toBe(false);
    const t = town();
    const m = t.tabs.find((x) => x.id === 'karte')?.map as PageMap;
    expect(pinLooks(m, pages, [], noon, { atTable: false, place: at('x') }).get('Brunnen')?.scenes).toBe(2);
  });

  it('nennt die Zahl im Namensschild, ohne Namen nur den Hinweis', () => {
    expect(pinNameWithScenes('Brunnen', 0)).toBe('Brunnen');
    expect(pinNameWithScenes('Brunnen', 2)).toBe('Brunnen · 2 Szenen warten');
    expect(pinNameWithScenes('', 1)).toBe('1 Szene wartet');
  });
});

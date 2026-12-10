import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { EMPTY_LOG } from './sessionLog';
import { linesOfPage } from './sessionLog';
import { isStoryPage, logPlayed, logPlayStateChange, PLAY_STATES, playStateLabel, setBranching, setPlayState, storyOutline, summarize, summaryText } from './story';
import { buildTree } from './tree';
import type { Page, PlayState } from './types';

// Erfundene Geschichte: Die Glocke > (Ankunft, Der Turm > (Treppe), Flucht)
function story(): Page[] {
  const s = (id: string, parentId: string | null, order: number, state: PlayState | null = null): Page => ({
    ...newPage({ id, parentId, order, now: 1, title: id, story: true }),
    playState: state,
  });
  return [
    s('glocke', null, 0),
    s('ankunft', 'glocke', 0, 'played'),
    s('turm', 'glocke', 1, 'skipped'),
    s('treppe', 'turm', 0),
    s('flucht', 'glocke', 2),
    newPage({ id: 'dorf', parentId: null, order: 0, now: 1, title: 'Dorf' }),
  ];
}

describe('Geschichte', () => {
  it('kennt vier Spielstände mit deutschen Namen', () => {
    expect(PLAY_STATES.map((s) => s.label)).toEqual(['Noch nicht gespielt', 'Gespielt', 'Übersprungen', 'Anders gekommen']);
    expect(playStateLabel(null)).toBe('Noch nicht gespielt');
    expect(playStateLabel('other')).toBe('Anders gekommen');
  });

  it('erkennt Seiten der Geschichte; Vorlagen sind nie Geschichte', () => {
    expect(isStoryPage(newPage({ id: 'a', parentId: null, order: 0, now: 1, story: true }))).toBe(true);
    expect(isStoryPage(newPage({ id: 'b', parentId: null, order: 0, now: 1 }))).toBe(false);
    expect(isStoryPage(newPage({ id: 'c', parentId: null, order: 0, now: 1, story: true, isTemplate: true }))).toBe(false);
  });

  it('setzt Spielstand und Wahl der Unterseiten, ohne sonst etwas zu ändern', () => {
    const p = story()[0] as Page;
    const played = setPlayState(p, 'played', 5);
    expect(played.playState).toBe('played');
    expect(played.updatedAt).toBe(5);
    expect(played.content).toBe(p.content);
    expect(setPlayState(played, 'played', 9)).toBe(played);
    expect(setPlayState(played, null, 6).playState).toBeNull();
    expect(setBranching(p, true, 7).branching).toBe(true);
    expect(setBranching(p, false, 7)).toBe(p);
  });

  it('zeigt als Inhalt die direkten Unterseiten mit Spielstand und Zählung', () => {
    const tree = buildTree(story());
    const o = storyOutline(tree, 'glocke');
    expect(o.items.map((i) => [i.page.id, i.state, i.childCount])).toEqual([
      ['ankunft', 'played', 0],
      ['turm', 'skipped', 1],
      ['flucht', null, 0],
    ]);
    expect(o.summary).toEqual({ total: 3, played: 1, skipped: 1, other: 0, open: 1 });
    expect(o.branching).toBe(false);
    expect(storyOutline(tree, 'fehlt').items).toEqual([]);
  });

  it('schreibt die Zählung in schlichten Worten, ohne Teile mit null', () => {
    expect(summaryText(summarize(['played', 'played', 'played', 'skipped', null, null, null]))).toBe('3 gespielt · 1 übersprungen · 3 offen');
    expect(summaryText(summarize(['other']))).toBe('1 anders gekommen');
    expect(summaryText(summarize([]))).toBe('');
  });

  it('vermerkt „Gespielt“ in der Mitschrift nur während einer Session', () => {
    const page = { id: 'turm', title: 'Der Turm' };
    const stamp = { id: 'z1', time: 100, at: 1 };
    expect(logPlayed(EMPTY_LOG, stamp, page)).toBe(EMPTY_LOG);
    const running = { ...EMPTY_LOG, sessions: [{ id: 's1', number: 1, title: '', realDate: '', startAt: 0, endAt: null }], runningId: 's1' };
    const log = logPlayed(running, stamp, page);
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]?.text).toBe('Gespielt: Der Turm');
    expect(log.entries[0]?.sessionId).toBe('s1');
    expect(linesOfPage(log, 'turm').map((e) => e.id)).toEqual(['z1']);
    expect(logPlayed(running, stamp, { id: 'x', title: ' ' }).entries[0]?.text).toBe('Gespielt: Ohne Titel');
  });

  it('die Mitschrift folgt dem Spielstand: Zurücksetzen nimmt die Zeile wieder, nichts doppelt', () => {
    const page = { id: 'turm', title: 'Der Turm' };
    const running = { ...EMPTY_LOG, sessions: [{ id: 's1', number: 1, title: '', realDate: '', startAt: 0, endAt: null }], runningId: 's1' };
    expect(logPlayStateChange(EMPTY_LOG, { id: 'a', time: 0, at: 0 }, page, null, 'played').log).toBe(EMPTY_LOG);
    const played = logPlayStateChange(running, { id: 'z1', time: 1, at: 1 }, page, null, 'played');
    expect(played.added).toBe(true);
    const back = logPlayStateChange(played.log, { id: 'z2', time: 2, at: 2 }, page, 'played', null);
    expect(back.log.entries).toHaveLength(0);
    expect(back.removed?.entry.id).toBe('z1');
    const again = logPlayStateChange(back.log, { id: 'z3', time: 3, at: 3 }, page, null, 'played');
    expect(again.log.entries.map((e) => e.text)).toEqual(['Gespielt: Der Turm']);
    // Übersprungen → Gespielt bei schon vorhandener Zeile: keine zweite.
    expect(logPlayStateChange(again.log, { id: 'z4', time: 4, at: 4 }, page, 'skipped', 'played').log).toBe(again.log);
    // Umgeschriebene Zeile bleibt.
    const edited = { ...again.log, entries: again.log.entries.map((e) => ({ ...e, edited: true })) };
    expect(logPlayStateChange(edited, { id: 'z5', time: 5, at: 5 }, page, 'played', 'skipped').log).toBe(edited);
  });
});

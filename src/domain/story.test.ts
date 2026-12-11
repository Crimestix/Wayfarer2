import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { EMPTY_LOG } from './sessionLog';
import { linesOfPage } from './sessionLog';
import { createQuestion, DEFAULT_KIND_NAMES, EMPTY_STORY, reviveStory, setAnswer } from './questions';
import {
  isStoryPage, kindName, logPlayed, logPlayStateChange, openQuestionsOf, participants, PLAY_STATES, playStateLabel, setBranching, setKindName, setPlayState,
  setStoryKind, setSummary, storyIcon, storyKindOf, storyOutline, suggestedChildKind, summarize, summaryPlaceholder, summaryText,
  firstChildKind, oneLineSummary, outlineIds, progressText, sceneTargetFor, storyProgress, storyTree,
} from './story';
import { buildTree, inSection } from './tree';
import type { DocNode, Page, PlayState } from './types';
import { revivePage } from '../storage/store';
import { searchPages } from './search';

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

  it('kennt Akt, Kapitel und Szene; eigene Namen gelten, leere fallen auf die Vorgabe zurück', () => {
    expect(kindName(DEFAULT_KIND_NAMES, 'act')).toBe('Akt');
    expect(kindName(DEFAULT_KIND_NAMES, 'chapter')).toBe('Kapitel');
    expect(kindName(DEFAULT_KIND_NAMES, 'scene')).toBe('Szene');
    const renamed = setKindName(EMPTY_STORY, 'act', 'Teil');
    expect(kindName(renamed.kindNames, 'act')).toBe('Teil');
    expect(setKindName(renamed, 'act', 'Teil')).toBe(renamed);
    expect(kindName(setKindName(renamed, 'scene', '   ').kindNames, 'scene')).toBe('Szene');
    // Fragen bleiben beim Umbenennen unberührt, Namen beim Anlegen einer Frage.
    const withQ = createQuestion(renamed, 'q', 'Läutet die Glocke?', 1);
    expect(withQ.kindNames.act).toBe('Teil');
  });

  it('liest Namen der Arten nachsichtig; ohne Angaben bleibt die Vorgabe', () => {
    expect(reviveStory({ questions: [] })).toBe(EMPTY_STORY);
    expect(reviveStory({ questions: [], kindNames: { act: 'Teil', chapter: 3 } }).kindNames).toEqual({ act: 'Teil', chapter: 'Kapitel', scene: 'Szene' });
    expect(reviveStory({ questions: [], kindNames: 'kaputt' })).toBe(EMPTY_STORY);
    const s = setKindName(EMPTY_STORY, 'scene', 'Auftritt');
    expect(reviveStory(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('Art und Kurzfassung setzen; Gleiches gibt dieselbe Seite zurück', () => {
    const p = story()[0] as Page;
    expect(p.storyKind).toBeNull();
    expect(p.summary).toBe('');
    const act = setStoryKind(p, 'act', 5);
    expect(act.storyKind).toBe('act');
    expect(act.updatedAt).toBe(5);
    expect(setStoryKind(act, 'act', 6)).toBe(act);
    expect(setStoryKind(act, null, 6).storyKind).toBeNull();
    const sum = setSummary(p, 'Die Gruppe erreicht das Dorf.', 7);
    expect(sum.summary).toBe('Die Gruppe erreicht das Dorf.');
    expect(sum.content).toBe(p.content);
    expect(setSummary(sum, 'Die Gruppe erreicht das Dorf.', 8)).toBe(sum);
  });

  it('die Art gilt nur in der Geschichte; außerhalb ruht sie', () => {
    const p = setStoryKind(story()[0] as Page, 'scene', 2);
    expect(storyKindOf(p)).toBe('scene');
    expect(storyKindOf(inSection(p, 'world'))).toBeNull();
    expect(inSection(p, 'world').storyKind).toBe('scene');
    expect(storyKindOf(inSection(inSection(p, 'world'), 'story'))).toBe('scene');
  });

  it('bietet unter einer Seite die passenden Arten an, die natürlichste zuerst', () => {
    expect(suggestedChildKind(null)).toEqual(['act', 'chapter', 'scene']);
    expect(suggestedChildKind('act')).toEqual(['chapter', 'scene']);
    expect(suggestedChildKind('chapter')).toEqual(['scene']);
    expect(suggestedChildKind('scene')).toEqual(['scene']);
  });

  it('zeigt das Symbol der Art, solange kein eigenes Symbol gewählt ist', () => {
    const p = story()[0] as Page;
    expect(storyIcon(p)).toBe('file');
    expect(storyIcon(setStoryKind(p, 'act', 1))).toBe('book-open');
    expect(storyIcon(setStoryKind(p, 'chapter', 1))).toBe('bookmark');
    expect(storyIcon(setStoryKind(p, 'scene', 1))).toBe('clapperboard');
    expect(storyIcon({ ...setStoryKind(p, 'scene', 1), icon: 'castle' })).toBe('castle');
    expect(storyIcon(inSection(setStoryKind(p, 'scene', 1), 'world'))).toBe('file');
  });

  it('Platzhalter der Kurzfassung nennt die Art', () => {
    expect(summaryPlaceholder(DEFAULT_KIND_NAMES, 'scene')).toBe('Szene: worum geht es? (ein, zwei Sätze)');
    expect(summaryPlaceholder(DEFAULT_KIND_NAMES, 'act')).toBe('Akt: worum geht es? (ein, zwei Sätze)');
    expect(summaryPlaceholder(DEFAULT_KIND_NAMES, null)).toBe('Worum geht es? (ein, zwei Sätze)');
    // Ohne Artikel: jeder selbst gewählte Name passt.
    expect(summaryPlaceholder({ ...DEFAULT_KIND_NAMES, chapter: 'Episode', scene: 'Auftritt' }, 'chapter')).toBe('Episode: worum geht es? (ein, zwei Sätze)');
    expect(summaryPlaceholder({ ...DEFAULT_KIND_NAMES, scene: 'Auftritt' }, 'scene')).toBe('Auftritt: worum geht es? (ein, zwei Sätze)');
  });

  it('bietet beim Anlegen zuerst die Art der letzten Unterseite an, sonst den Vorschlag', () => {
    expect(firstChildKind(null, [])).toBe('act');
    expect(firstChildKind('act', [])).toBe('chapter');
    expect(firstChildKind('chapter', [])).toBe('scene');
    // Ältere Seite ohne Art mit Unterseiten ohne Art: wieder eine Seite ohne Art, kein Akt.
    expect(firstChildKind(null, [null, null])).toBeNull();
    // „Kapitel 3“ ohne Art mit Szenen darunter: Szene.
    expect(firstChildKind(null, [null, 'scene'])).toBe('scene');
    expect(firstChildKind('act', ['scene'])).toBe('scene');
  });

  it('eine Kurzfassung ist eine Zeile – beim Tippen wie beim Anlegen', () => {
    expect(oneLineSummary('Zwei Zeilen\nam Ufer')).toBe('Zwei Zeilen am Ufer');
    expect(oneLineSummary('eins  \r\n  zwei\ndrei')).toBe('eins zwei drei');
    expect(oneLineSummary('schon eine Zeile')).toBe('schon eine Zeile');
  });

  it('Inhalt nennt auch die Art der Unterseiten', () => {
    const pages = story().map((p) => (p.id === 'turm' ? setStoryKind(p, 'scene', 2) : p));
    expect(storyOutline(buildTree(pages), 'glocke').items.map((i) => i.kind)).toEqual([null, 'scene', null]);
  });

  it('Beteiligte: mit „@“ genannte Seiten der Welt in Reihenfolge der ersten Nennung, Verweise auf die Geschichte getrennt', () => {
    const link = (id: string): DocNode => ({ type: 'pageLink', attrs: { id, label: id } });
    const para = (...nodes: DocNode[]): DocNode => ({ type: 'paragraph', content: nodes });
    const pages = story();
    const wirt = newPage({ id: 'wirt', parentId: null, order: 1, now: 1, title: 'Wirt' });
    const weg = { ...newPage({ id: 'weg', parentId: null, order: 2, now: 1, title: 'Alter Weg' }), deletedAt: 3 };
    const ort = newPage({ id: 'ort', parentId: null, order: 0, now: 1, title: 'Ort', isTemplate: true });
    const scene: Page = {
      ...(pages[1] as Page),
      content: { type: 'doc', content: [para(link('wirt'), link('dorf'), link('ankunft')), para(link('turm'), link('weg'), link('ort'), link('fehlt'))] },
      tabs: [{ id: 't', name: 'Notizen', content: { type: 'doc', content: [para(link('dorf'), link('wirt'))] } }],
    };
    const all = new Map([...pages, wirt, weg, ort, scene].map((p) => [p.id, p]));
    const got = participants(scene, (id) => all.get(id));
    expect(got.world.map((p) => p.id)).toEqual(['wirt', 'dorf']);
    expect(got.story.map((p) => p.id)).toEqual(['turm']);
    expect(participants(pages[0] as Page, (id) => all.get(id))).toEqual({ world: [], story: [] });
  });

  it('offene Fragen einer Seite: nur offene, jede einmal, in der Reihenfolge im Text', () => {
    let st = createQuestion(EMPTY_STORY, 'glocke', 'Läutet die Glocke?', 1);
    st = createQuestion(st, 'turm', 'Stürzt der Turm?', 1);
    st = createQuestion(st, 'mira', 'Verrät Mira die Gruppe?', 1);
    st = setAnswer(st, 'mira', 'yes', 2);
    const q = (id: string): DocNode => ({ type: 'question', attrs: { questionId: id } });
    const p: Page = {
      ...(story()[0] as Page),
      content: { type: 'doc', content: [q('turm'), q('mira'), q('weg')] },
      tabs: [{ id: 't', name: 'Mehr', content: { type: 'doc', content: [q('glocke'), q('turm')] } }],
    };
    expect(openQuestionsOf(p, st).map((x) => x.id)).toEqual(['turm', 'glocke']);
  });

  it('alte Seiten ohne Art und Kurzfassung lesen sich ohne Fehler', () => {
    const old = revivePage({ id: 'a', title: 'Alt', story: true });
    expect(old?.storyKind).toBeNull();
    expect(old?.summary).toBe('');
    expect(revivePage({ id: 'b', storyKind: 'epos', summary: 5 })).toMatchObject({ storyKind: null, summary: '' });
    expect(revivePage({ id: 'c', story: true, storyKind: 'chapter', summary: 'Kurz.' })).toMatchObject({ storyKind: 'chapter', summary: 'Kurz.' });
  });

  it('die Suche findet auch die Kurzfassung', () => {
    const p = setSummary(story()[2] as Page, 'Die Gruppe steigt nachts in den Glockenstuhl.', 2);
    const hits = searchPages([p, ...story().slice(3)], 'glockenstuhl');
    expect(hits.map((h) => h.page.id)).toEqual(['turm']);
    expect(hits[0]?.snippet).toContain('Glockenstuhl');
  });

  it('Gliederung: die ganze Geschichte von oben nach unten, mit Stand der untersten Seiten', () => {
    const pages = [
      ...story(),
      { ...newPage({ id: 'nacht', parentId: null, order: 1, now: 1, title: 'Die Nacht', story: true }), storyKind: 'act' as const },
      { ...newPage({ id: 'weg', parentId: 'treppe', order: 0, now: 1, title: 'Weg', story: true }), deletedAt: 3 },
    ];
    const nodes = storyTree(buildTree(pages));
    expect(nodes.map((n) => n.page.id)).toEqual(['glocke', 'nacht']);
    expect(outlineIds(nodes)).toEqual(['glocke', 'ankunft', 'turm', 'treppe', 'flucht', 'nacht']);
    const glocke = nodes[0]!;
    // Unterste Seiten: Ankunft (gespielt), Treppe (offen), Flucht (offen) – der Turm selbst zählt nicht.
    expect(glocke.progress).toEqual({ total: 3, played: 1, skipped: 0, other: 0, open: 2 });
    expect(progressText(glocke.progress)).toBe('1 von 3 gespielt');
    expect(nodes[1]?.kind).toBe('act');
    expect(nodes[1]?.progress.total).toBe(0);
    expect(progressText(summarize([]))).toBe('');
    expect(progressText(summarize(['played', 'other', 'skipped', null]))).toBe('2 von 4 gespielt · 1 übersprungen');
    // Die ganze Geschichte: die drei untersten Seiten der Glocke und der Akt ohne Unterseiten.
    expect(storyProgress(nodes)).toEqual({ total: 4, played: 1, skipped: 0, other: 0, open: 3 });
    // Die Welt erscheint nie in der Gliederung.
    expect(outlineIds(nodes)).not.toContain('dorf');
  });

  it('eine Idee als Szene: in den gewählten Akt, sonst den letzten, sonst ganz oben', () => {
    const act = (id: string, order: number): Page => ({ ...newPage({ id, parentId: null, order, now: 1, title: id, story: true }), storyKind: 'act' });
    const pages = [...story(), act('eins', 1), act('zwei', 2)];
    const tree = buildTree(pages);
    expect(sceneTargetFor(tree, 'eins')?.id).toBe('eins');
    expect(sceneTargetFor(tree, null)?.id).toBe('zwei');
    expect(sceneTargetFor(tree, 'glocke')?.id).toBe('zwei');
    expect(sceneTargetFor(buildTree([...story(), { ...act('alt', 3), deletedAt: 2 }]), 'alt')).toBeNull();
    expect(sceneTargetFor(buildTree(story()), null)).toBeNull();
    // Akte unter einer obersten Seite ohne Art („Kampagne“): der letzte Akt der Geschichte.
    const nested = (id: string, order: number): Page => ({ ...act(id, order), parentId: 'glocke' });
    expect(sceneTargetFor(buildTree([...story(), nested('drei', 5), nested('vier', 6)]), null)?.id).toBe('vier');
  });
});

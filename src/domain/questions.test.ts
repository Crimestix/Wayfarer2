import { describe, expect, it } from 'vitest';
import { addTab, isBlankPage, newPage, setTabDoc } from './pages';
import { plainText } from './links';
import {
  ANSWERS,
  answerLabel,
  answerLogText,
  createQuestion,
  deletionCheck,
  deletionText,
  forkQuestions,
  logAnswerChange,
  EMPTY_STORY,
  filterQuestions,
  getQuestion,
  logAnswer,
  questionIdsIn,
  questionUses,
  removeQuestion,
  renameQuestion,
  restoreQuestion,
  reviveStory,
  setAnswer,
  setNote,
  toggledAnswer,
  unusedQuestions,
  placeCount,
  pagesOfUses,
  usesText,
  type StoryData,
} from './questions';
import { EMPTY_LOG, type SessionLog } from './sessionLog';
import { startSession } from './sessions';
import type { DocNode, Page } from './types';

// Erfundene Geschichte um eine Glocke im Nebeldorf.
const q = (id: string): DocNode => ({ type: 'question', attrs: { questionId: id } });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const para = (text: string): DocNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });

function withQuestions(): StoryData {
  let s = createQuestion(EMPTY_STORY, 'glocke', 'Läutet die Glocke um Mitternacht?', 1);
  s = createQuestion(s, 'turm', 'Wer wohnt im Turm?', 2);
  return s;
}

function page(id: string, content: DocNode, extra: Partial<Page> = {}): Page {
  return { ...newPage({ id, parentId: null, order: 0, now: 1, title: id }), content, ...extra };
}

describe('Fragen', () => {
  it('kennt vier Antworten mit deutschen Namen', () => {
    expect(ANSWERS.map((a) => a.label)).toEqual(['Offen', 'Ja', 'Nein', 'Anders']);
    expect(answerLabel('other')).toBe('Anders');
  });

  it('legt an (neueste vorn), ändert Text, Antwort und Notiz an einem Eintrag', () => {
    let s = withQuestions();
    expect(s.questions.map((x) => x.id)).toEqual(['turm', 'glocke']);
    expect(getQuestion(s, 'glocke')).toMatchObject({ text: 'Läutet die Glocke um Mitternacht?', answer: 'open', note: '', createdAt: 1 });
    // Leerer Text oder doppelte ID: nichts passiert.
    expect(createQuestion(s, 'x', '   ', 3)).toBe(s);
    expect(createQuestion(s, 'turm', 'Noch eine', 3)).toBe(s);

    s = setAnswer(s, 'glocke', 'yes', 5);
    s = setNote(s, 'glocke', 'Der Küster lügt.', 6);
    s = renameQuestion(s, 'glocke', 'Läutet sie?', 7);
    expect(getQuestion(s, 'glocke')).toMatchObject({ text: 'Läutet sie?', answer: 'yes', note: 'Der Küster lügt.', updatedAt: 7 });
    expect(getQuestion(s, 'turm')?.updatedAt).toBe(2);
    // Unverändertes gibt denselben Stand zurück.
    expect(setAnswer(s, 'glocke', 'yes', 9)).toBe(s);
    expect(setAnswer(s, 'fehlt', 'no', 9)).toBe(s);
  });

  it('dieselbe Antwort noch einmal heißt wieder offen', () => {
    expect(toggledAnswer('yes', 'yes')).toBe('open');
    expect(toggledAnswer('yes', 'no')).toBe('no');
    expect(toggledAnswer('open', 'other')).toBe('other');
  });

  it('löscht und holt an alter Stelle zurück', () => {
    const s = withQuestions();
    const gone = getQuestion(s, 'turm');
    const without = removeQuestion(s, 'turm');
    expect(without.questions.map((x) => x.id)).toEqual(['glocke']);
    expect(removeQuestion(without, 'turm')).toBe(without);
    if (!gone) throw new Error('Frage fehlt');
    expect(restoreQuestion(without, gone, 0)).toEqual(s);
    expect(restoreQuestion(s, gone, 0)).toBe(s);
  });

  it('filtert nach Wörtern, ohne auf Groß- und Kleinschreibung zu achten', () => {
    const s = withQuestions();
    expect(filterQuestions(s, '').length).toBe(2);
    expect(filterQuestions(s, 'TURM wer').map((x) => x.id)).toEqual(['turm']);
    expect(filterQuestions(s, 'drache')).toEqual([]);
  });

  it('findet alle Stellen, auch in Reitern und verschachtelt; Papierkorb zählt nicht', () => {
    const a = page('Kapelle', doc(para('Vorn'), q('glocke'), { type: 'secret', content: [q('glocke')] }));
    let b = page('Turm', doc(q('turm')));
    b = addTab(b, 'tab1', 'Keller');
    b = setTabDoc(b, 'tab1', doc(q('glocke')));
    const trashed = page('Alt', doc(q('glocke')), { deletedAt: 5 });
    const pages = [a, b, trashed];

    expect(questionIdsIn(a.content)).toEqual(new Map([['glocke', 2]]));
    const uses = questionUses(pages, 'glocke');
    expect(uses.map((u) => [u.page.id, u.tabId, u.count])).toEqual([
      ['Kapelle', null, 2],
      ['Turm', 'tab1', 1],
    ]);
    expect(placeCount(uses)).toBe(3);
    expect(pagesOfUses(uses).map((p) => p.id)).toEqual(['Kapelle', 'Turm']);
    expect(usesText(placeCount(uses))).toBe('an 3 Stellen');
    expect(usesText(1)).toBe('an 1 Stelle');
    expect(usesText(0)).toBe('steht nirgends');

    let s = withQuestions();
    s = createQuestion(s, 'frei', 'Kommt der Händler zurück?', 3);
    expect(unusedQuestions(s, pages).map((x) => x.id)).toEqual(['frei']);
    expect(unusedQuestions(s, [trashed]).map((x) => x.id)).toEqual(['frei', 'turm', 'glocke']);
  });

  it('eine Seite mit einer Frage ist nicht leer; Text und Vorschau stören sich nicht daran', () => {
    const p = page('Szene', doc(q('glocke')));
    expect(isBlankPage(p)).toBe(false);
    expect(plainText(doc(para('Am Tor.'), q('glocke'), para('Dann Stille.')))).toBe('Am Tor.\nDann Stille.');
  });

  it('schreibt eine Zeile in die Mitschrift, nur bei laufender Session und nie für „Offen“', () => {
    const stamp = { id: 'z1', time: 10, at: 20 };
    const question = { text: 'Wer wohnt im Turm?' };
    expect(answerLogText(question, 'no')).toBe('Frage: Wer wohnt im Turm? – Nein');
    expect(answerLogText({ text: '  ' }, 'yes')).toBe('Frage: Frage ohne Text – Ja');
    expect(answerLogText(question, 'open')).toBeNull();
    expect(logAnswer(EMPTY_LOG, stamp, question, 'yes', 'Turm')).toBe(EMPTY_LOG);

    const running = startSession(EMPTY_LOG, { id: 's1', now: 0, realDate: '2026-12-10' });
    expect(logAnswer(running, stamp, question, 'open', null)).toBe(running);
    const after = logAnswer(running, stamp, question, 'other', 'Turm');
    const line = after.entries.find((e) => e.id === 'z1');
    expect(line).toMatchObject({ text: 'Frage: Wer wohnt im Turm? – Anders', pageId: 'Turm', sessionId: 's1' });
  });

  it('liest Gespeichertes nachsichtig', () => {
    const s = setNote(setAnswer(withQuestions(), 'turm', 'no', 3), 'turm', 'Niemand.', 4);
    expect(reviveStory(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(reviveStory(null)).toEqual(EMPTY_STORY);
    expect(reviveStory('kaputt')).toEqual(EMPTY_STORY);
    expect(reviveStory({ questions: 'nein' })).toEqual(EMPTY_STORY);
    const got = reviveStory({
      questions: [
        { id: 'a', text: 'Gut?', answer: 'vielleicht', createdAt: 3 },
        { id: 'a', text: 'Doppelt' },
        { text: 'ohne ID' },
        42,
        { id: 'b', text: 7, note: ['x'], answer: 'yes', createdAt: 'gestern' },
      ],
    });
    expect(got.questions).toEqual([
      { id: 'a', text: 'Gut?', answer: 'open', note: '', createdAt: 3, updatedAt: 3 },
      { id: 'b', text: '', answer: 'yes', note: '', createdAt: 0, updatedAt: 0 },
    ]);
  });

  it('vor dem Löschen zählen auch Stellen auf Seiten im Papierkorb', () => {
    const live = page('Kapelle', doc(q('glocke')));
    const trashed = page('Alt', doc(q('turm'), q('turm')), { deletedAt: 5 });
    expect(deletionCheck([live, trashed], 'turm')).toEqual({ live: 0, trashed: 2, trashedPages: 1 });
    expect(deletionText(deletionCheck([live, trashed], 'turm'))).toContain('auf 1 Seite im Papierkorb');
    expect(deletionText(deletionCheck([live, trashed], 'glocke'))).toContain('an 1 Stelle im Text');
    expect(deletionText(deletionCheck([live, trashed], 'frei'))).toBeNull();
    // Die Übersicht der Stellen bleibt ohne Papierkorb.
    expect(questionUses([live, trashed], 'turm')).toEqual([]);
  });

  it('Kopien und Seiten aus Vorlagen bekommen eigene Fragen; Text und Notiz kommen mit, die Antwort ist offen', () => {
    const story = setNote(setAnswer(withQuestions(), 'glocke', 'yes', 3), 'glocke', 'Dann erwacht der Geist.', 4);
    let a = page('Szene', doc(q('glocke'), para('Dazwischen'), q('glocke'), q('fehlt')));
    a = addTab(a, 'tab1', 'Keller');
    a = setTabDoc(a, 'tab1', doc(q('turm')));
    const b = page('Nachbar', doc(q('glocke')));
    const untouched = page('Leer', doc(para('Nichts')));
    let n = 0;
    const ids = () => `neu${++n}`;
    const out = forkQuestions([a, b, untouched], story, ids, 9);

    expect(out.pages[2]).toBe(untouched);
    expect([...questionIdsIn(out.pages[0]!.content)]).toEqual([['neu1', 2], ['fehlt', 1]]);
    expect([...questionIdsIn(out.pages[0]!.tabs[0]!.content)]).toEqual([['neu2', 1]]);
    // Dieselbe Frage in mehreren kopierten Seiten bleibt auch in der Kopie eine Frage.
    expect([...questionIdsIn(out.pages[1]!.content)]).toEqual([['neu1', 1]]);
    expect(getQuestion(out.story, 'neu1')).toEqual({ id: 'neu1', text: 'Läutet die Glocke um Mitternacht?', answer: 'open', note: 'Dann erwacht der Geist.', createdAt: 9, updatedAt: 9 });
    // Das Original bleibt, wie es ist.
    expect(getQuestion(out.story, 'glocke')?.answer).toBe('yes');
    expect(out.story.questions).toHaveLength(4);

    // Nur gewählte Texte (etwa ein neuer Reiter beim Angleichen).
    const onlyTab = forkQuestions([a], story, ids, 9, (_p, tabId) => tabId === 'tab1');
    expect([...questionIdsIn(onlyTab.pages[0]!.content)]).toEqual([['glocke', 2], ['fehlt', 1]]);
    expect([...questionIdsIn(onlyTab.pages[0]!.tabs[0]!.content)]).toEqual([['neu3', 1]]);

    const none = forkQuestions([untouched], story, ids, 9);
    expect(none.story).toBe(story);
  });

  it('die Mitschrift folgt der Antwort: keine Gegenteile, nichts doppelt, Umgeschriebenes bleibt', () => {
    const question = { text: 'Wer wohnt im Turm?' };
    const running = startSession(EMPTY_LOG, { id: 's1', now: 0, realDate: '2026-12-10' });
    expect(logAnswerChange(EMPTY_LOG, { id: 'x', time: 0, at: 0 }, question, 'open', 'yes', null).log).toBe(EMPTY_LOG);
    const texts = (log: SessionLog) => log.entries.filter((e) => e.kind === 'note').map((e) => e.text);

    // Ja, dann noch einmal Ja (= wieder offen): die Ja-Zeile geht wieder.
    const yes = logAnswerChange(running, { id: 'z1', time: 1, at: 1 }, question, 'open', 'yes', 'Turm');
    expect(yes.added).toBe(true);
    const reopened = logAnswerChange(yes.log, { id: 'z2', time: 2, at: 2 }, question, 'yes', 'open', 'Turm');
    expect(texts(reopened.log)).toEqual([]);
    expect(reopened.removed?.entry.id).toBe('z1');

    // Ja → Nein → Ja: am Ende eine einzige Zeile.
    let log = yes.log;
    log = logAnswerChange(log, { id: 'z3', time: 3, at: 3 }, question, 'yes', 'no', 'Turm').log;
    log = logAnswerChange(log, { id: 'z4', time: 4, at: 4 }, question, 'no', 'yes', 'Turm').log;
    expect(texts(log)).toEqual(['Frage: Wer wohnt im Turm? – Ja']);

    // Eine umgeschriebene Zeile bleibt immer stehen.
    const edited = { ...yes.log, entries: yes.log.entries.map((e) => (e.id === 'z1' ? { ...e, edited: true } : e)) };
    const kept = logAnswerChange(edited, { id: 'z5', time: 5, at: 5 }, question, 'yes', 'open', 'Turm');
    expect(kept.log).toBe(edited);
    expect(kept.removed).toBeNull();
  });
});

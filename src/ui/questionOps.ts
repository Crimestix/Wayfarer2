/**
 * Handgriffe für Fragen der Geschichte, die Baustein im Text und Übersicht teilen. Gerechnet wird in
 * `domain/questions`; hier wird nur gelesen und geschrieben.
 */
import {
  answerLabel,
  createQuestion,
  forkQuestions,
  getQuestion,
  logAnswerChange,
  questionTitle,
  removeQuestion,
  renameQuestion,
  restoreQuestion,
  setAnswer,
  setNote,
  type Answer,
  type Question,
} from '../domain/questions';
import { makeId } from '../domain/pages';
import { removeEntry, restoreEntry } from '../domain/sessionLog';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';
import type { AppApi } from './context';
import { logStamp } from './tableOps';

/** Neue Frage anlegen; gibt ihre ID zurück (null bei leerem Text). */
export function addQuestion(app: AppApi, text: string): string | null {
  const id = makeId();
  const next = createQuestion(app.ws.story, id, text, Date.now());
  if (next === app.ws.story) return null;
  app.ws.setStory(next);
  return id;
}

export function changeQuestionText(app: AppApi, id: string, text: string): void {
  app.ws.setStory(renameQuestion(app.ws.story, id, text, Date.now()));
}

export function changeQuestionNote(app: AppApi, id: string, note: string): void {
  app.ws.setStory(setNote(app.ws.story, id, note, Date.now()));
}

/**
 * Antwort setzen. Läuft eine Session, folgt die Mitschrift: Die neue Antwort kommt als Zeile dazu (mit der Seite, auf
 * der geantwortet wurde); die Zeile dieser Session mit der alten Antwort geht, wenn sie nie umgeschrieben wurde.
 * Dieselbe Zeile kommt in einer Session nie zweimal. Alles mit „Zurücknehmen“.
 */
export function changeAnswer(app: AppApi, id: string, answer: Answer, pageId: string | null): void {
  const ws = app.ws;
  const before = getQuestion(ws.story, id);
  if (!before || before.answer === answer) return;
  ws.setStory(setAnswer(ws.story, id, answer, Date.now()));
  const stamp = logStamp(ws);
  const change = logAnswerChange(ws.log, stamp, before, before.answer, answer, pageId);
  if (change.log === ws.log) return;
  ws.setLog(change.log);
  const removed = change.removed;
  app.notify({
    text: change.added
      ? `„${questionTitle(before)}“: ${answerLabel(answer)} – in der Mitschrift vermerkt.`
      : `„${questionTitle(before)}“: ${answerLabel(answer)} – die Zeile mit „${answerLabel(before.answer)}“ ist aus der Mitschrift genommen.`,
    undo: () => {
      const line = ws.log.entries.find((e) => e.id === stamp.id);
      // Eine seither umgeschriebene Zeile bleibt stehen – es geht nie Geschriebenes verloren.
      if (change.added && line && !line.edited) ws.setLog(removeEntry(ws.log, stamp.id));
      if (removed) ws.setLog(restoreEntry(ws.log, removed.entry, removed.index));
      if (getQuestion(ws.story, id)?.answer === answer) ws.setStory(setAnswer(ws.story, id, before.answer, Date.now()));
    },
  });
}

/** Frage löschen – mit „Zurücknehmen“. Stellen im Text bleiben und zeigen, dass es die Frage nicht mehr gibt. */
export function deleteQuestion(app: AppApi, id: string): void {
  const ws = app.ws;
  const index = ws.story.questions.findIndex((q) => q.id === id);
  const gone: Question | undefined = ws.story.questions[index];
  if (!gone) return;
  ws.setStory(removeQuestion(ws.story, id));
  app.notify({
    text: `Frage „${questionTitle(gone)}“ gelöscht.`,
    undo: () => ws.setStory(restoreQuestion(ws.story, gone, index)),
  });
}

/**
 * Kopierte Seiten (aus einer Vorlage, Duplizieren, „Als Vorlage speichern“, Reiter beim Angleichen) bekommen eigene
 * Fragen statt der des Originals. Die neuen Einträge werden gleich gesichert; zurück kommen die Seiten zum Schreiben.
 */
export function withOwnQuestions(ws: Workspace, pages: Page[], only?: (page: Page, tabId: string | null) => boolean): Page[] {
  const forked = forkQuestions(pages, ws.story, makeId, Date.now(), only);
  ws.setStory(forked.story);
  return forked.pages;
}

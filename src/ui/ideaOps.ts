/**
 * Handgriffe für die Ideen der Geschichte. Gerechnet wird in `domain/ideas`; hier wird nur gelesen und geschrieben –
 * alles sofort, und jedes Herausnehmen lässt sich zurücknehmen.
 */
import { addIdea, appendParagraph, editIdea, ideaTitle, ideaToParagraph, removeIdea, restoreIdea, undoSceneAction, undoTakeInto } from '../domain/ideas';
import { displayTitle, makeId } from '../domain/pages';
import { kindName, oneLineSummary, sceneTargetFor } from '../domain/story';
import { trash } from '../domain/tree';
import { flushEditors, reloadEditors } from '../editor/flush';
import type { AppApi } from './context';

/** Neue Idee festhalten (leer: nichts). */
export function addNewIdea(app: AppApi, text: string): void {
  app.ws.setStory(addIdea(app.ws.story, makeId(), text, Date.now()));
}

/** Text einer Idee ändern; jede Eingabe gilt sofort. */
export function changeIdea(app: AppApi, id: string, text: string): void {
  app.ws.setStory(editIdea(app.ws.story, id, text, Date.now()));
}

/** Idee löschen – mit „Zurücknehmen“. */
export function deleteIdea(app: AppApi, id: string): void {
  const ws = app.ws;
  const { story, removed } = removeIdea(ws.story, id);
  if (!removed) return;
  ws.setStory(story);
  app.notify({ text: 'Idee gelöscht.', undo: () => ws.setStory(restoreIdea(ws.story, removed.idea, removed.index)) });
}

/**
 * Idee in eine Seite übernehmen: ihr Text kommt als neuer Absatz ans Ende der Hauptseite, die Idee verlässt die
 * Liste. „Zurücknehmen“ nimmt genau diesen Absatz wieder heraus und holt die Idee zurück. Wurde der Absatz
 * inzwischen umgeschrieben, bleibt er – und die Idee bleibt draußen (ein Hinweis sagt das), sonst stünde sie doppelt.
 */
export function takeIdeaInto(app: AppApi, ideaId: string, pageId: string): void {
  const ws = app.ws;
  flushEditors();
  const idea = ws.story.ideas.find((i) => i.id === ideaId);
  const page = ws.get(pageId);
  if (!idea || !page || page.deletedAt !== null) return;
  const { doc, appended } = appendParagraph(page.content, ideaToParagraph(idea.text));
  ws.update(pageId, (p) => ({ ...p, content: doc }), { immediate: true });
  reloadEditors(pageId);
  const { story, removed } = removeIdea(ws.story, ideaId);
  ws.setStory(story);
  app.notify({
    text: `In „${displayTitle(page)}“ übernommen`,
    undo: () => {
      flushEditors();
      const cur = ws.get(pageId);
      const { content, restoreIdea: back } = undoTakeInto(cur, appended);
      if (content) {
        ws.update(pageId, (p) => ({ ...p, content }), { immediate: true });
        reloadEditors(pageId);
      }
      if (back && removed) ws.setStory(restoreIdea(ws.story, removed.idea, removed.index));
      else if (!back && cur) app.notify({ text: `Der Absatz in „${displayTitle(cur)}“ wurde inzwischen geändert – er bleibt dort stehen.` });
    },
  });
}

/**
 * Idee als neue Szene anlegen: am Ende des gewählten (sonst des letzten) Akts, ohne Akt auf der obersten Ebene der
 * Geschichte. Titel = Anfang der Idee, Kurzfassung = ganzer Text (einzeilig). `onPlaced` bekommt die Elternseite,
 * damit die Gliederung sie aufklappt. Die Idee verlässt die Liste; „Zurücknehmen“ holt sie zurück und nimmt die
 * Szene wieder weg – ganz nur, wenn sie unberührt ist (keine Änderung, keine Unterseiten, kein Verweis), sonst in den
 * Papierkorb. Nichts Geschriebenes geht verloren, nichts zeigt ins Leere.
 */
export function ideaAsScene(app: AppApi, ideaId: string, selectedActId: string | null, onPlaced?: (parentId: string | null) => void): void {
  const ws = app.ws;
  flushEditors();
  const idea = ws.story.ideas.find((i) => i.id === ideaId);
  if (!idea) return;
  const target = sceneTargetFor(ws.tree(), selectedActId);
  const created = app.createPage({ parentId: target?.id ?? null, section: 'story', title: ideaTitle(idea.text), storyKind: 'scene', open: false });
  const page = ws.update(created.id, (p) => ({ ...p, summary: oneLineSummary(idea.text.trim()) }), { immediate: true }) ?? created;
  const { story, removed } = removeIdea(ws.story, ideaId);
  ws.setStory(story);
  onPlaced?.(target?.id ?? null);
  app.notify({
    text: `Als ${kindName(ws.story.kindNames, 'scene')} angelegt${target ? ` in „${displayTitle(target)}“` : ' auf oberster Ebene'}`,
    undo: () => {
      flushEditors();
      const action = undoSceneAction(page, ws.get(page.id), ws.all());
      if (action === 'remove') ws.remove([page.id]);
      else if (action === 'trash') ws.put(trash(ws.tree(), page.id, Date.now()), { immediate: true });
      if (removed) ws.setStory(restoreIdea(ws.story, removed.idea, removed.index));
    },
  });
}

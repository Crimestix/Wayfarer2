/**
 * Handgriffe für Seiten der Geschichte, die Baum und Seite teilen. Gerechnet wird in `domain/story`;
 * hier wird nur gelesen und geschrieben.
 */
import { displayTitle } from '../domain/pages';
import { removeEntry, restoreEntry } from '../domain/sessionLog';
import { logPlayStateChange, playStateLabel, setBranching, setKindName, setPlayState, setStoryKind, setSummary } from '../domain/story';
import type { PlayState, StoryKind } from '../domain/types';
import { inPool } from '../domain/waits';
import { flushEditors } from '../editor/flush';
import type { AppApi } from './context';
import { endScene, logStamp, resumeScene } from './tableOps';

/**
 * Spielstand setzen. Läuft die Szene gerade am Spieltisch, ist sie damit zu Ende – auch wenn sie den Stand schon hatte.
 * Läuft eine Session, folgt die Mitschrift: „Gespielt“ kommt als Zeile dazu, die die Seite nennt; wird „Gespielt“
 * zurückgesetzt, geht diese Zeile wieder (nur wenn sie nie umgeschrieben wurde) – mit „Zurücknehmen“.
 */
export function changePlayState(app: AppApi, pageId: string, state: PlayState | null): void {
  const ws = app.ws;
  const before = ws.get(pageId);
  if (!before) return;
  const ends = state !== null && ws.table.desk.scene === pageId;
  if (before.playState === state && !ends) return;
  flushEditors();
  const previous = before.playState;
  ws.update(pageId, (p) => setPlayState(p, state, Date.now()), { immediate: true });
  const stamp = logStamp(ws);
  const change = logPlayStateChange(ws.log, stamp, before, ends && state === previous ? null : previous, state);
  if (change.log !== ws.log) ws.setLog(change.log);
  const logged = change.added || change.removed !== null;
  if (ends) endScene(ws, pageId);
  if (!logged && !ends) return;
  const removed = change.removed;
  const name = displayTitle(before);
  let after = 'Zurückgenommen.';
  app.notify({
    text: change.added
      ? `„${name}“ ist gespielt – in der Mitschrift vermerkt.`
      : removed
        ? `„${name}“: ${playStateLabel(state)} – die Zeile „Gespielt“ ist aus der Mitschrift genommen.`
        : `„${name}“ ist zu Ende: ${playStateLabel(state)}.`,
    undo: () => {
      const line = ws.log.entries.find((e) => e.id === stamp.id);
      // Eine seither umgeschriebene Zeile bleibt stehen – es geht nie Geschriebenes verloren.
      if (change.added && line && !line.edited) ws.setLog(removeEntry(ws.log, stamp.id));
      if (removed) ws.setLog(restoreEntry(ws.log, removed.entry, removed.index));
      if (ws.get(pageId)?.playState !== state) {
        after = `Der Spielstand von „${name}“ hat sich inzwischen geändert und bleibt.`;
        return;
      }
      ws.update(pageId, (p) => setPlayState(p, previous, Date.now()), { immediate: true });
      if (ends && !resumeScene(ws, pageId)) after = `Der Spielstand ist zurückgenommen. „${name}“ läuft nicht wieder, weil inzwischen eine andere Szene dran war.`;
    },
    undone: () => after,
  });
}

/** Die laufende Szene beenden, ohne ihren Spielstand zu ändern – sie wartet dann wieder. */
export function stopScene(app: AppApi, pageId: string): void {
  const page = app.ws.get(pageId);
  if (!page || app.ws.table.desk.scene !== pageId) return;
  endScene(app.ws, pageId);
  const name = displayTitle(page);
  let after = 'Zurückgenommen.';
  app.notify({
    text: `„${name}“ läuft nicht mehr${inPool(page) ? ' und wartet wieder' : ''}.`,
    undo: () => {
      if (app.ws.get(pageId)?.playState !== page.playState || !resumeScene(app.ws, pageId)) after = `„${name}“ bleibt beendet, weil es inzwischen weiterging.`;
    },
    undone: () => after,
  });
}

/** Unterseiten der Reihe nach (false) oder zur freien Wahl (true) – nur ein Hinweis. */
export function changeBranching(app: AppApi, pageId: string, branching: boolean): void {
  const page = app.ws.get(pageId);
  if (!page || page.branching === branching) return;
  app.ws.update(pageId, (p) => setBranching(p, branching, Date.now()), { immediate: true });
}

/** Art einer Seite der Geschichte setzen (null = ohne Art); sofort gespeichert. */
export function changeStoryKind(app: AppApi, pageId: string, kind: StoryKind | null): void {
  const page = app.ws.get(pageId);
  if (!page || page.storyKind === kind) return;
  app.ws.update(pageId, (p) => setStoryKind(p, kind, Date.now()), { immediate: true });
}

/** Kurzfassung schreiben – wie der Titel: gleich im Speicher, kurz danach in der Ablage. */
export function changeSummary(app: AppApi, pageId: string, summary: string): void {
  app.ws.update(pageId, (p) => setSummary(p, summary, Date.now()));
}

/** Eine Art umbenennen; sofort gespeichert. */
export function renameStoryKind(app: AppApi, kind: StoryKind, name: string): void {
  app.ws.setStory(setKindName(app.ws.story, kind, name));
}

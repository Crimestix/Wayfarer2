/**
 * Handgriffe für Seiten der Geschichte, die Baum und Seite teilen. Gerechnet wird in `domain/story`;
 * hier wird nur gelesen und geschrieben.
 */
import { displayTitle } from '../domain/pages';
import { removeEntry, restoreEntry } from '../domain/sessionLog';
import { logPlayStateChange, playStateLabel, setBranching, setKindName, setPlayState, setStoryKind, setSummary } from '../domain/story';
import type { PlayState, StoryKind } from '../domain/types';
import { flushEditors } from '../editor/flush';
import type { AppApi } from './context';
import { logStamp } from './tableOps';

/**
 * Spielstand setzen. Läuft eine Session, folgt die Mitschrift: „Gespielt“ kommt als Zeile dazu, die die Seite nennt;
 * wird „Gespielt“ zurückgesetzt, geht diese Zeile wieder (nur wenn sie nie umgeschrieben wurde) – mit „Zurücknehmen“.
 */
export function changePlayState(app: AppApi, pageId: string, state: PlayState | null): void {
  const ws = app.ws;
  const before = ws.get(pageId);
  if (!before || before.playState === state) return;
  flushEditors();
  const previous = before.playState;
  ws.update(pageId, (p) => setPlayState(p, state, Date.now()), { immediate: true });
  const stamp = logStamp(ws);
  const change = logPlayStateChange(ws.log, stamp, before, previous, state);
  if (change.log === ws.log) return;
  ws.setLog(change.log);
  const removed = change.removed;
  app.notify({
    text: change.added ? `„${displayTitle(before)}“ ist gespielt – in der Mitschrift vermerkt.` : `„${displayTitle(before)}“: ${playStateLabel(state)} – die Zeile „Gespielt“ ist aus der Mitschrift genommen.`,
    undo: () => {
      const line = ws.log.entries.find((e) => e.id === stamp.id);
      // Eine seither umgeschriebene Zeile bleibt stehen – es geht nie Geschriebenes verloren.
      if (change.added && line && !line.edited) ws.setLog(removeEntry(ws.log, stamp.id));
      if (removed) ws.setLog(restoreEntry(ws.log, removed.entry, removed.index));
      if (ws.get(pageId)?.playState === state) ws.update(pageId, (p) => setPlayState(p, previous, Date.now()), { immediate: true });
    },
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

/**
 * Handgriffe für Aufenthalt, „Wartet bei“ und Zeit: lesen, sofort schreiben, bei Entferntem „Zurücknehmen“ anbieten.
 * Gerechnet wird in `domain/presence` und `domain/waits`.
 */
import { displayTitle, makeId } from '../domain/pages';
import {
  addRoutineEntry, changeRoutineEntry, removeRoutineEntry, restoreRoutineEntry, setPresence, setPresenceMode, setWindow,
} from '../domain/presence';
import { canTakeBackPage } from '../domain/mapMenu';
import { stageMoveText, stageUndoSkipped } from '../domain/scenes';
import { kindName } from '../domain/story';
import { sameWait, setWait, waitOf, type Wait } from '../domain/waits';
import { flushEditors } from '../editor/flush';
import type { PinRef, Presence, RoutineEntry, TimeWindow } from '../domain/types';
import type { AppApi } from './context';

const now = () => Date.now();

/** Aufenthalt setzen oder (mit „Zurücknehmen“) entfernen. */
export function changePresence(app: AppApi, pageId: string, presence: Presence | null): void {
  const before = app.ws.get(pageId);
  if (!before) return;
  const previous = before.presence;
  app.ws.update(pageId, (p) => setPresence(p, presence, now()), { immediate: true });
  if (presence === null && previous !== null) {
    app.notify({
      text: `Der Aufenthalt von „${displayTitle(before)}“ ist entfernt.`,
      undo: () => app.ws.update(pageId, (p) => (p.presence === null ? setPresence(p, previous, now()) : p), { immediate: true }),
    });
  }
}

/**
 * Zwischen stationär und beweglich wechseln. Ein Tagesablauf wird dabei nur beiseitegelegt (er steht in der Seite)
 * und kommt mit „Beweglich“ wieder – „Zurücknehmen“ in der Meldung tut dasselbe.
 */
export function changePresenceMode(app: AppApi, pageId: string, mode: Presence['mode']): void {
  const before = app.ws.get(pageId);
  if (!before || before.presence?.mode === mode) return;
  const previous = before.presence;
  app.ws.update(pageId, (p) => setPresenceMode(p, mode, now()), { immediate: true });
  if (previous?.mode === 'moving' && previous.routine.length > 0) {
    app.notify({
      text: `„${displayTitle(before)}“ ist jetzt stationär – der Tagesablauf (${previous.routine.length} ${previous.routine.length === 1 ? 'Zeile' : 'Zeilen'}) ist beiseitegelegt und kommt mit „Beweglich“ wieder.`,
      undo: () => app.ws.update(pageId, (p) => (p.presence?.mode === 'stationary' ? setPresenceMode(p, 'moving', now()) : p), { immediate: true }),
    });
  }
}

/** Neue Zeile im Tagesablauf (Vorgabe: jeden Tag 08:00–18:00, Ort noch offen). */
export function addRoutineRow(app: AppApi, pageId: string): string {
  const id = makeId();
  const entry: RoutineEntry = { id, days: [], from: '08:00', to: '18:00', placePinId: '', mapPageId: '', mapTabId: '' };
  app.ws.update(pageId, (p) => addRoutineEntry(p, entry, now()), { immediate: true });
  return id;
}

export function changeRoutineRow(app: AppApi, pageId: string, id: string, patch: Partial<Omit<RoutineEntry, 'id'>>): void {
  app.ws.update(pageId, (p) => changeRoutineEntry(p, id, patch, now()), { immediate: true });
}

export function routinePlace(ref: PinRef): Pick<RoutineEntry, 'placePinId' | 'mapPageId' | 'mapTabId'> {
  return { placePinId: ref.pinId, mapPageId: ref.mapPageId, mapTabId: ref.mapTabId };
}

/** Zeile entfernen – mit „Zurücknehmen“. */
export function removeRoutineRow(app: AppApi, pageId: string, id: string): void {
  let removed: { entry: RoutineEntry; index: number } | null = null;
  app.ws.update(pageId, (p) => {
    const r = removeRoutineEntry(p, id, now());
    removed = r.removed;
    return r.page;
  }, { immediate: true });
  const gone = removed as { entry: RoutineEntry; index: number } | null;
  if (!gone) return;
  app.notify({
    text: 'Die Zeile ist aus dem Tagesablauf entfernt.',
    undo: () => app.ws.update(pageId, (p) => restoreRoutineEntry(p, gone.entry, gone.index, now()), { immediate: true }),
  });
}

/**
 * „Zurücknehmen“ für „Wartet bei“: legt `previous` zurück, solange die Seite noch bei `expected` wartet; sonst bleibt
 * sie, wo sie inzwischen ist, und die Meldung sagt „nichts zurückgenommen“.
 */
function waitUndo(app: AppApi, pageId: string, expected: Wait | null, previous: Wait | null): { undo: () => void; undone: () => string } {
  let after = 'Zurückgenommen.';
  return {
    undo: () => {
      const current = app.ws.get(pageId);
      if (!current) return;
      if (!sameWait(waitOf(current), expected)) {
        after = stageUndoSkipped(current);
        return;
      }
      app.ws.update(pageId, (p) => setWait(p, previous, now()), { immediate: true });
    },
    undone: () => after,
  };
}

/** Festlegen, wo eine Seite der Geschichte wartet (null = überall); Entfernen mit „Zurücknehmen“. */
export function changeWait(app: AppApi, pageId: string, wait: Wait | null): void {
  const before = app.ws.get(pageId);
  const previous = before ? waitOf(before) : null;
  if (!before || sameWait(previous, wait)) return;
  app.ws.update(pageId, (p) => setWait(p, wait, now()), { immediate: true });
  if (wait === null) app.notify({ text: `„${displayTitle(before)}“ wartet jetzt überall.`, ...waitUndo(app, pageId, null, previous) });
}

/** Zeitfenster einer Seite der Geschichte setzen; Entfernen mit „Zurücknehmen“. */
export function changeWindow(app: AppApi, pageId: string, window: TimeWindow | null): void {
  const previous = app.ws.get(pageId)?.window ?? null;
  app.ws.update(pageId, (p) => setWindow(p, window, now()), { immediate: true });
  if (window === null && previous !== null) {
    app.notify({ text: 'Die Uhrzeit ist entfernt.', undo: () => app.ws.update(pageId, (p) => (p.window === null ? setWindow(p, previous, now()) : p), { immediate: true }) });
  }
}

/**
 * „Vorhandene Szene hierher legen“: die Seite der Geschichte wartet ab jetzt an diesem Pin. Wartete sie woanders, sagt
 * die Meldung es – „Zurücknehmen“ legt sie zurück (nur, solange sie noch hier wartet).
 */
export function stageAt(app: AppApi, pageId: string, pin: PinRef): void {
  const before = app.ws.get(pageId);
  if (!before) return;
  const text = stageMoveText(before, pin, (id) => app.ws.get(id));
  if (text === null) {
    app.notify({ text: `„${displayTitle(before)}“ wartet schon hier.` });
    return;
  }
  const previous = waitOf(before);
  const wait: Wait = { kind: 'pin', pin };
  app.ws.update(pageId, (p) => setWait(p, wait, now()), { immediate: true });
  app.notify({ text, ...waitUndo(app, pageId, wait, previous) });
}

/** Neue Szene, die bei dieser Seite (Ort oder Person) wartet – ohne sie zu öffnen, damit gleich die nächste folgen kann. */
export function createSceneFor(app: AppApi, waitsAt: string, title: string): void {
  const scene = app.createPage({ parentId: null, section: 'story', title, open: false, storyKind: 'scene' });
  app.ws.update(scene.id, (p) => setWait(p, { kind: 'page', pageId: waitsAt }, now()), { immediate: true });
}

/**
 * „Szene hier anlegen“: neue Seite der Geschichte (Art Szene, oben in der Geschichte), die an diesem Pin wartet – dann
 * öffnen. „Zurücknehmen“ nimmt sie wieder weg, solange sie leer ist.
 */
export function createSceneAt(app: AppApi, pin: PinRef, title: string): void {
  const scene = app.createPage({ parentId: null, section: 'story', title, open: false, storyKind: 'scene' });
  app.ws.update(scene.id, (p) => setWait(p, { kind: 'pin', pin }, now()), { immediate: true });
  let after = 'Zurückgenommen.';
  app.notify({
    text: `${kindName(app.ws.story.kindNames, 'scene')} „${displayTitle(scene)}“ ist angelegt und wartet hier.`,
    undo: () => {
      flushEditors();
      const current = app.ws.get(scene.id);
      if (!current || current.deletedAt !== null) return;
      const hasChildren = app.ws.all().some((p) => p.parentId === scene.id && p.deletedAt === null);
      if (!canTakeBackPage(current, hasChildren)) {
        after = `„${displayTitle(current)}“ hat inzwischen Inhalt und bleibt stehen – nichts zurückgenommen.`;
        return;
      }
      app.trashPage(scene.id);
    },
    undone: () => after,
  });
  app.openPage(scene.id);
}

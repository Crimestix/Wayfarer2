/**
 * Handgriffe für Aufenthalt, Ort und Zeit: lesen, sofort schreiben, bei Entferntem „Zurücknehmen“ anbieten.
 * Gerechnet wird in `domain/presence`.
 */
import { displayTitle, makeId } from '../domain/pages';
import {
  addRoutineEntry, changeRoutineEntry, removeRoutineEntry, restoreRoutineEntry, setPresence, setPresenceMode, setStage, setWindow,
} from '../domain/presence';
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

/** Ort einer Seite der Geschichte setzen; Entfernen mit „Zurücknehmen“. */
export function changeStage(app: AppApi, pageId: string, stage: PinRef | null): void {
  const previous = app.ws.get(pageId)?.stage ?? null;
  app.ws.update(pageId, (p) => setStage(p, stage, now()), { immediate: true });
  if (stage === null && previous !== null) {
    app.notify({ text: 'Der Ort ist entfernt.', undo: () => app.ws.update(pageId, (p) => (p.stage === null ? setStage(p, previous, now()) : p), { immediate: true }) });
  }
}

/** Zeitfenster einer Seite der Geschichte setzen; Entfernen mit „Zurücknehmen“. */
export function changeWindow(app: AppApi, pageId: string, window: TimeWindow | null): void {
  const previous = app.ws.get(pageId)?.window ?? null;
  app.ws.update(pageId, (p) => setWindow(p, window, now()), { immediate: true });
  if (window === null && previous !== null) {
    app.notify({ text: 'Die Zeit ist entfernt – die Szene gilt wieder jederzeit.', undo: () => app.ws.update(pageId, (p) => (p.window === null ? setWindow(p, previous, now()) : p), { immediate: true }) });
  }
}

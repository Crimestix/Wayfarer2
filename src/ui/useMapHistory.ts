/**
 * Alle Änderungen an einer Karte laufen durch `commit`: gespeichert wird sofort, und der Stand davor
 * wandert in den Verlauf (Rückgängig / Wiederholen). Der Verlauf gilt für diesen Besuch des Reiters.
 */
import { useMemo, useRef } from 'react';
import { emptyHistory, pushHistory, redo, undo, updateMap, type History, type PageMap } from '../domain/map';
import type { Workspace } from '../storage/workspace';

/**
 * Karte ändern. `coalesce`: Schlüssel für Tipp-Felder (z. B. `name:<id>`) – aufeinanderfolgende
 * Änderungen mit demselben Schlüssel innerhalb einer Sekunde zählen als ein Schritt im Verlauf.
 */
export type MapCommit = (change: (m: PageMap) => PageMap, opts?: { coalesce?: string }) => void;

export interface MapHistoryApi {
  commit: MapCommit;
  /** Liefert false, wenn es nichts rückgängig zu machen gibt. */
  undo: () => boolean;
  redo: () => boolean;
}

const COALESCE_MS = 1000;

export function useMapHistory(ws: Workspace, pageId: string, tabId: string | null): MapHistoryApi {
  const state = useRef<{ scope: string; history: History<PageMap>; last: { key: string; at: number } | null }>({
    scope: '',
    history: emptyHistory<PageMap>(),
    last: null,
  });

  return useMemo(() => {
    const scope = `${pageId}:${tabId ?? ''}`;
    const st = () => {
      // Anderer Reiter oder andere Seite: neuer Verlauf.
      if (state.current.scope !== scope) state.current = { scope, history: emptyHistory<PageMap>(), last: null };
      return state.current;
    };
    const read = (): PageMap | undefined => ws.get(pageId)?.tabs.find((t) => t.id === tabId)?.map;
    const write = (next: PageMap) => {
      if (tabId !== null) ws.update(pageId, (p) => updateMap(p, tabId, () => next), { immediate: true });
    };

    const commit: MapCommit = (change, opts) => {
      const before = read();
      if (!before) return;
      const after = change(before);
      if (after === before) return;
      const s = st();
      const now = Date.now();
      const key = opts?.coalesce;
      const merge = key !== undefined && s.last !== null && s.last.key === key && now - s.last.at < COALESCE_MS;
      s.history = merge ? { past: s.history.past, future: [] } : pushHistory(s.history, before);
      s.last = key !== undefined ? { key, at: now } : null;
      write(after);
    };

    const step = (dir: typeof undo) => (): boolean => {
      const cur = read();
      if (!cur) return false;
      const s = st();
      const r = dir(s.history, cur);
      if (!r) return false;
      s.history = r.history;
      s.last = null;
      write(r.value);
      return true;
    };

    return { commit, undo: step(undo), redo: step(redo) };
  }, [ws, pageId, tabId]);
}

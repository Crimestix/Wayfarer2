/**
 * Alle Änderungen an einer Karte laufen durch `commit`: gespeichert wird sofort, und der Stand davor
 * wandert in den Verlauf (Rückgängig / Wiederholen). Der Verlauf gilt für diesen Besuch der Karte –
 * und er gehört der Karte, nicht der Ansicht: liegt dieselbe Karte am Spieltisch in zwei Flächen,
 * teilen beide einen Verlauf (sonst schriebe Strg+Z in der einen einen alten Stand über das, was in
 * der anderen geändert wurde).
 */
import { useEffect, useMemo, useRef } from 'react';
import { emptyHistory, pushHistory, redo, undo, updateMap, type History, type PageMap } from '../domain/map';
import type { Workspace } from '../storage/workspace';
import type { JourneyDone } from './MapTravel';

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

/** Was sich ein Besuch einer Karte merkt – geteilt von allen Ansichten, die sie gerade zeigen. */
export interface MapVisit {
  history: History<PageMap>;
  last: { key: string; at: number } | null;
  /** Die zuletzt angetretene Reise (siehe `useMapTravel`). */
  journey: JourneyDone | null;
  /** Ansichten, die die Karte gerade zeigen; bei null endet der Besuch. */
  users: number;
}

const visits = new WeakMap<Workspace, Map<string, MapVisit>>();

export const mapScope = (pageId: string, tabId: string | null): string => `${pageId}:${tabId ?? ''}`;

/** Der laufende Besuch einer Karte (`scope` aus `mapScope`); beginnt beim ersten Zugriff. */
export function mapVisit(ws: Workspace, scope: string): MapVisit {
  let byScope = visits.get(ws);
  if (!byScope) visits.set(ws, (byScope = new Map()));
  let visit = byScope.get(scope);
  if (!visit) byScope.set(scope, (visit = { history: emptyHistory<PageMap>(), last: null, journey: null, users: 0 }));
  return visit;
}

function leaveVisit(h: { ws: Workspace; scope: string; visit: MapVisit }): void {
  h.visit.users--;
  if (h.visit.users <= 0 && visits.get(h.ws)?.get(h.scope) === h.visit) visits.get(h.ws)?.delete(h.scope);
}

/** Die letzte Reise des laufenden Besuchs – ohne einen Besuch zu beginnen. */
export const visitJourney = (ws: Workspace, scope: string): JourneyDone | null => visits.get(ws)?.get(scope)?.journey ?? null;

export function useMapHistory(ws: Workspace, pageId: string, tabId: string | null): MapHistoryApi {
  const scope = mapScope(pageId, tabId);

  // Der Besuch dauert, solange eine Ansicht bei der Karte ist: ein Abstecher auf einen Textreiter
  // beendet ihn nicht, erst eine andere Karte oder das Schließen der Ansicht. Danach beginnt der Verlauf neu.
  const held = useRef<{ ws: Workspace; scope: string; visit: MapVisit } | null>(null);
  useEffect(() => {
    if (tabId === null) return;
    const cur = held.current;
    if (cur && cur.ws === ws && cur.scope === scope) return;
    if (cur) leaveVisit(cur);
    const visit = mapVisit(ws, scope);
    if (visit.users === 0) {
      visit.history = emptyHistory<PageMap>();
      visit.last = null;
      visit.journey = null;
    }
    visit.users++;
    held.current = { ws, scope, visit };
  }, [ws, scope, tabId]);
  useEffect(
    () => () => {
      if (held.current) leaveVisit(held.current);
      held.current = null;
    },
    [],
  );

  return useMemo(() => {
    const st = () => mapVisit(ws, scope);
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
  }, [ws, pageId, tabId, scope]);
}

/**
 * Eine Karte ändern, die gerade nicht (oder in einer anderen Ansicht) gezeigt wird – etwa die Gruppenmarke bei einer
 * Reise über mehrere Karten. Läuft ein Besuch dieser Karte, wandert der Stand davor in dessen Verlauf (Strg+Z).
 */
export function commitMapAt(ws: Workspace, pageId: string, tabId: string, change: (m: PageMap) => PageMap): void {
  const before = ws.get(pageId)?.tabs.find((t) => t.id === tabId)?.map;
  if (!before) return;
  const after = change(before);
  if (after === before) return;
  const visit = visits.get(ws)?.get(mapScope(pageId, tabId));
  if (visit) {
    visit.history = pushHistory(visit.history, before);
    visit.last = null;
  }
  ws.update(pageId, (p) => updateMap(p, tabId, () => after), { immediate: true });
}

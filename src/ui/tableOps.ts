/**
 * Der Spieltisch am Workspace: die wenigen Handgriffe, die Kopfleiste, Baum, Suche und der Tisch selbst
 * teilen. Gerechnet wird in `domain/table` und `domain/sessionLog`; hier wird nur gelesen und geschrieben.
 */
import type { World } from '../domain/calendar';
import { eventAtPlace, eventTitle, getEvent, occurrenceStart, startedEvents } from '../domain/events';
import { displayTitle, makeId } from '../domain/pages';
import { flushEditors } from '../editor/flush';
import { addClockFull, logWorldChange, realDateOf, removeEntry, type LogStamp, type Session, type StartedEvent } from '../domain/sessionLog';
import { endSession, resumeSession, runningSession, startSession } from '../domain/sessions';
import { isInside } from '../domain/tree';
import { endDeskScene, resumeDeskScene, startDeskScene } from '../domain/desk';
import {
  addClock, browsePanel, clickClock, clockName, clockRef, findByRef, isClockFull, justFilled, keepPanel, loadSetup, MIN_PANEL_PX, newClock, openPanel, openRefFor, pageRef,
  pruneTable, setPageTab, setupOffer, showScene, tickClocks,
  type OpenOptions, type PanelRef, type Setup, type Table,
} from '../domain/table';
import type { Workspace } from '../storage/workspace';

/**
 * Der Tisch, wie er heute zu den Seiten passt: Flächen, deren Seite, Karte, Baustein oder Uhr es nicht
 * mehr gibt, fehlen. Gespeichert wird das erst mit der nächsten Änderung am Tisch – kommt eine Seite
 * vorher aus dem Papierkorb zurück, steht ihre Fläche wieder da.
 */
export const tableNow = (ws: Workspace): Table => pruneTable(ws.table, (id) => ws.get(id));

/** Einzige Stelle, über die der Tisch geändert wird; geschrieben wird sofort. */
export function changeTable(ws: Workspace, change: (t: Table) => Table): void {
  const before = tableNow(ws);
  const after = change(before);
  if (after !== before || before !== ws.table) ws.setTable(after);
}

/** Größe des Tisches auf dem Bildschirm (von `PanelArea` gemessen) – damit „daneben“ nie zu eng wird. */
export const tableArea = { width: 0, height: 0 };

/** Ist der Tisch für eine weitere Spalte oder Zeile zu klein, wird die neue Fläche ein Reiter. */
function fitOptions(t: Table, opts: OpenOptions): OpenOptions {
  if (opts.zone !== undefined || opts.tab === true || tableArea.width <= 0) return opts;
  const tooNarrow = t.columns.length === 1 && tableArea.width < 2 * MIN_PANEL_PX;
  const tooLow = t.columns.length === 2 && tableArea.height < 2 * MIN_PANEL_PX;
  return tooNarrow || tooLow ? { ...opts, tab: true } : opts;
}

/** Öffnet eine Fläche am Tisch (oder holt sie nach vorn, wenn sie schon offen ist). */
export function openOnTable(ws: Workspace, ref: PanelRef, opts: OpenOptions = {}): void {
  changeTable(ws, (t) => openPanel(t, makeId(), ref, fitOptions(t, opts)));
}

/**
 * Ansehen am Tisch (Baum, Suche, Verweis, Personen am Ort …): die Seite kommt in die Vorschau oder nach vorn
 * (`browsePanel`). Ort der Gruppe und aktive Szene bleiben, wie sie sind; die Fläche der Szene (`protectPageId`)
 * wird nicht zugedeckt. Vorher wird alles Geschriebene übernommen.
 */
export function browseOnTable(ws: Workspace, ref: PanelRef, protectPageId: string | null, keep = false): void {
  flushEditors();
  changeTable(ws, (t) => browsePanel(t, makeId(), ref, protectPageId, { ...fitOptions(t, {}), keep }));
}

/**
 * `app.openPage` beim Leiten: eine Seite (oder ihre Karte) ansehen. Seiten kommen in die Vorschau oder nach vorn,
 * Karten als eigene Fläche; `beside` legt sie ausdrücklich als behaltene Fläche daneben, `keep` (eine eben angelegte
 * Seite) an dieselbe Stelle wie die Vorschau, aber behalten. Mit `tabId` zeigt die Fläche
 * diesen Reiter, auch wenn die Seite schon offen lag. Ort der Gruppe und aktive Szene bleiben. false: keine solche Seite.
 */
export function viewOnTable(ws: Workspace, pageId: string, opts: { tabId?: string | null; beside?: boolean; keep?: boolean } = {}): boolean {
  const page = ws.get(pageId);
  if (!page) return false;
  const tabId = opts.tabId ?? null;
  const ref = openRefFor(page, tabId);
  if (opts.beside) {
    flushEditors();
    changeTable(ws, (t) => {
      const next = openPanel(t, makeId(), ref, fitOptions(t, { activate: true }));
      const open = findByRef(next, ref);
      return open ? keepPanel(next, open.panel.id) : next;
    });
  } else browseOnTable(ws, ref, tableNow(ws).desk.scene, opts.keep === true);
  if (opts.tabId !== undefined && ref.kind === 'page') {
    changeTable(ws, (t) => {
      const open = findByRef(t, ref);
      return open ? setPageTab(t, open.panel.id, tabId) : t;
    });
  }
  return true;
}

/**
 * „Szene spielen“: diese Seite ist ab jetzt die aktive Szene und kommt dorthin, wo die vorige (oder zuletzt beendete) lag.
 * Der Ort der Gruppe bleibt, wie er ist.
 */
export function playScene(ws: Workspace, pageId: string): void {
  flushEditors();
  const page = ws.get(pageId);
  if (!page) return;
  changeTable(ws, (t) => {
    const { scene, last, lastPanel } = t.desk;
    // Die zuletzt beendete Szene macht nur Platz, wenn sie noch in ihrer Fläche liegt – nicht, wenn sie seither von Hand
    // wieder geöffnet wurde.
    const left = last !== undefined && lastPanel !== undefined && findByRef(t, pageRef(last))?.panel.id === lastPanel ? last : null;
    return showScene({ ...t, desk: startDeskScene(t.desk, page) }, pageId, scene ?? left, makeId());
  });
}

/** Die laufende Szene ist zu Ende. Ihre Fläche bleibt liegen, bis die nächste an ihre Stelle kommt. */
export function endScene(ws: Workspace, pageId: string): void {
  changeTable(ws, (t) => ({ ...t, desk: endDeskScene(t.desk, pageId, findByRef(t, pageRef(pageId))?.panel.id ?? null) }));
}

/** „Zurücknehmen“ nach dem Beenden: die Szene läuft wieder, solange keine andere läuft. Sagt, ob sie läuft. */
export function resumeScene(ws: Workspace, pageId: string): boolean {
  changeTable(ws, (t) => ({ ...t, desk: resumeDeskScene(t.desk, pageId) }));
  return ws.table.desk.scene === pageId;
}

/** Legt eine gemerkte Aufstellung auf den Tisch; was es nicht mehr gibt, bleibt still weg. */
export function loadSetupOnTable(ws: Workspace, setupId: string): void {
  // Erst alles Geschriebene übernehmen, dann den Tisch umräumen.
  flushEditors();
  changeTable(ws, (t) => loadSetup(t, setupId, (id) => ws.get(id)));
}

/** Stempel einer neuen Zeile der Mitschrift: Weltzeit, echte Zeit und Ort der Gruppe von jetzt. */
export const logStamp = (ws: Workspace): LogStamp => ({ id: makeId(), time: ws.world.now, at: Date.now(), placeId: ws.world.placeId });

// ── Sessions ───────────────────────────────────────────────────────────────

/** Eine Session beginnen (eine laufende endet vorher); geschrieben wird sofort. Gibt die neue zurück. */
export function beginSession(ws: Workspace): Session | null {
  ws.setLog(startSession(ws.log, { id: makeId(), now: ws.world.now, realDate: realDateOf(Date.now()) }));
  return runningSession(ws.log);
}

/**
 * Die laufende Session beenden. Gibt sie zurück – mit `undo`, das sie fortsetzt, solange inzwischen keine
 * andere läuft. Null, wenn keine lief.
 */
export function finishSession(ws: Workspace): { session: Session; undo: () => void } | null {
  const session = runningSession(ws.log);
  if (!session) return null;
  ws.setLog(endSession(ws.log, ws.world.now));
  return {
    session,
    undo: () => {
      if (ws.log.runningId === null) ws.setLog(resumeSession(ws.log, session.id, ws.world.now));
    },
  };
}

/** Eine beendete Session fortsetzen (eine andere laufende endet vorher). */
export function continueSession(ws: Workspace, sessionId: string): void {
  ws.setLog(resumeSession(ws.log, sessionId, ws.world.now));
}

// ── Die Welt ändert sich ───────────────────────────────────────────────────

let pendingLabel: string | undefined;
let pendingTakeBack = false;

/**
 * Zeit oder Ort der Gruppe ändern und dabei den Anlass nennen („Lange Rast“). Ohne Anlass genügt
 * `ws.setWorld` – beim Leiten schreibt `watchWorld` in beiden Fällen mit.
 */
export function passWorld(ws: Workspace, next: World, label?: string): void {
  if (next === ws.world) return;
  pendingLabel = label;
  try {
    ws.setWorld(next);
  } finally {
    pendingLabel = undefined;
  }
}

/**
 * Eine Reise zurücknehmen (Karte): `watchWorld` erfährt so, dass niemand ankommt – auch wenn dabei keine
 * Zeit zurückgeht. Die Mitschrift nimmt die Zeile der Reise zurück, eine Aufstellung wird nicht angeboten.
 */
export function takeBackWorld(ws: Workspace, next: World): void {
  if (next === ws.world) return;
  pendingTakeBack = true;
  try {
    ws.setWorld(next);
  } finally {
    pendingTakeBack = false;
  }
}

/** Uhren, die sich von selbst füllen, auf die Weltzeit stellen; voll gewordene kommen in die Mitschrift. */
function settleClocks(ws: Workspace): void {
  const before = ws.table;
  const after = tickClocks(before, ws.world.now);
  if (after === before) return;
  let log = ws.log;
  for (const c of justFilled(before.clocks, after.clocks)) log = addClockFull(log, logStamp(ws), { id: c.id, name: clockName(c) }, true);
  ws.setTable(after);
  ws.setLog(log);
}

/** Ereignisse des Kalenders, die zwischen zwei Ständen der Welt am (neuen) Ort der Gruppe begonnen haben. */
function eventsStarted(ws: Workspace, before: World, after: World): StartedEvent[] {
  const cal = after.calendar;
  if (!cal || !(after.now > before.now) || ws.events.length === 0) return [];
  const tree = ws.tree();
  return startedEvents(cal, ws.events, before.now, after.now, after.placeId, (place, ancestor) => isInside(tree, place, ancestor)).map((o) => ({
    eventId: o.event.id,
    title: eventTitle(o.event),
    time: occurrenceStart(o),
    pageId: o.event.pageId,
  }));
}

/**
 * Die eine Stelle, an der der Tisch auf die Welt hört (nur beim Leiten): Vergeht Zeit, reist die Gruppe,
 * wechselt ihr Ort oder wird ein Zeitsprung zurückgenommen – gleich ob über die Kopfleiste oder eine
 * Karte –, schreibt die Mitschrift mit und die Uhren laufen mit. Beginnt in der vergangenen Zeit ein Ereignis
 * des Kalenders am Ort der Gruppe, steht auch das in der Mitschrift. Gibt die Funktion zum Beenden zurück.
 *
 * `onOffer`: Wechselt der Ort der Gruppe, meldet der Tisch die Aufstellung, die für den neuen Ort (oder
 * seinen nächsten Vorfahren) gemerkt ist – oder null. Geladen wird nie von allein.
 */
export function watchWorld(ws: Workspace, onOffer?: (setup: Setup | null) => void): () => void {
  let last = ws.world;
  // Seit dem letzten Leiten kann die Zeit im Kalender verstellt worden sein.
  settleClocks(ws);
  return ws.subscribe(() => {
    const before = last;
    const after = ws.world;
    if (after === before) return;
    last = after;
    if (after.now === before.now && after.placeId === before.placeId) return;
    const label = pendingLabel;
    const takeBack = pendingTakeBack;
    // Geht die Zeit zurück, leeren sich Uhren wieder – ihre „voll“-Zeile geht mit dem Sprung.
    const ticked = after.now < before.now ? tickClocks(ws.table, after.now) : ws.table;
    const emptied = ws.table.clocks.filter((c) => isClockFull(c) && !ticked.clocks.some((n) => n.id === c.id && isClockFull(n))).map((c) => c.id);
    const started = eventsStarted(ws, before, after);
    const log = logWorldChange(ws.log, before, after, {
      makeId,
      at: Date.now(),
      titleOf: (id) => {
        const page = ws.get(id);
        return page ? displayTitle(page) : null;
      },
      ...(label ? { label } : {}),
      ...(takeBack ? { takeBack } : {}),
      ...(emptied.length > 0 ? { emptied } : {}),
      ...(started.length > 0 ? { started } : {}),
      // Geht eine Reise zurück, bleiben von ihren Ereigniszeilen nur die, die auch am alten Ort zählen.
      // Ein Ereignis, das es nicht mehr gibt, lässt sich nicht beurteilen – seine Zeile bleibt.
      eventCounts: (eventId) => {
        const event = getEvent(ws.events, eventId);
        if (!event) return true;
        const tree = ws.tree();
        return eventAtPlace(event, after.placeId, (place, ancestor) => isInside(tree, place, ancestor));
      },
    });
    ws.setLog(log);
    if (after.now !== before.now) settleClocks(ws);
    // Ein zurückgenommener Zeitsprung oder eine zurückgenommene Reise stellt nur den alten Ort wieder her – das ist kein Ankommen.
    if (onOffer && after.placeId !== before.placeId) onOffer(after.now < before.now || takeBack ? null : setupOffer(tableNow(ws), ws.tree(), before.placeId, after.placeId));
  });
}

// ── Uhren ──────────────────────────────────────────────────────────────────

/** Neue Uhr am Tisch, gleich als Fläche offen. */
export function addClockOnTable(ws: Workspace, size: number): string {
  const id = makeId();
  changeTable(ws, (t) => openPanel(addClock(t, newClock({ id, size })), makeId(), clockRef(id), fitOptions(t, { activate: true })));
  return id;
}

/**
 * Klick auf ein Feld einer Uhr. Wird sie dadurch voll, kommt eine Zeile in die Mitschrift; nimmt der
 * nächste Klick das Feld gleich wieder zurück, geht die Zeile mit (sofern sie noch die letzte ist).
 */
export function clickClockOnTable(ws: Workspace, clockId: string, n: number): void {
  const before = tableNow(ws);
  const after = clickClock(before, clockId, n, ws.world.now);
  if (after === before) return;
  const was = before.clocks.find((c) => c.id === clockId);
  const now = after.clocks.find((c) => c.id === clockId);
  ws.setTable(after);
  if (!was || !now) return;
  if (justFilled(before.clocks, after.clocks).length > 0) ws.setLog(addClockFull(ws.log, logStamp(ws), { id: clockId, name: clockName(now) }, false));
  else if (isClockFull(was) && !isClockFull(now)) {
    const last = ws.log.entries[ws.log.entries.length - 1];
    if (last && last.kind === 'clock' && last.clockId === clockId && !last.edited) ws.setLog(removeEntry(ws.log, last.id));
  }
}

import { describe, expect, it } from 'vitest';
import { addMapTab, updateMap } from './map';
import { newPage } from './pages';
import { buildTree } from './tree';
import type { Page } from './types';
import {
  activePanel, addClock, allPanels, EVENTS_REF, setUpcoming, UPCOMING_DEFAULT, UPCOMING_MAX_DAYS, blockRef, cellCount, cellRects, changeClock, clampSplit, clearTable, clickClock, clockFilledAt, clockNextIn, clockRef, closePanel,
  EMPTY_TABLE, enterMap, findByRef, findPanel, focusPanel, isClockFull, isShown, justFilled, loadSetup, LOG_REF, mapBack, mapRef, movePanel, newClock,
  browsePanel, canPeekBack, isPeek, keepPanel, peekBackStep, openPanel, openRefFor, overwriteSetup, showScene, pageRef, panelTitle, partyMap, pinTarget, previewRect, pruneTable, removeClock, removeSetup, renameSetup, reorderPanel, retargetPanel,
  resetClock, reviveTable, saveSetup, setBlocksOpen, setColumnSplit, setPageBrief, setPageTab, setRowSplit, setSetupPlace, setupForPlace, setupOffer,
  setupPanelCount, snapPanel, tickClocks, toggleZoom, zoneAt, type Clock, type Setup, type Table,
} from './table';

// Erfundene Welt: Seiten heißen nur A, B, C …
const P = (id: string) => pageRef(id);
/** Öffnet Seiten der Reihe nach; die Fläche heißt wie die Seite. */
const open = (t: Table, ...ids: string[]) => ids.reduce((acc, id) => openPanel(acc, id, P(id)), t);
/** Der Tisch als Bild: Spalten durch „|“, Zellen durch „/“, Reiter durch „+“, vorn liegende mit „*“. */
const show = (t: Table) =>
  t.columns.map((c) => c.cells.map((s) => s.panels.map((p) => (s.panels.length > 1 && p.id === s.active ? `${p.id}*` : p.id)).join('+')).join('/')).join(' | ');

describe('Öffnen', () => {
  it('ein leerer Tisch bekommt eine volle Fläche', () => {
    const t = open(EMPTY_TABLE, 'A');
    expect(show(t)).toBe('A');
    expect(activePanel(t)?.id).toBe('A');
    expect(cellCount(t)).toBe(1);
  });

  it('öffnet daneben: zweite Spalte, dann Zeilen, zuerst in der Spalte, in der nicht gearbeitet wird', () => {
    let t = open(EMPTY_TABLE, 'A', 'B');
    expect(show(t)).toBe('A | B');
    expect(activePanel(t)?.id).toBe('A');
    t = open(t, 'C');
    expect(show(t)).toBe('A | B/C');
    t = open(t, 'D');
    expect(show(t)).toBe('A/D | B/C');
    expect(activePanel(t)?.id).toBe('A');
  });

  it('die fünfte Fläche wird Reiter in der aktiven Zelle', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C', 'D');
    t = focusPanel(t, 'C');
    t = open(t, 'E');
    expect(show(t)).toBe('A/D | B/C+E*');
    expect(activePanel(t)?.id).toBe('E');
    expect(cellCount(t)).toBe(4);
  });

  it('ersetzt nie etwas und holt eine schon offene Seite nur nach vorn', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C', 'D', 'E');
    expect(show(t)).toBe('A+E*/D | B/C');
    const again = openPanel(t, 'neu', pageRef('A', 'reiter'));
    expect(allPanels(again)).toHaveLength(5);
    expect(show(again)).toBe('A*+E/D | B/C');
    t = openPanel(again, 'x', P('C'));
    expect(activePanel(t)?.id).toBe('C');
    expect(findPanel(t, 'x')).toBeNull();
  });

  it('kann als Reiter öffnen und die neue Fläche aktiv machen', () => {
    let t = open(EMPTY_TABLE, 'A');
    t = openPanel(t, 'B', P('B'), { tab: true });
    expect(show(t)).toBe('A+B*');
    t = openPanel(t, 'C', P('C'), { activate: true });
    expect(show(t)).toBe('A+B* | C');
    expect(activePanel(t)?.id).toBe('C');
  });

  it('rastet beim Öffnen gleich in eine Zone ein (Ziehen aus dem Baum)', () => {
    let t = open(EMPTY_TABLE, 'A', 'B');
    t = openPanel(t, 'C', P('C'), { zone: 'left' });
    expect(show(t)).toBe('C | B/A');
    expect(activePanel(t)?.id).toBe('C');
    t = openPanel(t, 'D', P('D'), { zone: { col: 1, row: 0 } });
    expect(show(t)).toBe('C | B+D*/A');
    // Schon offen: dieselbe Fläche wandert.
    t = openPanel(t, 'x', P('A'), { zone: 'tl' });
    expect(show(t)).toBe('A/C | B+D*');
    // Vollbild: liegt daneben, gezeigt wird nur sie.
    t = openPanel(t, 'E', P('E'), { zone: 'full' });
    expect(show(t)).toBe('A/C | B+D*/E');
    expect(t.zoom).toBe('E');
  });

  it('eine Fläche je Sache: Karte, Baustein, Mitschrift, Uhr', () => {
    let t = openPanel(EMPTY_TABLE, '1', mapRef('A', 'k'));
    t = openPanel(t, '2', blockRef('A', 'b'));
    t = openPanel(t, '3', LOG_REF);
    t = openPanel(t, '4', clockRef('u'));
    t = openPanel(t, '5', P('A'));
    expect(allPanels(t).map((p) => p.kind).sort()).toEqual(['block', 'clock', 'log', 'map', 'page']);
    t = openPanel(t, '6', LOG_REF);
    t = openPanel(t, '7', mapRef('A', 'k'));
    t = openPanel(t, '8', blockRef('A', 'b'));
    t = openPanel(t, '9', clockRef('u'));
    expect(allPanels(t)).toHaveLength(5);
    expect(findByRef(t, mapRef('A', 'andere'))).toBeNull();
    expect(findByRef(t, LOG_REF)?.panel.id).toBe('3');
  });
});

describe('Einrasten', () => {
  it('Hälfte: die Fläche wird allein die Spalte, der Rest rückt in die andere', () => {
    let t = open(EMPTY_TABLE, 'A', 'B');
    expect(show(snapPanel(t, 'B', 'left'))).toBe('B | A');
    expect(show(snapPanel(t, 'A', 'left'))).toBe('A | B');
    t = open(t, 'C', 'D');
    expect(show(t)).toBe('A/D | B/C');
    // Vier Viertel, eines wird Hälfte: die verdrängte Spalte wird zeilenweise Reiter.
    t = snapPanel(t, 'C', 'left');
    expect(show(t)).toBe('C | B*+A/D');
    expect(activePanel(t)?.id).toBe('C');
    expect(allPanels(t)).toHaveLength(4);
  });

  it('Hälfte aus einem Stapel heraus', () => {
    let t = openPanel(open(EMPTY_TABLE, 'A'), 'B', P('B'), { tab: true });
    t = snapPanel(t, 'B', 'right');
    expect(show(t)).toBe('A | B');
    t = snapPanel(t, 'B', 'left');
    expect(show(t)).toBe('B | A');
  });

  it('Viertel: eigene Zelle in der Spalte dieser Seite', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C');
    expect(show(t)).toBe('A | B/C');
    t = snapPanel(t, 'C', 'tl');
    expect(show(t)).toBe('C/A | B');
    t = snapPanel(t, 'B', 'bl');
    // Neben nur einer Spalte entsteht eine neue: allein darin ist das Viertel eine Hälfte.
    expect(show(t)).toBe('B | C/A');
    t = open(t, 'D');
    expect(show(t)).toBe('B/D | C/A');
    // Belegte Ecke: was dort lag, wird Reiter in der anderen Zelle der Spalte.
    t = snapPanel(t, 'D', 'tr');
    expect(show(t)).toBe('B | D/A*+C');
    expect(allPanels(t)).toHaveLength(4);
  });

  it('Zellmitte: die Fläche wird dort Reiter; die leere Zelle verschwindet', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C');
    t = snapPanel(t, 'A', { col: 1, row: 1 });
    expect(show(t)).toBe('B/C+A*');
    expect(t.active).toEqual({ col: 0, row: 1 });
    // In die eigene Zelle: nur nach vorn.
    t = focusPanel(t, 'C');
    expect(show(snapPanel(t, 'A', { col: 0, row: 1 }))).toBe('B/C+A*');
    // Eine Zelle, die es nicht gibt: daneben.
    expect(show(snapPanel(t, 'A', { col: 1, row: 1 }))).toBe('B/C | A');
  });

  it('Vollbild ist nur Ansicht: das Raster bleibt', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C');
    const full = snapPanel(t, 'B', 'full');
    expect(show(full)).toBe(show(t));
    expect(full.zoom).toBe('B');
    expect(isShown(full, 'B')).toBe(true);
    expect(isShown(full, 'A')).toBe(false);
    expect(toggleZoom(full, 'B').zoom).toBeNull();
    expect(toggleZoom(t, 'C').zoom).toBe('C');
    // Etwas anderes öffnen, nach vorn holen oder einrasten beendet das Vollbild.
    expect(open(full, 'D').zoom).toBeNull();
    expect(focusPanel(full, 'A').zoom).toBeNull();
    expect(focusPanel(full, 'B').zoom).toBe('B');
    expect(snapPanel(full, 'B', 'left').zoom).toBeNull();
    expect(closePanel(full, 'B').zoom).toBeNull();
    // Mit nur einer Zelle gibt es nichts zu vergrößern.
    t = open(EMPTY_TABLE, 'A');
    expect(toggleZoom(t, 'A').zoom).toBeNull();
    expect(snapPanel(t, 'A', 'full').zoom).toBeNull();
  });

  it('unbekannte Flächen ändern nichts', () => {
    const t = open(EMPTY_TABLE, 'A', 'B');
    expect(snapPanel(t, 'x', 'left')).toBe(t);
    expect(closePanel(t, 'x')).toBe(t);
    expect(focusPanel(t, 'x')).toBe(t);
    expect(movePanel(t, 'x', 'up')).toBe(t);
    expect(toggleZoom(t, 'x')).toBe(t);
    expect(focusPanel(t, 'A')).toBe(t);
  });
});

describe('Tastatur', () => {
  it('links und rechts: Hälfte', () => {
    let t = open(EMPTY_TABLE, 'A', 'B');
    expect(show(movePanel(t, 'A', 'right'))).toBe('B | A');
    expect(movePanel(t, 'A', 'left')).toBe(t);
    t = openPanel(open(EMPTY_TABLE, 'A'), 'B', P('B'), { tab: true });
    expect(show(movePanel(t, 'B', 'left'))).toBe('B | A');
    const alone = open(EMPTY_TABLE, 'A');
    expect(movePanel(alone, 'A', 'right')).toBe(alone);
  });

  it('unten: aus dem Stapel in eine eigene untere Zelle, aus der oberen in die untere', () => {
    let t = openPanel(open(EMPTY_TABLE, 'A'), 'B', P('B'), { tab: true });
    t = movePanel(t, 'B', 'down');
    expect(show(t)).toBe('A/B');
    expect(activePanel(t)?.id).toBe('B');
    expect(movePanel(t, 'B', 'down')).toBe(t);
    t = movePanel(t, 'A', 'down');
    expect(show(t)).toBe('B+A*');
    t = movePanel(t, 'A', 'down');
    expect(show(t)).toBe('B/A');
  });

  it('oben: aus der unteren Zelle in die obere, aus dem Stapel in eine eigene obere, sonst Vollbild', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C');
    expect(show(t)).toBe('A | B/C');
    t = movePanel(t, 'C', 'up');
    expect(show(t)).toBe('A | B+C*');
    t = movePanel(t, 'C', 'up');
    expect(show(t)).toBe('A | C/B');
    t = movePanel(t, 'C', 'up');
    expect(t.zoom).toBe('C');
    expect(movePanel(t, 'C', 'up')).toBe(t);
    t = movePanel(t, 'C', 'down');
    expect(t.zoom).toBeNull();
    expect(show(t)).toBe('A | C/B');
    // Links/rechts aus dem Vollbild heraus rastet ein.
    const zoomed = movePanel(t, 'A', 'up');
    expect(zoomed.zoom).toBe('A');
    expect(movePanel(zoomed, 'A', 'left').zoom).toBeNull();
    expect(show(movePanel(zoomed, 'A', 'right'))).toBe('C/B | A');
  });
});

describe('Schließen', () => {
  it('rückt nach: leere Zellen und Spalten verschwinden', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C', 'D');
    t = closePanel(t, 'A');
    expect(show(t)).toBe('D | B/C');
    expect(activePanel(t)?.id).toBe('D');
    t = closePanel(t, 'D');
    expect(show(t)).toBe('B/C');
    t = closePanel(closePanel(t, 'B'), 'C');
    expect(show(t)).toBe('');
    expect(t.columns).toEqual([]);
  });

  it('im Stapel kommt der Nachbar nach vorn; die aktive Zelle bleibt bei ihrer Fläche', () => {
    let t = open(EMPTY_TABLE, 'A');
    for (const id of ['B', 'C']) t = openPanel(t, id, P(id), { tab: true });
    expect(show(t)).toBe('A+B+C*');
    expect(show(closePanel(t, 'C'))).toBe('A+B*');
    expect(show(closePanel(focusPanel(t, 'A'), 'A'))).toBe('B*+C');
    t = open(t, 'D');
    t = focusPanel(t, 'D');
    t = closePanel(t, 'B');
    expect(activePanel(t)?.id).toBe('D');
    expect(show(clearTable(t))).toBe('');
  });

  it('Reiter lassen sich umordnen', () => {
    let t = open(EMPTY_TABLE, 'A');
    for (const id of ['B', 'C']) t = openPanel(t, id, P(id), { tab: true });
    expect(show(reorderPanel(t, 'C', 0))).toBe('C*+A+B');
    expect(show(reorderPanel(t, 'A', 9))).toBe('B+C*+A');
    expect(reorderPanel(t, 'A', 0)).toBe(t);
  });
});

describe('Teilungen', () => {
  it('bleiben in Grenzen', () => {
    expect(clampSplit(0.05)).toBe(0.2);
    expect(clampSplit(0.95)).toBe(0.8);
    expect(clampSplit(Number.NaN)).toBe(0.5);
    // 1000 Bildpunkte breit, keine Seite unter 280.
    expect(clampSplit(0.2, 1000)).toBeCloseTo(0.28);
    expect(clampSplit(0.9, 1000)).toBeCloseTo(0.72);
    // Zu klein für zwei Flächen in Mindestgröße: halbe-halbe.
    expect(clampSplit(0.3, 500)).toBe(0.5);
  });

  it('Spaltenbreite und Zeilenhöhe je Spalte', () => {
    let t = open(EMPTY_TABLE, 'A', 'B', 'C');
    t = setColumnSplit(t, 0.6);
    t = setRowSplit(t, 1, 0.3);
    expect(t.split).toBe(0.6);
    expect(t.columns[1]?.split).toBe(0.3);
    expect(setColumnSplit(t, 0.6)).toBe(t);
    expect(setRowSplit(t, 5, 0.4)).toBe(t);
    const r = cellRects(t);
    expect(r).toHaveLength(3);
    expect(r[0]).toEqual({ col: 0, row: 0, x: 0, y: 0, w: 0.6, h: 1 });
    expect(r[1]).toMatchObject({ col: 1, row: 0, x: 0.6, y: 0, h: 0.3 });
    expect(r[1]?.w).toBeCloseTo(0.4);
    expect(r[2]).toMatchObject({ col: 1, row: 1, y: 0.3 });
    expect(r[2]?.h).toBeCloseTo(0.7);
    expect(cellRects(open(EMPTY_TABLE, 'A'))).toEqual([{ col: 0, row: 0, x: 0, y: 0, w: 1, h: 1 }]);
  });

  it('die Maus meint Ränder, Ecken oder eine Zelle', () => {
    expect(zoneAt(EMPTY_TABLE, 0.5, 0.5)).toBe('full');
    const t = open(EMPTY_TABLE, 'A', 'B', 'C');
    expect(zoneAt(t, 0.02, 0.5)).toBe('left');
    expect(zoneAt(t, 0.98, 0.5)).toBe('right');
    expect(zoneAt(t, 0.02, 0.1)).toBe('tl');
    expect(zoneAt(t, 0.98, 0.1)).toBe('tr');
    expect(zoneAt(t, 0.02, 0.9)).toBe('bl');
    expect(zoneAt(t, 0.98, 0.9)).toBe('br');
    expect(zoneAt(t, 0.5, 0.03)).toBe('full');
    expect(zoneAt(t, 0.3, 0.5)).toEqual({ col: 0, row: 0 });
    expect(zoneAt(t, 0.7, 0.3)).toEqual({ col: 1, row: 0 });
    expect(zoneAt(t, 0.7, 0.97)).toEqual({ col: 1, row: 1 });
    expect(zoneAt(t, -3, 0.5)).toBe('left');
  });

  it('die Vorschau zeigt, wo die Fläche landet', () => {
    const t = open(EMPTY_TABLE, 'A', 'B', 'C');
    expect(previewRect(t, 'C', 'left')).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(previewRect(t, 'A', 'full')).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(previewRect(t, 'C', 'tl')).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
    expect(previewRect(t, null, 'bl')).toEqual({ x: 0, y: 0.5, w: 0.5, h: 0.5 });
    expect(previewRect(t, null, { col: 1, row: 1 })).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(previewRect(EMPTY_TABLE, null, 'tr')).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    // Auch wenn die Mitschrift schon offen ist, zählt die Vorschau als neue Fläche.
    const withLog = openPanel(t, 'L', LOG_REF, { tab: true });
    expect(previewRect(withLog, null, 'right')).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(allPanels(withLog)).toHaveLength(4);
  });
});

// ── Seiten für Bezüge ──────────────────────────────────────────────────────

const page = (id: string, parentId: string | null = null, patch: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId, order: 0, now: 1, title: `Seite ${id}` }), ...patch });
const withMap = (p: Page, tabId: string, name = 'Karte'): Page => updateMap(addMapTab(p, tabId, name), tabId, (m) => ({ ...m, file: 'bild.png', width: 100, height: 100 }));
const lookup = (...pages: Page[]) => {
  const byId = new Map(pages.map((p) => [p.id, p]));
  return (id: string) => byId.get(id);
};

describe('Ansicht einer Fläche', () => {
  it('Reiter, „kurz“ und Bausteine einer Seitenfläche', () => {
    let t = open(EMPTY_TABLE, 'A');
    expect(findPanel(t, 'A')?.panel).toMatchObject({ kind: 'page', tabId: null, brief: false, blocksOpen: true });
    t = setBlocksOpen(setPageBrief(setPageTab(t, 'A', 'r1'), 'A', true), 'A', false);
    expect(findPanel(t, 'A')?.panel).toMatchObject({ tabId: 'r1', brief: true, blocksOpen: false });
    expect(setPageBrief(t, 'A', true)).toBe(t);
    expect(setPageTab(t, 'x', null)).toBe(t);
  });

  it('eine Kartenfläche wechselt in eine andere Karte und findet zurück', () => {
    let t = openPanel(EMPTY_TABLE, 'K', mapRef('A', 'k1'));
    t = enterMap(t, 'K', { pageId: 'B', tabId: 'k2' });
    t = enterMap(t, 'K', { pageId: 'C', tabId: 'k3' });
    expect(findPanel(t, 'K')?.panel).toMatchObject({ pageId: 'C', tabId: 'k3', back: [{ pageId: 'A', tabId: 'k1' }, { pageId: 'B', tabId: 'k2' }] });
    expect(enterMap(t, 'K', { pageId: 'C', tabId: 'k3' })).toBe(t);
    t = mapBack(t, 'K');
    expect(findPanel(t, 'K')?.panel).toMatchObject({ pageId: 'B', tabId: 'k2', back: [{ pageId: 'A', tabId: 'k1' }] });
    t = mapBack(mapBack(t, 'K'), 'K');
    expect(findPanel(t, 'K')?.panel).toMatchObject({ pageId: 'A', tabId: 'k1', back: [] });
  });

  it('dieselbe Karte liegt nie in zwei Kartenflächen: die vorhandene kommt nach vorn', () => {
    let t = openPanel(EMPTY_TABLE, 'K1', mapRef('A', 'k1'));
    t = openPanel(t, 'K2', mapRef('B', 'k2'));
    expect(activePanel(t)?.id).toBe('K1');
    // Pin in K1 führt zur Karte, die K2 schon zeigt.
    const jumped = enterMap(t, 'K1', { pageId: 'B', tabId: 'k2' });
    expect(findPanel(jumped, 'K1')?.panel).toMatchObject({ pageId: 'A', tabId: 'k1', back: [] });
    expect(activePanel(jumped)?.id).toBe('K2');
    // K1 wechselt weiter, die erste Karte öffnet neu in K3 – „Zurück“ in K1 führt dann zu K3.
    t = enterMap(t, 'K1', { pageId: 'C', tabId: 'k3' });
    t = openPanel(t, 'K3', mapRef('A', 'k1'));
    const back = mapBack(t, 'K1');
    expect(findPanel(back, 'K1')?.panel).toMatchObject({ pageId: 'C', tabId: 'k3', back: [] });
    expect(activePanel(back)?.id).toBe('K3');
    // Speichern und Laden lässt alle drei Flächen stehen.
    for (const table of [jumped, back]) expect(allPanels(reviveTable(JSON.parse(JSON.stringify(table)))).map((p) => p.id)).toEqual(allPanels(table).map((p) => p.id));
  });

  it('nennt Flächen beim Namen', () => {
    const a = withMap(page('A', null, { blocks: [{ id: 'm', kind: 'meter', style: 'bar', label: 'Vorrat', value: 1, max: 3 }, { id: 'f', kind: 'fields', rows: [] }] }), 'k', 'Umland');
    const get = lookup(a);
    expect(panelTitle(P('A'), get)).toBe('Seite A');
    expect(panelTitle(mapRef('A', 'k'), get)).toBe('Seite A · Umland');
    expect(panelTitle(blockRef('A', 'm'), get)).toBe('Seite A · Vorrat');
    expect(panelTitle(blockRef('A', 'f'), get)).toBe('Seite A · Felder');
    expect(panelTitle(LOG_REF, get)).toBe('Mitschrift');
    expect(panelTitle(clockRef('u'), get, [newClock({ id: 'u', name: ' Alarm ' })])).toBe('Alarm');
    expect(panelTitle(clockRef('u'), get)).toBe('Uhr');
    expect(panelTitle(P('weg'), get)).toBe('Seite');
  });
});

describe('Tote Bezüge', () => {
  it('lässt Flächen ohne Ziel still weg', () => {
    const a = withMap(page('A', null, { blocks: [{ id: 'b1', kind: 'fields', rows: [] }], tabs: [{ id: 'r1', name: 'Reiter', content: { type: 'doc' } }] }), 'k1');
    const trashed = page('T', null, { deletedAt: 5 });
    let t: Table = addClock(EMPTY_TABLE, newClock({ id: 'u' }));
    t = openPanel(t, '1', pageRef('A', 'r1'));
    t = openPanel(t, '2', P('T'));
    t = openPanel(t, '3', P('fehlt'));
    t = openPanel(t, '4', mapRef('A', 'k1'));
    t = openPanel(t, '5', mapRef('A', 'r1'), { tab: true });
    t = openPanel(t, '6', blockRef('A', 'b1'), { tab: true });
    t = openPanel(t, '7', blockRef('A', 'fort'), { tab: true });
    t = openPanel(t, '8', clockRef('u'), { tab: true });
    t = openPanel(t, '9', clockRef('keine'), { tab: true });
    t = openPanel(t, '10', LOG_REF, { tab: true });
    const get = lookup(a, trashed);
    const pruned = pruneTable(t, get);
    expect(allPanels(pruned).map((p) => p.id).sort()).toEqual(['1', '10', '4', '6', '8']);
    expect(cellCount(pruned)).toBe(2);
    expect(pruneTable(pruned, get)).toBe(pruned);
    // Der Reiter der Seite ist weg: die Fläche bleibt und zeigt den ersten.
    const noTab = pruneTable(pruned, lookup({ ...a, tabs: a.tabs.filter((x) => x.id !== 'r1') }));
    expect(findPanel(noTab, '1')?.panel).toMatchObject({ kind: 'page', tabId: null });
  });

  it('eine Kartenfläche fällt auf die letzte Karte zurück, die es noch gibt', () => {
    const a = withMap(page('A'), 'k1');
    const b = withMap(page('B'), 'k2');
    let t = openPanel(EMPTY_TABLE, 'K', mapRef('A', 'k1'));
    t = enterMap(enterMap(t, 'K', { pageId: 'B', tabId: 'k2' }), 'K', { pageId: 'C', tabId: 'k3' });
    const back = pruneTable(t, lookup(a, b));
    expect(findPanel(back, 'K')?.panel).toMatchObject({ pageId: 'B', tabId: 'k2', back: [{ pageId: 'A', tabId: 'k1' }] });
    expect(findPanel(pruneTable(t, lookup(a)), 'K')?.panel).toMatchObject({ pageId: 'A', back: [] });
    expect(allPanels(pruneTable(t, lookup()))).toEqual([]);
  });

  it('findet die Karte der Gruppe beim Ort oder beim nächsten Vorfahren', () => {
    const land = withMap(page('land'), 'kl');
    const stadt = page('stadt', 'land');
    const haus = page('haus', 'stadt');
    const tree = buildTree([land, stadt, haus]);
    expect(partyMap(tree, 'haus')).toEqual({ pageId: 'land', tabId: 'kl' });
    expect(partyMap(tree, 'land')).toEqual({ pageId: 'land', tabId: 'kl' });
    expect(partyMap(buildTree([withMap(stadt, 'ks'), land, haus]), 'haus')).toEqual({ pageId: 'stadt', tabId: 'ks' });
    expect(partyMap(tree, null)).toBeNull();
    expect(partyMap(tree, 'fehlt')).toBeNull();
    expect(partyMap(buildTree([stadt, haus]), 'haus')).toBeNull();
    // Ein Kartenreiter ohne Bild zählt nicht.
    expect(partyMap(buildTree([addMapTab(page('leer'), 'k', 'Karte')]), 'leer')).toBeNull();
  });

  it('ein Pin öffnet die Karte der Seite, sonst die Seite', () => {
    expect(pinTarget(withMap(page('A'), 'k'))).toEqual({ map: { pageId: 'A', tabId: 'k' } });
    expect(pinTarget(page('B'))).toEqual({ pageId: 'B' });
  });
});

describe('Uhren', () => {
  const base = addClock(EMPTY_TABLE, newClock({ id: 'u', name: 'Alarm', size: 4 }));
  const filled = (t: Table) => t.clocks[0]?.filled;

  it('entstehen mit 2 bis 12 Feldern', () => {
    expect(newClock({ id: 'a' })).toEqual({ id: 'a', name: '', size: 4, filled: 0, auto: null });
    expect(newClock({ id: 'a', size: 1 }).size).toBe(2);
    expect(newClock({ id: 'a', size: 40 }).size).toBe(12);
    expect(addClock(base, newClock({ id: 'u' }))).toBe(base);
  });

  it('Klick füllt bis zum Feld; erneuter Klick auf das letzte nimmt eins zurück', () => {
    let t = clickClock(base, 'u', 3, 0);
    expect(filled(t)).toBe(3);
    t = clickClock(t, 'u', 3, 0);
    expect(filled(t)).toBe(2);
    t = clickClock(t, 'u', 9, 0);
    expect(filled(t)).toBe(4);
    expect(isClockFull(t.clocks[0] as Clock)).toBe(true);
    expect(justFilled(base.clocks, t.clocks).map((c) => c.id)).toEqual(['u']);
    expect(justFilled(t.clocks, t.clocks)).toEqual([]);
    expect(filled(resetClock(t, 'u', 0))).toBe(0);
    expect(clickClock(t, 'fehlt', 1, 0)).toBe(t);
  });

  it('ändert Namen und Felderzahl', () => {
    let t = clickClock(base, 'u', 4, 0);
    t = changeClock(t, 'u', { name: 'Wache', size: 3 }, 0);
    expect(t.clocks[0]).toMatchObject({ name: 'Wache', size: 3, filled: 3 });
    expect(changeClock(t, 'u', { size: 99 }, 0).clocks[0]?.size).toBe(12);
  });

  it('füllt sich von selbst mit der Weltzeit und leert sich beim Zurücknehmen', () => {
    let t = clickClock(base, 'u', 1, 1000);
    t = changeClock(t, 'u', { every: 30 }, 1000);
    expect(t.clocks[0]?.auto).toEqual({ every: 30, from: 1000, base: 1 });
    expect(tickClocks(t, 1000)).toBe(t);
    expect(tickClocks(t, 1029)).toBe(t);
    const later = tickClocks(t, 1065);
    expect(filled(later)).toBe(3);
    expect(justFilled(t.clocks, later.clocks)).toEqual([]);
    const full = tickClocks(later, 1500);
    expect(filled(full)).toBe(4);
    expect(justFilled(later.clocks, full.clocks).map((c) => c.id)).toEqual(['u']);
    // Zeitsprung zurückgenommen.
    expect(filled(tickClocks(full, 1065))).toBe(3);
    expect(filled(tickClocks(full, 1000))).toBe(1);
    // Vor den Beginn der Zählung geht es nicht unter den von Hand gesetzten Stand.
    expect(filled(tickClocks(full, 10))).toBe(1);
  });

  it('ein Klick von Hand gilt ab jetzt; die Uhr zählt von dort weiter', () => {
    let t = changeClock(base, 'u', { every: 60 }, 0);
    t = tickClocks(t, 130);
    expect(filled(t)).toBe(2);
    t = clickClock(t, 'u', 1, 130);
    expect(t.clocks[0]).toMatchObject({ filled: 1, auto: { every: 60, from: 130, base: 1 } });
    expect(filled(tickClocks(t, 189))).toBe(1);
    expect(filled(tickClocks(t, 190))).toBe(2);
    expect(clockFilledAt(t.clocks[0] as Clock, 400)).toBe(4);
    // Abschalten: nur noch von Hand.
    t = changeClock(t, 'u', { every: null }, 190);
    expect(t.clocks[0]?.auto).toBeNull();
    expect(tickClocks(t, 9999)).toBe(t);
    expect(changeClock(t, 'u', { every: 0 }, 0).clocks[0]?.auto).toBeNull();
  });

  it('nennt die Zeit bis zum nächsten Feld', () => {
    let t = addClock(EMPTY_TABLE, newClock({ id: 'u', size: 2 }));
    expect(clockNextIn(t.clocks[0] as Clock, 100)).toBeNull();
    t = changeClock(t, 'u', { every: 60 }, 100);
    expect(clockNextIn(t.clocks[0] as Clock, 100)).toBe(60);
    expect(clockNextIn(t.clocks[0] as Clock, 145)).toBe(15);
    expect(clockNextIn(t.clocks[0] as Clock, 160)).toBe(60);
    // Voll: nichts kommt mehr.
    expect(clockNextIn(t.clocks[0] as Clock, 220)).toBeNull();
  });

  it('Löschen schließt die Fläche der Uhr', () => {
    let t = open(base, 'A');
    t = openPanel(t, 'U', clockRef('u'));
    expect(show(t)).toBe('A | U');
    t = removeClock(t, 'u');
    expect(t.clocks).toEqual([]);
    expect(show(t)).toBe('A');
    expect(removeClock(t, 'u')).toBe(t);
  });
});

describe('Aufstellungen', () => {
  const a = page('A');
  const b = page('B');
  const get = lookup(a, b);

  it('merken, laden, überschreiben, umbenennen, löschen', () => {
    let t = setColumnSplit(open(EMPTY_TABLE, 'A', 'B'), 0.3);
    t = saveSetup(t, { id: 's1', name: ' Markt ' });
    expect(t.setups[0]).toMatchObject({ id: 's1', name: 'Markt', placeId: null });
    expect(saveSetup(t, { id: 's1', name: 'doppelt' })).toBe(t);
    const cleared = clearTable(t);
    expect(show(cleared)).toBe('');
    const loaded = loadSetup(cleared, 's1', get);
    expect(show(loaded)).toBe('A | B');
    expect(loaded.split).toBe(0.3);
    expect(loaded.setups).toHaveLength(1);
    let next = overwriteSetup(closePanel(loaded, 'B'), 's1');
    expect(show(loadSetup(clearTable(next), 's1', get))).toBe('A');
    next = renameSetup(next, 's1', '  ');
    expect(next.setups[0]?.name).toBe('Aufstellung');
    next = setSetupPlace(renameSetup(next, 's1', 'Hafen'), 's1', 'A');
    expect(next.setups[0]).toMatchObject({ name: 'Hafen', placeId: 'A' });
    expect(removeSetup(next, 's1').setups).toEqual([]);
    expect(removeSetup(next, 'x')).toBe(next);
    expect(loadSetup(next, 'x', get)).toBe(next);
  });

  it('lässt beim Laden aus, was es nicht mehr gibt', () => {
    let t: Table = addClock(EMPTY_TABLE, newClock({ id: 'u' }));
    t = open(t, 'A', 'B');
    t = openPanel(t, 'U', clockRef('u'));
    t = openPanel(t, 'L', LOG_REF);
    t = saveSetup(t, { id: 's', name: 'Alles' });
    expect(show(t)).toBe('A/L | B/U');
    expect(setupPanelCount(t.setups[0] as Setup, get, t.clocks)).toBe(4);
    const later = removeClock(clearTable(t), 'u');
    const loaded = loadSetup(later, 's', lookup(a, { ...b, deletedAt: 3 }));
    expect(show(loaded)).toBe('A/L');
    expect(setupPanelCount(later.setups[0] as Setup, lookup(a), later.clocks)).toBe(2);
    // Die gemerkte Aufstellung selbst bleibt unberührt.
    expect(allPanels((loaded.setups[0] as Setup).layout)).toHaveLength(4);
  });

  it('findet die Aufstellung für einen Ort oder seinen nächsten Vorfahren', () => {
    const land = page('land');
    const stadt = page('stadt', 'land');
    const haus = page('haus', 'stadt');
    const tree = buildTree([land, stadt, haus, page('fern')]);
    let t = open(EMPTY_TABLE, 'A');
    t = saveSetup(t, { id: 's-land', name: 'Land', placeId: 'land' });
    t = saveSetup(t, { id: 's-frei', name: 'Frei' });
    expect(setupForPlace(t.setups, tree, 'haus')?.id).toBe('s-land');
    expect(setupForPlace(t.setups, tree, 'fern')).toBeNull();
    expect(setupForPlace(t.setups, tree, null)).toBeNull();
    t = saveSetup(t, { id: 's-stadt', name: 'Stadt', placeId: 'stadt' });
    expect(setupForPlace(t.setups, tree, 'haus')?.id).toBe('s-stadt');
    expect(setupForPlace(t.setups, tree, 'land')?.id).toBe('s-land');
    t = saveSetup(t, { id: 's-stadt2', name: 'Stadt bei Nacht', placeId: 'stadt' });
    expect(setupForPlace(t.setups, tree, 'stadt')?.id).toBe('s-stadt2');
  });

  it('bietet eine Aufstellung nur an, wenn der Ort wechselt und der Tisch anders steht', () => {
    const tree = buildTree([page('land'), page('stadt', 'land'), page('fern')]);
    const t = saveSetup(open(EMPTY_TABLE, 'A'), { id: 's', name: 'Land', placeId: 'land' });
    const other = open(t, 'B');
    expect(setupOffer(other, tree, 'fern', 'stadt')?.id).toBe('s');
    expect(setupOffer(other, tree, 'stadt', 'stadt')).toBeNull();
    expect(setupOffer(other, tree, 'stadt', null)).toBeNull();
    expect(setupOffer(other, tree, 'stadt', 'fern')).toBeNull();
    // Steht der Tisch schon so, gibt es nichts anzubieten.
    expect(setupOffer(t, tree, 'fern', 'stadt')).toBeNull();
  });
});

describe('reviveTable', () => {
  it('eine gebrochene aktive Zelle lässt das Öffnen nicht scheitern', () => {
    const t = open(EMPTY_TABLE, 'A', 'B', 'C', 'D');
    for (const active of [{ col: 0.5, row: 0.5 }, { col: 1.7, row: 0.2 }, { col: 'x', row: null }, { col: Infinity, row: -3 }]) {
      const read = reviveTable({ ...JSON.parse(JSON.stringify(t)), active });
      expect(Number.isInteger(read.active.col) && Number.isInteger(read.active.row)).toBe(true);
      expect(activePanel(read)).not.toBeNull();
    }
    const setups = reviveTable({ setups: [{ id: 's', name: 'Probe', layout: { ...JSON.parse(JSON.stringify(t)), active: { col: 0.5, row: 0 } } }] }).setups;
    expect(allPanels((setups[0] as Setup).layout)).toHaveLength(4);
  });

  it('liest einen gespeicherten Tisch unverändert', () => {
    let t: Table = addClock(EMPTY_TABLE, newClock({ id: 'u', name: 'Alarm', size: 6 }));
    t = changeClock(clickClock(t, 'u', 2, 50), 'u', { every: 20 }, 50);
    t = open(t, 'A', 'B', 'C');
    t = openPanel(t, 'K', mapRef('A', 'k'), { tab: true });
    t = enterMap(t, 'K', { pageId: 'B', tabId: 'k2' });
    t = openPanel(t, 'U', clockRef('u'));
    t = setRowSplit(setColumnSplit(t, 0.35), 1, 0.6);
    t = saveSetup(t, { id: 's', name: 'Probe', placeId: 'A' });
    t = toggleZoom(t, 'B');
    expect(t.zoom).toBe('B');
    expect(reviveTable(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it('gibt bei Unlesbarem einen leeren Tisch', () => {
    for (const raw of [null, undefined, 3, 'x', [], {}, { columns: 'nein' }]) expect(reviveTable(raw)).toEqual(EMPTY_TABLE);
  });

  it('repariert Beschädigtes: zu viele Spalten und Zellen, Doppeltes, falsche Werte', () => {
    const p = (id: string, pageId = id) => ({ id, kind: 'page', pageId });
    const t = reviveTable({
      columns: [
        { cells: [{ panels: [p('1'), p('1'), p('dup', '1'), { id: 'x', kind: 'unbekannt' }, null], active: 'fehlt' }, { panels: [] }, { panels: [p('2')] }, { panels: [p('3')] }], split: 7 },
        { cells: [{ panels: [{ id: 'm', kind: 'map', pageId: 'A', tabId: 'k', back: [{ pageId: 'B' }, { pageId: 'B', tabId: 'k2' }] }] }] },
        { cells: [{ panels: [{ id: 'l', kind: 'log' }, { id: 'c', kind: 'clock' }, { id: 'b', kind: 'block', pageId: 'A' }] }] },
        'kaputt',
      ],
      split: 'breit',
      active: { col: 9, row: 9 },
      zoom: 'fehlt',
      clocks: [{ id: 'u', size: 99, filled: -3, auto: { every: 0 } }, { id: 'u' }, { name: 'ohne id' }, { id: 'v', size: 3, filled: 9, auto: { every: 15, from: 100, base: 1 } }],
      setups: [{ id: 's', name: '', placeId: 5, layout: { columns: [{ cells: [{ panels: [p('9')], active: '9' }] }] } }, { id: 's' }, 'x'],
    });
    expect(show(t)).toBe('1/2+3* | m+l*');
    expect(t.columns[0]?.split).toBe(0.8);
    expect(t.split).toBe(0.5);
    expect(t.active).toEqual({ col: 1, row: 0 });
    expect(t.zoom).toBeNull();
    expect(findPanel(t, '1')?.panel).toEqual({ id: '1', kind: 'page', pageId: '1', tabId: null, brief: false, blocksOpen: true });
    expect(findPanel(t, 'm')?.panel).toMatchObject({ back: [{ pageId: 'B', tabId: 'k2' }] });
    expect(t.clocks).toEqual([
      { id: 'u', name: '', size: 12, filled: 0, auto: null },
      { id: 'v', name: '', size: 3, filled: 3, auto: { every: 15, from: 100, base: 1 } },
    ]);
    expect(t.setups).toHaveLength(1);
    expect(t.setups[0]).toMatchObject({ id: 's', name: 'Aufstellung', placeId: null });
    expect(show({ ...EMPTY_TABLE, ...(t.setups[0] as Setup).layout })).toBe('9');
    // Was gelesen wurde, lässt sich gleich weiterbenutzen.
    expect(show(openPanel(t, 'neu', pageRef('N')))).toBe('1/2+3* | m+l*/neu');
  });
});

describe('Anstehende Ereignisse', () => {
  it('ist eine Fläche wie die Mitschrift: es gibt sie einmal', () => {
    let t = openPanel(open(EMPTY_TABLE, 'A'), 'e', EVENTS_REF);
    t = openPanel(t, 'e2', EVENTS_REF);
    expect(show(t)).toBe('A | e');
    expect(panelTitle(EVENTS_REF, () => undefined)).toBe('Anstehende Ereignisse');
    // Sie hängt an keiner Seite – beim Aufräumen bleibt sie.
    expect(show(pruneTable(t, () => undefined))).toBe('e');
    t = saveSetup(t, { id: 's', name: 'Probe' });
    expect(setupPanelCount(t.setups[0] as Setup, () => undefined, [])).toBe(1);
  });

  it('merkt Vorschau und „auch andere Orte“ am Tisch', () => {
    expect(EMPTY_TABLE.upcoming).toEqual({ days: 7, elsewhere: false });
    let t = setUpcoming(EMPTY_TABLE, { days: 3 });
    expect(t.upcoming).toEqual({ days: 3, elsewhere: false });
    expect(setUpcoming(t, { days: 3 })).toBe(t);
    t = setUpcoming(t, { elsewhere: true });
    expect(t.upcoming).toEqual({ days: 3, elsewhere: true });
    expect(setUpcoming(t, { days: -4 }).upcoming.days).toBe(0);
    expect(setUpcoming(t, { days: 2.6 }).upcoming.days).toBe(3);
    expect(setUpcoming(t, { days: 1e9 }).upcoming.days).toBe(UPCOMING_MAX_DAYS);
    expect(setUpcoming(t, { days: Number.NaN }).upcoming.days).toBe(UPCOMING_DEFAULT.days);
    // Aufstellungen laden ändert die Einstellung nicht.
    const saved = saveSetup(openPanel(t, 'e', EVENTS_REF), { id: 's', name: 'Probe' });
    expect(loadSetup(setUpcoming(clearTable(saved), { days: 9 }), 's', () => undefined).upcoming.days).toBe(9);
  });

  it('liest Gespeichertes; ältere Tische ohne die Einstellung bekommen die Vorgabe', () => {
    const panels = { columns: [{ cells: [{ panels: [{ id: 'e', kind: 'events' }, { id: 'e2', kind: 'events' }], active: 'e' }] }] };
    const old = reviveTable(panels);
    expect(show(old)).toBe('e');
    expect(old.upcoming).toEqual(UPCOMING_DEFAULT);
    expect(reviveTable({ ...panels, upcoming: { days: 14.2, elsewhere: true } }).upcoming).toEqual({ days: 14, elsewhere: true });
    expect(reviveTable({ ...panels, upcoming: { days: 'viel', elsewhere: 1 } }).upcoming).toEqual(UPCOMING_DEFAULT);
    expect(reviveTable({ ...panels, upcoming: 'kaputt' }).upcoming).toEqual(UPCOMING_DEFAULT);
    expect(reviveTable(JSON.parse(JSON.stringify(setUpcoming(old, { days: 2, elsewhere: true })))).upcoming).toEqual({ days: 2, elsewhere: true });
  });
});

describe('Öffnen am Tisch mit Ort und Mitschrift', () => {
  it('ein Kartenreiter mit Karte wird eine Kartenfläche, alles andere eine Seitenfläche', () => {
    const p = withMap({ ...page('A'), tabs: [{ id: 'text', name: 'Notizen', content: { type: 'doc' } }] }, 'k');
    expect(openRefFor(p, 'k')).toEqual(mapRef('A', 'k'));
    expect(openRefFor(p, null)).toEqual(pageRef('A'));
    expect(openRefFor(p, 'text')).toEqual(pageRef('A', 'text'));
    expect(openRefFor(addMapTab(page('B'), 'leer', 'Karte'), 'leer')).toEqual(pageRef('B', 'leer'));
    expect(openRefFor(p, 'gibt-es-nicht')).toEqual(pageRef('A', 'gibt-es-nicht'));
  });

  it('tauscht, was eine Fläche zeigt, an Ort und Stelle – oder holt eine schon offene nach vorn', () => {
    const t = open(EMPTY_TABLE, 'A', 'B');
    const swapped = retargetPanel(t, 'A', P('C'));
    expect(show(swapped)).toBe('A | B');
    const a = findPanel(swapped, 'A')?.panel;
    expect(a?.kind === 'page' ? a.pageId : null).toBe('C');
    expect(activePanel(swapped)?.id).toBe('A');

    const fronted = retargetPanel(t, 'A', P('B'));
    expect(activePanel(fronted)?.id).toBe('B');
    expect(findPanel(fronted, 'A')?.panel).toEqual(findPanel(t, 'A')?.panel);

    expect(retargetPanel(t, 'unbekannt', P('C'))).toBe(t);
  });
});

describe('Blättern am Tisch (Vorschau)', () => {
  const pageOf = (t: Table, id: string) => {
    const p = findPanel(t, id)?.panel;
    return p?.kind === 'page' ? p.pageId : null;
  };

  it('die erste Seite auf einem leeren Tisch wird die Vorschau, die nächste ersetzt sie an Ort und Stelle', () => {
    let t = browsePanel(EMPTY_TABLE, 'v', P('A'), null);
    expect(show(t)).toBe('v');
    expect(t.peekId).toBe('v');
    t = browsePanel(t, 'w', P('B'), null);
    expect(show(t)).toBe('v');
    expect(pageOf(t, 'v')).toBe('B');
    expect(findPanel(t, 'w')).toBeNull();
  });

  it('neben einer festen Fläche: Vorschau daneben, danach immer dieselbe', () => {
    let t = open(EMPTY_TABLE, 'S');
    for (const [i, id] of ['A', 'B', 'C', 'D', 'E'].entries()) t = browsePanel(t, `n${i}`, P(id), 'S');
    expect(show(t)).toBe('S | n0');
    expect(pageOf(t, 'n0')).toBe('E');
    expect(activePanel(t)?.id).toBe('n0');
  });

  it('holt eine schon offene Seite nur nach vorn – nichts doppelt', () => {
    let t = browsePanel(open(EMPTY_TABLE, 'S'), 'v', P('A'), 'S');
    t = browsePanel(t, 'x', P('S'), 'S');
    expect(show(t)).toBe('S | v');
    expect(activePanel(t)?.id).toBe('S');
    expect(pageOf(t, 'v')).toBe('A');
  });

  it('eine Karte wird nie Vorschau – sie bleibt mit Reise und Route stehen', () => {
    let t = browsePanel(open(EMPTY_TABLE, 'S'), 'K', mapRef('A', 'k'), 'S');
    expect(t.peekId ?? null).toBeNull();
    t = browsePanel(t, 'v', P('B'), 'S');
    expect(findPanel(t, 'K')?.panel.kind).toBe('map');
    expect(t.peekId).toBe('v');
    t = browsePanel(t, 'w', P('C'), 'S');
    expect(findPanel(t, 'K')?.panel.kind).toBe('map');
    expect(pageOf(t, 'v')).toBe('C');
  });

  it('bei mehreren Zellen ein Reiter – nie über der Szene und nie eine dritte Zelle', () => {
    let t = open(EMPTY_TABLE, 'S', 'K');
    t = focusPanel(t, 'S');
    t = browsePanel(t, 'v', P('A'), 'S');
    expect(show(t)).toBe('S | K+v*');
    expect(cellCount(t)).toBe(2);
    // Ohne Szene in der aktiven Zelle kommt die Vorschau dorthin.
    t = browsePanel(focusPanel(open(EMPTY_TABLE, 'X', 'K'), 'X'), 'v', P('A'), 'S');
    expect(show(t)).toBe('X+v* | K');
  });

  it('behalten, einrasten, verschieben und schließen beenden die Vorschau', () => {
    const t = browsePanel(open(EMPTY_TABLE, 'S'), 'v', P('A'), 'S');
    expect(isPeek(t, 'v')).toBe(true);
    expect(keepPanel(t, 'v').peekId).toBeNull();
    expect(keepPanel(t, 'S')).toBe(t);
    expect(snapPanel(t, 'v', 'left').peekId).toBeNull();
    expect(movePanel(t, 'v', 'left').peekId).toBeNull();
    expect(closePanel(t, 'v').peekId).toBeNull();
    // Etwas anderes einrasten lässt die Vorschau, wie sie ist.
    expect(snapPanel(t, 'S', 'right').peekId).toBe('v');
    // Nach dem Behalten entsteht beim nächsten Blättern eine neue Vorschau.
    const kept = browsePanel(keepPanel(t, 'v'), 'w', P('B'), 'S');
    expect(pageOf(kept, 'v')).toBe('A');
    expect(kept.peekId).toBe('w');
  });

  it('wird gespeichert, aber nie in einer Aufstellung; eine Vorschau ohne Fläche fällt weg', () => {
    const t = browsePanel(open(EMPTY_TABLE, 'S'), 'v', P('A'), 'S');
    expect(reviveTable(JSON.parse(JSON.stringify(t))).peekId).toBe('v');
    expect(reviveTable({ ...JSON.parse(JSON.stringify(t)), peekId: 'weg' }).peekId).toBeNull();
    const saved = saveSetup(t, { id: 's', name: 'Probe' });
    expect('peekId' in (saved.setups[0] as Setup).layout).toBe(false);
    expect(loadSetup(saved, 's', (id) => page(id)).peekId).toBeNull();
    expect(pruneTable(t, (id) => (id === 'A' ? undefined : page(id))).peekId).toBeNull();
  });
});

describe('Szene spielen', () => {
  const pageOf = (t: Table, id: string) => {
    const p = findPanel(t, id)?.panel;
    return p?.kind === 'page' ? p.pageId : null;
  };

  it('die neue Szene kommt dorthin, wo die alte lag – dieselbe Fläche', () => {
    let t = open(EMPTY_TABLE, 'S1', 'K');
    t = showScene(t, 'S2', 'S1', 'neu');
    expect(show(t)).toBe('S1 | K');
    expect(pageOf(t, 'S1')).toBe('S2');
    expect(activePanel(t)?.id).toBe('S1');
  });

  it('liegt die neue Szene schon da, nimmt sie die Fläche der alten – die doppelte geht; sonst eine neue Fläche daneben', () => {
    let t = open(EMPTY_TABLE, 'S1', 'S2');
    t = showScene(t, 'S2', 'S1', 'neu');
    expect(show(t)).toBe('S1');
    expect(pageOf(t, 'S1')).toBe('S2');
    expect(activePanel(t)?.id).toBe('S1');
    // Ohne alte Szene auf dem Tisch kommt die offene nur nach vorn.
    t = showScene(open(EMPTY_TABLE, 'K', 'S2'), 'S2', 'S1', 'neu');
    expect(show(t)).toBe('K | S2');
    expect(activePanel(t)?.id).toBe('S2');
    t = showScene(open(EMPTY_TABLE, 'A'), 'S', null, 'neu');
    expect(show(t)).toBe('A | neu');
    expect(activePanel(t)?.id).toBe('neu');
  });

  it('Vorschau B ansehen, dann B spielen: eine Szenenfläche, keine Vorschau, nichts bleibt liegen', () => {
    let t = open(EMPTY_TABLE, 'A', 'K');
    t = browsePanel(t, 'v', P('B'), 'A');
    expect(t.peekId).toBe('v');
    t = showScene(t, 'B', 'A', 'neu');
    expect(findByRef(t, P('A'))).toBeNull();
    expect(pageOf(t, 'A')).toBe('B');
    expect(findPanel(t, 'v')).toBeNull();
    expect(t.peekId).toBeNull();
  });

  it('eine Vorschau, die zur Szene wird, ist behalten', () => {
    let t = browsePanel(open(EMPTY_TABLE, 'A'), 'v', P('S'), null);
    t = showScene(t, 'S', null, 'neu');
    expect(t.peekId).toBeNull();
    expect(show(t)).toBe('A | v');
  });
});

describe('Vorschau: zurück, behalten, Karte', () => {
  const pageOf = (t: Table, id: string) => {
    const p = findPanel(t, id)?.panel;
    return p?.kind === 'page' ? p.pageId : null;
  };

  it('geht in der Vorschau Schritt für Schritt zurück, ohne andere Flächen zu ändern', () => {
    let t = open(EMPTY_TABLE, 'S');
    t = browsePanel(t, 'v', P('A'), 'S');
    t = browsePanel(t, 'x', P('B'), 'S');
    t = browsePanel(t, 'y', P('C'), 'S');
    expect(pageOf(t, 'v')).toBe('C');
    expect(canPeekBack(t, 'v')).toBe(true);
    t = peekBackStep(t);
    expect(pageOf(t, 'v')).toBe('B');
    t = peekBackStep(t);
    expect(pageOf(t, 'v')).toBe('A');
    expect(canPeekBack(t, 'v')).toBe(false);
    expect(peekBackStep(t)).toEqual({ ...t, peekBack: [] });
    expect(pageOf(t, 'S')).toBe('S');
  });

  it('überspringt beim Zurück Seiten, die schon anderswo liegen, und vergisst den Verlauf mit der Vorschau', () => {
    let t = open(EMPTY_TABLE, 'S');
    t = browsePanel(t, 'v', P('A'), 'S');
    t = browsePanel(t, 'x', P('S2'), 'S');
    t = browsePanel(t, 'y', P('B'), 'S');
    t = openPanel(t, 'S2b', P('S2'));
    t = peekBackStep(t);
    expect(pageOf(t, 'v')).toBe('A');
    t = browsePanel(t, 'z', P('C'), 'S');
    t = keepPanel(t, 'v');
    expect(t.peekBack).toEqual([]);
    expect(canPeekBack(t, 'v')).toBe(false);
  });

  it('eine eben angelegte Seite kommt behalten dazu – die Vorschau bleibt, wie sie ist', () => {
    let t = browsePanel(open(EMPTY_TABLE, 'S'), 'v', P('A'), 'S');
    t = browsePanel(t, 'n', P('Neu'), 'S', { keep: true });
    expect(pageOf(t, 'v')).toBe('A');
    expect(t.peekId).toBe('v');
    expect(findByRef(t, P('Neu'))).not.toBeNull();
    expect(isPeek(t, 'n')).toBe(false);
  });

  it('wer in der Vorschau den Kartenreiter wählt, behält sie', () => {
    let t = browsePanel(open(EMPTY_TABLE, 'S'), 'v', P('A'), 'S');
    t = setPageTab(t, 'v', 'karte', { keep: true });
    expect(t.peekId).toBeNull();
    t = browsePanel(t, 'w', P('B'), 'S');
    expect(pageOf(t, 'v')).toBe('A');
  });
});

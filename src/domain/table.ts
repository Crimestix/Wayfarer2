/**
 * Der Spieltisch: was beim Leiten in der Mitte steht. Reine Daten und Rechnung.
 *
 * Der Tisch baut nichts zweimal – eine Fläche nennt nur, *was* sie zeigt (eine Seite, eine Karte,
 * einen Baustein der Seitenleiste, die Mitschrift, eine Uhr). Der Inhalt bleibt, wo er ist.
 *
 * Aufbau: höchstens zwei Spalten, je höchstens zwei Zellen übereinander. In jeder Zelle liegt ein
 * Stapel von Flächen (Reiter), eine davon vorn. Leere Zellen und Spalten gibt es nicht – das Raster
 * rückt nach.
 */
import { inlineBlock } from './blocks';
import { symbolClick } from './meter';
import { firstMapTab, hasCanvas, isMapTab } from './map';
import { displayTitle, MAIN_TAB_NAME } from './pages';
import { stepLabel } from './scale';
import { ancestors, type TreeIndex } from './tree';
import type { Page } from './types';

// ── Flächen ────────────────────────────────────────────────────────────────

/** Eine Karte: der Kartenreiter einer Seite. */
export interface MapRef {
  pageId: string;
  tabId: string;
}

/** Was eine Fläche zeigt – samt dem wenigen, was nur die Ansicht betrifft. */
export type PanelRef =
  | {
      kind: 'page';
      pageId: string;
      /** Gewählter Reiter der Seite; null = der erste („Übersicht“). */
      tabId: string | null;
      /** „kurz“: nur Titel und Bausteine, der Text ist zugeklappt. */
      brief: boolean;
      /** Bausteine der Seitenleiste aufgeklappt. */
      blocksOpen: boolean;
    }
  | {
      kind: 'map';
      pageId: string;
      tabId: string;
      /** Karten, aus denen man hierher gewechselt ist – für „Zurück“, die letzte zuletzt. */
      back: MapRef[];
    }
  | { kind: 'block'; pageId: string; blockId: string }
  | { kind: 'log' }
  | { kind: 'clock'; clockId: string }
  /** „Anstehende Ereignisse“: was am Ort der Gruppe läuft und bald beginnt. Es gibt sie einmal, wie die Mitschrift. */
  | { kind: 'events' };

export type PanelKind = PanelRef['kind'];
export type Panel = { id: string } & PanelRef;
export type PagePanel = Extract<Panel, { kind: 'page' }>;
export type MapPanel = Extract<Panel, { kind: 'map' }>;

export const pageRef = (pageId: string, tabId: string | null = null): PanelRef => ({ kind: 'page', pageId, tabId, brief: false, blocksOpen: true });
export const mapRef = (pageId: string, tabId: string): PanelRef => ({ kind: 'map', pageId, tabId, back: [] });
export const blockRef = (pageId: string, blockId: string): PanelRef => ({ kind: 'block', pageId, blockId });
export const LOG_REF: PanelRef = { kind: 'log' };
export const clockRef = (clockId: string): PanelRef => ({ kind: 'clock', clockId });
export const EVENTS_REF: PanelRef = { kind: 'events' };

/** Zeigen zwei Flächen dasselbe? (Eine Seite ist nur einmal offen, gleich mit welchem Reiter.) */
export function sameRef(a: PanelRef, b: PanelRef): boolean {
  switch (a.kind) {
    case 'page':
      return b.kind === 'page' && a.pageId === b.pageId;
    case 'map':
      return b.kind === 'map' && a.pageId === b.pageId && a.tabId === b.tabId;
    case 'block':
      return b.kind === 'block' && a.pageId === b.pageId && a.blockId === b.blockId;
    case 'log':
      return b.kind === 'log';
    case 'clock':
      return b.kind === 'clock' && a.clockId === b.clockId;
    case 'events':
      return b.kind === 'events';
  }
}

// ── Raster ─────────────────────────────────────────────────────────────────

/** Stapel einer Zelle: mehrere Flächen als Reiter, `active` liegt vorn. */
export interface Stack {
  panels: Panel[];
  active: string;
}

export interface Column {
  /** Eine oder zwei Zellen, von oben nach unten. */
  cells: Stack[];
  /** Anteil der oberen Zelle an der Höhe (zählt nur bei zwei Zellen). */
  split: number;
}

/** Stelle einer Zelle: Spalte (0 = links) und Zeile (0 = oben), so wie der Tisch gerade steht. */
export interface CellPos {
  col: number;
  row: number;
}

export interface TableLayout {
  /** Keine, eine oder zwei Spalten, von links nach rechts. */
  columns: Column[];
  /** Anteil der linken Spalte an der Breite (zählt nur bei zwei Spalten). */
  split: number;
  /** Die Zelle, in der zuletzt gearbeitet wurde. */
  active: CellPos;
  /** Fläche, die gerade allein den ganzen Tisch füllt (nur Ansicht – alles andere bleibt stehen). */
  zoom: string | null;
  /**
   * Die „Vorschau“: höchstens eine Seitenfläche, die beim Blättern (Baum, Suche, Verweise) an Ort und Stelle die
   * nächste Seite zeigt, statt dass der Tisch voller Flächen wird. Wird behalten, sobald sie gezogen, eingerastet,
   * doppelt angeklickt oder zur Szene wird. Fehlt = keine. Aufstellungen merken sie sich nie.
   */
  peekId?: string | null;
  /** Seiten, die die Vorschau vorher zeigte (älteste zuerst) – für „Zurück“. Gehört zur Vorschau und endet mit ihr. */
  peekBack?: string[];
}

/** Zähler am Tisch, z. B. „Alarm, 4 Felder“. */
export interface Clock {
  id: string;
  name: string;
  /** Anzahl der Felder (2 bis 12). */
  size: number;
  filled: number;
  /** Füllt sich von selbst mit der Weltzeit; null = nur von Hand. */
  auto: ClockAuto | null;
}

export interface ClockAuto {
  /** Ein Feld je so vielen Minuten Weltzeit. */
  every: number;
  /** Weltzeit, ab der gezählt wird … */
  from: number;
  /** … und der Stand der Uhr zu diesem Zeitpunkt. */
  base: number;
}

/** Gemerkte Aufstellung: ein Tisch unter einem Namen, wahlweise für einen Ort. */
export interface Setup {
  id: string;
  name: string;
  /** „Für diesen Ort“: eine Seite; null = für keinen bestimmten Ort. */
  placeId: string | null;
  layout: TableLayout;
}

/** Was „Anstehende Ereignisse“ zeigt – an der Fläche selbst eingestellt, mit dem Tisch gespeichert. */
export interface UpcomingView {
  /** So viele Tage reicht die Vorschau (0 = nur heute). */
  days: number;
  /** Auch Ereignisse anderer Orte zeigen (mit ihrem Ort bezeichnet). */
  elsewhere: boolean;
}

export const UPCOMING_MAX_DAYS = 999;
export const UPCOMING_DEFAULT: UpcomingView = { days: 7, elsewhere: false };

/** Ein Punkt der Liste „Im Blick“ am Tisch mit einer Ansicht (`LiveDesk`). */
export interface DeskNote {
  text: string;
  done: boolean;
}

/**
 * Was der Spieltisch (`LiveDesk`) in der Kampagne behält – so steht es auch am anderen Rechner und nach dem Umzug
 * des Ordners da: die Figuren der Gruppe (Seiten), die Liste „Im Blick“ und die aktive Szene.
 *
 * Die aktive Szene ist unabhängig vom Ort der Gruppe (`World.placeId`) und von dem, was der Spielleiter gerade
 * ansieht (die Flächen): nur „Szene spielen“ ändert sie.
 */
export interface DeskData {
  party: string[];
  notes: DeskNote[];
  /** Die Szene, die gerade gespielt wird (eine Seite); null = keine. */
  scene: string | null;
  /** Die zuletzt beendete Szene und die Fläche, in der sie lag: die nächste kommt an ihre Stelle. */
  last?: string;
  lastPanel?: string;
  /** Kapitel (oder andere Elternseite), in dem zuletzt gespielt wurde: seine Szenen stehen im Vorrat vorn. */
  chapter?: string;
}

export const EMPTY_DESK: DeskData = { party: [], notes: [], scene: null };

/** Alles, was zum Tisch gehört und in der Kampagne gespeichert wird. */
export interface Table extends TableLayout {
  clocks: Clock[];
  setups: Setup[];
  upcoming: UpcomingView;
  desk: DeskData;
}

export const EMPTY_LAYOUT_TABLE: TableLayout = { columns: [], split: 0.5, active: { col: 0, row: 0 }, zoom: null, peekId: null };
export const EMPTY_TABLE: Table = { ...EMPTY_LAYOUT_TABLE, clocks: [], setups: [], upcoming: UPCOMING_DEFAULT, desk: EMPTY_DESK };

export const MAX_COLUMNS = 2;
export const MAX_ROWS = 2;
export const MAX_CELLS = MAX_COLUMNS * MAX_ROWS;
export const SPLIT_MIN = 0.2;
export const SPLIT_MAX = 0.8;

/** Wohin eine Fläche einrastet: ganzer Tisch, eine Hälfte, ein Viertel – oder als Reiter in eine Zelle. */
export type Zone = 'full' | 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br' | CellPos;
export type MoveDirection = 'left' | 'right' | 'up' | 'down';

type Lookup = (id: string) => Page | undefined;

// ── Nachsehen ──────────────────────────────────────────────────────────────

export const cellCount = (t: TableLayout): number => t.columns.reduce((n, c) => n + c.cells.length, 0);
export const isEmptyTable = (t: TableLayout): boolean => t.columns.length === 0;
export const allPanels = (t: TableLayout): Panel[] => t.columns.flatMap((c) => c.cells.flatMap((s) => s.panels));
export const stackAt = (t: TableLayout, pos: CellPos): Stack | undefined => t.columns[pos.col]?.cells[pos.row];

export interface PanelPlace extends CellPos {
  panel: Panel;
  /** Stelle im Stapel. */
  index: number;
}

export function findPanel(t: TableLayout, panelId: string): PanelPlace | null {
  for (let col = 0; col < t.columns.length; col++) {
    const cells = (t.columns[col] as Column).cells;
    for (let row = 0; row < cells.length; row++) {
      const index = (cells[row] as Stack).panels.findIndex((p) => p.id === panelId);
      if (index >= 0) return { panel: (cells[row] as Stack).panels[index] as Panel, col, row, index };
    }
  }
  return null;
}

/** Die Fläche, die schon dasselbe zeigt. */
export function findByRef(t: TableLayout, ref: PanelRef): PanelPlace | null {
  const hit = allPanels(t).find((p) => sameRef(p, ref));
  return hit ? findPanel(t, hit.id) : null;
}

/** Die Fläche, die in der aktiven Zelle vorn liegt. */
export function activePanel(t: TableLayout): Panel | null {
  const stack = stackAt(t, t.active);
  return stack?.panels.find((p) => p.id === stack.active) ?? null;
}

/** Die Fläche, die in einem Stapel vorn liegt. */
export const frontPanel = (stack: Stack): Panel => stack.panels.find((p) => p.id === stack.active) ?? (stack.panels[0] as Panel);

/** Liegt die Fläche in ihrer Zelle vorn (und ist bei „Vollbild“ die gezeigte)? */
export function isShown(t: TableLayout, panelId: string): boolean {
  if (t.zoom !== null) return t.zoom === panelId;
  const place = findPanel(t, panelId);
  return place !== null && stackAt(t, place)?.active === panelId;
}

// ── Inneres Werkzeug ───────────────────────────────────────────────────────

const clampFraction = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, v)) : 0.5);

const single = (panel: Panel): Stack => ({ panels: [panel], active: panel.id });
const column = (panel: Panel): Column => ({ cells: [single(panel)], split: 0.5 });

/** Lose Kopie zum Umbauen; die Flächen selbst bleiben dieselben Objekte. */
function draftOf(t: TableLayout): TableLayout {
  return {
    columns: t.columns.map((c) => ({ split: c.split, cells: c.cells.map((s) => ({ active: s.active, panels: [...s.panels] })) })),
    split: t.split,
    active: { ...t.active },
    zoom: t.zoom,
  };
}

/** Nimmt eine Fläche aus ihrem Stapel; vorn liegt danach der Nachbar. Leere Stapel bleiben vorerst stehen. */
function detach(d: TableLayout, panelId: string): Panel | null {
  const place = findPanel(d, panelId);
  if (!place) return null;
  const stack = stackAt(d, place) as Stack;
  stack.panels.splice(place.index, 1);
  if (stack.active === panelId) stack.active = (stack.panels[Math.max(0, place.index - 1)] ?? stack.panels[0])?.id ?? '';
  return place.panel;
}

/** Leere Zellen und Spalten fallen weg; aktive Zelle und Vollbild zeigen auf etwas, das es gibt. */
function settle(d: TableLayout, focusId: string | null): TableLayout {
  const columns = d.columns
    .map((c) => ({
      split: clampFraction(c.split),
      cells: c.cells
        .filter((s) => s.panels.length > 0)
        .map((s) => ({ panels: s.panels, active: s.panels.some((p) => p.id === s.active) ? s.active : (s.panels[s.panels.length - 1] as Panel).id })),
    }))
    .filter((c) => c.cells.length > 0);
  const next: TableLayout = { columns, split: clampFraction(d.split), active: { col: 0, row: 0 }, zoom: null };
  const focus = focusId === null ? null : findPanel(next, focusId);
  if (focus) next.active = { col: focus.col, row: focus.row };
  else if (columns.length > 0) {
    // Gespeichertes kann gebrochene Zahlen tragen – eine Zelle hat immer ganze.
    const whole = (v: number) => (Number.isFinite(v) ? Math.trunc(v) : 0);
    const col = Math.min(Math.max(0, whole(d.active.col)), columns.length - 1);
    next.active = { col, row: Math.min(Math.max(0, whole(d.active.row)), (columns[col] as Column).cells.length - 1) };
  }
  if (d.zoom !== null && cellCount(next) > 1 && findPanel(next, d.zoom)) next.zoom = d.zoom;
  return next;
}

/** Die Vorschau zeigt nur auf eine Fläche, die es gibt. */
const checkPeek = <T extends TableLayout>(t: T): T => (t.peekId != null && !findPanel(t, t.peekId) ? { ...t, peekId: null, peekBack: [] } : t);
/** Diese Fläche ist keine Vorschau mehr (gezogen, eingerastet, behalten). */
const unpeek = <T extends TableLayout>(t: T, panelId: string): T => (t.peekId === panelId ? { ...t, peekId: null, peekBack: [] } : t);
/** So viele Schritte merkt sich „Zurück“ in der Vorschau. */
const PEEK_BACK_MAX = 20;
const finish = <T extends TableLayout>(t: T, d: TableLayout, focusId: string | null): T => checkPeek({ ...t, ...settle(d, focusId) });
const dropEmpty = (d: TableLayout): void => {
  for (const c of d.columns) c.cells = c.cells.filter((s) => s.panels.length > 0);
  d.columns = d.columns.filter((c) => c.cells.length > 0);
};

/** Eine verdrängte Spalte geht in der anderen auf: solange Platz ist als eigene Zeile, sonst zeilenweise als Reiter. */
function mergeColumn(other: Column, displaced: Column): void {
  if (other.cells.length + displaced.cells.length <= MAX_ROWS) {
    other.cells.push(...displaced.cells);
    return;
  }
  displaced.cells.forEach((stack, i) => {
    const target = other.cells[i];
    if (target) target.panels.push(...stack.panels);
    else other.cells.push(stack);
  });
}

/** Setzt eine neue Fläche „daneben“: in eine eigene Zelle, solange es weniger als vier gibt, sonst als Reiter in die aktive. */
function placeBeside(d: TableLayout, panel: Panel): void {
  const cols = d.columns;
  if (cols.length === 0) {
    cols.push(column(panel));
    return;
  }
  if (cellCount(d) >= MAX_CELLS) {
    placeAsTab(d, panel, d.active);
    return;
  }
  if (cols.length === 1) {
    cols.push(column(panel));
    return;
  }
  // Zwei Spalten: lieber die Spalte teilen, in der gerade nicht gearbeitet wird.
  const a = d.active.col === 1 ? 1 : 0;
  const target = [1 - a, a].map((i) => cols[i] as Column).find((c) => c.cells.length < MAX_ROWS) as Column;
  target.cells.push(single(panel));
}

function placeAsTab(d: TableLayout, panel: Panel, pos: CellPos): void {
  const stack = stackAt(d, pos) ?? stackAt(d, d.active) ?? d.columns[0]?.cells[0];
  if (!stack) {
    d.columns.push(column(panel));
    return;
  }
  stack.panels.push(panel);
  stack.active = panel.id;
}

/** Setzt eine Fläche, die gerade nirgends liegt, in eine Hälfte oder ein Viertel. */
function placeInZone(d: TableLayout, panel: Panel, zone: 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br'): void {
  const cols = d.columns;
  const side = zone === 'left' || zone === 'tl' || zone === 'bl' ? 0 : 1;
  if (cols.length === 0) {
    cols.push(column(panel));
    return;
  }
  if (cols.length === 1) {
    // Neben einer einzigen Spalte entsteht immer eine neue Spalte – allein darin ist auch ein „Viertel“ eine Hälfte.
    if (side === 0) cols.unshift(column(panel));
    else cols.push(column(panel));
    return;
  }
  if (zone === 'left' || zone === 'right') {
    const other = cols[1 - side] as Column;
    mergeColumn(other, cols[side] as Column);
    d.columns = side === 0 ? [column(panel), other] : [other, column(panel)];
    return;
  }
  const row = zone === 'tl' || zone === 'tr' ? 0 : 1;
  const col = cols[side] as Column;
  if (col.cells.length < MAX_ROWS) {
    if (row === 0) col.cells.unshift(single(panel));
    else col.cells.push(single(panel));
    return;
  }
  // Die Ecke ist belegt: was dort lag, wird Reiter in der anderen Zelle der Spalte.
  (col.cells[1 - row] as Stack).panels.push(...(col.cells[row] as Stack).panels);
  col.cells[row] = single(panel);
}

const isCell = (zone: Zone): zone is CellPos => typeof zone === 'object';

/** Rastet eine Fläche des Entwurfs (oder eine neue) in eine Zone ein. */
function snapInto(d: TableLayout, panel: Panel, zone: Zone, isNew: boolean): void {
  if (zone === 'full') {
    if (isNew) placeBeside(d, panel);
    d.zoom = cellCount(d) > 1 ? panel.id : null;
    return;
  }
  d.zoom = null;
  if (isCell(zone)) {
    const target = stackAt(d, zone);
    if (target?.panels.some((p) => p.id === panel.id)) {
      target.active = panel.id;
      return;
    }
    if (!isNew) detach(d, panel.id);
    if (target) {
      target.panels.push(panel);
      target.active = panel.id;
    } else placeBeside(d, panel);
    return;
  }
  if (!isNew) {
    detach(d, panel.id);
    dropEmpty(d);
  }
  placeInZone(d, panel, zone);
}

// ── Öffnen, einrasten, schieben, schließen ─────────────────────────────────

export interface OpenOptions {
  /** Gleich in eine Zone einrasten (Ziehen aus dem Baum). Ohne Angabe: „daneben“. */
  zone?: Zone;
  /** Als Reiter in die aktive Zelle statt daneben. */
  tab?: boolean;
  /** Die neue Fläche wird die aktive (Vorgabe: die Zelle, in der gearbeitet wird, bleibt aktiv). */
  activate?: boolean;
}

/**
 * Öffnet eine Fläche. Zeigt schon eine dasselbe, wird sie nur nach vorn geholt (und rastet ein, wenn
 * eine Zone genannt ist). Sonst kommt die neue Fläche *daneben*: in eine eigene Zelle, solange der
 * Tisch weniger als vier hat – erst eine zweite Spalte, dann eine zweite Zeile, zuerst in der Spalte,
 * in der gerade nicht gearbeitet wird. Bei vier Zellen wird sie Reiter in der aktiven Zelle.
 * Ersetzt wird nie etwas. `id` ist die Kennung der neuen Fläche.
 */
export function openPanel<T extends TableLayout>(t: T, id: string, ref: PanelRef, opts: OpenOptions = {}): T {
  const existing = findByRef(t, ref);
  if (existing) return opts.zone === undefined ? focusPanel(t, existing.panel.id) : snapPanel(t, existing.panel.id, opts.zone);
  if (findPanel(t, id)) return t;
  const panel: Panel = { ...ref, id };
  const d = draftOf(t);
  const before = activePanel(t)?.id ?? null;
  if (opts.zone !== undefined) snapInto(d, panel, opts.zone, true);
  else {
    d.zoom = null;
    if (opts.tab === true) placeAsTab(d, panel, d.active);
    else placeBeside(d, panel);
  }
  return finish(t, d, opts.zone !== undefined || opts.activate === true || before === null ? id : before);
}

/**
 * Rastet eine offene Fläche ein (Ziehen am Kopf):
 * - `left` / `right`: die Fläche wird allein die Spalte dieser Seite; alles andere rückt in die andere Spalte
 *   (als eigene Zeile, solange dort Platz ist, sonst zeilenweise als Reiter).
 * - `tl` / `tr` / `bl` / `br`: eigene Zelle oben oder unten in der Spalte dieser Seite. Was in der Ecke lag,
 *   wird Reiter in der anderen Zelle der Spalte. Gibt es erst eine Spalte, entsteht daneben eine neue.
 * - `full`: Vollbild – nur Ansicht, das Raster bleibt, wie es ist.
 * - eine Zelle: die Fläche wird dort Reiter.
 */
export function snapPanel<T extends TableLayout>(t: T, panelId: string, zone: Zone): T {
  const place = findPanel(t, panelId);
  if (!place) return t;
  const d = draftOf(t);
  snapInto(d, place.panel, zone, false);
  return unpeek(finish(t, d, panelId), panelId);
}

/**
 * Schiebt eine Fläche mit der Tastatur (Strg+Alt+Pfeil):
 * - links / rechts: Hälfte dieser Seite (wie `snapPanel`).
 * - oben: aus der unteren Zelle in die obere (dort als Reiter); liegt sie mit anderen in der einzigen
 *   Zelle ihrer Spalte, bekommt sie die obere Zelle für sich; sonst Vollbild.
 * - unten: Vollbild beenden; aus der oberen Zelle in die untere (als Reiter); liegt sie mit anderen
 *   in der einzigen Zelle ihrer Spalte, bekommt sie die untere Zelle für sich.
 */
export function movePanel<T extends TableLayout>(t: T, panelId: string, dir: MoveDirection): T {
  const moved = moveOnce(t, panelId, dir);
  return moved === t ? t : unpeek(moved, panelId);
}

function moveOnce<T extends TableLayout>(t: T, panelId: string, dir: MoveDirection): T {
  const place = findPanel(t, panelId);
  if (!place) return t;
  const col = t.columns[place.col] as Column;
  const mates = (col.cells[place.row] as Stack).panels.length - 1;
  if (dir === 'left' || dir === 'right') {
    const side = dir === 'left' ? 0 : 1;
    const aloneInColumn = col.cells.length === 1 && mates === 0;
    const already = aloneInColumn && (t.columns.length === 1 || place.col === side);
    if (already) return t.zoom === null ? focusPanel(t, panelId) : finish(t, { ...draftOf(t), zoom: null }, panelId);
    return snapPanel(t, panelId, dir);
  }
  if (dir === 'up') {
    if (t.zoom === panelId) return t;
    if (place.row === 1) return snapPanel(t, panelId, { col: place.col, row: 0 });
    if (col.cells.length === 1 && mates > 0) return splitOff(t, place, 0);
    return cellCount(t) > 1 ? snapPanel(t, panelId, 'full') : focusPanel(t, panelId);
  }
  if (t.zoom !== null) return finish(t, { ...draftOf(t), zoom: null }, panelId);
  if (place.row === 0 && col.cells.length === 2) return snapPanel(t, panelId, { col: place.col, row: 1 });
  if (col.cells.length === 1 && mates > 0) return splitOff(t, place, 1);
  return focusPanel(t, panelId);
}

/** Löst eine Fläche aus dem einzigen Stapel ihrer Spalte und gibt ihr dort die obere (0) oder untere (1) Zelle. */
function splitOff<T extends TableLayout>(t: T, place: PanelPlace, row: 0 | 1): T {
  const d = draftOf(t);
  d.zoom = null;
  detach(d, place.panel.id);
  const cells = (d.columns[place.col] as Column).cells;
  if (row === 0) cells.unshift(single(place.panel));
  else cells.push(single(place.panel));
  return finish(t, d, place.panel.id);
}

/** Schließt eine Fläche; eine leer gewordene Zelle verschwindet, das Raster rückt nach. */
export function closePanel<T extends TableLayout>(t: T, panelId: string): T {
  if (!findPanel(t, panelId)) return t;
  const d = draftOf(t);
  const focus = activePanel(t)?.id ?? null;
  detach(d, panelId);
  return finish(t, d, focus === panelId ? null : focus);
}

/** Schließt alle Flächen; Uhren und Aufstellungen bleiben. */
export const clearTable = <T extends TableLayout>(t: T): T => (isEmptyTable(t) ? t : { ...t, ...EMPTY_LAYOUT_TABLE, split: t.split });

/** Holt eine Fläche nach vorn und macht ihre Zelle zur aktiven. Ein Vollbild einer anderen Fläche endet. */
export function focusPanel<T extends TableLayout>(t: T, panelId: string): T {
  const place = findPanel(t, panelId);
  if (!place) return t;
  const stack = stackAt(t, place) as Stack;
  const zoom = t.zoom === panelId ? t.zoom : null;
  if (stack.active === panelId && t.active.col === place.col && t.active.row === place.row && t.zoom === zoom) return t;
  const d = draftOf(t);
  (stackAt(d, place) as Stack).active = panelId;
  d.zoom = zoom;
  return finish(t, d, panelId);
}

/** Vollbild an oder aus – nur Ansicht, alle anderen Flächen bleiben erhalten. */
export function toggleZoom<T extends TableLayout>(t: T, panelId: string): T {
  if (!findPanel(t, panelId)) return t;
  if (t.zoom === panelId) return { ...t, zoom: null };
  const focused = focusPanel(t, panelId);
  return cellCount(focused) > 1 ? { ...focused, zoom: panelId } : focused;
}

/** Reiter innerhalb seines Stapels an eine andere Stelle ziehen. */
export function reorderPanel<T extends TableLayout>(t: T, panelId: string, toIndex: number): T {
  const place = findPanel(t, panelId);
  if (!place) return t;
  const d = draftOf(t);
  const stack = stackAt(d, place) as Stack;
  const to = Math.min(stack.panels.length - 1, Math.max(0, Math.round(toIndex)));
  if (to === place.index) return t;
  stack.panels.splice(place.index, 1);
  stack.panels.splice(to, 0, place.panel);
  return unpeek(finish(t, d, activePanel(t)?.id ?? null), panelId);
}

// ── Teilungen ──────────────────────────────────────────────────────────────

/** Kleinste Kante einer Fläche in Bildpunkten, solange der Tisch dafür groß genug ist. */
export const MIN_PANEL_PX = 280;

/**
 * Teilung in Grenzen: nie unter 20 % oder über 80 %, und – wenn die Größe des Tisches bekannt ist –
 * so, dass keiner Seite weniger als `minPx` bleibt (ist der Tisch dafür zu klein: halbe-halbe).
 */
export function clampSplit(fraction: number, totalPx = Infinity, minPx = MIN_PANEL_PX): number {
  const base = clampFraction(fraction);
  if (!Number.isFinite(totalPx) || !(totalPx > 0)) return base;
  const min = Math.max(SPLIT_MIN, minPx / totalPx);
  if (min >= 0.5) return 0.5;
  return Math.min(1 - min, Math.max(min, base));
}

/** Breite der linken Spalte als Anteil. */
export function setColumnSplit<T extends TableLayout>(t: T, fraction: number, totalPx?: number): T {
  const split = clampSplit(fraction, totalPx);
  return split === t.split ? t : { ...t, split };
}

/** Höhe der oberen Zelle einer Spalte als Anteil. */
export function setRowSplit<T extends TableLayout>(t: T, col: number, fraction: number, totalPx?: number): T {
  const c = t.columns[col];
  const split = clampSplit(fraction, totalPx);
  if (!c || c.split === split) return t;
  return { ...t, columns: t.columns.map((x, i) => (i === col ? { ...x, split } : x)) };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CellRect extends CellPos, Rect {}

/** Lage aller Zellen als Anteile des Tisches (0 bis 1) – ohne Rücksicht auf ein Vollbild. */
export function cellRects(t: TableLayout): CellRect[] {
  const out: CellRect[] = [];
  const two = t.columns.length > 1;
  t.columns.forEach((c, col) => {
    const x = col === 0 ? 0 : t.split;
    const w = two ? (col === 0 ? t.split : 1 - t.split) : 1;
    c.cells.forEach((_, row) => {
      const rows = c.cells.length > 1;
      out.push({ col, row, x, w, y: row === 0 ? 0 : c.split, h: rows ? (row === 0 ? c.split : 1 - c.split) : 1 });
    });
  });
  return out;
}

const FULL_RECT: Rect = { x: 0, y: 0, w: 1, h: 1 };

/**
 * Welche Zone meint die Maus beim Ziehen? `fx`, `fy`: Stelle auf dem Tisch als Anteil (0 bis 1).
 * Linker und rechter Rand: oben und unten je ein Drittel die Ecke (Viertel), dazwischen die Hälfte.
 * Oberer Rand: Vollbild. Sonst die Zelle unter der Maus (Reiter). Auf einem leeren Tisch ist alles „ganz“.
 */
export function zoneAt(t: TableLayout, fx: number, fy: number, edge = 0.12): Zone {
  if (isEmptyTable(t)) return 'full';
  const x = Math.min(1, Math.max(0, fx));
  const y = Math.min(1, Math.max(0, fy));
  const left = x < edge;
  if (left || x > 1 - edge) {
    if (y < 1 / 3) return left ? 'tl' : 'tr';
    if (y > 2 / 3) return left ? 'bl' : 'br';
    return left ? 'left' : 'right';
  }
  if (y < edge) return 'full';
  const hit = cellRects(t).find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  return hit ? { col: hit.col, row: hit.row } : 'full';
}

const PREVIEW_ID = '\u0000vorschau';

/**
 * Wo läge die Fläche nach dem Einrasten? Für die Vorschau beim Ziehen – so zeigt sie genau, was
 * beim Loslassen geschieht. `panelId === null`: eine neue Fläche (Ziehen aus dem Baum).
 */
export function previewRect(t: TableLayout, panelId: string | null, zone: Zone): Rect {
  const id = panelId ?? PREVIEW_ID;
  const place = panelId === null ? null : findPanel(t, panelId);
  if (panelId !== null && !place) return FULL_RECT;
  const d = draftOf(t);
  snapInto(d, place ? place.panel : { id, kind: 'log' }, zone, place === null);
  const next = settle(d, id);
  if (next.zoom === id) return FULL_RECT;
  const at = findPanel(next, id);
  const rect = at && cellRects(next).find((r) => r.col === at.col && r.row === at.row);
  return rect ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h } : FULL_RECT;
}

// ── Ansicht einer Fläche ───────────────────────────────────────────────────

function patchPanel<T extends TableLayout>(t: T, panelId: string, change: (p: Panel) => Panel): T {
  const place = findPanel(t, panelId);
  if (!place) return t;
  const next = change(place.panel);
  if (next === place.panel) return t;
  return {
    ...t,
    columns: t.columns.map((c, ci) =>
      ci !== place.col ? c : { ...c, cells: c.cells.map((s, ri) => (ri !== place.row ? s : { ...s, panels: s.panels.map((p) => (p.id === panelId ? next : p)) })) },
    ),
  };
}

/**
 * Reiter einer Seitenfläche wählen (null = der erste). `keep`: die Fläche wird dabei behalten (eine Karte in der Vorschau –
 * sonst gingen Reise, Route und Messen beim nächsten Blättern verloren).
 */
export function setPageTab<T extends TableLayout>(t: T, panelId: string, tabId: string | null, opts: { keep?: boolean } = {}): T {
  const next = patchPanel(t, panelId, (p) => (p.kind === 'page' && p.tabId !== tabId ? { ...p, tabId } : p));
  return opts.keep ? unpeek(next, panelId) : next;
}

/** „kurz“: nur Titel und Bausteine. */
export const setPageBrief = <T extends TableLayout>(t: T, panelId: string, brief: boolean): T =>
  patchPanel(t, panelId, (p) => (p.kind === 'page' && p.brief !== brief ? { ...p, brief } : p));

/** Bausteine einer Seitenfläche auf- oder zuklappen. */
export const setBlocksOpen = <T extends TableLayout>(t: T, panelId: string, blocksOpen: boolean): T =>
  patchPanel(t, panelId, (p) => (p.kind === 'page' && p.blocksOpen !== blocksOpen ? { ...p, blocksOpen } : p));

/** Größte gemerkte Tiefe für „Zurück“ einer Kartenfläche. */
export const MAX_MAP_BACK = 20;

/** Eine *andere* Kartenfläche, die diese Karte schon zeigt. */
const otherMapPanel = (t: TableLayout, panelId: string, to: MapRef): Panel | undefined =>
  allPanels(t).find((p) => p.id !== panelId && p.kind === 'map' && p.pageId === to.pageId && p.tabId === to.tabId);

/**
 * Die Kartenfläche wechselt in eine andere Karte (Pin geöffnet); die bisherige bleibt für „Zurück“ gemerkt.
 * Zeigt schon eine andere Kartenfläche das Ziel, wird die nur nach vorn geholt – dieselbe Karte liegt nie zweimal da.
 */
export function enterMap<T extends TableLayout>(t: T, panelId: string, to: MapRef): T {
  const p = findPanel(t, panelId)?.panel;
  if (!p || p.kind !== 'map' || (p.pageId === to.pageId && p.tabId === to.tabId)) return t;
  const other = otherMapPanel(t, panelId, to);
  if (other) return focusPanel(t, other.id);
  return patchPanel(t, panelId, () => ({ ...p, pageId: to.pageId, tabId: to.tabId, back: [...p.back, { pageId: p.pageId, tabId: p.tabId }].slice(-MAX_MAP_BACK) }));
}

/**
 * „Zurück“ zur vorherigen Karte. Liegt die inzwischen in einer anderen Kartenfläche, bleibt diese Fläche bei
 * ihrer Karte, der Schritt ist verbraucht und die andere Fläche kommt nach vorn.
 */
export function mapBack<T extends TableLayout>(t: T, panelId: string): T {
  const p = findPanel(t, panelId)?.panel;
  if (!p || p.kind !== 'map') return t;
  const last = p.back[p.back.length - 1];
  if (!last) return t;
  const back = p.back.slice(0, -1);
  const other = otherMapPanel(t, panelId, last);
  if (other) return focusPanel(patchPanel(t, panelId, () => ({ ...p, back })), other.id);
  return patchPanel(t, panelId, () => ({ ...p, pageId: last.pageId, tabId: last.tabId, back }));
}

/**
 * Was eine Seite am Tisch öffnet: ein Kartenreiter mit Karte (Bild oder freie Fläche) wird eine Kartenfläche –
 * so gehen „Zurück“ und der Wechsel in andere Karten, und dieselbe Karte liegt nie zweimal da. Alles andere
 * (Hauptseite, Textreiter, Kartenreiter ohne Karte) wird eine Seitenfläche mit diesem Reiter.
 */
export function openRefFor(page: Pick<Page, 'id' | 'tabs'>, tabId: string | null): PanelRef {
  const tab = tabId === null ? undefined : page.tabs.find((x) => x.id === tabId);
  return tab && isMapTab(tab) && hasCanvas(tab.map) ? mapRef(page.id, tab.id) : pageRef(page.id, tabId);
}

/**
 * Eine Fläche zeigt künftig etwas anderes – an ihrer Stelle, mit derselben Kennung (die Vorschau beim Blättern, die
 * Fläche der Szene bei „Szene spielen“). Liegt das Neue schon auf dem Tisch, wird nur diese Fläche nach vorn geholt.
 */
export function retargetPanel<T extends TableLayout>(t: T, panelId: string, ref: PanelRef): T {
  if (!findPanel(t, panelId)) return t;
  const existing = findByRef(t, ref);
  if (existing) return focusPanel(t, existing.panel.id);
  return focusPanel(patchPanel(t, panelId, () => ({ ...ref, id: panelId }) as Panel), panelId);
}

/** Die Vorschau wird behalten (Doppelklick auf ihren Reiter, „Daneben öffnen“): sie ist dann eine Fläche wie jede andere. */
export const keepPanel = <T extends TableLayout>(t: T, panelId: string): T => unpeek(t, panelId);

/** Ist diese Fläche die Vorschau? */
export const isPeek = (t: TableLayout, panelId: string): boolean => t.peekId === panelId && findPanel(t, panelId) !== null;

/** Die Zelle, in der vorn die Seite `pageId` liegt – oder null. */
function cellShowing(t: TableLayout, pageId: string | null): CellPos | null {
  if (pageId === null) return null;
  for (let col = 0; col < t.columns.length; col++) {
    const cells = (t.columns[col] as Column).cells;
    for (let row = 0; row < cells.length; row++) {
      const front = frontPanel(cells[row] as Stack);
      if (front.kind === 'page' && front.pageId === pageId) return { col, row };
    }
  }
  return null;
}

/**
 * Blättern am Tisch (Baum, Suche, Verweis, Vorschau, „Personen“ …): ansehen, ohne etwas anderes zu ändern.
 * - Karten und alles, was keine Seite ist, kommen wie bei `openPanel` daneben oder nach vorn und werden nie Vorschau –
 *   so überstehen Reise, Route und Messen das Blättern.
 * - Liegt die Seite schon da, kommt sie nur nach vorn.
 * - Gibt es eine Vorschau, zeigt sie an Ort und Stelle die neue Seite.
 * - Sonst entsteht eine neue Vorschau: bei einer Zelle daneben, bei mehreren als Reiter in der aktiven Zelle – liegt dort
 *   vorn die Szene (`protectPageId`), in der ersten anderen. Blättern legt nie eine dritte Zelle an.
 * `id` ist die Kennung einer neuen Fläche; `opts.tab` (etwa „als Reiter, der Tisch ist zu schmal“) gilt nur für „daneben“.
 * `opts.keep`: an dieselbe Stelle, aber behalten statt Vorschau (eine eben angelegte Seite) – die Vorschau bleibt, wie sie ist.
 */
export function browsePanel<T extends TableLayout>(
  t: T,
  id: string,
  ref: PanelRef,
  protectPageId: string | null,
  opts: Pick<OpenOptions, 'tab'> & { keep?: boolean } = {},
): T {
  if (ref.kind !== 'page') return openPanel(t, id, ref, { activate: true });
  const existing = findByRef(t, ref);
  if (existing) return opts.keep ? unpeek(focusPanel(t, existing.panel.id), existing.panel.id) : focusPanel(t, existing.panel.id);
  const peek = t.peekId != null ? findPanel(t, t.peekId) : null;
  if (peek && peek.panel.kind === 'page' && !opts.keep) {
    const back = [...(t.peekBack ?? []), peek.panel.pageId].slice(-PEEK_BACK_MAX);
    const shown = focusPanel(patchPanel(t, peek.panel.id, () => ({ ...ref, id: peek.panel.id }) as Panel), peek.panel.id);
    return { ...shown, peekBack: back };
  }
  if (findPanel(t, id)) return t;
  let next: T;
  if (cellCount(t) <= 1) next = openPanel(t, id, ref, { activate: true, tab: opts.tab === true });
  else {
    const guarded = cellShowing(t, protectPageId);
    const active = guarded && guarded.col === t.active.col && guarded.row === t.active.row;
    const cells = cellRects(t);
    const other = cells.find((c) => !(c.col === t.active.col && c.row === t.active.row));
    const cell = active && other ? { col: other.col, row: other.row } : t.active;
    next = openPanel(t, id, ref, { zone: cell });
  }
  return opts.keep ? next : { ...next, peekId: id, peekBack: [] };
}

/** Kann die Vorschau einen Schritt zurück? */
export const canPeekBack = (t: TableLayout, panelId: string): boolean => isPeek(t, panelId) && (t.peekBack ?? []).length > 0;

/**
 * „Zurück“ in der Vorschau: sie zeigt wieder die Seite davor (an Ort und Stelle). Liegt die schon anderswo auf dem
 * Tisch, wird der Schritt übersprungen. Ort, Szene und alle anderen Flächen bleiben, wie sie sind.
 */
export function peekBackStep<T extends TableLayout>(t: T): T {
  if (t.peekId == null) return t;
  const peek = findPanel(t, t.peekId);
  if (!peek || peek.panel.kind !== 'page') return t;
  const back = [...(t.peekBack ?? [])];
  while (back.length > 0) {
    const pageId = back.pop() as string;
    if (pageId === peek.panel.pageId || findByRef(t, pageRef(pageId))) continue;
    const shown = focusPanel(patchPanel(t, peek.panel.id, () => ({ ...pageRef(pageId), id: peek.panel.id }) as Panel), peek.panel.id);
    return { ...shown, peekBack: back };
  }
  return { ...t, peekBack: [] };
}

/**
 * „Szene spielen“: die neue Szene kommt dorthin, wo die alte lag – die Fläche, die `oldSceneId` zeigt, zeigt an
 * Ort und Stelle die neue. Sonst kommt eine schon offene Fläche der Szene nach vorn, sonst eine neue daneben. Die Fläche
 * der Szene ist nie Vorschau. Ort der Gruppe und anderes auf dem Tisch bleiben, wie sie sind.
 */
export function showScene<T extends TableLayout>(t: T, sceneId: string, oldSceneId: string | null, id: string): T {
  const ref = pageRef(sceneId);
  const open = findByRef(t, ref);
  const old = oldSceneId !== null && oldSceneId !== sceneId ? findByRef(t, pageRef(oldSceneId)) : null;
  let next: T;
  let panelId: string;
  if (open && old) {
    // Die neue Szene liegt schon da (etwa in der Vorschau): sie nimmt die Fläche der alten, die doppelte geht.
    // So liegt immer nur eine Szene auf dem Tisch.
    panelId = old.panel.id;
    next = focusPanel(closePanel(patchPanel(t, old.panel.id, () => ({ ...open.panel, id: old.panel.id }) as Panel), open.panel.id), panelId);
  } else if (open) {
    next = focusPanel(t, open.panel.id);
    panelId = open.panel.id;
  } else if (old) {
    next = retargetPanel(t, old.panel.id, ref);
    panelId = old.panel.id;
  } else {
    next = openPanel(t, id, ref, { activate: true });
    panelId = id;
  }
  return unpeek(next, panelId);
}

// ── Bezüge ─────────────────────────────────────────────────────────────────

const alivePage = (get: Lookup, id: string): Page | undefined => {
  const p = get(id);
  return p && p.deletedAt === null ? p : undefined;
};

const mapAlive = (get: Lookup, ref: MapRef): boolean => alivePage(get, ref.pageId)?.tabs.some((t) => t.id === ref.tabId && isMapTab(t)) === true;

/** Die Fläche, wie sie zu den heutigen Seiten passt; null, wenn es ihr Ziel nicht mehr gibt. */
function fixPanel(panel: Panel, get: Lookup, clockIds: ReadonlySet<string>): Panel | null {
  switch (panel.kind) {
    case 'log':
    case 'events':
      return panel;
    case 'clock':
      return clockIds.has(panel.clockId) ? panel : null;
    case 'page': {
      const page = alivePage(get, panel.pageId);
      if (!page) return null;
      return panel.tabId !== null && !page.tabs.some((t) => t.id === panel.tabId) ? { ...panel, tabId: null } : panel;
    }
    case 'block': {
      // Ein Block der Seitenleiste oder einer im Text (Unterkunft, Meter, Skala …).
      const page = alivePage(get, panel.pageId);
      return page && (page.blocks.some((b) => b.id === panel.blockId) || inlineBlock(page, panel.blockId)) ? panel : null;
    }
    case 'map': {
      const back = panel.back.filter((r) => mapAlive(get, r));
      if (mapAlive(get, panel)) return back.length === panel.back.length ? panel : { ...panel, back };
      // Die Karte ist weg: zurück zur letzten, die es noch gibt.
      const last = back[back.length - 1];
      return last ? { ...panel, pageId: last.pageId, tabId: last.tabId, back: back.slice(0, -1) } : null;
    }
  }
}

function pruneLayout(t: TableLayout, get: Lookup, clockIds: ReadonlySet<string>): TableLayout | null {
  let changed = false;
  const d = draftOf(t);
  for (const c of d.columns)
    for (const s of c.cells) {
      const before = s.panels;
      const at = before.findIndex((p) => p.id === s.active);
      s.panels = before.map((p) => fixPanel(p, get, clockIds)).filter((p): p is Panel => p !== null);
      if (s.panels.length !== before.length || s.panels.some((p, i) => p !== before[i])) changed = true;
      // Fällt die vordere Fläche weg, rückt die davor nach.
      if (!s.panels.some((p) => p.id === s.active)) s.active = before.slice(0, Math.max(0, at)).reverse().find((p) => s.panels.some((q) => q.id === p.id))?.id ?? s.panels[0]?.id ?? '';
    }
  return changed ? settle(d, activePanel(t)?.id ?? null) : null;
}

/**
 * Räumt tote Bezüge auf: Flächen, deren Seite (auch im Papierkorb), Karte, Baustein oder Uhr es nicht
 * mehr gibt, fallen still weg. Gibt denselben Tisch zurück, wenn nichts zu tun war.
 */
export function pruneTable<T extends Table>(t: T, get: Lookup): T {
  const next = pruneLayout(t, get, new Set(t.clocks.map((c) => c.id)));
  return next ? checkPeek({ ...t, ...next }) : t;
}

/** Karte des Ortes der Gruppe – oder des nächsten Vorfahren, der einen Kartenreiter hat. */
export function partyMap(tree: TreeIndex, placeId: string | null): MapRef | null {
  if (placeId === null) return null;
  const place = tree.get(placeId);
  if (!place || place.deletedAt !== null) return null;
  for (const page of [place, ...ancestors(tree, placeId)]) {
    if (page.deletedAt !== null) continue;
    const tabId = firstMapTab(page);
    if (tabId !== null) return { pageId: page.id, tabId };
  }
  return null;
}

/** Was ein geöffneter Pin zeigt: hat die verknüpfte Seite selbst eine Karte, diese – sonst die Seite. */
export function pinTarget(page: Pick<Page, 'id' | 'tabs'>): { map: MapRef } | { pageId: string } {
  const tabId = firstMapTab(page);
  return tabId !== null ? { map: { pageId: page.id, tabId } } : { pageId: page.id };
}

/** Titel einer Fläche für Kopf und Reiter. */
export function panelTitle(panel: PanelRef, get: Lookup, clocks: readonly Clock[] = []): string {
  switch (panel.kind) {
    case 'log':
      return 'Mitschrift';
    case 'events':
      return 'Anstehende Ereignisse';
    case 'clock':
      return clockName(clocks.find((c) => c.id === panel.clockId));
    case 'page': {
      const page = get(panel.pageId);
      return page ? displayTitle(page) : 'Seite';
    }
    case 'map': {
      const page = get(panel.pageId);
      if (!page) return 'Karte';
      const tab = page.tabs.find((t) => t.id === panel.tabId);
      const name = tab?.name.trim() ?? '';
      return name && name !== 'Karte' && name !== MAIN_TAB_NAME ? `${displayTitle(page)} · ${name}` : displayTitle(page);
    }
    case 'block': {
      const page = get(panel.pageId);
      const block = page ? (page.blocks.find((b) => b.id === panel.blockId) ?? inlineBlock(page, panel.blockId)) : undefined;
      if (!page || !block) return 'Baustein';
      let label = '';
      if (block.kind === 'meter') label = block.label.trim() || 'Meter';
      else if (block.kind === 'scale') label = block.title.trim() || (block.value !== null ? stepLabel(block.steps, block.value) : 'Skala');
      else if (block.kind === 'fields') label = 'Felder';
      else if (block.kind === 'inn') label = 'Unterkunft';
      else if (block.kind === 'embed') label = 'Einbettung';
      else if (block.kind === 'stats') label = block.stats.title.trim() || 'Werte';
      else if (block.kind === 'encounter') label = 'Begegnung';
      else if (block.kind === 'levels') label = block.levels.title.trim() || 'Stufen';
      else if (block.kind === 'character') label = 'Spielerfigur';
      else if (block.kind === 'group') label = 'Inventar, Quests, Notizen';
      else if (block.kind === 'rule') label = 'Regelbaustein';
      else label = block.caption.trim() || 'Bild';
      return `${displayTitle(page)} · ${label}`;
    }
  }
}

// ── Uhren ──────────────────────────────────────────────────────────────────

export const CLOCK_MIN = 2;
export const CLOCK_MAX = 12;
export const CLOCK_DEFAULT = 4;

const clampSize = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(CLOCK_MAX, Math.max(CLOCK_MIN, Math.round(n))) : CLOCK_DEFAULT);
const clampFilled = (n: unknown, size: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(size, Math.max(0, Math.round(n))) : 0);
const cleanEvery = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.round(n) : null);

export const clockName = (clock: Pick<Clock, 'name'> | undefined): string => clock?.name.trim() || 'Uhr';
export const isClockFull = (clock: Pick<Clock, 'size' | 'filled'>): boolean => clock.filled >= clock.size;

export function newClock(input: { id: string; name?: string; size?: number }): Clock {
  return { id: input.id, name: input.name?.trim() ?? '', size: clampSize(input.size ?? CLOCK_DEFAULT), filled: 0, auto: null };
}

/** Stand einer Uhr zu einer Weltzeit: von Hand gesetzter Stand plus ein Feld je `every` Minuten seither. */
export function clockFilledAt(clock: Clock, now: number): number {
  if (!clock.auto) return clock.filled;
  const steps = Math.max(0, Math.floor((now - clock.auto.from) / clock.auto.every));
  return Math.min(clock.size, Math.max(0, clock.auto.base + steps));
}

/** Minuten Weltzeit, bis sich das nächste Feld von selbst füllt; null, wenn die Uhr voll ist oder nur von Hand läuft. */
export function clockNextIn(clock: Clock, now: number): number | null {
  if (!clock.auto || clockFilledAt(clock, now) >= clock.size) return null;
  const since = Math.max(0, now - clock.auto.from);
  return clock.auto.every - (since % clock.auto.every);
}

/** Von Hand gesetzter Stand: gilt ab jetzt, die Uhr zählt von hier weiter. */
const setFilled = (clock: Clock, filled: number, now: number): Clock => {
  const value = clampFilled(filled, clock.size);
  return { ...clock, filled: value, auto: clock.auto ? { ...clock.auto, from: now, base: value } : null };
};

const mapClock = <T extends Table>(t: T, clockId: string, change: (c: Clock) => Clock): T => {
  if (!t.clocks.some((c) => c.id === clockId)) return t;
  return { ...t, clocks: t.clocks.map((c) => (c.id === clockId ? change(c) : c)) };
};

export const getClock = (t: Pick<Table, 'clocks'>, clockId: string): Clock | undefined => t.clocks.find((c) => c.id === clockId);

/** Neue Uhr am Tisch (noch ohne Fläche – dafür `openPanel(…, clockRef(id))`). */
export const addClock = <T extends Table>(t: T, clock: Clock): T => (t.clocks.some((c) => c.id === clock.id) ? t : { ...t, clocks: [...t.clocks, clock] });

/** Klick auf das n-te Feld (1-basiert): füllt bis dorthin; erneuter Klick auf das letzte gefüllte nimmt eins zurück. */
export const clickClock = <T extends Table>(t: T, clockId: string, n: number, now: number): T =>
  mapClock(t, clockId, (c) => setFilled(c, symbolClick(c.filled, Math.min(c.size, Math.max(1, Math.round(n)))), now));

export const resetClock = <T extends Table>(t: T, clockId: string, now: number): T => mapClock(t, clockId, (c) => setFilled(c, 0, now));

/**
 * Name, Felderzahl oder „füllt sich von selbst“ ändern. `every`: Minuten Weltzeit je Feld, null = nur von Hand.
 * Beim Einschalten zählt die Uhr ab jetzt vom heutigen Stand.
 */
export function changeClock<T extends Table>(t: T, clockId: string, patch: { name?: string; size?: number; every?: number | null }, now: number): T {
  return mapClock(t, clockId, (c) => {
    let next: Clock = { ...c };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.size !== undefined) {
      next.size = clampSize(patch.size);
      next = setFilled(next, Math.min(next.filled, next.size), now);
    }
    if (patch.every !== undefined) {
      const every = cleanEvery(patch.every);
      next.auto = every === null ? null : { every, from: now, base: next.filled };
    }
    return next;
  });
}

/** Löscht eine Uhr; ihre Fläche schließt sich. */
export function removeClock<T extends Table>(t: T, clockId: string): T {
  if (!t.clocks.some((c) => c.id === clockId)) return t;
  let next: T = { ...t, clocks: t.clocks.filter((c) => c.id !== clockId) };
  for (const p of allPanels(t)) if (p.kind === 'clock' && p.clockId === clockId) next = closePanel(next, p.id);
  return next;
}

/**
 * Die Weltzeit steht jetzt auf `now`: Uhren, die sich von selbst füllen, rücken nach – und leeren sich
 * wieder, wenn die Zeit zurückgenommen wurde. Gibt denselben Tisch zurück, wenn sich nichts rührt.
 */
export function tickClocks<T extends Table>(t: T, now: number): T {
  let changed = false;
  const clocks = t.clocks.map((c) => {
    const filled = clockFilledAt(c, now);
    if (filled === c.filled) return c;
    changed = true;
    return { ...c, filled };
  });
  return changed ? { ...t, clocks } : t;
}

/** Uhren, die zwischen zwei Ständen gerade voll geworden sind (für die Mitschrift). */
export function justFilled(before: readonly Clock[], after: readonly Clock[]): Clock[] {
  return after.filter((c) => {
    if (!isClockFull(c)) return false;
    const old = before.find((b) => b.id === c.id);
    return old !== undefined && !isClockFull(old);
  });
}

// ── Anstehende Ereignisse ──────────────────────────────────────────────────

const cleanUpcomingDays = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(UPCOMING_MAX_DAYS, Math.max(0, Math.round(n))) : UPCOMING_DEFAULT.days);

/** Vorschau in Tagen oder „auch andere Orte“ ändern. */
export function setUpcoming<T extends Table>(t: T, patch: Partial<UpcomingView>): T {
  const days = patch.days === undefined ? t.upcoming.days : cleanUpcomingDays(patch.days);
  const elsewhere = patch.elsewhere ?? t.upcoming.elsewhere;
  return days === t.upcoming.days && elsewhere === t.upcoming.elsewhere ? t : { ...t, upcoming: { days, elsewhere } };
}

function reviveUpcoming(raw: unknown): UpcomingView {
  if (typeof raw !== 'object' || raw === null) return UPCOMING_DEFAULT;
  const r = raw as Record<string, unknown>;
  return { days: cleanUpcomingDays(r.days), elsewhere: r.elsewhere === true };
}

// ── Aufstellungen ──────────────────────────────────────────────────────────

/** Nur das Raster eines Tisches – das, was eine Aufstellung sich merkt. */
export const layoutOf = (t: TableLayout): TableLayout => ({ columns: t.columns, split: t.split, active: t.active, zoom: t.zoom });

const setupName = (name: string): string => name.trim() || 'Aufstellung';

/** Merkt den Tisch, wie er jetzt steht, unter einem Namen – wahlweise für einen Ort. */
export function saveSetup<T extends Table>(t: T, input: { id: string; name: string; placeId?: string | null }): T {
  if (t.setups.some((s) => s.id === input.id)) return t;
  return { ...t, setups: [...t.setups, { id: input.id, name: setupName(input.name), placeId: input.placeId ?? null, layout: layoutOf(t) }] };
}

const mapSetup = <T extends Table>(t: T, setupId: string, change: (s: Setup) => Setup): T =>
  t.setups.some((s) => s.id === setupId) ? { ...t, setups: t.setups.map((s) => (s.id === setupId ? change(s) : s)) } : t;

/** Überschreibt eine Aufstellung mit dem Tisch, wie er jetzt steht. */
export const overwriteSetup = <T extends Table>(t: T, setupId: string): T => mapSetup(t, setupId, (s) => ({ ...s, layout: layoutOf(t) }));
export const renameSetup = <T extends Table>(t: T, setupId: string, name: string): T => mapSetup(t, setupId, (s) => ({ ...s, name: setupName(name) }));
/** „Für diesen Ort“ setzen oder lösen (null). */
export const setSetupPlace = <T extends Table>(t: T, setupId: string, placeId: string | null): T => mapSetup(t, setupId, (s) => ({ ...s, placeId }));
export const removeSetup = <T extends Table>(t: T, setupId: string): T => (t.setups.some((s) => s.id === setupId) ? { ...t, setups: t.setups.filter((s) => s.id !== setupId) } : t);

/**
 * Lädt eine Aufstellung: der Tisch steht danach wie gemerkt. Flächen, deren Seite, Karte, Baustein
 * oder Uhr es nicht mehr gibt, werden still ausgelassen. Uhren und Aufstellungen bleiben.
 */
export function loadSetup<T extends Table>(t: T, setupId: string, get: Lookup): T {
  const setup = t.setups.find((s) => s.id === setupId);
  if (!setup) return t;
  const clockIds = new Set(t.clocks.map((c) => c.id));
  const layout = pruneLayout(setup.layout, get, clockIds) ?? settle(draftOf(setup.layout), frontOfActive(setup.layout));
  // Eine geladene Aufstellung hat keine Vorschau: alles darauf ist behalten.
  return { ...t, ...layout, peekId: null, peekBack: [] };
}

const frontOfActive = (l: TableLayout): string | null => activePanel(l)?.id ?? null;

/** Wie viele Flächen einer Aufstellung heute noch etwas zeigen könnten (für die Liste). */
export function setupPanelCount(setup: Setup, get: Lookup, clocks: readonly Clock[]): number {
  const ids = new Set(clocks.map((c) => c.id));
  return allPanels(setup.layout).filter((p) => fixPanel(p, get, ids) !== null).length;
}

/**
 * Die Aufstellung für einen Ort: die für genau diese Seite gemerkte, sonst die des nächsten Vorfahren.
 * Bei mehreren für dieselbe Seite gilt die zuletzt gemerkte.
 */
export function setupForPlace(setups: readonly Setup[], tree: TreeIndex, placeId: string | null): Setup | null {
  if (placeId === null || !tree.get(placeId)) return null;
  for (const id of [placeId, ...ancestors(tree, placeId).map((p) => p.id)]) {
    for (let i = setups.length - 1; i >= 0; i--) if ((setups[i] as Setup).placeId === id) return setups[i] as Setup;
  }
  return null;
}

const sameLayout = (a: TableLayout, b: TableLayout): boolean => JSON.stringify(layoutOf(a)) === JSON.stringify(layoutOf(b));

/**
 * Der Ort der Gruppe hat gewechselt: gibt es für den neuen Ort (oder seinen nächsten Vorfahren) eine
 * Aufstellung, wird sie *angeboten* – geladen wird nie von allein. Kein Angebot, wenn der Ort gleich
 * blieb oder der Tisch schon genau so steht.
 */
export function setupOffer(t: Table, tree: TreeIndex, placeBefore: string | null, placeAfter: string | null): Setup | null {
  if (placeAfter === null || placeAfter === placeBefore) return null;
  const setup = setupForPlace(t.setups, tree, placeAfter);
  return setup && !sameLayout(setup.layout, t) ? setup : null;
}

// ── Gespeichertes lesen ────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function reviveMapRef(raw: unknown): MapRef | null {
  if (!isRecord(raw)) return null;
  const pageId = text(raw.pageId);
  const tabId = text(raw.tabId);
  return pageId !== null && tabId !== null ? { pageId, tabId } : null;
}

function revivePanel(raw: unknown): Panel | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  if (id === null) return null;
  const pageId = text(raw.pageId);
  switch (raw.kind) {
    case 'log':
      return { id, kind: 'log' };
    case 'events':
      return { id, kind: 'events' };
    case 'clock': {
      const clockId = text(raw.clockId);
      return clockId === null ? null : { id, kind: 'clock', clockId };
    }
    case 'page':
      return pageId === null ? null : { id, kind: 'page', pageId, tabId: text(raw.tabId), brief: raw.brief === true, blocksOpen: raw.blocksOpen !== false };
    case 'block': {
      const blockId = text(raw.blockId);
      return pageId === null || blockId === null ? null : { id, kind: 'block', pageId, blockId };
    }
    case 'map': {
      const ref = reviveMapRef(raw);
      if (!ref) return null;
      const back = Array.isArray(raw.back) ? raw.back.map(reviveMapRef).filter((r): r is MapRef => r !== null).slice(-MAX_MAP_BACK) : [];
      return { id, kind: 'map', ...ref, back };
    }
    default:
      return null;
  }
}

/** Raster aus gespeicherten Daten; Überzähliges wird Reiter, Doppeltes und Unlesbares fällt weg. */
function reviveLayout(raw: unknown): TableLayout {
  if (!isRecord(raw) || !Array.isArray(raw.columns)) return EMPTY_LAYOUT_TABLE;
  const seen = new Set<string>();
  const seenRefs: Panel[] = [];
  const stackOf = (rawStack: unknown): Stack | null => {
    if (!isRecord(rawStack) || !Array.isArray(rawStack.panels)) return null;
    const panels: Panel[] = [];
    for (const p of rawStack.panels.map(revivePanel)) {
      if (!p || seen.has(p.id) || seenRefs.some((q) => sameRef(p, q))) continue;
      seen.add(p.id);
      seenRefs.push(p);
      panels.push(p);
    }
    return panels.length > 0 ? { panels, active: typeof rawStack.active === 'string' ? rawStack.active : '' } : null;
  };
  const columns: Column[] = [];
  for (const rawCol of raw.columns) {
    if (!isRecord(rawCol) || !Array.isArray(rawCol.cells)) continue;
    const cells = rawCol.cells.map(stackOf).filter((s): s is Stack => s !== null);
    if (cells.length === 0) continue;
    // Mehr als zwei Zellen: der Rest wird Reiter in der letzten.
    const kept = cells.slice(0, MAX_ROWS);
    for (const extra of cells.slice(MAX_ROWS)) (kept[MAX_ROWS - 1] as Stack).panels.push(...extra.panels);
    const col: Column = { cells: kept, split: clampFraction(rawCol.split) };
    if (columns.length < MAX_COLUMNS) columns.push(col);
    else mergeInto(columns[MAX_COLUMNS - 1] as Column, col);
  }
  const active = isRecord(raw.active) ? { col: Number(raw.active.col) || 0, row: Number(raw.active.row) || 0 } : { col: 0, row: 0 };
  return settle({ columns, split: clampFraction(raw.split), active, zoom: text(raw.zoom) }, null);
}

const mergeInto = (target: Column, extra: Column): void =>
  extra.cells.forEach((s, i) => (target.cells[Math.min(i, target.cells.length - 1)] as Stack).panels.push(...s.panels));

function reviveClock(raw: unknown): Clock | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  if (id === null) return null;
  const size = clampSize(raw.size);
  const filled = clampFilled(raw.filled, size);
  const a = isRecord(raw.auto) ? raw.auto : null;
  const every = a ? cleanEvery(a.every) : null;
  const from = a && typeof a.from === 'number' && Number.isFinite(a.from) ? a.from : null;
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : '',
    size,
    filled,
    auto: a && every !== null && from !== null ? { every, from, base: clampFilled(a.base, size) } : null,
  };
}

function uniqueById<T extends { id: string }>(list: (T | null)[]): T[] {
  const seen = new Set<string>();
  return list.filter((x): x is T => {
    if (!x || seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  });
}

/** Tisch aus gespeicherten Daten lesen; Fehlendes oder Beschädigtes bekommt Vorgaben, nie scheitert das Öffnen. */
export function reviveTable(raw: unknown): Table {
  if (!isRecord(raw)) return EMPTY_TABLE;
  const clocks = Array.isArray(raw.clocks) ? uniqueById(raw.clocks.map(reviveClock)) : [];
  const setups = Array.isArray(raw.setups)
    ? uniqueById(
        raw.setups.map((s): Setup | null => {
          if (!isRecord(s)) return null;
          const id = text(s.id);
          return id === null ? null : { id, name: setupName(typeof s.name === 'string' ? s.name : ''), placeId: text(s.placeId), layout: reviveLayout(s.layout) };
        }),
      )
    : [];
  const layout = reviveLayout(raw);
  const peekId = text(raw.peekId);
  return { ...layout, peekId: peekId !== null && findPanel(layout, peekId)?.panel.kind === 'page' ? peekId : null, clocks, setups, upcoming: reviveUpcoming(raw.upcoming), desk: reviveDesk(raw.desk) };
}

/** Gruppe und „Im Blick“ aus gespeicherten Daten; Beschädigtes fällt weg, Fehlendes ist leer. */
export function reviveDesk(raw: unknown): DeskData {
  if (!isRecord(raw)) return EMPTY_DESK;
  const party = Array.isArray(raw.party) ? [...new Set(raw.party.filter((id): id is string => typeof id === 'string' && id !== ''))] : [];
  const notes = Array.isArray(raw.notes)
    ? raw.notes.flatMap((n): DeskNote[] => (isRecord(n) && typeof n.text === 'string' && n.text.trim() !== '' ? [{ text: n.text, done: n.done === true }] : []))
    : [];
  const last = text(raw.last);
  const lastPanel = text(raw.lastPanel);
  const chapter = text(raw.chapter);
  return { party, notes, scene: text(raw.scene), ...(last !== null ? { last } : {}), ...(lastPanel !== null ? { lastPanel } : {}), ...(chapter !== null ? { chapter } : {}) };
}

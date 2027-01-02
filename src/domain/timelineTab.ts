/**
 * Zeitleisten wie in LegendKeeper: ein Reiter einer Seite mit Spuren und Ereignissen. Ein Ereignis hat einen
 * Zeitpunkt oder einen Zeitraum, auf Wunsch eine Farbe und einen Verweis auf eine Seite. Ein Ereignis lässt sich
 * als Zeitalter kennzeichnen – es liegt dann als Band hinter allen Spuren. Reine Daten und Rechnung.
 *
 * Zeit ist Weltzeit (Minuten seit Beginn des absoluten Jahres 1, siehe domain/calendar). Anders als im
 * Kalender darf sie hier negativ sein: Geschichte reicht weit vor das Jahr 1 zurück. LegendKeeper zählt genauso,
 * deshalb kommen übernommene Zeitpunkte unverändert an.
 */
import { daysBeforeYear, MINUTES_PER_DAY, monthLength, primaryEra, weekdayOfDay, yearLength, type CalendarDef, type MoonDef } from './calendar';
import type { SessionLog } from './sessionLog';
import { sessionLabel, sessionSpans } from './sessions';
import { isEmptyDoc } from './pages';
import { EMPTY_DOC, type Page } from './types';

/** Größe einer Gruppe (Spur): klein = 40px-Karten, groß = 88px-Karten (Platz für ein Bild). */
export type LaneSize = 'small' | 'large';

export interface TimelineLane {
  id: string;
  name: string;
  size: LaneSize;
  /** Eingeklappt: die Spur zeigt nur ihren Namen. */
  collapsed: boolean;
}

/** Wie genau ein Datum zählt (LegendKeepers „Detail level“): nur das Jahr, der Monat, der Tag oder die Uhrzeit. */
export type TimelinePrecision = 'year' | 'month' | 'day' | 'time';
export const TIMELINE_PRECISIONS: readonly TimelinePrecision[] = ['year', 'month', 'day', 'time'];

/** Bild eines Ereignisses: das Banner der verknüpften Seite (nichts doppelt pflegen) oder eine eigene Datei. */
export type TimelineImage = { source: 'page' } | { source: 'file'; name: string; fit: 'cover' | 'tile' };

/** Die drei Ansichten einer Zeitleiste. */
export type TimelineMode = 'list' | 'timeline' | 'calendar';
export const TIMELINE_MODES: readonly TimelineMode[] = ['list', 'timeline', 'calendar'];

/** Ein Datum, wie es in einer Importdatei steht: angezeigtes Jahr, Monat ab 1; ohne Monat oder Tag `null`. */
export interface ImportDate {
  year: number;
  month: number | null;
  day: number | null;
}

/**
 * Was der letzte Import (domain/timelineImport) an diese Karte und ihre Seite gegeben hat. Daran erkennt der nächste,
 * was sich in der Datei geändert hat und was der Spielleiter seither selbst geändert hat.
 */
export interface ImportedValues {
  title: string;
  era: boolean;
  start: ImportDate;
  end: ImportDate | null;
  place: string;
  order: number | null;
  /** Verbundene Seite nach dem Import. */
  pageId: string | null;
  /** Seitentitel, wie er in der Datei stand (`seite`). */
  page: string | null;
  /** Prüfsumme des Texts in der Datei. */
  text?: string;
  /** Prüfsumme des Seitentexts, wie ihn der Import geschrieben hat. */
  doc?: string;
  fields?: Record<string, string>;
  /** Titel, den der Import der Seite gegeben hat (angelegt oder umbenannt). */
  named?: string;
  /** Die Seite entstand durch den Import. */
  made?: true;
  /** Das zuletzt übernommene Bild: Prüfsumme und Datei in der Kampagne. */
  banner?: { hash: string; file: string };
  /** Ein Bild der Datei wurde hier schon angeboten, aber nicht übernommen – von selbst kommt danach keins mehr. */
  offered?: true;
  /** Die Karte hat schon einmal ein Bild bekommen – nimmt der Spielleiter es weg, bleibt es weg. */
  pictured?: true;
}

export interface TimelineItem {
  id: string;
  title: string;
  /** Beginn in Weltzeit (darf negativ sein). */
  start: number;
  /** Ende in Weltzeit; null = ein Zeitpunkt. */
  end: number | null;
  /** Spur; null oder unbekannt = die erste Spur. */
  laneId: string | null;
  color: string;
  /** Seite zum Ereignis. */
  pageId: string | null;
  note: string;
  /** Zeitalter: liegt als Band hinter allen Spuren. */
  era: boolean;
  /** Herkunft (Kennung des Ereignisses in LegendKeeper) – damit erneutes Übernehmen nichts doppelt anlegt. */
  sourceId: string | null;
  /** Symbol (Name aus den Seitensymbolen). */
  icon: string;
  /** Wie genau Beginn und Ende gezeigt werden. */
  precision: TimelinePrecision;
  /** Deckkraft der Füllung: 1, 0,5 oder 0,25. */
  opacity: number;
  image: TimelineImage | null;
  /** Schauplatz, zum Anzeigen und Filtern. */
  place?: string;
  /** Reihenfolge innerhalb desselben Jahres; fehlt sie, zählt die Zeit. */
  order?: number;
  /** Feste Kennung des Eintrags in der Importdatei. */
  importId?: string;
  imported?: ImportedValues;
}

export interface PageTimeline {
  lanes: TimelineLane[];
  items: TimelineItem[];
  /** Herkunft (Kennung der Zeitleiste in LegendKeeper). */
  sourceId: string | null;
  /** Die Sessions aus der Chronik als eigene Spur zeigen (abgeleitet, nichts wird kopiert). */
  showSessions: boolean;
  /**
   * Seiten mit Datum und Ereignisse des Kalenders mitzeigen (abgeleitet, siehe domain/timelineQuick). Fehlt = noch nicht
   * entschieden (dann darf es angeboten werden), false = abgelehnt.
   */
  showDated?: boolean;
  /** Angebotene Ansichten (mindestens eine). */
  views: TimelineMode[];
  /** Ansicht beim Öffnen. */
  defaultView: TimelineMode;
  /**
   * Symbol, Genauigkeit, Deckkraft und Bild der übernommenen Ereignisse kamen schon aus LegendKeeper. Danach ergänzt
   * „Zeitleisten nachholen“ nur noch Fehlendes und rührt nichts an, was hier geändert wurde.
   */
  lkFieldsFilled?: boolean;
}

/** Ruhige Farben früherer Fassungen; sie stehen alle auch in der Farbtafel, damit alte Ereignisse ihre Farbe behalten. */
export const TIMELINE_COLORS = ['#6f8fae', '#7d9a78', '#a88a6e', '#9480ad', '#8d9298', '#5f9e9a'] as const;
export const DEFAULT_TIMELINE_COLOR = TIMELINE_COLORS[0];
/**
 * Farbtafel im Sinn von LegendKeeper: 8 Farben in je drei Stufen (hell, mittel, dunkel), aber gedämpft. Ohne reines
 * Rot und ohne Gold – die gehören der Gefahr und dem Gewählten. Spalten: Hell, Grau, Salbei, Türkis, Blau, Violett,
 * Rosé, Lehm. Gespeichert wird immer der Hex-Wert; jede andere gespeicherte Farbe bleibt gültig.
 */
export const TIMELINE_PALETTE: readonly (readonly string[])[] = [
  ['#f2f1ed', '#b9bcc1', '#a9c2a0', '#9cc7c1', '#a5bcd6', '#bfb1d6', '#d8aebf', '#cdb49c'],
  ['#c9c7c0', '#8d9298', '#7d9a78', '#5f9e9a', '#6f8fae', '#9480ad', '#b07a90', '#a88a6e'],
  ['#8a877f', '#4a4b52', '#45573f', '#2f5452', '#3a4f69', '#4f4366', '#62404f', '#5e4a39'],
];
export const TIMELINE_OPACITIES = [1, 0.5, 0.25] as const;
export const DEFAULT_OPACITY = 0.5;
export const DEFAULT_ITEM_ICON = 'calendar';
export const DEFAULT_ERA_ICON = 'hourglass';
const HEX = /^#[0-9a-f]{6}$/i;

export const EMPTY_TIMELINE: PageTimeline = { lanes: [], items: [], sourceId: null, showSessions: false, views: ['list', 'timeline', 'calendar'], defaultView: 'timeline' };

export const newLane = (id: string, name = '', size: LaneSize = 'small'): TimelineLane => ({ id, name, size, collapsed: false });

// ── Reiter ─────────────────────────────────────────────────────────────────

export function addTimelineTab(page: Page, id: string, name: string, laneId: string): Page {
  const timeline: PageTimeline = { ...EMPTY_TIMELINE, lanes: [newLane(laneId)] };
  return { ...page, tabs: [...page.tabs, { id, name, content: { type: 'doc', content: [{ type: 'paragraph' }] }, timeline }] };
}

/** Zeitleiste eines Reiters ändern; andere Reiter bleiben unberührt. */
export function updateTimeline(page: Page, tabId: string, change: (t: PageTimeline) => PageTimeline): Page {
  return { ...page, tabs: page.tabs.map((t) => (t.id === tabId && t.timeline ? { ...t, timeline: change(t.timeline) } : t)) };
}

/** Steht auf der Zeitleiste etwas, das beim Löschen des Reiters verloren ginge? */
export function isTimelineUsed(t: PageTimeline): boolean {
  return t.items.length > 0 || t.lanes.some((l) => l.name.trim() !== '');
}

/** „12 Ereignisse, 2 Zeitalter“ – leer, wenn nichts. */
export function timelineInventory(t: PageTimeline): string {
  const eras = t.items.filter((i) => i.era).length;
  const events = t.items.length - eras;
  const parts: string[] = [];
  if (events > 0) parts.push(events === 1 ? '1 Ereignis' : `${events} Ereignisse`);
  if (eras > 0) parts.push(`${eras} Zeitalter`);
  return parts.join(', ');
}

// ── Ereignisse und Spuren ──────────────────────────────────────────────────

/** Nächste erlaubte Deckkraft (1, 0,5 oder 0,25); Unlesbares wird zur Vorgabe. */
export function cleanOpacity(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_OPACITY;
  return TIMELINE_OPACITIES.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best), DEFAULT_OPACITY as number);
}

export const isPrecision = (v: unknown): v is TimelinePrecision => typeof v === 'string' && (TIMELINE_PRECISIONS as readonly string[]).includes(v);

function cleanImage(v: unknown): TimelineImage | null {
  if (typeof v !== 'object' || v === null) return null;
  const q = v as Record<string, unknown>;
  if (q['source'] === 'page') return { source: 'page' };
  if (q['source'] === 'file' && typeof q['name'] === 'string' && q['name'] !== '') return { source: 'file', name: q['name'], fit: q['fit'] === 'tile' ? 'tile' : 'cover' };
  return null;
}

const importNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function cleanImportDate(v: unknown): ImportDate | null {
  if (typeof v !== 'object' || v === null) return null;
  const q = v as Record<string, unknown>;
  if (!importNumber(q['year'])) return null;
  const month = importNumber(q['month']) ? q['month'] : null;
  return { year: q['year'], month, day: month !== null && importNumber(q['day']) ? q['day'] : null };
}

function cleanBannerMark(v: unknown): { hash: string; file: string } | null {
  if (typeof v !== 'object' || v === null) return null;
  const q = v as Record<string, unknown>;
  return typeof q['hash'] === 'string' && typeof q['file'] === 'string' ? { hash: q['hash'], file: q['file'] } : null;
}

function cleanImported(v: unknown): ImportedValues | null {
  if (typeof v !== 'object' || v === null) return null;
  const q = v as Record<string, unknown>;
  const start = cleanImportDate(q['start']);
  if (!start) return null;
  const rawFields = q['fields'];
  const banner = cleanBannerMark(q['banner']);
  const fields = typeof rawFields === 'object' && rawFields !== null ? Object.entries(rawFields as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string') : [];
  return {
    title: typeof q['title'] === 'string' ? q['title'] : '',
    era: q['era'] === true,
    start,
    end: cleanImportDate(q['end']),
    place: typeof q['place'] === 'string' ? q['place'] : '',
    order: importNumber(q['order']) ? q['order'] : null,
    pageId: typeof q['pageId'] === 'string' && q['pageId'] !== '' ? q['pageId'] : null,
    page: typeof q['page'] === 'string' ? q['page'] : null,
    ...(typeof q['text'] === 'string' ? { text: q['text'] } : {}),
    ...(typeof q['doc'] === 'string' ? { doc: q['doc'] } : {}),
    ...(fields.length > 0 ? { fields: Object.fromEntries(fields) } : {}),
    ...(typeof q['named'] === 'string' ? { named: q['named'] } : {}),
    ...(q['made'] === true ? { made: true as const } : {}),
    ...(banner ? { banner } : {}),
    ...(q['offered'] === true ? { offered: true as const } : {}),
    ...(q['pictured'] === true ? { pictured: true as const } : {}),
  };
}

/** Die wahlfreien Angaben eines Ereignisses – nur, was wirklich da ist, damit alte Zeitleisten unverändert bleiben. */
function optionalParts(q: Record<string, unknown>): Pick<TimelineItem, 'place' | 'order' | 'importId' | 'imported'> {
  const imported = cleanImported(q['imported']);
  return {
    ...(typeof q['place'] === 'string' && q['place'].trim() !== '' ? { place: q['place'] } : {}),
    ...(importNumber(q['order']) ? { order: q['order'] } : {}),
    ...(typeof q['importId'] === 'string' && q['importId'] !== '' ? { importId: q['importId'] } : {}),
    ...(imported ? { imported } : {}),
  };
}

/** Bringt ein Ereignis in gültige Form: ganze Minuten, Ende nach dem Beginn (sonst getauscht), gleiches Ende = Zeitpunkt. */
export function cleanItem(i: TimelineItem): TimelineItem {
  const start = Number.isFinite(i.start) ? Math.round(i.start) : 0;
  let end = i.end !== null && Number.isFinite(i.end) ? Math.round(i.end) : null;
  let from = start;
  if (end !== null && end < from) [from, end] = [end, from];
  if (end === from) end = null;
  const { place: _place, order: _order, importId: _importId, imported: _imported, ...rest } = i;
  return {
    ...rest,
    ...optionalParts(i as unknown as Record<string, unknown>),
    start: from,
    end,
    color: HEX.test(i.color) ? i.color : DEFAULT_TIMELINE_COLOR,
    icon: typeof i.icon === 'string' && i.icon.trim() !== '' ? i.icon : i.era ? DEFAULT_ERA_ICON : DEFAULT_ITEM_ICON,
    precision: isPrecision(i.precision) ? i.precision : 'day',
    opacity: cleanOpacity(i.opacity),
    image: cleanImage(i.image),
  };
}

export function newItem(id: string, start: number, patch: Partial<Omit<TimelineItem, 'id'>> = {}): TimelineItem {
  return cleanItem({
    id, title: '', start, end: null, laneId: null, color: DEFAULT_TIMELINE_COLOR, pageId: null, note: '', era: false, sourceId: null,
    icon: patch.era ? DEFAULT_ERA_ICON : DEFAULT_ITEM_ICON, precision: 'day', opacity: DEFAULT_OPACITY, image: null, ...patch,
  });
}

export function addItem(t: PageTimeline, item: TimelineItem): PageTimeline {
  return { ...t, items: [...t.items, cleanItem(item)] };
}

/**
 * Ereignis ändern. Ein neuer Beginn nimmt ihm die Reihenfolge im Jahr: Wer von Hand umdatiert, meint das Datum – außer
 * die Reihenfolge wird ausdrücklich mitgegeben (Rückgängig, Import).
 */
export function patchItem(i: TimelineItem, patch: Partial<Omit<TimelineItem, 'id'>>): TimelineItem {
  const redated = patch.start !== undefined && Math.round(patch.start) !== i.start && !('order' in patch);
  const next = { ...i, ...patch };
  if (redated) delete next.order;
  return cleanItem(next);
}

export function changeItem(t: PageTimeline, id: string, patch: Partial<Omit<TimelineItem, 'id'>>): PageTimeline {
  return { ...t, items: t.items.map((i) => (i.id === id ? patchItem(i, patch) : i)) };
}

export function removeItem(t: PageTimeline, id: string): PageTimeline {
  return { ...t, items: t.items.filter((i) => i.id !== id) };
}

export function addLane(t: PageTimeline, lane: TimelineLane): PageTimeline {
  return { ...t, lanes: [...t.lanes, lane] };
}

export function renameLane(t: PageTimeline, id: string, name: string): PageTimeline {
  return changeLane(t, id, { name });
}

export function changeLane(t: PageTimeline, id: string, patch: Partial<Omit<TimelineLane, 'id'>>): PageTimeline {
  return { ...t, lanes: t.lanes.map((l) => (l.id === id ? { ...l, ...patch } : l)) };
}

/** Schiebt eine Spur an eine andere Stelle der Reihenfolge. */
export function moveLane(t: PageTimeline, id: string, toIndex: number): PageTimeline {
  const from = t.lanes.findIndex((l) => l.id === id);
  if (from < 0) return t;
  const lanes = [...t.lanes];
  const [lane] = lanes.splice(from, 1);
  if (!lane) return t;
  lanes.splice(Math.max(0, Math.min(lanes.length, toIndex)), 0, lane);
  return { ...t, lanes };
}

/** Eine Kopie des Ereignisses gleich dahinter (ohne Herkunft, damit ein erneutes Übernehmen nichts verwechselt). */
export function duplicateItem(t: PageTimeline, id: string, newId: string): PageTimeline {
  const at = t.items.findIndex((i) => i.id === id);
  const src = t.items[at];
  if (!src) return t;
  const { importId: _importId, imported: _imported, ...rest } = src;
  const copy: TimelineItem = { ...rest, id: newId, sourceId: null };
  return { ...t, items: [...t.items.slice(0, at + 1), copy, ...t.items.slice(at + 1)] };
}

/** Verschiebt ein Ereignis in der Zeit (Dauer bleibt) und auf Wunsch in eine andere Spur. */
export function moveItem(item: TimelineItem, delta: number, laneId?: string | null): TimelineItem {
  return patchItem(item, { start: item.start + delta, end: item.end === null ? null : item.end + delta, ...(laneId !== undefined ? { laneId } : {}) });
}

/** Zieht Beginn oder Ende eines Zeitraums; die Kante bleibt mindestens `min` Minuten von der anderen entfernt. */
export function resizeItem(item: TimelineItem, edge: 'start' | 'end', time: number, min = 1): TimelineItem {
  if (item.end === null) return item;
  if (edge === 'start') return patchItem(item, { start: Math.min(time, item.end - min) });
  return cleanItem({ ...item, end: Math.max(time, item.start + min) });
}

/** Legt fest, welche Ansichten angeboten werden; mindestens eine bleibt, die Vorgabe ist immer darunter. */
export function setViews(t: PageTimeline, views: readonly TimelineMode[], defaultView: TimelineMode = t.defaultView): PageTimeline {
  const list = TIMELINE_MODES.filter((m) => views.includes(m));
  const offered = list.length > 0 ? list : ['timeline' as const];
  return { ...t, views: offered, defaultView: offered.includes(defaultView) ? defaultView : (offered[0] as TimelineMode) };
}

/**
 * Macht das Entfernen einer Spur rückgängig, ohne spätere Änderungen zu verlieren: die Spur kommt an ihre alte
 * Stelle zurück, und nur die Ereignisse, die damals in ihr standen und seither keine andere Spur bekamen, kehren
 * zurück.
 */
export function restoreLane(t: PageTimeline, lane: TimelineLane, index: number, itemIds: readonly string[]): PageTimeline {
  if (t.lanes.some((l) => l.id === lane.id)) return t;
  const lanes = [...t.lanes];
  lanes.splice(Math.max(0, Math.min(lanes.length, index)), 0, lane);
  const ids = new Set(itemIds);
  return { ...t, lanes, items: t.items.map((i) => (ids.has(i.id) && i.laneId === null ? { ...i, laneId: lane.id } : i)) };
}

/** Entfernt eine Spur; ihre Ereignisse bleiben und rücken in die erste Spur. Die letzte Spur bleibt immer. */
export function removeLane(t: PageTimeline, id: string): PageTimeline {
  const lanes = t.lanes.filter((l) => l.id !== id);
  if (lanes.length === 0 || lanes.length === t.lanes.length) return t;
  return { ...t, lanes, items: t.items.map((i) => (i.laneId === id ? { ...i, laneId: null } : i)) };
}

/** Die Spur, in der ein Ereignis steht: seine eigene, sonst die erste. */
export function laneOf(t: PageTimeline, item: TimelineItem): string | null {
  return t.lanes.some((l) => l.id === item.laneId) ? item.laneId : (t.lanes[0]?.id ?? null);
}

export const itemEnd = (i: Pick<TimelineItem, 'start' | 'end'>): number => i.end ?? i.start;

type Sortable = Pick<TimelineItem, 'start' | 'end' | 'title'> & { id?: string; order?: number };
const byTitle = new Intl.Collator('de');
const byTime = (a: Sortable, b: Sortable): number =>
  a.start - b.start || itemEnd(b) - itemEnd(a) || byTitle.compare(a.title, b.title) || ((a.id ?? '') < (b.id ?? '') ? -1 : (a.id ?? '') > (b.id ?? '') ? 1 : 0);

/**
 * Nach Jahr; im selben Jahr nach `order`. Ohne `order` zählt die Zeit: nach Beginn, das längere zuerst, dann nach
 * Titel. Karten ohne `order` stehen in einem Jahr mit geordneten vor der ersten, bis zu der die Zeit über sie
 * hinausgelaufen ist. Das Ergebnis hängt nicht von der Ausgangsreihenfolge ab.
 */
export function sortedItems<T extends Sortable>(items: readonly T[], cal: CalendarDef = FALLBACK_CALENDAR): T[] {
  const out = [...items].sort(byTime);
  if (!out.some((i) => i.order !== undefined)) return out;
  // Nach der Zeit sortiert liegt jedes Jahr beisammen; nur Jahre mit geordneten Karten werden neu gereiht.
  const result: T[] = [];
  for (let from = 0; from < out.length; ) {
    const yearEnd = (timeAtDate(cal, { year: dateAt(cal, (out[from] as T).start).year + 1, month: 0, day: 1 }) ?? Infinity);
    let to = from + 1;
    while (to < out.length && (out[to] as T).start < yearEnd) to++;
    const year = out.slice(from, to);
    const ordered = year.filter((i) => i.order !== undefined).sort((a, b) => (a.order as number) - (b.order as number) || byTime(a, b));
    const free = year.filter((i) => i.order === undefined);
    let next = 0;
    let reached = -Infinity;
    for (const i of ordered) {
      reached = Math.max(reached, i.start);
      while (next < free.length && (free[next] as T).start < reached) result.push(free[next++] as T);
      result.push(i);
    }
    result.push(...free.slice(next));
    from = to;
  }
  return result;
}

/** Kleinerer Platz zuerst; was keinen hat, danach. */
export const compareRank = (a: number | undefined, b: number | undefined): number => (a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : a - b);

/**
 * Platz jedes Ereignisses in der Reihenfolge von `sortedItems` – für Zeichnungen, in denen Gleichzeitiges übereinander
 * steht. Leer, wenn kein Ereignis eine Reihenfolge trägt: Dann bleibt die Zeichnung, wie sie war.
 */
export function itemRanks(items: readonly TimelineItem[], cal: CalendarDef): Map<string, number> {
  if (!items.some((i) => i.order !== undefined)) return new Map();
  return new Map(sortedItems(items, cal).map((i, n) => [i.id, n]));
}

/**
 * Text, der im Reiter einer Zeitleiste steht, in einen eigenen Textreiter daneben legen. Der Spieltisch zeigte dort früher
 * ein Textfeld; neben der Zeitleiste war das Geschriebene nicht zu sehen.
 */
export function moveTextToOwnTab(page: Page, tabId: string, newTabId: string, name: string): Page {
  return { ...page, tabs: page.tabs.flatMap((t) => (t.id === tabId && !isEmptyDoc(t.content) ? [{ ...t, content: EMPTY_DOC }, { id: newTabId, name, content: t.content }] : [t])) };
}

/** Seiten, auf die Ereignisse dieser Zeitleiste verweisen. */
export function timelinePageIds(t: PageTimeline): string[] {
  return [...new Set(t.items.map((i) => i.pageId).filter((x): x is string => x !== null))];
}

// ── Laden ──────────────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function reviveTimeline(raw: unknown): PageTimeline {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const lanes: TimelineLane[] = [];
  const seen = new Set<string>();
  for (const l of Array.isArray(r['lanes']) ? r['lanes'] : []) {
    if (typeof l !== 'object' || l === null) continue;
    const q = l as Record<string, unknown>;
    if (typeof q['id'] !== 'string' || seen.has(q['id'])) continue;
    seen.add(q['id']);
    lanes.push({ id: q['id'], name: str(q['name']), size: q['size'] === 'large' ? 'large' : 'small', collapsed: q['collapsed'] === true });
  }
  const items: TimelineItem[] = [];
  for (const it of Array.isArray(r['items']) ? r['items'] : []) {
    if (typeof it !== 'object' || it === null) continue;
    const q = it as Record<string, unknown>;
    const start = num(q['start']);
    if (typeof q['id'] !== 'string' || start === null) continue;
    items.push(
      cleanItem({
        id: q['id'],
        title: str(q['title']),
        start,
        end: num(q['end']),
        laneId: typeof q['laneId'] === 'string' ? q['laneId'] : null,
        color: str(q['color']),
        pageId: typeof q['pageId'] === 'string' && q['pageId'] !== '' ? q['pageId'] : null,
        note: str(q['note']),
        era: q['era'] === true,
        sourceId: typeof q['sourceId'] === 'string' ? q['sourceId'] : null,
        icon: str(q['icon']),
        precision: isPrecision(q['precision']) ? q['precision'] : 'day',
        opacity: cleanOpacity(q['opacity']),
        image: cleanImage(q['image']),
        ...optionalParts(q),
      }),
    );
  }
  const views = (Array.isArray(r['views']) ? r['views'] : TIMELINE_MODES).filter((v): v is TimelineMode => typeof v === 'string' && (TIMELINE_MODES as readonly string[]).includes(v));
  const base: PageTimeline = {
    lanes, items, sourceId: typeof r['sourceId'] === 'string' ? r['sourceId'] : null, showSessions: r['showSessions'] === true, views: [...TIMELINE_MODES], defaultView: 'timeline',
    ...(r['lkFieldsFilled'] === true ? { lkFieldsFilled: true } : {}),
    ...(typeof r['showDated'] === 'boolean' ? { showDated: r['showDated'] } : {}),
  };
  const wanted = typeof r['defaultView'] === 'string' && (TIMELINE_MODES as readonly string[]).includes(r['defaultView']) ? (r['defaultView'] as TimelineMode) : 'timeline';
  return setViews(base, views, wanted);
}

// ── Kalender ───────────────────────────────────────────────────────────────

const GREGORIAN_MONTHS: [string, number, number][] = [
  ['Januar', 31, 0], ['Februar', 28, 1], ['März', 31, 0], ['April', 30, 0], ['Mai', 31, 0], ['Juni', 30, 0],
  ['Juli', 31, 0], ['August', 31, 0], ['September', 30, 0], ['Oktober', 31, 0], ['November', 30, 0], ['Dezember', 31, 0],
];

/**
 * Ohne eigenen Kalender rechnet die Zeitleiste wie LegendKeepers Grundeinstellung (gregorianisch) – so stimmen
 * übernommene Daten. Nur zum Anzeigen; gespeichert wird nichts davon.
 */
export const FALLBACK_CALENDAR: CalendarDef = {
  name: 'Gregorianisch',
  months: GREGORIAN_MONTHS.map(([name, days, leapDays]) => ({ name, days, leapDays })),
  weekdays: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
  leapRule: 'gregorian',
  weekdayAnchor: { day: 0, weekday: 0 },
  eras: [],
  moons: [],
};

export const timelineCalendar = (cal: CalendarDef | null): CalendarDef => (cal && cal.months.length > 0 ? cal : FALLBACK_CALENDAR);

/**
 * Der echte Erdmond für den gregorianischen Ersatzkalender: mittlerer synodischer Monat (29,530588853 Tage), Neumond
 * am 6. Januar 2000, 18:14 Uhr (Weltzeit). Er gehört zum Ersatzkalender, nie zu einer Welt.
 */
export const EARTH_MOON: MoonDef = {
  id: 'erdmond',
  name: 'Mond',
  period: 29.530588853 * MINUTES_PER_DAY,
  anchor: (daysBeforeYear(FALLBACK_CALENDAR, 2000) + 5) * MINUTES_PER_DAY + 18 * 60 + 14,
  color: '',
};

/**
 * Monde, die die Zeitleiste zeigt: die des Kalenders der Welt (keine, wenn er keine hat – nichts wird erfunden);
 * ohne Kalender der Welt rechnet sie gregorianisch und zeigt den echten Mond.
 */
export const timelineMoons = (cal: CalendarDef | null): MoonDef[] => (cal && cal.months.length > 0 ? cal.moons : [EARTH_MOON]);

export interface HistoryDate {
  /** Absolutes Jahr (darf 0 oder negativ sein). */
  year: number;
  /** 0-basiert. */
  month: number;
  /** 1-basiert. */
  day: number;
  hour: number;
  minute: number;
}

const averageYear = (cal: CalendarDef) => Math.max(1, yearLength(cal, 1) + (cal.leapRule === 'gregorian' ? (yearLength(cal, 4) - yearLength(cal, 1)) * 0.2425 : 0));

/** Jahr, in dem ein Tag liegt – auch vor dem Jahr 1. */
function yearOfDay(cal: CalendarDef, dayIndex: number): number {
  let year = Math.floor(dayIndex / averageYear(cal)) + 1;
  while (daysBeforeYear(cal, year) > dayIndex) year--;
  while (daysBeforeYear(cal, year + 1) <= dayIndex) year++;
  return year;
}

/** Datum eines Zeitpunkts; anders als `fromTime` auch vor dem Jahr 1. */
export function dateAt(cal: CalendarDef, time: number): HistoryDate {
  const t = Math.floor(time);
  const dayIndex = Math.floor(t / MINUTES_PER_DAY);
  const year = yearOfDay(cal, dayIndex);
  let rest = dayIndex - daysBeforeYear(cal, year);
  let month = 0;
  while (month < cal.months.length - 1 && rest >= monthLength(cal, year, month)) {
    rest -= monthLength(cal, year, month);
    month++;
  }
  const minuteOfDay = t - dayIndex * MINUTES_PER_DAY;
  return { year, month, day: rest + 1, hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60 };
}

/** Rechnet die Zeit in Minuten in diesem Jahr noch genau? Darüber hinaus kämen Datumsrechnungen nicht mehr an ein Ende. */
export const isSafeYear = (cal: CalendarDef, year: number): boolean => (Math.abs(daysBeforeYear(cal, year)) + yearLength(cal, year)) * MINUTES_PER_DAY < Number.MAX_SAFE_INTEGER;

/** Zeitpunkt eines Datums (Beginn des Tages plus `minuteOfDay`); null, wenn es den Tag nicht gibt. */
export function timeAtDate(cal: CalendarDef, d: { year: number; month: number; day: number }, minuteOfDay = 0): number | null {
  if (!Number.isInteger(d.year) || !isSafeYear(cal, d.year) || d.month < 0 || d.month >= cal.months.length || d.day < 1 || d.day > monthLength(cal, d.year, d.month)) return null;
  let days = daysBeforeYear(cal, d.year);
  for (let m = 0; m < d.month; m++) days += monthLength(cal, d.year, m);
  return (days + d.day - 1) * MINUTES_PER_DAY + minuteOfDay;
}

/** Derselbe Tag `years` Jahre später (am Monatsende so nah wie möglich); die Uhrzeit bleibt. */
export function addYears(cal: CalendarDef, time: number, years: number): number {
  const d = dateAt(cal, time);
  const year = d.year + years;
  const day = Math.min(d.day, Math.max(1, monthLength(cal, year, d.month)));
  return timeAtDate(cal, { year, month: d.month, day }, d.hour * 60 + d.minute) ?? time;
}

/**
 * Angezeigtes Jahr in der Hauptzeitrechnung: „−340 NZ“. Hat der Kalender kein Kürzel, steht „Jahr“ davor („Jahr 1“) –
 * so ist eine Zahl hinter einem Monat nie mit einem Tag zu verwechseln.
 */
export function shownYear(cal: CalendarDef, year: number): string {
  const era = primaryEra(cal);
  const n = groupedYear(year - era.offset);
  return era.label ? `${n} ${era.label}` : `Jahr ${n}`;
}

/**
 * Ein Datumskopf („3. Februar“, „Februar“) mit Jahr. Mit Kürzel der Zeitrechnung immer „Februar 1 NZ“. Ohne Kürzel:
 * mit Tag wie im Weltkalender und in der Uhr „3. Februar 1205“ (der Tag steht vorn, die Zahl dahinter ist eindeutig
 * das Jahr), ohne Tag „Februar im Jahr 1“ (wie die Überschrift des Weltkalenders), nur das Jahr „Jahr 1“.
 * Eine Regel für alle Genauigkeiten und Ansichten.
 */
export function withYear(cal: CalendarDef, head: string, year: number): string {
  const h = head.replace(/\s+/g, ' ').trim();
  if (h === '') return shownYear(cal, year);
  const era = primaryEra(cal);
  const n = groupedYear(year - era.offset);
  if (era.label) return `${h} ${n} ${era.label}`;
  return /^\d+\./.test(h) ? `${h} ${n}` : `${h} im Jahr ${n}`;
}

/**
 * Eine Jahreszahl im deutschen Satz: echtes Minus, ab fünf Stellen mit Tausenderpunkten („−1.000.000“); vierstellige
 * Jahre bleiben ungeteilt („1150“).
 */
export function groupedYear(n: number): string {
  const abs = Math.abs(Math.trunc(n));
  const digits = abs >= 10000 ? String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(abs);
  return n < 0 ? `\u2212${digits}` : digits;
}

export type DatePrecision = 'year' | 'month' | 'day';

const two = (n: number) => String(n).padStart(2, '0');

/**
 * „12. Tauwind 701 NZ“, „Tauwind 701 NZ“, „701 NZ“ oder mit Uhrzeit „12. Tauwind 701 NZ, 08:30“. Ohne Kürzel der
 * Zeitrechnung: „12. Tauwind 701“, „Tauwind im Jahr 701“, „Jahr 701“.
 */
export function formatHistoryDate(cal: CalendarDef, time: number, precision: TimelinePrecision = 'day'): string {
  const d = dateAt(cal, time);
  const month = cal.months[d.month]?.name ?? '';
  if (precision === 'year') return shownYear(cal, d.year);
  if (precision === 'month') return withYear(cal, month, d.year);
  const day = withYear(cal, `${d.day}. ${month}`, d.year);
  return precision === 'time' ? `${day}, ${two(d.hour)}:${two(d.minute)}` : day;
}

/** Zeitpunkt oder Zeitraum eines Ereignisses in seiner Genauigkeit: „3. Laub 12 NZ → 20. Laub 14 NZ“. */
export function formatItemWhen(cal: CalendarDef, item: Pick<TimelineItem, 'start' | 'end'> & { precision?: TimelinePrecision }): string {
  const precision = item.precision ?? 'day';
  const from = formatHistoryDate(cal, item.start, precision);
  if (item.end === null) return from;
  const to = formatHistoryDate(cal, item.end, precision);
  return from === to ? from : `${from} → ${to}`;
}

/** Wochentag eines Zeitpunkts (auch vor dem Jahr 1); leer ohne Wochentage. */
export function weekdayAt(cal: CalendarDef, time: number): string {
  return cal.weekdays[weekdayOfDay(cal, Math.floor(time / MINUTES_PER_DAY))] ?? '';
}

// ── Datum eingeben ─────────────────────────────────────────────────────────

/** Ein Datum, wie es in den Eingabefeldern steht; das Jahr in der Hauptzeitrechnung. */
export interface DateDraft {
  day: string;
  month: number;
  year: string;
}

export function dateDraftOf(cal: CalendarDef, time: number): DateDraft {
  const d = dateAt(cal, time);
  return { day: String(d.day), month: d.month, year: String(d.year - primaryEra(cal).offset) };
}

const whole = (text: string): number | null => (/^\s*-?\d+\s*$/.test(text) ? Number(text) : null);

/**
 * Zeitpunkt der Eingabe; null, wenn es den Tag nicht gibt. Die Uhrzeit von `keep` bleibt erhalten, damit ein
 * übernommener Zeitpunkt beim Bearbeiten nicht ungefragt auf Mitternacht springt.
 */
export function timeOfDateDraft(cal: CalendarDef, draft: DateDraft, keep: number | null = null): number | null {
  const day = whole(draft.day);
  const shown = whole(draft.year);
  if (day === null || shown === null) return null;
  const minuteOfDay = keep === null ? 0 : keep - Math.floor(keep / MINUTES_PER_DAY) * MINUTES_PER_DAY;
  return timeAtDate(cal, { year: shown + primaryEra(cal).offset, month: draft.month, day }, minuteOfDay);
}

// ── Ansicht: Ausschnitt, Zoom, Achse ───────────────────────────────────────

export interface TimeView {
  from: number;
  to: number;
}

/** Kleinster Ausschnitt: eine Stunde. Größter: etwa 20 Milliarden Jahre. */
export const MIN_SPAN = 60;
export const MAX_SPAN = 1e16;
const YEAR_GUESS = 365.2425 * MINUTES_PER_DAY;

const clampSpan = (span: number) => Math.min(MAX_SPAN, Math.max(MIN_SPAN, span));

/**
 * Ausschnitt, in dem alle Zeiten Platz haben, mit etwas Rand – rechts mehr, denn dort stehen die Beschriftungen.
 * Ohne Zeiten ein Jahr um `around`.
 */
export function fitView(times: readonly number[], around: number): TimeView {
  const finite = times.filter((t) => Number.isFinite(t));
  if (finite.length === 0) return { from: around - YEAR_GUESS / 2, to: around + YEAR_GUESS / 2 };
  const lo = Math.min(...finite);
  const hi = Math.max(...finite);
  const inner = Math.max(hi - lo, MINUTES_PER_DAY / 1.3);
  const span = clampSpan(inner * 1.3);
  const from = lo - (span - (hi - lo)) / 6;
  return { from, to: from + span };
}

/** Zoomt um einen Punkt (Anteil 0–1 der Breite), der dabei unter dem Zeiger bleibt. `factor` < 1 = hinein. */
export function zoomView(v: TimeView, at: number, factor: number): TimeView {
  const span = v.to - v.from;
  const next = clampSpan(span * factor);
  const pivot = v.from + span * Math.min(1, Math.max(0, at));
  const from = pivot - (pivot - v.from) * (next / span);
  return { from, to: from + next };
}

/** Verschiebt um einen Anteil der Breite (positiv = später). */
export function panView(v: TimeView, by: number): TimeView {
  const d = (v.to - v.from) * by;
  return { from: v.from + d, to: v.to + d };
}

/** Bringt einen Zeitpunkt in die Mitte, ohne den Zoom zu ändern. */
export function centerView(v: TimeView, at: number): TimeView {
  const half = (v.to - v.from) / 2;
  return { from: at - half, to: at + half };
}

/**
 * Vergibt Zeilen: jeweils die oberste, deren letzter Abschnitt bei `a` schon zu Ende ist. Ein Baum über die Enden findet
 * sie ohne alle Zeilen durchzugehen – so bleibt es auch mit tausenden Ereignissen schnell. `count`: so viele Abschnitte
 * kommen höchstens.
 */
export function rowFinder(count: number): (a: number, b: number) => number {
  let size = 1;
  while (size < count) size *= 2;
  const min = new Float64Array(size * 2).fill(-Infinity);
  return (a, b) => {
    let n = 1;
    while (n < size) n = (min[n * 2] as number) <= a ? n * 2 : n * 2 + 1;
    const row = n - size;
    min[n] = Math.max(a, b);
    for (n >>= 1; n >= 1; n >>= 1) min[n] = Math.min(min[n * 2] as number, min[n * 2 + 1] as number);
    return row;
  };
}

/**
 * Verteilt Abschnitte [a, b] auf Zeilen, sodass sich in keiner Zeile zwei überlappen (früheste zuerst,
 * jeweils in die oberste freie Zeile). Mit `rank` (siehe `itemRanks`) gilt dessen Folge: Im selben Jahr steht oben, was
 * die kleinere Reihenfolge hat, auch wenn Monat und Tag später liegen. Ohne ihn steht bei gleichem Anfang das Längere oben. Gibt je Kennung die Zeile zurück.
 */
/** Wer zuerst eine Zeile bekommt: nach dem Platz in der Reihenfolge, sonst nach der Lage. */
export const comparePacked = (x: { a: number; b: number; rank?: number }, y: { a: number; b: number; rank?: number }): number =>
  (x.rank !== undefined && y.rank !== undefined ? x.rank - y.rank : 0) || x.a - y.a || compareRank(x.rank, y.rank) || y.b - x.b;

export function packRows(spans: readonly { id: string; a: number; b: number; rank?: number }[]): Map<string, number> {
  const place = rowFinder(spans.length);
  const out = new Map<string, number>();
  for (const s of [...spans].sort(comparePacked)) out.set(s.id, place(s.a, s.b));
  return out;
}

// ── Sessions aus der Chronik ───────────────────────────────────────────────

export interface SessionBar {
  id: string;
  title: string;
  start: number;
  end: number;
}

/** Die Sessions der Chronik als Balken in Weltzeit – abgeleitet, nichts wird kopiert. Eine laufende reicht bis jetzt. */
export function sessionBars(log: SessionLog, now: number): SessionBar[] {
  return sessionSpans(log).map((s) => ({ id: s.session.id, title: sessionLabel(s.session), start: s.from, end: s.to ?? Math.max(now, s.from) }));
}

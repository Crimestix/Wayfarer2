/**
 * Karten als Reiter einer Seite (wie in LegendKeeper): ein Kartenbild und Objekte darauf.
 * Koordinaten in Bildpixeln: x nach rechts, y nach unten, (0,0) = linke obere Ecke.
 */
import type { Page, PageTab } from './types';

export type PinShape = 'pin' | 'circle' | 'square';
export type LabelVisibility = 'always' | 'hover' | 'never';

export interface MapPin {
  id: string;
  x: number;
  y: number;
  /** Eigener Name (gilt, wenn nicht mit der Seite abgeglichen wird oder keine verknüpft ist). */
  name: string;
  /** Verknüpfte Seite – optional. */
  pageId: string | null;
  /** Name und Symbol von der verknüpften Seite übernehmen. */
  sync: boolean;
  icon: string;
  color: string;
  shape: PinShape;
  label: LabelVisibility;
  note: string;
}

/** Weg (offene Linie) oder Fläche (geschlossen) auf der Karte. */
export interface MapShape {
  id: string;
  kind: 'path' | 'region';
  points: [number, number][];
  name: string;
  pageId: string | null;
  color: string;
  /** Strichstärke in Bildschirmpixeln. */
  width: number;
  dashed: boolean;
  /** Deckkraft der Füllung (nur Flächen), 0 bis 1. */
  fill: number;
  label: LabelVisibility;
}

/** Maßstab: so viele Einheiten liegen in einem Bildpixel. */
export interface MapScale {
  perPixel: number;
  unit: string;
}

export interface PageMap {
  /** Kartenbild (Dateiname im Bilderordner) oder noch keins. */
  file: string | null;
  width: number;
  height: number;
  pins: MapPin[];
  shapes: MapShape[];
  scale: MapScale | null;
  /** Herkunft bei einer Übernahme (damit dieselbe Karte nicht doppelt ankommt). */
  sourceId: string | null;
}

export const PIN_COLORS = ['#d9a441', '#c0564b', '#7fa863', '#5b8fd6', '#a678d6', '#d9d6cf', '#3a3a3a'];
export const DEFAULT_PIN_COLOR = PIN_COLORS[0] as string;

export const EMPTY_MAP: PageMap = { file: null, width: 0, height: 0, pins: [], shapes: [], scale: null, sourceId: null };

export const isMapTab = (t: PageTab): t is PageTab & { map: PageMap } => t.map !== undefined;

/** Erster Kartenreiter der Seite (mit Bild), sonst null. */
export function firstMapTab(page: Pick<Page, 'tabs'>): string | null {
  return page.tabs.find((t) => isMapTab(t) && t.map.file !== null)?.id ?? null;
}

export function addMapTab(page: Page, id: string, name: string): Page {
  return { ...page, tabs: [...page.tabs, { id, name, content: { type: 'doc', content: [{ type: 'paragraph' }] }, map: EMPTY_MAP }] };
}

/** Karte eines Reiters ändern; andere Reiter bleiben unberührt. */
export function updateMap(page: Page, tabId: string, change: (m: PageMap) => PageMap): Page {
  return { ...page, tabs: page.tabs.map((t) => (t.id === tabId && t.map ? { ...t, map: change(t.map) } : t)) };
}

export function newPin(input: { id: string; x: number; y: number; name?: string; pageId?: string | null; icon?: string }): MapPin {
  return {
    id: input.id,
    x: input.x,
    y: input.y,
    name: input.name ?? '',
    pageId: input.pageId ?? null,
    sync: (input.pageId ?? null) !== null,
    icon: input.icon ?? 'map-pin',
    color: DEFAULT_PIN_COLOR,
    shape: 'pin',
    label: 'hover',
    note: '',
  };
}

export const addPin = (m: PageMap, pin: MapPin): PageMap => ({ ...m, pins: [...m.pins, pin] });
export const changePin = (m: PageMap, id: string, patch: Partial<MapPin>): PageMap => ({
  ...m,
  pins: m.pins.map((p) => (p.id === id ? { ...p, ...patch, id } : p)),
});
export const removePin = (m: PageMap, id: string): PageMap => ({ ...m, pins: m.pins.filter((p) => p.id !== id) });

/** Punkt auf das Bild beschränken. */
export function clampToMap(m: Pick<PageMap, 'width' | 'height'>, x: number, y: number): { x: number; y: number } {
  return { x: Math.min(m.width, Math.max(0, x)), y: Math.min(m.height, Math.max(0, y)) };
}

/** Was ein Pin zeigt: abgeglichen mit der Seite, sonst eigene Angaben. Gelöschte Seiten zählen nicht. */
export function pinView(pin: MapPin, get: (id: string) => Page | undefined): { name: string; icon: string; page: Page | null } {
  const linked = pin.pageId ? get(pin.pageId) : undefined;
  const page = linked && linked.deletedAt === null ? linked : null;
  if (page && pin.sync) return { name: page.title.trim() || 'Ohne Titel', icon: page.icon, page };
  return { name: pin.name.trim() || (page ? page.title.trim() : '') || 'Pin', icon: pin.icon, page };
}

/** Name einer Form: der eigene, sonst der Titel der verknüpften Seite. */
export function shapeName(shape: MapShape, get: (id: string) => Page | undefined): string {
  const linked = shape.pageId ? get(shape.pageId) : undefined;
  return shape.name.trim() || (linked && linked.deletedAt === null ? linked.title.trim() : '');
}

/** Pins dieser Karte, die auf eine Seite zeigen (für „Wird erwähnt in“ und Ähnliches). */
export function linkedPageIds(m: PageMap): string[] {
  return [...new Set(m.pins.map((p) => p.pageId).filter((x): x is string => x !== null))];
}

// ---------------------------------------------------------------- Lesen

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);

export function reviveMap(raw: unknown): PageMap {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const pins = Array.isArray(r['pins'])
    ? r['pins'].flatMap((p): MapPin[] => {
        if (typeof p !== 'object' || p === null) return [];
        const q = p as Record<string, unknown>;
        if (typeof q['id'] !== 'string') return [];
        return [{
          id: q['id'],
          x: num(q['x']),
          y: num(q['y']),
          name: str(q['name']),
          pageId: typeof q['pageId'] === 'string' ? q['pageId'] : null,
          sync: q['sync'] === true,
          icon: str(q['icon'], 'map-pin'),
          color: str(q['color'], DEFAULT_PIN_COLOR),
          shape: oneOf(q['shape'], ['pin', 'circle', 'square'] as const, 'pin'),
          label: oneOf(q['label'], ['always', 'hover', 'never'] as const, 'hover'),
          note: str(q['note']),
        }];
      })
    : [];
  const shapes = Array.isArray(r['shapes'])
    ? r['shapes'].flatMap((p): MapShape[] => {
        if (typeof p !== 'object' || p === null) return [];
        const q = p as Record<string, unknown>;
        if (typeof q['id'] !== 'string' || !Array.isArray(q['points'])) return [];
        const points = q['points'].flatMap((pt): [number, number][] =>
          Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number' ? [[pt[0], pt[1]]] : []);
        if (points.length < 2) return [];
        return [{
          id: q['id'],
          kind: q['kind'] === 'region' ? 'region' : 'path',
          points,
          name: str(q['name']),
          pageId: typeof q['pageId'] === 'string' ? q['pageId'] : null,
          color: str(q['color'], DEFAULT_PIN_COLOR),
          width: Math.min(20, Math.max(1, num(q['width'], 2))),
          dashed: q['dashed'] === true,
          fill: Math.min(1, Math.max(0, num(q['fill'], 0.3))),
          label: oneOf(q['label'], ['always', 'hover', 'never'] as const, 'hover'),
        }];
      })
    : [];
  const s = typeof r['scale'] === 'object' && r['scale'] !== null ? (r['scale'] as Record<string, unknown>) : null;
  const scale = s && num(s['perPixel']) > 0 ? { perPixel: num(s['perPixel']), unit: str(s['unit'], 'km') } : null;
  return {
    file: typeof r['file'] === 'string' ? r['file'] : null,
    width: Math.max(0, num(r['width'])),
    height: Math.max(0, num(r['height'])),
    pins,
    shapes,
    scale,
    sourceId: typeof r['sourceId'] === 'string' ? r['sourceId'] : null,
  };
}

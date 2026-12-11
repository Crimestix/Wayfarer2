/**
 * Kopieren und Einfügen von Kartenobjekten (Strg+C / Strg+V, „Kopieren“ / „Einfügen“ im Rechtsklick-Menü) –
 * auf derselben Karte oder auf einer anderen.
 *
 * - Kopiert werden Pins, Formen und Beschriftungen; Verbindungen nur, wenn beide Pins mitkopiert werden.
 * - Die Kopie merkt sich die Anordnung zueinander (Stellen relativ zur Mitte des Ganzen, in Bildpixeln).
 * - Eingefügt wird so, dass die Mitte an der gewünschten Stelle liegt – als Ganzes aufs Bild geschoben, damit nichts
 *   über den Rand fällt. Pins behalten ihre verknüpften Seiten. Eine Gruppe bleibt nur, wenn es sie auf der Zielkarte
 *   gibt; der Eingang bleibt, wo er war (eingefügte Pins sind keiner).
 * Reine Rechnung.
 */
import { clampToMap, unlinkObjects, type MapLabel, type MapLink, type MapPin, type MapShape, type PageMap } from './map';
import type { Page } from './types';

export interface MapClip {
  pins: MapPin[];
  shapes: MapShape[];
  labels: MapLabel[];
  links: MapLink[];
}

type XY = [number, number];

/** Alle Punkte der Objekte (Pins, Beschriftungen, Eckpunkte, Knickpunkte). */
function clipPoints(c: MapClip): XY[] {
  return [
    ...c.pins.map((p): XY => [p.x, p.y]),
    ...c.labels.map((l): XY => [l.x, l.y]),
    ...c.shapes.flatMap((s) => s.points),
    ...c.links.flatMap((l) => l.points),
  ];
}

function bounds(points: readonly XY[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

function shiftClip(c: MapClip, dx: number, dy: number): MapClip {
  const pt = ([x, y]: XY): XY => [x + dx, y + dy];
  return {
    pins: c.pins.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
    labels: c.labels.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })),
    shapes: c.shapes.map((s) => ({ ...s, points: s.points.map(pt) })),
    links: c.links.map((l) => ({ ...l, points: l.points.map(pt) })),
  };
}

/** Gewählte Objekte kopieren – null, wenn nichts davon auf der Karte ist. Die Stellen sind relativ zur Mitte. */
export function copyObjects(m: PageMap, ids: readonly string[]): MapClip | null {
  const set = new Set(ids);
  const pins = m.pins.filter((p) => set.has(p.id));
  const shapes = m.shapes.filter((s) => set.has(s.id));
  const labels = m.labels.filter((l) => set.has(l.id));
  if (pins.length + shapes.length + labels.length === 0) return null;
  const pinIds = new Set(pins.map((p) => p.id));
  const links = m.links.filter((l) => pinIds.has(l.a) && pinIds.has(l.b));
  const raw: MapClip = { pins, shapes, labels, links };
  const b = bounds(clipPoints({ ...raw, links: [] }));
  if (!b) return null;
  const clip = shiftClip(raw, -(b.minX + b.maxX) / 2, -(b.minY + b.maxY) / 2);
  // Tiefe Kopie: spätere Änderungen an der Karte ändern die Kopie nicht.
  return JSON.parse(JSON.stringify(clip)) as MapClip;
}

/** Wie viele Objekte die Kopie hat (Pins, Formen, Beschriftungen). */
export const clipSize = (c: MapClip): number => c.pins.length + c.shapes.length + c.labels.length;

/** Verschiebung, mit der der Bereich [min, max] auf [0, size] liegt – passt er nicht, liegt er am Anfang. */
function fitDelta(min: number, max: number, size: number): number {
  if (size <= 0) return 0;
  if (max - min > size) return -min;
  if (min < 0) return -min;
  if (max > size) return size - max;
  return 0;
}

/**
 * Kopie einfügen: die Mitte an `at` (Bildpixel), als Ganzes aufs Bild geschoben. Jedes Objekt bekommt eine neue
 * Kennung; Verbindungen zeigen auf die neuen Pins. Liefert die Karte und die Kennungen der neuen Objekte.
 */
export function pasteObjects(m: PageMap, clip: MapClip, at: { x: number; y: number }, makeId: () => string): { map: PageMap; ids: string[] } {
  if (clipSize(clip) === 0) return { map: m, ids: [] };
  let placed = shiftClip(clip, at.x, at.y);
  const b = bounds(clipPoints(placed));
  if (b && m.width > 0 && m.height > 0) {
    placed = shiftClip(placed, fitDelta(b.minX, b.maxX, m.width), fitDelta(b.minY, b.maxY, m.height));
  }
  // Was dann noch über den Rand ragt (größer als das Bild), wird an den Rand gesetzt.
  const clampXY = ([x, y]: XY): XY => {
    if (m.width <= 0 || m.height <= 0) return [x, y];
    const c = clampToMap(m, x, y);
    return [c.x, c.y];
  };
  const groups = new Set(m.groups.map((g) => g.id));
  const group = (id: string | null) => (id !== null && groups.has(id) ? id : null);
  const ids: string[] = [];
  const fresh = () => {
    const id = makeId();
    ids.push(id);
    return id;
  };
  const pinIds = new Map<string, string>();
  const pins = placed.pins.map((p): MapPin => {
    const id = fresh();
    pinIds.set(p.id, id);
    const [x, y] = clampXY([p.x, p.y]);
    return { ...p, id, x, y, entrance: false, groupId: group(p.groupId) };
  });
  const shapes = placed.shapes.map((s): MapShape => ({ ...s, id: fresh(), points: s.points.map(clampXY), groupId: group(s.groupId) }));
  const labels = placed.labels.map((l): MapLabel => {
    const [x, y] = clampXY([l.x, l.y]);
    return { ...l, id: fresh(), x, y, groupId: group(l.groupId) };
  });
  const links = placed.links.flatMap((l): MapLink[] => {
    const a = pinIds.get(l.a);
    const b2 = pinIds.get(l.b);
    return a !== undefined && b2 !== undefined ? [{ ...l, id: makeId(), a, b: b2, points: l.points.map(clampXY) }] : [];
  });
  return {
    map: { ...m, pins: [...m.pins, ...pins], shapes: [...m.shapes, ...shapes], labels: [...m.labels, ...labels], links: [...m.links, ...links] },
    ids,
  };
}

/**
 * Ausgeblendete Gruppen, in denen eines der Objekte liegt, wieder einblenden – damit Eingefügtes zu sehen ist (und
 * nicht unsichtbar ein zweites Mal eingefügt wird).
 */
export function showGroupsOf(m: PageMap, ids: readonly string[]): PageMap {
  const set = new Set(ids);
  const used = new Set<string>();
  for (const o of [...m.pins, ...m.shapes, ...m.labels]) if (set.has(o.id) && o.groupId !== null) used.add(o.groupId);
  if (!m.groups.some((g) => g.hidden && used.has(g.id))) return m;
  return { ...m, groups: m.groups.map((g) => (g.hidden && used.has(g.id) ? { ...g, hidden: false } : g)) };
}

/**
 * Kopie für eine andere Kampagne: dort gibt es die verknüpften Seiten nicht. Die Objekte werden darum ohne
 * Verknüpfung kopiert und zeigen Name und Symbol, wie sie zuletzt zu sehen waren (wie „Verknüpfung lösen“).
 */
export function copyUnlinked(m: PageMap, ids: readonly string[], get: (id: string) => Page | undefined): MapClip | null {
  return copyObjects(unlinkObjects(m, ids, get), ids);
}

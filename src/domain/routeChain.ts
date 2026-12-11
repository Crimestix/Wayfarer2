/**
 * Route über mehrere Punkte: Start, beliebig viele Zwischenpunkte, Ziel – einfach in die Karte geklickt.
 * Jedes Stück zwischen zwei Punkten folgt der gewohnten Route (`travel.route`: entlang der Wege, sonst geradeaus);
 * die Stücke werden zu einer Route zusammengesetzt. Reine Rechnung; Koordinaten in Bildpixeln.
 */
import { pointAlong, route, type Point, type Route, type RouteLeg, type RouteOptions, type RouteWaypoint } from './travel';
import type { PageMap } from './map';

/** Ein Punkt der Route: eine Stelle, ein Pin oder die Gruppenmarke (nur als Start). */
export interface RoutePoint {
  x: number;
  y: number;
  pinId: string | null;
  party: boolean;
}

/**
 * Start, Zwischenpunkte und Ziel. `via` darf fehlen (so sah eine Route früher aus: nur Start und Ziel) – dann gibt
 * es keine Zwischenpunkte.
 */
export interface RouteEnds {
  start: RoutePoint | null;
  via?: RoutePoint[];
  end: RoutePoint | null;
}

export const NO_ENDS: RouteEnds = { start: null, via: [], end: null };

/** Alle Punkte der Reihe nach. Zwischenpunkte ohne Start oder Ziel gibt es nicht – sie zählen dann nicht. */
export function chainPoints(ends: RouteEnds): RoutePoint[] {
  if (!ends.start) return [];
  if (!ends.end) return [ends.start];
  return [ends.start, ...(ends.via ?? []), ends.end];
}

/** Aus einer Punktliste: der erste ist der Start, der letzte das Ziel, dazwischen die Zwischenpunkte. */
export function fromPoints(points: readonly RoutePoint[]): RouteEnds {
  const first = points[0];
  if (!first) return NO_ENDS;
  if (points.length === 1) return { start: first, via: [], end: null };
  const rest = points.slice(1).map((p) => ({ ...p, party: false }));
  return { start: first, via: rest.slice(0, -1), end: rest[rest.length - 1] ?? null };
}

const samePoint = (a: RoutePoint, b: RoutePoint) => (a.pinId !== null && a.pinId === b.pinId) || (a.party && b.party) || (a.x === b.x && a.y === b.y);

/** Einen Punkt hinten anhängen – derselbe Punkt wie der letzte zählt nicht noch einmal (Doppelklick). */
export function appendPoint(ends: RouteEnds, p: RoutePoint): RouteEnds {
  const points = chainPoints(ends);
  const last = points[points.length - 1];
  if (last && samePoint(last, p)) return ends;
  return fromPoints([...points, p]);
}

/** Den letzten Punkt zurücknehmen. */
export function popPoint(ends: RouteEnds): RouteEnds {
  return fromPoints(chainPoints(ends).slice(0, -1));
}

/** Den Start setzen oder ersetzen – Zwischenpunkte und Ziel bleiben. */
export function setStartPoint(ends: RouteEnds, p: RoutePoint): RouteEnds {
  const points = chainPoints(ends);
  return fromPoints([p, ...points.slice(1)]);
}

/** Punkt Nummer `index` an eine neue Stelle (Ziehen) – ein Pin oder die Gruppe ist er danach nicht mehr. */
export function movePoint(ends: RouteEnds, index: number, at: Point): RouteEnds {
  const points = chainPoints(ends);
  if (index < 0 || index >= points.length) return ends;
  return fromPoints(points.map((p, i) => (i === index ? { x: at.x, y: at.y, pinId: null, party: false } : p)));
}

/** Einen Punkt vor Nummer `index` einfügen (auf der Linie zwischen zwei Punkten). */
export function insertPoint(ends: RouteEnds, index: number, p: RoutePoint): RouteEnds {
  const points = chainPoints(ends);
  if (index <= 0 || index > points.length) return ends;
  return fromPoints([...points.slice(0, index), p, ...points.slice(index)]);
}

/** Punkt Nummer `index` herausnehmen. */
export function removePoint(ends: RouteEnds, index: number): RouteEnds {
  const points = chainPoints(ends);
  if (index < 0 || index >= points.length) return ends;
  return fromPoints(points.filter((_, i) => i !== index));
}

/** Den Punkt an diesem Pin herausnehmen (kommt der Pin mehrmals vor: den letzten). Ohne ihn bleibt alles, wie es war. */
export function removePinPoint(ends: RouteEnds, pinId: string): RouteEnds {
  const points = chainPoints(ends);
  for (let i = points.length - 1; i >= 0; i--) if (points[i]?.pinId === pinId) return removePoint(ends, i);
  return ends;
}

/** Liegt ein Punkt der Route auf diesem Pin? */
export const routeHasPin = (ends: RouteEnds, pinId: string): boolean => chainPoints(ends).some((p) => p.pinId === pinId);

/**
 * „Route von hier“: mit dem Routen-Werkzeug (die Route ist zu sehen) wird nur der Start ersetzt – Zwischenpunkte und
 * Ziel bleiben. Sonst beginnt eine neue Route: eine alte, gerade nicht gezeigte zählt nicht mehr.
 */
export function routeFromHere(ends: RouteEnds, p: RoutePoint, routeShown: boolean): RouteEnds {
  return routeShown ? setStartPoint(ends, p) : { start: p, via: [], end: null };
}

/**
 * „Route hierher“: mit dem Routen-Werkzeug ein weiterer Punkt der gezeigten Route. Sonst eine neue Route von der Gruppe
 * (`party`) hierher; ohne Gruppenmarke null.
 */
export function routeToHere(ends: RouteEnds, p: RoutePoint, routeShown: boolean, party: RoutePoint | null): RouteEnds | null {
  const here = { ...p, party: false };
  if (routeShown && ends.start) return appendPoint(ends, here);
  return party ? appendPoint({ start: party, via: [], end: null }, here) : null;
}

/** Gilt der Punkt an diesem Pin? (für „der letzte Klick war dieser Pin“) */
export const lastPointIsPin = (ends: RouteEnds, pinId: string): boolean => {
  const points = chainPoints(ends);
  return points[points.length - 1]?.pinId === pinId;
};

/**
 * Routen-Stücke zu einer Route zusammensetzen: Linie, Länge und Abschnitte hintereinander (gleiche Abschnitte an der
 * Naht verschmelzen), Wegpunkte mit ihrer Entfernung vom gemeinsamen Start – jeder Pin nur beim ersten Vorbeikommen.
 */
export function joinRoutes(parts: readonly Route[]): Route {
  const points: [number, number][] = [];
  const legs: RouteLeg[] = [];
  const waypoints: RouteWaypoint[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (const part of parts) {
    for (const p of part.points) {
      const last = points[points.length - 1];
      if (last && last[0] === p[0] && last[1] === p[1]) continue;
      points.push([p[0], p[1]]);
    }
    for (const leg of part.legs) {
      if (leg.length <= 0) continue;
      const prev = legs[legs.length - 1];
      if (prev && prev.kind === leg.kind && prev.pathId === leg.pathId) prev.length += leg.length;
      else legs.push({ ...leg });
    }
    for (const w of part.waypoints) {
      if (seen.has(w.pinId)) continue;
      seen.add(w.pinId);
      waypoints.push({ ...w, distanceFromStart: offset + w.distanceFromStart });
    }
    offset += part.length;
  }
  return { points, length: offset, legs, waypoints };
}

/** Route durch mehrere Punkte; `joints`: Entfernung jedes Punkts vom Start entlang der Route (Bildpixel). */
export type ChainRoute = Route & { joints: number[] };

/**
 * Route durch alle Punkte der Reihe nach: jedes Stück wie `travel.route`, dann zusammengesetzt. null bei weniger als
 * zwei Punkten.
 */
export function chainRoute<P extends Point>(
  map: Pick<PageMap, 'shapes' | 'pins'>,
  points: readonly P[],
  opts: RouteOptions = {},
  /** Eigener Weg für ein Stück (etwa über die Verbindungen von Pin zu Pin); null: wie `travel.route`. */
  legRoute?: (from: P, to: P) => Route | null,
): ChainRoute | null {
  if (points.length < 2) return null;
  const parts: Route[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as P;
    const b = points[i] as P;
    parts.push(legRoute?.(a, b) ?? route(map, a, b, opts));
  }
  const joints = [0];
  for (const part of parts) joints.push((joints[joints.length - 1] as number) + part.length);
  return { ...joinRoutes(parts), joints };
}

/**
 * Stellen zum Einfügen eines Punkts: die Mitte jedes Stücks, gemessen entlang der Route (so liegt sie auch auf einem
 * Weg auf der Linie). `index`: dort wird der neue Punkt eingefügt (`insertPoint`).
 */
export function insertSpots(r: Pick<ChainRoute, 'points' | 'joints'>): { index: number; x: number; y: number }[] {
  const out: { index: number; x: number; y: number }[] = [];
  for (let i = 1; i < r.joints.length; i++) {
    const a = r.joints[i - 1] as number;
    const b = r.joints[i] as number;
    if (!(b > a)) continue;
    const at = pointAlong(r.points, (a + b) / 2);
    if (at) out.push({ index: i, x: at.x, y: at.y });
  }
  return out;
}

/** Kurz für die Fläche: „3 Punkte“ – oder die Namen („Furt › Mühle“), wenn es höchstens drei Pins sind. */
export function viaText(via: readonly RoutePoint[], nameOf: (pinId: string) => string | null): string | null {
  if (via.length === 0) return null;
  const names = via.map((p) => (p.pinId !== null ? nameOf(p.pinId) : null));
  if (names.every((n): n is string => n !== null) && names.length <= 3) return names.join(' › ');
  return `${via.length} ${via.length === 1 ? 'Punkt' : 'Punkte'}`;
}

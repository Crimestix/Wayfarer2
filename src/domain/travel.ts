/**
 * Messen und Reisen auf der Karte: Eichen, Messen, Maßstabsleiste, Route entlang der eingezeichneten
 * Wege, Reisedauer und „Reise antreten“. Alles reine Rechnung; Koordinaten in Bildpixeln.
 */
import { advanceTo, MINUTES_PER_DAY, undoAdvance, type World } from './calendar';
import {
  convertLength, formatMeasure, formatUnitValue, germanNumber, knownUnit, pathLength,
  type MapPin, type MapScale, type MapShape, type MapUnit, type PageMap,
} from './map';

export {
  convertLength, formatLength, formatUnitValue, knownUnit, MAP_UNITS, parseUnit, setParty, setScale, UNIT_LABELS, type MapUnit,
} from './map';

export interface Point {
  x: number;
  y: number;
}

type Pt = [number, number];

// ---------------------------------------------------------------- Eichen und Messen

/**
 * Maßstab aus einer bekannten Strecke: von a nach b (Bildpixel) sind es `realDistance` Einheiten.
 * Ohne Strecke oder ohne brauchbare Länge gibt es keinen Maßstab (null).
 */
export function calibrate(a: Point, b: Point, realDistance: number, unit: string): MapScale | null {
  const pixels = Math.hypot(b.x - a.x, b.y - a.y);
  if (!Number.isFinite(pixels) || !(pixels > 0) || !Number.isFinite(realDistance) || !(realDistance > 0)) return null;
  const perPixel = realDistance / pixels;
  return Number.isFinite(perPixel) && perPixel > 0 ? { perPixel, unit } : null;
}

export interface Measurement {
  /** Länge in Bildpixeln. */
  pixels: number;
  /** Länge in Welteinheiten als Text – null, solange die Karte keinen Maßstab hat. */
  text: string | null;
}

/** Gemessene Linie (beliebig viele Punkte). */
export function measureLine(points: readonly (readonly [number, number])[], scale: MapScale | null): Measurement {
  const pixels = pathLength(points);
  return { pixels, text: formatMeasure(pixels, scale, 'length') };
}

/**
 * Länge in den Einheiten des Maßstabs (z. B. für die Reisedauer) – null ohne Maßstab.
 * `unit` ist null, wenn der Maßstab eine eigene Einheit nennt, die sich nicht umrechnen lässt.
 */
export function lengthInUnits(pixels: number, scale: MapScale | null): { value: number; unit: MapUnit | null } | null {
  if (!scale || !(scale.perPixel > 0) || !Number.isFinite(pixels)) return null;
  return { value: pixels * scale.perPixel, unit: knownUnit(scale.unit) };
}

// ---------------------------------------------------------------- Maßstabsleiste

export interface ScaleBar {
  /** „5 km“, „200 m“, „10 Meilen“ */
  label: string;
  /** Breite der Leiste in Bildschirmpixeln. */
  screenWidth: number;
  value: number;
  /** Einheit der Beschriftung – null bei einer eigenen Einheit des Maßstabs (sie bleibt stehen, wie sie ist). */
  unit: MapUnit | null;
}

/** Größter runder Wert (1, 2 oder 5 mal Zehnerpotenz), der nicht über `max` liegt. */
export function roundBelow(max: number): number {
  if (!Number.isFinite(max) || !(max > 0)) return 0;
  const exp = Math.floor(Math.log10(max));
  for (const e of [exp + 1, exp, exp - 1]) {
    const pow = 10 ** e;
    for (const f of [5, 2, 1]) {
      const v = f * pow;
      if (v <= max * (1 + 1e-12)) return e < 0 ? Number(v.toFixed(-e)) : v;
    }
  }
  return 0;
}

/**
 * Maßstabsleiste: ein runder Wert, der in `maxScreenWidth` Bildschirmpixel passt.
 * `pixelsPerScreenPx` = Bildpixel je Bildschirmpixel bei der aktuellen Zoomstufe (Leaflet: 2^-zoom).
 * Ohne Maßstab gibt es keine Leiste (null).
 */
export function scaleBar(scale: MapScale | null, pixelsPerScreenPx: number, maxScreenWidth: number): ScaleBar | null {
  if (!scale || !(scale.perPixel > 0) || !(pixelsPerScreenPx > 0) || !(maxScreenWidth > 0)) return null;
  const base = knownUnit(scale.unit);
  const perScreenPx = scale.perPixel * pixelsPerScreenPx;
  const max = perScreenPx * maxScreenWidth;
  if (!Number.isFinite(max) || !(max > 0)) return null;
  if (base === null) {
    // Eigene Einheit: nicht umrechnen, nur beschriften – wie beim Messen.
    const own = roundBelow(max);
    if (!(own > 0)) return null;
    const text = scale.unit.trim();
    return { label: `${germanNumber(own)}${text ? ` ${text}` : ''}`, screenWidth: own / perScreenPx, value: own, unit: null };
  }
  const unit: MapUnit =
    base === 'km' && max < 1 ? 'm' : base === 'm' && max >= 1000 ? 'km' : base === 'mi' && max < 0.2 ? 'ft' : base === 'ft' && max >= 5280 ? 'mi' : base;
  const value = roundBelow(convertLength(max, base, unit));
  if (!(value > 0)) return null;
  return { label: formatUnitValue(value, unit), screenWidth: convertLength(value, unit, base) / perScreenPx, value, unit };
}

// ---------------------------------------------------------------- Wegenetz

export interface RouteOptions {
  /** Wie nah (Bildpixel) Wegpunkte beieinander oder an einem anderen Weg liegen müssen, um verbunden zu sein. */
  tolerance?: number;
  /** Wie nah (Bildpixel) ein Pin an der Route liegen muss, um als Wegpunkt zu zählen. */
  waypointTolerance?: number;
  /** Nur Sichtbares beachten (Wege und Pins); ohne Angabe zählt alles. */
  visible?: (obj: MapShape | MapPin) => boolean;
  /**
   * Wie viel beschwerlicher Querfeldein gegenüber einem Weg zählt, wenn zwischen „den Wegen folgen“
   * und „geradeaus“ gewählt wird (Vorgabe 3: ein Weg darf bis zum Dreifachen der Luftlinie lang sein).
   * `Infinity`: immer den Wegen folgen, solange der Abstecher zu ihnen kürzer ist als die Luftlinie.
   */
  offroadFactor?: number;
  /** Vorab gebautes Wegenetz (`buildNetwork`) – spart die Arbeit, wenn sich die Karte nicht geändert hat. */
  network?: RoadNetwork;
}

export const DEFAULT_JUNCTION_TOLERANCE = 4;
export const DEFAULT_WAYPOINT_TOLERANCE = 12;
export const DEFAULT_OFFROAD_FACTOR = 3;

interface NetSegment {
  pathId: string;
  /** Knoten am Anfang und Ende der Strecke. */
  a: number;
  b: number;
  /** Knoten, die unterwegs auf der Strecke liegen (Abzweige anderer Wege): Lage 0 bis 1 und Knoten. */
  splits: { t: number; node: number }[];
}

/** Wegenetz aus allen Wegen der Karte. Unveränderlich; `route` baut für Start und Ziel nur darauf auf. */
export interface RoadNetwork {
  nodes: readonly Pt[];
  segments: readonly NetSegment[];
  /** Kurze Verbindungen von einem Wegpunkt zu seinem Anschluss auf der Strecke eines anderen Wegs. */
  links: readonly { a: number; b: number; pathId: string }[];
  pathNames: ReadonlyMap<string, string>;
  /** Je Strecke das zusammenhängende Teilnetz, zu dem sie gehört. */
  components: readonly number[];
  tolerance: number;
}

function nearestOnSegment(a: Pt, b: Pt, x: number, y: number): { t: number; x: number; y: number; d: number } {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * vx + (y - a[1]) * vy) / len2));
  const qx = a[0] + t * vx;
  const qy = a[1] + t * vy;
  return { t, x: qx, y: qy, d: Math.hypot(qx - x, qy - y) };
}

/**
 * Netz bauen: jeder Wegpunkt ist ein Knoten; Punkte, die näher als die Toleranz beieinanderliegen, sind
 * dieselbe Kreuzung (bei demselben Weg nur, wenn er dazwischen ein Stück gelaufen ist – eine Schleife);
 * ein Wegpunkt, der auf einer Strecke liegt, schließt dort an; Strecken, die sich kreuzen, sind an der
 * Kreuzung verbunden.
 */
export function buildNetwork(map: Pick<PageMap, 'shapes'>, opts: Pick<RouteOptions, 'tolerance' | 'visible'> = {}): RoadNetwork {
  const tolerance = Math.max(0, opts.tolerance ?? DEFAULT_JUNCTION_TOLERANCE);
  const paths = map.shapes.filter((s) => s.kind === 'path' && s.points.length >= 2 && (opts.visible ? opts.visible(s) : true));
  const nodes: Pt[] = [];
  const nodePath: string[] = [];
  /** Wie weit der Weg gelaufen war, als er den Knoten anlegte. */
  const nodeAlong: number[] = [];
  const cell = tolerance > 0 ? tolerance : 1;
  const grid = new Map<string, number[]>();
  const key = (cx: number, cy: number) => `${cx}:${cy}`;

  /**
   * Knoten für einen Wegpunkt: eine nahe Kreuzung, sonst ein neuer. `along`: wie weit der Weg bis hierher gelaufen ist.
   */
  const nodeFor = (x: number, y: number, pathId: string, along: number): number => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    let best = -1;
    let bestD = Infinity;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const n of grid.get(key(i, j)) ?? []) {
          const p = nodes[n] as Pt;
          const d = Math.hypot(p[0] - x, p[1] - y);
          // Eng gesetzte Nachbarpunkte desselben Wegs bleiben getrennt; kommt der Weg nach einem Stück
          // an einen eigenen Punkt zurück (Ring, Schlaufe), ist es derselbe Knoten.
          const same = nodePath[n] === pathId;
          const ok = same ? d === 0 || (d <= tolerance && along - (nodeAlong[n] as number) > 3 * tolerance) : d <= tolerance;
          if (d < bestD && ok) {
            best = n;
            bestD = d;
          }
        }
      }
    }
    if (best >= 0) return best;
    nodes.push([x, y]);
    nodePath.push(pathId);
    nodeAlong.push(along);
    const k = key(cx, cy);
    const list = grid.get(k);
    if (list) list.push(nodes.length - 1);
    else grid.set(k, [nodes.length - 1]);
    return nodes.length - 1;
  };

  const segments: NetSegment[] = [];
  const pathNames = new Map<string, string>();
  const perPath: { id: string; first: number; count: number; box: [number, number, number, number]; vertexNodes: number[] }[] = [];
  for (const s of paths) {
    if (s.name.trim()) pathNames.set(s.id, s.name.trim());
    let along = 0;
    const vertexNodes = s.points.map(([x, y], i) => {
      const before = s.points[i - 1];
      if (before) along += Math.hypot(x - before[0], y - before[1]);
      return nodeFor(x, y, s.id, along);
    });
    const first = segments.length;
    for (let i = 1; i < vertexNodes.length; i++) {
      const a = vertexNodes[i - 1] as number;
      const b = vertexNodes[i] as number;
      if (a !== b) segments.push({ pathId: s.id, a, b, splits: [] });
    }
    const xs = s.points.map((p) => p[0]);
    const ys = s.points.map((p) => p[1]);
    perPath.push({
      id: s.id, first, count: segments.length - first, vertexNodes,
      box: [Math.min(...xs) - tolerance, Math.min(...ys) - tolerance, Math.max(...xs) + tolerance, Math.max(...ys) + tolerance],
    });
  }

  /** Rahmen jeder Strecke (ohne Toleranz) – spart die genaue Rechnung, wo nichts in der Nähe liegt. */
  const segBox = segments.map((seg): [number, number, number, number] => {
    const a = nodes[seg.a] as Pt;
    const b = nodes[seg.b] as Pt;
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  });

  // Wegpunkte, die auf einer Strecke liegen (eines anderen Wegs oder einer anderen Strecke desselben Wegs),
  // schließen dort an: die Strecke bekommt an der Stelle einen eigenen Knoten (sie bleibt gerade), der
  // Wegpunkt ist mit ihm verbunden.
  const links: { a: number; b: number; pathId: string }[] = [];
  const linked = new Set<string>();
  for (const p of perPath) {
    for (const q of perPath) {
      if (p.box[0] > q.box[2] || p.box[2] < q.box[0] || p.box[1] > q.box[3] || p.box[3] < q.box[1]) continue;
      for (const n of new Set(p.vertexNodes)) {
        const [x, y] = nodes[n] as Pt;
        if (x < q.box[0] || x > q.box[2] || y < q.box[1] || y > q.box[3]) continue;
        for (let i = q.first; i < q.first + q.count; i++) {
          const seg = segments[i] as NetSegment;
          if (seg.a === n || seg.b === n) continue;
          const sb = segBox[i] as [number, number, number, number];
          if (x < sb[0] - tolerance || x > sb[2] + tolerance || y < sb[1] - tolerance || y > sb[3] + tolerance) continue;
          const hit = nearestOnSegment(nodes[seg.a] as Pt, nodes[seg.b] as Pt, x, y);
          if (!(hit.d <= tolerance && hit.t > 0 && hit.t < 1) || linked.has(`${i}:${n}`)) continue;
          linked.add(`${i}:${n}`);
          if (hit.d === 0) {
            seg.splits.push({ t: hit.t, node: n });
            continue;
          }
          const at = nodes.push([hit.x, hit.y]) - 1;
          seg.splits.push({ t: hit.t, node: at });
          links.push({ a: at, b: n, pathId: p.id });
        }
      }
    }
  }

  // Strecken, die sich kreuzen, ohne dort einen Punkt zu haben (zwei übereinander gezeichnete Straßen):
  // beide bekommen an der Kreuzung denselben Knoten. Nah an einem Eckpunkt ist schon oben verbunden.
  const farFrom = (x: number, y: number, n: number) => Math.hypot((nodes[n] as Pt)[0] - x, (nodes[n] as Pt)[1] - y) > tolerance;
  for (let pi = 0; pi < perPath.length; pi++) {
    const p = perPath[pi] as (typeof perPath)[number];
    for (let qi = pi; qi < perPath.length; qi++) {
      const q = perPath[qi] as (typeof perPath)[number];
      if (p.box[0] > q.box[2] || p.box[2] < q.box[0] || p.box[1] > q.box[3] || p.box[3] < q.box[1]) continue;
      for (let i = p.first; i < p.first + p.count; i++) {
        const s1 = segments[i] as NetSegment;
        const b1 = segBox[i] as [number, number, number, number];
        for (let j = p === q ? i + 1 : q.first; j < q.first + q.count; j++) {
          const s2 = segments[j] as NetSegment;
          if (s1.a === s2.a || s1.a === s2.b || s1.b === s2.a || s1.b === s2.b) continue;
          const b2 = segBox[j] as [number, number, number, number];
          if (b1[0] > b2[2] || b1[2] < b2[0] || b1[1] > b2[3] || b1[3] < b2[1]) continue;
          const a1 = nodes[s1.a] as Pt;
          const e1 = nodes[s1.b] as Pt;
          const a2 = nodes[s2.a] as Pt;
          const e2 = nodes[s2.b] as Pt;
          const rx = e1[0] - a1[0];
          const ry = e1[1] - a1[1];
          const sx = e2[0] - a2[0];
          const sy = e2[1] - a2[1];
          const den = rx * sy - ry * sx;
          if (den === 0) continue;
          const t = ((a2[0] - a1[0]) * sy - (a2[1] - a1[1]) * sx) / den;
          const u = ((a2[0] - a1[0]) * ry - (a2[1] - a1[1]) * rx) / den;
          if (!(t > 0 && t < 1 && u > 0 && u < 1)) continue;
          const x = a1[0] + t * rx;
          const y = a1[1] + t * ry;
          if (!(farFrom(x, y, s1.a) && farFrom(x, y, s1.b) && farFrom(x, y, s2.a) && farFrom(x, y, s2.b))) continue;
          const at = nodes.push([x, y]) - 1;
          s1.splits.push({ t, node: at });
          s2.splits.push({ t: u, node: at });
        }
      }
    }
  }

  // Zusammenhängende Teilnetze: Start und Ziel einer Route müssen im selben anschließen.
  const parent = nodes.map((_, i) => i);
  const find = (n: number): number => {
    let r = n;
    while (parent[r] !== r) r = parent[r] as number;
    while (parent[n] !== r) {
      const next = parent[n] as number;
      parent[n] = r;
      n = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  for (const seg of segments) {
    union(seg.a, seg.b);
    for (const sp of seg.splits) union(seg.a, sp.node);
  }
  for (const l of links) union(l.a, l.b);
  const components = segments.map((seg) => find(seg.a));
  return { nodes, segments, links, pathNames, components, tolerance };
}

// ---------------------------------------------------------------- Route

export interface RouteLeg {
  /** „road“: entlang eines eingezeichneten Wegs; „offroad“: querfeldein (gerade Linie). */
  kind: 'road' | 'offroad';
  /** Länge in Bildpixeln. */
  length: number;
  pathId?: string;
  /** Eigener Name des Wegs, wenn er einen hat (Namen verknüpfter Seiten löst der Aufrufer über `pathId` auf). */
  pathName?: string;
}

export interface RouteWaypoint {
  pinId: string;
  /** Eigener Name des Pins, wenn er einen hat (sonst löst der Aufrufer den Namen über `pinId` auf). */
  name?: string;
  /** Strecke vom Start bis zu diesem Pin, in Bildpixeln. */
  distanceFromStart: number;
}

export interface Route {
  points: Pt[];
  /** Gesamtlänge in Bildpixeln. */
  length: number;
  legs: RouteLeg[];
  waypoints: RouteWaypoint[];
}

interface Attach {
  segment: number;
  t: number;
  x: number;
  y: number;
  d: number;
}

/** Nächster Anschluss an jedes zusammenhängende Teilnetz. */
function attach(net: RoadNetwork, p: Point): Map<number, Attach> {
  const best = new Map<number, Attach>();
  for (let i = 0; i < net.segments.length; i++) {
    const seg = net.segments[i] as NetSegment;
    const hit = nearestOnSegment(net.nodes[seg.a] as Pt, net.nodes[seg.b] as Pt, p.x, p.y);
    const comp = net.components[i] as number;
    const cur = best.get(comp);
    if (!cur || hit.d < cur.d) best.set(comp, { segment: i, t: hit.t, x: hit.x, y: hit.y, d: hit.d });
  }
  return best;
}

interface Edge {
  to: number;
  length: number;
  pathId: string;
}

/** Kleinster-zuerst-Haufen für Dijkstra. */
class MinHeap {
  private readonly items: { node: number; cost: number }[] = [];
  get size(): number {
    return this.items.length;
  }
  push(node: number, cost: number): void {
    const a = this.items;
    a.push({ node, cost });
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((a[parent] as { cost: number }).cost <= (a[i] as { cost: number }).cost) break;
      [a[parent], a[i]] = [a[i] as { node: number; cost: number }, a[parent] as { node: number; cost: number }];
      i = parent;
    }
  }
  pop(): { node: number; cost: number } | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0 && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && (a[l] as { cost: number }).cost < (a[m] as { cost: number }).cost) m = l;
        if (r < a.length && (a[r] as { cost: number }).cost < (a[m] as { cost: number }).cost) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i] as { node: number; cost: number }, a[m] as { node: number; cost: number }];
        i = m;
      }
    }
    return top;
  }
}

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function straightRoute(start: Point, end: Point): Omit<Route, 'waypoints'> {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  return { points: [[start.x, start.y], [end.x, end.y]], length, legs: [{ kind: 'offroad', length }] };
}

/** Kürzeste Verbindung über das Netz zwischen den Anschlusspunkten von Start und Ziel – null, wenn es keine gibt. */
function networkRoute(net: RoadNetwork, start: Point, end: Point): Omit<Route, 'waypoints'> | null {
  // Start und Ziel schließen am selben Teilnetz an – an dem, zu dem es zusammen am wenigsten querfeldein geht.
  // (Ein kurzes, unverbundenes Wegstück gleich neben dem Start verdeckt so nicht die Straße dahinter.)
  const starts = attach(net, start);
  const targets = attach(net, end);
  let from: Attach | null = null;
  let to: Attach | null = null;
  for (const [comp, s] of starts) {
    const e = targets.get(comp);
    if (e && (!from || !to || s.d + e.d < from.d + to.d)) {
      from = s;
      to = e;
    }
  }
  if (!from || !to) return null;
  const nodes: Pt[] = net.nodes.map(([x, y]): Pt => [x, y]);
  const startNode = nodes.push([from.x, from.y]) - 1;
  const endNode = nodes.push([to.x, to.y]) - 1;
  const extra = new Map<number, { t: number; node: number }[]>();
  const addExtra = (a: Attach, node: number) => extra.set(a.segment, [...(extra.get(a.segment) ?? []), { t: a.t, node }]);
  addExtra(from, startNode);
  addExtra(to, endNode);

  const edges: Edge[][] = nodes.map(() => []);
  net.segments.forEach((seg, i) => {
    const more = extra.get(i);
    const inner = more ? [...seg.splits, ...more] : seg.splits;
    const chain = inner.length === 0 ? [seg.a, seg.b] : [seg.a, ...[...inner].sort((p, q) => p.t - q.t).map((s) => s.node), seg.b];
    for (let k = 1; k < chain.length; k++) {
      const a = chain[k - 1] as number;
      const b = chain[k] as number;
      if (a === b) continue;
      const length = dist(nodes[a] as Pt, nodes[b] as Pt);
      (edges[a] as Edge[]).push({ to: b, length, pathId: seg.pathId });
      (edges[b] as Edge[]).push({ to: a, length, pathId: seg.pathId });
    }
  });

  for (const l of net.links) {
    const length = dist(nodes[l.a] as Pt, nodes[l.b] as Pt);
    (edges[l.a] as Edge[]).push({ to: l.b, length, pathId: l.pathId });
    (edges[l.b] as Edge[]).push({ to: l.a, length, pathId: l.pathId });
  }

  const cost = nodes.map(() => Infinity);
  const prev: ({ node: number; pathId: string } | null)[] = nodes.map(() => null);
  const heap = new MinHeap();
  cost[startNode] = 0;
  heap.push(startNode, 0);
  while (heap.size > 0) {
    const top = heap.pop();
    if (!top) break;
    if (top.cost > (cost[top.node] as number)) continue;
    if (top.node === endNode) break;
    for (const e of edges[top.node] as Edge[]) {
      const c = top.cost + e.length;
      if (c < (cost[e.to] as number)) {
        cost[e.to] = c;
        prev[e.to] = { node: top.node, pathId: e.pathId };
        heap.push(e.to, c);
      }
    }
  }
  if (!Number.isFinite(cost[endNode] as number)) return null;

  // Rückwärts vom Ziel zum Start, dann umdrehen.
  const steps: { node: number; pathId: string }[] = [];
  for (let n = endNode; n !== startNode; ) {
    const p = prev[n];
    if (!p) return null;
    steps.push({ node: n, pathId: p.pathId });
    n = p.node;
  }
  steps.reverse();

  const points: Pt[] = [[start.x, start.y]];
  const legs: RouteLeg[] = [];
  const push = (p: Pt, leg: Omit<RouteLeg, 'length'>) => {
    const last = points[points.length - 1] as Pt;
    const length = dist(last, p);
    if (length === 0) return;
    points.push(p);
    const lastLeg = legs[legs.length - 1];
    if (lastLeg && lastLeg.kind === leg.kind && lastLeg.pathId === leg.pathId) lastLeg.length += length;
    else legs.push({ ...leg, length });
  };
  const road = (pathId: string): Omit<RouteLeg, 'length'> => {
    const pathName = net.pathNames.get(pathId);
    return { kind: 'road', pathId, ...(pathName ? { pathName } : {}) };
  };
  push(nodes[startNode] as Pt, { kind: 'offroad' });
  for (const s of steps) push(nodes[s.node] as Pt, road(s.pathId));
  push([end.x, end.y], { kind: 'offroad' });
  if (points.length < 2) return straightRoute(start, end);
  return { points, length: legs.reduce((n, l) => n + l.length, 0), legs };
}

/** Pins nahe der Route, in der Reihenfolge, in der man an ihnen vorbeikommt. */
export function waypointsAlong(
  points: readonly (readonly [number, number])[],
  pins: readonly MapPin[],
  tolerance = DEFAULT_WAYPOINT_TOLERANCE,
): RouteWaypoint[] {
  const out: RouteWaypoint[] = [];
  for (const pin of pins) {
    let bestD = Infinity;
    let at = 0;
    let walked = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1] as Pt;
      const b = points[i] as Pt;
      const hit = nearestOnSegment(a, b, pin.x, pin.y);
      const len = dist(a, b);
      if (hit.d < bestD) {
        bestD = hit.d;
        at = walked + hit.t * len;
      }
      walked += len;
    }
    if (bestD <= tolerance) out.push({ pinId: pin.id, ...(pin.name.trim() ? { name: pin.name.trim() } : {}), distanceFromStart: at });
  }
  return out.sort((a, b) => a.distanceFromStart - b.distanceFromStart);
}

/**
 * Route von Start nach Ziel entlang der eingezeichneten Wege (wie LegendKeepers Navigation).
 * Start und Ziel schließen am nächsten Punkt eines zusammenhängenden Wegenetzes an; das Stück dorthin ist querfeldein.
 * Gibt es keine Wege, keine Verbindung oder lohnt sich das Netz nicht, bleibt die gerade Linie – es gibt immer eine Route.
 */
export function route(map: Pick<PageMap, 'shapes' | 'pins'>, start: Point, end: Point, opts: RouteOptions = {}): Route {
  const straight = straightRoute(start, end);
  const net = opts.network ?? buildNetwork(map, opts);
  const via = net.segments.length > 0 ? networkRoute(net, start, end) : null;
  let chosen = straight;
  if (via) {
    const factor = Math.max(1, opts.offroadFactor ?? DEFAULT_OFFROAD_FACTOR);
    const off = via.legs.filter((l) => l.kind === 'offroad').reduce((n, l) => n + l.length, 0);
    const onRoad = via.length - off;
    // Der Weg zu den Wegen muss kürzer sein als die Luftlinie, und das Netz darf kein zu großer Umweg sein.
    const worthIt = onRoad > 0 && off < straight.length && (factor === Infinity || onRoad + factor * off <= factor * straight.length);
    if (worthIt) chosen = via;
  }
  const pins = opts.visible ? map.pins.filter(opts.visible) : map.pins;
  return { ...chosen, waypoints: waypointsAlong(chosen.points, pins, opts.waypointTolerance ?? DEFAULT_WAYPOINT_TOLERANCE) };
}

/** Punkt auf einem Linienzug nach `distance` Bildpixeln vom Anfang (für die wandernde Gruppenmarke). */
export function pointAlong(points: readonly (readonly [number, number])[], distance: number): Point | null {
  const first = points[0];
  if (!first) return null;
  let rest = Math.max(0, distance);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Pt;
    const b = points[i] as Pt;
    const len = dist(a, b);
    if (rest <= len && len > 0) return { x: a[0] + ((b[0] - a[0]) * rest) / len, y: a[1] + ((b[1] - a[1]) * rest) / len };
    rest -= len;
  }
  const last = points[points.length - 1] as Pt;
  return { x: last[0], y: last[1] };
}

// ---------------------------------------------------------------- Reisedauer

export interface TravelMode {
  id: string;
  label: string;
  speedKmPerHour: number;
  /** Reisestunden je Tag; der Rest des Tages ist Rast. */
  hoursPerDay: number;
}

const KM_PER_MILE = 1.609344;

/**
 * Fortbewegung nach D&D 2024. Angaben in Meilen je Stunde, umgerechnet in km/h.
 * - zu Fuß: Reisetempo „normal“ – 24 Meilen an einem Reisetag von 8 Stunden, also 3 Meilen je Stunde
 *   (Spielerhandbuch 2024, „Reisetempo“).
 * - zu Pferd: Reitpferd mit Bewegungsrate 60 Fuß; Meilen je Stunde = Bewegungsrate ÷ 10, also 6
 *   (Regel für abweichende Bewegungsraten beim Reisen, 2024), 8 Stunden am Tag.
 * - Wagen: eigene Annahme, kein Regelwert – ein beladener Wagen kommt so schnell voran wie die,
 *   die nebenher gehen: 3 Meilen je Stunde, 8 Stunden am Tag.
 * - Schiff: Segelschiff mit 5 Meilen je Stunde (Tabelle der Wasserfahrzeuge im Spielerhandbuch 2024);
 *   ein Schiff fährt mit wechselnder Wache Tag und Nacht, also 24 Stunden.
 */
export const TRAVEL_MODES: readonly TravelMode[] = [
  { id: 'foot', label: 'Zu Fuß', speedKmPerHour: 3 * KM_PER_MILE, hoursPerDay: 8 },
  { id: 'horse', label: 'Zu Pferd', speedKmPerHour: 6 * KM_PER_MILE, hoursPerDay: 8 },
  { id: 'wagon', label: 'Wagen', speedKmPerHour: 3 * KM_PER_MILE, hoursPerDay: 8 },
  { id: 'ship', label: 'Schiff', speedKmPerHour: 5 * KM_PER_MILE, hoursPerDay: 24 },
];

export const CUSTOM_MODE_ID = 'custom';

/** Eigenes Tempo: Geschwindigkeit in einer beliebigen Einheit je Stunde. */
export function customMode(speedPerHour: number, unit: MapUnit, hoursPerDay = 8): TravelMode {
  return { id: CUSTOM_MODE_ID, label: 'Eigenes Tempo', speedKmPerHour: convertLength(speedPerHour, unit, 'km'), hoursPerDay };
}

export const travelMode = (id: string): TravelMode | null => TRAVEL_MODES.find((m) => m.id === id) ?? null;

export interface TravelTime {
  /** Reine Reisezeit in Minuten. */
  travelMinutes: number;
  /** Vergangene Zeit in Minuten, die nächtlichen Rasten eingeschlossen. */
  elapsedMinutes: number;
}

/**
 * Reisedauer für eine Strecke. Nach jedem vollen Reisetag vergeht der Rest der 24 Stunden als Rast;
 * wer genau am Ende eines Reisetags ankommt, rastet danach nicht mehr mit.
 * Ohne brauchbares Tempo oder mit einer eigenen Einheit, die sich nicht in Kilometer umrechnen lässt,
 * gibt es keine Dauer (null) – geraten wird nicht.
 */
export function travelMinutes(lengthInUnits: number, unit: string | null, speedKmPerHour: number, hoursPerDay: number): TravelTime | null {
  if (!Number.isFinite(lengthInUnits) || !Number.isFinite(speedKmPerHour) || !(speedKmPerHour > 0)) return null;
  const known = unit === null ? null : knownUnit(unit);
  if (known === null) return null;
  const km = convertLength(Math.max(0, lengthInUnits), known, 'km');
  const travel = Math.round((km / speedKmPerHour) * 60);
  if (!Number.isFinite(travel)) return null;
  const perDay = Math.round(Math.min(24, Number.isFinite(hoursPerDay) && hoursPerDay > 0 ? hoursPerDay : 24) * 60);
  if (perDay <= 0 || perDay >= MINUTES_PER_DAY || travel === 0) return { travelMinutes: travel, elapsedMinutes: travel };
  const fullDays = Math.floor(travel / perDay);
  const rest = travel - fullDays * perDay;
  const elapsed = rest === 0 ? (fullDays - 1) * MINUTES_PER_DAY + perDay : fullDays * MINUTES_PER_DAY + rest;
  return { travelMinutes: travel, elapsedMinutes: elapsed };
}

/** Dauer deutsch: „3 Tage 4 Std.“, „1 Tag“, „2 Std. 30 Min.“, „45 Min.“ – ab einem Tag auf Stunden gerundet. */
export function formatDuration(minutes: number): string {
  const total = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  if (total >= MINUTES_PER_DAY) {
    const hours = Math.round(total / 60);
    const days = Math.floor(hours / 24);
    const h = hours % 24;
    return `${days} ${days === 1 ? 'Tag' : 'Tage'}${h > 0 ? ` ${h} Std.` : ''}`;
  }
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} Min.`;
  return `${h} Std.${m > 0 ? ` ${m} Min.` : ''}`;
}

// ---------------------------------------------------------------- Reise antreten

/**
 * Reise antreten: die Weltzeit vergeht um `elapsedMinutes` (über `advanceTo`, damit „Zurücknehmen“ in der
 * Kopfleiste den Zeitsprung wie gewohnt zurücknimmt), und der Ort der Gruppe wechselt – aber nur, wenn ein Ziel genannt ist.
 */
export function startJourney(world: World, elapsedMinutes: number, placeId: string | null): World {
  const minutes = Number.isFinite(elapsedMinutes) ? Math.max(0, Math.round(elapsedMinutes)) : 0;
  const moved = advanceTo(world, world.now + minutes);
  return placeId !== null && placeId !== '' && placeId !== moved.placeId ? { ...moved, placeId } : moved;
}

/** Was „Reise antreten“ an der Welt geändert hat – genug, um es wieder zurückzunehmen. */
export interface JourneyRecord {
  /** Vergangene Minuten (0, wenn keine Zeit verging). */
  minutes: number;
  nowBefore: number;
  nowAfter: number;
  previousNowBefore: number | null;
  placeBefore: string | null;
  placeAfter: string | null;
}

export function journeyRecord(before: World, after: World): JourneyRecord {
  return {
    minutes: after.now - before.now,
    nowBefore: before.now,
    nowAfter: after.now,
    previousNowBefore: before.previousNow,
    placeBefore: before.placeId,
    placeAfter: after.placeId,
  };
}

/**
 * Eine angetretene Reise zurücknehmen: Zeit und Ort der Gruppe wie davor.
 * Ist seither weitere Zeit vergangen, wird nur die Reisedauer abgezogen (der letzte Zeitsprung der
 * Kopfleiste rückt mit); ist die Zeit schon zurückgenommen (Kopfleiste), bleibt sie stehen – nie geht es
 * vor den Beginn der Reise. Hat die Gruppe seither einen anderen Ort bekommen, bleibt dieser stehen.
 */
export function takeBackJourney(world: World, j: JourneyRecord): World {
  let next = world;
  if (j.minutes > 0) {
    if (world.now === j.nowAfter && world.previousNow === j.nowBefore) {
      next = { ...undoAdvance(world), previousNow: j.previousNowBefore };
    } else if (world.now > j.nowBefore) {
      const now = Math.max(j.nowBefore, world.now - j.minutes);
      const previousNow = world.previousNow !== null && world.previousNow >= j.nowAfter ? world.previousNow - j.minutes : world.previousNow;
      next = { ...world, now, previousNow };
    }
  }
  if (j.placeAfter !== j.placeBefore && next.placeId === j.placeAfter) next = { ...next, placeId: j.placeBefore };
  return next;
}

/** Eine zurückgenommene Reise wieder gelten lassen (Wiederholen auf der Karte): dieselbe Dauer, derselbe Ort. */
export function repeatJourney(world: World, j: JourneyRecord): World {
  return startJourney(world, j.minutes, j.placeAfter !== j.placeBefore ? j.placeAfter : null);
}

// ---------------------------------------------------------------- Route zeigen

/** Stück eines Linienzugs zwischen zwei Entfernungen vom Anfang (Bildpixel). */
export function sliceAlong(points: readonly (readonly [number, number])[], from: number, to: number): Pt[] {
  const out: Pt[] = [];
  const total = pathLength(points);
  const a = Math.min(Math.max(0, from), total);
  const b = Math.min(Math.max(a, to), total);
  const first = pointAlong(points, a);
  const last = pointAlong(points, b);
  if (!first || !last) return out;
  out.push([first.x, first.y]);
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1] as Pt;
    const q = points[i] as Pt;
    walked += dist(p, q);
    if (walked > a && walked < b) out.push([q[0], q[1]]);
  }
  out.push([last.x, last.y]);
  return out;
}

/** Die Route in Stücken je Abschnitt – zum Zeichnen (Querfeldein anders als auf dem Weg). */
export function legLines(r: Pick<Route, 'points' | 'legs'>): { kind: RouteLeg['kind']; points: Pt[] }[] {
  let at = 0;
  return r.legs.map((leg) => {
    const line = { kind: leg.kind, points: sliceAlong(r.points, at, at + leg.length) };
    at += leg.length;
    return line;
  });
}

export type RouteStep =
  | { type: 'leg'; leg: RouteLeg; /** Entfernung vom Start, an der der Abschnitt beginnt. */ from: number }
  | { type: 'waypoint'; waypoint: RouteWaypoint };

/**
 * Wegbeschreibung: Abschnitte und Wegpunkte in der Reihenfolge, in der man sie erreicht.
 * `skipPinIds`: Pins, die Start oder Ziel sind und deshalb nicht als „über …“ auftauchen.
 */
export function routeSteps(r: Route, skipPinIds: readonly string[] = []): RouteStep[] {
  const items: { at: number; order: number; step: RouteStep }[] = [];
  let at = 0;
  for (const leg of r.legs) {
    items.push({ at, order: 1, step: { type: 'leg', leg, from: at } });
    at += leg.length;
  }
  for (const waypoint of r.waypoints) {
    if (skipPinIds.includes(waypoint.pinId)) continue;
    items.push({ at: waypoint.distanceFromStart, order: 0, step: { type: 'waypoint', waypoint } });
  }
  return items.sort((x, y) => x.at - y.at || x.order - y.order).map((i) => i.step);
}

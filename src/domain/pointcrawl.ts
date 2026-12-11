/**
 * Pointcrawl: Pins, die durch Verbindungen (gerade oder über Knickpunkte) verbunden sind. Kürzester Weg über die Verbindungen, Länge und
 * Dauer aus dem Maßstab der Karte, und die Planung einer Reise Schritt für Schritt – mit Halt am ersten Pin, an
 * dem bei Ankunft eine Szene spielt. Reine Rechnung.
 */
import type { World } from './calendar';
import { fastestPath, type PathStep } from './fastest';
import { convertLength, formatMeasure, knownUnit, linkLength, linkLineFrom, type LinkGeometry, type MapLink, type MapPin, type PageMap } from './map';
import { scenesAt } from './scenes';
import { formatDuration, lengthInUnits, startJourney, TRAVEL_MODES, travelMinutes, type Route, type RouteWaypoint, type TravelMode } from './travel';
import type { Page } from './types';

export interface PinPath {
  /** Pins in der Reihenfolge der Reise, Start und Ziel eingeschlossen. */
  pinIds: string[];
  /** Verbindungen dazwischen (eine weniger als Pins). */
  linkIds: string[];
  /** Gesamtlänge in Bildpixeln. */
  pixels: number;
  hops: number;
}

export interface PathOptions {
  /** Nach Anzahl der Schritte statt nach Länge suchen. Vorgabe: nach Schritten, wenn die Karte keinen Maßstab hat. */
  byHops?: boolean;
  /** Nur diese Pins sind begehbar (etwa ohne ausgeblendete Gruppen); Start und Ziel zählen immer. */
  usable?: (pin: MapPin) => boolean;
  /**
   * Nach Dauer suchen statt nach Länge oder Schritten (wenn feste Zeiten eingetragen sind) – siehe `timeWeight` und
   * `fastestPath`.
   */
  timed?: TimedSearch;
}

/** Wie eine Suche nach Dauer die Verbindungen einer Karte zählt. */
export interface TimedSearch {
  step: (link: MapLink, pixels: number) => PathStep;
  /** Vergangene Minuten für eine Strecke in km (Rast eingeschlossen). */
  elapsed: (km: number) => number;
}

/** Feste Dauer einer Verbindung – oder null, wenn keine eingetragen ist. */
export function fixedMinutes(link: Pick<MapLink, 'minutes'>): number | null {
  const m = link.minutes;
  return typeof m === 'number' && Number.isFinite(m) && m >= 0 ? Math.round(m) : null;
}

/** Strecke in Kilometern (Bildpixel über den Maßstab) – null ohne Maßstab oder mit einer Einheit, die sich nicht umrechnen lässt. */
export function kmOf(pixels: number, map: Pick<PageMap, 'scale'>): number | null {
  const len = lengthInUnits(pixels, map.scale);
  if (len === null) return null;
  const unit = knownUnit(map.scale?.unit ?? '');
  return unit === null ? null : convertLength(len.value, unit, 'km');
}

/** Fortbewegung für die Suche: die gewählte, sonst die erste der Liste (gesucht wird immer nach einer Dauer). */
export const searchMode = (mode: TravelMode | null): TravelMode => mode ?? (TRAVEL_MODES[0] as TravelMode);

/** Vergangene Minuten für eine Strecke in km, Rast eingeschlossen – wie beim Reisen. */
export const elapsedKm = (km: number, mode: TravelMode): number => travelMinutes(km, 'km', mode.speedKmPerHour, mode.hoursPerDay)?.elapsedMinutes ?? 0;

/** Was eine Verbindung zur Suche nach Dauer beiträgt: feste Zeit, sonst Strecke – ohne Maßstab ein Schritt ohne Zeit. */
export function linkStep(link: Pick<MapLink, 'minutes'>, pixels: number | null, map: Pick<PageMap, 'scale'>): PathStep {
  const fixed = fixedMinutes(link);
  if (fixed !== null) return { fixed, km: 0, untimed: 0 };
  const km = pixels === null ? null : kmOf(pixels, map);
  return km === null ? { fixed: 0, km: 0, untimed: 1 } : { fixed: 0, km, untimed: 0 };
}

/**
 * Suche nach Dauer, sobald eine Verbindung der Karte eine feste Zeit hat: feste Zeiten addiert, die Strecke der
 * übrigen zusammen mit Rast – genau wie die Reise dann rechnet (`fastestPath`). Ohne feste Zeiten undefined – dann
 * bleibt alles wie bisher (nach Länge).
 */
export function timeWeight(map: Pick<PageMap, 'links' | 'scale'>, mode: TravelMode | null): TimedSearch | undefined {
  if (!map.links.some((l) => fixedMinutes(l) !== null)) return undefined;
  const m = searchMode(mode);
  return { step: (link, pixels) => linkStep(link, pixels, map), elapsed: (km) => elapsedKm(km, m) };
}

/**
 * Kürzester Weg über die Verbindungen von Pin zu Pin – nach Länge (mit Maßstab) oder nach Schritten (ohne).
 * Bei gleich langen Wegen gewinnt der, dessen Verbindungen früher angelegt wurden. null, wenn es keinen gibt.
 */
export function pinPath(map: Pick<PageMap, 'pins' | 'links' | 'scale'>, fromPinId: string, toPinId: string, opts: PathOptions = {}): PinPath | null {
  const pins = new Map(map.pins.map((p) => [p.id, p]));
  if (!pins.has(fromPinId) || !pins.has(toPinId)) return null;
  if (fromPinId === toPinId) return { pinIds: [fromPinId], linkIds: [], pixels: 0, hops: 0 };
  const byHops = opts.byHops ?? map.scale === null;
  const ok = (id: string) => {
    if (id === fromPinId || id === toPinId) return true;
    const p = pins.get(id);
    return p !== undefined && (opts.usable ? opts.usable(p) : true);
  };
  const edges = new Map<string, { to: string; link: MapLink; length: number }[]>();
  for (const l of map.links) {
    const length = linkLength(map, l);
    if (length === null || !ok(l.a) || !ok(l.b)) continue;
    edges.set(l.a, [...(edges.get(l.a) ?? []), { to: l.b, link: l, length }]);
    edges.set(l.b, [...(edges.get(l.b) ?? []), { to: l.a, link: l, length }]);
  }
  const prev = new Map<string, { from: string; link: MapLink; length: number }>();
  if (opts.timed) {
    const timed = opts.timed;
    type Arc = { from: string; to: string; link: MapLink; length: number };
    const arcs = (id: string): Arc[] => (edges.get(id) ?? []).map((e) => ({ from: id, ...e }));
    const found = fastestPath<Arc>(fromPinId, (id) => id === toPinId, arcs, (e) => timed.step(e.link, e.length), timed.elapsed);
    for (const e of found ?? []) prev.set(e.to, { from: e.from, link: e.link, length: e.length });
  }
  const cost = new Map<string, number>([[fromPinId, 0]]);
  const done = new Set<string>();
  for (; !opts.timed; ) {
    // Einfaches Dijkstra: Pointcrawls haben wenige Pins.
    let cur: string | null = null;
    let best = Infinity;
    for (const [id, c] of cost) {
      if (!done.has(id) && c < best) {
        best = c;
        cur = id;
      }
    }
    if (cur === null || cur === toPinId) break;
    done.add(cur);
    for (const e of edges.get(cur) ?? []) {
      if (done.has(e.to)) continue;
      const c = best + (byHops ? 1 : e.length);
      if (c < (cost.get(e.to) ?? Infinity)) {
        cost.set(e.to, c);
        prev.set(e.to, { from: cur, link: e.link, length: e.length });
      }
    }
  }
  if (!prev.has(toPinId)) return null;
  const pinIds = [toPinId];
  const linkIds: string[] = [];
  let pixels = 0;
  for (let id = toPinId; id !== fromPinId; ) {
    const step = prev.get(id);
    if (!step) return null;
    pinIds.push(step.from);
    linkIds.push(step.link.id);
    pixels += step.length;
    id = step.from;
  }
  pinIds.reverse();
  linkIds.reverse();
  return { pinIds, linkIds, pixels, hops: linkIds.length };
}

/**
 * Linie eines Wegs über die Verbindungen, Pin für Pin in Reiserichtung – jede Verbindung entlang ihrer Knickpunkte,
 * rückwärts, wo sie von `b` nach `a` begangen wird (Bildpixel). Fehlt etwas, bleibt dieses Stück eine gerade Linie.
 */
export function pathLine(map: Pick<PageMap, 'pins' | 'links'>, path: Pick<PinPath, 'pinIds' | 'linkIds'>): [number, number][] {
  const at = (id: string | undefined): [number, number] | null => {
    const p = id === undefined ? undefined : map.pins.find((q) => q.id === id);
    return p ? [p.x, p.y] : null;
  };
  const first = at(path.pinIds[0]);
  if (!first) return [];
  const out: [number, number][] = [first];
  for (let i = 0; i < path.linkIds.length; i++) {
    const from = path.pinIds[i] as string;
    const link = map.links.find((l) => l.id === path.linkIds[i]);
    const line = link ? linkLineFrom(map, link, from) : null;
    if (line) out.push(...line.slice(1));
    else {
      const next = at(path.pinIds[i + 1]);
      if (next) out.push(next);
    }
  }
  return out;
}

/**
 * Vergangene Minuten für eine Strecke (Bildpixel) – null ohne Maßstab, ohne Tempo oder bei einer eigenen Einheit,
 * die sich nicht umrechnen lässt (wie bei der Route: geraten wird nicht).
 */
export function elapsedFor(pixels: number, map: Pick<PageMap, 'scale'>, mode: TravelMode | null): number | null {
  if (mode === null) return null;
  const len = lengthInUnits(pixels, map.scale);
  if (len === null) return null;
  return travelMinutes(len.value, map.scale?.unit ?? null, mode.speedKmPerHour, mode.hoursPerDay)?.elapsedMinutes ?? null;
}

/** Länge und Dauer einer Verbindung als Text („1,2 km · 25 Min.“) – ohne Maßstab null. */
export function linkText(map: Pick<PageMap, 'pins' | 'scale'>, link: LinkGeometry, mode: TravelMode | null): string | null {
  const px = linkLength(map, link);
  const length = px === null ? null : formatMeasure(px, map.scale, 'length');
  const fixed = fixedMinutes(link);
  // Eine feste Zeit gilt auch ohne Maßstab.
  if (fixed !== null) return `${length !== null ? `${length} · ` : ''}${formatDuration(fixed)} (feste Zeit)`;
  if (px === null || length === null) return null;
  const minutes = elapsedFor(px, map, mode);
  return minutes === null ? length : `${length} · ${formatDuration(minutes)}`;
}

// ---------------------------------------------------------------- Reise planen

export interface TripLeg {
  from: string;
  to: string;
  linkId: string;
  pixels: number;
  /** Minuten, die auf diesem Stück vergehen (0 ohne Maßstab oder Tempo). */
  minutes: number;
  /** Weltzeit bei Ankunft am Ende dieses Stücks (ohne Kalender die jetzige – es vergeht keine Zeit). */
  arriveAt: number;
}

export interface TripPlan {
  path: PinPath;
  legs: TripLeg[];
  /** Vergangene Minuten bis zum Ziel. */
  totalMinutes: number;
  /** Lässt sich die Dauer rechnen (Maßstab und Tempo)? Sonst vergeht keine Zeit. */
  timed: boolean;
  /** Stück, an dessen Ende eine Szene wartet (Index in `legs`) – null, wenn nirgends. */
  stopIndex: number | null;
  /** Die Szenen dort (noch nicht gespielt, Zeitfenster gilt bei Ankunft). */
  stopScenes: Page[];
}

/** Welche Karte (Seite und Reiter) – damit Orte der Szenen passen. */
export interface TripMap {
  map: PageMap;
  mapPageId: string;
  mapTabId: string;
}

/**
 * Reise über die Verbindungen planen: Stück für Stück mit Dauer und Ankunftszeit. Die Dauer eines Stücks ist der
 * Zuwachs der Gesamtdauer (so stimmen Rasten über mehrere Tage). Halt ist am ersten Pin nach dem Start (Ziel
 * eingeschlossen), an dem bei Ankunft eine Szene wartet (`scenesAt`). null, wenn es keinen Weg gibt.
 */
export function planTrip(
  where: TripMap,
  fromPinId: string,
  toPinId: string,
  world: Pick<World, 'calendar' | 'now'>,
  pages: readonly Page[],
  mode: TravelMode | null,
  opts: PathOptions = {},
): TripPlan | null {
  const path = pinPath(where.map, fromPinId, toPinId, opts);
  return path ? planTripAlong(where, path, world, pages, mode) : null;
}

/**
 * Reise über die Verbindungen über mehrere Pins der Reihe nach (Start, Zwischenpunkte, Ziel) – Stück für Stück wie
 * `planTrip`, nur entlang des zusammengesetzten Wegs (`chainPinPath`). null, wenn ein Stück keinen Weg hat.
 */
export function planTripChain(
  where: TripMap,
  chain: readonly string[],
  world: Pick<World, 'calendar' | 'now'>,
  pages: readonly Page[],
  mode: TravelMode | null,
  opts: PathOptions = {},
): (TripPlan & { path: ChainPath }) | null {
  const path = chainPinPath(where.map, chain, opts);
  return path ? planTripAlong(where, path, world, pages, mode) : null;
}

/** Plan einer Reise entlang eines schon gefundenen Wegs über die Verbindungen. */
export function planTripAlong<P extends PinPath>(
  where: TripMap,
  path: P,
  world: Pick<World, 'calendar' | 'now'>,
  pages: readonly Page[],
  mode: TravelMode | null,
): TripPlan & { path: P } {
  const legs: TripLeg[] = [];
  let walked = 0;
  // Feste Zeiten werden addiert; die Länge der übrigen Verbindungen zählt zusammen (so stimmen Rasten).
  let fixed = 0;
  let elapsedBefore = 0;
  let timed = path.linkIds.length > 0;
  for (let i = 0; i < path.linkIds.length; i++) {
    const link = where.map.links.find((l) => l.id === path.linkIds[i]);
    const pixels = link ? (linkLength(where.map, link) ?? 0) : 0;
    const own = link ? fixedMinutes(link) : null;
    if (own !== null) fixed += own;
    else walked += pixels;
    const lengthPart = walked > 0 ? elapsedFor(walked, where.map, mode) : 0;
    if (lengthPart === null) timed = false;
    const elapsed = fixed + (lengthPart ?? 0);
    const minutes = Math.max(0, elapsed - elapsedBefore);
    elapsedBefore = Math.max(elapsedBefore, elapsed);
    // Ohne Kalender vergeht beim Reisen keine Zeit (`walkTrip`) – Szenen werden dann zur jetzigen Zeit gesucht.
    const arriveAt = world.calendar === null ? world.now : world.now + elapsedBefore;
    legs.push({ from: path.pinIds[i] as string, to: path.pinIds[i + 1] as string, linkId: path.linkIds[i] as string, pixels, minutes, arriveAt });
  }
  let stopIndex: number | null = null;
  let stopScenes: Page[] = [];
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i] as TripLeg;
    const found = scenesAt({ mapPageId: where.mapPageId, mapTabId: where.mapTabId, pinId: leg.to }, { calendar: world.calendar, now: leg.arriveAt }, pages);
    if (found.length > 0) {
      stopIndex = i;
      stopScenes = found;
      break;
    }
  }
  return { path, legs, totalMinutes: elapsedBefore, timed, stopIndex, stopScenes };
}

// ---------------------------------------------------------------- Reisen am Tisch

/**
 * Pin, an dem eine Reise über die Verbindungen beginnt: der Pin, auf dem die Gruppe steht, sonst der Eingang
 * der Karte – oder null. Nur auf Karten mit Verbindungen.
 */
export function crawlStart(map: Pick<PageMap, 'pins' | 'links' | 'party' | 'partyPinId'>): string | null {
  if (map.links.length === 0) return null;
  if (map.party && map.partyPinId !== null && map.pins.some((p) => p.id === map.partyPinId)) return map.partyPinId;
  return map.pins.find((p) => p.entrance)?.id ?? null;
}

/** Start oder Ziel einer Route, soweit es hier zählt: ein Pin oder die Gruppenmarke. */
export interface CrawlEnd {
  pinId: string | null;
  party: boolean;
}

/** Weg über die Verbindungen durch mehrere Pins der Reihe nach; `joints`: Stelle jedes dieser Pins in `pinIds`. */
export interface ChainPath extends PinPath {
  joints: number[];
}

/**
 * Kürzester Weg über die Verbindungen durch mehrere Pins der Reihe nach (Start, Zwischenpunkte, Ziel): Stück für
 * Stück `pinPath`, aneinandergehängt. Derselbe Pin zweimal hintereinander zählt einmal. null, wenn weniger als zwei
 * verschiedene Pins bleiben oder ein Stück keinen Weg hat.
 */
export function chainPinPath(map: Pick<PageMap, 'pins' | 'links' | 'scale'>, chain: readonly string[], opts: PathOptions = {}): ChainPath | null {
  const pins = chain.filter((id, i) => i === 0 || chain[i - 1] !== id);
  const first = pins[0];
  if (first === undefined || pins.length < 2) return null;
  // Ohne Maßstab nach Schritten – für die ganze Kette gleich.
  const o: PathOptions = { ...opts, byHops: opts.byHops ?? map.scale === null };
  const out: ChainPath = { pinIds: [first], linkIds: [], pixels: 0, hops: 0, joints: [0] };
  for (let i = 1; i < pins.length; i++) {
    const leg = pinPath(map, pins[i - 1] as string, pins[i] as string, o);
    if (!leg) return null;
    out.pinIds.push(...leg.pinIds.slice(1));
    out.linkIds.push(...leg.linkIds);
    out.pixels += leg.pixels;
    out.hops += leg.hops;
    out.joints.push(out.pinIds.length - 1);
  }
  return out;
}

/**
 * Die Pins einer Route auf einer Karte mit Verbindungen – nur, wenn jeder Punkt ein Pin ist (die Gruppenmarke zählt,
 * wenn sie auf einem Pin steht). Derselbe Pin zweimal hintereinander zählt einmal. null, wenn es keine zwei
 * verschiedenen Pins sind oder die Karte keine Verbindungen hat.
 */
export function crawlChain(map: Pick<PageMap, 'pins' | 'links' | 'party' | 'partyPinId'>, points: readonly CrawlEnd[]): string[] | null {
  if (map.links.length === 0 || points.length < 2) return null;
  const out: string[] = [];
  for (const e of points) {
    const id = crawlPinOf(map, e);
    if (id === null) return null;
    if (out[out.length - 1] !== id) out.push(id);
  }
  return out.length >= 2 ? out : null;
}

/** Der Pin eines Routen-Punkts – die Gruppenmarke zählt, wenn sie auf einem Pin steht. null: eine freie Stelle. */
export function crawlPinOf(map: Pick<PageMap, 'pins' | 'party' | 'partyPinId'>, e: CrawlEnd): string | null {
  const id = e.party ? (map.party ? map.partyPinId : null) : e.pinId;
  return id !== null && map.pins.some((p) => p.id === id) ? id : null;
}

/**
 * Ein Stück einer Route von Pin zu Pin über die Verbindungen, als gewöhnliche Route (Linie, Länge, Abschnitte,
 * Wegpunkte) – so lässt es sich mit Stücken querfeldein oder entlang der Wege zusammensetzen. null, wenn einer der
 * beiden Punkte kein Pin ist, beide derselbe Pin sind oder keine Verbindung hinführt.
 */
export function linkLegRoute(
  map: Pick<PageMap, 'pins' | 'links' | 'scale' | 'party' | 'partyPinId'>,
  from: CrawlEnd,
  to: CrawlEnd,
  opts: PathOptions = {},
): Route | null {
  if (map.links.length === 0) return null;
  const a = crawlPinOf(map, from);
  const b = crawlPinOf(map, to);
  if (a === null || b === null || a === b) return null;
  const path = pinPath(map, a, b, opts);
  if (!path) return null;
  const points = pathLine(map, path);
  // Länge entlang der gezeichneten Linie (Knickpunkte eingeschlossen); jeder Pin unterwegs ist ein Wegpunkt.
  const pinAt = new Map(map.pins.map((p) => [p.id, p]));
  const inner = new Set(path.pinIds.slice(1, -1));
  const waypoints: RouteWaypoint[] = [];
  let length = 0;
  for (let k = 1; k < points.length; k++) {
    const [x0, y0] = points[k - 1] as [number, number];
    const [x1, y1] = points[k] as [number, number];
    length += Math.hypot(x1 - x0, y1 - y0);
    for (const id of inner) {
      const pin = pinAt.get(id);
      if (pin && pin.x === x1 && pin.y === y1) {
        waypoints.push({ pinId: id, distanceFromStart: length });
        inner.delete(id);
      }
    }
  }
  return { points, length, legs: length > 0 ? [{ kind: 'road', length }] : [], waypoints };
}

/**
 * Was nach einem Halt an `pinIds[at]` von der Kette noch übrig ist: dieser Pin und die Zwischenpunkte und das Ziel,
 * die danach kommen – so geht „Weiterreisen“ über dieselben Punkte weiter.
 */
export function chainRest(path: Pick<ChainPath, 'pinIds' | 'joints'>, at: number): string[] {
  const here = path.pinIds[at];
  if (here === undefined) return [];
  return [here, ...path.joints.filter((j) => j > at).map((j) => path.pinIds[j] as string)];
}

/**
 * Start und Ziel einer Route als Pins einer Karte mit Verbindungen – die Gruppenmarke zählt, wenn sie auf einem
 * Pin steht. null, wenn eines fehlt, beide derselbe Pin sind oder die Karte keine Verbindungen hat.
 */
export function crawlPins(
  map: Pick<PageMap, 'pins' | 'links' | 'party' | 'partyPinId'>,
  ends: { start: CrawlEnd | null; end: CrawlEnd | null },
): { from: string; to: string } | null {
  if (map.links.length === 0 || !ends.start || !ends.end) return null;
  const pinOf = (e: CrawlEnd) => (e.party ? (map.party ? map.partyPinId : null) : e.pinId);
  const from = pinOf(ends.start);
  const to = pinOf(ends.end);
  if (from === null || to === null || from === to) return null;
  if (!map.pins.some((p) => p.id === from) || !map.pins.some((p) => p.id === to)) return null;
  return { from, to };
}

/** Das nächste Stück einer geplanten Reise: bis zum ersten Halt (Szene) oder bis zum Ziel. */
export interface TripStep {
  /** Pin, an dem die Gruppe danach steht. */
  pinId: string;
  legs: TripLeg[];
  /** Minuten, die dabei vergehen (Summe der Stücke). */
  minutes: number;
  /** Ist das das Ziel der Reise? */
  arrived: boolean;
  /** Szenen, die dort warten (beim Ziel auch leer). */
  scenes: Page[];
}

/** Bis wohin die Reise jetzt geht – null, wenn es nichts zu gehen gibt. */
export function nextStop(plan: Pick<TripPlan, 'legs' | 'stopIndex' | 'stopScenes'>): TripStep | null {
  if (plan.legs.length === 0) return null;
  const last = plan.legs.length - 1;
  const n = plan.stopIndex !== null && plan.stopIndex >= 0 && plan.stopIndex <= last ? plan.stopIndex : last;
  const legs = plan.legs.slice(0, n + 1);
  return {
    pinId: (legs[n] as TripLeg).to,
    legs,
    minutes: legs.reduce((sum, l) => sum + l.minutes, 0),
    arrived: n === last,
    scenes: plan.stopIndex === n ? plan.stopScenes : [],
  };
}

/**
 * Das nächste Stück der Reise gehen: die Zeit vergeht um die Summe der Stücke bis zum Halt (ohne Kalender keine),
 * und der Ort der Gruppe wird die Seite des Pins, an dem sie ankommt (ohne Seite bleibt er). Ein Stück der Reise ist
 * ein einziger Zeitsprung (`startJourney`) – so nimmt „Zurücknehmen“ es als Ganzes zurück.
 */
export function walkTrip(
  world: World,
  plan: Pick<TripPlan, 'legs' | 'stopIndex' | 'stopScenes'>,
  placeOf: (pinId: string) => string | null,
): { world: World; step: TripStep } | null {
  const step = nextStop(plan);
  if (!step) return null;
  const minutes = world.calendar !== null ? step.minutes : 0;
  return { world: startJourney(world, minutes, placeOf(step.pinId)), step };
}

/** „über Brücke › Mühle › Dorf · 25 Min.“ – ohne Dauer, wenn sie sich nicht rechnen lässt. */
export function tripText(plan: Pick<TripPlan, 'path' | 'totalMinutes' | 'timed'>, nameOf: (pinId: string) => string): string {
  const via = plan.path.pinIds.slice(1).map(nameOf).join(' › ');
  return `über ${via}${plan.timed ? ` · ${formatDuration(plan.totalMinutes)}` : ''}`;
}

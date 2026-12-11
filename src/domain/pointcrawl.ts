/**
 * Pointcrawl: Pins, die durch Verbindungen (gerade oder über Knickpunkte) verbunden sind. Kürzester Weg über die Verbindungen, Länge und
 * Dauer aus dem Maßstab der Karte, und die Planung einer Reise Schritt für Schritt – mit Halt am ersten Pin, an
 * dem bei Ankunft eine Szene spielt. Reine Rechnung.
 */
import type { World } from './calendar';
import { formatMeasure, linkLength, linkLineFrom, type LinkGeometry, type MapLink, type MapPin, type PageMap } from './map';
import { scenesAt } from './scenes';
import { formatDuration, lengthInUnits, startJourney, travelMinutes, type TravelMode } from './travel';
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
  const cost = new Map<string, number>([[fromPinId, 0]]);
  const prev = new Map<string, { from: string; link: MapLink; length: number }>();
  const done = new Set<string>();
  for (;;) {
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
  if (px === null) return null;
  const length = formatMeasure(px, map.scale, 'length');
  if (length === null) return null;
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
  if (!path) return null;
  const legs: TripLeg[] = [];
  let walked = 0;
  let elapsedBefore = 0;
  let timed = path.linkIds.length > 0;
  for (let i = 0; i < path.linkIds.length; i++) {
    const link = where.map.links.find((l) => l.id === path.linkIds[i]);
    const pixels = link ? (linkLength(where.map, link) ?? 0) : 0;
    walked += pixels;
    const total = elapsedFor(walked, where.map, mode);
    if (total === null) timed = false;
    const elapsed = total ?? 0;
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

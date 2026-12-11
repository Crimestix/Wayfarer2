/**
 * Reisen wie mit einem Liniennetz („Transit Map“) – über alle Karten hinweg. Reine Rechnung.
 *
 * Das Netz wird nie eigens gepflegt, es ergibt sich aus dem, was schon da ist:
 * - Haltestellen sind die Pins aller Karten (Seite, Kartenreiter, Pin).
 * - Fahrten sind die Verbindungen einer Karte (Pointcrawl). Ihre Dauer ist die feste Zeit, wenn eine eingetragen
 *   ist, sonst aus Länge, Maßstab und Fortbewegung gerechnet (wie bisher).
 * - Umsteigen geht
 *   (a) von einem Pin, der mit einer Seite verknüpft ist, die selbst eine Karte hat, zum Eingang dieser Karte
 *       (ohne Eingang geht es dort nicht hinein – die Planung sagt das dann), und
 *   (b) zwischen Pins verschiedener Karten, die mit derselben Seite verknüpft sind (eine Treppe auf zwei Ebenen
 *       ist dieselbe Haltestelle).
 *   Umsteigen dauert keine Zeit (bewusst schlicht: wer dabei Zeit braucht, trägt sie an der Verbindung ein).
 * - Linien sind projektweit benannte Farben (`TransitData`), an Verbindungen vergeben. Sie zeigen nur, womit man
 *   fährt – sie schränken nie ein.
 *
 * Gesucht wird der schnellste Weg (`fastestPath`: nach Minuten, wie sie beim Reisen vergehen – Rast über die ganze
 * Strecke eingeschlossen, wie beim Pointcrawl einer Karte mit festen Zeiten). Verbindungen ohne rechenbare Dauer (Karte ohne Maßstab) zählen als
 * großer Schritt: ein Weg mit bekannten Zeiten geht immer vor, sonst der mit den wenigsten solchen Schritten.
 * Ausgeblendete Gruppen sind wie bisher nicht begehbar (Start und Ziel zählen immer); Karten im Papierkorb und
 * Vorlagen gehören nicht zum Netz.
 */
import type { World } from './calendar';
import { entranceOf, firstMapTab, isMapTab, isObjectVisible, linkLength, PIN_COLORS, type MapLink, type MapPin, type PageMap } from './map';
import { fastestPath, type PathStep } from './fastest';
import { elapsedFor, elapsedKm, fixedMinutes, kmOf, linkStep, searchMode } from './pointcrawl';

export { fixedMinutes };
import { scenesAt } from './scenes';
import { MINUTES_PER_DAY } from './calendar';
import { formatDuration, startJourney, type JourneyRecord, type TravelMode } from './travel';
import type { PartyBack, Point } from './journeyParts';
import { samePoint } from './journeyParts';
import type { Page, PinRef } from './types';

// ---------------------------------------------------------------- Linien

export interface TransitLine {
  id: string;
  name: string;
  color: string;
}

/** Projektweite Angaben zum Netz (Ablage-Schlüssel `transit`). */
export interface TransitData {
  lines: TransitLine[];
}

export const EMPTY_TRANSIT: TransitData = { lines: [] };

/** Nachsichtig lesen: Unbrauchbares fällt weg, nie scheitert das Öffnen daran. */
export function reviveTransit(raw: unknown): TransitData {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const lines: TransitLine[] = [];
  if (Array.isArray(r['lines'])) {
    for (const l of r['lines'] as unknown[]) {
      if (typeof l !== 'object' || l === null) continue;
      const q = l as Record<string, unknown>;
      if (typeof q['id'] !== 'string' || q['id'] === '' || lines.some((x) => x.id === q['id'])) continue;
      lines.push({ id: q['id'], name: typeof q['name'] === 'string' ? q['name'] : '', color: typeof q['color'] === 'string' && q['color'] !== '' ? q['color'] : (PIN_COLORS[0] as string) });
    }
  }
  return lines.length === 0 ? EMPTY_TRANSIT : { lines };
}

export function addLine(data: TransitData, line: TransitLine): TransitData {
  if (data.lines.some((l) => l.id === line.id)) return data;
  return { ...data, lines: [...data.lines, { ...line, name: line.name.trim() }] };
}

export function changeLine(data: TransitData, id: string, patch: Partial<Omit<TransitLine, 'id'>>): TransitData {
  if (!data.lines.some((l) => l.id === id)) return data;
  return { ...data, lines: data.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) };
}

export const lineById = (data: TransitData, id: string | null | undefined): TransitLine | null => (id ? (data.lines.find((l) => l.id === id) ?? null) : null);

/** Name einer Linie zum Anzeigen („Linie ohne Namen“, wenn leer). */
export const lineLabel = (line: TransitLine): string => line.name.trim() || 'Linie ohne Namen';

// ---------------------------------------------------------------- Feste Dauer

/**
 * Dauer einer Verbindung in Minuten: die feste Zeit, sonst aus Länge, Maßstab und Fortbewegung (mit Rast über
 * mehrere Tage, wie die Route). null, wenn sich nichts rechnen lässt.
 */
export function linkMinutes(link: Pick<MapLink, 'a' | 'b' | 'points' | 'minutes'>, map: Pick<PageMap, 'pins' | 'scale'>, mode: TravelMode | null): number | null {
  const fixed = fixedMinutes(link);
  if (fixed !== null) return fixed;
  const px = linkLength(map, link);
  return px === null ? null : elapsedFor(px, map, mode);
}

/**
 * Dauer aus einer Eingabe lesen: „20“, „20 Min.“, „1 Std. 30“, „1:30“, „1,5 Std.“, „2 Tage 4 Std.“. Eine Zahl ohne
 * Einheit sind Minuten; eine Zahl nach Stunden ohne Einheit auch. null, wenn nichts Brauchbares dasteht.
 */
export function parseMinutes(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (t === '') return null;
  const clock = /^(\d+):(\d{1,2})$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const re = /(\d+(?:[.,]\d+)?)\s*([a-zäöü]*)\.?/g;
  let total = 0;
  let any = false;
  let last: 'd' | 'h' | 'm' | null = null;
  let rest = t;
  for (let m = re.exec(t); m !== null; m = re.exec(t)) {
    const n = Number((m[1] as string).replace(',', '.'));
    if (!Number.isFinite(n)) return null;
    const unit = m[2] ?? '';
    let kind: 'd' | 'h' | 'm';
    if (unit.startsWith('t') || unit.startsWith('d')) kind = 'd';
    else if (unit.startsWith('st') || unit.startsWith('h')) kind = 'h';
    else if (unit === '' || unit.startsWith('m')) kind = unit === '' && last === 'd' ? 'h' : 'm';
    else return null;
    total += kind === 'd' ? n * MINUTES_PER_DAY : kind === 'h' ? n * 60 : n;
    last = kind;
    any = true;
    rest = rest.replace(m[0], ' ');
  }
  if (!any || rest.replace(/[\s.,und]/g, '') !== '') return null;
  return Math.round(total);
}

/**
 * Dauer genau, zum Bearbeiten im Feld: „1 Tag 20 Min.“, „2 Std. 5 Min.“ – anders als `formatDuration` ohne Runden,
 * damit das Feld beim nächsten Verlassen nicht still eine andere Zeit speichert. `parseMinutes` liest es zurück.
 */
export function formatExactMinutes(minutes: number): string {
  const total = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  const d = Math.floor(total / MINUTES_PER_DAY);
  const h = Math.floor((total % MINUTES_PER_DAY) / 60);
  const m = total % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d} ${d === 1 ? 'Tag' : 'Tage'}`);
  if (h > 0) parts.push(`${h} Std.`);
  if (m > 0 || parts.length === 0) parts.push(`${m} Min.`);
  return parts.join(' ');
}

// ---------------------------------------------------------------- Netz

export const stationKey = (s: PinRef): string => `${s.mapPageId}\u0000${s.mapTabId}\u0000${s.pinId}`;
export const mapKey = (pageId: string, tabId: string): string => `${pageId}\u0000${tabId}`;
const sameMap = (a: PinRef, b: PinRef) => a.mapPageId === b.mapPageId && a.mapTabId === b.mapTabId;

export interface TransitMap {
  pageId: string;
  tabId: string;
  map: PageMap;
}

export interface TransitEdge {
  from: PinRef;
  to: PinRef;
  kind: 'link' | 'transfer';
  /** Die Verbindung (nur bei `link`). */
  linkId: string | null;
  lineId: string | null;
  /** Minuten, wie sie einzeln gerechnet werden – null, wenn sich nichts rechnen lässt. */
  minutes: number | null;
  /** Was das Stück zur Suche beiträgt (`fastestPath`): feste Minuten, Strecke, Schritt ohne Zeit. */
  step: PathStep;
}

export interface TransitNet {
  maps: Map<string, TransitMap>;
  edges: Map<string, TransitEdge[]>;
  /** Pins, die nicht begehbar sind (ausgeblendete Gruppe) – als Start oder Ziel zählen sie trotzdem. */
  blocked: Set<string>;
  /** Seiten mit eigener Karte, die keinen Eingang hat – hinein kommt man dort nicht. */
  noEntrance: Set<string>;
  /** Vergangene Minuten für eine Strecke in km beim Suchen (Rast eingeschlossen). */
  elapsed: (km: number) => number;
}

/** Alle Karten im Netz: Kartenreiter mit Pins auf Seiten außerhalb des Papierkorbs (Vorlagen nicht). */
export function transitMaps(pages: readonly Page[]): TransitMap[] {
  const out: TransitMap[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate) continue;
    for (const t of p.tabs) if (isMapTab(t) && t.map.pins.length > 0) out.push({ pageId: p.id, tabId: t.id, map: t.map });
  }
  return out;
}


/**
 * Das Netz über alle Karten. `mode`: die gewählte Fortbewegung (null: ohne Dauer, gesucht wird dann mit dem
 * ersten Tempo der Liste).
 */
export function buildTransit(pages: readonly Page[], mode: TravelMode | null): TransitNet {
  const maps = new Map<string, TransitMap>();
  for (const m of transitMaps(pages)) maps.set(mapKey(m.pageId, m.tabId), m);
  const byId = new Map(pages.map((p) => [p.id, p]));
  const alive = (id: string | null) => {
    const p = id ? byId.get(id) : undefined;
    return p && p.deletedAt === null ? p : undefined;
  };
  const edges = new Map<string, TransitEdge[]>();
  const blocked = new Set<string>();
  const noEntrance = new Set<string>();
  const add = (e: TransitEdge) => {
    const k = stationKey(e.from);
    const list = edges.get(k);
    if (list) list.push(e);
    else edges.set(k, [e]);
  };
  const both = (a: PinRef, b: PinRef, rest: Omit<TransitEdge, 'from' | 'to'>) => {
    add({ ...rest, from: a, to: b });
    add({ ...rest, from: b, to: a });
  };
  const ref = (m: TransitMap, pin: Pick<MapPin, 'id'>): PinRef => ({ mapPageId: m.pageId, mapTabId: m.tabId, pinId: pin.id });

  const byPage = new Map<string, PinRef[]>();
  for (const m of maps.values()) {
    const g = { groups: m.map.groups };
    for (const pin of m.map.pins) {
      if (!isObjectVisible(g, pin, 0, { ignoreZoom: true })) blocked.add(stationKey(ref(m, pin)));
      if (pin.pageId !== null && alive(pin.pageId)) {
        const list = byPage.get(pin.pageId);
        if (list) list.push(ref(m, pin));
        else byPage.set(pin.pageId, [ref(m, pin)]);
      }
    }
    // Fahrten: die Verbindungen der Karte.
    for (const l of m.map.links) {
      const fixed = fixedMinutes(l);
      const px = linkLength(m.map, l);
      const minutes = fixed ?? (px === null ? null : elapsedFor(px, m.map, mode));
      both({ mapPageId: m.pageId, mapTabId: m.tabId, pinId: l.a }, { mapPageId: m.pageId, mapTabId: m.tabId, pinId: l.b }, {
        kind: 'link', linkId: l.id, lineId: l.lineId ?? null, minutes, step: linkStep(l, px, m.map),
      });
    }
  }
  const transfer = { kind: 'transfer' as const, linkId: null, lineId: null, minutes: 0, step: { fixed: 0, km: 0, untimed: 0 } };
  // Umsteigen (a): Pin einer Seite mit eigener Karte ↔ Eingang dieser Karte.
  for (const [pageId, refs] of byPage) {
    const page = alive(pageId);
    const tabId = page && !page.isTemplate ? firstMapTab(page) : null;
    if (!page || tabId === null) continue;
    const own = maps.get(mapKey(pageId, tabId));
    const door = own ? entranceOf(own.map) : null;
    if (!own || !door) {
      noEntrance.add(pageId);
      continue;
    }
    const inside = ref(own, door);
    for (const r of refs) if (!sameMap(r, inside)) both(r, inside, transfer);
  }
  // Umsteigen (b): Pins verschiedener Karten mit derselben Seite sind dieselbe Haltestelle.
  for (const refs of byPage.values()) {
    for (let i = 0; i < refs.length; i++) {
      for (let j = i + 1; j < refs.length; j++) {
        const a = refs[i] as PinRef;
        const b = refs[j] as PinRef;
        if (!sameMap(a, b)) both(a, b, transfer);
      }
    }
  }
  const sm = searchMode(mode);
  return { maps, edges, blocked, noEntrance, elapsed: (km) => elapsedKm(km, sm) };
}

/** Ziel einer Reise: ein bestimmter Pin – oder eine Seite (jeder Pin mit ihr, oder der Eingang ihrer eigenen Karte). */
export type TransitTarget = { station: PinRef } | { pageId: string };

const pinOf = (net: TransitNet, s: PinRef): MapPin | null => net.maps.get(mapKey(s.mapPageId, s.mapTabId))?.map.pins.find((p) => p.id === s.pinId) ?? null;

/** Haltestellen, an denen die Reise endet. */
export function targetStations(net: TransitNet, target: TransitTarget, pages: readonly Page[]): PinRef[] {
  if ('station' in target) return pinOf(net, target.station) ? [target.station] : [];
  const out: PinRef[] = [];
  for (const m of net.maps.values()) for (const pin of m.map.pins) if (pin.pageId === target.pageId) out.push({ mapPageId: m.pageId, mapTabId: m.tabId, pinId: pin.id });
  const page = pages.find((p) => p.id === target.pageId && p.deletedAt === null);
  const tabId = page ? firstMapTab(page) : null;
  const own = tabId !== null ? net.maps.get(mapKey(target.pageId, tabId)) : undefined;
  const door = own ? entranceOf(own.map) : null;
  if (own && door && !out.some((r) => r.mapPageId === own.pageId && r.mapTabId === own.tabId && r.pinId === door.id)) out.push({ mapPageId: own.pageId, mapTabId: own.tabId, pinId: door.id });
  return out;
}

export interface TransitPath {
  stations: PinRef[];
  edges: TransitEdge[];
}

/**
 * Schnellster Weg von `from` zu einer der Ziel-Haltestellen. Bei gleicher Dauer gewinnt der mit weniger Schritten,
 * dann der über früher angelegte Verbindungen. null, wenn keiner hinführt; ein Weg ohne Schritte, wenn die Gruppe
 * schon an einem Ziel steht.
 */
export function findTransit(net: TransitNet, from: PinRef, targets: readonly PinRef[]): TransitPath | null {
  if (!pinOf(net, from) || targets.length === 0) return null;
  const goal = new Set(targets.map(stationKey));
  // `fastestPath` kennt Knoten als Text: das Ziel jedes Stücks ist sein Schlüssel.
  const out = (k: string): { to: string; edge: TransitEdge }[] =>
    (net.edges.get(k) ?? []).flatMap((edge) => {
      const to = stationKey(edge.to);
      return net.blocked.has(to) && !goal.has(to) ? [] : [{ to, edge }];
    });
  const found = fastestPath(stationKey(from), (k) => goal.has(k), out, (a) => a.edge.step, net.elapsed);
  if (!found) return null;
  const edges = found.map((a) => a.edge);
  return { stations: [from, ...edges.map((e) => e.to)], edges };
}

/** Warum es keinen Weg gibt – kurz und deutsch, für die Leiste. */
export function noTransitReason(net: TransitNet, from: PinRef | null, target: TransitTarget, pages: readonly Page[], titleOf: (pageId: string) => string): string {
  if (from === null || !pinOf(net, from)) return 'Kein Weg: Die Gruppe steht auf keinem Pin dieser Karte.';
  const targets = targetStations(net, target, pages);
  if (targets.length === 0) {
    if ('pageId' in target) {
      return net.noEntrance.has(target.pageId) || hasOwnMap(pages, target.pageId)
        ? `Kein Weg: Die Karte von „${titleOf(target.pageId)}“ hat keinen Eingang.`
        : `Kein Weg: „${titleOf(target.pageId)}“ liegt auf keiner Karte.`;
    }
    return 'Kein Weg: Diesen Pin gibt es nicht mehr.';
  }
  // Ein fehlender Eingang ist nur dann der Grund, wenn die Gruppe bis zu einem Pin dieser Seite kommt und von der
  // Karte der Seite aus (wäre irgendein Pin dort der Eingang) ein Ziel erreichbar ist.
  const goal = new Set(targets.map(stationKey));
  const seen = spread(net, [from]);
  for (const k of seen) {
    const s = parseStation(k);
    const pin = pinOf(net, s);
    if (!pin?.pageId || !net.noEntrance.has(pin.pageId)) continue;
    const page = pages.find((p) => p.id === pin.pageId && p.deletedAt === null);
    const tabId = page ? firstMapTab(page) : null;
    const own = tabId !== null ? net.maps.get(mapKey(pin.pageId, tabId)) : undefined;
    if (!own) continue;
    const inside = spread(net, own.map.pins.map((p) => ({ mapPageId: own.pageId, mapTabId: own.tabId, pinId: p.id })));
    if ([...inside].some((x) => goal.has(x))) return `Kein Weg: Die Karte von „${titleOf(pin.pageId)}“ hat keinen Eingang.`;
  }
  return 'Kein Weg: Das Ziel ist nicht über Verbindungen erreichbar.';
}

const parseStation = (k: string): PinRef => {
  const [mapPageId, mapTabId, pinId] = k.split('\u0000') as [string, string, string];
  return { mapPageId, mapTabId, pinId };
};

/** Alle Haltestellen, die von diesen aus über das Netz erreichbar sind (sie selbst eingeschlossen). */
function spread(net: TransitNet, starts: readonly PinRef[]): Set<string> {
  const seen = new Set<string>(starts.map(stationKey));
  const queue: PinRef[] = [...starts];
  while (queue.length > 0) {
    const cur = queue.shift() as PinRef;
    for (const e of net.edges.get(stationKey(cur)) ?? []) {
      const k = stationKey(e.to);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!net.blocked.has(k)) queue.push(e.to);
    }
  }
  return seen;
}

function hasOwnMap(pages: readonly Page[], pageId: string): boolean {
  const p = pages.find((q) => q.id === pageId && q.deletedAt === null);
  return p !== undefined && firstMapTab(p) !== null;
}

/** Wo die Reise auf einer Karte beginnt: der Pin der Gruppe, sonst der Eingang – oder null. */
export function transitStart(pageId: string, tabId: string, map: Pick<PageMap, 'pins' | 'party' | 'partyPinId'>): PinRef | null {
  const id = map.party && map.partyPinId !== null && map.pins.some((p) => p.id === map.partyPinId) ? map.partyPinId : (map.pins.find((p) => p.entrance)?.id ?? null);
  return id === null ? null : { mapPageId: pageId, mapTabId: tabId, pinId: id };
}

/**
 * Wo die Gruppe gerade ist, für eine Reise, die von dieser Karte aus geplant wird. Eine Reise über mehrere Karten
 * lässt auf jeder verlassenen Karte die Marke stehen – maßgeblich ist darum der Ort der Gruppe (`World.placeId`):
 * 1. die Marke dieser Karte, wenn ihr Pin mit dem Ort verknüpft ist oder die Karte selbst der Ort ist;
 * 2. sonst eine Marke auf einer anderen Karte, deren Pin mit dem Ort verknüpft ist;
 * 3. sonst eine Marke auf der Karte, die selbst der Ort ist;
 * 4. sonst die Marke dieser Karte (der Ort liegt auf keiner Karte – oder es gibt keinen);
 * 5. sonst, nur wenn die Gruppe auf dieser Karte gar nicht steht, ihr Eingang.
 * null, wenn nichts davon passt (etwa: die Marke steht hier auf freier Fläche).
 */
export function partyStation(pages: readonly Page[], here: { pageId: string; tabId: string }, placeId: string | null): PinRef | null {
  const maps = transitMaps(pages);
  const partyPin = (o: TransitMap) => (o.map.party && o.map.partyPinId !== null ? o.map.pins.find((p) => p.id === o.map.partyPinId) : undefined);
  const refOf = (o: TransitMap, pin: MapPin): PinRef => ({ mapPageId: o.pageId, mapTabId: o.tabId, pinId: pin.id });
  const own = maps.find((m) => m.pageId === here.pageId && m.tabId === here.tabId);
  const ownPin = own ? partyPin(own) : undefined;
  if (placeId !== null) {
    if (own && ownPin && (ownPin.pageId === placeId || own.pageId === placeId)) return refOf(own, ownPin);
    for (const o of maps) {
      const pin = partyPin(o);
      if (pin && pin.pageId === placeId) return refOf(o, pin);
    }
    // Der Ort ist selbst eine Karte (die Gruppe ist „in der Stadt“): ihr Pin auf dieser Karte.
    for (const o of maps) {
      const pin = o.pageId === placeId ? partyPin(o) : undefined;
      if (pin) return refOf(o, pin);
    }
  }
  if (own && ownPin) return refOf(own, ownPin);
  return own && own.map.party === null ? transitStart(here.pageId, here.tabId, own.map) : null;
}

/** Seiten, zu denen eine Reise von `from` führt (ohne die, an der die Gruppe steht) – für die Auswahl „Reiseziel“. */
export function reachablePages(net: TransitNet, from: PinRef, pages: readonly Page[]): Set<string> {
  const seen = new Set<string>([stationKey(from)]);
  const queue: PinRef[] = [from];
  const out = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift() as PinRef;
    for (const e of net.edges.get(stationKey(cur)) ?? []) {
      const k = stationKey(e.to);
      if (seen.has(k)) continue;
      seen.add(k);
      const pin = pinOf(net, e.to);
      if (pin?.pageId) out.add(pin.pageId);
      // Der Eingang einer Karte führt zur Seite der Karte.
      if (pin?.entrance) out.add(e.to.mapPageId);
      if (!net.blocked.has(k)) queue.push(e.to);
    }
  }
  const here = pinOf(net, from)?.pageId;
  if (here) out.delete(here);
  const alive = new Set(pages.filter((p) => p.deletedAt === null).map((p) => p.id));
  return new Set([...out].filter((id) => alive.has(id)));
}

// ---------------------------------------------------------------- Fahrplan

export interface TransitLeg {
  from: PinRef;
  to: PinRef;
  kind: 'link' | 'transfer';
  linkId: string | null;
  lineId: string | null;
  /** Minuten, die auf diesem Stück vergehen. */
  minutes: number;
  /** Weltzeit bei Ankunft (ohne Kalender die jetzige – es vergeht keine Zeit). */
  arriveAt: number;
}

/** Ein Stück auf einer Karte: Haltestellen der Reihe nach, benutzte Linien, Dauer. */
export interface TransitSegment {
  mapPageId: string;
  mapTabId: string;
  pinIds: string[];
  /** Linien der Reihe nach (ein Wechsel zählt als „umsteigen“ im Text); Verbindungen ohne Linie fehlen hier. */
  lineIds: string[];
  minutes: number;
  /** Ließ sich die Dauer dieses Stücks rechnen? */
  timed: boolean;
  /** Erstes Stück der Reise (Index in `legs`) und eins dahinter. */
  legFrom: number;
  legTo: number;
}

export interface Itinerary {
  path: TransitPath;
  legs: TransitLeg[];
  segments: TransitSegment[];
  totalMinutes: number;
  timed: boolean;
  /** Stück, an dessen Ende eine Szene wartet – null, wenn nirgends. */
  stopIndex: number | null;
  stopScenes: Page[];
}

/**
 * Fahrplan entlang eines gefundenen Wegs, gerechnet wie beim Pointcrawl: feste Zeiten werden addiert, die Strecke
 * der übrigen Verbindungen zählt über die ganze Reise zusammen (in Kilometern, über alle Karten), damit die
 * nächtlichen Rasten stimmen; Umsteigen dauert nichts. Halt ist an der ersten Haltestelle nach dem Start (Ziel
 * eingeschlossen, auf jeder Karte), an der bei Ankunft eine Szene wartet.
 */
export function planItinerary(net: TransitNet, path: TransitPath, world: Pick<World, 'calendar' | 'now'>, pages: readonly Page[], mode: TravelMode | null): Itinerary {
  const legs: TransitLeg[] = [];
  const segments: TransitSegment[] = [];
  const first = path.stations[0] as PinRef;
  let seg: TransitSegment = { mapPageId: first.mapPageId, mapTabId: first.mapTabId, pinIds: [first.pinId], lineIds: [], minutes: 0, timed: true, legFrom: 0, legTo: 0 };
  let walkKm = 0;
  let fixed = 0;
  let total = 0;
  let timed = path.edges.length > 0;
  const close = () => {
    seg.legTo = legs.length;
    segments.push(seg);
  };
  for (const e of path.edges) {
    if (e.kind === 'transfer') {
      close();
      seg = { mapPageId: e.to.mapPageId, mapTabId: e.to.mapTabId, pinIds: [e.to.pinId], lineIds: [], minutes: 0, timed: true, legFrom: legs.length + 1, legTo: 0 };
      legs.push({ from: e.from, to: e.to, kind: 'transfer', linkId: null, lineId: null, minutes: 0, arriveAt: world.calendar === null ? world.now : world.now + total });
      continue;
    }
    const m = net.maps.get(mapKey(e.from.mapPageId, e.from.mapTabId));
    const link = m?.map.links.find((l) => l.id === e.linkId);
    const own = link ? fixedMinutes(link) : null;
    if (own !== null) fixed += own;
    else {
      const px = link && m ? (linkLength(m.map, link) ?? 0) : 0;
      const km = px > 0 && m ? kmOf(px, m.map) : 0;
      if (km === null || (px > 0 && mode === null)) {
        seg.timed = false;
        timed = false;
      } else walkKm += km;
    }
    const lengthPart = walkKm > 0 && mode !== null ? elapsedKm(walkKm, mode) : 0;
    const sofar = fixed + lengthPart;
    const minutes = Math.max(0, sofar - total);
    seg.minutes += minutes;
    total += minutes;
    seg.pinIds.push(e.to.pinId);
    if (e.lineId !== null && seg.lineIds[seg.lineIds.length - 1] !== e.lineId) seg.lineIds.push(e.lineId);
    legs.push({ from: e.from, to: e.to, kind: 'link', linkId: e.linkId, lineId: e.lineId, minutes, arriveAt: world.calendar === null ? world.now : world.now + total });
  }
  close();
  let stopIndex: number | null = null;
  let stopScenes: Page[] = [];
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i] as TransitLeg;
    const found = scenesAt(leg.to, { calendar: world.calendar, now: leg.arriveAt }, pages);
    if (found.length > 0) {
      stopIndex = i;
      stopScenes = found;
      break;
    }
  }
  return { path, legs, segments, totalMinutes: total, timed, stopIndex, stopScenes };
}

/** Kürzester Weg und Fahrplan in einem – oder null, wenn kein Weg hinführt. */
export function planTransit(
  net: TransitNet,
  from: PinRef,
  target: TransitTarget,
  world: Pick<World, 'calendar' | 'now'>,
  pages: readonly Page[],
  mode: TravelMode | null,
): Itinerary | null {
  const path = findTransit(net, from, targetStations(net, target, pages));
  return path ? planItinerary(net, path, world, pages, mode) : null;
}

/**
 * „Stadt: Tor › Treppe mit Händlerweg · 20 Min. → umsteigen → Ebene 4: Treppe › Halle · 45 Min. – gesamt 1 Std. 5 Min.“
 * Stücke ohne Fahrt (nur umgestiegen) fallen weg. Lässt sich ein Stück nicht (ganz) rechnen, steht dort „ohne Zeit“
 * oder „mindestens …“, und die Summe heißt „mindestens“.
 */
export function itineraryText(
  it: Pick<Itinerary, 'segments' | 'totalMinutes' | 'timed'>,
  names: { map: (pageId: string, tabId: string) => string; pin: (s: PinRef) => string; line: (id: string) => string },
): string {
  const parts = it.segments
    .filter((s) => s.legTo > s.legFrom)
    .map((s) => {
      const stations = s.pinIds.map((pinId) => names.pin({ mapPageId: s.mapPageId, mapTabId: s.mapTabId, pinId })).join(' › ');
      const lines = s.lineIds.map(names.line);
      const via = lines.length === 0 ? '' : ` mit ${lines[0]}${lines.slice(1).map((l) => `, umsteigen in ${l}`).join('')}`;
      const time = s.timed ? formatDuration(s.minutes) : s.minutes > 0 ? `mindestens ${formatDuration(s.minutes)}` : 'ohne Zeit';
      return `${names.map(s.mapPageId, s.mapTabId)}: ${stations}${via} · ${time}`;
    });
  const several = parts.length > 1;
  const sum = it.timed ? ` – gesamt ${formatDuration(it.totalMinutes)}` : it.totalMinutes > 0 ? ` – gesamt mindestens ${formatDuration(it.totalMinutes)}` : '';
  return `${parts.join(' → umsteigen → ')}${several ? sum : ''}`;
}

// ---------------------------------------------------------------- Reisen

export interface TransitStep {
  legs: TransitLeg[];
  minutes: number;
  /** Haltestelle, an der die Gruppe danach steht. */
  at: PinRef;
  arrived: boolean;
  scenes: Page[];
  /** Je berührter Karte der Pin, auf dem die Gruppe dort zuletzt steht – in der Reihenfolge der Reise. */
  moves: PinRef[];
}

/** Bis wohin die Reise jetzt geht: bis zum ersten Halt (Szene) oder bis zum Ziel. null, wenn es nichts zu gehen gibt. */
export function nextTransitStop(it: Pick<Itinerary, 'legs' | 'stopIndex' | 'stopScenes' | 'path'>): TransitStep | null {
  if (it.legs.length === 0) return null;
  const last = it.legs.length - 1;
  const n = it.stopIndex !== null && it.stopIndex >= 0 && it.stopIndex <= last ? it.stopIndex : last;
  const legs = it.legs.slice(0, n + 1);
  const start = it.path.stations[0];
  const order: string[] = [];
  const lastAt = new Map<string, PinRef>();
  const visit = (s: PinRef) => {
    const k = mapKey(s.mapPageId, s.mapTabId);
    if (!lastAt.has(k)) order.push(k);
    lastAt.set(k, s);
  };
  if (start) visit(start);
  for (const l of legs) visit(l.to);
  const moves = order.map((k) => lastAt.get(k) as PinRef).filter((s) => !(start && s.mapPageId === start.mapPageId && s.mapTabId === start.mapTabId && s.pinId === start.pinId));
  return {
    legs,
    minutes: legs.reduce((sum, l) => sum + l.minutes, 0),
    at: (legs[n] as TransitLeg).to,
    arrived: n === last,
    scenes: it.stopIndex === n ? it.stopScenes : [],
    moves,
  };
}

/**
 * Das nächste Stück gehen: die Zeit vergeht in einem Zeitsprung (ohne Kalender keine), der Ort der Gruppe wird die
 * Seite der Haltestelle, an der sie ankommt (ohne Seite bleibt er).
 */
export function walkTransit(world: World, it: Pick<Itinerary, 'legs' | 'stopIndex' | 'stopScenes' | 'path'>, placeOf: (s: PinRef) => string | null): { world: World; step: TransitStep } | null {
  const step = nextTransitStop(it);
  if (!step) return null;
  const minutes = world.calendar !== null ? step.minutes : 0;
  return { world: startJourney(world, minutes, placeOf(step.at)), step };
}

// ---------------------------------------------------------------- Zurücknehmen

/**
 * Hat Strg+Z auf dieser Karte die Gruppenmarke von dort, wo die Reise sie zuletzt hinstellte, an eine Stelle
 * zurückgesetzt, an der sie vor einem Stück der Reise stand? Dann gehört der Schritt zur Reise – sie wird ganz
 * zurückgenommen (Zeit, Ort und die Marken der anderen Karten), wie mit dem Knopf.
 */
export function transitUndoMatches(parts: readonly TransitPart[], mapPageId: string, mapTabId: string, before: Point | null, after: Point | null): boolean {
  const here = parts.filter((p) => !p.undone).flatMap((p) => p.moves.filter((mv) => mv.mapPageId === mapPageId && mv.mapTabId === mapTabId));
  const last = here[here.length - 1];
  if (!last || samePoint(before, after) || !samePoint(before, last.partyAfter)) return false;
  return here.some((mv) => samePoint(after, mv.partyBefore));
}

/** Gilt die Reise noch – also kein Stück zurückgenommen und die Uhr steht, wo das letzte Stück sie ließ? */
export function transitLive(world: Pick<World, 'now'>, parts: readonly TransitPart[]): boolean {
  const last = parts[parts.length - 1];
  return last !== undefined && parts.every((p) => !p.undone) && world.now === last.world.nowAfter;
}

/** Wie die Gruppenmarke auf einer Karte vor und nach einem Stück stand. */
export interface PartyMove {
  mapPageId: string;
  mapTabId: string;
  partyBefore: Point | null;
  pinBefore: string | null;
  partyAfter: Point | null;
  pinAfter: string | null;
}

/** Ein Stück einer Reise über mehrere Karten: ein Zeitsprung und die Marken, die er versetzt hat. */
export interface TransitPart {
  world: JourneyRecord;
  moves: PartyMove[];
  undone: boolean;
}

/**
 * Alle Stücke, die noch gelten, zurücknehmen (das jüngste zuerst): Zeit und Ort wie vor dem ersten. Je Karte geht
 * die Gruppenmarke zurück an ihren Stand vor dem ersten Stück – nur, wenn sie noch dort steht, wo die Reise sie
 * zuletzt hinstellte.
 */
export function takeBackTransit(
  world: World,
  parts: readonly TransitPart[],
  partyOf: (mapPageId: string, mapTabId: string) => { party: Point | null; partyPinId: string | null } | null,
  pinExists: (mapPageId: string, mapTabId: string, pinId: string) => boolean,
  takeBack: (world: World, rec: JourneyRecord) => World,
): { world: World; parts: TransitPart[]; restores: { mapPageId: string; mapTabId: string; back: Exclude<PartyBack, null> }[] } {
  const live = parts.filter((p) => !p.undone);
  let next = world;
  for (let i = live.length - 1; i >= 0; i--) next = takeBack(next, (live[i] as TransitPart).world);
  const firstOf = new Map<string, PartyMove>();
  const lastOf = new Map<string, PartyMove>();
  for (const p of live) {
    for (const mv of p.moves) {
      const k = mapKey(mv.mapPageId, mv.mapTabId);
      if (!firstOf.has(k)) firstOf.set(k, mv);
      lastOf.set(k, mv);
    }
  }
  const restores: { mapPageId: string; mapTabId: string; back: Exclude<PartyBack, null> }[] = [];
  for (const [k, first] of firstOf) {
    const last = lastOf.get(k) as PartyMove;
    const now = partyOf(first.mapPageId, first.mapTabId);
    if (!now) continue;
    const stillThere = samePoint(now.party, last.partyAfter) || (last.pinAfter !== null && now.party !== null && now.partyPinId === last.pinAfter);
    if (!stillThere) continue;
    const back: Exclude<PartyBack, null> = first.pinBefore !== null && pinExists(first.mapPageId, first.mapTabId, first.pinBefore) ? { pinId: first.pinBefore } : { point: first.partyBefore };
    restores.push({ mapPageId: first.mapPageId, mapTabId: first.mapTabId, back });
  }
  return { world: next, parts: parts.map((p) => (p.undone ? p : { ...p, undone: true })), restores };
}

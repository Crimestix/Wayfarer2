/**
 * Karten als Reiter einer Seite (wie in LegendKeeper): ein Kartenbild und Objekte darauf.
 * Koordinaten in Bildpixeln: x nach rechts, y nach unten, (0,0) = linke obere Ecke.
 */
import type { Page, PageTab } from './types';

export type PinShape = 'pin' | 'circle' | 'square';

/**
 * Art eines Pins: Ort, Person, Ereignis oder Sache. Jede Art hat ihre eigene ruhige Form auf der Karte.
 * Ohne eigene Wahl ergibt sie sich aus der verknüpften Seite (siehe domain/pinKind).
 */
export type PinKind = 'place' | 'person' | 'event' | 'thing';
export const PIN_KINDS: readonly PinKind[] = ['place', 'person', 'event', 'thing'];
export type LabelVisibility = 'always' | 'hover' | 'never';

/** Sichtbarer Zoombereich als Anteile 0 bis 1 der Zoomspanne der Karte (0 = ganz weit weg, 1 = ganz nah). */
export type ZoomRange = [number, number];
export const FULL_ZOOM: ZoomRange = [0, 1];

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
  /**
   * Frühere Formwahl (Nadel, Kreis, Schild). Bleibt gespeichert, damit nichts verloren geht – gezeichnet wird
   * der Pin heute in der Form seiner Art (`kind`).
   */
  shape: PinShape;
  label: LabelVisibility;
  note: string;
  zoom: ZoomRange;
  groupId: string | null;
  /** Eingang der Karte (Pointcrawl): höchstens ein Pin je Karte. */
  entrance: boolean;
  /** Art des Pins, selbst gewählt – null = automatisch aus der verknüpften Seite. */
  kind: PinKind | null;
}

/**
 * Verbindung zwischen zwei Pins (Pointcrawl): eine Linie von `a` nach `b`, in beide Richtungen begehbar – gerade
 * oder über Knickpunkte wie ein Weg. Die Enden sitzen immer auf den Pins (ziehen mit, wenn ein Pin wandert).
 */
export interface MapLink {
  id: string;
  a: string;
  b: string;
  note: string;
  /** Knickpunkte in der Richtung von `a` nach `b` (Bildpixel) – leer = gerade Linie. */
  points: [number, number][];
  /** Linie, zu der die Verbindung gehört (`domain/transit`, projektweit benannt) – fehlt oder null: keine. */
  lineId?: string | null;
  /** Feste Dauer in Minuten – fehlt oder null: aus Länge, Maßstab und Fortbewegung gerechnet. */
  minutes?: number | null;
}

/** Was es braucht, um eine Verbindung zu zeichnen oder zu messen (Knickpunkte dürfen fehlen = gerade). */
export type LinkGeometry = Pick<MapLink, 'a' | 'b'> & { points?: readonly (readonly [number, number])[]; minutes?: number | null };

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
  zoom: ZoomRange;
  groupId: string | null;
}

export type LabelSize = 'small' | 'medium' | 'large';

/** Freie Beschriftung auf der Karte. */
export interface MapLabel {
  id: string;
  x: number;
  y: number;
  text: string;
  size: LabelSize;
  color: string;
  pageId: string | null;
  zoom: ZoomRange;
  groupId: string | null;
}

/** Gruppe von Kartenobjekten (für die Kartenleiste): ausblenden oder allein zeigen. */
export interface MapGroup {
  id: string;
  name: string;
  hidden: boolean;
}

export type MapObject = MapPin | MapShape | MapLabel;
export type MapObjectType = 'pin' | 'shape' | 'label';
export type MapObjectRef =
  | { type: 'pin'; object: MapPin }
  | { type: 'shape'; object: MapShape }
  | { type: 'label'; object: MapLabel };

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
  labels: MapLabel[];
  groups: MapGroup[];
  scale: MapScale | null;
  /** Herkunft bei einer Übernahme (damit dieselbe Karte nicht doppelt ankommt). */
  sourceId: string | null;
  /** Fassung der Umrechnung bei der Übernahme (ältere Fassungen legten manche Karten verschoben ab). */
  sourceRev: number;
  /** Gruppenmarke: wo die Gruppe auf dieser Karte steht (Bildpixel) – oder nirgends. */
  party: { x: number; y: number } | null;
  /** Steht die Gruppe auf einem Pin, dessen Kennung (die Marke steht dann an seiner Stelle) – sonst null. */
  partyPinId: string | null;
  /** Verbindungen zwischen Pins (Pointcrawl). */
  links: MapLink[];
  /** Schlichte Karte ohne Bild: feste Größe, ruhige Fläche – damit sich Pins setzen lassen. */
  plain: boolean;
  /** Arten von Pins, die auf dieser Karte ausgeblendet sind (nur Ansicht – nichts wird gelöscht). */
  hiddenKinds: PinKind[];
}

export const PIN_COLORS = ['#d9a441', '#c0564b', '#7fa863', '#5b8fd6', '#a678d6', '#d9d6cf', '#3a3a3a'];
export const DEFAULT_PIN_COLOR = PIN_COLORS[0] as string;

export const DEFAULT_LABEL_COLOR = '#d9d6cf';

export const EMPTY_MAP: PageMap = {
  file: null, width: 0, height: 0, pins: [], shapes: [], labels: [], groups: [], scale: null, sourceId: null, sourceRev: 0, party: null,
  partyPinId: null, links: [], plain: false, hiddenKinds: [],
};

/** Größe einer schlichten Karte (Bildpixel). */
export const PLAIN_MAP_SIZE = { width: 1600, height: 1000 } as const;

/** Hat die Karte eine Fläche, auf der sich etwas setzen lässt (Bild oder schlichte Karte)? */
export const hasCanvas = (m: Pick<PageMap, 'file' | 'plain'>): boolean => m.file !== null || m.plain;

/** Aus einer leeren Karte eine schlichte machen (ohne Bild, feste Größe). Eine Karte mit Bild bleibt, wie sie ist. */
export function makePlain(m: PageMap): PageMap {
  if (m.file !== null || m.plain) return m;
  return { ...m, plain: true, width: PLAIN_MAP_SIZE.width, height: PLAIN_MAP_SIZE.height };
}

/**
 * Kartenbild ersetzen. Alles Eingezeichnete (Pins, Formen, Beschriftungen, Gruppenmarke) zieht anteilig mit,
 * damit es auf einer anders großen Fassung derselben Karte an denselben Stellen liegt. Der Maßstab bleibt,
 * solange das Seitenverhältnis gleich bleibt (umgerechnet auf die neue Größe); sonst passt er nicht mehr.
 * Eine leere Karte (ohne Bild und ohne Fläche) bekommt das Bild einfach.
 */
export function replaceImage(m: PageMap, img: { file: string; width: number; height: number }): { map: PageMap; scaleKept: boolean } {
  const base = { ...m, file: img.file, plain: false, width: img.width, height: img.height };
  if (m.width <= 0 || m.height <= 0 || img.width <= 0 || img.height <= 0) return { map: { ...base, scale: null }, scaleKept: m.scale === null };
  const sx = img.width / m.width;
  const sy = img.height / m.height;
  if (sx === 1 && sy === 1) return { map: base, scaleKept: true };
  const uniform = Math.abs(sx - sy) / Math.max(sx, sy) < 0.01;
  const pt = (x: number, y: number): [number, number] => [x * sx, y * sy];
  const map: PageMap = {
    ...base,
    pins: m.pins.map((p) => ({ ...p, x: p.x * sx, y: p.y * sy })),
    labels: m.labels.map((l) => ({ ...l, x: l.x * sx, y: l.y * sy })),
    shapes: m.shapes.map((s) => ({ ...s, points: s.points.map(([x, y]) => pt(x, y)) })),
    links: m.links.map((l) => (l.points.length > 0 ? { ...l, points: l.points.map(([x, y]) => pt(x, y)) } : l)),
    party: m.party ? { x: m.party.x * sx, y: m.party.y * sy } : null,
    scale: m.scale && uniform ? { ...m.scale, perPixel: m.scale.perPixel / sx } : null,
  };
  return { map, scaleKept: m.scale === null || uniform };
}

/** Neuer Reiter mit schlichter Karte. */
export function addPlainMapTab(page: Page, id: string, name: string): Page {
  return updateMap(addMapTab(page, id, name), id, makePlain);
}

export const isMapTab = (t: PageTab): t is PageTab & { map: PageMap } => t.map !== undefined;

/** Erster Kartenreiter der Seite (mit Bild oder schlichter Fläche), sonst null. */
export function firstMapTab(page: Pick<Page, 'tabs'>): string | null {
  return page.tabs.find((t) => isMapTab(t) && hasCanvas(t.map))?.id ?? null;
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
    zoom: FULL_ZOOM,
    groupId: null,
    entrance: false,
    kind: null,
  };
}

export const addPin = (m: PageMap, pin: MapPin): PageMap => ({ ...m, pins: [...m.pins, pin] });
export const changePin = (m: PageMap, id: string, patch: Partial<MapPin>): PageMap => ({
  ...m,
  pins: m.pins.map((p) => (p.id === id ? { ...p, ...patch, id } : p)),
});
export const removePin = (m: PageMap, id: string): PageMap => removeObjects(m, [id]);

// ---------------------------------------------------------------- Verbindungen (Pointcrawl)

const sameLink = (l: Pick<MapLink, 'a' | 'b'>, a: string, b: string) => (l.a === a && l.b === b) || (l.a === b && l.b === a);

/** Gibt es schon eine Verbindung zwischen den beiden Pins (in welcher Richtung auch immer)? */
export function findLink(m: Pick<PageMap, 'links'>, a: string, b: string): MapLink | null {
  return m.links.find((l) => sameLink(l, a, b)) ?? null;
}

/**
 * Zwei Pins verbinden. Nichts geschieht, wenn es einen der Pins nicht gibt, beide derselbe sind oder sie schon
 * verbunden sind – dann bleibt die Karte dieselbe.
 */
export function addLink(m: PageMap, link: { id: string; a: string; b: string; note?: string; points?: readonly (readonly [number, number])[] }): PageMap {
  if (link.a === link.b || findLink(m, link.a, link.b) || m.links.some((l) => l.id === link.id)) return m;
  if (!m.pins.some((p) => p.id === link.a) || !m.pins.some((p) => p.id === link.b)) return m;
  const points = (link.points ?? []).map(([x, y]): [number, number] => [x, y]);
  return { ...m, links: [...m.links, { id: link.id, a: link.a, b: link.b, note: link.note ?? '', points }] };
}

export const changeLink = (m: PageMap, id: string, patch: Partial<Pick<MapLink, 'note' | 'points' | 'lineId' | 'minutes'>>): PageMap => ({
  ...m,
  links: m.links.map((l) => (l.id === id ? { ...l, ...patch } : l)),
});

export function removeLink(m: PageMap, id: string): PageMap {
  return m.links.some((l) => l.id === id) ? { ...m, links: m.links.filter((l) => l.id !== id) } : m;
}

/** Verbindungen eines Pins, in gespeicherter Reihenfolge; `other` ist der Pin am anderen Ende. */
export function linksOf(m: Pick<PageMap, 'links'>, pinId: string): { link: MapLink; other: string }[] {
  return m.links.flatMap((l) => (l.a === pinId ? [{ link: l, other: l.b }] : l.b === pinId ? [{ link: l, other: l.a }] : []));
}

/**
 * Ganze Linie einer Verbindung: Pin `a`, die Knickpunkte, Pin `b` (Bildpixel) – null, wenn ein Pin fehlt.
 * Die Enden kommen immer von den Pins selbst: wandert ein Pin, folgt die Linie, die Knickpunkte bleiben.
 */
export function linkLine(m: Pick<PageMap, 'pins'>, link: LinkGeometry): [number, number][] | null {
  const a = m.pins.find((p) => p.id === link.a);
  const b = m.pins.find((p) => p.id === link.b);
  if (!a || !b) return null;
  return [[a.x, a.y], ...(link.points ?? []).map(([x, y]): [number, number] => [x, y]), [b.x, b.y]];
}

/**
 * Linie einer Verbindung in Reiserichtung: von `fromPinId` aus zum anderen Ende (wird sie von `b` nach `a` begangen,
 * läuft sie rückwärts). null, wenn ein Pin fehlt oder `fromPinId` keines der Enden ist.
 */
export function linkLineFrom(m: Pick<PageMap, 'pins'>, link: LinkGeometry, fromPinId: string): [number, number][] | null {
  if (fromPinId !== link.a && fromPinId !== link.b) return null;
  const line = linkLine(m, link);
  if (!line) return null;
  return fromPinId === link.a ? line : line.reverse();
}

/** Länge einer Verbindung in Bildpixeln (entlang ihrer Knickpunkte) – null, wenn ein Pin fehlt. */
export function linkLength(m: Pick<PageMap, 'pins'>, link: LinkGeometry): number | null {
  const line = linkLine(m, link);
  return line ? pathLength(line) : null;
}

const editLinkPoints = (m: PageMap, linkId: string, change: (points: [number, number][]) => [number, number][] | null): PageMap => {
  const link = m.links.find((l) => l.id === linkId);
  if (!link) return m;
  const points = change(link.points);
  return points === null ? m : changeLink(m, linkId, { points });
};

/** Knickpunkt `index` (Zählung von `a` aus) an eine neue Stelle setzen. */
export function setLinkPoint(m: PageMap, linkId: string, index: number, at: readonly [number, number]): PageMap {
  return editLinkPoints(m, linkId, (pts) => {
    const old = pts[index];
    if (!old || (old[0] === at[0] && old[1] === at[1])) return null;
    return pts.map((p, i): [number, number] => (i === index ? [at[0], at[1]] : p));
  });
}

/** Knickpunkt einfügen, sodass er danach an Stelle `index` steht (0 = gleich nach Pin `a`). */
export function insertLinkPoint(m: PageMap, linkId: string, index: number, at: readonly [number, number]): PageMap {
  return editLinkPoints(m, linkId, (pts) => {
    if (!Number.isInteger(index) || index < 0 || index > pts.length) return null;
    return [...pts.slice(0, index), [at[0], at[1]], ...pts.slice(index)];
  });
}

/** Knickpunkt entfernen (ohne Knickpunkte ist die Verbindung wieder gerade). */
export function removeLinkPoint(m: PageMap, linkId: string, index: number): PageMap {
  return editLinkPoints(m, linkId, (pts) => (index >= 0 && index < pts.length ? pts.filter((_, i) => i !== index) : null));
}

/**
 * Neue Knickpunkte für die schon vorhandene Verbindung zwischen `from` und `to` – gezeichnet von `from` aus. Ist sie
 * andersherum gespeichert (von `to` nach `from`), werden die Punkte umgedreht. Ohne solche Verbindung bleibt alles.
 */
export function reshapeLink(m: PageMap, from: string, to: string, points: readonly (readonly [number, number])[]): PageMap {
  const link = findLink(m, from, to);
  if (!link) return m;
  const copy = points.map(([x, y]): [number, number] => [x, y]);
  return changeLink(m, link.id, { points: link.a === from ? copy : copy.reverse() });
}

/** Gibt es auf der Karte ein Objekt oder eine Verbindung mit dieser Kennung (etwas, das gewählt sein kann)? */
export const isOnMap = (m: PageMap, id: string): boolean => objectById(m, id) !== null || m.links.some((l) => l.id === id);

/**
 * Was von einer Auswahl auf der Karte gilt: nur, was es dort gibt; eine Verbindung nur allein (mehrere gewählte Objekte
 * zusammen kennen keine Verbindungen – sie würde sonst unbemerkt mitgelöscht). Unverändert: dieselbe Liste.
 */
export function validSelection(m: PageMap, ids: string[]): string[] {
  const linkIds = new Set(m.links.map((l) => l.id));
  const kept = ids.filter((id) => (linkIds.has(id) ? ids.length === 1 : objectById(m, id) !== null));
  return kept.length === ids.length ? ids : kept;
}

/** Eingang der Karte festlegen (höchstens einer – die anderen verlieren ihn) oder wegnehmen. */
export function setEntrance(m: PageMap, pinId: string, on: boolean): PageMap {
  if (!m.pins.some((p) => p.id === pinId)) return m;
  const want = (p: MapPin) => (on ? p.id === pinId : p.id === pinId ? false : p.entrance);
  if (m.pins.every((p) => p.entrance === want(p))) return m;
  return { ...m, pins: m.pins.map((p) => (p.entrance === want(p) ? p : { ...p, entrance: want(p) })) };
}

/** Der Eingang der Karte – oder null. */
export const entranceOf = (m: Pick<PageMap, 'pins'>): MapPin | null => m.pins.find((p) => p.entrance) ?? null;

/** Die Gruppe auf einen Pin stellen: die Marke steht an seiner Stelle, die Karte merkt sich den Pin. */
export function setPartyAtPin(m: PageMap, pinId: string): PageMap {
  const pin = m.pins.find((p) => p.id === pinId);
  if (!pin) return m;
  if (m.partyPinId === pinId && m.party && m.party.x === pin.x && m.party.y === pin.y) return m;
  return { ...m, party: { x: pin.x, y: pin.y }, partyPinId: pinId };
}

/** Maßstab setzen oder entfernen. Ein unbrauchbarer Maßstab (nicht größer als null) zählt als keiner. */
export function setScale(m: PageMap, scale: MapScale | null): PageMap {
  const ok = scale !== null && Number.isFinite(scale.perPixel) && scale.perPixel > 0;
  return { ...m, scale: ok ? { perPixel: scale.perPixel, unit: scale.unit } : null };
}

/**
 * Gruppenmarke setzen (aufs Bild beschränkt, wenn es eins gibt) oder wegnehmen. Steht die Gruppe auf einem Pin
 * und landet die Marke woanders, steht sie danach auf keinem Pin mehr.
 */
export function setParty(m: PageMap, point: { x: number; y: number } | null): PageMap {
  if (point === null || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return m.party === null && m.partyPinId === null ? m : { ...m, party: null, partyPinId: null };
  const p = m.width > 0 && m.height > 0 ? clampToMap(m, point.x, point.y) : { x: point.x, y: point.y };
  const pin = m.partyPinId !== null ? m.pins.find((q) => q.id === m.partyPinId) : undefined;
  const partyPinId = pin && pin.x === p.x && pin.y === p.y ? pin.id : null;
  return m.party && m.party.x === p.x && m.party.y === p.y && partyPinId === m.partyPinId ? m : { ...m, party: p, partyPinId };
}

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

/**
 * Namen aller Pins einer Karte für Listen, unterscheidbar: tragen mehrere denselben Namen (etwa unbenannte „Pin“),
 * bekommen sie in der Reihenfolge der Karte eine Nummer („Pin 1“, „Pin 2“).
 */
export function pinNames(m: Pick<PageMap, 'pins'>, get: (id: string) => Page | undefined): Map<string, string> {
  const base = m.pins.map((p) => [p.id, pinView(p, get).name] as const);
  const count = new Map<string, number>();
  for (const [, n] of base) count.set(n, (count.get(n) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(
    base.map(([id, n]) => {
      if ((count.get(n) ?? 0) < 2) return [id, n];
      const i = (seen.get(n) ?? 0) + 1;
      seen.set(n, i);
      return [id, `${n} ${i}`];
    }),
  );
}

/** Name einer Form: der eigene, sonst der Titel der verknüpften Seite. */
export function shapeName(shape: MapShape, get: (id: string) => Page | undefined): string {
  const linked = shape.pageId ? get(shape.pageId) : undefined;
  return shape.name.trim() || (linked && linked.deletedAt === null ? linked.title.trim() : '');
}

/** Text einer Beschriftung: der eigene, sonst der Titel der verknüpften Seite. */
export function labelText(label: MapLabel, get: (id: string) => Page | undefined): string {
  const linked = label.pageId ? get(label.pageId) : undefined;
  return label.text.trim() || (linked && linked.deletedAt === null ? linked.title.trim() : '') || 'Beschriftung';
}

/** Seiten, auf die Objekte dieser Karte zeigen (für „Wird erwähnt in“ und Ähnliches). */
export function linkedPageIds(m: PageMap): string[] {
  return [...new Set([...m.pins, ...m.shapes, ...m.labels].map((p) => p.pageId).filter((x): x is string => x !== null))];
}

/** Liegt etwas auf der Karte (Bild oder Eingezeichnetes), das beim Löschen verloren ginge? */
export function isMapUsed(m: PageMap): boolean {
  return m.file !== null || m.plain || m.pins.length > 0 || m.shapes.length > 0 || m.labels.length > 0 || m.groups.length > 0;
}

/** Was auf der Karte eingezeichnet ist, als Aufzählung („3 Pins, 2 Flächen, 1 Weg“) – leer, wenn nichts. */
export function mapInventory(m: PageMap): string {
  const count = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  return [
    ...count(m.pins.length, 'Pin', 'Pins'),
    ...count(m.shapes.filter((s) => s.kind === 'region').length, 'Fläche', 'Flächen'),
    ...count(m.shapes.filter((s) => s.kind === 'path').length, 'Weg', 'Wege'),
    ...count(m.labels.length, 'Beschriftung', 'Beschriftungen'),
    ...count(m.links.length, 'Verbindung', 'Verbindungen'),
  ].join(', ');
}

/**
 * Verknüpfung mit der Seite lösen. Name und Symbol bleiben stehen, wie sie zuletzt zu sehen waren
 * (abgeglichene Pins behalten Titel und Symbol der Seite) – Platzhalter wie „Ohne Titel“ werden nie zum Namen.
 */
export function unlinkObjects(m: PageMap, ids: Ids, get: (id: string) => Page | undefined): PageMap {
  const set = idSet(ids);
  const title = (pageId: string | null): string => {
    const p = pageId ? get(pageId) : undefined;
    return p && p.deletedAt === null ? p.title.trim() : '';
  };
  const hit = (o: MapObject) => set.has(o.id) && o.pageId !== null;
  if (![...m.pins, ...m.shapes, ...m.labels].some(hit)) return m;
  return {
    ...m,
    pins: m.pins.map((p) => {
      if (!hit(p)) return p;
      const page = pinView(p, get).page;
      if (page && p.sync) return { ...p, pageId: null, sync: false, name: page.title.trim(), icon: page.icon };
      return { ...p, pageId: null, sync: false, name: p.name.trim() ? p.name : title(p.pageId) };
    }),
    shapes: m.shapes.map((s) => (hit(s) ? { ...s, pageId: null, name: s.name.trim() ? s.name : title(s.pageId) } : s)),
    labels: m.labels.map((l) => (hit(l) ? { ...l, pageId: null, text: l.text.trim() ? l.text : title(l.pageId) } : l)),
  };
}

// ---------------------------------------------------------------- Formen und Beschriftungen

export function newShape(input: { id: string; kind: 'path' | 'region'; points: [number, number][]; name?: string; pageId?: string | null; color?: string }): MapShape {
  return {
    id: input.id,
    kind: input.kind,
    points: input.points.map(([x, y]): [number, number] => [x, y]),
    name: input.name ?? '',
    pageId: input.pageId ?? null,
    color: input.color ?? DEFAULT_PIN_COLOR,
    width: 2,
    dashed: false,
    fill: 0.3,
    label: 'hover',
    zoom: FULL_ZOOM,
    groupId: null,
  };
}

export function newLabel(input: { id: string; x: number; y: number; text?: string; size?: LabelSize; pageId?: string | null; color?: string }): MapLabel {
  return {
    id: input.id,
    x: input.x,
    y: input.y,
    text: input.text ?? '',
    size: input.size ?? 'medium',
    color: input.color ?? DEFAULT_LABEL_COLOR,
    pageId: input.pageId ?? null,
    zoom: FULL_ZOOM,
    groupId: null,
  };
}

export const addShape = (m: PageMap, shape: MapShape): PageMap => ({ ...m, shapes: [...m.shapes, shape] });
export const changeShape = (m: PageMap, id: string, patch: Partial<MapShape>): PageMap => ({
  ...m,
  shapes: m.shapes.map((s) => (s.id === id ? { ...s, ...patch, id } : s)),
});
export const addLabel = (m: PageMap, label: MapLabel): PageMap => ({ ...m, labels: [...m.labels, label] });
export const changeLabel = (m: PageMap, id: string, patch: Partial<MapLabel>): PageMap => ({
  ...m,
  labels: m.labels.map((l) => (l.id === id ? { ...l, ...patch, id } : l)),
});

// ---------------------------------------------------------------- Objekte allgemein (Pins, Formen, Beschriftungen)

export function objectById(m: PageMap, id: string): MapObjectRef | null {
  const pin = m.pins.find((p) => p.id === id);
  if (pin) return { type: 'pin', object: pin };
  const shape = m.shapes.find((s) => s.id === id);
  if (shape) return { type: 'shape', object: shape };
  const label = m.labels.find((l) => l.id === id);
  return label ? { type: 'label', object: label } : null;
}

/** Alle Objekte der Karte in fester Reihenfolge: Pins, Formen, Beschriftungen. */
export function allObjects(m: PageMap): MapObjectRef[] {
  return [
    ...m.pins.map((object): MapObjectRef => ({ type: 'pin', object })),
    ...m.shapes.map((object): MapObjectRef => ({ type: 'shape', object })),
    ...m.labels.map((object): MapObjectRef => ({ type: 'label', object })),
  ];
}

type Ids = readonly string[] | ReadonlySet<string>;
const idSet = (ids: Ids): ReadonlySet<string> => (Array.isArray(ids) ? new Set(ids as readonly string[]) : (ids as ReadonlySet<string>));

/** Dieselbe Änderung auf alle gewählten Objekte; Unberührtes bleibt dasselbe Objekt. */
function mapObjects(
  m: PageMap,
  ids: Ids,
  f: { pin: (p: MapPin) => MapPin; shape: (s: MapShape) => MapShape; label: (l: MapLabel) => MapLabel },
): PageMap {
  const set = idSet(ids);
  if (set.size === 0) return m;
  return {
    ...m,
    pins: m.pins.map((p) => (set.has(p.id) ? f.pin(p) : p)),
    shapes: m.shapes.map((s) => (set.has(s.id) ? f.shape(s) : s)),
    labels: m.labels.map((l) => (set.has(l.id) ? f.label(l) : l)),
  };
}

/**
 * Objekte entfernen (auch gewählte Verbindungen); Verbindungen gelöschter Pins gehen mit, und die Gruppe steht dann
 * auf keinem Pin mehr.
 */
export function removeObjects(m: PageMap, ids: Ids): PageMap {
  const set = idSet(ids);
  if (set.size === 0) return m;
  return {
    ...m,
    pins: m.pins.filter((p) => !set.has(p.id)),
    shapes: m.shapes.filter((s) => !set.has(s.id)),
    labels: m.labels.filter((l) => !set.has(l.id)),
    links: m.links.filter((l) => !set.has(l.id) && !set.has(l.a) && !set.has(l.b)),
    partyPinId: m.partyPinId !== null && set.has(m.partyPinId) ? null : m.partyPinId,
  };
}

/** Verschiebung so kürzen, dass der Bereich [min, max] im Bild [0, size] bleibt (ohne Bild: frei). */
function clampDelta(d: number, min: number, max: number, size: number): number {
  if (size <= 0) return d;
  return Math.min(Math.max(d, Math.min(0, -min)), Math.max(0, size - max));
}

const movePoint = <T extends { x: number; y: number }>(m: PageMap, o: T, dx: number, dy: number): T => ({
  ...o,
  x: o.x + clampDelta(dx, o.x, o.x, m.width),
  y: o.y + clampDelta(dy, o.y, o.y, m.height),
});

function moveShape(m: PageMap, s: MapShape, dx: number, dy: number): MapShape {
  const xs = s.points.map((p) => p[0]);
  const ys = s.points.map((p) => p[1]);
  const ex = clampDelta(dx, Math.min(...xs), Math.max(...xs), m.width);
  const ey = clampDelta(dy, Math.min(...ys), Math.max(...ys), m.height);
  return { ...s, points: s.points.map(([x, y]): [number, number] => [x + ex, y + ey]) };
}

/**
 * Verschiebung, die für die gewählten Objekte gemeinsam gilt: einmal für die ganze Auswahl so gekürzt,
 * dass alles auf dem Bild bleibt – die Anordnung der Objekte zueinander bleibt dabei erhalten.
 */
export function moveDelta(m: PageMap, ids: Ids, dx: number, dy: number): { dx: number; dy: number } {
  const set = idSet(ids);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const o of [...m.pins, ...m.labels]) {
    if (!set.has(o.id)) continue;
    xs.push(o.x);
    ys.push(o.y);
  }
  for (const s of m.shapes) {
    if (!set.has(s.id)) continue;
    for (const [x, y] of s.points) {
      xs.push(x);
      ys.push(y);
    }
  }
  if (xs.length === 0) return { dx: 0, dy: 0 };
  // Knickpunkte von Verbindungen, deren beide Pins mitgehen, gehen ebenfalls mit – und bleiben auf dem Bild.
  for (const l of m.links) {
    if (!set.has(l.a) || !set.has(l.b)) continue;
    for (const [x, y] of l.points) {
      xs.push(x);
      ys.push(y);
    }
  }
  return {
    dx: clampDelta(dx, Math.min(...xs), Math.max(...xs), m.width),
    dy: clampDelta(dy, Math.min(...ys), Math.max(...ys), m.height),
  };
}

/** Objekte gemeinsam verschieben. Die Auswahl bleibt als Ganzes auf dem Bild und behält ihre Anordnung. */
export function moveObjects(m: PageMap, ids: Ids, dx: number, dy: number): PageMap {
  const d = moveDelta(m, ids, dx, dy);
  if (d.dx === 0 && d.dy === 0) return m;
  const moved = mapObjects(m, ids, {
    pin: (p) => ({ ...p, x: p.x + d.dx, y: p.y + d.dy }),
    shape: (s) => ({ ...s, points: s.points.map(([x, y]): [number, number] => [x + d.dx, y + d.dy]) }),
    label: (l) => ({ ...l, x: l.x + d.dx, y: l.y + d.dy }),
  });
  // Gehen beide Pins einer Verbindung mit, gehen ihre Knickpunkte mit; wandert nur einer, bleiben sie, wo sie sind.
  const set = idSet(ids);
  const withLinks = moved.links.some((l) => l.points.length > 0 && set.has(l.a) && set.has(l.b))
    ? {
        ...moved,
        links: moved.links.map((l) =>
          l.points.length > 0 && set.has(l.a) && set.has(l.b) ? { ...l, points: l.points.map(([x, y]): [number, number] => [x + d.dx, y + d.dy]) } : l),
      }
    : moved;
  // Steht die Gruppe auf einem verschobenen Pin, geht die Marke mit.
  const on = withLinks.partyPinId !== null && set.has(withLinks.partyPinId) ? withLinks.pins.find((p) => p.id === withLinks.partyPinId) : undefined;
  return on ? { ...withLinks, party: { x: on.x, y: on.y } } : withLinks;
}

/** Objekte verdoppeln (leicht versetzt). Liefert die Karte und die Kennungen der Kopien. */
export function duplicateObjects(m: PageMap, ids: Ids, makeId: () => string, offset = 16): { map: PageMap; ids: string[] } {
  const set = idSet(ids);
  const made: string[] = [];
  const id = () => {
    const n = makeId();
    made.push(n);
    return n;
  };
  const copyOf = new Map<string, string>();
  const pins = m.pins.filter((p) => set.has(p.id)).map((p) => {
    const n = id();
    copyOf.set(p.id, n);
    // Eingang bleibt einer – die Kopie ist keiner.
    return movePoint(m, { ...p, id: n, entrance: false }, offset, offset);
  });
  const shapes = m.shapes.filter((s) => set.has(s.id)).map((s) => moveShape(m, { ...s, id: id() }, offset, offset));
  const labels = m.labels.filter((l) => set.has(l.id)).map((l) => movePoint(m, { ...l, id: id() }, offset, offset));
  if (made.length === 0) return { map: m, ids: [] };
  // Verbindungen, deren beide Pins mitkopiert werden, kommen als Verbindung der Kopien mit – samt Knickpunkten,
  // um denselben Versatz verschoben.
  const bend = ([x, y]: [number, number]): [number, number] => {
    const p = m.width > 0 && m.height > 0 ? clampToMap(m, x + offset, y + offset) : { x: x + offset, y: y + offset };
    return [p.x, p.y];
  };
  const links = m.links.flatMap((l): MapLink[] => {
    const a = copyOf.get(l.a);
    const b = copyOf.get(l.b);
    return a !== undefined && b !== undefined ? [{ ...l, id: makeId(), a, b, points: l.points.map(bend) }] : [];
  });
  return { map: { ...m, pins: [...m.pins, ...pins], shapes: [...m.shapes, ...shapes], labels: [...m.labels, ...labels], links: [...m.links, ...links] }, ids: made };
}

export function setObjectsColor(m: PageMap, ids: Ids, color: string): PageMap {
  return mapObjects(m, ids, { pin: (p) => ({ ...p, color }), shape: (s) => ({ ...s, color }), label: (l) => ({ ...l, color }) });
}

/** Objekte einer Gruppe zuordnen (null oder unbekannte Gruppe = ohne Gruppe). */
export function setObjectsGroup(m: PageMap, ids: Ids, groupId: string | null): PageMap {
  const g = groupId !== null && m.groups.some((x) => x.id === groupId) ? groupId : null;
  return mapObjects(m, ids, { pin: (p) => ({ ...p, groupId: g }), shape: (s) => ({ ...s, groupId: g }), label: (l) => ({ ...l, groupId: g }) });
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Zoombereich in Ordnung bringen: innerhalb 0 bis 1, kleinerer Wert zuerst. */
export function normalizeZoom(zoom: readonly [number, number]): ZoomRange {
  const a = clamp01(zoom[0]);
  const b = clamp01(zoom[1]);
  return a <= b ? [a, b] : [b, a];
}

export function setObjectsZoom(m: PageMap, ids: Ids, zoom: readonly [number, number]): PageMap {
  const z = normalizeZoom(zoom);
  return mapObjects(m, ids, { pin: (p) => ({ ...p, zoom: z }), shape: (s) => ({ ...s, zoom: z }), label: (l) => ({ ...l, zoom: z }) });
}

// ---------------------------------------------------------------- Gruppen

export const addGroup = (m: PageMap, id: string, name: string): PageMap => ({ ...m, groups: [...m.groups, { id, name, hidden: false }] });
export const renameGroup = (m: PageMap, id: string, name: string): PageMap => ({
  ...m,
  groups: m.groups.map((g) => (g.id === id ? { ...g, name } : g)),
});

/** Gruppe auflösen: die Objekte bleiben, nur ohne Gruppe. */
export function removeGroup(m: PageMap, id: string): PageMap {
  const free = <T extends { groupId: string | null }>(o: T): T => (o.groupId === id ? { ...o, groupId: null } : o);
  return { ...m, groups: m.groups.filter((g) => g.id !== id), pins: m.pins.map(free), shapes: m.shapes.map(free), labels: m.labels.map(free) };
}

export const toggleGroupHidden = (m: PageMap, id: string): PageMap => ({
  ...m,
  groups: m.groups.map((g) => (g.id === id ? { ...g, hidden: !g.hidden } : g)),
});

/** Ist genau diese Gruppe allein zu sehen (alle anderen ausgeblendet)? */
export function isSoloGroup(m: PageMap, id: string): boolean {
  return m.groups.length > 1 && m.groups.every((g) => (g.id === id ? !g.hidden : g.hidden));
}

/** „Nur diese Gruppe“: blendet alle anderen Gruppen aus; ein zweites Mal zeigt wieder alle. */
export function soloGroup(m: PageMap, id: string): PageMap {
  if (!m.groups.some((g) => g.id === id)) return m;
  const solo = isSoloGroup(m, id);
  return { ...m, groups: m.groups.map((g) => ({ ...g, hidden: solo ? false : g.id !== id })) };
}

// ---------------------------------------------------------------- Sichtbarkeit

/** Zoomstufe als Anteil 0 bis 1 der Zoomspanne der Karte. */
export function zoomFraction(zoom: number, minZoom: number, maxZoom: number): number {
  return maxZoom > minZoom ? clamp01((zoom - minZoom) / (maxZoom - minZoom)) : 0;
}

/** Nächste Zoomstufe der Kartenansicht (16-fache Vergrößerung). */
export const MAX_MAP_ZOOM = 4;

/**
 * Zoomspanne einer Karte in Zoomstufen der Ansicht (Stufe 0 = ein Bildpixel je Bildschirmpixel):
 * „ganz weit weg“ ist, wenn die längere Bildseite 512 Bildschirmpixel misst, „ganz nah“ MAX_MAP_ZOOM.
 * Hängt nur vom Bild ab, nicht vom Fenster – so gilt eine Sichtbarkeit an jedem Bildschirm gleich.
 */
export function zoomSpan(m: Pick<PageMap, 'width' | 'height'>): [number, number] {
  const side = Math.max(m.width, m.height);
  const min = side > 0 ? Math.log2(512 / side) : 0;
  return [Math.min(min, MAX_MAP_ZOOM - 1), MAX_MAP_ZOOM];
}

/**
 * Ist das Objekt gerade zu sehen? Zählt die Gruppe (ausgeblendet) und den Zoombereich.
 * `ignoreZoom` für Listen und fürs Bearbeiten, wo nur die Gruppe zählen soll.
 */
export function isObjectVisible(
  m: Pick<PageMap, 'groups'>,
  obj: Pick<MapObject, 'zoom' | 'groupId'>,
  fraction: number,
  opts: { ignoreZoom?: boolean; ignoreGroups?: boolean } = {},
): boolean {
  if (!opts.ignoreGroups && obj.groupId !== null && m.groups.some((g) => g.id === obj.groupId && g.hidden)) return false;
  if (opts.ignoreZoom) return true;
  const eps = 1e-9;
  return fraction >= obj.zoom[0] - eps && fraction <= obj.zoom[1] + eps;
}

// ---------------------------------------------------------------- Geometrie

type Pt = readonly [number, number];

/** Länge eines Linienzugs in Bildpixeln. */
export function pathLength(points: readonly Pt[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Pt;
    const b = points[i] as Pt;
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return sum;
}

/** Fläche eines Vielecks in Quadratpixeln (Gaußsche Trapezformel). */
export function regionArea(points: readonly Pt[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Pt;
    const b = points[(i + 1) % points.length] as Pt;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

/** Umfang eines Vielecks in Bildpixeln (geschlossen). */
export function regionPerimeter(points: readonly Pt[]): number {
  if (points.length < 2) return 0;
  return pathLength([...points, points[0] as Pt]);
}

// ---------------------------------------------------------------- Einheiten

/** Längeneinheiten, mit denen gerechnet wird. Gespeichert bleibt die Einheit als freier Text. */
export type MapUnit = 'km' | 'mi' | 'm' | 'ft';
export const MAP_UNITS: readonly MapUnit[] = ['km', 'mi', 'm', 'ft'];
export const UNIT_LABELS: Record<MapUnit, string> = { km: 'km', mi: 'Meilen', m: 'm', ft: 'Fuß' };

/** Kilometer je Einheit (internationale Meile und internationaler Fuß). */
const KM_PER_UNIT: Record<MapUnit, number> = { km: 1, mi: 1.609344, m: 0.001, ft: 0.0003048 };

const UNIT_ALIASES: Record<string, MapUnit> = {
  km: 'km', kilometer: 'km', kilometers: 'km', kilometre: 'km', kilometres: 'km',
  mi: 'mi', mile: 'mi', miles: 'mi', meile: 'mi', meilen: 'mi',
  m: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm',
  ft: 'ft', foot: 'ft', feet: 'ft', fuß: 'ft', fuss: 'ft',
};

/** Bekannte Einheit aus gespeichertem Text – oder null, wenn der Text keine bekannte nennt. */
export function knownUnit(unit: string): MapUnit | null {
  return UNIT_ALIASES[unit.trim().toLowerCase().replace(/\.$/, '')] ?? null;
}

/** Einheit zum Rechnen: Unbekanntes zählt als Kilometer. */
export const parseUnit = (unit: string): MapUnit => knownUnit(unit) ?? 'km';

export function convertLength(value: number, from: MapUnit, to: MapUnit): number {
  return from === to ? value : (value * KM_PER_UNIT[from]) / KM_PER_UNIT[to];
}

/** Zahl mit Einheit, ohne umzurechnen: „12,4 km“, „1 Meile“, „3 Meilen“, „850 m“, „40 Fuß“. */
export function formatUnitValue(value: number, unit: MapUnit): string {
  const n = germanNumber(value);
  return `${n} ${unit === 'mi' && n === '1' ? 'Meile' : UNIT_LABELS[unit]}`;
}

/**
 * Länge gut lesbar: unter einem Kilometer in Metern („850 m“), ab 1000 m in Kilometern,
 * sehr kurze Meilen in Fuß, sehr viele Fuß in Meilen.
 */
export function formatLength(value: number, unit: MapUnit): string {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  const other: MapUnit | null =
    unit === 'km' && abs < 1 ? 'm' : unit === 'm' && abs >= 1000 ? 'km' : unit === 'mi' && abs < 0.2 ? 'ft' : unit === 'ft' && abs >= 5280 ? 'mi' : null;
  if (other === null) return formatUnitValue(value, unit);
  const v = convertLength(value, unit, other);
  // Was beim Runden die Grenze erreicht („1.000 m“) oder zu null wird, bleibt in der eigenen Einheit.
  if (other === 'm' && Math.round(Math.abs(v)) >= 1000) return formatUnitValue(value, unit);
  if (Math.abs(v) < 0.05) return formatUnitValue(0, unit);
  return formatUnitValue(v, other);
}

/** Deutsche Schreibweise; kleine Werte bekommen so viele Nachkommastellen, dass zwei Ziffern Aussage bleiben. */
export function germanNumber(v: number): string {
  const abs = Math.abs(v);
  const digits = abs >= 100 ? 0 : abs >= 1 || abs === 0 ? 1 : Math.min(6, Math.ceil(-Math.log10(abs)) + 1);
  const fixed = v.toFixed(digits);
  // Auf null Gerundetes trägt kein Vorzeichen („-0“).
  const [int = '0', rawFrac = ''] = (Number(fixed) === 0 ? fixed.replace('-', '') : fixed).split('.');
  const frac = rawFrac.replace(/0+$/, '');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return frac ? `${grouped},${frac}` : grouped;
}

/**
 * Maß in Welteinheiten als Text: Länge aus Pixeln („12,4 km“, „850 m“, „3 Meilen“), Fläche aus Quadratpixeln („3,1 km²“).
 * Eine eigene, unbekannte Einheit bleibt stehen, wie sie eingegeben wurde.
 * Ohne Maßstab gibt es nichts zu sagen (null).
 */
export function formatMeasure(pixels: number, scale: MapScale | null, kind: 'length' | 'area'): string | null {
  if (!scale || !(scale.perPixel > 0) || !Number.isFinite(pixels)) return null;
  const value = kind === 'area' ? pixels * scale.perPixel * scale.perPixel : pixels * scale.perPixel;
  const unit = scale.unit.trim();
  const known = knownUnit(unit);
  if (kind === 'length' && known) return formatLength(value, known);
  return `${germanNumber(value)}${unit ? ` ${unit}${kind === 'area' ? '²' : ''}` : ''}`;
}

/** Rechteck aus zwei beliebigen Ecken (in Bildpixeln). */
export interface MapRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function pointInRect(x: number, y: number, r: MapRect): boolean {
  return x >= Math.min(r.x1, r.x2) && x <= Math.max(r.x1, r.x2) && y >= Math.min(r.y1, r.y2) && y <= Math.max(r.y1, r.y2);
}

/** Objekte im Auswahlrahmen: Pins und Beschriftungen nach ihrem Punkt, Formen, sobald ein Eckpunkt darin liegt. */
export function objectsInRect(m: PageMap, r: MapRect): string[] {
  return [
    ...m.pins.filter((p) => pointInRect(p.x, p.y, r)).map((p) => p.id),
    ...m.shapes.filter((s) => s.points.some(([x, y]) => pointInRect(x, y, r))).map((s) => s.id),
    ...m.labels.filter((l) => pointInRect(l.x, l.y, r)).map((l) => l.id),
  ];
}

export interface SnapResult {
  x: number;
  y: number;
  /** Woran der Punkt eingerastet ist – oder gar nicht. */
  snapped: 'vertex' | 'edge' | null;
  shapeId: string | null;
}

/**
 * Einrasten an anderen Formen: zuerst am nächsten Eckpunkt, sonst am nächsten Punkt einer Kante,
 * sonst bleibt der Punkt, wie er ist. `tolerance` in Bildpixeln.
 */
export function snapPoint(m: Pick<PageMap, 'shapes'>, x: number, y: number, tolerance: number, excludeShapeId?: string | null): SnapResult {
  const shapes = m.shapes.filter((s) => s.id !== excludeShapeId);
  let best: SnapResult = { x, y, snapped: null, shapeId: null };
  let bestD = tolerance;
  for (const s of shapes) {
    for (const [px, py] of s.points) {
      const d = Math.hypot(px - x, py - y);
      if (d <= bestD) {
        bestD = d;
        best = { x: px, y: py, snapped: 'vertex', shapeId: s.id };
      }
    }
  }
  if (best.snapped) return best;
  for (const s of shapes) {
    const n = s.points.length;
    const edges = s.kind === 'region' && n > 2 ? n : n - 1;
    for (let i = 0; i < edges; i++) {
      const a = s.points[i] as Pt;
      const b = s.points[(i + 1) % n] as Pt;
      const vx = b[0] - a[0];
      const vy = b[1] - a[1];
      const len2 = vx * vx + vy * vy;
      if (len2 === 0) continue;
      const t = Math.min(1, Math.max(0, ((x - a[0]) * vx + (y - a[1]) * vy) / len2));
      const qx = a[0] + t * vx;
      const qy = a[1] + t * vy;
      const d = Math.hypot(qx - x, qy - y);
      if (d <= bestD) {
        bestD = d;
        best = { x: qx, y: qy, snapped: 'edge', shapeId: s.id };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- Rückgängig

/** Kleiner Verlauf für Rückgängig und Wiederholen: frühere Stände und wieder herstellbare. */
export interface History<T> {
  past: T[];
  future: T[];
}

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

/** Den Stand vor einer Änderung merken. Wiederholbares verfällt, Ältestes fällt bei `limit` heraus. */
export function pushHistory<T>(h: History<T>, value: T, limit = 100): History<T> {
  const past = [...h.past, value];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, future: [] };
}

export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  if (h.past.length === 0) return null;
  const value = h.past[h.past.length - 1] as T;
  return { history: { past: h.past.slice(0, -1), future: [...h.future, current] }, value };
}

export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  if (h.future.length === 0) return null;
  const value = h.future[h.future.length - 1] as T;
  return { history: { past: [...h.past, current], future: h.future.slice(0, -1) }, value };
}

// ---------------------------------------------------------------- Lesen

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);

const LABEL_VIS = ['always', 'hover', 'never'] as const;

function reviveZoom(v: unknown): ZoomRange {
  return Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number' && Number.isFinite(v[0]) && Number.isFinite(v[1])
    ? normalizeZoom([v[0], v[1]])
    : FULL_ZOOM;
}

function reviveParty(v: unknown): { x: number; y: number } | null {
  if (typeof v !== 'object' || v === null) return null;
  const q = v as Record<string, unknown>;
  return typeof q['x'] === 'number' && typeof q['y'] === 'number' && Number.isFinite(q['x']) && Number.isFinite(q['y'])
    ? { x: q['x'], y: q['y'] }
    : null;
}

export function reviveMap(raw: unknown): PageMap {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const groups = Array.isArray(r['groups'])
    ? r['groups'].flatMap((g): MapGroup[] => {
        if (typeof g !== 'object' || g === null) return [];
        const q = g as Record<string, unknown>;
        return typeof q['id'] === 'string' ? [{ id: q['id'], name: str(q['name']), hidden: q['hidden'] === true }] : [];
      })
    : [];
  const groupIds = new Set(groups.map((g) => g.id));
  const group = (v: unknown): string | null => (typeof v === 'string' && groupIds.has(v) ? v : null);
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
          zoom: reviveZoom(q['zoom']),
          groupId: group(q['groupId']),
          entrance: q['entrance'] === true,
          kind: PIN_KINDS.find((k) => k === q['kind']) ?? null,
        }];
      })
    : [];
  // Höchstens ein Eingang: der erste gilt.
  const firstEntrance = pins.findIndex((p) => p.entrance);
  if (firstEntrance >= 0) pins.forEach((p, i) => {
    if (p.entrance && i !== firstEntrance) pins[i] = { ...p, entrance: false };
  });
  const pinIds = new Set(pins.map((p) => p.id));
  const links: MapLink[] = [];
  if (Array.isArray(r['links'])) {
    for (const l of r['links'] as unknown[]) {
      if (typeof l !== 'object' || l === null) continue;
      const q = l as Record<string, unknown>;
      const a = q['a'];
      const b = q['b'];
      if (typeof q['id'] !== 'string' || typeof a !== 'string' || typeof b !== 'string' || a === b || !pinIds.has(a) || !pinIds.has(b)) continue;
      if (links.some((x) => x.id === q['id'] || sameLink(x, a, b))) continue;
      // Knickpunkte nachsichtig: Unbrauchbares fällt weg, ohne Liste ist die Verbindung gerade.
      const points = Array.isArray(q['points'])
        ? (q['points'] as unknown[]).flatMap((pt): [number, number][] =>
            Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number' && Number.isFinite(pt[0]) && Number.isFinite(pt[1]) ? [[pt[0], pt[1]]] : [])
        : [];
      const link: MapLink = { id: q['id'], a, b, note: str(q['note']), points };
      // Linie und feste Dauer nur, wenn brauchbar – sonst fehlen sie (wie bei älteren Karten).
      if (typeof q['lineId'] === 'string' && q['lineId'] !== '') link.lineId = q['lineId'];
      if (typeof q['minutes'] === 'number' && Number.isFinite(q['minutes']) && q['minutes'] >= 0) link.minutes = Math.round(q['minutes']);
      links.push(link);
    }
  }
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
          label: oneOf(q['label'], LABEL_VIS, 'hover'),
          zoom: reviveZoom(q['zoom']),
          groupId: group(q['groupId']),
        }];
      })
    : [];
  const labels = Array.isArray(r['labels'])
    ? r['labels'].flatMap((p): MapLabel[] => {
        if (typeof p !== 'object' || p === null) return [];
        const q = p as Record<string, unknown>;
        if (typeof q['id'] !== 'string') return [];
        return [{
          id: q['id'],
          x: num(q['x']),
          y: num(q['y']),
          text: str(q['text']),
          size: oneOf(q['size'], ['small', 'medium', 'large'] as const, 'medium'),
          color: str(q['color'], DEFAULT_LABEL_COLOR),
          pageId: typeof q['pageId'] === 'string' ? q['pageId'] : null,
          zoom: reviveZoom(q['zoom']),
          groupId: group(q['groupId']),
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
    labels,
    groups,
    scale,
    sourceId: typeof r['sourceId'] === 'string' ? r['sourceId'] : null,
    sourceRev: num(r['sourceRev']),
    party: reviveParty(r['party']),
    partyPinId: typeof r['partyPinId'] === 'string' && pinIds.has(r['partyPinId']) && reviveParty(r['party']) !== null ? r['partyPinId'] : null,
    links,
    plain: r['plain'] === true,
    hiddenKinds: Array.isArray(r['hiddenKinds']) ? PIN_KINDS.filter((k) => (r['hiddenKinds'] as unknown[]).includes(k)) : [],
  };
}

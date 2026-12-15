/**
 * Rechtsklick-Menüs der Karte: welche Einträge in welcher Reihenfolge und unter welcher Überschrift stehen.
 * Was nicht passt, steht nicht da (statt ausgegraut) – so bleiben die Menüs kurz. Die Oberfläche (MapView) macht aus
 * den Kennungen nur Beschriftung, Symbol und Handlung.
 *
 * Dazu die kleinen Rechnungen hinter einzelnen Einträgen: Länge/Fläche einer Form als Zeile, „In Verbindung
 * umwandeln“ für einen Weg zwischen zwei Pins und wohin eine neue Seite aus der Karte kommt.
 * Reine Rechnung.
 */
import { addLink, changeLabel, changePin, changeShape, findLink, formatMeasure, pathLength, regionArea, removeObjects, reshapeLink, type MapScale, type MapShape, type PageMap, type PinKind } from './map';
import { isBlankPage } from './pages';
import { sectionOf } from './tree';
import type { Page, Section } from './types';

export type MapMenuItem =
  // Freie Karte
  | 'newPageHere' | 'pinPageHere' | 'labelHere' | 'pinPlace' | 'pinPerson' | 'pinEvent' | 'pinThing'
  | 'routeFrom' | 'routeTo' | 'routeBack' | 'measureHere' | 'partyHere' | 'passTime' | 'paste' | 'fitAll'
  // Objekte: Seite
  | 'openMap' | 'openText' | 'openPage' | 'openBeside' | 'mapOnTable' | 'newPageFrom' | 'linkPage' | 'unlink'
  // Pins: Art (bei einem Pin als zweites Menü „Art: …“, bei mehreren gleich hier)
  | 'kind' | 'kindAuto' | 'kindPlace' | 'kindPerson' | 'kindEvent' | 'kindThing'
  // Pins: Geschichte
  | 'sceneHere' | 'stageHere' | 'scenesHere' | 'whoIsHere'
  // Bearbeiten
  | 'rename' | 'icon' | 'group' | 'color'
  // Pins: Reisen (Pointcrawl)
  | 'connect' | 'travelHere' | 'routeOut' | 'partyToPin' | 'entrance'
  // Formen
  | 'measureInfo' | 'dashed' | 'editPoints' | 'toLink'
  // Gebiete: das Menü der freien Karte an dieser Stelle (Neue Seite hier, Pin hier, Einfügen …)
  | 'placeHere'
  // Am Spieltisch: „Bearbeiten …“ öffnet die Einträge zum Ändern als zweites Menü (`objectEditMenu`)
  | 'editMenu'
  // Immer
  | 'copy' | 'duplicate' | 'delete';

/** Abschnitt eines Menüs: mit Überschrift oder nur durch eine feine Linie getrennt. */
export interface MapMenuSection {
  heading: string | null;
  items: MapMenuItem[];
}

const KIND_ITEMS: readonly MapMenuItem[] = ['kindAuto', 'kindPlace', 'kindPerson', 'kindEvent', 'kindThing'];
export const KIND_OF_ITEM: Partial<Record<MapMenuItem, PinKind | null>> = { kindAuto: null, kindPlace: 'place', kindPerson: 'person', kindEvent: 'event', kindThing: 'thing' };
export const PIN_ITEM_KIND: Partial<Record<MapMenuItem, PinKind>> = { pinPlace: 'place', pinPerson: 'person', pinEvent: 'event', pinThing: 'thing' };

const clean = (sections: MapMenuSection[]): MapMenuSection[] => sections.filter((s) => s.items.length > 0);
const when = (ok: boolean, ...items: MapMenuItem[]): MapMenuItem[] => (ok ? items : []);

// ---------------------------------------------------------------- Freie Karte

export interface EmptyMenuContext {
  atTable: boolean;
  /** Liegen kopierte Kartenobjekte bereit? */
  canPaste: boolean;
  /** Gibt es einen Start für „Route hierher“ (gesetzter Start oder die Gruppenmarke)? */
  canRouteTo: boolean;
  /** Hat die gezeigte Route einen Punkt, den „Letzten Punkt zurücknehmen“ nehmen kann? (fehlt: nein) */
  canRouteBack?: boolean;
}

/** Rechtsklick auf die freie Karte. Am Spieltisch kommt das Reisen zuerst. */
export function emptyMapMenu(c: EmptyMenuContext): MapMenuSection[] {
  const create: MapMenuSection = { heading: null, items: ['newPageHere', 'pinPageHere', 'labelHere'] };
  const pins: MapMenuSection = { heading: 'Pin hier', items: ['pinPlace', 'pinPerson', 'pinEvent', 'pinThing'] };
  const travel: MapMenuSection = {
    heading: 'Reisen',
    items: ['routeFrom', ...when(c.canRouteTo, 'routeTo'), ...when(c.canRouteBack === true, 'routeBack'), 'measureHere', 'partyHere', ...when(c.atTable, 'passTime')],
  };
  const rest: MapMenuSection = { heading: null, items: [...when(c.canPaste, 'paste'), 'fitAll'] };
  return clean(c.atTable ? [travel, create, pins, rest] : [create, pins, travel, rest]);
}

// ---------------------------------------------------------------- Objekte

export type MenuObjectType = 'pin' | 'path' | 'region' | 'label';

export interface SingleObjectContext {
  type: MenuObjectType;
  /** Mit einer Seite verknüpft (die es gibt)? */
  hasPage: boolean;
  /** Pin: ist er (nach seiner Art) ein Ort, und hat dessen Seite eine Karte? */
  placeWithMap: boolean;
  /** Pin: führt ein Weg hierher (Verbindungen oder Route von der Gruppe)? */
  canTravelHere: boolean;
  /** Pin: steht die Gruppe nicht schon hier? */
  canStandHere: boolean;
  /** Pin: ist er ein Punkt der gezeigten Route? (fehlt: nein) */
  inRoute?: boolean;
  /** Pin: lässt sich eine Szene hier anlegen (die Karte gehört zu einer Seite)? */
  canStage: boolean;
  /** Pin: wie viele Seiten der Geschichte hier spielen (fehlt: keine). */
  scenesHere?: number;
  /** Weg: liegen seine beiden Enden auf zwei verschiedenen Pins? */
  pathToLink: boolean;
}

export interface ObjectMenuContext {
  atTable: boolean;
  pins: number;
  shapes: number;
  labels: number;
  /** Ist eines der Objekte mit einer Seite verknüpft? */
  anyLinked: boolean;
  /** Angaben für genau ein Objekt – sonst null. */
  single: SingleObjectContext | null;
}

/** Einträge zum Öffnen einer verknüpften Seite (oder zum Verknüpfen). */
function openItems(c: ObjectMenuContext, s: SingleObjectContext): MapMenuItem[] {
  if (!s.hasPage) return ['newPageFrom', 'linkPage'];
  const isPin = s.type === 'pin';
  let open: MapMenuItem[];
  const beside = c.atTable;
  if (isPin && s.placeWithMap) open = beside ? ['openMap', 'openBeside', 'mapOnTable'] : ['openMap', 'openText'];
  else open = beside ? ['openBeside'] : ['openPage'];
  return [...open, 'unlink'];
}

const endItems: MapMenuItem[] = ['copy', 'duplicate', 'delete'];

/** Rechtsklick auf ein oder mehrere Objekte. */
export function objectMenu(c: ObjectMenuContext): MapMenuSection[] {
  const total = c.pins + c.shapes + c.labels;
  const s = total === 1 ? c.single : null;
  if (!s) {
    // Mehrere: nur, was für viele zugleich Sinn ergibt.
    return clean([
      { heading: 'Art', items: c.pins > 0 ? [...KIND_ITEMS] : [] },
      { heading: null, items: [...when(c.anyLinked, 'unlink'), 'color', 'group'] },
      { heading: null, items: [...endItems] },
    ]);
  }
  if (s.type === 'pin') {
    // Am Spieltisch: Ansehen, Reisen und Geschichte zuerst; alles zum Ändern liegt hinter „Bearbeiten …“.
    if (c.atTable) {
      return clean([
        { heading: null, items: openItems(c, s) },
        { heading: 'Reisen', items: [...when(s.canTravelHere, 'travelHere'), ...when(s.inRoute === true, 'routeOut'), ...when(s.canStandHere, 'partyToPin'), 'passTime'] },
        { heading: 'Geschichte', items: [...when((s.scenesHere ?? 0) > 0, 'scenesHere'), ...when(s.canStage, 'sceneHere', 'stageHere'), ...when(s.hasPage, 'whoIsHere')] },
        { heading: null, items: ['editMenu'] },
      ]);
    }
    return clean([
      { heading: null, items: openItems(c, s) },
      { heading: 'Geschichte', items: [...when((s.scenesHere ?? 0) > 0, 'scenesHere'), ...when(s.canStage, 'sceneHere', 'stageHere'), ...when(s.hasPage, 'whoIsHere')] },
      // Die Art steht als „Art: …“ mit zweitem Menü – so bleibt das Menü eines Pins auch auf 900 Pixel Höhe ganz zu sehen.
      { heading: null, items: ['kind', 'rename', 'icon', 'group'] },
      { heading: 'Reisen', items: ['connect', ...when(s.canTravelHere, 'travelHere'), ...when(s.inRoute === true, 'routeOut'), ...when(s.canStandHere, 'partyToPin'), 'entrance', ...when(c.atTable, 'passTime')] },
      { heading: null, items: ['color', ...endItems] },
    ]);
  }
  if (s.type === 'label') {
    return clean([
      { heading: null, items: openItems(c, s) },
      { heading: null, items: ['rename', 'group', 'color'] },
      { heading: null, items: [...endItems] },
    ]);
  }
  return clean([
    { heading: null, items: openItems(c, s) },
    // Ein Gebiet deckt Karte zu: in ihm soll trotzdem an Ort und Stelle Neues entstehen können.
    { heading: null, items: when(s.type === 'region', 'placeHere') },
    { heading: null, items: ['measureInfo', 'dashed', 'editPoints', ...when(s.type === 'path' && s.pathToLink, 'toLink')] },
    { heading: null, items: ['rename', 'group', 'color'] },
    { heading: null, items: [...endItems] },
  ]);
}

/** „Bearbeiten …“ eines Pins am Spieltisch: was dort nicht vorn steht (Art, Name, Symbol, Verbinden, Farbe, Löschen …). */
export function objectEditMenu(c: ObjectMenuContext): MapMenuSection[] {
  const s = c.pins + c.shapes + c.labels === 1 ? c.single : null;
  if (!s || s.type !== 'pin') return [];
  return clean([
    { heading: null, items: ['kind', 'rename', 'icon', 'group', 'color'] },
    { heading: null, items: ['connect', 'entrance'] },
    { heading: null, items: [...endItems] },
  ]);
}

// ---------------------------------------------------------------- Rechnungen hinter Einträgen

/** „Länge: 12,4 km“ / „Fläche: 3,1 km²“ – ohne Maßstab der Hinweis darauf. */
export function shapeMeasureText(shape: Pick<MapShape, 'kind' | 'points'>, scale: MapScale | null): string {
  if (shape.kind === 'region') {
    const text = formatMeasure(regionArea(shape.points), scale, 'area');
    return `Fläche: ${text ?? 'noch ohne Maßstab'}`;
  }
  const text = formatMeasure(pathLength(shape.points), scale, 'length');
  return `Länge: ${text ?? 'noch ohne Maßstab'}`;
}

/** Der Pin, der einem Punkt am nächsten liegt – höchstens `tolerance` (Bildpixel) entfernt. */
function pinNear(m: Pick<PageMap, 'pins'>, x: number, y: number, tolerance: number): string | null {
  let best: string | null = null;
  let bestD = tolerance;
  for (const p of m.pins) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

/** Liegen die beiden Enden des Wegs auf zwei verschiedenen Pins (je höchstens `tolerance` Bildpixel entfernt)? */
export function pathLinkEnds(m: Pick<PageMap, 'pins' | 'shapes'>, pathId: string, tolerance: number): { a: string; b: string } | null {
  const shape = m.shapes.find((s) => s.id === pathId);
  if (!shape || shape.kind !== 'path' || shape.points.length < 2) return null;
  const first = shape.points[0] as [number, number];
  const last = shape.points[shape.points.length - 1] as [number, number];
  const a = pinNear(m, first[0], first[1], tolerance);
  const b = pinNear(m, last[0], last[1], tolerance);
  return a !== null && b !== null && a !== b ? { a, b } : null;
}

/**
 * Weg in eine Verbindung umwandeln: die inneren Punkte werden Knickpunkte, der Weg verschwindet – ein Schritt.
 * Sind die beiden Pins schon verbunden, folgt die vorhandene Verbindung dem Weg. null, wenn der Weg nicht passt.
 */
export function pathToLink(m: PageMap, pathId: string, tolerance: number, linkId: string): PageMap | null {
  const ends = pathLinkEnds(m, pathId, tolerance);
  const shape = m.shapes.find((s) => s.id === pathId);
  if (!ends || !shape) return null;
  const inner = shape.points.slice(1, -1);
  const linked = findLink(m, ends.a, ends.b)
    ? reshapeLink(m, ends.a, ends.b, inner)
    : addLink(m, { id: linkId, a: ends.a, b: ends.b, points: inner, note: shape.name.trim() });
  return removeObjects(linked, [pathId]);
}

/**
 * Darf „Zurücknehmen“ eine eben aus der Karte angelegte Seite wieder wegnehmen? Nur, solange sie ganz leer ist:
 * kein Text, keine Karte, keine Unterseiten (der Titel zählt nicht). Sonst bleibt die Seite – und mit ihr, was auf der
 * Karte zu ihr gehört.
 */
export function canTakeBackPage(page: Page, hasChildren: boolean): boolean {
  return !hasChildren && isBlankPage(page) && page.tabs.every((t) => t.map === undefined && t.timeline === undefined);
}

/**
 * „Neue Seite daraus“ zurücknehmen: nur die Verknüpfung (beim Pin auch der Abgleich) wie davor – und nur, solange das
 * Objekt noch mit der neuen Seite verknüpft ist. Alles, was seither am Objekt geändert wurde, bleibt.
 */
export function undoLinkTo(m: PageMap, id: string, createdId: string, before: { pageId: string | null; sync: boolean }): PageMap {
  if (m.pins.some((p) => p.id === id && p.pageId === createdId)) return changePin(m, id, { pageId: before.pageId, sync: before.sync });
  if (m.shapes.some((s) => s.id === id && s.pageId === createdId)) return changeShape(m, id, { pageId: before.pageId });
  if (m.labels.some((l) => l.id === id && l.pageId === createdId)) return changeLabel(m, id, { pageId: before.pageId });
  return m;
}

/**
 * Nimmt ein Rechtsklick beim Messen oder bei der Route den letzten Schritt zurück – oder kommt das Menü? Fertige
 * Messungen zählen nicht. Eine Route lässt sich immer um weitere Punkte verlängern und zählt, sobald ein Punkt gesetzt
 * ist – nur nicht ein Start, der allein auf der Gruppenmarke liegt (so steht es nach jeder Reise).
 * Nie eingeschränkt: ein Pin (`onPin`) hat bei der Route immer sein Menü (dort nimmt „Aus der Route nehmen“ ihn
 * heraus); am Spieltisch (`atTable`, die Route ist dort voreingestellt) kommt das Menü der Karte, sobald die Route ein
 * Ziel hat – zurück geht es dann mit der Rücktaste oder „Letzten Punkt zurücknehmen“ im Menü.
 */
export function travelBuilding(
  tool: 'measure' | 'route',
  measure: { points: readonly unknown[]; done: boolean },
  ends: { start: { party: boolean } | null; end: unknown },
  at: { onPin?: boolean; atTable?: boolean } = {},
): boolean {
  if (tool === 'measure') return measure.points.length > 0 && !measure.done;
  if (ends.start === null || at.onPin === true) return false;
  if (ends.end !== null) return at.atTable !== true;
  return !ends.start.party;
}

/** Hat die Route einen Punkt, den man zurücknehmen kann? (nicht den Start allein auf der Gruppenmarke) */
export function routeCanStepBack(ends: { start: { party: boolean } | null; end: unknown }): boolean {
  return ends.start !== null && (ends.end !== null || !ends.start.party);
}

/**
 * Wohin eine neue Seite aus der Karte kommt: unter die Seite der Karte, wenn diese in der Welt oder einem eigenen
 * Bereich (Gruppe, Bestiarium …) liegt – sonst (Geschichte, Vorlagen) oben in die Welt.
 */
export function newPageSpot(mapPage: Pick<Page, 'id' | 'isTemplate' | 'story' | 'area'> | null): { parentId: string | null; section: Section } {
  const section = mapPage ? sectionOf(mapPage) : 'world';
  if (mapPage && section !== 'story' && section !== 'templates') return { parentId: mapPage.id, section };
  return { parentId: null, section: 'world' };
}

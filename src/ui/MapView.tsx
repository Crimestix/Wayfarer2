/**
 * Karte eines Kartenreiters (wie in LegendKeeper): Bild zum Ziehen und Zoomen, darauf Pins, Flächen,
 * Wege und Beschriftungen.
 * - Klick wählt ein Objekt (Vorschau rechts), Doppelklick öffnet seine Seite – ein Ort öffnet gleich auf seiner Karte
 *   (ohne Karte gibt es die Wahl, eine anzulegen); Umschalt-Klick und Umschalt-Doppelklick öffnen den Text.
 * - Jeder Pin zeigt die Form seiner Art (Ort, Person, Ereignis, Sache, siehe domain/pinKind); am Spieltisch sind
 *   Ereignisse grau, die gerade nicht dran sind (domain/pinLook).
 * - Umschalt-Ziehen zieht einen Rahmen und wählt alles darin.
 * - Gewählte Pins und Beschriftungen lassen sich ziehen (mehrere gemeinsam); eine einzeln gewählte
 *   Form zeigt ihre Eckpunkte zum Ziehen.
 * - Seiten aus dem Baum lassen sich auf die Karte ziehen.
 * - Rechtsklick öffnet ein Menü – auf der freien Karte (neue Seite, Pin, Beschriftung, Route, Messen, Gruppe,
 *   Einfügen) und an Objekten (Öffnen, Art, Szene, Wer ist hier, Umbenennen, Gruppe, Reisen, Farbe, Kopieren …).
 *   Welche Einträge wo stehen, regelt `domain/mapMenu`; beim Messen und bei der Route nimmt der Rechtsklick zurück,
 *   solange etwas zurückzunehmen ist.
 * - Strg+C / Strg+V kopieren gewählte Objekte und fügen sie an der Maus ein – auch auf einer anderen Karte.
 * Jede Änderung läuft über `commit` (sofort gespeichert, rückgängig machbar); was dabei eine Seite anlegt, bietet
 * dazu „Zurücknehmen“ in einer Meldung an.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowUpRight, CalendarDays, ClipboardCopy, ClipboardPaste, Compass, Copy, DoorOpen, FilePlus, FileText, Flag, Hourglass, ImagePlus, Layers, LayoutGrid, Link2, Link2Off, List, Lock,
  Ellipsis, Map as MapIcon, MapPin as MapPinIcon, Maximize, MousePointer2, Package, PanelRight, Pencil, Pentagon, Replace, Ruler, Shapes, Spline, Square, Trash, Type, UserRound, Users, Waypoints,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pickImageFile } from '../editor/commands';
import { countClick, type ClickMemo } from '../domain/clicks';
import { flushEditors } from '../editor/flush';
import {
  addGroup, addLabel, addLink, addMapTab, changeLabel, changeLink, changePin, setObjectsGroup, addPlainMapTab, addShape, allObjects, changeShape, clampToMap, DEFAULT_PIN_COLOR, duplicateObjects, findLink, reshapeLink,hasCanvas, insertLinkPoint, isObjectVisible, labelText,
  linkedPageIds, linkLine, makePlain, removeLinkPoint, setLinkPoint, MAX_MAP_ZOOM, moveDelta, moveObjects, newLabel, newPin, newShape, objectById, objectsInRect, PIN_COLORS, pinView, removeLink, removeObjects,
  formatMeasure, replaceImage, setEntrance, setObjectsColor, setParty, setPartyAtPin, shapeName, snapPoint, unlinkObjects, updateMap, zoomFraction, zoomSpan,
  type MapLabel, type MapObject, type MapObjectRef, type MapPin, type PageMap, type PinKind,
} from '../domain/map';
import { displayTitle, makeId, nextTabName } from '../domain/pages';
import { copyObjects, copyUnlinked, pasteObjects, showGroupsOf } from '../domain/mapClip';
import { canTakeBackPage, emptyMapMenu, KIND_OF_ITEM, newPageSpot, objectEditMenu, objectMenu, pathLinkEnds, pathToLink, PIN_ITEM_KIND, routeCanStepBack, shapeMeasureText, travelBuilding, undoLinkTo, type MapMenuItem, type MapMenuSection, type ObjectMenuContext } from '../domain/mapMenu';
import { presentAt } from '../domain/presence';
import { KIND_ICONS, kindName, playStateLabel, storyIcon } from '../domain/story';
import { pinNameWithScenes, scenesForPin } from '../domain/scenes';
import { mapRef } from '../domain/table';
import { addPinShown, autoPinKind, kindIndex, PIN_KIND_LABELS, pinKind, pinOpen, placeMapTab, setPinsKind, showKindsOf } from '../domain/pinKind';
import { pinLooks, type PinLook } from '../domain/pinLook';
import { crawlStart, linkText, pathLine, pinPath } from '../domain/pointcrawl';
import { legLines, measureLine, route as findRoute, scaleBar, type Route } from '../domain/travel';
import { appendPoint, chainPoints, insertPoint, insertSpots, movePoint, NO_ENDS, popPoint, removePinPoint, removePoint, routeFromHere, routeHasPin, routeToHere } from '../domain/routeChain';
import type { Page, PinRef } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { PAGE_DRAG_TYPE } from './Home';
import { PageIcon } from './icons';
import { Menu, type MenuEntry } from './Menu';
import { IconPicker } from './IconPicker';
import { groupName } from './MapList';
import { mapClipboard } from './mapClipboard';
import { NamePrompt, PagePrompt } from './MapPrompts';
import { StagePrompt } from './StagePicker';
import { createSceneAt, stageAt } from './whereOps';
import { DurationDialog, passTime, timePassEntries } from './PlayBar';
import { openOnTable } from './tableOps';
import { currentTravelMode, routeToPin, type MapTool, type MapTravelState, type RouteEnd } from './MapTravel';
import { partyElsewhere, placePartyHere, transitFromTo, transitToPin } from './MapTransit';
import { addLine, lineById, lineLabel } from '../domain/transit';
import type { MapCommit } from './useMapHistory';

type Tool = MapTool;
/** Werkzeuge zum Zeichnen (am Spieltisch hinter „…“). */
const DRAW_TOOLS: readonly Tool[] = ['pin', 'label', 'region', 'path', 'link'];
type XY = [number, number];

interface Props {
  map: PageMap;
  /** Gewählte Objekte (Pins, Formen, Beschriftungen) – nur Kennungen, die es auf der Karte gibt. */
  selection: string[];
  onSelect: (ids: string[]) => void;
  /**
   * Doppelklick / Umschalt-Klick auf ein verknüpftes Objekt. `tabId`: gleich diesen Reiter zeigen (ein Ort auf seiner
   * Karte), `null` = ausdrücklich den Text; weggelassen = wie bisher.
   */
  onOpen: (pageId: string, opts?: { tabId?: string | null }) => void;
  /** Einzige Stelle, über die die Karte geändert wird. */
  commit: MapCommit;
  onUndo: () => void;
  onRedo: () => void;
  /** Meldet die Zoomstufe als Anteil 0 bis 1 (siehe `zoomSpan`), sobald sie sich ändert. */
  onZoomFraction?: (fraction: number) => void;
  /** Ist die Liste der Kartenobjekte (links) offen? Der Knopf dafür sitzt in der Werkzeugleiste. */
  listOpen?: boolean;
  onToggleList?: () => void;
  /** Zu diesem Objekt fliegen; `n` zählt hoch, damit dieselbe Bitte erneut gilt. */
  focusRequest?: MapFocusRequest | null;
  /** Werkzeug, gemessene Strecke, Route und Reise – geteilt mit der rechten Fläche (siehe `useMapTravel`). */
  travel: MapTravelState;
  /**
   * Gelten Tasten ohne Fokus (Esc, Entf, Strg+Z …) dieser Karte? Am Spieltisch können mehrere Karten
   * offen sein – dort hört nur die der aktiven Fläche.
   */
  keysActive?: boolean;
  /** Was oben auf der Karte liegt (die Leiste fürs Reisen über Verbindungen). */
  topBar?: ReactNode;
  /** Seite und Kartenreiter dieser Karte – für „Szene hier anlegen“ und neue Seiten aus der Karte. */
  pageId?: string;
  tabId?: string;
}

/** Was nach einem Rechtsklick noch aufgehen kann: ein zweites Menü (Farbe, Gruppe, Zeit …) oder eine kleine Eingabe. */
type Popup =
  | { kind: 'menu'; at: Point; entries: MenuEntry[] }
  | { kind: 'name'; at: Point; title: string; placeholder: string; initial?: string; allowEmpty?: boolean; onSubmit: (text: string) => void }
  | { kind: 'page'; at: Point; title: string; onPick: (page: Page) => void }
  | { kind: 'stage'; at: Point; title: string; pin: PinRef; onPick: (page: Page) => void }
  | { kind: 'icon'; at: Point; current: string; onPick: (icon: string) => void }
  | { kind: 'duration' };

export interface MapFocusRequest {
  id: string;
  n: number;
}

/** Kartenbild wählen und speichern – mit seiner Größe; null, wenn nichts gewählt wurde. */
async function loadMapImage(app: { saveImageFile(f: File): Promise<string>; imageUrl(file: string): string }): Promise<{ file: string; width: number; height: number } | null> {
  const f = await pickImageFile();
  if (!f) return null;
  const file = await app.saveImageFile(f);
  const size = await imageSize(app.imageUrl(file));
  return { file, width: size.width, height: size.height };
}

/** Bildgröße eines gespeicherten Bildes lesen. */
function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Das Bild lässt sich nicht lesen.'));
    img.src = url;
  });
}

/** Übernommene Karten können (in der Vorschau) noch eine Netzadresse tragen. */
const isUrl = (file: string) => /^https?:\/\//i.test(file);

const toLatLng = (x: number, y: number): L.LatLngTuple => [-y, x];

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** Größe des Symbols im Pin je Art – die kleineren Formen tragen ein kleineres Symbol. */
const GLYPH_SIZE: Record<PinKind, number> = { place: 14, person: 13, event: 11, thing: 11 };
const NO_LOOK: PinLook = { kind: 'thing', muted: false, hidden: false, scene: false, scenes: 0 };

function pinHtml(pin: MapPin, icon: string, active: boolean, look: PinLook): string {
  const glyph = renderToStaticMarkup(<PageIcon name={icon} size={GLYPH_SIZE[look.kind]} strokeWidth={2.2} />);
  return `<div class="map-pin kind-${look.kind}${active ? ' active' : ''}${look.muted ? ' is-muted' : ''}${look.hidden ? ' is-kind-hidden' : ''}${pin.entrance ? ' is-entrance' : ''}" style="--pin:${esc(pin.color)}"><span class="map-pin-body">${glyph}</span>${look.scene ? '<span class="map-pin-scene"></span>' : ''}</div>`;
}

/** Verbindungen (Pointcrawl): ruhig, gestrichelt, gedämpft – Gold bleibt Auswahl und Route. */
const LINK_COLOR = '#9b978f';
/** Eigene Ebene der Verbindungen: über Flächen und Wegen, unter Pins und Griffen. */
const LINK_PANE = 'map-links';
/** Strecke, Route und Zeichen-Vorschau liegen über den Verbindungen (die Route folgt ihnen ja genau). */
const TOP_PANE = 'map-top';

function labelHtml(label: MapLabel, text: string, active: boolean): string {
  return `<span class="map-label size-${label.size}${active ? ' active' : ''}" style="--label:${esc(label.color)}">${esc(text)}</span>`;
}

const PARTY_HTML = `<div class="map-party">${renderToStaticMarkup(<Flag size={15} strokeWidth={2.2} />)}</div>`;
const readoutHtml = (text: string) => `<span class="map-readout">${esc(text)}</span>`;

/** Farben der gemessenen Strecke: hell mit dunklem Rand – Gold bleibt der Route und der Auswahl. */
const MEASURE_COLOR = '#f1eee7';
const CASING_COLOR = '#141416';
/** Breite, in die die Maßstabsleiste höchstens passt (Bildschirmpixel). */
const SCALE_BAR_MAX = 140;

const COLOR_NAMES = ['Gold', 'Rot', 'Grün', 'Blau', 'Violett', 'Hell', 'Dunkel'];

/** Abstände in Bildschirmpixeln. */
const SNAP_PX = 10;
/** So nah müssen die Enden eines Wegs an zwei Pins liegen, damit er sich in eine Verbindung umwandeln lässt. */
const PATH_TO_LINK_PX = 14;
const CLOSE_PX = 10;
const SAME_POINT_PX = 3;
const BOX_START_PX = 4;
/** Ab so vielen Eckpunkten gibt es keine Einfüge-Griffe mehr (sonst wird es zäh). */
const MIDPOINT_LIMIT = 300;

/**
 * Am Mac ist Strg-Klick ein Rechtsklick (kein Klick) – dort rastet die Befehlstaste (⌘) ein,
 * und ein Strg-Klick nimmt nichts zurück.
 */
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent);
const SNAP_KEY = IS_MAC ? '⌘' : 'Strg';
const snapHeld = (e: MouseEvent | undefined): boolean => e !== undefined && (IS_MAC ? e.metaKey : e.ctrlKey);
/** Der Rechtsklick, den ein Mac aus Strg-Klick macht. */
const isCtrlClickMenu = (e: MouseEvent | undefined): boolean => IS_MAC && e !== undefined && e.ctrlKey && e.button === 0;

const HINTS: Partial<Record<Tool, string>> = {
  region: `Klick: Punkt · Rechtsklick oder Rücktaste: zurück · erster Punkt oder Enter: schließen · ${SNAP_KEY}: einrasten · Esc: abbrechen`,
  path: `Klick: Punkt · Rechtsklick oder Rücktaste: zurück · Doppelklick oder Enter: fertig · ${SNAP_KEY}: einrasten · Esc: abbrechen`,
  link: `Klick auf einen Pin, dann auf den nächsten: beide sind verbunden – Klicks dazwischen setzen Knickpunkte wie bei einem Weg · Rechtsklick oder Rücktaste: Punkt zurück · ${SNAP_KEY}: einrasten · Esc: neu ansetzen`,
  measure: `Klick: Punkt · Rechtsklick oder Rücktaste: zurück · Doppelklick oder Enter: fertig · ${SNAP_KEY}: einrasten · Esc: leeren`,
  route: 'Klick: der Start, dann jeder weitere Punkt bis zum Ziel – auch auf einen Pin oder die Gruppe · Rechtsklick: zurück · Esc: leeren',
};

/** Felder, in denen Tasten Text schreiben – dort gehören alle Tasten dem Feld. */
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file']);
function keyTarget(t: HTMLElement | null): 'text' | 'control' | 'select' | null {
  if (!t) return null;
  if (t.tagName === 'TEXTAREA' || t.isContentEditable) return 'text';
  if (t.tagName === 'SELECT') return 'select';
  if (t instanceof HTMLInputElement) return NON_TEXT_INPUTS.has(t.type) ? 'control' : 'text';
  return null;
}

type Line = L.Polyline | L.Polygon;

type Registered =
  | { kind: 'point'; marker: L.Marker; x: number; y: number }
  | { kind: 'shape'; lines: Line[]; points: XY[] };

/** Alles, was Leaflet-Ereignisse aufrufen – bei jedem Zeichnen neu gesetzt, damit nichts veraltet. */
interface Actions {
  mapClick(e: MouseEvent): void;
  mapDblClick(): void;
  mapContext(e: MouseEvent): void;
  mapLeave(): void;
  mapMove(e: MouseEvent): void;
  zoomed(): void;
  boxDown(e: MouseEvent): void;
  key(e: KeyboardEvent): void;
  objectClick(id: string, e: MouseEvent): boolean;
  objectDblClick(id: string, e: MouseEvent): boolean;
  objectContext(id: string, e: MouseEvent): boolean;
  previewMove(exceptId: string, dx: number, dy: number): void;
  /** Verschiebung, wie sie für die ganze Auswahl gilt (alles bleibt auf dem Bild). */
  moveDelta(dx: number, dy: number): XY;
  commitMove(dx: number, dy: number): void;
  vertexPoint(shapeId: string, x: number, y: number, snap: boolean): XY;
  setVertex(shapeId: string, index: number, at: XY): void;
  removeVertex(shapeId: string, index: number, e?: MouseEvent): void;
  insertVertex(shapeId: string, index: number, at: XY): void;
  /** Klick und Rechtsklick auf eine Verbindung; Knickpunkte einer gewählten Verbindung ändern. */
  linkClick(id: string, e: MouseEvent): boolean;
  linkContext(id: string, e: MouseEvent): boolean;
  setLinkPoint(linkId: string, index: number, at: XY): void;
  removeLinkPoint(linkId: string, index: number, e?: MouseEvent): void;
  insertLinkPoint(linkId: string, index: number, at: XY): void;
  partyClick(e: MouseEvent): boolean;
  partyContext(e: MouseEvent): boolean;
  moveParty(x: number, y: number): void;
}

export function MapView({ map, selection, onSelect, onOpen, commit, onUndo, onRedo, onZoomFraction, listOpen = false, onToggleList, focusRequest = null, travel, keysActive = true, topBar, pageId, tabId }: Props) {
  const app = useApp();
  const ws = useWorkspace();
  const stage = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement>(null);
  const boxEl = useRef<HTMLDivElement>(null);
  const lmap = useRef<L.Map | null>(null);
  /** Kartenbild – oder bei einer schlichten Karte die ruhige Fläche. */
  const overlay = useRef<L.ImageOverlay | L.Rectangle | null>(null);
  const linkLayer = useRef<L.LayerGroup | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const handleLayer = useRef<L.LayerGroup | null>(null);
  const draftLayer = useRef<L.LayerGroup | null>(null);
  const travelLayer = useRef<L.LayerGroup | null>(null);
  /** Griffe der Route (Punkte ziehen, Punkte einfügen) – eigene Ebene, damit die Vorschau unter der Maus sie nicht neu baut. */
  const routeHandleLayer = useRef<L.LayerGroup | null>(null);
  const partyLayer = useRef<L.LayerGroup | null>(null);
  const registry = useRef(new Map<string, Registered>());
  /** Form, die gerade gezeichnet wird, und die Stelle der Maus (beides in Bildpixeln). */
  const draft = useRef<XY[]>([]);
  const cursor = useRef<{ at: XY; snapped: boolean } | null>(null);
  /** Zoomstufe als Anteil 0 bis 1. */
  const fraction = useRef(0);
  /** Doppelklick, der schon beim zweiten Klick erledigt wurde – das Doppelklick-Ereignis danach zählt nicht noch einmal. */
  const dblHandled = useRef<{ id: string; at: number } | null>(null);
  const lastClick = useRef<ClickMemo | null>(null);
  /** Was der letzte Klick auf einen Pin mit der Route gemacht hat (für den Doppelklick am Tisch). */
  const routeClick = useRef<{ id: string; added: boolean } | null>(null);
  /** Nach einem Auswahlrahmen folgt noch ein Klick – der soll die Auswahl nicht wieder aufheben. */
  const swallowClick = useRef(false);
  const tool = travel.tool;
  const setTool = travel.setTool;
  /** Zoomstufe der Karte (Leaflet) – für die Maßstabsleiste. */
  const [zoomLevel, setZoomLevel] = useState<number | null>(null);
  const [partyMenu, setPartyMenu] = useState<Point | null>(null);
  /** Rechtsklick auf die freie Karte: Menü mit dem Ort des Klicks (Bildpixel). */
  const [placeMenu, setPlaceMenu] = useState<{ at: Point; x: number; y: number } | null>(null);
  /** Die Vorschau der Route unter der Maus wird höchstens einmal je Bild gezeichnet. */
  const travelFrame = useRef(false);
  const [locked, setLocked] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Rechtsklick auf ein Objekt; `spot` = Stelle auf dem Bild (für „Hier anlegen …“ in einem Gebiet). */
  const [menu, setMenu] = useState<{ at: Point; id: string; spot: XY } | null>(null);
  /** Rechtsklick auf eine Verbindung. */
  const [linkMenu, setLinkMenu] = useState<{ at: Point; id: string } | null>(null);
  /** Doppelklick auf einen Ort ohne Karte: Wahl, eine anzulegen oder die Seite zu öffnen. */
  const [offer, setOffer] = useState<{ at: Point; pageId: string } | null>(null);
  /** Werkzeug „Verbinden“: der Pin, von dem die nächste Verbindung ausgeht. */
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  /** Kurze Rückmeldung beim Verbinden (etwa: schon verbunden) – ersetzt den Hinweis, bis weiter geklickt wird. */
  const [linkNote, setLinkNote] = useState<string | null>(null);
  /** Zweites Menü oder kleine Eingabe nach einem Rechtsklick. */
  const [popup, setPopup] = useState<Popup | null>(null);
  /** Letzte Stelle der Maus auf dem Bild – dorthin fügt Strg+V ein; null, solange die Maus nicht über der Karte ist. */
  const mouseAt = useRef<XY | null>(null);
  /** Hat die Karte eine Fläche (Bild oder schlichte Karte)? */
  const canvas = hasCanvas(map);
  /** Welche Objekte die Zoomstufe beim letzten Zeichnen ausgeblendet hat – ändert sich das, wird neu gezeichnet. */
  const drawnHidden = useRef('');
  const [redraw, setRedraw] = useState(0);
  /** Während ein Pin, eine Beschriftung oder ein Eckpunkt gezogen wird, wird nicht neu gezeichnet. */
  const dragging = useRef(false);
  const redrawPending = useRef(false);
  /** Zuletzt erledigte Flug-Bitte – eine alte gilt beim Wiederkommen auf den Reiter nicht erneut. */
  const handledFocus = useRef(focusRequest?.n ?? 0);

  const getPage = (id: string) => ws.get(id);
  const linkedPage = (id: string): Page | null => {
    const pid = objectById(map, id)?.object.pageId;
    const p = pid ? ws.get(pid) : undefined;
    return p && p.deletedAt === null ? p : null;
  };

  /** Art und Aussehen jedes Pins (Form der Art; am Tisch gedämpfte Ereignisse; ausgeblendete Arten). */
  const looks = pinLooks(map, ws.all(), ws.events, ws.world, { atTable: travel.atTable, place: pageId !== undefined && tabId !== undefined ? { mapPageId: pageId, mapTabId: tabId } : undefined });
  const lookOf = (id: string): PinLook => looks.get(id) ?? NO_LOOK;
  const looksKey = [...looks].map(([id, l]) => `${id}:${l.kind}:${l.muted ? 1 : 0}:${l.hidden ? 1 : 0}:${l.scene ? 1 : 0}`).join(',');
  /**
   * Pin zu sehen? Ausgeblendete Arten zählen wie ausgeblendete Gruppen – ein gewählter Pin bleibt aber immer
   * sichtbar (blass), damit nie ein unsichtbarer Pin gewählt ist und unbemerkt gelöscht oder verdoppelt wird.
   */
  const pinShown = (pin: MapPin, selected: boolean) => (selected || !lookOf(pin.id).hidden) && isShown(pin, selected);

  const chooseImage = async () => {
    setBusy(true);
    setError(null);
    try {
      const img = await loadMapImage(app);
      if (!img) return;
      // Alles Eingezeichnete zieht anteilig mit; Strg+Z holt das alte Bild samt Stellen zurück.
      const { scaleKept } = replaceImage(map, img);
      commit((m) => replaceImage(m, img).map);
      app.notify({
        text: scaleKept
          ? 'Kartenbild ersetzt – alles Eingezeichnete ist mitgezogen.'
          : 'Kartenbild ersetzt – alles ist mitgezogen. Das Seitenverhältnis ist anders, den Maßstab bitte neu eichen (Messen).',
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /** Einen Pin öffnen, wie es seine Art will (Ort: auf seiner Karte; Umschalt: der Text). */
  const openPin = (id: string, shift: boolean, at: Point): boolean => {
    const pin = map.pins.find((p) => p.id === id);
    const what = pin ? pinOpen(pin, kindIndex(ws.all(), ws.events), shift) : null;
    if (!what) {
      // Kein Pin (Form, Beschriftung): die verknüpfte Seite wie bisher.
      const linked = pin ? null : linkedPage(id);
      if (!linked) return false;
      if (shift) onOpen(linked.id, { tabId: null });
      else onOpen(linked.id);
      return true;
    }
    if (what.do === 'map') onOpen(what.pageId, { tabId: what.tabId });
    else if (what.do === 'text') onOpen(what.pageId, { tabId: null });
    else if (what.do === 'page') onOpen(what.pageId);
    else setOffer({ at, pageId: what.pageId });
    return true;
  };

  /** Ort ohne Karte: einen Kartenreiter anlegen (schlicht oder mit Bild) und die Seite darauf öffnen. */
  const addPlaceMap = async (pageId: string, withImage: boolean) => {
    flushEditors();
    const tabId = makeId();
    if (!withImage) {
      ws.update(pageId, (p) => addPlainMapTab(p, tabId, nextTabName(p, 'Karte')), { immediate: true });
      onOpen(pageId, { tabId });
      return;
    }
    setError(null);
    try {
      const img = await loadMapImage(app);
      if (!img) return;
      ws.update(pageId, (p) => updateMap(addMapTab(p, tabId, nextTabName(p, 'Karte')), tabId, (m) => ({ ...m, file: img.file, width: img.width, height: img.height })), { immediate: true });
      onOpen(pageId, { tabId });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const bounds = (): L.LatLngBoundsExpression => [[-map.height, 0], [0, map.width]];
  const fit = () => lmap.current?.fitBounds(bounds(), { animate: false, padding: [24, 24] });

  /** Bildschirmpixel je Bildpixel bei der jetzigen Zoomstufe. */
  const pixelScale = () => Math.pow(2, lmap.current?.getZoom() ?? 0);
  const screenDistance = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]) * pixelScale();
  const toImage = (e: MouseEvent): XY => {
    const m = lmap.current;
    if (!m) return [0, 0];
    const ll = m.mouseEventToLatLng(e);
    return [ll.lng, -ll.lat];
  };
  /** Stelle der Maus auf dem Bild; mit Strg rastet sie an anderen Formen ein. */
  const pointAt = (x: number, y: number, snap: boolean, excludeShapeId?: string): { at: XY; snapped: boolean } => {
    const c = clampToMap(map, x, y);
    if (!snap) return { at: [c.x, c.y], snapped: false };
    // Nur an dem, was zu sehen ist (nicht an ausgeblendeten Gruppen oder außerhalb des Zoombereichs).
    const visible = { shapes: map.shapes.filter((sh) => isShown(sh, selection.includes(sh.id))) };
    const s = snapPoint(visible, c.x, c.y, SNAP_PX / pixelScale(), excludeShapeId);
    return { at: [s.x, s.y], snapped: s.snapped !== null };
  };

  const hiddenByZoom = (f: number) =>
    allObjects(map)
      .filter((o) => !isObjectVisible(map, o.object, f, { ignoreGroups: true }))
      .map((o) => o.object.id)
      .join(',');
  /** Gewähltes bleibt beim Bearbeiten sichtbar, auch außerhalb seines Zoombereichs. */
  const isShown = (o: MapObject, selected: boolean) => isObjectVisible(map, o, fraction.current, { ignoreZoom: selected });

  // ---------------------------------------------------------------- Zeichnen einer Form

  const drawing = tool === 'region' || tool === 'path';
  /** Werkzeuge, bei denen ein Rechtsklick kein eigenes Tun hat – dort öffnet er das Menü. */
  const menuTool = tool === 'select' || tool === 'pin' || tool === 'label';

  const drawDraft = () => {
    const g = draftLayer.current;
    if (!g) return;
    g.clearLayers();
    if (tool === 'link') {
      // Vom Pin über die Knickpunkte bis zur Maus – wie beim Zeichnen eines Wegs.
      const from = linkFrom !== null ? map.pins.find((p) => p.id === linkFrom) : undefined;
      if (!from) return;
      const c = cursor.current;
      const bends = draft.current.map(([x, y]) => toLatLng(x, y));
      const pts = [toLatLng(from.x, from.y), ...bends, ...(c ? [toLatLng(c.at[0], c.at[1])] : [])];
      if (pts.length > 1) g.addLayer(L.polyline(pts, { pane: TOP_PANE, color: LINK_COLOR, weight: 2, dashArray: '5 7', interactive: false }));
      bends.forEach((p) => g.addLayer(L.circleMarker(p, { pane: TOP_PANE, radius: 3.5, color: '#141416', weight: 1, fillColor: LINK_COLOR, fillOpacity: 1, interactive: false })));
      if (c?.snapped) g.addLayer(L.circleMarker(toLatLng(c.at[0], c.at[1]), { pane: TOP_PANE, radius: 8, color: LINK_COLOR, weight: 2, fill: false, interactive: false }));
      return;
    }
    if (!drawing) return;
    const d = draft.current;
    const c = cursor.current;
    const style: L.PolylineOptions = { pane: TOP_PANE, color: DEFAULT_PIN_COLOR, weight: 2, interactive: false };
    const pts = d.map(([x, y]) => toLatLng(x, y));
    const first = pts[0];
    if (first && c) {
      const here = toLatLng(c.at[0], c.at[1]);
      g.addLayer(L.polyline([...pts, here], style));
      if (tool === 'region' && pts.length >= 2) g.addLayer(L.polyline([here, first], { ...style, dashArray: '4 6', opacity: 0.6 }));
    } else if (pts.length > 1) g.addLayer(L.polyline(pts, style));
    pts.forEach((p, i) => {
      g.addLayer(L.circleMarker(p, { pane: TOP_PANE, radius: i === 0 && tool === 'region' ? 6 : 3.5, color: '#141416', weight: 1, fillColor: DEFAULT_PIN_COLOR, fillOpacity: 1, interactive: false }));
    });
    if (c?.snapped) g.addLayer(L.circleMarker(toLatLng(c.at[0], c.at[1]), { pane: TOP_PANE, radius: 8, color: DEFAULT_PIN_COLOR, weight: 2, fill: false, interactive: false }));
  };

  const discardDraft = () => {
    draft.current = [];
    drawDraft();
  };

  /** Der Weg (keine Fläche), dessen Linie unter der Maus liegt – auch wenn eine Verbindung darüber den Klick bekommt. */
  const pathUnder = (e: MouseEvent): string | null => {
    const hits = new Set(document.elementsFromPoint(e.clientX, e.clientY));
    for (const shape of map.shapes) {
      if (shape.kind === 'region') continue;
      const entry = registry.current.get(shape.id);
      if (entry?.kind !== 'shape') continue;
      if (entry.lines.some((line) => { const el = line.getElement(); return el !== undefined && hits.has(el); })) return shape.id;
    }
    return null;
  };

  /** Beim Verbinden: den letzten Knickpunkt zurücknehmen – ohne Knickpunkte neu ansetzen. */
  const stepBackLink = () => {
    setLinkNote(null);
    if (draft.current.length > 0) {
      draft.current.pop();
      drawDraft();
    } else setLinkFrom(null);
  };

  const finishDraft = () => {
    if (!drawing) return;
    const kind = tool === 'region' ? 'region' : 'path';
    const points = draft.current;
    if (points.length < (kind === 'region' ? 3 : 2)) return;
    const shape = newShape({ id: makeId(), kind, points });
    draft.current = [];
    drawDraft();
    commit((m) => addShape(m, shape));
    onSelect([shape.id]);
    if (!locked) setTool('select');
  };

  // ---------------------------------------------------------------- Messen und Route

  const { measure, ends } = travel;
  /** Wird gerade ein Punkt der Route gezogen? */
  const routeDrag = useRef(false);

  const drawTravel = () => {
    const g = travelLayer.current;
    // Während ein Punkt der Route gezogen wird, bleibt die Linie stehen.
    if (!g || routeDrag.current) return;
    g.clearLayers();
    const c = cursor.current;
    const cased = (pts: XY[], color: string, extra: L.PolylineOptions = {}) => {
      const lls = pts.map(([x, y]) => toLatLng(x, y));
      g.addLayer(L.polyline(lls, { pane: TOP_PANE, color: CASING_COLOR, weight: 6, opacity: 0.55, interactive: false, ...(extra.dashArray ? { dashArray: extra.dashArray } : {}) }));
      g.addLayer(L.polyline(lls, { pane: TOP_PANE, color, weight: 3, interactive: false, ...extra }));
    };
    const dot = (p: XY, fill: string, line: string, radius = 4) =>
      g.addLayer(L.circleMarker(toLatLng(p[0], p[1]), { pane: TOP_PANE, radius, color: line, weight: 2, fillColor: fill, fillOpacity: 1, interactive: false }));
    const readout = (p: XY, text: string) =>
      g.addLayer(L.marker(toLatLng(p[0], p[1]), { icon: L.divIcon({ className: 'map-readout-wrap', html: readoutHtml(text), iconSize: [0, 0], iconAnchor: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: 3000 }));

    if (tool === 'measure' && measure.points.length > 0) {
      const pts: XY[] = !measure.done && c ? [...measure.points, c.at] : measure.points;
      if (pts.length > 1) cased(pts, MEASURE_COLOR);
      measure.points.forEach((p) => dot(p, MEASURE_COLOR, CASING_COLOR, 3.5));
      if (!measure.done && c?.snapped) g.addLayer(L.circleMarker(toLatLng(c.at[0], c.at[1]), { pane: TOP_PANE, radius: 8, color: MEASURE_COLOR, weight: 2, fill: false, interactive: false }));
      const m = measureLine(pts, map.scale);
      const last = pts[pts.length - 1];
      if (last && m.pixels > 0) readout(last, m.text ?? 'noch ohne Maßstab – Länge rechts eintragen');
    }

    if (tool === 'route' && travel.crawl) {
      // Über die Verbindungen (Pointcrawl): von Pin zu Pin entlang ihrer Knickpunkte, statt über die Wege.
      const pts: XY[] = pathLine(map, travel.crawl);
      if (pts.length > 1) cased(pts, DEFAULT_PIN_COLOR, { className: 'map-route', dashArray: '8 6' });
      const last = pts[pts.length - 1];
      const text = formatMeasure(travel.crawl.pixels, map.scale, 'length');
      if (last && text !== null) readout(last, text);
      const first = pts[0];
      if (first) dot(first, CASING_COLOR, DEFAULT_PIN_COLOR, 6);
      // Zwischenpunkte: kleine Marken an den Pins, über die die Route führen soll.
      for (const j of travel.crawl.joints.slice(1, -1)) {
        const pin = map.pins.find((p) => p.id === travel.crawl?.pinIds[j]);
        if (pin) dot([pin.x, pin.y], DEFAULT_PIN_COLOR, CASING_COLOR, 4);
      }
      if (last) dot(last, DEFAULT_PIN_COLOR, CASING_COLOR, 6);
    } else if (tool === 'route') {
      const points = travel.points;
      const start = points[0];
      const last = points[points.length - 1];
      const shown: Route | null = travel.route;
      let ahead: Route | null = null;
      // Vorschau vom letzten Punkt zur Maus – so sieht man, wohin der nächste Klick die Route verlängert. Auf einer Karte
      // mit Verbindungen nicht von einem Pin aus: gereist wird dort über die Verbindungen.
      const crawlFrom = last !== undefined && map.links.length > 0 && (last.pinId !== null || (last.party && map.partyPinId !== null));
      if (last && c && travel.network && !crawlFrom) {
        ahead = findRoute(map, last, { x: c.at[0], y: c.at[1] }, { network: travel.network, visible: travel.visible });
      }
      const drawRoute = (r: Route, preview: boolean) => {
        for (const leg of legLines(r)) {
          if (leg.points.length < 2) continue;
          cased(leg.points, DEFAULT_PIN_COLOR, { className: 'map-route', ...(leg.kind === 'offroad' ? { dashArray: '3 9' } : {}), ...(preview ? { opacity: 0.6 } : {}) });
        }
      };
      if (shown && shown.length > 0) drawRoute(shown, false);
      if (ahead && ahead.length > 0) drawRoute(ahead, true);
      // Länge bis zur Maus (mit Vorschau) oder bis zum Ziel.
      const total = (shown?.length ?? 0) + (ahead?.length ?? 0);
      const tip = ahead && ahead.length > 0 ? ahead.points[ahead.points.length - 1] : shown?.points[shown.points.length - 1];
      const text = total > 0 ? formatMeasure(total, map.scale, 'length') : null;
      if (tip && text !== null) readout(tip, text);
      if (start) dot([start.x, start.y], CASING_COLOR, DEFAULT_PIN_COLOR, 6);
      points.slice(1, -1).forEach((p) => dot([p.x, p.y], DEFAULT_PIN_COLOR, CASING_COLOR, 4));
      if (last && points.length > 1) dot([last.x, last.y], DEFAULT_PIN_COLOR, CASING_COLOR, 6);
    }
  };
  const drawTravelNow = useRef(drawTravel);
  drawTravelNow.current = drawTravel;

  const addMeasurePoint = (at: XY) => {
    if (measure.done) {
      travel.setMeasure({ points: [at], done: false });
      return;
    }
    const last = measure.points[measure.points.length - 1];
    // Der zweite Klick eines Doppelklicks setzt keinen zweiten Punkt auf dieselbe Stelle.
    if (last && screenDistance(last, at) < SAME_POINT_PX) return;
    travel.setMeasure({ points: [...measure.points, at], done: false });
  };
  const popMeasurePoint = () => {
    if (measure.points.length > 0) travel.setMeasure({ points: measure.points.slice(0, -1), done: false });
  };
  const finishMeasure = () => {
    if (measure.points.length >= 2 && !measure.done) travel.setMeasure({ points: measure.points, done: true });
  };

  /** Erst der Start, dann hängt jeder Klick einen Punkt an – der letzte ist das Ziel. true: ein Punkt kam dazu. */
  const addRouteEnd = (point: RouteEnd): boolean => {
    // Am Tisch, auf einer Karte mit Verbindungen: steht die Gruppe auf einem Pin (oder gibt es einen Eingang), ist der
    // erste Klick auf einen anderen Pin gleich das Ziel – die Reise beginnt bei der Gruppe.
    if (travel.atTable && !ends.start && !ends.end && point.pinId !== null) {
      const from = crawlStart(map);
      if (from !== null && from !== point.pinId) {
        const pin = map.pins.find((p) => p.id === from);
        const start: RouteEnd | null = map.party && map.partyPinId === from ? { x: map.party.x, y: map.party.y, pinId: null, party: true } : pin ? { x: pin.x, y: pin.y, pinId: pin.id, party: false } : null;
        if (start) {
          travel.setEnds(appendPoint({ start, end: null }, point));
          return true;
        }
      }
    }
    // Derselbe Punkt wie der letzte zählt nicht noch einmal (`appendPoint` gibt dann die Route unverändert zurück).
    const next = appendPoint(ends, point);
    if (next === ends) return false;
    travel.setEnds(next);
    return true;
  };
  const popRouteEnd = () => {
    if (ends.start) travel.setEnds(popPoint(ends));
  };

  // ---------------------------------------------------------------- Änderungen an gewählten Objekten

  const removeSelected = (ids: string[]) => {
    if (ids.length === 0) return;
    onSelect([]);
    commit((m) => removeObjects(m, ids));
  };

  const duplicate = (ids: string[]) => {
    if (ids.length === 0) return;
    let made: string[] = [];
    commit((m) => {
      // Versatz in Bildschirmpixeln, damit die Kopie bei jeder Zoomstufe erkennbar daneben liegt.
      const r = duplicateObjects(m, ids, makeId, 16 / pixelScale());
      made = r.ids;
      return r.map;
    });
    if (made.length > 0) onSelect(made);
  };

  /** Verknüpfung lösen; Name und Symbol bleiben stehen, wie sie zuletzt zu sehen waren. */
  const unlink = (ids: string[]) => commit((m) => unlinkObjects(m, ids, getPage));

  const shapePoints = (m: PageMap, id: string): XY[] | null => m.shapes.find((s) => s.id === id)?.points ?? null;

  // ---------------------------------------------------------------- Rechtsklick: Kopieren, Einfügen, Anlegen

  const kinds = () => kindIndex(ws.all(), ws.events);

  /** Gewähltes in die Ablage (für alle Karten). */
  const copy = (ids: string[]) => {
    const clip = copyObjects(map, ids);
    const unlinked = copyUnlinked(map, ids, getPage);
    if (clip && unlinked) mapClipboard.set(ws, clip, unlinked);
  };

  /** Mitte der Ansicht in Bildpixeln – dorthin fügt Strg+V ein, wenn die Maus nicht über der Karte ist. */
  const viewCenter = (): XY => {
    const c = lmap.current?.getCenter();
    const p = c ? clampToMap(map, c.lng, -c.lat) : { x: map.width / 2, y: map.height / 2 };
    return [p.x, p.y];
  };

  /** Ablage einfügen: die Mitte an `at`, die Anordnung bleibt; das Eingefügte ist danach gewählt. */
  const paste = (at: XY) => {
    const clip = mapClipboard.get(ws);
    if (!clip) return;
    const ix = kinds();
    let made: string[] = [];
    commit((m) => {
      const r = pasteObjects(m, clip, { x: at[0], y: at[1] }, makeId);
      made = r.ids;
      // Eingefügtes soll zu sehen sein: ausgeblendete Arten und Gruppen, in denen es liegt, kommen wieder.
      return showGroupsOf(showKindsOf(r.map, r.ids, ix), r.ids);
    });
    if (travelTool) setTool('select');
    if (made.length > 0) onSelect(made);
  };

  /** Neuen Pin an dieser Stelle setzen (mit Seite oder Art) und wählen. */
  const addPinAt = (x: number, y: number, opts: { pageId?: string; kind?: PinKind } = {}): string => {
    const pin: MapPin = { ...newPin({ id: makeId(), x, y, pageId: opts.pageId ?? null }), kind: opts.kind ?? null };
    commit((m) => addPinShown(m, pin, kinds()));
    if (travelTool) setTool('select');
    onSelect([pin.id]);
    return pin.id;
  };

  const addLabelAt = (x: number, y: number) => {
    const label = newLabel({ id: makeId(), x, y });
    commit((m) => addLabel(m, label));
    if (travelTool) setTool('select');
    onSelect([label.id]);
  };

  /**
   * „Zurücknehmen“ für eine eben angelegte Seite: nur, solange sie ganz leer ist (kein Text, keine Karte, keine
   * Unterseiten – der Titel zählt nicht), kommt sie in den Papierkorb und `revert` stellt die Karte wie davor. Sonst
   * bleibt alles stehen, Seite wie Karte, und die Meldung danach sagt das. Liefert die Meldung nach dem Zurücknehmen.
   */
  const takeBackPage = (created: Page, revert: ((m: PageMap) => PageMap) | null): string => {
    flushEditors();
    const now = ws.get(created.id);
    if (!now || now.deletedAt !== null) {
      if (revert) commit(revert);
      return 'Zurückgenommen.';
    }
    const hasChildren = ws.all().some((p) => p.parentId === created.id && p.deletedAt === null);
    if (!canTakeBackPage(now, hasChildren)) return `„${displayTitle(now)}“ hat inzwischen Inhalt und bleibt stehen – nichts zurückgenommen.`;
    if (revert) commit(revert);
    app.trashPage(created.id);
    return 'Zurückgenommen.';
  };

  /** Meldung mit „Zurücknehmen“ für eine eben angelegte Seite (siehe `takeBackPage`). */
  const offerTakeBack = (text: string, created: Page, revert: ((m: PageMap) => PageMap) | null) => {
    let after = 'Zurückgenommen.';
    app.notify({
      text,
      undo: () => {
        after = takeBackPage(created, revert);
      },
      undone: () => after,
    });
  };

  /** „Neue Seite hier …“: Seite anlegen (unter der Kartenseite) und an dieser Stelle anpinnen. */
  const newPageAt = (x: number, y: number, title: string) => {
    const spot = newPageSpot(pageId ? (ws.get(pageId) ?? null) : null);
    const created = app.createPage({ ...spot, title, open: false });
    const pinId = addPinAt(x, y, { pageId: created.id });
    // Nur der Pin, solange er noch zu dieser Seite gehört; seine Verbindungen gehen mit (er ist eben erst entstanden).
    offerTakeBack(`„${displayTitle(created)}“ ist angelegt und hier angepinnt.`, created, (m) =>
      m.pins.some((p) => p.id === pinId && p.pageId === created.id) ? removeObjects(m, [pinId]) : m,
    );
  };

  /** Objekt mit einer Seite verknüpfen (ein Pin übernimmt dann Name und Symbol der Seite). */
  const linkTo = (ref: MapObjectRef, target: string) => {
    const id = ref.object.id;
    if (ref.type === 'pin') commit((m) => changePin(m, id, { pageId: target, sync: true }));
    else if (ref.type === 'shape') commit((m) => changeShape(m, id, { pageId: target }));
    else commit((m) => changeLabel(m, id, { pageId: target }));
  };

  /** „Neue Seite aus diesem Pin“ (oder aus der Form, der Beschriftung): Titel = Name, verknüpft und abgeglichen. */
  const pageFromObject = (ref: MapObjectRef) => {
    const title = (ref.type === 'label' ? ref.object.text : ref.object.name).trim();
    const icon = ref.type === 'pin' && ref.object.icon !== 'map-pin' ? ref.object.icon : null;
    const created = app.createPage({ ...newPageSpot(pageId ? (ws.get(pageId) ?? null) : null), title, open: false });
    // Das eigene Symbol des Pins bleibt zu sehen: die Seite bekommt es.
    if (icon) ws.update(created.id, (p) => ({ ...p, icon }), { immediate: true });
    linkTo(ref, created.id);
    const before = { pageId: ref.object.pageId, sync: ref.type === 'pin' ? ref.object.sync : false };
    offerTakeBack(`„${displayTitle(created)}“ ist angelegt und verknüpft.`, created, (m) => undoLinkTo(m, ref.object.id, created.id, before));
  };

  /** Seite umbenennen (Titel), mit „Zurücknehmen“ – solange der Titel seither nicht wieder geändert wurde. */
  const renamePage = (page: Page, title: string) => {
    const old = page.title;
    if (old === title) return;
    ws.update(page.id, (p) => ({ ...p, title }), { immediate: true });
    app.notify({
      text: `Die Seite heißt jetzt „${displayTitle({ title })}“.`,
      undo: () => ws.update(page.id, (p) => (p.title === title ? { ...p, title: old } : p), { immediate: true }),
    });
  };

  /** Symbol der Seite ändern, mit „Zurücknehmen“. */
  const setPageIcon = (page: Page, icon: string) => {
    const old = page.icon;
    if (old === icon) return;
    ws.update(page.id, (p) => ({ ...p, icon }), { immediate: true });
    app.notify({
      text: `„${displayTitle(page)}“ hat ein neues Symbol.`,
      undo: () => ws.update(page.id, (p) => (p.icon === icon ? { ...p, icon: old } : p), { immediate: true }),
    });
  };

  /** „Szene hier anlegen“: Seite der Geschichte (Art Szene) oben in der Geschichte, die an diesem Pin spielt – dann öffnen. */
  const sceneAt = (pinId: string, title: string) => {
    if (!pageId || !tabId) return;
    createSceneAt(app, { mapPageId: pageId, mapTabId: tabId, pinId }, title);
  };

  /** Start einer Route bei der Gruppenmarke (für „Route hierher“ und „Hierhin reisen“ ohne Verbindungen). */
  const partyEnd = (): RouteEnd | null => (map.party ? { x: map.party.x, y: map.party.y, pinId: null, party: true } : null);

  /**
   * Route zu dieser Stelle: als weiterer Punkt der gezeigten Route (Routen-Werkzeug), sonst eine neue Route von der
   * Gruppe aus – eine alte, gerade nicht gezeigte Route zählt nicht mehr.
   */
  const routeTo = (end: RouteEnd) => {
    const next = routeToHere(ends, end, tool === 'route', partyEnd());
    if (!next) return;
    setTool('route');
    travel.setEnds(next);
  };

  /** „Linie: …“ im Rechtsklick-Menü einer Verbindung: Linie wählen, keine – oder eine neue anlegen. */
  const lineMenuEntry = (linkId: string, at: Point): MenuEntry[] => {
    const link = map.links.find((l) => l.id === linkId);
    if (!link) return [];
    const current = lineById(ws.transit, link.lineId);
    const setLine = (lineId: string | null) => commit((m) => changeLink(m, linkId, { lineId }));
    const create = (name: string) => {
      const used = new Set(ws.transit.lines.map((l) => l.color));
      const color = PIN_COLORS.slice(1).find((c) => !used.has(c)) ?? (PIN_COLORS[3] as string);
      const id = makeId();
      ws.setTransit(addLine(ws.transit, { id, name, color }));
      setLine(id);
    };
    const entries: MenuEntry[] = [
      { heading: 'Linie' },
      { label: 'Keine Linie', checked: current === null, onSelect: () => setLine(null) },
      ...ws.transit.lines.map((l): MenuEntry => ({
        label: lineLabel(l),
        icon: <span className="menu-swatch" style={{ background: l.color }} />,
        checked: current?.id === l.id,
        onSelect: () => setLine(l.id),
      })),
      'separator',
      { label: 'Neue Linie …', onSelect: () => setPopup({ kind: 'name', at, title: 'Neue Linie', placeholder: 'Name, z. B. Händlerweg', onSubmit: create }) },
    ];
    return [
      {
        label: `Linie: ${current ? lineLabel(current) : 'keine'} …`,
        icon: current ? <span className="menu-swatch" style={{ background: current.color }} /> : <Waypoints size={14} />,
        onSelect: () => subMenu(at, entries),
      },
    ];
  };

  /** Wie man zu diesem Pin reist: über die Verbindungen, ohne Verbindungen als Route von der Gruppe – oder gar nicht. */
  const travelWay = (pin: MapPin): 'crawl' | 'route' | 'transit' | null => {
    // Ist die Gruppe auf einer anderen Karte (nach ihrem Ort – eine zurückgelassene Marke hier zählt dann nicht), geht
    // es immer über das Netz; führt kein Weg hin, sagt die Leiste oben, warum.
    if (pageId !== undefined && tabId !== undefined && partyElsewhere(ws, pageId, tabId)) return 'transit';
    // Über das Netz (auch über andere Karten): wenn die Gruppe nicht auf dieser Karte steht oder hier kein Weg hinführt.
    const transit = () => (pageId !== undefined && tabId !== undefined && map.partyPinId !== pin.id && transitFromTo(ws, pageId, tabId, pin.id) !== null ? 'transit' : null);
    if (map.party === null && transit()) return 'transit';
    if (map.links.length > 0) {
      const from = crawlStart(map);
      return from !== null && from !== pin.id && pinPath(map, from, pin.id, { usable: travel.visible }) ? 'crawl' : transit();
    }
    return map.party && (map.party.x !== pin.x || map.party.y !== pin.y) ? 'route' : transit();
  };

  /** Zweites Menü an derselben Stelle (Farbe, Gruppe, Zeit, Wer ist hier). */
  const subMenu = (at: Point, entries: MenuEntry[]) => setPopup({ kind: 'menu', at, entries });

  const colorEntries = (ids: string[], current: string | null): MenuEntry[] => [
    { heading: 'Farbe' },
    ...PIN_COLORS.map((color, i): MenuEntry => ({
      label: COLOR_NAMES[i] ?? color,
      icon: <span className="menu-swatch" style={{ background: color }} />,
      checked: current === color,
      onSelect: () => commit((m) => setObjectsColor(m, ids, color)),
    })),
  ];

  const groupEntries = (at: Point, ids: string[], current: string | null | undefined): MenuEntry[] => [
    { heading: 'In Gruppe' },
    { label: 'Keine Gruppe', checked: current === null, onSelect: () => commit((m) => setObjectsGroup(m, ids, null)) },
    ...map.groups.map((g): MenuEntry => ({
      label: `${groupName(g)}${g.hidden ? ' (ausgeblendet)' : ''}`,
      checked: current === g.id,
      onSelect: () => commit((m) => setObjectsGroup(m, ids, g.id)),
    })),
    'separator',
    {
      label: 'Neue Gruppe …',
      icon: <Layers size={14} />,
      onSelect: () =>
        setPopup({
          kind: 'name',
          at,
          title: 'Neue Gruppe',
          placeholder: 'Name der Gruppe',
          onSubmit: (name) => {
            const id = makeId();
            commit((m) => setObjectsGroup(addGroup(m, id, name), ids, id));
          },
        }),
    },
  ];

  const timeMenu = (at: Point) => subMenu(at, [{ heading: 'Zeit verstreichen lassen' }, ...timePassEntries(ws, () => setPopup({ kind: 'duration' }), { quick: true })]);

  /** „Wer ist hier?“: wer und was an diesem Ort ist (dieselbe Regel wie „Hier sind“ auf der Seite), zum Öffnen. */
  const whoEntries = (placeId: string): MenuEntry[] => {
    const here = presentAt(placeId, ws.world, ws.all(), ws.events);
    const groups: [string, Page[]][] = [['Personen', here.people], ['Orte', here.places], ['Ereignisse', here.events], ['Dinge', here.things]];
    const out: MenuEntry[] = [];
    for (const [heading, pages] of groups) {
      if (pages.length === 0) continue;
      out.push({ heading });
      for (const p of pages) out.push({ label: displayTitle(p), icon: <PageIcon name={p.icon} size={14} />, onSelect: () => onOpen(p.id) });
    }
    if (out.length === 0) out.push({ label: 'Hier ist niemand eingetragen.', disabled: true, onSelect: () => undefined });
    return out;
  };

  // ---------------------------------------------------------------- Ereignisse

  const actions: Actions = {
    mapClick(e) {
      if (swallowClick.current) return;
      // Der zweite Klick eines Doppelklicks setzt kein zweites Objekt und wählt das eben gesetzte nicht ab.
      if (!drawing && e.detail > 1) return;
      if (tool === 'select') {
        onSelect([]);
        return;
      }
      if (tool === 'link') {
        // Ein Klick auf die freie Karte setzt einen Knickpunkt der Verbindung, die gerade entsteht (sonst nichts).
        setLinkNote(null);
        if (linkFrom === null) return;
        const [lx, ly] = toImage(e);
        const bend = pointAt(lx, ly, snapHeld(e));
        const d = draft.current;
        const last = d[d.length - 1];
        // Der zweite Klick eines Doppelklicks setzt keinen zweiten Punkt auf dieselbe Stelle.
        if (last && screenDistance(last, bend.at) < SAME_POINT_PX) return;
        d.push(bend.at);
        cursor.current = bend;
        drawDraft();
        return;
      }
      const [x, y] = toImage(e);
      const p = pointAt(x, y, snapHeld(e) && (drawing || tool === 'measure'));
      if (tool === 'measure') {
        cursor.current = p;
        addMeasurePoint(p.at);
        return;
      }
      if (tool === 'route') {
        addRouteEnd({ x: p.at[0], y: p.at[1], pinId: null, party: false });
        return;
      }
      if (tool === 'pin') {
        const pin = newPin({ id: makeId(), x: p.at[0], y: p.at[1] });
        commit((m) => addPinShown(m, pin, kindIndex(ws.all(), ws.events)));
        onSelect([pin.id]);
        if (!locked) setTool('select');
        return;
      }
      if (tool === 'label') {
        const label = newLabel({ id: makeId(), x: p.at[0], y: p.at[1] });
        commit((m) => addLabel(m, label));
        onSelect([label.id]);
        if (!locked) setTool('select');
        return;
      }
      const d = draft.current;
      const first = d[0];
      if (tool === 'region' && d.length >= 3 && first && screenDistance(first, [x, y]) <= CLOSE_PX) {
        finishDraft();
        return;
      }
      const last = d[d.length - 1];
      // Der zweite Klick eines Doppelklicks setzt keinen zweiten Punkt auf dieselbe Stelle.
      if (last && screenDistance(last, p.at) < SAME_POINT_PX) return;
      d.push(p.at);
      cursor.current = p;
      drawDraft();
    },
    mapDblClick() {
      if (drawing) finishDraft();
      else if (tool === 'measure') finishMeasure();
    },
    mapContext(e) {
      if (isCtrlClickMenu(e)) return;
      // Messen und Route: Rechtsklick nimmt zurück, solange gerade gebaut wird – sonst kommt das Menü (auch nach einer
      // Reise, wenn der Start nur auf der Gruppenmarke liegt).
      if ((tool === 'measure' || tool === 'route') && travelBuilding(tool, measure, ends, { atTable: travel.atTable })) {
        if (tool === 'measure') popMeasurePoint();
        else popRouteEnd();
        return;
      }
      if (tool === 'link') {
        stepBackLink();
        return;
      }
      if ((menuTool || tool === 'measure' || tool === 'route') && canvas) {
        const [px, py] = toImage(e);
        if (px >= 0 && py >= 0 && px <= map.width && py <= map.height) setPlaceMenu({ at: { x: e.clientX, y: e.clientY }, x: px, y: py });
        return;
      }
      if (!drawing || draft.current.length === 0) return;
      draft.current.pop();
      drawDraft();
    },
    mapLeave() {
      // Die Vorschau zum Mauszeiger (Messen, Route) verschwindet, wenn die Maus die Karte verlässt – sonst bliebe sie
      // an der letzten Stelle stehen, samt einer Länge, die nicht die der Route ist.
      if ((tool === 'measure' || tool === 'route') && cursor.current) {
        cursor.current = null;
        drawTravelNow.current();
      }
    },
    mapMove(e) {
      mouseAt.current = toImage(e);
      if (tool === 'measure' || tool === 'route') {
        const active = tool === 'measure' ? measure.points.length > 0 && !measure.done : ends.start !== null;
        if (!active) return;
        const [mx, my] = toImage(e);
        cursor.current = pointAt(mx, my, tool === 'measure' && snapHeld(e));
        if (travelFrame.current) return;
        travelFrame.current = true;
        requestAnimationFrame(() => {
          travelFrame.current = false;
          drawTravelNow.current();
        });
        return;
      }
      if (tool === 'link') {
        if (linkFrom === null) return;
        const [lx, ly] = toImage(e);
        cursor.current = pointAt(lx, ly, snapHeld(e));
        drawDraft();
        return;
      }
      if (!drawing) return;
      const [x, y] = toImage(e);
      cursor.current = pointAt(x, y, snapHeld(e));
      drawDraft();
    },
    zoomed() {
      const m = lmap.current;
      if (!m) return;
      const [min, max] = zoomSpan(map);
      const f = zoomFraction(m.getZoom(), min, max);
      fraction.current = f;
      setZoomLevel(m.getZoom());
      if (hiddenByZoom(f) !== drawnHidden.current) setRedraw((n) => n + 1);
      onZoomFraction?.(Math.round(f * 1000) / 1000);
    },
    boxDown(e) {
      const m = lmap.current;
      const node = el.current;
      const box = boxEl.current;
      if (!m || !node || !box || !e.shiftKey || e.button !== 0 || tool !== 'select') return;
      // Umschalt-Klick auf einen Pin oder eine Beschriftung öffnet die Seite – kein Rahmen.
      if (e.target instanceof Element && e.target.closest('.leaflet-marker-icon')) return;
      e.stopPropagation();
      e.preventDefault();
      const rect = node.getBoundingClientRect();
      const from = toImage(e);
      let moved = false;
      const move = (ev: MouseEvent) => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < BOX_START_PX) return;
        moved = true;
        box.hidden = false;
        box.style.left = `${Math.min(e.clientX, ev.clientX) - rect.left}px`;
        box.style.top = `${Math.min(e.clientY, ev.clientY) - rect.top}px`;
        box.style.width = `${Math.abs(ev.clientX - e.clientX)}px`;
        box.style.height = `${Math.abs(ev.clientY - e.clientY)}px`;
      };
      const up = (ev: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        box.hidden = true;
        if (!moved) return;
        swallowClick.current = true;
        window.setTimeout(() => {
          swallowClick.current = false;
        }, 0);
        const to = toImage(ev);
        const cur = live.current.map;
        const inside = objectsInRect(cur, { x1: from[0], y1: from[1], x2: to[0], y2: to[1] });
        live.current.onSelect(inside.filter((id) => {
          const o = objectById(cur, id);
          return o !== null && isObjectVisible(cur, o.object, fraction.current) && !(o.type === 'pin' && live.current.lookOf(id).hidden);
        }));
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    },
    key(e) {
      if (e.defaultPrevented || menu || partyMenu || placeMenu || linkMenu || offer || popup) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const where = keyTarget(t);
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const undoKey = mod && (k === 'z' || k === 'y');
      // In Textfeldern gehören alle Tasten dem Feld. Regler, Häkchen und Farbfelder kennen kein eigenes
      // Rückgängig und brauchen nur ihre Pfeil- und Leertaste; eine Auswahlliste behält außer
      // Strg+Z / Strg+Y alles für sich (Esc schließt sie).
      if (where === 'text' || (where === 'select' && !undoKey)) return;
      // Nur, wenn die Karte (oder ihre rechte Fläche) gemeint ist – nicht etwa der Seitenbaum.
      const scope = stage.current?.closest('.map-layout') ?? stage.current;
      if (t && t !== document.body && !scope?.contains(t)) return;
      if (!keysActive && !(t && scope?.contains(t))) return;
      if (undoKey) {
        e.preventDefault();
        if (k === 'z' && !e.shiftKey && (drawing || (tool === 'link' && linkFrom !== null)) && draft.current.length > 0) {
          draft.current.pop();
          drawDraft();
        } else if (k === 'y' || e.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if (mod && k === 'd') {
        e.preventDefault();
        duplicate(selection);
        return;
      }
      // Kopieren und Einfügen von Kartenobjekten – nicht, wenn gerade Text markiert ist (der gehört dem Kopieren von Text).
      if (mod && !e.shiftKey && (k === 'c' || k === 'v') && (window.getSelection()?.toString() ?? '') === '') {
        if (k === 'c' && selection.some((id) => objectById(map, id) !== null)) {
          e.preventDefault();
          copy(selection);
        } else if (k === 'v' && mapClipboard.get(ws) &&(tool === 'select' || travelTool)) {
          e.preventDefault();
          paste(mouseAt.current ?? viewCenter());
        }
        return;
      }
      if (mod || e.altKey) return;
      if (k === 'm') {
        e.preventDefault();
        setTool(tool === 'measure' ? 'select' : 'measure');
        return;
      }
      if (tool === 'measure' || tool === 'route') {
        // Beim Messen und bei der Route gelten die Tasten der Strecke – nie einem (noch) gewählten Objekt.
        if (e.key === 'Escape') {
          if (tool === 'measure' && measure.points.length > 0) travel.setMeasure({ points: [], done: false });
          else if (tool === 'route' && (ends.start || ends.end)) travel.setEnds(NO_ENDS);
          else setTool('select');
        } else if (e.key === 'Enter' && tool === 'measure') {
          if (measure.points.length >= 2 && !measure.done) {
            e.preventDefault();
            finishMeasure();
          }
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (tool === 'measure') popMeasurePoint();
          else popRouteEnd();
        }
        return;
      }
      if (tool === 'link') {
        // Beim Verbinden gelten die Tasten der Verbindung, die gerade entsteht – nie einem (noch) gewählten Objekt.
        if (e.key === 'Escape') {
          setLinkNote(null);
          if (linkFrom !== null) {
            discardDraft();
            setLinkFrom(null);
          } else setTool('select');
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (draft.current.length > 0) {
            draft.current.pop();
            drawDraft();
          }
        }
        return;
      }
      if (e.key === 'Escape') {
        if (drawing && draft.current.length > 0) discardDraft();
        else {
          setTool('select');
          onSelect([]);
        }
      } else if (e.key === 'Enter') {
        if (drawing && draft.current.length > 0) {
          e.preventDefault();
          finishDraft();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (drawing) {
          // Beim Zeichnen nimmt die Taste den letzten Punkt zurück – nie ein (noch) gewähltes Objekt.
          if (draft.current.length > 0) {
            e.preventDefault();
            draft.current.pop();
            drawDraft();
          }
        } else if (selection.length > 0) {
          e.preventDefault();
          removeSelected(selection);
        }
      }
    },
    objectClick(id, e) {
      // Der zweite Klick eines Doppelklicks öffnet gleich hier: ein Klick wählt und zeichnet die Pins neu – das
      // Doppelklick-Ereignis selbst kommt dann nicht immer an. Es bleibt als Rückfall (siehe `objectDblClick`).
      // Gezählt wird selbst (nicht mit `e.detail`): das klappt auf Windows und Mac gleich.
      lastClick.current = countClick(lastClick.current, id, e.timeStamp);
      const clicks = lastClick.current.count;
      if (clicks === 2 && (tool === 'select' || (tool === 'route' && travel.atTable))) {
        const done = act.current.objectDblClick(id, e);
        if (done) dblHandled.current = { id, at: e.timeStamp };
        return done;
      }
      // Messen und Route nehmen die Stelle eines Pins, nicht die der Maus (die Nadel zeigt mit der Spitze).
      if (tool === 'measure' || tool === 'route') {
        const pin = map.pins.find((p) => p.id === id);
        if (!pin || clicks > 1) return false;
        if (tool === 'measure') {
          cursor.current = { at: [pin.x, pin.y], snapped: false };
          addMeasurePoint([pin.x, pin.y]);
        } else routeClick.current = { id, added: addRouteEnd({ x: pin.x, y: pin.y, pinId: pin.id, party: false }) };
        return true;
      }
      if (tool === 'link') {
        if (clicks > 1) return true;
        // Flächen, Wege und Beschriftungen fangen den Klick nicht ab: er setzt dort einen Knickpunkt (wie beim Weg).
        if (!map.pins.some((p) => p.id === id)) return false;
        setLinkNote(null);
        if (linkFrom === id && draft.current.length > 0) {
          setLinkNote('Eine Verbindung führt zu einem anderen Pin – Rechtsklick nimmt den letzten Knickpunkt zurück, Esc setzt neu an');
          return true;
        }
        if (linkFrom === null || linkFrom === id) {
          discardDraft();
          setLinkFrom(linkFrom === id ? null : id);
          return true;
        }
        const a = linkFrom;
        const points = [...draft.current];
        if (!findLink(map, a, id)) commit((m) => addLink(m, { id: makeId(), a, b: id, points }));
        else if (points.length > 0) {
          // Schon verbunden: die eben gezeichneten Knickpunkte gehen nicht verloren – sie geben der Verbindung ihren
          // neuen Verlauf (ein Schritt, Strg+Z nimmt ihn zurück).
          commit((m) => reshapeLink(m, a, id, points));
          setLinkNote('Diese beiden Pins waren schon verbunden – die Verbindung folgt jetzt den neuen Knickpunkten');
        } else setLinkNote('Diese beiden Pins sind schon verbunden – weiter geht es vom zweiten aus');
        discardDraft();
        setLinkFrom(id);
        return true;
      }
      if (tool !== 'select') return false;
      if (swallowClick.current) return true;
      const linked = linkedPage(id);
      // Umschalt-Klick öffnet den Text; der zweite Klick eines Umschalt-Doppelklicks gehört dem Doppelklick.
      if (e.shiftKey && linked) {
        if (clicks <= 1) onOpen(linked.id, { tabId: null });
      } else onSelect([id]);
      return true;
    },
    objectDblClick(id, e) {
      // Schon beim zweiten Klick erledigt.
      const handled = dblHandled.current;
      if (e.type === 'dblclick' && handled && handled.id === id && e.timeStamp - handled.at < 1000) {
        dblHandled.current = null;
        return true;
      }
      const at = { x: e.clientX, y: e.clientY };
      if (tool === 'route' && travel.atTable) {
        // Am Tisch ist „Route“ voreingestellt: der Doppelklick öffnet trotzdem – und nimmt den Punkt zurück, den
        // sein erster Klick gesetzt hat. Lag der Pin schon vorher als letzter Punkt in der Route (der erste Klick hat
        // nichts geändert), bleibt die Route, wie sie war.
        const page = linkedPage(id);
        if (!page) return false;
        const first = routeClick.current;
        routeClick.current = null;
        if (first && first.id === id && first.added) travel.setEnds(popPoint(ends));
        openPin(id, e.shiftKey, at);
        return true;
      }
      if (tool !== 'select') return false;
      // Der erste Klick eines Umschalt-Doppelklicks hat den Text schon geöffnet.
      if (e.shiftKey) return true;
      openPin(id, false, at);
      return true;
    },
    objectContext(id, e) {
      if (tool === 'link') {
        if (!isCtrlClickMenu(e)) stepBackLink();
        return true;
      }
      if (isCtrlClickMenu(e)) return false;
      if (travelTool) {
        // Beim Messen und bei der Route nimmt der Rechtsklick zurück, solange gerade gebaut wird. Sonst hat ein Pin
        // sein Menü – gewählt wird dabei nichts (sonst ließe er sich versehentlich ziehen).
        const busy = (tool === 'measure' || tool === 'route') && travelBuilding(tool, measure, ends, { onPin: true, atTable: travel.atTable });
        if (busy || !map.pins.some((p) => p.id === id)) return false;
        setMenu({ at: { x: e.clientX, y: e.clientY }, id, spot: toImage(e) });
        return true;
      }
      if (!menuTool) return false;
      if (!selection.includes(id)) onSelect([id]);
      setMenu({ at: { x: e.clientX, y: e.clientY }, id, spot: toImage(e) });
      return true;
    },
    previewMove(exceptId, dx, dy) {
      for (const id of selection) {
        if (id === exceptId) continue;
        const r = registry.current.get(id);
        if (!r) continue;
        if (r.kind === 'point') r.marker.setLatLng(toLatLng(r.x + dx, r.y + dy));
        else {
          const pts = r.points.map(([x, y]) => toLatLng(x + dx, y + dy));
          for (const line of r.lines) line.setLatLngs(pts);
        }
      }
    },
    moveDelta(dx, dy) {
      const d = moveDelta(map, selection, dx, dy);
      return [d.dx, d.dy];
    },
    commitMove(dx, dy) {
      if (dx === 0 && dy === 0) return;
      commit((m) => moveObjects(m, selection, dx, dy));
    },
    vertexPoint(shapeId, x, y, snap) {
      return pointAt(x, y, snap, shapeId).at;
    },
    setVertex(shapeId, index, at) {
      commit((m) => {
        const pts = shapePoints(m, shapeId);
        const old = pts?.[index];
        if (!pts || !old || (old[0] === at[0] && old[1] === at[1])) return m;
        return changeShape(m, shapeId, { points: pts.map((p, i) => (i === index ? at : p)) });
      });
    },
    removeVertex(shapeId, index, e) {
      if (isCtrlClickMenu(e)) return;
      commit((m) => {
        const s = m.shapes.find((x) => x.id === shapeId);
        if (!s || s.points.length <= (s.kind === 'region' ? 3 : 2)) return m;
        return changeShape(m, shapeId, { points: s.points.filter((_, i) => i !== index) });
      });
    },
    insertVertex(shapeId, index, at) {
      commit((m) => {
        const pts = shapePoints(m, shapeId);
        if (!pts) return m;
        return changeShape(m, shapeId, { points: [...pts.slice(0, index), at, ...pts.slice(index)] });
      });
    },
    linkClick(id, e) {
      // Nur im Zeigen-Werkzeug: beim Verbinden setzt ein Klick auf eine Verbindung einen Knickpunkt (wie auf der Karte).
      if (tool !== 'select') return false;
      // Ein Weg unter der Verbindung hat Vorrang: wo sie ihm folgt, bleibt er anklickbar.
      const path = pathUnder(e);
      if (path !== null) return act.current.objectClick(path, e);
      if (swallowClick.current || e.detail > 1) return true;
      onSelect([id]);
      return true;
    },
    linkContext(id, e) {
      if (tool !== 'select' || isCtrlClickMenu(e)) return false;
      const path = pathUnder(e);
      if (path !== null) return act.current.objectContext(path, e);
      if (!selection.includes(id)) onSelect([id]);
      setLinkMenu({ at: { x: e.clientX, y: e.clientY }, id });
      return true;
    },
    setLinkPoint(linkId, index, at) {
      commit((m) => setLinkPoint(m, linkId, index, at));
    },
    removeLinkPoint(linkId, index, e) {
      if (isCtrlClickMenu(e)) return;
      commit((m) => removeLinkPoint(m, linkId, index));
    },
    insertLinkPoint(linkId, index, at) {
      commit((m) => insertLinkPoint(m, linkId, index, at));
    },
    partyClick(e) {
      const at = map.party;
      if (!at) return false;
      if (tool === 'select') return true;
      if (e.detail > 1) return false;
      if (tool === 'measure') {
        cursor.current = { at: [at.x, at.y], snapped: false };
        addMeasurePoint([at.x, at.y]);
        return true;
      }
      if (tool === 'route') {
        addRouteEnd({ x: at.x, y: at.y, pinId: null, party: true });
        return true;
      }
      return false;
    },
    partyContext(e) {
      if (tool !== 'select' || isCtrlClickMenu(e)) return false;
      setPartyMenu({ x: e.clientX, y: e.clientY });
      return true;
    },
    moveParty(x, y) {
      commit((m) => setParty(m, { x, y }));
    },
  };
  const act = useRef(actions);
  act.current = actions;
  // Für Abläufe, die über mehrere Ereignisse gehen (Auswahlrahmen).
  const live = useRef({ map, onSelect, tool, selection, lookOf });
  live.current = { map, onSelect, tool, selection, lookOf };

  // Karte einmal aufbauen.
  useEffect(() => {
    const node = el.current;
    if (!node || !canvas) return;
    const m = L.map(node, {
      crs: L.CRS.Simple,
      minZoom: -6,
      maxZoom: MAX_MAP_ZOOM,
      zoomSnap: 0,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
      attributionControl: false,
      zoomControl: false,
      doubleClickZoom: false,
      boxZoom: false,
    });
    lmap.current = m;
    // Verbindungen liegen über Flächen und Wegen (sonst ließen sie sich in einer Fläche nicht anklicken), unter den Pins.
    const linkPane = m.createPane(LINK_PANE);
    linkPane.style.zIndex = '450';
    const topPane = m.createPane(TOP_PANE);
    topPane.style.zIndex = '460';
    // Nur zum Ansehen: Klicks gehen durch auf Karte, Pins und Verbindungen.
    topPane.style.pointerEvents = 'none';
    linkLayer.current = L.layerGroup().addTo(m);
    layer.current = L.layerGroup().addTo(m);
    handleLayer.current = L.layerGroup().addTo(m);
    draftLayer.current = L.layerGroup().addTo(m);
    travelLayer.current = L.layerGroup().addTo(m);
    routeHandleLayer.current = L.layerGroup().addTo(m);
    partyLayer.current = L.layerGroup().addTo(m);
    m.on('click', (e) => act.current.mapClick(e.originalEvent));
    m.on('dblclick', () => act.current.mapDblClick());
    m.on('contextmenu', (e) => act.current.mapContext(e.originalEvent));
    m.on('mousemove', (e) => act.current.mapMove(e.originalEvent));
    m.on('mouseout', () => {
      mouseAt.current = null;
      act.current.mapLeave();
    });
    m.on('zoomend', () => act.current.zoomed());
    // In der Fangphase, damit Leaflet bei Umschalt-Ziehen nicht die Karte verschiebt.
    const boxDown = (e: MouseEvent) => act.current.boxDown(e);
    node.addEventListener('mousedown', boxDown, true);
    // Am Tisch gehen die Angaben neben der Karte auf und zu: dabei bleibt die linke obere Ecke stehen, damit
    // nichts unter der Maus wegrutscht. Ändert sich die Fläche selbst (und im Wiki immer), bleibt die Mitte stehen.
    const keepCorner = travel.atTable;
    const host = node.closest<HTMLElement>('.map-layout');
    let hostSize = host ? `${host.clientWidth}x${host.clientHeight}` : '';
    const ro = new ResizeObserver(() => {
      // Ausgeblendet (Vollbild einer anderen Fläche, Wiki hinter dem Spieltisch) hat die Karte keine Größe:
      // dann bleibt sie, wie sie ist, und steht beim Einblenden unverändert da.
      if (node.clientWidth === 0 || node.clientHeight === 0) return;
      const size = host ? `${host.clientWidth}x${host.clientHeight}` : '';
      const sideOnly = keepCorner && size === hostSize;
      hostSize = size;
      m.invalidateSize(sideOnly ? { pan: false } : undefined);
    });
    ro.observe(node);
    return () => {
      ro.disconnect();
      node.removeEventListener('mousedown', boxDown, true);
      m.remove();
      lmap.current = null;
      overlay.current = null;
      linkLayer.current = null;
      layer.current = null;
      handleLayer.current = null;
      draftLayer.current = null;
      travelLayer.current = null;
      routeHandleLayer.current = null;
      partyLayer.current = null;
      registry.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas]);

  // Bild (neu) einsetzen und einpassen – oder die ruhige Fläche einer schlichten Karte.
  useEffect(() => {
    const m = lmap.current;
    if (!m || !canvas) return;
    overlay.current?.remove();
    const back = map.file
      ? L.imageOverlay(isUrl(map.file) ? map.file : app.imageUrl(map.file), bounds()).addTo(m)
      : L.rectangle(bounds(), { className: 'map-plain', stroke: false, fillOpacity: 1, interactive: false }).addTo(m);
    overlay.current = back;
    // Eine Fläche entsteht erst, wenn die Karte steht (nach dem Einpassen) – dann nach hinten.
    m.whenReady(() => {
      if (overlay.current === back) back.bringToBack();
    });
    m.setMaxBounds(L.latLngBounds([[-map.height * 1.5, -map.width * 0.5], [map.height * 0.5, map.width * 1.5]]));
    fit();
    act.current.zoomed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.file, map.plain, map.width, map.height]);

  // Zu einem Objekt fliegen (Klick in der Liste der Kartenobjekte).
  useEffect(() => {
    const m = lmap.current;
    if (!focusRequest || focusRequest.n === handledFocus.current) return;
    handledFocus.current = focusRequest.n;
    const ref = objectById(map, focusRequest.id);
    if (!m || !ref) return;
    if (ref.type === 'shape') {
      const pts = ref.object.points.map(([x, y]) => toLatLng(x, y));
      if (pts.length > 0) m.flyToBounds(L.latLngBounds(pts), { padding: [80, 80], maxZoom: Math.max(m.getZoom(), 1), duration: 0.6 });
      return;
    }
    // Liegt die jetzige Zoomstufe außerhalb des sichtbaren Bereichs, geht es an dessen nächsten Rand.
    const [min, max] = zoomSpan(map);
    const [from, to] = ref.object.zoom;
    const f = Math.min(Math.max(fraction.current, from), to);
    const zoom = f === fraction.current ? m.getZoom() : min + f * (max - min);
    m.flyTo(toLatLng(ref.object.x, ref.object.y), zoom, { duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // Tasten: Esc, Enter, Entf, Strg+D, Strg+Z, Strg+Umschalt+Z / Strg+Y – nicht, während man schreibt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => act.current.key(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Werkzeugwechsel verwirft eine angefangene Form.
  useEffect(() => {
    draft.current = [];
    cursor.current = null;
    draftLayer.current?.clearLayers();
  }, [tool]);

  // Beim Messen und bei der Route ist nichts gewählt – sonst ließe sich Gewähltes versehentlich ziehen.
  const travelTool = tool === 'measure' || tool === 'route';
  useEffect(() => {
    if (travelTool && live.current.selection.length > 0) live.current.onSelect([]);
  }, [travelTool]);

  // Was die Karte von verknüpften Seiten zeigt (Titel, Symbol, gelöscht) – nur das löst ein neues Zeichnen aus,
  // nicht jede Meldung des Speichers.
  const linkedKey = linkedPageIds(map)
    .map((id) => {
      const p = ws.get(id);
      return p ? `${id}\u0001${p.deletedAt === null ? 1 : 0}\u0001${p.icon}\u0001${p.title}` : id;
    })
    .join('\u0002');

  // Objekte zeichnen.
  useEffect(() => {
    const group = layer.current;
    const handles = handleLayer.current;
    if (!group || !handles) return;
    // Mitten im Ziehen nicht neu zeichnen: das nähme den gezogenen Marker weg, und der Zug ginge verloren.
    if (dragging.current) {
      redrawPending.current = true;
      return;
    }
    group.clearLayers();
    handles.clearLayers();
    registry.current.clear();
    drawnHidden.current = hiddenByZoom(fraction.current);
    const chosen = new Set(selection);

    const wire = (target: L.Layer, id: string) => {
      target.on('click', (e) => {
        if (act.current.objectClick(id, e.originalEvent)) L.DomEvent.stopPropagation(e);
      });
      target.on('dblclick', (e) => {
        if (act.current.objectDblClick(id, e.originalEvent)) L.DomEvent.stopPropagation(e);
      });
      target.on('contextmenu', (e) => {
        if (act.current.objectContext(id, e.originalEvent)) L.DomEvent.stopPropagation(e);
      });
    };
    /** Gewählte Pins und Beschriftungen ziehen; alle anderen gewählten Objekte gehen mit. */
    const wireDrag = (marker: L.Marker, id: string, x: number, y: number) => {
      const delta = (): XY => {
        const ll = marker.getLatLng();
        return [ll.lng - x, -ll.lat - y];
      };
      marker.on('dragstart', dragStart);
      marker.on('drag', () => {
        // Die ganze Auswahl stößt gemeinsam an den Bildrand – was zu sehen ist, wird auch gespeichert.
        const d = act.current.moveDelta(...delta());
        marker.setLatLng(toLatLng(x + d[0], y + d[1]));
        act.current.previewMove(id, ...d);
      });
      marker.on('dragend', () => dragEnd(() => act.current.commitMove(...delta())));
    };
    const dragStart = () => {
      dragging.current = true;
    };
    /** Nach dem Ziehen nachholen, was währenddessen nicht gezeichnet wurde. */
    const dragEnd = (save: () => void) => {
      dragging.current = false;
      save();
      if (!redrawPending.current) return;
      redrawPending.current = false;
      setRedraw((n) => n + 1);
    };

    for (const shape of map.shapes) {
      const active = chosen.has(shape.id);
      if (!isShown(shape, active)) continue;
      const pts = shape.points.map(([x, y]) => toLatLng(x, y));
      const make = (opts: L.PolylineOptions): Line => {
        if (shape.kind === 'region') return L.polygon(pts, opts);
        const open: L.Polyline = L.polyline(pts, opts);
        return open;
      };
      const lines: Line[] = [];
      if (active) {
        const halo = make({ weight: shape.width + 5, opacity: 0.9, fill: false, interactive: false, className: 'map-shape-halo' });
        group.addLayer(halo);
        lines.push(halo);
      }
      const line = make({
        color: shape.color,
        weight: shape.width,
        bubblingMouseEvents: true,
        ...(shape.dashed ? { dashArray: `${shape.width * 3} ${shape.width * 3}` } : {}),
        ...(shape.kind === 'region' ? { fillColor: shape.color, fillOpacity: shape.fill } : {}),
      });
      const name = shapeName(shape, getPage);
      if (name && shape.label !== 'never') line.bindTooltip(name, { permanent: shape.label === 'always', sticky: shape.label !== 'always', direction: 'center', className: 'map-pin-label' });
      wire(line, shape.id);
      group.addLayer(line);
      lines.push(line);
      registry.current.set(shape.id, { kind: 'shape', lines, points: shape.points });
    }

    for (const label of map.labels) {
      const active = chosen.has(label.id);
      if (!isShown(label, active)) continue;
      const marker = L.marker(toLatLng(label.x, label.y), {
        icon: L.divIcon({ className: 'map-label-wrap', html: labelHtml(label, labelText(label, getPage), active), iconSize: [0, 0], iconAnchor: [0, 0] }),
        draggable: active && tool !== 'link',
        keyboard: false,
        bubblingMouseEvents: true,
        zIndexOffset: active ? 1000 : -100,
      });
      wire(marker, label.id);
      wireDrag(marker, label.id, label.x, label.y);
      group.addLayer(marker);
      registry.current.set(label.id, { kind: 'point', marker, x: label.x, y: label.y });
    }

    for (const pin of map.pins) {
      const active = chosen.has(pin.id);
      // Beim Verbinden leuchtet der Pin, von dem die nächste Verbindung ausgeht (ziehen lässt er sich dabei nicht).
      const lit = active || (tool === 'link' && pin.id === linkFrom);
      if (!pinShown(pin, active)) continue;
      const view = pinView(pin, getPage);
      const marker = L.marker(toLatLng(pin.x, pin.y), {
        icon: L.divIcon({ className: 'map-pin-wrap', html: pinHtml(pin, view.icon, lit, lookOf(pin.id)), iconSize: [30, 30], iconAnchor: [15, 15] }),
        draggable: active && tool !== 'link',
        keyboard: false,
        bubblingMouseEvents: true,
        zIndexOffset: active ? 1000 : 0,
      });
      // Wartet hier etwas aus der Geschichte, sagt es das Namensschild beim Darüberfahren (dauerhafte Schilder bleiben kurz).
      const waiting = lookOf(pin.id).scenes;
      if (pin.label === 'always') {
        marker.bindTooltip(view.name, { permanent: true, direction: 'bottom', offset: [0, 13], className: 'map-pin-label' });
      } else if (pin.label !== 'never' || waiting > 0) {
        marker.bindTooltip(pinNameWithScenes(pin.label === 'never' ? '' : view.name, waiting), { direction: 'bottom', offset: [0, 13], className: 'map-pin-label' });
      }
      wire(marker, pin.id);
      wireDrag(marker, pin.id, pin.x, pin.y);
      group.addLayer(marker);
      registry.current.set(pin.id, { kind: 'point', marker, x: pin.x, y: pin.y });
    }

    // Eine einzeln gewählte Form: Eckpunkte zum Ziehen, dazwischen kleine Griffe zum Einfügen.
    const only = selection.length === 1 && tool === 'select' ? map.shapes.find((s) => s.id === selection[0]) : undefined;
    const entry = only ? registry.current.get(only.id) : undefined;
    if (only && entry?.kind === 'shape') {
      const n = only.points.length;
      const canRemove = n > (only.kind === 'region' ? 3 : 2);
      only.points.forEach(([x, y], i) => {
        const handle = L.marker(toLatLng(x, y), {
          icon: L.divIcon({ className: 'map-vertex', iconSize: [12, 12], iconAnchor: [6, 6] }),
          draggable: true,
          keyboard: false,
          zIndexOffset: 2000,
          title: canRemove ? `Ziehen: Punkt verschieben (${SNAP_KEY} rastet ein) · Rechtsklick: Punkt entfernen` : `Ziehen: Punkt verschieben (${SNAP_KEY} rastet ein)`,
        });
        let at: XY = [x, y];
        handle.on('drag', (e) => {
          const ll = handle.getLatLng();
          const original = (e as L.LeafletEvent & { originalEvent?: MouseEvent }).originalEvent;
          at = act.current.vertexPoint(only.id, ll.lng, -ll.lat, snapHeld(original));
          const pts = only.points.map((p, j) => (j === i ? toLatLng(at[0], at[1]) : toLatLng(p[0], p[1])));
          for (const line of entry.lines) line.setLatLngs(pts);
        });
        handle.on('dragstart', dragStart);
        handle.on('dragend', () => dragEnd(() => act.current.setVertex(only.id, i, at)));
        handle.on('contextmenu', (e) => act.current.removeVertex(only.id, i, e.originalEvent));
        handles.addLayer(handle);
      });
      if (n <= MIDPOINT_LIMIT) {
        const edges = only.kind === 'region' ? n : n - 1;
        for (let i = 0; i < edges; i++) {
          const a = only.points[i];
          const b = only.points[(i + 1) % n];
          if (!a || !b) continue;
          const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const handle = L.marker(toLatLng(mid[0], mid[1]), {
            icon: L.divIcon({ className: 'map-midpoint', iconSize: [8, 8], iconAnchor: [4, 4] }),
            keyboard: false,
            zIndexOffset: 1900,
            title: 'Klick: hier einen Punkt einfügen',
          });
          handle.on('click', () => act.current.insertVertex(only.id, i + 1, mid));
          handles.addLayer(handle);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.pins, map.shapes, map.labels, map.groups, selection, linkedKey, looksKey, map.file, map.plain, redraw, tool, linkFrom]);

  // Verbindungen zwischen Pins (Pointcrawl): gestrichelte, gedämpfte Linien entlang ihrer Knickpunkte; Länge und Dauer
  // beim Darüberfahren. Ein Klick wählt eine Verbindung; die gewählte zeigt ihre Knickpunkte zum Ziehen wie ein Weg.
  useEffect(() => {
    const g = linkLayer.current;
    if (!g) return;
    // Mitten im Ziehen eines Knickpunkts nicht neu zeichnen (der Griff ginge verloren).
    if (dragging.current) {
      redrawPending.current = true;
      return;
    }
    g.clearLayers();
    const chosen = new Set(selection);
    const mode = currentTravelMode();
    const transit = ws.transit;
    for (const l of map.links) {
      const a = map.pins.find((p) => p.id === l.a);
      const b = map.pins.find((p) => p.id === l.b);
      const full = linkLine(map, l);
      if (!a || !b || !full || !pinShown(a, chosen.has(a.id)) || !pinShown(b, chosen.has(b.id))) continue;
      const active = chosen.has(l.id);
      const near = active || chosen.has(a.id) || chosen.has(b.id);
      const lls = full.map(([x, y]) => toLatLng(x, y));
      const lines: L.Polyline[] = [];
      if (active) lines.push(L.polyline(lls, { pane: LINK_PANE, weight: 7, opacity: 0.9, interactive: false, className: 'map-shape-halo' }));
      // Gehört die Verbindung zu einer Linie, zeigt sie deren Farbe – durchgezogen wie auf einem Liniennetz.
      const line = lineById(transit, l.lineId);
      lines.push(
        line
          ? L.polyline(lls, { pane: LINK_PANE, color: line.color, weight: near ? 4 : 3, opacity: near ? 1 : 0.85, interactive: false, className: 'map-link line' })
          : L.polyline(lls, { pane: LINK_PANE, color: LINK_COLOR, weight: near ? 2.5 : 2, opacity: near ? 1 : 0.7, dashArray: '5 7', interactive: false, className: 'map-link' }),
      );
      // Breite, unsichtbare Linie darüber: so trifft man die dünne Verbindung leicht.
      const hit = L.polyline(lls, { pane: LINK_PANE, color: LINK_COLOR, weight: 12, opacity: 0, bubblingMouseEvents: true, className: 'map-link-hit' });
      lines.push(hit);
      const text = [line ? lineLabel(line) : null, linkText(map, l, mode), l.note.trim()].filter((t): t is string => t !== null && t !== '').join(' · ');
      if (text) hit.bindTooltip(text, { sticky: true, direction: 'top', className: 'map-pin-label' });
      hit.on('click', (e) => {
        if (act.current.linkClick(l.id, e.originalEvent)) L.DomEvent.stopPropagation(e);
      });
      hit.on('contextmenu', (e) => {
        if (act.current.linkContext(l.id, e.originalEvent)) L.DomEvent.stopPropagation(e);
      });
      for (const line of lines) g.addLayer(line);
      if (!active || tool !== 'select' || selection.length !== 1) continue;

      // Gewählt: Knickpunkte zum Ziehen (Rechtsklick nimmt einen weg), dazwischen kleine Griffe zum Einfügen.
      const shownLine = (bends: readonly XY[]) => {
        const pts = [toLatLng(a.x, a.y), ...bends.map(([x, y]) => toLatLng(x, y)), toLatLng(b.x, b.y)];
        for (const line of lines) line.setLatLngs(pts);
      };
      l.points.forEach(([x, y], i) => {
        const handle = L.marker(toLatLng(x, y), {
          icon: L.divIcon({ className: 'map-vertex', iconSize: [12, 12], iconAnchor: [6, 6] }),
          draggable: true,
          keyboard: false,
          zIndexOffset: 2000,
          title: `Ziehen: Knickpunkt verschieben (${SNAP_KEY} rastet ein) · Rechtsklick: Knickpunkt entfernen`,
        });
        let at: XY = [x, y];
        handle.on('drag', (e) => {
          const ll = handle.getLatLng();
          const original = (e as L.LeafletEvent & { originalEvent?: MouseEvent }).originalEvent;
          at = act.current.vertexPoint(l.id, ll.lng, -ll.lat, snapHeld(original));
          shownLine(l.points.map((p, j) => (j === i ? at : p)));
        });
        handle.on('dragstart', () => {
          dragging.current = true;
        });
        handle.on('dragend', () => {
          dragging.current = false;
          act.current.setLinkPoint(l.id, i, at);
          if (!redrawPending.current) return;
          redrawPending.current = false;
          setRedraw((n) => n + 1);
        });
        handle.on('contextmenu', (e) => {
          L.DomEvent.stopPropagation(e);
          act.current.removeLinkPoint(l.id, i, e.originalEvent);
        });
        g.addLayer(handle);
      });
      if (full.length <= MIDPOINT_LIMIT) {
        for (let i = 0; i + 1 < full.length; i++) {
          const p = full[i];
          const q = full[i + 1];
          if (!p || !q) continue;
          const mid: XY = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          const handle = L.marker(toLatLng(mid[0], mid[1]), {
            icon: L.divIcon({ className: 'map-midpoint', iconSize: [8, 8], iconAnchor: [4, 4] }),
            keyboard: false,
            zIndexOffset: 1900,
            title: 'Klick: hier einen Knickpunkt einfügen',
          });
          handle.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            act.current.insertLinkPoint(l.id, i, mid);
          });
          g.addLayer(handle);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.links, map.pins, map.groups, looksKey, map.scale, map.file, map.plain, selection, redraw, tool, ws.transit]);

  // Wer das Werkzeug „Verbinden“ verlässt, setzt beim nächsten Mal neu an.
  useEffect(() => {
    if (tool !== 'link') setLinkFrom(null);
    setLinkNote(null);
  }, [tool]);
  useEffect(() => {
    drawDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkFrom]);

  // Gemessene Strecke und Route zeichnen.
  useEffect(() => {
    drawTravel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, measure, ends, travel.route, travel.crawl, map.scale, map.file, map.plain]);

  // Griffe der Route: freie Punkte lassen sich ziehen (Rechtsklick nimmt einen heraus), die Mitte jedes Stücks fügt
  // per Klick einen Punkt ein. Pins und Gruppe bekommen keinen Griff – dort gehören Klick und Doppelklick dem Pin.
  useEffect(() => {
    const g = routeHandleLayer.current;
    if (!g) return;
    g.clearLayers();
    if (tool !== 'route' || travel.crawl) return;
    const points = chainPoints(ends);
    points.forEach((p, i) => {
      if (p.pinId !== null || p.party) return;
      const handle = L.marker(toLatLng(p.x, p.y), {
        icon: L.divIcon({ className: 'map-vertex map-route-handle', iconSize: [12, 12], iconAnchor: [6, 6] }),
        draggable: true,
        keyboard: false,
        zIndexOffset: 2000,
        title: 'Klick: noch einmal hierhin · Ziehen: Punkt verschieben · Rechtsklick: Punkt entfernen',
      });
      handle.on('dragstart', () => {
        routeDrag.current = true;
      });
      handle.on('dragend', () => {
        routeDrag.current = false;
        const ll = handle.getLatLng();
        const x = Math.min(Math.max(ll.lng, 0), map.width);
        const y = Math.min(Math.max(-ll.lat, 0), map.height);
        travel.setEnds(movePoint(ends, i, { x, y }));
      });
      handle.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        travel.setEnds(removePoint(ends, i));
      });
      // Ein Klick auf einen Punkt der Route nimmt ihn noch einmal (etwa zurück zum Start) – wie ein Klick daneben.
      handle.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        addRouteEnd({ x: p.x, y: p.y, pinId: null, party: false });
      });
      g.addLayer(handle);
    });
    const r = travel.route;
    if (!r) return;
    for (const spot of insertSpots(r)) {
      const handle = L.marker(toLatLng(spot.x, spot.y), {
        icon: L.divIcon({ className: 'map-midpoint', iconSize: [8, 8], iconAnchor: [4, 4] }),
        keyboard: false,
        zIndexOffset: 1900,
        title: 'Klick: hier einen Punkt einfügen',
      });
      handle.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        travel.setEnds(insertPoint(ends, spot.index, { x: spot.x, y: spot.y, pinId: null, party: false }));
      });
      g.addLayer(handle);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, ends, travel.route, travel.crawl, map.width, map.height]);

  // Gruppenmarke: im Zeigen-Werkzeug ziehbar.
  useEffect(() => {
    const g = partyLayer.current;
    if (!g) return;
    g.clearLayers();
    const at = map.party;
    if (!at) return;
    // Steht die Gruppe auf einem Pin, sitzt die Marke rechts daneben – der Pin bleibt sichtbar und anklickbar
    // (wählen, öffnen, Verbinden).
    const onPin = map.partyPinId !== null ? map.pins.find((p) => p.id === map.partyPinId) : undefined;
    const anchor: [number, number] = onPin ? [-13, 14] : [14, 14];
    const marker = L.marker(toLatLng(at.x, at.y), {
      icon: L.divIcon({ className: 'map-party-wrap', html: PARTY_HTML, iconSize: [28, 28], iconAnchor: anchor }),
      draggable: tool === 'select',
      keyboard: false,
      bubblingMouseEvents: true,
      zIndexOffset: 1500,
    });
    marker.bindTooltip('Die Gruppe', { direction: 'bottom', offset: [0, 14], className: 'map-pin-label' });
    marker.on('click', (e) => {
      if (act.current.partyClick(e.originalEvent)) L.DomEvent.stopPropagation(e);
    });
    marker.on('dblclick', (e) => {
      if (live.current.tool === 'select') L.DomEvent.stopPropagation(e);
    });
    marker.on('contextmenu', (e) => {
      if (act.current.partyContext(e.originalEvent)) L.DomEvent.stopPropagation(e);
    });
    marker.on('dragend', () => {
      const ll = marker.getLatLng();
      act.current.moveParty(ll.lng, -ll.lat);
      // Außerhalb des Bildes losgelassen: die Marke springt an den Rand, wie sie gespeichert ist.
      const saved = live.current.map.party;
      if (saved) marker.setLatLng(toLatLng(saved.x, saved.y));
    });
    g.addLayer(marker);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.party, map.partyPinId, map.pins, tool, map.file, map.plain]);

  if (!canvas) {
    return (
      <div className="map-empty">
        <button type="button" className="map-empty-btn" disabled={busy} onClick={() => void chooseImage()}>
          <ImagePlus size={26} strokeWidth={1.5} />
          <span>{busy ? 'Lädt …' : 'Kartenbild wählen'}</span>
          <span className="muted small">Ein Bild deiner Karte (PNG, JPG, WebP). Danach setzt du Pins darauf.</span>
        </button>
        <button type="button" className="map-empty-btn" disabled={busy} onClick={() => commit(makePlain)}>
          <Square size={26} strokeWidth={1.5} />
          <span>Schlichte Karte anlegen</span>
          <span className="muted small">Eine ruhige Fläche ohne Bild – etwa für Räume, in die du Personen und Dinge setzt.</span>
        </button>
        {error && <p className="danger-text">{error}</p>}
      </div>
    );
  }

  /** Abschnitte eines Menüs in Einträge: feine Linie zwischen den Abschnitten, Überschrift, wo eine steht. */
  const toEntries = (sections: MapMenuSection[], entryOf: (item: MapMenuItem) => MenuEntry | null): MenuEntry[] => {
    const out: MenuEntry[] = [];
    for (const section of sections) {
      const entries = section.items.map(entryOf).filter((e): e is MenuEntry => e !== null);
      if (entries.length === 0) continue;
      if (out.length > 0) out.push('separator');
      if (section.heading) out.push({ heading: section.heading });
      out.push(...entries);
    }
    return out;
  };

  /** Rechtsklick auf die freie Karte. */
  const placeEntries = (): MenuEntry[] => {
    if (!placeMenu) return [];
    const { at, x, y } = placeMenu;
    const here: RouteEnd = { x, y, pinId: null, party: false };
    const routeShown = tool === 'route';
    const sections = emptyMapMenu({
      atTable: travel.atTable,
      canPaste: mapClipboard.get(ws) !== null,
      canRouteTo: (routeShown && ends.start !== null) || map.party !== null,
      canRouteBack: routeShown && routeCanStepBack(ends),
    });
    const kindIcon: Record<PinKind, ReactNode> = { place: <MapPinIcon size={14} />, person: <UserRound size={14} />, event: <CalendarDays size={14} />, thing: <Package size={14} /> };
    return toEntries(sections, (item) => {
      const kind = PIN_ITEM_KIND[item];
      if (kind) return { label: PIN_KIND_LABELS[kind], icon: kindIcon[kind], onSelect: () => addPinAt(x, y, { kind }) };
      switch (item) {
        case 'newPageHere':
          return {
            label: 'Neue Seite hier …',
            icon: <FilePlus size={14} />,
            onSelect: () => setPopup({ kind: 'name', at, title: 'Neue Seite hier', placeholder: 'Name der Seite', onSubmit: (title) => newPageAt(x, y, title) }),
          };
        case 'pinPageHere':
          return { label: 'Seite hier anpinnen …', icon: <Link2 size={14} />, onSelect: () => setPopup({ kind: 'page', at, title: 'Seite hier anpinnen', onPick: (p) => addPinAt(x, y, { pageId: p.id }) }) };
        case 'labelHere':
          return { label: 'Beschriftung hier', icon: <Type size={14} />, onSelect: () => addLabelAt(x, y) };
        case 'routeFrom':
          return { label: 'Route von hier', icon: <Compass size={14} />, onSelect: () => { setTool('route'); travel.setEnds(routeFromHere(ends, here, routeShown)); } };
        case 'routeTo':
          return { label: 'Route hierher', icon: <Compass size={14} />, hint: routeShown && ends.start ? undefined : 'von der Gruppe', onSelect: () => routeTo(here) };
        case 'routeBack':
          return { label: 'Letzten Punkt zurücknehmen', icon: <Compass size={14} />, hint: 'Rücktaste', onSelect: popRouteEnd };
        case 'measureHere':
          return { label: 'Hier messen', icon: <Ruler size={14} />, onSelect: () => { setTool('measure'); travel.setMeasure({ points: [[x, y]], done: false }); } };
        case 'partyHere':
          return { label: 'Gruppe hierher stellen', icon: <Flag size={14} />, hint: 'ohne Zeit', onSelect: () => { commit((m) => setParty(m, { x, y })); if (pageId) placePartyHere(ws, pageId, null); } };
        case 'passTime':
          return { label: 'Zeit verstreichen lassen …', icon: <Hourglass size={14} />, onSelect: () => timeMenu(at) };
        case 'paste':
          return { label: 'Einfügen', icon: <ClipboardPaste size={14} />, hint: 'Strg+V', onSelect: () => paste([x, y]) };
        case 'fitAll':
          return { label: 'Alles zeigen', icon: <Maximize size={14} />, onSelect: fit };
        default:
          return null;
      }
    });
  };

  /** Rechtsklick auf einen Pin, eine Form, eine Beschriftung – oder auf eine von mehreren gewählten. */
  const menuEntries = (): MenuEntry[] => {
    if (!menu) return [];
    const at = menu.at;
    const ids = (selection.includes(menu.id) ? selection : [menu.id]).filter((id) => objectById(map, id) !== null);
    const refs = ids.flatMap((id) => objectById(map, id) ?? []);
    const one = refs.length === 1 ? refs[0] : undefined;
    const ix = kinds();
    const linked = one ? linkedPage(one.object.id) : null;
    const pin = one?.type === 'pin' ? one.object : undefined;
    const shape = one?.type === 'shape' ? one.object : undefined;
    const pins = refs.flatMap((r) => (r.type === 'pin' ? [r.object] : []));
    const pinIds = pins.map((p) => p.id);
    const isPlace = pin !== undefined && pinKind(pin, ix) === 'place';
    const placeTab = pin && linked && isPlace ? placeMapTab(linked) : null;
    /** Öffnet ein Doppelklick die Seite (und nicht die Wahl „Karte anlegen“ eines Orts ohne Karte)? */
    const dblOpensPage = !isPlace;
    const way = pin ? travelWay(pin) : null;
    const pathEnds = shape?.kind === 'path' ? pathLinkEnds(map, shape.id, PATH_TO_LINK_PX / pixelScale()) : null;
    const synced = pin !== undefined && linked !== null && pin.sync;
    const pinRef: PinRef | null = pin && pageId !== undefined && tabId !== undefined ? { mapPageId: pageId, mapTabId: tabId, pinId: pin.id } : null;
    const scenesHere = pinRef ? scenesForPin(pinRef, ws.all(), ws.world, travel.atTable) : [];
    const menuContext: ObjectMenuContext = {
      atTable: travel.atTable,
      pins: pins.length,
      shapes: refs.filter((r) => r.type === 'shape').length,
      labels: refs.filter((r) => r.type === 'label').length,
      anyLinked: refs.some((r) => r.object.pageId !== null),
      single: one
        ? {
            type: one.type === 'shape' ? one.object.kind : one.type,
            hasPage: linked !== null,
            placeWithMap: placeTab !== null,
            canTravelHere: way !== null,
            canStandHere: pin !== undefined && map.partyPinId !== pin.id,
            inRoute: pin !== undefined && tool === 'route' && routeHasPin(ends, pin.id),
            canStage: pageId !== undefined && tabId !== undefined,
            scenesHere: scenesHere.length,
            pathToLink: pathEnds !== null,
          }
        : null,
    };
    const sections = objectMenu(menuContext);
    const groupsOf = new Set(refs.map((r) => r.object.groupId));
    const sameGroup = groupsOf.size === 1 ? [...groupsOf][0] : undefined;
    const colors = new Set(refs.map((r) => r.object.color));
    const sameColor = colors.size === 1 ? ([...colors][0] ?? null) : null;
    const many = ids.length > 1;

    const entryOf = (item: MapMenuItem): MenuEntry | null => {
      const kind = KIND_OF_ITEM[item];
      if (kind !== undefined) {
        const auto = pin ? autoPinKind(pin, ix) : null;
        const label = kind === null ? (auto ? `Automatisch (${PIN_KIND_LABELS[auto]})` : 'Automatisch') : PIN_KIND_LABELS[kind];
        return { label, checked: pins.length > 0 && pins.every((p) => p.kind === kind), onSelect: () => commit((m) => setPinsKind(m, pinIds, kind)) };
      }
      switch (item) {
        case 'editMenu':
          return { label: 'Bearbeiten …', icon: <Pencil size={14} />, hint: 'Art, Name, Farbe, Löschen', onSelect: () => subMenu(at, toEntries(objectEditMenu(menuContext), entryOf)) };
        case 'kind': {
          if (!pin) return null;
          const auto = autoPinKind(pin, ix);
          const now = pin.kind ?? auto;
          const kindItems: MapMenuItem[] = ['kindAuto', 'kindPlace', 'kindPerson', 'kindEvent', 'kindThing'];
          return {
            label: `Art: ${PIN_KIND_LABELS[now]}${pin.kind === null ? ' (automatisch)' : ''} …`,
            icon: <Shapes size={14} />,
            onSelect: () =>
              subMenu(at, [
                { heading: 'Art des Pins' },
                ...kindItems.flatMap((k): MenuEntry[] => {
                  const value = KIND_OF_ITEM[k];
                  if (value === undefined) return [];
                  const label = value === null ? `Automatisch (${PIN_KIND_LABELS[auto]})` : PIN_KIND_LABELS[value];
                  return [{ label, checked: pin.kind === value, onSelect: () => commit((m) => setPinsKind(m, [pin.id], value)) }];
                }),
              ]),
          };
        }
        case 'openMap':
          return linked && placeTab ? { label: 'Karte öffnen', icon: <MapIcon size={14} />, hint: 'Doppelklick', onSelect: () => onOpen(linked.id, { tabId: placeTab }) } : null;
        case 'openText':
          return linked ? { label: 'Text öffnen', icon: <FileText size={14} />, hint: 'Umschalt+Doppelklick', onSelect: () => onOpen(linked.id, { tabId: null }) } : null;
        case 'openPage':
          return linked ? { label: 'Seite öffnen', icon: <ArrowUpRight size={14} />, hint: dblOpensPage ? 'Doppelklick' : undefined, onSelect: () => onOpen(linked.id) } : null;
        case 'openBeside':
          return linked ? { label: 'Daneben öffnen', icon: <PanelRight size={14} />, hint: dblOpensPage ? 'Doppelklick' : undefined, onSelect: () => app.openPage(linked.id, { beside: true }) } : null;
        case 'mapOnTable':
          return linked && placeTab
            ? { label: 'Karte auf den Tisch legen', icon: <LayoutGrid size={14} />, hint: 'als eigene Fläche', onSelect: () => { flushEditors(); openOnTable(ws, mapRef(linked.id, placeTab), { activate: true }); } }
            : null;
        case 'newPageFrom':
          return one ? { label: pin ? 'Neue Seite aus diesem Pin' : 'Neue Seite daraus', icon: <FilePlus size={14} />, onSelect: () => pageFromObject(one) } : null;
        case 'linkPage':
          return one ? { label: 'Mit Seite verknüpfen …', icon: <Link2 size={14} />, onSelect: () => setPopup({ kind: 'page', at, title: 'Mit Seite verknüpfen', onPick: (p) => linkTo(one, p.id) }) } : null;
        case 'unlink':
          return { label: 'Verknüpfung lösen', icon: <Link2Off size={14} />, onSelect: () => unlink(ids) };
        case 'sceneHere': {
          if (!pin) return null;
          const name = kindName(ws.story.kindNames, 'scene');
          return {
            label: `${name} hier anlegen …`,
            icon: <PageIcon name={KIND_ICONS.scene} size={14} />,
            onSelect: () => setPopup({ kind: 'name', at, title: `${name} an diesem Ort`, placeholder: 'Name (leer: Ohne Titel)', allowEmpty: true, onSubmit: (title) => sceneAt(pin.id, title) }),
          };
        }
        case 'stageHere':
          return pinRef
            ? {
                label: `${kindName(ws.story.kindNames, 'scene')} hier spielen lassen …`,
                icon: <MapPinIcon size={14} />,
                hint: 'vorhandene Seite',
                onSelect: () => setPopup({ kind: 'stage', at, title: 'Hier spielen lassen', pin: pinRef, onPick: (p) => stageAt(app, p.id, pinRef) }),
              }
            : null;
        case 'scenesHere':
          return scenesHere.length > 0
            ? {
                label: `Spielt hier (${scenesHere.length}) …`,
                icon: <PageIcon name={KIND_ICONS.scene} size={14} />,
                onSelect: () =>
                  subMenu(at, [
                    { heading: 'Spielt hier' },
                    ...scenesHere.map((s): MenuEntry => ({
                      label: displayTitle(s.page),
                      icon: <PageIcon name={storyIcon(s.page)} size={14} />,
                      hint: [s.page.playState !== null ? playStateLabel(s.page.playState) : null, s.timeText].filter((t) => t !== null).join(' · ') || undefined,
                      // Am Tisch daneben öffnen – sonst würde eine Seite mit eigener Karte die Karte hier ersetzen.
                      onSelect: () => (travel.atTable ? app.openPage(s.page.id) : onOpen(s.page.id)),
                    })),
                  ]),
              }
            : null;
        case 'whoIsHere':
          return linked ? { label: 'Wer ist hier?', icon: <Users size={14} />, onSelect: () => subMenu(at, [{ heading: `In „${displayTitle(linked)}“` }, ...whoEntries(linked.id)]) } : null;
        case 'rename': {
          if (!one) return null;
          if (synced && linked) {
            return { label: 'Seite umbenennen …', icon: <Pencil size={14} />, onSelect: () => setPopup({ kind: 'name', at, title: 'Seite umbenennen', placeholder: 'Titel der Seite', initial: linked.title, onSubmit: (t) => renamePage(linked, t) }) };
          }
          const id = one.object.id;
          if (one.type === 'label') {
            return { label: 'Text ändern …', icon: <Pencil size={14} />, onSelect: () => setPopup({ kind: 'name', at, title: 'Text der Beschriftung', placeholder: 'Text', initial: one.object.text, allowEmpty: true, onSubmit: (text) => commit((m) => changeLabel(m, id, { text })) }) };
          }
          const initial = one.object.name;
          const change = (name: string) => commit((m) => (one.type === 'pin' ? changePin(m, id, { name }) : changeShape(m, id, { name })));
          return { label: 'Umbenennen …', icon: <Pencil size={14} />, onSelect: () => setPopup({ kind: 'name', at, title: 'Umbenennen', placeholder: 'Name', initial, allowEmpty: true, onSubmit: change }) };
        }
        case 'icon': {
          if (!pin) return null;
          const view = pinView(pin, getPage);
          if (synced && linked) {
            return { label: 'Seitensymbol ändern …', icon: <PageIcon name={view.icon} size={14} />, onSelect: () => setPopup({ kind: 'icon', at, current: linked.icon, onPick: (icon) => setPageIcon(linked, icon) }) };
          }
          return { label: 'Symbol ändern …', icon: <PageIcon name={view.icon} size={14} />, onSelect: () => setPopup({ kind: 'icon', at, current: pin.icon, onPick: (icon) => commit((m) => changePin(m, pin.id, { icon })) }) };
        }
        case 'group':
          return { label: 'In Gruppe …', icon: <Layers size={14} />, onSelect: () => subMenu(at, groupEntries(at, ids, sameGroup)) };
        case 'color':
          return { label: 'Farbe …', icon: <span className="menu-swatch" style={{ background: sameColor ?? 'transparent' }} />, onSelect: () => subMenu(at, colorEntries(ids, sameColor)) };
        case 'connect':
          return pin ? { label: 'Verbinden mit …', icon: <Waypoints size={14} />, hint: 'dann einen Pin anklicken', onSelect: () => { setTool('link'); setLinkFrom(pin.id); } } : null;
        case 'routeOut':
          return pin ? { label: 'Aus der Route nehmen', icon: <Compass size={14} />, onSelect: () => travel.setEnds(removePinPoint(ends, pin.id)) } : null;
        case 'travelHere':
          return pin
            ? {
                label: 'Hierhin reisen',
                icon: <Compass size={14} />,
                hint: way === 'crawl' ? 'über die Verbindungen' : way === 'transit' ? 'auch über andere Karten' : 'von der Gruppe',
                onSelect: () => {
                  if (way === 'transit') {
                    if (pageId !== undefined && tabId !== undefined && transitToPin(ws, pageId, tabId, pin.id)) onSelect([]);
                  } else if (way === 'crawl') {
                    if (routeToPin(map, travel, pin.id)) onSelect([]);
                  } else {
                    // Ohne Verbindungen: eine Route von der Gruppe zum Pin – die rechte Fläche bietet dann die Reise an.
                    const start = partyEnd();
                    if (!start) return;
                    onSelect([]);
                    setTool('route');
                    travel.setEnds({ start, end: { x: pin.x, y: pin.y, pinId: pin.id, party: false } });
                  }
                },
              }
            : null;
        case 'partyToPin':
          return pin ? { label: 'Gruppe hierher stellen', icon: <Flag size={14} />, hint: 'ohne Zeit', onSelect: () => { commit((m) => setPartyAtPin(m, pin.id)); if (pageId) placePartyHere(ws, pageId, pin); } } : null;
        case 'entrance':
          return pin ? { label: pin.entrance ? 'Kein Eingang mehr' : 'Eingang dieser Karte', icon: <DoorOpen size={14} />, onSelect: () => commit((m) => setEntrance(m, pin.id, !pin.entrance)) } : null;
        case 'passTime':
          return { label: 'Zeit verstreichen lassen …', icon: <Hourglass size={14} />, onSelect: () => timeMenu(at) };
        case 'measureInfo':
          return shape ? { label: shapeMeasureText(shape, map.scale), icon: <Ruler size={14} />, disabled: true, onSelect: () => undefined } : null;
        case 'dashed':
          return shape ? { label: 'Gestrichelt', checked: shape.dashed, onSelect: () => commit((m) => changeShape(m, shape.id, { dashed: !shape.dashed })) } : null;
        case 'editPoints':
          return shape
            ? {
                label: 'Punkte bearbeiten',
                icon: <Spline size={14} />,
                hint: 'ziehen, Rechtsklick entfernt',
                onSelect: () => {
                  setTool('select');
                  onSelect([shape.id]);
                  const pts = shape.points.map(([px, py]) => toLatLng(px, py));
                  if (pts.length > 0) lmap.current?.flyToBounds(L.latLngBounds(pts), { padding: [80, 80], maxZoom: Math.max(lmap.current.getZoom(), 1), duration: 0.6 });
                },
              }
            : null;
        case 'placeHere': {
          const [sx, sy] = menu.spot;
          return { label: 'Hier anlegen …', icon: <FilePlus size={14} />, hint: 'Seite, Pin, Einfügen', onSelect: () => setPlaceMenu({ at, x: sx, y: sy }) };
        }
        case 'toLink':
          return shape && pathEnds
            ? {
                label: 'In Verbindung umwandeln',
                icon: <Waypoints size={14} />,
                hint: 'Pointcrawl',
                onSelect: () => {
                  onSelect([]);
                  commit((m) => pathToLink(m, shape.id, PATH_TO_LINK_PX / pixelScale(), makeId()) ?? m);
                },
              }
            : null;
        case 'copy':
          return { label: 'Kopieren', icon: <ClipboardCopy size={14} />, hint: 'Strg+C', onSelect: () => copy(ids) };
        case 'duplicate':
          return { label: 'Duplizieren', icon: <Copy size={14} />, hint: 'Strg+D', onSelect: () => duplicate(ids) };
        case 'delete':
          return { label: many ? `${ids.length} Objekte löschen` : 'Löschen', icon: <Trash size={14} />, hint: 'Entf', danger: true, onSelect: () => removeSelected(ids) };
        default:
          return null;
      }
    };
    return toEntries(sections, entryOf);
  };

  // Am Spieltisch eine schlanke Leiste: Zeigen, Messen, Route. Die Zeichenwerkzeuge liegen hinter „…“ (oder stehen,
  // solange eines gewählt ist); „Karte ersetzen“ gehört zum Vorbereiten.
  const slim = travel.atTable;
  const showDraw = !slim || drawOpen || DRAW_TOOLS.includes(tool);
  const toolButton = (id: Tool, title: string, icon: ReactNode) => (
    <button type="button" className={tool === id ? 'on' : ''} title={title} aria-pressed={tool === id} onMouseDown={(e) => e.preventDefault()} onClick={() => setTool(tool === id ? 'select' : id)}>
      {icon}
    </button>
  );
  // Am Tisch auf einer Karte mit Verbindungen beginnt die Reise bei der Gruppe (oder am Eingang): ein Klick genügt.
  const crawlFrom = tool === 'route' && travel.atTable && !ends.start && !ends.end ? crawlStart(map) : null;
  const hint =
    tool === 'link' && linkNote !== null
      ? linkNote
      : crawlFrom !== null
      ? `Klick auf einen Pin: das Ziel – die Reise beginnt ${map.party && map.partyPinId === crawlFrom ? 'bei der Gruppe' : 'am Eingang'} · Klick daneben: eigener Start · Esc: leeren`
      : tool === 'route' && routeCanStepBack(ends)
      ? travelBuilding('route', measure, ends, { atTable: travel.atTable })
        ? 'Weitere Punkte anklicken – Rechtsklick nimmt den letzten zurück · Esc: neu ansetzen'
        : 'Weitere Punkte anklicken – Rücktaste nimmt den letzten zurück, Rechtsklick auf einen Pin der Route nimmt ihn heraus · Esc: neu ansetzen'
      : HINTS[tool];
  const bar = zoomLevel === null ? null : scaleBar(map.scale, Math.pow(2, -zoomLevel), SCALE_BAR_MAX);

  return (
    <div
      ref={stage}
      className={`map-stage tool-${tool}`}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(PAGE_DRAG_TYPE);
        const m = lmap.current;
        const dropped = id ? ws.get(id) : undefined;
        if (!m || !dropped) return;
        e.preventDefault();
        const ll = m.mouseEventToLatLng(e.nativeEvent);
        const at = clampToMap(map, ll.lng, -ll.lat);
        const pin = newPin({ id: makeId(), x: at.x, y: at.y, pageId: dropped.id });
        commit((mm) => addPinShown(mm, pin, kindIndex(ws.all(), ws.events)));
        // Beim Messen und bei der Route ist nichts gewählt – der neue Pin beendet das Werkzeug.
        if (travelTool) setTool('select');
        onSelect([pin.id]);
      }}
    >
      <div ref={el} className="map-canvas" />
      <div ref={boxEl} className="map-box" hidden />
      {hint && <div className="map-hint">{hint}</div>}
      {topBar}
      <div className="map-tools" role="toolbar" aria-label="Kartenwerkzeuge">
        {onToggleList && (
          <>
            <button type="button" className={listOpen ? 'on' : ''} title="Liste der Kartenobjekte" aria-pressed={listOpen} onMouseDown={(e) => e.preventDefault()} onClick={onToggleList}>
              <List size={16} />
            </button>
            <span className="map-tools-sep" />
          </>
        )}
        {toolButton('select', 'Zeigen und auswählen (Esc) – Klick wählt, Umschalt-Ziehen wählt mehrere, Doppelklick öffnet die Seite', <MousePointer2 size={16} />)}
        {showDraw && (
          <>
            {toolButton('pin', 'Pin setzen – auf die Karte klicken', <MapPinIcon size={16} />)}
            {toolButton('label', 'Beschriftung setzen – auf die Karte klicken, Text rechts eintippen', <Type size={16} />)}
            {toolButton('region', 'Fläche zeichnen – Klick setzt Punkte, Rechtsklick nimmt den letzten zurück, Klick auf den ersten Punkt oder Enter schließt', <Pentagon size={16} />)}
            {toolButton('path', 'Weg zeichnen – Klick setzt Punkte, Rechtsklick nimmt den letzten zurück, Doppelklick oder Enter beendet', <Spline size={16} />)}
            {toolButton('link', 'Verbinden – erst einen Pin anklicken, dann den nächsten: Verbindung für einen Pointcrawl; Klicks dazwischen setzen Knickpunkte wie bei einem Weg', <Waypoints size={16} />)}
          </>
        )}
        {toolButton('measure', 'Messen (M) – Klick setzt Punkte einer Strecke, Doppelklick oder Enter beendet sie, Rechtsklick nimmt den letzten Punkt zurück; hier wird auch der Maßstab geeicht', <Ruler size={16} />)}
        {toolButton('route', 'Route – erst den Start anklicken, dann das Ziel (auch Pins); die Route folgt den eingezeichneten Wegen und zeigt Strecke und Reisedauer', <Compass size={16} />)}
        {showDraw && (
          <>
            <button type="button" className={locked ? 'on' : ''} title="Werkzeug festhalten: mehrere Objekte hintereinander setzen" aria-pressed={locked} onMouseDown={(e) => e.preventDefault()} onClick={() => setLocked(!locked)}>
              <Lock size={14} />
            </button>
          </>
        )}
        {slim && (
          <button type="button" className={drawOpen ? 'on' : ''} title={drawOpen ? 'Zeichenwerkzeuge ausblenden' : 'Zeichenwerkzeuge zeigen: Pin, Beschriftung, Fläche, Weg, Verbinden'} aria-pressed={drawOpen} onMouseDown={(e) => e.preventDefault()} onClick={() => setDrawOpen(!drawOpen)}>
            <Ellipsis size={16} />
          </button>
        )}
        <span className="map-tools-sep" />
        <button type="button" title="Alles zeigen" onMouseDown={(e) => e.preventDefault()} onClick={fit}>
          <Maximize size={15} />
        </button>
        {!slim && (
          <>
            <button type="button" className="map-tools-text" title="Anderes Bild für diese Karte – Pins, Wege und Beschriftungen ziehen anteilig mit" disabled={busy} onClick={() => void chooseImage()}>
              <Replace size={15} /> <span>{map.file ? 'Karte ersetzen' : 'Bild einsetzen'}</span>
            </button>
          </>
        )}
      </div>
      {bar && (
        <div className="map-scale" title="Maßstab der Karte">
          <span className="map-scale-bar" style={{ width: bar.screenWidth }} />
          <span>{bar.label}</span>
        </div>
      )}
      {error && <p className="map-error danger-text">{error}</p>}
      {menu && <Menu at={menu.at} entries={menuEntries()} onClose={() => setMenu(null)} />}
      {linkMenu && (
        <Menu
          at={linkMenu.at}
          entries={[
            ...lineMenuEntry(linkMenu.id, linkMenu.at),
            ...(map.links.find((l) => l.id === linkMenu.id)?.points.length
              ? [{ label: 'Gerade machen', icon: <Waypoints size={14} />, hint: 'ohne Knickpunkte', onSelect: () => commit((m) => changeLink(m, linkMenu.id, { points: [] })) }]
              : []),
            { label: 'Verbindung löschen', icon: <Trash size={14} />, danger: true, hint: 'Entf', onSelect: () => {
              onSelect([]);
              commit((m) => removeLink(m, linkMenu.id));
            } },
          ]}
          onClose={() => setLinkMenu(null)}
        />
      )}
      {placeMenu && <Menu at={placeMenu.at} entries={placeEntries()} onClose={() => setPlaceMenu(null)} />}
      {popup?.kind === 'menu' && <Menu at={popup.at} entries={popup.entries} onClose={() => setPopup(null)} />}
      {popup?.kind === 'name' && (
        <NamePrompt at={popup.at} title={popup.title} placeholder={popup.placeholder} initial={popup.initial} allowEmpty={popup.allowEmpty} onSubmit={popup.onSubmit} onClose={() => setPopup(null)} />
      )}
      {popup?.kind === 'page' && <PagePrompt at={popup.at} title={popup.title} onPick={popup.onPick} onClose={() => setPopup(null)} />}
      {popup?.kind === 'stage' && <StagePrompt at={popup.at} title={popup.title} pin={popup.pin} onPick={popup.onPick} onClose={() => setPopup(null)} />}
      {popup?.kind === 'icon' && <IconPicker at={popup.at} current={popup.current} onPick={popup.onPick} onClose={() => setPopup(null)} />}
      {popup?.kind === 'duration' && <DurationDialog onPass={(minutes) => passTime(ws, minutes)} onClose={() => setPopup(null)} />}
      {offer && (
        <Menu
          at={offer.at}
          entries={[
            { heading: 'Dieser Ort hat noch keine Karte' },
            { label: 'Schlichte Karte anlegen', icon: <Square size={14} />, hint: 'ohne Bild', onSelect: () => void addPlaceMap(offer.pageId, false) },
            { label: 'Karte einfügen …', icon: <ImagePlus size={14} />, hint: 'Bild wählen', onSelect: () => void addPlaceMap(offer.pageId, true) },
            'separator',
            { label: 'Seite öffnen', icon: <FileText size={14} />, onSelect: () => onOpen(offer.pageId) },
          ]}
          onClose={() => setOffer(null)}
        />
      )}
      {partyMenu && (
        <Menu
          at={partyMenu}
          entries={[{ label: 'Marke entfernen', icon: <Trash size={14} />, onSelect: () => commit((m) => setParty(m, null)) }]}
          onClose={() => setPartyMenu(null)}
        />
      )}
    </div>
  );
}

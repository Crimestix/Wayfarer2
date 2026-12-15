/**
 * Messen und Reisen auf der Karte: der gemeinsame Stand von Karte und rechter Fläche (Werkzeug,
 * gemessene Strecke, Start und Ziel der Route, angetretene Reise) und die beiden Flächen dazu.
 * Gerechnet wird in `domain/travel`; die Route selbst wird nicht gespeichert.
 */
import { keyLabel } from '../domain/keys';
import { Compass, Flag, Ruler, Undo2, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { formatMeasure, isObjectVisible, pinView, setPartyAtPin, shapeName, type MapPin, type MapShape, type PageMap } from '../domain/map';
import { chainPinPath, crawlChain, crawlStart, linkLegRoute, pinPath, timeWeight, type ChainPath } from '../domain/pointcrawl';
import { chainPoints, chainRoute, NO_ENDS, setStartPoint, viaText, type ChainRoute, type RouteEnds, type RoutePoint } from '../domain/routeChain';
import { historyStep, journeyUndone, takeBackParts, type JourneyPart } from '../domain/journeyParts';
import { displayTitle } from '../domain/pages';
import {
  buildNetwork, CUSTOM_MODE_ID, customMode, formatDuration, journeyRecord, knownUnit, lengthInUnits, MAP_UNITS, measureLine, routeSteps,
  setParty, setScale, startJourney, TRAVEL_MODES, travelMinutes, travelMode, UNIT_LABELS,
  type MapUnit, type RoadNetwork, type RouteStep, type TravelMode,
} from '../domain/travel';
import { readLocal, useWorkspace, writeLocal } from './context';
import type { Workspace } from '../storage/workspace';
import { linkText } from '../domain/pointcrawl';
import { passWorld, takeBackWorld } from './tableOps';
import { mapVisit, visitJourney, type MapCommit } from './useMapHistory';
import { setTransitTrip, TransitPicker } from './MapTransit';

/** `link`: Pins verbinden (Pointcrawl). */
export type MapTool = 'select' | 'pin' | 'label' | 'region' | 'path' | 'link' | 'measure' | 'route';
type XY = [number, number];

/** Gemessene Strecke; `done`: beendet (Doppelklick/Enter) – der nächste Klick beginnt eine neue. */
export interface MeasureState {
  points: XY[];
  done: boolean;
}

/** Ein Punkt der Route (Start, Zwischenpunkt oder Ziel): eine Stelle, ein Pin oder die Gruppenmarke. */
export type RouteEnd = RoutePoint;
/** Start, Zwischenpunkte und Ziel (`domain/routeChain`). */
export type { RouteEnds };

/**
 * Eine eben angetretene Reise – für die Meldung und „Zurücknehmen“. Eine Reise über die Verbindungen, die an einer
 * Szene hielt und weiterging, hat mehrere Stücke; zurückgenommen wird sie als Ganzes (`domain/journeyParts`).
 */
export interface JourneyDone {
  text: string;
  parts: JourneyPart[];
}

/** Gilt (noch) ein Stück dieser Reise? */
export const journeyLive = (j: JourneyDone | null): j is JourneyDone => j !== null && !journeyUndone(j.parts);

/**
 * Reise über die Verbindungen (Pointcrawl), die gerade unterwegs ist: angehalten an einem Pin, an dem eine Szene
 * wartet, oder angekommen. Nur angezeigt, nie gespeichert.
 */
export interface TripStop {
  /** Pin, an dem die Gruppe jetzt steht. */
  pinId: string;
  /** Ziel der ganzen Reise. */
  destPinId: string;
  /** Was von der Route noch zu gehen ist: dieser Pin, die übrigen Zwischenpunkte, das Ziel (fehlt: geradewegs zum Ziel). */
  rest?: string[];
  /** Szenen, die dort warten. */
  sceneIds: string[];
  arrived: boolean;
}

export interface MapTravelState {
  /**
   * Die Karte liegt am Spieltisch: „Route“ ist dort das voreingestellte Werkzeug, die Reise heißt
   * „Zeit verstreichen lassen“, und die rechte Fläche zeigt keine Seitenvorschau (die Seite öffnet daneben).
   */
  atTable: boolean;
  /**
   * Am Spieltisch gibt es nur eine Ansicht in der Mitte (der Tisch mit Ort und Mitschrift, `LiveDesk`): nichts öffnet
   * „daneben“, und keine Karte kommt als eigene Fläche auf den Tisch.
   */
  oneView: boolean;
  tool: MapTool;
  setTool: (tool: MapTool) => void;
  measure: MeasureState;
  setMeasure: (measure: MeasureState) => void;
  /** Start, Zwischenpunkte und Ziel, wie sie jetzt gelten (ein Pin oder die Gruppenmarke mit ihrer jetzigen Stelle). */
  ends: RouteEnds;
  /** Dieselben Punkte der Reihe nach. */
  points: RouteEnd[];
  setEnds: (ends: RouteEnds) => void;
  /** Wegenetz der Karte – für die Vorschau der Route unter der Maus. */
  network: RoadNetwork | null;
  /** Route vom Start über die Zwischenpunkte zum Ziel, sobald beide stehen. */
  route: ChainRoute | null;
  /** Weg über die Verbindungen (Pointcrawl), wenn alle Punkte Pins sind und Stück für Stück einer hinführt. */
  crawl: ChainPath | null;
  /** Reise über die Verbindungen: Halt oder Ankunft (siehe `TripStop`). */
  trip: TripStop | null;
  setTrip: (trip: TripStop | null) => void;
  /** Zählt hoch, wenn die Fortbewegung gewechselt wird – damit Dauern überall neu gerechnet werden. */
  paceTick: number;
  touchPace: () => void;
  /** Was für Route und Wegpunkte zählt: alles außer ausgeblendeten Gruppen. */
  visible: (obj: MapShape | MapPin) => boolean;
  journey: JourneyDone | null;
  setJourney: (journey: JourneyDone | null) => void;
  /** Werkzeug, Messung und Route ablegen (Wechsel des Reiters) – die letzte Reise bleibt gemerkt. */
  rest: () => void;
  /**
   * Nach Strg+Z / Strg+Y auf der Karte: ist die Gruppenmarke dabei über die letzte Reise gesprungen,
   * gehen Zeit und Ort der Gruppe mit.
   */
  afterHistoryStep: (partyBefore: XYPoint | null, partyAfter: XYPoint | null) => void;
}

type XYPoint = { x: number; y: number };

const NO_MEASURE: MeasureState = { points: [], done: false };

interface Stored {
  scope: string;
  tool: MapTool;
  measure: MeasureState;
  ends: RouteEnds;
  trip: TripStop | null;
  paceTick: number;
}

const fresh = (scope: string, tool: MapTool = 'select'): Stored => ({ scope, tool, measure: NO_MEASURE, ends: NO_ENDS, trip: null, paceTick: 0 });

/** Ein Pin oder die Gruppenmarke kann seit dem Klick gewandert oder verschwunden sein. */
function currentEnd(map: PageMap, end: RouteEnd | null): RouteEnd | null {
  if (!end) return null;
  if (end.party) return map.party ? { ...end, x: map.party.x, y: map.party.y } : { ...end, party: false };
  if (end.pinId === null) return end;
  const pin = map.pins.find((p) => p.id === end.pinId);
  return pin ? { ...end, x: pin.x, y: pin.y } : { ...end, pinId: null };
}

/**
 * Stand fürs Messen und Reisen einer Karte. `scope` benennt Seite und Reiter – auf einer anderen
 * Karte beginnt alles neu. `atTable`: die Karte liegt am Spieltisch (siehe `MapTravelState.atTable`).
 *
 * Die letzte Reise gehört der Karte, nicht der Ansicht (`mapVisit`): zeigen zwei Flächen am Tisch
 * dieselbe Karte, kennen beide sie – Strg+Z in der einen nimmt Zeit und Ort auch dann mit zurück,
 * wenn die Reise in der anderen angetreten wurde.
 */
export function useMapTravel(map: PageMap | undefined, scope: string, opts: { atTable?: boolean; oneView?: boolean } = {}): MapTravelState {
  const ws = useWorkspace();
  const atTable = opts.atTable === true;
  const oneView = atTable && opts.oneView === true;
  const first: MapTool = atTable ? 'route' : 'select';
  const [stored, setStored] = useState<Stored>(() => fresh(scope, first));
  const st = stored.scope === scope ? stored : fresh(scope, first);
  const patch = (p: Partial<Stored>) => setStored((cur) => ({ ...(cur.scope === scope ? cur : fresh(scope, first)), ...p }));
  const [, redraw] = useState(0);
  const setJourney = (journey: JourneyDone | null) => {
    mapVisit(ws, scope).journey = journey;
    redraw((n) => n + 1);
  };

  const shapes = map?.shapes;
  const groups = map?.groups;
  const pins = map?.pins;
  const party = map?.party;
  const visible = useMemo(() => {
    const g = { groups: groups ?? [] };
    return (obj: MapShape | MapPin) => isObjectVisible(g, obj, 0, { ignoreZoom: true });
  }, [groups]);
  const network = useMemo(() => (shapes ? buildNetwork({ shapes }, { visible }) : null), [shapes, visible]);
  const ends = useMemo<RouteEnds>(() => {
    if (!map) return NO_ENDS;
    // Früher gab es nur Start und Ziel – fehlen die Zwischenpunkte, sind es keine.
    const via = (st.ends.via ?? []).map((p) => currentEnd(map, p)).filter((p): p is RouteEnd => p !== null);
    return { start: currentEnd(map, st.ends.start), via, end: currentEnd(map, st.ends.end) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.ends, pins, party]);
  const points = useMemo(() => chainPoints(ends), [ends]);
  const links = map?.links;
  const scale = map?.scale;
  const partyPinId = map?.partyPinId;
  // Jedes Stück für sich: von Pin zu Pin über die Verbindungen (wie bei einem einzelnen Ziel), sonst entlang der Wege
  // oder geradeaus – so folgt eine Route mit einem freien Punkt dazwischen trotzdem den Verbindungen.
  const route = useMemo(() => {
    if (!shapes || !pins || !network) return null;
    const m = { pins, links: links ?? [], scale: scale ?? null, party: party ?? null, partyPinId: partyPinId ?? null };
    // Feste Zeiten an Verbindungen: dann zählt die Dauer statt der Länge (`timeWeight`).
    const weight = timeWeight(m, currentTravelMode());
    const viaLinks = m.links.length > 0 ? (a: RouteEnd, b: RouteEnd) => linkLegRoute(m, a, b, { usable: visible, timed: weight }) : undefined;
    return chainRoute({ shapes, pins }, points, { network, visible }, viaLinks);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, pins, links, scale, party, partyPinId, network, visible, points, st.paceTick]);
  const crawl = useMemo(() => {
    if (!pins || !links || links.length === 0) return null;
    const m = { pins, links, scale: scale ?? null, party: party ?? null, partyPinId: partyPinId ?? null };
    const chain = crawlChain(m, points);
    return chain ? chainPinPath(m, chain, { usable: visible, timed: timeWeight(m, currentTravelMode()) }) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, links, scale, party, partyPinId, points, visible, st.paceTick]);

  return {
    atTable,
    oneView,
    tool: st.tool,
    setTool: (tool) => patch({ tool }),
    measure: st.measure,
    setMeasure: (measure) => patch({ measure }),
    ends,
    points,
    // Ein neues Ziel beginnt eine neue Reise: Halt oder Ankunft der vorigen gelten dann nicht mehr.
    // Eine Reise über das Netz (`MapTransit`) endet dann auch – sonst verdeckte ihre Leiste die neue.
    setEnds: (next) => {
      if (next.end !== null) setTransitTrip(ws, null);
      patch(next.end !== null ? { ends: next, trip: null } : { ends: next });
    },
    network,
    route,
    crawl,
    trip: st.trip,
    setTrip: (trip) => {
      if (trip !== null) setTransitTrip(ws, null);
      patch({ trip });
    },
    paceTick: st.paceTick,
    touchPace: () => patch({ paceTick: st.paceTick + 1 }),
    visible,
    journey: visitJourney(ws, scope),
    setJourney,
    rest: () => {
      if (st.tool !== 'select' || st.measure.points.length > 0 || st.ends.start || st.ends.end || st.trip) patch({ tool: 'select', measure: NO_MEASURE, ends: NO_ENDS, trip: null });
    },
    afterHistoryStep: (before, after) => {
      const j = visitJourney(ws, scope);
      if (!j) return;
      const world = ws.world;
      const step = historyStep(world, j.parts, before, after);
      if (!step) return;
      if (step.world !== world) {
        if (step.back) takeBackWorld(ws, step.world);
        else ws.setWorld(step.world);
      }
      setJourney({ ...j, parts: step.parts });
      // Halt oder Ankunft gelten nicht mehr, sobald ein Stück zurückgeht.
      if (st.trip && step.back) patch({ trip: null });
    },
  };
}

/**
 * Die letzte Reise auf dieser Karte zurücknehmen: Zeit und Ort der Gruppe wie davor, die Gruppenmarke zurück – auf
 * ihren alten Pin, wenn sie auf einem stand. Die Marke geht nur zurück, wenn sie noch dort steht, wo die Reise sie
 * hingestellt hat.
 */
export function takeBackLastJourney(ws: Workspace, map: PageMap, travel: MapTravelState, commit: MapCommit): void {
  const journey = travel.journey;
  if (!journeyLive(journey)) return;
  const r = takeBackParts(ws.world, journey.parts, map, (id) => map.pins.some((p) => p.id === id));
  if (r.world !== ws.world) takeBackWorld(ws, r.world);
  const back = r.party;
  if (back !== null) commit((m) => ('pinId' in back ? setPartyAtPin(m, back.pinId) : setParty(m, back.point)));
  // Gemerkt bleibt sie: nimmt Strg+Z diesen Schritt zurück, gelten Zeit und Ort der Reise wieder.
  travel.setJourney({ ...journey, parts: r.parts });
  // Halt oder Ankunft gelten nicht mehr.
  travel.setTrip(null);
}

/**
 * „Hierhin reisen“: Route über die Verbindungen von der Gruppe (oder dem Eingang) zu diesem Pin – die Leiste oben auf
 * der Karte fragt dann nach (`MapTrip`). false, wenn kein Weg hinführt.
 */
export function routeToPin(map: PageMap, travel: MapTravelState, pinId: string): boolean {
  const from = crawlStart(map);
  const fromPin = from !== null ? map.pins.find((p) => p.id === from) : undefined;
  const to = map.pins.find((p) => p.id === pinId);
  if (!fromPin || !to || fromPin.id === to.id || !pinPath(map, fromPin.id, to.id, { usable: travel.visible })) return false;
  const start: RouteEnd =
    map.party && map.partyPinId === fromPin.id ? { x: map.party.x, y: map.party.y, pinId: null, party: true } : { x: fromPin.x, y: fromPin.y, pinId: fromPin.id, party: false };
  travel.setTool('route');
  travel.setEnds({ start, end: { x: to.x, y: to.y, pinId: to.id, party: false } });
  return true;
}

// ---------------------------------------------------------------- Gemeinsame Bausteine

function Head({ icon, title, onClose }: { icon: ReactNode; title: string; onClose: () => void }) {
  return (
    <div className="pin-head">
      <span className="pin-icon-btn travel-icon">{icon}</span>
      <span className="pin-title plain">{title}</span>
      <button type="button" className="icon-btn" title="Werkzeug verlassen (Esc)" onClick={onClose}>
        <X size={16} />
      </button>
    </div>
  );
}

/** Zahl aus einem Eingabefeld (Komma oder Punkt) – oder null, wenn dort keine brauchbare steht. */
function parseNumber(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

function UnitSelect({ value, units = MAP_UNITS, onChange }: { value: MapUnit; units?: readonly MapUnit[]; onChange: (unit: MapUnit) => void }) {
  return (
    <select className="input small travel-unit" value={value} aria-label="Einheit" onChange={(e) => onChange(e.target.value as MapUnit)}>
      {units.map((u) => (
        <option key={u} value={u}>{UNIT_LABELS[u]}</option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------- Messen

/** „Diese Strecke ist … [Zahl] [Einheit] – Eichen“: legt den Maßstab der Karte aus der gemessenen Strecke fest. */
function CalibrateForm({ pixels, commit, onDone, focus = false }: { pixels: number; commit: MapCommit; onDone?: () => void; focus?: boolean }) {
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<MapUnit>(() => readLocal<MapUnit>('wf2:map-unit', 'km'));
  const value = parseNumber(amount);
  const ok = value !== null && pixels > 0;
  return (
    <form
      className="travel-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        writeLocal('wf2:map-unit', unit);
        commit((m) => setScale(m, { perPixel: value / pixels, unit }));
        setAmount('');
        onDone?.();
      }}
    >
      <span>Diese Strecke ist</span>
      <input className="input small travel-number" inputMode="decimal" placeholder="Länge" aria-label="Länge der Strecke" value={amount} autoFocus={focus} onChange={(e) => setAmount(e.target.value)} />
      <UnitSelect value={unit} onChange={setUnit} />
      <button type="submit" className="btn primary" disabled={!ok}>
        Eichen
      </button>
    </form>
  );
}

export function MeasurePanel({ map, travel, commit }: { map: PageMap; travel: MapTravelState; commit: MapCommit }) {
  const [again, setAgain] = useState(false);
  const { points } = travel.measure;
  const measured = measureLine(points, map.scale);
  const hasLine = points.length >= 2 && measured.pixels > 0;

  return (
    <div className="map-side-body">
      <Head icon={<Ruler size={20} strokeWidth={2.1} />} title="Messen" onClose={() => travel.setTool('select')} />

      {hasLine && measured.text !== null && (
        <div className="pin-measures">
          <span className="pin-measure">
            <span className="pin-label">Strecke</span> {measured.text}
          </span>
        </div>
      )}
      {!hasLine && (
        <p className="pin-help">
          Klicke auf die Karte, um eine Strecke zu messen – auch über mehrere Punkte. Doppelklick oder Enter beendet die Strecke, Rechtsklick nimmt den letzten Punkt zurück.
        </p>
      )}

      {map.scale === null ? (
        <div className="pin-section">
          <span className="pin-label">Maßstab eichen</span>
          {hasLine ? (
            // Ohne Sprung ins Feld: solange gemessen wird, gehören Enter, Rücktaste, Esc und M der Strecke.
            <CalibrateForm pixels={measured.pixels} commit={commit} />
          ) : (
            <p className="pin-help">Die Karte hat noch keinen Maßstab. Miss eine Strecke, deren Länge du kennst – danach trägst du die Länge hier ein.</p>
          )}
        </div>
      ) : (
        <div className="pin-section">
          <span className="pin-label">Maßstab</span>
          {again && hasLine ? (
            <CalibrateForm pixels={measured.pixels} commit={commit} onDone={() => setAgain(false)} focus />
          ) : (
            <button
              type="button"
              className="ghost-btn"
              disabled={!hasLine}
              title={hasLine ? 'Die gemessene Strecke bekommt eine neue Länge' : 'Erst eine Strecke messen, deren Länge du kennst'}
              onClick={() => setAgain(true)}
            >
              Maßstab neu eichen
            </button>
          )}
          <button type="button" className="ghost-btn" title={keyLabel('Die Karte zeigt danach keine Längen mehr (Strg+Z holt den Maßstab zurück)')} onClick={() => commit((m) => setScale(m, null))}>
            Maßstab entfernen
          </button>
        </div>
      )}

      {points.length > 0 && (
        <div className="pin-section">
          <button type="button" className="ghost-btn" onClick={() => travel.setMeasure(NO_MEASURE)}>
            Messung leeren
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Route

interface Pace {
  mode: string;
  speed: string;
  unit: MapUnit;
  hours: string;
}

const DEFAULT_PACE: Pace = { mode: TRAVEL_MODES[0]?.id ?? CUSTOM_MODE_ID, speed: '5', unit: 'km', hours: '8' };
const PACE_UNITS: readonly MapUnit[] = ['km', 'mi'];

function readPace(): Pace {
  const raw = readLocal<Partial<Pace>>('wf2:travel-pace', {});
  return {
    mode: typeof raw.mode === 'string' && (raw.mode === CUSTOM_MODE_ID || travelMode(raw.mode)) ? raw.mode : DEFAULT_PACE.mode,
    speed: typeof raw.speed === 'string' ? raw.speed : DEFAULT_PACE.speed,
    unit: raw.unit === 'mi' ? 'mi' : 'km',
    hours: typeof raw.hours === 'string' ? raw.hours : DEFAULT_PACE.hours,
  };
}

/** Gewählte Fortbewegung – null, solange beim eigenen Tempo keine brauchbare Zahl steht. */
function paceMode(p: Pace): TravelMode | null {
  if (p.mode !== CUSTOM_MODE_ID) return travelMode(p.mode);
  const speed = parseNumber(p.speed);
  const hours = parseNumber(p.hours);
  return speed !== null && hours !== null ? customMode(speed, p.unit, Math.min(24, hours)) : null;
}

/** Die zuletzt gewählte Fortbewegung (wie bei der Route) – für Dauern an Verbindungen. */
export function currentTravelMode(): TravelMode | null {
  return paceMode(readPace());
}

export function RoutePanel({ map, travel, commit, pageId, tabId }: { map: PageMap; travel: MapTravelState; commit: MapCommit; pageId: string; tabId: string }) {
  const ws = useWorkspace();
  const [pace, setPaceState] = useState<Pace>(readPace);
  const setPace = (p: Partial<Pace>) => {
    const next = { ...pace, ...p };
    writeLocal('wf2:travel-pace', next);
    setPaceState(next);
    travel.touchPace();
  };
  const { ends, route } = travel;
  const journey = journeyLive(travel.journey) ? travel.journey : null;
  /** Eigene Einheit des Maßstabs, die sich nicht in Kilometer umrechnen lässt – dann gibt es keine Dauer. */
  const ownUnit = map.scale !== null && knownUnit(map.scale.unit) === null ? map.scale.unit.trim() : null;
  const getPage = (id: string) => ws.get(id);
  const pinOf = (end: RouteEnd | null) => (end?.pinId ? (map.pins.find((p) => p.id === end.pinId) ?? null) : null);
  const endName = (end: RouteEnd): string => {
    if (end.party) return 'Die Gruppe';
    const pin = pinOf(end);
    return pin ? pinView(pin, getPage).name : 'Stelle auf der Karte';
  };
  const length = (pixels: number) => formatMeasure(pixels, map.scale, 'length');

  const mode = paceMode(pace);
  const inUnits = route ? lengthInUnits(route.length, map.scale) : null;
  const time = inUnits && mode ? travelMinutes(inUnits.value, inUnits.unit, mode.speedKmPerHour, mode.hoursPerDay) : null;
  const offroad = route ? route.legs.filter((l) => l.kind === 'offroad').reduce((n, l) => n + l.length, 0) : 0;
  const onRoads = route !== null && route.legs.some((l) => l.kind === 'road');
  // Start und Ziel tauchen nicht als „über …“ auf; Zwischenpunkte auf Pins schon – so liest sich der Weg der Reihe nach.
  const steps = route ? routeSteps(route, [ends.start?.pinId ?? '', ends.end?.pinId ?? '']) : [];
  const via = ends.via ?? [];
  const viaLine = viaText(via, (id) => {
    const pin = map.pins.find((p) => p.id === id);
    return pin ? pinView(pin, getPage).name : null;
  });

  const stepRow = (s: RouteStep, i: number) => {
    if (s.type === 'waypoint') {
      const pin = map.pins.find((p) => p.id === s.waypoint.pinId);
      const name = pin ? pinView(pin, getPage).name : (s.waypoint.name ?? 'Pin');
      const at = length(s.waypoint.distanceFromStart);
      return (
        <li key={i} className="travel-step via">
          <span>über {name}</span>
          {at !== null && <span className="travel-step-len">nach {at}</span>}
        </li>
      );
    }
    const shape = s.leg.pathId ? map.shapes.find((x) => x.id === s.leg.pathId) : undefined;
    const name = shape ? shapeName(shape, getPage) : (s.leg.pathName ?? '');
    const len = length(s.leg.length);
    return (
      <li key={i} className="travel-step">
        <span>{s.leg.kind === 'offroad' ? 'querfeldein' : name ? `auf ${name}` : 'auf einem Weg'}</span>
        {len !== null && <span className="travel-step-len">{len}</span>}
      </li>
    );
  };

  const depart = () => {
    const end = ends.end;
    if (!end) return;
    const pin = pinOf(end);
    const place = pin ? pinView(pin, getPage).page : null;
    const hasCalendar = ws.world.calendar !== null;
    const minutes = hasCalendar ? (time?.elapsedMinutes ?? 0) : 0;
    const before = ws.world;
    const after = startJourney(before, minutes, place?.id ?? null);
    // Am Tisch nennt die Mitschrift den Anlass auch dann, wenn das Ziel keine Seite ist.
    if (after !== before) passWorld(ws, after, travel.atTable ? 'Reise' : undefined);
    const partyBefore = map.party;
    const moved = setParty(map, end);
    const partyAfter = moved.party;
    commit((m) => setParty(m, end));
    const arrived = place ? `Die Gruppe ist in ${displayTitle(place)} angekommen` : 'Die Gruppe ist angekommen';
    const passed = !hasCalendar
      ? '. Ohne Kalender vergeht keine Zeit.'
      : time === null
        ? '. Ohne Dauer ist keine Zeit vergangen.'
        : `: ${formatDuration(after.now - before.now)} vergangen.`;
    travel.setJourney({
      text: arrived + passed,
      parts: [{ world: journeyRecord(before, after), partyBefore, partyAfter, pinBefore: map.partyPinId, pinAfter: moved.partyPinId, undone: false }],
    });
    // Die Route ist gegangen; die nächste beginnt bei der Gruppe (so tritt niemand dieselbe Reise doppelt an).
    travel.setEnds({ start: partyAfter ? { x: partyAfter.x, y: partyAfter.y, pinId: null, party: true } : null, end: null });
  };

  const takeBack = () => takeBackLastJourney(ws, map, travel, commit);

  const paceSection = (
      <div className="pin-section">
        <span className="pin-label">Fortbewegung</span>
        <select className="input small" value={pace.mode} aria-label="Fortbewegung" onChange={(e) => setPace({ mode: e.target.value })}>
          {TRAVEL_MODES.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
          <option value={CUSTOM_MODE_ID}>Eigenes Tempo</option>
        </select>
        {pace.mode === CUSTOM_MODE_ID ? (
          <>
            <label className="travel-form">
              <input className="input small travel-number" inputMode="decimal" aria-label="Tempo" value={pace.speed} onChange={(e) => setPace({ speed: e.target.value })} />
              <UnitSelect value={pace.unit} units={PACE_UNITS} onChange={(unit) => setPace({ unit })} />
              <span>je Stunde</span>
            </label>
            <label className="travel-form">
              <input className="input small travel-number" inputMode="decimal" aria-label="Reisestunden am Tag" value={pace.hours} onChange={(e) => setPace({ hours: e.target.value })} />
              <span>Stunden am Tag unterwegs</span>
            </label>
          </>
        ) : (
          mode && (
            <p className="pin-help">
              {lengthInUnits(mode.speedKmPerHour, { perPixel: 1, unit: 'km' }) && formatMeasure(mode.speedKmPerHour, { perPixel: 1, unit: 'km' }, 'length')} je Stunde,{' '}
              {mode.hoursPerDay >= 24 ? 'Tag und Nacht' : `${mode.hoursPerDay} Stunden am Tag`}
            </p>
          )
        )}
      </div>
  );

  /** Weg über die Verbindungen (Pointcrawl): Pins der Reihe nach, je Verbindung Länge und Dauer. Gereist wird über die Leiste auf der Karte. */
  const crawl = travel.crawl;
  const pinName = (id: string) => {
    const pin = map.pins.find((p) => p.id === id);
    return pin ? pinView(pin, getPage).name : 'Pin';
  };

  const fromParty = map.party !== null && !ends.start?.party;
  const departLabel = travel.atTable ? 'Zeit verstreichen lassen' : 'Reise antreten';

  return (
    <div className="map-side-body">
      <Head icon={<Compass size={20} strokeWidth={2.1} />} title="Route" onClose={() => travel.setTool('select')} />

      <TransitPicker pageId={pageId} tabId={tabId} />

      {map.scale === null && (
        <div className="pin-section">
          <p className="pin-help">Für Strecke und Dauer braucht die Karte einen Maßstab: Miss dazu einmal eine Strecke, deren Länge du kennst.</p>
          <button type="button" className="ghost-btn" onClick={() => travel.setTool('measure')}>
            <Ruler size={14} /> Zum Messen wechseln
          </button>
        </div>
      )}

      <div className="pin-section">
        <div className="travel-end">
          <span className="pin-label">Start</span>
          <span className={ends.start ? 'travel-end-name' : 'travel-end-name open'}>{ends.start ? endName(ends.start) : 'auf die Karte oder einen Pin klicken'}</span>
        </div>
        {viaLine !== null && (
          <div className="travel-end">
            <span className="pin-label">Über</span>
            <span className="travel-end-name">{viaLine}</span>
          </div>
        )}
        <div className="travel-end">
          <span className="pin-label">Ziel</span>
          <span className={ends.end ? 'travel-end-name' : 'travel-end-name open'}>{ends.end ? endName(ends.end) : ends.start ? 'auf die Karte oder einen Pin klicken' : 'danach das Ziel anklicken'}</span>
        </div>
        {ends.end && <p className="pin-help">Weitere Punkte anklicken – Rechtsklick nimmt den letzten zurück.</p>}
        {fromParty && map.party && (
          <button
            type="button"
            className="ghost-btn"
            title="Die Route beginnt an der Gruppenmarke"
            onClick={() => travel.setEnds(setStartPoint(ends, { x: map.party?.x ?? 0, y: map.party?.y ?? 0, pinId: null, party: true }))}
          >
            <Flag size={14} /> Von der Gruppe aus
          </button>
        )}
      </div>

      {crawl && (
        <>
          <div className="pin-section">
            <span className="pin-label">Über die Verbindungen</span>
            <ol className="travel-steps">
              {crawl.pinIds.slice(1).map((id, i) => {
                const link = map.links.find((l) => l.id === crawl.linkIds[i]);
                const text = link ? linkText(map, link, mode) : null;
                return (
                  <li key={`${i}:${id}`} className="travel-step">
                    <span>{pinName(id)}</span>
                    {text !== null && <span className="travel-step-len">{text}</span>}
                  </li>
                );
              })}
            </ol>
            <p className="pin-help">Gereist wird über die Leiste oben auf der Karte – Schritt für Schritt, mit Halt, wo eine Szene wartet.</p>
          </div>
          {paceSection}
        </>
      )}

      {route && !crawl && (
        <>
          {length(route.length) !== null && (
            <div className="pin-measures">
              <span className="pin-measure">
                <span className="pin-label">Strecke</span> {length(route.length)}
              </span>
              {onRoads && offroad > 0 && (
                <span className="pin-measure">
                  <span className="pin-label">davon querfeldein</span> {length(offroad)}
                </span>
              )}
            </div>
          )}

          <div className="pin-section">
            <span className="pin-label">Wegbeschreibung</span>
            <ol className="travel-steps">{steps.map(stepRow)}</ol>
            {!onRoads && map.shapes.some((s) => s.kind === 'path') && <p className="pin-help">Kein eingezeichneter Weg führt sinnvoll dorthin – die Route geht geradeaus.</p>}
          </div>

          {paceSection}

          {ownUnit !== null && (
            <p className="pin-help">
              {ownUnit ? `Die Einheit „${ownUnit}“ dieser Karte lässt sich nicht in Kilometer umrechnen` : 'Der Maßstab dieser Karte nennt keine Einheit'} – eine Reisedauer gibt es deshalb nicht, und
              „{departLabel}“ lässt keine Zeit vergehen. Unter Messen lässt sich der Maßstab neu eichen.
            </p>
          )}
          {time && (
            <div className="pin-measures">
              <span className="pin-measure">
                <span className="pin-label">Reine Reisezeit</span> {formatDuration(time.travelMinutes)}
              </span>
              <span className="pin-measure">
                <span className="pin-label">Vergeht insgesamt</span> {formatDuration(time.elapsedMinutes)}
              </span>
            </div>
          )}

          <div className="pin-section travel-actions">
            <button
              type="button"
              className="btn primary"
              title="Lässt die Zeit vergehen, setzt den Ort der Gruppe auf das Ziel und stellt die Gruppenmarke dorthin"
              onClick={depart}
            >
              <Flag size={14} /> {departLabel}
            </button>
          </div>
        </>
      )}

      {journey && (
        <div className="travel-done">
          <span>{journey.text}</span>
          <button type="button" className="ghost-btn" title="Zeit, Ort der Gruppe und Gruppenmarke wie vor der Reise" onClick={takeBack}>
            <Undo2 size={14} /> Zurücknehmen
          </button>
        </div>
      )}

      {(ends.start || ends.end) && (
        <div className="pin-section">
          <button type="button" className="ghost-btn" title="Alle Punkte der Route entfernen (Esc)" onClick={() => travel.setEnds(NO_ENDS)}>
            Neu ansetzen
          </button>
        </div>
      )}
    </div>
  );
}

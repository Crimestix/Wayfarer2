/**
 * Reisen über mehrere Karten wie mit einem Liniennetz (`domain/transit`):
 * - „Reiseziel …“ (rechte Fläche der Route) oder „Hierhin reisen“ an einem Pin, zu dem auf dieser Karte keine
 *   Verbindung führt, legt eine Reise an.
 * - Die Leiste oben auf der Karte zeigt den Fahrplan („Stadt: Tor › Treppe · 20 Min. → umsteigen → …“) mit
 *   „Reisen“ / „Abbrechen“ – oder sagt, warum es keinen Weg gibt.
 * - „Reisen“ geht bis zur ersten Haltestelle, an der eine Szene wartet (auf jeder Karte), sonst bis zum Ziel: ein
 *   Zeitsprung je Stück; die Gruppenmarke steht danach auf jeder berührten Karte dort, wo die Gruppe sie zuletzt
 *   verließ. Liegt die Haltestelle auf einer anderen Karte, wechselt die Kartenfläche dorthin.
 * - Halt und Ankunft wie beim Pointcrawl einer Karte; „Zurücknehmen“ nimmt die ganze Reise zurück (Zeit, Ort, alle
 *   Marken).
 * Die Reise selbst wird nicht gespeichert – nur, was sie an Zeit, Ort und Marken ändert.
 */
import { Check, Compass, Flag, Play, Undo2, X } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { pinView, setParty, setPartyAtPin, updateMap, type MapPin, type PageMap } from '../domain/map';
import { partyPlaceOf } from '../domain/pinKind';
import { displayTitle } from '../domain/pages';
import { storyIcon } from '../domain/story';
import {
  buildTransit, itineraryText, lineById, lineLabel, mapKey, noTransitReason, partyStation, planTransit, reachablePages, takeBackTransit, targetStations,
  transitLive, transitUndoMatches, walkTransit,
  type Itinerary, type PartyMove, type TransitNet, type TransitPart, type TransitTarget,
} from '../domain/transit';
import type { Point } from '../domain/journeyParts';
import { formatDuration, journeyRecord, takeBackJourney } from '../domain/travel';
import type { Page, PinRef } from '../domain/types';
import { flushEditors } from '../editor/flush';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { currentTravelMode } from './MapTravel';
import { PlayMark } from './StoryMarks';
import { changePlayState } from './storyOps';
import { passWorld, playScene, takeBackWorld } from './tableOps';
import { commitMapAt } from './useMapHistory';

/** Eine Reise über das Netz – nur angezeigt, nie gespeichert. */
export interface TransitTrip {
  /** Wo die Reise anfing (für „Zurücknehmen“ zeigt die Kartenfläche wieder diese Karte). */
  origin: PinRef;
  /** Wo das nächste Stück beginnt. */
  from: PinRef;
  target: TransitTarget;
  /** Nach einem Stück: Halt (Szene) oder Ankunft. */
  stop: { at: PinRef; sceneIds: string[]; arrived: boolean } | null;
  journey: { text: string; parts: TransitPart[] } | null;
}

// ---------------------------------------------------------------- Stand je Kampagne

const trips = new WeakMap<Workspace, TransitTrip | null>();
const listeners = new WeakMap<Workspace, Set<() => void>>();

export function setTransitTrip(ws: Workspace, trip: TransitTrip | null): void {
  trips.set(ws, trip);
  for (const fn of listeners.get(ws) ?? []) fn();
}

export function useTransitTrip(ws: Workspace): TransitTrip | null {
  return useSyncExternalStore(
    (fn) => {
      let set = listeners.get(ws);
      if (!set) listeners.set(ws, (set = new Set()));
      set.add(fn);
      return () => set.delete(fn);
    },
    () => trips.get(ws) ?? null,
  );
}

/** Reise zu einem Ziel planen – die Leiste oben auf der Karte fragt dann nach. */
export function startTransit(ws: Workspace, from: PinRef, target: TransitTarget): void {
  setTransitTrip(ws, { origin: from, from, target, stop: null, journey: null });
}

// ---------------------------------------------------------------- Netz (einmal je Stand der Kampagne)

const nets = new WeakMap<readonly Page[], { mode: string; net: TransitNet }>();

/** Das Netz zum jetzigen Stand – gerechnet nur, wenn sich Seiten oder Fortbewegung geändert haben. */
export function transitNet(pages: readonly Page[]): TransitNet {
  const mode = currentTravelMode();
  const key = JSON.stringify(mode);
  const hit = nets.get(pages);
  if (hit && hit.mode === key) return hit.net;
  const net = buildTransit(pages, mode);
  nets.set(pages, { mode: key, net });
  return net;
}

const mapOf = (ws: Workspace, s: { mapPageId: string; mapTabId: string }): PageMap | undefined => {
  const p = ws.get(s.mapPageId);
  return p && p.deletedAt === null ? p.tabs.find((t) => t.id === s.mapTabId)?.map : undefined;
};

const pinPage = (ws: Workspace, s: PinRef): Page | null => {
  const pin = mapOf(ws, s)?.pins.find((p) => p.id === s.pinId);
  return pin ? pinView(pin, (id) => ws.get(id)).page : null;
};

export function stationName(ws: Workspace, s: PinRef): string {
  const pin = mapOf(ws, s)?.pins.find((p) => p.id === s.pinId);
  return pin ? pinView(pin, (id) => ws.get(id)).name : 'Pin';
}

function mapTitle(ws: Workspace, pageId: string, tabId: string): string {
  const page = ws.get(pageId);
  if (!page) return 'Karte';
  const tab = page.tabs.find((t) => t.id === tabId);
  const name = tab?.name.trim() ?? '';
  // Mehrere Karten auf einer Seite: der Name des Reiters gehört dazu.
  return name && name !== 'Karte' && page.tabs.filter((t) => t.map).length > 1 ? `${displayTitle(page)} · ${name}` : displayTitle(page);
}

/** Fahrplan als Text, mit den Namen aus der Kampagne. */
export function transitText(ws: Workspace, it: Itinerary): string {
  return itineraryText(it, {
    map: (p, t) => mapTitle(ws, p, t),
    pin: (s) => stationName(ws, s),
    line: (id) => {
      const line = lineById(ws.transit, id);
      return line ? lineLabel(line) : 'einer Linie';
    },
  });
}

/** Ist die Gruppe noch dort, wo der Halt sie hinstellte? Sonst gilt die Reise nicht mehr. */
function stillAt(ws: Workspace, s: PinRef): boolean {
  const m = mapOf(ws, s);
  return m !== undefined && m.party !== null && m.partyPinId === s.pinId;
}

// ---------------------------------------------------------------- Leiste

interface BarProps {
  pageId: string;
  tabId: string;
  atTable: boolean;
  /**
   * Die Kartenfläche auf eine andere Karte wechseln (am Tisch: dieselbe Fläche, im Wiki: die Seite der Karte).
   * `back`: zurück zu einer Karte, von der die Reise kam – am Tisch dann als Schritt „Zurück“, nicht als neuer.
   */
  showMap: (pageId: string, tabId: string, opts?: { back?: boolean }) => void;
}

export type TransitView = { trip: TransitTrip; net: TransitNet; plan: Itinerary | null; from: PinRef | null };

/**
 * Was die Leiste für die gezeigte Karte braucht – null, wenn die Reise diese Karte nicht berührt. Eine geplante Reise
 * beginnt immer dort, wo die Gruppe jetzt ist (wurde sie inzwischen versetzt, gilt der neue Ort).
 */
export function useTransitView(pageId: string, tabId: string): TransitView | null {
  const ws = useWorkspace();
  const trip = useTransitTrip(ws);
  const pages = ws.all();
  if (!trip) return null;
  const net = transitNet(pages);
  // Halt oder Ankunft gelten nur, solange die Gruppe noch dort steht und die Uhr nicht weiter ist – sonst ist die Reise vorbei.
  if (trip.stop && (!stillAt(ws, trip.stop.at) || (trip.journey !== null && !transitLive(ws.world, trip.journey.parts)))) return null;
  const from = trip.stop ? trip.stop.at : partyStation(pages, { pageId: trip.from.mapPageId, tabId: trip.from.mapTabId }, ws.world.placeId);
  const plan = trip.stop || from === null ? null : planTransit(net, from, trip.target, ws.world, pages, currentTravelMode());
  const here = mapKey(pageId, tabId);
  const touched = new Set<string>([mapKey(trip.from.mapPageId, trip.from.mapTabId)]);
  if (from) touched.add(mapKey(from.mapPageId, from.mapTabId));
  if (trip.stop) touched.add(mapKey(trip.stop.at.mapPageId, trip.stop.at.mapTabId));
  for (const s of plan?.path.stations ?? []) touched.add(mapKey(s.mapPageId, s.mapTabId));
  // Ohne Weg zeigt auch die Karte des Ziels, warum.
  if (!trip.stop && !plan) for (const s of targetStations(net, trip.target, pages)) touched.add(mapKey(s.mapPageId, s.mapTabId));
  if (!touched.has(here)) return null;
  return { trip, net, plan, from };
}

export function TransitBar({ pageId, tabId, atTable, showMap, view }: BarProps & { view: TransitView }) {
  const ws = useWorkspace();
  const app = useApp();
  const { trip, net, plan } = view;
  const close = () => setTransitTrip(ws, null);
  const titleOf = (id: string) => {
    const p = ws.get(id);
    return p ? displayTitle(p) : 'Seite';
  };

  /** Das nächste Stück gehen. `onward`: nach einem Halt – das Stück gehört dann zur selben Reise. */
  const go = (onward: boolean) => {
    const pages = ws.all();
    const from = onward && trip.stop ? trip.stop.at : view.from;
    if (!from) return;
    const it = planTransit(net, from, trip.target, ws.world, pages, currentTravelMode());
    if (!it) return;
    const before = ws.world;
    // Ort der Gruppe: die Seite der Haltestelle; hat der Pin keine und liegt er auf einer anderen Karte als der Start,
    // die Seite dieser Karte (die Gruppe ist dann „in“ ihr) – so stimmt der Ort auch nach einem Wechsel der Karte.
    const placeOf = (s: PinRef) => pinPage(ws, s)?.id ?? (s.mapPageId !== from.mapPageId || s.mapTabId !== from.mapTabId ? s.mapPageId : null);
    const walked = walkTransit(before, it, placeOf);
    if (!walked) return;
    flushEditors();
    const { step } = walked;
    if (walked.world !== before) passWorld(ws, walked.world, atTable ? 'Reise' : undefined);
    const moves: PartyMove[] = step.moves.map((s) => {
      const m0 = mapOf(ws, s);
      commitMapAt(ws, s.mapPageId, s.mapTabId, (m) => setPartyAtPin(m, s.pinId));
      const m1 = mapOf(ws, s);
      return { mapPageId: s.mapPageId, mapTabId: s.mapTabId, partyBefore: m0?.party ?? null, pinBefore: m0?.partyPinId ?? null, partyAfter: m1?.party ?? null, pinAfter: m1?.partyPinId ?? null };
    });
    const name = stationName(ws, step.at);
    const elapsed = walked.world.now - before.now;
    const passed =
      before.calendar === null
        ? ' Ohne Kalender vergeht keine Zeit.'
        : elapsed > 0
          ? ` ${formatDuration(elapsed)} vergangen${it.timed ? '' : ' (ohne die Strecken ohne Maßstab)'}.`
          : ' Ohne Maßstab vergeht keine Zeit.';
    const text = step.arrived ? `Die Gruppe ist in ${name} angekommen.${passed}` : `Die Gruppe hält bei ${name}.${passed}`;
    const part: TransitPart = { world: journeyRecord(before, walked.world), moves, undone: false };
    const earlier = onward && trip.journey && trip.journey.parts.every((p) => !p.undone) ? trip.journey.parts : [];
    setTransitTrip(ws, { ...trip, ...(onward ? {} : { origin: from }), from: step.at, stop: { at: step.at, sceneIds: step.scenes.map((s) => s.id), arrived: step.arrived }, journey: { text, parts: [...earlier, part] } });
    // Liegt die Haltestelle auf einer anderen Karte, zeigt die Kartenfläche jetzt diese.
    if (step.at.mapPageId !== pageId || step.at.mapTabId !== tabId) showMap(step.at.mapPageId, step.at.mapTabId);
    // Ankommen ändert nur den Ort der Gruppe – was am Tisch offen ist und welche Szene läuft, bleibt. Die Szenen hier
    // stehen in der Leiste: ansehen oder gleich spielen.
  };

  const takeBack = () => {
    const journey = trip.journey;
    if (!journey) return;
    const r = takeBackTransit(
      ws.world,
      journey.parts,
      (p, t) => {
        const m = mapOf(ws, { mapPageId: p, mapTabId: t });
        return m ? { party: m.party, partyPinId: m.partyPinId } : null;
      },
      (p, t, pin) => mapOf(ws, { mapPageId: p, mapTabId: t })?.pins.some((x) => x.id === pin) === true,
      takeBackJourney,
    );
    if (r.world !== ws.world) takeBackWorld(ws, r.world);
    for (const x of r.restores) commitMapAt(ws, x.mapPageId, x.mapTabId, (m) => ('pinId' in x.back ? setPartyAtPin(m, x.back.pinId) : setParty(m, x.back.point)));
    close();
    if (trip.origin.mapPageId !== pageId || trip.origin.mapTabId !== tabId) showMap(trip.origin.mapPageId, trip.origin.mapTabId, { back: true });
  };

  const undoButton = trip.journey && trip.journey.parts.some((p) => !p.undone) && (
    <button type="button" className="ghost-btn" title="Die ganze Reise zurück: Zeit, Ort der Gruppe und die Gruppenmarken auf allen Karten wie vor dem Aufbruch" onClick={takeBack}>
      <Undo2 size={13} /> Zurücknehmen
    </button>
  );
  const closeButton = (
    <button type="button" className="icon-btn" title="Leiste schließen" onClick={close}>
      <X size={14} />
    </button>
  );

  if (trip.stop) {
    const stop = trip.stop;
    const scenes = stop.sceneIds.map((id) => ws.get(id)).filter((p): p is Page => p !== undefined && p.deletedAt === null);
    const head = scenes.length > 0 ? `${stop.arrived ? 'Angekommen in' : 'Halt bei'} ${stationName(ws, stop.at)}:` : (trip.journey?.text ?? `Die Gruppe steht bei ${stationName(ws, stop.at)}.`);
    return (
      <div className="map-trip" role="status">
        <span className="map-trip-text">{head}</span>
        {scenes.map((s) => (
          <span key={s.id} className="map-trip-scene">
            <button type="button" className="ghost-btn" title="Szene öffnen" onClick={() => app.openPage(s.id)}>
              <PlayMark state={s.playState} />
              <PageIcon name={storyIcon(s)} size={13} /> Szene „{displayTitle(s)}“
            </button>
            {atTable && ws.table.desk.scene !== s.id && (
              <button type="button" className="ghost-btn" title="Als aktuelle Szene spielen" onClick={() => playScene(ws, s.id)}>
                <Play size={13} /> Spielen
              </button>
            )}
            {s.playState !== 'played' && (
              <button type="button" className="ghost-btn" title="Spielstand: gespielt (mit Zurücknehmen)" onClick={() => changePlayState(app, s.id, 'played')}>
                <Check size={13} /> Szene gespielt
              </button>
            )}
          </span>
        ))}
        {!stop.arrived && (
          <>
            <button type="button" className="btn primary" title="Weiter zum Ziel" onClick={() => go(true)}>
              <Flag size={13} /> Weiterreisen
            </button>
            <button type="button" className="ghost-btn" title="Die Reise endet hier" onClick={() => setTransitTrip(ws, { ...trip, stop: { ...stop, arrived: true } })}>
              Hier bleiben
            </button>
          </>
        )}
        {undoButton}
        {closeButton}
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="map-trip" role="status">
        <span className="map-trip-text">{noTransitReason(net, view.from, trip.target, ws.all(), titleOf)}</span>
        {closeButton}
      </div>
    );
  }
  if (plan.legs.length === 0) {
    return (
      <div className="map-trip" role="status">
        <span className="map-trip-text">Die Gruppe ist schon dort.</span>
        {closeButton}
      </div>
    );
  }
  const stopLeg = plan.stopIndex !== null ? plan.legs[plan.stopIndex] : undefined;
  return (
    <div className="map-trip" role="status">
      <span className="map-trip-text">{transitText(ws, plan)}</span>
      {stopLeg && (
        <span className="map-trip-note" title={plan.stopScenes.map((s) => displayTitle(s)).join(', ')}>
          Halt bei {stationName(ws, stopLeg.to)} (Szene)
        </span>
      )}
      <button type="button" className="btn primary" title="Die Zeit vergeht Stück für Stück, die Gruppe zieht von Haltestelle zu Haltestelle – auch auf andere Karten" onClick={() => go(false)}>
        <Flag size={13} /> Reisen
      </button>
      <button type="button" className="ghost-btn" onClick={close}>
        Abbrechen
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- Reiseziel wählen

/** „Reiseziel …“: einen Ort suchen, zu dem das Netz von der Gruppe aus führt – auch über andere Karten. */
export function TransitPicker({ pageId, tabId }: { pageId: string; tabId: string }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const pages = ws.all();
  const from = partyStation(pages, { pageId, tabId }, ws.world.placeId);
  const net = transitNet(pages);
  const fromKey = from ? `${from.mapPageId}/${from.mapTabId}/${from.pinId}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reachable = useMemo(() => (from ? reachablePages(net, from, pages) : new Set<string>()), [net, fromKey, pages]);
  if (!from) return null;
  if (reachable.size === 0) {
    // Nur sagen, wenn es überhaupt ein Netz gibt – sonst bleibt die Fläche ruhig.
    if (net.edges.size === 0) return null;
    return (
      <div className="pin-section">
        <span className="pin-label">Reiseziel</span>
        <p className="pin-help">Von {stationName(ws, from)} führt keine Verbindung weiter. „Hierhin reisen“ an einem Pin sagt, woran es liegt.</p>
      </div>
    );
  }
  return (
    <div
      className="pin-section"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <span className="pin-label">Reiseziel</span>
      {open ? (
        <div className="transit-search">
          <PageSearch
            placeholder="Wohin? Ort suchen …"
            autoFocus
            only={(p) => reachable.has(p.id)}
            onPick={(p) => {
              startTransit(ws, from, { pageId: p.id });
              setOpen(false);
            }}
          />
          <button type="button" className="icon-btn" title="Suche schließen (Esc)" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>
      ) : (
        <button type="button" className="ghost-btn" title="Ein Ziel wählen – der Weg führt über die Verbindungen, auch auf andere Karten" onClick={() => setOpen(true)}>
          <Compass size={14} /> Reiseziel …
        </button>
      )}
      {open && (
        <p className="pin-help">
          Von {stationName(ws, from)} aus erreichbar. Umgestiegen wird an Seiten mit eigener Karte (über deren Eingang) und an Pins derselben Seite. Fehlt ein Ort,
          sagt „Hierhin reisen“ an seinem Pin, woran es liegt.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Hierhin reisen

/** Wo die Gruppe für eine Reise von dieser Karte aus steht (siehe `partyStation`). */
export const transitPartyAt = (ws: Workspace, pageId: string, tabId: string): PinRef | null => partyStation(ws.all(), { pageId, tabId }, ws.world.placeId);

/**
 * „Gruppe hierher stellen“ (ohne Zeit): die Marke steht auf der Karte, der Aufenthaltsort der Gruppe folgt –
 * auf die Seite des Pins oder, auf einer freien Stelle, die Seite der Karte.
 */
export function placePartyHere(ws: Workspace, mapPageId: string, pin: MapPin | null): void {
  const placeId = partyPlaceOf(pin, mapPageId, (id) => ws.get(id));
  if (ws.world.placeId !== placeId) ws.setWorld({ ...ws.world, placeId });
}

/** Steht die Gruppe auf einer anderen Karte als dieser? Dann führt „Hierhin reisen“ immer über das Netz. */
export function partyElsewhere(ws: Workspace, pageId: string, tabId: string): boolean {
  const s = transitPartyAt(ws, pageId, tabId);
  return s !== null && (s.mapPageId !== pageId || s.mapTabId !== tabId);
}

const reachCache = new WeakMap<readonly Page[], Map<string, PinRef | null>>();

/**
 * Start einer Reise über das Netz zu diesem Pin – null, wenn keiner hinführt (oder die Gruppe schon dort steht).
 * Gemerkt je Stand der Kampagne (Rechtsklick und Pin-Fläche fragen das bei jedem Zeichnen).
 */
export function transitFromTo(ws: Workspace, pageId: string, tabId: string, pinId: string): PinRef | null {
  const pages = ws.all();
  const key = [pageId, tabId, pinId, ws.world.placeId ?? '', ws.world.now, JSON.stringify(currentTravelMode())].join('\u0000');
  let cache = reachCache.get(pages);
  if (!cache) reachCache.set(pages, (cache = new Map()));
  if (cache.has(key)) return cache.get(key) ?? null;
  const from = transitPartyAt(ws, pageId, tabId);
  const it = from ? planTransit(transitNet(pages), from, { station: { mapPageId: pageId, mapTabId: tabId, pinId } }, ws.world, pages, currentTravelMode()) : null;
  const out = from && it && it.legs.length > 0 ? from : null;
  cache.set(key, out);
  return out;
}

/**
 * „Hierhin reisen“ über das Netz: plant die Reise (die Leiste oben fragt nach – oder sagt, warum es keinen Weg gibt).
 * false nur, wenn die Gruppe nirgends steht.
 */
export function transitToPin(ws: Workspace, pageId: string, tabId: string, pinId: string): boolean {
  const from = transitPartyAt(ws, pageId, tabId);
  if (!from) return false;
  startTransit(ws, from, { station: { mapPageId: pageId, mapTabId: tabId, pinId } });
  return true;
}

// ---------------------------------------------------------------- Strg+Z

/**
 * Nach Strg+Z / Strg+Y auf einer Karte: hat der Schritt die Gruppenmarke von dort, wo die Reise über das Netz sie
 * hinstellte, zurückgesetzt, wird die ganze Reise zurückgenommen – Zeit, Ort und die Marken auf allen Karten (wie
 * „Zurücknehmen“). Liefert true, wenn das geschah.
 */
export function transitAfterHistoryStep(ws: Workspace, pageId: string, tabId: string, before: Point | null, after: Point | null): boolean {
  const trip = trips.get(ws);
  const parts = trip?.journey?.parts;
  if (!trip || !parts || !transitUndoMatches(parts, pageId, tabId, before, after)) return false;
  const r = takeBackTransit(
    ws.world,
    parts,
    (p, t) => {
      const m = mapOf(ws, { mapPageId: p, mapTabId: t });
      return m ? { party: m.party, partyPinId: m.partyPinId } : null;
    },
    (p, t, pin) => mapOf(ws, { mapPageId: p, mapTabId: t })?.pins.some((x) => x.id === pin) === true,
    takeBackJourney,
  );
  if (r.world !== ws.world) takeBackWorld(ws, r.world);
  // Diese Karte hat Strg+Z schon zurückgesetzt (bei mehreren Stücken auf den Stand vor dem letzten): auf den vor der Reise.
  const first = parts.flatMap((p) => p.moves).find((mv) => mv.mapPageId === pageId && mv.mapTabId === tabId);
  const m = mapOf(ws, { mapPageId: pageId, mapTabId: tabId });
  if (first && m && !(m.partyPinId === first.pinBefore && m.party?.x === first.partyBefore?.x && m.party?.y === first.partyBefore?.y)) {
    const back = first.pinBefore !== null && m.pins.some((x) => x.id === first.pinBefore) ? setPartyAtPin(m, first.pinBefore) : setParty(m, first.partyBefore);
    ws.update(pageId, (p) => updateMap(p, tabId, () => back), { immediate: true });
  }
  for (const x of r.restores) {
    if (x.mapPageId === pageId && x.mapTabId === tabId) continue;
    commitMapAt(ws, x.mapPageId, x.mapTabId, (mm) => ('pinId' in x.back ? setPartyAtPin(mm, x.back.pinId) : setParty(mm, x.back.point)));
  }
  setTransitTrip(ws, null);
  return true;
}

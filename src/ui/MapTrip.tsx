/**
 * Reisen über die Verbindungen (Pointcrawl) – die schmale Leiste oben auf der Karte:
 * 1. Stehen Start und Ziel der Route auf Pins und führt ein Weg über die Verbindungen hin: „über A › B › C · 25 Min.“
 *    mit „Reisen“ / „Abbrechen“.
 * 2. „Reisen“ geht bis zum ersten Pin, an dem bei Ankunft eine Szene wartet, sonst bis zum Ziel: die Zeit vergeht
 *    Stück für Stück in einem Zeitsprung (mit „Zurücknehmen“ und Strg+Z wie bei der Route), die Gruppe steht danach
 *    auf dem Pin.
 * 3. Halt: „Halt bei B: Szene „…““ – „Szene gespielt“, „Weiterreisen“, „Hier bleiben“; am Tisch
 *    auch „Spielen“ (aktuelle Szene).
 * 4. Ankunft: die Gruppe ist dort – am Tisch öffnet sich davon nichts von selbst (Ort, Szene und Ansicht sind unabhängig).
 * Nichts davon hält auf: die Leiste lässt sich schließen, die Gruppe weiter frei setzen. Gerechnet wird in
 * `domain/pointcrawl`.
 */
import { Check, Flag, Play, Undo2, X } from 'lucide-react';
import { pinView, setPartyAtPin, type PageMap } from '../domain/map';
import { displayTitle } from '../domain/pages';
import { chainRest, planTripChain, timeWeight, tripText, walkTrip } from '../domain/pointcrawl';
import { formatDuration, journeyRecord } from '../domain/travel';
import type { Page } from '../domain/types';
import { flushEditors } from '../editor/flush';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { continuesJourney, type JourneyPart } from '../domain/journeyParts';
import { currentTravelMode, journeyLive, takeBackLastJourney, type MapTravelState } from './MapTravel';
import { storyIcon } from '../domain/story';
import { changePlayState } from './storyOps';
import { PlayMark } from './StoryMarks';
import { passWorld, playScene } from './tableOps';
import { TransitBar, useTransitView } from './MapTransit';
import type { MapCommit } from './useMapHistory';

interface Props {
  /** Seite und Reiter der Karte – damit die Orte der Szenen passen. */
  pageId: string;
  tabId: string;
  map: PageMap;
  travel: MapTravelState;
  commit: MapCommit;
  /** Die Kartenfläche auf eine andere Karte wechseln (Reise über mehrere Karten, siehe `MapTransit`). */
  showMap: (pageId: string, tabId: string, opts?: { back?: boolean }) => void;
}

export function MapTrip({ pageId, tabId, map, travel, commit, showMap }: Props) {
  const ws = useWorkspace();
  const app = useApp();
  // Eine Reise über das Netz (auch über mehrere Karten), die diese Karte berührt, geht vor. Wird auf der Karte eine
  // neue Route gewählt, endet sie (`useMapTravel`: setEnds / setTrip).
  const transit = useTransitView(pageId, tabId);
  if (transit) return <TransitBar pageId={pageId} tabId={tabId} atTable={travel.atTable} showMap={showMap} view={transit} />;
  const get = (id: string) => ws.get(id);
  const pinName = (id: string) => {
    const pin = map.pins.find((p) => p.id === id);
    return pin ? pinView(pin, get).name : 'Pin';
  };
  const pinPage = (id: string): Page | null => {
    const pin = map.pins.find((p) => p.id === id);
    return pin ? pinView(pin, get).page : null;
  };
  const where = { map, mapPageId: pageId, mapTabId: tabId };
  /** Reise über die Pins der Reihe nach: Start, Zwischenpunkte, Ziel. */
  const plan = (chain: readonly string[]) => planTripChain(where, chain, ws.world, ws.all(), currentTravelMode(), { usable: travel.visible, timed: timeWeight(map, currentTravelMode()) });

  /**
   * Das nächste Stück gehen: bis zum Halt oder Ziel. `onward`: es geht nach einem Halt weiter – das Stück gehört dann
   * zur selben Reise und wird mit ihr als Ganzes zurückgenommen.
   */
  const go = (chain: readonly string[], onward = false) => {
    const p = plan(chain);
    const to = chain[chain.length - 1];
    if (!p || to === undefined) return;
    const before = ws.world;
    const walked = walkTrip(before, p, (id) => pinPage(id)?.id ?? null);
    if (!walked) return;
    flushEditors();
    const { step } = walked;
    if (walked.world !== before) passWorld(ws, walked.world, travel.atTable ? 'Reise' : undefined);
    const after = setPartyAtPin(map, step.pinId);
    commit((m) => setPartyAtPin(m, step.pinId));
    const name = pinName(step.pinId);
    const passed = before.calendar === null ? ' Ohne Kalender vergeht keine Zeit.' : p.timed ? ` ${formatDuration(walked.world.now - before.now)} vergangen.` : ' Ohne Maßstab vergeht keine Zeit.';
    const text = step.arrived ? `Die Gruppe ist in ${name} angekommen.${passed}` : `Die Gruppe hält bei ${name}.${passed}`;
    const part: JourneyPart = { world: journeyRecord(before, walked.world), partyBefore: map.party, partyAfter: after.party, pinBefore: map.partyPinId, pinAfter: after.partyPinId, undone: false };
    const earlier = onward && travel.journey && continuesJourney(travel.journey.parts, map.party, map.partyPinId) ? travel.journey.parts : [];
    travel.setJourney({ text, parts: [...earlier, part] });
    // Die nächste Route beginnt bei der Gruppe – so tritt niemand dieselbe Reise doppelt an.
    travel.setEnds({ start: after.party ? { x: after.party.x, y: after.party.y, pinId: null, party: true } : null, end: null });
    // Weiter geht es später über die Zwischenpunkte, die noch nicht erreicht sind.
    const rest = chainRest(p.path, step.legs.length);
    travel.setTrip({ pinId: step.pinId, destPinId: to, rest, sceneIds: step.scenes.map((s) => s.id), arrived: step.arrived });
    // Angekommen: die Leiste oben sagt es (mit Zurücknehmen) – die Fläche „Route“ daneben geht zu, die Karte hat wieder Platz.
    if (step.arrived) travel.setTool('select');
    // Ankommen ändert nur den Ort der Gruppe – was am Tisch offen ist und welche Szene läuft, bleibt. Die Szenen hier
    // stehen in der Leiste: ansehen oder gleich spielen.
  };

  // Halt oder Ankunft gelten nur, solange die Gruppe noch dort steht – wurde sie von Hand versetzt, ist die Reise vorbei.
  const trip = travel.trip && map.party !== null && map.partyPinId === travel.trip.pinId ? travel.trip : null;
  if (trip) {
    const scenes = trip.sceneIds.map((id) => ws.get(id)).filter((p): p is Page => p !== undefined && p.deletedAt === null);
    const journey = journeyLive(travel.journey) ? travel.journey : null;
    const parts = journey ? journey.parts.filter((x) => !x.undone).length : 0;
    const head = scenes.length > 0 ? `${trip.arrived ? 'Angekommen in' : 'Halt bei'} ${pinName(trip.pinId)}:` : (journey?.text ?? `Die Gruppe steht bei ${pinName(trip.pinId)}.`);
    return (
      <div className="map-trip" role="status">
        <span className="map-trip-text">{head}</span>
        {scenes.map((s) => (
          <span key={s.id} className="map-trip-scene">
            <button type="button" className="ghost-btn" title="Szene öffnen" onClick={() => app.openPage(s.id)}>
              <PlayMark state={s.playState} />
              <PageIcon name={storyIcon(s)} size={13} /> Szene „{displayTitle(s)}“
            </button>
            {travel.atTable && ws.table.desk.scene !== s.id && (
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
        {!trip.arrived && (
          <>
            <button type="button" className="btn primary" title={`Weiter nach ${pinName(trip.destPinId)}`} onClick={() => go(trip.rest && trip.rest[0] === trip.pinId ? trip.rest : [trip.pinId, trip.destPinId], true)}>
              <Flag size={13} /> Weiterreisen
            </button>
            <button type="button" className="ghost-btn" title="Die Reise endet hier" onClick={() => travel.setTrip(null)}>
              Hier bleiben
            </button>
          </>
        )}
        {journey && (
          <button
            type="button"
            className="ghost-btn"
            title={parts > 1 ? 'Die ganze Reise zurück: Zeit, Ort der Gruppe und Gruppenmarke wie vor dem Aufbruch' : 'Zeit, Ort der Gruppe und Gruppenmarke wie vor der Reise'}
            onClick={() => takeBackLastJourney(ws, map, travel, commit)}
          >
            <Undo2 size={13} /> Zurücknehmen
          </button>
        )}
        <button type="button" className="icon-btn" title="Leiste schließen" onClick={() => travel.setTrip(null)}>
          <X size={14} />
        </button>
      </div>
    );
  }

  const crawl = travel.tool === 'route' ? travel.crawl : null;
  if (!crawl) return null;
  // Die Punkte der Route, die Pins sind (Start, Zwischenpunkte, Ziel) – geplant wird Stück für Stück wie die Linie.
  const chain = crawl.joints.map((j) => crawl.pinIds[j]).filter((id): id is string => id !== undefined);
  const p = plan(chain);
  if (!p) return null;
  const stop = p.stopIndex !== null ? p.legs[p.stopIndex] : undefined;
  return (
    <div className="map-trip" role="status">
      <span className="map-trip-text">{tripText(p, pinName)}</span>
      {stop && (
        <span className="map-trip-note" title={p.stopScenes.map((s) => displayTitle(s)).join(', ')}>
          Halt bei {pinName(stop.to)} (Szene)
        </span>
      )}
      <button type="button" className="btn primary" title="Die Zeit vergeht Stück für Stück, die Gruppe zieht von Pin zu Pin" onClick={() => go(chain)}>
        <Flag size={13} /> Reisen
      </button>
      <button type="button" className="ghost-btn" onClick={() => travel.setEnds({ start: null, end: null })}>
        Abbrechen
      </button>
    </div>
  );
}

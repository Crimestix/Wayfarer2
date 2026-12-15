/**
 * Karte am Spieltisch: dieselbe `MapView`, dieselbe rechte Fläche (`MapSide`) und dasselbe Messen und
 * Reisen wie im Wiki – nur sparsamer mit dem Platz:
 * - „Route“ ist das voreingestellte Werkzeug; die Reise heißt hier „Zeit verstreichen lassen“.
 * - Die Angaben stehen schmal neben der Karte, solange gemessen oder eine Route gelegt wird oder ein
 *   Objekt gewählt ist; in schmalen Flächen rücken sie unter die Karte. Der Text der Seite steht nicht daneben.
 * - Die Seite eines Pins steht nicht als Vorschau daneben: hat sie selbst eine Karte, wechselt die
 *   Kartenfläche dorthin (mit „Zurück“), sonst öffnet sie als Fläche daneben.
 * Zeit und Ort, die eine Reise ändert, schreibt `watchWorld` (tableOps) in die Mitschrift – auch das
 * Zurücknehmen; dafür ist hier nichts zu tun.
 */
import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import { flushEditors } from '../editor/flush';
import { hasCanvas, validSelection } from '../domain/map';
import { activePanel, enterMap, mapBack, mapRef, panelTitle, pinTarget, type MapPanel } from '../domain/table';
import { useApp, useWorkspace } from './context';
import { MapSide } from './MapSide';
import { MapTrip } from './MapTrip';
import { transitAfterHistoryStep } from './MapTransit';
import { MapView } from './MapView';
import { journeyLive, useMapTravel } from './MapTravel';
import { changeTable, openOnTable, tableNow } from './tableOps';
import { useMapHistory } from './useMapHistory';

interface Props {
  pageId: string;
  tabId: string;
  /** Die Kartenfläche, zu der diese Karte gehört; null = Kartenreiter innerhalb einer Seitenfläche. */
  panel: MapPanel | null;
  /** Kennung der Fläche, in der die Karte liegt – nur die Karte der aktiven Fläche hört auf Tasten. */
  hostId: string;
  /**
   * Die Karte steht in der einzigen Ansicht des Tisches (`LiveDesk`): eine Seite oder andere Karte öffnet dann dort
   * (die Karte bleibt unter „Zurück“ und „Karte der Gruppe“ erreichbar), die Karte hört immer auf Tasten.
   */
  oneView?: boolean;
  /** Nur mit `oneView`: steht die Karte gerade vorn? Ausgeblendet bleibt sie stehen (mit Reise und Verlauf), hört aber nicht auf Tasten. */
  shown?: boolean;
}

export function TableMap({ pageId, tabId, panel, hostId, oneView = false, shown = true }: Props) {
  const ws = useWorkspace();
  const app = useApp();
  const page = ws.get(pageId);
  const map = page?.tabs.find((t) => t.id === tabId)?.map;
  const [picked, setPicked] = useState<string[]>([]);
  const [zoom, setZoom] = useState(0);
  const history = useMapHistory(ws, pageId, tabId);
  const travel = useMapTravel(map, `${pageId}:${tabId}`, { atTable: true, oneView });
  // Was es nicht mehr gibt, ist auch nicht mehr gewählt.
  const selection = useMemo(() => {
    if (!map) return picked;
    return validSelection(map, picked);
  }, [picked, map]);
  if (!page || !map) return null;

  /** Strg+Z / Strg+Y: springt die Gruppenmarke dabei über die letzte Reise, gehen Zeit und Ort mit. */
  const step = (run: () => boolean) => () => {
    const party = () => ws.get(pageId)?.tabs.find((t) => t.id === tabId)?.map?.party ?? null;
    const before = party();
    if (!run()) return;
    const after = party();
    // Gehörte der Schritt zu einer Reise über mehrere Karten, geht die ganze Reise zurück – sonst wie bei einer Karte.
    if (!transitAfterHistoryStep(ws, pageId, tabId, before, after)) travel.afterHistoryStep(before, after);
  };

  /**
   * Pin geöffnet: hat die Seite selbst eine Karte, wechselt die Kartenfläche dorthin – sonst öffnet die Seite daneben.
   * Mit `tabId` (ein Ort auf seiner Karte) wechselt die Kartenfläche auf genau diesen Kartenreiter, sofern er eine
   * Fläche hat; `tabId: null` legt ausdrücklich den Text der Seite daneben.
   */
  const open = (id: string, opts?: { tabId?: string | null }) => {
    const target = ws.get(id);
    if (!target || target.deletedAt !== null) return;
    flushEditors();
    const wanted = opts?.tabId;
    if (wanted === null) {
      app.openPage(id, { tabId: null });
      return;
    }
    const wantedTab = wanted !== undefined ? target.tabs.find((t) => t.id === wanted) : undefined;
    const to = wantedTab ? (wantedTab.map && hasCanvas(wantedTab.map) ? { map: { pageId: id, tabId: wantedTab.id } } : { pageId: id }) : pinTarget(target);
    const otherMap = 'map' in to && !(to.map.pageId === pageId && to.map.tabId === tabId);
    if (panel && 'map' in to && otherMap) changeTable(ws, (t) => enterMap(t, panel.id, to.map));
    // Ein Eingang führt auch am Tisch mit einer Ansicht auf seine Karte, nicht auf den Text.
    else if (oneView && 'map' in to && otherMap) app.openPage(to.map.pageId, { tabId: to.map.tabId });
    else if (wantedTab) app.openPage(id, { tabId: wantedTab.id });
    else app.openPage(id);
  };

  /** Reise über mehrere Karten: die Kartenfläche wechselt mit (oder die Karte kommt als eigene Fläche auf den Tisch). */
  const showMap = (toPage: string, toTab: string, opts?: { back?: boolean }) => {
    if (panel) {
      // Zurück zur Karte, von der die Reise kam (Zurücknehmen): als Schritt „Zurück“, damit kein Umweg im Verlauf bleibt.
      const last = panel.back[panel.back.length - 1];
      const stepBack = opts?.back === true && last !== undefined && last.pageId === toPage && last.tabId === toTab;
      changeTable(ws, (t) => (stepBack ? mapBack(t, panel.id) : enterMap(t, panel.id, { pageId: toPage, tabId: toTab })));
    } else if (oneView) app.openPage(toPage, { tabId: toTab });
    else openOnTable(ws, mapRef(toPage, toTab), { activate: true });
  };

  // Beim Messen und bei der Route stehen die Angaben von Anfang an neben der Karte – so verdeckt später
  // nichts ein Ziel, das man gerade anklicken will. Sonst nur, wenn ein Objekt gewählt ist.
  const side = travel.tool === 'measure' || travel.tool === 'route' || selection.length > 0;
  // Eine Route, von der noch nichts steht: in schmalen Flächen bleibt der Platz dann der Karte (siehe Styles).
  const idle = travel.tool === 'route' && travel.ends.start === null && travel.ends.end === null && !journeyLive(travel.journey);

  const last = panel?.back[panel.back.length - 1];
  return (
    <div className="tp-map">
      <div className="map-layout tp-map-layout">
        {panel && last && (
          <button type="button" className="btn tp-map-back" title="Zurück zur vorherigen Karte" onClick={() => changeTable(ws, (t) => mapBack(t, panel.id))}>
            <ArrowLeft size={14} /> <span>{panelTitle({ kind: 'map', pageId: last.pageId, tabId: last.tabId, back: [] }, (id) => ws.get(id))}</span>
          </button>
        )}
        <MapView
          key={`${pageId}:${tabId}`}
          map={map}
          selection={selection}
          onSelect={setPicked}
          onOpen={open}
          commit={history.commit}
          onUndo={step(history.undo)}
          onRedo={step(history.redo)}
          onZoomFraction={setZoom}
          travel={travel}
          keysActive={oneView ? shown : activePanel(tableNow(ws))?.id === hostId}
          topBar={<MapTrip pageId={pageId} tabId={tabId} map={map} travel={travel} commit={history.commit} showMap={showMap} />}
          pageId={pageId}
          tabId={tabId}
        />
        {side && (
          <aside className={`map-side tp-map-side${idle ? ' idle' : ''}`}>
            <MapSide page={page} tabId={tabId} map={map} selection={selection} onSelect={setPicked} onOpen={open} commit={history.commit} zoomFraction={zoom} travel={travel} />
          </aside>
        )}
      </div>
    </div>
  );
}

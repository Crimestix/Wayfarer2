/**
 * Karte eines Kartenreiters (wie in LegendKeeper): Bild zum Ziehen und Zoomen, Pins darauf.
 * Klick auf einen Pin wählt ihn (Vorschau rechts), Doppelklick oder Umschalt-Klick öffnet seine Seite.
 * Gewählte Pins lassen sich ziehen; Seiten aus dem Baum lassen sich auf die Karte ziehen.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ImagePlus, Lock, MapPin as MapPinIcon, Maximize, MousePointer2, Replace } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pickImageFile } from '../editor/commands';
import { addPin, changePin, clampToMap, newPin, pinView, removePin, shapeName, updateMap, type MapPin, type PageMap } from '../domain/map';
import { makeId } from '../domain/pages';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PAGE_DRAG_TYPE } from './Home';
import { PageIcon } from './icons';

type Tool = 'select' | 'pin';

interface Props {
  page: Page;
  tabId: string;
  map: PageMap;
  selected: string | null;
  onSelect: (pinId: string | null) => void;
  /** Doppelklick / Umschalt-Klick auf einen verknüpften Pin. */
  onOpen: (pageId: string) => void;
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

const toLatLng = (x: number, y: number): L.LatLngExpression => [-y, x];

function pinHtml(pin: MapPin, icon: string, active: boolean): string {
  const glyph = renderToStaticMarkup(<PageIcon name={icon} size={pin.shape === 'pin' ? 14 : 15} strokeWidth={2.2} />);
  return `<div class="map-pin shape-${pin.shape}${active ? ' active' : ''}" style="--pin:${pin.color}"><span class="map-pin-body">${glyph}</span></div>`;
}

export function MapView({ page, tabId, map, selected, onSelect, onOpen }: Props) {
  const app = useApp();
  const ws = useWorkspace();
  const el = useRef<HTMLDivElement>(null);
  const lmap = useRef<L.Map | null>(null);
  const overlay = useRef<L.ImageOverlay | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Aktuelle Werte für Leaflet-Ereignisse, die nur einmal angemeldet werden.
  const live = useRef({ tool, locked, map, onSelect, onOpen, selected });
  live.current = { tool, locked, map, onSelect, onOpen, selected };

  const change = (fn: (m: PageMap) => PageMap) => ws.update(page.id, (p) => updateMap(p, tabId, fn), { immediate: true });
  const changeRef = useRef(change);
  changeRef.current = change;

  const chooseImage = async () => {
    const f = await pickImageFile();
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      const file = await app.saveImageFile(f);
      const size = await imageSize(app.imageUrl(file));
      // Gleich großes Bild: Maßstab bleibt; sonst passt er nicht mehr.
      change((m) => ({ ...m, file, width: size.width, height: size.height, scale: m.width === size.width && m.height === size.height ? m.scale : null }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const bounds = (): L.LatLngBoundsExpression => [[-map.height, 0], [0, map.width]];
  const fit = () => lmap.current?.fitBounds(bounds(), { animate: false, padding: [24, 24] });

  // Karte einmal aufbauen.
  useEffect(() => {
    if (!el.current || !map.file) return;
    const m = L.map(el.current, {
      crs: L.CRS.Simple,
      minZoom: -6,
      maxZoom: 4,
      zoomSnap: 0,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
      attributionControl: false,
      zoomControl: false,
      doubleClickZoom: false,
      boxZoom: false,
    });
    lmap.current = m;
    layer.current = L.layerGroup().addTo(m);
    m.on('click', (e) => {
      const cur = live.current;
      if (cur.tool === 'pin') {
        const at = clampToMap(cur.map, e.latlng.lng, -e.latlng.lat);
        const pin = newPin({ id: makeId(), x: at.x, y: at.y });
        changeRef.current((mm) => addPin(mm, pin));
        cur.onSelect(pin.id);
        if (!cur.locked) setTool('select');
      } else cur.onSelect(null);
    });
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      lmap.current = null;
      overlay.current = null;
      layer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.file === null]);

  // Bild (neu) einsetzen und einpassen.
  useEffect(() => {
    const m = lmap.current;
    if (!m || !map.file) return;
    overlay.current?.remove();
    overlay.current = L.imageOverlay(isUrl(map.file) ? map.file : app.imageUrl(map.file), bounds()).addTo(m);
    overlay.current.bringToBack();
    m.setMaxBounds(L.latLngBounds([[-map.height * 1.5, -map.width * 0.5], [map.height * 0.5, map.width * 1.5]]));
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.file, map.width, map.height]);

  // Esc hebt Werkzeug und Auswahl auf, Entf löscht den gewählten Pin – nicht, während man schreibt.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const cur = live.current;
      if (e.key === 'Escape') {
        setTool('select');
        cur.onSelect(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && cur.selected) {
        const id = cur.selected;
        e.preventDefault();
        cur.onSelect(null);
        changeRef.current((mm) => removePin(mm, id));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Pins zeichnen.
  const all = ws.all();
  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    for (const shape of map.shapes) {
      const pts = shape.points.map(([x, y]) => toLatLng(x, y));
      const style: L.PolylineOptions = { color: shape.color, weight: shape.width, ...(shape.dashed ? { dashArray: `${shape.width * 3} ${shape.width * 3}` } : {}) };
      const line = shape.kind === 'region' ? L.polygon(pts, { ...style, fillColor: shape.color, fillOpacity: shape.fill }) : L.polyline(pts, style);
      const name = shapeName(shape, (id) => ws.get(id));
      if (name && shape.label !== 'never') line.bindTooltip(name, { permanent: shape.label === 'always', sticky: shape.label !== 'always', direction: 'center', className: 'map-pin-label' });
      const target = shape.pageId;
      if (target && ws.get(target)?.deletedAt === null) {
        line.on('dblclick', (e) => {
          L.DomEvent.stopPropagation(e);
          live.current.onOpen(target);
        });
        line.on('click', (e) => {
          if (!e.originalEvent.shiftKey) return;
          L.DomEvent.stopPropagation(e);
          live.current.onOpen(target);
        });
      }
      group.addLayer(line);
    }
    for (const pin of map.pins) {
      const view = pinView(pin, (id) => ws.get(id));
      const active = pin.id === selected;
      const marker = L.marker(toLatLng(pin.x, pin.y), {
        icon: L.divIcon({ className: 'map-pin-wrap', html: pinHtml(pin, view.icon, active), iconSize: [30, 30], iconAnchor: pin.shape === 'pin' ? [15, 30] : [15, 15] }),
        draggable: active,
        keyboard: false,
        zIndexOffset: active ? 1000 : 0,
      });
      if (pin.label !== 'never') {
        marker.bindTooltip(view.name, { permanent: pin.label === 'always', direction: 'bottom', offset: pin.shape === 'pin' ? [0, 2] : [0, 14], className: 'map-pin-label' });
      }
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (e.originalEvent.shiftKey && view.page) live.current.onOpen(view.page.id);
        else live.current.onSelect(pin.id);
      });
      marker.on('dblclick', (e) => {
        L.DomEvent.stopPropagation(e);
        if (view.page) live.current.onOpen(view.page.id);
      });
      marker.on('dragend', () => {
        const ll = marker.getLatLng();
        const at = clampToMap(live.current.map, ll.lng, -ll.lat);
        changeRef.current((mm) => changePin(mm, pin.id, at));
      });
      group.addLayer(marker);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.pins, map.shapes, selected, all, map.file]);

  if (!map.file) {
    return (
      <div className="map-empty">
        <button type="button" className="map-empty-btn" disabled={busy} onClick={() => void chooseImage()}>
          <ImagePlus size={26} strokeWidth={1.5} />
          <span>{busy ? 'Lädt …' : 'Kartenbild wählen'}</span>
          <span className="muted small">Ein Bild deiner Karte (PNG, JPG, WebP). Danach setzt du Pins darauf.</span>
        </button>
        {error && <p className="danger-text">{error}</p>}
      </div>
    );
  }

  return (
    <div
      className={`map-stage tool-${tool}`}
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
        change((mm) => addPin(mm, pin));
        onSelect(pin.id);
      }}
    >
      <div ref={el} className="map-canvas" />
      <div className="map-tools" role="toolbar" aria-label="Kartenwerkzeuge">
        <button type="button" className={tool === 'select' ? 'on' : ''} title="Zeigen und auswählen (Esc)" onClick={() => setTool('select')}>
          <MousePointer2 size={16} />
        </button>
        <button type="button" className={tool === 'pin' ? 'on' : ''} title="Pin setzen – auf die Karte klicken" onClick={() => setTool(tool === 'pin' ? 'select' : 'pin')}>
          <MapPinIcon size={16} />
        </button>
        <button type="button" className={locked ? 'on' : ''} title="Werkzeug festhalten: mehrere Pins hintereinander setzen" onClick={() => setLocked(!locked)}>
          <Lock size={14} />
        </button>
        <span className="map-tools-sep" />
        <button type="button" title="Alles zeigen" onClick={fit}>
          <Maximize size={15} />
        </button>
        <button type="button" title="Anderes Kartenbild wählen (Pins bleiben)" disabled={busy} onClick={() => void chooseImage()}>
          <Replace size={15} />
        </button>
      </div>
      {error && <p className="map-error danger-text">{error}</p>}
    </div>
  );
}

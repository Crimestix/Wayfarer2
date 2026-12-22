/**
 * Rechte Fläche neben der Karte, je nach Auswahl:
 * Messen oder Route gewählt = deren Fläche (siehe `MapTravel`); nichts gewählt = der Text der Seite; ein Pin, eine Form oder eine Beschriftung = dessen Angaben
 * und die Vorschau der verknüpften Seite (wie „Peek“ in LegendKeeper); mehrere = gemeinsame Angaben.
 */
import { keyLabel } from '../domain/keys';
import { ArrowUpRight, Compass, Copy, Flag, FilePlus, Link2Off, MapPin as MapPinIcon, Pentagon, Spline, Trash, Type, Waypoints, X } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { PageEditor } from '../editor/Editor';
import { flushEditors } from '../editor/flush';
import {
  addGroup, addLink, changeLabel, changeLink, changePin, changeShape, duplicateObjects, formatMeasure, linksOf, objectById, pathLength, PIN_COLORS, pinNames, pinView, regionArea,
  regionPerimeter, removeLink, removeObjects, setEntrance, setPartyAtPin, setObjectsColor, setObjectsGroup, setObjectsZoom, unlinkObjects, zoomSpan,
  type LabelSize, type LabelVisibility, type MapLabel, type MapLink, type MapObject, type MapPin, type MapShape, type PageMap, type PinKind, type ZoomRange,
} from '../domain/map';
import { autoPinKind, kindIndex, PIN_KIND_LABELS, PIN_KINDS, setPinsKind } from '../domain/pinKind';
import { displayTitle, makeId } from '../domain/pages';
import { sectionOf } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import type { MapCommit } from './useMapHistory';
import { PageSearch } from './Home';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { groupName } from './MapList';
import { currentTravelMode, MeasurePanel, routeToPin, RoutePanel, type MapTravelState } from './MapTravel';
import { partyElsewhere, placePartyHere, transitFromTo, transitToPin } from './MapTransit';
import { kindName, playStateLabel, storyIcon } from '../domain/story';
import { crawlStart, fixedMinutes, linkText, pinPath } from '../domain/pointcrawl';
import { addLine, changeLine, formatExactMinutes, lineById, lineLabel, linkMinutes, parseMinutes } from '../domain/transit';
import { formatDuration } from '../domain/travel';
import { scenesForPin } from '../domain/scenes';
import { StageSearch } from './StagePicker';
import { changeWait, createSceneAt, stageAt } from './whereOps';
import { PlayMark } from './StoryMarks';

interface Props {
  page: Page;
  tabId: string;
  map: PageMap;
  /** Gewählte Objekte der Karte (Pins, Formen, Beschriftungen). */
  selection: string[];
  onSelect: (ids: string[]) => void;
  onOpen: (pageId: string) => void;
  /** Einzige Stelle, über die die Karte geändert wird (sofort gespeichert, rückgängig machbar). */
  commit: MapCommit;
  /** Jetzige Zoomstufe der Karte als Anteil 0 bis 1 (für „ab jetziger Zoomstufe“). */
  zoomFraction: number;
  /** Messen und Route: solange eines der beiden Werkzeuge gewählt ist, steht hier dessen Fläche. */
  travel?: MapTravelState;
}

/** Was jede Fläche für ein einzelnes Objekt braucht. */
interface PanelProps {
  page: Page;
  /** Kartenreiter, zu dem die Karte gehört. */
  tabId: string;
  map: PageMap;
  onSelect: Props['onSelect'];
  onOpen: Props['onOpen'];
  commit: MapCommit;
  zoomFraction: number;
  /** Am Spieltisch: ohne Vorschau der verknüpften Seite – sie öffnet dort als eigene Fläche. */
  compact: boolean;
  travel: MapTravelState | undefined;
}

const LABELS: { id: LabelVisibility; label: string }[] = [
  { id: 'hover', label: 'Beim Darüberfahren' },
  { id: 'always', label: 'Immer' },
  { id: 'never', label: 'Nie' },
];
const SIZES: { id: LabelSize; label: string }[] = [
  { id: 'small', label: 'Klein' },
  { id: 'medium', label: 'Mittel' },
  { id: 'large', label: 'Groß' },
];

export function MapSide({ page, tabId, map, selection, onSelect, onOpen, commit, zoomFraction, travel }: Props) {
  if (travel?.tool === 'measure') return <MeasurePanel map={map} travel={travel} commit={commit} />;
  if (travel?.tool === 'route') return <RoutePanel map={map} travel={travel} commit={commit} pageId={page.id} tabId={tabId} />;
  const compact = travel?.atTable === true;
  const shared: PanelProps = { page, tabId, map, onSelect, onOpen, commit, zoomFraction, compact, travel };
  if (selection.length > 1) return <ManyPanel {...shared} ids={selection} />;
  const link = selection.length === 1 ? map.links.find((l) => l.id === selection[0]) : undefined;
  if (link) return <LinkPanel key={link.id} {...shared} link={link} />;
  const ref = selection.length === 1 ? objectById(map, selection[0] as string) : null;
  if (!ref) {
    // Am Tisch steht der Text der Seite nicht noch einmal neben der Karte.
    if (compact) return null;
    return (
      <div className="map-side-body">
        <PageEditor key={`${page.id}:main`} page={page} tabId={null} addButton={false} />
      </div>
    );
  }
  if (ref.type === 'pin') return <PinPanel key={ref.object.id} {...shared} pin={ref.object} />;
  if (ref.type === 'shape') return <ShapePanel key={ref.object.id} {...shared} shape={ref.object} />;
  return <LabelPanel key={ref.object.id} {...shared} label={ref.object} />;
}

// ---------------------------------------------------------------- Gemeinsame Bausteine

const linkedPageOf = (pageId: string | null, get: (id: string) => Page | undefined): Page | null => {
  const p = pageId ? get(pageId) : undefined;
  return p && p.deletedAt === null ? p : null;
};

/** Neue Unterseite der Kartenseite anlegen (für „Neue Seite dafür anlegen“). */
function useCreateLinked(page: Page): (title: string) => Page {
  const app = useApp();
  return (title) => app.createPage({ parentId: page.id, section: sectionOf(page), title: title.trim(), open: false });
}

/** Verknüpfung mit einer Seite: suchen, neu anlegen, öffnen, lösen. */
function LinkSection({
  linked,
  what,
  onLink,
  onCreate,
  onUnlink,
  onOpen,
  children,
}: {
  linked: Page | null;
  /** Wovon die Rede ist, für die Hinweise: „den Pin“, „die Fläche“ … */
  what: string;
  onLink: (target: Page) => void;
  onCreate: () => void;
  onUnlink: () => void;
  onOpen: (pageId: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="pin-section">
      <span className="pin-label">Seite</span>
      {linked ? (
        <>
          <div className="pin-link">
            <button type="button" className="pin-link-page" title={`Seite öffnen (auch: Doppelklick auf ${what})`} onClick={() => onOpen(linked.id)}>
              <PageIcon name={storyIcon(linked)} size={14} />
              <span>{displayTitle(linked)}</span>
              <ArrowUpRight size={13} />
            </button>
            <button type="button" className="icon-btn" title="Verknüpfung lösen" onClick={onUnlink}>
              <Link2Off size={15} />
            </button>
          </div>
          {children}
        </>
      ) : (
        <>
          <PageSearch
            placeholder="Mit einer Seite verknüpfen …"
            onPick={(target) => {
              flushEditors();
              onLink(target);
            }}
          />
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              flushEditors();
              onCreate();
            }}
          >
            <FilePlus size={14} /> Neue Seite dafür anlegen
          </button>
        </>
      )}
    </div>
  );
}

/** Farbwahl: feste Farben und eine eigene. `value` null = die gewählten Objekte haben verschiedene Farben. */
function ColorRow({ value, onPick }: { value: string | null; onPick: (color: string, typing: boolean) => void }) {
  return (
    <div className="pin-swatches">
      {PIN_COLORS.map((c) => (
        <button key={c} type="button" className={`pin-swatch${value === c ? ' on' : ''}`} style={{ background: c }} title="Farbe" onClick={() => onPick(c, false)} />
      ))}
      <input type="color" className="pin-color" value={value ?? '#888888'} title="Eigene Farbe" onChange={(e) => onPick(e.target.value, true)} />
    </div>
  );
}

const percent = (v: number) => Math.round(v * 100);

/**
 * Sichtbarkeit nach Zoomstufe: zwei Regler von 0 % (ganz weit weg) bis 100 % (ganz nah).
 * `mixed`: die gewählten Objekte haben verschiedene Bereiche (gezeigt wird der erste).
 */
function ZoomSection({ zoom, current, mixed = false, onChange }: { zoom: ZoomRange; current: number; mixed?: boolean; onChange: (zoom: ZoomRange, typing: boolean) => void }) {
  const [from, to] = zoom;
  // Der andere Regler weicht mit aus, damit „ab“ nie über „bis“ liegt.
  const setFrom = (v: number, typing: boolean) => onChange([v, Math.max(v, to)], typing);
  const setTo = (v: number, typing: boolean) => onChange([Math.min(from, v), v], typing);
  const full = from <= 0 && to >= 1;
  const row = (label: string, value: number, set: (v: number, typing: boolean) => void) => (
    <div className="zoom-row">
      <span className="zoom-name">{label}</span>
      <input type="range" min={0} max={100} step={1} value={percent(value)} aria-label={label} onChange={(e) => set(Number(e.target.value) / 100, true)} />
      <span className="zoom-value">{percent(value)} %</span>
      <button type="button" className="ghost-btn zoom-now" title={`Auf die jetzige Zoomstufe der Karte setzen (${percent(current)} %)`} onClick={() => set(current, false)}>
        jetzige Zoomstufe
      </button>
    </div>
  );
  return (
    <div className="pin-section">
      <span className="pin-label">Sichtbar nach Zoomstufe</span>
      {row('Sichtbar ab', from, setFrom)}
      {row('Sichtbar bis', to, setTo)}
      <p className="pin-help">
        Nur in diesem Zoombereich ist das Objekt auf der Karte zu sehen (0 % = ganz weit weg, 100 % = ganz nah); Gewähltes bleibt beim Bearbeiten sichtbar.
        {mixed ? ' Die gewählten Objekte haben bisher verschiedene Bereiche.' : ''}
      </p>
      {!full && (
        <button type="button" className="ghost-btn" onClick={() => onChange([0, 1], false)}>
          Immer sichtbar
        </button>
      )}
    </div>
  );
}

const NEW_GROUP = '\u0000new';
const MIXED_GROUP = '\u0000mixed';

/** Gruppenwahl für ein oder mehrere Objekte; eine neue Gruppe lässt sich gleich hier anlegen. */
function GroupSection({ map, ids, value, commit }: { map: PageMap; ids: string[]; /** undefined = verschiedene Gruppen */ value: string | null | undefined; commit: MapCommit }) {
  const [naming, setNaming] = useState<string | null>(null);
  // Esc verwirft – das Verlassen des Feldes danach soll dann nichts mehr anlegen.
  const cancelled = useRef(false);
  const create = () => {
    const name = (naming ?? '').trim();
    const skip = cancelled.current || naming === null;
    cancelled.current = false;
    setNaming(null);
    if (skip || !name) return;
    const id = makeId();
    commit((m) => setObjectsGroup(addGroup(m, id, name), ids, id));
  };
  return (
    <div className="pin-section">
      <span className="pin-label">Gruppe</span>
      {naming === null ? (
        <select
          className="input small"
          value={value === undefined ? MIXED_GROUP : (value ?? '')}
          onChange={(e) => {
            const v = e.target.value;
            if (v === NEW_GROUP) {
              cancelled.current = false;
              setNaming('');
            }
            else if (v !== MIXED_GROUP) commit((m) => setObjectsGroup(m, ids, v === '' ? null : v));
          }}
        >
          {value === undefined && <option value={MIXED_GROUP}>Verschiedene Gruppen</option>}
          <option value="">Ohne Gruppe</option>
          {map.groups.map((g) => (
            <option key={g.id} value={g.id}>{groupName(g)}{g.hidden ? ' (ausgeblendet)' : ''}</option>
          ))}
          <option value={NEW_GROUP}>Neue Gruppe …</option>
        </select>
      ) : (
        <input
          className="input small"
          placeholder="Name der neuen Gruppe, dann Enter"
          value={naming}
          autoFocus
          onChange={(e) => setNaming(e.target.value)}
          onBlur={create}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              cancelled.current = true;
              setNaming(null);
            }
          }}
        />
      )}
    </div>
  );
}

/** Zoom und Gruppe – für jedes einzelne Objekt gleich. */
function ZoomAndGroup({ map, object, commit, zoomFraction }: { map: PageMap; object: MapObject; commit: MapCommit; zoomFraction: number }) {
  const ids = [object.id];
  return (
    <>
      <ZoomSection zoom={object.zoom} current={zoomFraction} onChange={(z, typing) => commit((m) => setObjectsZoom(m, ids, z), typing ? { coalesce: `zoom:${object.id}` } : undefined)} />
      <GroupSection map={map} ids={ids} value={object.groupId} commit={commit} />
    </>
  );
}

/** Mit verknüpfter Seite klappen die Einstellungen ein, damit die Vorschau gleich zu sehen ist. */
function Settings({ folded, title, children }: { folded: boolean; title: string; children: ReactNode }) {
  if (!folded) return <>{children}</>;
  return (
    <details className="pin-more">
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function Preview({ linked }: { linked: Page | null }) {
  if (!linked) return null;
  return (
    <div className="pin-preview">
      <PageEditor key={`${linked.id}:main`} page={linked} tabId={null} addButton={false} />
    </div>
  );
}

function DeleteButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <button type="button" className="ghost-btn pin-delete" onClick={onDelete}>
      <Trash size={14} /> {label}
    </button>
  );
}

const AUTO_KIND = '';
const MIXED_KIND = '\u0000mixed';

/**
 * Art eines oder mehrerer Pins: Automatisch (aus der Seite) oder selbst gewählt. `value` undefined = die Pins haben
 * verschiedene Einstellungen; `auto` = was „Automatisch“ gerade ergibt (null, wenn es für mehrere verschieden ist).
 */
function KindRow({ value, auto, onPick }: { value: PinKind | null | undefined; auto: PinKind | null; onPick: (kind: PinKind | null) => void }) {
  return (
    <label className="pin-row pin-kind-row">
      <span>Art</span>
      <select
        className="input small"
        value={value === undefined ? MIXED_KIND : (value ?? AUTO_KIND)}
        title="Die Art bestimmt die Form des Pins; automatisch folgt sie der verknüpften Seite (Person, Ort, Ereignis, sonst Sache)"
        onChange={(e) => {
          const v = e.target.value;
          if (v === MIXED_KIND) return;
          onPick(PIN_KINDS.find((k) => k === v) ?? null);
        }}
      >
        {value === undefined && <option value={MIXED_KIND}>Verschiedene</option>}
        <option value={AUTO_KIND}>{auto ? `Automatisch (${PIN_KIND_LABELS[auto]})` : 'Automatisch'}</option>
        {PIN_KINDS.map((k) => (
          <option key={k} value={k}>{PIN_KIND_LABELS[k]}</option>
        ))}
      </select>
    </label>
  );
}

const CloseButton = ({ onSelect }: { onSelect: Props['onSelect'] }) => (
  <button type="button" className="icon-btn" title="Auswahl aufheben (Esc)" onClick={() => onSelect([])}>
    <X size={16} />
  </button>
);

// ---------------------------------------------------------------- Pin

function PinPanel({ page, tabId, map, pin, onSelect, onOpen, commit, zoomFraction, compact, travel }: PanelProps & { pin: MapPin }) {
  const ws = useWorkspace();
  const createLinked = useCreateLinked(page);
  const [iconAt, setIconAt] = useState<Point | null>(null);
  const view = pinView(pin, (id) => ws.get(id));
  const linked = view.page;
  const synced = linked !== null && pin.sync;
  /** `field`: Tipp-Feld – schnelles Tippen zählt als ein Schritt für „Rückgängig“. */
  const set = (patch: Partial<MapPin>, field?: string) => commit((m) => changePin(m, pin.id, patch), field ? { coalesce: `${field}:${pin.id}` } : undefined);
  const link = (target: Page) => set({ pageId: target.id, sync: true });
  const remove = () => {
    onSelect([]);
    commit((m) => removeObjects(m, [pin.id]));
  };

  return (
    <div className="map-side-body">
      <div className="pin-head">
        <button
          type="button"
          className="pin-icon-btn"
          style={{ color: pin.color }}
          title={synced ? 'Symbol kommt von der Seite' : 'Symbol ändern'}
          disabled={synced}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setIconAt({ x: r.left, y: r.bottom + 6 });
          }}
        >
          <PageIcon name={view.icon} size={20} strokeWidth={2.1} />
        </button>
        {synced ? (
          <button type="button" className="pin-title" title="Seite öffnen" onClick={() => onOpen(linked.id)}>
            {view.name}
          </button>
        ) : (
          <input className="pin-name" placeholder="Name des Pins" value={pin.name} autoFocus={pin.name === '' && !linked} onChange={(e) => set({ name: e.target.value }, 'name')} />
        )}
        <CloseButton onSelect={onSelect} />
      </div>

      <LinkSection
        linked={linked}
        what="den Pin"
        onLink={link}
        onCreate={() => link(createLinked(pin.name))}
        onUnlink={() => commit((m) => unlinkObjects(m, [pin.id], (id) => ws.get(id)))}
        onOpen={onOpen}
      >
        {linked && (
          <label className="pin-check">
            <input type="checkbox" checked={pin.sync} onChange={(e) => set({ sync: e.target.checked, ...(e.target.checked ? {} : { name: pin.name || displayTitle(linked), icon: linked.icon }) })} />
            Name und Symbol von der Seite übernehmen
          </label>
        )}
      </LinkSection>

      <div className="pin-section">
        <KindRow value={pin.kind} auto={autoPinKind(pin, kindIndex(ws.all(), ws.events))} onPick={(kind) => commit((m) => setPinsKind(m, [pin.id], kind))} />
      </div>

      {travel && <PartySection pageId={page.id} tabId={tabId} map={map} pin={pin} travel={travel} commit={commit} onSelect={onSelect} />}
      <ScenesHere page={page} tabId={tabId} pinId={pin.id} onOpen={onOpen} atTable={travel?.atTable === true} />
      <LinksSection map={map} pin={pin} commit={commit} />

      <Settings folded={linked !== null} title="Pin bearbeiten">
        <div className="pin-section">
          <span className="pin-label">Aussehen</span>
          <ColorRow value={pin.color} onPick={(color, typing) => set({ color }, typing ? 'color' : undefined)} />
          <label className="pin-row">
            <span>Beschriftung</span>
            <select className="input small" value={pin.label} onChange={(e) => set({ label: e.target.value as LabelVisibility })}>
              {LABELS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="pin-section">
          <span className="pin-label">Notiz</span>
          <textarea className="input pin-note" rows={2} placeholder="Kurze Notiz zum Pin" value={pin.note} onChange={(e) => set({ note: e.target.value }, 'note')} />
        </div>

        <ZoomAndGroup map={map} object={pin} commit={commit} zoomFraction={zoomFraction} />
        <DeleteButton label="Pin löschen" onDelete={remove} />
      </Settings>

      {!compact && <Preview linked={linked} />}
      {iconAt && <IconPicker at={iconAt} current={pin.icon} onPick={(icon) => set({ icon })} onClose={() => setIconAt(null)} />}
    </div>
  );
}

/**
 * Die Gruppe und dieser Pin (nur auf Karten mit Verbindungen): „Gruppe hierher stellen“ (ohne Zeit) und „Hierhin
 * reisen“ (über die Verbindungen – die Leiste oben auf der Karte fragt nach).
 */
function PartySection({
  pageId,
  tabId,
  map,
  pin,
  travel,
  commit,
  onSelect,
}: {
  pageId: string;
  tabId: string;
  map: PageMap;
  pin: MapPin;
  travel: MapTravelState;
  commit: MapCommit;
  onSelect: (ids: string[]) => void;
}) {
  const ws = useWorkspace();
  // Ist die Gruppe nach ihrem Ort auf einer anderen Karte, zählt eine hier zurückgelassene Marke nicht.
  const elsewhere = partyElsewhere(ws, pageId, tabId);
  const here = !elsewhere && map.party !== null && map.partyPinId === pin.id;
  const from = crawlStart(map);
  // Steht die Gruppe auf dieser Karte, über deren Verbindungen; sonst über das Netz (auch von einer anderen Karte her –
  // dann immer, die Leiste oben sagt, falls kein Weg hinführt).
  const crawl = !elsewhere && map.party !== null && from !== null && from !== pin.id && pinPath(map, from, pin.id, { usable: travel.visible }) !== null;
  const transit = elsewhere || (!crawl && !here && transitFromTo(ws, pageId, tabId, pin.id) !== null);
  const reachable = crawl || transit;
  if (map.links.length === 0 && !transit) return null;
  return (
    <div className="pin-section">
      <span className="pin-label">Gruppe</span>
      {here ? (
        <p className="pin-help">Die Gruppe steht hier.</p>
      ) : (
        <div className="pin-party-actions">
          {reachable && (
            <button
              type="button"
              className="ghost-btn"
              title="Über die Verbindungen hierher reisen – die Zeit vergeht, unterwegs hält die Reise, wo eine Szene wartet"
              onClick={() => {
                if (crawl ? routeToPin(map, travel, pin.id) : transitToPin(ws, pageId, tabId, pin.id)) onSelect([]);
              }}
            >
              <Compass size={14} /> Hierhin reisen
            </button>
          )}
          <button type="button" className="ghost-btn" title="Die Gruppe steht danach auf diesem Pin – ohne dass Zeit vergeht" onClick={() => { commit((m) => setPartyAtPin(m, pin.id)); placePartyHere(ws, pageId, pin); }}>
            <Flag size={14} /> Gruppe hierher stellen
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * „Szenen hier“: Seiten der Geschichte, die an diesem Pin warten – wartende zuerst, mit Spielstand und Zeit; „×“
 * löst eine vom Ort (mit „Zurücknehmen“). Darunter, klein: eine Szene hier anlegen oder eine vorhandene hier spielen
 * lassen. Ohne Szenen bleibt nur diese eine Zeile.
 */
function ScenesHere({ page, tabId, pinId, onOpen, atTable }: { page: Page; tabId: string; pinId: string; onOpen: (pageId: string) => void; atTable: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const world = ws.world;
  const pin = useMemo(() => ({ mapPageId: page.id, mapTabId: tabId, pinId }), [page.id, tabId, pinId]);
  const scenes = useMemo(() => scenesForPin(pin, all, world, atTable), [pin, all, world, atTable]);
  const [mode, setMode] = useState<'none' | 'new' | 'pick'>('none');
  const [title, setTitle] = useState('');
  const sceneName = kindName(ws.story.kindNames, 'scene');
  return (
    <div className="pin-section">
      <span className="pin-label">Szenen hier</span>
      {scenes.length > 0 && (
        <div className="pin-scenes">
          {scenes.map(({ page: s, timeText, waiting }) => (
            <div key={s.id} className={`pin-scene-row${waiting ? ' is-waiting' : ''}`}>
              <button type="button" className={`pin-scene${s.playState ? ` is-${s.playState}` : ''}`} title={playStateLabel(s.playState)} onClick={() => (atTable ? app.openPage(s.id) : onOpen(s.id))}>
                <PlayMark state={s.playState} />
                <PageIcon name={storyIcon(s)} size={14} />
                <span className="pin-scene-text">
                  <span className="pin-scene-title">{displayTitle(s)}</span>
                  {timeText && <span className="muted small pin-scene-time">{timeText}</span>}
                </span>
              </button>
              <button type="button" className="icon-btn pin-scene-off" title="Lösen – die Szene wartet dann überall" aria-label="Vom Ort lösen" onClick={() => changeWait(app, s.id, null)}>
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      {mode === 'new' && (
        <input
          autoFocus
          className="input small"
          placeholder="Name (leer: Ohne Titel)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => setMode('none')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setMode('none');
            } else if (e.key === 'Enter') {
              e.preventDefault();
              createSceneAt(app, pin, title.trim());
              setTitle('');
              setMode('none');
            }
          }}
        />
      )}
      {mode === 'pick' && (
        <StageSearch
          autoFocus
          pin={pin}
          onCancel={() => setMode('none')}
          onPick={(p) => {
            stageAt(app, p.id, pin);
            setMode('none');
          }}
        />
      )}
      <div className="pin-scene-add">
        <button type="button" className="ghost-btn" title={`Neue Seite der Geschichte (${sceneName}), die an diesem Ort wartet`} onMouseDown={(e) => e.preventDefault()} onClick={() => setMode(mode === 'new' ? 'none' : 'new')}>
          <FilePlus size={13} /> {sceneName} hier anlegen …
        </button>
        <button type="button" className="ghost-btn" title="Eine vorhandene Seite der Geschichte an diesem Ort warten lassen" onMouseDown={(e) => e.preventDefault()} onClick={() => setMode(mode === 'pick' ? 'none' : 'pick')}>
          <MapPinIcon size={13} /> Vorhandene Szene hierher legen …
        </button>
      </div>
    </div>
  );
}

/**
 * Verbindungen eines Pins (Pointcrawl): Ziel, Länge und Dauer (mit Maßstab), Notiz; neue Verbindung über die Liste
 * der übrigen Pins; dazu „Eingang dieser Karte“.
 */
function LinksSection({ map, pin, commit }: { map: PageMap; pin: MapPin; commit: MapCommit }) {
  const ws = useWorkspace();
  const get = (id: string) => ws.get(id);
  const mine = linksOf(map, pin.id);
  const mode = currentTravelMode();
  const linkedIds = new Set(mine.map((x) => x.other));
  // Unterscheidbare Namen: mehrere unbenannte Pins heißen „Pin 1“, „Pin 2“ …
  const names = pinNames(map, get);
  const others = map.pins
    .filter((p) => p.id !== pin.id && !linkedIds.has(p.id))
    .map((p) => ({ id: p.id, name: names.get(p.id) ?? pinView(p, get).name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return (
    <div className="pin-section">
      <span className="pin-label">Verbindungen</span>
      {mine.length > 0 && (
        <div className="pin-links">
          {mine.map(({ link, other }) => {
            const target = map.pins.find((p) => p.id === other);
            const text = linkText(map, link, mode);
            return (
              <div key={link.id} className="pin-link-row">
                <div className="pin-link-line">
                  <Waypoints size={13} className="muted" />
                  <span className="pin-link-name">{target ? (names.get(target.id) ?? pinView(target, get).name) : 'Pin'}</span>
                  {text && <span className="muted small">{text}</span>}
                  <button type="button" className="icon-btn" title={keyLabel('Verbindung löschen (Strg+Z holt sie zurück)')} onClick={() => commit((m) => removeLink(m, link.id))}>
                    <X size={14} />
                  </button>
                </div>
                <input
                  className="input small pin-link-note"
                  placeholder="Notiz zur Verbindung"
                  value={link.note}
                  onChange={(e) => commit((m) => changeLink(m, link.id, { note: e.target.value }), { coalesce: `link-note:${link.id}` })}
                />
              </div>
            );
          })}
        </div>
      )}
      {others.length > 0 && (
        <select
          className="input small"
          value=""
          aria-label="Verbinden mit …"
          onChange={(e) => {
            const b = e.target.value;
            if (b) commit((m) => addLink(m, { id: makeId(), a: pin.id, b }));
          }}
        >
          <option value="">Verbinden mit …</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      )}
      {map.scale === null && mine.length > 0 && <p className="pin-help">Ohne Maßstab zählen die Schritte; Länge und Dauer kommen mit dem Maßstab (Messen).</p>}
      <label className="pin-check">
        <input type="checkbox" checked={pin.entrance} onChange={(e) => commit((m) => setEntrance(m, pin.id, e.target.checked))} />
        Eingang dieser Karte
      </label>
    </div>
  );
}

// ---------------------------------------------------------------- Verbindung

/** Eine gewählte Verbindung: von › nach, Länge und Dauer, Notiz, löschen. Die Knickpunkte zieht man auf der Karte. */
function LinkPanel({ map, link, onSelect, commit }: PanelProps & { link: MapLink }) {
  const ws = useWorkspace();
  const get = (id: string) => ws.get(id);
  const names = pinNames(map, get);
  const name = (id: string) => names.get(id) ?? 'Pin';
  const mode = currentTravelMode();
  const text = linkText(map, link, mode);
  const remove = () => {
    onSelect([]);
    commit((m) => removeLink(m, link.id));
  };
  return (
    <div className="map-side-body">
      <div className="pin-head">
        <span className="pin-icon-btn" title="Verbindung" style={lineById(ws.transit, link.lineId) ? { color: lineById(ws.transit, link.lineId)?.color } : undefined}>
          <Waypoints size={20} strokeWidth={2.1} />
        </span>
        <span className="pin-link-title">
          {name(link.a)} › {name(link.b)}
        </span>
        <CloseButton onSelect={onSelect} />
      </div>
      {text && (
        <div className="pin-measures">
          <span className="pin-measure">
            <span className="pin-label">{map.scale ? 'Länge' : 'Dauer'}</span> {text}
          </span>
        </div>
      )}
      <LineSection link={link} commit={commit} />
      <DurationSection map={map} link={link} commit={commit} />
      <div className="pin-section">
        <span className="pin-label">Notiz</span>
        <input
          className="input small pin-link-note"
          placeholder="Notiz zur Verbindung"
          value={link.note}
          onChange={(e) => commit((m) => changeLink(m, link.id, { note: e.target.value }), { coalesce: `link-note:${link.id}` })}
        />
        <p className="pin-help">
          {link.points.length === 0 ? 'Gerade Verbindung.' : `${link.points.length === 1 ? 'Ein Knickpunkt' : `${link.points.length} Knickpunkte`}.`} Auf der Karte: Punkte ziehen,
          „+“ dazwischen fügt einen ein, Rechtsklick auf einen Punkt nimmt ihn weg.
        </p>
      </div>
      <DeleteButton label="Verbindung löschen" onDelete={remove} />
    </div>
  );
}

const NEW_LINE = '\u0000neu';

/**
 * Linie einer Verbindung: projektweit benannte Linien mit Farbe („Händlerweg“). Sie zeigen nur, womit man fährt –
 * gereist wird über jede Verbindung, mit oder ohne Linie.
 */
function LineSection({ link, commit }: { link: MapLink; commit: MapCommit }) {
  const ws = useWorkspace();
  const lines = ws.transit.lines;
  const line = lineById(ws.transit, link.lineId);
  const [making, setMaking] = useState(false);
  const [draft, setDraft] = useState('');
  const [color, setColor] = useState<string>(PIN_COLORS[3] ?? '#5b8fd6');
  const make = () => {
    const id = makeId();
    ws.setTransit(addLine(ws.transit, { id, name: draft, color }));
    commit((m) => changeLink(m, link.id, { lineId: id }));
    setMaking(false);
    setDraft('');
  };
  return (
    <div className="pin-section">
      <span className="pin-label">Linie</span>
      <select
        className="input small"
        aria-label="Linie"
        value={making ? NEW_LINE : line ? line.id : ''}
        onChange={(e) => {
          const v = e.target.value;
          if (v === NEW_LINE) {
            setMaking(true);
            return;
          }
          setMaking(false);
          commit((m) => changeLink(m, link.id, { lineId: v === '' ? null : v }));
        }}
      >
        <option value="">Keine Linie</option>
        {lines.map((l) => (
          <option key={l.id} value={l.id}>
            {lineLabel(l)}
          </option>
        ))}
        <option value={NEW_LINE}>Neue Linie …</option>
      </select>
      {making && (
        <form
          className="travel-form line-form"
          onSubmit={(e) => {
            e.preventDefault();
            make();
          }}
        >
          <input className="input small" placeholder="Name der Linie, z. B. Händlerweg" aria-label="Name der Linie" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
          <ColorRow value={color} onPick={(c) => setColor(c)} />
          <button type="submit" className="btn primary">
            Anlegen
          </button>
        </form>
      )}
      {line && !making && (
        <>
          <input
            className="input small"
            aria-label="Name der Linie"
            placeholder="Name der Linie"
            value={line.name}
            title="Der Name gilt für alle Verbindungen dieser Linie, auf allen Karten"
            onChange={(e) => ws.setTransit(changeLine(ws.transit, line.id, { name: e.target.value }))}
          />
          <ColorRow value={line.color} onPick={(c) => ws.setTransit(changeLine(ws.transit, line.id, { color: c }))} />
        </>
      )}
      <p className="pin-help">Linien gelten auf allen Karten. Sie zeigen, womit man fährt – gereist wird über jede Verbindung.</p>
    </div>
  );
}

/** Dauer einer Verbindung: automatisch (aus Länge, Maßstab und Fortbewegung) oder eine feste Zeit. */
function DurationSection({ map, link, commit }: { map: PageMap; link: MapLink; commit: MapCommit }) {
  const fixed = fixedMinutes(link);
  const auto = linkMinutes({ ...link, minutes: null }, map, currentTravelMode());
  // Das Feld zeigt die Zeit genau (`formatExactMinutes`) und speichert nur, was hier getippt wurde: ändert sich die
  // Zeit von außen (Strg+Z), folgt das Feld – nie schreibt ein bloßes Verlassen des Felds etwas anderes zurück.
  const shown = fixed !== null ? formatExactMinutes(fixed) : '';
  const [draft, setDraft] = useState<{ text: string; base: number | null } | null>(null);
  const editing = draft !== null && draft.base === fixed;
  const text = editing ? draft.text : shown;
  const parsed = parseMinutes(text);
  const save = () => {
    if (!editing) return setDraft(null);
    // Unlesbares bleibt stehen (mit Hinweis darunter), statt still verworfen zu werden.
    if (parsed === null) return;
    if (parsed !== fixed) commit((m) => changeLink(m, link.id, { minutes: parsed }));
    setDraft(null);
  };
  return (
    <div className="pin-section">
      <span className="pin-label">Dauer</span>
      <select
        className="input small"
        aria-label="Dauer"
        value={fixed === null ? 'auto' : 'fixed'}
        onChange={(e) => {
          if (e.target.value === 'auto') {
            commit((m) => changeLink(m, link.id, { minutes: null }));
            return;
          }
          const start = auto ?? 60;
          setDraft(null);
          commit((m) => changeLink(m, link.id, { minutes: start }));
        }}
      >
        <option value="auto">Automatisch</option>
        <option value="fixed">Feste Zeit …</option>
      </select>
      {fixed !== null ? (
        <>
          <input
            className="input small travel-number"
            aria-label="Feste Dauer"
            placeholder="z. B. 20 Min. oder 1 Std. 30"
            value={text}
            onChange={(e) => setDraft({ text: e.target.value, base: fixed })}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                save();
              }
              if (e.key === 'Escape') setDraft(null);
            }}
          />
          {text.trim() !== '' && parsed === null && <p className="pin-help">Schreib die Dauer etwa so: „20 Min.“, „1 Std. 30“ oder „2 Tage“.</p>}
        </>
      ) : (
        <p className="pin-help">{auto !== null ? `Aus Länge, Maßstab und Fortbewegung: ${formatDuration(auto)}.` : 'Ohne Maßstab lässt sich keine Dauer rechnen – eine feste Zeit geht immer.'}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Weg und Fläche

function ShapePanel({ page, map, shape, onSelect, onOpen, commit, zoomFraction, compact }: PanelProps & { shape: MapShape }) {
  const ws = useWorkspace();
  const createLinked = useCreateLinked(page);
  const linked = linkedPageOf(shape.pageId, (id) => ws.get(id));
  const region = shape.kind === 'region';
  const noun = region ? 'Fläche' : 'Weg';
  const set = (patch: Partial<MapShape>, field?: string) => commit((m) => changeShape(m, shape.id, patch), field ? { coalesce: `${field}:${shape.id}` } : undefined);
  const remove = () => {
    onSelect([]);
    commit((m) => removeObjects(m, [shape.id]));
  };
  const measures: { label: string; value: string | null }[] = region
    ? [
        { label: 'Fläche', value: formatMeasure(regionArea(shape.points), map.scale, 'area') },
        { label: 'Umfang', value: formatMeasure(regionPerimeter(shape.points), map.scale, 'length') },
      ]
    : [{ label: 'Länge', value: formatMeasure(pathLength(shape.points), map.scale, 'length') }];
  const shown = measures.filter((m): m is { label: string; value: string } => m.value !== null);

  return (
    <div className="map-side-body">
      <div className="pin-head">
        <span className="pin-icon-btn" style={{ color: shape.color }} title={noun}>
          {region ? <Pentagon size={20} strokeWidth={2.1} /> : <Spline size={20} strokeWidth={2.1} />}
        </span>
        <input
          className="pin-name"
          placeholder={linked ? displayTitle(linked) : region ? 'Name der Fläche' : 'Name des Wegs'}
          value={shape.name}
          autoFocus={shape.name === '' && !linked}
          onChange={(e) => set({ name: e.target.value }, 'name')}
        />
        <CloseButton onSelect={onSelect} />
      </div>

      {shown.length > 0 && (
        <div className="pin-measures">
          {shown.map((m) => (
            <span key={m.label} className="pin-measure">
              <span className="pin-label">{m.label}</span> {m.value}
            </span>
          ))}
        </div>
      )}

      <LinkSection
        linked={linked}
        what={region ? 'die Fläche' : 'den Weg'}
        onLink={(target) => set({ pageId: target.id })}
        onCreate={() => set({ pageId: createLinked(shape.name).id })}
        onUnlink={() => commit((m) => unlinkObjects(m, [shape.id], (id) => ws.get(id)))}
        onOpen={onOpen}
      />

      <Settings folded={linked !== null} title={`${noun} bearbeiten`}>
        <div className="pin-section">
          <span className="pin-label">Aussehen</span>
          <ColorRow value={shape.color} onPick={(color, typing) => set({ color }, typing ? 'color' : undefined)} />
          <label className="pin-row wide">
            <span>Strichstärke</span>
            <input type="range" min={1} max={20} step={1} value={shape.width} onChange={(e) => set({ width: Number(e.target.value) }, 'width')} />
            <span className="zoom-value">{shape.width}</span>
          </label>
          <label className="pin-check">
            <input type="checkbox" checked={shape.dashed} onChange={(e) => set({ dashed: e.target.checked })} />
            gestrichelt
          </label>
          {region && (
            <label className="pin-row wide">
              <span>Füllung</span>
              <input type="range" min={0} max={100} step={1} value={percent(shape.fill)} onChange={(e) => set({ fill: Number(e.target.value) / 100 }, 'fill')} />
              <span className="zoom-value">{percent(shape.fill)} %</span>
            </label>
          )}
          <label className="pin-row">
            <span>Beschriftung</span>
            <select className="input small" value={shape.label} onChange={(e) => set({ label: e.target.value as LabelVisibility })}>
              {LABELS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </label>
        </div>

        <ZoomAndGroup map={map} object={shape} commit={commit} zoomFraction={zoomFraction} />
        <DeleteButton label={`${noun} löschen`} onDelete={remove} />
      </Settings>

      {!compact && <Preview linked={linked} />}
    </div>
  );
}

// ---------------------------------------------------------------- Beschriftung

function LabelPanel({ page, map, label, onSelect, onOpen, commit, zoomFraction, compact }: PanelProps & { label: MapLabel }) {
  const ws = useWorkspace();
  const createLinked = useCreateLinked(page);
  const linked = linkedPageOf(label.pageId, (id) => ws.get(id));
  const set = (patch: Partial<MapLabel>, field?: string) => commit((m) => changeLabel(m, label.id, patch), field ? { coalesce: `${field}:${label.id}` } : undefined);
  const remove = () => {
    onSelect([]);
    commit((m) => removeObjects(m, [label.id]));
  };

  return (
    <div className="map-side-body">
      <div className="pin-head">
        <span className="pin-icon-btn" style={{ color: label.color }} title="Beschriftung">
          <Type size={20} strokeWidth={2.1} />
        </span>
        <input
          className="pin-name"
          placeholder={linked ? displayTitle(linked) : 'Text der Beschriftung'}
          value={label.text}
          autoFocus={label.text === '' && !linked}
          onChange={(e) => set({ text: e.target.value }, 'text')}
        />
        <CloseButton onSelect={onSelect} />
      </div>

      <LinkSection
        linked={linked}
        what="die Beschriftung"
        onLink={(target) => set({ pageId: target.id })}
        onCreate={() => set({ pageId: createLinked(label.text).id })}
        onUnlink={() => commit((m) => unlinkObjects(m, [label.id], (id) => ws.get(id)))}
        onOpen={onOpen}
      />

      <Settings folded={linked !== null} title="Beschriftung bearbeiten">
        <div className="pin-section">
          <span className="pin-label">Aussehen</span>
          <div className="btn-group">
            {SIZES.map((s) => (
              <button key={s.id} type="button" className={`btn${label.size === s.id ? ' on' : ''}`} onClick={() => set({ size: s.id })}>
                {s.label}
              </button>
            ))}
          </div>
          <ColorRow value={label.color} onPick={(color, typing) => set({ color }, typing ? 'color' : undefined)} />
        </div>

        <ZoomAndGroup map={map} object={label} commit={commit} zoomFraction={zoomFraction} />
        <DeleteButton label="Beschriftung löschen" onDelete={remove} />
      </Settings>

      {!compact && <Preview linked={linked} />}
    </div>
  );
}

// ---------------------------------------------------------------- Mehrere Objekte

const sameZoom = (a: ZoomRange, b: ZoomRange) => a[0] === b[0] && a[1] === b[1];

function ManyPanel({ map, ids, onSelect, commit, zoomFraction }: PanelProps & { ids: string[] }) {
  const ws = useWorkspace();
  const objects = ids.flatMap((id) => objectById(map, id)?.object ?? []);
  const pins = map.pins.filter((p) => ids.includes(p.id));
  const firstPin = pins[0];
  const ix = kindIndex(ws.all(), ws.events);
  const autos = new Set(pins.map((p) => autoPinKind(p, ix)));
  const firstAuto = firstPin ? autoPinKind(firstPin, ix) : null;
  const first = objects[0];
  if (!first) return null;
  const key = ids.join(',');
  const color = objects.every((o) => o.color === first.color) ? first.color : null;
  const group = objects.every((o) => o.groupId === first.groupId) ? first.groupId : undefined;
  const zoomMixed = !objects.every((o) => sameZoom(o.zoom, first.zoom));

  const duplicate = () => {
    // Versatz von 16 Bildschirmpixeln bei der jetzigen Zoomstufe, damit die Kopien erkennbar daneben liegen.
    const [min, max] = zoomSpan(map);
    const offset = 16 / Math.pow(2, min + zoomFraction * (max - min));
    let made: string[] = [];
    commit((m) => {
      const r = duplicateObjects(m, ids, makeId, offset);
      made = r.ids;
      return r.map;
    });
    if (made.length > 0) onSelect(made);
  };
  const remove = () => {
    onSelect([]);
    commit((m) => removeObjects(m, ids));
  };

  return (
    <div className="map-side-body">
      <div className="pin-head">
        <span className="pin-title plain">{objects.length} Objekte gewählt</span>
        <CloseButton onSelect={onSelect} />
      </div>
      <p className="pin-help">Was du hier änderst, gilt für alle gewählten Objekte.</p>

      <div className="pin-section">
        <span className="pin-label">Farbe für alle</span>
        <ColorRow value={color} onPick={(c, typing) => commit((m) => setObjectsColor(m, ids, c), typing ? { coalesce: `color:${key}` } : undefined)} />
      </div>

      {firstPin && (
        <div className="pin-section">
          <KindRow
            value={pins.every((p) => p.kind === firstPin.kind) ? firstPin.kind : undefined}
            auto={autos.size === 1 ? firstAuto : null}
            onPick={(kind) => commit((m) => setPinsKind(m, pins.map((p) => p.id), kind))}
          />
          {pins.length < objects.length && <p className="pin-help">{pins.length === 1 ? 'Gilt für den gewählten Pin.' : `Gilt für die ${pins.length} gewählten Pins.`}</p>}
        </div>
      )}

      <GroupSection map={map} ids={ids} value={group} commit={commit} />
      <ZoomSection
        zoom={first.zoom}
        current={zoomFraction}
        mixed={zoomMixed}
        onChange={(z, typing) => commit((m) => setObjectsZoom(m, ids, z), typing ? { coalesce: `zoom:${key}` } : undefined)}
      />

      <div className="pin-section">
        <button type="button" className="ghost-btn" title={keyLabel('Strg+D')} onClick={duplicate}>
          <Copy size={14} /> Duplizieren
        </button>
      </div>
      <DeleteButton label={`${objects.length} Objekte löschen`} onDelete={remove} />
    </div>
  );
}

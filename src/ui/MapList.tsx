/**
 * Liste der Kartenobjekte am linken Rand der Karte (wie der Reiter „Map“ in LegendKeeper):
 * Gruppen zum Auf- und Zuklappen, darunter alles ohne Gruppe. Klick wählt das Objekt und fliegt hin.
 * Zeilen lassen sich auf eine Gruppe ziehen; dasselbe geht über Rechtsklick „In Gruppe“.
 * Darüber vier Schalter „Orte · Personen · Ereignisse · Sachen“: Pins dieser Art auf dieser Karte aus- und wieder
 * einblenden (nur die Ansicht, gespeichert an der Karte – nichts wird gelöscht).
 */
import { ChevronDown, ChevronRight, Eye, EyeOff, FolderMinus, Focus, Pencil, Pentagon, Plus, Spline, Trash, Type, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { kindIndex, PIN_KIND_LABELS, PIN_KIND_PLURALS, PIN_KINDS, pinKind, toggleHiddenKind, type KindIndex } from '../domain/pinKind';
import {
  addGroup, allObjects, isSoloGroup, labelText, objectById, pinView, removeGroup, removeObjects, renameGroup, setObjectsGroup, shapeName, soloGroup, toggleGroupHidden,
  type MapGroup, type MapObjectRef, type PageMap,
} from '../domain/map';
import { makeId } from '../domain/pages';
import type { Page } from '../domain/types';
import { useWorkspace, type Point } from './context';
import { PageIcon } from './icons';
import { Menu, type MenuEntry } from './Menu';
import type { MapCommit } from './useMapHistory';

interface Props {
  map: PageMap;
  selection: string[];
  onSelect: (ids: string[]) => void;
  /** Objekt wählen und die Karte dorthin bewegen. */
  onFocus: (id: string) => void;
  commit: MapCommit;
  onClose: () => void;
}

const OBJECT_DRAG_TYPE = 'application/x-wf2-map-objects';

/** Anzeigename einer Gruppe (eine ohne Namen bleibt erkennbar). */
export const groupName = (g: Pick<MapGroup, 'name'>): string => g.name.trim() || 'Gruppe ohne Namen';

/** Name eines Kartenobjekts, wie er in der Liste steht. */
export function objectName(ref: MapObjectRef, getPage: (id: string) => Page | undefined): string {
  if (ref.type === 'pin') return pinView(ref.object, getPage).name;
  if (ref.type === 'label') return labelText(ref.object, getPage);
  return shapeName(ref.object, getPage) || (ref.object.kind === 'region' ? 'Fläche' : 'Weg');
}

const KIND_TITLE = { label: 'Beschriftung', region: 'Fläche', path: 'Weg' } as const;

function objectIcon(ref: MapObjectRef, getPage: (id: string) => Page | undefined, ix: KindIndex): { icon: ReactNode; kind: string } {
  const style = { color: ref.object.color };
  if (ref.type === 'pin') return { icon: <span style={style}><PageIcon name={pinView(ref.object, getPage).icon} size={14} /></span>, kind: PIN_KIND_LABELS[pinKind(ref.object, ix)] };
  if (ref.type === 'label') return { icon: <Type size={14} style={style} />, kind: KIND_TITLE.label };
  return ref.object.kind === 'region'
    ? { icon: <Pentagon size={14} style={style} />, kind: KIND_TITLE.region }
    : { icon: <Spline size={14} style={style} />, kind: KIND_TITLE.path };
}

export function MapList({ map, selection, onSelect, onFocus, commit, onClose }: Props) {
  const ws = useWorkspace();
  const getPage = (id: string) => ws.get(id);
  const ix = kindIndex(ws.all(), ws.events);
  /** Pins einer ausgeblendeten Art stehen gedämpft in der Liste. */
  const kindHidden = (ref: MapObjectRef) => ref.type === 'pin' && map.hiddenKinds.includes(pinKind(ref.object, ix));
  const [filter, setFilter] = useState('');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ at: Point; entries: MenuEntry[] } | null>(null);
  /** Gruppe (oder '' für „Ohne Gruppe“), über der gerade gezogen wird. */
  const [dropOn, setDropOn] = useState<string | null>(null);

  const q = filter.trim().toLowerCase();
  const rows = allObjects(map)
    .map((ref) => ({ ref, name: objectName(ref, getPage) }))
    .filter((r) => q === '' || r.name.toLowerCase().includes(q));
  const inGroup = (id: string | null) => rows.filter((r) => r.ref.object.groupId === id);
  const total = map.pins.length + map.shapes.length + map.labels.length;
  const chosen = new Set(selection);

  const toggleClosed = (id: string) => {
    const next = new Set(closed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setClosed(next);
  };

  const createGroup = () => {
    const id = makeId();
    // Eine leere Gruppe hat keine Treffer – mit Filter bliebe sie (und ihr Namensfeld) unsichtbar.
    setFilter('');
    commit((m) => addGroup(m, id, ''));
    setRenaming(id);
  };

  /** Ziel einer Aktion: die ganze Auswahl, wenn die Zeile dazugehört, sonst nur diese Zeile. */
  const targets = (id: string) => (chosen.has(id) && selection.length > 1 ? selection : [id]);

  const assign = (ids: string[], groupId: string | null) => commit((m) => setObjectsGroup(m, ids, groupId));

  const clickRow = (id: string, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      onSelect(chosen.has(id) ? selection.filter((x) => x !== id) : [...selection, id]);
      return;
    }
    onFocus(id);
  };

  const objectMenu = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    const ids = targets(id);
    if (!chosen.has(id)) onSelect([id]);
    const current = ids.length === 1 ? objectById(map, id)?.object.groupId : undefined;
    const entries: MenuEntry[] = [{ label: 'Auf der Karte zeigen', icon: <Focus size={14} />, onSelect: () => onFocus(id) }, 'separator', { heading: 'In Gruppe' }];
    for (const g of map.groups) {
      entries.push({ label: groupName(g), hint: current === g.id ? '✓' : undefined, onSelect: () => assign(ids, g.id) });
    }
    entries.push(
      { label: 'Ohne Gruppe', hint: current === null ? '✓' : undefined, onSelect: () => assign(ids, null) },
      {
        label: 'Neue Gruppe …',
        icon: <Plus size={14} />,
        onSelect: () => {
          const gid = makeId();
          commit((m) => setObjectsGroup(addGroup(m, gid, ''), ids, gid));
          setRenaming(gid);
        },
      },
      'separator',
      {
        label: ids.length > 1 ? `${ids.length} Objekte löschen` : 'Löschen',
        icon: <Trash size={14} />,
        danger: true,
        onSelect: () => {
          onSelect([]);
          commit((m) => removeObjects(m, ids));
        },
      },
    );
    setMenu({ at: { x: e.clientX, y: e.clientY }, entries });
  };

  const groupMenu = (g: MapGroup, e: React.MouseEvent) => {
    e.preventDefault();
    const solo = isSoloGroup(map, g.id);
    setMenu({
      at: { x: e.clientX, y: e.clientY },
      entries: [
        { label: g.hidden ? 'Einblenden' : 'Ausblenden', icon: g.hidden ? <Eye size={14} /> : <EyeOff size={14} />, onSelect: () => commit((m) => toggleGroupHidden(m, g.id)) },
        { label: solo ? 'Alle Gruppen zeigen' : 'Nur diese Gruppe zeigen', icon: <Focus size={14} />, disabled: map.groups.length < 2, onSelect: () => commit((m) => soloGroup(m, g.id)) },
        { label: 'Umbenennen', icon: <Pencil size={14} />, hint: 'Doppelklick', onSelect: () => setRenaming(g.id) },
        'separator',
        { label: 'Gruppe auflösen', icon: <FolderMinus size={14} />, onSelect: () => commit((m) => removeGroup(m, g.id)) },
      ],
    });
  };

  /** Ablegen auf einer Gruppe ('' = ohne Gruppe). */
  const dropProps = (key: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(OBJECT_DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropOn !== key) setDropOn(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn((cur) => (cur === key ? null : cur));
    },
    onDrop: (e: React.DragEvent) => {
      const raw = e.dataTransfer.getData(OBJECT_DRAG_TYPE);
      setDropOn(null);
      if (!raw) return;
      e.preventDefault();
      assign(raw.split(','), key === '' ? null : key);
    },
  });

  const objectRow = ({ ref, name }: { ref: MapObjectRef; name: string }, dim: boolean) => {
    const id = ref.object.id;
    const { icon, kind } = objectIcon(ref, getPage, ix);
    return (
      <button
        key={id}
        type="button"
        className={`map-list-row${chosen.has(id) ? ' on' : ''}${dim ? ' dim' : ''}`}
        title={`${kind}: ${name}`}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(OBJECT_DRAG_TYPE, targets(id).join(','));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDropOn(null)}
        onClick={(e) => clickRow(id, e)}
        onContextMenu={(e) => objectMenu(id, e)}
      >
        <span className="map-list-icon">{icon}</span>
        <span className="map-list-name">{name}</span>
        <span className="map-list-kind">{kind}</span>
      </button>
    );
  };

  const loose = inGroup(null);
  const nothingFound = q !== '' && rows.length === 0;

  return (
    <aside className="map-list" onContextMenu={(e) => e.preventDefault()}>
      <div className="map-list-head">
        <span className="map-list-title">Kartenobjekte</span>
        <button type="button" className="icon-btn" title="Neue Gruppe" onClick={createGroup}>
          <Plus size={15} />
        </button>
        <button type="button" className="icon-btn" title="Liste schließen" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="map-kind-chips" role="group" aria-label="Pins nach Art zeigen">
        {PIN_KINDS.map((k) => {
          const hidden = map.hiddenKinds.includes(k);
          return (
            <button
              key={k}
              type="button"
              className={`map-kind-chip${hidden ? ' off' : ''}`}
              aria-pressed={!hidden}
              title={hidden ? `${PIN_KIND_PLURALS[k]} einblenden` : `${PIN_KIND_PLURALS[k]} auf dieser Karte ausblenden`}
              onClick={() => commit((m) => toggleHiddenKind(m, k))}
            >
              <span className={`map-kind-mark kind-${k}`} />
              {PIN_KIND_PLURALS[k]}
            </button>
          );
        })}
      </div>
      <input className="input small map-list-filter" placeholder="Nach Namen filtern …" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="map-list-body">
        {map.groups.map((g) => {
          const members = inGroup(g.id);
          // Beim Filtern zeigen sich nur Gruppen mit Treffern – und zwar aufgeklappt.
          if (q !== '' && members.length === 0) return null;
          const open = q !== '' || !closed.has(g.id);
          return (
            <div key={g.id} className={`map-list-group${dropOn === g.id ? ' drop' : ''}`} {...dropProps(g.id)}>
              <div className={`map-list-group-head${g.hidden ? ' dim' : ''}`} onContextMenu={(e) => groupMenu(g, e)}>
                <button type="button" className="map-list-chevron" title={open ? 'Zuklappen' : 'Aufklappen'} onClick={() => toggleClosed(g.id)}>
                  {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {renaming === g.id ? (
                  <GroupNameInput
                    initial={g.name}
                    onDone={(name) => {
                      setRenaming(null);
                      if (name !== null && name !== g.name) commit((m) => renameGroup(m, g.id, name));
                    }}
                  />
                ) : (
                  <span className={`map-list-group-name${g.name.trim() ? '' : ' unnamed'}`} title="Doppelklick: umbenennen" onClick={() => toggleClosed(g.id)} onDoubleClick={() => setRenaming(g.id)}>
                    {groupName(g)}
                  </span>
                )}
                <span className="map-list-count">{members.length}</span>
                <button type="button" className="map-list-eye" title={g.hidden ? 'Einblenden' : 'Ausblenden'} onClick={() => commit((m) => toggleGroupHidden(m, g.id))}>
                  {g.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              {open && members.map((r) => objectRow(r, g.hidden || kindHidden(r.ref)))}
              {open && members.length === 0 && <p className="map-list-empty inner">Leer – Objekte hierher ziehen.</p>}
            </div>
          );
        })}
        {(loose.length > 0 || (map.groups.length > 0 && q === '')) && (
          <div className={`map-list-group${dropOn === '' ? ' drop' : ''}`} {...dropProps('')}>
            {map.groups.length > 0 && (
              <div className="map-list-group-head plain">
                <span className="map-list-group-name unnamed">Ohne Gruppe</span>
                <span className="map-list-count">{loose.length}</span>
              </div>
            )}
            {loose.map((r) => objectRow(r, kindHidden(r.ref)))}
          </div>
        )}
        {total === 0 && <p className="map-list-empty">Auf dieser Karte ist noch nichts eingezeichnet.</p>}
        {nothingFound && total > 0 && <p className="map-list-empty">Kein Objekt mit diesem Namen.</p>}
      </div>
      {menu && <Menu at={menu.at} entries={menu.entries} onClose={() => setMenu(null)} />}
    </aside>
  );
}

/** Namensfeld einer Gruppe: Enter oder Verlassen übernimmt, Esc verwirft (null). */
function GroupNameInput({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial);
  // Nur einmal melden – Esc und das Verlassen des Feldes können beide eintreffen.
  const settled = useRef(false);
  const done = (name: string | null) => {
    if (settled.current) return;
    settled.current = true;
    onDone(name);
  };
  return (
    <input
      className="input small map-list-rename"
      placeholder="Name der Gruppe"
      value={value}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => done(value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          done(null);
        }
      }}
    />
  );
}

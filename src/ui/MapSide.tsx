/**
 * Rechte Fläche neben der Karte: ohne Auswahl der Text der Seite, mit gewähltem Pin dessen
 * Angaben und die Vorschau der verknüpften Seite (wie „Peek“ in LegendKeeper).
 */
import { ArrowUpRight, FilePlus, Link2Off, Trash, X } from 'lucide-react';
import { useState } from 'react';
import { PageEditor } from '../editor/Editor';
import { flushEditors } from '../editor/flush';
import { changePin, PIN_COLORS, pinView, removePin, updateMap, type LabelVisibility, type MapPin, type PageMap, type PinShape } from '../domain/map';
import { displayTitle } from '../domain/pages';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { PageSearch } from './Home';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';

interface Props {
  page: Page;
  tabId: string;
  map: PageMap;
  pinId: string | null;
  onSelect: (pinId: string | null) => void;
  onOpen: (pageId: string) => void;
}

const SHAPES: { id: PinShape; label: string }[] = [
  { id: 'pin', label: 'Nadel' },
  { id: 'circle', label: 'Kreis' },
  { id: 'square', label: 'Schild' },
];
const LABELS: { id: LabelVisibility; label: string }[] = [
  { id: 'hover', label: 'Beim Darüberfahren' },
  { id: 'always', label: 'Immer' },
  { id: 'never', label: 'Nie' },
];

export function MapSide({ page, tabId, map, pinId, onSelect, onOpen }: Props) {
  const pin = map.pins.find((p) => p.id === pinId);
  if (!pin) {
    return (
      <div className="map-side-body">
        <PageEditor key={`${page.id}:main`} page={page} tabId={null} />
      </div>
    );
  }
  return <PinPanel key={pin.id} page={page} tabId={tabId} pin={pin} onSelect={onSelect} onOpen={onOpen} />;
}

function PinPanel({ page, tabId, pin, onSelect, onOpen }: { page: Page; tabId: string; pin: MapPin; onSelect: Props['onSelect']; onOpen: Props['onOpen'] }) {
  const app = useApp();
  const ws = useWorkspace();
  const [iconAt, setIconAt] = useState<Point | null>(null);
  const view = pinView(pin, (id) => ws.get(id));
  const linked = view.page;
  const synced = linked !== null && pin.sync;
  const set = (patch: Partial<MapPin>) => ws.update(page.id, (p) => updateMap(p, tabId, (m) => changePin(m, pin.id, patch)), { immediate: true });

  const link = (target: Page) => {
    flushEditors();
    set({ pageId: target.id, sync: true });
  };
  const createLinked = () => {
    const made = app.createPage({ parentId: page.id, section: page.isTemplate ? 'templates' : 'world', title: pin.name.trim(), open: false });
    link(made);
  };
  const remove = () => {
    ws.update(page.id, (p) => updateMap(p, tabId, (m) => removePin(m, pin.id)), { immediate: true });
    onSelect(null);
  };

  const settings = (
    <>
        <div className="pin-section">
          <span className="pin-label">Aussehen</span>
          <div className="pin-swatches">
            {PIN_COLORS.map((c) => (
              <button key={c} type="button" className={`pin-swatch${pin.color === c ? ' on' : ''}`} style={{ background: c }} title="Farbe" onClick={() => set({ color: c })} />
            ))}
            <input type="color" className="pin-color" value={pin.color} title="Eigene Farbe" onChange={(e) => set({ color: e.target.value })} />
          </div>
          <div className="btn-group">
            {SHAPES.map((s) => (
              <button key={s.id} type="button" className={`btn${pin.shape === s.id ? ' on' : ''}`} onClick={() => set({ shape: s.id })}>
                {s.label}
              </button>
            ))}
          </div>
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
          <textarea className="input pin-note" rows={2} placeholder="Kurze Notiz zum Pin" value={pin.note} onChange={(e) => set({ note: e.target.value })} />
        </div>

        <button type="button" className="ghost-btn pin-delete" onClick={remove}>
          <Trash size={14} /> Pin löschen
        </button>
    </>
  );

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
          <input className="pin-name" placeholder="Name des Pins" value={pin.name} autoFocus={pin.name === '' && !linked} onChange={(e) => set({ name: e.target.value })} />
        )}
        <button type="button" className="icon-btn" title="Auswahl aufheben (Esc)" onClick={() => onSelect(null)}>
          <X size={16} />
        </button>
      </div>

      <div className="pin-section">
        <span className="pin-label">Seite</span>
        {linked ? (
          <>
            <div className="pin-link">
              <button type="button" className="pin-link-page" title="Seite öffnen (auch: Doppelklick auf den Pin)" onClick={() => onOpen(linked.id)}>
                <PageIcon name={linked.icon} size={14} />
                <span>{displayTitle(linked)}</span>
                <ArrowUpRight size={13} />
              </button>
              <button type="button" className="icon-btn" title="Verknüpfung lösen" onClick={() => set({ pageId: null, sync: false, name: pin.name || displayTitle(linked) })}>
                <Link2Off size={15} />
              </button>
            </div>
            <label className="pin-check">
              <input type="checkbox" checked={pin.sync} onChange={(e) => set({ sync: e.target.checked, ...(e.target.checked ? {} : { name: pin.name || displayTitle(linked), icon: linked.icon }) })} />
              Name und Symbol von der Seite übernehmen
            </label>
          </>
        ) : (
          <>
            <PageSearch placeholder="Mit einer Seite verknüpfen …" onPick={link} />
            <button type="button" className="ghost-btn" onClick={createLinked}>
              <FilePlus size={14} /> Neue Seite dafür anlegen
            </button>
          </>
        )}
      </div>

      {linked ? (
        <details className="pin-more">
          <summary>Pin bearbeiten</summary>
          {settings}
        </details>
      ) : (
        settings
      )}

      {linked && (
        <div className="pin-preview">
          <PageEditor key={`${linked.id}:main`} page={linked} tabId={null} />
        </div>
      )}
      {iconAt && <IconPicker at={iconAt} current={pin.icon} onPick={(icon) => set({ icon })} onClose={() => setIconAt(null)} />}
    </div>
  );
}

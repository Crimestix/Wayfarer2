/**
 * Einen Pin auf irgendeiner Karte wählen: durchsuchbare Liste „Ortsname (Karte)“. Gerechnet wird in
 * `domain/presence` (`pinChoices`, `filterPinChoices`); hier wird nur gezeigt und gewählt.
 */
import { MapPin } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { filterPinChoices, pinChoices, samePin } from '../domain/presence';
import type { PinRef } from '../domain/types';
import { useWorkspace, type Point } from './context';

const MAX_SHOWN = 40;

export function PinPicker({ at, current, onPick, onClose, title = 'Ort wählen' }: { at: Point; current: PinRef | null; onPick: (ref: PinRef) => void; onClose: () => void; title?: string }) {
  const ws = useWorkspace();
  const all = ws.all();
  const choices = useMemo(() => pinChoices(all, (id) => ws.get(id)), [all, ws]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const found = useMemo(() => filterPinChoices(choices, query).slice(0, MAX_SHOWN), [choices, query]);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
  }, [at]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', down, true);
    return () => window.removeEventListener('mousedown', down, true);
  }, [onClose]);

  const pick = (r: PinRef) => {
    onClose();
    onPick(r);
  };

  return createPortal(
    <div ref={ref} className="menu pin-picker" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      <div className="menu-heading">{title}</div>
      <input
        autoFocus
        className="input small pin-picker-input"
        placeholder="Ort oder Karte suchen …"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (found.length > 0) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const c = found[active];
            if (c) pick(c.ref);
          }
        }}
      />
      <div className="pin-picker-list">
        {choices.length === 0 && <div className="menu-heading">Noch keine Pins – setze sie auf einer Karte.</div>}
        {choices.length > 0 && found.length === 0 && <div className="menu-heading">Nichts gefunden</div>}
        {found.map((c, i) => (
          <button
            key={`${c.ref.mapPageId}:${c.ref.mapTabId}:${c.ref.pinId}`}
            type="button"
            className={`menu-item${i === active ? ' active' : ''}`}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(c.ref)}
          >
            <span className="menu-icon"><MapPin size={14} /></span>
            <span className="menu-label">{c.name} <span className="muted">({c.map})</span></span>
            {current && samePin(current, c.ref) && <span className="menu-hint">✓</span>}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

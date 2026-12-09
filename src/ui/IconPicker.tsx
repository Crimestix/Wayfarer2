import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Point } from './context';
import { ICON_NAMES, PageIcon } from './icons';

/** Symbolauswahl als schwebendes Feld. */
export function IconPicker({ at, current, onPick, onClose }: { at: Point; current: string; onPick: (name: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [filter, setFilter] = useState('');
  const names = useMemo(() => ICON_NAMES.filter((n) => n.includes(filter.trim().toLowerCase())), [filter]);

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

  return createPortal(
    <div ref={ref} className="icon-picker" style={{ left: pos.x, top: pos.y }} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <input autoFocus className="input small" placeholder="Symbol suchen (englisch) …" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="icon-grid">
        {names.map((n) => (
          <button
            key={n}
            type="button"
            title={n}
            className={`icon-cell${n === current ? ' selected' : ''}`}
            onClick={() => {
              onPick(n);
              onClose();
            }}
          >
            <PageIcon name={n} size={18} />
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

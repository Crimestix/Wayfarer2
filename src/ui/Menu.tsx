import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Point } from './context';

export type MenuEntry =
  | {
      label: string;
      icon?: ReactNode;
      hint?: string;
      danger?: boolean;
      disabled?: boolean;
      /** Zum Ankreuzen: zeigt links ein Häkchen (oder den freien Platz dafür). */
      checked?: boolean;
      /** Einrückung in Stufen, z. B. für Unterarten. */
      indent?: number;
      /** Das Menü bleibt nach der Wahl offen (mehreres ankreuzen). */
      keepOpen?: boolean;
      onSelect: () => void;
    }
  | 'separator'
  | { heading: string };

/** Schwebendes Menü an einer Bildschirmstelle (Rechtsklick, „…“, Auswahl). */
export function Menu({ at, entries, onClose }: { at: Point; entries: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const items = entries.filter((e): e is Extract<MenuEntry, { onSelect: () => void }> => typeof e === 'object' && 'onSelect' in e);
  const [active, setActive] = useState(-1);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)),
    });
    el.focus();
  }, [at]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      let i = active;
      for (let n = 0; n < items.length; n++) {
        i = (i + step + items.length) % items.length;
        if (!items[i]?.disabled) break;
      }
      setActive(i);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[active];
      if (it && !it.disabled) {
        if (!it.keepOpen) onClose();
        it.onSelect();
      }
    }
  };

  let itemIndex = -1;
  return createPortal(
    <div ref={ref} className="menu" style={{ left: pos.x, top: pos.y }} tabIndex={-1} onKeyDown={onKey} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {entries.map((e, i) => {
        if (e === 'separator') return <div key={i} className="menu-sep" />;
        if ('heading' in e) return <div key={i} className="menu-heading">{e.heading}</div>;
        itemIndex++;
        const idx = itemIndex;
        return (
          <button
            key={i}
            type="button"
            className={`menu-item${e.danger ? ' danger' : ''}${idx === active ? ' active' : ''}`}
            disabled={e.disabled}
            onMouseEnter={() => setActive(idx)}
            role={e.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={e.checked}
            style={e.indent ? { paddingLeft: 8 + e.indent * 16 } : undefined}
            onClick={() => {
              if (!e.keepOpen) onClose();
              e.onSelect();
            }}
          >
            {e.checked !== undefined && <span className="menu-check">{e.checked && <Check size={14} />}</span>}
            <span className="menu-icon">{e.icon}</span>
            <span className="menu-label">{e.label}</span>
            {e.hint && <span className="menu-hint">{e.hint}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

/** Ruhiges Fenster in der Mitte (Suche, Papierkorb, Verschieben). */
export function Dialog({ title, onClose, children, width = 520 }: { title?: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return createPortal(
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" style={{ width }} role="dialog" aria-label={title}>
        {title && <div className="dialog-title">{title}</div>}
        {children}
      </div>
    </div>,
    document.body,
  );
}

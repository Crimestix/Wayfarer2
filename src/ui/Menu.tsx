import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { keyLabel } from '../domain/keys';
import type { Point } from './context';

export type MenuEntry =
  | {
      label: string;
      icon?: ReactNode;
      hint?: string;
      /** Kurze Erklärung als zweite Zeile unter dem Namen. */
      note?: string;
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

/**
 * Schwebendes Menü an einer Bildschirmstelle (Rechtsklick, „…“, Auswahl). `align: 'right'`: `at.x` ist die rechte
 * Kante des Menüs – für Knöpfe am rechten Rand, damit das Menü bündig unter ihnen aufgeht.
 */
export function Menu({
  at, entries, onClose, align = 'left', className, initialActive = -1,
}: {
  at: Point;
  entries: MenuEntry[];
  onClose: () => void;
  align?: 'left' | 'right';
  /** Zusätzliche Klasse (etwa für eine schmale Auswahl). */
  className?: string;
  /** Eintrag, auf dem die Pfeiltasten beginnen (etwa die aktuelle Wahl). */
  initialActive?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const items = entries.filter((e): e is Extract<MenuEntry, { onSelect: () => void }> => typeof e === 'object' && 'onSelect' in e);
  const [active, setActive] = useState(initialActive);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = align === 'right' ? at.x - r.width : at.x;
    setPos({
      x: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)),
    });
    el.focus();
  }, [at, align]);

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
      // Lange Menüs rollen mit.
      ref.current?.querySelectorAll('.menu-item')[i]?.scrollIntoView({ block: 'nearest' });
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
    <div ref={ref} className={`menu${className ? ` ${className}` : ''}`} style={{ left: pos.x, top: pos.y }} tabIndex={-1} onKeyDown={onKey} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {entries.map((e, i) => {
        if (e === 'separator') return <div key={i} className="menu-sep" />;
        if ('heading' in e) return <div key={i} className="menu-heading">{e.heading}</div>;
        itemIndex++;
        const idx = itemIndex;
        return (
          <button
            key={i}
            type="button"
            className={`menu-item${e.note ? ' with-note' : ''}${e.danger ? ' danger' : ''}${idx === active ? ' active' : ''}`}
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
            {e.note ? (
              <span className="menu-label menu-text">
                {e.label}
                <span className="menu-note">{e.note}</span>
              </span>
            ) : (
              <span className="menu-label">{e.label}</span>
            )}
            {e.hint && <span className="menu-hint">{keyLabel(e.hint)}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

/**
 * Ruhiges Fenster in der Mitte (Suche, Papierkorb, Verschieben).
 *
 * `dirty`: im Fenster steht etwas Getipptes, das noch nicht gespeichert ist. Dann schließen Esc und ein Klick
 * daneben nicht sofort, sondern fragen erst „Eingaben verwerfen?“ – so geht nichts Geschriebenes still verloren.
 */
export function Dialog({ title, onClose, children, width = 520, dirty = false }: { title?: string; onClose: () => void; children: ReactNode; width?: number; dirty?: boolean }) {
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  /** Was vor der Rückfrage den Fokus hatte – dorthin geht es bei „Weiter schreiben“ zurück. */
  const before = useRef<HTMLElement | null>(null);
  const ask = () => {
    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking(true);
  };
  const resume = () => {
    setAsking(false);
    before.current?.focus();
  };
  const leave = () => (dirty ? ask() : onClose());
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      // Esc in der Rückfrage heißt: doch weiter schreiben.
      if (asking) resume();
      else leave();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  return createPortal(
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !asking && leave()}>
      <div className="dialog" style={{ width }} role="dialog" aria-label={title}>
        {title && <div className="dialog-title">{title}</div>}
        {children}
      </div>
      {asking && (
        <div className="dialog-ask" role="alertdialog" aria-label="Eingaben verwerfen?">
          <div className="dialog-ask-box">
            <div className="dialog-title">Eingaben verwerfen?</div>
            <p className="dialog-text">In diesem Fenster steht etwas, das noch nicht gespeichert ist.</p>
            <div className="dialog-actions">
              <button type="button" className="btn danger" onClick={onClose}>Verwerfen</button>
              <button ref={keep} type="button" className="btn primary" onClick={resume}>Weiter schreiben</button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

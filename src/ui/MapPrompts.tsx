/**
 * Kleine schwebende Eingaben für die Rechtsklick-Menüs der Karte: einen Namen tippen (Enter legt an, Esc bricht ab)
 * oder eine Seite suchen (dieselbe Suche wie in der rechten Fläche, `PageSearch`). Sie stehen an der Stelle des Menüs.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Page } from '../domain/types';
import type { Point } from './context';
import { PageSearch } from './Home';

/** Schwebende Fläche im Stil der Menüs, bleibt im Fenster und schließt bei einem Klick daneben. */
export function Floating({ at, onClose, className = '', children }: { at: Point; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // Wächst die Fläche (Treffer der Suche), rückt sie nach, damit sie im Fenster bleibt.
    const place = () => {
      const r = el.getBoundingClientRect();
      setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [at]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('mousedown', down, true);
    return () => window.removeEventListener('mousedown', down, true);
  }, [onClose]);
  return createPortal(
    <div
      ref={ref}
      className={`menu map-prompt ${className}`}
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/**
 * Namen eintippen: Enter übernimmt (auch leer, wenn `allowEmpty`), Esc und ein Klick daneben brechen ab – dann
 * geschieht nichts.
 */
export function NamePrompt({
  at,
  title,
  placeholder,
  initial = '',
  allowEmpty = false,
  onSubmit,
  onClose,
}: {
  at: Point;
  title: string;
  placeholder: string;
  initial?: string;
  allowEmpty?: boolean;
  onSubmit: (text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <Floating at={at} onClose={onClose}>
      <div className="menu-heading">{title}</div>
      <input
        autoFocus
        className="input small pin-picker-input"
        placeholder={placeholder}
        value={text}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (!allowEmpty && text.trim() === '') return;
          onClose();
          onSubmit(text.trim());
        }}
      />
      <div className="map-prompt-hint">Enter: übernehmen · Esc: abbrechen</div>
    </Floating>
  );
}

/** Eine Seite suchen und wählen. */
export function PagePrompt({ at, title, exclude = [], onPick, onClose }: { at: Point; title: string; exclude?: string[]; onPick: (page: Page) => void; onClose: () => void }) {
  return (
    <Floating at={at} onClose={onClose} className="pin-picker">
      <div className="menu-heading">{title}</div>
      <div className="map-prompt-search">
        <PageSearch
          autoFocus
          placeholder="Seite suchen …"
          exclude={exclude}
          onPick={(p) => {
            onClose();
            onPick(p);
          }}
        />
      </div>
    </Floating>
  );
}

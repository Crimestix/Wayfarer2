/**
 * Vorteil oder Nachteil selbst wählen: der kleine Umschalter (gilt für den nächsten W20) und das Menü beim langen
 * Drücken bzw. Rechtsklick auf einen Würfelknopf (`data-d20`). Verrechnet wird in domain/sheet (withOwnWay).
 */
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { portalRoot } from './portal';

export type OwnWay = 'advantage' | 'disadvantage' | null;

const NEXT: Record<'normal' | 'advantage' | 'disadvantage', OwnWay> = { normal: 'advantage', advantage: 'disadvantage', disadvantage: null };
const TEXT = { normal: 'W20', advantage: 'Vorteil', disadvantage: 'Nachteil' } as const;

export function WayToggle({ way, onChange, className = '' }: { way: OwnWay; onChange: (way: OwnWay) => void; className?: string }) {
  const now = way ?? 'normal';
  return (
    <button type="button" className={`cs-way${way ? ' cs-on' : ''} ${className}`} aria-label={`Nächster Wurf: ${way ? TEXT[now] : 'normal'} – umschalten`} title="Nächster W20: normal, mit Vorteil, mit Nachteil" onClick={() => onChange(NEXT[now])}>
      {TEXT[now]}
    </button>
  );
}

const HOLD_MS = 450;
const MOVE_PX = 10;

interface Menu {
  el: HTMLElement;
  x: number;
  y: number;
}

/** Langes Drücken auf einen Würfelknopf: `roll(el, way)` würfelt ihn mit Vorteil bzw. Nachteil. */
export function useRollMenu(roll: (el: HTMLElement, way: 'advantage' | 'disadvantage') => void) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  // Der Klick, mit dem das lange Drücken endet, soll nicht zusätzlich würfeln.
  const swallow = useRef(false);
  const buttonOf = (t: EventTarget): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-d20]') : null);
  const stop = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  useEffect(() => stop, []);
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu({ el, x: Math.min(Math.max(8, r.left + r.width / 2 - 80), window.innerWidth - 168), y: r.bottom + 100 > window.innerHeight ? r.top - 94 : r.bottom + 6 });
  };
  const handlers = {
    onPointerDownCapture: (e: PointerEvent) => {
      stop();
      swallow.current = false;
      const el = buttonOf(e.target);
      if (!el || e.button !== 0) return;
      const timer = setTimeout(() => {
        hold.current = null;
        swallow.current = true;
        show(el);
      }, HOLD_MS);
      hold.current = { timer, x: e.clientX, y: e.clientY };
    },
    onPointerMoveCapture: (e: PointerEvent) => {
      if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > MOVE_PX) stop();
    },
    onPointerUpCapture: stop,
    onPointerCancelCapture: stop,
    onClickCapture: (e: MouseEvent) => {
      if (!swallow.current) return;
      swallow.current = false;
      if (!buttonOf(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    onContextMenuCapture: (e: MouseEvent) => {
      const el = buttonOf(e.target);
      if (!el) return;
      e.preventDefault();
      stop();
      show(el);
    },
  };
  const pick = (way: 'advantage' | 'disadvantage') => {
    if (!menu) return;
    swallow.current = false;
    setMenu(null);
    roll(menu.el, way);
  };
  const node = menu
    ? createPortal(
        <div className="cs-sheet cs-panel-root cs-way-root" onPointerDown={(e) => e.target === e.currentTarget && setMenu(null)} onContextMenu={(e) => e.preventDefault()}>
          <div className="cs-way-menu" role="menu" aria-label="Würfeln" style={{ left: menu.x, top: menu.y }}>
            <button type="button" role="menuitem" onClick={() => pick('advantage')}>
              Mit Vorteil
            </button>
            <button type="button" role="menuitem" onClick={() => pick('disadvantage')}>
              Mit Nachteil
            </button>
          </div>
        </div>,
        portalRoot(),
      )
    : null;
  return { handlers, node };
}

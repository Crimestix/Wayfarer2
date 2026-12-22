/**
 * Seitenfenster des Bogens: breit rechts am Rand, auf dem Handy ein Blatt von unten (Daumen). Schließen mit Escape,
 * dem Knopf oder einem Tipp daneben. Inhalt liefern die Fenster der Teile (HpPanel, RestPanel, ConditionsPanel,
 * AttackPanel, SpellPanel, ItemPanel, FeaturePanel) bzw. `RulePanel` für reinen Regeltext.
 *
 * Liegt über document.body: der Bogen ist ein Container (container-type), darin wäre „fixed“ an den Bogen gebunden.
 */
import './Panel.css';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../backClose';
import { portalRoot } from './portal';
import type { PanelProps } from './types';

export function Panel({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBackClose(onClose);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Liegt der Bogen selbst in einem Fenster (Spieltisch), bleibt das offen.
        e.preventDefault();
        closeRef.current();
      } else if (e.key === 'Tab') trapTab(e, ref.current);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // Fokus einmal beim Öffnen ins Fenster – außer ein Feld darin hat ihn schon (autoFocus, z. B. Name eines eigenen Eintrags).
  // Beim Schließen zurück an den Knopf, der das Fenster geöffnet hat.
  useEffect(() => {
    const el = ref.current;
    const before = document.activeElement instanceof HTMLElement && !el?.contains(document.activeElement) ? document.activeElement : null;
    if (el && !el.contains(document.activeElement)) el.focus();
    return () => {
      if (before && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="cs-sheet cs-panel-root">
      <div className="cs-panel-shade" onClick={onClose}>
        <div ref={ref} className="cs-panel" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
          <header className="cs-panel-head">
            <div className="cs-panel-titles">
              <h2 className="cs-panel-title">{title}</h2>
              {sub && <div className="cs-panel-sub">{sub}</div>}
            </div>
            <button type="button" className="cs-icon" aria-label="Schließen" onClick={onClose}>
              <X size={18} aria-hidden />
            </button>
          </header>
          <div className="cs-panel-body">{children}</div>
        </div>
      </div>
    </div>,
    portalRoot(),
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tab bleibt im Fenster (aria-modal): vom letzten zum ersten und umgekehrt. */
function trapTab(e: KeyboardEvent, root: HTMLElement | null): void {
  if (!root) return;
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!items.length) {
    e.preventDefault();
    root.focus();
    return;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  if (!root.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && (active === first || active === root)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Nur Regeltext einer Seite. */
export function RulePanel({ s, req }: PanelProps<'rule'>) {
  return (
    <Panel title={req.title} onClose={s.close}>
      {s.ruleText?.(req.page) ?? <p className="cs-muted">Kein Regeltext vorhanden.</p>}
    </Panel>
  );
}

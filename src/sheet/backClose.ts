/**
 * Zurück-Taste (und Zurück-Geste) schließt zuerst die oberste offene Ebene: Fenster, Vorschau, Bau, Aufstieg. Nur in
 * der Spieler-App eingeschaltet (`enableBackClose`); in Weltwerk tut der Haken nichts.
 *
 * Je Ebene steht ein Eintrag im Verlauf des Browsers. Abgeglichen wird gesammelt nach dem Zeichnen: geht ein Fenster zu
 * und im selben Zug ein anderes auf, ändert sich der Verlauf nicht.
 */
import { useEffect, useRef } from 'react';

const KEY = 'wwEbene';
interface Layer {
  close: () => void;
}
const layers: Layer[] = [];
let on = false;
/** Einträge, die gerade im Verlauf stehen. */
let depth = 0;
/** Eigenes history.go unterwegs: sein popstate schließt nichts. */
let moving = false;
let timer: ReturnType<typeof setTimeout> | null = null;

const depthOf = (state: unknown): number => {
  const v = typeof state === 'object' && state !== null ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof v === 'number' ? v : 0;
};

function settle(): void {
  timer = null;
  if (moving) return;
  while (depth < layers.length) {
    depth += 1;
    history.pushState({ [KEY]: depth }, '');
  }
  if (depth > layers.length) {
    moving = true;
    history.go(layers.length - depth);
  }
}

const later = (): void => {
  if (on && timer === null) timer = setTimeout(settle, 0);
};

/** Einmal beim Start der Spieler-App. */
export function enableBackClose(): void {
  if (on || typeof window === 'undefined') return;
  on = true;
  // Nach dem Neuladen stehen alte Ebenen noch im Verlauf: der Abgleich geht über sie zurück.
  depth = depthOf(history.state);
  window.addEventListener('popstate', (e) => {
    depth = depthOf(e.state);
    if (moving) moving = false;
    else for (const l of layers.slice(depth).reverse()) l.close();
    later();
  });
  later();
}

/** Solange `open`, schließt „Zurück“ mit `onClose`. */
export function useBackClose(onClose: () => void, open = true): void {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const layer: Layer = { close: () => ref.current() };
    layers.push(layer);
    later();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      later();
    };
  }, [open]);
}

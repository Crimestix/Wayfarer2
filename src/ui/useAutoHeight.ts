import { useEffect, useLayoutEffect, type RefObject } from 'react';

function fit(el: HTMLTextAreaElement): void {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

/**
 * Ein Textfeld so hoch wie sein Text: neu gemessen, wenn sich der Text ändert (`deps`), wenn sich die Breite ändert
 * (Fenster, Seitenleisten, Spalten) und wenn die Schrift fertig geladen ist – sonst würde die letzte Zeile
 * abgeschnitten oder es bliebe eine Lücke bis zum nächsten Tastendruck.
 */
export function useAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, deps: readonly unknown[]): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) fit(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = el.clientWidth;
    let alive = true;
    const observer = new ResizeObserver(() => {
      // Nur auf eine neue Breite reagieren – die eigene Höhenänderung löst sonst keine Schleife aus.
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit(el);
    });
    observer.observe(el);
    void document.fonts?.ready.then(() => {
      if (alive) fit(el);
    });
    return () => {
      alive = false;
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.current]);
}

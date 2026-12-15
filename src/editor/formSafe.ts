import type { NodeViewRenderer } from '@tiptap/core';

const FIELD = 'input, textarea, select';

/**
 * Für Blöcke mit eigenen Eingabefeldern (Skala, Unterkunft, Frage …): Solange ein Feld im Block den Fokus hat, liest
 * ProseMirror die Auswahl nicht aus dem Block. Sonst kann es die Auswahl verlegen und sich den Fokus zurückholen –
 * die nächsten Tasten landen dann im Text und ersetzen, was ausgewählt ist.
 *
 * Dazu bekommt ProseMirror das Drücken der Maus auf einem Stück Text, das sich wie ein Knopf verhält
 * (`role="button"`, z. B. ein Wert im Wertekasten), gar nicht erst: sonst wählt es beim Loslassen den ganzen Block und
 * holt sich den Fokus aus dem eben geöffneten Feld zurück.
 */
export function formSafe(render: NodeViewRenderer): NodeViewRenderer {
  return (props) => {
    const view = render(props);
    const base = view.ignoreMutation?.bind(view);
    view.ignoreMutation = (m) => {
      const dom = view.dom;
      const active = document.activeElement;
      if (dom instanceof HTMLElement && active instanceof HTMLElement && dom.contains(active) && active.matches(FIELD)) return true;
      return base ? base(m) : false;
    };
    const baseStop = view.stopEvent?.bind(view);
    view.stopEvent = (event) => {
      const t = event.target;
      if (event.type === 'mousedown' && t instanceof Element) {
        const own = t.closest('[role="button"]');
        if (own && view.dom.contains(own) && !view.contentDOM?.contains(own)) return true;
      }
      return baseStop ? baseStop(event) : false;
    };
    return view;
  };
}

import type { NodeViewRenderer } from '@tiptap/core';

const FIELD = 'input, textarea, select';

/**
 * Für Blöcke mit eigenen Eingabefeldern (Skala, Unterkunft, Frage …): Solange ein Feld im Block den Fokus hat, liest
 * ProseMirror die Auswahl nicht aus dem Block. Sonst kann es die Auswahl verlegen und sich den Fokus zurückholen –
 * die nächsten Tasten landen dann im Text und ersetzen, was ausgewählt ist.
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
    return view;
  };
}

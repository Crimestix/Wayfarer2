/**
 * Markieren mit der Maus über den Rand des Textes hinaus: Der Browser hört sonst auf,
 * sobald der Mauszeiger das Textfeld verlässt. Wir rechnen die Stelle selbst aus –
 * links/rechts daneben zählt die Zeile auf gleicher Höhe, darüber der Anfang, darunter das Ende.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function headAt(view: EditorView, x: number, y: number): number | null {
  const rect = view.dom.getBoundingClientRect();
  const { doc } = view.state;
  if (y < rect.top) return Selection.atStart(doc).from;
  if (y > rect.bottom) return Selection.atEnd(doc).to;
  const hit = view.posAtCoords({ left: clamp(x, rect.left + 1, rect.right - 1), top: clamp(y, rect.top + 1, rect.bottom - 1) });
  return hit ? hit.pos : null;
}

function startDrag(view: EditorView) {
  const doc = view.dom.ownerDocument;
  const move = (e: MouseEvent) => {
    if ((e.buttons & 1) === 0) return stop();
    if (e.target instanceof Node && view.dom.contains(e.target)) return;
    const head = headAt(view, e.clientX, e.clientY);
    if (head === null) return;
    e.preventDefault();
    const { selection, doc: pmDoc } = view.state;
    if (selection.head === head) return;
    const next = TextSelection.between(pmDoc.resolve(selection.anchor), pmDoc.resolve(head));
    view.dispatch(view.state.tr.setSelection(next).setMeta('pointer', true));
  };
  const stop = () => {
    doc.removeEventListener('mousemove', move, true);
    doc.removeEventListener('mouseup', stop, true);
  };
  doc.addEventListener('mousemove', move, true);
  doc.addEventListener('mouseup', stop, true);
}

export const DragSelect = Extension.create({
  name: 'dragSelect',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dragSelect'),
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => {
              if (event.button === 0 && view.editable) startDrag(view);
              return false;
            },
          },
        },
      }),
    ];
  },
});

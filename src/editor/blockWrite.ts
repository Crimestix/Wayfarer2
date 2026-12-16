/**
 * Einen Block im offenen Editor an Ort und Stelle ändern (Schreibmarke und Rollstand bleiben).
 *
 * Mit `history: false` (Werte von außen, etwa vom Handy eines Spielers) kommt die Änderung nicht in „Rückgängig“, und
 * die Erweiterung `ExternalBlocks` merkt sich den Stand von außen: Nimmt ein Strg+Z des Spielleiters einen eigenen
 * früheren Schritt an diesem Block zurück, stellt sie den Stand von außen sofort wieder her. Ändert der Spielleiter den
 * Block danach selbst, gilt wieder sein Rückgängig wie gewohnt.
 */
import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { inlineBlockAttrs, inlineBlockId, type BlockData } from '../domain/blocks';
import type { ExternalWrite } from './flush';

/** Meta einer Änderung von außen: welcher Block. */
const EXTERNAL_META = 'weltwerkExternalBlock';
/** Meta von „Rückgängig“/„Wiederholen“ (prosemirror-history). */
const HISTORY_META = 'history$';

/** Der Schritt, der den Block `blockId` auf `data` setzt – null, wenn er nicht genau einmal im Text steht. */
export function blockWriteTransaction(state: EditorState, blockId: string, data: BlockData, opts: ExternalWrite = {}): Transaction | null {
  const hits: number[] = [];
  state.doc.descendants((n, pos) => {
    if (inlineBlockId(n.type.name, n.attrs) === blockId) hits.push(pos);
  });
  const pos = hits.length === 1 ? hits[0] : undefined;
  const node = pos !== undefined ? state.doc.nodeAt(pos) : null;
  const attrs = node ? inlineBlockAttrs(node.type.name, blockId, data) : null;
  if (pos === undefined || !node || !attrs) return null;
  const tr = state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
  return opts.history === false ? tr.setMeta('addToHistory', false).setMeta(EXTERNAL_META, { id: blockId, pos }) : tr;
}

interface Kept {
  pos: number;
  node: PmNode;
}

const key = new PluginKey<Map<string, Kept>>('weltwerkExternalBlocks');

const sameAttrs = (a: PmNode, b: PmNode): boolean => a === b || (a.type === b.type && JSON.stringify(a.attrs) === JSON.stringify(b.attrs));

/** Blöcke, deren Stand von außen kam, gegen „Rückgängig“ schützen (siehe oben). */
export const ExternalBlocks = Extension.create({
  name: 'externalBlocks',
  addProseMirrorPlugins() {
    return [
      new Plugin<Map<string, Kept>>({
        key,
        state: {
          init: () => new Map(),
          apply(tr, kept, _old, next) {
            const ext = tr.getMeta(EXTERNAL_META) as { id: string; pos: number } | undefined;
            if (!tr.docChanged && !ext) return kept;
            const out = new Map<string, Kept>();
            const undo = tr.getMeta(HISTORY_META) !== undefined;
            for (const [id, k] of kept) {
              const pos = tr.mapping.map(k.pos, 1);
              const node = next.doc.nodeAt(pos);
              if (!node || inlineBlockId(node.type.name, node.attrs) !== id) continue; // Block weg oder verschoben: vergessen
              // Eine eigene Änderung des Spielleiters am Block (nicht Rückgängig) gilt ab jetzt; dann nicht mehr schützen.
              if (!undo && !sameAttrs(node, k.node)) continue;
              out.set(id, { pos, node: k.node });
            }
            if (ext) {
              const node = next.doc.nodeAt(tr.mapping.map(ext.pos, 1)) ?? next.doc.nodeAt(ext.pos);
              if (node && inlineBlockId(node.type.name, node.attrs) === ext.id) out.set(ext.id, { pos: ext.pos, node });
            }
            return out;
          },
        },
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.getMeta(HISTORY_META) !== undefined && t.docChanged)) return null;
          const kept = key.getState(state);
          if (!kept?.size) return null;
          let tr: Transaction | null = null;
          for (const [id, k] of kept) {
            const node = state.doc.nodeAt(k.pos);
            if (!node || inlineBlockId(node.type.name, node.attrs) !== id || sameAttrs(node, k.node)) continue;
            tr ??= state.tr;
            tr.setNodeMarkup(k.pos, undefined, k.node.attrs);
            tr.setMeta(EXTERNAL_META, { id, pos: k.pos });
          }
          return tr ? tr.setMeta('addToHistory', false) : null;
        },
      }),
    ];
  },
});

import { Extension, InputRule, mergeAttributes, Node } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { CalloutView } from './CalloutView';
import { PageLinkView } from './PageLinkView';
import { newScale, reviveScale } from '../domain/scale';
import { ScaleNodeView } from './ScaleNodeView';
import { formSafe } from './formSafe';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { scaleKeyFixes } from '../domain/blocks';
import { makeId } from '../domain/pages';
import { QuestionView, type QuestionOptions } from './QuestionView';
import { QUESTION_NODE } from '../domain/questions';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    secret: { toggleSecret: () => ReturnType };
    callout: { toggleCallout: () => ReturnType };
  }
}

/** Geheimnis: Block, den nur der Spielleiter sieht (für später: Spieleransicht). Kürzel „??“. */
export const Secret = Node.create({
  name: 'secret',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-type="secret"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'secret', class: 'secret' }), 0],
  addCommands() {
    return { toggleSecret: () => ({ commands }) => commands.toggleWrap(this.name) };
  },
  addKeyboardShortcuts() {
    return { 'Mod-Shift-h': () => this.editor.commands.toggleSecret() };
  },
});

export const CALLOUT_KINDS = ['info', 'idea', 'note', 'danger'] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

/** Hinweis-Kasten mit Symbol. Kürzel „!!“. */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      kind: {
        default: 'info',
        parseHTML: (el) => el.getAttribute('data-kind') ?? 'info',
        renderHTML: (attrs) => ({ 'data-kind': String(attrs['kind']) }),
      },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="callout"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout', class: 'callout' }), 0],
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
  addCommands() {
    return { toggleCallout: () => ({ commands }) => commands.toggleWrap(this.name) };
  },
});

/** Leere oder doppelte Schlüssel (eingefügte Kopie, ältere Skala) bekommen einen eigenen – sonst findet „Als eigene Fläche“ die Skala nicht. */
/** Markiert Änderungen, die nur Schlüssel nachtragen – kein Schreiben des Spielleiters. */
export const KEY_FIX_META = 'wwKeyFix';

function scaleKeyTr(state: EditorState): Transaction | null {
  const found: number[] = [];
  const keys: string[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'scale') return;
    found.push(pos);
    keys.push(reviveScale(node.attrs['scale']).key);
  });
  const fixes = scaleKeyFixes(keys, makeId);
  const tr = state.tr;
  found.forEach((pos, i) => {
    const key = fixes[i];
    const node = state.doc.nodeAt(pos);
    if (key && node) tr.setNodeMarkup(pos, undefined, { ...node.attrs, scale: { ...reviveScale(node.attrs['scale']), key } });
  });
  return tr.docChanged ? tr.setMeta('addToHistory', false).setMeta(KEY_FIX_META, true) : null;
}

/**
 * Leere oder doppelte Schlüssel (eingefügte Kopie, ältere Skala) bekommen einen eigenen – beim Öffnen der Seite und nach
 * jeder Änderung. Sonst findet „Als eigene Fläche“ die Skala nicht.
 */
const uniqueScaleKeys = () =>
  new Plugin({
    appendTransaction: (transactions, _old, state) => (transactions.some((t) => t.docChanged) ? scaleKeyTr(state) : null),
    view: (view) => {
      const timer = setTimeout(() => {
        if (view.isDestroyed) return;
        const tr = scaleKeyTr(view.state);
        if (tr) view.dispatch(tr);
      }, 0);
      return { destroy: () => clearTimeout(timer) };
    },
  });

/** Skala im Text („/Skala“): benannte Stufen als Rauten, eine gewählt. */
export const Scale = Node.create<{ pageId: string | null }>({
  name: 'scale',
  group: 'block',
  atom: true,
  draggable: true,
  addOptions() {
    return { pageId: null };
  },
  addAttributes() {
    return {
      scale: {
        // Jede neue Skala bekommt ihren eigenen Schlüssel (nicht einen gemeinsamen beim Laden des Programms).
        default: null,
        parseHTML: (el) => {
          try {
            return reviveScale(JSON.parse(el.getAttribute('data-scale') ?? '{}'));
          } catch {
            return newScale();
          }
        },
        renderHTML: (attrs) => ({ 'data-scale': JSON.stringify(attrs['scale']) }),
      },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="scale"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'scale' })],
  addProseMirrorPlugins() {
    return [uniqueScaleKeys()];
  },
  addNodeView() {
    return formSafe(ReactNodeViewRenderer(ScaleNodeView));
  },
});

/**
 * Frage im Text („/Frage“): steht nur mit ihrer ID im Text; Text, Antwort und Notiz liegen in einem gemeinsamen
 * Eintrag. Kopieren und Einfügen behält die ID – dieselbe Frage an einer weiteren Stelle.
 */
export const QuestionBlock = Node.create<QuestionOptions>({
  name: QUESTION_NODE,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addOptions() {
    return { pageId: null };
  },
  addAttributes() {
    return {
      questionId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-question-id') || null,
        renderHTML: (attrs) => (typeof attrs['questionId'] === 'string' ? { 'data-question-id': attrs['questionId'] } : {}),
      },
      // Angefangener Text der Auswahl, solange die Frage noch nicht angelegt ist – steht im Text, damit nichts verloren geht.
      draft: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-question-draft') ?? '',
        renderHTML: (attrs) => (typeof attrs['draft'] === 'string' && attrs['draft'] !== '' ? { 'data-question-draft': attrs['draft'] } : {}),
      },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="question"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'question' })],
  addNodeView() {
    return formSafe(ReactNodeViewRenderer(QuestionView));
  },
});

/** Verweis auf eine andere Seite – zeigt immer den aktuellen Titel. */
export const PageLink = Node.create({
  name: 'pageLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-id'), renderHTML: (a) => ({ 'data-id': a['id'] as string }) },
      label: { default: '', parseHTML: (el) => el.textContent ?? '', renderHTML: () => ({}) },
    };
  },
  parseHTML: () => [{ tag: 'span[data-type="page-link"]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'page-link' }), String(node.attrs['label'] ?? '')],
  renderText: ({ node }) => String(node.attrs['label'] ?? ''),
  addNodeView() {
    return ReactNodeViewRenderer(PageLinkView, { as: 'span', className: 'page-link-wrap' });
  },
});

/** Bild im Text; gespeichert wird nur der Dateiname, die Adresse liefert die Ablage. */
export function createImage(resolve: (file: string) => string) {
  return Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        file: { default: null },
        src: {
          default: null,
          // Für gespeicherte Bilder wird die Adresse immer frisch aufgelöst.
          renderHTML: (attrs) => ({ src: attrs['file'] ? resolve(String(attrs['file'])) : attrs['src'] }),
        },
      };
    },
  }).configure({ allowBase64: false });
}

/**
 * Kürzel am Zeilenanfang, wie in LegendKeeper:
 * „??“ Geheimnis, „!!“ Hinweis, „>>“ Aufklapper, „[]“ Aufgabe, „===“ Tabelle.
 */
export const Shortcuts = Extension.create({
  name: 'wfShortcuts',
  addInputRules() {
    return [
      new InputRule({ find: /^\?\?$/, handler: ({ range, chain }) => void chain().deleteRange(range).toggleSecret().run() }),
      new InputRule({ find: /^!!$/, handler: ({ range, chain }) => void chain().deleteRange(range).toggleCallout().run() }),
      new InputRule({ find: /^>>$/, handler: ({ range, chain }) => void chain().deleteRange(range).setDetails().updateAttributes('details', { open: true }).run() }),
      new InputRule({ find: /^\[\]$/, handler: ({ range, chain }) => void chain().deleteRange(range).toggleTaskList().run() }),
      new InputRule({
        find: /^===$/,
        handler: ({ range, chain }) => void chain().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      }),
    ];
  },
});

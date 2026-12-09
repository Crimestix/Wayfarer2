import { Extension, InputRule, mergeAttributes, Node } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { CalloutView } from './CalloutView';
import { PageLinkView } from './PageLinkView';
import { newScale, reviveScale } from '../domain/scale';
import { ScaleNodeView } from './ScaleNodeView';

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

/** Skala im Text („/Skala“): benannte Stufen als Rauten, eine gewählt. */
export const Scale = Node.create({
  name: 'scale',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      scale: {
        default: newScale(),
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
  addNodeView() {
    return ReactNodeViewRenderer(ScaleNodeView);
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

/** Schriftfarbe, Hervorhebung und Ausrichtung für die Auswahlleiste. */
import { Extension } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textAlign: { setTextAlign: (align: TextAlign) => ReturnType; unsetTextAlign: () => ReturnType };
  }
}

export type TextAlign = 'left' | 'center' | 'right';

/** Ausrichtung für Absätze und Überschriften; „links“ wird nicht gespeichert. */
export const TextAlignment = Extension.create({
  name: 'textAlign',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (el) => {
              const a = el.style.textAlign;
              return a === 'center' || a === 'right' ? a : null;
            },
            renderHTML: (attrs) => (attrs['textAlign'] ? { style: `text-align: ${String(attrs['textAlign'])}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setTextAlign:
        (align) =>
        ({ commands }) => {
          const value = align === 'left' ? null : align;
          return ['paragraph', 'heading'].map((t) => commands.updateAttributes(t, { textAlign: value })).some(Boolean);
        },
      unsetTextAlign:
        () =>
        ({ commands }) =>
          ['paragraph', 'heading'].map((t) => commands.resetAttributes(t, 'textAlign')).some(Boolean),
    };
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-l': () => this.editor.commands.setTextAlign('left'),
      'Mod-Shift-e': () => this.editor.commands.setTextAlign('center'),
      'Mod-Shift-r': () => this.editor.commands.setTextAlign('right'),
    };
  },
});

/** Farben, die in hellem und dunklem Aussehen lesbar bleiben. */
export const TEXT_COLORS: { name: string; value: string }[] = [
  { name: 'Grau', value: '#8f8f8a' },
  { name: 'Braun', value: '#a5785a' },
  { name: 'Orange', value: '#d9822b' },
  { name: 'Gelb', value: '#c9a227' },
  { name: 'Grün', value: '#4f9a6a' },
  { name: 'Blau', value: '#4a8fd0' },
  { name: 'Lila', value: '#9a6dd0' },
  { name: 'Rosa', value: '#c8649a' },
  { name: 'Rot', value: '#d0524a' },
];

/** Hervorhebung: dieselben Farben, durchscheinend. */
export const HIGHLIGHTS: { name: string; value: string }[] = TEXT_COLORS.map((c) => ({ name: c.name, value: `${c.value}55` }));

export function looksLikeUrl(text: string): boolean {
  const t = text.trim();
  return /^(https?:\/\/|mailto:|www\.)\S+$/i.test(t) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t);
}

export function normalizeUrl(text: string): string {
  const t = text.trim();
  if (/^(https?:\/\/|mailto:)/i.test(t)) return t;
  return `https://${t}`;
}

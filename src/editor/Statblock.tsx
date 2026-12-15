/**
 * Wertekasten im Text: ein Rahmen (`wwStatblock`) um den Werte-Block und gewöhnlichen Text – Abschnitte sind
 * Überschriften, Einträge Absätze mit fett-kursivem Namen. Gerechnet wird in domain/statblock; hier nur Editor:
 * Knoten, Ansicht, Schutz vor kaputten Rahmen, Klassen für das Aussehen, Tasten und Menüs.
 */
import { Extension, InputRule, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Fragment, type Mark as PMMark, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  addEntry, adoptSections, canAdopt, ENTRY_MARKS, entryNodes, entryRange, firstPlaceholder, frameOutline, frameProblem, frameRoles, isSlot, missingKinds, moveEntry, moveEntryToSection,
  moveSection, removeEntry, removeSection, restoreNodes, sectionInsertIndex, sectionNodes, STATBLOCK, type FrameRole,
} from '../domain/statblock';
import type { StatLayout, StatSectionKind, Stats } from '../domain/stats';
import type { DocNode } from '../domain/types';
import { useApp, type Point } from '../ui/context';
import { Menu, type MenuEntry } from '../ui/Menu';

export interface StatblockOptions {
  /** Anordnung zu den Werten des Rahmens (aus der Feldliste) – der Editor kennt die Feldlisten der Kampagne. */
  layoutFor: (stats: Stats) => StatLayout | null;
}

// ---------------------------------------------------------------- Hilfen

/** Werte des Rahmens (erstes Kind), sonst null. */
function statsOfFrame(frame: PMNode): Stats | null {
  const first = frame.firstChild;
  if (first?.type.name !== 'wwBlock') return null;
  const data = first.attrs['data'] as { kind?: string; stats?: Stats } | null;
  return data?.kind === 'stats' && data.stats ? data.stats : null;
}

const liteCache = new WeakMap<PMNode, DocNode>();

/** Leichte Abschrift eines Rahmens: genug für Rollen, Abschnitte und Prüfung (je Knotenstand einmal). */
function liteFrame(frame: PMNode): DocNode {
  const hit = liteCache.get(frame);
  if (hit) return hit;
  const content: DocNode[] = [];
  frame.forEach((c) => {
    const n: DocNode = { type: c.type.name };
    if (c.type.name === 'wwBlock') n.attrs = { data: c.attrs['data'] as unknown };
    else if (c.type.name === 'heading') {
      n.attrs = { level: c.attrs['level'] as unknown };
      n.content = [{ type: 'text', text: c.textContent }];
    } else if (c.type.name === 'paragraph' && c.firstChild) {
      const f = c.firstChild;
      n.content = [f.isText ? { type: 'text', text: f.text ?? '', marks: f.marks.map((m) => ({ type: m.type.name })) } : { type: f.type.name }];
    }
    let nested = false;
    if (c.type.name !== STATBLOCK && !c.isTextblock && !c.isAtom)
      c.descendants((d) => {
        if (d.type.name === STATBLOCK) nested = true;
        return !nested && !d.isTextblock;
      });
    if (c.type.name === STATBLOCK || nested) n.content = [...(n.content ?? []), { type: STATBLOCK }];
    content.push(n);
  });
  const out: DocNode = { type: STATBLOCK, content };
  liteCache.set(frame, out);
  return out;
}

function entryMarks(schema: Schema): PMMark[] {
  return ENTRY_MARKS.flatMap((m) => {
    const t = schema.marks[m.type];
    return t ? [t.create()] : [];
  });
}

const hasEntryMarks = (marks: readonly PMMark[]) => ENTRY_MARKS.every((m) => marks.some((x) => x.type.name === m.type));

/** Tiefe des nächsten Rahmens um eine Stelle, sonst -1. */
function frameDepth(state: EditorState, pos: number): number {
  const $p = state.doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === STATBLOCK) return d;
  return -1;
}

/** Ein Absatz, der direkt im Rahmen steht (für Tasten). */
function paragraphInFrame(state: EditorState, pos: number): { frame: PMNode; index: number } | null {
  const $p = state.doc.resolve(pos);
  if ($p.parent.type.name !== 'paragraph' || $p.depth < 2) return null;
  const frame = $p.node($p.depth - 1);
  return frame.type.name === STATBLOCK ? { frame, index: $p.index($p.depth - 1) } : null;
}

type Select = { child: number; from: number; to: number } | { child: number; marks: true } | { child: number; all: true };

/** Schreibmarke in Kind `child` des Rahmens bei `framePos` setzen. */
function placeCaret(tr: Transaction, framePos: number, select: Select) {
  const start = tr.doc.resolve(framePos + 1).posAtIndex(select.child);
  const node = tr.doc.nodeAt(start);
  if (!node || !node.isTextblock) return;
  const inner = start + 1;
  const size = node.content.size;
  if ('from' in select) tr.setSelection(TextSelection.create(tr.doc, inner + Math.min(select.from, size), inner + Math.min(select.to, size)));
  else if ('all' in select) tr.setSelection(TextSelection.create(tr.doc, inner, inner + size));
  else {
    tr.setSelection(TextSelection.create(tr.doc, inner + size));
    if (size === 0) tr.setStoredMarks(entryMarks(tr.doc.type.schema));
  }
}

// ---------------------------------------------------------------- Schutz, Aussehen, Tasten

/**
 * Nach jeder Änderung: Fehlt vorn der Werte-Block (gelöscht, etwas davor eingefügt), löst sich der Rahmen in seinen
 * Inhalt auf; ein Rahmen im Rahmen wird aufgelöst. Nichts geht verloren; es gehört zum selben Rückgängig-Schritt.
 */
function statblockGuard(): Plugin {
  return new Plugin({
    key: new PluginKey('wkGuard'),
    appendTransaction: (trs, _old, state) => {
      if (!trs.some((t) => t.docChanged)) return null;
      const tr = state.tr;
      for (let round = 0; round < 50; round++) {
        let fix: { pos: number; node: PMNode } | null = null;
        tr.doc.descendants((n, pos) => {
          if (fix) return false;
          if (n.type.name === STATBLOCK) {
            const problem = frameProblem(liteFrame(n));
            if (problem === 'no-stats') fix = { pos, node: n };
            else if (problem === 'nested')
              n.descendants((d, p) => {
                if (!fix && d.type.name === STATBLOCK) fix = { pos: pos + 1 + p, node: d };
                return !fix && !d.isTextblock;
              });
            return false;
          }
          return !n.isTextblock && !n.isAtom;
        });
        if (!fix) break;
        const { pos, node } = fix as { pos: number; node: PMNode };
        const kept: PMNode[] = [];
        node.forEach((c) => {
          if (!(c.type.name === 'wwBlock' && c.attrs['data'] === null)) kept.push(c);
        });
        const content = kept.length ? Fragment.from(kept) : Fragment.from(state.schema.nodes['paragraph']!.create());
        tr.replaceWith(pos, pos + node.nodeSize, content);
      }
      if (!tr.docChanged) return null;
      if (trs.some((t) => t.getMeta('addToHistory') === false)) tr.setMeta('addToHistory', false);
      return tr;
    },
  });
}

const ROLE_CLASS: Record<FrameRole, string | null> = { stats: null, lead: 'wk-lead', heading: 'wk-sec', intro: 'wk-intro', entry: 'wk-entry', cont: 'wk-cont' };

/** Hinweis in einer leeren Zeile eines Abschnitts (dort beginnt der nächste Eintrag). */
const SLOT_HINT = 'Neuer Eintrag: Name, dann „:“';

/** Rollen der Kinder eines Rahmens – mit den Arten seiner Feldliste (Länge der Einleitung). */
function rolesOf(frame: PMNode, options: StatblockOptions): FrameRole[] {
  const stats = statsOfFrame(frame);
  const kinds = (stats && options.layoutFor(stats)?.sections) || [];
  return frameRoles(liteFrame(frame), kinds);
}

/** Griffe vor Abschnitten und Einträgen: öffnen das Menü des Rahmens (Stelle des Kindes, Art des Griffs). */
const menuOpeners = new WeakMap<Element, (childPos: number, what: 'section' | 'entry', at: Point) => void>();

function handleWidget(what: 'section' | 'entry') {
  return (_view: unknown, getPos: () => number | undefined): HTMLElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `wk-handle${what === 'entry' ? ' wk-handle-entry' : ''}`;
    b.contentEditable = 'false';
    b.title = what === 'section' ? 'Abschnitt: Eintrag hinzufügen, verschieben, entfernen' : 'Eintrag: verschieben (auch Alt+↑/↓), in einen anderen Abschnitt, entfernen';
    b.setAttribute('aria-label', what === 'section' ? 'Menü des Abschnitts' : 'Menü des Eintrags');
    b.textContent = '⋮⋮';
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = getPos();
      const wrap = b.closest('.wk');
      if (pos === undefined || !wrap) return;
      const r = b.getBoundingClientRect();
      menuOpeners.get(wrap)?.(pos - 1, what, { x: r.left, y: r.bottom + 4 });
    });
    return b;
  };
}
const sectionHandle = handleWidget('section');
const entryHandle = handleWidget('entry');

function buildDecorations(doc: PMNode, options: StatblockOptions): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((n, pos) => {
    if (n.type.name !== STATBLOCK) return !n.isTextblock && !n.isAtom;
    const lite = liteFrame(n);
    const roles = rolesOf(n, options);
    n.forEach((c, offset, i) => {
      const cls = ROLE_CLASS[roles[i] ?? 'lead'];
      const at = pos + 1 + offset;
      const slot = isSlot(lite, i, roles);
      if (cls) decos.push(Decoration.node(at, at + c.nodeSize, slot ? { class: `${cls} wk-slot`, 'data-hint': SLOT_HINT } : { class: cls }));
      if (roles[i] === 'heading') decos.push(Decoration.widget(at + 1, sectionHandle, { side: -1, ignoreSelection: true, key: `wk-handle-${at}` }));
      if (roles[i] === 'entry') decos.push(Decoration.widget(at + 1, entryHandle, { side: -1, ignoreSelection: true, key: `wk-entry-${at}` }));
    });
    return false;
  });
  return DecorationSet.create(doc, decos);
}

function statblockDecorations(options: StatblockOptions): Plugin {
  const key = new PluginKey<DecorationSet>('wkLook');
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_c, state) => buildDecorations(state.doc, options),
      apply: (tr, old) => (tr.docChanged ? buildDecorations(tr.doc, options) : old),
    },
    props: { decorations: (state) => key.getState(state) },
  });
}

/**
 * Wer mit Klick oder Pfeiltasten in eine leere Zeile eines Abschnitts kommt, schreibt dort einen neuen Eintrag: der
 * Name ist gleich fett-kursiv (wie nach Enter in einer leeren Zeile). Strg+B/I oder „***“ schalten es wieder aus.
 */
function slotMarksPlugin(options: StatblockOptions): Plugin {
  return new Plugin({
    key: new PluginKey('wkSlotMarks'),
    appendTransaction: (trs, old, state) => {
      if (trs.some((t) => t.docChanged) || !trs.some((t) => t.selectionSet)) return null;
      const sel = state.selection;
      if (!sel.empty || state.storedMarks) return null;
      const at = paragraphInFrame(state, sel.from);
      if (!at || sel.$from.parent.content.size !== 0) return null;
      if (old.selection.$from.parent === sel.$from.parent) return null;
      const roles = rolesOf(at.frame, options);
      if (!isSlot(liteFrame(at.frame), at.index, roles)) return null;
      return state.tr.setStoredMarks(entryMarks(state.schema));
    },
  });
}


/** „:“ hinter einem Namen beendet ihn: der Doppelpunkt noch fett-kursiv, danach geht es normal weiter. */
function entryEndPlugin(options: StatblockOptions): Plugin {
  return new Plugin({
    key: new PluginKey('wkEntryEnd'),
    props: {
      handleTextInput: (view, from, to, text) => {
        const state = view.state;
        const at = paragraphInFrame(state, from);
        if (!at) return false;
        const stats = statsOfFrame(at.frame);
        const end = (stats && options.layoutFor(stats)?.entryEnd) || ':';
        if (text !== end) return false;
        const $f = state.doc.resolve(from);
        const off = $f.parentOffset;
        if (off === 0) return false;
        let whole = true;
        $f.parent.nodesBetween(0, off, (n) => {
          if (n.isInline && !hasEntryMarks(n.marks)) whole = false;
        });
        if (!whole || !hasEntryMarks(state.storedMarks ?? $f.marks())) return false;
        const tr = state.tr.delete(from, to);
        tr.insert(from, state.schema.text(end, entryMarks(state.schema)));
        tr.insert(from + end.length, state.schema.text(' '));
        tr.setSelection(TextSelection.create(tr.doc, from + end.length + 1)).setStoredMarks([]);
        view.dispatch(tr);
        return true;
      },
    },
  });
}

/** Eintrag mit Alt+↑/↓ verschieben (auch aus einer Fortsetzung heraus). */
function moveEntryKey(editor: Editor, dir: -1 | 1): boolean {
  const { state, view } = editor;
  const d = frameDepth(state, state.selection.from);
  if (d < 0) return false;
  const $f = state.selection.$from;
  const frame = $f.node(d);
  const idx = $f.index(d);
  const range = entryRange(liteFrame(frame), idx);
  if (!range) return false;
  const start = range.start;
  const json = frame.toJSON() as DocNode;
  const moved = moveEntry(json, start, dir);
  if (!moved) return true;
  const child = json.content?.[idx];
  const newIdx = child ? (moved.content ?? []).indexOf(child) : -1;
  const framePos = $f.before(d);
  const offset = $f.pos - $f.posAtIndex(idx, d);
  const tr = state.tr.replaceWith(framePos, framePos + frame.nodeSize, state.schema.nodeFromJSON(moved));
  if (newIdx >= 0) {
    const ns = tr.doc.resolve(framePos + 1).posAtIndex(newIdx);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(ns + offset, tr.doc.content.size))));
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Tasten im Wertekasten – vor den üblichen, damit Enter im leeren Eintrag nicht teilt. */
const StatblockKeys = Extension.create<StatblockOptions>({
  name: 'wwStatblockKeys',
  priority: 1000,
  addOptions: () => ({ layoutFor: () => null }),
  addKeyboardShortcuts() {
    const options = this.options;
    return {
      Enter: ({ editor }) => {
        const { state, view } = editor;
        if (!state.selection.empty) return false;
        const at = paragraphInFrame(state, state.selection.from);
        if (!at || state.selection.$from.parent.content.size !== 0) return false;
        const role = rolesOf(at.frame, options)[at.index];
        if (role !== 'cont' && role !== 'entry') return false;
        view.dispatch(state.tr.setStoredMarks(entryMarks(state.schema)));
        return true;
      },
      'Alt-ArrowUp': ({ editor }) => moveEntryKey(editor, -1),
      'Alt-ArrowDown': ({ editor }) => moveEntryKey(editor, 1),
    };
  },
  addInputRules() {
    return [
      // „***“ und Leerzeichen am Anfang eines Absatzes im Wertekasten: Name eines Eintrags an/aus.
      new InputRule({
        find: /^\*\*\*\s$/,
        handler: ({ state, range }) => {
          if (!paragraphInFrame(state, range.from)) return null;
          const $f = state.doc.resolve(range.from);
          const on = hasEntryMarks(state.storedMarks ?? $f.marks());
          state.tr.delete(range.from, range.to).setStoredMarks(on ? [] : entryMarks(state.schema));
        },
      }),
    ];
  },
});

// ---------------------------------------------------------------- Knoten

export const Statblock = Node.create<StatblockOptions>({
  name: STATBLOCK,
  group: 'block',
  content: 'block+',
  isolating: true,
  defining: true,
  draggable: true,
  addOptions: () => ({ layoutFor: () => null }),
  parseHTML: () => [{ tag: 'div[data-ww-statblock]' }],
  renderHTML: () => ['div', { 'data-ww-statblock': '' }, 0],
  addNodeView: () => ReactNodeViewRenderer(StatblockView),
  addProseMirrorPlugins() {
    return [statblockGuard(), statblockDecorations(this.options), entryEndPlugin(this.options), slotMarksPlugin(this.options)];
  },
  addExtensions() {
    return [StatblockKeys.configure({ layoutFor: (stats: Stats) => this.options.layoutFor(stats) })];
  },

});

// ---------------------------------------------------------------- Übernehmen (für den Werte-Block)

/** Kurze Abschrift der obersten Ebene – genug, um zu prüfen, ob Abschnitte darunter passen. */
function liteDoc(doc: PMNode): DocNode {
  const content: DocNode[] = [];
  doc.forEach((c) => {
    if (c.type.name === 'wwBlock') content.push({ type: 'wwBlock', attrs: { data: c.attrs['data'] as unknown } });
    else if (c.type.name === 'heading') content.push({ type: 'heading', attrs: { level: c.attrs['level'] as unknown }, content: [{ type: 'text', text: c.textContent }] });
    else if (c.type.name === 'paragraph') content.push(c.content.size ? { type: 'paragraph', content: [{ type: 'text', text: '…' }] } : { type: 'paragraph' });
    else content.push({ type: c.type.name });
  });
  return { type: 'doc', content };
}

/** Lassen sich Abschnitte unter dem Werte-Block `blockId` in einen Wertekasten holen? */
export function canAdoptHere(editor: Editor, blockId: string, kinds: readonly StatSectionKind[]): boolean {
  return canAdopt(liteDoc(editor.state.doc), blockId, kinds);
}

/** Abschnitte darunter in einen Wertekasten holen – ein Schritt, rückgängig wie jeder andere. */
export function adoptHere(editor: Editor, blockId: string, kinds: readonly StatSectionKind[]): void {
  const doc = editor.state.doc;
  const json = doc.toJSON() as DocNode;
  const next = adoptSections(json, blockId, kinds);
  if (!next) return;
  const s = (next.content ?? []).findIndex((n) => n.type === STATBLOCK && (json.content ?? []).indexOf(n) < 0);
  const frame = next.content?.[s];
  if (s < 0 || !frame) return;
  const count = frame.content?.length ?? 0;
  const $start = doc.resolve(0);
  const from = $start.posAtIndex(s);
  const to = $start.posAtIndex(s + count);
  editor.view.dispatch(editor.state.tr.replaceWith(from, to, editor.schema.nodeFromJSON(frame)).scrollIntoView());
}

// ---------------------------------------------------------------- Ansicht

function StatblockView({ getPos, editor, extension }: NodeViewProps) {
  const app = useApp();
  const options = extension.options as StatblockOptions;
  const footRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ at: Point; entries: MenuEntry[] } | null>(null);
  const editable = editor.isEditable;

  const current = (at?: number): { pos: number; node: PMNode } | null => {
    const p = at ?? getPos();
    if (typeof p !== 'number') return null;
    const n = editor.state.doc.nodeAt(p);
    return n?.type.name === STATBLOCK ? { pos: p, node: n } : null;
  };
  const layoutNow = (frame: PMNode): StatLayout | null => {
    const s = statsOfFrame(frame);
    return s ? options.layoutFor(s) : null;
  };
  const apply = (next: DocNode, select?: Select, at?: number) => {
    const cur = current(at);
    if (!cur) return;
    const tr = editor.state.tr.replaceWith(cur.pos, cur.pos + cur.node.nodeSize, editor.schema.nodeFromJSON(next));
    if (select) placeCaret(tr, cur.pos, select);
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
  };

  const addSection = (kind: StatSectionKind | null) => {
    const cur = current();
    if (!cur) return;
    const json = cur.node.toJSON() as DocNode;
    const kinds = layoutNow(cur.node)?.sections ?? [];
    const nodes = sectionNodes(kind ?? { title: 'Neuer Abschnitt' });
    const idx = sectionInsertIndex(json, kinds, kind?.key ?? null);
    const next = restoreNodes(json, idx, nodes);
    if (!kind) return apply(next, { child: idx, all: true });
    // Die Schreibmarke steht in der leeren Zeile für den ersten Eintrag (Name gleich fett-kursiv) – nicht auf einem
    // Platzhalter der Einleitung: sonst ginge die Leiste für Auszeichnungen über der neuen Überschrift auf.
    apply(next, { child: idx + nodes.length - 1, marks: true });
  };

  const openAdd = (at: Point) => {
    const cur = current();
    if (!cur) return;
    const kinds = layoutNow(cur.node)?.sections ?? [];
    const missing = missingKinds(cur.node.toJSON() as DocNode, kinds);
    const entries: MenuEntry[] = missing.map((k) => ({ label: k.title, note: k.note, onSelect: () => addSection(k) }));
    if (entries.length) entries.push('separator');
    entries.push({ label: 'Eigener Abschnitt', note: 'Überschrift frei wählbar', onSelect: () => addSection(null) });
    setMenu({ at, entries });
  };

  /** Kind des Rahmens an der Stelle `childPos`, sonst -1. */
  const childIndex = (cur: { pos: number; node: PMNode }, childPos: number): number => {
    let index = -1;
    cur.node.forEach((_c, off, i) => {
      if (cur.pos + 1 + off === childPos) index = i;
    });
    return index;
  };

  const openEntry = (entryPos: number, at: Point) => {
    const cur = current();
    if (!cur) return;
    const index = childIndex(cur, entryPos);
    if (index < 0) return;
    const json = cur.node.toJSON() as DocNode;
    const layout = layoutNow(cur.node);
    const outline = frameOutline(json, layout?.sections ?? []);
    const mine = outline.filter((s) => s.at < index).pop();
    const up = moveEntry(json, index, -1);
    const down = moveEntry(json, index, 1);
    const targets = outline.filter((s) => s !== mine);
    const entries: MenuEntry[] = [
      { label: 'Nach oben', hint: 'Alt+↑', disabled: !up, onSelect: () => up && apply(up) },
      { label: 'Nach unten', hint: 'Alt+↓', disabled: !down, onSelect: () => down && apply(down) },
    ];
    if (targets.length) {
      entries.push('separator', { heading: 'In Abschnitt' });
      for (const s of targets)
        entries.push({
          label: s.title.trim() || 'Abschnitt',
          indent: 1,
          onSelect: () => {
            const r = moveEntryToSection(json, index, s.at);
            if (r) apply(r.frame);
          },
        });
    }
    entries.push('separator', {
      label: 'Eintrag entfernen',
      onSelect: () => {
        const r = removeEntry(json, index);
        apply(r.frame);
        app.notify({ text: 'Eintrag entfernt – Strg+Z holt ihn zurück.' });
      },
    });
    setMenu({ at, entries });
  };

  const openSection = (headingPos: number, at: Point) => {
    const cur = current();
    if (!cur) return;
    const index = childIndex(cur, headingPos);
    if (index < 0) return;
    const json = cur.node.toJSON() as DocNode;
    const layout = layoutNow(cur.node);
    const kinds = layout?.sections ?? [];
    const section = frameOutline(json, kinds).find((s) => s.at === index);
    if (!section) return;
    const kind = kinds.find((k) => k.key === section.kind);
    const addPreset = (nodes: DocNode[], blank: boolean) => {
      const r = addEntry(json, index, nodes);
      const ph = blank ? null : firstPlaceholder(nodes);
      apply(r.frame, ph ? { child: r.index + ph.node, from: ph.from, to: ph.to } : { child: r.index, marks: true });
    };
    const entries: MenuEntry[] = [
      { heading: 'Eintrag hinzufügen' },
      { label: 'Leerer Eintrag', indent: 1, onSelect: () => addPreset([{ type: 'paragraph' }], true) },
      ...(kind?.presets ?? []).map((p): MenuEntry => ({ label: p.label ?? p.name, indent: 1, onSelect: () => addPreset(entryNodes(p, layout?.entryEnd ?? ':'), false) })),
      'separator',
      { label: 'Nach oben', disabled: !moveSection(json, index, -1), onSelect: () => apply(moveSection(json, index, -1) ?? json) },
      { label: 'Nach unten', disabled: !moveSection(json, index, 1), onSelect: () => apply(moveSection(json, index, 1) ?? json) },
      {
        label: 'Abschnitt entfernen',
        onSelect: () => {
          // Zurück holt ihn die Bearbeitungsgeschichte (Strg+Z) – ein eigenes „Rückgängig“ könnte ihn doppelt oder im
          // falschen Rahmen einsetzen, sobald sich darüber etwas geändert hat.
          apply(removeSection(json, index).frame);
          app.notify({ text: `„${section.title.trim() || 'Abschnitt'}“ entfernt – Strg+Z holt ihn zurück.` });
        },
      },
    ];
    setMenu({ at, entries });
  };

  const dissolveFrame = () => {
    const cur = current();
    if (!cur) return;
    editor.view.dispatch(editor.state.tr.replaceWith(cur.pos, cur.pos + cur.node.nodeSize, cur.node.content));
    editor.view.focus();
  };

  // Der Griff vor einer Überschrift (ein Widget ohne React) findet hierüber das Menü dieses Rahmens.
  useEffect(() => {
    const wrap = footRef.current?.closest('.wk');
    if (!wrap) return;
    menuOpeners.set(wrap, (pos, what, at) => (what === 'section' ? openSection(pos, at) : openEntry(pos, at)));

    return () => {
      menuOpeners.delete(wrap);
    };
  });

  return (
    <NodeViewWrapper className={`wk${app.playing ? ' is-playing' : ''}${editable ? '' : ' is-static'}`}>
      <NodeViewContent className="wk-content" />
      <div className="wk-foot" contentEditable={false} ref={footRef}>
        {editable && (
          <>
            <button
              type="button"
              className="wk-add"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openAdd({ x: r.left, y: r.bottom + 4 });
              }}
            >
              <Plus size={13} /> Abschnitt
            </button>
            <span className="wk-tools">
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={dissolveFrame} title="Rahmen entfernen – Werte und Text bleiben als gewöhnlicher Text stehen">
                Auflösen
              </button>
            </span>
          </>
        )}
      </div>
      {menu && <Menu at={menu.at} entries={menu.entries} onClose={() => setMenu(null)} />}
    </NodeViewWrapper>
  );
}

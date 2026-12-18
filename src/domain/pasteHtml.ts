/**
 * Einfüge-Import, HTML-Teil (KERN-A). Vertrag: docs/einfuege-import.md § 1.
 *
 * - `htmlTreeFromDom`: DOM-Knoten (aus `DOMParser` im UI oder jsdom im Test) → schlichter Baum `PasteHtmlNode`.
 *   Benutzt nur die Schnittstelle des übergebenen Knotens (nodeType, nodeName, childNodes, getAttribute) – keine
 *   globalen DOM-Namen, damit der Kern in der vitest-Umgebung `node` läuft.
 * - `htmlToBlocks`: Baum → Gliederung (`PasteBlock[]`): Überschriften h1–h6, Absätze, Listen, Tabellen, fett/kursiv
 *   (auch über `style="font-weight:…"`/`font-style:italic`), `<br>` trennt Absätze nur, wo zwei aufeinander folgen
 *   oder vor einem fetten „Etikett:“; unsichtbare Elemente (hidden, aria-hidden, display:none) fallen weg;
 *   leere Absätze, Bilder, Knöpfe, Links (nur ihr Text bleibt) und Leerraum fallen weg.
 */
import { isKindLine, sourceLike } from './pastePlain';
import type { HeadingLevel, PasteBlock, PasteHint, PasteHtmlNode, PasteInline } from './pasteTypes';

/** Was `htmlTreeFromDom` vom Knoten braucht (DOM `Node`/`Element` erfüllt das). */
export interface DomLike {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  childNodes: ArrayLike<DomLike>;
  getAttribute?: (name: string) => string | null;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const DOCUMENT_NODE = 9;
const FRAGMENT_NODE = 11;

/** Fallen samt Inhalt weg. */
const DROPPED = new Set([
  'script', 'style', 'head', 'meta', 'link', 'button', 'svg', 'img', 'noscript', 'template', 'title', 'iframe',
  'object', 'video', 'audio', 'canvas', 'input', 'select', 'textarea', 'picture', 'source',
]);
const KEPT_ATTRS = ['style', 'class', 'colspan', 'rowspan', 'role'] as const;

function childrenOf(node: DomLike): PasteHtmlNode[] {
  const out: PasteHtmlNode[] = [];
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes[i];
    if (!child) continue;
    const converted = convert(child);
    if (converted) out.push(converted);
  }
  return out;
}

/**
 * Unsichtbar auf der Webseite (Attribut `hidden`, `aria-hidden="true"`, `display:none`, `visibility:hidden`): samt
 * Inhalt weg – Tooltips, Text nur für Bildschirmleser, ausgeblendete Menüs hat der Spielleiter nie gesehen.
 */
function isHidden(node: DomLike): boolean {
  const get = node.getAttribute;
  if (!get) return false;
  const attr = (name: string): string | null => get.call(node, name);
  const hidden = attr('hidden');
  if (hidden !== null && hidden !== undefined) return true;
  if ((attr('aria-hidden') ?? '').trim().toLowerCase() === 'true') return true;
  const style = (attr('style') ?? '').toLowerCase().replace(/\s+/g, '');
  return /(?:^|;)display:none(?:!important)?(?:;|$)/.test(style) || /(?:^|;)visibility:hidden(?:!important)?(?:;|$)/.test(style);
}

function convert(node: DomLike): PasteHtmlNode | null {
  if (node.nodeType === TEXT_NODE) return { t: 'text', text: node.nodeValue ?? '' };
  if (node.nodeType === DOCUMENT_NODE || node.nodeType === FRAGMENT_NODE) {
    return { t: 'el', tag: 'body', attrs: {}, children: childrenOf(node) };
  }
  if (node.nodeType !== ELEMENT_NODE) return null; // Kommentare, Verarbeitungsanweisungen …
  const tag = node.nodeName.toLowerCase();
  if (DROPPED.has(tag) || isHidden(node)) return null;
  const attrs: Record<string, string> = {};
  for (const name of KEPT_ATTRS) {
    const value = node.getAttribute?.(name);
    if (value !== null && value !== undefined && value !== '') attrs[name] = value;
  }
  return { t: 'el', tag, attrs, children: childrenOf(node) };
}

/** DOM → schlichter Baum (Kommentare, script, style, head weg; Tags klein; nur erlaubte Attribute). */
export function htmlTreeFromDom(root: DomLike): PasteHtmlNode {
  return convert(root) ?? { t: 'el', tag: 'body', attrs: {}, children: [] };
}

// ---------------------------------------------------------------- Text im Fluss

interface Marks {
  b: boolean;
  i: boolean;
}

/** Ein Stück im Puffer: Text mit Marken oder ein Zeilenumbruch `<br>`. */
type Piece = { text: string; b: boolean; i: boolean } | 'br';

/** Unsichtbare Zeichen, die beim Kopieren mitkommen (Nullbreite, weiches Trennzeichen, BOM). */
const INVISIBLE = /[​‌‍⁠﻿­]/g;
const SPACE = /[\s  -   　]+/g;

function sameMarks(a: Marks, b: Marks): boolean {
  return a.b === b.b && a.i === b.i;
}

function toInline(text: string, m: Marks): PasteInline {
  const out: PasteInline = { text };
  if (m.b) out.b = true;
  if (m.i) out.i = true;
  return out;
}

/**
 * Stücke → geglätteter Fluss: Leerraum zu einem Leerzeichen, keiner am Rand, Leerzeichen nicht am Rand einer Marke
 * (`<strong>Range: </strong>Self` → „Range:“ fett + „ Self“), Nachbarn gleicher Marken verschmolzen.
 */
function normalizeInlines(pieces: readonly Piece[]): PasteInline[] {
  const plain: { text: string; m: Marks }[] = [];
  for (const p of pieces) {
    const raw = p === 'br' ? ' ' : p.text;
    const m: Marks = p === 'br' ? { b: false, i: false } : { b: p.b, i: p.i };
    const text = raw.replace(INVISIBLE, '').replace(SPACE, ' ');
    if (!text) continue;
    if (m.b || m.i) {
      const lead = text.startsWith(' ');
      const trail = text.endsWith(' ');
      const core = text.trim();
      if (lead || !core) plain.push({ text: ' ', m: { b: false, i: false } });
      if (core) plain.push({ text: core, m });
      if (trail && core) plain.push({ text: ' ', m: { b: false, i: false } });
    } else {
      plain.push({ text, m });
    }
  }
  // Zusammenfügen mit geglättetem Leerraum.
  const merged: { text: string; m: Marks }[] = [];
  let endsSpace = true; // am Anfang: kein führendes Leerzeichen
  for (const p of plain) {
    let text = p.text;
    if (endsSpace) text = text.replace(/^ +/, '');
    if (!text) continue;
    const last = merged[merged.length - 1];
    if (last && sameMarks(last.m, p.m)) last.text += text;
    else merged.push({ text, m: p.m });
    endsSpace = text.endsWith(' ');
  }
  const last = merged[merged.length - 1];
  if (last) {
    last.text = last.text.replace(/ +$/, '');
    if (!last.text) merged.pop();
  }
  // Ein reines Leerzeichen zwischen zwei gleich markierten Stücken gehört zu ihnen.
  const out: { text: string; m: Marks }[] = [];
  for (let i = 0; i < merged.length; i++) {
    const p = merged[i];
    if (!p) continue;
    const prev = out[out.length - 1];
    const next = merged[i + 1];
    if (p.text === ' ' && !p.m.b && !p.m.i && prev && next && sameMarks(prev.m, next.m)) {
      prev.text += ' ' + next.text;
      i++;
      continue;
    }
    if (prev && sameMarks(prev.m, p.m)) prev.text += p.text;
    else out.push({ text: p.text, m: { ...p.m } });
  }
  return out.map((p) => toInline(p.text, p.m));
}

// ---------------------------------------------------------------- Baum → Bausteine

const HEADINGS: Record<string, HeadingLevel> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

/** Elemente, die einen Absatz beenden und eigenen Fluss haben (wie `div`). */
const BLOCKISH = new Set([
  'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'nav', 'blockquote', 'figure', 'figcaption',
  'address', 'dl', 'dt', 'dd', 'pre', 'form', 'fieldset', 'details', 'summary', 'center', 'body', 'html', 'li',
  'caption', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'legend', 'hgroup',
]);

function styleMarks(attrs: Record<string, string>, m: Marks): Marks {
  const style = (attrs.style ?? '').toLowerCase();
  if (!style) return m;
  let { b, i } = m;
  const weight = /font-weight\s*:\s*([a-z0-9]+)/.exec(style)?.[1];
  if (weight) {
    const n = Number(weight);
    if (weight === 'bold' || weight === 'bolder' || (Number.isFinite(n) && n >= 600)) b = true;
    else if (weight === 'normal' || weight === 'lighter' || (Number.isFinite(n) && n < 600)) b = false;
  }
  const fontStyle = /font-style\s*:\s*([a-z]+)/.exec(style)?.[1];
  if (fontStyle === 'italic' || fontStyle === 'oblique') i = true;
  else if (fontStyle === 'normal') i = false;
  return { b, i };
}

function marksFor(tag: string, attrs: Record<string, string>, m: Marks): Marks {
  let next = m;
  if (tag === 'strong' || tag === 'b') next = { ...next, b: true };
  if (tag === 'em' || tag === 'i' || tag === 'cite' || tag === 'dfn' || tag === 'var') next = { ...next, i: true };
  return styleMarks(attrs, next);
}

function treeText(node: PasteHtmlNode): string {
  if (node.t === 'text') return node.text;
  return node.children.map(treeText).join('');
}

/** Fußnoten-Verweis (`<sup><a>3</a></sup>`, `<sup>[2]</sup>`, `*`): kein Inhalt, fällt weg. */
function isFootnoteMark(node: PasteHtmlNode): boolean {
  if (node.t !== 'el' || node.tag !== 'sup') return false;
  const text = treeText(node).trim();
  const hasLink = node.children.some((c) => c.t === 'el' && c.tag === 'a');
  if (/^\[\d{1,3}\]$/.test(text) || /^[*†‡]+$/.test(text)) return true;
  return hasLink && /^\(?\d{1,3}\)?$/.test(text);
}

/** Alles im Teilbaum als ein Fluss (für Überschriften und Tabellenzellen); Blockgrenzen werden Leerzeichen. */
function collectInline(nodes: readonly PasteHtmlNode[], m: Marks, out: Piece[]): void {
  for (const node of nodes) {
    if (node.t === 'text') {
      out.push({ text: node.text, b: m.b, i: m.i });
      continue;
    }
    if (isFootnoteMark(node)) continue;
    if (node.tag === 'br') {
      out.push('br');
      continue;
    }
    const block = BLOCKISH.has(node.tag) || node.tag in HEADINGS || node.tag === 'ul' || node.tag === 'ol' || node.tag === 'table';
    if (block) out.push({ text: ' ', b: false, i: false });
    collectInline(node.children, marksFor(node.tag, node.attrs, m), out);
    if (block) out.push({ text: ' ', b: false, i: false });
  }
}

interface Flow {
  blocks: PasteBlock[];
  buf: Piece[];
}

/** Beginnt bei `k` ein fettes Etikett mit Doppelpunkt („**Range:**“ oder „**Range**: …“)? */
function boldLabelAt(buf: readonly Piece[], k: number): boolean {
  const p = buf[k];
  if (!p || p === 'br' || !p.b) return false;
  const t = p.text.replace(INVISIBLE, '').trim();
  if (/^[\p{L}][^:]{0,39}:$/u.test(t)) return true;
  const next = buf[k + 1];
  return /^[\p{L}][^:]{0,39}$/u.test(t) && next !== undefined && next !== 'br' && /^\s*:/.test(next.text);
}

/**
 * Puffer → Absätze; zwei oder mehr `<br>` (nur Leerraum dazwischen) trennen Absätze, ein einzelnes nur vor einem
 * fetten „Etikett:“.
 */
function flush(flow: Flow): void {
  const segments: Piece[][] = [[]];
  let brRun = 0;
  const buf = flow.buf;
  for (let k = 0; k < buf.length; k++) {
    const p = buf[k]!;
    if (p === 'br') {
      brRun++;
      if (brRun === 2) segments.push([]);
      else if (brRun === 1) segments[segments.length - 1]?.push('br');
      continue;
    }
    if (!p.text.replace(INVISIBLE, '').replace(SPACE, '')) {
      segments[segments.length - 1]?.push(p);
      continue;
    }
    // Ein einzelnes <br> vor einem fetten „Etikett:“ (Kopfzeilen eines Zaubers in einem Absatz) trennt auch.
    if (brRun === 1 && boldLabelAt(buf, k)) segments.push([]);
    brRun = 0;
    segments[segments.length - 1]?.push(p);
  }
  flow.buf = [];
  for (const seg of segments) {
    const c = normalizeInlines(seg);
    if (c.length) flow.blocks.push({ type: 'p', c });
  }
}

function inlinesOf(nodes: readonly PasteHtmlNode[], m: Marks): PasteInline[] {
  const pieces: Piece[] = [];
  collectInline(nodes, m, pieces);
  return normalizeInlines(pieces);
}

function plainOf(c: readonly PasteInline[]): string {
  return c.map((x) => x.text).join('');
}

function isBoldOnly(c: readonly PasteInline[]): boolean {
  return c.length > 0 && c.every((x) => x.b || !x.text.trim());
}

/** Beschriftung einer Tabelle: endet auf „Spells/Zauber/Table/Tabelle“ oder beginnt mit „Zauber des …“/„Tabelle: …“. */
const CAPTION_END = /(?:spells|zauber|table|tabelle)\s*[:.]?$|^(?:zauber\s+(?:des|der)\b|tabelle\b)/iu;

function listItems(node: Extract<PasteHtmlNode, { t: 'el' }>, m: Marks): PasteBlock[][] {
  const items: PasteBlock[][] = [];
  let loose: PasteHtmlNode[] = [];
  const pushLoose = (): void => {
    if (!loose.length) return;
    const flow: Flow = { blocks: [], buf: [] };
    walk(loose, m, flow);
    flush(flow);
    if (flow.blocks.length) items.push(flow.blocks);
    loose = [];
  };
  for (const child of node.children) {
    if (child.t === 'el' && child.tag === 'li') {
      pushLoose();
      const flow: Flow = { blocks: [], buf: [] };
      walk(child.children, marksFor('li', child.attrs, m), flow);
      flush(flow);
      if (flow.blocks.length) items.push(flow.blocks);
    } else if (child.t === 'el' && (child.tag === 'ul' || child.tag === 'ol')) {
      // Verschachtelte Liste ohne li drumherum: hängt am letzten Punkt.
      pushLoose();
      const nested = listItems(child, m);
      if (!nested.length) continue;
      const block: PasteBlock = { type: child.tag, items: nested };
      const last = items[items.length - 1];
      if (last) last.push(block);
      else items.push([block]);
    } else {
      loose.push(child);
    }
  }
  pushLoose();
  return items;
}

type El = Extract<PasteHtmlNode, { t: 'el' }>;

function rowsOf(node: El, inHead: boolean, out: { row: El; head: boolean }[]): void {
  for (const child of node.children) {
    if (child.t !== 'el') continue;
    if (child.tag === 'tr') out.push({ row: child, head: inHead });
    else if (child.tag === 'thead') rowsOf(child, true, out);
    else if (child.tag === 'tbody' || child.tag === 'tfoot') rowsOf(child, false, out);
  }
}

function span(attrs: Record<string, string>, name: 'colspan' | 'rowspan'): number {
  const n = Number.parseInt(attrs[name] ?? '1', 10);
  return Number.isFinite(n) && n > 1 ? Math.min(n, 50) : 1;
}

function mergeHeads(rows: readonly PasteInline[][][]): PasteInline[][] {
  if (rows.length === 1) return rows[0] ?? [];
  const width = Math.max(...rows.map((r) => r.length));
  return Array.from({ length: width }, (_x, j) => {
    const out: PasteInline[] = [];
    for (const r of rows) {
      const c = r[j] ?? [];
      if (!c.length) continue;
      if (out.length) out.push({ text: ' ' });
      out.push(...c.map((x) => ({ ...x })));
    }
    return normalizeInlines(out.map((x) => ({ text: x.text, b: x.b === true, i: x.i === true })));
  });
}

function tableBlock(node: El, m: Marks, flow: Flow): void {
  let caption: string | undefined;
  for (const child of node.children) {
    if (child.t === 'el' && child.tag === 'caption') {
      const text = plainOf(inlinesOf(child.children, m));
      if (text) caption = caption ? `${caption} ${text}` : text;
    }
  }
  const found: { row: El; head: boolean }[] = [];
  rowsOf(node, false, found);
  // Zellen samt colspan/rowspan in ein gleichmäßiges Raster.
  const grid: PasteInline[][][] = [];
  const allTh: boolean[] = [];
  const carry = new Map<number, number>(); // Spalte → noch offene rowspan-Zeilen
  found.forEach(({ row }, r) => {
    const cells: PasteInline[][] = [];
    let th = true;
    let any = false;
    let col = 0;
    const takeCarry = (): void => {
      while ((carry.get(col) ?? 0) > 0) {
        carry.set(col, (carry.get(col) ?? 1) - 1);
        cells.push([]);
        col++;
      }
    };
    for (const cell of row.children) {
      if (cell.t !== 'el' || (cell.tag !== 'td' && cell.tag !== 'th')) continue;
      takeCarry();
      any = true;
      if (cell.tag !== 'th') th = false;
      const content = inlinesOf(cell.children, marksFor(cell.tag, cell.attrs, m));
      const cs = span(cell.attrs, 'colspan');
      const rs = span(cell.attrs, 'rowspan');
      for (let k = 0; k < cs; k++) {
        cells.push(k === 0 ? content : []);
        if (rs > 1) carry.set(col, rs - 1);
        col++;
      }
    }
    takeCarry();
    grid[r] = cells;
    allTh[r] = any && th;
  });
  const keep = grid.map((cells, r) => ({ cells, head: (found[r]?.head ?? false) || (allTh[r] ?? false) }))
    .filter((x) => x.cells.some((c) => c.length > 0));
  if (!keep.length) {
    if (caption) flow.blocks.push({ type: 'p', c: [{ text: caption }] });
    return;
  }
  if (caption === undefined) {
    const prev = flow.blocks[flow.blocks.length - 1];
    if (prev && prev.type === 'p' && isBoldOnly(prev.c) && CAPTION_END.test(plainOf(prev.c)) && plainOf(prev.c).length <= 80) {
      caption = plainOf(prev.c).replace(/\s*[:.]$/, '');
      flow.blocks.pop();
    }
  }
  const width = Math.max(...keep.map((x) => x.cells.length));
  const pad = (cells: PasteInline[][]): PasteInline[][] => {
    const out = cells.slice();
    while (out.length < width) out.push([]);
    return out;
  };
  // Mehrere Kopfzeilen übereinander (D&D Beyond: „Spell Slots per Spell Level“ über „1 | 2 | 3“): zu einer
  // Kopfzeile zusammengelegt, Spalte für Spalte – kein Wort geht verloren.
  let heads = keep[0]?.head ? 1 : 0;
  while (heads > 0 && heads < keep.length - 1 && keep[heads]?.head) heads++;
  const head = heads ? mergeHeads(keep.slice(0, heads).map((x) => pad(x.cells))) : null;
  const rows = keep.slice(heads).map((x) => pad(x.cells));
  const block: PasteBlock = { type: 'table', head, rows };
  if (caption) block.caption = caption;
  flow.blocks.push(block);
}

/**
 * `hgroup` (Kopf einer Unterklasse bei D&D Beyond): Überschriften darin tragen `sub`, wenn die Gruppe die Klasse
 * `subitems-list-details-header` hat; ein kurzer Absatz nach der Überschrift ist die Quellenzeile (`source`) – nie
 * aber eine Art-Zeile („General Feat“, „Evocation Cantrip“, „Wondrous Item, Rare“), die erkennt die Art.
 */
function markGroup(blocks: readonly PasteBlock[], sub: boolean): void {
  let seen = false;
  for (const b of blocks) {
    if (b.type === 'h') {
      seen = true;
      if (sub) b.sub = true;
    } else if (b.type === 'p' && seen && sourceLike(plainOf(b.c)) && !isKindLine(plainOf(b.c))) b.source = true;
  }
}

function walk(nodes: readonly PasteHtmlNode[], m: Marks, flow: Flow): void {
  for (const node of nodes) {
    if (node.t === 'text') {
      flow.buf.push({ text: node.text, b: m.b, i: m.i });
      continue;
    }
    if (isFootnoteMark(node)) continue;
    const tag = node.tag;
    if (tag === 'br') {
      flow.buf.push('br');
      continue;
    }
    const level = HEADINGS[tag];
    if (level) {
      flush(flow);
      const c = inlinesOf(node.children, styleMarks(node.attrs, m));
      if (c.length) flow.blocks.push({ type: 'h', level, c });
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      flush(flow);
      const items = listItems(node, m);
      if (items.length) flow.blocks.push({ type: tag, items });
      continue;
    }
    if (tag === 'table') {
      flush(flow);
      tableBlock(node, m, flow);
      continue;
    }
    if (tag === 'hr') {
      flush(flow);
      continue;
    }
    if (tag === 'hgroup') {
      flush(flow);
      const start = flow.blocks.length;
      walk(node.children, marksFor(tag, node.attrs, m), flow);
      flush(flow);
      markGroup(flow.blocks.slice(start), (node.attrs.class ?? '').split(/\s+/).includes('subitems-list-details-header'));
      continue;
    }
    if (BLOCKISH.has(tag)) {
      flush(flow);
      walk(node.children, marksFor(tag, node.attrs, m), flow);
      flush(flow);
      continue;
    }
    walk(node.children, marksFor(tag, node.attrs, m), flow);
  }
}

/** Baum → Gliederung samt Hinweisen. Ohne erkennbaren Inhalt: leere Liste. */
export function htmlToBlocks(root: PasteHtmlNode): { blocks: PasteBlock[]; hints: PasteHint[] } {
  const flow: Flow = { blocks: [], buf: [] };
  walk([root], { b: false, i: false }, flow);
  flush(flow);
  return { blocks: flow.blocks, hints: [] };
}

/** Der ganze Text des Baums (für die Spracherkennung und die Längenprüfung). */
export function htmlPlainText(root: PasteHtmlNode): string {
  const parts: string[] = [];
  const visit = (n: PasteHtmlNode): void => {
    if (n.t === 'text') parts.push(n.text);
    else {
      if (n.tag === 'br' || BLOCKISH.has(n.tag) || n.tag in HEADINGS) parts.push('\n');
      n.children.forEach(visit);
    }
  };
  visit(root);
  return parts.join('').replace(INVISIBLE, '').replace(/[ \t ]+/g, ' ');
}

/** Steht aller Text des Baums in `<pre>` (außerhalb nur Leerraum)? Dann ist es Klartext in Spalten und Zeilen. */
export function htmlIsPreOnly(root: PasteHtmlNode): boolean {
  let inPre = false;
  let outside = false;
  const visit = (n: PasteHtmlNode, pre: boolean): void => {
    if (n.t === 'text') {
      if (n.text.replace(INVISIBLE, '').trim() === '') return;
      if (pre) inPre = true;
      else outside = true;
      return;
    }
    n.children.forEach((c) => visit(c, pre || n.tag === 'pre'));
  };
  visit(root, false);
  return inPre && !outside;
}

/** Text des Baums mit seinen Zeilen und Leerzeichen, wie er dasteht (für `<pre>`): `<br>` und Blöcke als Umbruch. */
export function htmlRawText(root: PasteHtmlNode): string {
  const parts: string[] = [];
  const visit = (n: PasteHtmlNode): void => {
    if (n.t === 'text') parts.push(n.text);
    else {
      const block = n.tag === 'br' || (n.tag !== 'pre' && (BLOCKISH.has(n.tag) || n.tag in HEADINGS));
      if (block) parts.push('\n');
      n.children.forEach(visit);
    }
  };
  visit(root);
  return parts.join('').replace(INVISIBLE, '');
}

// ---------------------------------------------------------------- Ganze gespeicherte Seite (Großimport)

/** Fallen auf einer ganzen gespeicherten Seite samt Inhalt weg (Menüs, Randspalten, Formulare). */
const PAGE_NOISE_TAGS = new Set(['nav', 'aside', 'footer', 'form', 'dialog']);
const PAGE_NOISE_ROLES = new Set(['navigation', 'banner', 'contentinfo', 'complementary', 'search', 'dialog', 'menu', 'menubar', 'toolbar']);
/** Wörter in Klassennamen, die auf Seitenrahmen deuten („site-nav“, „cookie_banner“, „share-buttons“). */
const PAGE_NOISE_WORDS = new Set([
  'nav', 'navbar', 'navigation', 'menu', 'menus', 'footer', 'breadcrumb', 'breadcrumbs', 'sidebar', 'cookie', 'cookies',
  'share', 'social', 'ad', 'ads', 'advert', 'advertisement', 'comment', 'comments', 'newsletter', 'popup', 'modal',
  'pager', 'pagination', 'prev', 'previous',
]);
/**
 * Im Inhalt selbst (in `<main>` bzw. in eingefügtem Text) sind Randkästen Regeltext (D&D Beyond: `<aside
 * class="…-sidebar">`): dort fallen nur Menüs, Brotkrumen, Blättern und Fußzeilen weg.
 */
const CONTENT_KEEP_TAGS = new Set(['aside']);
const CONTENT_KEEP_ROLES = new Set(['complementary']);
const CONTENT_KEEP_WORDS = new Set(['sidebar', 'comment', 'comments']);
/** Tags, deren Text als Inhalt zählt (für die dichteste Stelle). */
const CONTENT_TAGS = new Set(['p', 'li', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'dd', 'pre']);

/** „Inhalt“: in `<main>` bzw. Zwischenablage (Randkästen bleiben); „Seite“: der Rahmen einer ganzen Webseite. */
type NoiseScope = 'page' | 'content';

function isPageNoise(node: Extract<PasteHtmlNode, { t: 'el' }>, scope: NoiseScope): boolean {
  if (PAGE_NOISE_TAGS.has(node.tag) && !(scope === 'content' && CONTENT_KEEP_TAGS.has(node.tag))) return true;
  const role = (node.attrs.role ?? '').toLowerCase();
  if (PAGE_NOISE_ROLES.has(role) && !(scope === 'content' && CONTENT_KEEP_ROLES.has(role))) return true;
  // Überschriften und ihre Gruppen nie nach Klassen (D&D Beyond: „subitems-list-details-header“).
  if (node.tag in HEADINGS || node.tag === 'hgroup' || node.tag === 'table' || CONTENT_TAGS.has(node.tag)) return false;
  if (isPrevNext(node)) return true;
  return (node.attrs.class ?? '').split(/\s+/).some((cls) => cls !== '' && cls.toLowerCase().split(/[-_]+/).some((w) => PAGE_NOISE_WORDS.has(w) && !(scope === 'content' && CONTENT_KEEP_WORDS.has(w))));
}

const PREV_NEXT = /^(?:[«‹←<]\s*)?(?:previous|prev|next|zurück|weiter|vorherige[rs]?|nächste[rs]?)\b/iu;

/** Nur Verweise, deren Text mit „Previous“/„Next“ („Zurück“/„Weiter“) beginnt – die Blätterleiste unter einem Kapitel. */
function isPrevNext(node: Extract<PasteHtmlNode, { t: 'el' }>): boolean {
  const links: string[] = [];
  let loose = false;
  const visit = (n: PasteHtmlNode, inLink: boolean): void => {
    if (loose) return;
    if (n.t === 'text') {
      if (!inLink && n.text.replace(/[\s|·•»«›‹→←]+/gu, '') !== '') loose = true;
      return;
    }
    if (n.tag === 'a' && !inLink) {
      links.push(htmlPlainText(n).trim());
      n.children.forEach((c) => visit(c, true));
      return;
    }
    n.children.forEach((c) => visit(c, inLink));
  };
  visit(node, false);
  if (loose || !links.length || links.length > 4) return false;
  return links.every((t) => t.length <= 120) && links.some((t) => PREV_NEXT.test(t));
}

const hasHeading = (n: PasteHtmlNode): boolean => n.t === 'el' && (n.tag === 'h1' || n.tag === 'h2' || n.tag === 'h3' || n.children.some(hasHeading));

function stripNoise(node: PasteHtmlNode, scope: NoiseScope): PasteHtmlNode | null {
  if (node.t === 'text') return node;
  if (isPageNoise(node, scope)) return null;
  // Kopf der Seite ohne eigene Überschrift (Logo, Anmelden …) fällt weg; ein Kopf mit dem Titel bleibt.
  if (node.tag === 'header' && !hasHeading(node)) return null;
  const children = node.children.map((c) => stripNoise(c, scope)).filter((c): c is PasteHtmlNode => c !== null);
  return { ...node, children };
}

/** Länge des Inhaltstexts (Text in Absätzen, Punkten, Zellen, Überschriften). */
function contentLength(node: PasteHtmlNode, inside = false): number {
  if (node.t === 'text') return inside ? node.text.replace(/\s+/g, '').length : 0;
  const here = inside || CONTENT_TAGS.has(node.tag);
  let sum = 0;
  for (const c of node.children) sum += contentLength(c, here);
  return sum;
}

function findMain(node: PasteHtmlNode): PasteHtmlNode | null {
  if (node.t === 'text') return null;
  if (node.tag === 'main' || (node.attrs.role ?? '').toLowerCase() === 'main') return node;
  for (const c of node.children) {
    const hit = findMain(c);
    if (hit) return hit;
  }
  return null;
}

const EMPTY_BODY: PasteHtmlNode = { t: 'el', tag: 'body', attrs: {}, children: [] };

/**
 * Ganze gespeicherte Webseite (Strg+S) → nur der Inhalt: `<main>` bzw. `role="main"`, sonst die tiefste Stelle, die
 * noch fast allen Inhaltstext hält (≥ 80 %), z. B. das eine `<article>`. Menüs, Randspalten, Fußzeilen, Formulare,
 * Rollen wie `navigation`, die Blätterleiste („Previous“/„Next“) und Rahmen-Klassen („site-nav“, „cookie-banner“)
 * fallen weg; Randkästen in `<main>` bleiben (Regeltext). Rein.
 */
export function htmlMainContent(root: PasteHtmlNode): PasteHtmlNode {
  const main = findMain(root);
  if (main) return stripNoise(main, 'content') ?? EMPTY_BODY;
  const cleaned = stripNoise(root, 'page') ?? EMPTY_BODY;
  let cur = cleaned;
  for (;;) {
    if (cur.t === 'text') return cur;
    const total = contentLength(cur);
    if (total === 0) return cur;
    const next = cur.children.find((c) => contentLength(c, cur.t === 'el' && CONTENT_TAGS.has(cur.tag)) >= total * 0.8);
    if (!next || next.t === 'text' || CONTENT_TAGS.has(next.tag)) return cur;
    cur = next;
  }
}

/**
 * Eingefügtes HTML (Zwischenablage). Mit Strg+A markiert, steht die ganze Seite darin – dann gilt wie beim Großimport
 * nur `<main>` bzw. `role="main"`. Sonst (echte Teilauswahl) wird nicht abgestiegen: es fallen nur Kopfmenü,
 * Brotkrumen, Blätterleiste und Fußzeile weg, Randkästen bleiben. Rein.
 */
export function htmlClipContent(root: PasteHtmlNode): PasteHtmlNode {
  const main = findMain(root);
  return stripNoise(main ?? root, 'content') ?? EMPTY_BODY;
}

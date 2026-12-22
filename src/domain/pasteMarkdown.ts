/**
 * Einfüge-Import, Markdown-Weg (Großimport). Vertrag: docs/einfuege-import.md § 13.
 *
 * `markdownToBlocks(md)`: Markdown-Datei (Obsidian-Ordner, eigene Notizen) → Gliederung wie beim HTML-Weg.
 * Überschriften `#`…`######`, Absätze, fett/kursiv (`**`, `__`, `*`, `_`, `***`), Listen (auch verschachtelt),
 * Pipe-Tabellen mit Kopfzeile, Zitate und Obsidian-Kästen (`> [!note] Titel`) werden zu Absätzen, `[[Seite|Text]]`
 * und `[Text](Adresse)` zu ihrem Text, Bilder und eingebettete Seiten fallen weg, Codeblöcke bleiben als Text (mit
 * Hinweis). Vorspann (YAML zwischen `---`): nur `aliases`/`alias` und `tags` werden gelesen. Rein, deterministisch,
 * kein Text geht verloren (außer Markdown-Zeichen, Bildern und Kommentaren `%%…%%`/`<!-- … -->`, die als private
 * Notizen nie sichtbar werden dürfen – dafür ein Hinweis).
 */
import type { HeadingLevel, PasteBlock, PasteHint, PasteInline } from './pasteTypes';

export interface MarkdownMeta {
  /** Zweitnamen aus dem Vorspann (`aliases: [A, B]` oder als Liste). */
  aliases: string[];
  tags: string[];
}

export interface MarkdownResult {
  blocks: PasteBlock[];
  hints: PasteHint[];
  meta: MarkdownMeta;
}

// ---------------------------------------------------------------- Vorspann

function yamlScalar(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1).trim();
  return t;
}

export function yamlList(value: string, following: readonly string[]): string[] {
  const v = value.trim();
  if (v.startsWith('[') && v.endsWith(']')) return v.slice(1, -1).split(',').map(yamlScalar).filter((x) => x !== '');
  if (v !== '') return [yamlScalar(v)].filter((x) => x !== '');
  const out: string[] = [];
  for (const line of following) {
    const m = /^\s*-\s+(.*)$/.exec(line);
    if (!m) break;
    const item = yamlScalar(m[1] ?? '');
    if (item) out.push(item);
  }
  return out;
}

/** Vorspann abtrennen: Meta (nur Zweitnamen und Schlagwörter) und der Rest der Datei. */
export function frontMatter(lines: string[]): { meta: MarkdownMeta; body: string[] } {
  const meta: MarkdownMeta = { aliases: [], tags: [] };
  if ((lines[0] ?? '').trim() !== '---') return { meta, body: lines };
  const end = lines.findIndex((l, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(l));
  if (end < 0) return { meta, body: lines };
  const head = lines.slice(1, end);
  head.forEach((line, i) => {
    const m = /^(aliases|alias|tags)\s*:(.*)$/i.exec(line);
    if (!m) return;
    const list = yamlList(m[2] ?? '', head.slice(i + 1));
    if ((m[1] ?? '').toLowerCase() === 'tags') meta.tags.push(...list.map((t) => t.replace(/^#/, '')));
    else meta.aliases.push(...list);
  });
  return { meta, body: lines.slice(end + 1) };
}

// ---------------------------------------------------------------- Text im Fluss

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** Links, Bilder, Code und einfache HTML-Zeichen auflösen – vor den Marken. */
function flatten(s: string): string {
  return s
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]#]*)(?:#[^\]]*)?\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<\/?(?:span|div|sup|sub|u|small|font|a)(?:\s[^>]*)?>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Hat `s` ab `from` noch eine passende schließende Marke? */
function closes(s: string, marker: string, from: number): boolean {
  let at = s.indexOf(marker, from);
  while (at >= 0) {
    if (marker !== '_' || !isWordChar(s[at + 1])) return true;
    at = s.indexOf(marker, at + 1);
  }
  return false;
}

/** Eine Zeile Markdown → Stücke mit Marken (Nachbarn gleicher Marken verschmolzen, Leerraum geglättet). */
export function markdownInline(raw: string): PasteInline[] {
  const s = flatten(raw);
  const out: PasteInline[] = [];
  let b = false;
  let i = false;
  let buf = '';
  const flush = () => {
    if (buf === '') return;
    const piece: PasteInline = { text: buf };
    if (b) piece.b = true;
    if (i) piece.i = true;
    const last = out[out.length - 1];
    if (last && Boolean(last.b) === b && Boolean(last.i) === i) last.text += buf;
    else out.push(piece);
    buf = '';
  };
  for (let k = 0; k < s.length; ) {
    const c = s[k]!;
    if (c === '\\' && k + 1 < s.length && /[*_\\[\]#|`]/.test(s[k + 1]!)) {
      buf += s[k + 1];
      k += 2;
      continue;
    }
    if (c === '*' || c === '_') {
      const run = s.startsWith(c.repeat(3), k) ? 3 : s.startsWith(c.repeat(2), k) ? 2 : 1;
      const marker = c.repeat(run);
      // Unterstrich mitten im Wort ist keine Marke (snake_case).
      const inWord = c === '_' && isWordChar(s[k - 1]) && isWordChar(s[k + run]);
      const opening = run === 3 ? !b && !i : run === 2 ? !b : !i;
      if (!inWord && (!opening || closes(s, marker, k + run))) {
        flush();
        if (run === 3) {
          b = !b;
          i = !i;
        } else if (run === 2) b = !b;
        else i = !i;
        k += run;
        continue;
      }
    }
    buf += c;
    k += 1;
  }
  flush();
  // Leerraum glätten; Leerzeichen an Rändern einer Marke nach außen.
  const cleaned: PasteInline[] = [];
  for (const x of out) {
    const text = x.text.replace(/\s+/g, ' ');
    if (text === '') continue;
    cleaned.push({ ...x, text });
  }
  if (cleaned[0]) cleaned[0].text = cleaned[0].text.replace(/^ /, '');
  const last = cleaned[cleaned.length - 1];
  if (last) last.text = last.text.replace(/ $/, '');
  return cleaned.filter((x) => x.text !== '');
}

// ---------------------------------------------------------------- Blöcke

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE_LINE = /^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$|^\s*(?:_\s*){3,}$/;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const FENCE = /^\s*(```+|~~~+)\s*([\w-]*)/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const HARD_BREAK = /(?: {2,}|\\|<br\s*\/?>)\s*$/i;

const isTableLine = (l: string): boolean => l.includes('|') && l.trim() !== '';

function tableCells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  // Geschützte Striche (\|) und Striche in [[Link|Text]] gehören zur Zelle.
  const cells: string[] = [];
  let cur = '';
  let depth = 0;
  for (let k = 0; k < t.length; k++) {
    const c = t[k]!;
    if (c === '\\' && t[k + 1] === '|') {
      cur += '|';
      k++;
      continue;
    }
    if (t.startsWith('[[', k)) depth++;
    if (t.startsWith(']]', k) && depth > 0) depth--;
    if (c === '|' && depth === 0) {
      cells.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  cells.push(cur);
  return cells.map((x) => x.trim());
}

/** Einzug in Leerzeichen (Tab = 4). */
const indentOf = (l: string): number => (/^[ \t]*/.exec(l)?.[0] ?? '').replace(/\t/g, '    ').length;

/** `<br>` mitten in einer Zeile trennt Absätze (wie beim HTML-Weg). */
function splitBreaks(line: string): string[] {
  return line.split(/<br\s*\/?>/i).map((x) => x.trim()).filter((x) => x !== '');
}

/** Beginnt die Zeile mit einer Marke (fettes Etikett „**Range:** …“, kursiver Kopf)? Dann eigener Absatz. */
const startsMarked = (l: string): boolean => /^\s*(?:\*|_)/.test(l);

function parseLines(lines: readonly string[], hints: PasteHint[]): PasteBlock[] {
  const blocks: PasteBlock[] = [];
  const para = (text: string) => {
    for (const piece of splitBreaks(text)) {
      const c = markdownInline(piece);
      if (c.length) blocks.push({ type: 'p', c });
    }
  };
  let k = 0;
  while (k < lines.length) {
    const line = lines[k]!;
    const trimmed = line.trim();
    if (trimmed === '' || RULE_LINE.test(line) || /^<!--.*-->$/.test(trimmed) || /^\^[\w-]+$/.test(trimmed)) {
      k++;
      continue;
    }
    // Codeblock: Inhalt bleibt als Text, Zeile für Zeile.
    const fence = FENCE.exec(line);
    if (fence) {
      const close = fence[1]!;
      const lang = (fence[2] ?? '').toLowerCase();
      const body: string[] = [];
      k++;
      while (k < lines.length && !lines[k]!.trim().startsWith(close.slice(0, 3))) body.push(lines[k++]!);
      k++;
      const texts = body.map((l) => l.trim()).filter((l) => l !== '');
      for (const t of texts) blocks.push({ type: 'p', c: [{ text: t }] });
      if (texts.length) {
        const at = texts[0]!.slice(0, 60);
        hints.push({ code: 'table-unsure', text: `Codeblock${lang ? ` „${lang}“` : ''} als schlichter Text übernommen – bitte prüfen.`, at });
      }
      continue;
    }
    const h = HEADING.exec(line);
    if (h && indentOf(line) < 4) {
      const c = markdownInline(h[2] ?? '');
      if (c.length) blocks.push({ type: 'h', level: Math.min(6, h[1]!.length) as HeadingLevel, c });
      k++;
      continue;
    }
    // Setext-Überschrift („Titel“ und darunter „===“ / „---“).
    const next = lines[k + 1];
    if (next !== undefined && /^\s*=+\s*$/.test(next) && trimmed !== '') {
      const c = markdownInline(trimmed);
      if (c.length) blocks.push({ type: 'h', level: 1, c });
      k += 2;
      continue;
    }
    // Pipe-Tabelle mit Kopfzeile.
    if (isTableLine(line) && next !== undefined && TABLE_SEP.test(next) && next.includes('-')) {
      const head = tableCells(line);
      const rowsRaw: string[][] = [];
      k += 2;
      while (k < lines.length && isTableLine(lines[k]!) && !TABLE_SEP.test(lines[k]!)) rowsRaw.push(tableCells(lines[k++]!));
      const width = Math.max(head.length, ...rowsRaw.map((r) => r.length));
      const pad = (r: string[]): PasteInline[][] => Array.from({ length: width }, (_, i) => markdownInline(r[i] ?? ''));
      const headCells = pad(head);
      blocks.push({ type: 'table', head: headCells.some((c) => c.length) ? headCells : null, rows: rowsRaw.map(pad) });
      continue;
    }
    // Zitat / Obsidian-Kasten: Inhalt wie eigener Text gelesen.
    if (/^\s*>/.test(line)) {
      const inner: string[] = [];
      while (k < lines.length && /^\s*>/.test(lines[k]!)) inner.push(lines[k++]!.replace(/^\s*>\s?/, ''));
      const first = inner[0] ?? '';
      const callout = /^\[!([\w-]+)\][+-]?\s*(.*)$/.exec(first.trim());
      if (callout) {
        const title = callout[2] ?? '';
        inner[0] = title.trim() === '' ? '' : `**${title.trim()}**`;
      }
      blocks.push(...parseLines(inner, hints));
      continue;
    }
    // Liste (auch verschachtelt).
    if (LIST_ITEM.test(line)) {
      const end = listEnd(lines, k);
      const list = parseList(lines.slice(k, end), hints);
      if (list) blocks.push(list);
      k = end;
      continue;
    }
    // Absatz: Folgezeilen gehören dazu, solange die Zeile nicht abgeschlossen wirkt.
    let text = line.trim();
    let hard = HARD_BREAK.test(line);
    k++;
    while (k < lines.length) {
      const l = lines[k]!;
      const t = l.trim();
      if (t === '' || HEADING.test(l) || FENCE.test(l) || /^\s*>/.test(l) || LIST_ITEM.test(l) || RULE_LINE.test(l)) break;
      if (isTableLine(l) && TABLE_SEP.test(lines[k + 1] ?? '')) break;
      if (hard || startsMarked(l) || /^(?:\*{1,3}|_{1,2}).+(?:\*{1,3}|_{1,2})$/.test(text) || /[.!?:;)"”]$/.test(text) || /^\s*=+\s*$/.test(lines[k + 1] ?? '')) break;
      text = `${text.replace(HARD_BREAK, '')} ${t}`;
      hard = HARD_BREAK.test(l);
      k++;
    }
    para(text.replace(HARD_BREAK, ''));
  }
  return blocks;
}

/** Ende einer Liste: bis zur ersten Zeile, die weder Punkt noch eingerückte Fortsetzung ist (Leerzeile erlaubt). */
function listEnd(lines: readonly string[], start: number): number {
  const base = indentOf(lines[start]!);
  let k = start + 1;
  while (k < lines.length) {
    const l = lines[k]!;
    if (l.trim() === '') {
      const n = lines[k + 1];
      if (n !== undefined && (LIST_ITEM.test(n) || (n.trim() !== '' && indentOf(n) > base))) {
        k++;
        continue;
      }
      break;
    }
    if (LIST_ITEM.test(l) && indentOf(l) >= base) {
      k++;
      continue;
    }
    if (indentOf(l) > base && !HEADING.test(l.trim())) {
      k++;
      continue;
    }
    break;
  }
  return k;
}

function parseList(lines: readonly string[], hints: PasteHint[]): PasteBlock | null {
  const first = lines[0];
  if (first === undefined) return null;
  const base = indentOf(first);
  const ordered = /^\s*\d/.test(first);
  const items: PasteBlock[][] = [];
  let cur: string[] | null = null;
  const done = (raw: string[] | null) => {
    if (!raw) return;
    const [head = '', ...rest] = raw;
    const blocks: PasteBlock[] = [];
    const c = markdownInline(head);
    if (c.length) blocks.push({ type: 'p', c });
    // Eingerücktes (Unterliste, Fortsetzung) als eigener Text gelesen.
    const minIndent = Math.min(...rest.filter((l) => l.trim() !== '').map(indentOf));
    const inner = rest.map((l) => l.slice(Number.isFinite(minIndent) ? Math.min(minIndent, indentOf(l)) : 0));
    blocks.push(...parseLines(inner, hints));
    if (blocks.length) items.push(blocks);
  };
  for (const l of lines) {
    const m = LIST_ITEM.exec(l);
    if (m && indentOf(l) <= base + 1) {
      done(cur);
      cur = [m[2] ?? ''];
    } else if (cur) {
      // Fortsetzungszeile auf gleicher Ebene ohne Einzug gehört zum Punkt.
      if (indentOf(l) <= base + 1 && l.trim() !== '' && cur.length === 1) cur[0] = `${cur[0]} ${l.trim()}`;
      else cur.push(l);
    }
  }
  done(cur);
  return items.length ? { type: ordered ? 'ol' : 'ul', items } : null;
}

/** Markdown → Gliederung, Hinweise und Vorspann. */
export function markdownToBlocks(md: string): MarkdownResult {
  const lines = md.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const { meta, body } = frontMatter(lines);
  const hints: PasteHint[] = [];
  const clean = stripComments(body);
  if (clean.count) hints.push({ code: 'comment-dropped', text: `${clean.count === 1 ? 'Ein Kommentar' : `${clean.count} Kommentare`} (%%…%% bzw. <!-- … -->) nicht übernommen – in Obsidian verborgen, oft private Notizen; sie bleiben in der Datei.` });
  const blocks = parseLines(clean.lines, hints);
  return { blocks, hints, meta };
}

/**
 * Kommentare entfernen: Obsidian `%%…%%` und HTML `<!-- … -->`, in einer Zeile oder über mehrere. In Obsidian sind sie
 * in der Leseansicht verborgen und oft private Notizen des Spielleiters – sie dürfen nie als sichtbarer Text auf einer
 * Regelseite landen (die Spieler sehen das freigegebene Regelwerk). Ein nicht geschlossener Kommentar reicht wie in
 * Obsidian bis zum Ende der Datei. Codeblöcke bleiben unberührt. Zeilen, die nur aus einem Kommentar bestanden, fallen weg.
 */
export function stripComments(lines: readonly string[]): { lines: string[]; count: number } {
  const out: string[] = [];
  let count = 0;
  let open: '%%' | '-->' | null = null;
  let fence: string | null = null;
  for (const line of lines) {
    if (open === null) {
      const f = FENCE.exec(line);
      if (fence !== null) {
        if (line.trim().startsWith(fence.slice(0, 3))) fence = null;
        out.push(line);
        continue;
      }
      if (f) {
        fence = f[1]!;
        out.push(line);
        continue;
      }
    }
    let rest = line;
    let kept = '';
    let touched = false;
    while (rest !== '') {
      if (open !== null) {
        const end = rest.indexOf(open);
        touched = true;
        if (end < 0) {
          rest = '';
          break;
        }
        rest = rest.slice(end + open.length);
        open = null;
        continue;
      }
      const a = rest.indexOf('%%');
      const b = rest.indexOf('<!--');
      if (a < 0 && b < 0) {
        kept += rest;
        break;
      }
      const html = b >= 0 && (a < 0 || b < a);
      const at = html ? b : a;
      kept += rest.slice(0, at);
      rest = rest.slice(at + (html ? 4 : 2));
      open = html ? '-->' : '%%';
      count++;
      touched = true;
    }
    if (!touched) out.push(line);
    else if (kept.trim() !== '') out.push(kept.replace(/[ \t]+$/, ''));
    else out.push('');
  }
  return { lines: out, count };
}

/** Reiner Text ohne Markdown (für die Sprache). */
export function markdownPlainText(blocks: readonly PasteBlock[]): string {
  const out: string[] = [];
  const walk = (b: PasteBlock) => {
    if (b.type === 'h' || b.type === 'p') out.push(b.c.map((x) => x.text).join(''));
    else if (b.type === 'table') for (const r of [...(b.head ? [b.head] : []), ...b.rows]) out.push(r.map((c) => c.map((x) => x.text).join('')).join(' '));
    else for (const item of b.items) item.forEach(walk);
  };
  blocks.forEach(walk);
  return out.join('\n');
}

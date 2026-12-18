/**
 * Einfüge-Import, Großimport aus Dateien. Vertrag: docs/einfuege-import.md § 13.
 *
 * Viele Dateien in einem Rutsch: gespeicherte Webseiten (Strg+S, `.html`), Markdown (`.md`, z. B. ein Obsidian-Ordner)
 * und Klartext (`.txt`, aus einem PDF kopiert). Jede Datei läuft durch dieselbe Kette wie das Einfügen
 * (pasteParse / pasteParseMarkdown → pasteEntries); danach entriesToPages → planPasteImport wie gewohnt.
 * Hier nur: Format nach Endung, Inhalt einer ganzen Seite, Titel aus dem Dateinamen, eindeutige Schlüssel je Datei,
 * Vorbelegung (lose Seiten und Doppel im selben Rutsch abgewählt – nur vorbelegt, jederzeit wieder anwählbar) und die
 * Sammelzählung für die Vorschau. Rein und deterministisch; vorhandene Seiten werden nur gelesen.
 */
import { htmlMainContent, htmlPlainText } from './pasteHtml';
import { pasteEntries } from './pasteEntries';
import { pasteParse, pasteParseMarkdown } from './pasteParse';
import type { PasteBlock, PasteChoice, PasteDoc, PasteDraftSet, PasteEntry, PasteHintCode, PasteHtmlNode, PasteKind } from './pasteTypes';
import { PASTE_KINDS } from './pasteTypes';
import { duplicateFor } from './pastePages';
import { pasteTwins, willCreate } from './pasteView';
import type { Page } from './types';

export type BulkFormat = 'html' | 'markdown' | 'text';

/** Eine gelesene Datei. `html`: schon als schlichter Baum (UI: DOMParser), sonst null. */
export interface BulkFile {
  /** Dateiname mit Endung (für Anzeige und Titel, ggf. mit Unterordner „Zauber/Feuerball.md“). */
  name: string;
  format: BulkFormat;
  html: PasteHtmlNode | null;
  text: string;
}

/** Endungen, die der Großimport liest. */
export const BULK_EXTENSIONS: Record<string, BulkFormat> = {
  html: 'html', htm: 'html', xhtml: 'html', md: 'markdown', markdown: 'markdown', txt: 'text', text: 'text',
};

/** Format nach Endung; null = wird nicht gelesen (Bilder, PDF, Begleitdateien). */
export function bulkFormatOf(name: string): BulkFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return BULK_EXTENSIONS[ext] ?? null;
}

/**
 * Wird diese Datei eines Ordners gelesen? Nein bei Obsidian-Einstellungen und Papierkorb (`.obsidian`, `.trash`),
 * versteckten Ordnern, Begleitordnern einer gespeicherten Seite (`Name_files`, deutsch `Name-Dateien`), `node_modules`
 * und fremden Endungen.
 */
export function bulkWanted(path: string): boolean {
  const parts = path.replace(/\\/g, '/').split('/').filter((p) => p !== '');
  const dirs = parts.slice(0, -1);
  const file = parts[parts.length - 1] ?? '';
  // Wie dir_skipped auf der Rust-Seite (src-tauri/src/textfiles.rs).
  if (dirs.some((d) => d.startsWith('.') || /(?:_files|-dateien)$/i.test(d) || d.toLowerCase() === 'node_modules')) return false;
  if (file.startsWith('.')) return false;
  return bulkFormatOf(file) !== null;
}

/** Titel aus dem Dateinamen: ohne Ordner und Endung, ohne angehängten Seitennamen („Feuerball - Meine Seite“ bleibt). */
export function titleFromFileName(name: string): string {
  const file = name.replace(/\\/g, '/').split('/').pop() ?? name;
  return file.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Gliederung einer Datei. Ganze Webseite: nur ihr Inhalt (htmlMainContent). Ohne Überschrift vorn: Dateiname als Titel. */
export function bulkFileDoc(file: BulkFile): { doc: PasteDoc; aliases: string[] } {
  let doc: PasteDoc;
  let aliases: string[] = [];
  if (file.format === 'markdown') {
    const r = pasteParseMarkdown(file.text);
    doc = r.doc;
    aliases = r.meta.aliases;
  } else if (file.format === 'html' && file.html) {
    const main = htmlMainContent(file.html);
    doc = pasteParse(main, htmlPlainText(main));
  } else doc = pasteParse(null, file.text);
  const first = doc.blocks[0];
  const title = titleFromFileName(file.name);
  if (first && first.type !== 'h' && title !== '') {
    const head: PasteBlock = { type: 'h', level: 1, c: [{ text: title }] };
    doc = { ...doc, blocks: [head, ...doc.blocks] };
  }
  return { doc, aliases };
}

export interface BulkResult {
  /** Alle Einträge aller Dateien, in Reihenfolge der Dateien; Schlüssel `f<Datei>e<Eintrag>`. */
  entries: PasteEntry[];
  /** Herkunft je Eintrag (Dateiname). */
  fileOf: Record<string, string>;
  /** Je Datei: Name und Zahl der Einträge (0 = darin nichts gefunden). */
  files: { name: string; entries: number }[];
}

/**
 * Alle Dateien → Einträge. Zweitnamen aus dem Vorspann einer Markdown-Datei gehören zum ersten Eintrag (dem Titel der
 * Notiz). Nichts wird zusammengeführt oder weggelassen – Doppel erkennt erst die Vorbelegung.
 */
export function bulkEntries(files: readonly BulkFile[]): BulkResult {
  const entries: PasteEntry[] = [];
  const fileOf: Record<string, string> = {};
  const counts: BulkResult['files'] = [];
  files.forEach((file, i) => {
    const { doc, aliases } = bulkFileDoc(file);
    const list = pasteEntries(doc);
    list.forEach((e, j) => {
      const key = `f${i}${e.key}`;
      const own = j === 0 && aliases.length ? { aliases: [...aliases] } : {};
      entries.push({ ...e, ...own, key });
      fileOf[key] = file.name;
    });
    counts.push({ name: file.name, entries: list.length });
  });
  return { entries, fileOf, files: counts };
}

/**
 * Vorbelegung der Wahlen für einen Großimport: Seiten ohne Regelbezug (Art „Seite“, keine Unterklassen-Liste – z. B.
 * Sitzungsnotizen eines Obsidian-Ordners oder Menütext) und der zweite gleichnamige Eintrag im selben Bereich sind
 * abgewählt. Nur vorbelegt: jedes Häkchen bleibt umschaltbar.
 */
export function bulkDefaultChoices(entries: readonly PasteEntry[], sets: readonly PasteDraftSet[], pages: readonly Page[]): Record<string, PasteChoice> {
  const out: Record<string, PasteChoice> = {};
  for (const e of entries) if (e.kind === 'page' && !e.listParent) out[e.key] = { include: false };
  const twins = pasteTwins(sets, out, pages);
  for (const key of Object.keys(twins)) out[key] = { ...out[key], include: false };
  return out;
}

/** Hinweise, nach denen ein Eintrag „bitte prüfen“ heißt. */
export const REVIEW_CODES: ReadonlySet<PasteHintCode> = new Set<PasteHintCode>([
  'kind-unsure', 'field-unsure', 'uses-unsure', 'activation-unsure', 'heal-unsure', 'parent-missing', 'table-unsure', 'heading-unsure',
]);

export interface BulkSummary {
  /** Wird angelegt (oberste Seiten). */
  create: number;
  /** Gibt es schon in der Kampagne (übersprungen). */
  duplicates: number;
  /** Abgewählt (Häkchen weg, auch vorbelegt). */
  off: number;
  /** Wird angelegt, hat aber einen unsicheren Hinweis – zuerst zeigen. In Reihenfolge der Einträge. */
  review: string[];
  /** Übrige Einträge je Art (Reihenfolge der Einträge), ohne die aus `review`. */
  byKind: Record<PasteKind, string[]>;
}

/** Sammelzählung und Gruppen für die Vorschau eines Großimports. Rein. */
export function bulkSummary(sets: readonly PasteDraftSet[], choices: Readonly<Record<string, PasteChoice>>, pages: readonly Page[]): BulkSummary {
  const byKind = Object.fromEntries(PASTE_KINDS.map((k) => [k, [] as string[]])) as Record<PasteKind, string[]>;
  const out: BulkSummary = { create: 0, duplicates: 0, off: 0, review: [], byKind };
  for (const set of sets) {
    const choice = choices[set.entryKey];
    const on = willCreate(set, choice, pages);
    if (choice?.include === false) out.off++;
    else if (!on && duplicateFor(set, choice, pages)) out.duplicates++;
    if (on) out.create++;
    if (on && set.hints.some((h) => REVIEW_CODES.has(h.code))) out.review.push(set.entryKey);
    else byKind[set.kind].push(set.entryKey);
  }
  return out;
}

const n = (x: number) => x.toLocaleString('de-DE');

/** Kopfzeile: „412 werden angelegt · 37 gibt es schon (übersprungen) · 18 bitte prüfen · 5 abgewählt“. */
export function bulkSummaryText(s: BulkSummary): string {
  const parts = [`${n(s.create)} ${s.create === 1 ? 'wird' : 'werden'} angelegt`];
  if (s.duplicates) parts.push(`${n(s.duplicates)} gibt es schon (übersprungen)`);
  if (s.review.length) parts.push(`${n(s.review.length)} bitte prüfen`);
  if (s.off) parts.push(`${n(s.off)} abgewählt`);
  return parts.join(' · ');
}

/** Ab so vielen Einträgen zeigt die Vorschau die Sammelzeile und gruppiert die Liste. */
export const BULK_VIEW_FROM = 20;

// ---------------------------------------------------------------- Sammelkorb (mehrere Einfügungen nacheinander)

/**
 * Nächste freie Nummer für Schlüssel `f<n>e<j>`: über allen vorhandenen Einträgen (Dateien, frühere Einfügungen; die
 * erste Einfügung ohne Vorsatz zählt als 0) und allen schon vergebenen Herkunftsangaben – so bekommt kein neuer Eintrag
 * den Schlüssel eines zusammengelegten (und damit dessen alte Herkunft).
 */
export function basketNextIndex(entries: readonly PasteEntry[], ...known: readonly Readonly<Record<string, string>>[]): number {
  const keys = [...entries.map((e) => e.key), ...known.flatMap((k) => Object.keys(k))];
  if (!keys.length) return 0;
  let next = 0;
  for (const key of keys) {
    const m = /^f(\d+)e/.exec(key);
    next = Math.max(next, m?.[1] ? Number(m[1]) + 1 : 1);
  }
  return next;
}

export interface BasketResult {
  entries: PasteEntry[];
  /** Herkunft je Eintrag aus dem Einfügen („Einfügung 2“); Einträge aus Dateien stehen in `fileOf`. */
  originOf: Record<string, string>;
  /** Schlüssel der neu dazugelegten Einträge. */
  added: string[];
}

/**
 * Weiteren eingefügten Text in den Korb legen: die neuen Einträge kommen hinten dazu, mit eindeutigen Schlüsseln
 * `f<n>e<j>` (wie beim Großimport je Datei). Vorhandene Einträge, ihre Wahlen und Zusammenlegungen bleiben, wie sie
 * sind. Die erste Einfügung (Schlüssel `e<j>`) heißt dabei „Einfügung 1“. Rein.
 */
export function basketAdd(entries: readonly PasteEntry[], originOf: Readonly<Record<string, string>>, fresh: readonly PasteEntry[], fileOf: Readonly<Record<string, string>> = {}): BasketResult {
  const origin: Record<string, string> = { ...originOf };
  for (const e of entries) if (origin[e.key] === undefined && fileOf[e.key] === undefined && !/^f\d+e/.test(e.key)) origin[e.key] = 'Einfügung 1';
  const labels = new Set(Object.values(origin).filter((l) => /^Einfügung \d+$/.test(l)));
  const label = `Einfügung ${labels.size + 1}`;
  const n = basketNextIndex(entries, originOf, fileOf);
  const added: string[] = [];
  const out = [...entries];
  for (const e of fresh) {
    const key = n === 0 ? e.key : `f${n}${e.key}`;
    out.push({ ...e, key });
    origin[key] = label;
    added.push(key);
  }
  return { entries: out, originOf: origin, added };
}

/**
 * Vorbelegung für eingefügte Einträge: ein leerer Abschnitt (nur die Überschrift, z. B. „A“ in einer Liste von A bis Z)
 * ist abgewählt; im Korb zusätzlich ein neuer Eintrag, den es im Korb schon gibt (gleicher Titel im gleichen Bereich).
 * Nur vorbelegt – jedes Häkchen bleibt umschaltbar; bestehende Wahlen bleiben.
 */
export function pasteDefaultChoices(
  keys: readonly string[], entries: readonly PasteEntry[], sets: readonly PasteDraftSet[], choices: Readonly<Record<string, PasteChoice>>, pages: readonly Page[], basket: boolean,
): Record<string, PasteChoice> {
  const out: Record<string, PasteChoice> = { ...choices };
  const fresh = new Set(keys);
  for (const e of entries) {
    if (!fresh.has(e.key) || out[e.key] !== undefined) continue;
    if (e.hints.some((h) => h.code === 'section') && e.blocks.length === 0) out[e.key] = { include: false };
  }
  if (!basket) return out;
  const twins = pasteTwins(sets, out, pages);
  for (const key of Object.keys(twins)) if (fresh.has(key) && choices[key] === undefined) out[key] = { ...out[key], include: false };
  return out;
}

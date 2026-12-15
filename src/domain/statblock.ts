/**
 * Wertekasten (Statblock): Kopf wie im Buch und Abschnitte mit Einträgen („Merkmale“, „Aktionen“ …).
 *
 * Im Text ist der Wertekasten ein Rahmen `wwStatblock`: zuerst der unveränderte Werte-Block (`wwBlock`), danach
 * gewöhnlicher Seitentext – Überschriften sind Abschnitte, ein Absatz mit fett-kursivem Anfang ist ein Eintrag. So
 * gelten „@“, „/“, Geheimnisse, Suche und „Wird erwähnt in“ darin wie überall. Was zum Regelwerk gehört (Zeilen,
 * Abschnitte, Vorschläge), steht als Anordnung (`StatLayout`) in der Feldliste – hier ist nichts davon fest eingebaut.
 *
 * Alles hier ist rein (ohne Editor): Ansicht des Kopfes, Rollen der Absätze im Rahmen, Abschnitte einsetzen, schieben
 * und entfernen, und das Übernehmen von Seiten aus 0.1.12.
 */
import { formatNumber, type FormulaResult } from './formula';
import { pageDocs } from './pages';
import { normalize } from './search';
import {
  layoutFieldIds, parseAdjust, parseNumber, valueOf, type Pool, type StatEntryPreset, type StatField, type StatLayout, type StatPara, type StatSectionKind, type Stats, type StatTpl, type StatValue,
} from './stats';
import type { DocNode, Page } from './types';

export const STATBLOCK = 'wwStatblock';

type Mark = NonNullable<DocNode['marks']>[number];

/** Auszeichnung des Namens eines Eintrags, in der Reihenfolge des Schemas. */
export const ENTRY_MARKS: Mark[] = [{ type: 'bold' }, { type: 'italic' }];

// ---------------------------------------------------------------- Kopf (wie im Buch)

export type BookSeg =
  | { t: 'text'; text: string }
  | { t: 'field'; field: StatField; text: string; empty: boolean; calc: boolean; hint?: string };
export interface BookLine {
  label: string;
  segs: BookSeg[];
  join: boolean;
}
/** Zellen: [Wert, …je Kopf]. */
export interface BookGridRow {
  label: string;
  cells: BookSeg[];
}
export type BookPart =
  | { kind: 'subtitle'; segs: BookSeg[] }
  /** `rest`: die „Weiteren Werte“ (Felder, die die Anordnung nicht nennt). */
  | { kind: 'lines'; lines: BookLine[]; rest?: true }
  | { kind: 'grid'; heads: string[]; halves: BookGridRow[][] };
export interface BookView {
  /** Leere Teile fallen weg; für `rest` mit Werten kommt am Ende ein Teil „Weitere Werte“ dazu. */
  parts: BookPart[];
  /** Felder des Blocks, die die Anordnung nicht nennt (in der Reihenfolge der Felder). */
  rest: StatField[];
  /** Felder, die gerade nicht zu sehen sind (für „+ Wert“). Rechnungen nie – sie lassen sich nicht eintragen. */
  hidden: StatField[];
}

const MINUS = '−';

function groupThousands(text: string): string {
  return text.replace(/^([+−-]?)(\d{4,})/, (_m, s: string, d: string) => s + d.replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
}

const bookNumber = (n: number, sign: boolean) => groupThousands(formatNumber(n, sign).replace(/^-/, MINUS));

/**
 * Text eines Wertes im Kopf: Zahlen mit Vorzeichen (wenn das Feld es will), echtem Minus und Tausenderpunkt ab 1.000
 * („5.900“); Vorrat voll „150“, sonst „120 / 150“; Text wie eingetragen; Rechnung ihr Ergebnis oder leer.
 */
export function bookText(field: StatField, value: StatValue | undefined, result?: FormulaResult): string {
  if (field.type === 'formula') return result && 'value' in result ? bookNumber(result.value, field.sign === true) : '';
  // Zahl ohne Wert, deren Vorgabe eine Rechnung ist (`auto`): deren Ergebnis.
  if (value === undefined && field.type === 'number' && result && 'value' in result) return bookNumber(result.value, field.sign === true);
  if (value === undefined) return '';
  if (typeof value === 'object') return value.cur === value.max ? bookNumber(value.max, false) : `${bookNumber(value.cur, false)} / ${bookNumber(value.max, false)}`;
  if (typeof value === 'number') return bookNumber(value, field.type === 'number' && field.sign === true);
  return value.trim() === '' ? '' : value;
}

/** Felder, die eine Vorlage direkt nennt (nicht in tieferem opt/first). */
const directFields = (tpl: StatTpl): string[] => tpl.flatMap((p) => (typeof p === 'object' && 'f' in p ? [p.f] : []));

/**
 * Der Kopf eines Wertekastens: welche Zeilen mit welchen Werten zu sehen sind. Eine Zeile erscheint, wenn eines
 * ihrer direkten Felder „da“ ist (oder sie `always` hat); `opened` (mit „+ Wert“ geöffnet) zählt als da, `showAll`
 * zeigt alle Zeilen mit „–“. Das Raster erscheint immer. Bei `first` gelten die Felder der späteren Möglichkeiten als
 * gezeigt, sobald eine frühere gewählt ist (eine Unterzeile, eine Quelle – „Größe“ erscheint nicht noch einmal unten).
 */
export function bookView(
  layout: StatLayout,
  fields: readonly StatField[],
  stats: Stats,
  results: Record<string, FormulaResult>,
  opened: ReadonlySet<string>,
  showAll: boolean,
): BookView {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const hasValue = (id: string): boolean => {
    const f = byId.get(id);
    if (!f) return false;
    const r = results[id];
    if (f.type === 'formula') return !!r && 'value' in r;
    const v = valueOf(stats, f);
    if (v === undefined) return f.type === 'number' && !!r && 'value' in r;
    return !(typeof v === 'string' && v.trim() === '');
  };
  const isOpened = (id: string) => byId.has(id) && opened.has(id);
  const real = (id: string) => hasValue(id) || isOpened(id);
  const present = (id: string) => real(id) || (showAll && byId.has(id));

  const seg = (id: string): BookSeg => {
    const f = byId.get(id);
    if (!f) return { t: 'text', text: '–' };
    const r = results[id];
    const text = bookText(f, valueOf(stats, f), r);
    const s: BookSeg = { t: 'field', field: f, text, empty: text === '', calc: f.type === 'formula' };
    if (r && 'hint' in r) s.hint = r.hint;
    return s;
  };
  /** Felder späterer `first`-Möglichkeiten im gerade berechneten Teil (gelten als gezeigt, wenn er erscheint). */
  let covered: string[] = [];
  const render = (tpl: StatTpl): BookSeg[] =>
    tpl.flatMap((p): BookSeg[] => {
      if (typeof p === 'string') return p === '' ? [] : [{ t: 'text', text: p }];
      if ('f' in p) return [seg(p.f)];
      if ('opt' in p) {
        const d = directFields(p.opt);
        return d.every(present) || d.some(isOpened) ? render(p.opt) : [];
      }
      const pick = p.first.find((a) => directFields(a).every(real)) ?? p.first.find((a) => directFields(a).some(real)) ?? (showAll ? p.first[0] : undefined);
      if (!pick) return [];
      for (const later of p.first.slice(p.first.indexOf(pick) + 1)) covered.push(...layoutFieldIds({ parts: [{ kind: 'subtitle', tpl: later }], sections: [], entryEnd: '' }));
      return render(pick);
    });

  const shown = new Set<string>();
  const mark = (segs: readonly BookSeg[]) => {
    for (const s of segs) if (s.t === 'field') shown.add(s.field.id);
    for (const id of covered) if (byId.has(id)) shown.add(id);
    covered = [];
  };
  const parts: BookPart[] = [];
  for (const part of layout.parts) {
    if (part.kind === 'subtitle') {
      covered = [];
      const segs = render(part.tpl);
      if (!segs.some((s) => s.t === 'field')) continue;
      mark(segs);
      parts.push({ kind: 'subtitle', segs });
    } else if (part.kind === 'lines') {
      const lines = part.lines.flatMap((l): BookLine[] => {
        covered = [];
        const d = directFields(l.tpl);
        const segs = render(l.tpl);
        const visible = showAll || l.always === true || (d.length > 0 ? d.some(real) : segs.some((s) => s.t === 'field' && (!s.empty || isOpened(s.field.id))));

        if (!visible) return [];
        mark(segs);
        return [{ label: l.label, segs, join: l.join === true }];
      });
      if (lines.length) parts.push({ kind: 'lines', lines });
    } else {
      const { heads, rows, split } = part.grid;
      const width = heads.length + 1;
      const all = rows.map((r) => ({ label: r.label, cells: Array.from({ length: width }, (_, i) => (r.fields[i] === undefined ? seg('') : seg(r.fields[i]!))) }));
      all.forEach((r) => mark(r.cells));
      const halves: BookGridRow[][] = [];
      if (split > 0) for (let i = 0; i < all.length; i += split) halves.push(all.slice(i, i + split));
      else halves.push(all);
      parts.push({ kind: 'grid', heads: [...heads], halves });
    }
  }

  const referenced = new Set(layoutFieldIds(layout));
  const rest = fields.filter((f) => !referenced.has(f.id));
  // Weitere Werte: nicht genannte Felder mit Wert – und Geöffnetes, das sonst nirgends zu sehen ist.
  const restShown = fields.filter((f) => !shown.has(f.id) && (referenced.has(f.id) ? isOpened(f.id) : real(f.id) || showAll));
  if (restShown.length) {
    restShown.forEach((f) => shown.add(f.id));
    parts.push({ kind: 'lines', rest: true, lines: restShown.map((f) => ({ label: f.name.trim() || 'Feld', segs: [seg(f.id)], join: false })) });
  }
  const hidden = fields.filter((f) => !shown.has(f.id) && f.type !== 'formula');
  return { parts, rest, hidden };
}

/** Reihenfolge der Werte im Kopf, wie man sie sieht (für Enter und Tab) – ohne Rechnungen. */
export function bookOrder(view: BookView): string[] {
  const out: string[] = [];
  const add = (segs: readonly BookSeg[]) => {
    for (const s of segs) if (s.t === 'field' && !s.calc && !out.includes(s.field.id)) out.push(s.field.id);
  };
  for (const p of view.parts) {
    if (p.kind === 'subtitle') add(p.segs);
    else if (p.kind === 'lines') p.lines.forEach((l) => add(l.segs));
    else p.halves.forEach((h) => h.forEach((r) => add(r.cells)));
  }
  return out;
}

/** Hat keines der Felder, die die Anordnung nennt, einen Wert? (Ein frischer Wertekasten zeigt dann alle Zeilen.) */
export function bookBlank(layout: StatLayout, fields: readonly StatField[], stats: Stats): boolean {
  const named = new Set(layoutFieldIds(layout));
  return !fields.some((f) => {
    if (!named.has(f.id) || f.type === 'formula') return false;
    const v = valueOf(stats, f);
    return v !== undefined && !(typeof v === 'string' && v.trim() === '');
  });
}

/** Text zum Bearbeiten eines Wertes (ohne Tausenderpunkt, damit er sich wieder lesen lässt): „120/150“, „+7“. */
export function bookEditText(field: StatField, value: StatValue | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'object') return value.cur === value.max ? String(value.max) : `${value.cur}/${value.max}`;
  if (typeof value === 'number') return field.type === 'number' && field.sign ? formatNumber(value, true) : formatNumber(value);
  return value;
}

/**
 * Eingabe in einen Wert des Kopfes, wie sie an `setStatValue` geht. Ein voller Vorrat bleibt voll, wenn man eine
 * Zahl eintippt („150“ → „180“ hebt beides); sonst gilt die Eingabe wie überall („120/150“, „-7“).
 */
export function bookInput(field: StatField, value: StatValue | undefined, raw: string): string | Pool {
  if (field.type !== 'pool' || typeof value !== 'object' || value.cur !== value.max) return raw;
  const t = raw.trim();
  const n = /^\d+([.,]\d+)?$/.test(t) ? parseNumber(t) : null;
  return n === null ? raw : { cur: n, max: n };
}

/**
 * Am Tisch: „−7“, „+3“ oder „12“ hinter den Lebenspunkten. Ein Vorrat nimmt die Eingabe selbst (siehe `poolInput`),
 * eine Zahl bekommt den neuen Stand. null = unbrauchbar.
 */
export function lifeAdjust(field: StatField, value: StatValue | undefined, raw: string): string | null {
  if (raw.trim() === '') return null;
  if (field.type === 'pool') return raw;
  const cur = typeof value === 'number' ? value : typeof value === 'string' ? (parseNumber(value) ?? 0) : typeof value === 'object' ? value.cur : 0;
  const n = parseAdjust(raw, cur);
  return n === null ? null : String(n);
}

// ---------------------------------------------------------------- Inhalt des Rahmens

export type FrameRole = 'stats' | 'lead' | 'heading' | 'intro' | 'entry' | 'cont';

const kids = (n: DocNode): DocNode[] => n.content ?? [];
const textOf = (n: DocNode): string => (n.type === 'text' ? (n.text ?? '') : kids(n).map(textOf).join(''));
const hasMark = (n: DocNode, type: string) => (n.marks ?? []).some((m) => m.type === type);
const isEmptyParagraph = (n: DocNode | undefined) => n?.type === 'paragraph' && kids(n).length === 0;
const same = (a: string, b: string) => normalize(a.trim().replace(/\s+/g, ' ')) === normalize(b.trim().replace(/\s+/g, ' '));

/** Ein Werte-Block (`wwBlock` mit Werten). */
export function isStatsNode(n: DocNode | undefined): boolean {
  if (n?.type !== 'wwBlock') return false;
  const d: unknown = n.attrs?.['data'];
  return typeof d === 'object' && d !== null && (d as { kind?: unknown }).kind === 'stats';
}

/** Ein Eintrag: Absatz, dessen erstes Stück Text fett und kursiv ist. */
export function isEntryNode(n: DocNode): boolean {
  if (n.type !== 'paragraph') return false;
  const first = kids(n)[0];
  return first?.type === 'text' && hasMark(first, 'bold') && hasMark(first, 'italic');
}

/**
 * Rolle jedes Kindes eines Rahmens: Überschrift = Abschnitt; Eintrag = fett-kursiver Anfang; Einleitung = was zwischen
 * Überschrift und erstem Eintrag steht; Fortsetzung = was nach einem Eintrag folgt; vorn = zwischen Werten und erster
 * Überschrift.
 *
 * Mit `kinds` ist die Einleitung höchstens so lang, wie die Art eine hat (eigene Abschnitte: keine): Was danach noch
 * vor dem ersten Eintrag steht – etwa die leere Zeile eines neuen Abschnitts –, zählt als gewöhnlicher Text (`cont`)
 * und sieht nicht wie die Einleitung aus.
 */
export function frameRoles(frame: DocNode, kinds?: readonly StatSectionKind[]): FrameRole[] {
  let heading = false;
  let entry = false;
  /** Wie viele Absätze der Einleitung noch kommen dürfen (undefined = beliebig viele). */
  let introLeft: number | undefined;
  return kids(frame).map((c, i): FrameRole => {
    if (i === 0 && isStatsNode(c)) return 'stats';
    if (c.type === 'heading') {
      heading = true;
      entry = false;
      introLeft = kinds ? (kindByTitle(kinds, textOf(c))?.intro?.length ?? 0) : undefined;
      return 'heading';
    }
    if (!heading) return 'lead';
    if (isEntryNode(c)) {
      entry = true;
      return 'entry';
    }
    if (entry) return 'cont';
    if (introLeft === undefined) return 'intro';
    if (introLeft > 0 && !isEmptyParagraph(c)) {
      introLeft--;
      return 'intro';
    }
    introLeft = 0;
    return 'cont';
  });
}

/** Ein leerer Absatz im Abschnitt, an dem ein Eintrag stehen kann (für den Hinweis „Name, dann „:““). */
export function isSlot(frame: DocNode, index: number, roles: readonly FrameRole[]): boolean {
  return roles[index] === 'cont' && isEmptyParagraph(kids(frame)[index]);
}


/** Ein Abschnitt im Rahmen: Kinder `at` (Überschrift) bis `end` (ausschließlich); `kind` = erkannte Art oder null. */
export interface OutlineSection {
  at: number;
  end: number;
  title: string;
  kind: string | null;
}

/** Die Art zu einem Titel (über normalize), sonst undefined. */
export function kindByTitle(kinds: readonly StatSectionKind[], title: string): StatSectionKind | undefined {
  return kinds.find((k) => same(k.title, title));
}

export function frameOutline(frame: DocNode, kinds: readonly StatSectionKind[]): OutlineSection[] {
  const c = kids(frame);
  const heads = c.flatMap((n, i) => (n.type === 'heading' ? [i] : []));
  return heads.map((at, j) => {
    const title = textOf(c[at]!);
    return { at, end: heads[j + 1] ?? c.length, title, kind: kindByTitle(kinds, title)?.key ?? null };
  });
}

/**
 * Wohin ein neuer Abschnitt der Art `key` kommt: vor den ersten vorhandenen, dessen Art später kommt; gibt es keinen,
 * hinter den letzten bekannten davor; sonst ans Ende. Eigene Abschnitte bleiben, wo sie sind. `null` (eigener) = Ende.
 */
export function sectionInsertIndex(frame: DocNode, kinds: readonly StatSectionKind[], key: string | null): number {
  const end = kids(frame).length;
  if (key === null) return end;
  const order = (k: string | null) => (k === null ? -1 : kinds.findIndex((x) => x.key === k));
  const mine = order(key);
  const outline = frameOutline(frame, kinds);
  const later = outline.find((s) => s.kind !== null && order(s.kind) > mine);
  if (later) return later.at;
  const earlier = outline.filter((s) => s.kind !== null && order(s.kind) >= 0 && order(s.kind) < mine);
  return earlier.length ? earlier[earlier.length - 1]!.end : end;
}

/** Arten, die im Rahmen noch fehlen (für „+ Abschnitt“), in ihrer Reihenfolge. */
export function missingKinds(frame: DocNode, kinds: readonly StatSectionKind[]): StatSectionKind[] {
  const have = new Set(frameOutline(frame, kinds).map((s) => s.kind));
  return kinds.filter((k) => !have.has(k.key));
}

/** Absatz aus dem kleinen Format: b = fett, i = kursiv. */
export function statInlineNodes(p: StatPara): DocNode[] {
  return p.flatMap((x): DocNode[] => {
    if (typeof x === 'string') return x === '' ? [] : [{ type: 'text', text: x }];
    if (x.text === '') return [];
    return [{ type: 'text', text: x.text, marks: [{ type: x.type === 'b' ? 'bold' : 'italic' }] }];
  });
}

const paragraph = (content: DocNode[]): DocNode => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });

/** Knoten eines neuen Abschnitts: Überschrift (Stufe 3), Einleitung, ein leerer Absatz. */
export function sectionNodes(kind: Pick<StatSectionKind, 'title' | 'intro'>): DocNode[] {
  const heading: DocNode = { type: 'heading', attrs: { level: 3 }, content: kind.title ? [{ type: 'text', text: kind.title }] : [] };
  if (!kind.title) delete heading.content;
  return [heading, ...(kind.intro ?? []).map((p) => paragraph(statInlineNodes(p))), { type: 'paragraph' }];
}

/** Knoten eines neuen Eintrags: „Name (Nutzung):“ fett-kursiv, ein Leerzeichen, der erste Absatz; dann die übrigen. */
export function entryNodes(p: StatEntryPreset, entryEnd: string): DocNode[] {
  const name = `${p.name}${p.usage ? ` (${p.usage})` : ''}${entryEnd}`;
  const [first, ...more] = p.body;
  const head: DocNode[] = [{ type: 'text', text: name, marks: ENTRY_MARKS.map((m) => ({ ...m })) }, { type: 'text', text: ' ' }, ...statInlineNodes(first ?? [])];
  return [paragraph(head), ...more.map((b) => paragraph(statInlineNodes(b)))];
}

/** Text eines Knotens, wie ProseMirror zählt: andere Inhalte (Verweise) zählen als ein Zeichen. */
const inlineText = (n: DocNode) => kids(n).map((k) => (k.type === 'text' ? (k.text ?? '') : '￼')).join('');

/** Der erste Platzhalter „[…]“ in den Knoten (zum Markieren nach dem Einsetzen); null, wenn keiner. */
export function firstPlaceholder(nodes: readonly DocNode[]): { node: number; from: number; to: number } | null {
  for (const [i, n] of nodes.entries()) {
    const m = /\[[^\]\n]*\]/.exec(inlineText(n));
    if (m) return { node: i, from: m.index, to: m.index + m[0].length };
  }
  return null;
}

/** Ein Rahmen um einen Werte-Block und weiteren Inhalt. */
export function statblockNode(statsBlock: DocNode, rest: readonly DocNode[]): DocNode {
  return { type: STATBLOCK, content: [statsBlock, ...rest] };
}

const withKids = (frame: DocNode, content: DocNode[]): DocNode => ({ ...frame, content });

/** Abschnitt bei `at` mit dem Nachbarn tauschen; null, wenn es keinen gibt. */
export function moveSection(frame: DocNode, at: number, dir: -1 | 1): DocNode | null {
  const outline = frameOutline(frame, []);
  const i = outline.findIndex((s) => s.at === at);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= outline.length) return null;
  const a = outline[Math.min(i, j)]!;
  const b = outline[Math.max(i, j)]!;
  const c = kids(frame);
  return withKids(frame, [...c.slice(0, a.at), ...c.slice(b.at, b.end), ...c.slice(a.at, a.end), ...c.slice(b.end)]);
}

/** Abschnitt bei `at` entfernen – mit dem Entfernten und seiner Stelle (für „Rückgängig“). */
export function removeSection(frame: DocNode, at: number): { frame: DocNode; removed: DocNode[]; index: number } {
  const s = frameOutline(frame, []).find((x) => x.at === at);
  if (!s) return { frame, removed: [], index: at };
  const c = kids(frame);
  return { frame: withKids(frame, [...c.slice(0, s.at), ...c.slice(s.end)]), removed: c.slice(s.at, s.end), index: s.at };
}

/** Knoten an der Stelle `index` wieder einsetzen (hinter dem Ende: am Ende). */
export function restoreNodes(frame: DocNode, index: number, nodes: readonly DocNode[]): DocNode {
  const c = kids(frame);
  const at = Math.max(0, Math.min(index, c.length));
  return withKids(frame, [...c.slice(0, at), ...nodes, ...c.slice(at)]);
}

/**
 * Eintrag bei `at` (mit seinen Fortsetzungen) an einem Nachbarn vorbei schieben. Über eine Überschrift hinweg kommt er
 * ans Ende des vorigen bzw. an den Anfang des nächsten Abschnitts (hinter dessen Einleitung). null an den Rändern.
 */
export function moveEntry(frame: DocNode, at: number, dir: -1 | 1): DocNode | null {
  const c = kids(frame);
  const roles = frameRoles(frame);
  if (roles[at] !== 'entry') return null;
  let end = at + 1;
  while (end < c.length && roles[end] === 'cont') end++;
  const block = c.slice(at, end);
  const without = [...c.slice(0, at), ...c.slice(end)];
  let target: number;
  if (dir === -1) {
    const prev = at - 1;
    if (roles[prev] === 'entry' || roles[prev] === 'cont') {
      let p = prev;
      while (roles[p] !== 'entry') p--;
      target = p;
    } else {
      let h = prev;
      while (h >= 0 && roles[h] !== 'heading') h--;
      let before = h - 1;
      while (before >= 0 && roles[before] !== 'heading') before--;
      if (h < 0 || before < 0) return null;
      target = h;
    }
  } else {
    if (end >= c.length) return null;
    let s = end + 1;
    if (roles[end] === 'entry') while (s < c.length && roles[s] === 'cont') s++;
    else while (s < c.length && roles[s] === 'intro') s++;
    target = s - block.length;
  }
  return withKids(frame, [...without.slice(0, target), ...block, ...without.slice(target)]);
}

/**
 * Einen Eintrag ans Ende des Abschnitts bei `at` setzen. Endet der Abschnitt mit einem leeren Absatz, tritt der
 * Eintrag an dessen Stelle (nichts Geschriebenes geht verloren). `index` = wo der Eintrag jetzt beginnt.
 */
export function addEntry(frame: DocNode, at: number, nodes: readonly DocNode[]): { frame: DocNode; index: number } {
  const c = kids(frame);
  const s = frameOutline(frame, []).find((x) => x.at === at);
  const end = s ? s.end : c.length;
  const replace = s && end - 1 > at && isEmptyParagraph(c[end - 1]) ? 1 : 0;
  const index = end - replace;
  return { frame: withKids(frame, [...c.slice(0, index), ...nodes, ...c.slice(end)]), index };
}

/** Kinder `[start, end)` des Eintrags, in dem Kind `index` steht (Eintrag mit seinen Fortsetzungen); null außerhalb. */
export function entryRange(frame: DocNode, index: number): { start: number; end: number } | null {
  const roles = frameRoles(frame);
  let start = index;
  while (start > 0 && roles[start] === 'cont') start--;
  if (roles[start] !== 'entry') return null;
  let end = start + 1;
  while (end < roles.length && roles[end] === 'cont') end++;
  return { start, end };
}

/** Eintrag bei `at` (mit Fortsetzungen) entfernen – mit dem Entfernten. Kein Eintrag dort: unverändert. */
export function removeEntry(frame: DocNode, at: number): { frame: DocNode; removed: DocNode[] } {
  const r = entryRange(frame, at);
  if (!r || r.start !== at) return { frame, removed: [] };
  const c = kids(frame);
  return { frame: withKids(frame, [...c.slice(0, r.start), ...c.slice(r.end)]), removed: c.slice(r.start, r.end) };
}

/**
 * Eintrag bei `at` (mit Fortsetzungen) ans Ende des Abschnitts mit der Überschrift bei `sectionAt` setzen (wie
 * `addEntry`: ein leerer Absatz am Ende macht Platz). `index` = wo er jetzt beginnt; null, wenn es nicht geht.
 */
export function moveEntryToSection(frame: DocNode, at: number, sectionAt: number): { frame: DocNode; index: number } | null {
  const r = entryRange(frame, at);
  const c = kids(frame);
  if (!r || r.start !== at || c[sectionAt]?.type !== 'heading') return null;
  const block = c.slice(r.start, r.end);
  const without = withKids(frame, [...c.slice(0, r.start), ...c.slice(r.end)]);
  return addEntry(without, sectionAt > at ? sectionAt - block.length : sectionAt, block);
}

/** „Auflösen“: der Inhalt des Rahmens, unverändert. */

export function dissolve(frame: DocNode): DocNode[] {
  return [...kids(frame)];
}

/** Was nach dem Bearbeiten an einem Rahmen nicht stimmt: der Werte-Block fehlt vorn, oder ein Rahmen steckt darin. */
export function frameProblem(frame: DocNode): 'no-stats' | 'nested' | null {
  if (!isStatsNode(kids(frame)[0])) return 'no-stats';
  const nested = (n: DocNode): boolean => kids(n).some((k) => k.type === STATBLOCK || nested(k));
  return nested(frame) ? 'nested' : null;
}

// ---------------------------------------------------------------- Seiten aus 0.1.12 übernehmen

const blockIdOf = (n: DocNode): string | null => {
  if (n.type !== 'wwBlock') return null;
  const d: unknown = n.attrs?.['data'];
  return typeof d === 'object' && d !== null && typeof (d as { id?: unknown }).id === 'string' ? (d as { id: string }).id : null;
};

const headingLevel = (n: DocNode) => Number(n.attrs?.['level'] ?? 0);
const matches = (n: DocNode, kinds: readonly StatSectionKind[]) => n.type === 'heading' && [2, 3].includes(headingLevel(n)) && kindByTitle(kinds, textOf(n)) !== undefined;

/** Beschriftungen von Einleitungen (fetter Anfang des ersten Absatzes), z. B. „Anwendungen legendärer Aktionen:“. */
function introLabels(kinds: readonly StatSectionKind[]): string[] {
  return kinds.flatMap((k) => {
    const first = k.intro?.[0]?.[0];
    return typeof first === 'object' && first.type === 'b' ? [first.text] : [];
  });
}

/** Fetter Anfang ohne Kursiv bekommt Kursiv dazu (gleich hinter fett, wie im Schema). */
function italicize(p: DocNode, labels: readonly string[]): DocNode {
  if (p.type !== 'paragraph') return p;
  const [first, ...more] = kids(p);
  if (!first || first.type !== 'text' || !hasMark(first, 'bold') || hasMark(first, 'italic')) return p;
  if (labels.some((l) => same(l, first.text ?? ''))) return p;
  const marks = first.marks ?? [];
  const b = marks.findIndex((m) => m.type === 'bold');
  const next = [...marks.slice(0, b + 1), { type: 'italic' }, ...marks.slice(b + 1)];
  return { ...p, content: [{ ...first, marks: next }, ...more] };
}

/**
 * Seite aus 0.1.12: Werte-Block `blockId` oben im Text, darunter Überschriften (Stufe 2 oder 3) wie „Merkmale“ und
 * „Aktionen“. Daraus wird ein Wertekasten – ohne Text zu ändern: Überschriften werden Stufe 3, fette Namen auch kursiv
 * (Einleitungen ausgenommen). Was dazwischen steht, kommt unverändert mit; eine fremde Überschrift beendet den Kasten,
 * leere Absätze am Ende bleiben draußen. null, wenn nichts passt.
 */
export function adoptSections(doc: DocNode, blockId: string, kinds: readonly StatSectionKind[]): DocNode | null {
  const c = kids(doc);
  const s = c.findIndex((n) => isStatsNode(n) && blockIdOf(n) === blockId);
  if (s < 0) return null;
  // Eine passende Überschrift unter den nächsten drei Knoten (leere Absätze zählen nicht).
  let first = -1;
  for (let j = s + 1, seen = 0; j < c.length && seen < 3; j++) {
    const n = c[j]!;
    if (isEmptyParagraph(n)) continue;
    if (matches(n, kinds)) {
      first = j;
      break;
    }
    if (n.type === 'heading') break;
    seen++;
  }
  if (first < 0) return null;
  let end = first;
  while (end < c.length && (c[end]!.type !== 'heading' || matches(c[end]!, kinds))) end++;
  while (end > first + 1 && isEmptyParagraph(c[end - 1])) end--;
  const labels = introLabels(kinds);
  const inside = c.slice(s, end).map((n, i): DocNode => {
    if (s + i < first || i === 0) return n;
    if (n.type === 'heading') return headingLevel(n) === 3 ? n : { ...n, attrs: { ...n.attrs, level: 3 } };
    return italicize(n, labels);
  });
  const frame = statblockNode(inside[0]!, inside.slice(1));
  return { ...doc, content: [...c.slice(0, s), frame, ...c.slice(end)] };
}

export function canAdopt(doc: DocNode, blockId: string, kinds: readonly StatSectionKind[]): boolean {
  return kinds.length > 0 && adoptSections(doc, blockId, kinds) !== null;
}

/** Der Rahmen um den Werte-Block `blockId` auf einer Seite (in jeder Tiefe), sonst null. */
export function frameOf(page: Pick<Page, 'content' | 'tabs'>, blockId: string): DocNode | null {
  let found: DocNode | null = null;
  const walk = (n: DocNode) => {
    if (found) return;
    if (n.type === STATBLOCK) {
      const head = kids(n)[0];
      if (head && blockIdOf(head) === blockId) {
        found = n;
        return;
      }
    }
    kids(n).forEach(walk);
  };
  pageDocs(page).forEach(walk);
  return found;
}

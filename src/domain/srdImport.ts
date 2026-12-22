/**
 * „Regelwerk übernehmen …“: aus dem Datenstand SRD 5.2.1 (content/srd-5.2.1/de) werden ganz normale Seiten –
 * Text, ein Werte-Block, der einer Feldliste folgt, und bei Klassen ein Stufen-Block. Vertrag: content/srd-5.2.1/FORMAT.md.
 *
 * Reine Planung, ohne Ablage: `planSrdImport` sagt, welche Seiten neu entstehen, welche aufgefrischt werden und welche
 * unberührt bleiben. Angewandt wird der Plan mit einem einzigen `ws.put`.
 *
 * - Regelunabhängig: Was eine Seite trägt, folgt nur aus dem Datenstand (Einträge, Feldlisten, Vorlagen und
 *   Bezeichnungen in structure.json). Hier steht nur, wie die Kategorien des Vertrags (FORMAT.md) gebaut sind – keine
 *   Regel, kein Spielwert, kein sichtbarer Text des Regelwerks.
 * - Nie Daten verlieren: Eine Seite, die der Spielleiter verändert hat (Prüfsumme passt nicht mehr), bleibt, wie sie
 *   ist. Nichts wird gelöscht, nichts verschoben; Stelle im Baum, Ausblenden, „Erscheint auch unter“, Banner und
 *   Symbol bleiben bei ihm. Was im Papierkorb liegt oder endgültig gelöscht wurde, kommt nur auf ausdrücklichen Wunsch
 *   („fehlende wieder anlegen“) zurück – aus dem Papierkorb nie.
 */
import type { BlockData } from './blocks';
import { dropDerived } from './formula';
import type { LevelCell, LevelColumn, LevelLink, LevelRow, Levels } from './levels';
import { cleanAliases, newPage } from './pages';
import type { Ref } from './rooms';
import { ENTRY_MARKS, sectionNodes, STATBLOCK, statblockNode } from './statblock';
import { mergeFieldSetLayout, type StatField, type StatLayout, type StatPart, type StatTpl, type StatValue, type Stats } from './stats';
import { ruleBlockNode, srdRuleBlocks, srdTemplateRuleBlock, type SrdRuleBlockOut } from './srdRules';
import { sectionOf } from './tree';
import type { DocNode, Page, Section, ShelfArea } from './types';
import {
  srdColumnId, srdFieldId, srdPageId, SRD_CATEGORIES, SRD_SOURCE,
  type SrdArea, type SrdBlock, type SrdCategory, type SrdClass, type SrdEntry, type SrdFeature, type SrdFieldSetSpec, type SrdFile,
  type SrdId, type SrdInline, type SrdLayoutSpec, type SrdLevelTable, type SrdRefItem, type SrdSpellList, type SrdStructure, type SrdStructurePage,
  type SrdSubclass, type SrdTarget, type SrdTemplateSpec, type SrdTextItem,
} from './srdFormat';

/** Der geladene Datenstand: je Kategorie die Datei (fehlende Kategorien kommen einfach nicht vor). */
export type SrdSnapshot = { [C in SrdCategory]?: SrdFile<C> };

/** Einstellung der Kampagne: alle Kennungen, die je übernommen wurden (damit Gelöschtes nicht still wiederkommt). */
export const SRD_IMPORTED_SETTING = 'srd-5.2.1.imported';

// ---------------------------------------------------------------- Prüfsumme

/**
 * Kanonische Form: Schlüssel sortiert, `null`/`undefined` weg, leere `attrs`/`marks` weg. So zählt nur, was die Seite
 * wirklich zeigt – nicht, ob der Editor ein `textAlign: null` ergänzt hat.
 */
export function canonical(x: unknown): string {
  return JSON.stringify(canon(x));
}

function canon(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(canon);
  if (typeof x !== 'object' || x === null) return x;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(x).sort()) {
    const v = (x as Record<string, unknown>)[k];
    if (v === null || v === undefined) continue;
    const c = canon(v);
    if ((k === 'attrs' || k === 'marks') && isEmptyish(c)) continue;
    out[k] = c;
  }
  return out;
}

const isEmptyish = (c: unknown) => (Array.isArray(c) ? c.length === 0 : typeof c === 'object' && c !== null && Object.keys(c).length === 0);

/** FNV-1a, 32 Bit, über die UTF-8-Bytes – 8 Kleinbuchstaben-Hexziffern. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Prüfsumme einer Seite über das, was der Spielleiter verändern kann: Titel, Zweitnamen, Text, Reiter, Seitenleiste. */
export function srdPageHash(p: Pick<Page, 'title' | 'aliases' | 'content' | 'tabs' | 'blocks'>): string {
  return fnv1a(canonical({ title: p.title, aliases: p.aliases, content: p.content, tabs: p.tabs, blocks: p.blocks }));
}

/** Kennungen der Regelbausteine in einem Text, beliebig tief. */
function ruleBlockIds(n: DocNode): string[] {
  const data = n.type === 'wwBlock' ? (n.attrs?.['data'] as { kind?: unknown; id?: unknown } | undefined) : undefined;
  return [...(data?.kind === 'rule' && typeof data.id === 'string' ? [data.id] : []), ...(n.content ?? []).flatMap(ruleBlockIds)];
}

/** Unverändert seit der Übernahme? Nur dann darf eine neue Übernahme die Seite auffrischen. */
export function untouchedSinceImport(p: Page): boolean {
  return p.origin !== undefined && srdPageHash(p) === p.origin.hash;
}

// ---------------------------------------------------------------- Text → TipTap

type Mark = { type: string };

function textNode(text: string, marks: Mark[]): DocNode {
  return marks.length ? { type: 'text', text, marks } : { type: 'text', text };
}

/** Text im Fluss: leere Stücke fallen weg, gleich ausgezeichnete Nachbarn werden eins (wie ProseMirror es täte). */
function inlineNodes(c: readonly SrdInline[], name: (id: SrdId) => string | undefined): DocNode[] {
  const out: DocNode[] = [];
  const push = (n: DocNode) => {
    const last = out[out.length - 1];
    if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      out[out.length - 1] = { ...last, text: `${last.text ?? ''}${n.text ?? ''}` };
    } else out.push(n);
  };
  for (const x of c) {
    if (typeof x === 'string') {
      if (x !== '') push(textNode(x, []));
    } else if (x.type === 'ref') {
      push({ type: 'pageLink', attrs: { id: srdPageId(x.id), label: x.text || name(x.id) || '' } });
    } else if (x.text !== '') push(textNode(x.text, [{ type: x.type === 'b' ? 'bold' : 'italic' }]));
  }
  return out;
}

const para = (content: DocNode[]): DocNode => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });

function cell(type: 'tableHeader' | 'tableCell', content: DocNode[]): DocNode {
  return { type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [para(content)] };
}

/** Verweiszeile: fettes „Label: “, dann Verweise mit „, “ getrennt, ein Zusatz in Klammern. */
function refsLine(label: string, items: readonly SrdRefItem[], name: (id: SrdId) => string | undefined): DocNode {
  const c: SrdInline[] = [{ type: 'b', text: `${label}: ` }];
  items.forEach((it, i) => {
    if (i > 0) c.push(', ');
    c.push({ type: 'ref', id: it.id, text: it.text ?? name(it.id) ?? it.id });
    if (it.note) c.push(` (${it.note})`);
  });
  return para(inlineNodes(c, name));
}

/** Bausteine des neutralen Dokuments als TipTap-JSON (Abbildung exakt wie in FORMAT.md § 3). */
export function srdBlocksToDoc(blocks: readonly SrdBlock[], name: (id: SrdId) => string | undefined): DocNode[] {
  const out: DocNode[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'p':
        out.push(para(inlineNodes(b.c, name)));
        break;
      case 'h': {
        const content = inlineNodes(b.c, name);
        out.push(content.length ? { type: 'heading', attrs: { level: b.level }, content } : { type: 'heading', attrs: { level: b.level } });
        break;
      }
      case 'ul':
      case 'ol':
        if (!b.items.length) break;
        out.push({
          type: b.type === 'ul' ? 'bulletList' : 'orderedList',
          // Wie der Editor sie speichert: eine nummerierte Liste beginnt bei 1.
          ...(b.type === 'ol' ? { attrs: { start: 1 } } : {}),
          content: b.items.map((it) => {
            const inner = srdBlocksToDoc(it, name);
            // Ein Listenpunkt beginnt immer mit einem Absatz (Schema von TipTap).
            if (inner[0]?.type !== 'paragraph') inner.unshift({ type: 'paragraph' });
            return { type: 'listItem', content: inner };
          }),
        });
        break;
      case 'table': {
        const rows = [...(b.head ? [b.head] : []), ...b.rows];
        if (!rows.length) break;
        if (b.title) out.push(para([textNode(b.title, [{ type: 'bold' }])]));
        // Alle Zeilen gleich breit, sonst „repariert“ der Editor die Tabelle beim ersten Tastendruck.
        const width = Math.max(1, ...rows.map((r) => r.length));
        out.push({
          type: 'table',
          content: rows.map((r, i) => {
            const type = b.head && i === 0 ? 'tableHeader' : 'tableCell';
            const cells = r.map((c) => cell(type, inlineNodes(c, name)));
            while (cells.length < width) cells.push(cell(type, []));
            return { type: 'tableRow', content: cells };
          }),
        });
        break;
      }
      case 'note': {
        const inner = srdBlocksToDoc(b.c, name);
        out.push({ type: 'callout', attrs: { kind: 'note' }, content: inner.length ? inner : [{ type: 'paragraph' }] });
        break;
      }
      case 'refs':
        if (b.items.length) out.push(refsLine(b.label, b.items, name));
        break;
    }
  }
  return out;
}

/**
 * Benannter Text: „**Name (Gebrauch):** Text“, weitere Absätze folgen. Mit `entry` wird er ein Eintrag im Wertekasten:
 * der Name fett und kursiv, abgeschlossen mit `end` (aus der Anordnung, im Deutschen „:“).
 */
export function srdTextItemsToDoc(
  items: readonly SrdTextItem[],
  name: (id: SrdId) => string | undefined,
  opts: { entry?: true; end?: string } = {},
): DocNode[] {
  const out: DocNode[] = [];
  const end = opts.entry ? (opts.end ?? ':') : ':';
  for (const it of items) {
    const label = `${it.usage ? `${it.name} (${it.usage})` : it.name}${end}`;
    const head = opts.entry ? [textNode(label, ENTRY_MARKS.map((m) => ({ ...m })))] : inlineNodes([{ type: 'b', text: label }], name);
    // Im Wertekasten stehen Aufzählungen (Zauberlisten „Beliebig oft: …“) als eigene Zeilen wie im Buch – genauso, wie
    // ein Eintrag aus dem Menü sie anlegt.
    const [first, ...rest] = opts.entry ? flattenLists(it.body) : it.body;
    if (first?.type === 'p') {
      out.push(para([...head, ...inlineNodes([' ', ...first.c], name)]));
      out.push(...srdBlocksToDoc(rest, name));
    } else {
      out.push(para(head));
      out.push(...srdBlocksToDoc(it.body, name));
    }
  }
  return out;
}

/** Aufzählungspunkte (ohne Nummern) werden gewöhnliche Absätze; alles andere bleibt. */
function flattenLists(blocks: readonly SrdBlock[]): SrdBlock[] {
  return blocks.flatMap((b): SrdBlock[] => (b.type === 'ul' ? b.items.flatMap(flattenLists) : [b]));
}

const heading3 = (text: string): DocNode => ({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text }] });

/** Vorlage einer Zeile: Feld-Schlüssel → Feld-Kennung. */
function tplIds(tpl: StatTpl): StatTpl {
  return tpl.map((p) => {
    if (typeof p === 'string') return p;
    if ('f' in p) return { f: srdFieldId(p.f) };
    if ('opt' in p) return { opt: tplIds(p.opt) };
    return { first: p.first.map(tplIds) };
  });
}

function partIds(p: StatPart): StatPart {
  switch (p.kind) {
    case 'subtitle':
      return { kind: 'subtitle', tpl: tplIds(p.tpl) };
    case 'lines':
      return { kind: 'lines', lines: p.lines.map((l) => ({ ...l, tpl: tplIds(l.tpl) })) };
    case 'grid':
      return { kind: 'grid', grid: { ...p.grid, rows: p.grid.rows.map((r) => ({ label: r.label, fields: r.fields.map(srdFieldId) })) } };
  }
}

/**
 * Anordnung aus structure.json als Anordnung einer Feldliste: Schlüssel werden Kennungen (`srd521-f-<key>`), `src`
 * fällt weg (gehört nur zur Übernahme). Rein und deterministisch.
 */
export function srdStatLayout(spec: SrdLayoutSpec): StatLayout {
  return {
    parts: spec.parts.map(partIds),
    sections: spec.sections.map(({ src: _src, ...k }) => k),
    entryEnd: spec.entryEnd,
  };
}

/** Hat die Anordnung Abschnitte, die die Übernahme füllt? Dann kommt der Werte-Block in einen Wertekasten. */
const framesEntries = (fs: SrdFieldSetSpec | null): fs is SrdFieldSetSpec & { layout: SrdLayoutSpec } =>
  fs?.layout !== undefined && fs.layout.sections.some((k) => k.src !== undefined);

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const heading2 = (text: string): DocNode => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });

function docOf(nodes: DocNode[]): DocNode {
  const content = [...nodes];
  // Am Ende steht immer ein Absatz zum Weiterschreiben – der Editor ergänzt ihn sonst selbst (TrailingNode), und die
  // Seite gälte beim ersten Öffnen als verändert.
  if (content[content.length - 1]?.type !== 'paragraph') content.push({ type: 'paragraph' });
  return { type: 'doc', content };
}

const blockNode = (data: BlockData): DocNode => ({ type: 'wwBlock', attrs: { data } });

// ---------------------------------------------------------------- Werte und Stufen

/** Feld einer Feldliste aus structure.json als Werte-Feld (gleicher Schlüssel = gleiche Kennung überall). */
export function srdStatField(f: SrdFieldSetSpec['fields'][number]): StatField {
  const out: StatField = { id: srdFieldId(f.key), name: f.name, type: f.type };
  if (f.min !== undefined) out.min = f.min;
  if (f.max !== undefined) out.max = f.max;
  if (f.life) out.life = true;
  if (f.dflt !== undefined) out.dflt = f.dflt;
  if (f.type === 'formula' && f.expr !== undefined) out.expr = f.expr;
  if (f.sign) out.sign = true;
  if (f.type === 'number' && f.auto !== undefined) out.auto = f.auto;
  return out;
}

function pathValue(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const k of path.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** Wert eines Feldes aus seinem `src` (FORMAT.md § 7). undefined = kein Wert. */
export function srdValue(type: StatField['type'], raw: unknown): StatValue | undefined {
  if (type === 'formula') return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) return type === 'pool' ? { cur: raw, max: raw } : raw;
  if (type === 'pool') return undefined;
  if (typeof raw === 'string') return raw.trim() === '' ? undefined : raw;
  if (typeof raw === 'boolean') return raw ? 'Ja' : 'Nein';
  if (Array.isArray(raw)) {
    const parts = raw.filter((x): x is string | number => typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x))).map(String).filter((s) => s.trim() !== '');
    return parts.length ? parts.join(', ') : undefined;
  }
  return undefined;
}

// ---------------------------------------------------------------- Planung

export type SrdPlanStatus =
  /** Neu angelegt. */
  | 'new'
  /** Früher übernommen, inzwischen endgültig gelöscht – auf Wunsch wieder angelegt. */
  | 'restored'
  /** Unberührt seit der letzten Übernahme und jetzt aufgefrischt. */
  | 'updated'
  /** Unberührt und schon auf dem neuesten Stand – nichts zu tun. */
  | 'same'
  /** Vom Spielleiter verändert (oder eine eigene Seite mit derselben Kennung) – bleibt, wie sie ist. */
  | 'edited'
  /** Liegt im Papierkorb – bleibt dort. */
  | 'trashed'
  /** Früher übernommen und endgültig gelöscht – kommt nicht wieder (außer mit „fehlende wieder anlegen“). */
  | 'missing';

export type SrdPlanArea = ShelfArea | 'templates';

export interface SrdImportReport {
  /** Wie viele geplante Seiten welchen Ausgang haben. */
  counts: Record<SrdPlanStatus, number>;
  /** Alle Seiten des Datenstands nach Bereich (für „Was kommt“). */
  byArea: Record<SrdPlanArea, number>;
  /** Seiten, die der Spielleiter verändert hat und die deshalb unberührt bleiben (Seitenkennungen). */
  edited: string[];
  /** Verweise auf Einträge, die im Datenstand fehlen (sollte 0 sein). */
  unresolved: number;
  /** Aufgefrischte Seiten, die dabei zum ersten Mal einen Wertekasten bekommen (Wesen aus 0.1.12). */
  statblocks: number;
  /**
   * Feldlisten (Namen), deren Seite der Spielleiter verändert hat und denen die Anordnung als Wertekasten fehlt, die
   * der Datenstand jetzt hat. Nur mit `addLayout` wird sie ergänzt – sonst bleibt die Seite, wie sie ist.
   */
  layoutOffer: string[];
}

export interface SrdImportPlan {
  /** Zu schreibende Seiten (neu und aufgefrischt) – mit einem `ws.put`. */
  pages: Page[];
  report: SrdImportReport;
  /** Neuer Stand der Einstellung `srd-5.2.1.imported`. */
  imported: SrdId[];
}

export interface SrdImportOptions {
  /** „Fehlende wieder anlegen“: früher übernommene, endgültig gelöschte Seiten neu anlegen. */
  restoreMissing?: boolean;
  /**
   * Anordnung als Wertekasten auch in veränderte Feldlisten eintragen (`layoutOffer`): nur die betroffenen Feldlisten
   * ändern sich, und nur dazu (`mergeFieldSetLayout`); alles andere bleibt, die Seite gilt weiter als verändert.
   */
  addLayout?: boolean;
}

/** Eine geplante Seite, bevor sie mit dem Bestand abgeglichen wird. */
interface Planned {
  srdId: SrdId;
  /** Übergeordnete Kennung im Datenstand (null = oberste Seite). */
  parent: SrdId | null;
  page: Page;
}

const AREA: Record<SrdArea, ShelfArea> = { rules: 'rules', bestiary: 'bestiary', spells: 'spells', items: 'items' };

function matches(t: SrdTarget, what: { category: SrdCategory; kind?: string } | { part: string }): boolean {
  if ('part' in t) return 'part' in what && what.part === t.part;
  if ('part' in what) return false;
  return t.category === what.category && (t.kind === undefined || t.kind === what.kind);
}

/** Wie genau ein Ziel passt: mit Art genauer als ohne. -1 = gar nicht. */
function fit(targets: readonly SrdTarget[], what: { category: SrdCategory; kind?: string } | { part: string }): number {
  let best = -1;
  for (const t of targets) if (matches(t, what)) best = Math.max(best, 'kind' in t && t.kind !== undefined ? 2 : 1);
  return best;
}

/**
 * Plant die Übernahme. `existing`: alle Seiten der Kampagne (auch im Papierkorb). `imported`: die gemerkten Kennungen
 * früherer Übernahmen. Rein und deterministisch: gleiche Eingabe, gleiche Seiten.
 */
export function planSrdImport(
  snapshot: SrdSnapshot,
  structure: SrdStructure,
  existing: Iterable<Page>,
  imported: readonly SrdId[],
  now: number,
  opts: SrdImportOptions = {},
): SrdImportPlan {
  const entries: SrdEntry[] = SRD_CATEGORIES.flatMap((c) => (snapshot[c]?.entries ?? []) as SrdEntry[]);

  // Namen aller Kennungen (für Verweise ohne eigenen Text und für Stufen-Zellen).
  const names = new Map<SrdId, string>();
  for (const g of [...structure.groups, ...structure.pages]) names.set(g.id, g.name);
  for (const t of structure.templates) names.set(t.id, t.name);
  for (const e of entries) {
    names.set(e.id, e.name);
    if (e.category === 'classes') {
      for (const f of e.features) names.set(f.id, f.name);
      for (const s of e.subclasses) {
        names.set(s.id, s.name);
        for (const f of s.features) names.set(f.id, f.name);
      }
      if (e.spellList) names.set(e.spellList.id, e.spellList.name);
    }
  }
  const name = (id: SrdId): string | undefined => names.get(id);
  /** Überschriften und Verweiszeilen um Teile eines Eintrags – aus dem Datenstand. */
  const L = structure.labels;

  // Feldlisten und ihre Seite.
  const setsPage = structure.pages.find((p) => p.fieldSets) ?? null;
  const setRef = (fs: SrdFieldSetSpec): Ref | null =>
    setsPage ? { page: srdPageId(setsPage.id), key: `srd521-fs-${fs.id.split(':')[2] ?? ''}` } : null;
  const setFor = (what: Parameters<typeof fit>[1]): SrdFieldSetSpec | null => {
    let best: SrdFieldSetSpec | null = null;
    let score = 0;
    for (const fs of structure.fieldSets) {
      const s = fit(fs.for, what);
      if (s > score) {
        best = fs;
        score = s;
      }
    }
    return best;
  };
  const templateById = new Map(structure.templates.map((t) => [t.id, t]));
  /** Die genauesten Vorlagen: passt auch eine Unterart, zählt die Oberart nicht mehr. */
  const templatesFor = (what: Parameters<typeof fit>[1]): SrdTemplateSpec[] => {
    const hits = structure.templates.filter((t) => fit(t.for, what) >= 0);
    const ancestorsOf = (t: SrdTemplateSpec): Set<SrdId> => {
      const out = new Set<SrdId>();
      for (let p = t.parent; p !== null && !out.has(p); p = templateById.get(p)?.parent ?? null) out.add(p);
      return out;
    };
    const covered = new Set(hits.flatMap((t) => [...ancestorsOf(t)]));
    return hits.filter((t) => !covered.has(t.id));
  };

  const statsBlock = (pageId: string, fs: SrdFieldSetSpec | null, source: unknown | null): DocNode[] => {
    const def = fs ? setRef(fs) : null;
    if (!fs || !def) return [];
    const fields = fs.fields.map(srdStatField);
    const values: Record<string, StatValue> = {};
    if (source !== null) {
      for (const f of fs.fields) {
        if (f.src === undefined) continue;
        const v = srdValue(f.type, pathValue(source, f.src));
        if (v !== undefined) values[srdFieldId(f.key)] = v;
      }
    }
    // Werte, die genau ihrer Vorgabe-Rechnung entsprechen (Rettungswurf = Mod), bleiben leer und folgen so den Attributen.
    const stats = dropDerived({ title: '', def, fields, values }, fields);
    return [blockNode({ id: `${pageId}-stats`, kind: 'stats', stats })];

  };

  /** Abschnitte des Wertekastens in der Reihenfolge der Arten; leere fallen weg (FORMAT.md § 5). */
  const sectionDocs = (layout: SrdLayoutSpec, entry: unknown): DocNode[] =>
    layout.sections.flatMap((k) => {
      if (k.src === undefined) return [];
      const v = pathValue(entry, k.src);
      const opts = { entry: true as const, end: layout.entryEnd };
      let nodes: DocNode[] = [];
      if (Array.isArray(v)) nodes = srdTextItemsToDoc(v as SrdTextItem[], name, opts);
      else if (isRecord(v) && Array.isArray(v['items']))
        nodes = [...srdBlocksToDoc(Array.isArray(v['intro']) ? (v['intro'] as SrdBlock[]) : [], name), ...srdTextItemsToDoc(v['items'] as SrdTextItem[], name, opts)];
      return nodes.length ? [heading3(k.title), ...nodes] : [];
    });

  const levelsBlock = (pageId: string, t: Pick<SrdLevelTable, 'first' | 'last' | 'columns'> & { title?: string; rows?: SrdLevelTable['rows'] }): DocNode => {
    const columns: LevelColumn[] = t.columns.map((c) => {
      const col: LevelColumn = { id: srdColumnId(c.key), name: c.name, type: c.type };
      if (c.sign) col.sign = true;
      return col;
    });
    const rows: LevelRow[] = [];
    for (const r of [...(t.rows ?? [])].sort((a, b) => a.level - b.level)) {
      if (rows.some((x) => x.level === r.level)) continue;
      const cells: Record<string, LevelCell> = {};
      for (const [k, v] of Object.entries(r.cells)) {
        if (Array.isArray(v)) {
          if (v.length)
            cells[srdColumnId(k)] = v.map((x) => {
              const id = typeof x === 'string' ? x : x.id;
              const link: LevelLink = { id: srdPageId(id), label: name(id) ?? id };
              if (typeof x !== 'string' && x.note) link.note = x.note;
              return link;
            });
        } else if (typeof v === 'number') {
          if (Number.isFinite(v)) cells[srdColumnId(k)] = v;
        } else if (v.trim() !== '' && !/^[—–-]$/.test(v.trim())) cells[srdColumnId(k)] = v;
      }
      if (Object.keys(cells).length) rows.push({ level: r.level, cells });
    }
    const levels: Levels = { title: t.title ?? '', first: t.first, last: t.last, columns, rows };
    return blockNode({ id: `${pageId}-levels`, kind: 'levels', levels });
  };

  const planned: Planned[] = [];
  const areaOf = new Map<SrdId, ShelfArea>();
  const iconOf = new Map<SrdId, string>();
  const make = (srdId: SrdId, parent: SrdId | null, input: { title: string; order: number; icon: string; area: ShelfArea | null; isTemplate?: boolean; aliases?: string[]; content: DocNode[]; kinds?: SrdTemplateSpec[] }) => {
    const id = srdPageId(srdId);
    const page: Page = {
      ...newPage({ id, parentId: parent === null ? null : srdPageId(parent), order: input.order, now, title: input.title, icon: input.icon, area: input.area, isTemplate: input.isTemplate ?? false }),
      aliases: cleanAliases(input.aliases ?? [], input.title),
      content: docOf(input.content),
      kindIds: (input.kinds ?? []).map((t) => srdPageId(t.id)),
    };
    const had = ruleBlockIds(page.content);
    page.origin = { source: SRD_SOURCE, id: srdId, hash: srdPageHash(page), ...(had.length ? { had } : {}) };
    planned.push({ srdId, parent, page });
    if (input.area) areaOf.set(srdId, input.area);
    iconOf.set(srdId, input.icon);
    return page;
  };

  // 1. Gliederungsseiten und Einzelseiten (Wurzeln zuerst, damit Bereich und Symbol bekannt sind).
  const structPages: SrdStructurePage[] = [...structure.groups, ...structure.pages];
  for (const s of structPages) {
    const content = srdBlocksToDoc(s.body, name);
    if (s.fieldSets) {
      for (const fs of structure.fieldSets) {
        const stats: Stats = { title: fs.name, define: true, def: null, fields: fs.fields.map(srdStatField), values: {} };
        if (fs.layout) stats.layout = srdStatLayout(fs.layout);
        content.push(blockNode({ id: `srd521-fs-${fs.id.split(':')[2] ?? ''}`, kind: 'stats', stats }));
      }
    }
    make(s.id, s.parent, { title: s.name, order: s.order, icon: s.icon, area: AREA[s.area], content });
  }

  // 2. Einträge. Bereich und Symbol folgen der übergeordneten Seite (Regel-Einträge können unter Regel-Einträgen stehen).
  const parentOf = new Map<SrdId, SrdId>(entries.map((e) => [e.id, e.parent]));
  const resolveArea = (id: SrdId, seen = new Set<SrdId>()): ShelfArea => {
    const known = areaOf.get(id);
    if (known) return known;
    const p = parentOf.get(id);
    if (!p || seen.has(id)) return 'rules';
    seen.add(id);
    return resolveArea(p, seen);
  };
  const resolveIcon = (id: SrdId, seen = new Set<SrdId>()): string => {
    const known = iconOf.get(id);
    if (known) return known;
    const p = parentOf.get(id);
    if (!p || seen.has(id)) return 'file';
    seen.add(id);
    return resolveIcon(p, seen);
  };

  // Regelbausteine (Format 2): je Seite; eingebettete (Merkmale einer Spezies) stehen nach dem Absatz ihres Merkmals.
  const rulesOf = new Map<string, SrdRuleBlockOut[]>();
  for (const e of entries) for (const b of srdRuleBlocks(e)) rulesOf.set(b.pageId, [...(rulesOf.get(b.pageId) ?? []), b]);
  const headRules = (pageId: string): DocNode[] => (rulesOf.get(pageId) ?? []).filter((b) => b.slug === undefined).map(ruleBlockNode);
  const traitRules = (pageId: string, trait: string): DocNode[] => (rulesOf.get(pageId) ?? []).filter((b) => b.trait === trait).map(ruleBlockNode);

  for (const e of entries) {
    const what = e.category === 'equipment' ? { category: e.category, kind: e.kind } : { category: e.category };
    const kinds = templatesFor(what);
    const area = resolveArea(e.parent);
    const icon = kinds[0]?.icon ?? resolveIcon(e.parent);
    const pageId = srdPageId(e.id);
    const fs = setFor(what);
    const stats = statsBlock(pageId, fs, e);
    // Mit Abschnitten aus dem Eintrag (Wesen): Werte und Abschnitte stehen zusammen im Wertekasten.
    const content: DocNode[] = framesEntries(fs) && stats[0] ? [statblockNode(stats[0], sectionDocs(fs.layout, e))] : [...stats];
    content.push(...headRules(pageId));
    if (e.category === 'classes') content.push(levelsBlock(pageId, e.table));
    // Verweiszeilen (fest lesbare Form, siehe FORMAT.md § 3).
    if (e.category === 'spells' && e.classes.length) content.push(refsLine(L.spellClasses, e.classes.map((id) => ({ id })), name));
    if (e.category === 'backgrounds') content.push(refsLine(L.backgroundFeat, [e.feat], name));
    // Waffen: Eigenschaften und Meisterschaft stehen schon als Verweiszeilen im Text (mit Reichweite wie gedruckt).
    content.push(...srdBlocksToDoc(e.body, name));
    if (e.category === 'species' && e.traits.length) {
      content.push(heading2(L.speciesTraits));
      for (const t of e.traits) {
        const [first, ...rest] = srdTextItemsToDoc([t], name);
        if (first) content.push(first);
        content.push(...traitRules(pageId, t.name), ...rest);
      }
    }
    if (e.category === 'classes' && e.multiclass.length) content.push(heading2(L.multiclass), ...srdBlocksToDoc(e.multiclass, name));
    make(e.id, e.parent, { title: e.name, order: e.order, icon, area, aliases: [e.nameEn, ...(e.aliases ?? [])], content, kinds });
    if (e.category === 'classes') planClassParts(e, area);
  }

  // 3. Teile einer Klasse als Unterseiten: Merkmale, dann Unterklassen (1000 + i), dann die Zauberliste (2000).
  function planClassParts(c: SrdClass, area: ShelfArea): void {
    const feature = (f: SrdFeature, parent: SrdId) => {
      const kinds = templatesFor({ part: 'feature' });
      const pageId = srdPageId(f.id);
      make(f.id, parent, {
        title: f.name, order: f.order, icon: kinds[0]?.icon ?? 'file', area, aliases: [f.nameEn], kinds,
        content: [...statsBlock(pageId, setFor({ part: 'feature' }), f), ...headRules(pageId), ...srdBlocksToDoc(f.body, name)],
      });
    };
    for (const f of c.features) feature(f, c.id);
    c.subclasses.forEach((s: SrdSubclass, i) => {
      const kinds = templatesFor({ part: 'subclass' });
      const pageId = srdPageId(s.id);
      const content: DocNode[] = [...statsBlock(pageId, setFor({ part: 'subclass' }), s), ...headRules(pageId)];
      if (s.table) content.push(levelsBlock(pageId, s.table));
      if (s.summary) content.push(para(inlineNodes([{ type: 'i', text: s.summary }], name)));
      content.push(...srdBlocksToDoc(s.body, name));
      make(s.id, c.id, { title: s.name, order: 1000 + i, icon: kinds[0]?.icon ?? 'file', area, aliases: [s.nameEn], kinds, content });
      for (const f of s.features) feature(f, s.id);
    });
    if (c.spellList) {
      const l: SrdSpellList = c.spellList;
      const kinds = templatesFor({ part: 'spellList' });
      const pageId = srdPageId(l.id);
      const content: DocNode[] = [...statsBlock(pageId, setFor({ part: 'spellList' }), l)];
      for (const g of [...l.byLevel].sort((a, b) => a.level - b.level)) {
        if (g.spells.length) content.push(refsLine(g.level === 0 ? L.cantrips : L.spellLevel.replace('{n}', String(g.level)), g.spells.map((id) => ({ id })), name));
      }
      make(l.id, c.id, { title: l.name, order: 2000, icon: kinds[0]?.icon ?? 'sparkles', area, aliases: [l.nameEn], kinds, content });
    }
  }

  // 4. Leere Vorlagen aus denselben Bausteinen (die eine Ausnahme von „keine mitgelieferten Vorlagen“ – nur hier).
  structure.templates.forEach((t, i) => {
    const pageId = srdPageId(t.id);
    const fs = t.fieldSet ? structure.fieldSets.find((x) => x.id === t.fieldSet) ?? null : null;
    const stats = statsBlock(pageId, fs, null);
    const kinds = fs?.layout?.sections ?? [];
    // Vorlage mit Abschnitten: ein leerer Wertekasten mit diesen Abschnitten (Überschrift und ein leerer Absatz je Art).
    const content: DocNode[] =
      t.sections && kinds.length && stats[0]
        ? [statblockNode(stats[0], t.sections.flatMap((key) => {
            const kind = kinds.find((k) => k.key === key);
            return kind ? sectionNodes(kind) : [];
          }))]
        : [...stats];
    const rule = srdTemplateRuleBlock(t);
    if (rule) content.push(ruleBlockNode(rule));
    if (t.levels) content.push(levelsBlock(pageId, { ...t.levels, title: '' }));
    content.push(...srdBlocksToDoc(t.body, name));
    make(t.id, t.parent, { title: t.name, order: i, icon: t.icon, area: null, isTemplate: true, content });
  });

  return reconcile(planned, existing, imported, now, opts, structure);
}

/** Abgleich mit dem Bestand: neu, auffrischen, unberührt lassen. */
function reconcile(
  planned: Planned[],
  existingPages: Iterable<Page>,
  imported: readonly SrdId[],
  now: number,
  opts: SrdImportOptions,
  structure: SrdStructure,
): SrdImportPlan {
  const existing = new Map<string, Page>();
  for (const p of existingPages) existing.set(p.id, p);
  const known = new Set(imported);
  /** Felder, die erst mit der Anordnung dazukamen – nur sie trägt „Anordnung ergänzen“ nach. */
  const withLayout = new Set(structure.fieldSets.flatMap((fs) => fs.fields.filter((f) => f.withLayout).map((f) => srdFieldId(f.key))));
  const counts: Record<SrdPlanStatus, number> = { new: 0, restored: 0, updated: 0, same: 0, edited: 0, trashed: 0, missing: 0 };
  const byArea: Record<SrdPlanArea, number> = { party: 0, bestiary: 0, items: 0, spells: 0, rules: 0, templates: 0 };
  const edited: string[] = [];
  const layoutOffer: string[] = [];
  let statblocks = 0;
  const out: Page[] = [];
  /** Seiten, die nach dem Übernehmen sichtbar da sind (lebend, nicht im Papierkorb). */
  const alive = new Set<string>();
  for (const p of existing.values()) if (p.deletedAt === null) alive.add(p.id);
  const create: Planned[] = [];

  for (const pl of planned) {
    const p = pl.page;
    byArea[p.isTemplate ? 'templates' : (p.area ?? 'rules')]++;
    const cur = existing.get(p.id);
    if (!cur) {
      if (known.has(pl.srdId) && !opts.restoreMissing) {
        counts.missing++;
        continue;
      }
      counts[known.has(pl.srdId) ? 'restored' : 'new']++;
      create.push(pl);
      alive.add(p.id);
      continue;
    }
    if (cur.deletedAt !== null) {
      counts.trashed++;
      continue;
    }
    if (cur.origin?.id !== pl.srdId || !untouchedSinceImport(cur)) {
      const offer = cur.origin?.id === pl.srdId ? layoutOffers(cur, p, withLayout) : [];
      for (const o of offer) if (!layoutOffer.includes(o.name)) layoutOffer.push(o.name);
      if (offer.length && opts.addLayout) {
        // Nur die Feldlisten bekommen ihre Anordnung dazu; Prüfsumme bleibt alt – die Seite bleibt „verändert“.
        const merged = new Map(offer.map((o) => [o.id, o.stats]));
        counts.updated++;
        out.push({ ...cur, content: mergeDefines(cur.content, merged), tabs: cur.tabs.map((t) => ({ ...t, content: mergeDefines(t.content, merged) })), updatedAt: now });
        continue;
      }
      counts.edited++;
      edited.push(cur.id);
      continue;
    }
    if (cur.origin.hash === p.origin?.hash) {
      counts.same++;
      continue;
    }
    counts.updated++;
    // Gezählt werden Wesen, nicht die Vorlage „Wesen“, die ebenfalls einen Rahmen bekommt.
    if (!p.isTemplate && !hasStatblock(cur.content) && hasStatblock(p.content)) statblocks++;
    // Aufgefrischt wird nur, was aus dem Datenstand kommt; Stelle, Symbol, Ausblenden, Banner … bleiben bei ihm – auch
    // die Arten: sie werden nur beim Anlegen gesetzt, eine entfernte Art kommt nie wieder.
    out.push({ ...cur, title: p.title, aliases: p.aliases, content: p.content, tabs: p.tabs, blocks: p.blocks, origin: p.origin, updatedAt: now });
  }

  // Neue Seiten: steht die übergeordnete Seite nicht (mehr) da, rücken sie zur nächsten vorhandenen hinauf.
  const plannedParent = new Map(planned.map((pl) => [pl.page.id, pl.parent === null ? null : srdPageId(pl.parent)]));
  const liveParent = (id: string | null): string | null => {
    const seen = new Set<string>();
    let cur = id;
    while (cur !== null && !alive.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = plannedParent.get(cur) ?? null;
    }
    return cur !== null && alive.has(cur) ? cur : null;
  };
  // Oberste Seiten kommen hinter das, was im Bereich schon steht.
  const topOrder = new Map<Section, number>();
  for (const p of existing.values()) {
    if (p.deletedAt !== null || p.parentId !== null) continue;
    const s = sectionOf(p);
    topOrder.set(s, Math.max(topOrder.get(s) ?? -Infinity, p.order));
  }
  const templateIds = new Set(structure.templates.map((t) => srdPageId(t.id)));
  for (const pl of create) {
    const parentId = liveParent(pl.page.parentId);
    let page: Page = { ...pl.page, parentId };
    // Arten nur auf Vorlagen, die es nach dem Übernehmen gibt.
    page.kindIds = page.kindIds.filter((k) => !templateIds.has(k) || alive.has(k));
    if (parentId === null) {
      const base = topOrder.get(sectionOf(page));
      if (base !== undefined && Number.isFinite(base)) page = { ...page, order: base + 1 + page.order };
    }
    out.push(page);
  }

  // Verweise, deren Ziel weder geplant noch vorhanden ist (beim echten Datenstand 0).
  const targets = new Set([...planned.map((pl) => pl.page.id), ...existing.keys()]);
  let unresolved = 0;
  for (const pl of planned) for (const id of linkTargets(pl.page.content)) if (!targets.has(id)) unresolved++;

  const importedNext = new Set(imported);
  for (const pl of planned) if (alive.has(pl.page.id) || existing.has(pl.page.id)) importedNext.add(pl.srdId);
  return { pages: out, report: { counts, byArea, edited, unresolved, statblocks, layoutOffer }, imported: [...importedNext].sort() };
}

const hasStatblock = (n: DocNode): boolean => n.type === STATBLOCK || (n.content ?? []).some(hasStatblock);

const statsData = (n: DocNode): { id: string; stats: Stats } | null => {
  if (n.type !== 'wwBlock') return null;
  const d = n.attrs?.['data'] as BlockData | undefined;
  return d?.kind === 'stats' ? { id: d.id, stats: d.stats } : null;
};

const defineBlocks = (doc: DocNode, into: Map<string, Stats> = new Map()): Map<string, Stats> => {
  const b = statsData(doc);
  if (b?.stats.define) into.set(b.id, b.stats);
  doc.content?.forEach((c) => defineBlocks(c, into));
  return into;
};

/**
 * Feldlisten einer veränderten Seite, denen die geplante Anordnung fehlt (gleiche Block-Kennung, irgendwo auf der
 * Seite): je Block der nachgetragene Stand (`mergeFieldSetLayout`) und der Name der Feldliste.
 */
function layoutOffers(cur: Page, planned: Page, added: ReadonlySet<string>): { id: string; name: string; stats: Stats }[] {
  const wanted = defineBlocks(planned.content);
  const have = new Map<string, Stats>();
  for (const d of [cur.content, ...cur.tabs.map((t) => t.content)]) defineBlocks(d, have);
  const out: { id: string; name: string; stats: Stats }[] = [];
  for (const [id, plan] of wanted) {
    const mine = have.get(id);
    if (!plan.layout || !mine || mine.layout) continue;
    const next = mergeFieldSetLayout(mine, plan, added);

    if (next) out.push({ id, name: plan.title || mine.title, stats: next });
  }
  return out;
}

/** Ersetzt nur die Daten der genannten Feldlisten; jeder andere Knoten bleibt dasselbe Objekt. */
function mergeDefines(n: DocNode, merged: ReadonlyMap<string, Stats>): DocNode {
  const b = statsData(n);
  const next = b ? merged.get(b.id) : undefined;
  if (b && next && n.attrs) return { ...n, attrs: { ...n.attrs, data: { ...(n.attrs['data'] as object), stats: next } } };
  if (!n.content) return n;
  let changed = false;
  const content = n.content.map((c) => {
    const m = mergeDefines(c, merged);
    if (m !== c) changed = true;
    return m;
  });
  return changed ? { ...n, content } : n;
}

/** Ziele aller Verweise eines Textes: `pageLink` und Verweis-Zellen in Stufen-Blöcken. */
function linkTargets(doc: DocNode): string[] {
  const out: string[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'pageLink' && typeof n.attrs?.['id'] === 'string') out.push(n.attrs['id']);
    const b = n.type === 'wwBlock' ? (n.attrs?.['data'] as BlockData | undefined) : undefined;
    if (b?.kind === 'levels') for (const r of b.levels.rows) for (const c of Object.values(r.cells)) if (Array.isArray(c)) out.push(...c.map((l) => l.id));
    n.content?.forEach(visit);
  };
  visit(doc);
  return out;
}

/** Kennungen früherer Übernahmen: gemerkte Einstellung und Herkunft der vorhandenen Seiten. */
export function knownSrdIds(setting: unknown, pages: Iterable<Page>): SrdId[] {
  const ids = new Set<SrdId>(Array.isArray(setting) ? setting.filter((x): x is string => typeof x === 'string' && x !== '') : []);
  for (const p of pages) if (p.origin?.source === SRD_SOURCE) ids.add(p.origin.id);
  return [...ids].sort();
}

/** „1.651 neu, 3 aufgefrischt, 12 unverändert gelassen, weil von dir geändert“ – nur, was vorkommt. */
export function srdResultText(c: Record<SrdPlanStatus, number>): string {
  const n = (x: number) => x.toLocaleString('de-DE');
  const parts: string[] = [];
  if (c.new + c.restored) parts.push(`${n(c.new + c.restored)} neu`);
  if (c.updated) parts.push(`${n(c.updated)} aktualisiert`);
  if (c.edited) parts.push(`${n(c.edited)} unverändert gelassen, weil von dir geändert`);
  if (c.same) parts.push(`${n(c.same)} schon aktuell`);
  if (c.trashed) parts.push(`${n(c.trashed)} im Papierkorb gelassen`);
  if (c.missing) parts.push(`${n(c.missing)} gelöschte nicht wieder angelegt`);
  return parts.length ? parts.join(', ') : 'nichts zu tun';
}

/** Was eine Übernahme bringt, je Bereich: „Bestiarium: 345 Seiten“ – leere Bereiche fehlen. */
export function srdComingLines(byArea: Record<SrdPlanArea, number>, names: Record<SrdPlanArea, string>): string[] {
  const order: SrdPlanArea[] = ['rules', 'bestiary', 'spells', 'items', 'party', 'templates'];
  return order
    .filter((a) => byArea[a] > 0)
    .map((a) => `${names[a]}: ${byArea[a].toLocaleString('de-DE')} ${a === 'templates' ? (byArea[a] === 1 ? 'leere Vorlage' : 'leere Vorlagen') : byArea[a] === 1 ? 'Seite' : 'Seiten'}`);
}

/** Schon einmal übernommen? Dann zeigt der Dialog, was sich ändert, statt was kommt. */
export function srdIsReimport(c: Record<SrdPlanStatus, number>): boolean {
  return c.updated + c.same + c.edited + c.trashed + c.missing > 0;
}

/** Ist etwas zu tun (neu anlegen, auffrischen oder eine Anordnung anbieten)? */
export function srdHasWork(c: Record<SrdPlanStatus, number>, offers = 0): boolean {
  return c.new + c.restored + c.updated + offers > 0;
}

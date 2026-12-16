/**
 * Einfüge-Import, Abbildung auf Seitenentwürfe (KERN-B). Vertrag: docs/einfuege-import.md § 3.
 *
 * `buildPasteContext(pages, makeId, now, near?)`: liest Feldlisten des SRD (Block `srd521-fs-<key>` mit `define`) aus der
 * Kampagne. `entryToPages(entry, ctx)`: TipTap-Dokument wie srdImport (Werte-Block oben, gebunden an die Feldliste;
 * Regelbaustein(e); Stufen-Block aus einer Stufentabelle; Text; Abschluss-Absatz), Unterseiten für Merkmale von Klasse
 * und Unterklasse, Ziel-Vorschlag mit Alternativen und Doppel-Prüfung. Nichts wird an vorhandenen Seiten geändert.
 */
import { AREA_INFO } from './areas';
import { blockSources, type BlockData } from './blocks';
import { dropDerived } from './formula';
import type { LevelCell, LevelColumn, LevelLink, LevelRow, Levels } from './levels';
import { cloneJson } from './pages';
import {
  blockTexts, headerOf, inferRules, inlineText, levelOfCell, nameKey, PASTE_VALUE_LABELS, pagesNamed, splitList, uniquePage,
} from './pasteRules';
import type {
  InferredPart, PasteBlock, PasteChoice, PasteContext, PasteDraftSet, PasteDuplicate, PasteEntry, PasteFieldSet, PasteFieldSetKey, PasteHint,
  PasteInference, PasteInline, PasteKind, PasteTarget, PasteValue, PageDraft,
} from './pasteTypes';
import { srdFieldId, srdNameSlug } from './srdFormat';
import { ruleBlockNode } from './srdRules';
import type { StatValue, Stats } from './stats';
import type { DocNode, Page, ShelfArea, SidebarBlock } from './types';

// ---------------------------------------------------------------- Kontext

const FIELD_SET_KEYS: readonly PasteFieldSetKey[] = ['spell', 'item', 'feature', 'species', 'background', 'feat', 'class'];

/** Feldlisten des SRD in lebenden Seiten (erste gewinnt); Seiten im Papierkorb zählen nicht. */
export function buildPasteContext(
  pages: readonly Page[],
  makeId: () => string,
  now: number,
  near?: PasteContext['near'],
): PasteContext {
  const fieldSets: Partial<Record<PasteFieldSetKey, PasteFieldSet>> = {};
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const b of blockSources(p)) {
      if (b.kind !== 'stats' || !b.stats.define) continue;
      const key = FIELD_SET_KEYS.find((k) => b.id === `srd521-fs-${k}`);
      if (key && !fieldSets[key]) fieldSets[key] = { ref: { page: p.id, key: b.id }, fields: cloneJson(b.stats.fields) };
    }
  }
  return { pages, fieldSets, makeId, now, ...(near ? { near } : {}) };
}

// ---------------------------------------------------------------- Gliederung → TipTap

type Mark = { type: string };

function marksOf(x: PasteInline): Mark[] {
  const m: Mark[] = [];
  if (x.b) m.push({ type: 'bold' });
  if (x.i) m.push({ type: 'italic' });
  return m;
}

const textNode = (text: string, marks: Mark[]): DocNode => (marks.length ? { type: 'text', text, marks } : { type: 'text', text });

/** Stücke im Fluss: leere fallen weg, gleich ausgezeichnete Nachbarn werden eins. */
function inlineNodes(c: readonly PasteInline[]): DocNode[] {
  const out: DocNode[] = [];
  for (const x of c) {
    if (x.text === '') continue;
    const n = textNode(x.text, marksOf(x));
    const last = out[out.length - 1];
    if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) out[out.length - 1] = { ...last, text: `${last.text ?? ''}${x.text}` };
    else out.push(n);
  }
  return out;
}

const para = (content: DocNode[]): DocNode => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const cell = (type: 'tableHeader' | 'tableCell', content: DocNode[]): DocNode => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [para(content)] });

/** Gliederung → TipTap-Knoten (Abbildung wie srdBlocksToDoc: h1 wird Ebene 2, h5/h6 werden Ebene 4; fett/kursiv als Marken). */
export function pasteBlocksToDoc(blocks: readonly PasteBlock[]): DocNode[] {
  const out: DocNode[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'p':
        out.push(para(inlineNodes(b.c)));
        break;
      case 'h': {
        const level = b.level === 1 ? 2 : b.level >= 5 ? 4 : b.level;
        const content = inlineNodes(b.c);
        out.push(content.length ? { type: 'heading', attrs: { level }, content } : { type: 'heading', attrs: { level } });
        break;
      }
      case 'ul':
      case 'ol':
        if (!b.items.length) break;
        out.push({
          type: b.type === 'ul' ? 'bulletList' : 'orderedList',
          ...(b.type === 'ol' ? { attrs: { start: 1 } } : {}),
          content: b.items.map((it) => {
            const inner = pasteBlocksToDoc(it);
            if (inner[0]?.type !== 'paragraph') inner.unshift({ type: 'paragraph' });
            return { type: 'listItem', content: inner };
          }),
        });
        break;
      case 'table': {
        const rows = [...(b.head ? [b.head] : []), ...b.rows];
        if (!rows.length) break;
        if (b.caption) out.push(para([textNode(b.caption, [{ type: 'bold' }])]));
        const width = Math.max(1, ...rows.map((r) => r.length));
        out.push({
          type: 'table',
          content: rows.map((r, i) => {
            const type = b.head && i === 0 ? 'tableHeader' : 'tableCell';
            const cells = r.map((c) => cell(type, inlineNodes(c)));
            while (cells.length < width) cells.push(cell(type, []));
            return { type: 'tableRow', content: cells };
          }),
        });
        break;
      }
    }
  }
  return out;
}

/** Am Ende steht immer ein leerer Absatz zum Weiterschreiben (sonst ergänzt ihn der Editor beim ersten Öffnen). */
function docOf(nodes: DocNode[]): DocNode {
  const content = [...nodes];
  const last = content[content.length - 1];
  if (last?.type !== 'paragraph' || last.content?.length) content.push({ type: 'paragraph' });
  return { type: 'doc', content };
}

const blockNode = (data: BlockData): DocNode => ({ type: 'wwBlock', attrs: { data } });

// ---------------------------------------------------------------- Werte

const FIELD_SET_NAMES: Record<PasteFieldSetKey, string> = {
  spell: 'Zauber (5E)', item: 'Gegenstand (5E)', feature: 'Merkmal (5E)', species: 'Spezies (5E)', background: 'Hintergrund (5E)', feat: 'Talent (5E)', class: 'Klasse (5E)',
};

/** Werte-Block (gebunden an die Feldliste) oder – ohne Feldliste – Felder in der Seitenleiste. Nichts geht verloren. */
function valuesOut(pageId: string, key: PasteFieldSetKey | null, values: readonly PasteValue[], ctx: PasteContext, kind: PasteKind, hints: PasteHint[]): { nodes: DocNode[]; blocks: SidebarBlock[] } {
  if (!values.length) return { nodes: [], blocks: [] };
  const fs = key ? ctx.fieldSets[key] : undefined;
  const leftover: PasteValue[] = [];
  const nodes: DocNode[] = [];
  if (fs) {
    const vals: Record<string, StatValue> = {};
    for (const v of values) {
      const field = fs.fields.find((f) => f.id === srdFieldId(v.key));
      if (!field) {
        leftover.push(v);
        continue;
      }
      if (field.type === 'number' && typeof v.value === 'string') {
        const n = Number(v.value.replace(',', '.'));
        if (Number.isFinite(n) && v.value.trim() !== '') vals[field.id] = n;
        else vals[field.id] = v.value;
      } else if (field.type !== 'number' && typeof v.value === 'number') vals[field.id] = String(v.value);
      else vals[field.id] = v.value;
    }
    const fields = cloneJson(fs.fields);
    const stats: Stats = dropDerived({ title: '', def: fs.ref, fields, values: vals }, fields);
    nodes.push(blockNode({ id: `${pageId}-stats`, kind: 'stats', stats }));
  } else {
    leftover.push(...values);
    if (key) hints.push({ code: 'fieldset-missing', text: `Feldliste „${FIELD_SET_NAMES[key]}“ fehlt in der Kampagne – die Werte stehen als Felder in der Seitenleiste.` });
  }
  const blocks: SidebarBlock[] = leftover.length
    ? [{
        id: `${pageId}-fields`,
        kind: 'fields',
        rows: leftover.map((v, i) => ({
          id: `${pageId}-f${i}`,
          name: kind === 'class' && v.key === 'starting-equipment' ? 'Anfangsausrüstung' : PASTE_VALUE_LABELS[v.key],
          value: typeof v.value === 'object' ? `${v.value.cur}/${v.value.max}` : String(v.value),
        })),
      }]
    : [];
  return { nodes, blocks };
}

// ---------------------------------------------------------------- Vorlagen und Symbole

const TEMPLATE_OF: Record<PasteKind | 'feature', string | null> = {
  spell: 'srd521-template-spell', item: 'srd521-template-item', class: 'srd521-template-class', subclass: 'srd521-template-subclass',
  species: 'srd521-template-species', background: 'srd521-template-background', feat: 'srd521-template-feat', feature: 'srd521-template-feature', page: null,
};
const ICON_OF: Record<PasteKind | 'feature', string> = {
  spell: 'sparkles', item: 'gem', class: 'swords', subclass: 'shield', species: 'users', background: 'scroll', feat: 'star', feature: 'star', page: 'file',
};
const FIELD_SET_OF: Record<PasteKind | 'feature', PasteFieldSetKey | null> = {
  spell: 'spell', item: 'item', class: 'class', subclass: null, species: 'species', background: 'background', feat: 'feat', feature: 'feature', page: null,
};

function templateFor(ctx: PasteContext, kind: PasteKind | 'feature'): { kindIds: string[]; icon: string } {
  const id = TEMPLATE_OF[kind];
  const t = id ? ctx.pages.find((p) => p.id === id && p.isTemplate && p.deletedAt === null) : undefined;
  return { kindIds: t ? [t.id] : [], icon: t?.icon || ICON_OF[kind] };
}

// ---------------------------------------------------------------- Ziel

/** Bereich, in den eine Art gehört (`page`: keiner fest). */
export const AREA_OF_KIND: Record<PasteKind, ShelfArea | null> = {
  spell: 'spells', item: 'items', class: 'rules', subclass: 'rules', species: 'rules', background: 'rules', feat: 'rules', page: null,
};

const live = (ctx: PasteContext, id: string): Page | undefined => ctx.pages.find((p) => p.id === id && p.deletedAt === null && !p.isTemplate);

/** Pfad zur Anzeige: „Regelwerk › Klassen › Barbar“. */
export function targetLabel(pages: readonly Page[], area: ShelfArea, parentId: string | null): string {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const chain: string[] = [];
  const seen = new Set<string>();
  for (let cur = parentId === null ? undefined : byId.get(parentId); cur && !seen.has(cur.id); cur = cur.parentId === null ? undefined : byId.get(cur.parentId)) {
    seen.add(cur.id);
    chain.unshift(cur.title.trim() || 'Ohne Titel');
  }
  return [AREA_INFO[area].name, ...chain].join(' › ');
}

/** Gruppe nach SRD-Kennung (wenn sie lebt) oder nach Titel im Bereich (optional unter einer Elternseite). */
function group(ctx: PasteContext, area: ShelfArea, srdId: string | null, title: string, under?: string): Page | undefined {
  const bySrd = srdId ? live(ctx, srdId) : undefined;
  if (bySrd && bySrd.area === area) return bySrd;
  const hits = pagesNamed(ctx.pages, area, title);
  return (under ? hits.find((p) => p.parentId === under) : undefined) ?? hits[0];
}

const hasRuleVariant = (p: Page, variant: string): boolean =>
  blockSources(p).some((b) => b.kind === 'rule' && b.rule.variant === variant);

const ITEM_GROUPS: [RegExp, string, string][] = [
  [/wondrous|wundersam/i, 'srd521-group-magic-items-wondrous', 'Wundersame Gegenstände'],
  [/\bring\b/i, 'srd521-group-magic-items-ring', 'Ringe'],
  [/potion|trank/i, 'srd521-group-magic-items-potion', 'Tränke'],
  [/zauberstab|\bwand\b/i, 'srd521-group-magic-items-wand', 'Zauberstäbe'],
  [/staff|\bstab\b/i, 'srd521-group-magic-items-staff', 'Stäbe'],
  [/\brod\b|zepter/i, 'srd521-group-magic-items-rod', 'Zepter'],
  [/scroll|schriftrolle/i, 'srd521-group-magic-items-scroll', 'Schriftrollen'],
  [/armou?r|rüstung/i, 'srd521-group-magic-items-armor', 'Rüstungen'],
  [/weapon|waffe/i, 'srd521-group-magic-items-weapon', 'Waffen'],
];

const FEAT_GROUPS: Record<string, [string, string]> = {
  origin: ['srd521-group-feats-origin', 'Herkunftstalente'],
  general: ['srd521-group-feats-general', 'Allgemeine Talente'],
  'fighting-style': ['srd521-group-feats-fighting-style', 'Kampfstil-Talente'],
  'epic-boon': ['srd521-group-feats-epic-boon', 'Epische-Gabe-Talente'],
};

/** Name einer Unterklassen-Sammelseite („Kämpfer-Unterklasse“, Zweitname „Fighter Subclass“). */
const COLLECTION_NAME = /(?:\bsubclass|-?unterklasse)$/iu;

/**
 * Klasse zu einem Namen (Titel oder Zweitname, Seiten mit Klassen-Baustein zuerst) und ihre Unterklassen-Sammelseite:
 * eine lebende Unterseite der Klasse, deren Titel oder Zweitname auf „Subclass“/„-Unterklasse“ endet (beim SRD das
 * Merkmal „Kämpfer-Unterklasse“). null = keine Klasse.
 */
function classPlace(ctx: PasteContext, name: string): { cls: Page; collection: Page | undefined } | null {
  const hits = name ? pagesNamed(ctx.pages, 'rules', name) : [];
  const cls = hits.find((p) => hasRuleVariant(p, 'class')) ?? hits[0];
  if (!cls) return null;
  const collection = ctx.pages
    .filter((p) => p.parentId === cls.id && p.deletedAt === null && !p.isTemplate && p.area === 'rules')
    .sort((a, b) => a.order - b.order)
    .find((p) => [p.title, ...p.aliases].some((t) => COLLECTION_NAME.test(t.trim())));
  return { cls, collection };
}

function proposeTarget(entry: PasteEntry, inf: PasteInference, ctx: PasteContext, hints: PasteHint[]): PasteTarget {
  const make = (area: ShelfArea, parent: Page | undefined, sure: PasteTarget['sure']): PasteTarget => ({
    area, parentId: parent?.id ?? null, label: targetLabel(ctx.pages, area, parent?.id ?? null), sure,
  });
  const value = (k: PasteValue['key']) => inf.values.find((v) => v.key === k)?.value;
  switch (entry.kind) {
    case 'spell': {
      const lvl = value('spell-level');
      const g = typeof lvl === 'number' ? group(ctx, 'spells', `srd521-group-spells-${lvl}`, lvl === 0 ? 'Zaubertricks' : `${lvl}. Grad`) : undefined;
      return make('spells', g, g ? 'sure' : 'unsure');
    }
    case 'item': {
      const cat = String(value('item-category') ?? '');
      const magic = group(ctx, 'items', 'srd521-group-magic-items', 'Magische Gegenstände');
      const hit = ITEM_GROUPS.find(([re]) => re.test(cat));
      const sub = hit ? group(ctx, 'items', hit[1], hit[2], magic?.id) : undefined;
      // Untergruppe „Rüstungen“/„Waffen“ nur unter „Magische Gegenstände“ (gleiche Namen gibt es bei der Ausrüstung).
      const subOk = sub && (!magic || sub.parentId === magic.id || sub.id === hit?.[1]) ? sub : undefined;
      return make('items', subOk ?? magic, subOk ? 'sure' : 'unsure');
    }
    case 'class': {
      const g = group(ctx, 'rules', 'srd521-group-classes', 'Klassen');
      return make('rules', g, g ? 'sure' : 'unsure');
    }
    case 'subclass': {
      const name = entry.parentName ?? '';
      const at = classPlace(ctx, name);
      if (at) return make('rules', at.collection ?? at.cls, entry.parentSure === 'unsure' ? 'unsure' : 'sure');
      const g = group(ctx, 'rules', 'srd521-group-classes', 'Klassen');
      hints.push({
        code: 'parent-missing',
        text: name ? `Keine Seite der Klasse „${name}“ gefunden – Ziel ${g ? '„Klassen“' : 'oben im Regelwerk'}, bitte prüfen.` : `Keine Klasse genannt – Ziel ${g ? '„Klassen“' : 'oben im Regelwerk'}, bitte prüfen.`,
      });
      return make('rules', g, 'unsure');
    }
    case 'species': {
      const g = group(ctx, 'rules', 'srd521-group-species', 'Spezies');
      return make('rules', g, g ? 'sure' : 'unsure');
    }
    case 'background': {
      const g = group(ctx, 'rules', 'srd521-group-backgrounds', 'Hintergründe');
      return make('rules', g, g ? 'sure' : 'unsure');
    }
    case 'feat': {
      const head = inf.head?.rule;
      const cat = head?.variant === 'feat' ? head.category : 'general';
      const known = inf.head?.fields.some((f) => f.path === 'category') ?? false;
      const feats = group(ctx, 'rules', 'srd521-group-feats', 'Talente');
      const spec = FEAT_GROUPS[cat];
      const sub = known && spec ? group(ctx, 'rules', spec[0], spec[1]) : undefined;
      return make('rules', sub ?? feats, sub ? 'sure' : 'unsure');
    }
    case 'page': {
      // Überschrift einer Liste von Unterklassen: neben die Unterklassen der Klasse.
      const at = entry.listParent ? classPlace(ctx, entry.listParent) : null;
      if (at) return make('rules', at.collection ?? at.cls, 'sure');
      const near = ctx.near;
      if (near) return make(near.area, near.parentId ? live(ctx, near.parentId) : undefined, 'sure');
      return make('rules', undefined, 'unsure');
    }
  }
}

function targetsFor(entry: PasteEntry, inf: PasteInference, ctx: PasteContext, hints: PasteHint[]): { target: PasteTarget; options: PasteTarget[] } {
  const proposed = proposeTarget(entry, inf, ctx, hints);
  const near = ctx.near;
  const nearT: PasteTarget | null = near
    ? { area: near.area, parentId: near.parentId && live(ctx, near.parentId) ? near.parentId : null, label: targetLabel(ctx.pages, near.area, near.parentId && live(ctx, near.parentId) ? near.parentId : null), sure: 'sure' }
    : null;
  const own = AREA_OF_KIND[entry.kind];
  const nearFirst = nearT !== null && (own === null || own === nearT.area);
  const top: PasteTarget = { area: proposed.area, parentId: null, label: AREA_INFO[proposed.area].name, sure: 'unsure' };
  // Unterklasse: neben der Sammelseite auch die Klasse selbst zur Wahl.
  const place = entry.kind === 'subclass' || entry.listParent ? classPlace(ctx, entry.kind === 'subclass' ? entry.parentName ?? '' : entry.listParent ?? '') : null;
  const clsT: PasteTarget[] = place?.collection ? [{ area: 'rules', parentId: place.cls.id, label: targetLabel(ctx.pages, 'rules', place.cls.id), sure: 'sure' }] : [];
  const list = nearFirst ? [nearT!, proposed, ...clsT, top] : [proposed, ...clsT, ...(nearT ? [nearT] : []), top];
  const options: PasteTarget[] = [];
  for (const t of list) if (!options.some((o) => o.area === t.area && o.parentId === t.parentId)) options.push(t);
  return { target: options[0]!, options };
}

function duplicateOf(entry: PasteEntry, area: ShelfArea, ctx: PasteContext): PasteDuplicate | null {
  const hit = pagesNamed(ctx.pages, area, entry.title)[0];
  return hit ? { pageId: hit.id, title: hit.title, where: targetLabel(ctx.pages, area, hit.parentId) } : null;
}

// ---------------------------------------------------------------- Stufentabelle

/** Ist die Tabelle eine Stufentabelle (erste Spalte Stufen 1–20)? */
const isLevelTable = (b: PasteBlock): b is Extract<PasteBlock, { type: 'table' }> =>
  b.type === 'table' && b.rows.length >= 1 && b.rows.every((r) => levelOfCell(inlineText(r[0] ?? [])) !== null) && (b.head?.length ?? b.rows[0]?.length ?? 0) >= 2;

const NUMERIC = /^[+−-]?\d+(?:[.,]\d+)?$/;
const EMPTY_CELL = /^[—–-]?$/;

function levelsFrom(
  pageId: string,
  table: Extract<PasteBlock, { type: 'table' }>,
  partDrafts: readonly { name: string; id: string }[],
  hints: PasteHint[],
): Levels {
  const width = Math.max(table.head?.length ?? 0, ...table.rows.map((r) => r.length));
  const head = Array.from({ length: width }, (_x, j) => inlineText(table.head?.[j] ?? []) || `Spalte ${j + 1}`);
  const columns: LevelColumn[] = [];
  const rows: LevelRow[] = table.rows.map((r) => ({ level: levelOfCell(inlineText(r[0] ?? [])) ?? 1, cells: {} }));
  const used = new Set<string>();
  const colId = (name: string, j: number) => {
    let id = `paste-c-${srdNameSlug(name) || `spalte-${j}`}`;
    for (let n = 2; used.has(id); n++) id = `paste-c-${srdNameSlug(name) || `spalte-${j}`}-${n}`;
    used.add(id);
    return id;
  };
  for (let j = 1; j < width; j++) {
    const name = head[j]!;
    const texts = table.rows.map((r) => inlineText(r[j] ?? []));
    const filled = texts.filter((t) => !EMPTY_CELL.test(t));
    if (/class features|klassenmerkmale|^features$|^merkmale$/i.test(name)) {
      const col: LevelColumn = { id: colId(name, j), name, type: 'refs' };
      const extra: LevelColumn = { id: `${col.id}-text`, name: `${name} (ohne eigene Seite)`, type: 'text' };
      let extraUsed = false;
      texts.forEach((t, i) => {
        if (EMPTY_CELL.test(t)) return;
        const links: LevelLink[] = [];
        const rest: string[] = [];
        for (const n of splitList(t)) {
          const d = partDrafts.find((p) => nameKey(p.name) === nameKey(n));
          if (d) links.push({ id: d.id, label: d.name });
          else rest.push(n);
        }
        if (links.length) rows[i]!.cells[col.id] = links;
        if (rest.length) {
          rows[i]!.cells[extra.id] = rest.join(', ');
          extraUsed = true;
        }
      });
      columns.push(col);
      if (extraUsed) {
        columns.push(extra);
        hints.push({ code: 'field-unsure', text: `Einige Merkmale der Stufentabelle haben keine eigene Seite – sie stehen als Text in „${extra.name}“.`, at: 'levels' });
      }
      continue;
    }
    const numeric = filled.length > 0 && filled.every((t) => NUMERIC.test(t));
    const col: LevelColumn = { id: colId(name, j), name, type: numeric ? 'number' : 'text' };
    if (numeric && (/proficiency bonus|übungsbonus/i.test(name) || filled.some((t) => t.startsWith('+')))) col.sign = true;
    columns.push(col);
    texts.forEach((t, i) => {
      if (EMPTY_CELL.test(t)) return;
      const cellValue: LevelCell = numeric ? Number(t.replace('−', '-').replace(',', '.')) : t;
      rows[i]!.cells[col.id] = cellValue;
    });
  }
  // Doppelte Stufen: die erste gilt (wie srdImport), Zeilen ohne Zellen fallen weg.
  const seen = new Set<number>();
  const clean = rows.filter((r) => Object.keys(r.cells).length && !seen.has(r.level) && (seen.add(r.level), true)).sort((a, b) => a.level - b.level);
  void pageId;
  return { title: table.caption ?? '', first: 1, last: 20, columns, rows: clean };
}

/**
 * Stufen-Block einer Unterklasse (wie srdImport): Spalte „Merkmale“ mit Verweisen auf die Merkmal-Unterseiten, je
 * gedruckter Stufe eine Zeile, ab der kleinsten Stufe bis 20. null = kein Merkmal mit Stufe.
 */
function subclassLevels(entry: PasteEntry, named: readonly { name: string; id: string }[]): Levels | null {
  const col: LevelColumn = { id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' };
  const byLevel = new Map<number, LevelLink[]>();
  entry.parts.forEach((p, i) => {
    const d = named[i];
    if (p.level === null || !d) return;
    byLevel.set(p.level, [...(byLevel.get(p.level) ?? []), { id: d.id, label: d.name }]);
  });
  if (!byLevel.size) return null;
  const rows: LevelRow[] = [...byLevel.entries()].sort((a, b) => a[0] - b[0]).map(([level, links]) => ({ level, cells: { [col.id]: links } }));
  return { title: entry.title, first: rows[0]?.level ?? 1, last: 20, columns: [col], rows };
}

// ---------------------------------------------------------------- Seiten

const heading2 = (text: string): DocNode => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });

/** Verweiszeile „**Label:** A, B“ – Verweise nur auf eindeutige Seiten, sonst schlichter Text. */
function refsLine(label: string, names: readonly { name: string; id: string | null; note?: string }[]): DocNode {
  const c: DocNode[] = [textNode(`${label}: `, [{ type: 'bold' }])];
  names.forEach((n, i) => {
    if (i > 0) c.push(textNode(', ', []));
    c.push(n.id ? { type: 'pageLink', attrs: { id: n.id, label: n.name } } : textNode(n.name, []));
    if (n.note) c.push(textNode(` ${n.note}`, []));
  });
  // Nachbarn aus schlichtem Text zusammenlegen (wie ProseMirror).
  const out: DocNode[] = [];
  for (const n of c) {
    const last = out[out.length - 1];
    if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) out[out.length - 1] = { ...last, text: `${last.text ?? ''}${n.text ?? ''}` };
    else out.push(n);
  }
  return para(out);
}

/** „**Name:** Rest“ – erster Absatz eines Merkmals (wie SRD-Spezies), weitere Bausteine danach. */
function traitNodes(name: string, blocks: readonly PasteBlock[]): { first: DocNode; rest: DocNode[] } {
  const [b0, ...more] = blocks;
  const label = textNode(`${name}:`, [{ type: 'bold' }]);
  if (b0?.type === 'p') {
    // Nach dem Etikett steht genau ein Leerzeichen („**Name:** Text“), egal wie der Rest beginnt.
    const c = b0.c.map((x) => ({ ...x }));
    while (c.length && c[0]!.text.trimStart() === '') c.shift();
    if (c[0]) c[0].text = c[0].text.trimStart();
    const inner = inlineNodes(c);
    return { first: para([label, ...(inner.length ? [textNode(' ', []), ...inner] : [])]), rest: pasteBlocksToDoc(more) };
  }
  return { first: para([label]), rest: pasteBlocksToDoc(blocks) };
}

/** Etiketten der Talent-Zeile eines Hintergrunds. */
const FEAT_LABELS: ReadonlySet<string> = new Set(['feat', 'talent']);

const without = (blocks: readonly PasteBlock[], drop: ReadonlySet<number>): PasteBlock[] => blocks.filter((_b, i) => !drop.has(i));

/**
 * Ein Eintrag → Seitenentwürfe, Ziel, Doppel, Hinweise. Rein: gleiche Eingabe (und gleicher Zähler in `makeId`) →
 * gleiches Ergebnis. Vorhandene Seiten werden nur gelesen.
 */
export function entryToPages(entry: PasteEntry, ctx: PasteContext): PasteDraftSet {
  const inference = inferRules(entry, ctx.pages);
  const hints: PasteHint[] = [];
  const id = ctx.makeId();
  const tpl = templateFor(ctx, entry.kind);
  const val = valuesOut(id, FIELD_SET_OF[entry.kind], inference.values, ctx, entry.kind, hints);
  const content: DocNode[] = [...val.nodes];
  const head = inference.head ? [ruleBlockNode({ blockId: `${id}-rule`, rule: inference.head.rule })] : [];
  const drafts: PageDraft[] = [];
  const top: PageDraft = { id, parentDraft: null, order: 0, title: entry.title, icon: tpl.icon, content: { type: 'doc' }, blocks: val.blocks, kindIds: tpl.kindIds, aliases: [] };
  drafts.push(top);
  const consumed = new Set(inference.consumed);

  switch (entry.kind) {
    case 'spell': {
      const sp = inference.spell;
      const drop = new Set(sp?.consumed ?? []);
      if (sp?.classes.length) content.push(refsLine('Klassen', sp.classes.map((name) => ({ name, id: uniquePage(ctx.pages, 'rules', name) }))));
      content.push(...pasteBlocksToDoc(without(entry.blocks, drop)));
      break;
    }
    case 'item':
    case 'page':
      content.push(...pasteBlocksToDoc(without(entry.blocks, consumed)));
      break;
    case 'background': {
      content.push(...head);
      // Den Wert so, wie ihn die Kopfzeile liefert („**Feat:** Alert“, „**Feat**: Alert“, schlicht „Feat: Alert“).
      const featIdx = entry.blocks.findIndex((b) => {
        const h = headerOf(b, FEAT_LABELS);
        return h !== null && FEAT_LABELS.has(nameKey(h.label));
      });
      const featHeader = featIdx >= 0 ? headerOf(entry.blocks[featIdx]!, FEAT_LABELS) : null;
      if (featHeader && consumed.has(featIdx)) {
        const printed = featHeader.value.replace(/^\s*:\s*/, '').trim();
        const name = printed.replace(/\s*\([^)]*\)\s*$/, '').trim();
        const note = printed.slice(name.length).trim();
        const rule = inference.head?.rule;
        const page = rule?.variant === 'background' && rule.feat ? rule.feat.page : null;
        content.push(refsLine('Talent', [{ name, id: page, ...(note ? { note } : {}) }]));
      }
      content.push(...pasteBlocksToDoc(without(entry.blocks, consumed)));
      break;
    }
    case 'feat':
      content.push(...head, ...pasteBlocksToDoc(entry.blocks));
      break;
    case 'species': {
      content.push(...head);
      content.push(...pasteBlocksToDoc(without(entry.intro, consumed)));
      if (entry.parts.length) {
        content.push(heading2(entry.lang === 'de' ? 'Merkmale' : 'Traits'));
        const slugs = new Set<string>();
        entry.parts.forEach((p, i) => {
          const t = traitNodes(p.name, p.blocks);
          content.push(t.first);
          const ip = inference.parts.find((x) => x.part === i);
          if (ip) {
            let slug = srdNameSlug(p.name) || `merkmal-${i}`;
            for (let n = 2; slugs.has(slug); n++) slug = `${srdNameSlug(p.name) || `merkmal-${i}`}-${n}`;
            slugs.add(slug);
            content.push(ruleBlockNode({ blockId: `${id}-rule-${slug}`, rule: ip.rule.rule }));
          }
          content.push(...t.rest);
        });
      }
      break;
    }
    case 'class':
    case 'subclass': {
      content.push(...head);
      // Merkmale als Unterseiten – zuerst ihre Kennungen, damit der Stufen-Block auf sie verweisen kann.
      const partIds = entry.parts.map(() => ctx.makeId());
      const named = entry.parts.map((p, i) => ({ name: p.name, id: partIds[i]! }));
      const drop = new Set(consumed);
      if (entry.kind === 'class') {
        const ti = entry.intro.findIndex(isLevelTable);
        const table = ti >= 0 ? entry.intro[ti] : undefined;
        if (table && isLevelTable(table)) {
          content.push(blockNode({ id: `${id}-levels`, kind: 'levels', levels: levelsFrom(id, table, named, hints) }));
          drop.add(ti);
        } else if (entry.intro.some((b) => b.type === 'table' && b.rows.some((r) => levelOfCell(inlineText(r[0] ?? [])) !== null))) {
          hints.push({ code: 'table-unsure', text: 'Stufentabelle nicht sicher erkannt – sie bleibt als Tabelle im Text.', at: 'levels' });
        }
      }
      // Unterklasse: Stufen-Block wie beim SRD – je Stufe Verweise auf die Merkmal-Unterseiten.
      if (entry.kind === 'subclass') {
        const lv = subclassLevels(entry, named);
        if (lv) content.push(blockNode({ id: `${id}-levels`, kind: 'levels', levels: lv }));
      }
      content.push(...pasteBlocksToDoc(without(entry.intro, drop)));
      const feat = templateFor(ctx, 'feature');
      // Ein Kasten nach dem letzten Merkmal (höhere Überschrift ohne „Level n:“, z. B. eine Erzählung zur Unterklasse)
      // ist kein Merkmal: er bleibt als Abschnitt im Text der Seite statt einer Merkmal-Unterseite ohne Stufe.
      const lastLeveled = entry.parts.reduce((at, p, i) => (p.level !== null ? i : at), -1);
      entry.parts.forEach((p, i) => {
        const pid = partIds[i]!;
        const ip: InferredPart | undefined = inference.parts.find((x) => x.part === i);
        if (lastLeveled >= 0 && i > lastLeveled && p.level === null && !ip) {
          content.push(heading2(p.name), ...pasteBlocksToDoc(p.blocks));
          return;
        }
        const pv: PasteValue[] = p.level !== null ? [{ key: 'feature-levels', value: String(p.level), sure: 'sure', quote: `${p.level}` }] : [];
        const v = valuesOut(pid, 'feature', pv, ctx, entry.kind, hints);
        const nodes: DocNode[] = [...v.nodes, ...(ip ? [ruleBlockNode({ blockId: `${pid}-rule`, rule: ip.rule.rule })] : []), ...pasteBlocksToDoc(p.blocks)];
        drafts.push({ id: pid, parentDraft: id, order: (p.level ?? 0) * 100 + i, title: p.name, icon: feat.icon, content: docOf(nodes), blocks: v.blocks, kindIds: feat.kindIds, aliases: [] });
      });
      break;
    }
  }
  top.content = docOf(content);

  const { target, options } = targetsFor(entry, inference, ctx, hints);
  const duplicate = duplicateOf(entry, target.area, ctx);
  if (duplicate) hints.push({ code: 'duplicate', text: `Gibt es schon: ${duplicate.where} › ${duplicate.title} – überspringen oder als neue Seite anlegen.` });
  // Hinweise ohne Doppel (gleicher Text nur einmal: „Feldliste fehlt“ kommt je Merkmal).
  const all: PasteHint[] = [];
  for (const h of [...entry.hints, ...inference.hints, ...hints]) if (!all.some((x) => x.code === h.code && x.text === h.text && x.at === h.at)) all.push(h);
  void blockTexts;
  const set: PasteDraftSet = { entryKey: entry.key, kind: entry.kind, drafts, target, targetOptions: options, duplicate, inference, hints: all };
  if (entry.kind === 'subclass') set.parentName = entry.parentName;
  return set;
}

/**
 * Doppel nach der Wahl des Spielleiters: mit eigenem Titel bzw. eigenem Ziel neu gesucht (umbenannt → oft kein Doppel
 * mehr; anderer Bereich → vielleicht eins). Ohne eigene Wahl gilt das Doppel des Entwurfs. `pages` nur gelesen.
 */
export function duplicateFor(set: PasteDraftSet, choice: PasteChoice | undefined, pages: readonly Page[]): PasteDuplicate | null {
  const ownTitle = choice?.title?.trim() ?? '';
  if (!ownTitle && !choice?.target) return set.duplicate;
  const title = ownTitle || set.drafts[0]?.title || '';
  const area = (choice?.target ?? set.target).area;
  const hit = pagesNamed(pages, area, title)[0];
  return hit ? { pageId: hit.id, title: hit.title, where: targetLabel(pages, area, hit.parentId) } : null;
}

/** Ziel einer Wahl (Bereich, Elternseite) als vollständiges Ziel mit Anzeige – für die Vorschau. */
export function pasteTargetOf(pages: readonly Page[], t: Pick<PasteTarget, 'area' | 'parentId'>): PasteTarget {
  return { area: t.area, parentId: t.parentId, label: targetLabel(pages, t.area, t.parentId), sure: 'sure' };
}

/**
 * Alle Einträge eines Einfügens → Entwürfe. Wie `entryToPages` je Eintrag; dazu: steht die Klasse einer Unterklasse
 * (oder einer Unterklassen-Liste) nicht in der Kampagne, aber als Klasse im selben Text, kommt die Unterklasse unter
 * deren neue Sammelseite („Tinkerer Subclass“) bzw. unter die neue Klasse. Rein; vorhandene Seiten nur gelesen.
 */
export function entriesToPages(entries: readonly PasteEntry[], ctx: PasteContext): PasteDraftSet[] {
  const sets = entries.map((e) => entryToPages(e, ctx));
  const classes = entries
    .map((e, i) => ({ e, set: sets[i]! }))
    .filter((x) => x.e.kind === 'class' && !x.set.duplicate);
  return sets.map((set, i) => {
    const e = entries[i]!;
    const name = e.kind === 'subclass' ? e.parentName : e.kind === 'page' ? e.listParent ?? null : null;
    // Nur, wenn die Kampagne die Klasse nicht kennt (sonst gilt deren Sammelseite – auch wenn die Klasse hier als Doppel steht).
    if (!name || classPlace(ctx, name)) return set;
    const cls = classes.find((c) => nameKey(c.e.title) === nameKey(name));
    const top = cls?.set.drafts[0];
    if (!cls || !top) return set;
    const collection = cls.set.drafts.find((d) => d.parentDraft === top.id && COLLECTION_NAME.test(d.title.trim()));
    const parent = collection ?? top;
    const label = [cls.set.target.label, top.title, ...(collection ? [collection.title] : [])].join(' › ');
    const target: PasteTarget = { area: 'rules', parentId: parent.id, label, sure: 'sure' };
    const hints = set.hints.filter((h) => h.code !== 'parent-missing');
    hints.push({ code: 'field-unsure', text: `Klasse „${top.title}“ steht in diesem Text – kommt unter die neue Seite, solange sie mit angelegt wird.` });
    const options = [target, ...set.targetOptions.filter((o) => o.parentId !== target.parentId)];
    return { ...set, target, targetOptions: options, hints };
  });
}

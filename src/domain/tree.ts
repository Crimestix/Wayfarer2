import { AREA_INFO, flagsFor, SECTION_ORDER } from './areas';
import { cloneBlocks, cloneTabs, cloneJson, type IdMaker } from './pages';
import { freshInlineBlocks } from './encounter';
import type { PlacementIndex } from './placements';
import type { DropPosition, Page, Placement, Section } from './types';

/** Kinder je Eltern-ID (null = oberste Ebene), getrennt nach Bereich, ohne Papierkorb, sortiert. */
export interface TreeIndex {
  children(parentId: string | null, section: Section): Page[];
  get(id: string): Page | undefined;
}

const rootKey = (section: Section) => `#root:${section}`;

/**
 * Bereich einer Seite: Vorlagen, Geschichte, ein eigener Bereich (Gruppe, Bestiarium …) oder Welt.
 * Die Kennzeichen schließen sich aus.
 */
export function sectionOf(page: Pick<Page, 'isTemplate' | 'story' | 'area'>): Section {
  if (page.isTemplate) return 'templates';
  if (page.story) return 'story';
  return page.area ?? 'world';
}

/** Die Seite in einem Bereich – nur die Kennzeichen des Bereichs ändern sich, sonst nichts. */
export function inSection(page: Page, section: Section): Page {
  const { isTemplate, story, area } = flagsFor(section);
  return page.isTemplate === isTemplate && page.story === story && page.area === area ? page : { ...page, isTemplate, story, area };
}

export function buildTree(pages: Iterable<Page>): TreeIndex {
  const byId = new Map<string, Page>();
  const kids = new Map<string, Page[]>();
  for (const p of pages) byId.set(p.id, p);
  for (const p of byId.values()) {
    if (p.deletedAt !== null) continue;
    const parent = p.parentId === null ? undefined : byId.get(p.parentId);
    // Seiten, deren Eltern fehlen oder im Papierkorb liegen, erscheinen oben – nie verloren.
    const key = parent && parent.deletedAt === null ? parent.id : rootKey(sectionOf(p));
    const list = kids.get(key);
    if (list) list.push(p);
    else kids.set(key, [p]);
  }
  for (const list of kids.values()) list.sort(compareSiblings);
  return {
    children: (parentId, section) => kids.get(parentId === null ? rootKey(section) : parentId) ?? [],
    get: (id) => byId.get(id),
  };
}

function compareSiblings(a: Page, b: Page): number {
  if (a.order !== b.order) return a.order - b.order;
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

export function orderAfterLast(siblings: Page[]): number {
  const last = siblings[siblings.length - 1];
  return last ? last.order + 1 : 0;
}

export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return 0;
  if (before === undefined) return (after as number) - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}

/** `n` aufsteigende Plätze zwischen zwei Nachbarn. */
function ordersBetween(before: number | undefined, after: number | undefined, n: number): number[] {
  const at = (i: number): number => {
    if (before === undefined && after === undefined) return i;
    if (before === undefined) return (after as number) - n + i;
    if (after === undefined) return before + 1 + i;
    return before + ((after - before) * (i + 1)) / (n + 1);
  };
  return Array.from({ length: n }, (_, i) => at(i));
}

/** Alle Vorfahren von unten nach oben. */
export function ancestors(tree: TreeIndex, id: string): Page[] {
  const out: Page[] = [];
  const seen = new Set<string>([id]);
  let cur = tree.get(id);
  while (cur && cur.parentId !== null && !seen.has(cur.parentId)) {
    const parent = tree.get(cur.parentId);
    if (!parent) break;
    out.push(parent);
    seen.add(parent.id);
    cur = parent;
  }
  return out;
}

export function isInside(tree: TreeIndex, id: string, possibleAncestorId: string): boolean {
  return id === possibleAncestorId || ancestors(tree, id).some((a) => a.id === possibleAncestorId);
}

/** Die Seite und alle (nicht gelöschten) Nachkommen, Eltern vor Kindern. */
export function subtree(tree: TreeIndex, id: string): Page[] {
  const root = tree.get(id);
  if (!root) return [];
  const out: Page[] = [root];
  const section = sectionOf(root);
  for (let i = 0; i < out.length; i++) {
    const cur = out[i] as Page;
    out.push(...tree.children(cur.id, section));
  }
  return out;
}

/** Alle Nachkommen unabhängig vom Löschzustand (für Papierkorb-Vorgänge). */
export function subtreeAll(pages: Iterable<Page>, id: string): Page[] {
  const list = [...pages];
  const byParent = new Map<string, Page[]>();
  for (const p of list) {
    if (p.parentId === null) continue;
    const arr = byParent.get(p.parentId);
    if (arr) arr.push(p);
    else byParent.set(p.parentId, [p]);
  }
  const root = list.find((p) => p.id === id);
  if (!root) return [];
  const out: Page[] = [root];
  const seen = new Set([id]);
  for (let i = 0; i < out.length; i++) {
    for (const c of byParent.get((out[i] as Page).id) ?? []) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        out.push(c);
      }
    }
  }
  return out;
}

export interface MovePlan {
  parentId: string | null;
  order: number;
  /** Bereich, in dem die Seite danach steht. */
  section: Section;
}

/**
 * Wohin kommt eine gezogene Seite? `targetId === null` heißt: ans Ende des Bereichs.
 * Gibt null zurück, wenn der Zug unmöglich ist (z. B. in sich selbst hinein).
 */
export function planMove(
  tree: TreeIndex,
  dragId: string,
  targetId: string | null,
  position: DropPosition,
  section: Section,
): MovePlan | null {
  return planMoves(tree, [dragId], targetId, position, section)?.[0] ?? null;
}

/**
 * Wie `planMove` für mehrere Seiten auf einmal: je Seite ein Plan, sie stehen danach in dieser Reihenfolge beieinander.
 * null, wenn eine der Seiten fehlt oder das Ziel in einer von ihnen liegt – dann bewegt sich nichts.
 */
export function planMoves(
  tree: TreeIndex,
  dragIds: readonly string[],
  targetId: string | null,
  position: DropPosition,
  section: Section,
): MovePlan[] | null {
  if (dragIds.length === 0 || dragIds.some((id) => !tree.get(id))) return null;
  const dragged = new Set(dragIds);
  const plans = (parentId: string | null, to: Section, before: Page | undefined, after: Page | undefined): MovePlan[] =>
    ordersBetween(before?.order, after?.order, dragIds.length).map((order) => ({ parentId, order, section: to }));
  const atEnd = (parentId: string | null, to: Section): MovePlan[] => {
    const siblings = tree.children(parentId, to).filter((p) => !dragged.has(p.id));
    const last = siblings[siblings.length - 1];
    return plans(parentId, to, last, undefined);
  };
  if (targetId === null) return atEnd(null, section);
  const target = tree.get(targetId);
  if (!target || target.deletedAt !== null) return null;
  if (dragIds.some((id) => isInside(tree, targetId, id))) return null;
  const targetSection = sectionOf(target);
  if (position === 'inside') return atEnd(target.id, targetSection);
  const parentId = target.parentId !== null && tree.get(target.parentId)?.deletedAt === null ? target.parentId : null;
  const siblings = tree.children(parentId, targetSection).filter((p) => !dragged.has(p.id));
  const idx = siblings.findIndex((p) => p.id === target.id);
  const before = position === 'before' ? siblings[idx - 1] : target;
  const after = position === 'before' ? target : siblings[idx + 1];
  return plans(parentId, targetSection, before, after);
}

/**
 * Ausgewählte Seiten in der Reihenfolge des Baums. Seiten, die in einer ebenfalls ausgewählten Seite liegen, fallen
 * weg – sie wandern mit ihr. Gelöschte zählen nicht.
 */
export function pickedTops(tree: TreeIndex, ids: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const walk = (parentId: string | null, section: Section) => {
    for (const p of tree.children(parentId, section)) {
      if (ids.has(p.id)) out.push(p.id);
      else walk(p.id, section);
    }
  };
  for (const section of SECTION_ORDER) walk(null, section);
  return out;
}

/**
 * Wendet einen Zug an; wechselt dabei der Bereich (Welt, Geschichte, Vorlagen), wechselt der ganze Zweig mit.
 * Text, Arten und alles andere bleiben, wie sie sind – nur die Kennzeichen des Bereichs ändern sich.
 */
export function applyMove(tree: TreeIndex, dragId: string, plan: MovePlan, now: number): Page[] {
  const drag = tree.get(dragId);
  if (!drag) return [];
  const moved: Page = { ...inSection(drag, plan.section), parentId: plan.parentId, order: plan.order, updatedAt: now };
  const rest = subtree(tree, dragId)
    .slice(1)
    .filter((p) => sectionOf(p) !== plan.section)
    .map((p) => ({ ...inSection(p, plan.section), updatedAt: now }));
  return [moved, ...rest];
}

/**
 * Nimmt einen Zug zurück: Stelle und Bereich kommen von den Seiten vor dem Zug, alles seither Geschriebene bleibt.
 * `before`: die Seiten, wie sie vor dem Zug waren (nur die, die der Zug geändert hat).
 */
export function undoMove(before: readonly Page[], get: (id: string) => Page | undefined, now: number): Page[] {
  const out: Page[] = [];
  for (const old of before) {
    const cur = get(old.id);
    if (!cur) continue;
    out.push({ ...cur, parentId: old.parentId, order: old.order, isTemplate: old.isTemplate, story: old.story, area: old.area, updatedAt: now });
  }
  return out;
}

/** Hinweis nach einem Zug in einen anderen Bereich; null, wenn der Bereich bleibt. */
export function sectionChangeText(title: string, from: Section, to: Section): string | null {
  if (from === to) return null;
  const name = title.trim() === '' ? 'Ohne Titel' : title.trim();
  const kindHint = from === 'templates' ? ' Als Vorlage und Art wird sie nicht mehr angeboten.' : '';
  return `„${name}“ steht jetzt ${AREA_INFO[to].where}.${kindHint}`;
}

/** Hinweis nach dem Verschieben mehrerer Seiten; `to` nur, wenn sie dabei den Bereich gewechselt haben. */
export function movedManyText(count: number, to: Section | null): string {
  return to === null ? `${count} Seiten verschoben.` : `${count} Seiten verschoben – sie stehen jetzt ${AREA_INFO[to].where}.`;
}

export interface VisibleRow {
  /** Die Seite der Zeile; bei einem Verweis-Eintrag die Seite, auf die er zeigt. */
  page: Page;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Gesetzt bei einem Verweis-Eintrag („Erscheint auch unter“): keine echte Stelle der Seite. */
  placement?: Placement;
}

/** Eindeutiger Schlüssel einer Zeile – eine Seite kann als Verweis-Eintrag mehrfach vorkommen. */
export function rowKey(row: Pick<VisibleRow, 'page' | 'placement'>): string {
  return row.placement ? `ref:${row.placement.id}` : row.page.id;
}

/**
 * Die sichtbaren Zeilen eines Bereichs in Anzeigereihenfolge (für Anzeige und Tastatur).
 * Mit `placed` kommen die Verweis-Einträge dazu: unter ihrem Ort, eingereiht nach Reihenfolge,
 * ohne Unterseiten. Ohne `placed` bleibt alles wie bisher – nur echte Seiten.
 */
export function visibleRows(
  tree: TreeIndex,
  section: Section,
  expanded: ReadonlySet<string>,
  rootId: string | null = null,
  placed?: PlacementIndex,
): VisibleRow[] {
  const out: VisibleRow[] = [];
  const refsUnder = (parentId: string | null) => (placed && section === 'world' && parentId !== null ? placed.under(parentId) : []);
  const walk = (parentId: string | null, depth: number) => {
    const refs = refsUnder(parentId);
    let r = 0;
    const pushRefs = (before: number) => {
      // Bei gleicher Reihenfolge steht die echte Unterseite zuerst.
      for (; r < refs.length && (refs[r] as (typeof refs)[number]).placement.order < before; r++) {
        const e = refs[r] as (typeof refs)[number];
        out.push({ page: e.page, depth, hasChildren: false, expanded: false, placement: e.placement });
      }
    };
    for (const page of tree.children(parentId, section)) {
      pushRefs(page.order);
      const hasChildren = tree.children(page.id, section).length > 0 || refsUnder(page.id).length > 0;
      const isOpen = expanded.has(page.id);
      out.push({ page, depth, hasChildren, expanded: isOpen });
      if (isOpen && hasChildren) walk(page.id, depth + 1);
    }
    pushRefs(Infinity);
  };
  walk(rootId, 0);
  return out;
}

/** Wirft eine Seite samt Unterseiten in den Papierkorb. */
export function trash(tree: TreeIndex, id: string, now: number): Page[] {
  return subtree(tree, id).map((p, i) => ({ ...p, deletedAt: now, deletedRoot: i === 0, updatedAt: now }));
}

/** Holt einen Zweig aus dem Papierkorb zurück; fehlt der alte Platz, kommt er nach oben. */
export function restore(pages: Iterable<Page>, id: string, now: number): Page[] {
  const list = [...pages];
  const byId = new Map(list.map((p) => [p.id, p]));
  const root = byId.get(id);
  if (!root || root.deletedAt === null) return [];
  const stamp = root.deletedAt;
  const branch = subtreeAll(list, id).filter((p, i) => i === 0 || (p.deletedAt === stamp && !p.deletedRoot));
  const parent = root.parentId === null ? undefined : byId.get(root.parentId);
  const parentOk = parent !== undefined && parent.deletedAt === null;
  const tree = buildTree(list);
  // Unter der alten Elternseite gilt deren Bereich – sie kann inzwischen in Geschichte oder Vorlagen gewandert sein.
  const section = parentOk ? sectionOf(parent) : sectionOf(root);
  const order = parentOk ? root.order : orderAfterLast(tree.children(null, section));
  return branch.map((p, i) =>
    i === 0
      ? { ...inSection(p, section), deletedAt: null, deletedRoot: false, parentId: parentOk ? p.parentId : null, order, updatedAt: now }
      : { ...inSection(p, section), deletedAt: null, deletedRoot: false, updatedAt: now },
  );
}

/** Die Einträge des Papierkorbs, neueste zuerst. */
export function trashEntries(pages: Iterable<Page>): Page[] {
  return [...pages].filter((p) => p.deletedAt !== null && p.deletedRoot).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

/** IDs, die beim endgültigen Löschen eines Papierkorb-Eintrags verschwinden. */
export function purgeIds(pages: Iterable<Page>, id: string): string[] {
  const list = [...pages];
  const root = list.find((p) => p.id === id);
  if (!root || root.deletedAt === null) return [];
  return subtreeAll(list, id)
    .filter((p, i) => i === 0 || (p.deletedAt === root.deletedAt && !p.deletedRoot))
    .map((p) => p.id);
}

/**
 * Aufräumen beim endgültigen Löschen: Was auf die verschwindenden Seiten zeigte, geht mit –
 * Verweis-Einträge unter einem gelöschten Ort und Arten, deren Vorlage gelöscht wird.
 * Liefert die übrigen Seiten, an denen sich dadurch etwas ändert (vor dem Entfernen speichern).
 */
export function purgeCleanup(pages: Iterable<Page>, purgedIds: readonly string[]): Page[] {
  const gone = new Set(purgedIds);
  const out: Page[] = [];
  if (gone.size === 0) return out;
  for (const p of pages) {
    if (gone.has(p.id)) continue;
    const dropPlaced = p.placements.some((x) => gone.has(x.parentId));
    const dropKind = p.kindIds.some((id) => gone.has(id));
    if (!dropPlaced && !dropKind) continue;
    out.push({
      ...p,
      placements: dropPlaced ? p.placements.filter((x) => !gone.has(x.parentId)) : p.placements,
      kindIds: dropKind ? p.kindIds.filter((id) => !gone.has(id)) : p.kindIds,
    });
  }
  return out;
}

/** Wie viele Seiten beim endgültigen Löschen eine Art verlieren, weil deren Vorlage verschwindet. */
export function purgeKindLoss(pages: Iterable<Page>, purgedIds: readonly string[]): number {
  const gone = new Set(purgedIds);
  let n = 0;
  for (const p of pages) if (!gone.has(p.id) && !p.isTemplate && p.kindIds.some((id) => gone.has(id))) n++;
  return n;
}

/** Kopiert eine Seite samt Unterseiten; die Kopie steht direkt hinter dem Original. */
export function duplicate(
  tree: TreeIndex,
  id: string,
  now: number,
  makeId: IdMaker,
  opts: { asTemplate?: boolean; titleSuffix?: string } = {},
): Page[] {
  const branch = subtree(tree, id);
  const root = branch[0];
  if (!root) return [];
  const idMap = new Map<string, string>();
  for (const p of branch) idMap.set(p.id, makeId());
  const toTemplate = opts.asTemplate === true;
  let rootParent = root.parentId;
  let rootOrder: number;
  if (toTemplate && !root.isTemplate) {
    rootParent = null;
    rootOrder = orderAfterLast(tree.children(null, 'templates'));
  } else {
    const siblings = tree.children(root.parentId, sectionOf(root));
    const idx = siblings.findIndex((p) => p.id === root.id);
    rootOrder = orderBetween(root.order, siblings[idx + 1]?.order);
  }
  // Eine Kopie ist eine eigene Seite: Die Herkunft (übernommene Seite) kommt nicht mit.
  return branch.map(({ origin: _origin, ...p }, i) => ({
    ...p,
    id: idMap.get(p.id) as string,
    parentId: i === 0 ? rootParent : (idMap.get(p.parentId as string) ?? null),
    order: i === 0 ? rootOrder : p.order,
    title: i === 0 && opts.titleSuffix ? `${p.title}${opts.titleSuffix}` : p.title,
    isTemplate: toTemplate ? true : p.isTemplate,
    story: toTemplate ? false : p.story,
    area: toTemplate ? null : p.area,
    // Die Kopie ist noch nicht gespielt; eine Vorlage trägt keine Angaben der Geschichte.
    playState: null,
    branching: toTemplate ? false : p.branching,
    storyKind: toTemplate ? null : p.storyKind,
    // Wie bei Vorlagen: Begegnungen ohne Spielstand, ein Feldsatz wird kein zweiter (er folgt dem Original).
    content: freshInlineBlocks(cloneJson(p.content), p.id),
    tabs: cloneTabs(p.tabs, makeId).map((t) => ({ ...t, content: freshInlineBlocks(t.content, p.id) })),
    kindIds: toTemplate ? [] : [...p.kindIds],
    aliases: toTemplate ? [] : [...p.aliases],
    // Die Kopie ist eine eigene Seite: Sie erscheint nur an ihrem Platz, nicht an den weiteren Stellen des Originals.
    placements: [],
    blocks: cloneBlocks(p.blocks, makeId),
    banner: p.banner ? { ...p.banner } : null,
    createdAt: now,
    updatedAt: now,
  }));
}

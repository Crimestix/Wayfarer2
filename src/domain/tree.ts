import { cloneBlocks, cloneTabs, cloneJson, type IdMaker } from './pages';
import type { DropPosition, Page, Section } from './types';

/** Kinder je Eltern-ID (null = oberste Ebene), getrennt nach Bereich, ohne Papierkorb, sortiert. */
export interface TreeIndex {
  children(parentId: string | null, section: Section): Page[];
  get(id: string): Page | undefined;
}

const rootKey = (section: Section) => `#root:${section}`;

export function sectionOf(page: Page): Section {
  return page.isTemplate ? 'templates' : 'world';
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
  isTemplate: boolean;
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
  const drag = tree.get(dragId);
  if (!drag) return null;
  if (targetId === null) {
    const siblings = tree.children(null, section).filter((p) => p.id !== dragId);
    return { parentId: null, order: orderAfterLast(siblings), isTemplate: section === 'templates' };
  }
  const target = tree.get(targetId);
  if (!target || target.deletedAt !== null) return null;
  if (isInside(tree, targetId, dragId)) return null;
  const targetSection = sectionOf(target);
  if (position === 'inside') {
    const siblings = tree.children(target.id, targetSection).filter((p) => p.id !== dragId);
    return { parentId: target.id, order: orderAfterLast(siblings), isTemplate: target.isTemplate };
  }
  const parentId = target.parentId !== null && tree.get(target.parentId)?.deletedAt === null ? target.parentId : null;
  const siblings = tree.children(parentId, targetSection).filter((p) => p.id !== dragId);
  const idx = siblings.findIndex((p) => p.id === target.id);
  const before = position === 'before' ? siblings[idx - 1] : target;
  const after = position === 'before' ? target : siblings[idx + 1];
  return { parentId, order: orderBetween(before?.order, after?.order), isTemplate: target.isTemplate };
}

/** Wendet einen Zug an; wechselt dabei der Bereich, wechselt der ganze Zweig mit. */
export function applyMove(tree: TreeIndex, dragId: string, plan: MovePlan, now: number): Page[] {
  const drag = tree.get(dragId);
  if (!drag) return [];
  const moved: Page = { ...drag, parentId: plan.parentId, order: plan.order, isTemplate: plan.isTemplate, updatedAt: now };
  if (drag.isTemplate === plan.isTemplate) return [moved];
  const rest = subtree(tree, dragId)
    .slice(1)
    .map((p) => ({ ...p, isTemplate: plan.isTemplate, updatedAt: now }));
  return [moved, ...rest];
}

export interface VisibleRow {
  page: Page;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

/** Die sichtbaren Zeilen eines Bereichs in Anzeigereihenfolge (für Anzeige und Tastatur). */
export function visibleRows(tree: TreeIndex, section: Section, expanded: ReadonlySet<string>, rootId: string | null = null): VisibleRow[] {
  const out: VisibleRow[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const page of tree.children(parentId, section)) {
      const kids = tree.children(page.id, section);
      const isOpen = expanded.has(page.id);
      out.push({ page, depth, hasChildren: kids.length > 0, expanded: isOpen });
      if (isOpen && kids.length > 0) walk(page.id, depth + 1);
    }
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
  const section = sectionOf(root);
  const order = parentOk ? root.order : orderAfterLast(tree.children(null, section));
  return branch.map((p, i) =>
    i === 0
      ? { ...p, deletedAt: null, deletedRoot: false, parentId: parentOk ? p.parentId : null, order, updatedAt: now }
      : { ...p, deletedAt: null, deletedRoot: false, updatedAt: now },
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
  return branch.map((p, i) => ({
    ...p,
    id: idMap.get(p.id) as string,
    parentId: i === 0 ? rootParent : (idMap.get(p.parentId as string) ?? null),
    order: i === 0 ? rootOrder : p.order,
    title: i === 0 && opts.titleSuffix ? `${p.title}${opts.titleSuffix}` : p.title,
    isTemplate: toTemplate ? true : p.isTemplate,
    content: cloneJson(p.content),
    tabs: cloneTabs(p.tabs, makeId),
    kindId: toTemplate ? null : p.kindId,
    blocks: cloneBlocks(p.blocks, makeId),
    banner: p.banner ? { ...p.banner } : null,
    createdAt: now,
    updatedAt: now,
  }));
}

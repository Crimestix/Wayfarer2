/**
 * „Erscheint auch unter“: Eine Seite hat ein Zuhause im Baum, kann aber an weiteren Stellen als
 * Verweis-Eintrag stehen – dieselbe Seite, kein Duplikat. Die Einträge liegen an der Seite selbst
 * (`Page.placements`); ob einer gerade zu sehen ist, wird hier berechnet, nie gespeichert:
 * Liegt die Seite oder ihr Verweis-Ort im Papierkorb, fehlt der Eintrag still und kommt beim
 * Wiederherstellen zurück.
 */
import { displayTitle, validTab } from './pages';
import type { Page, Placement } from './types';

type Lookup = (id: string) => Page | undefined;

/** Ein sichtbarer Verweis-Eintrag: die Seite, die erscheint, und wo. */
export interface PlacedEntry {
  placement: Placement;
  /** Die Seite, auf die der Eintrag zeigt. */
  page: Page;
  /** Die Seite, unter der er steht. */
  parent: Page;
}

export interface PlacementIndex {
  /** Sichtbare Verweis-Einträge unter einer Seite, nach Reihenfolge. */
  under(parentId: string): PlacedEntry[];
}

/** Verweis-Einträge gibt es nur in der Welt: Vorlagen und Seiten der Geschichte haben keine (gespeicherte bleiben still liegen). */
const usable = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null && !p.isTemplate && !p.story;

function isShown(page: Page, placement: Placement, get: Lookup): Page | null {
  if (!usable(page) || placement.parentId === page.id) return null;
  // Ist die Seite inzwischen selbst dorthin gezogen, wäre der Eintrag nur eine Dopplung – außer er zeigt auf einen Reiter.
  if (placement.parentId === page.parentId && validTab(page, placement.tabId) === null) return null;
  const parent = get(placement.parentId);
  return usable(parent) ? parent : null;
}

const byOrder = (a: PlacedEntry, b: PlacedEntry) => a.placement.order - b.placement.order || a.placement.id.localeCompare(b.placement.id);

/** Alle gerade sichtbaren Verweis-Einträge, nach Ort. */
export function buildPlacements(pages: Iterable<Page>): PlacementIndex {
  const list = [...pages];
  const byId = new Map(list.map((p) => [p.id, p]));
  const get: Lookup = (id) => byId.get(id);
  const map = new Map<string, PlacedEntry[]>();
  for (const page of list) {
    for (const placement of page.placements) {
      const parent = isShown(page, placement, get);
      if (!parent) continue;
      const arr = map.get(parent.id);
      const entry = { placement, page, parent };
      if (arr) arr.push(entry);
      else map.set(parent.id, [entry]);
    }
  }
  for (const arr of map.values()) arr.sort(byOrder);
  return { under: (parentId) => map.get(parentId) ?? [] };
}

export const EMPTY_PLACEMENTS: PlacementIndex = { under: () => [] };

/** Wo die Seite noch erscheint (nur sichtbare Stellen), nach Name des Ortes. */
export function placesOf(page: Page, get: Lookup): PlacedEntry[] {
  const out: PlacedEntry[] = [];
  for (const placement of page.placements) {
    const parent = isShown(page, placement, get);
    if (parent) out.push({ placement, page, parent });
  }
  return out.sort((a, b) => displayTitle(a.parent).localeCompare(displayTitle(b.parent), 'de') || byOrder(a, b));
}

/** Anzeigename des Eintrags: der eigene Name, sonst der Titel der Seite. */
export function placementLabel(page: Pick<Page, 'title'>, placement: Pick<Placement, 'label'>): string {
  const own = placement.label.trim();
  return own === '' ? displayTitle(page) : own;
}

/** Der Reiter, den ein Klick öffnet; gibt es ihn nicht mehr, die Hauptseite (null). */
export function placementTab(page: Page, placement: Pick<Placement, 'tabId'>): string | null {
  return validTab(page, placement.tabId);
}

/** Name des Zielreiters, wenn der Eintrag auf einen (noch vorhandenen) Reiter zeigt. */
export function placementTabName(page: Page, placement: Pick<Placement, 'tabId'>): string | null {
  return page.tabs.find((t) => t.id === placement.tabId)?.name ?? null;
}

export type PlacementProblem =
  /** Seite oder Ort gibt es nicht. */
  | 'missing'
  /** Unter sich selbst. */
  | 'self'
  /** Vorlagen erscheinen nicht an weiteren Stellen, und unter Vorlagen erscheint nichts. */
  | 'template'
  /** Seiten der Geschichte erscheinen (noch) nicht an weiteren Stellen, und unter ihnen erscheint nichts. */
  | 'story'
  /** Seite oder Ort liegt im Papierkorb. */
  | 'trashed'
  /** Dort ist die Seite schon zu Hause. */
  | 'home'
  /** Dort steht dieser Verweis schon. */
  | 'duplicate';

/**
 * Warum ein Verweis-Eintrag hier keinen Sinn ergibt – oder null, wenn alles passt.
 * Derselbe Ort darf zweimal vorkommen, wenn die Einträge auf verschiedene Reiter zeigen.
 */
export function placementProblem(get: Lookup, pageId: string, parentId: string, tabId: string | null = null, ignoreId: string | null = null): PlacementProblem | null {
  const page = get(pageId);
  const parent = get(parentId);
  if (!page || !parent) return 'missing';
  if (pageId === parentId) return 'self';
  if (page.isTemplate || parent.isTemplate) return 'template';
  if (page.story || parent.story) return 'story';
  if (page.deletedAt !== null || parent.deletedAt !== null) return 'trashed';
  const tab = validTab(page, tabId);
  if (tab === null && page.parentId === parentId) return 'home';
  if (page.placements.some((x) => x.id !== ignoreId && x.parentId === parentId && validTab(page, x.tabId) === tab)) return 'duplicate';
  return null;
}

export function placementProblemText(problem: PlacementProblem): string {
  switch (problem) {
    case 'missing':
      return 'Diese Seite gibt es nicht mehr.';
    case 'self':
      return 'Eine Seite kann nicht unter sich selbst erscheinen.';
    case 'template':
      return 'Vorlagen können nicht an weiteren Stellen erscheinen.';
    case 'story':
      return 'Seiten der Geschichte erscheinen nicht an weiteren Stellen.';
    case 'trashed':
      return 'Diese Seite liegt im Papierkorb.';
    case 'home':
      return 'Dort ist die Seite schon zu Hause.';
    case 'duplicate':
      return 'Dort erscheint die Seite schon.';
  }
}

/** Platz hinter allem, was unter `parentId` steht (Unterseiten und Verweis-Einträge). */
function orderAtEnd(pages: readonly Page[], parentId: string): number {
  let max: number | null = null;
  for (const p of pages) {
    if (p.parentId === parentId && p.deletedAt === null) max = Math.max(max ?? p.order, p.order);
    for (const x of p.placements) if (x.parentId === parentId) max = Math.max(max ?? x.order, x.order);
  }
  return max === null ? 0 : max + 1;
}

/**
 * Lässt eine Seite zusätzlich unter `parentId` erscheinen (am Ende). Liefert die geänderte Seite,
 * oder null, wenn der Eintrag keinen Sinn ergibt (siehe `placementProblem`).
 */
export function addPlacement(
  pages: Iterable<Page>,
  pageId: string,
  parentId: string,
  opts: { id: string; label?: string; tabId?: string | null },
): Page | null {
  const list = [...pages];
  const byId = new Map(list.map((p) => [p.id, p]));
  const page = byId.get(pageId);
  if (!page || placementProblem((id) => byId.get(id), pageId, parentId, opts.tabId ?? null) !== null) return null;
  const placement: Placement = {
    id: opts.id,
    parentId,
    order: orderAtEnd(list, parentId),
    label: (opts.label ?? '').trim(),
    tabId: validTab(page, opts.tabId ?? null),
  };
  return { ...page, placements: [...page.placements, placement] };
}

/** Entfernt den Verweis-Eintrag – nie die Seite. */
export function removePlacement(page: Page, placementId: string): Page {
  const placements = page.placements.filter((x) => x.id !== placementId);
  return placements.length === page.placements.length ? page : { ...page, placements };
}

function changePlacement(page: Page, placementId: string, change: (x: Placement) => Placement): Page {
  let changed = false;
  const placements = page.placements.map((x) => {
    if (x.id !== placementId) return x;
    const next = change(x);
    if (next !== x) changed = true;
    return next;
  });
  return changed ? { ...page, placements } : page;
}

/** Eigener Anzeigename; leer = wieder der Titel der Seite. Die Seite selbst heißt weiter wie bisher. */
export function renamePlacement(page: Page, placementId: string, label: string): Page {
  const clean = label.trim();
  return changePlacement(page, placementId, (x) => (x.label === clean ? x : { ...x, label: clean }));
}

/**
 * Zielreiter des Eintrags; null = Hauptseite. Bleibt unverändert, wenn es den Reiter nicht gibt
 * oder am selben Ort schon ein Eintrag mit diesem Ziel steht.
 */
export function setPlacementTab(page: Page, placementId: string, tabId: string | null): Page {
  const tab = validTab(page, tabId);
  if (tab !== tabId) return page;
  const cur = page.placements.find((x) => x.id === placementId);
  if (!cur) return page;
  if (tab === null && page.parentId === cur.parentId) return page;
  if (page.placements.some((x) => x.id !== placementId && x.parentId === cur.parentId && validTab(page, x.tabId) === tab)) return page;
  return changePlacement(page, placementId, (x) => (x.tabId === tab ? x : { ...x, tabId: tab }));
}

/** Setzt den Eintrag an eine andere Stelle unter seinem Ort (z. B. nach dem Ziehen). */
export function reorderPlacement(page: Page, placementId: string, order: number): Page {
  return changePlacement(page, placementId, (x) => (x.order === order ? x : { ...x, order }));
}

/** Setzt einen (eben entfernten) Eintrag unverändert wieder ein – für „Zurücknehmen“. */
export function putPlacement(page: Page, placement: Placement): Page {
  return page.placements.some((x) => x.id === placement.id) ? page : { ...page, placements: [...page.placements, placement] };
}

/**
 * Hängt den Eintrag an einen anderen Ort oder an eine andere Stelle (Ziehen im Baum).
 * Bleibt unverändert, wenn er dort keinen Sinn ergibt (siehe `placementProblem`).
 */
export function movePlacement(page: Page, placementId: string, parentId: string, order: number, get: Lookup): Page {
  const cur = page.placements.find((x) => x.id === placementId);
  if (!cur) return page;
  if (placementProblem((id) => (id === page.id ? page : get(id)), page.id, parentId, cur.tabId, placementId) !== null) return page;
  return changePlacement(page, placementId, (x) => (x.parentId === parentId && x.order === order ? x : { ...x, parentId, order }));
}

/** Eine Zeile im Baum als Ziel beim Ziehen: eine echte Seite oder ein Verweis-Eintrag. */
export interface SlotTarget {
  page: Page;
  placement?: Placement;
}

/**
 * Die Stelle, die ein Ablegen auf einer Zeile meint – gerechnet über echte Unterseiten **und**
 * Verweis-Einträge, die sich eine Reihenfolge teilen. `children` sind die echten Unterseiten eines
 * Ortes (sortiert). Liefert null, wenn die Stelle auf oberster Ebene läge: dort stehen keine
 * Verweis-Einträge. Auf einem Verweis-Eintrag gibt es kein „hinein“ – das zählt als „dahinter“.
 */
export function dropSlot(
  children: (parentId: string) => readonly Page[],
  placed: PlacementIndex,
  target: SlotTarget,
  position: 'before' | 'after' | 'inside',
): { parentId: string; order: number } | null {
  const mixed = (parentId: string) =>
    [
      ...children(parentId).map((p) => ({ key: p.id, order: p.order, real: 0 })),
      ...placed.under(parentId).map((e) => ({ key: `ref:${e.placement.id}`, order: e.placement.order, real: 1 })),
    ].sort((a, b) => a.order - b.order || a.real - b.real);
  if (position === 'inside' && !target.placement) {
    const last = mixed(target.page.id).at(-1);
    return { parentId: target.page.id, order: last ? last.order + 1 : 0 };
  }
  const parentId = target.placement ? target.placement.parentId : target.page.parentId;
  if (parentId === null) return null;
  const list = mixed(parentId);
  const key = target.placement ? `ref:${target.placement.id}` : target.page.id;
  const idx = list.findIndex((x) => x.key === key);
  if (idx < 0) return null;
  const at = (list[idx] as (typeof list)[number]).order;
  const other = position === 'before' ? list[idx - 1]?.order : list[idx + 1]?.order;
  if (other === undefined) return { parentId, order: position === 'before' ? at - 1 : at + 1 };
  return { parentId, order: (at + other) / 2 };
}

/** Kurzer Satz zu einer weiteren Stelle: „Stadt“ oder „Stadt (als „der Erbauer“, Reiter Werke)“. */
export function placeText(entry: PlacedEntry): string {
  const extras: string[] = [];
  const own = entry.placement.label.trim();
  if (own !== '') extras.push(`als „${own}“`);
  const tab = placementTabName(entry.page, entry.placement);
  if (tab !== null) extras.push(`Reiter ${tab}`);
  return `${displayTitle(entry.parent)}${extras.length > 0 ? ` (${extras.join(', ')})` : ''}`;
}

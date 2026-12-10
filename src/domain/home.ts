/**
 * Startseite und Schnelllinks: was der Spielleiter auf der Übersicht und unter der Suche sehen will.
 * Gespeichert in der Projektdatei; hier nur Daten und Rechnung.
 */
import { isOfKind, kindsWithin, planAssign, removeKind, undoAssign, type AssignUndo } from './kinds';
import { displayTitle, type IdMaker } from './pages';
import { buildTree, subtree, type TreeIndex } from './tree';
import type { Page } from './types';

/**
 * Eine Kategorie der Startseite, z. B. „Personen“. Mit Vorlage ist sie die Sicht auf diese Art
 * (alle Seiten der Art samt Unterarten, dazu von Hand Zugeordnetes, siehe `categoryMembers`);
 * ohne Vorlage eine reine Handliste.
 */
export interface HomeCategory {
  id: string;
  name: string;
  /** Leer = Symbol der Vorlage. */
  icon: string;
  /** Die Art, die diese Kategorie zeigt, und Vorlage für „+ anlegen“; null = reine Handliste. */
  templateId: string | null;
  /** Neue Seiten landen unter dieser Seite; null = ganz oben. */
  placeId: string | null;
  /** Die von Hand zugeordneten Seiten. */
  pageIds: string[];
}

export interface HomeConfig {
  title: string;
  subtitle: string;
  categories: HomeCategory[];
}

export interface Layout {
  quickLinks: string[];
  home: HomeConfig;
}

export const EMPTY_LAYOUT: Layout = { quickLinks: [], home: { title: '', subtitle: '', categories: [] } };

type Lookup = (id: string) => Page | undefined;

const alive = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null;

export function newCategory(id: string): HomeCategory {
  return { id, name: '', icon: '', templateId: null, placeId: null, pageIds: [] };
}

export function categoryTemplate(cat: HomeCategory, get: Lookup): Page | undefined {
  const t = cat.templateId === null ? undefined : get(cat.templateId);
  return alive(t) && t.isTemplate ? t : undefined;
}

export function categoryPlace(cat: HomeCategory, get: Lookup): Page | undefined {
  const p = cat.placeId === null ? undefined : get(cat.placeId);
  return alive(p) && !p.isTemplate ? p : undefined;
}

export function categoryName(cat: HomeCategory, get: Lookup): string {
  if (cat.name.trim()) return cat.name.trim();
  const t = categoryTemplate(cat, get);
  return t ? displayTitle(t) : 'Ohne Namen';
}

export function categoryIcon(cat: HomeCategory, get: Lookup): string {
  return cat.icon || categoryTemplate(cat, get)?.icon || 'folder';
}

const byTitle = (a: Page, b: Page) => displayTitle(a).localeCompare(displayTitle(b), 'de');

export interface CategoryMember {
  page: Page;
  /** Von Hand zugeordnet (steht in `pageIds`). */
  byHand: boolean;
  /** Gehört über die Art dazu: Die Seite hat die Vorlage der Kategorie oder eine ihrer Unterarten. */
  byKind: boolean;
}

/**
 * Wer zu einer Kategorie gehört, nach Titel. Eine Kategorie mit Vorlage ist die Sicht auf diese
 * Art: Sie zeigt ihre von Hand zugeordneten Seiten und alle Seiten der Art samt Unterarten.
 * Ohne Vorlage bleibt sie eine reine Handliste. Papierkorb und Vorlagen fallen weg.
 */
export function categoryMembers(cat: HomeCategory, pages: Iterable<Page>, get: Lookup): CategoryMember[] {
  const byHand = new Set(cat.pageIds);
  const kind = categoryTemplate(cat, get);
  const out: CategoryMember[] = [];
  const seen = new Set<string>();
  const add = (p: Page | undefined) => {
    if (!alive(p) || p.isTemplate || seen.has(p.id)) return;
    const hand = byHand.has(p.id);
    const viaKind = kind !== undefined && isOfKind(p, kind.id, get);
    if (!hand && !viaKind) return;
    seen.add(p.id);
    out.push({ page: p, byHand: hand, byKind: viaKind });
  };
  for (const id of cat.pageIds) add(get(id));
  if (kind) for (const p of pages) add(p);
  return out.sort((a, b) => byTitle(a.page, b.page));
}

/**
 * Seiten einer Kategorie, nach Titel; Seiten im Papierkorb fallen weg, bis sie zurück sind.
 * Mit `pages` (alle Seiten) zählen bei einer Kategorie mit Vorlage auch die Seiten dieser Art
 * samt Unterarten dazu; ohne `pages` nur die von Hand zugeordneten.
 */
export function categoryPages(cat: HomeCategory, get: Lookup, pages?: Iterable<Page>): Page[] {
  if (pages) return categoryMembers(cat, pages, get).map((m) => m.page);
  return cat.pageIds.map(get).filter((p): p is Page => alive(p) && !p.isTemplate).sort(byTitle);
}

/** Kategorien, denen die Seite von Hand zugeordnet ist. */
export function categoriesOf(cats: HomeCategory[], pageId: string): HomeCategory[] {
  return cats.filter((c) => c.pageIds.includes(pageId));
}

/** Kategorien, in denen die Seite erscheint – von Hand zugeordnet oder über ihre Art. */
export function categoriesShowing(cats: HomeCategory[], page: Page, get: Lookup): HomeCategory[] {
  return cats.filter((c) => {
    if (c.pageIds.includes(page.id)) return true;
    const kind = categoryTemplate(c, get);
    return kind !== undefined && isOfKind(page, kind.id, get);
  });
}

export function addToCategory(cats: HomeCategory[], catId: string, ids: string[]): HomeCategory[] {
  return cats.map((c) => (c.id === catId ? { ...c, pageIds: [...new Set([...c.pageIds, ...ids])] } : c));
}

export function removeFromCategory(cats: HomeCategory[], catId: string, ids: string[]): HomeCategory[] {
  const drop = new Set(ids);
  return cats.map((c) => (c.id === catId ? { ...c, pageIds: c.pageIds.filter((id) => !drop.has(id)) } : c));
}

/** Was ein Zuordnen zu einer Kategorie getan hat – genug, um es zurückzunehmen. */
export interface CategoryUndo {
  categoryId: string;
  /** Seiten, die dabei neu in die Handliste kamen. */
  addedIds: string[];
  /** Bei einer Kategorie mit Vorlage: das Zuweisen der Art. */
  assign: AssignUndo | null;
}

export interface CategoryJoin {
  categories: HomeCategory[];
  /** Geänderte Seiten in neuer Fassung (nur bei einer Kategorie mit Vorlage). */
  changed: Page[];
  undo: CategoryUndo;
}

/**
 * Seiten einer Kategorie zuordnen. Mit Vorlage heißt das: Die Seiten bekommen diese Art (samt
 * fehlenden Feldern der Seitenleiste, der Text bleibt). Ohne Vorlage kommen sie in die Handliste.
 */
export function joinCategory(cats: HomeCategory[], catId: string, pages: Iterable<Page>, get: Lookup, makeId: IdMaker, now: number): CategoryJoin {
  const cat = cats.find((c) => c.id === catId);
  const none: CategoryJoin = { categories: cats, changed: [], undo: { categoryId: catId, addedIds: [], assign: null } };
  if (!cat) return none;
  const kind = categoryTemplate(cat, get);
  if (kind) {
    const plan = planAssign(kind, pages, makeId, now);
    return { categories: cats, changed: plan.changed, undo: { categoryId: catId, addedIds: [], assign: plan.undo } };
  }
  const have = new Set(cat.pageIds);
  const addedIds = [...new Set([...pages].filter((p) => alive(p) && !p.isTemplate && !have.has(p.id)).map((p) => p.id))];
  if (addedIds.length === 0) return none;
  return { categories: addToCategory(cats, catId, addedIds), changed: [], undo: { categoryId: catId, addedIds, assign: null } };
}

/** Nimmt ein Zuordnen zurück; inzwischen Ausgefülltes bleibt. */
export function undoJoin(cats: HomeCategory[], undo: CategoryUndo, get: Lookup, now: number): { categories: HomeCategory[]; changed: Page[] } {
  return {
    categories: undo.addedIds.length > 0 ? removeFromCategory(cats, undo.categoryId, undo.addedIds) : cats,
    changed: undo.assign ? undoAssign(undo.assign, get, now) : [],
  };
}

/** Was ein Herausnehmen getan hat – genug, um es zurückzunehmen. */
export interface CategoryLeaveUndo {
  categoryId: string;
  /** Seiten, die dabei aus der Handliste fielen. */
  removedIds: string[];
  /** Je Seite die Arten vorher und die abgewählten. */
  kinds: { pageId: string; before: string[]; removed: string[] }[];
}

export interface CategoryLeave {
  categories: HomeCategory[];
  changed: Page[];
  undo: CategoryLeaveUndo;
}

/**
 * Seiten aus einer Kategorie nehmen: aus der Handliste, und bei einer Kategorie mit Vorlage wird
 * die Art (oder die Unterart, derentwegen die Seite dazugehört) abgewählt. Die Seiten selbst,
 * ihr Text und ihre Felder bleiben.
 */
export function leaveCategory(cats: HomeCategory[], catId: string, pageIds: readonly string[], get: Lookup, now: number): CategoryLeave {
  const cat = cats.find((c) => c.id === catId);
  const undo: CategoryLeaveUndo = { categoryId: catId, removedIds: [], kinds: [] };
  if (!cat) return { categories: cats, changed: [], undo };
  const kind = categoryTemplate(cat, get);
  const changed: Page[] = [];
  if (kind)
    for (const id of new Set(pageIds)) {
      const page = get(id);
      if (!page) continue;
      const removed = kindsWithin(page, kind.id, get);
      let next = page;
      for (const k of removed) next = removeKind(next, k);
      if (next === page) continue;
      changed.push({ ...next, updatedAt: now });
      undo.kinds.push({ pageId: page.id, before: [...page.kindIds], removed });
    }
  undo.removedIds = [...new Set(pageIds)].filter((id) => cat.pageIds.includes(id));
  return { categories: undo.removedIds.length > 0 ? removeFromCategory(cats, catId, undo.removedIds) : cats, changed, undo };
}

/** Nimmt ein Herausnehmen zurück: Die Seiten stehen wieder in der Handliste und haben ihre Arten wieder. */
export function undoLeave(cats: HomeCategory[], undo: CategoryLeaveUndo, get: Lookup, now: number): { categories: HomeCategory[]; changed: Page[] } {
  const changed: Page[] = [];
  for (const k of undo.kinds) {
    const page = get(k.pageId);
    if (!page || page.isTemplate) continue;
    const back = new Set(k.removed);
    // Reihenfolge wie vorher; was inzwischen dazukam, bleibt dahinter stehen.
    const kindIds = [...k.before.filter((id) => back.has(id) || page.kindIds.includes(id)), ...page.kindIds.filter((id) => !k.before.includes(id))];
    if (kindIds.length !== page.kindIds.length) changed.push({ ...page, kindIds, updatedAt: now });
  }
  return { categories: undo.removedIds.length > 0 ? addToCategory(cats, undo.categoryId, undo.removedIds) : cats, changed };
}

/** Was der Dialog „Kategorien …“ an einer Kategorie bewirkt. */
export interface CategoryEffect {
  categoryId: string;
  name: string;
  /** Name der Art, wenn die Kategorie eine Vorlage hat. */
  kindTitle: string | null;
  /** Seiten, die die Art neu bekommen. */
  gain: number;
  /** Seiten, die die Art (oder eine Unterart) verlieren. */
  lose: number;
  /** Seiten, die neu in die Handliste kommen bzw. herausfallen. */
  handIn: number;
  handOut: number;
}

export interface CategoryChange {
  categories: HomeCategory[];
  /** Geänderte Seiten in neuer Fassung. */
  changed: Page[];
  effects: CategoryEffect[];
  undo: { joins: CategoryUndo[]; leaves: CategoryLeaveUndo[] };
}

/**
 * Der Dialog „Kategorien …“ an einer Seite: `was` ist, wo sie vorher erschien, `on`, was jetzt
 * angekreuzt ist; `belowIds` sind die Unterseiten, wenn sie mitgenommen werden sollen.
 * Neu Angekreuztes ordnet zu, Abgewähltes nimmt heraus. Ein unverändertes Häkchen an einer
 * Kategorie mit Vorlage tut nichts – sonst bekämen alle Unterseiten ungefragt die Art; an einer
 * Handliste kommen die Unterseiten dazu.
 */
export function changeCategories(
  cats: HomeCategory[],
  pageId: string,
  belowIds: readonly string[],
  was: ReadonlySet<string>,
  on: ReadonlySet<string>,
  get: Lookup,
  makeId: IdMaker,
  now: number,
): CategoryChange {
  const latestPages = new Map<string, Page>();
  const latest: Lookup = (id) => latestPages.get(id) ?? get(id);
  const out: CategoryChange = { categories: cats, changed: [], effects: [], undo: { joins: [], leaves: [] } };
  const all = [pageId, ...belowIds];
  for (const c of cats) {
    const kind = categoryTemplate(c, latest);
    const effect: CategoryEffect = { categoryId: c.id, name: categoryName(c, latest), kindTitle: kind ? displayTitle(kind) : null, gain: 0, lose: 0, handIn: 0, handOut: 0 };
    if (on.has(c.id)) {
      if (was.has(c.id) && kind) continue;
      const ids = was.has(c.id) ? belowIds : all;
      const pages = ids.map(latest).filter((p): p is Page => p !== undefined);
      if (pages.length === 0) continue;
      const join = joinCategory(out.categories, c.id, pages, latest, makeId, now);
      out.categories = join.categories;
      for (const p of join.changed) latestPages.set(p.id, p);
      effect.gain = join.undo.assign?.entries.filter((e) => e.addedKind).length ?? 0;
      effect.handIn = join.undo.addedIds.length;
      if (join.changed.length > 0 || effect.handIn > 0) out.undo.joins.push(join.undo);
    } else if (was.has(c.id)) {
      const leave = leaveCategory(out.categories, c.id, all, latest, now);
      out.categories = leave.categories;
      for (const p of leave.changed) latestPages.set(p.id, p);
      effect.lose = leave.changed.length;
      effect.handOut = leave.undo.removedIds.length;
      if (effect.lose > 0 || effect.handOut > 0) out.undo.leaves.push(leave.undo);
    } else continue;
    if (effect.gain + effect.lose + effect.handIn + effect.handOut > 0) out.effects.push(effect);
  }
  out.changed = [...latestPages.values()];
  return out;
}

/** Nimmt die Änderung aus „Kategorien …“ zurück (in umgekehrter Reihenfolge); inzwischen Ausgefülltes bleibt. */
export function undoCategoryChange(cats: HomeCategory[], undo: CategoryChange['undo'], get: Lookup, now: number): { categories: HomeCategory[]; changed: Page[] } {
  const latestPages = new Map<string, Page>();
  const latest: Lookup = (id) => latestPages.get(id) ?? get(id);
  let categories = cats;
  for (const l of [...undo.leaves].reverse()) {
    const back = undoLeave(categories, l, latest, now);
    categories = back.categories;
    for (const p of back.changed) latestPages.set(p.id, p);
  }
  for (const j of [...undo.joins].reverse()) {
    const back = undoJoin(categories, j, latest, now);
    categories = back.categories;
    for (const p of back.changed) latestPages.set(p.id, p);
  }
  return { categories, changed: [...latestPages.values()] };
}

const pagesWord = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Sätze dazu, was sich an den Seiten selbst ändert (Arten); leer, wenn nur Handlisten betroffen sind. */
export function categoryEffectLines(effects: readonly CategoryEffect[], done = false): string[] {
  const lines: string[] = [];
  for (const e of effects) {
    if (e.kindTitle === null) continue;
    if (e.gain > 0)
      lines.push(
        done
          ? `${pagesWord(e.gain, 'Seite hat', 'Seiten haben')} jetzt die Art ${e.kindTitle}.`
          : `${pagesWord(e.gain, 'Seite bekommt', 'Seiten bekommen')} die Art ${e.kindTitle}; fehlende Felder der Seitenleiste kommen dazu, der Text bleibt.`,
      );
    if (e.lose > 0)
      lines.push(
        done
          ? `${pagesWord(e.lose, 'Seite hat', 'Seiten haben')} die Art ${e.kindTitle} nicht mehr.`
          : `${pagesWord(e.lose, 'Seite verliert', 'Seiten verlieren')} die Art ${e.kindTitle} (auch ihre Unterarten); Text und Felder bleiben.`,
      );
  }
  return lines;
}

/**
 * Endgültiges Löschen einer Vorlage: Kategorien, die diese Art zeigen, behalten ihre Seiten.
 * Wer nur über die verschwindende Art (oder Unterart) dazugehörte, kommt in die Handliste; ist
 * die Vorlage der Kategorie selbst weg, wird die Kategorie zur reinen Handliste.
 * `pages` sind alle Seiten vor dem Löschen. Liefert `cats` unverändert, wenn nichts betroffen ist.
 */
export function keepMembersOnPurge(cats: HomeCategory[], pages: readonly Page[], purgedIds: readonly string[]): HomeCategory[] {
  const gone = new Set(purgedIds);
  if (gone.size === 0) return cats;
  const byId = new Map(pages.map((p) => [p.id, p] as const));
  /** Gilt die Art `kindId` als `targetId`? Der Papierkorb zählt hier mit: dort ruht eine Art nur. */
  const within = (kindId: string, targetId: string): boolean => {
    const seen = new Set<string>();
    let cur = byId.get(kindId);
    while (cur && cur.isTemplate && !seen.has(cur.id)) {
      if (cur.id === targetId) return true;
      seen.add(cur.id);
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
    }
    return false;
  };
  let touched = false;
  const next = cats.map((c) => {
    const target = c.templateId;
    if (target === null || !byId.get(target)?.isTemplate) return c;
    const targetGone = gone.has(target);
    const have = new Set(c.pageIds);
    const rescued: string[] = [];
    for (const p of pages) {
      if (p.isTemplate || gone.has(p.id) || have.has(p.id)) continue;
      const before = p.kindIds.filter((id) => within(id, target));
      if (before.length === 0) continue;
      if (targetGone || before.every((id) => gone.has(id))) rescued.push(p.id);
    }
    if (!targetGone && rescued.length === 0) return c;
    touched = true;
    const pageIds = [...c.pageIds, ...rescued];
    if (!targetGone) return { ...c, pageIds };
    // Name und Symbol kamen vielleicht von der Vorlage: festhalten, bevor sie verschwindet.
    const tpl = byId.get(target);
    return { ...c, name: c.name.trim() || (tpl ? displayTitle(tpl) : ''), icon: c.icon || tpl?.icon || '', templateId: null, pageIds };
  });
  return touched ? next : cats;
}

/** Knapp, was beim Zuordnen zu einer Handliste geschieht. */
export function handSummaryText(cat: HomeCategory, pageIds: readonly string[], name: string): string {
  if (pageIds.length === 0) return 'Noch keine Seite gewählt.';
  const have = new Set(cat.pageIds);
  const fresh = pageIds.filter((id) => !have.has(id)).length;
  const already = pageIds.length - fresh;
  if (fresh === 0) return `${pageIds.length === 1 ? 'Die gewählte Seite steht' : `Alle ${pageIds.length} gewählten Seiten stehen`} schon in „${name}“.`;
  const rest = already > 0 ? ` (${already} ${already === 1 ? 'weitere steht' : 'weitere stehen'} schon drin)` : '';
  return `${fresh} ${fresh === 1 ? 'Seite kommt' : 'Seiten kommen'} in die Kategorie „${name}“${rest}. An den Seiten selbst ändert sich nichts.`;
}

/** Schnelllinks, die gerade eine Seite haben. */
export function shownQuickLinks(ids: string[], tree: TreeIndex): Page[] {
  return ids.map((id) => tree.get(id)).filter((p): p is Page => p !== undefined && p.deletedAt === null);
}

export function toggleQuickLink(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

export function moveItem<T>(list: T[], index: number, by: number): T[] {
  const j = index + by;
  if (index < 0 || index >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[index], next[j]] = [next[j] as T, next[index] as T];
  return next;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);

/** Frühere Fassungen zählten nach Seitenart und/oder „alles unter einer Seite“ – das wird zur festen Liste. */
function legacyMembers(kinds: string[], placeId: string | null, pages: Page[]): string[] {
  if (kinds.length === 0 && placeId === null) return [];
  let pool = pages.filter((p) => alive(p) && !p.isTemplate);
  if (placeId !== null) pool = subtree(buildTree(pages), placeId).slice(1);
  const k = new Set(kinds);
  return pool.filter((p) => k.size === 0 || p.kindIds.some((id) => k.has(id))).map((p) => p.id);
}

function reviveCategory(raw: Record<string, unknown>, index: number, pages: Page[]): HomeCategory {
  const placeId = typeof raw.placeId === 'string' ? raw.placeId : null;
  const kinds = strings(raw.kinds);
  return {
    id: str(raw.id) || `k${index}`,
    name: str(raw.name),
    icon: str(raw.icon),
    templateId: typeof raw.templateId === 'string' ? raw.templateId : (kinds[0] ?? null),
    placeId,
    pageIds: Array.isArray(raw.pageIds) ? strings(raw.pageIds) : legacyMembers(kinds, placeId, pages),
  };
}

export function reviveLayout(raw: unknown, pages: Page[] = []): Layout {
  if (!isRecord(raw)) return EMPTY_LAYOUT;
  const home = isRecord(raw.home) ? raw.home : {};
  let categories: HomeCategory[] = [];
  if (Array.isArray(home.categories)) categories = home.categories.filter(isRecord).map((c, i) => reviveCategory(c, i, pages));
  else if (Array.isArray(home.tiles))
    categories = home.tiles
      .filter(isRecord)
      .filter((t) => typeof t.pageId === 'string')
      .map((t, i) => reviveCategory({ name: t.label, icon: t.icon, placeId: t.pageId, templateId: t.templateId }, i, pages));
  return {
    quickLinks: strings(raw.quickLinks),
    home: { title: str(home.title), subtitle: str(home.subtitle), categories },
  };
}

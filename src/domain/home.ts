/**
 * Startseite und Schnelllinks: was der Spielleiter auf der Übersicht und unter der Suche sehen will.
 * Gespeichert in der Projektdatei; hier nur Daten und Rechnung.
 */
import { displayTitle } from './pages';
import { buildTree, subtree, type TreeIndex } from './tree';
import type { Page } from './types';

/**
 * Eine Kategorie der Startseite, z. B. „Personen“. Welche Seiten dazugehören, bestimmt der
 * Spielleiter Seite für Seite. Eine Vorlage ist freiwillig und dient nur „+ anlegen“.
 */
export interface HomeCategory {
  id: string;
  name: string;
  /** Leer = Symbol der Vorlage. */
  icon: string;
  /** Vorlage für „+ anlegen“; null = fragen. */
  templateId: string | null;
  /** Neue Seiten landen unter dieser Seite; null = ganz oben. */
  placeId: string | null;
  /** Die zugeordneten Seiten. */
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

/** Zugeordnete Seiten, nach Titel; Seiten im Papierkorb fallen weg, bis sie zurück sind. */
export function categoryPages(cat: HomeCategory, get: Lookup): Page[] {
  return cat.pageIds.map(get).filter((p): p is Page => alive(p) && !p.isTemplate).sort(byTitle);
}

export function categoriesOf(cats: HomeCategory[], pageId: string): HomeCategory[] {
  return cats.filter((c) => c.pageIds.includes(pageId));
}

export function addToCategory(cats: HomeCategory[], catId: string, ids: string[]): HomeCategory[] {
  return cats.map((c) => (c.id === catId ? { ...c, pageIds: [...new Set([...c.pageIds, ...ids])] } : c));
}

export function removeFromCategory(cats: HomeCategory[], catId: string, ids: string[]): HomeCategory[] {
  const drop = new Set(ids);
  return cats.map((c) => (c.id === catId ? { ...c, pageIds: c.pageIds.filter((id) => !drop.has(id)) } : c));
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
  return pool.filter((p) => k.size === 0 || (p.kindId !== null && k.has(p.kindId))).map((p) => p.id);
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

/**
 * Startseite und Schnelllinks: was der Spielleiter auf der Übersicht und unter der Suche sehen will.
 * Gespeichert in der Projektdatei; hier nur Daten und Rechnung.
 */
import { displayTitle } from './pages';
import { subtree, type TreeIndex } from './tree';
import type { Page } from './types';

/**
 * Eine Kategorie der Startseite, z. B. „Personen“. Dazu gehören alle Seiten der gewählten
 * Seitenarten – auf Wunsch nur die unter einer bestimmten Seite. Ohne Seitenart zählt alles,
 * was unter dieser Seite liegt.
 */
export interface HomeCategory {
  id: string;
  /** Leer = Name der Seitenart oder der Seite. */
  name: string;
  /** Leer = Symbol der Seitenart oder der Seite. */
  icon: string;
  /** IDs der Vorlagen (Seitenarten); die erste dient für „+ anlegen“. */
  kinds: string[];
  /** Nur Seiten darunter zählen; neue Seiten landen hier. null = überall, neue Seiten ganz oben. */
  placeId: string | null;
}

export interface HomeConfig {
  title: string;
  subtitle: string;
  /** null = noch nicht eingestellt: je Seitenart mit Seiten eine Kategorie. */
  categories: HomeCategory[] | null;
}

export interface Layout {
  quickLinks: string[];
  home: HomeConfig;
}

export const EMPTY_LAYOUT: Layout = { quickLinks: [], home: { title: '', subtitle: '', categories: null } };

type Lookup = (id: string) => Page | undefined;

const alive = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null;

export function newCategory(id: string): HomeCategory {
  return { id, name: '', icon: '', kinds: [], placeId: null };
}

/** Seitenarten, die noch eine Vorlage haben. */
export function categoryKinds(cat: HomeCategory, get: Lookup): Page[] {
  return cat.kinds.map(get).filter((p): p is Page => alive(p) && p.isTemplate);
}

export function categoryPlace(cat: HomeCategory, get: Lookup): Page | undefined {
  const p = cat.placeId === null ? undefined : get(cat.placeId);
  return alive(p) && !p.isTemplate ? p : undefined;
}

export function categoryName(cat: HomeCategory, get: Lookup): string {
  if (cat.name.trim()) return cat.name.trim();
  const kind = categoryKinds(cat, get)[0];
  if (kind) return displayTitle(kind);
  const place = categoryPlace(cat, get);
  return place ? displayTitle(place) : 'Neue Kategorie';
}

export function categoryIcon(cat: HomeCategory, get: Lookup): string {
  return cat.icon || categoryKinds(cat, get)[0]?.icon || categoryPlace(cat, get)?.icon || 'folder';
}

const byTitle = (a: Page, b: Page) => displayTitle(a).localeCompare(displayTitle(b), 'de');

/** Alle Seiten einer Kategorie, nach Titel. Ohne Seitenart und ohne Ort ist sie leer. */
export function categoryPages(cat: HomeCategory, all: Iterable<Page>, tree: TreeIndex): Page[] {
  const kinds = new Set(cat.kinds);
  const placeId = cat.placeId;
  const place = placeId === null ? undefined : tree.get(placeId);
  if (placeId !== null && !alive(place)) return [];
  if (kinds.size === 0 && !place) return [];
  const pool = place ? subtree(tree, place.id).slice(1) : [...all].filter((p) => alive(p) && !p.isTemplate);
  return pool.filter((p) => kinds.size === 0 || (p.kindId !== null && kinds.has(p.kindId))).sort(byTitle);
}

/** Vorschlag, solange nichts eingestellt ist: je Seitenart, aus der es Seiten gibt, eine Kategorie. */
export function autoCategories(all: Iterable<Page>, tree: TreeIndex): HomeCategory[] {
  const used = new Set<string>();
  for (const p of all) if (alive(p) && !p.isTemplate && p.kindId) used.add(p.kindId);
  const out: HomeCategory[] = [];
  const walk = (parentId: string | null) => {
    for (const t of tree.children(parentId, 'templates')) {
      if (used.has(t.id)) out.push({ ...newCategory(`auto:${t.id}`), kinds: [t.id] });
      walk(t.id);
    }
  };
  walk(null);
  return out;
}

export function shownCategories(home: HomeConfig, all: Iterable<Page>, tree: TreeIndex): HomeCategory[] {
  return home.categories ?? autoCategories(all, tree);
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

function reviveCategory(raw: Record<string, unknown>, index: number): HomeCategory {
  return {
    id: str(raw.id) || `k${index}`,
    name: str(raw.name),
    icon: str(raw.icon),
    kinds: Array.isArray(raw.kinds) ? [...new Set(raw.kinds.filter((x): x is string => typeof x === 'string'))] : [],
    placeId: typeof raw.placeId === 'string' ? raw.placeId : null,
  };
}

export function reviveLayout(raw: unknown): Layout {
  if (!isRecord(raw)) return EMPTY_LAYOUT;
  const home = isRecord(raw.home) ? raw.home : {};
  let categories: HomeCategory[] | null = null;
  if (Array.isArray(home.categories)) categories = home.categories.filter(isRecord).map(reviveCategory);
  // Frühere Fassung: Kacheln je Seite – werden zu Kategorien „alles unter dieser Seite“.
  else if (Array.isArray(home.tiles))
    categories = home.tiles
      .filter(isRecord)
      .filter((t) => typeof t.pageId === 'string')
      .map((t, i) => ({ ...newCategory(`k${i}`), name: str(t.label), icon: str(t.icon), placeId: t.pageId as string }));
  return {
    quickLinks: Array.isArray(raw.quickLinks) ? [...new Set(raw.quickLinks.filter((x): x is string => typeof x === 'string'))] : [],
    home: { title: str(home.title), subtitle: str(home.subtitle), categories },
  };
}

/**
 * Startseite und Schnelllinks: was der Spielleiter auf der Übersicht und unter der Suche sehen will.
 * Gespeichert in der Projektdatei; hier nur Daten und Rechnung.
 */
import { subtree, type TreeIndex } from './tree';
import type { Page } from './types';

/** Eine Kachel der Startseite zeigt einen Bereich (eine Seite mit ihren Unterseiten). */
export interface HomeTile {
  pageId: string;
  /** Eigene Beschriftung; leer = Titel der Seite. */
  label: string;
  /** Eigenes Symbol; null = Symbol der Seite. */
  icon: string | null;
  /** „+ anlegen“ nimmt diese Vorlage; null = fragen wie sonst auch. */
  templateId: string | null;
}

export interface HomeConfig {
  title: string;
  subtitle: string;
  /** null = noch nicht eingestellt: alle obersten Seiten erscheinen als Kacheln. */
  tiles: HomeTile[] | null;
}

export interface Layout {
  quickLinks: string[];
  home: HomeConfig;
}

export const EMPTY_LAYOUT: Layout = { quickLinks: [], home: { title: '', subtitle: '', tiles: null } };

export interface ShownTile extends HomeTile {
  page: Page;
  /** Anzahl aller Unterseiten (auch tiefer liegender). */
  count: number;
}

export function tileFor(page: Page): HomeTile {
  return { pageId: page.id, label: '', icon: null, templateId: null };
}

/** Kacheln wie eingestellt; Seiten im Papierkorb oder gelöschte fallen weg, bis sie zurück sind. */
export function shownTiles(home: HomeConfig, tree: TreeIndex): ShownTile[] {
  const tiles = home.tiles ?? tree.children(null, 'world').map(tileFor);
  const out: ShownTile[] = [];
  for (const t of tiles) {
    const page = tree.get(t.pageId);
    if (!page || page.deletedAt !== null) continue;
    out.push({ ...t, page, count: subtree(tree, page.id).length - 1 });
  }
  return out;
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

export function reviveLayout(raw: unknown): Layout {
  if (!isRecord(raw)) return EMPTY_LAYOUT;
  const home = isRecord(raw.home) ? raw.home : {};
  const tiles = Array.isArray(home.tiles)
    ? home.tiles.filter(isRecord).filter((t) => typeof t.pageId === 'string').map((t) => ({
        pageId: t.pageId as string,
        label: typeof t.label === 'string' ? t.label : '',
        icon: typeof t.icon === 'string' ? t.icon : null,
        templateId: typeof t.templateId === 'string' ? t.templateId : null,
      }))
    : null;
  return {
    quickLinks: Array.isArray(raw.quickLinks) ? [...new Set(raw.quickLinks.filter((x): x is string => typeof x === 'string'))] : [],
    home: {
      title: typeof home.title === 'string' ? home.title : '',
      subtitle: typeof home.subtitle === 'string' ? home.subtitle : '',
      tiles,
    },
  };
}

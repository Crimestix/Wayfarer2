/**
 * „Liegt in“: ein Pin oder eine Fläche auf der Karte von Seite P, die mit Seite Q verknüpft ist, heißt „Q liegt in P“.
 * Ketten gehen beliebig tief (Weltkarte › Königreich › Stadt › Tor …). Nur zum Zeigen – der Baum bleibt, wie er ist.
 */
import { isMapTab } from './map';
import type { Page } from './types';

/** Je Seite die Seiten, auf deren Karten sie liegt (in Reihenfolge der Seiten, ohne Doppelte). */
export type ContainerIndex = ReadonlyMap<string, readonly string[]>;

/** Index aufbauen: Pins und Flächen auf Karten von Seiten außerhalb des Papierkorbs (ohne Vorlagen). */
export function buildContainerIndex(pages: readonly Page[]): ContainerIndex {
  const out = new Map<string, string[]>();
  const add = (child: string, parent: string) => {
    if (child === parent) return;
    const list = out.get(child);
    if (!list) out.set(child, [parent]);
    else if (!list.includes(parent)) list.push(parent);
  };
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate) continue;
    for (const t of p.tabs) {
      if (!isMapTab(t)) continue;
      for (const pin of t.map.pins) if (pin.pageId !== null) add(pin.pageId, p.id);
      for (const s of t.map.shapes) if (s.kind === 'region' && s.pageId !== null) add(s.pageId, p.id);
    }
  }
  return out;
}

export const LIEGT_IN_LIMIT = 20;
const MAX_DEPTH = 32;

/**
 * Alle Ketten, in denen die Seite liegt – je Kette die nächste Stelle zuerst („Taverne › Hafenstadt › Königreich“).
 * Liegt eine Stelle selbst an mehreren Orten, verzweigt die Kette. Kreise enden, sobald eine Seite wiederkäme;
 * höchstens `limit` Ketten.
 */
export function liegtIn(index: ContainerIndex, pageId: string, get: (id: string) => Page | undefined, limit = LIEGT_IN_LIMIT): Page[][] {
  const chains: Page[][] = [];
  const walk = (id: string, chain: Page[], seen: ReadonlySet<string>) => {
    if (chains.length >= limit) return;
    const parents = (index.get(id) ?? []).flatMap((pid) => {
      const p = get(pid);
      return p && p.deletedAt === null && !seen.has(pid) ? [p] : [];
    });
    if (parents.length === 0 || chain.length >= MAX_DEPTH) {
      if (chain.length > 0) chains.push(chain);
      return;
    }
    for (const p of parents) {
      if (chains.length >= limit) return;
      walk(p.id, [...chain, p], new Set([...seen, p.id]));
    }
  };
  walk(pageId, [], new Set([pageId]));
  return chains;
}

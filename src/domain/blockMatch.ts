/**
 * Welcher Block der Seitenleiste steht für welchen Block der Vorlage? Eine Regel für beide Wege –
 * das Zuweisen einer Art (kinds.ts) und das Angleichen (templateSync.ts) –, damit das eine nie
 * doppelt anlegt oder überschreibt, was das andere als vorhanden erkannt hat.
 */
import type { SidebarBlock } from './types';

/** Namen vergleichen: ohne Rand, ohne Groß/Klein, Leerraum vereinheitlicht. */
export const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Alle Feldnamen der Seite (vereinheitlicht), über alle Feldblöcke hinweg. */
export function fieldNames(blocks: readonly SidebarBlock[]): Set<string> {
  const names = new Set<string>();
  for (const b of blocks) if (b.kind === 'fields') for (const r of b.rows) if (r.name.trim() !== '') names.add(normName(r.name));
  return names;
}

/**
 * Zu jedem Block der Vorlage der Block der Seite, der schon für ihn steht (oder null).
 * Reihenfolge der Suche: Herkunft; Skala nach Schlüssel, dann Titel; Meter nach Beschriftung;
 * Bild nach Position; Felder: der n-te Feldblock ohne Herkunft. Jeder Block zählt nur einmal.
 * Ein Meter oder eine Skala mit anderem Namen gilt nie als derselbe Block.
 */
export function matchBlocks(tpl: readonly SidebarBlock[], own: readonly SidebarBlock[]): (SidebarBlock | null)[] {
  const used = new Set<string>();
  const free = (b: SidebarBlock) => !used.has(b.id);
  const find = (t: SidebarBlock, ti: number): SidebarBlock | undefined => {
    const bySource = own.find((b) => free(b) && b.sourceId === t.id);
    if (bySource) return bySource;
    if (t.kind === 'scale') {
      const byKey = t.key ? own.find((b) => free(b) && b.kind === 'scale' && b.key === t.key) : undefined;
      if (byKey || !t.title.trim()) return byKey;
      return own.find((b) => free(b) && b.kind === 'scale' && normName(b.title) === normName(t.title));
    }
    if (t.kind === 'meter') return own.find((b) => free(b) && b.kind === 'meter' && normName(b.label) === normName(t.label));
    const nth = tpl.slice(0, ti).filter((x) => x.kind === t.kind).length;
    // Hat die Seite schon ein Bild an dieser Stelle, kommt kein leerer Bildplatz dazu.
    if (t.kind === 'image') {
      const c = own.filter((b) => b.kind === 'image')[nth];
      return c && free(c) ? c : undefined;
    }
    // Felder älterer Seiten ohne Herkunft: der n-te Feldblock gilt als derselbe.
    const c = own.filter((b) => b.kind === t.kind && !b.sourceId)[nth];
    return c && free(c) ? c : undefined;
  };
  return tpl.map((t, ti) => {
    const b = find(t, ti);
    if (!b) return null;
    used.add(b.id);
    return b;
  });
}

/** Gehört der gefundene Block zu einer anderen Vorlage? Dann bleibt er, wie er ist. */
export const isForeign = (own: SidebarBlock, t: SidebarBlock) => own.sourceId !== undefined && own.sourceId !== t.id;

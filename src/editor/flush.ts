import type { BlockData } from '../domain/blocks';

/** Offene Editoren melden sich hier an, damit vor jedem Seitenwechsel alles übernommen wird. */
const flushers = new Set<() => void>();

export function registerFlusher(fn: () => void): () => void {
  flushers.add(fn);
  return () => flushers.delete(fn);
}

export function flushEditors(): void {
  for (const fn of flushers) fn();
}

/** Offene Editoren, die ihren Text neu laden können, wenn er von außen geändert wurde. */
const reloaders = new Set<(pageId: string) => void>();

export function registerReloader(fn: (pageId: string) => void): () => void {
  reloaders.add(fn);
  return () => reloaders.delete(fn);
}

/**
 * Der Text einer Seite wurde außerhalb ihres Editors geändert (z. B. eine Idee übernommen oder zurückgenommen):
 * offene Editoren dieser Seite zeigen danach den gespeicherten Stand. Vorher `flushEditors()` aufrufen.
 */
export function reloadEditors(pageId: string): void {
  for (const fn of reloaders) fn(pageId);
}

/** Offene Editoren, die einen Block in ihrem Text selbst ändern können (Fläche „Als eigene Fläche“ am Tisch). */
const blockWriters = new Set<(pageId: string, blockId: string, data: BlockData) => boolean>();

export function registerBlockWriter(fn: (pageId: string, blockId: string, data: BlockData) => boolean): () => void {
  blockWriters.add(fn);
  return () => blockWriters.delete(fn);
}

/**
 * Ändert einen Block in den offenen Editoren dieser Seite – Schreibmarke und Rollstand bleiben. true, wenn mindestens
 * ein Editor ihn hatte (er speichert dann selbst); sonst muss der Aufrufer die Seite ändern.
 */
export function writeBlockInEditors(pageId: string, blockId: string, data: BlockData): boolean {
  let hit = false;
  for (const fn of blockWriters) if (fn(pageId, blockId, data)) hit = true;
  return hit;
}

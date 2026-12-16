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

/**
 * Wie ein Schreiben von außen in einen offenen Editor kommt. `history: false` = nicht in „Rückgängig“ des Editors
 * (etwa Werte, die ein Spieler geändert hat – Strg+Z des Spielleiters darf sie nie zurücksetzen).
 */
export interface ExternalWrite {
  history?: boolean;
}

/** Offene Editoren, die ihren Text neu laden können, wenn er von außen geändert wurde. */
const reloaders = new Set<(pageId: string, opts: ExternalWrite) => void>();

export function registerReloader(fn: (pageId: string, opts: ExternalWrite) => void): () => void {
  reloaders.add(fn);
  return () => reloaders.delete(fn);
}

/**
 * Der Text einer Seite wurde außerhalb ihres Editors geändert (z. B. eine Idee übernommen oder zurückgenommen):
 * offene Editoren dieser Seite zeigen danach den gespeicherten Stand. Vorher `flushEditors()` aufrufen.
 */
export function reloadEditors(pageId: string, opts: ExternalWrite = {}): void {
  for (const fn of reloaders) fn(pageId, opts);
}

/** Offene Editoren, die einen Block in ihrem Text selbst ändern können (Fläche „Als eigene Fläche“ am Tisch). */
const blockWriters = new Set<(pageId: string, blockId: string, data: BlockData, opts: ExternalWrite) => boolean>();

export function registerBlockWriter(fn: (pageId: string, blockId: string, data: BlockData, opts: ExternalWrite) => boolean): () => void {
  blockWriters.add(fn);
  return () => blockWriters.delete(fn);
}

/**
 * Ändert einen Block in den offenen Editoren dieser Seite – Schreibmarke und Rollstand bleiben. true, wenn mindestens
 * ein Editor ihn hatte (er speichert dann selbst); sonst muss der Aufrufer die Seite ändern.
 */
export function writeBlockInEditors(pageId: string, blockId: string, data: BlockData, opts: ExternalWrite = {}): boolean {
  let hit = false;
  for (const fn of blockWriters) if (fn(pageId, blockId, data, opts)) hit = true;
  return hit;
}

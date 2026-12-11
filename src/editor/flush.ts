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

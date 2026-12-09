/** Offene Editoren melden sich hier an, damit vor jedem Seitenwechsel alles übernommen wird. */
const flushers = new Set<() => void>();

export function registerFlusher(fn: () => void): () => void {
  flushers.add(fn);
  return () => flushers.delete(fn);
}

export function flushEditors(): void {
  for (const fn of flushers) fn();
}

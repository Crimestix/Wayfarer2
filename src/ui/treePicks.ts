/** Auswahl mehrerer Seiten im Baum (Strg+Klick, Umschalt+Klick) – eine für alle Bereiche, nur solange das Fenster offen ist. */
import { useSyncExternalStore } from 'react';

let picks: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export const getPicks = (): ReadonlySet<string> => picks;

export function setPicks(next: Iterable<string>): void {
  const set = new Set(next);
  if (set.size === 0 && picks.size === 0) return;
  picks = set;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const usePicks = (): ReadonlySet<string> => useSyncExternalStore(subscribe, getPicks);

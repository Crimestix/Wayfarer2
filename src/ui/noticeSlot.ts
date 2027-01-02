/** Der Platz einer offenen Zeitleiste für Meldungen: Dort stehen sie in ihrer eigenen Zeile, statt über den Karten zu schweben. */
import { useSyncExternalStore } from 'react';

let slots: HTMLElement[] = [];
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());

/** Als `ref` an das leere Element hängen. */
export function holdNotices(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return undefined;
  slots = [...slots, el];
  tell();
  return () => {
    slots = slots.filter((s) => s !== el);
    tell();
  };
}

const subscribe = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
export const useNoticeSlot = (): HTMLElement | null => useSyncExternalStore(subscribe, () => slots[slots.length - 1] ?? null);

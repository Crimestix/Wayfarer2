import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface SuggestState<T> {
  open: boolean;
  items: T[];
  index: number;
  rect: DOMRect | null;
  query: string;
  select: ((item: T) => void) | null;
}

/** Zustand eines Vorschlagsmenüs („/“ oder „@“), außerhalb von React gehalten. */
export class SuggestStore<T> {
  state: SuggestState<T> = { open: false, items: [], index: 0, rect: null, query: '', select: null };
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  snapshot = () => this.state;

  set(patch: Partial<SuggestState<T>>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Die render-Funktion für @tiptap/suggestion. `onClose`: das Menü ging zu (Escape oder Schreibmarke weg). */
  renderer(onClose?: () => void) {
    const fromProps = (p: SuggestionProps<T, T>) => ({
      open: true,
      items: p.items,
      rect: p.clientRect?.() ?? null,
      query: p.query,
      select: (item: T) => p.command(item),
    });
    return () => ({
      onStart: (p: SuggestionProps<T, T>) => this.set({ ...fromProps(p), index: 0 }),
      onUpdate: (p: SuggestionProps<T, T>) => this.set({ ...fromProps(p), index: Math.min(this.state.index, Math.max(0, p.items.length - 1)) }),
      onKeyDown: ({ event }: SuggestionKeyDownProps) => {
        const { items, index, select } = this.state;
        if (event.key === 'Escape') {
          this.set({ open: false });
          onClose?.();
          return true;
        }
        if (items.length === 0) return false;
        if (event.key === 'ArrowDown') {
          this.set({ index: (index + 1) % items.length });
          return true;
        }
        if (event.key === 'ArrowUp') {
          this.set({ index: (index - 1 + items.length) % items.length });
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const item = items[index];
          if (item && select) select(item);
          return true;
        }
        return false;
      },
      onExit: () => {
        this.set({ open: false, select: null });
        onClose?.();
      },
    });
  }
}

export function SuggestPopup<T>({
  store,
  render,
  empty,
  sections,
  className = '',
}: {
  store: SuggestStore<T>;
  render: (item: T, active: boolean) => ReactNode;
  empty?: string;
  /** Überschriften vor einzelnen Einträgen (nicht wählbar; Index und Tastatur bleiben bei den Einträgen). */
  sections?: (query: string) => { start: number; label: string }[];
  className?: string;
}) {
  const s = useSyncExternalStore(store.subscribe, store.snapshot);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!s.open || !s.rect || !ref.current) return;
    const h = ref.current.offsetHeight;
    const w = ref.current.offsetWidth;
    const below = s.rect.bottom + 6;
    const y = below + h > window.innerHeight - 8 ? Math.max(8, s.rect.top - h - 6) : below;
    setPos({ x: Math.min(s.rect.left, window.innerWidth - w - 8), y });
  }, [s.open, s.rect, s.items.length]);

  useLayoutEffect(() => {
    ref.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [s.index]);

  if (!s.open) return null;
  const headings = new Map((sections?.(s.query) ?? []).map((h) => [h.start, h.label]));
  return createPortal(
    <div ref={ref} className={`suggest ${className}`} style={{ left: pos.x, top: pos.y }} onMouseDown={(e) => e.preventDefault()}>
      {s.items.length === 0 && empty && <div className="suggest-empty">{empty}</div>}
      {s.items.map((item, i) => (
        <Fragment key={i}>
          {headings.has(i) && <div className="suggest-heading">{headings.get(i)}</div>}
          <div
            className={`suggest-item${i === s.index ? ' active' : ''}`}
            onMouseEnter={() => store.set({ index: i })}
            onClick={() => s.select?.(item)}
          >
            {render(item, i === s.index)}
          </div>
        </Fragment>
      ))}
    </div>,
    document.body,
  );
}

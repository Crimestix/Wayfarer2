import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Page, Section } from '../domain/types';
import type { Workspace } from '../storage/workspace';

export interface Point {
  x: number;
  y: number;
}

export interface NewPageRequest {
  parentId: string | null;
  section: Section;
  /** Bildschirmstelle für die Auswahl „Leere Seite / Vorlage“. */
  at: Point;
  title?: string;
  /** Nach dem Anlegen statt die Seite zu öffnen nur melden (z. B. für @-Verweise). */
  onCreated?: (page: Page) => void;
  open?: boolean;
}

export interface AppApi {
  ws: Workspace;
  currentId: string | null;
  openPage(id: string | null): void;
  createPage(input: { parentId: string | null; section: Section; templateId?: string | null; title?: string; open?: boolean }): Page;
  /** Fragt „Leere Seite“ oder Vorlage, sofern Vorlagen vorhanden sind. */
  requestNewPage(req: NewPageRequest): void;
  trashPage(id: string): void;
  expand(ids: string[]): void;
  openSearch(): void;
  /** Wird nach dem Öffnen einer neuen Seite gesetzt, damit der Titel den Fokus bekommt. */
  focusTitleFor: { current: string | null };
  imageUrl(file: string): string;
  saveImageFile(file: File): Promise<string>;
}

export const AppContext = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const api = useContext(AppContext);
  if (!api) throw new Error('AppContext fehlt');
  return api;
}

/** Abonniert den Workspace: die Komponente zeichnet bei jeder Änderung neu. */
export function useWorkspace(): Workspace {
  const { ws } = useApp();
  useSyncExternalStore(ws.subscribe, ws.getVersion);
  return ws;
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nur Bequemlichkeit – ohne Speicher geht es auch.
  }
}

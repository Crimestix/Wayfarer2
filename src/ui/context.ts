import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Page, Section, ShelfArea, StoryKind } from '../domain/types';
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
  /** Art der neuen Seite in der Geschichte (Akt, Kapitel, Szene); weggelassen oder null = ohne Art. */
  storyKind?: StoryKind | null;
}

/** Wohin „Seiten zuweisen …“ zielt: auf eine Art (Vorlage) oder eine Kategorie der Startseite. */
export type AssignTarget = { kindId: string } | { categoryId: string };

/** Ruhige Meldung am unteren Rand; mit `undo` bleibt sie stehen, bis sie geschlossen wird. */
export interface Notice {
  text: string;
  undo?: () => void;
  /** Meldung nach dem Zurücknehmen (etwa, wenn nur ein Teil zurückgenommen wurde); fehlt sie: „Zurückgenommen.“ */
  undone?: () => string;
  /** Ein weiterer Knopf (etwa „Spieler am Tisch …“); mit ihm bleibt die Meldung ebenfalls stehen. */
  action?: { label: string; run: () => void };
  /** Was es dazu aufzulisten gibt: ein kurzer Satz, der die Liste auf- und zuklappt. */
  details?: { text: string; list: string[] };
  /**
   * Nur ein Angebot (Hinweis beim Einfügen): verdrängt keine stehende Meldung mit „Zurücknehmen“ oder eigenem Knopf –
   * sonst wäre deren Knopf weg.
   */
  soft?: boolean;
}

/** Wie „Aus Text übernehmen …“ geöffnet wird: Ziel-Vorschlag (Rechtsklick, /-Menü) und schon eingefügter Inhalt. */
export interface PasteImportRequest {
  near?: { area: ShelfArea; parentId: string | null };
  initial?: { html: string | null; text: string };
}

/** Wie „Zeitleiste importieren“ geöffnet wird: schon Eingefügtes (Text oder Datei, auch ein ZIP) und die Zeitleiste, auf der das geschah. */
export interface TimelineImportRequest {
  text?: string;
  file?: File;
  open?: { pageId: string; tabId: string };
}

export interface TabRequest {
  pageId: string;
  /** null = die Hauptseite („Übersicht“). */
  tabId: string | null;
  /** Fortlaufende Nummer; jede Anfrage bekommt eine neue, auch nach einem Öffnen ohne Reiterwunsch. */
  n: number;
}

export interface AppApi {
  ws: Workspace;
  /** Wird gerade geleitet (an einem der beiden Tische)? Dann schreiben etwa Buchungen in die Mitschrift. */
  playing?: boolean;
  /** Am Tisch: einen Block (Seitenleiste oder Text) als eigene Fläche öffnen bzw. nach vorn holen. */
  openBlockPanel?: (pageId: string, blockId: string) => void;
  currentId: string | null;
  /**
   * `tabId`: gleich diesen Reiter zeigen (Verweis-Eintrag mit Zielreiter); `null` heißt ausdrücklich die
   * Hauptseite, weggelassen heißt „kein Wunsch“. `reveal: false` lässt den
   * Baum, wie er ist – sonst klappt er bis zum Zuhause der Seite auf.
   *
   * Beim Leiten heißt Öffnen nur *ansehen*: die Seite kommt in die Vorschau des Tisches oder nach vorn; Ort der
   * Gruppe und aktive Szene bleiben. `beside`: ausdrücklich als eigene, behaltene Fläche daneben;
   * `keep`: dorthin, wo die Vorschau läge, aber behalten (eine eben angelegte Seite).
   */
  openPage(id: string | null, opts?: { tabId?: string | null; reveal?: boolean; beside?: boolean; keep?: boolean }): void;
  /** Reiter, den die gerade geöffnete Seite zeigen soll (nur beim Vorbereiten); `n` zählt die Aufrufe. */
  tabRequest: TabRequest | null;
  /** Öffnet die Chronik (beim Vorbereiten); mit `entryId` gleich an dieser Zeile der Mitschrift. */
  openChronicle(entryId?: string): void;
  /** Öffnet den Kalender der Welt (beim Vorbereiten). */
  openCalendar?: () => void;
  /** Zeile, an der die Chronik aufgehen soll; `n` zählt die Aufrufe. */
  chronicleRequest: { entryId: string; n: number } | null;
  createPage(input: { parentId: string | null; section: Section; templateId?: string | null; title?: string; open?: boolean; storyKind?: StoryKind | null }): Page;
  /** Fragt „Leere Seite“ oder Vorlage, sofern Vorlagen vorhanden sind. */
  requestNewPage(req: NewPageRequest): void;
  trashPage(id: string): void;
  expand(ids: string[]): void;
  /** Klappt den Bereich „Geschichte“ im Baum auf. */
  showStory(): void;
  openSearch(): void;
  /** Öffnet „Seiten zuweisen …“ für eine Art oder eine Kategorie. */
  assignPages(target: AssignTarget): void;
  notify(notice: Notice): void;
  /** Öffnet „Aus Text übernehmen …“ (Einfüge-Import); fehlt in Teil-Ansichten ohne dieses Fenster. */
  openPasteImport?: (req?: PasteImportRequest) => void;
  /** Öffnet „Zeitleiste importieren“; fehlt in Teil-Ansichten ohne dieses Fenster. */
  openTimelineImport?: (req?: TimelineImportRequest) => void;
  /** Öffnet „Regeln auffrischen …“; fehlt in Teil-Ansichten ohne dieses Fenster. */
  openPasteRefresh?: () => void;
  /** Öffnet das kleine Fenster, in dem die Arten der Geschichte (Akt, Kapitel, Szene) umbenannt werden. */
  openStoryKindNames(): void;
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

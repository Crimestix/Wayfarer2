/** Kleine Handgriffe rund um den Zeitleisten-Import: zurücknehmen, für Claude kopieren, das Neue zeigen. */
import { timelineForClaude } from '../domain/timelineImport';
import { timelineCalendar } from '../domain/timelineTab';
import { undoText } from '../domain/timelineUndo';
import type { Page } from '../domain/types';
import { flushEditors, reloadEditors } from '../editor/flush';
import { loadTimelineBackup, undoTimelineImport } from '../storage/timelineImport';
import type { AppApi } from './context';

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ── Welche Zeitleiste gerade offen ist, und was sie zeigen soll ──

let shown: { pageId: string; tabId: string } | null = null;
const wanted = new Map<string, string[]>();
const watchers = new Set<() => void>();

/** Die offene Zeitleiste – Ziel für Einträge ohne Kopf. */
export const shownTimeline = (): { pageId: string; tabId: string } | null => shown;

/** Meldet eine sichtbare Zeitleiste an; `onReveal` bekommt die Karten, die sie zeigen soll. */
export function watchTimeline(at: { pageId: string; tabId: string }, onReveal: (cards: string[]) => void): () => void {
  shown = at;
  const look = () => {
    const cards = wanted.get(at.tabId);
    if (!cards) return;
    wanted.delete(at.tabId);
    onReveal(cards);
  };
  watchers.add(look);
  look();
  return () => {
    watchers.delete(look);
    if (shown === at) shown = null;
  };
}

/** Öffnet die Zeitleiste so, dass diese Karten zu sehen sind. */
export function revealCards(app: AppApi, pageId: string, tabId: string, cards: string[]): void {
  wanted.set(tabId, cards);
  app.openPage(pageId, { tabId });
  for (const look of watchers) look();
}

// ── Zurücknehmen ──

/** Nimmt den letzten Import zurück und sagt, was deshalb blieb. */
export async function undoLastImport(app: AppApi): Promise<void> {
  const { ws } = app;
  try {
    flushEditors();
    const backup = await loadTimelineBackup(ws);
    const undo = await undoTimelineImport(ws, Date.now());
    if (!undo) {
      app.notify({ text: 'Es gibt keinen Import, der sich zurücknehmen lässt.' });
      return;
    }
    for (const p of undo.pages) reloadEditors(p.id, { history: false });
    // Liegt die offene Seite jetzt im Papierkorb, geht es zurück zur Zeitleiste – gibt es auch die nicht mehr, zum Anfang.
    const open = app.currentId === null ? undefined : ws.get(app.currentId);
    if (open && open.deletedAt !== null) {
      const home = backup ? ws.get(backup.pageId) : undefined;
      app.openPage(home && home.deletedAt === null ? home.id : null);
    }
    app.notify({ text: undoText(undo) });
  } catch (e) {
    app.notify({ text: `Zurücknehmen gescheitert, es ist alles wie zuvor: ${message(e)}` });
  }
}

/** „„Zeitleiste“, 2. 1. 2027, 17:40“ – für den Menüpunkt; null = nichts zurückzunehmen. */
export async function lastImportNote(app: AppApi): Promise<string | null> {
  const backup = await loadTimelineBackup(app.ws);
  if (!backup) return null;
  return `„${backup.title}“, ${new Date(backup.at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\.(?=\d)/g, '. ')}`;
}

// ── Für Claude kopieren ──

export async function copyForClaude(app: AppApi, page: Page, tabId: string): Promise<void> {
  const { ws } = app;
  flushEditors();
  const now = ws.get(page.id) ?? page;
  const timeline = now.tabs.find((t) => t.id === tabId)?.timeline;
  if (!timeline) return;
  const text = timelineForClaude({ page: now, tabId, timeline, cal: timelineCalendar(ws.world.calendar), get: (id) => ws.get(id) });
  try {
    await navigator.clipboard.writeText(text);
    app.notify({ text: 'Kopiert. Füge es bei Claude ein und sag, was dazukommen soll. Die Antwort fügst du hier mit Strg+V ein.' });
  } catch (e) {
    app.notify({ text: `Kopieren gescheitert: ${message(e)}` });
  }
}

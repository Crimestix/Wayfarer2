/**
 * Rechnungen des Tisches mit einer Ansicht (`ui/LiveDesk`): welche Szene am Ort wartet, ob die Mitte einem
 * Ortswechsel folgt, wohin „Ort wechseln“ führt, wo die Gruppenmarke dann steht – und die gespeicherte Gruppe und
 * Liste „Im Blick“ (`DeskData`, mit dem Tisch in der Kampagne).
 */
import { linksOf, type PageMap } from './map';
import { sceneTimeMatches } from './scenes';
import type { DeskData } from './table';
import type { TreeIndex } from './tree';
import { ancestors } from './tree';
import type { World } from './calendar';
import type { DocNode, Page, SidebarBlock } from './types';

type Lookup = (id: string) => Page | undefined;

/** Was die Mitte zeigt: eine Seite, wahlweise mit Reiter (null = Hauptseite). */
export interface DeskView {
  id: string;
  tab: string | null;
}

/** Eine Seite, die am Tisch zählt: nicht im Papierkorb, keine Vorlage. */
export const usablePage = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null && !p.isTemplate;

/** Der Kartenreiter einer Seite, wenn sie einen hat. */
export const mapTabOf = (p: Pick<Page, 'tabs'>) => p.tabs.find((t) => t.map !== undefined);

/** Liegt die Szene an diesem Ort – auf seiner Karte oder an einem Pin, der zu ihm führt? */
export function stagedAt(scene: Pick<Page, 'stage'>, place: Pick<Page, 'id'>, get: Lookup): boolean {
  const s = scene.stage;
  if (!s) return false;
  if (s.mapPageId === place.id) return true;
  const map = get(s.mapPageId)?.tabs.find((t) => t.id === s.mapTabId)?.map;
  return map?.pins.some((pin) => pin.id === s.pinId && pin.pageId === place.id) === true;
}

/** Szenen, die am Ort spielen und zur Uhrzeit passen – in der Reihenfolge der Geschichte. */
export function scenesHere(place: Page | undefined, pages: readonly Page[], world: Pick<World, 'calendar' | 'now'>, get: Lookup): Page[] {
  if (!place) return [];
  return pages
    .filter((p) => usablePage(p) && p.story && stagedAt(p, place, get) && sceneTimeMatches(p, world))
    .sort((a, b) => a.order - b.order);
}

/** Was die Mitte nach einem Ortswechsel vorschlägt: die erste noch nicht gespielte Szene dort, sonst den Ort selbst. */
export function suggestionAt(place: Page | undefined, here: readonly Page[]): Page | undefined {
  return here.find((p) => p.playState === null) ?? place;
}

/**
 * Folgt die Mitte einem Ortswechsel? Nur, wenn sie gerade dem Ort folgte: nichts offen, der Text des alten Ortes oder
 * die dort vorgeschlagene Szene. Eine Karte, eine andere Seite oder eine festgehaltene Ansicht bleibt stehen –
 * so reißt eine Reise auf der Karte die Karte nicht weg.
 */
export function followsPlace(input: { pinned: boolean; view: DeskView | null; oldPlaceId: string | null; oldSuggestionId: string | null }): boolean {
  const { pinned, view, oldPlaceId, oldSuggestionId } = input;
  if (pinned) return false;
  if (view === null) return true;
  if (view.tab !== null) return false;
  return view.id === oldPlaceId || view.id === oldSuggestionId;
}

/** Ein Schritt im Verlauf „Zurück“: das Neue kommt dazu, sofern es nicht dasselbe ist; höchstens `max` Schritte. */
export function pushHistory(history: readonly DeskView[], from: DeskView | null, to: DeskView, max = 30): DeskView[] {
  if (from === null || (from.id === to.id && from.tab === to.tab)) return [...history];
  return [...history, from].slice(-max);
}

/** Die nächste Seite der Geschichte unter derselben Elternseite. */
export function nextScene(page: Page, pages: readonly Page[]): Page | undefined {
  if (!page.story) return undefined;
  const siblings = pages.filter((p) => usablePage(p) && p.story && p.parentId === page.parentId).sort((a, b) => a.order - b.order);
  return siblings[siblings.indexOf(page) + 1];
}

/** Karte, auf der ein Pin zur Seite führt: die erste Karte der Seite selbst oder einer Seite darüber, die so einen Pin hat. */
export function pinOfPlace(tree: TreeIndex, placeId: string): { pageId: string; tabId: string; pinId: string; map: PageMap } | null {
  const place = tree.get(placeId);
  if (!place || place.deletedAt !== null) return null;
  for (const page of [place, ...ancestors(tree, placeId)]) {
    if (page.deletedAt !== null) continue;
    for (const tab of page.tabs) {
      const pin = tab.map?.pins.find((p) => p.pageId === placeId);
      if (tab.map && pin) return { pageId: page.id, tabId: tab.id, pinId: pin.id, map: tab.map };
    }
  }
  return null;
}

/** Seiten, die über eine Verbindung direkt am Pin des Ortes hängen – auf der Karte, auf der ein Pin zum Ort führt. */
export function linkedPlaces(tree: TreeIndex, placeId: string | null, get: Lookup): Page[] {
  if (placeId === null) return [];
  const at = pinOfPlace(tree, placeId);
  if (!at) return [];
  return linksOf(at.map, at.pinId)
    .map(({ other }) => at.map.pins.find((p) => p.id === other)?.pageId ?? null)
    .map((id) => (id === null ? undefined : get(id)))
    .filter(usablePage);
}

/**
 * Ziele für „Ort wechseln“: über Verbindungen erreichbar, zuletzt besucht, am Ort (Orte mit Karte), Nachbarn mit Karte,
 * die Seite darüber. Ohne den Ort selbst, ohne Seiten der Geschichte und ohne Personen (sie haben einen Aufenthalt).
 */
export function destinations(input: {
  place: Page | undefined;
  linked: readonly Page[];
  recent: readonly (Page | undefined)[];
  present: readonly Page[];
  pages: readonly Page[];
  get: Lookup;
}): Page[] {
  const { place, get } = input;
  const siblings = place ? input.pages.filter((p) => p.parentId === place.parentId && mapTabOf(p) !== undefined) : [];
  const parent = place?.parentId ? get(place.parentId) : undefined;
  const all = [...input.linked, ...input.recent, ...input.present, ...siblings, parent];
  const seen = new Set<string>();
  return all.filter((p): p is Page => {
    if (!usablePage(p) || p === place || p.story || p.presence !== null || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

/** Zuletzt besuchte Orte: der vorige vorn, ohne den jetzigen, höchstens sechs. */
export function recentPlaces(recent: readonly string[], previous: string | null, now: string | null): string[] {
  return [...new Set([previous, ...recent])].filter((id): id is string => id !== null && id !== now).slice(0, 6);
}

/** Der Meter der Lebenspunkte einer Figur: ein Meter namens TP, HP, LP, Leben … */
export function hitPoints(page: Pick<Page, 'blocks'>): Extract<SidebarBlock, { kind: 'meter' }> | undefined {
  return page.blocks.find((b): b is Extract<SidebarBlock, { kind: 'meter' }> => b.kind === 'meter' && /^(tp|hp|lp|leben|lebenspunkte|trefferpunkte)$/i.test(b.label.trim()));
}

const nodeText = (n: DocNode): string => n.text ?? (n.content ? n.content.map(nodeText).join('') : String(n.attrs?.label ?? ''));

/** Kurzer Text zum Ort: die Zusammenfassung, sonst der erste Absatz mit Text – höchstens `max` Zeichen. */
export function placeBrief(place: Pick<Page, 'summary' | 'content'>, max = 230): string {
  const first = place.content.content?.find((n) => n.type === 'paragraph' && nodeText(n).trim() !== '');
  const text = (place.summary.trim() || (first ? nodeText(first) : '')).trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()} …` : text;
}

// ---------------------------------------------------------------- Gespeicherte Gruppe und „Im Blick“

export function toggleMember(desk: DeskData, id: string): DeskData {
  return { ...desk, party: desk.party.includes(id) ? desk.party.filter((p) => p !== id) : [...desk.party, id] };
}

export function addDeskNote(desk: DeskData, text: string): DeskData {
  const t = text.trim();
  return t === '' ? desk : { ...desk, notes: [...desk.notes, { text: t, done: false }] };
}

export function toggleDeskNote(desk: DeskData, index: number): DeskData {
  return { ...desk, notes: desk.notes.map((n, i) => (i === index ? { ...n, done: !n.done } : n)) };
}

export function removeDeskNote(desk: DeskData, index: number): DeskData {
  return { ...desk, notes: desk.notes.filter((_, i) => i !== index) };
}

/**
 * Version 0.1.9 hielt Gruppe und „Im Blick“ nur im Speicher des Rechners (`desk:1:<Ordner>`). Was dort steht, kommt
 * einmal in die Kampagne dazu – nichts geht verloren, nichts wird doppelt.
 */
export function mergeLegacyDesk(desk: DeskData, raw: unknown): DeskData {
  if (typeof raw !== 'object' || raw === null) return desk;
  const r = raw as { party?: unknown; tasks?: unknown };
  const party = Array.isArray(r.party) ? r.party.filter((id): id is string => typeof id === 'string' && id !== '') : [];
  const tasks = Array.isArray(r.tasks)
    ? r.tasks.flatMap((t): { text: string; done: boolean }[] => {
        if (typeof t !== 'object' || t === null) return [];
        const x = t as { text?: unknown; done?: unknown };
        return typeof x.text === 'string' && x.text.trim() !== '' ? [{ text: x.text.trim(), done: x.done === true }] : [];
      })
    : [];
  const known = new Set(desk.notes.map((n) => n.text));
  return {
    party: [...new Set([...desk.party, ...party])],
    notes: [...desk.notes, ...tasks.filter((t) => !known.has(t.text))],
  };
}

/**
 * Rechnungen des Spieltisches (`ui/LiveDesk`): welche Szene am Ort wartet, welche Szene gerade gespielt wird, wie
 * breit die Seitenspalten anfangs sind, wohin „Ort wechseln“ führt, wo die Gruppenmarke dann steht – und die
 * gespeicherte Gruppe und Liste „Im Blick“ (`DeskData`, mit dem Tisch in der Kampagne).
 *
 * Drei Dinge sind voneinander unabhängig: der Ort der Gruppe (`World.placeId`), die aktive Szene (`DeskData.scene`)
 * und das, was der Spielleiter gerade ansieht (die Flächen des Tisches). Keines ändert ein anderes von selbst.
 */
import { blockSources } from './blocks';
import { linksOf, type PageMap } from './map';
import { boundDef, fieldsOf, LIFE_NAME, lifeOf, type FieldSet } from './stats';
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

/** Was am Ort naheliegt: die erste noch nicht gespielte Szene dort, sonst der Ort selbst (für den ersten Tisch). */
export function suggestionAt(place: Page | undefined, here: readonly Page[]): Page | undefined {
  return here.find((p) => p.playState === null) ?? place;
}

/** Die Ansicht, die der Tisch in 0.1.9 zuletzt zeigte (auf diesem Rechner gemerkt) – oder null, wenn nichts Brauchbares dasteht. */
export function storedDeskView(raw: unknown): DeskView | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as { id?: unknown; tab?: unknown };
  if (typeof r.id !== 'string' || r.id === '') return null;
  return { id: r.id, tab: typeof r.tab === 'string' ? r.tab : null };
}

/** Breite der Seitenspalten (Ort links, Mitschrift rechts) in Prozent, solange nichts gemerkt ist – schmale Fenster lassen der Mitte mehr. */
export function defaultSideWidths(windowWidth: number): { left: number; right: number } {
  return windowWidth < 1400 ? { left: 20, right: 20 } : { left: 22, right: 22 };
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
  return page.blocks.find((b): b is Extract<SidebarBlock, { kind: 'meter' }> => b.kind === 'meter' && LIFE_NAME.test(b.label.trim()));
}

/** Wohin eine Änderung der Lebenspunkte geht: der Meter der Seitenleiste oder ein Feld eines Werte-Blocks im Text. */
export type LifeTarget = { kind: 'meter'; blockId: string } | { kind: 'stats'; blockId: string; fieldId: string; pool: boolean };

export interface PageLife {
  /** Name der Lebenspunkte auf dieser Seite (Beschriftung des Meters bzw. Name des Feldes). */
  name: string;
  cur: number;
  max: number;
  write: LifeTarget;
}

/**
 * Lebenspunkte einer Seite: der Meter TP/HP … der Seitenleiste (wie bisher), sonst das Lebensfeld des ersten
 * Werte-Blocks, der eines hat. null = keine.
 */
export function lifeOfPage(page: Pick<Page, 'blocks' | 'content' | 'tabs'> | undefined, sets: readonly FieldSet[]): PageLife | null {
  if (!page) return null;
  const m = hitPoints(page);
  if (m) return { name: m.label.trim(), cur: m.value, max: m.max, write: { kind: 'meter', blockId: m.id } };
  for (const b of blockSources(page)) {
    if (b.kind !== 'stats') continue;
    const life = lifeOf(b.stats, fieldsOf(b.stats, boundDef(b.stats, sets)));
    if (life) return { name: life.name, cur: life.cur, max: life.max, write: { kind: 'stats', blockId: b.id, fieldId: life.fieldId, pool: life.pool } };
  }
  return null;
}

const nodeText = (n: DocNode): string => n.text ?? (n.content ? n.content.map(nodeText).join('') : String(n.attrs?.label ?? ''));

/** Kurzer Text zum Ort: die Zusammenfassung, sonst der erste Absatz mit Text – höchstens `max` Zeichen. */
export function placeBrief(place: Pick<Page, 'summary' | 'content'>, max = 230): string {
  const first = place.content.content?.find((n) => n.type === 'paragraph' && nodeText(n).trim() !== '');
  const text = (place.summary.trim() || (first ? nodeText(first) : '')).trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()} …` : text;
}

// ---------------------------------------------------------------- Aktive Szene

/** „Szene spielen“ (oder mit null: keine Szene). Ort der Gruppe und Flächen bleiben davon unberührt. */
export function setDeskScene(desk: DeskData, sceneId: string | null): DeskData {
  return desk.scene === sceneId ? desk : { ...desk, scene: sceneId };
}

/** Die Szene, die gerade gespielt wird – nicht, wenn sie im Papierkorb liegt oder eine Vorlage ist. */
export function activeScene(desk: Pick<DeskData, 'scene'>, get: Lookup): Page | undefined {
  if (desk.scene === null) return undefined;
  const p = get(desk.scene);
  return usablePage(p) ? p : undefined;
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
    ...desk,
    party: [...new Set([...desk.party, ...party])],
    notes: [...desk.notes, ...tasks.filter((t) => !known.has(t.text))],
  };
}

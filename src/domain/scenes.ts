/**
 * Szenen auf der Karte: eine Seite der Geschichte wartet an einem Pin oder bei der Seite, zu der er führt (domain/waits),
 * und kann zu bestimmten Zeiten passen (`window`). Reine Rechnung – nichts wird erzwungen; was hier herauskommt, ist ein Hinweis.
 */
import type { World } from './calendar';
import { displayTitle } from './pages';
import { formatWindow, samePin, windowMatches } from './presence';
import { isStoryPage, storyKindOf } from './story';
import type { Page, PinRef } from './types';
import { waitLabel, waitOf, waitPageId } from './waits';

/** Seiten der Geschichte (außerhalb des Papierkorbs), die an diesem Pin warten – gleich, ob gespielt, zu jeder Zeit. */
export function scenesStagedAt(pin: PinRef, pages: readonly Page[]): Page[] {
  const target = pinTarget(pin, pages);
  return pages.filter((p) => p.deletedAt === null && isStoryPage(p) && ((p.waitsAt === undefined && p.stage !== null && samePin(p.stage, pin)) || (target !== null && p.waitsAt === target)));
}

/**
 * Seite, zu der ein Pin führt, wenn dort auch wartet, was bei ihr wartet. Wer umherzieht (Tagesablauf), ist nicht dort,
 * wo sein Pin steht – dann null.
 */
function pinTarget(pin: PinRef, pages: readonly Page[]): string | null {
  const map = pages.find((p) => p.id === pin.mapPageId)?.tabs.find((t) => t.id === pin.mapTabId)?.map;
  const id = map?.pins.find((x) => x.id === pin.pinId)?.pageId ?? null;
  return id !== null && pages.some((p) => p.id === id && p.deletedAt === null && p.presence?.mode !== 'moving') ? id : null;
}

/** Gilt das Zeitfenster der Seite jetzt? Ohne Zeitfenster immer. */
export function sceneTimeMatches(page: Pick<Page, 'window'>, world: Pick<World, 'calendar' | 'now'>): boolean {
  return page.window === null || windowMatches(page.window, world);
}

/** Noch nicht gespielte Seiten der Geschichte an diesem Pin, deren Zeitfenster jetzt gilt – in der Reihenfolge von `pages`. */
export function scenesAt(pin: PinRef, world: Pick<World, 'calendar' | 'now'>, pages: readonly Page[]): Page[] {
  return scenesStagedAt(pin, pages).filter((p) => p.playState === null && sceneTimeMatches(p, world));
}

// ---------------------------------------------------------------- Szenen an einem Pin

/** Ein Eintrag unter „Szenen hier“ an einem Pin. */
export interface PinScene {
  page: Page;
  /** Zeitfenster als Text („Mo, Mi 14:00–16:00“) – ohne Fenster null. */
  timeText: string | null;
  /** Wartet die Szene (noch nicht gespielt; am Spieltisch zusätzlich: das Zeitfenster gilt jetzt)? */
  waiting: boolean;
}

type WorldNow = Pick<World, 'calendar' | 'now'>;

/** Wartet diese Seite an ihrem Ort? Beim Vorbereiten jede noch nicht gespielte, am Spieltisch nur, wenn ihre Zeit gilt. */
export function sceneWaits(page: Pick<Page, 'playState' | 'window'>, world: WorldNow, atTable: boolean): boolean {
  return page.playState === null && (!atTable || sceneTimeMatches(page, world));
}

/**
 * „Szenen hier“: alle Seiten der Geschichte an diesem Pin – wartende zuerst, dann noch nicht gespielte (am Tisch: deren
 * Zeit gerade nicht gilt), dann gespielte; sonst in der Reihenfolge von `pages`.
 * Gespielte bleiben stehen (mit ihrem Spielstand); nichts wird weggefiltert.
 */
export function scenesForPin(pin: PinRef, pages: readonly Page[], world: WorldNow, atTable: boolean): PinScene[] {
  const items = scenesStagedAt(pin, pages).map((page) => ({
    page,
    timeText: page.window ? formatWindow(page.window, world.calendar) : null,
    waiting: sceneWaits(page, world, atTable),
  }));
  const rank = (i: PinScene) => (i.waiting ? 0 : i.page.playState === null ? 1 : 2);
  return items.map((i, n) => ({ i, n })).sort((a, b) => rank(a.i) - rank(b.i) || a.n - b.n).map(({ i }) => i);
}

/**
 * Pins dieser Karte, an denen mindestens eine Szene wartet (Regel bei `sceneWaits`) – für das kleine Zeichen am Pin.
 * Nur gespielte Szenen: kein Zeichen.
 */
export function pinsWithWaitingScenes(map: Pick<PinRef, 'mapPageId' | 'mapTabId'>, pages: readonly Page[], world: WorldNow, atTable: boolean): Set<string> {
  return new Set(waitingSceneCounts(map, pages, world, atTable).keys());
}

/**
 * Seiten der Geschichte zum Wählen für „Vorhandene Szene hierher legen“: alle (außerhalb des Papierkorbs), die zum Suchtext
 * passen (Titel oder Zweitname). Reihenfolge: Szenen zuerst, dann noch nicht gespielte, dann nach Titel (mit Suchtext:
 * kürzere Titel zuerst). Höchstens `limit`.
 */
export function stageCandidates(pages: readonly Page[], query: string, limit = 12): Page[] {
  const q = query.trim().toLocaleLowerCase('de');
  const hits = pages.filter(
    (p) =>
      p.deletedAt === null &&
      isStoryPage(p) &&
      (q === '' || displayTitle(p).toLocaleLowerCase('de').includes(q) || p.aliases.some((a) => a.toLocaleLowerCase('de').includes(q))),
  );
  const rank = (p: Page) => (storyKindOf(p) === 'scene' ? 0 : 2) + (p.playState === null ? 0 : 1);
  return hits
    .sort((a, b) => rank(a) - rank(b) || (q ? displayTitle(a).length - displayTitle(b).length : 0) || displayTitle(a).localeCompare(displayTitle(b), 'de'))
    .slice(0, limit);
}

type Waiting = Pick<Page, 'stage' | 'waitsAt'>;

/** Wartet die Seite schon an diesem Pin – oder bei der Seite, zu der er führt? */
function waitsHere(page: Waiting, pin: PinRef, get: (id: string) => Page | undefined): boolean {
  const wait = waitOf(page);
  if (wait === null) return false;
  if (wait.kind === 'pin') return samePin(wait.pin, pin);
  return waitPageId({ kind: 'pin', pin }, get) === wait.pageId && get(wait.pageId)?.presence?.mode !== 'moving';
}

/**
 * Meldung, wenn eine Seite der Geschichte an diesen Pin gelegt wird: neu hier oder von anderswo hierher (dann mit dessen
 * Namen; gibt es das nicht mehr, ohne). `null` = keine Änderung (wartete schon hier).
 */
export function stageMoveText(page: Pick<Page, 'title'> & Waiting, pin: PinRef, get: (id: string) => Page | undefined): string | null {
  const title = displayTitle(page);
  if (waitsHere(page, pin, get)) return null;
  const before = waitOf(page);
  const was = before ? waitLabel(before, get) : null;
  return was ? `„${title}“ wartete bisher bei ${was} – jetzt hier.` : `„${title}“ wartet jetzt hier.`;
}

/** Kurzer Hinweis in der Auswahl: „wartet hier“, „wartet bei Mühle (Karte)“ – wartet sie überall, null. */
export function stageHint(page: Waiting, pin: PinRef, get: (id: string) => Page | undefined): string | null {
  if (waitsHere(page, pin, get)) return 'wartet hier';
  const wait = waitOf(page);
  const was = wait ? waitLabel(wait, get) : null;
  return was ? `wartet bei ${was}` : null;
}

/** Meldung, wenn „Zurücknehmen“ nichts tut, weil die Seite inzwischen woanders wartet. */
export function stageUndoSkipped(page: Pick<Page, 'title'>): string {
  return `„${displayTitle(page)}“ wartet inzwischen woanders – nichts zurückgenommen.`;
}

/**
 * Wie viele Seiten der Geschichte an jedem Pin dieser Karte warten (Regel bei `sceneWaits`) – für das Zeichen am Pin
 * und seinen Hinweis. Pins ohne wartende fehlen.
 */
export function waitingSceneCounts(map: Pick<PinRef, 'mapPageId' | 'mapTabId'>, pages: readonly Page[], world: WorldNow, atTable: boolean): Map<string, number> {
  const out = new Map<string, number>();
  const add = (pinId: string) => out.set(pinId, (out.get(pinId) ?? 0) + 1);
  // Pins, die zu einer Seite führen – ohne die von Personen, die umherziehen.
  const byPage = new Map<string, string[]>();
  const moving = new Set(pages.filter((p) => p.presence?.mode === 'moving' || p.deletedAt !== null).map((p) => p.id));
  for (const pin of pages.find((p) => p.id === map.mapPageId)?.tabs.find((t) => t.id === map.mapTabId)?.map?.pins ?? []) {
    if (pin.pageId !== null && !moving.has(pin.pageId)) byPage.set(pin.pageId, [...(byPage.get(pin.pageId) ?? []), pin.id]);
  }
  for (const p of pages) {
    if (p.deletedAt !== null || !isStoryPage(p) || !sceneWaits(p, world, atTable)) continue;
    const wait = waitOf(p);
    if (wait?.kind === 'page') byPage.get(wait.pageId)?.forEach(add);
    else if (wait && wait.pin.mapPageId === map.mapPageId && wait.pin.mapTabId === map.mapTabId) add(wait.pin.pinId);
  }
  return out;
}

/** Hinweis im Namensschild eines Pins mit wartenden Seiten der Geschichte: „Mühle · 2 Szenen warten“. */
export function pinNameWithScenes(name: string, waiting: number): string {
  if (waiting <= 0) return name;
  const hint = waiting === 1 ? '1 Szene wartet' : `${waiting} Szenen warten`;
  return name.trim() ? `${name} · ${hint}` : hint;
}

/**
 * Szenen mit Ort und Zeit: eine Seite der Geschichte kann an einem Pin spielen (`stage`) und zu bestimmten Zeiten
 * (`window`). Reine Rechnung – nichts wird erzwungen; was hier herauskommt, ist ein Hinweis.
 */
import type { World } from './calendar';
import { displayTitle } from './pages';
import { formatWindow, pinLabel, samePin, windowMatches } from './presence';
import { isStoryPage, storyKindOf } from './story';
import type { Page, PinRef } from './types';

/** Seiten der Geschichte (außerhalb des Papierkorbs), die an diesem Pin spielen – gleich, ob gespielt, zu jeder Zeit. */
export function scenesStagedAt(pin: PinRef, pages: readonly Page[]): Page[] {
  return pages.filter((p) => p.deletedAt === null && isStoryPage(p) && p.stage !== null && samePin(p.stage, pin));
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
 * Seiten der Geschichte zum Wählen für „Szene hier spielen lassen“: alle (außerhalb des Papierkorbs), die zum Suchtext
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

/**
 * Meldung, wenn eine Seite der Geschichte an diesen Pin gelegt wird: neu hier, schon hier, oder von einem anderen Pin
 * hierher (dann mit dessen Namen; fehlt der alte Pin, ohne). `null` = keine Änderung (spielte schon hier).
 */
export function stageMoveText(page: Pick<Page, 'title' | 'stage'>, pin: PinRef, get: (id: string) => Page | undefined): string | null {
  const title = displayTitle(page);
  const before = page.stage;
  if (before === null) return `„${title}“ spielt jetzt hier.`;
  if (samePin(before, pin)) return null;
  const was = pinLabel(before, get);
  return was ? `„${title}“ spielte bisher an ${was} – jetzt hier.` : `„${title}“ spielt jetzt hier.`;
}

/** Kurzer Hinweis in der Auswahl: „spielt hier“, „spielt an Mühle (Karte)“ – ohne Ort (oder fehlt der Pin) null. */
export function stageHint(page: Pick<Page, 'stage'>, pin: PinRef, get: (id: string) => Page | undefined): string | null {
  if (page.stage === null) return null;
  if (samePin(page.stage, pin)) return 'spielt hier';
  const was = pinLabel(page.stage, get);
  return was ? `spielt an ${was}` : null;
}

/**
 * Darf „Zurücknehmen“ einen Ort zurücklegen? Nur, solange die Seite noch dort spielt, wo die Änderung sie hingelegt hat
 * (`expected`; `null` = an keinem Ort). Wurde sie inzwischen woanders hingelegt, bleibt sie dort.
 */
export function stageStillAt(current: PinRef | null, expected: PinRef | null): boolean {
  if (current === null || expected === null) return current === expected;
  return samePin(current, expected);
}

/** Meldung, wenn „Zurücknehmen“ beim Ort nichts tut, weil die Seite inzwischen anders liegt. */
export function stageUndoSkipped(page: Pick<Page, 'title'>): string {
  return `„${displayTitle(page)}“ hat inzwischen einen anderen Ort – nichts zurückgenommen.`;
}

/**
 * Wie viele Seiten der Geschichte an jedem Pin dieser Karte warten (Regel bei `sceneWaits`) – für das Zeichen am Pin
 * und seinen Hinweis. Pins ohne wartende fehlen.
 */
export function waitingSceneCounts(map: Pick<PinRef, 'mapPageId' | 'mapTabId'>, pages: readonly Page[], world: WorldNow, atTable: boolean): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of pages) {
    const s = p.stage;
    if (s === null || p.deletedAt !== null || s.mapPageId !== map.mapPageId || s.mapTabId !== map.mapTabId) continue;
    if (isStoryPage(p) && sceneWaits(p, world, atTable)) out.set(s.pinId, (out.get(s.pinId) ?? 0) + 1);
  }
  return out;
}

/** Hinweis im Namensschild eines Pins mit wartenden Seiten der Geschichte: „Mühle · spielt hier: 2 offen“. */
export function pinNameWithScenes(name: string, waiting: number): string {
  if (waiting <= 0) return name;
  const hint = `spielt hier: ${waiting} offen`;
  return name.trim() ? `${name} · ${hint}` : hint;
}

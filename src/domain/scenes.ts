/**
 * Szenen mit Ort und Zeit: eine Seite der Geschichte kann an einem Pin spielen (`stage`) und zu bestimmten Zeiten
 * (`window`). Reine Rechnung – nichts wird erzwungen; was hier herauskommt, ist ein Hinweis.
 */
import type { World } from './calendar';
import { samePin, windowMatches } from './presence';
import { isStoryPage } from './story';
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

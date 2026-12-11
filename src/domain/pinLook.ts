/**
 * Wie Pins auf der Karte erscheinen: Art (Form) und – am Spieltisch – ob ein Ereignis gerade gedämpft ist.
 *
 * Beim Vorbereiten sehen alle Pins gleich kräftig aus. Am Spieltisch (Leiten) sind Ereignis-Pins grau, aber
 * sichtbar und anklickbar – außer das Ereignis ist jetzt dran:
 * - eine Seite der Geschichte, die noch nicht gespielt ist und deren Zeitfenster jetzt gilt (ohne Fenster: immer);
 * - die Seite eines Ereignisses im Kalender, das zur jetzigen Weltzeit läuft.
 * Ein Ereignis-Pin ohne solche Angaben (ohne Seite, oder die Seite ist weder Geschichte noch Ereignis) hat kein
 * „jetzt“ und bleibt am Tisch grau. Reine Rechnung; nichts wird ausgeblendet.
 */
import { dayIndexOf, type World } from './calendar';
import { occurrenceEnd, occurrences, occurrenceStart, type WorldEvent } from './events';
import { isKindHidden, kindIndex, pinKind, pinPage, type KindIndex } from './pinKind';
import type { MapPin, PageMap, PinKind } from './map';
import { sceneTimeMatches, waitingSceneCounts } from './scenes';
import { sectionOf } from './tree';
import type { Page, PinRef } from './types';

type WorldNow = Pick<World, 'calendar' | 'now'>;

/** Läuft eines der Ereignisse dieser Seite (`WorldEvent.pageId`) zur jetzigen Weltzeit? Ohne Kalender nie. */
function calendarEventRunning(pageId: string, world: WorldNow, events: readonly WorldEvent[]): boolean {
  const cal = world.calendar;
  if (cal === null) return false;
  const today = dayIndexOf(Math.max(0, world.now));
  return events.some(
    (e) => e.pageId === pageId && occurrences(cal, e, today, today).some((o) => occurrenceStart(o) <= world.now && world.now < occurrenceEnd(o)),
  );
}

/** Ist die Seite jetzt „dran“ (Regel oben)? */
export function isPageEventCurrent(page: Page, world: WorldNow, events: readonly WorldEvent[]): boolean {
  if (sectionOf(page) === 'story' && page.playState === null && sceneTimeMatches(page, world)) return true;
  return calendarEventRunning(page.id, world, events);
}

function currentWith(pin: Pick<MapPin, 'pageId'>, world: WorldNow, ix: KindIndex, events: readonly WorldEvent[]): boolean {
  const page = pinPage(pin, ix.get);
  return page !== null && isPageEventCurrent(page, world, events);
}

/** Ist das Ereignis hinter diesem Pin jetzt dran? (Für jeden Pin rechenbar; gefragt wird es bei Ereignis-Pins.) */
export function isEventCurrent(pin: Pick<MapPin, 'pageId'>, world: WorldNow, pages: readonly Page[], events: readonly WorldEvent[]): boolean {
  return currentWith(pin, world, kindIndex(pages, events), events);
}

export interface PinLook {
  kind: PinKind;
  /** Gedämpft (grau) – nur am Spieltisch, nur Ereignisse, die gerade nicht dran sind. */
  muted: boolean;
  /** Seine Art ist auf dieser Karte ausgeblendet. */
  hidden: boolean;
  /**
   * Hier wartet eine Szene (eine Seite der Geschichte spielt an diesem Pin und ist noch nicht gespielt; am Spieltisch
   * nur, wenn ihr Zeitfenster jetzt gilt) – ein kleines Zeichen am Pin. Ohne `place` nie.
   */
  scene: boolean;
  /** Wie viele Seiten der Geschichte hier warten (0 = keine) – für den Hinweis im Namensschild. */
  scenes: number;
}

/** Aussehen aller Pins einer Karte, nach Kennung. */
export function pinLooks(
  m: Pick<PageMap, 'pins' | 'hiddenKinds'>,
  pages: readonly Page[],
  events: readonly WorldEvent[],
  world: WorldNow,
  opts: { atTable: boolean; /** Seite und Reiter dieser Karte – für das Zeichen „hier wartet eine Szene“. */ place?: Pick<PinRef, 'mapPageId' | 'mapTabId'> },
): Map<string, PinLook> {
  const ix = kindIndex(pages, events);
  const waiting = opts.place ? waitingSceneCounts(opts.place, pages, world, opts.atTable) : new Map<string, number>();
  return new Map(
    m.pins.map((pin) => {
      const kind = pinKind(pin, ix);
      const muted = opts.atTable && kind === 'event' && !currentWith(pin, world, ix, events);
      return [pin.id, { kind, muted, hidden: isKindHidden(m, kind), scene: waiting.has(pin.id), scenes: waiting.get(pin.id) ?? 0 }];
    }),
  );
}

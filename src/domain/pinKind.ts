/**
 * Art eines Pins: Ort, Person, Ereignis oder Sache – damit sich Pins auf einen Blick unterscheiden lassen.
 *
 * Automatisch ergibt sich die Art aus der verknüpften Seite (Reihenfolge, wenn mehreres zutrifft):
 * 1. Person   – die Seite hat einen Aufenthalt (`presence`); eine Person mit eigener Karte bleibt eine Person.
 * 2. Ort      – die Seite hat einen Kartenreiter (auch einen noch ohne Bild).
 * 3. Ereignis – die Seite liegt im Bereich „Geschichte“ oder ist die eigene Seite eines Ereignisses im Kalender
 *               (gleicher Titel; eine Seite, um die es nur geht, bleibt, was sie ist – siehe `eventOwnPageIds`).
 * 4. Sache    – alles andere; auch ein Pin ohne Seite (oder mit gelöschter Seite).
 * Am Pin lässt sich die Art jederzeit selbst wählen (`MapPin.kind`); „Automatisch“ (null) folgt wieder der Seite.
 * Reine Rechnung; nichts hier schränkt ein.
 */
import { addPin, firstMapTab, isMapTab, PIN_KINDS, type MapPin, type PageMap, type PinKind } from './map';
import { sectionOf } from './tree';
import type { Page } from './types';

export { PIN_KINDS, type PinKind } from './map';

export const PIN_KIND_LABELS: Record<PinKind, string> = { place: 'Ort', person: 'Person', event: 'Ereignis', thing: 'Sache' };
export const PIN_KIND_PLURALS: Record<PinKind, string> = { place: 'Orte', person: 'Personen', event: 'Ereignisse', thing: 'Sachen' };

type Lookup = (id: string) => Page | undefined;

/** Was die Regel über alle Seiten wissen muss – einmal gebaut, für viele Pins. */
export interface KindIndex {
  get: Lookup;
  /** Eigene Seiten von Ereignissen im Kalender (`eventOwnPageIds`). */
  eventPageIds: ReadonlySet<string>;
}

type EventRef = { title: string; pageId: string | null };

const sameTitle = (a: string, b: string): boolean => {
  const x = a.trim();
  const y = b.trim();
  return x !== '' && x.localeCompare(y, 'de', { sensitivity: 'base' }) === 0;
};

/**
 * Seiten, die ein Ereignis im Kalender als *eigene* Seite hat: `WorldEvent.pageId` darf auch auf eine Seite zeigen,
 * um die es nur geht (ein Amulett, eine Gruppe) – die bleibt, was sie ist. Als eigene Seite gilt sie nur, wenn sie
 * wie das Ereignis heißt (so legt „Seite anlegen“ am Ereignis sie an). Groß/klein und Leerraum am Rand zählen nicht.
 */
export function eventOwnPageIds(pages: readonly Page[], events: readonly EventRef[]): Set<string> {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const out = new Set<string>();
  for (const e of events) {
    const p = e.pageId !== null ? byId.get(e.pageId) : undefined;
    if (p && sameTitle(p.title, e.title)) out.add(p.id);
  }
  return out;
}

export function kindIndex(pages: readonly Page[], events: readonly EventRef[]): KindIndex {
  const byId = new Map(pages.map((p) => [p.id, p]));
  return { get: (id) => byId.get(id), eventPageIds: eventOwnPageIds(pages, events) };
}

/** Kartenreiter, auf dem eine Seite als Ort geöffnet wird: der erste mit Bild oder schlichter Fläche, sonst der erste überhaupt. */
export function placeMapTab(page: Pick<Page, 'tabs'>): string | null {
  return firstMapTab(page) ?? page.tabs.find(isMapTab)?.id ?? null;
}

/** Art einer Seite nach der Regel oben. */
export function pageKind(page: Page, eventPageIds: ReadonlySet<string>): PinKind {
  if (page.presence !== null) return 'person';
  if (page.tabs.some(isMapTab)) return 'place';
  if (sectionOf(page) === 'story' || eventPageIds.has(page.id)) return 'event';
  return 'thing';
}

/** Verknüpfte Seite eines Pins – null ohne Seite oder wenn sie im Papierkorb liegt. */
export function pinPage(pin: Pick<MapPin, 'pageId'>, get: Lookup): Page | null {
  const p = pin.pageId !== null ? get(pin.pageId) : undefined;
  return p && p.deletedAt === null ? p : null;
}

/**
 * Aufenthaltsort der Gruppe, wenn sie von Hand auf diese Karte gestellt wird: die Seite des Pins, auf dem sie steht –
 * sonst (freie Stelle, Pin ohne Seite) die Seite der Karte selbst.
 */
export function partyPlaceOf(pin: Pick<MapPin, 'pageId'> | null, mapPageId: string, get: Lookup): string {
  return (pin ? pinPage(pin, get)?.id : undefined) ?? mapPageId;
}

/** Art, die der Pin automatisch hätte (ohne eigene Wahl). */
export function autoPinKind(pin: Pick<MapPin, 'pageId'>, ix: KindIndex): PinKind {
  const page = pinPage(pin, ix.get);
  return page ? pageKind(page, ix.eventPageIds) : 'thing';
}

/** Art des Pins: die eigene Wahl, sonst automatisch. */
export function pinKind(pin: Pick<MapPin, 'pageId' | 'kind'>, ix: KindIndex): PinKind {
  return pin.kind ?? autoPinKind(pin, ix);
}

/** Art für mehrere Pins wählen (null = automatisch). Andere Objekte bleiben unberührt; ohne Änderung dieselbe Karte. */
export function setPinsKind(m: PageMap, ids: readonly string[], kind: PinKind | null): PageMap {
  const set = new Set(ids);
  if (!m.pins.some((p) => set.has(p.id) && p.kind !== kind)) return m;
  return { ...m, pins: m.pins.map((p) => (set.has(p.id) && p.kind !== kind ? { ...p, kind } : p)) };
}

export const isKindHidden = (m: Pick<PageMap, 'hiddenKinds'>, kind: PinKind): boolean => m.hiddenKinds.includes(kind);

/** Pins einer Art auf dieser Karte aus- oder wieder einblenden (nur die Ansicht – nichts wird gelöscht). */
export function toggleHiddenKind(m: PageMap, kind: PinKind): PageMap {
  const hidden = isKindHidden(m, kind);
  return { ...m, hiddenKinds: PIN_KINDS.filter((k) => (k === kind ? !hidden : m.hiddenKinds.includes(k))) };
}

/**
 * Neuen Pin setzen: ist seine Art auf dieser Karte gerade ausgeblendet, wird sie wieder eingeblendet –
 * ein eben gesetzter Pin verschwindet nie unbemerkt.
 */
export function addPinShown(m: PageMap, pin: MapPin, ix: KindIndex): PageMap {
  const added = addPin(m, pin);
  const kind = pinKind(pin, ix);
  return isKindHidden(added, kind) ? toggleHiddenKind(added, kind) : added;
}

/** Eingefügte oder neue Pins: ihre Arten werden eingeblendet, falls sie auf dieser Karte ausgeblendet sind. */
export function showKindsOf(m: PageMap, pinIds: readonly string[], ix: KindIndex): PageMap {
  const set = new Set(pinIds);
  let out = m;
  for (const p of m.pins) {
    if (!set.has(p.id)) continue;
    const kind = pinKind(p, ix);
    if (isKindHidden(out, kind)) out = toggleHiddenKind(out, kind);
  }
  return out;
}

/** Was ein Doppelklick auf einen Pin tut. */
export type PinOpen =
  /** Die Seite auf diesem Kartenreiter öffnen. */
  | { do: 'map'; pageId: string; tabId: string }
  /** Den Text der Seite (Hauptseite) öffnen. */
  | { do: 'text'; pageId: string }
  /** Die Seite öffnen wie bisher. */
  | { do: 'page'; pageId: string }
  /** Ein Ort ohne Karte: anbieten, eine anzulegen (schlicht oder mit Bild) oder die Seite zu öffnen. */
  | { do: 'offer'; pageId: string };

/**
 * Doppelklick auf einen Pin: ein Ort öffnet seine Karte (ohne Karte gibt es die Wahl), alle anderen Arten die Seite.
 * Mit Umschalt öffnet immer der Text. Ohne verknüpfte Seite geschieht nichts (null).
 */
export function pinOpen(pin: Pick<MapPin, 'pageId' | 'kind'>, ix: KindIndex, shift: boolean): PinOpen | null {
  const page = pinPage(pin, ix.get);
  if (!page) return null;
  if (shift) return { do: 'text', pageId: page.id };
  if (pinKind(pin, ix) !== 'place') return { do: 'page', pageId: page.id };
  const tabId = placeMapTab(page);
  return tabId !== null ? { do: 'map', pageId: page.id, tabId } : { do: 'offer', pageId: page.id };
}

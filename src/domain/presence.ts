/**
 * Aufenthalt von Personen und Zeitfenster: wer ist wann wo – alles abgeleitet aus Seiten und Karten.
 *
 * - Eine Seite mit Aufenthalt (`presence`) gilt als Person. Stationär ist sie dort, wo ihre Pins stehen; beweglich
 *   ist sie am Pin der ersten Zeile ihres Tagesablaufs, die zu Wochentag und Uhrzeit der Welt passt – passt keine,
 *   ist sie „unterwegs / unbekannt“.
 * - Zeitfenster: Wochentage (Nummern des Kalenders, leer = jeden Tag) und Uhrzeit von–bis. Liegt „bis“ vor „von“,
 *   geht das Fenster über Mitternacht; der Teil nach Mitternacht gehört zum Wochentag, an dem es begann
 *   („Fr 22:00–02:00“ gilt also auch Samstag um 1 Uhr). Gleiche Zeiten = der ganze Tag. Ohne Kalender zählen die
 *   Wochentage nicht – nichts wird weggefiltert.
 *
 * Wer ist an einem Ort X („Hier sind“, siehe `presentAt`) – genau das, was an X selbst ist:
 * 1. jede Seite, auf die ein Pin auf einer Karte von X selbst zeigt (die Karte der Taverne enthält, was in der Taverne
 *    ist) – außer beweglichen Personen, deren Ort der Tagesablauf bestimmt;
 * 2. dazu bewegliche Personen, deren jetzt geltende Zeile auf einen Pin zeigt, der mit X verknüpft ist, oder auf
 *    einen Pin, der auf einer Karte von X liegt.
 * Ohne X selbst, ohne Papierkorb, Vorlagen und Seiten der Geschichte. Gruppiert nach derselben Regel wie die Art
 * eines Pins (siehe domain/pinKind): Personen (mit Aufenthalt), Orte (mit Karte), Ereignisse (eigene Seiten von
 * Ereignissen im Kalender) und Sachen; je Gruppe nach Titel sortiert.
 */
import { dayIndexOf, MINUTES_PER_DAY, weekdayOfDay, type CalendarDef, type World } from './calendar';
import { isMapTab, pinNames, pinView, type MapPin, type PageMap, type PinKind } from './map';
import { displayTitle } from './pages';
import { eventOwnPageIds, pageKind } from './pinKind';
import { sectionOf } from './tree';
import type { Page, PageTab, PinRef, Presence, RoutineEntry, TimeWindow } from './types';

type Lookup = (id: string) => Page | undefined;

// ---------------------------------------------------------------- Uhrzeit

/** „HH:MM“ (auch „H:MM“) in Minuten seit Mitternacht; „24:00“ = Ende des Tages. Unbrauchbares = null. */
export function parseClock(text: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

/** Minuten seit Mitternacht als „HH:MM“. */
export function clockText(minutes: number): string {
  const m = Math.min(MINUTES_PER_DAY, Math.max(0, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Uhrzeit aufräumen („9:5“ bleibt unbrauchbar, „9:05“ wird „09:05“); Unbrauchbares wird zu `fallback`. */
export function normalizeClock(text: string, fallback: string): string {
  const v = parseClock(text);
  return v === null ? fallback : clockText(v);
}

// ---------------------------------------------------------------- Zeitfenster

const minuteOfDay = (now: number) => ((Math.floor(now) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;

/**
 * Wochentage, die es im Kalender (noch) gibt – hat der Kalender inzwischen weniger Wochentage, zählen übrig
 * gebliebene Nummern nicht (sonst passte das Fenster nie wieder). Ohne Kalender oder Wochentage: alle wie gespeichert.
 */
export function liveDays(days: readonly number[], calendar: CalendarDef | null): number[] {
  const n = calendar?.weekdays.length ?? 0;
  return n === 0 ? [...days] : days.filter((d) => d < n);
}

function dayAllowed(days: readonly number[], calendar: CalendarDef | null, dayIndex: number): boolean {
  if (calendar === null || calendar.weekdays.length === 0) return true;
  const live = liveDays(days, calendar);
  return live.length === 0 || live.includes(weekdayOfDay(calendar, dayIndex));
}

/** Gilt das Zeitfenster jetzt (Wochentag und Uhrzeit der Welt)? */
export function windowMatches(w: TimeWindow, world: Pick<World, 'calendar' | 'now'>): boolean {
  const t = minuteOfDay(world.now);
  const day = dayIndexOf(Math.max(0, world.now));
  const from = parseClock(w.from) ?? 0;
  const to = parseClock(w.to) ?? MINUTES_PER_DAY;
  if (from === to || (from === 0 && to === MINUTES_PER_DAY)) return dayAllowed(w.days, world.calendar, day);
  if (from < to) return t >= from && t < to && dayAllowed(w.days, world.calendar, day);
  // Über Mitternacht: abends gehört es zum heutigen Tag, morgens zum Tag davor.
  if (t >= from) return dayAllowed(w.days, world.calendar, day);
  if (t < to) return dayAllowed(w.days, world.calendar, day - 1);
  return false;
}

/** Kurzname eines Wochentags: die ersten zwei Buchstaben („Mondtag“ → „Mo“). */
export function weekdayShort(name: string): string {
  const t = name.trim();
  return t === '' ? '?' : t.slice(0, 2);
}

/**
 * Kurznamen aller Wochentage, unterscheidbar: beginnen zwei gleich, bekommen sie so viele Buchstaben, bis sie sich
 * unterscheiden („Mondtag“, „Morgentag“ → „Mon“, „Mor“); ganz gleiche Namen werden durchgezählt.
 */
export function weekdayShorts(names: readonly string[]): string[] {
  const trimmed = names.map((n) => n.trim());
  const out = trimmed.map((t) => weekdayShort(t));
  for (let i = 0; i < trimmed.length; i++) {
    const t = trimmed[i] as string;
    let len = 2;
    const clash = () => trimmed.some((o, j) => j !== i && o !== t && o.slice(0, len) === t.slice(0, len));
    while (len < t.length && clash()) len++;
    if (len > 2) out[i] = t.slice(0, len);
  }
  // Ganz gleiche Namen: durchzählen.
  const seen = new Map<string, number>();
  return out.map((s) => {
    const n = (seen.get(s) ?? 0) + 1;
    seen.set(s, n);
    return out.filter((o) => o === s).length > 1 ? `${s}${n}` : s;
  });
}

/** „jeden Tag 14:00–16:00“, „Mo, Mi 14:00–16:00“, „jeden Tag, ganztägig“. */
export function formatWindow(w: TimeWindow, calendar: CalendarDef | null): string {
  const names = calendar?.weekdays ?? [];
  const shorts = weekdayShorts(names);
  const live = liveDays(w.days, calendar);
  const days = live.length === 0 || names.length === 0 ? 'jeden Tag' : [...live].sort((a, b) => a - b).map((d) => shorts[d] ?? `Tag ${d + 1}`).join(', ');
  const from = parseClock(w.from) ?? 0;
  const to = parseClock(w.to) ?? MINUTES_PER_DAY;
  if (from === to || (from === 0 && to === MINUTES_PER_DAY)) return `${days}, ganztägig`;
  return `${days} ${clockText(from)}–${clockText(to)}`;
}

/** Wochentag an- oder abwählen (sortiert, ohne Doppelte). */
export function toggleDay(days: readonly number[], day: number): number[] {
  return days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- Pins finden

export const samePin = (a: PinRef, b: PinRef): boolean => a.mapPageId === b.mapPageId && a.mapTabId === b.mapTabId && a.pinId === b.pinId;

const alive = (p: Page | undefined): p is Page => p !== undefined && p.deletedAt === null;

/** Kartenreiter einer Seite (mit Karte). */
export const mapTabsOf = (page: Pick<Page, 'tabs'>): (PageTab & { map: PageMap })[] => page.tabs.filter(isMapTab);

/** Pin hinter einem Verweis – null, wenn Seite (oder Papierkorb), Reiter oder Pin fehlen. */
export function resolvePin(ref: PinRef, get: Lookup): { page: Page; tab: PageTab & { map: PageMap }; pin: MapPin } | null {
  const page = get(ref.mapPageId);
  if (!alive(page)) return null;
  const tab = mapTabsOf(page).find((t) => t.id === ref.mapTabId);
  const pin = tab?.map.pins.find((p) => p.id === ref.pinId);
  return tab && pin ? { page, tab, pin } : null;
}

/** Alle Pins (auf Karten von Seiten außerhalb des Papierkorbs), die auf die Seite zeigen – in Seiten- und Pinreihenfolge. */
export function pinsLinking(pages: readonly Page[], pageId: string): PinRef[] {
  const out: PinRef[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null) continue;
    for (const t of mapTabsOf(p)) for (const pin of t.map.pins) if (pin.pageId === pageId) out.push({ mapPageId: p.id, mapTabId: t.id, pinId: pin.id });
  }
  return out;
}

/** Name der Karte für Listen: Titel der Seite, bei mehreren Kartenreitern mit Namen des Reiters. */
export function mapName(page: Page, tabId: string): string {
  const tabs = mapTabsOf(page);
  const tab = tabs.find((t) => t.id === tabId);
  return tabs.length > 1 && tab ? `${displayTitle(page)} – ${tab.name}` : displayTitle(page);
}

export interface PinChoice {
  ref: PinRef;
  /** Name des Pins (wie auf der Karte). */
  name: string;
  /** Name der Karte. */
  map: string;
  /** „Ortsname (Karte)“ */
  label: string;
}

/** Alle Pins aller Karten zum Auswählen, nach Name sortiert (ohne Vorlagen und Papierkorb). */
export function pinChoices(pages: readonly Page[], get: Lookup): PinChoice[] {
  const out: PinChoice[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate) continue;
    for (const t of mapTabsOf(p)) {
      const map = mapName(p, t.id);
      const names = pinNames(t.map, get);
      for (const pin of t.map.pins) {
        const name = names.get(pin.id) ?? pinView(pin, get).name;
        out.push({ ref: { mapPageId: p.id, mapTabId: t.id, pinId: pin.id }, name, map, label: `${name} (${map})` });
      }
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.map.localeCompare(b.map, 'de'));
}

/** Wählbare Pins, die zum Suchtext passen (Name oder Karte, Groß/Klein egal). */
export function filterPinChoices(choices: readonly PinChoice[], query: string): PinChoice[] {
  const q = query.trim().toLocaleLowerCase('de');
  if (q === '') return [...choices];
  return choices.filter((c) => c.label.toLocaleLowerCase('de').includes(q));
}

/** „Ortsname (Karte)“ eines Verweises – oder null, wenn der Pin fehlt. */
export function pinLabel(ref: PinRef, get: Lookup): string | null {
  const hit = resolvePin(ref, get);
  return hit ? `${pinNames(hit.tab.map, get).get(hit.pin.id) ?? pinView(hit.pin, get).name} (${mapName(hit.page, hit.tab.id)})` : null;
}

// ---------------------------------------------------------------- Wo ist jemand?

export type Whereabouts =
  /** Kein Aufenthalt gesetzt – keine Person. */
  | { kind: 'none' }
  /** Stationär: an seinen Pins (auch keinem). */
  | { kind: 'stationary'; pins: PinRef[] }
  /** Beweglich, jetzt laut Tagesablauf an diesem Pin. */
  | { kind: 'routine'; entry: RoutineEntry; pin: PinRef }
  /** Beweglich, keine Zeile passt: unterwegs / unbekannt. */
  | { kind: 'unknown' };

export const entryPin = (e: RoutineEntry): PinRef => ({ mapPageId: e.mapPageId, mapTabId: e.mapTabId, pinId: e.placePinId });

/**
 * Erste Zeile des Tagesablaufs, die jetzt gilt – oder null. Zeilen noch ohne Ort zählen nicht; mit `get` auch keine,
 * deren Pin (oder Karte) es nicht mehr gibt – dann gilt die nächste passende Zeile.
 */
export function currentEntry(routine: readonly RoutineEntry[], world: Pick<World, 'calendar' | 'now'>, get?: Lookup): RoutineEntry | null {
  return routine.find((e) => e.placePinId !== '' && windowMatches(e, world) && (!get || resolvePin(entryPin(e), get) !== null)) ?? null;
}

export function whereIs(person: Pick<Page, 'id' | 'presence'>, world: Pick<World, 'calendar' | 'now'>, pages: readonly Page[]): Whereabouts {
  const p = person.presence;
  if (p === null) return { kind: 'none' };
  if (p.mode === 'stationary') return { kind: 'stationary', pins: pinsLinking(pages, person.id) };
  const byId = new Map(pages.map((q) => [q.id, q]));
  const entry = currentEntry(p.routine, world, (id) => byId.get(id));
  return entry ? { kind: 'routine', entry, pin: entryPin(entry) } : { kind: 'unknown' };
}

/** Wo jemand jetzt ist, als kurzer Text („Taverne (Hafenstadt)“, „unterwegs / unbekannt“) – null ohne Aufenthalt. */
export function whereText(w: Whereabouts, get: Lookup): string | null {
  switch (w.kind) {
    case 'none':
      return null;
    case 'unknown':
      return 'unterwegs / unbekannt';
    case 'routine':
      return pinLabel(w.pin, get) ?? 'Ort nicht mehr auf der Karte';
    case 'stationary': {
      // Der Pin einer Person trägt meist ihren eigenen Namen – genannt wird die Karte, auf der er steht.
      const names = [...new Set(w.pins.flatMap((r) => {
        const hit = resolvePin(r, get);
        return hit ? [mapName(hit.page, hit.tab.id)] : [];
      }))];
      return names.length === 0 ? 'noch auf keiner Karte' : names.join(', ');
    }
  }
}

// ---------------------------------------------------------------- Wer ist hier?

export interface PresentAt {
  people: Page[];
  places: Page[];
  events: Page[];
  things: Page[];
}

const byTitle = (a: Page, b: Page) => displayTitle(a).localeCompare(displayTitle(b), 'de') || a.id.localeCompare(b.id);

/**
 * Wer und was genau an diesem Ort ist (Regel oben in dieser Datei). `events`: die Ereignisse im Kalender – ihre
 * Seiten zählen als Ereignisse.
 */
export function presentAt(
  placePageId: string,
  world: Pick<World, 'calendar' | 'now'>,
  pages: readonly Page[],
  events: readonly { title: string; pageId: string | null }[] = [],
): PresentAt {
  const out: PresentAt = { people: [], places: [], events: [], things: [] };
  const byId = new Map(pages.map((p) => [p.id, p]));
  const get = (id: string) => byId.get(id);
  const place = get(placePageId);
  if (!alive(place)) return out;
  const counts = (p: Page | undefined): p is Page => alive(p) && p.id !== placePageId && !p.isTemplate && sectionOf(p) !== 'story';
  const here = new Set<string>();
  // Hat ein Pin auf der Karte des Ortes eine eigene Art (etwa „Ort“), gilt sie – sonst die Art der Seite.
  const pinKinds = new Map<string, PinKind>();
  for (const t of mapTabsOf(place)) {
    for (const pin of t.map.pins) {
      const q = pin.pageId ? get(pin.pageId) : undefined;
      if (counts(q) && q.presence?.mode !== 'moving') {
        here.add(q.id);
        if (pin.kind != null && !pinKinds.has(q.id)) pinKinds.set(q.id, pin.kind);
      }
    }
  }
  for (const q of pages) {
    if (!counts(q) || q.presence?.mode !== 'moving') continue;
    const w = whereIs(q, world, pages);
    if (w.kind !== 'routine') continue;
    // Nur Pins, die es noch gibt: ein gelöschter Pin (oder Kartenreiter) bringt niemanden hierher.
    const hit = resolvePin(w.pin, get);
    if (hit && (hit.page.id === placePageId || hit.pin.pageId === placePageId)) here.add(q.id);
  }
  const eventPageIds = eventOwnPageIds(pages, events);
  const group = { person: out.people, place: out.places, event: out.events, thing: out.things } as const;
  for (const id of here) {
    const q = get(id) as Page;
    group[pinKinds.get(id) ?? pageKind(q, eventPageIds)].push(q);
  }
  for (const list of Object.values(group)) list.sort(byTitle);
  return out;
}

// ---------------------------------------------------------------- Ändern

const touch = (page: Page, now: number): Page => ({ ...page, updatedAt: now });

/** Aufenthalt setzen (null = keiner). Wechsel nach „beweglich“ behält einen früheren Tagesablauf nicht – er steht im Rückgängig. */
export function setPresence(page: Page, presence: Presence | null, now: number): Page {
  if (JSON.stringify(page.presence) === JSON.stringify(presence)) return page;
  return { ...touch(page, now), presence };
}

/**
 * Art des Aufenthalts wechseln. Nie geht dabei ein Tagesablauf verloren: beim Wechsel zu „stationär“ wird er
 * beiseitegelegt (`setAside`), beim Wechsel zurück zu „beweglich“ kommt er wieder.
 */
export function setPresenceMode(page: Page, mode: Presence['mode'], now: number): Page {
  const p = page.presence;
  if (p?.mode === mode) return page;
  if (mode === 'stationary') {
    const routine = p?.mode === 'moving' ? p.routine : [];
    return setPresence(page, routine.length > 0 ? { mode: 'stationary', setAside: [...routine] } : { mode: 'stationary' }, now);
  }
  return setPresence(page, { mode: 'moving', routine: p?.mode === 'stationary' ? [...(p.setAside ?? [])] : [] }, now);
}

const routineOf = (page: Page): RoutineEntry[] | null => (page.presence?.mode === 'moving' ? page.presence.routine : null);

export function addRoutineEntry(page: Page, entry: RoutineEntry, now: number): Page {
  const routine = routineOf(page);
  return routine === null ? page : { ...touch(page, now), presence: { mode: 'moving', routine: [...routine, entry] } };
}

export function changeRoutineEntry(page: Page, id: string, patch: Partial<Omit<RoutineEntry, 'id'>>, now: number): Page {
  const routine = routineOf(page);
  if (routine === null || !routine.some((e) => e.id === id)) return page;
  return { ...touch(page, now), presence: { mode: 'moving', routine: routine.map((e) => (e.id === id ? { ...e, ...patch, id } : e)) } };
}

/** Zeile entfernen; liefert auch, was weg ist (für „Zurücknehmen“). */
export function removeRoutineEntry(page: Page, id: string, now: number): { page: Page; removed: { entry: RoutineEntry; index: number } | null } {
  const routine = routineOf(page);
  const index = routine ? routine.findIndex((e) => e.id === id) : -1;
  if (routine === null || index < 0) return { page, removed: null };
  return { page: { ...touch(page, now), presence: { mode: 'moving', routine: routine.filter((e) => e.id !== id) } }, removed: { entry: routine[index] as RoutineEntry, index } };
}

/** Eine entfernte Zeile wieder an ihre Stelle setzen (nur bei beweglichem Aufenthalt, nie doppelt). */
export function restoreRoutineEntry(page: Page, entry: RoutineEntry, index: number, now: number): Page {
  const routine = routineOf(page);
  if (routine === null || routine.some((e) => e.id === entry.id)) return page;
  const at = Math.min(Math.max(0, index), routine.length);
  return { ...touch(page, now), presence: { mode: 'moving', routine: [...routine.slice(0, at), entry, ...routine.slice(at)] } };
}

/** Ort einer Seite der Geschichte setzen (null = ohne Ort). */
export function setStage(page: Page, stage: PinRef | null, now: number): Page {
  if (page.stage === stage || (page.stage && stage && samePin(page.stage, stage))) return page;
  return { ...touch(page, now), stage: stage ? { ...stage } : null };
}

/** Zeitfenster einer Seite der Geschichte setzen (null = jederzeit). */
export function setWindow(page: Page, window: TimeWindow | null, now: number): Page {
  if (JSON.stringify(page.window) === JSON.stringify(window)) return page;
  return { ...touch(page, now), window: window ? { days: [...window.days], from: window.from, to: window.to } : null };
}

// ---------------------------------------------------------------- Lesen

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

function reviveDays(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d < 1000))].sort((a, b) => a - b);
}

export function reviveWindow(raw: unknown): TimeWindow | null {
  if (!isRecord(raw)) return null;
  return {
    days: reviveDays(raw['days']),
    from: normalizeClock(typeof raw['from'] === 'string' ? raw['from'] : '', '00:00'),
    to: normalizeClock(typeof raw['to'] === 'string' ? raw['to'] : '', '00:00'),
  };
}

export function revivePinRef(raw: unknown): PinRef | null {
  if (!isRecord(raw)) return null;
  const { mapPageId, mapTabId, pinId } = raw;
  return nonEmpty(mapPageId) && nonEmpty(mapTabId) && nonEmpty(pinId) ? { mapPageId, mapTabId, pinId } : null;
}

export function revivePresence(raw: unknown): Presence | null {
  if (!isRecord(raw)) return null;
  if (raw['mode'] === 'stationary') {
    const setAside = reviveRoutine(raw['setAside']);
    return setAside.length > 0 ? { mode: 'stationary', setAside } : { mode: 'stationary' };
  }
  if (raw['mode'] !== 'moving') return null;
  return { mode: 'moving', routine: reviveRoutine(raw['routine']) };
}

function reviveRoutine(raw: unknown): RoutineEntry[] {
  const routine: RoutineEntry[] = [];
  const seen = new Set<string>();
  for (const e of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(e) || !nonEmpty(e['id']) || seen.has(e['id'])) continue;
    const w = reviveWindow(e) as TimeWindow;
    seen.add(e['id']);
    routine.push({
      id: e['id'],
      days: w.days,
      from: w.from,
      to: w.to,
      placePinId: typeof e['placePinId'] === 'string' ? e['placePinId'] : '',
      mapPageId: typeof e['mapPageId'] === 'string' ? e['mapPageId'] : '',
      mapTabId: typeof e['mapTabId'] === 'string' ? e['mapTabId'] : '',
    });
  }
  return routine;
}

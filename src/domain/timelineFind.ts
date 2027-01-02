/** „Finden“ und der Filter nach Ort in einer Zeitleiste. Reine Funktionen; gezeichnet wird in ui/TimelineFind. */
import type { CalendarDef } from './calendar';
import { normalize } from './search';
import { formatItemWhen, sortedItems, type TimelineItem } from './timelineTab';

export interface FindEntry {
  item: TimelineItem;
  title: string;
  when: string;
  /** Titel und alles Durchsuchbare (Titel, Ort, Datum), vereinheitlicht. */
  name: string;
  text: string;
}

/** Einmal je Stand der Zeitleiste; danach ist jeder Tastendruck schnell. In der Reihenfolge der Liste. */
export function findIndex(cal: CalendarDef, items: readonly TimelineItem[], titleOf: (i: TimelineItem) => string): FindEntry[] {
  return sortedItems(items, cal).map((item) => {
    const title = titleOf(item);
    const when = formatItemWhen(cal, item);
    const name = normalize(title);
    // Ein getipptes „-340“ findet auch das gezeigte „−340“.
    return { item, title, when, name, text: `${name} ${normalize(item.place ?? '')} ${normalize(when).replace(/\u2212/g, '-')}` };
  });
}

/** Alle Wörter müssen vorkommen. Zuerst Titel, die so beginnen, dann Titel mit allen Wörtern, dann der Rest – je nach der Zeit. */
export function findItems(index: readonly FindEntry[], query: string): FindEntry[] {
  const q = normalize(query).replace(/\u2212/g, '-').trim();
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const groups: [FindEntry[], FindEntry[], FindEntry[]] = [[], [], []];
  for (const e of index) {
    if (!words.every((w) => e.text.includes(w))) continue;
    groups[e.name.startsWith(q) ? 0 : words.every((w) => e.name.includes(w)) ? 1 : 2].push(e);
  }
  return groups.flat();
}

/** Gleiche Orte, unabhängig von Groß/Klein und Leerraum. */
export const placeKey = (place: string | undefined): string => normalize(place ?? '').replace(/\s+/g, ' ').trim();

/** Die Orte einer Zeitleiste mit der Zahl ihrer Ereignisse, nach dem Alphabet. */
export function timelinePlaces(items: readonly TimelineItem[]): { key: string; name: string; count: number }[] {
  const out = new Map<string, { key: string; name: string; count: number }>();
  for (const i of items) {
    const key = placeKey(i.place);
    if (key === '') continue;
    const hit = out.get(key);
    if (hit) hit.count++;
    else out.set(key, { key, name: (i.place ?? '').trim(), count: 1 });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/**
 * Nur Ereignisse an einem der gewählten Orte; ohne Wahl alles. Zeitalter bleiben als Hintergrund stehen, außer `eras`
 * ist false (in der Liste wären sie Einträge).
 */
export function atPlaces(items: TimelineItem[], places: ReadonlySet<string>, eras = true): TimelineItem[] {
  if (places.size === 0) return items;
  return items.filter((i) => (eras && i.era) || places.has(placeKey(i.place)));
}

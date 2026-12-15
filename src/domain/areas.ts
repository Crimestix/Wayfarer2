/**
 * Die Bereiche des Baums: Welt, Geschichte, Vorlagen und die eigenen Bereiche (Gruppe, Bestiarium …).
 * Seiten darin sind ganz normale Seiten – der Bereich sagt nur, wo sie im Baum stehen. Nichts wird gefiltert.
 */
import type { Page, Section, ShelfArea } from './types';

/** Die eigenen Bereiche in Anzeigereihenfolge (nach Seiten und Geschichte, vor den Vorlagen). */
export const SHELF_AREAS: readonly ShelfArea[] = ['party', 'bestiary', 'items', 'spells', 'rules'];

/** Alle Bereiche in Anzeigereihenfolge im Baum. */
export const SECTION_ORDER: readonly Section[] = ['world', 'story', ...SHELF_AREAS, 'templates'];

export function isShelfArea(x: unknown): x is ShelfArea {
  return typeof x === 'string' && (SHELF_AREAS as readonly string[]).includes(x);
}

export interface AreaInfo {
  /** Überschrift im Baum. */
  name: string;
  /** Wo eine Seite steht, z. B. „im Bestiarium“. */
  where: string;
  /** Vorschlag für den Titel einer neuen Seite oben im Bereich (leer = ohne Vorschlag). */
  newTitle: string;
  /** Symbolname aus ui/icons. */
  icon: string;
}

/** Die einzige Quelle für Namen der Bereiche. */
export const AREA_INFO: Record<Section, AreaInfo> = {
  world: { name: 'Seiten', where: 'in der Welt', newTitle: '', icon: 'globe' },
  story: { name: 'Geschichte', where: 'in der Geschichte', newTitle: '', icon: 'clapperboard' },
  templates: { name: 'Vorlagen', where: 'bei den Vorlagen', newTitle: '', icon: 'file-text' },
  party: { name: 'Gruppe', where: 'in der Gruppe', newTitle: 'Neue Spielerfigur', icon: 'users' },
  bestiary: { name: 'Bestiarium', where: 'im Bestiarium', newTitle: 'Neues Wesen', icon: 'skull' },
  items: { name: 'Gegenstände', where: 'bei den Gegenständen', newTitle: 'Neuer Gegenstand', icon: 'package' },
  spells: { name: 'Zauber', where: 'bei den Zaubern', newTitle: 'Neuer Zauber', icon: 'sparkles' },
  rules: { name: 'Regelwerk', where: 'im Regelwerk', newTitle: 'Neue Seite im Regelwerk', icon: 'scale' },
};

/** Kennzeichen einer Seite in einem Bereich. */
export function flagsFor(section: Section): Pick<Page, 'isTemplate' | 'story' | 'area'> {
  return { isTemplate: section === 'templates', story: section === 'story', area: isShelfArea(section) ? section : null };
}

/**
 * Seiten des Bereichs zuerst, sonst bleibt die Reihenfolge (stabil). Ein Hinweis beim Auswählen – nichts fällt weg.
 */
export function areaFirst<T extends Pick<Page, 'isTemplate' | 'story' | 'area'>>(list: readonly T[], section: Section): T[] {
  const inArea = (p: T) => (p.isTemplate ? 'templates' : p.story ? 'story' : (p.area ?? 'world')) === section;
  return [...list.filter(inArea), ...list.filter((p) => !inArea(p))];
}

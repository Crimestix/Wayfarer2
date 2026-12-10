/**
 * Geschichte: ein eigener Bereich im Baum für Handlung, Kapitel, Szenen und offene Fragen. Die Seiten dort sind
 * gewöhnliche Seiten (Text, Reiter, Seitenleiste, Verweise, Arten, Papierkorb) – dazu kommen nur der Spielstand
 * und der Hinweis, ob die Unterseiten der Reihe nach oder zur freien Wahl gespielt werden. Feste Ebenen gibt es
 * nicht: jede Seite der Geschichte kann Unterseiten haben, benannt vom Spielleiter.
 * Reine Rechnung; nichts hier schränkt ein, alles ist nur ein Hinweis.
 */
import { addNote, replaceOwnLine, type LogChange, type LogStamp, type SessionLog } from './sessionLog';
import { displayTitle } from './pages';
import { sectionOf, type TreeIndex } from './tree';
import type { Page, PlayState } from './types';

/** Die vier Spielstände in Anzeigereihenfolge; `null` = noch nicht gespielt. */
export const PLAY_STATES: readonly { state: PlayState | null; label: string }[] = [
  { state: null, label: 'Noch nicht gespielt' },
  { state: 'played', label: 'Gespielt' },
  { state: 'skipped', label: 'Übersprungen' },
  { state: 'other', label: 'Anders gekommen' },
];

export function playStateLabel(state: PlayState | null): string {
  return PLAY_STATES.find((s) => s.state === state)?.label ?? 'Noch nicht gespielt';
}

/** Liegt die Seite im Bereich „Geschichte“? */
export const isStoryPage = (page: Pick<Page, 'isTemplate' | 'story'>): boolean => sectionOf(page) === 'story';

/** Spielstand setzen; gleich bleibender Stand gibt dieselbe Seite zurück. */
export function setPlayState(page: Page, state: PlayState | null, now: number): Page {
  return page.playState === state ? page : { ...page, playState: state, updatedAt: now };
}

/** Unterseiten der Reihe nach (false) oder zur freien Wahl (true). */
export function setBranching(page: Page, branching: boolean, now: number): Page {
  return page.branching === branching ? page : { ...page, branching, updatedAt: now };
}

/** Die beiden Wahlmöglichkeiten für die Unterseiten, in Anzeigereihenfolge. */
export const BRANCHING_CHOICES: readonly { branching: boolean; label: string }[] = [
  { branching: false, label: 'Unterseiten der Reihe nach' },
  { branching: true, label: 'Unterseiten zur freien Wahl' },
];

export interface OutlineItem {
  page: Page;
  state: PlayState | null;
  /** Anzahl der direkten Unterseiten dieser Seite. */
  childCount: number;
}

export interface OutlineSummary {
  total: number;
  played: number;
  skipped: number;
  other: number;
  open: number;
}

export interface StoryOutline {
  items: OutlineItem[];
  summary: OutlineSummary;
  /** Die Unterseiten sind zur freien Wahl. */
  branching: boolean;
}

/** Inhalt einer Seite der Geschichte: ihre direkten Unterseiten mit Spielstand, dazu die Zählung. */
export function storyOutline(tree: TreeIndex, pageId: string): StoryOutline {
  const page = tree.get(pageId);
  const empty: StoryOutline = { items: [], summary: summarize([]), branching: page?.branching ?? false };
  if (!page || page.deletedAt !== null) return empty;
  const section = sectionOf(page);
  const items = tree.children(page.id, section).map((child) => ({ page: child, state: child.playState, childCount: tree.children(child.id, section).length }));
  return { items, summary: summarize(items.map((i) => i.state)), branching: page.branching };
}

export function summarize(states: readonly (PlayState | null)[]): OutlineSummary {
  const out: OutlineSummary = { total: states.length, played: 0, skipped: 0, other: 0, open: 0 };
  for (const s of states) {
    if (s === 'played') out.played++;
    else if (s === 'skipped') out.skipped++;
    else if (s === 'other') out.other++;
    else out.open++;
  }
  return out;
}

/** „3 gespielt · 1 übersprungen · 3 offen“ – Teile mit null fehlen; ohne Unterseiten leer. */
export function summaryText(summary: OutlineSummary): string {
  const parts: [number, string][] = [
    [summary.played, 'gespielt'],
    [summary.skipped, 'übersprungen'],
    [summary.other, 'anders gekommen'],
    [summary.open, 'offen'],
  ];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(' · ');
}

/** Text der Zeile, die die Mitschrift schreibt, wenn eine Seite der Geschichte gespielt wurde. */
export const playedText = (title: string): string => `Gespielt: ${displayTitle({ title })}`;

/**
 * Eine Seite der Geschichte wurde als gespielt markiert: läuft eine Session, kommt eine Zeile in die Mitschrift,
 * die die Seite nennt (sie erscheint damit unter „In der Mitschrift“ der Seite). Ohne laufende Session bleibt die
 * Mitschrift, wie sie ist.
 */
export function logPlayed(log: SessionLog, stamp: LogStamp, page: Pick<Page, 'id' | 'title'>): SessionLog {
  if (log.runningId === null) return log;
  return addNote(log, stamp, playedText(page.title), page.id);
}

/**
 * Der Spielstand ändert sich während einer Session. Wird die Seite „Gespielt“, kommt eine Zeile dazu (nicht zweimal
 * in derselben Session). Wird „Gespielt“ zurückgesetzt, geht die „Gespielt“-Zeile dieser Session wieder – nur wenn
 * sie nie umgeschrieben wurde. So sagt die Mitschrift nie das Gegenteil der Seite.
 */
export function logPlayStateChange(
  log: SessionLog,
  stamp: LogStamp,
  page: Pick<Page, 'id' | 'title'>,
  from: PlayState | null,
  to: PlayState | null,
): LogChange {
  if (log.runningId === null || from === to) return { log, removed: null, added: false };
  const old = from === 'played' ? (e: { pageId: string | null; text: string }) => e.pageId === page.id && e.text.startsWith('Gespielt: ') : null;
  return replaceOwnLine(log, stamp, old, to === 'played' ? playedText(page.title) : null, page.id);
}

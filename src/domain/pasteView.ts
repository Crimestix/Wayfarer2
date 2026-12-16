/**
 * Einfüge-Import, Hilfen für das Fenster „Aus Text übernehmen …“ (UI). Vertrag: docs/einfuege-import.md § 6.
 *
 * Nur, was das Fenster aus Einträgen, Entwürfen und Wahlen ableitet – damit die Komponente nicht selbst rechnet:
 * Ziel der Wahl, Auswahl der Ziele, Art umstellen, zusammenlegen, Zählung vor dem Anlegen, Meldung danach.
 * Alles rein; vorhandene Seiten werden nur gelesen.
 */
import { AREA_INFO, isShelfArea, SHELF_AREAS } from './areas';
import { joinWithPrevious, retypeEntry } from './pasteEntries';
import { duplicateFor, pasteTargetOf } from './pastePages';
import { pasteResultText } from './pastePlan';
import type { PasteChoice, PasteDraftSet, PasteDuplicate, PasteEntry, PasteKind, PastePlan, PasteTarget } from './pasteTypes';
import { nameKey } from './pasteRules';
import { normalize } from './search';
import { sectionOf } from './tree';
import type { Page, ShelfArea } from './types';

export type PasteNear = { area: ShelfArea; parentId: string | null };
export type PasteChoices = Record<string, PasteChoice>;

/** Bereiche, in denen Rechtsklick und /-Menü „Aus Text übernehmen …“ anbieten. */
export const PASTE_NEAR_AREAS: readonly ShelfArea[] = ['rules', 'spells', 'items'];

/** Vorschlag „hier hinein“ für eine Seite: nur in Regelwerk, Zauber, Gegenstände (sonst null). */
export function pasteNearOf(page: Page): PasteNear | null {
  if (page.isTemplate || page.deletedAt !== null) return null;
  const s = sectionOf(page);
  return isShelfArea(s) && PASTE_NEAR_AREAS.includes(s) ? { area: s, parentId: page.id } : null;
}

/** Wert eines Ziels für eine Auswahlliste (und zurück). */
export const targetKey = (t: Pick<PasteTarget, 'area' | 'parentId'>): string => `${t.area}|${t.parentId ?? ''}`;

export function parseTargetKey(key: string): Pick<PasteTarget, 'area' | 'parentId'> | null {
  const [area, parent = ''] = key.split('|');
  return isShelfArea(area) ? { area, parentId: parent === '' ? null : parent } : null;
}

/** Das gültige Ziel eines Eintrags: eigene Wahl, sonst der Vorschlag. */
export function chosenTarget(set: PasteDraftSet, choice: PasteChoice | undefined, pages: readonly Page[]): PasteTarget {
  const own = choice?.target;
  if (!own) return set.target;
  // Eine der Möglichkeiten des Entwurfs (auch eine Seite, die erst mit angelegt wird): deren Anzeige.
  return set.targetOptions.find((t) => targetKey(t) === targetKey(own)) ?? pasteTargetOf(pages, own);
}

/** Gehören zwei Unterklassen zur selben Klasse (erkannte Klasse gleich, auch beide ohne)? */
const sameClass = (a: PasteDraftSet, b: PasteDraftSet): boolean => (a.parentName ?? null) === (b.parentName ?? null);

/**
 * „Für alle Unterklassen übernehmen“: das gültige Ziel des Eintrags `key` wird die eigene Wahl aller Unterklassen
 * dieses Einfügens, die zur selben Klasse gehören (Unterklassen einer anderen Klasse bleiben). Andere Wahlen (Titel,
 * Häkchen) bleiben.
 */
export function targetForAllSubclasses(sets: readonly PasteDraftSet[], choices: PasteChoices, key: string, pages: readonly Page[]): PasteChoices {
  const from = sets.find((s) => s.entryKey === key);
  if (!from) return choices;
  const t = chosenTarget(from, choices[key], pages);
  const target = { area: t.area, parentId: t.parentId };
  const next: PasteChoices = { ...choices };
  for (const s of sets) if (s.kind === 'subclass' && sameClass(s, from)) next[s.entryKey] = { ...next[s.entryKey], target };
  return next;
}

/**
 * Wie viele Unterklassen derselben Klasse wie `key` hat dieses Einfügen (der Eintrag selbst mitgezählt)? Knopf
 * „Für alle Unterklassen übernehmen“ erst ab zwei. Ohne `key`: alle Unterklassen.
 */
export function subclassCount(sets: readonly PasteDraftSet[], key?: string): number {
  const from = key === undefined ? undefined : sets.find((s) => s.entryKey === key);
  return sets.filter((s) => s.kind === 'subclass' && (!from || sameClass(s, from))).length;
}

/** Ziele zur Auswahl: die Möglichkeiten des Entwurfs, dazu eine eigene Wahl, wenn sie keine davon ist. */
export function targetChoices(set: PasteDraftSet, choice: PasteChoice | undefined, pages: readonly Page[]): PasteTarget[] {
  const own = choice?.target;
  const list = [...set.targetOptions];
  if (own && !list.some((t) => targetKey(t) === targetKey(own))) list.unshift(pasteTargetOf(pages, own));
  return list;
}

/**
 * „Andere Stelle …“: oben in jedem Bereich, dazu lebende Seiten der Bereiche (keine Vorlagen, keine Geschichte),
 * nach Suche gefiltert, alphabetisch, höchstens `limit`.
 */
export function targetCandidates(pages: readonly Page[], query: string, limit = 60): PasteTarget[] {
  const q = normalize(query.trim());
  const tops = SHELF_AREAS.filter((a) => q === '' || normalize(AREA_INFO[a].name).includes(q)).map((a) => pasteTargetOf(pages, { area: a, parentId: null }));
  const hits = pages
    .filter((p) => p.deletedAt === null && !p.isTemplate && !p.story && p.area !== null)
    .filter((p) => q === '' || normalize(p.title).includes(q) || p.aliases.some((a) => normalize(a).includes(q)))
    .sort((a, b) => a.title.localeCompare(b.title, 'de'))
    .slice(0, Math.max(0, limit - tops.length))
    .map((p) => pasteTargetOf(pages, { area: p.area as ShelfArea, parentId: p.id }));
  return [...tops, ...hits];
}

/** Titel der obersten Seite: eigener (nicht leer), sonst der erkannte. */
export const chosenTitle = (set: PasteDraftSet, choice: PasteChoice | undefined): string => choice?.title?.trim() || set.drafts[0]?.title || '';

/** Doppel nach eigener Wahl (Titel, Ziel) – siehe duplicateFor. */
export const chosenDuplicate = (set: PasteDraftSet, choice: PasteChoice | undefined, pages: readonly Page[]): PasteDuplicate | null =>
  duplicateFor(set, choice, pages);

/** Wird der Eintrag angelegt (Häkchen, Doppel-Wahl – Doppel nach eigenem Titel und Ziel)? */
export function willCreate(set: PasteDraftSet, choice: PasteChoice | undefined, pages: readonly Page[]): boolean {
  if (choice?.include === false) return false;
  return !duplicateFor(set, choice, pages) || choice?.onDuplicate === 'new';
}

/**
 * Gleicher Titel zweimal in diesem Einfügen (gleicher Bereich, beide werden angelegt): Schlüssel des späteren →
 * Titel des früheren. Nur ein Hinweis – angelegt werden beide.
 */
export function pasteTwins(sets: readonly PasteDraftSet[], choices: PasteChoices, pages: readonly Page[]): Record<string, string> {
  const seen = new Map<string, string>();
  const out: Record<string, string> = {};
  for (const set of sets) {
    const choice = choices[set.entryKey];
    if (!willCreate(set, choice, pages)) continue;
    const title = chosenTitle(set, choice);
    const k = `${chosenTarget(set, choice, pages).area}|${nameKey(title)}`;
    if (!nameKey(title)) continue;
    const first = seen.get(k);
    if (first !== undefined) out[set.entryKey] = first;
    else seen.set(k, title);
  }
  return out;
}

/** Art umstellen: Eintrag neu zerlegen; ein eigenes Ziel fällt weg (der Vorschlag der neuen Art gilt). */
export function retypeInList(entries: readonly PasteEntry[], choices: PasteChoices, key: string, kind: PasteKind): { entries: PasteEntry[]; choices: PasteChoices } {
  const next = entries.map((e) => (e.key === key && e.kind !== kind ? retypeEntry(e, kind) : e));
  const own = choices[key];
  if (!own?.target) return { entries: next, choices };
  const { target: _drop, ...rest } = own;
  return { entries: next, choices: { ...choices, [key]: rest } };
}

/**
 * Mit dem vorherigen zusammenlegen: die Wahl des Eintrags, der dabei aufgeht, fällt weg; die des bleibenden (sonst
 * der vordere, nach losem Text der hintere – siehe joinWithPrevious) bleibt.
 */
export function joinInList(entries: readonly PasteEntry[], choices: PasteChoices, index: number): { entries: PasteEntry[]; choices: PasteChoices } {
  const prev = entries[index - 1];
  const cur = entries[index];
  if (index <= 0 || !prev || !cur) return { entries: [...entries], choices };
  const next = joinWithPrevious(entries, index);
  const kept = next[index - 1]?.key;
  const gone = kept === cur.key ? prev.key : cur.key;
  const { [gone]: _drop, ...rest } = choices;
  return { entries: next, choices: rest };
}

const n = (x: number) => x.toLocaleString('de-DE');

/** Zählung neben „Anlegen“: „3 Einträge, 12 Seiten · 1 übersprungen“. */
export function pasteCountText(plan: PastePlan): string {
  const tops = Object.values(plan.counts).reduce((s, c) => s + c, 0);
  if (!plan.pages.length) return plan.skipped.length ? `Nichts anzulegen · ${n(plan.skipped.length)} übersprungen` : 'Nichts anzulegen';
  const head = tops === plan.pages.length ? `${n(tops)} ${tops === 1 ? 'Seite' : 'Seiten'}` : `${n(tops)} ${tops === 1 ? 'Eintrag' : 'Einträge'}, ${n(plan.pages.length)} Seiten`;
  return plan.skipped.length ? `${head} · ${n(plan.skipped.length)} übersprungen` : head;
}

/** Meldung nach dem Anlegen; war das Regelwerk schon freigegeben und kam etwas dazu, der Hinweis aufs Neu-Freigeben. */
export function pasteNoticeText(plan: PastePlan, releasedBefore: boolean): { text: string; release: boolean } {
  const base = pasteResultText(plan);
  const text = base.charAt(0).toUpperCase() + base.slice(1);
  const release = releasedBefore && plan.touchesRelease && plan.pages.length > 0;
  return { text: release ? `${text}. Regelwerk neu freigeben, damit die Spieler den neuen Stand sehen.` : `${text}.`, release };
}

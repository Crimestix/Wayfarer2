/**
 * Einfüge-Import, Anlegen und Zurücknehmen (KERN-B). Vertrag: docs/einfuege-import.md § 5.
 *
 * `planPasteImport`: aus Entwürfen und Wahlen NUR neue Seiten (ein `ws.put`). Oberste Seite eines Eintrags kommt ans
 * gewählte Ziel hinter die vorhandenen Geschwister (orderAfterLast), Unterseiten unter ihre Entwurfs-Eltern. Doppel
 * (nach eigenem Titel und Ziel, `duplicateFor`) werden übersprungen, außer `onDuplicate: 'new'`. Kein `origin` (das bleibt dem SRD vorbehalten).
 * `undoPasteImport`: legt genau die angelegten Seiten in den Papierkorb (wiederherstellbar) – nie endgültig gelöscht.
 */
import { cleanAliases, cloneJson, newPage } from './pages';
import { duplicateFor } from './pastePages';
import { PASTE_KINDS, type PasteChoice, type PasteDraftSet, type PasteKind, type PastePlan, type PasteTarget } from './pasteTypes';
import { orderAfterLast, sectionOf } from './tree';
import type { Page, ShelfArea } from './types';

const zeroCounts = (): Record<PasteKind, number> => Object.fromEntries(PASTE_KINDS.map((k) => [k, 0])) as Record<PasteKind, number>;

const RELEASE_AREAS: ReadonlySet<ShelfArea> = new Set<ShelfArea>(['rules', 'spells', 'items']);

/**
 * Plan der neuen Seiten. `pages`: alle Seiten der Kampagne (auch im Papierkorb) – nur gelesen. Rein und deterministisch.
 */
export function planPasteImport(
  sets: readonly PasteDraftSet[],
  choices: Readonly<Record<string, PasteChoice>>,
  pages: readonly Page[],
  now: number,
): PastePlan {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const out: Page[] = [];
  /** Seiten dieses Plans nach Kennung (als Ziel späterer Einträge). */
  const planned = new Map<string, Page>();
  const created: string[] = [];
  const skipped: string[] = [];
  const counts = zeroCounts();
  /** Höchste Ordnung je Stelle (Bereich + Elternseite), auch für Seiten dieses Plans. */
  const lastOrder = new Map<string, number>();
  const slot = (area: ShelfArea, parentId: string | null) => `${area}\u0000${parentId ?? ''}`;
  const orderAt = (area: ShelfArea, parentId: string | null): number => {
    const key = slot(area, parentId);
    let order = lastOrder.get(key);
    if (order === undefined) {
      const siblings = pages
        .filter((p) => p.deletedAt === null && p.parentId === parentId && (parentId !== null || sectionOf(p) === area))
        .sort((a, b) => a.order - b.order);
      order = orderAfterLast(siblings);
    } else order += 1;
    lastOrder.set(key, order);
    return order;
  };
  const liveTemplate = (id: string) => {
    const t = byId.get(id);
    return t !== undefined && t.isTemplate && t.deletedAt === null;
  };

  for (const set of sets) {
    const choice = choices[set.entryKey] ?? {};
    const topDraft = set.drafts[0];
    if (choice.include === false || !topDraft) {
      skipped.push(set.entryKey);
      continue;
    }
    // Doppel nach eigenem Titel und Ziel (umbenannt → kein Doppel mehr).
    if (duplicateFor(set, choice, pages) && choice.onDuplicate !== 'new') {
      skipped.push(set.entryKey);
      continue;
    }
    // Nie eine vorhandene Kennung überschreiben (bei makeId kommt das nicht vor – dann lieber nichts anlegen).
    if (set.drafts.some((d) => byId.has(d.id) || created.includes(d.id))) {
      skipped.push(set.entryKey);
      continue;
    }
    // Ziel darf auch eine Seite sein, die dieser Plan gerade anlegt (Unterklasse unter die neue Klasse im selben Text).
    // Wird die nicht angelegt (abgewählt, Doppel), gilt die nächste Möglichkeit des Entwurfs, die es gibt.
    const valid = (t: Pick<PasteTarget, 'area' | 'parentId'>): boolean => {
      if (t.parentId === null) return true;
      const p = byId.get(t.parentId) ?? planned.get(t.parentId);
      return p !== undefined && p.deletedAt === null && !p.isTemplate && !p.story && p.area === t.area;
    };
    const own = choice.target ?? set.target;
    const fromDraft = own.parentId !== null && !byId.has(own.parentId);
    const want = fromDraft && !valid(own) ? [...set.targetOptions].find((t) => t.parentId !== own.parentId && valid(t)) ?? own : own;
    const area = want.area;
    const parent = want.parentId === null ? undefined : byId.get(want.parentId) ?? planned.get(want.parentId);
    // Ziel, das es nicht (mehr) gibt, im Papierkorb liegt oder in einem anderen Bereich steht → oben im Bereich.
    const parentId = parent && parent.deletedAt === null && !parent.isTemplate && !parent.story && parent.area === area ? parent.id : null;
    const draftIds = new Set(set.drafts.map((d) => d.id));
    for (const d of set.drafts) {
      const isTop = d.parentDraft === null || !draftIds.has(d.parentDraft);
      const title = isTop ? (choice.title?.trim() || d.title) : d.title;
      const page: Page = {
        ...newPage({
          id: d.id,
          parentId: isTop ? parentId : d.parentDraft,
          order: isTop ? orderAt(area, parentId) : d.order,
          now,
          title,
          icon: d.icon,
          area,
        }),
        content: cloneJson(d.content),
        blocks: cloneJson(d.blocks),
        kindIds: d.kindIds.filter(liveTemplate),
        aliases: cleanAliases(d.aliases, title),
      };
      out.push(page);
      planned.set(page.id, page);
      created.push(page.id);
      if (isTop) counts[set.kind]++;
    }
  }
  return { pages: out, created, skipped, counts, touchesRelease: out.some((p) => p.area !== null && RELEASE_AREAS.has(p.area)) };
}

/** Die angelegten Seiten in den Papierkorb (die obersten als `deletedRoot`). Fehlende oder schon gelöschte bleiben weg. */
export function undoPasteImport(created: readonly string[], get: (id: string) => Page | undefined, now: number): Page[] {
  const alive = created.map(get).filter((p): p is Page => p !== undefined && p.deletedAt === null);
  const ids = new Set(alive.map((p) => p.id));
  return alive.map((p) => ({ ...p, deletedAt: now, deletedRoot: p.parentId === null || !ids.has(p.parentId), updatedAt: now }));
}

const KIND_WORDS: Record<PasteKind, [string, string]> = {
  class: ['Klasse', 'Klassen'],
  subclass: ['Unterklasse', 'Unterklassen'],
  species: ['Spezies', 'Spezies'],
  background: ['Hintergrund', 'Hintergründe'],
  feat: ['Talent', 'Talente'],
  spell: ['Zauber', 'Zauber'],
  item: ['Gegenstand', 'Gegenstände'],
  page: ['Seite', 'Seiten'],
};

/** „3 Seiten angelegt (1 Unterklasse mit 5 Merkmalen, 2 Zauber), 1 übersprungen“ – nur, was vorkommt. */
export function pasteResultText(plan: PastePlan): string {
  const n = (x: number) => x.toLocaleString('de-DE');
  const total = plan.pages.length;
  const tops = PASTE_KINDS.reduce((s, k) => s + plan.counts[k], 0);
  const features = Math.max(0, total - tops);
  const kinds = PASTE_KINDS.filter((k) => plan.counts[k] > 0);
  const withParts = kinds.filter((k) => k === 'class' || k === 'subclass');
  const merkmale = (x: number) => `${n(x)} ${x === 1 ? 'Merkmal' : 'Merkmale'}`;
  const parts = kinds.map((k) => {
    const c = plan.counts[k];
    const word = `${n(c)} ${KIND_WORDS[k][c === 1 ? 0 : 1]}`;
    return features && withParts.length === 1 && withParts[0] === k ? `${word} mit ${n(features)} ${features === 1 ? 'Merkmal' : 'Merkmalen'}` : word;
  });
  if (features && withParts.length !== 1) parts.push(merkmale(features));
  let text = total ? `${n(total)} ${total === 1 ? 'Seite' : 'Seiten'} angelegt` : 'nichts angelegt';
  const onlyPages = kinds.length === 1 && kinds[0] === 'page' && !features;
  if (total && parts.length && !onlyPages) text += ` (${parts.join(', ')})`;
  if (plan.skipped.length) text += `, ${n(plan.skipped.length)} übersprungen`;
  return text;
}

/**
 * „Letzten Import zurücknehmen“ (docs/zeitleiste.md § 4). Die Sicherung merkt sich nur, was der Import verändert hat –
 * je Karte und Seite vorher und nachher, von Angelegtem eine Prüfsumme. Zurückgenommen wird, was seither noch so ist;
 * was der Spielleiter danach geändert hat, bleibt und wird genannt. Angelegte Seiten gehen in den Papierkorb.
 */
import { displayTitle, isEmptyDoc } from './pages';
import { canonical, fnv1a } from './srdImport';
import type { TimelineImportPlan } from './timelineImport';
import { isTimelineUsed, reviveTimeline, type PageTimeline, type TimelineItem } from './timelineTab';
import type { Banner, DocNode, FieldRow, Page, SidebarBlock } from './types';

export const TIMELINE_BACKUP_SETTING = 'timeline-import.backup';

/** `banner` fehlt in Sicherungen früherer Fassungen – dann bleibt es beim Zurücknehmen, wie es ist. */
type Parts = Pick<Page, 'title' | 'content' | 'blocks'> & { banner?: Banner | null };

export interface TimelineBackup {
  version: 1;
  at: number;
  /** Name der Zeitleiste, für die Meldung. */
  title: string;
  pageId: string;
  tabId: string;
  newTab: boolean;
  /** Angelegte Karten mit Prüfsumme. */
  made: { id: string; hash: string }[];
  /** Geänderte Karten. */
  cards: { before: TimelineItem; after: TimelineItem }[];
  /** Geänderte Seiten (Titel, Text, Seitenleiste, Banner). */
  pages: { id: string; before: Parts; after: Parts }[];
  /** Angelegte Seiten mit Prüfsumme. */
  created: { id: string; hash: string }[];
}

const same = (a: unknown, b: unknown): boolean => a === b || canonical(a) === canonical(b);
const hash = (v: unknown): string => fnv1a(canonical(v));
const partsOf = (p: Parts): Parts => ({ title: p.title, content: p.content, blocks: p.blocks, banner: p.banner ?? null });
const itemsOf = (p: Page | undefined, tabId: string): TimelineItem[] => p?.tabs.find((t) => t.id === tabId)?.timeline?.items ?? [];

/** Prüfsumme einer angelegten Seite; der Reiter der Zeitleiste selbst und die Stelle unter Geschwistern zählen nicht. */
function pageHash(p: Page, tabId: string): string {
  const { updatedAt: _u, createdAt: _c, order: _o, ...rest } = p;
  return hash({ ...rest, tabs: p.tabs.filter((t) => t.id !== tabId) });
}

export function makeTimelineBackup(plan: TimelineImportPlan, now: number): TimelineBackup | null {
  const { pageId, tabId } = plan.target;
  if (pageId === null || tabId === null || plan.pages.length === 0) return null;
  const old = new Map(plan.before.map((p) => [p.id, p]));
  const oldItems = new Map(itemsOf(old.get(pageId), tabId).map((i) => [i.id, i]));
  const made: TimelineBackup['made'] = [];
  const cards: TimelineBackup['cards'] = [];
  for (const after of itemsOf(plan.pages.find((p) => p.id === pageId), tabId)) {
    const before = oldItems.get(after.id);
    if (!before) made.push({ id: after.id, hash: hash(after) });
    else if (before !== after) cards.push({ before, after });
  }
  const pages: TimelineBackup['pages'] = [];
  const created: TimelineBackup['created'] = [];
  for (const p of plan.pages) {
    const before = old.get(p.id);
    if (!before) created.push({ id: p.id, hash: pageHash(p, tabId) });
    else if (!same(partsOf(before), partsOf(p))) pages.push({ id: p.id, before: partsOf(before), after: partsOf(p) });
  }
  return { version: 1, at: now, title: plan.target.tabName || plan.target.pageTitle, pageId, tabId, newTab: plan.target.newTab, made, cards, pages, created };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Sicherung aus der Ablage lesen; Unbrauchbares ergibt keine. */
export function reviveTimelineBackup(raw: unknown): TimelineBackup | null {
  if (!isObj(raw) || raw['version'] !== 1 || typeof raw['pageId'] !== 'string' || typeof raw['tabId'] !== 'string') return null;
  const marks = (v: unknown) => list(v).flatMap((x) => (typeof x['id'] === 'string' && typeof x['hash'] === 'string' ? [{ id: x['id'], hash: x['hash'] }] : []));
  const item = (v: unknown): TimelineItem | undefined => reviveTimeline({ items: [v] }).items[0];
  const banner = (v: unknown): Banner | null => (isObj(v) && typeof v['file'] === 'string' ? { file: v['file'], offsetY: typeof v['offsetY'] === 'number' ? v['offsetY'] : 50 } : null);
  const parts = (v: unknown): Parts | null =>
    isObj(v) && typeof v['title'] === 'string' && isObj(v['content']) && Array.isArray(v['blocks'])
      ? { title: v['title'], content: v['content'] as unknown as DocNode, blocks: v['blocks'] as SidebarBlock[], ...('banner' in v ? { banner: banner(v['banner']) } : {}) }
      : null;
  return {
    version: 1,
    at: typeof raw['at'] === 'number' ? raw['at'] : 0,
    title: typeof raw['title'] === 'string' ? raw['title'] : '',
    pageId: raw['pageId'],
    tabId: raw['tabId'],
    newTab: raw['newTab'] === true,
    made: marks(raw['made']),
    cards: list(raw['cards']).flatMap((x) => {
      const before = item(x['before']);
      const after = item(x['after']);
      return before && after ? [{ before, after }] : [];
    }),
    pages: list(raw['pages']).flatMap((x) => {
      const before = parts(x['before']);
      const after = parts(x['after']);
      return typeof x['id'] === 'string' && before && after ? [{ id: x['id'], before, after }] : [];
    }),
    created: marks(raw['created']),
  };
}

export interface TimelineUndo {
  /** Geänderte Seiten, fertig zum Schreiben. */
  pages: Page[];
  /** Was blieb, weil es seit dem Import geändert wurde – je ein kurzer Satzteil. */
  kept: string[];
  removedCards: number;
  trashedPages: number;
}

/** Felder einzeln zurücknehmen: Wert für Wert, was noch dem Import entspricht. `kept` meldet, ob etwas blieb. */
function undoBlocks(cur: SidebarBlock[], before: SidebarBlock[], after: SidebarBlock[]): { blocks: SidebarBlock[]; kept: string[] } {
  if (same(cur, after)) return { blocks: before, kept: [] };
  const rows = (blocks: SidebarBlock[]) => new Map(blocks.flatMap((b) => (b.kind === 'fields' ? b.rows.map((r): [string, FieldRow] => [r.id, r]) : [])));
  const was = rows(before);
  const got = rows(after);
  const kept: string[] = [];
  const ownBlock = new Set(before.map((b) => b.id));
  const blocks = cur.flatMap((b): SidebarBlock[] => {
    if (b.kind !== 'fields') return [b];
    const next = b.rows.flatMap((r): FieldRow[] => {
      const a = got.get(r.id);
      const o = was.get(r.id);
      if (!a || (o && same(a, o))) return [r];
      if (same(r, a)) return o ? [o] : [];
      kept.push(r.name);
      return [r];
    });
    return next.length === 0 && b.rows.length > 0 && !ownBlock.has(b.id) ? [] : [{ ...b, rows: next }];
  });
  return { blocks, kept };
}

export function planTimelineUndo(backup: TimelineBackup, pages: readonly Page[], now: number): TimelineUndo {
  const original = new Map(pages.map((p) => [p.id, p]));
  const work = new Map(original);
  const kept: string[] = [];

  // ── Karten ──
  const made = new Map(backup.made.map((m) => [m.id, m.hash]));
  const changed = new Map(backup.cards.map((c) => [c.after.id, c]));
  const titleOf = (i: TimelineItem) => i.title.trim() || displayTitle(original.get(i.pageId ?? '') ?? { title: '' });
  let removedCards = 0;
  const undoItems = (t: PageTimeline): PageTimeline => ({
    ...t,
    items: t.items.flatMap((i): TimelineItem[] => {
      const h = made.get(i.id);
      if (h !== undefined) {
        if (hash(i) !== h) {
          kept.push(`Karte „${titleOf(i)}“`);
          return [i];
        }
        removedCards++;
        return [];
      }
      const c = changed.get(i.id);
      if (!c) return [i];
      if (same(i, c.after)) return [c.before];
      const cur = i as unknown as Record<string, unknown>;
      const a = c.after as unknown as Record<string, unknown>;
      const b = c.before as unknown as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      let own = false;
      for (const k of new Set([...Object.keys(cur), ...Object.keys(b)])) {
        const untouched = same(cur[k], a[k]);
        const v = untouched ? b[k] : cur[k];
        if (!untouched && !same(a[k], b[k])) own = true;
        if (v !== undefined) out[k] = v;
      }
      if (own) kept.push(`Karte „${titleOf(i)}“`);
      return [out as unknown as TimelineItem];
    }),
  });
  const home = work.get(backup.pageId);
  if (home) {
    let next: Page = { ...home, tabs: home.tabs.map((t) => (t.id === backup.tabId && t.timeline ? { ...t, timeline: undoItems(t.timeline) } : t)) };
    if (backup.newTab) next = { ...next, tabs: next.tabs.filter((t) => t.id !== backup.tabId || (t.timeline !== undefined && isTimelineUsed(t.timeline)) || !isEmptyDoc(t.content)) };
    work.set(home.id, next);
  }

  // ── Geänderte Seiten ──
  for (const { id, before, after } of backup.pages) {
    const cur = work.get(id);
    if (!cur) continue;
    const own: string[] = [];
    const one = <K extends 'title' | 'content'>(k: K, label: string): Parts[K] => {
      if (same(before[k], after[k])) return cur[k];
      if (same(cur[k], after[k])) return before[k];
      own.push(label);
      return cur[k];
    };
    const title = one('title', 'Titel');
    const content = one('content', 'Text');
    const side = same(before.blocks, after.blocks) ? { blocks: cur.blocks, kept: [] } : undoBlocks(cur.blocks, before.blocks, after.blocks);
    own.push(...side.kept);
    let banner = cur.banner;
    if (before.banner !== undefined && after.banner !== undefined && !same(before.banner, after.banner)) {
      if (same(cur.banner, after.banner)) banner = before.banner;
      else own.push('Banner');
    }
    if (own.length) kept.push(`${own.join(', ')} von „${displayTitle(cur)}“`);
    work.set(id, { ...cur, title, content, blocks: side.blocks, banner });
  }

  // ── Angelegte Seiten in den Papierkorb, außer jemand braucht sie noch ──
  const needed = new Set<string>();
  for (const p of work.values()) if (p.deletedAt === null) for (const t of p.tabs) for (const i of t.timeline?.items ?? []) if (i.pageId !== null) needed.add(i.pageId);
  const trash = new Set<string>();
  for (const { id, hash: h } of backup.created) {
    const p = work.get(id);
    if (!p || p.deletedAt !== null) continue;
    const hasTimeline = p.id === backup.pageId && p.tabs.some((t) => t.id === backup.tabId);
    const edited = pageHash(original.get(id) as Page, backup.tabId) !== h;
    if (edited) kept.push(`Seite „${displayTitle(p)}“`);
    else if (!needed.has(id) && !hasTimeline) trash.add(id);
  }
  // Eine Oberseite bleibt, solange darunter etwas bleibt.
  const children = new Map<string, string[]>();
  for (const p of work.values()) if (p.parentId !== null && p.deletedAt === null) children.set(p.parentId, [...(children.get(p.parentId) ?? []), p.id]);
  for (let again = true; again; ) {
    again = false;
    for (const id of trash) {
      if ((children.get(id) ?? []).some((c) => !trash.has(c))) {
        trash.delete(id);
        again = true;
      }
    }
  }
  for (const id of trash) {
    const p = work.get(id) as Page;
    work.set(id, { ...p, deletedAt: now, deletedRoot: p.parentId === null || !trash.has(p.parentId) });
  }

  const out = [...work.values()].filter((p) => {
    const was = original.get(p.id);
    return was !== undefined && was !== p && !same(was, p);
  });
  return { pages: out.map((p) => ({ ...p, updatedAt: now })), kept, removedCards, trashedPages: trash.size };
}

/** Meldung nach dem Zurücknehmen. */
export function undoText(u: Pick<TimelineUndo, 'kept'>): string {
  if (u.kept.length === 0) return 'Der Import ist zurückgenommen.';
  const shown = u.kept.slice(0, 3).join('; ');
  const more = u.kept.length - 3;
  return `Der Import ist zurückgenommen. Geblieben ist, was du seither geändert hast: ${shown}${more > 0 ? ` und ${more} weitere` : ''}.`;
}

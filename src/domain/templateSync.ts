/**
 * Vorlagenänderungen angleichen: Was in einer Vorlage neu ist, kommt auf ihre Seiten –
 * ohne geschriebenen Text anzufassen.
 *
 * - Text (Hauptseite und Reiter): fehlende Überschriften kommen ans Ende des Abschnitts davor,
 *   fehlende Skalen direkt unter ihre Überschrift. Vorhandene Skalen bekommen Titel, Stufen
 *   und Farben der Vorlage; die gewählte Stufe der Seite bleibt.
 * - Reiter: fehlende Reiter (nach Name) kommen mit dem Text der Vorlage dazu.
 * - Seitenleiste: fehlende Blöcke kommen dazu; Skalen und Meter ziehen ihre Einrichtung nach,
 *   Felder bekommen fehlende Feldnamen. Werte der Seite bleiben.
 */
import { cloneBlocks, cloneJson, type IdMaker } from './pages';
import { resizeScale, reviveScale, type ScaleData } from './scale';
import type { DocNode, Page, PageTab, SidebarBlock } from './types';

export interface SyncResult {
  page: Page;
  changes: number;
}

const text = (n: DocNode): string => (n.type === 'text' ? (n.text ?? '') : (n.content ?? []).map(text).join(''));
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const headingKey = (n: DocNode): string | null => (n.type === 'heading' ? norm(text(n)) : null);
const scaleOf = (n: DocNode): ScaleData | null => (n.type === 'scale' ? reviveScale(n.attrs?.['scale']) : null);

/** Einrichtung der Vorlage übernehmen, Wahl der Seite behalten. */
function adoptScale(own: ScaleData, tpl: ScaleData): ScaleData {
  return resizeScale({ ...own, title: tpl.title, steps: [...tpl.steps], from: tpl.from, to: tpl.to }, tpl.steps.length);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Text einer Seite an den Text der Vorlage angleichen (nur oberste Ebene). */
export function syncDoc(tpl: DocNode, own: DocNode): { doc: DocNode; changes: number } {
  const nodes = [...(own.content ?? [])];
  let changes = 0;
  /** Überschrift der Vorlage, unter der wir gerade sind (Schlüssel). */
  let anchor: string | null = null;

  const headingIndex = (key: string) => nodes.findIndex((n) => headingKey(n) === key);
  /** Ende des Abschnitts ab Überschrift i: vor der nächsten Überschrift gleicher oder höherer Ebene. */
  const sectionEnd = (i: number) => {
    const level = Number(nodes[i]?.attrs?.['level'] ?? 1);
    for (let j = i + 1; j < nodes.length; j++) {
      const n = nodes[j] as DocNode;
      if (n.type === 'heading' && Number(n.attrs?.['level'] ?? 1) <= level) return j;
    }
    return nodes.length;
  };
  /** Direkt unter der Überschrift, hinter Skalen, die dort schon stehen. */
  const underHeading = (i: number) => {
    let j = i + 1;
    while (nodes[j]?.type === 'scale') j++;
    return j;
  };

  for (const t of tpl.content ?? []) {
    const hk = headingKey(t);
    if (hk !== null) {
      if (hk !== '' && headingIndex(hk) < 0) {
        const a = anchor !== null ? headingIndex(anchor) : -1;
        const at = a >= 0 ? sectionEnd(a) : nodes.length;
        nodes.splice(at, 0, { type: 'heading', attrs: { level: t.attrs?.['level'] ?? 2 }, content: t.content ? cloneJson(t.content) : undefined });
        changes++;
      }
      if (hk !== '') anchor = hk;
      continue;
    }
    const ts = scaleOf(t);
    if (!ts || ts.key === '') continue;
    const i = nodes.findIndex((n) => scaleOf(n)?.key === ts.key);
    if (i >= 0) {
      const own = scaleOf(nodes[i] as DocNode) as ScaleData;
      const next = adoptScale(own, ts);
      if (!same(next, own)) {
        nodes[i] = { ...(nodes[i] as DocNode), attrs: { ...nodes[i]?.attrs, scale: next } };
        changes++;
      }
      continue;
    }
    const a = anchor !== null ? headingIndex(anchor) : -1;
    const at = a >= 0 ? underHeading(a) : 0;
    nodes.splice(at, 0, { type: 'scale', attrs: { scale: { ...ts, value: null } } });
    changes++;
  }
  return { doc: changes ? { ...own, content: nodes } : own, changes };
}

function syncBlocks(tpl: SidebarBlock[], own: SidebarBlock[], makeId: IdMaker): { blocks: SidebarBlock[]; changes: number } {
  const blocks = [...own];
  const used = new Set<string>();
  let changes = 0;
  let last = -1;
  tpl.forEach((t, ti) => {
    let i = blocks.findIndex((b) => !used.has(b.id) && b.sourceId === t.id);
    if (i < 0 && t.kind === 'scale' && t.key) i = blocks.findIndex((b) => !used.has(b.id) && b.kind === 'scale' && b.key === t.key);
    if (i < 0) {
      // Ältere Seiten ohne Herkunft: gleiche Art an gleicher Stelle (n-ter Block dieser Art).
      const nth = tpl.slice(0, ti).filter((x) => x.kind === t.kind).length;
      const candidates = blocks.filter((b) => b.kind === t.kind && !b.sourceId);
      const c = candidates[nth];
      if (c && !used.has(c.id)) i = blocks.indexOf(c);
    }
    if (i < 0) {
      const [copy] = cloneBlocks([t], makeId) as [SidebarBlock];
      const fresh: SidebarBlock = copy.kind === 'scale' ? { ...copy, value: null } : copy;
      blocks.splice(last + 1, 0, fresh);
      used.add(fresh.id);
      last = last + 1;
      changes++;
      return;
    }
    const b = blocks[i] as SidebarBlock;
    used.add(b.id);
    last = Math.max(last, i);
    let next: SidebarBlock = b;
    if (b.kind === 'scale' && t.kind === 'scale') next = { ...b, ...adoptScale(b, t), sourceId: t.id };
    else if (b.kind === 'meter' && t.kind === 'meter') next = { ...b, label: t.label, style: t.style, max: t.max, value: Math.min(b.value, t.max), sourceId: t.id };
    else if (b.kind === 'fields' && t.kind === 'fields') {
      const names = new Set(b.rows.map((r) => norm(r.name)));
      const extra = t.rows.filter((r) => r.name.trim() !== '' && !names.has(norm(r.name))).map((r) => ({ ...r, id: makeId() }));
      next = { ...b, rows: [...b.rows, ...extra], sourceId: t.id };
    } else next = { ...b, sourceId: t.id };
    if (!same(next, b)) {
      // Nur die Herkunft nachgetragen zählt nicht als Änderung.
      if (!same({ ...next, sourceId: undefined }, { ...b, sourceId: undefined })) changes++;
      blocks[i] = next;
    }
  });
  return { blocks, changes };
}

/** Eine Seite an ihre Vorlage angleichen. */
export function syncFromTemplate(tpl: Page, page: Page, makeId: IdMaker, now: number): SyncResult {
  let changes = 0;
  const main = syncDoc(tpl.content, page.content);
  changes += main.changes;
  const tabs: PageTab[] = page.tabs.map((tab) => {
    const t = tpl.tabs.find((x) => norm(x.name) === norm(tab.name));
    if (!t) return tab;
    const r = syncDoc(t.content, tab.content);
    changes += r.changes;
    return r.changes ? { ...tab, content: r.doc } : tab;
  });
  for (const t of tpl.tabs) {
    if (!tabs.some((x) => norm(x.name) === norm(t.name))) {
      // Ein Kartenreiter kommt mit seiner Karte an (wie bei einer neuen Seite aus der Vorlage).
      tabs.push({ id: makeId(), name: t.name, content: cloneJson(t.content), ...(t.map ? { map: cloneJson(t.map) } : {}) });
      changes++;
    }
  }
  const side = syncBlocks(tpl.blocks, page.blocks, makeId);
  changes += side.changes;
  const blocksChanged = !same(side.blocks, page.blocks);
  if (!changes && !blocksChanged) return { page, changes: 0 };
  return { page: { ...page, content: main.doc, tabs, blocks: side.blocks, updatedAt: changes ? now : page.updatedAt }, changes };
}

/** Alle Seiten, die aus dieser Vorlage entstanden sind (ohne Papierkorb). */
export function pagesOfTemplate(pages: Iterable<Page>, templateId: string): Page[] {
  return [...pages].filter((p) => p.kindId === templateId && p.deletedAt === null && !p.isTemplate);
}

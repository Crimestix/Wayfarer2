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
import { fieldNames, isForeign, matchBlocks } from './blockMatch';
import { cloneBlocks, cloneJson, type IdMaker } from './pages';
import { resizeScale, reviveScale, type ScaleData } from './scale';
import type { DocNode, FieldRow, Page, PageTab, SidebarBlock } from './types';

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

/** Rahmen eines Wertekastens: seine Überschriften sind Abschnitte (siehe domain/statblock). */
const FRAME = 'wwStatblock';

/** Wo eine Überschrift auf der Seite steht: oben im Text oder als Abschnitt in einem Wertekasten (Index des Rahmens). */
type Loc = { frame: null; i: number } | { frame: number; i: number };

/**
 * Text einer Seite an den Text der Vorlage angleichen (oberste Ebene und Abschnitte im Wertekasten). Eine Überschrift
 * gilt als vorhanden, wo immer sie steht – oben oder im Wertekasten. Ein Abschnitt aus dem Wertekasten der Vorlage
 * kommt in den Wertekasten der Seite (hinter den Abschnitt davor); hat die Seite keinen, kommt er nach oben.
 */
export function syncDoc(tpl: DocNode, own: DocNode): { doc: DocNode; changes: number } {
  const nodes = [...(own.content ?? [])];
  let changes = 0;
  /** Überschrift der Vorlage, unter der wir gerade sind (Schlüssel). */
  let anchor: string | null = null;
  /** Kinder der Wertekästen der Seite (nach Index in `nodes`), erst beim Ändern kopiert. */
  const frameKids = new Map<number, DocNode[]>();
  const kidsOf = (f: number): DocNode[] => {
    let k = frameKids.get(f);
    if (!k) {
      k = [...(nodes[f]?.content ?? [])];
      frameKids.set(f, k);
    }
    return k;
  };

  const headingIndex = (key: string) => nodes.findIndex((n) => headingKey(n) === key);
  const locate = (key: string): Loc | null => {
    const i = headingIndex(key);
    if (i >= 0) return { frame: null, i };
    for (let f = 0; f < nodes.length; f++) {
      if (nodes[f]?.type !== FRAME) continue;
      const j = kidsOf(f).findIndex((n) => headingKey(n) === key);
      if (j >= 0) return { frame: f, i: j };
    }
    return null;
  };
  const firstFrame = () => nodes.findIndex((n) => n.type === FRAME);
  /** Ende des Abschnitts im Wertekasten: vor der nächsten Überschrift dort. */
  const frameSectionEnd = (k: DocNode[], i: number) => {
    for (let j = i + 1; j < k.length; j++) if (k[j]?.type === 'heading') return j;
    return k.length;
  };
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

  /** Ein Knoten kam oben bei `at` dazu: Rahmen dahinter rücken eins weiter. */
  const shiftFrames = (at: number) => {
    const moved = [...frameKids.entries()].map(([f, k]): [number, DocNode[]] => [f >= at ? f + 1 : f, k]);
    frameKids.clear();
    for (const [f, k] of moved) frameKids.set(f, k);
  };
  const fresh = (t: DocNode, level: unknown): DocNode => ({ type: 'heading', attrs: { level }, content: t.content ? cloneJson(t.content) : undefined });

  /** Fehlende Überschrift oben einsetzen (hinter dem Abschnitt bzw. Wertekasten des Ankers). */
  const insertTop = (t: DocNode) => {
    const a = anchor !== null ? locate(anchor) : null;
    const at = !a ? nodes.length : a.frame === null ? sectionEnd(a.i) : a.frame + 1;
    nodes.splice(at, 0, fresh(t, t.attrs?.['level'] ?? 2));
    shiftFrames(at);
    changes++;
  };

  for (const top of tpl.content ?? []) {
    // Abschnitte im Wertekasten der Vorlage.
    if (top.type === FRAME) {
      for (const t of top.content ?? []) {
        const hk = headingKey(t);
        if (hk === null || hk === '') continue;
        if (!locate(hk)) {
          const f = firstFrame();
          if (f < 0) insertTop(t);
          else {
            const k = kidsOf(f);
            const a = anchor !== null ? locate(anchor) : null;
            const at = a && a.frame === f ? frameSectionEnd(k, a.i) : k.length;
            k.splice(at, 0, fresh(t, t.attrs?.['level'] ?? 3));
            changes++;
          }
        }
        anchor = hk;
      }
      continue;
    }
    const t = top;
    const hk = headingKey(t);
    if (hk !== null) {
      if (hk !== '' && !locate(hk)) insertTop(t);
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
    shiftFrames(at);
    changes++;
  }
  if (!changes) return { doc: own, changes };
  for (const [f, k] of frameKids) {
    const n = nodes[f];
    if (n && n.content && (k.length !== n.content.length || k.some((x, i) => x !== n.content?.[i]))) nodes[f] = { ...n, content: k };
  }
  return { doc: { ...own, content: nodes }, changes };

}

function syncBlocks(tpl: SidebarBlock[], own: SidebarBlock[], makeId: IdMaker): { blocks: SidebarBlock[]; changes: number } {
  const blocks = [...own];
  let changes = 0;
  let last = -1;
  // Dieselbe Zuordnung wie beim Zuweisen einer Art: Was dort als vorhanden gilt, gilt auch hier.
  const matches = matchBlocks(tpl, own);
  // Feldnamen zählen über die ganze Seite: Ein Feld, das es schon irgendwo gibt, kommt kein zweites Mal.
  const names = fieldNames(own);
  const missingRows = (rows: FieldRow[]): FieldRow[] => {
    const extra: FieldRow[] = [];
    for (const r of rows) {
      const key = norm(r.name);
      if (key === '' || names.has(key)) continue;
      names.add(key);
      extra.push({ ...r, id: makeId() });
    }
    return extra;
  };
  tpl.forEach((t, ti) => {
    const b = matches[ti];
    if (!b) {
      const [copy] = cloneBlocks([t], makeId) as [SidebarBlock];
      let fresh: SidebarBlock = copy.kind === 'scale' ? { ...copy, value: null } : copy;
      if (copy.kind === 'fields' && t.kind === 'fields') {
        const rows = missingRows(t.rows);
        // Alle Felder gibt es schon unter gleichem Namen: kein zweiter, leerer Feldblock.
        if (rows.length === 0 && t.rows.some((r) => r.name.trim() !== '')) return;
        fresh = { ...copy, rows };
      }
      blocks.splice(last + 1, 0, fresh);
      last = last + 1;
      changes++;
      return;
    }
    const i = blocks.findIndex((x) => x.id === b.id);
    last = Math.max(last, i);
    // Über Namen oder Position gefunden, gehört aber zu einer anderen Art: bleibt, wie er ist.
    const keyed = b.kind === 'scale' && t.kind === 'scale' && t.key !== '' && b.key === t.key;
    if (isForeign(b, t) && !keyed) return;
    let next: SidebarBlock = b;
    if (b.kind === 'scale' && t.kind === 'scale') next = { ...b, ...adoptScale(b, t), sourceId: t.id };
    else if (b.kind === 'meter' && t.kind === 'meter') next = { ...b, label: t.label, style: t.style, max: t.max, value: Math.min(b.value, t.max), sourceId: t.id };
    else if (b.kind === 'fields' && t.kind === 'fields') next = { ...b, rows: [...b.rows, ...missingRows(t.rows)], sourceId: t.id };
    else next = { ...b, sourceId: t.id };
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

/**
 * Alle Seiten, die genau diese Vorlage als Art haben (ohne Papierkorb). Seiten einer Unterart
 * gehören nicht dazu – sie richten sich nach ihrer eigenen Vorlage (siehe kinds.pagesOfKind).
 */
export function pagesOfTemplate(pages: Iterable<Page>, templateId: string): Page[] {
  return [...pages].filter((p) => p.kindIds.includes(templateId) && p.deletedAt === null && !p.isTemplate);
}

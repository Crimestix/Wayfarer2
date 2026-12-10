/**
 * Arten: Ordnung ohne Schachteln. Eine Art ist eine Vorlage des Spielleiters; eine Seite kann
 * keine, eine oder mehrere Arten haben. Unterseiten einer Vorlage sind Unterarten – eine Seite
 * der Unterart gilt überall auch als Seite der Oberart.
 *
 * Zuweisen fasst den geschriebenen Text nie an: Es kommen nur fehlende Bausteine und Felder der
 * Seitenleiste dazu, nichts wird überschrieben oder gelöscht, und es lässt sich zurücknehmen.
 */
import { fieldNames, matchBlocks, normName } from './blockMatch';
import { cloneBlocks, displayTitle, kindsOf, type IdMaker } from './pages';
import { normalize } from './search';
import { subtree, type TreeIndex } from './tree';
import type { FieldRow, Page, SidebarBlock } from './types';

type Lookup = (id: string) => Page | undefined;

const isKind = (p: Page | undefined): p is Page => p !== undefined && p.isTemplate && p.deletedAt === null;
const byTitle = (a: Page, b: Page) => displayTitle(a).localeCompare(displayTitle(b), 'de') || a.id.localeCompare(b.id);

// ---------------------------------------------------------------- Arten und Unterarten

/** Die Art und ihre Oberarten, von unten nach oben. Leer, wenn es die Vorlage nicht (mehr) gibt. */
export function kindLineage(kindId: string, get: Lookup): Page[] {
  const out: Page[] = [];
  const seen = new Set<string>();
  let cur = get(kindId);
  while (isKind(cur) && !seen.has(cur.id)) {
    out.push(cur);
    seen.add(cur.id);
    cur = cur.parentId === null ? undefined : get(cur.parentId);
  }
  return out;
}

/** Alles, als was die Seite gilt: ihre Arten samt deren Oberarten. */
export function impliedKindIds(page: Page, get: Lookup): Set<string> {
  const out = new Set<string>();
  if (page.isTemplate) return out;
  for (const id of page.kindIds) for (const k of kindLineage(id, get)) out.add(k.id);
  return out;
}

/** Gilt die Seite als diese Art – direkt oder über eine Unterart? */
export function isOfKind(page: Page, kindId: string, get: Lookup): boolean {
  if (page.isTemplate) return false;
  return page.kindIds.some((id) => kindLineage(id, get).some((k) => k.id === kindId));
}

/** Die Arten der Seite, derentwegen sie als `kindId` gilt (die Art selbst oder ihre Unterarten). */
export function kindsWithin(page: Page, kindId: string, get: Lookup): string[] {
  if (page.isTemplate) return [];
  return page.kindIds.filter((id) => kindLineage(id, get).some((k) => k.id === kindId));
}

/** Hat die Seite gar keine (noch vorhandene) Art? */
export function hasNoKind(page: Page, get: Lookup): boolean {
  return kindsOf(page, get).length === 0;
}

/** Die Art samt allen Unterarten (Vorlage zuerst). */
export function kindWithSubKinds(tree: TreeIndex, kindId: string): Page[] {
  const root = tree.get(kindId);
  return isKind(root) ? subtree(tree, kindId) : [];
}

/** Alle Seiten dieser Art samt Unterarten, nach Titel; ohne Papierkorb, ohne Vorlagen. */
export function pagesOfKind(pages: Iterable<Page>, tree: TreeIndex, kindId: string): Page[] {
  const ids = new Set(kindWithSubKinds(tree, kindId).map((k) => k.id));
  if (ids.size === 0) return [];
  return [...pages].filter((p) => p.deletedAt === null && !p.isTemplate && p.kindIds.some((id) => ids.has(id))).sort(byTitle);
}

export interface KindOption {
  kind: Page;
  /** 0 = Art, 1 = Unterart, 2 = Unterart einer Unterart … */
  depth: number;
}

/** Alle Arten für Menüs: je Ebene nach Name, Unterarten direkt unter ihrer Art. */
export function kindOptions(tree: TreeIndex): KindOption[] {
  const out: KindOption[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const kind of [...tree.children(parentId, 'templates')].sort(byTitle)) {
      out.push({ kind, depth });
      walk(kind.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// ---------------------------------------------------------------- Arten an einer Seite

/** Setzt die Arten einer Seite (ohne Doppelte). Vorlagen haben keine Art. */
export function setKinds(page: Page, kindIds: readonly string[]): Page {
  const next = page.isTemplate ? [] : [...new Set(kindIds.filter((id) => id !== '' && id !== page.id))];
  return next.length === page.kindIds.length && next.every((id, i) => id === page.kindIds[i]) ? page : { ...page, kindIds: next };
}

export function addKind(page: Page, kindId: string): Page {
  return page.kindIds.includes(kindId) ? page : setKinds(page, [...page.kindIds, kindId]);
}

export function removeKind(page: Page, kindId: string): Page {
  return setKinds(page, page.kindIds.filter((id) => id !== kindId));
}

/** Ankreuzen oder abwählen. Der Inhalt der Seite bleibt, wie er ist. */
export function toggleKind(page: Page, kindId: string): Page {
  return page.kindIds.includes(kindId) ? removeKind(page, kindId) : addKind(page, kindId);
}

/** Die Arten der Seite, deren Vorlage es noch gibt. */
export function liveKindIds(page: Page, get: Lookup): string[] {
  return kindsOf(page, get).map((k) => k.id);
}

/**
 * „Keine Art“: wählt alle sichtbaren Arten ab. Arten, deren Vorlage gerade im Papierkorb liegt,
 * ruhen nur – sie bleiben stehen und gelten wieder, sobald die Vorlage zurück ist.
 */
export function clearLiveKinds(page: Page, get: Lookup): Page {
  const live = new Set(liveKindIds(page, get));
  return live.size === 0 ? page : setKinds(page, page.kindIds.filter((id) => !live.has(id)));
}

// ---------------------------------------------------------------- Seitenwahl im Dialog

export interface CandidateFilter {
  /** Alle Wörter müssen in Titel oder Zweitnamen vorkommen. */
  query?: string;
  /** Nur Seiten ohne Art. */
  withoutKind?: boolean;
  /** Nur Seiten unter dieser Seite (beliebig tief, ohne die Seite selbst). */
  underId?: string | null;
}

/** Seiten, die zur Wahl stehen: ohne Vorlagen, ohne Papierkorb, nach Titel. */
export function assignCandidates(pages: Iterable<Page>, tree: TreeIndex, filter: CandidateFilter = {}): Page[] {
  const words = normalize(filter.query ?? '').trim().split(/\s+/).filter(Boolean);
  const under = filter.underId ? new Set(subtree(tree, filter.underId).slice(1).map((p) => p.id)) : null;
  const get: Lookup = (id) => tree.get(id);
  const out: Page[] = [];
  for (const p of pages) {
    if (p.deletedAt !== null || p.isTemplate) continue;
    if (under && !under.has(p.id)) continue;
    if (filter.withoutKind && !hasNoKind(p, get)) continue;
    if (words.length > 0) {
      const hay = normalize([p.title, ...p.aliases].join(' '));
      if (!words.every((w) => hay.includes(w))) continue;
    }
    out.push(p);
  }
  return out.sort(byTitle);
}

/** Umschalt-Klick: alle sichtbaren Einträge zwischen Anker und Ziel (beide eingeschlossen). */
export function selectRange(visibleIds: readonly string[], anchorId: string | null, targetId: string): string[] {
  const to = visibleIds.indexOf(targetId);
  if (to < 0) return [];
  const from = anchorId === null ? -1 : visibleIds.indexOf(anchorId);
  if (from < 0) return [targetId];
  return visibleIds.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * Tastatur in der Liste: die neue aktive Zeile nach Pfeil auf/ab, Bild auf/ab, Pos1 und Ende.
 * `null`, wenn die Taste die Zeile nicht bewegt. Ohne aktive Zeile (-1) beginnt es oben bzw. unten.
 */
export function moveActiveRow(index: number, key: string, count: number, pageSize: number): number | null {
  if (count <= 0) return null;
  const step = Math.max(1, Math.floor(pageSize));
  const clamp = (i: number) => Math.min(count - 1, Math.max(0, i));
  switch (key) {
    case 'ArrowDown':
      return clamp(index + 1);
    case 'ArrowUp':
      return index < 0 ? count - 1 : clamp(index - 1);
    case 'PageDown':
      return clamp(Math.max(index, 0) + step);
    case 'PageUp':
      return clamp(Math.max(index, 0) - step);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Rollstand, bei dem die Zeile ganz im Ausschnitt liegt; unverändert, wenn sie es schon tut. */
export function scrollToRow(index: number, top: number, height: number, rowHeight: number): number {
  if (index < 0) return top;
  const start = index * rowHeight;
  if (start < top) return start;
  if (start + rowHeight > top + height) return Math.max(0, start + rowHeight - height);
  return top;
}

// ---------------------------------------------------------------- Zuweisen

const norm = normName;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface AddedRow {
  blockId: string;
  row: FieldRow;
}

interface Added {
  blocks: SidebarBlock[];
  /** Neu hinzugekommene Blöcke, so wie sie ankamen. */
  newBlocks: SidebarBlock[];
  /** Felder, die in einen schon vorhandenen Block kamen. */
  newRows: AddedRow[];
  /** Blöcke der Vorlage (außer Feldern), die dazukamen. */
  tplBlockIds: string[];
  /** Feldnamen (vereinheitlicht), die dazukamen. */
  fieldNames: string[];
}

/**
 * Fehlende Blöcke und Felder der Vorlage ergänzen – und sonst nichts. Anders als beim Angleichen
 * bleibt jede Einrichtung der Seite (Beschriftungen, Stufen, Höchstwerte) unangetastet.
 */
export function addMissingBlocks(tpl: readonly SidebarBlock[], own: readonly SidebarBlock[], makeId: IdMaker): Added {
  const blocks = [...own];
  const names = fieldNames(own);
  const out: Added = { blocks, newBlocks: [], newRows: [], tplBlockIds: [], fieldNames: [] };
  /** Felder der Vorlage, die die Seite noch unter keinem Namen hat. */
  const missingRows = (rows: FieldRow[]): FieldRow[] => {
    const extra: FieldRow[] = [];
    for (const r of rows) {
      const key = norm(r.name);
      if (key === '' || names.has(key)) continue;
      names.add(key);
      out.fieldNames.push(key);
      extra.push({ ...r, id: makeId() });
    }
    return extra;
  };

  // Erst feststellen, was die Seite schon hat – dann erst einfügen, damit die Plätze stimmen.
  const matches = matchBlocks(tpl, own);

  /** Block der Seite, der zuletzt für einen Block der Vorlage stand (gefunden oder eingefügt). */
  let prevId: string | null = null;
  tpl.forEach((t, ti) => {
    const b = matches[ti];
    if (b) {
      prevId = b.id;
      if (b.kind === 'fields' && t.kind === 'fields') {
        const extra = missingRows(t.rows);
        if (extra.length > 0) {
          const i = blocks.findIndex((x) => x.id === b.id);
          blocks[i] = { ...b, rows: [...b.rows, ...extra] };
          for (const row of extra) out.newRows.push({ blockId: b.id, row });
        }
      }
      return;
    }
    const [copy] = cloneBlocks([t], makeId) as [SidebarBlock];
    let fresh: SidebarBlock = copy;
    if (copy.kind === 'scale') fresh = { ...copy, value: null };
    else if (copy.kind === 'fields' && t.kind === 'fields') {
      const rows = missingRows(t.rows);
      // Alle Felder gibt es schon unter gleichem Namen: kein zweiter, leerer Feldblock.
      if (rows.length === 0 && t.rows.some((r) => r.name.trim() !== '')) return;
      fresh = { ...copy, rows };
    }
    if (fresh.kind !== 'fields') out.tplBlockIds.push(t.id);
    // Platz wie in der Vorlage: hinter dem Block davor, sonst vor dem nächsten bekannten, sonst ans Ende.
    const nextId = matches.slice(ti + 1).find((m) => m !== null)?.id;
    let at = blocks.length;
    if (prevId !== null) at = blocks.findIndex((x) => x.id === prevId) + 1;
    else if (nextId !== undefined) at = blocks.findIndex((x) => x.id === nextId);
    blocks.splice(at, 0, fresh);
    prevId = fresh.id;
    out.newBlocks.push(fresh);
  });
  return out;
}

export interface AssignItem {
  pageId: string;
  /** Bekommt die Seite die Art neu (oder hatte sie sie schon)? */
  addsKind: boolean;
  /** Bausteine der Seitenleiste, die dazukommen (ohne Feldblöcke). */
  blocks: number;
  /** Felder, die dazukommen. */
  fields: number;
}

export interface AssignSummary {
  /** Gewählte Seiten (ohne Vorlagen und Papierkorb). */
  selected: number;
  /** Seiten, die die Art neu bekommen. */
  pages: number;
  /** Seiten, die die Art schon hatten. */
  already: number;
  /** Verschiedene Felder der Vorlage, die auf mindestens einer Seite dazukommen. */
  fields: number;
  /** Verschiedene andere Bausteine der Vorlage, die auf mindestens einer Seite dazukommen. */
  blocks: number;
  /** Seiten, an denen sich überhaupt etwas ändert. */
  changed: number;
}

export interface AssignUndoEntry {
  pageId: string;
  addedKind: boolean;
  /** Hinzugekommene Blöcke, so wie sie ankamen. */
  blocks: SidebarBlock[];
  /** Hinzugekommene Felder in vorhandenen Blöcken, so wie sie ankamen. */
  rows: { blockId: string; row: FieldRow }[];
}

/** Was ein Zuweisen getan hat – genug, um es zurückzunehmen. */
export interface AssignUndo {
  kindId: string;
  entries: AssignUndoEntry[];
}

export interface AssignPlan {
  kindId: string;
  items: AssignItem[];
  /** Die geänderten Seiten in neuer Fassung – zum Anwenden genau diese speichern. */
  changed: Page[];
  undo: AssignUndo;
  summary: AssignSummary;
}

/**
 * Plan fürs Zuweisen einer Art an viele Seiten. Rechnet nur; angewendet wird, indem `changed`
 * gespeichert wird. Text, Reiter, Banner, Symbol und vorhandene Werte bleiben unberührt.
 */
export function planAssign(kind: Page, pages: Iterable<Page>, makeId: IdMaker, now: number): AssignPlan {
  const items: AssignItem[] = [];
  const changed: Page[] = [];
  const entries: AssignUndoEntry[] = [];
  const fieldNames = new Set<string>();
  const tplBlocks = new Set<string>();
  const seen = new Set<string>();
  let got = 0;
  let already = 0;
  if (kind.isTemplate && kind.deletedAt === null) {
    for (const page of pages) {
      if (page.isTemplate || page.deletedAt !== null || seen.has(page.id)) continue;
      seen.add(page.id);
      const addsKind = !page.kindIds.includes(kind.id);
      if (addsKind) got++;
      else already++;
      const add = addMissingBlocks(kind.blocks, page.blocks, makeId);
      const fields = add.fieldNames.length;
      const blocks = add.tplBlockIds.length;
      items.push({ pageId: page.id, addsKind, blocks, fields });
      add.fieldNames.forEach((n) => fieldNames.add(n));
      add.tplBlockIds.forEach((id) => tplBlocks.add(id));
      const touched = add.newBlocks.length > 0 || add.newRows.length > 0;
      if (!addsKind && !touched) continue;
      changed.push({
        ...page,
        kindIds: addsKind ? [...page.kindIds, kind.id] : page.kindIds,
        blocks: touched ? add.blocks : page.blocks,
        updatedAt: now,
      });
      entries.push({ pageId: page.id, addedKind: addsKind, blocks: add.newBlocks, rows: add.newRows });
    }
  }
  return {
    kindId: kind.id,
    items,
    changed,
    undo: { kindId: kind.id, entries },
    summary: { selected: items.length, pages: got, already, fields: fieldNames.size, blocks: tplBlocks.size, changed: changed.length },
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Knapp, was beim Bestätigen geschieht: „23 Seiten bekommen die Art Stadt; 4 Felder kommen dazu.“ */
export function assignSummaryText(s: AssignSummary, kindTitle: string): string {
  if (s.selected === 0) return 'Noch keine Seite gewählt.';
  const parts: string[] = [];
  if (s.fields > 0) parts.push(count(s.fields, 'Feld', 'Felder'));
  if (s.blocks > 0) parts.push(count(s.blocks, 'Baustein', 'Bausteine'));
  const extra = parts.length === 0 ? '' : `${parts.join(' und ')} ${s.fields + s.blocks === 1 ? 'kommt' : 'kommen'} dazu`;
  const head =
    s.pages > 0
      ? `${count(s.pages, 'Seite bekommt', 'Seiten bekommen')} die Art ${kindTitle}`
      : `${s.selected === 1 ? 'Die gewählte Seite hat' : `Alle ${s.selected} gewählten Seiten haben`} die Art ${kindTitle} schon`;
  const rest = s.pages > 0 && s.already > 0 ? ` (${count(s.already, 'weitere hat', 'weitere haben')} sie schon)` : '';
  return `${head}${rest}${extra ? `; ${extra}` : ''}. Dein Text bleibt unberührt.`;
}

/** Meldung nach dem Zuweisen: „23 Seiten haben jetzt die Art Stadt.“ */
export function assignDoneText(s: AssignSummary, kindTitle: string): string {
  if (s.pages > 0) return `${count(s.pages, 'Seite hat', 'Seiten haben')} jetzt die Art ${kindTitle}.`;
  if (s.changed > 0) return `Auf ${count(s.changed, 'Seite', 'Seiten')} sind fehlende Felder der Art ${kindTitle} dazugekommen.`;
  return 'Nichts geändert.';
}

/**
 * Nimmt ein Zuweisen zurück: Die Art geht wieder weg, hinzugekommene Bausteine und Felder auch –
 * außer denen, die inzwischen ausgefüllt oder geändert wurden. Liefert die geänderten Seiten.
 */
export function undoAssign(undo: AssignUndo, get: Lookup, now: number): Page[] {
  const out: Page[] = [];
  for (const e of undo.entries) {
    const page = get(e.pageId);
    if (!page) continue;
    let blocks = page.blocks;
    const untouchedRow = (snapshot: FieldRow) => (r: FieldRow) => r.id === snapshot.id && r.name === snapshot.name && r.value === snapshot.value;
    for (const snap of e.blocks) {
      const cur = blocks.find((b) => b.id === snap.id);
      if (!cur) continue;
      if (cur.kind === 'fields' && snap.kind === 'fields') {
        const rows = cur.rows.filter((r) => !snap.rows.some((s) => untouchedRow(s)(r)));
        if (rows.length === 0) blocks = blocks.filter((b) => b.id !== cur.id);
        else if (rows.length !== cur.rows.length) blocks = blocks.map((b) => (b.id === cur.id ? { ...cur, rows } : b));
      } else if (same(cur, snap)) blocks = blocks.filter((b) => b.id !== cur.id);
    }
    for (const { blockId, row } of e.rows) {
      const check = untouchedRow(row);
      const cur = blocks.find((b) => b.id === blockId);
      if (!cur || cur.kind !== 'fields' || !cur.rows.some(check)) continue;
      blocks = blocks.map((b) => (b.id === blockId ? { ...cur, rows: cur.rows.filter((r) => !check(r)) } : b));
    }
    const kindIds = e.addedKind ? page.kindIds.filter((id) => id !== undo.kindId) : page.kindIds;
    if (blocks === page.blocks && kindIds.length === page.kindIds.length) continue;
    out.push({ ...page, kindIds, blocks, updatedAt: now });
  }
  return out;
}

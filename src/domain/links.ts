import { pageDocs } from './pages';
import type { DocNode, Page } from './types';

export const PAGE_LINK = 'pageLink';

/** Das, was `links` an den Daten eines Blocks im Text (`wwBlock`, siehe editor/Blocks) braucht. */
interface BlockRefs {
  source?: { page?: unknown };
  inn?: { original?: DocNode; rule?: { source?: { page?: unknown } } };
  rows?: { name?: unknown; value?: unknown }[];
  label?: unknown;
  levels?: { rows?: { cells?: Record<string, unknown> }[] };
  stats?: { fields?: { id?: unknown; name?: unknown }[]; values?: Record<string, unknown> };
  /** Die Gruppe (domain/groupPage): Pfad → Eintrag. */
  group?: { e?: Record<string, { v?: unknown } | undefined> };
}
const blockData = (n: DocNode): BlockRefs | null => {
  const d: unknown = n.attrs?.data;
  return typeof d === 'object' && d !== null ? (d as BlockRefs) : null;
};

/**
 * Seite, aus der ein Block im Text etwas zeigt oder nimmt: die Quelle einer Einbettung oder die Skala hinter der
 * Preisregel einer Unterkunft.
 */
function blockSource(n: DocNode): string | null {
  if (n.type !== 'wwBlock') return null;
  const d = blockData(n);
  const id = d?.source?.page ?? d?.inn?.rule?.source?.page;
  return typeof id === 'string' && id !== '' ? id : null;
}

/** Seiten, auf die die Zellen eines Stufen-Blocks verweisen (Verweis-Spalten, siehe domain/levels). */
function levelRefs(n: DocNode): string[] {
  if (n.type !== 'wwBlock') return [];
  const rows = blockData(n)?.levels?.rows;
  if (!Array.isArray(rows)) return [];
  const out: string[] = [];
  for (const r of rows) {
    for (const cell of Object.values(r?.cells ?? {})) {
      if (!Array.isArray(cell)) continue;
      for (const l of cell as unknown[]) {
        const id = typeof l === 'object' && l !== null ? (l as { id?: unknown }).id : undefined;
        if (typeof id === 'string' && id !== '') out.push(id);
      }
    }
  }
  return out;
}

/**
 * Alle Seiten-IDs, auf die ein Text mit „@“ verweist. `embeds`: auch Seiten, aus denen ein Block etwas einbettet
 * und Verweise in einem Stufen-Block (zählen für „Wird erwähnt in“, nicht für die Beteiligten einer Szene).
 */
export function linkedIds(doc: DocNode, opts: { embeds?: boolean } = {}): Set<string> {
  const out = new Set<string>();
  const walk = (n: DocNode) => {
    const source = opts.embeds ? blockSource(n) : null;
    if (source !== null) out.add(source);
    if (opts.embeds) for (const id of levelRefs(n)) out.add(id);
    if (n.type === PAGE_LINK) {
      const id = n.attrs?.['id'];
      if (typeof id === 'string' && id !== '') out.add(id);
    }
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
}

/** Seiten (nicht im Papierkorb), die auf `id` verweisen, etwas von ihr einbetten oder sie auf einer Zeitleiste nennen – „Wird erwähnt in“. */
export function mentionedIn(pages: Iterable<Page>, id: string): Page[] {
  const out: Page[] = [];
  for (const p of pages) {
    if (p.id === id || p.deletedAt !== null) continue;
    const onTimeline = p.tabs.some((t) => t.timeline?.items.some((i) => i.pageId === id) === true);
    if (onTimeline || pageDocs(p).some((d) => linkedIds(d, { embeds: true }).has(id))) out.push(p);
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'de'));
}

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'listItem', 'taskItem', 'tableCell', 'tableHeader', 'codeBlock', 'detailsSummary']);

/** Werte eines Werte-Blocks als Zeilen „Name Wert“ (Vorrat: sein Höchstes) – leere fallen weg. */
function statsLines(b: BlockRefs): string[] {
  const values = b.stats?.values;
  if (!values || typeof values !== 'object') return [];
  return (b.stats?.fields ?? []).flatMap((f) => {
    const v = typeof f.id === 'string' ? values[f.id] : undefined;
    const text = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : typeof v === 'object' && v !== null && typeof (v as { max?: unknown }).max === 'number' ? String((v as { max: number }).max) : '';
    return text === '' ? [] : [`${typeof f.name === 'string' ? f.name : ''} ${text}\n`];
  });
}

const GROUP_TEXTS = /^(?:inv\/[^/]+\/(?:name|note|who)|note\/[^/]+\/(?:title|text)|quest\/[^/]+\/(?:title|text|giver|place|reward)|qstep\/[^/]+\/[^/]+\/text)$/;

/** Menge je Gegenstand der Gruppe: Summe seiner Buchungen. */
function groupStock(e: NonNullable<NonNullable<BlockRefs['group']>['e']>): Map<string, number> {
  const stock = new Map<string, number>();
  for (const [path, entry] of Object.entries(e)) {
    const item = /^mv\/([^/]+)\//.exec(path)?.[1];
    const n = (entry?.v as { n?: unknown } | null | undefined)?.n;
    if (item && typeof n === 'number') stock.set(item, (stock.get(item) ?? 0) + n);
  }
  return stock;
}

/** Regelseiten, auf die Gegenstände der Gruppe verweisen, die noch da sind (für die Suche unter deren Titel). */
export function groupItemRefs(doc: DocNode): string[] {
  const e = doc.type === 'wwBlock' ? blockData(doc)?.group?.e : undefined;
  const inside = (doc.content ?? []).flatMap(groupItemRefs);
  if (!e || typeof e !== 'object') return inside;
  const stock = groupStock(e);
  return [...inside, ...Object.entries(e).flatMap(([path, entry]) => (typeof entry?.v === 'string' && stock.get(/^inv\/([^/]+)\/ref$/.exec(path)?.[1] ?? '') ? [entry.v] : []))];
}

/** Geschriebenes der Gruppe als Zeilen: Gegenstände, die noch da sind (Summe ihrer Buchungen), Notizen, Quests, Schritte. */
function groupLines(b: BlockRefs): string[] {
  const e = b.group?.e;
  if (!e || typeof e !== 'object') return [];
  const stock = groupStock(e);
  return Object.entries(e).flatMap(([path, entry]) => {
    const v = entry?.v;
    if (typeof v !== 'string' || v.trim() === '' || !GROUP_TEXTS.test(path)) return [];
    const [head, id = ''] = path.split('/');
    return head === 'inv' && !stock.get(id) ? [] : [`${v.trim()}\n`];
  });
}

/**
 * Reiner Text eines Dokuments; Absätze durch Zeilenumbrüche getrennt. Geheimnisse optional ausgelassen. `stats`: auch
 * die Werte der Werte-Blöcke und das Geschriebene der Gruppe (für die Suche).
 */
export function plainText(doc: DocNode, opts: { skipSecrets?: boolean; stats?: boolean } = {}): string {
  const parts: string[] = [];
  const walk = (n: DocNode) => {
    if (opts.skipSecrets && n.type === 'secret') return;
    if (n.type === 'text' && typeof n.text === 'string') parts.push(n.text);
    else if (n.type === PAGE_LINK) parts.push(String(n.attrs?.['label'] ?? ''));
    else if (n.type === 'wwBlock') {
      // Ein Block zählt mit seinem Text: Tabelle der Unterkunft, Zeilen der Felder, Name des Meters.
      const b = blockData(n);
      if (b?.inn?.original) walk(b.inn.original);
      for (const r of b?.rows ?? []) parts.push(`${String(r.name ?? '')} ${String(r.value ?? '')}\n`);
      if (typeof b?.label === 'string' && b.label !== '') parts.push(`${b.label}\n`);
      if (opts.stats && b) parts.push(...statsLines(b), ...groupLines(b));
    } else if (n.type === 'hardBreak') parts.push('\n');
    n.content?.forEach(walk);
    if (BLOCK_TYPES.has(n.type)) parts.push('\n');
  };
  walk(doc);
  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Kurzer Auszug für Vorschauen. */
export function excerpt(doc: DocNode, maxChars = 280): string {
  const text = plainText(doc).replace(/\s+/g, ' ').trim();
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const space = cut.lastIndexOf(' ');
  return `${(space > maxChars * 0.6 ? cut.slice(0, space) : cut).trimEnd()} …`;
}

const ENDINGS = new Set(['', 'e', 'en', 'er', 'es', 'em', 'n', 's']);

/**
 * Was ein Verweis zeigt: den aktuellen Titel der Seite. Nur wenn er klein und gebeugt im Satz steht („ist gepackt“,
 * „das gepackte Ziel“ zur Seite „Gepackt“), bleibt er so, wie er geschrieben ist – sonst änderte der Verweis den Satz.
 */
export function linkLabel(title: string, label: unknown): string {
  if (typeof label !== 'string' || label === '') return title;
  const first = label[0]!;
  if (first === first.toLocaleUpperCase('de')) return title;
  const t = title.trim().toLocaleLowerCase('de');
  const l = label.trim().toLocaleLowerCase('de');

  return t !== '' && l.startsWith(t) && ENDINGS.has(l.slice(t.length)) ? label : title;
}

/** Setzt in allen Verweisen auf `id` die Beschriftung neu (nach Umbenennen). */

export function relabelLinks(doc: DocNode, id: string, label: string): DocNode | null {
  let changed = false;
  const walk = (n: DocNode): DocNode => {
    if (n.type === PAGE_LINK && n.attrs?.['id'] === id && n.attrs['label'] !== label) {
      changed = true;
      return { ...n, attrs: { ...n.attrs, label } };
    }
    if (!n.content) return n;
    return { ...n, content: n.content.map(walk) };
  };
  const out = walk(doc);
  return changed ? out : null;
}

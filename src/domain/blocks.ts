/**
 * Blöcke einer Seite – in der Seitenleiste und im Text (`wwBlock`, Skala). Eine Regel für Einbetten, Auswählen und
 * „Als eigene Fläche“ am Tisch, damit alle Wege dieselben Blöcke finden.
 */
import type { CharDoc, CharEntries, LostValue, Stamp } from './charDoc';
import { pageDocs } from './pages';
import type { Encounter } from './encounter';
import type { Levels } from './levels';
import type { RuleBlockData } from './ruleBlocks';
import type { Inn, Ref } from './rooms';
import type { ScaleData } from './scale';
import type { Stats } from './stats';
import type { DocNode, Page, SidebarBlock } from './types';

/** Daten eines Blocks im Text (und der Seitenleiste, wenn er von dort stammt). */
export type BlockData =
  | SidebarBlock
  | { kind: 'inn'; id: string; inn: Inn }
  | { kind: 'embed'; id: string; source?: Ref }
  /** Werte nach dem Regelwerk des Spielleiters (siehe domain/stats). */
  | { kind: 'stats'; id: string; stats: Stats }
  /** Begegnung: Wesen mit Anzahl, am Tisch jedes mit eigenen Trefferpunkten (siehe domain/encounter). */
  | { kind: 'encounter'; id: string; enc: Encounter }
  /** Stufen: Tabelle nach Stufe – Klassen, Ränge … (siehe domain/levels). */
  | { kind: 'levels'; id: string; levels: Levels }
  /**
   * Spielerfigur aus der Spieler-App (siehe domain/charPage): die Einträge mit Stempeln (`char`), der Name des
   * Spielers (`owner`, zum Anzeigen – seine Kennung steht in `char.owner`), Verdrängtes (`history`, höchstens 200,
   * neuestes zuerst) und der Ausgang (`outbox`: Änderungen des Spielleiters, die der Dienst noch nicht bestätigt hat).
   */
  | { kind: 'character'; id: string; char: CharDoc; owner: string; history: LostValue[]; outbox?: CharEntries }
  /**
   * Die Gruppe (gemeinsames Inventar, Kasse, Quests, Notizen; siehe domain/groupPage): Einträge mit Stempeln (`group`),
   * der Tisch, an dem ihr Stand gilt (`table`), Verdrängtes (`history`), der Ausgang (`outbox`) und was der Dienst als zu
   * groß ablehnte (`stuck`: Pfad → Stempel).
   */
  | { kind: 'group'; id: string; group: CharDoc; table: string; history: LostValue[]; outbox?: CharEntries; stuck?: Record<string, Stamp> }
  /**
   * Regelbaustein (Klasse, Unterklasse, Spezies, Hintergrund, Talent, Fähigkeit) für den Charakterbau – siehe
   * domain/ruleBlocks und docs/charakterbau.md („Vertrag Charakterbau“). Lesen immer über reviveRuleBlock.
   */
  | RuleBlockData;

/** Blöcke einer Seite, die sich einbetten oder als Fläche zeigen lassen: Seitenleiste, Skalen und Blöcke im Text (ohne Einbettungen). */
export function blockSources(p: Pick<Page, 'blocks' | 'content' | 'tabs'>): BlockData[] {
  // Seiten sind unveränderliche Objekte: einmal je Stand gesucht genügt (Feldlisten, Begegnung … fragen bei jedem
  // Tastendruck alle Seiten ab – mit einem übernommenen Regelwerk sind das über 1.500).
  const hit = sourceCache.get(p);
  if (hit && hit.content === p.content && hit.tabs === p.tabs && hit.blocks === p.blocks) return [...hit.found];
  const found = findBlockSources(p);
  sourceCache.set(p, { content: p.content, tabs: p.tabs, blocks: p.blocks, found });
  return [...found];
}

const sourceCache = new WeakMap<object, { content: DocNode; tabs: Page['tabs']; blocks: Page['blocks']; found: BlockData[] }>();

function findBlockSources(p: Pick<Page, 'blocks' | 'content' | 'tabs'>): BlockData[] {
  const blocks: BlockData[] = [...p.blocks];
  const visit = (n: DocNode) => {
    if (n.type === 'scale') {
      const s = n.attrs?.scale as ScaleData | undefined;
      if (s && typeof s === 'object' && s.key) blocks.push({ ...s, kind: 'scale', id: s.key });
    }
    const b = n.type === 'wwBlock' ? (n.attrs?.data as BlockData | null | undefined) : undefined;
    if (b && b.kind !== 'embed') blocks.push(b);
    n.content?.forEach(visit);
  };
  pageDocs(p).forEach(visit);
  return blocks;
}

/** Der Block mit dieser Kennung im Text der Seite (ohne Seitenleiste und Einbettungen) – nur, wenn er eindeutig ist. */
export function inlineBlock(p: Pick<Page, 'content' | 'tabs'>, id: string): BlockData | undefined {
  const found = blockSources({ ...p, blocks: [] }).filter((b) => b.id === id);
  return found.length === 1 ? found[0] : undefined;
}

/**
 * Daten eines Blocks im Text ersetzen: `wwBlock` nach Kennung, Skala nach Schlüssel. Sonst bleibt alles, wie es ist.
 * null, wenn der Block nicht (genau einmal) vorkommt oder die Art nicht passt.
 */
export function replaceInlineBlock(doc: DocNode, id: string, data: BlockData): DocNode | null {
  let hits = 0;
  let fits = true;
  const visit = (n: DocNode): DocNode => {
    if (n.type === 'wwBlock') {
      const b = n.attrs?.data as BlockData | null | undefined;
      if (b && b.id === id && b.kind !== 'embed') {
        hits++;
        if (b.kind !== data.kind) fits = false;
        return fits ? { ...n, attrs: { ...n.attrs, data: { ...data, id } } } : n;
      }
    }
    if (n.type === 'scale') {
      const s = n.attrs?.scale as ScaleData | undefined;
      if (s && typeof s === 'object' && s.key === id) {
        hits++;
        if (data.kind !== 'scale') {
          fits = false;
          return n;
        }
        const scale: ScaleData = { key: id, title: data.title, steps: data.steps, value: data.value, from: data.from, to: data.to };
        return { ...n, attrs: { ...n.attrs, scale } };
      }
    }
    if (!n.content) return n;
    const content = n.content.map(visit);
    // Unberührte Teile bleiben dasselbe Objekt.
    return content.some((c, i) => c !== n.content?.[i]) ? { ...n, content } : n;
  };
  const next = visit(doc);
  return hits === 1 && fits ? next : null;
}

/** Dasselbe für die ganze Seite (Hauptseite und Reiter). null, wenn der Block nicht eindeutig im Text steht. */
export function replaceInlineBlockInPage<P extends Pick<Page, 'content' | 'tabs'>>(page: P, id: string, data: BlockData): P | null {
  if (!inlineBlock(page, id)) return null;
  const content = replaceInlineBlock(page.content, id, data);
  if (content) return { ...page, content };
  for (const [i, t] of page.tabs.entries()) {
    const c = replaceInlineBlock(t.content, id, data);
    if (c) return { ...page, tabs: page.tabs.map((x, j) => (j === i ? { ...x, content: c } : x)) };
  }
  return null;
}

/**
 * Schlüssel der Skalen einer Seite in Reihenfolge: für jede, die einen neuen braucht (leer oder schon vergeben), der
 * neue Schlüssel, sonst null. Die erste mit einem Schlüssel behält ihn.
 */
export function scaleKeyFixes(keys: readonly string[], makeId: () => string): (string | null)[] {
  const taken = new Set(keys.filter((k) => k !== ''));
  const kept = new Set<string>();
  return keys.map((k) => {
    if (k !== '' && !kept.has(k)) {
      kept.add(k);
      return null;
    }
    let next = makeId();
    while (taken.has(next) || next === '') next = makeId();
    taken.add(next);
    return next;
  });
}

/**
 * Neue Attribute für den Knoten eines Blocks im Text (`wwBlock` oder Skala) mit diesen Daten – so, wie
 * `replaceInlineBlock` sie schreibt. null, wenn die Art nicht passt.
 */
export function inlineBlockAttrs(nodeType: string, id: string, data: BlockData): { data: BlockData } | { scale: ScaleData } | null {
  if (nodeType === 'wwBlock') return data.kind === 'embed' ? null : { data: { ...data, id } };
  if (nodeType === 'scale' && data.kind === 'scale') return { scale: { key: id, title: data.title, steps: data.steps, value: data.value, from: data.from, to: data.to } };
  return null;
}

/** Kennung eines Blocks im Text: die des `wwBlock` oder der Schlüssel der Skala – sonst null. */
export function inlineBlockId(nodeType: string, attrs: Record<string, unknown> | undefined): string | null {
  if (nodeType === 'wwBlock') {
    const b = attrs?.['data'] as BlockData | null | undefined;
    return b && b.kind !== 'embed' && typeof b.id === 'string' ? b.id : null;
  }
  if (nodeType === 'scale') {
    const sc = attrs?.['scale'] as ScaleData | null | undefined;
    return sc && typeof sc === 'object' && typeof sc.key === 'string' && sc.key !== '' ? sc.key : null;
  }
  return null;
}
